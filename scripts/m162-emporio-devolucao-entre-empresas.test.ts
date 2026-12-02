import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M162: Módulo 39 (Empório), Documento Mestre, Entrega 4c-1, Task 3: devolver um empréstimo entre empresas (baixa os
 * dois títulos espelhados e move o dinheiro) e estornar a devolução (C56, C57 segunda parte, C61).
 * Roda: `npm run test:m162`
 *
 * Tudo passa pelas ROTAS (Request construído com token); o estado é lido do banco. O saldo é sempre a soma dos
 * movimentos, e o pago de um título é sempre a soma das baixas.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏛️ M162: Módulo 39 (Empório), Entrega 4c-1: devolução entre empresas\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);
let seq = 0;
const chave = (p: string) => `m162-${p}-${stamp}-${(seq += 1)}`;
const somaDias = (k: number) => new Date(Date.now() + k * DIA).toISOString().slice(0, 10);

async function postar(tok: string, rota: () => Promise<Dado>, url: string, corpo: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture, papelFinanceiro } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    transferir: () => import("@/app/api/v1/emporio/finance/intercompany/transfers/route"),
    estornarTransf: () => import("@/app/api/v1/emporio/finance/intercompany/transfers/[id]/reverse/route"),
    devolver: () => import("@/app/api/v1/emporio/finance/intercompany/repayments/route"),
    estornarDev: () => import("@/app/api/v1/emporio/finance/intercompany/repayments/[id]/reverse/route"),
    estornarBaixa: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
    caixaEstornar: () => import("@/app/api/v1/emporio/cash/transfers/[id]/reverse/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M162 A ${stamp}`, document: `M162A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M162" } });
    const emp2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M162" } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M162", company_id: emp1.id } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M162", company_id: emp2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M162 ${suf}`, email: `m162-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const finRow = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gerRow = await mkUser("ger", "ADMIN");
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokGer = await token(gerRow.email);
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, ...extra } });
    const mkConta = async (n: string, empresaId: string, saldo: number) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M162 ${n} ${stamp}`, company_id: empresaId } });
      if (saldo > 0) await mov({ bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: new Date() });
      return c;
    };
    const saldo = async (id: string) => {
      const ms = (await P.cashMovement.findMany({ where: { bank_account_id: id } })) as Dado[];
      return ms.reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * Math.round(Number(m.amount) * 100), 0) / 100;
    };
    const c1 = await mkConta("c1 matriz", emp1.id, 10000);
    const c2 = await mkConta("c2 filial", emp2.id, 0);
    const contarMov = () => P.cashMovement.count({ where: { tenant_id: t.id } });
    const contarBaixas = () => P.financialPayment.count({ where: { tenant_id: t.id } });
    // O pago de um título é a soma das baixas, em reais (nunca um campo).
    const pagoDe = async (id: string) => {
      const ps = (await P.financialPayment.findMany({ where: { entry_id: id } })) as Dado[];
      return ps.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0) / 100;
    };
    const titulo = (id: string) => P.financialEntry.findFirst({ where: { id } }) as Promise<Dado>;

    const transferir = (corpo: Dado, tk = tok) => postar(tk, R.transferir, "emporio/finance/intercompany/transfers", corpo);
    const estornarTransf = (id: string, corpo: Dado, tk = tok) => postar(tk, R.estornarTransf, `emporio/finance/intercompany/transfers/${id}/reverse`, corpo, id);
    const devolver = (corpo: Dado, tk = tok) => postar(tk, R.devolver, "emporio/finance/intercompany/repayments", corpo);
    const estornarDev = (id: string, corpo: Dado, tk = tok) => postar(tk, R.estornarDev, `emporio/finance/intercompany/repayments/${id}/reverse`, corpo, id);

    // Um empréstimo da Matriz à Filial: devolve ids da transferência e dos títulos (a pagar da Filial, a receber da Matriz).
    const emprestar = async (valor: number, parcelas: number[]) => {
      const r = await transferir({
        operation_key: chave("emp"),
        from_bank_account_id: c1.id,
        to_bank_account_id: c2.id,
        amount: valor,
        obrigacao_de_devolver: true,
        parcelas: parcelas.map((a, i) => ({ due_date: somaDias(10 + i * 30), amount: a })),
      });
      if (r.status !== 201) throw new Error(`empréstimo falhou: ${j(r.corpo)}`);
      return { transferId: r.corpo.data.transfer_id as string, pagar: r.corpo.data.payable_ids as string[], receber: r.corpo.data.receivable_ids as string[] };
    };
    const corpoDev = (k: string, pagarId: string, amount: number, extra: Dado = {}) => ({
      operation_key: k,
      payable_entry_id: pagarId,
      amount,
      from_bank_account_id: c2.id,
      to_bank_account_id: c1.id,
      ...extra,
    });

    // ------------------------------------------------------------------ 1: devolução parcial
    console.log("1. devolução parcial");
    const e1 = await emprestar(1000, [600, 400]);
    const s0c1 = await saldo(c1.id);
    const s0c2 = await saldo(c2.id);
    const kD1 = chave("d1");
    const d1 = await devolver(corpoDev(kD1, e1.pagar[0], 200));
    check("devolver: 201 com transfer_id e as duas baixas", d1.status === 201 && !!d1.corpo?.data?.transfer_id && !!d1.corpo?.data?.payable_payment_id && !!d1.corpo?.data?.receivable_payment_id, j(d1.corpo));
    const bP = (await P.financialPayment.findFirst({ where: { id: d1.corpo?.data?.payable_payment_id } })) as Dado;
    const bR = (await P.financialPayment.findFirst({ where: { id: d1.corpo?.data?.receivable_payment_id } })) as Dado;
    check(
      "devolucao_baixa_os_dois_espelhos_com_o_mesmo_valor_e_data: baixa no a pagar da Filial e no a receber da Matriz, 200 e o mesmo instante",
      !!bP && !!bR && bP.entry_id === e1.pagar[0] && bR.entry_id === e1.receber[0] && Number(bP.amount) === 200 && Number(bR.amount) === 200 && bP.paid_at.getTime() === bR.paid_at.getTime(),
      j([bP, bR]),
    );
    const movs = (await P.cashMovement.findMany({ where: { cash_transfer_id: d1.corpo?.data?.transfer_id } })) as Dado[];
    const mSaida = movs.find((m) => m.direction === "saida");
    const mEntrada = movs.find((m) => m.direction === "entrada");
    check(
      "os_movimentos_levam_as_baixas: a saída da Filial leva a baixa do a pagar, a entrada da Matriz leva a do a receber",
      movs.length === 2 && mSaida?.bank_account_id === c2.id && mSaida?.financial_payment_id === bP.id && mEntrada?.bank_account_id === c1.id && mEntrada?.financial_payment_id === bR.id && movs.every((m) => m.origin === "transferencia"),
      j(movs),
    );
    check("o dinheiro andou: Filial -200, Matriz +200", (await saldo(c2.id)) === s0c2 - 200 && (await saldo(c1.id)) === s0c1 + 200, `${await saldo(c2.id)} ${await saldo(c1.id)}`);
    const tP = await titulo(e1.pagar[0]);
    const tR = await titulo(e1.receber[0]);
    check(
      "parcial_deixa_os_dois_parciais: pago 200 nos dois, nenhum quitado",
      (await pagoDe(e1.pagar[0])) === 200 && (await pagoDe(e1.receber[0])) === 200 && tP.status === "pending" && tR.status === "pending",
      j([tP.status, tR.status]),
    );
    const q = await devolver(corpoDev(chave("d1q"), e1.pagar[0], 400));
    check("quitar o resto: 201", q.status === 201, j(q.corpo));
    const tP2 = await titulo(e1.pagar[0]);
    const tR2 = await titulo(e1.receber[0]);
    check(
      "quitar_deixa_paid: pago 600 e status paid nos dois",
      (await pagoDe(e1.pagar[0])) === 600 && (await pagoDe(e1.receber[0])) === 600 && tP2.status === "paid" && tR2.status === "paid" && !!tP2.paid_at && !!tR2.paid_at,
      j([tP2.status, tR2.status]),
    );
    const alem = await devolver(corpoDev(chave("d1x"), e1.pagar[0], 1));
    check("título já devolvido por inteiro: 422 em amount", erroDe(alem, 422, "amount"), j(alem.corpo));

    // ------------------------------------------------------------------ 2: recusas
    console.log("\n2. recusas");
    const e2 = await emprestar(500, [300, 200]);
    const m2 = await contarMov();
    const b2 = await contarBaixas();
    const acima = await devolver(corpoDev(chave("r1"), e2.pagar[1], 250));
    check("acima_do_aberto_recusa_field_amount: 250 num título de 200, 422 em amount", erroDe(acima, 422, "amount", "AMOUNT_EXCEEDS_OPEN"), j(acima.corpo));
    await devolver(corpoDev(chave("r1b"), e2.pagar[1], 50));
    const acima2 = await devolver(corpoDev(chave("r1c"), e2.pagar[1], 160));
    check("acima do que FALTA (já devolveu 50 de 200): 160 recusa em amount", erroDe(acima2, 422, "amount"), j(acima2.corpo));
    check("as recusas não gravaram movimento nem baixa (só os 2 movimentos e 2 baixas dos 50)", (await contarMov()) === m2 + 2 && (await contarBaixas()) === b2 + 2, `${await contarMov()} ${await contarBaixas()}`);
    const zero = await devolver(corpoDev(chave("r1z"), e2.pagar[0], 0));
    check("valor zero: 422 em amount", erroDe(zero, 422, "amount"), j(zero.corpo));
    const saidaErrada = await devolver({ ...corpoDev(chave("r2"), e2.pagar[0], 10), from_bank_account_id: c1.id, to_bank_account_id: c2.id });
    check("conta_de_saida_de_outra_empresa_recusa_field_from_bank_account_id: sai da conta da Matriz num título da Filial", erroDe(saidaErrada, 422, "from_bank_account_id"), j(saidaErrada.corpo));
    const c2b = await mkConta("c2b filial", emp2.id, 0);
    const entradaErrada = await devolver({ ...corpoDev(chave("r3"), e2.pagar[0], 10), to_bank_account_id: c2b.id });
    check("conta_de_entrada_de_outra_empresa_recusa_field_to_bank_account_id: entra na conta da Filial, que deve", erroDe(entradaErrada, 422, "to_bank_account_id"), j(entradaErrada.corpo));
    const comum = await P.financialEntry.create({
      data: { tenant_id: t.id, entry_type: "expense", amount: 80, category: "Comum", status: "pending", due_date: new Date(), related_module: "emporio" },
    });
    const rComum = await devolver(corpoDev(chave("r4"), comum.id, 10));
    check("titulo_comum_recusa_field_payable_entry_id: despesa comum, 422", erroDe(rComum, 422, "payable_entry_id"), j(rComum.corpo));
    const rReceber = await devolver(corpoDev(chave("r5"), e2.receber[0], 10));
    check("o título a receber no lugar do a pagar: 422 em payable_entry_id", erroDe(rReceber, 422, "payable_entry_id"), j(rReceber.corpo));
    const rNada = await devolver(corpoDev(chave("r6"), "nao-existe", 10));
    check("título inexistente: 404 em payable_entry_id", erroDe(rNada, 404, "payable_entry_id"), j(rNada.corpo));
    const rSemChave = await devolver({ ...corpoDev("", e2.pagar[0], 10) });
    check("sem chave da operação: 422", rSemChave.status === 422, j(rSemChave.corpo));
    const rData = await devolver(corpoDev(chave("r7"), e2.pagar[0], 10, { occurred_on: somaDias(3) }));
    check("data futura: 422 em occurred_on", erroDe(rData, 422, "occurred_on"), j(rData.corpo));

    // ------------------------------------------------------------------ 2b: data passada (ajuste final da Entrega 4c-1)
    console.log("\n2b. devolução com data passada");
    const diaBr = (k: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + k * DIA));
    const e2b = await emprestar(300, [300]);
    // O empréstimo é "de 5 dias atrás" (meio-dia de Brasília): só o banco base muda o instante da transferência.
    await P.cashTransfer.update({ where: { id: e2b.transferId }, data: { created_at: new Date(`${diaBr(-5)}T15:00:00Z`) } });
    const antesDoEmprestimo = await devolver(corpoDev(chave("p1"), e2b.pagar[0], 50, { occurred_on: diaBr(-6) }));
    check(
      "devolucao_antes_do_emprestimo_recusa_field_occurred_on: um dia antes do empréstimo, 422 em occurred_on, em português",
      erroDe(antesDoEmprestimo, 422, "occurred_on") && /anterior/.test(String(antesDoEmprestimo.corpo?.error?.message)),
      j(antesDoEmprestimo.corpo),
    );
    const noDiaDoEmprestimo = await devolver(corpoDev(chave("p2"), e2b.pagar[0], 50, { occurred_on: diaBr(-5) }));
    check("no mesmo dia do empréstimo: 201", noDiaDoEmprestimo.status === 201, j(noDiaDoEmprestimo.corpo));
    const passada = await devolver(corpoDev(chave("p3"), e2b.pagar[0], 50, { occurred_on: diaBr(-3) }));
    check("depois do empréstimo e no passado: 201", passada.status === 201, j(passada.corpo));
    {
      const { listarTransferenciasAction: listar } = await import("@/lib/actions/emporio-caixa");
      const diaUtc = (k: number) => new Date(`${diaBr(k)}T00:00:00Z`);
      const l = await listar(db, { id: ownerRow.id, role: "OWNER" }, { de: diaUtc(-10), ate: diaUtc(1) });
      const item = l.ok ? (l.data as Dado[]).find((x) => x.id === passada.corpo?.data?.transfer_id) : undefined;
      const movsP = (await P.cashMovement.findMany({ where: { cash_transfer_id: passada.corpo?.data?.transfer_id } })) as Dado[];
      const diaDoMov = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(movsP[0]?.occurred_at);
      check(
        "lista_do_caixa_mostra_a_data_do_movimento: a devolução de 3 dias atrás aparece nesse dia, o mesmo dos movimentos",
        !!item && item.occurred_on === diaBr(-3) && diaDoMov === diaBr(-3),
        j([item?.occurred_on, diaDoMov, diaBr(-3)]),
      );
    }

    // ------------------------------------------------------------------ 3: estornar a devolução
    console.log("\n3. estornar a devolução");
    const e3 = await emprestar(900, [900]);
    const k3 = chave("d3");
    const d3 = await devolver(corpoDev(k3, e3.pagar[0], 900));
    check("devolve tudo: 201 e os dois pagos", d3.status === 201 && (await titulo(e3.pagar[0])).status === "paid" && (await titulo(e3.receber[0])).status === "paid", j(d3.corpo));
    const s3c1 = await saldo(c1.id);
    const s3c2 = await saldo(c2.id);
    const gen = await postar(tok, R.estornarBaixa, "emporio/payments/x/reverse", { operation_key: chave("g1"), reason: "Pelo caminho genérico" }, d3.corpo?.data?.payable_payment_id);
    const gen2 = await postar(tok, R.estornarBaixa, "emporio/payments/x/reverse", { operation_key: chave("g2"), reason: "Pelo caminho genérico" }, d3.corpo?.data?.receivable_payment_id);
    check("estorno_generico_da_baixa_segue_recusando: as duas baixas, 422 NOT_REVERSIBLE", erroDe(gen, 422, undefined, "NOT_REVERSIBLE") && erroDe(gen2, 422, undefined, "NOT_REVERSIBLE"), j([gen.corpo, gen2.corpo]));
    check("e nada mudou", (await pagoDe(e3.pagar[0])) === 900 && (await saldo(c1.id)) === s3c1 && (await saldo(c2.id)) === s3c2);
    const temDev = await estornarTransf(e3.transferId, { operation_key: chave("t1"), reason: "Tentativa" });
    check("estornar_transferencia_com_devolucao_viva_recusa_TEM_DEVOLUCAO: 409", erroDe(temDev, 409, undefined, "TEM_DEVOLUCAO"), j(temDev.corpo));
    const viaTransf = await estornarTransf(d3.corpo?.data?.transfer_id, { operation_key: chave("t2"), reason: "Tentativa" });
    check("a transferência de uma devolução não se estorna como transferência: 409 E_DEVOLUCAO", erroDe(viaTransf, 409, "id", "E_DEVOLUCAO"), j(viaTransf.corpo));
    const viaCaixa = await postar(tok, R.caixaEstornar, "emporio/cash/transfers/x/reverse", { operation_key: chave("t3"), reason: "Tentativa" }, d3.corpo?.data?.transfer_id);
    check("nem pelo Caixa: 409", viaCaixa.status === 409, j(viaCaixa.corpo));
    const FRASE_DEV = "Esta é uma devolução: estorne pela devolução, em Entre empresas.";
    check("a recusa do Caixa para a transferência de devolução diz a frase da devolução", viaCaixa.corpo?.error?.message === FRASE_DEV, j(viaCaixa.corpo));
    check("e a rota de estornar transferência entre empresas diz a mesma frase", viaTransf.corpo?.error?.message === FRASE_DEV, j(viaTransf.corpo));
    const { listarTransferenciasAction } = await import("@/lib/actions/emporio-caixa");
    const dia = (k: number) => new Date(`${somaDias(k)}T00:00:00Z`);
    const lista = await listarTransferenciasAction(db, { id: ownerRow.id, role: "OWNER" }, { de: dia(-1), ate: dia(1) });
    const itemDev = lista.ok ? (lista.data as Dado[]).find((x) => x.id === d3.corpo?.data?.transfer_id) : undefined;
    const itemEmp = lista.ok ? (lista.data as Dado[]).find((x) => x.id === e3.transferId) : undefined;
    check(
      "lista do Caixa: a transferência de devolução traz can_reverse falso e a frase da devolução; a do empréstimo segue com a da transferência",
      itemDev?.can_reverse === false && itemDev?.reverse_blocked_reason === FRASE_DEV && itemEmp?.can_reverse === false && itemEmp?.reverse_blocked_reason === "Esta transferência é entre empresas: estorne pelo botão Entre empresas, no alto do Caixa.",
      j([itemDev?.reverse_blocked_reason, itemEmp?.reverse_blocked_reason]),
    );
    check("lista do Caixa: entre_empresas diz 'devolucao' na devolução e 'emprestimo' no empréstimo", itemDev?.entre_empresas === "devolucao" && itemEmp?.entre_empresas === "emprestimo", j([itemDev?.entre_empresas, itemEmp?.entre_empresas]));
    const semMotivo = await estornarDev(d3.corpo?.data?.transfer_id, { operation_key: chave("x0") });
    check("estornar sem motivo: 422 em reason", erroDe(semMotivo, 422, "reason"), j(semMotivo.corpo));
    const naoEh = await estornarDev(e3.transferId, { operation_key: chave("x1"), reason: "Não é devolução" });
    check("estornar_devolucao de uma transferência comum: 404 em id", erroDe(naoEh, 404, "id"), j(naoEh.corpo));

    const kE3 = chave("e3");
    const x3 = await estornarDev(d3.corpo?.data?.transfer_id, { operation_key: kE3, reason: "Valor errado" });
    check("estornar a devolução: 201", x3.status === 201 && x3.corpo?.data?.transfer_id === d3.corpo?.data?.transfer_id, j(x3.corpo));
    const tP3 = await titulo(e3.pagar[0]);
    const tR3 = await titulo(e3.receber[0]);
    check(
      "estornar_devolucao_reabre_os_dois_e_volta_o_dinheiro: pago 0 nos dois, os dois pending, saldos de antes",
      (await pagoDe(e3.pagar[0])) === 0 && (await pagoDe(e3.receber[0])) === 0 && tP3.status === "pending" && tR3.status === "pending" && (await saldo(c1.id)) === s3c1 - 900 && (await saldo(c2.id)) === s3c2 + 900,
      `${await pagoDe(e3.pagar[0])} ${tP3.status} ${tR3.status} ${await saldo(c1.id)} ${await saldo(c2.id)}`,
    );
    const neg = (await P.financialPayment.findMany({ where: { reverses_payment_id: { in: [d3.corpo?.data?.payable_payment_id, d3.corpo?.data?.receivable_payment_id] } } })) as Dado[];
    const orig = (await P.financialPayment.findMany({ where: { id: { in: [d3.corpo?.data?.payable_payment_id, d3.corpo?.data?.receivable_payment_id] } } })) as Dado[];
    check("duas baixas negativas de -900 ligadas às originais, que ganham reversed_at", neg.length === 2 && neg.every((n) => Number(n.amount) === -900 && n.reversal_reason === "Valor errado") && orig.every((o) => o.reversed_at !== null), j([neg, orig]));
    const trf = (await P.cashTransfer.findFirst({ where: { id: d3.corpo?.data?.transfer_id } })) as Dado;
    check("a transferência da devolução ficou estornada, com a chave do estorno", trf.reversed_at !== null && trf.reversed_operation_key === kE3);
    const m3 = await contarMov();
    const b3 = await contarBaixas();
    const x3b = await estornarDev(d3.corpo?.data?.transfer_id, { operation_key: kE3, reason: "Valor errado" });
    check("mesma chave do estorno: 200, nada novo", x3b.status === 200 && (await contarMov()) === m3 && (await contarBaixas()) === b3, j(x3b.corpo));
    const x3c = await estornarDev(d3.corpo?.data?.transfer_id, { operation_key: chave("x3"), reason: "Outra" });
    check("outra chave depois de estornada: 409 TRANSFER_ALREADY_REVERSED", erroDe(x3c, 409, undefined, "TRANSFER_ALREADY_REVERSED"), j(x3c.corpo));
    const semDev = await estornarTransf(e3.transferId, { operation_key: chave("t4"), reason: "Agora sem devolução" });
    check("sem devolução viva, a transferência original volta a poder ser estornada: 201", semDev.status === 201, j(semDev.corpo));

    // ------------------------------------------------------------------ 4: devolver, estornar, devolver
    console.log("\n4. devolver, estornar, devolver: os espelhos nunca descolam");
    const e4 = await emprestar(1000, [1000]);
    const iguais = async (rotulo: string, esperado: number) => {
      const p = await pagoDe(e4.pagar[0]);
      const r = await pagoDe(e4.receber[0]);
      const tp = await titulo(e4.pagar[0]);
      const tr = await titulo(e4.receber[0]);
      check(`${rotulo}: pago ${esperado} nos dois e o mesmo status`, p === esperado && r === esperado && tp.status === tr.status, `${p} ${r} ${tp.status} ${tr.status}`);
    };
    const a = await devolver(corpoDev(chave("c1"), e4.pagar[0], 400));
    await iguais("devolveu 400", 400);
    const ax = await estornarDev(a.corpo?.data?.transfer_id, { operation_key: chave("c1x"), reason: "Erro 1" });
    check("estorno 1: 201", ax.status === 201, j(ax.corpo));
    await iguais("estornou", 0);
    const b = await devolver(corpoDev(chave("c2"), e4.pagar[0], 1000));
    await iguais("devolveu 1000", 1000);
    check("quitou: os dois paid", (await titulo(e4.pagar[0])).status === "paid" && (await titulo(e4.receber[0])).status === "paid");
    const bx = await estornarDev(b.corpo?.data?.transfer_id, { operation_key: chave("c2x"), reason: "Erro 2" });
    check("estorno 2: 201", bx.status === 201, j(bx.corpo));
    await iguais("estornou de novo", 0);
    const c = await devolver(corpoDev(chave("c3"), e4.pagar[0], 250));
    const c_ = await devolver(corpoDev(chave("c4"), e4.pagar[0], 150));
    await iguais("duas parciais (250 e 150)", 400);
    await estornarDev(c.corpo?.data?.transfer_id, { operation_key: chave("c3x"), reason: "Só a primeira" });
    await iguais("estornou só a primeira", 150);
    check("a que sobrou segue viva e não estornada", (await P.cashTransfer.findFirst({ where: { id: c_.corpo?.data?.transfer_id } })).reversed_at === null);

    // ------------------------------------------------------------------ 5: chave repetida e corrida
    console.log("\n5. chave repetida e corrida");
    const e5 = await emprestar(600, [600]);
    const kR = chave("rep");
    const r1 = await devolver(corpoDev(kR, e5.pagar[0], 100));
    const mR = await contarMov();
    const bR5 = await contarBaixas();
    const r2 = await devolver(corpoDev(kR, e5.pagar[0], 100));
    check(
      "mesma_chave_grava_uma_vez: a repetição devolve 200 com os mesmos ids",
      r1.status === 201 && r2.status === 200 && r2.corpo?.data?.transfer_id === r1.corpo?.data?.transfer_id && r2.corpo?.data?.payable_payment_id === r1.corpo?.data?.payable_payment_id && r2.corpo?.data?.receivable_payment_id === r1.corpo?.data?.receivable_payment_id,
      j([r1.corpo, r2.corpo]),
    );
    check("nada novo gravado e o pago é 100", (await contarMov()) === mR && (await contarBaixas()) === bR5 && (await pagoDe(e5.pagar[0])) === 100);
    const rOutra = await devolver(corpoDev(kR, e5.pagar[0], 100, { payable_entry_id: e1.pagar[0] }));
    check("a chave usada para outro título: 409 CONFLICT em operation_key", erroDe(rOutra, 409, "operation_key", "CONFLICT"), j(rOutra.corpo));
    const kC = chave("corrida");
    const [p1, p2] = await Promise.all([devolver(corpoDev(kC, e5.pagar[0], 50)), devolver(corpoDev(kC, e5.pagar[0], 50))]);
    check("corrida da mesma chave: uma grava e a outra repete (nunca duas baixas)", [p1.status, p2.status].sort().join() === "200,201" && (await pagoDe(e5.pagar[0])) === 150 && (await pagoDe(e5.receber[0])) === 150, `${p1.status} ${p2.status} ${await pagoDe(e5.pagar[0])} ${j([p1.corpo, p2.corpo])}`);

    // ------------------------------------------------------------------ 6: permissão
    console.log("\n6. permissão");
    const m6 = await contarMov();
    const gg = await devolver(corpoDev(chave("p1"), e5.pagar[0], 10), tokGer);
    check("gerente_geral_recusa_403: devolver", gg.status === 403, j(gg.corpo));
    const ggx = await estornarDev(r1.corpo?.data?.transfer_id, { operation_key: chave("p2"), reason: "x" }, tokGer);
    check("gerente geral estornando a devolução: 403", ggx.status === 403, j(ggx.corpo));
    check("nada gravado", (await contarMov()) === m6);
    const fin = await devolver(corpoDev(chave("p3"), e5.pagar[0], 10), tokFin);
    check("o Financeiro devolve: 201", fin.status === 201, j(fin.corpo));

    // ------------------------------------------------------------------ 7: Histórico
    console.log("\n7. Histórico");
    const hD = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "entre_empresas.devolver", target_id: d3.corpo?.data?.transfer_id } })) as Dado[];
    check(
      "historico: uma linha entre_empresas.devolver com as duas empresas e o valor",
      hD.length === 1 && hD[0].summary.includes("Filial M162") && hD[0].summary.includes("Matriz M162") && hD[0].summary.includes("R$"),
      j(hD),
    );
    const hE = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "entre_empresas.estornar_devolucao", target_id: d3.corpo?.data?.transfer_id } })) as Dado[];
    check("e uma entre_empresas.estornar_devolucao com o motivo", hE.length === 1 && hE[0].summary.includes("Valor errado"), j(hE));
    const hRep = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "entre_empresas.devolver", target_id: r1.corpo?.data?.transfer_id } });
    check("a repetição da chave não duplicou o Histórico", hRep === 1);
    const hCaixa = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "caixa.transferir", target_id: d3.corpo?.data?.transfer_id } });
    check("a devolução não gravou a ação do Caixa", hCaixa === 0);
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M162 completo" : `\n❌ M162: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
