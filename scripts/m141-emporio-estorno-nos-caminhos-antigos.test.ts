import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M141: Módulo 39 (Empório), Documento Mestre, Entrega 2a, Tarefa 3: estorno no lugar de apagar, e a conta
 * estornada por inteiro volta a se comportar como não paga (C9).
 * Roda: `npm run test:m141`
 *
 * Tudo pelas ROTAS onde existe rota (Request construído com token); o resto por action e prisma.
 *
 * Seção 1: compra paga e estornada por inteiro cancela (e a com baixa viva segue recusada).
 * Seção 2: conta avulsa paga e estornada corrige o valor, cancela, e entra no recálculo do mês.
 * Seção 3: despesa "Vendeu, Pagou" paga e estornada cancela junto com a venda.
 * Seção 4: venda cancelada com recebimento de fiado estornado (por inteiro e pela metade): a gaveta bate.
 * Seção 5: cheque que voltou vira estorno (a baixa fica), e o cheque cuja baixa já foi estornada é recusado.
 * Seção 6: o mesmo para o boleto que vai para o fiado.
 * Seção 7: a rota GET de pagamentos devolve `reverses_payment_id`, `reversed_at` e `settlement_id` (aditivo).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("↩️ M141: Módulo 39 (Empório), Documento Mestre, Entrega 2a: estorno nos caminhos que apagavam\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, code?: string) => r.status === status && (code === undefined || r.corpo?.error?.code === code);
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const emDias = (k: number) => new Date(new Date(`${hojeStr}T12:00:00Z`).getTime() + k * DIA).toISOString().slice(0, 10);
const meioDia = (dia: string) => new Date(`${dia}T12:00:00Z`);
const mesCorrente = hojeStr.slice(0, 7);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST", url: string, corpo?: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

const R = {
  pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
  receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
  estornar: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
  sales: () => import("@/app/api/v1/emporio/sales/route"),
  cancel: () => import("@/app/api/v1/emporio/sales/[id]/cancel/route"),
  ret: () => import("@/app/api/v1/emporio/checks/[id]/return/route"),
  toFiado: () => import("@/app/api/v1/emporio/boletos/[id]/to-fiado/route"),
  pagamentos: () => import("@/app/api/v1/financial-entries/[id]/payments/route"),
};

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { papelDeFixture } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cli = await import("@/lib/actions/emporio-clientes");
  const Desp = await import("@/lib/actions/emporio-despesas");
  const Compras = await import("@/lib/actions/emporio-compras");
  const { saldoDoCaixa } = await import("@/lib/actions/emporio-caixa");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  try {
    // ------------------------------------------------------------------ o mundo
    const t = await prisma.tenant.create({
      data: { name: `M141 ${stamp}`, document: `M141${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await (prisma as Dado).emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M141 own", email: `m141-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const owner = { id: u.id, role: "OWNER" as const };
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const db = prismaForTenant(t.id) as Dado;
    const l1 = await Cat.criarEstabelecimentoAction(db, owner, { name: "M141 Loja" });
    if (!l1.ok) throw new Error(`loja: ${j(l1)}`);
    const L = l1.data.id as string;
    const cat = await db.productCategory.create({ data: scoped({ name: "M141 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `M141 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, owner, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, owner, { establishment_id: L, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, owner, { establishment_id: L, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    await abrirTurnoDeTeste(db, owner, L);
    const caixa = (await db.cashRegister.findFirst({ where: { establishment_id: L, number: 1 } })) as Dado;
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const semNome = consumidor;
    const banco = (await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: "M141 Banco" } })).id;
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: banco, direction: "entrada", origin: "implantacao", amount: 100000, occurred_at: new Date() },
    });
    const centro = await centroDeDespesaDeTeste(db);
    const cliente = async (nome: string) => (await (prisma as Dado).emporioCustomer.create({ data: { tenant_id: t.id, name: `M141 ${nome}` } })).id as string;

    let seq = 0;
    const chave = (p: string) => `m141-${p}-${stamp}-${(seq += 1)}`;
    const vender = (cli: string | null, payments: Dado[]) => {
      const total = payments.reduce((s, p) => s + Number(p.amount), 0);
      return chamar(tok, R.sales, "POST", "emporio/sales", {
        operation_key: chave("venda"), establishment_id: L, cash_register_id: caixa.id,
        ...(cli ? { customer_id: cli } : {}),
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: total / 10 }],
        payments,
      });
    };
    const pagar = (entryId: string) => chamar(tok, R.pagar, "POST", "emporio/payables/pay", { entry_ids: [entryId], from: { bank_account_id: banco }, operation_key: chave("pag") });
    const estornar = (paymentId: string, corpo: Dado = {}) =>
      chamar(tok, R.estornar, "POST", `emporio/payments/${paymentId}/reverse`, { operation_key: chave("est"), reason: "Pagamento errado", ...corpo }, paymentId);
    const pagoLiq = async (entryId: string) => Number((await prisma.financialPayment.aggregate({ where: { entry_id: entryId }, _sum: { amount: true } }))._sum.amount ?? 0);
    const paymentIdDe = (r: Resp) => String(r.corpo.data?.payments?.[0]?.financial_payment_id);

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: compra paga e estornada por inteiro cancela");
    const compra = async (rotulo: string) => {
      const c = await Compras.criarCompraAction(db, owner, {
        operation_key: chave(`compra-${rotulo}`), establishment_id: L, purchased_at: new Date(), received: false,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 10, item_total: 100 }],
        payment: { kind: "a_prazo", due_date: meioDia(emDias(5)) },
      } as Dado);
      if (!c.ok) throw new Error(`compra: ${j(c)}`);
      const e = await prisma.financialEntry.findFirst({ where: { related_module: "emporio", related_id: c.data.id, tenant_id: t.id } });
      return { id: c.data.id as string, entry: e!.id };
    };
    const cp1 = await compra("a");
    const pgC1 = await pagar(cp1.entry);
    const idC1 = paymentIdDe(pgC1);
    check("preparação: a compra foi paga", pgC1.status === 201 && !!idC1, `${pgC1.status} ${j(pgC1.corpo)}`);
    const viva = await Compras.cancelarCompraAction(db, owner, cp1.id, { reason: "Teste" });
    check("compra com baixa viva: segue recusada (PURCHASE_HAS_PAYMENT)", !viva.ok && viva.code === "PURCHASE_HAS_PAYMENT", j(viva));
    const eC1 = await estornar(idC1);
    check("preparação: baixa estornada por inteiro", eC1.status === 201, `${eC1.status} ${j(eC1.corpo)}`);
    const canC1 = await Compras.cancelarCompraAction(db, owner, cp1.id, { reason: "Teste" });
    check("compra com a baixa estornada por inteiro: cancela", canC1.ok === true, j(canC1));
    check("a conta da compra ficou cancelada", (await prisma.financialEntry.findUnique({ where: { id: cp1.entry } }))?.status === "cancelled");
    check("a baixa e o estorno seguem no banco (nada apagado)", (await prisma.financialPayment.count({ where: { entry_id: cp1.entry } })) === 2);

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: conta avulsa estornada corrige, cancela e entra no recálculo");
    const avulsa = async (valor: number, nome: string) => {
      const r = await Desp.criarContaAvulsaAction(db, owner, {
        cost_center_id: centro, establishment_id: L, description: nome, amount: valor, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
      });
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const A1 = await avulsa(200, "Conta para corrigir");
    const pgA1 = await pagar(A1);
    const viva2 = await Desp.corrigirDespesaAction(db, owner, A1, { amount: 250 });
    check("conta com baixa viva: corrigir segue recusado (ENTRY_PAID)", !viva2.ok && viva2.code === "ENTRY_PAID", j(viva2));
    const viva3 = await Desp.cancelarContaAction(db, owner, { entry_id: A1, reason: "x" } as Dado);
    check("conta com baixa viva: cancelar segue recusado (ENTRY_HAS_PAYMENTS)", !viva3.ok && viva3.code === "ENTRY_HAS_PAYMENTS", j(viva3));
    await estornar(paymentIdDe(pgA1));
    check("preparação: o pago líquido é zero e a conta voltou a pendente", (await pagoLiq(A1)) === 0 && (await prisma.financialEntry.findUnique({ where: { id: A1 } }))?.status === "pending");
    const corr = await Desp.corrigirDespesaAction(db, owner, A1, { amount: 250 });
    check("conta estornada por inteiro: corrige o valor", corr.ok === true, j(corr));
    check("o valor novo foi gravado (250)", Number((await prisma.financialEntry.findUnique({ where: { id: A1 } }))?.amount) === 250);
    const A2 = await avulsa(80, "Conta para cancelar");
    await estornar(paymentIdDe(await pagar(A2)));
    const canA2 = await Desp.cancelarContaAction(db, owner, { entry_id: A2, reason: "Não vale mais" } as Dado);
    check("conta estornada por inteiro: cancela", canA2.ok === true, j(canA2));
    check("a conta ficou cancelada", (await prisma.financialEntry.findUnique({ where: { id: A2 } }))?.status === "cancelled");

    // Recálculo do mês: a ocorrência paga e estornada por inteiro não fecha o mês.
    await prisma.establishment.update({ where: { id: L }, data: { employees_count: 1 } });
    const nomeFixa = `M141 Rateio ${stamp}`;
    const fixa = await Desp.criarDespesaFixaAction(db, owner, {
      other_name: "Fornecedor de teste",
      name: nomeFixa, category: nomeFixa, amount: 1000, due_day: 28, split_kind: "funcionarios", starts_on: meioDia(`${mesCorrente}-01`),
    } as Dado);
    if (!fixa.ok) throw new Error(`fixa: ${j(fixa)}`);
    const tplId = String((fixa.data as Dado).id);
    const ocs = (await db.fixedExpenseOccurrence.findMany({ where: { template_id: tplId } })) as Dado[];
    const ocMes = ocs.find((o) => o.period.toISOString().slice(0, 7) === mesCorrente);
    const entFixa = String(ocMes?.financial_entry_id);
    const pgFixa = await pagar(entFixa);
    const outra = await Cat.criarEstabelecimentoAction(db, owner, { name: "M141 Loja 2" });
    if (!outra.ok) throw new Error(`loja 2: ${j(outra)}`);
    await prisma.establishment.update({ where: { id: outra.data.id }, data: { employees_count: 1 } });
    const fechado = await Desp.recalcularMesDaDespesaFixaAction(db, owner, tplId, { month: mesCorrente });
    check("ocorrência com baixa viva: o mês segue fechado (MES_FECHADO)", !fechado.ok && fechado.code === "MES_FECHADO", j(fechado));
    await estornar(paymentIdDe(pgFixa));
    const recalc = await Desp.recalcularMesDaDespesaFixaAction(db, owner, tplId, { month: mesCorrente });
    check("ocorrência estornada por inteiro: o mês recalcula", recalc.ok === true, j(recalc));
    check("a ocorrência antiga ficou cancelada", (await prisma.financialEntry.findUnique({ where: { id: entFixa } }))?.status === "cancelled");

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: despesa Vendeu, Pagou paga e estornada cancela com a venda");
    const regra = await Desp.criarRegraVariavelAction(db, owner, {
      establishment_id: L, name: "M141 Regra", kind: "percentual", value: 10, cost_center_id: centro,
    } as Dado);
    if (!regra.ok) throw new Error(`regra: ${j(regra)}`);
    const venda3 = await vender(semNome, [{ kind: "dinheiro", amount: 100 }]);
    const sale3 = String(venda3.corpo.data?.id);
    const sve3 = await prisma.saleVariableExpense.findMany({ where: { sale_id: sale3 } });
    check("preparação: a venda gerou a despesa variável", venda3.status === 201 && sve3.length >= 1 && !!sve3[0].financial_entry_id, `${venda3.status} ${j(venda3.corpo).slice(0, 200)}`);
    const entV = String(sve3[0]?.financial_entry_id);
    const pgV = await pagar(entV);
    await estornar(paymentIdDe(pgV));
    const canV = await chamar(tok, R.cancel, "POST", `emporio/sales/${sale3}/cancel`, { reason: "Teste" }, sale3);
    check("cancelar a venda: 200", canV.status === 200, `${canV.status} ${j(canV.corpo).slice(0, 200)}`);
    check("a despesa paga e estornada por inteiro ficou cancelada", (await prisma.financialEntry.findUnique({ where: { id: entV } }))?.status === "cancelled");

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: venda cancelada com recebimento de fiado estornado");
    const fiado = async (nome: string, valor: number) => {
      const cli = await cliente(nome);
      const v = await vender(cli, [{ kind: "fiado", amount: valor }]);
      if (v.status !== 201) throw new Error(`venda fiado: ${v.status} ${j(v.corpo).slice(0, 300)}`);
      return { cli, sale: String(v.corpo.data.id) };
    };
    const receber = (cli: string, valor: number) =>
      chamar(tok, R.receber, "POST", "emporio/receivables/receive", {
        customer_id: cli, establishment_id: L, operation_key: chave("rec"), amount: valor, kind: "dinheiro", cash_register_id: caixa.id,
      });
    const f1 = await fiado("Fiado inteiro", 100);
    const g1 = await saldoDoCaixa(db, caixa.id);
    const r1 = await receber(f1.cli, 100);
    const idR1 = String(r1.corpo.data?.parts?.[0]?.financial_payment_id);
    check("preparação: recebeu 100 do fiado (a gaveta subiu 100)", r1.status === 201 && (await saldoDoCaixa(db, caixa.id)) === g1 + 10000, `${r1.status} ${j(r1.corpo).slice(0, 200)}`);
    const er1 = await estornar(idR1);
    check("preparação: estornou o recebimento por inteiro (a gaveta voltou)", er1.status === 201 && (await saldoDoCaixa(db, caixa.id)) === g1, `${er1.status}`);
    const c1 = await chamar(tok, R.cancel, "POST", `emporio/sales/${f1.sale}/cancel`, { reason: "Teste" }, f1.sale);
    check("cancelar a venda: 200", c1.status === 200, `${c1.status} ${j(c1.corpo).slice(0, 200)}`);
    check("a gaveta continua exatamente onde estava (o dinheiro devolvido UMA vez)", (await saldoDoCaixa(db, caixa.id)) === g1, `${await saldoDoCaixa(db, caixa.id)} vs ${g1}`);
    check("o cancelamento não gravou saída nenhuma para a venda", (await prisma.cashMovement.count({ where: { sale_id: f1.sale, origin: "cancelamento_venda" } })) === 0);

    const f2 = await fiado("Fiado pela metade", 100);
    const g2 = await saldoDoCaixa(db, caixa.id);
    const r2 = await receber(f2.cli, 100);
    const idR2 = String(r2.corpo.data?.parts?.[0]?.financial_payment_id);
    const er2 = await estornar(idR2, { amount: 40 });
    check("preparação: recebeu 100 e estornou 40 (a gaveta ficou com 60 a mais)", r2.status === 201 && er2.status === 201 && (await saldoDoCaixa(db, caixa.id)) === g2 + 6000, `${r2.status} ${er2.status}`);
    const c2 = await chamar(tok, R.cancel, "POST", `emporio/sales/${f2.sale}/cancel`, { reason: "Teste" }, f2.sale);
    check("cancelar a venda: 200", c2.status === 200, `${c2.status} ${j(c2.corpo).slice(0, 200)}`);
    check("a gaveta voltou ao ponto de partida (devolveu só os 60 vivos)", (await saldoDoCaixa(db, caixa.id)) === g2, `${await saldoDoCaixa(db, caixa.id)} vs ${g2}`);
    const saidas = await prisma.cashMovement.findMany({ where: { sale_id: f2.sale, origin: "cancelamento_venda" } });
    check("uma única saída de cancelamento, de 60", saidas.length === 1 && Number(saidas[0].amount) === 60, j(saidas));

    // ------------------------------------------------------------------ Seção 5
    console.log("\nSeção 5: cheque que voltou vira estorno");
    const vc = await vender(await cliente("Cheque"), [{ kind: "cheque", amount: 100, check: { number: "9001", bank: "Sicredi", good_for: emDias(10), holder_name: "Titular M141" } }]);
    if (vc.status !== 201) throw new Error(`venda cheque: ${vc.status} ${j(vc.corpo).slice(0, 300)}`);
    const cheque = (await prisma.emporioCheck.findFirst({ where: { sale_id: String(vc.corpo.data.id) } }))!;
    const baixaCh = await prisma.financialPayment.findUnique({ where: { id: String(cheque.financial_payment_id) } });
    check("preparação: o cheque tem a baixa da venda", !!baixaCh && Number(baixaCh.amount) === 100);
    const volta = await chamar(tok, R.ret, "POST", `emporio/checks/${cheque.id}/return`, { reason: "sem fundos" }, cheque.id);
    check("cheque voltou: 200", volta.status === 200, `${volta.status} ${j(volta.corpo).slice(0, 200)}`);
    const entCh = baixaCh!.entry_id;
    const todasCh = await prisma.financialPayment.findMany({ where: { entry_id: entCh }, orderBy: { created_at: "asc" } });
    check("a baixa original FICA, com reversed_at, e há uma negativa ligada a ela", todasCh.length === 2 && todasCh[0].id === baixaCh!.id && todasCh[0].reversed_at !== null && Number(todasCh[1].amount) === -100 && todasCh[1].reverses_payment_id === baixaCh!.id, j(todasCh));
    check("a dívida voltou: pago líquido 0 e o lançamento pendente", (await pagoLiq(entCh)) === 0 && (await prisma.financialEntry.findUnique({ where: { id: entCh } }))?.status === "pending");
    check("nenhum CashMovement de estorno (cheque não mexeu em dinheiro)", (await prisma.cashMovement.count({ where: { financial_payment_id: { in: todasCh.map((p) => p.id) } } })) === 0);
    check("o Histórico registra o cheque devolvido e o estorno da baixa", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "cheque.devolvido", target_id: cheque.id } })) >= 1 && (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "baixa.estornar", target_id: entCh } })) === 1);
    check("o cheque ficou devolvido, sem ligação com a baixa", (await prisma.emporioCheck.findUnique({ where: { id: cheque.id } }))?.status === "devolvido");

    const vc2 = await vender(await cliente("Cheque 2"), [{ kind: "cheque", amount: 100, check: { number: "9002", bank: "Sicredi", good_for: emDias(10), holder_name: "Titular M141" } }]);
    const cheque2 = (await prisma.emporioCheck.findFirst({ where: { sale_id: String(vc2.corpo.data.id) } }))!;
    const baixaCh2 = (await prisma.financialPayment.findUnique({ where: { id: String(cheque2.financial_payment_id) } }))!;
    // A baixa do cheque já foi estornada (por fora): a original ganha a negativa e `reversed_at`.
    await prisma.financialPayment.create({
      data: { tenant_id: t.id, entry_id: baixaCh2.entry_id, amount: -100, paid_at: new Date(), method: baixaCh2.method, reverses_payment_id: baixaCh2.id, reversal_reason: "Já estornada" },
    });
    await prisma.financialPayment.update({ where: { id: baixaCh2.id }, data: { reversed_at: new Date() } });
    const volta2 = await chamar(tok, R.ret, "POST", `emporio/checks/${cheque2.id}/return`, { reason: "sem fundos" }, cheque2.id);
    check("cheque cuja baixa já foi estornada: 409 PAYMENT_ALREADY_REVERSED com mensagem clara", erroDe(volta2, 409, "PAYMENT_ALREADY_REVERSED") && /cheque/i.test(String(volta2.corpo?.error?.message)), `${volta2.status} ${j(volta2.corpo)}`);
    check("a recusa desfez tudo: o cheque segue recebido e nenhuma baixa nova", (await prisma.emporioCheck.findUnique({ where: { id: cheque2.id } }))?.status === "recebido" && (await prisma.financialPayment.count({ where: { entry_id: baixaCh2.entry_id } })) === 2);

    // ------------------------------------------------------------------ Seção 6
    console.log("\nSeção 6: boleto que vai para o fiado vira estorno");
    const vb = await vender(await cliente("Boleto"), [{ kind: "boleto", amount: 100, boleto: { due_on: emDias(10), number: "B-1" } }]);
    if (vb.status !== 201) throw new Error(`venda boleto: ${vb.status} ${j(vb.corpo).slice(0, 300)}`);
    const boleto = (await prisma.emporioBoleto.findFirst({ where: { sale_id: String(vb.corpo.data.id) } }))!;
    const baixaB = (await prisma.financialPayment.findUnique({ where: { id: String(boleto.financial_payment_id) } }))!;
    const vai = await chamar(tok, R.toFiado, "POST", `emporio/boletos/${boleto.id}/to-fiado`, { reason: "Cliente pediu" }, boleto.id);
    check("boleto para o fiado: 200", vai.status === 200, `${vai.status} ${j(vai.corpo).slice(0, 200)}`);
    const todasB = await prisma.financialPayment.findMany({ where: { entry_id: baixaB.entry_id }, orderBy: { created_at: "asc" } });
    check("a baixa original FICA, com reversed_at, e há uma negativa ligada a ela", todasB.length === 2 && todasB[0].reversed_at !== null && Number(todasB[1].amount) === -100 && todasB[1].reverses_payment_id === baixaB.id, j(todasB));
    check("a dívida voltou: pago líquido 0 e o lançamento pendente", (await pagoLiq(baixaB.entry_id)) === 0 && (await prisma.financialEntry.findUnique({ where: { id: baixaB.entry_id } }))?.status === "pending");
    check("o Histórico registra o boleto e o estorno da baixa", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "boleto.fiado", target_id: boleto.id } })) >= 1 && (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "baixa.estornar", target_id: baixaB.entry_id } })) === 1);

    const vb2 = await vender(await cliente("Boleto 2"), [{ kind: "boleto", amount: 100, boleto: { due_on: emDias(10), number: "B-2" } }]);
    const boleto2 = (await prisma.emporioBoleto.findFirst({ where: { sale_id: String(vb2.corpo.data.id) } }))!;
    const baixaB2 = (await prisma.financialPayment.findUnique({ where: { id: String(boleto2.financial_payment_id) } }))!;
    await prisma.financialPayment.create({
      data: { tenant_id: t.id, entry_id: baixaB2.entry_id, amount: -100, paid_at: new Date(), method: baixaB2.method, reverses_payment_id: baixaB2.id, reversal_reason: "Já estornada" },
    });
    await prisma.financialPayment.update({ where: { id: baixaB2.id }, data: { reversed_at: new Date() } });
    const vai2 = await chamar(tok, R.toFiado, "POST", `emporio/boletos/${boleto2.id}/to-fiado`, { reason: "Cliente pediu" }, boleto2.id);
    check("boleto cuja baixa já foi estornada: 409 PAYMENT_ALREADY_REVERSED com mensagem clara", erroDe(vai2, 409, "PAYMENT_ALREADY_REVERSED") && /boleto/i.test(String(vai2.corpo?.error?.message)), `${vai2.status} ${j(vai2.corpo)}`);
    check("a recusa desfez tudo: o boleto segue aberto e nenhuma baixa nova", (await prisma.emporioBoleto.findUnique({ where: { id: boleto2.id } }))?.status === "aberto" && (await prisma.financialPayment.count({ where: { entry_id: baixaB2.entry_id } })) === 2);

    // ------------------------------------------------------------------ Seção 7
    console.log("\nSeção 7: a rota de pagamentos do lançamento devolve os campos de estorno");
    const get = await chamar(tok, R.pagamentos, "GET", `financial-entries/${cp1.entry}/payments`, undefined, cp1.entry);
    const lista = (get.corpo.data ?? []) as Dado[];
    const orig = lista.find((p) => p.id === idC1);
    const neg = lista.find((p) => p.reverses_payment_id === idC1);
    check("GET 200 com as duas linhas", get.status === 200 && lista.length === 2, `${get.status} ${j(get.corpo).slice(0, 300)}`);
    check("a original traz reversed_at (ISO) e reverses_payment_id nulo", !!orig && typeof orig.reversed_at === "string" && orig.reverses_payment_id === null, j(orig));
    check("a negativa traz reverses_payment_id, valor -100 e settlement_id", !!neg && neg.amount === -100 && neg.reversed_at === null && typeof neg.settlement_id === "string", j(neg));

    // ------------------------------------------------------------------ Seção 8
    console.log("\nSeção 8: cancelar a venda não cancela o frete com baixa viva (a taxa de cartão nasce paga e segue a regra da adquirente)");
    const { CATEGORIA_FRETE } = await import("@/lib/emporio/frete");
    const { CATEGORIA_TAXAS_CARTAO } = await import("@/lib/emporio/cartao");
    const contaDaVenda = async (sale: string, category: string, valor: number, pagoParcial: number) => {
      const e = await prisma.financialEntry.create({
        data: { tenant_id: t.id, entry_type: "expense", category, amount: valor, related_module: "emporio", related_id: sale, status: "pending", establishment_id: L, due_date: new Date() },
      });
      if (pagoParcial > 0) {
        await prisma.financialPayment.create({ data: { tenant_id: t.id, entry_id: e.id, amount: pagoParcial, paid_at: new Date(), method: "pix" } });
      }
      return e.id;
    };
    const statusDe = async (id: string) => (await prisma.financialEntry.findUnique({ where: { id } }))?.status;
    const v8 = await vender(semNome, [{ kind: "dinheiro", amount: 100 }]);
    const sale8 = String(v8.corpo.data?.id);
    const frete40 = await contaDaVenda(sale8, CATEGORIA_FRETE, 100, 40);
    const c8 = await chamar(tok, R.cancel, "POST", `emporio/sales/${sale8}/cancel`, { reason: "Teste" }, sale8);
    check("cancelar a venda: 200", c8.status === 200, `${c8.status} ${j(c8.corpo).slice(0, 200)}`);
    check("o frete com R$ 40 pagos NÃO foi cancelado e segue com 40 pagos", (await statusDe(frete40)) === "pending" && (await pagoLiq(frete40)) === 40, `${await statusDe(frete40)} ${await pagoLiq(frete40)}`);
    const v8b = await vender(semNome, [{ kind: "dinheiro", amount: 100 }]);
    const sale8b = String(v8b.corpo.data?.id);
    const frete0 = await contaDaVenda(sale8b, CATEGORIA_FRETE, 100, 0);
    const taxa0 = await contaDaVenda(sale8b, CATEGORIA_TAXAS_CARTAO, 10, 0);
    const c8b = await chamar(tok, R.cancel, "POST", `emporio/sales/${sale8b}/cancel`, { reason: "Teste" }, sale8b);
    check("venda com frete e taxa sem pagamento: 200 e os dois são cancelados", c8b.status === 200 && (await statusDe(frete0)) === "cancelled" && (await statusDe(taxa0)) === "cancelled", `${c8b.status} ${await statusDe(frete0)} ${await statusDe(taxa0)}`);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M141 (Módulo 39, Empório): estorno nos caminhos antigos passou." : `\n❌ M141 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
