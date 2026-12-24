import "./_env-local";
import { viewDoPedidoDePagamento, viewsDosPedidos } from "@/lib/emporio/pedido-pagamento";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M272: Módulo 39 (Empório), ajustes de 24/12, Entrega 1: pagar conta a pagar com o dinheiro que está com a gerência da
 * loja (Q585 e Q586).
 * Roda: `npm run test:m272`
 *
 * Seção 1: pela rota `POST /api/v1/emporio/payables/pay`, com o caixa fechado: o movimento cai na gerência e a gaveta
 *          da mesma loja não muda; a aba Pagas e o Histórico dizem "gerência".
 * Seção 2: o saldo da gerência nunca fica negativo, nem com confirmação, nem com dois pagamentos ao mesmo tempo.
 * Seção 3: quem pode (o gestor daquela loja) e o formato da origem (exatamente um de três lugares).
 * Seção 4: várias origens, empresa diferente e data futura.
 * Seção 5: aprovação: a origem verdadeira vai em `pay_input`, e o pedido antigo, sem ele, segue pagando pela gaveta.
 * Seção 6: estorno, chave repetida e período fechado.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💼 M272: Módulo 39 (Empório): pagar conta com o dinheiro que está com a gerência\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m272-${p}-${stamp}-${(seq += 1)}`;
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const semNbsp = (s: unknown) => String(s ?? "").replace(/\u00a0/g, " ");

const FRASE_ORIGEM = "Diga de onde sai o dinheiro: a gaveta, a gerência OU uma conta.";
const FRASE_GESTOR = "Só o gestor da loja paga com o dinheiro que está com a gerência dela. O Financeiro paga pela conta bancária.";

async function chamar(tok: string, rota: () => Promise<Dado>, url: string, corpo: unknown): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const D = await import("@/lib/actions/emporio-despesas");
  const Ap = await import("@/lib/actions/emporio-aprovacoes");
  const Es = await import("@/lib/actions/emporio-estornos");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { papelFinanceiro } = await import("./_emporio-papel");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    lote: () => import("@/app/api/v1/emporio/settlements/route"),
  };

  try {
    // ------------------------------------------------------------------ o mundo
    const t = await prisma.tenant.create({
      data: { name: `M272 ${stamp}`, document: `M272${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M272 ${stamp}` } });
    const outraEmpresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Outra M272 ${stamp}` } });
    const mkLoja = async (nome: string, companyId: string) => {
      const l = await prisma.establishment.create({ data: { tenant_id: t.id, name: `${nome} M272`, company_id: companyId } });
      await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: l.id, number: 1 } });
      return l.id as string;
    };
    const lojaA = await mkLoja("Loja A", empresa.id);
    const lojaB = await mkLoja("Loja B", empresa.id);
    const lojaC = await mkLoja("Loja C", outraEmpresa.id);
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, payment_approval_limit: null },
      update: { payment_approval_limit: null },
    });
    const limite = (v: number | null) => prisma.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: v } });

    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M272 ${suf}`, email: `m272-${suf}-${stamp}@teste.local`, password_hash: hash, ...extra } });
    const donoU = await mkU("dono", { role: "OWNER" });
    const gestorAU = await mkU("gestora", { role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] });
    const gestorBU = await mkU("gestorb", { role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] });
    const finU = await mkU("fin", { role: "OPERADOR", ...papelFinanceiro() });
    await prisma.userEstablishment.createMany({
      data: [
        { tenant_id: t.id, user_id: gestorAU.id, establishment_id: lojaA },
        { tenant_id: t.id, user_id: gestorBU.id, establishment_id: lojaB },
      ],
    });
    const dono = { id: donoU.id as string, role: "OWNER" as const };
    const gestorA = { id: gestorAU.id as string, role: "OPERADOR" as const };
    const gestorB = { id: gestorBU.id as string, role: "OPERADOR" as const };
    const fin = { id: finU.id as string, role: "OPERADOR" as const };
    const tokGestorA = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: gestorAU.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );

    const centro = await centroDeDespesaDeTeste(db);
    const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Conta M272 ${stamp}`, bank: "Banco M272" } });
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", origin: "implantacao", amount: 10000, occurred_at: new Date() },
    });
    const saldoInicial = async (lugar: Dado, amount: number) => {
      const r = await Cx.saldoInicialCaixaAction(db, dono, { ...lugar, amount });
      if (!r.ok) throw new Error(`saldo inicial: ${j(r)}`);
    };
    await saldoInicial({ manager_establishment_id: lojaA }, 500);
    await saldoInicial({ manager_establishment_id: lojaC }, 500);
    await saldoInicial({ establishment_id: lojaA }, 1000);

    const gerencia = (loja = lojaA) => Cx.saldoDaGerencia(db, loja);
    const gaveta = (loja = lojaA) => Cx.saldoDaGaveta(db, loja);
    /** Põe a gerência da loja A exatamente neste saldo, para cada seção partir de um número conhecido. */
    const porGerenciaEm = async (reais: number) => {
      const falta = reais * 100 - (await gerencia());
      if (falta === 0) return;
      await prisma.cashMovement.create({
        data: { tenant_id: t.id, manager_establishment_id: lojaA, direction: falta > 0 ? "entrada" : "saida", origin: "implantacao", amount: Math.abs(falta) / 100, occurred_at: new Date() },
      });
    };
    const titulo = async (valor: number, descricao: string, loja = lojaA) => {
      const r = await D.criarContaAvulsaAction(db, dono, {
        cost_center_id: centro, establishment_id: loja, description: descricao, amount: valor, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
      });
      if (!r.ok) throw new Error(`titulo: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const baixas = (entryId: string) => prisma.financialPayment.findMany({ where: { entry_id: entryId }, include: { cash_movements: true }, orderBy: { created_at: "asc" } });
    const movimentos = async (entryId: string) => (await baixas(entryId)).flatMap((b) => b.cash_movements);
    const status = async (entryId: string) => (await prisma.financialEntry.findUnique({ where: { id: entryId } }))?.status;
    const pagar = (ator: Dado, corpo: Dado) => D.pagarDespesasAction(db, ator, corpo) as Promise<Dado>;
    const soNaGerencia = (m: Dado, loja = lojaA) =>
      !!m && m.manager_establishment_id === loja && m.establishment_id === null && m.cash_register_id === null && m.cash_session_id === null && m.bank_account_id === null;
    const soNaGaveta = (m: Dado, loja = lojaA) =>
      !!m && m.establishment_id === loja && m.manager_establishment_id === null && m.cash_register_id !== null && m.cash_session_id !== null && m.bank_account_id === null;

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: paga pela gerência, com o caixa fechado e sem turno");
    check("o cenário parte com R$ 500 na gerência, R$ 1.000 na gaveta e nenhum turno aberto",
      (await gerencia()) === 50000 && (await gaveta()) === 100000 && (await prisma.cashSession.count({ where: { tenant_id: t.id } })) === 0);
    const c1 = await titulo(200, `M272 C1 ${stamp}`);
    const p1 = await chamar(tokGestorA, R.pagar, "emporio/payables/pay", {
      entry_ids: [c1], from: { manager_establishment_id: lojaA }, cash_register_id: "caixa-que-nao-existe",
    });
    check("o gestor da loja paga pela rota: 201 (o cash_register_id é ignorado)", p1.status === 201, `${p1.status} ${j(p1.corpo)}`);
    const b1 = await baixas(c1);
    const m1 = b1.flatMap((b) => b.cash_movements);
    check("um movimento de saída de R$ 200 na gerência da loja A, com os outros quatro lugares nulos",
      m1.length === 1 && m1[0].direction === "saida" && Number(m1[0].amount) === 200 && m1[0].origin === "pagamento_despesa" && soNaGerencia(m1[0]), j(m1));
    check("a baixa sai com method dinheiro e a conta fica paga", b1.length === 1 && b1[0].method === "dinheiro" && (await status(c1)) === "paid", j(b1));
    check("a gerência vai a R$ 300", (await gerencia()) === 30000, String(await gerencia()));
    check("a gaveta da mesma loja NÃO muda", (await gaveta()) === 100000, String(await gaveta()));
    check("a view devolve from e origens com manager_establishment_id, e a gaveta nula",
      p1.corpo?.data?.from?.manager_establishment_id === lojaA && p1.corpo.data.from.establishment_id === null && p1.corpo.data.from.bank_account_id === null &&
      p1.corpo.data.origens?.length === 1 && p1.corpo.data.origens[0].manager_establishment_id === lojaA && p1.corpo.data.origens[0].establishment_id === null && p1.corpo.data.origens[0].amount === 200,
      j(p1.corpo?.data));
    const h1 = await prisma.emporioAuditLog.findFirst({ where: { tenant_id: t.id, action: "despesa.pagar", target_id: c1 } });
    check("o Histórico diz 'pela gerência da Loja A'", (h1?.summary ?? "").includes("pela gerência da Loja A M272"), j(h1?.summary));
    const resumo = (await D.resumoDoAPagarAction(db, dono, {})) as Dado;
    const linha = resumo.ok ? resumo.data.paid_items.find((x: Dado) => x.entry_id === c1) : null;
    check("a aba Pagas diz 'Com a gerência: Loja A', nunca 'Conta bancária'", linha?.source_label === "Com a gerência: Loja A M272", j(linha ?? resumo));

    // ------------------------------------------------------------------ Seção 2
    console.log("Seção 2: o saldo da gerência nunca fica negativo");
    await porGerenciaEm(500);
    const c2 = await titulo(600, `M272 C2 ${stamp}`);
    for (const confirmar of [undefined, true]) {
      const r = await pagar(gestorA, { entry_ids: [c2], from: { manager_establishment_id: lojaA }, confirmar_saldo_negativo: confirmar });
      check(`R$ 600 com R$ 500 na gerência${confirmar ? ", com confirmar_saldo_negativo" : ""}: 409 INSUFFICIENT_CASH em from`,
        !r.ok && r.status === 409 && r.code === "INSUFFICIENT_CASH" && r.field === "from", j(r));
      check("a frase é a do desenho",
        semNbsp(r.message) === "Saldo insuficiente com a gerência da Loja A M272: há R$ 500,00 e as contas somam R$ 600,00.", j(r.message));
    }
    check("nada foi gravado: sem baixa, conta pendente e saldos iguais",
      (await baixas(c2)).length === 0 && (await status(c2)) === "pending" && (await gerencia()) === 50000 && (await gaveta()) === 100000);

    const s1 = await titulo(300, `M272 S1 ${stamp}`);
    const s2 = await titulo(300, `M272 S2 ${stamp}`);
    const juntos = await Promise.all([s1, s2].map((id) => pagar(gestorA, { entry_ids: [id], from: { manager_establishment_id: lojaA } })));
    const passaram = juntos.filter((r) => r.ok);
    const recusados = juntos.filter((r) => !r.ok);
    check("dois pagamentos de R$ 300 ao mesmo tempo com R$ 500: um passa e o outro recusa por saldo",
      passaram.length === 1 && recusados.length === 1 && recusados[0].code === "INSUFFICIENT_CASH", j(juntos));
    check("o saldo final é R$ 200, nunca negativo", (await gerencia()) === 20000, String(await gerencia()));

    // ------------------------------------------------------------------ Seção 3
    console.log("Seção 3: quem pode e o formato da origem");
    await porGerenciaEm(500);
    const c3 = await titulo(50, `M272 C3 ${stamp}`);
    const doFin = await pagar(fin, { entry_ids: [c3], from: { manager_establishment_id: lojaA } });
    check("o Financeiro: 422 em from com a frase da gerência", !doFin.ok && doFin.status === 422 && doFin.field === "from" && doFin.message === FRASE_GESTOR, j(doFin));
    const doFin2 = await pagar(fin, { entry_ids: [c3], origens: [{ from: { manager_establishment_id: lojaA }, amount: 50 }] });
    check("o Financeiro, por origens: 422 em origens com a mesma frase", !doFin2.ok && doFin2.status === 422 && doFin2.field === "origens" && doFin2.message === FRASE_GESTOR, j(doFin2));
    const c3b = await titulo(50, `M272 C3B ${stamp}`, lojaB);
    const doB = await pagar(gestorB, { entry_ids: [c3b], from: { manager_establishment_id: lojaA } });
    check("o gestor só da loja B não vê a loja A: 404 'Loja não encontrada.' em from",
      !doB.ok && doB.status === 404 && doB.code === "NOT_FOUND" && doB.message === "Loja não encontrada." && doB.field === "from", j(doB));
    const inexistente = await pagar(dono, { entry_ids: [c3], from: { manager_establishment_id: "nao-existe" } });
    check("gerência de loja que não existe: 404 em from", !inexistente.ok && inexistente.status === 404 && inexistente.field === "from", j(inexistente));
    const combinacoes: [string, Dado][] = [
      ["gaveta e gerência", { establishment_id: lojaA, manager_establishment_id: lojaA }],
      ["gerência e conta", { manager_establishment_id: lojaA, bank_account_id: banco.id }],
      ["os três", { establishment_id: lojaA, manager_establishment_id: lojaA, bank_account_id: banco.id }],
      ["nenhum", {}],
    ];
    for (const [nome, from] of combinacoes) {
      const r = await chamar(tokGestorA, R.pagar, "emporio/payables/pay", { entry_ids: [c3], from });
      check(`from com ${nome}: 422 em from com a frase da origem`, r.status === 422 && r.corpo?.error?.field === "from" && r.corpo.error.message === FRASE_ORIGEM, `${r.status} ${j(r.corpo)}`);
      const o = await chamar(tokGestorA, R.pagar, "emporio/payables/pay", { entry_ids: [c3], origens: [{ from, amount: 50 }] });
      check(`origens com ${nome}: 422 em origens com a frase da origem`, o.status === 422 && o.corpo?.error?.field === "origens" && o.corpo.error.message === FRASE_ORIGEM, `${o.status} ${j(o.corpo)}`);
    }
    const repetida = await pagar(gestorA, { entry_ids: [c3], origens: [1, 2].map(() => ({ from: { manager_establishment_id: lojaA }, amount: 25 })) });
    check("a mesma gerência duas vezes nas origens: 422 em origens", !repetida.ok && repetida.status === 422 && repetida.field === "origens" && /mais de uma vez/.test(repetida.message), j(repetida));
    const peloLote = await chamar(tokGestorA, R.lote, "emporio/settlements", { kind: "pagar", operation_key: chave("lote"), entry_ids: [c3], from: { manager_establishment_id: lojaA } });
    check("a rota de liquidação em lote não conhece a gerência: 422, sem pagar", peloLote.status === 422, `${peloLote.status} ${j(peloLote.corpo)}`);
    check("nenhuma recusa gravou nada", (await baixas(c3)).length === 0 && (await baixas(c3b)).length === 0 && (await gerencia()) === 50000);

    // ------------------------------------------------------------------ Seção 4
    console.log("Seção 4: várias origens, outra empresa e data futura");
    const turno = await abrirTurnoDeTeste(db, dono, lojaA);
    const c4 = await titulo(250, `M272 C4 ${stamp}`);
    const gav4 = await gaveta();
    const p4 = await chamar(tokGestorA, R.pagar, "emporio/payables/pay", {
      entry_ids: [c4],
      origens: [{ from: { establishment_id: lojaA }, amount: 100 }, { from: { manager_establishment_id: lojaA }, amount: 150 }],
    });
    const m4 = await movimentos(c4);
    check("gaveta e gerência da MESMA loja são origens diferentes: 201", p4.status === 201, `${p4.status} ${j(p4.corpo)}`);
    check("um movimento em cada lugar, com o valor de cada um",
      m4.length === 2 && m4.some((m) => soNaGaveta(m) && Number(m.amount) === 100 && m.cash_session_id === turno.id) && m4.some((m) => soNaGerencia(m) && Number(m.amount) === 150), j(m4));
    check("cada saldo desce só a sua parte", (await gaveta()) === gav4 - 10000 && (await gerencia()) === 35000, `${await gaveta()} ${await gerencia()}`);

    const c5 = await titulo(80, `M272 C5 ${stamp}`);
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, establishment_id: lojaC, cash_register_id: (await prisma.cashRegister.findFirst({ where: { establishment_id: lojaC } }))!.id, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
    });
    await abrirTurnoDeTeste(db, dono, lojaC);
    const pelaGavetaC = await pagar(dono, { entry_ids: [c5], from: { establishment_id: lojaC } });
    const pelaGerenciaC = await pagar(dono, { entry_ids: [c5], from: { manager_establishment_id: lojaC } });
    check("gerência de loja de outra empresa: a mesma recusa que a gaveta dela dá",
      !pelaGerenciaC.ok && pelaGerenciaC.code === "EMPRESAS_DIFERENTES" && pelaGerenciaC.status === 409 && pelaGerenciaC.field === "from" && j(pelaGerenciaC) === j(pelaGavetaC),
      `${j(pelaGerenciaC)} ${j(pelaGavetaC)}`);
    check("e a gerência de lá não muda", (await gerencia(lojaC)) === 50000 && (await baixas(c5)).length === 0);

    const amanha = new Date(`${diaBr(new Date(Date.now() + DIA))}T15:00:00.000Z`);
    const futuro = await pagar(gestorA, { entry_ids: [c5], from: { manager_establishment_id: lojaA }, paid_at: amanha });
    check("data futura pela gerência: 422 em paid_at", !futuro.ok && futuro.status === 422 && futuro.field === "paid_at", j(futuro));
    const futuroMisto = await pagar(gestorA, {
      entry_ids: [c5], paid_at: amanha, origens: [{ from: { bank_account_id: banco.id }, amount: 40 }, { from: { manager_establishment_id: lojaA }, amount: 40 }],
    });
    check("data futura com conta bancária E gerência: 422 em paid_at, sem pagar",
      !futuroMisto.ok && futuroMisto.status === 422 && futuroMisto.field === "paid_at" && (await baixas(c5)).length === 0, j(futuroMisto));

    // ------------------------------------------------------------------ Seção 5
    console.log("Seção 5: acima do teto, o pedido e a aprovação");
    await porGerenciaEm(500);
    await limite(100);
    const pedidoDe = (entryId: string) => prisma.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: entryId } }, orderBy: { created_at: "desc" } });
    const c6 = await titulo(200, `M272 C6 ${stamp}`);
    const gav6 = await gaveta();
    const pede6 = await pagar(gestorA, { entry_ids: [c6], from: { manager_establishment_id: lojaA } });
    check("origem única pela gerência acima do teto vira pedido", pede6.ok && pede6.data.waiting_approval === true, j(pede6));
    const ped6 = (await pedidoDe(c6)) as Dado;
    check("o pedido guarda a loja da gerência em establishment_id, sem caixa nem conta",
      ped6?.establishment_id === lojaA && ped6?.cash_register_id === null && ped6?.bank_account_id === null && Number(ped6?.total) === 200, j(ped6));
    check("e pay_input guarda a origem verdadeira, com o valor",
      ped6?.pay_input?.origens?.length === 1 && ped6.pay_input.origens[0].from.manager_establishment_id === lojaA && !ped6.pay_input.origens[0].from.establishment_id && ped6.pay_input.origens[0].amount === 200, j(ped6?.pay_input));
    const h6 = await prisma.emporioAuditLog.findFirst({ where: { tenant_id: t.id, action: "pagamento.pedir", target_id: String(ped6?.id) } });
    check("a frase do pedido diz 'com a gerência da Loja A', nunca 'pela gaveta'",
      (h6?.summary ?? "").includes("com a gerência da Loja A M272") && !(h6?.summary ?? "").includes("gaveta"), j(h6?.summary));
    // O que o aprovador lê em Aprovações: a coluna sozinha diria "gaveta".
    const lido6 = pede6.data.request as Dado;
    check("o pedido aparece como saindo da gerência, com o nome da loja",
      lido6?.from?.kind === "gerencia" && lido6.from.id === lojaA && lido6.from.name === "Loja A M272" && lido6.pay_input?.origens?.[0]?.manager_establishment_id === lojaA, j(lido6?.from));
    check("pedir não move dinheiro", (await gerencia()) === 50000 && (await gaveta()) === gav6);

    await porGerenciaEm(150);
    const semSaldo = (await Ap.aprovarPedidoDePagamentoAction(db, dono, String(ped6?.id), { confirmar_saldo_negativo: true })) as Dado;
    const ped6b = await pedidoDe(c6);
    check("aprovar sem saldo na gerência: 409 INSUFFICIENT_CASH, o pedido segue pendente com a falha gravada",
      !semSaldo.ok && semSaldo.status === 409 && semSaldo.code === "INSUFFICIENT_CASH" && ped6b?.status === "pendente" && (ped6b?.last_failure ?? "").includes("com a gerência") && (await baixas(c6)).length === 0, `${j(semSaldo)} ${j(ped6b)}`);

    await porGerenciaEm(500);
    const aprova6 = (await Ap.aprovarPedidoDePagamentoAction(db, dono, String(ped6?.id))) as Dado;
    const m6 = await movimentos(c6);
    check("aprovar paga pela gerência", aprova6.ok && m6.length === 1 && soNaGerencia(m6[0]) && Number(m6[0].amount) === 200 && (await status(c6)) === "paid", `${j(aprova6)} ${j(m6)}`);
    check("a gerência desce R$ 200 e a gaveta NÃO muda", (await gerencia()) === 30000 && (await gaveta()) === gav6, `${await gerencia()} ${await gaveta()}`);

    // C99: a multa da regra entra na data da aprovação, e o dinheiro passa do total do pedido. A origem única acompanha,
    // como a da gaveta: se virasse `origens` com valor fixo, a aprovação recusaria por TOTAL_MISMATCH.
    const c6j = await titulo(200, `M272 C6J ${stamp}`);
    await prisma.financialEntry.update({ where: { id: c6j }, data: { due_date: new Date(Date.now() - 10 * DIA) } });
    await prisma.emporioChargeRule.create({ data: { tenant_id: t.id, company_id: empresa.id, side: "pagar", active: true, fine_pct: 10, interest_month_pct: 0, grace_days: 0 } });
    const pede6j = await pagar(gestorA, { entry_ids: [c6j], from: { manager_establishment_id: lojaA } });
    const aprova6j = (await Ap.aprovarPedidoDePagamentoAction(db, dono, String((await pedidoDe(c6j))?.id))) as Dado;
    const m6j = await movimentos(c6j);
    check("pedido de R$ 200 com multa de 10% na aprovação: saem R$ 220 da gerência",
      pede6j.ok && aprova6j.ok && m6j.length === 1 && soNaGerencia(m6j[0]) && Number(m6j[0].amount) === 220 && (await gerencia()) === 8000, `${j(aprova6j)} ${j(m6j)}`);
    await prisma.emporioChargeRule.deleteMany({ where: { tenant_id: t.id } });

    await porGerenciaEm(500);
    const c7 = await titulo(250, `M272 C7 ${stamp}`);
    const gav7 = await gaveta();
    const pede7 = await pagar(gestorA, {
      entry_ids: [c7], origens: [{ from: { manager_establishment_id: lojaA }, amount: 150 }, { from: { establishment_id: lojaA }, amount: 100 }],
    });
    const ped7 = (await pedidoDe(c7)) as Dado;
    check("gerência e gaveta acima do teto: o pedido guarda as duas origens",
      pede7.ok && pede7.data.waiting_approval === true && ped7?.pay_input?.origens?.length === 2 && ped7.pay_input.origens[0].from.manager_establishment_id === lojaA && ped7.pay_input.origens[1].from.establishment_id === lojaA, j(ped7));
    // O aprovador lê a gerência mesmo quando ela não é a primeira origem.
    const lugares = async (origens: Dado[]) => {
      const [v] = await viewsDosPedidos(db, [{ ...ped7, requested_by: { id: "x", name: "Quem pediu" }, pay_input: { ...ped7.pay_input, origens } }] as never);
      return v.places.map((l) => `${l.kind}:${l.name}:${l.amount}`).join(" | ");
    };
    const [org1, org2] = ped7.pay_input.origens as Dado[];
    check("o pedido dividido traz cada lugar com nome e valor", (await lugares([org1, org2])) === "gerencia:Loja A M272:150 | gaveta:Loja A M272:100", await lugares([org1, org2]));
    check("e a gerência aparece também como segunda origem", (await lugares([org2, org1])) === "gaveta:Loja A M272:100 | gerencia:Loja A M272:150", await lugares([org2, org1]));
    check("pedido de origem única: places vazio", (await lugares([org1])) === "", await lugares([org1]));
    const h7 = await prisma.emporioAuditLog.findFirst({ where: { tenant_id: t.id, action: "pagamento.pedir", target_id: String(ped7?.id) } });
    check("a frase do pedido nomeia os dois lugares", (h7?.summary ?? "").includes("com a gerência da Loja A M272") && (h7?.summary ?? "").includes("pela gaveta da Loja A M272"), j(h7?.summary));
    const aprova7 = (await Ap.aprovarPedidoDePagamentoAction(db, dono, String(ped7?.id))) as Dado;
    const m7 = await movimentos(c7);
    check("aprovar grava um movimento em cada lugar",
      aprova7.ok && m7.length === 2 && m7.some((m) => soNaGerencia(m) && Number(m.amount) === 150) && m7.some((m) => soNaGaveta(m) && Number(m.amount) === 100), `${j(aprova7)} ${j(m7)}`);
    check("e cada saldo desce só a sua parte", (await gerencia()) === 35000 && (await gaveta()) === gav7 - 10000);

    const c8 = await titulo(200, `M272 C8 ${stamp}`);
    const antigo = await prisma.emporioPaymentRequest.create({
      data: { tenant_id: t.id, requested_by_user_id: gestorA.id, entry_ids: [c8], establishment_id: lojaA, cash_register_id: turno.cash_register_id, total: 200, status: "pendente" },
    });
    const lido8 = await viewDoPedidoDePagamento(db, antigo.id);
    check("e o pedido antigo continua aparecendo como gaveta", lido8?.from.kind === "gaveta", j(lido8?.from));
    const ger8 = await gerencia();
    const gav8 = await gaveta();
    const aprova8 = (await Ap.aprovarPedidoDePagamentoAction(db, dono, antigo.id)) as Dado;
    const m8 = await movimentos(c8);
    check("pedido antigo, sem pay_input: aprovar segue pagando pela gaveta",
      aprova8.ok && m8.length === 1 && soNaGaveta(m8[0]) && (await gaveta()) === gav8 - 20000 && (await gerencia()) === ger8, `${j(aprova8)} ${j(m8)}`);
    const c8b = await titulo(200, `M272 C8B ${stamp}`);
    const antigoBanco = await prisma.emporioPaymentRequest.create({
      data: { tenant_id: t.id, requested_by_user_id: gestorA.id, entry_ids: [c8b], bank_account_id: banco.id, total: 200, status: "pendente" },
    });
    const aprova8b = (await Ap.aprovarPedidoDePagamentoAction(db, dono, antigoBanco.id)) as Dado;
    const m8b = await movimentos(c8b);
    check("pedido antigo pela conta bancária: aprovar segue pagando pela conta", aprova8b.ok && m8b.length === 1 && m8b[0].bank_account_id === banco.id && m8b[0].manager_establishment_id === null, `${j(aprova8b)} ${j(m8b)}`);
    await limite(null);

    // ------------------------------------------------------------------ Seção 6
    console.log("Seção 6: estorno, chave repetida e período fechado");
    // Sem turno nenhum aberto na loja A: o estorno da gerência não pode depender dele.
    await prisma.cashSession.updateMany({ where: { tenant_id: t.id, establishment_id: lojaA }, data: { open_register_id: null, closed_at: new Date() } as Dado });
    await porGerenciaEm(500);
    const c9 = await titulo(200, `M272 C9 ${stamp}`);
    const p9 = await pagar(gestorA, { entry_ids: [c9], from: { manager_establishment_id: lojaA } });
    const gav9 = await gaveta();
    const estorno = (await Es.estornarBaixaAction(db, dono, p9.data?.payments?.[0]?.financial_payment_id, { reason: "Pago por engano", operation_key: chave("estorno") })) as Dado;
    const volta = (await movimentos(c9)).find((m) => m.direction === "entrada");
    check("estornar com o caixa fechado passa, sem pedir turno", estorno.ok === true, j(estorno));
    check("a volta é uma entrada na gerência, sem gaveta, caixa, turno nem conta", soNaGerencia(volta) && Number(volta?.amount) === 200 && volta?.origin === "estorno_baixa", j(volta));
    check("o saldo da gerência volta a R$ 500, a gaveta não muda e a conta reabre",
      (await gerencia()) === 50000 && (await gaveta()) === gav9 && (await status(c9)) === "pending", `${await gerencia()} ${await gaveta()}`);

    const c10 = await titulo(120, `M272 C10 ${stamp}`);
    const k10 = chave("repetida");
    const p10 = await pagar(gestorA, { entry_ids: [c10], from: { manager_establishment_id: lojaA }, operation_key: k10 });
    const r10 = await pagar(gestorA, { entry_ids: [c10], from: { manager_establishment_id: lojaA }, operation_key: k10 });
    check("a mesma chave com a mesma gerência devolve a mesma liquidação, sem pagar de novo",
      p10.ok && r10.ok && r10.data.replayed === true && r10.data.settlement_id === p10.data.settlement_id && r10.data.from.manager_establishment_id === lojaA &&
      r10.data.from.establishment_id === null && r10.data.origens?.[0]?.manager_establishment_id === lojaA && (await baixas(c10)).length === 1 && (await gerencia()) === 38000, `${j(p10)} ${j(r10)}`);
    const g10 = await pagar(gestorA, { entry_ids: [c10], from: { establishment_id: lojaA }, operation_key: k10 });
    check("a mesma chave com a GAVETA da mesma loja: 409 CONFLICT", !g10.ok && g10.code === "CONFLICT" && g10.status === 409, j(g10));

    // Desconto que quita: não há movimento, e a origem só fica na nota da liquidação.
    const c11 = await titulo(90, `M272 C11 ${stamp}`);
    const k11 = chave("desconto");
    const corpo11 = { entry_ids: [c11], valores: [{ entry_id: c11, amount: 0, discount: 90, discount_reason: "Acordo" }], operation_key: k11 };
    const p11 = await pagar(gestorA, { ...corpo11, from: { manager_establishment_id: lojaA } });
    const r11 = await pagar(gestorA, { ...corpo11, from: { manager_establishment_id: lojaA } });
    const g11 = await pagar(gestorA, { ...corpo11, from: { establishment_id: lojaA } });
    check("desconto que quita, sem movimento: a mesma gerência repete e a gaveta dá CONFLICT",
      p11.ok && (await movimentos(c11)).length === 0 && r11.ok && r11.data.replayed === true && !g11.ok && g11.code === "CONFLICT", `${j(p11)} ${j(r11)} ${j(g11)}`);

    const mesPassado = M.somarMeses(M.mesAtualEmBrasilia(), -1);
    await prisma.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empresa.id, month: M.textoDoMes(mesPassado), kind: "financeiro", closed_at: new Date(), snapshot: {} },
    });
    const noMesFechado = new Date(`${M.textoDoMes(mesPassado)}-15T15:00:00.000Z`);
    const c12 = await titulo(60, `M272 C12 ${stamp}`);
    const f12 = await pagar(gestorA, { entry_ids: [c12], from: { manager_establishment_id: lojaA }, paid_at: noMesFechado });
    const f12g = await pagar(gestorA, { entry_ids: [c12], from: { establishment_id: lojaA }, paid_at: noMesFechado });
    check("mês fechado: a mesma recusa que a gaveta dá (409 PERIODO_FECHADO em paid_at), sem pagar",
      !f12.ok && f12.code === "PERIODO_FECHADO" && f12.status === 409 && f12.field === "paid_at" && j(f12) === j(f12g) && (await baixas(c12)).length === 0, `${j(f12)} ${j(f12g)}`);
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.warn("limpeza:", e instanceof Error ? e.message.slice(0, 200) : e));
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M272: tudo certo" : `\n❌ M272: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
