import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M161: Módulo 39 (Empório), Documento Mestre, Entrega 4c-1, Task 2: a transferência entre empresas do mesmo grupo,
 * com títulos espelhados a receber e a pagar quando há obrigação de devolver (C52 a C55, C57 primeira parte, C61).
 * Roda: `npm run test:m161`
 *
 * As transferências e os estornos passam pelas ROTAS (Request construído com token); as listas, as baixas comuns e o
 * Financeiro da fazenda são lidos pelas actions e pelo banco. O saldo é sempre a soma dos movimentos.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏛️ M161: Módulo 39 (Empório), Entrega 4c-1: transferência entre empresas\n");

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
const chave = (p: string) => `m161-${p}-${stamp}-${(seq += 1)}`;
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
  const { papelDeFixture, papelFinanceiro, vincularTodas, virarGestor } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const { filtroDeArea } = await import("@/lib/financial-area");
  const { listarContasAPagarAction, pagarDespesasAction } = await import("@/lib/actions/emporio-despesas");
  const { listarContasAReceberAction } = await import("@/lib/actions/emporio-financeiro");
  const { receberPorLinhas } = await import("@/lib/actions/emporio-caixa");
  const { liquidarEmLoteAction } = await import("@/lib/actions/emporio-lote");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    transferir: () => import("@/app/api/v1/emporio/finance/intercompany/transfers/route"),
    estornar: () => import("@/app/api/v1/emporio/finance/intercompany/transfers/[id]/reverse/route"),
    caixaTransferir: () => import("@/app/api/v1/emporio/cash/transfers/route"),
    caixaEstornar: () => import("@/app/api/v1/emporio/cash/transfers/[id]/reverse/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M161 ${nome} ${stamp}`, document: `M161${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M161" } });
    const emp2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M161" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Outra M161" } });
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M161", company_id: emp1.id } });
    const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M161", company_id: emp2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const noReceber = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "entre_empresas_receber"))) as string;
    const noPagar = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "entre_empresas_pagar"))) as string;
    const noTarifas = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "tarifas_bancarias"))) as string;
    const mkUser = (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M161 ${suf}`, email: `m161-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const finRow = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gerRow = await mkUser("ger", "ADMIN");
    const gestorRow = await mkUser("gest", "OPERADOR");
    await virarGestor(prisma as never, gestorRow.id);
    await vincularTodas(prisma as never, t.id, [gestorRow.id], [loja1.id]);
    const owner = { id: ownerRow.id, role: "OWNER" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokGer = await token(gerRow.email);
    const tokGestor = await token(gestorRow.email);
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, ...extra } });
    const mkConta = async (n: string, empresaId: string, saldo: number) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M161 ${n} ${stamp}`, company_id: empresaId } });
      if (saldo > 0) await mov({ bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: new Date() });
      return c;
    };
    const somar = async (onde: Dado) => {
      const ms = (await P.cashMovement.findMany({ where: onde })) as Dado[];
      return ms.reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * Math.round(Number(m.amount) * 100), 0) / 100;
    };
    const saldo = (id: string) => somar({ bank_account_id: id });
    const contarMov = () => P.cashMovement.count({ where: { tenant_id: t.id } });
    const contarTitulos = () => P.financialEntry.count({ where: { tenant_id: t.id, emporio_company_id: { not: null } } });
    const contarTransf = () => P.cashTransfer.count({ where: { tenant_id: t.id } });

    const c1 = await mkConta("c1 matriz", emp1.id, 5000);
    const c1b = await mkConta("c1b matriz", emp1.id, 0);
    const c2 = await mkConta("c2 filial", emp2.id, 0);
    await mkConta("c2b filial", emp2.id, 200);
    const cB = await prisma.bankAccount.create({ data: { tenant_id: tB.id, name: `M161 cB ${stamp}`, company_id: empB.id } });

    const transferir = (corpo: Dado, tk = tok) => postar(tk, R.transferir, "emporio/finance/intercompany/transfers", corpo);
    const estornar = (id: string, corpo: Dado, tk = tok) => postar(tk, R.estornar, `emporio/finance/intercompany/transfers/${id}/reverse`, corpo, id);
    const base = (k: string, extra: Dado = {}) => ({
      operation_key: k,
      from_bank_account_id: c1.id,
      to_bank_account_id: c2.id,
      amount: 100,
      obrigacao_de_devolver: false,
      ...extra,
    });

    // ------------------------------------------------------------------ 1: sem obrigação
    console.log("1. sem obrigação de devolver");
    const titulos0 = await contarTitulos();
    const s1 = await transferir(base(chave("s1")));
    check("sem_obrigacao_move_o_dinheiro_e_nao_cria_titulo: 201", s1.status === 201, j(s1.corpo));
    check("a resposta traz o id e as duas listas vazias", !!s1.corpo?.data?.transfer_id && j(s1.corpo?.data?.receivable_ids) === "[]" && j(s1.corpo?.data?.payable_ids) === "[]", j(s1.corpo));
    check("saldos: origem 4900, destino 100", (await saldo(c1.id)) === 4900 && (await saldo(c2.id)) === 100, `${await saldo(c1.id)} ${await saldo(c2.id)}`);
    check("nenhum título nasceu", (await contarTitulos()) === titulos0);
    const movS1 = await P.cashMovement.findMany({ where: { cash_transfer_id: s1.corpo?.data?.transfer_id } });
    check("dois movimentos de origem transferencia (saída na origem, entrada no destino)", movS1.length === 2 && movS1.every((m: Dado) => m.origin === "transferencia") && movS1.some((m: Dado) => m.direction === "saida" && m.bank_account_id === c1.id) && movS1.some((m: Dado) => m.direction === "entrada" && m.bank_account_id === c2.id), j(movS1));
    const comParcelas = await transferir(base(chave("s1p"), { parcelas: [{ due_date: somaDias(10), amount: 100 }] }));
    check("sem obrigação, parcelas é proibido: 422 em parcelas", erroDe(comParcelas, 422, "parcelas"), j(comParcelas.corpo));
    const semFlag = await transferir({ operation_key: chave("sf"), from_bank_account_id: c1.id, to_bank_account_id: c2.id, amount: 1 });
    check("sem dizer a obrigação: 422 em obrigacao_de_devolver", erroDe(semFlag, 422, "obrigacao_de_devolver"), j(semFlag.corpo));

    // ------------------------------------------------------------------ 2: com obrigação
    console.log("\n2. com obrigação de devolver");
    const k2 = chave("c2");
    const d1 = somaDias(10);
    const d2 = somaDias(40);
    const c2r = await transferir(base(k2, { amount: 1000, obrigacao_de_devolver: true, parcelas: [{ due_date: d1, amount: 600 }, { due_date: d2, amount: 400 }], notes: "Capital de giro", receipt_ref: "TED-1" }));
    check("com_obrigacao: 201 com duas parcelas", c2r.status === 201 && c2r.corpo?.data?.receivable_ids?.length === 2 && c2r.corpo?.data?.payable_ids?.length === 2, j(c2r.corpo));
    const idT = c2r.corpo?.data?.transfer_id as string;
    const rec = (await P.financialEntry.findMany({ where: { id: { in: c2r.corpo?.data?.receivable_ids ?? [] } }, orderBy: { emporio_installment_no: "asc" } })) as Dado[];
    const pag = (await P.financialEntry.findMany({ where: { id: { in: c2r.corpo?.data?.payable_ids ?? [] } }, orderBy: { emporio_installment_no: "asc" } })) as Dado[];
    check(
      "com_obrigacao_cria_a_receber_na_origem_e_a_pagar_no_destino_espelhados: a receber na Matriz, contraparte Filial",
      rec.length === 2 && rec.every((r) => r.entry_type === "income" && r.emporio_company_id === emp1.id && r.emporio_counterparty_company_id === emp2.id && r.emporio_cash_transfer_id === idT && r.status === "pending" && r.category === "Entre empresas: a receber"),
      j(rec),
    );
    check(
      "a pagar na Filial, contraparte Matriz",
      pag.length === 2 && pag.every((r) => r.entry_type === "expense" && r.emporio_company_id === emp2.id && r.emporio_counterparty_company_id === emp1.id && r.emporio_cash_transfer_id === idT && r.status === "pending" && r.category === "Entre empresas: a pagar"),
      j(pag),
    );
    check("valores 600 e 400, vencimentos e número da parcela", rec.map((r) => Number(r.amount)).join() === "600,400" && pag.map((r) => Number(r.amount)).join() === "600,400" && rec[0].due_date.toISOString().slice(0, 10) === d1 && pag[1].due_date.toISOString().slice(0, 10) === d2 && rec[1].emporio_installment_no === 2, j(rec));
    check("espelhados: cada título aponta para o seu par (nos dois sentidos)", rec.every((r, i) => r.emporio_mirror_entry_id === pag[i].id && pag[i].emporio_mirror_entry_id === r.id));
    check("nós de sistema: receber no entre_empresas_receber, pagar no entre_empresas_pagar", rec.every((r) => r.emporio_cost_center_id === noReceber) && pag.every((r) => r.emporio_cost_center_id === noPagar));
    check("sem loja, do módulo emporio, sem ser manual", [...rec, ...pag].every((r) => r.establishment_id === null && r.related_module === "emporio" && r.emporio_manual === false));
    check("cada lado tem o seu grupo de parcelas", !!rec[0].emporio_title_group_id && rec[0].emporio_title_group_id === rec[1].emporio_title_group_id && pag[0].emporio_title_group_id === pag[1].emporio_title_group_id && rec[0].emporio_title_group_id !== pag[0].emporio_title_group_id);
    check("o dinheiro andou: origem 3900, destino 1100", (await saldo(c1.id)) === 3900 && (await saldo(c2.id)) === 1100, `${await saldo(c1.id)} ${await saldo(c2.id)}`);
    const tr = await P.cashTransfer.findFirst({ where: { id: idT } });
    check("o CashTransfer guarda observação e comprovante", tr?.notes === "Capital de giro" && tr?.receipt_ref === "TED-1");

    // ------------------------------------------------------------------ 3: parcelas
    console.log("\n3. parcelas");
    const m3 = await contarMov();
    const tt3 = await contarTitulos();
    const somaErrada = await transferir(base(chave("p1"), { amount: 100, obrigacao_de_devolver: true, parcelas: [{ due_date: somaDias(5), amount: 60 }, { due_date: somaDias(6), amount: 30 }] }));
    check("parcelas_somam_o_valor_ou_recusam_field_parcelas: soma errada 422 em parcelas (TOTAL_MISMATCH)", erroDe(somaErrada, 422, "parcelas", "TOTAL_MISMATCH"), j(somaErrada.corpo));
    const semParcelas = await transferir(base(chave("p2"), { obrigacao_de_devolver: true }));
    check("com obrigação e sem parcelas: 422 em parcelas", erroDe(semParcelas, 422, "parcelas"), j(semParcelas.corpo));
    const vazia = await transferir(base(chave("p3"), { obrigacao_de_devolver: true, parcelas: [] }));
    check("lista de parcelas vazia: 422 em parcelas", erroDe(vazia, 422, "parcelas"), j(vazia.corpo));
    const muitas = await transferir(base(chave("p4"), { amount: 25, obrigacao_de_devolver: true, parcelas: Array.from({ length: 25 }, () => ({ due_date: somaDias(5), amount: 1 })) }));
    check("25 parcelas: 422 em parcelas", erroDe(muitas, 422, "parcelas"), j(muitas.corpo));
    const nega = await transferir(base(chave("p5"), { amount: 100, obrigacao_de_devolver: true, parcelas: [{ due_date: somaDias(5), amount: 150 }, { due_date: somaDias(6), amount: -50 }] }));
    check("parcela negativa: 422 em parcelas", erroDe(nega, 422, "parcelas"), j(nega.corpo));
    const dataRuim = await transferir(base(chave("p6"), { obrigacao_de_devolver: true, parcelas: [{ due_date: "2026-02-31", amount: 100 }] }));
    check("vencimento inválido: 422", dataRuim.status === 422, j(dataRuim.corpo));
    const vinte4 = await transferir(base(chave("p7"), { amount: 24, obrigacao_de_devolver: true, parcelas: Array.from({ length: 24 }, () => ({ due_date: somaDias(5), amount: 1 })) }));
    check("24 parcelas é o limite e passa: 201 com 24 títulos de cada lado", vinte4.status === 201 && vinte4.corpo?.data?.receivable_ids?.length === 24 && vinte4.corpo?.data?.payable_ids?.length === 24, j(vinte4.corpo));
    check("as recusas não gravaram movimento nem título (só as 24+24 do limite)", (await contarMov()) === m3 + 2 && (await contarTitulos()) === tt3 + 48, `${await contarMov()} ${await contarTitulos()}`);

    // ------------------------------------------------------------------ 4: a mesma empresa e as pontas
    console.log("\n4. a mesma empresa, a gaveta e a gerência");
    const mesma = await transferir(base(chave("m1"), { to_bank_account_id: c1b.id }));
    check("mesma_empresa_recusa_field_to_bank_account_id: 422", erroDe(mesma, 422, "to_bank_account_id"), j(mesma.corpo));
    const mesmaConta = await transferir(base(chave("m2"), { to_bank_account_id: c1.id }));
    check("a mesma conta nos dois lados: 422 em to_bank_account_id", erroDe(mesmaConta, 422, "to_bank_account_id"), j(mesmaConta.corpo));
    await mov({ manager_establishment_id: loja1.id, direction: "entrada", amount: 300, origin: "implantacao", occurred_at: new Date() });
    const ger = await postar(tok, R.caixaTransferir, "emporio/cash/transfers", { operation_key: chave("g1"), from: { manager_establishment_id: loja1.id }, to: { bank_account_id: c2.id }, amount: 10 });
    check("gaveta_e_gerencia_entre_empresas_seguem_recusadas: gerência da loja da Matriz para conta da Filial: 409 EMPRESAS_DIFERENTES", erroDe(ger, 409, undefined, "EMPRESAS_DIFERENTES"), j(ger.corpo));
    const ger2 = await postar(tok, R.caixaTransferir, "emporio/cash/transfers", { operation_key: chave("g2"), from: { manager_establishment_id: loja1.id }, to: { manager_establishment_id: loja2.id }, amount: 10 });
    check("gerência para gerência de outra empresa: 409 EMPRESAS_DIFERENTES", erroDe(ger2, 409, undefined, "EMPRESAS_DIFERENTES"), j(ger2.corpo));
    const gav = await postar(tok, R.caixaTransferir, "emporio/cash/transfers", { operation_key: chave("g3"), from: { establishment_id: loja1.id }, to: { bank_account_id: c2.id }, amount: 10 });
    check("gaveta: 422 DRAWER_TRANSFER", erroDe(gav, 422, "from", "DRAWER_TRANSFER"), j(gav.corpo));

    // ------------------------------------------------------------------ 5: a transferência de hoje
    console.log("\n5. a transferência de hoje entre empresas");
    const mAntes = await contarMov();
    const hoje = await postar(tok, R.caixaTransferir, "emporio/cash/transfers", { operation_key: chave("h1"), from: { bank_account_id: c1.id }, to: { bank_account_id: c2.id }, amount: 10 });
    check(
      "transferencia_de_hoje_entre_empresas_recusa_com_a_frase_nova: 409 EMPRESAS_DIFERENTES em to",
      erroDe(hoje, 409, "to", "EMPRESAS_DIFERENTES") && hoje.corpo?.error?.message === "Entre empresas, use Transferir entre empresas, no Caixa.",
      j(hoje.corpo),
    );
    check("e nada foi gravado", (await contarMov()) === mAntes);

    // ------------------------------------------------------------------ 6: permissões
    console.log("\n6. permissões");
    const mP = await contarMov();
    const rGer = await transferir(base(chave("r1")), tokGer);
    const rGestor = await transferir(base(chave("r2")), tokGestor);
    check("gerente_geral_e_gestor_recusam_403: o Gerente geral", erroDe(rGer, 403) && rGer.corpo?.error?.message === "Só o financeiro e o dono podem transferir entre empresas.", j(rGer.corpo));
    check("o Gestor da loja", erroDe(rGestor, 403), j(rGestor.corpo));
    check("e nada foi gravado", (await contarMov()) === mP);
    const rFin = await transferir(base(chave("r3")), tokFin);
    check("o Financeiro passa: 201", rFin.status === 201, j(rFin.corpo));
    const rDono = await transferir(base(chave("r4")), tok);
    check("o Dono passa: 201", rDono.status === 201, j(rDono.corpo));
    const eGer = await estornar(rFin.corpo?.data?.transfer_id, { operation_key: chave("r5"), reason: "teste" }, tokGer);
    check("o Gerente geral também não estorna: 403", erroDe(eGer, 403), j(eGer.corpo));
    const eFin = await estornar(rFin.corpo?.data?.transfer_id, { operation_key: chave("r6"), reason: "teste" }, tokFin);
    check("o Financeiro estorna: 201", eFin.status === 201, j(eFin.corpo));

    // ------------------------------------------------------------------ 7: chave repetida e concorrente
    console.log("\n7. a mesma chave");
    const k7 = chave("i1");
    const corpo7 = base(k7, { amount: 50, obrigacao_de_devolver: true, parcelas: [{ due_date: somaDias(8), amount: 50 }] });
    const i1 = await transferir(corpo7);
    const t7 = await contarTitulos();
    const m7 = await contarMov();
    const i2 = await transferir(corpo7);
    check("mesma_chave_duas_vezes: a segunda devolve a mesma transferência, 200", i1.status === 201 && i2.status === 200 && i2.corpo?.data?.transfer_id === i1.corpo?.data?.transfer_id && j(i2.corpo?.data?.receivable_ids) === j(i1.corpo?.data?.receivable_ids), `${j(i1.corpo)} ${j(i2.corpo)}`);
    check("sem título nem movimento a mais", (await contarTitulos()) === t7 && (await contarMov()) === m7);
    const k7c = chave("i2");
    const corpo7c = base(k7c, { amount: 70, obrigacao_de_devolver: true, parcelas: [{ due_date: somaDias(8), amount: 70 }] });
    const antesC = { t: await contarTitulos(), tr: await contarTransf(), m: await contarMov() };
    const conc = await Promise.all([transferir(corpo7c), transferir(corpo7c)]);
    const idsConc = new Set(conc.map((r) => r.corpo?.data?.transfer_id));
    check("e_concorrente_grava_uma_vez: as duas respostas apontam a mesma transferência (uma 201, outra 200)", conc.every((r) => r.status === 201 || r.status === 200) && idsConc.size === 1 && conc.filter((r) => r.status === 201).length === 1, conc.map((r) => `${r.status} ${j(r.corpo)}`).join(" | "));
    check("um CashTransfer, dois movimentos e dois títulos", (await contarTransf()) === antesC.tr + 1 && (await contarMov()) === antesC.m + 2 && (await contarTitulos()) === antesC.t + 2, `${await contarTransf()} ${await contarMov()} ${await contarTitulos()}`);
    const outraOp = await transferir(base(chave("x"), { operation_key: (await P.cashTransfer.findFirst({ where: { tenant_id: t.id, from_bank_account_id: c1.id, to_bank_account_id: c2.id }, select: { operation_key: true } })).operation_key }));
    check("chave de uma transferência entre empresas reaparece: devolve a gravada (200)", outraOp.status === 200, j(outraOp.corpo));
    await mov({ bank_account_id: c1b.id, direction: "entrada", amount: 1, origin: "implantacao", occurred_at: new Date() });
    const kDentro = chave("dentro");
    const dentro = await postar(tok, R.caixaTransferir, "emporio/cash/transfers", { operation_key: kDentro, from: { bank_account_id: c1.id }, to: { bank_account_id: c1b.id }, amount: 1 });
    const confl = await transferir(base(kDentro));
    check("chave de transferência comum no endpoint entre empresas: 409 CONFLICT em operation_key", dentro.status === 201 && erroDe(confl, 409, "operation_key", "CONFLICT"), j(confl.corpo));

    // ------------------------------------------------------------------ 8: saldo negativo
    console.log("\n8. saldo negativo");
    const kN = chave("n1");
    const antesN = { m: await contarMov(), t: await contarTitulos() };
    const n1 = await transferir(base(kN, { from_bank_account_id: c1b.id, amount: 50 }));
    check("saldo_negativo_pede_confirmacao: 409 SALDO_NEGATIVO_CONFIRMAR em amount", erroDe(n1, 409, "amount", "SALDO_NEGATIVO_CONFIRMAR") && n1.corpo?.error?.details?.saldo_resultante === -48, j(n1.corpo));
    check("nada gravado sem a confirmação", (await contarMov()) === antesN.m && (await contarTitulos()) === antesN.t);
    const n2 = await transferir(base(kN, { from_bank_account_id: c1b.id, amount: 50, confirmar_saldo_negativo: true }));
    check("com a confirmação segue e a conta fica em -48", n2.status === 201 && (await saldo(c1b.id)) === -48, j(n2.corpo));

    // ------------------------------------------------------------------ 9: tarifa
    console.log("\n9. tarifa na empresa de origem");
    const f1 = await transferir(base(chave("f1"), { amount: 20, fee_amount: 3 }));
    const feeId = (await P.cashTransfer.findFirst({ where: { id: f1.corpo?.data?.transfer_id } }))?.fee_entry_id as string;
    const fee = feeId ? await P.financialEntry.findFirst({ where: { id: feeId } }) : null;
    check(
      "tarifa_na_empresa_de_origem: despesa paga de 3 no nó de tarifas, na única loja da Matriz",
      f1.status === 201 && !!fee && fee.entry_type === "expense" && fee.status === "paid" && Number(fee.amount) === 3 && fee.emporio_cost_center_id === noTarifas && fee.establishment_id === loja1.id,
      j(fee),
    );
    const f2 = await transferir(base(chave("f2"), { amount: 20, fee_amount: 3, fee_establishment_id: loja2.id }));
    check("loja da tarifa de outra empresa: 409 EMPRESAS_DIFERENTES em fee_establishment_id", erroDe(f2, 409, "fee_establishment_id", "EMPRESAS_DIFERENTES"), j(f2.corpo));
    const f3 = await transferir(base(chave("f3"), { amount: 20, fee_amount: -1 }));
    check("tarifa negativa: 422 em fee_amount", erroDe(f3, 422, "fee_amount"), j(f3.corpo));

    // ------------------------------------------------------------------ 10: fora das listas
    console.log("\n10. o título fora das listas");
    const ids = [...rec, ...pag].map((r) => r.id as string);
    const lp = await listarContasAPagarAction(db, owner, { status: "all", limit: 500 });
    const lr = await listarContasAReceberAction(db, owner, {});
    const textoPagar = j(lp);
    const textoReceber = j(lr);
    check("titulo_fora_do_a_receber_do_a_pagar_e_do_financeiro_da_fazenda: o A pagar não lista nenhum", lp.ok && ids.every((id) => !textoPagar.includes(id)));
    check("o A receber não lista nenhum", lr.ok && ids.every((id) => !textoReceber.includes(id)));
    const daFazenda = (await P.financialEntry.findMany({ where: { tenant_id: t.id, ...filtroDeArea("tudo") }, select: { id: true } })) as Dado[];
    check("o filtro do Financeiro da fazenda os exclui", ids.every((id) => !daFazenda.some((x) => x.id === id)));
    const todos = await P.financialEntry.count({ where: { id: { in: ids } } });
    check("e eles existem (a exclusão é do filtro, não do banco)", todos === ids.length);

    // ------------------------------------------------------------------ 11: baixa comum
    console.log("\n11. baixa comum recusa");
    const alvoPagar = pag[0].id as string;
    const alvoReceber = rec[0].id as string;
    const movBaixa = await contarMov();
    const pgr = await pagarDespesasAction(db, owner, { entry_ids: [alvoPagar], from: { bank_account_id: c2.id }, operation_key: chave("b1") } as Dado);
    check("baixa_comum_recusa_TITULO_ENTRE_EMPRESAS: pagar", !pgr.ok && pgr.code === "TITULO_ENTRE_EMPRESAS" && pgr.status === 409, j(pgr));
    const rcb = await receberPorLinhas(db, owner, {
      operation_key: chave("b2"),
      establishment_id: loja1.id,
      linhas: [{ entry_id: alvoReceber, method: "pix", bank_account_id: c1.id, amount: 100 }],
    } as Dado);
    check("receber", !rcb.ok && rcb.code === "TITULO_ENTRE_EMPRESAS" && rcb.status === 409, j(rcb));
    const lotePagar = await liquidarEmLoteAction(db, owner, { kind: "pagar", entry_ids: [alvoPagar], from: { bank_account_id: c2.id }, operation_key: chave("b3") } as Dado);
    check("lote de pagar", !lotePagar.ok && lotePagar.code === "TITULO_ENTRE_EMPRESAS", j(lotePagar));
    const loteReceber = await liquidarEmLoteAction(db, owner, {
      kind: "receber",
      operation_key: chave("b4"),
      establishment_id: loja1.id,
      linhas: [{ entry_id: alvoReceber, method: "pix", bank_account_id: c1.id, amount: 100 }],
    } as Dado);
    check("lote de receber", !loteReceber.ok && loteReceber.code === "TITULO_ENTRE_EMPRESAS", j(loteReceber));
    check("nenhuma baixa, nenhum movimento", (await contarMov()) === movBaixa && (await P.financialPayment.count({ where: { entry_id: { in: ids } } })) === 0);

    // ------------------------------------------------------------------ 12: estorno
    console.log("\n12. estornar");
    const saldoC1 = await saldo(c1.id);
    const saldoC2 = await saldo(c2.id);
    const semMotivo = await estornar(idT, { operation_key: chave("e0") });
    check("sem motivo: 422 em reason", erroDe(semMotivo, 422, "reason"), j(semMotivo.corpo));
    // baixa viva em um dos títulos: recusa e não mexe em nada
    const pagamentoVivo = await P.financialPayment.create({ data: { tenant_id: t.id, entry_id: rec[0].id, amount: 10, paid_at: new Date() } });
    const mE = await contarMov();
    const eViva = await estornar(idT, { operation_key: chave("e1"), reason: "Valor errado" });
    check("com baixa viva: 409 TEM_DEVOLUCAO (\"Estorne as devoluções antes.\")", erroDe(eViva, 409, undefined, "TEM_DEVOLUCAO") && eViva.corpo?.error?.message === "Estorne as devoluções e os encontros de contas antes.", j(eViva.corpo));
    check("sem gravar nada: transferência ativa, títulos pendentes, nenhum movimento novo", (await contarMov()) === mE && (await P.cashTransfer.findFirst({ where: { id: idT } }))?.reversed_at === null && (await P.financialEntry.count({ where: { id: { in: ids }, status: "cancelled" } })) === 0);
    await P.financialPayment.delete({ where: { id: pagamentoVivo.id } });
    const kE = chave("e2");
    const e2 = await estornar(idT, { operation_key: kE, reason: "Valor errado" });
    check("estornar_sem_devolucao_cancela_os_dois_titulos: 201", e2.status === 201 && e2.corpo?.data?.transfer_id === idT, j(e2.corpo));
    check("os quatro títulos ficaram cancelled", (await P.financialEntry.count({ where: { id: { in: ids }, status: "cancelled" } })) === 4);
    check("o dinheiro voltou: origem +1000, destino -1000", (await saldo(c1.id)) === saldoC1 + 1000 && (await saldo(c2.id)) === saldoC2 - 1000, `${await saldo(c1.id)} ${await saldo(c2.id)}`);
    const trE = await P.cashTransfer.findFirst({ where: { id: idT } });
    check("a transferência guarda motivo e chave do estorno", !!trE?.reversed_at && trE.reversed_reason === "Valor errado" && trE.reversed_operation_key === kE);
    const e2r = await estornar(idT, { operation_key: kE, reason: "Valor errado" });
    check("mesma chave: 200 com o mesmo resultado, sem regravar", e2r.status === 200 && e2r.corpo?.data?.transfer_id === idT && (await saldo(c1.id)) === saldoC1 + 1000);
    const e2o = await estornar(idT, { operation_key: chave("e3"), reason: "Outra vez" });
    check("outra chave: 409 TRANSFER_ALREADY_REVERSED", erroDe(e2o, 409, undefined, "TRANSFER_ALREADY_REVERSED"), j(e2o.corpo));
    // sem obrigação: estorna e não há título
    const semOb = await estornar(s1.corpo?.data?.transfer_id, { operation_key: chave("e4"), reason: "Foi engano" });
    check("transferência sem obrigação também se estorna: 201", semOb.status === 201, j(semOb.corpo));
    // estorno pela rota antiga é recusado
    const viaAntiga = await postar(tok, R.caixaEstornar, `emporio/cash/transfers/${i1.corpo?.data?.transfer_id}/reverse`, { operation_key: chave("e5"), reason: "x" }, i1.corpo?.data?.transfer_id);
    check("a rota do Caixa não estorna transferência entre empresas: 409 EMPRESAS_DIFERENTES", erroDe(viaAntiga, 409, "id", "EMPRESAS_DIFERENTES"), j(viaAntiga.corpo));
    const comum = await estornar(dentro.corpo?.data?.id, { operation_key: chave("e6"), reason: "x" });
    check("e a transferência comum não passa pelo estorno entre empresas: 404", erroDe(comum, 404, "id"), j(comum.corpo));
    // saldo do destino sem cobertura pede confirmação
    const c2c = await mkConta("c2c filial", emp2.id, 0);
    const tS = await transferir(base(chave("e7"), { to_bank_account_id: c2c.id, amount: 30 }));
    await mov({ bank_account_id: c2c.id, direction: "saida", amount: 30, origin: "implantacao", occurred_at: new Date() });
    const kS = chave("e8");
    const eS = await estornar(tS.corpo?.data?.transfer_id, { operation_key: kS, reason: "x" });
    check("o destino sem saldo pede confirmação: 409 SALDO_NEGATIVO_CONFIRMAR em amount, sem estornar", erroDe(eS, 409, "amount", "SALDO_NEGATIVO_CONFIRMAR") && (await P.cashTransfer.findFirst({ where: { id: tS.corpo?.data?.transfer_id } }))?.reversed_at === null, j(eS.corpo));
    const eS2 = await estornar(tS.corpo?.data?.transfer_id, { operation_key: kS, reason: "x", confirmar_saldo_negativo: true });
    check("com a confirmação estorna e a conta fica em -30", eS2.status === 201 && (await saldo(c2c.id)) === -30, j(eS2.corpo));

    // ------------------------------------------------------------------ 13: tenant
    console.log("\n13. outro tenant");
    const mT = await contarMov();
    const tDest = await transferir(base(chave("o1"), { to_bank_account_id: cB.id }));
    check("conta_de_outro_tenant_404: destino em to_bank_account_id", erroDe(tDest, 404, "to_bank_account_id"), j(tDest.corpo));
    const tOrig = await transferir(base(chave("o2"), { from_bank_account_id: cB.id }));
    check("origem em from_bank_account_id", erroDe(tOrig, 404, "from_bank_account_id"), j(tOrig.corpo));
    const idAlheio = (await P.cashTransfer.findFirst({ where: { tenant_id: t.id } })).id as string;
    const tokB = await (async () => {
      const u = await prisma.user.create({ data: { tenant_id: tB.id, name: "M161 ownB", email: `m161-ownb-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
      return token(u.email);
    })();
    const eAlheio = await estornar(idAlheio, { operation_key: chave("o3"), reason: "x" }, tokB);
    check("estornar a transferência de outro tenant: 404", erroDe(eAlheio, 404), j(eAlheio.corpo));
    check("nada gravado", (await contarMov()) === mT);

    // ------------------------------------------------------------------ 14: Histórico
    console.log("\n14. Histórico");
    const hT = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "entre_empresas.transferir", target_id: idT } })) as Dado[];
    check(
      "historico_das_duas_empresas: uma linha entre_empresas.transferir com as duas empresas e o valor",
      hT.length === 1 && hT[0].summary.includes("Matriz M161") && hT[0].summary.includes("Filial M161") && hT[0].summary.includes("R$"),
      j(hT),
    );
    const hE = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "entre_empresas.estornar_transferencia", target_id: idT } })) as Dado[];
    check("e uma entre_empresas.estornar_transferencia com as duas empresas e o motivo", hE.length === 1 && hE[0].summary.includes("Matriz M161") && hE[0].summary.includes("Filial M161") && hE[0].summary.includes("Valor errado"), j(hE));
    const hRep = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "entre_empresas.transferir", target_id: i1.corpo?.data?.transfer_id } });
    check("a repetição da chave não duplicou o Histórico", hRep === 1);
    const hAntiga = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "caixa.transferir", target_id: idT } });
    check("a transferência entre empresas não gravou a ação do Caixa", hAntiga === 0);

    // ------------------------------------------------------------------ 15: o núcleo extraído
    console.log("\n15. o núcleo extraído segue igual");
    const kH = chave("h2");
    const antesH = await contarMov();
    const saldoC1bAntes = await saldo(c1b.id);
    const saldoC1HojeAntes = await saldo(c1.id);
    const h1 =await postar(tok, R.caixaTransferir, "emporio/cash/transfers", { operation_key: kH, from: { bank_account_id: c1.id }, to: { bank_account_id: c1b.id }, amount: 12, receipt_ref: "C-1" });
    const chaves = Object.keys(h1.corpo?.data ?? {}).sort().join();
    check(
      "transferir_e_estornar_de_hoje_respondem_igual: a view da transferência de hoje",
      h1.status === 201 && chaves === "amount,created_at,fee_amount,fee_entry_id,from,id,notes,operation_key,receipt_ref,reversed_at,reversed_by_user_id,reversed_reason,to",
      `${h1.status} ${chaves}`,
    );
    check("dois movimentos transferencia e Histórico caixa.transferir", (await contarMov()) === antesH + 2 && (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "caixa.transferir", target_id: h1.corpo?.data?.id } })) === 1);
    const h1r = await postar(tok, R.caixaTransferir, "emporio/cash/transfers", { operation_key: kH, from: { bank_account_id: c1.id }, to: { bank_account_id: c1b.id }, amount: 12, receipt_ref: "C-1" });
    check("a repetição devolve 200 com o mesmo id", h1r.status === 200 && h1r.corpo?.data?.id === h1.corpo?.data?.id);
    const he = await postar(tok, R.caixaEstornar, `emporio/cash/transfers/${h1.corpo?.data?.id}/reverse`, { operation_key: chave("h3"), reason: "Valor errado", confirmar_saldo_negativo: true }, h1.corpo?.data?.id);
    check(
      "e o estorno de hoje: 201, view com reversed_at e motivo, Histórico caixa.estornar_transferencia",
      he.status === 201 && !!he.corpo?.data?.reversed_at && he.corpo?.data?.reversed_reason === "Valor errado" && (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "caixa.estornar_transferencia", target_id: h1.corpo?.data?.id } })) === 1,
      j(he.corpo),
    );
    check("os saldos voltaram ao que eram antes da transferência de hoje", (await saldo(c1b.id)) === saldoC1bAntes && (await saldo(c1.id)) === saldoC1HojeAntes);

    // ------------------------------------------------------------------ 16: correção da rodada 1
    console.log("\n16. reclassificar, exceção e a lista de transferências");
    const { reclassificarLancamentoAction, sobrescreverClassificacaoAction } = await import("@/lib/actions/emporio-centros-de-custo");
    const { listarTransferenciasAction } = await import("@/lib/actions/emporio-caixa");
    const recVivo = i1.corpo?.data?.receivable_ids?.[0] as string;
    const pagVivo = i1.corpo?.data?.payable_ids?.[0] as string;
    const folhaReceita = (await P.emporioCostCenter.findFirst({ where: { tenant_id: t.id, system_key: "receitas_a_classificar" } })).id as string;
    const folhaDespesa = (await P.emporioCostCenter.findFirst({ where: { tenant_id: t.id, system_key: "a_classificar" } })).id as string;
    const reRec = await reclassificarLancamentoAction(db, owner, recVivo, { cost_center_id: folhaReceita });
    const rePag = await reclassificarLancamentoAction(db, owner, pagVivo, { cost_center_id: folhaDespesa });
    check("reclassificar_titulo_entre_empresas_recusa: a receber e a pagar, 409 TITULO_ENTRE_EMPRESAS em entry_id", !reRec.ok && reRec.code === "TITULO_ENTRE_EMPRESAS" && reRec.status === 409 && reRec.field === "entry_id" && !rePag.ok && rePag.code === "TITULO_ENTRE_EMPRESAS", j([reRec, rePag]));
    const nosDepois = (await P.financialEntry.findMany({ where: { id: { in: [recVivo, pagVivo] } }, select: { id: true, emporio_cost_center_id: true } })) as Dado[];
    check("e os títulos seguem nos nós de sistema", nosDepois.find((x) => x.id === recVivo)?.emporio_cost_center_id === noReceber && nosDepois.find((x) => x.id === pagVivo)?.emporio_cost_center_id === noPagar);
    const exc = await sobrescreverClassificacaoAction(db, owner, pagVivo, { behavior: "fixo", reason: "teste" });
    check("excecao_de_classificacao_em_titulo_entre_empresas_recusa: 409 TITULO_ENTRE_EMPRESAS", !exc.ok && exc.code === "TITULO_ENTRE_EMPRESAS" && exc.status === 409, j(exc));
    check("nada foi gravado na exceção", (await P.financialEntry.findFirst({ where: { id: pagVivo } })).emporio_override_reason === null);

    const dia = (k: number) => new Date(`${somaDias(k)}T00:00:00Z`);
    const lista = await listarTransferenciasAction(db, owner, { de: dia(-1), ate: dia(1) });
    const item = (id: string) => (lista.ok ? (lista.data as Dado[]).find((x) => x.id === id) : undefined);
    const itemEntre = item(i1.corpo?.data?.transfer_id);
    const itemComum = item(dentro.corpo?.data?.id);
    check(
      "lista_de_transferencias_nao_oferece_estornar_entre_empresas: can_reverse falso e motivo em português",
      lista.ok && itemEntre?.can_reverse === false && itemEntre?.reverse_blocked_reason === "Esta transferência é entre empresas: estorne pelo botão Entre empresas, no alto do Caixa.",
      j(itemEntre),
    );
    check("a recusa do estorno diz a mesma frase", viaAntiga.corpo?.error?.message === itemEntre?.reverse_blocked_reason, j(viaAntiga.corpo));
    check("a transferência comum segue com can_reverse verdadeiro e sem motivo", itemComum?.can_reverse === true && itemComum?.reverse_blocked_reason === null, j(itemComum));
    check("entre_empresas: 'emprestimo' na transferência entre empresas e nulo na comum", itemEntre?.entre_empresas === "emprestimo" && itemComum?.entre_empresas === null, j([itemEntre?.entre_empresas, itemComum?.entre_empresas]));

    // O extrato diz "Transferência entre empresas" e nomeia a outra empresa; a transferência comum segue "Transferência".
    const { lerExtratoDaContaAction } = await import("@/lib/actions/emporio-financeiro");
    const extSaida = await lerExtratoDaContaAction(db, owner, { bank_account_id: c1.id, de: dia(-1), ate: dia(1) });
    const extEntrada = await lerExtratoDaContaAction(db, owner, { bank_account_id: c2.id, de: dia(-1), ate: dia(1) });
    const extComum = await lerExtratoDaContaAction(db, owner, { bank_account_id: c1b.id, de: dia(-1), ate: dia(1) });
    // A linha de um movimento específico, pelo id: a conta tem outras transferências (e estornos) no mesmo período.
    const linhaDe = (e: Dado, movId: string) => (e.ok ? (e.data.lines as Dado[]).find((l) => l.id === movId) : undefined);
    const movDe = async (transferId: string, contaId: string) =>
      (await P.cashMovement.findFirst({ where: { cash_transfer_id: transferId, bank_account_id: contaId, reverses_movement_id: null } })) as Dado;
    const movSaida = await movDe(i1.corpo?.data?.transfer_id, c1.id);
    const movEntrada = await movDe(i1.corpo?.data?.transfer_id, c2.id);
    const movComum = await movDe(dentro.corpo?.data?.id, c1b.id);
    check(
      "extrato_diz_transferencia_entre_empresas: a saída nomeia a empresa de destino, a entrada a de origem",
      linhaDe(extSaida, movSaida?.id)?.description === "Transferência entre empresas, com Filial M161" &&
        linhaDe(extEntrada, movEntrada?.id)?.description === "Transferência entre empresas, com Matriz M161",
      j([linhaDe(extSaida, movSaida?.id)?.description, linhaDe(extEntrada, movEntrada?.id)?.description]),
    );
    check("o extrato da transferência comum segue 'Transferência'", linhaDe(extComum, movComum?.id)?.description === "Transferência", j(linhaDe(extComum, movComum?.id)));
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

  console.log(falhas === 0 ? "\n✅ M161 completo" : `\n❌ M161: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
