import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M142: Módulo 39 (Empório), Documento Mestre, Entrega 2b: encargos e desconto na baixa, e os leitores de dinheiro (servidor).
 * Roda: `npm run test:m142`
 *
 * Tudo pelas ROTAS (Request construído com token); os dados de apoio por action ou prisma.
 *
 * Seção 1: o teste B do documento do cliente: a receber de 10.000, recebe 4.000 com desconto de 500 (principal 4.500,
 *   dinheiro 4.000, saldo 5.500) e o estorno devolve os 4.000 e restaura os 4.500. A API devolve principal, encargos,
 *   desconto e dinheiro (C11). Estorno parcial de baixa com desconto recusa.
 * Seção 2: o desconto não passa do aberto (C12) e o desconto que quita sem dinheiro exige motivo.
 * Seção 3: juros e multa aumentam o dinheiro e não o principal.
 * Seção 4: pagar com desconto obtido (dinheiro menor que o principal), chave repetida, o "Pago" do período e o estorno.
 * Seção 5: devolução em dinheiro: o teto é o dinheiro que entrou, não o principal.
 * Seção 6: o Resultado da Loja (C13): desconto dado, desconto obtido, juros e multas recebidos e pagos, líquidos de estorno,
 *   por loja e na visão somada; e o "Recebido" e a lista de recebimentos do cliente, que mostram o dinheiro.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💸 M142: Módulo 39 (Empório), Documento Mestre, Entrega 2b: encargos e desconto na baixa\n");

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
const chave = (p: string) => `m142-${p}-${stamp}-${(seq += 1)}`;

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

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const V = await import("@/lib/actions/emporio-vendas");
  const { criarContaAvulsaAction, resumoDoAPagarAction } = await import("@/lib/actions/emporio-despesas");
  const { saldosDasContas, saldoDoCaixa } = await import("@/lib/actions/emporio-caixa");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    estornar: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
    devolver: () => import("@/app/api/v1/emporio/sales/[id]/return/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M142 A ${stamp}`, document: `M142A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: "Loja M142" } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M142 own", email: `m142-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const cat = await db.productCategory.create({ data: scoped({ name: `M142 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M142 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const contaR = await Cx.criarContaAction(db, ator, { name: `M142 Conta ${stamp}`, bank: "Banco M142" });
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const B1 = contaR.data.id as string;
    const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: B1, amount: 5000 });
    if (!sb.ok) throw new Error(`saldo inicial: ${j(sb)}`);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const reg = caixa.id as string;
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, establishment_id: loja.id, cash_register_id: reg, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
    });
    await abrirTurnoDeTeste(db, ator, loja.id);
    const centro = await centroDeDespesaDeTeste(db);

    const saldoConta = async (id: string) => (await saldosDasContas(db)).get(id) ?? 0;
    const pagoPrincipal = async (entryId: string) =>
      Number((await prisma.financialPayment.aggregate({ where: { entry_id: entryId }, _sum: { amount: true } }))._sum.amount ?? 0);

    // Fiado de `valor` reais (preço 10 o quilo), pela venda de verdade.
    const fiado = async (nome: string, valor: number) => {
      const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M142 ${nome}` } });
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: reg, customer_id: cliente.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
        payments: [{ kind: "fiado", amount: valor, due_date: new Date(Date.now() + 5 * DIA) }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const vendaId = (r.data as Dado).id as string;
      const entry = await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_module: "emporio", related_id: vendaId, entry_type: "income" } });
      return { cliente, vendaId, entry: entry as NonNullable<typeof entry> };
    };
    const receber = (clienteId: string, corpo: Dado) =>
      chamar(tok, R.receber, "POST", "emporio/receivables/receive", { customer_id: clienteId, establishment_id: loja.id, kind: "pix", bank_account_id: B1, ...corpo });
    const estornar = (paymentId: string, corpo: Dado) =>
      chamar(tok, R.estornar, "POST", `emporio/payments/${paymentId}/reverse`, corpo, paymentId);
    const pagar = (corpo: Dado) => chamar(tok, R.pagar, "POST", "emporio/payables/pay", { from: { bank_account_id: B1 }, ...corpo });
    const titulo = async (valor: number, descricao: string) => {
      const r = await criarContaAvulsaAction(db, ator, {
        cost_center_id: centro, establishment_id: loja.id, description: descricao, amount: valor, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
      });
      if (!r.ok) throw new Error(`titulo: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: o teste B do documento (10.000, recebe 4.000 com desconto de 500)");
    const F1 = await fiado("Teste B", 10000);
    const sIni = await saldoConta(B1);
    const k1 = chave("r");
    const r1 = await receber(F1.cliente.id, {
      operation_key: k1, amount: 4000, valores: [{ entry_id: F1.entry.id, discount: 500, discount_reason: "Combinado no balcão" }],
    });
    const p1 = r1.corpo.data?.parts?.[0];
    check("receber 4.000 com desconto de 500: 201", r1.status === 201, `${r1.status} ${j(r1.corpo)}`);
    check(
      "a parte devolve principal 4.500, desconto 500 e dinheiro 4.000 (C11)",
      p1?.amount === 4500 && p1?.discount === 500 && p1?.interest === 0 && p1?.fine === 0 && p1?.other_charges === 0 && p1?.cash_amount === 4000,
      j(p1),
    );
    check(
      "o total devolve principal 4.500, encargos 0, desconto 500 e dinheiro 4.000",
      r1.corpo.data?.principal_amount === 4500 && r1.corpo.data?.charges_amount === 0 && r1.corpo.data?.discount_amount === 500 && r1.corpo.data?.cash_amount === 4000 && r1.corpo.data?.amount === 4000,
      j(r1.corpo.data),
    );
    const baixa1 = await prisma.financialPayment.findFirst({ where: { id: String(p1?.financial_payment_id) } });
    check("a baixa grava o PRINCIPAL 4.500, o desconto 500 e o motivo", Number(baixa1?.amount) === 4500 && Number(baixa1?.discount_amount) === 500 && baixa1?.discount_reason === "Combinado no balcão", j(baixa1));
    const mov1 = await prisma.cashMovement.findMany({ where: { financial_payment_id: baixa1?.id } });
    check("o movimento de caixa é de 4.000 (o dinheiro), uma entrada", mov1.length === 1 && Number(mov1[0].amount) === 4000 && mov1[0].direction === "entrada", j(mov1));
    check("a conta bancária ganhou 4.000", (await saldoConta(B1)) === sIni + 400000, String(await saldoConta(B1)));
    check("o saldo do título é 5.500 e ele segue pendente", (await pagoPrincipal(F1.entry.id)) === 4500 && (await prisma.financialEntry.findUnique({ where: { id: F1.entry.id } }))?.status === "pending");
    const r1b = await receber(F1.cliente.id, {
      operation_key: k1, amount: 4000, valores: [{ entry_id: F1.entry.id, discount: 500, discount_reason: "Combinado no balcão" }],
    });
    check(
      "a chave repetida devolve o mesmo recebimento (200) com os mesmos números, sem gravar de novo",
      r1b.status === 200 && r1b.corpo.data?.settlement_id === r1.corpo.data?.settlement_id && r1b.corpo.data?.principal_amount === 4500 && r1b.corpo.data?.cash_amount === 4000 &&
        (await prisma.financialPayment.count({ where: { entry_id: F1.entry.id } })) === 1,
      `${r1b.status} ${j(r1b.corpo)}`,
    );
    const parcial = await estornar(String(p1?.financial_payment_id), { operation_key: chave("e"), reason: "Parcial", amount: 1000 });
    check("estornar só 1.000 de uma baixa com desconto: 422 PARTIAL_REVERSAL_WITH_CHARGES no campo amount", erroDe(parcial, 422, "amount", "PARTIAL_REVERSAL_WITH_CHARGES"), `${parcial.status} ${j(parcial.corpo)}`);
    check("a recusa não gravou estorno", (await prisma.financialPayment.count({ where: { reverses_payment_id: baixa1?.id } })) === 0);
    const sAntesEst = await saldoConta(B1);
    const e1 = await estornar(String(p1?.financial_payment_id), { operation_key: chave("e"), reason: "Cliente voltou atrás" });
    check("estornar a baixa inteira: 201, o título volta aberto com 10.000 a receber", e1.status === 201 && e1.corpo.data?.reversals?.[0]?.amount === 4500 && e1.corpo.data?.reversals?.[0]?.cash_amount === 4000, `${e1.status} ${j(e1.corpo)}`);
    check("o principal voltou: pago líquido 0, título pendente", (await pagoPrincipal(F1.entry.id)) === 0 && (await prisma.financialEntry.findUnique({ where: { id: F1.entry.id } }))?.status === "pending");
    const movE1 = await prisma.cashMovement.findFirst({ where: { origin: "estorno_baixa", reverses_movement_id: mov1[0]?.id } });
    check("o inverso é uma saída de 4.000 (o dinheiro exato, não os 4.500)", movE1?.direction === "saida" && Number(movE1.amount) === 4000, j(movE1));
    check("a conta bancária devolveu os 4.000", (await saldoConta(B1)) === sAntesEst - 400000 && (await saldoConta(B1)) === sIni);
    const neg1 = await prisma.financialPayment.findFirst({ where: { reverses_payment_id: baixa1?.id } });
    check("a baixa do estorno é -4.500 e a original ganhou reversed_at", Number(neg1?.amount) === -4500 && (await prisma.financialPayment.findUnique({ where: { id: baixa1?.id } }))?.reversed_at !== null, j(neg1));
    check("o Histórico registrou o recebimento e o estorno", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "fiado.receber", target_id: F1.cliente.id } })) >= 1 && (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "baixa.estornar", target_id: F1.entry.id } })) === 1);

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: o desconto não passa do aberto; o que quita sem dinheiro exige motivo");
    const F2 = await fiado("Desconto grande", 100);
    const d1 = await receber(F2.cliente.id, { operation_key: chave("r"), amount: 10, valores: [{ entry_id: F2.entry.id, discount: 150, discount_reason: "Exagero" }] });
    check("desconto de 150 num título de 100: 422 DISCOUNT_EXCEEDS_OPEN no campo discount", erroDe(d1, 422, "discount", "DISCOUNT_EXCEEDS_OPEN"), `${d1.status} ${j(d1.corpo)}`);
    check("a recusa não gravou baixa", (await prisma.financialPayment.count({ where: { entry_id: F2.entry.id } })) === 0);
    const dNeg = await receber(F2.cliente.id, { operation_key: chave("r"), amount: 10, valores: [{ entry_id: F2.entry.id, discount: -5 }] });
    check("desconto negativo: 422 no campo discount", erroDe(dNeg, 422, "discount"), `${dNeg.status} ${j(dNeg.corpo)}`);
    const semMotivo = await receber(F2.cliente.id, { operation_key: chave("r"), amount: 0, valores: [{ entry_id: F2.entry.id, discount: 100 }] });
    check("desconto que quita sem dinheiro e sem motivo: 422 DISCOUNT_REASON_REQUIRED no campo discount_reason", erroDe(semMotivo, 422, "discount_reason", "DISCOUNT_REASON_REQUIRED"), `${semMotivo.status} ${j(semMotivo.corpo)}`);
    const zero = await receber(F2.cliente.id, { operation_key: chave("r"), amount: 0, valores: [{ entry_id: F2.entry.id, discount: 100, discount_reason: "Perdoou a dívida" }] });
    check("com motivo, quita com dinheiro 0: 201, principal 100 e dinheiro 0", zero.status === 201 && zero.corpo.data?.principal_amount === 100 && zero.corpo.data?.cash_amount === 0 && zero.corpo.data?.parts?.[0]?.cash_amount === 0, `${zero.status} ${j(zero.corpo)}`);
    check("o título quitou e nenhum movimento de caixa foi gravado", (await prisma.financialEntry.findUnique({ where: { id: F2.entry.id } }))?.status === "paid" &&
      (await prisma.cashMovement.count({ where: { financial_payment: { entry_id: F2.entry.id } } })) === 0);
    const idZero = String(zero.corpo.data?.parts?.[0]?.financial_payment_id);
    const eZero = await estornar(idZero, { operation_key: chave("e"), reason: "Perdão desfeito" });
    check("estornar a baixa de dinheiro 0: 201, o título volta aberto sem mexer em caixa", eZero.status === 201 && (await pagoPrincipal(F2.entry.id)) === 0 &&
      (await prisma.cashMovement.count({ where: { financial_payment: { entry_id: F2.entry.id } } })) === 0, `${eZero.status} ${j(eZero.corpo)}`);
    const zeroRep = await receber(F2.cliente.id, { operation_key: chave("r"), amount: 0, valores: [] });
    check("sem desconto, valor 0 segue 422 no campo amount", erroDe(zeroRep, 422, "amount"), `${zeroRep.status} ${j(zeroRep.corpo)}`);

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: juros e multa aumentam o dinheiro, não o principal");
    const F3 = await fiado("Juros e multa", 100);
    const sJ = await saldoConta(B1);
    const j1 = await receber(F3.cliente.id, { operation_key: chave("r"), amount: 112, valores: [{ entry_id: F3.entry.id, interest: 10, fine: 2 }] });
    const pj = j1.corpo.data?.parts?.[0];
    check("receber 112 com juros 10 e multa 2: 201, principal 100, dinheiro 112", j1.status === 201 && pj?.amount === 100 && pj?.interest === 10 && pj?.fine === 2 && pj?.cash_amount === 112, `${j1.status} ${j(j1.corpo)}`);
    check("o total: principal 100, encargos 12, desconto 0, dinheiro 112", j1.corpo.data?.principal_amount === 100 && j1.corpo.data?.charges_amount === 12 && j1.corpo.data?.discount_amount === 0 && j1.corpo.data?.cash_amount === 112, j(j1.corpo.data));
    check("o título quitou pelo principal e o movimento é de 112", (await prisma.financialEntry.findUnique({ where: { id: F3.entry.id } }))?.status === "paid" &&
      (await pagoPrincipal(F3.entry.id)) === 100 && (await saldoConta(B1)) === sJ + 11200);
    const j2 = await receber(F3.cliente.id, { operation_key: chave("r"), amount: 50, valores: [{ entry_id: F3.entry.id, interest: 10 }] });
    check("título já quitado com encargos: 404 no campo entry_id", erroDe(j2, 404, "entry_id"), `${j2.status} ${j(j2.corpo)}`);
    const eJ = await estornar(String(pj?.financial_payment_id), { operation_key: chave("e"), reason: "Juros indevidos" });
    check("estornar a baixa com juros devolve os 112 e restaura os 100", eJ.status === 201 && (await saldoConta(B1)) === sJ && (await pagoPrincipal(F3.entry.id)) === 0, `${eJ.status} ${j(eJ.corpo)}`);

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: pagar com desconto obtido");
    const E1 = await titulo(1000, "Fornecedor com desconto");
    const antesPago = await resumoDoAPagarAction(db, ator, {});
    const sP = await saldoConta(B1);
    const kP = chave("p");
    const valoresP = [{ entry_id: E1, amount: 900, discount: 100, discount_reason: "Desconto por pagar antes" }];
    const pg1 = await pagar({ entry_ids: [E1], valores: valoresP, operation_key: kP });
    const pp = pg1.corpo.data?.payments?.[0];
    check("pagar 900 com desconto de 100 num título de 1.000: 201, principal 1.000, dinheiro 900, liquidada", pg1.status === 201 && pp?.amount === 1000 && pp?.discount === 100 && pp?.cash_amount === 900 && pp?.situation === "liquidada" && pp?.balance === 0, `${pg1.status} ${j(pg1.corpo)}`);
    check("o total: dinheiro 900, principal 1.000, desconto 100", pg1.corpo.data?.total === 900 && pg1.corpo.data?.principal_total === 1000 && pg1.corpo.data?.discount_total === 100 && pg1.corpo.data?.charges_total === 0, j(pg1.corpo.data));
    check("a conta saiu 900 e a despesa está paga", (await saldoConta(B1)) === sP - 90000 && (await prisma.financialEntry.findUnique({ where: { id: E1 } }))?.status === "paid");
    const pg1b = await pagar({ entry_ids: [E1], valores: valoresP, operation_key: kP });
    check("chave repetida com o mesmo conteúdo: devolve a liquidação gravada, com os mesmos números", pg1b.corpo.data?.replayed === true && pg1b.corpo.data?.settlement_id === pg1.corpo.data?.settlement_id && pg1b.corpo.data?.total === 900 && pg1b.corpo.data?.payments?.[0]?.discount === 100, `${pg1b.status} ${j(pg1b.corpo)}`);
    const pg1c = await pagar({ entry_ids: [E1], valores: [{ entry_id: E1, amount: 900, discount: 50, discount_reason: "Outro" }], operation_key: kP });
    check("mesma chave com OUTRO desconto: 409 CONFLICT em operation_key", erroDe(pg1c, 409, "operation_key", "CONFLICT"), `${pg1c.status} ${j(pg1c.corpo)}`);
    const depoisPago = await resumoDoAPagarAction(db, ator, {});
    check(
      "o 'Pago' do período soma o dinheiro que saiu (900), não o principal (1.000)",
      antesPago.ok && depoisPago.ok && Math.round((depoisPago.data.summary.paid.total - antesPago.data.summary.paid.total) * 100) === 90000,
      antesPago.ok && depoisPago.ok ? `${antesPago.data.summary.paid.total} -> ${depoisPago.data.summary.paid.total}` : "falha",
    );
    const E2 = await titulo(500, "Desconto maior que a conta");
    const pgBig = await pagar({ entry_ids: [E2], valores: [{ entry_id: E2, amount: 10, discount: 600, discount_reason: "Exagero" }] });
    check("desconto de 600 numa conta de 500: 422 DISCOUNT_EXCEEDS_OPEN no campo discount", erroDe(pgBig, 422, "discount", "DISCOUNT_EXCEEDS_OPEN"), `${pgBig.status} ${j(pgBig.corpo)}`);
    const pgAcima = await pagar({ entry_ids: [E2], valores: [{ entry_id: E2, amount: 600, discount: 50, discount_reason: "x" }] });
    check("dinheiro acima do que a conta pede depois do desconto: 422 AMOUNT_EXCEEDS_OPEN", erroDe(pgAcima, 422, "valores", "AMOUNT_EXCEEDS_OPEN"), `${pgAcima.status} ${j(pgAcima.corpo)}`);
    const pgSem = await pagar({ entry_ids: [E2], valores: [{ entry_id: E2, amount: 0, discount: 500 }] });
    check("desconto que quita sem dinheiro e sem motivo: 422 DISCOUNT_REASON_REQUIRED", erroDe(pgSem, 422, "discount_reason", "DISCOUNT_REASON_REQUIRED"), `${pgSem.status} ${j(pgSem.corpo)}`);
    check("as recusas não gravaram baixa", (await prisma.financialPayment.count({ where: { entry_id: E2 } })) === 0);
    const pgJuros = await pagar({ entry_ids: [E2], valores: [{ entry_id: E2, amount: 520, interest: 20 }] });
    check("pagar com juros: 201, principal 500, dinheiro 520", pgJuros.status === 201 && pgJuros.corpo.data?.payments?.[0]?.amount === 500 && pgJuros.corpo.data?.payments?.[0]?.cash_amount === 520, `${pgJuros.status} ${j(pgJuros.corpo)}`);
    const sAntesEstP = await saldoConta(B1);
    const eP = await estornar(String(pp?.financial_payment_id), { operation_key: chave("e"), reason: "Pagamento errado" });
    check("estornar o pagamento com desconto: 201, a conta recebe os 900 de volta", eP.status === 201 && (await saldoConta(B1)) === sAntesEstP + 90000, `${eP.status} ${j(eP.corpo)}`);
    check("a despesa voltou a pendente com 1.000 em aberto", (await pagoPrincipal(E1)) === 0 && (await prisma.financialEntry.findUnique({ where: { id: E1 } }))?.status === "pending");
    const movP = await prisma.cashMovement.findFirst({ where: { origin: "estorno_baixa", financial_payment: { entry_id: E1 } } });
    check("o inverso é uma entrada de 900 (o dinheiro)", movP?.direction === "entrada" && Number(movP.amount) === 900, j(movP));
    const depoisEst = await resumoDoAPagarAction(db, ator, {});
    check(
      "depois do estorno o 'Pago' do período volta ao de antes mais os 520 dos juros",
      antesPago.ok && depoisEst.ok && Math.round((depoisEst.data.summary.paid.total - antesPago.data.summary.paid.total) * 100) === 52000,
      antesPago.ok && depoisEst.ok ? `${antesPago.data.summary.paid.total} -> ${depoisEst.data.summary.paid.total}` : "falha",
    );

    // ------------------------------------------------------------------ Seção 5
    console.log("\nSeção 5: devolução em dinheiro: o teto é o dinheiro que entrou");
    const F5 = await fiado("Devolução", 100);
    const r5 = await receber(F5.cliente.id, { operation_key: chave("r"), amount: 40, valores: [{ entry_id: F5.entry.id, discount: 10, discount_reason: "Combinado" }] });
    check("(fixture) receber 40 com desconto de 10: principal 50, dinheiro 40", r5.status === 201 && r5.corpo.data?.principal_amount === 50 && r5.corpo.data?.cash_amount === 40, `${r5.status} ${j(r5.corpo)}`);
    const item5 = await prisma.emporioSaleItem.findFirst({ where: { sale_id: F5.vendaId } });
    const devolver = (qty: number) =>
      chamar(tok, R.devolver, "POST", `emporio/sales/${F5.vendaId}/return`,
        { operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: reg, items: [{ sale_item_id: item5?.id, quantity: qty }] }, F5.vendaId);
    const dv1 = await devolver(5);
    check("devolver R$ 50 em dinheiro (o principal pago): 422 no campo amount, entrou só R$ 40", erroDe(dv1, 422, "amount") && /40,00/.test(String(dv1.corpo?.error?.message)), `${dv1.status} ${j(dv1.corpo)}`);
    const gAntes = await saldoDoCaixa(db, reg);
    const dv2 = await devolver(4);
    check("devolver R$ 40 em dinheiro (o que entrou): aceito", dv2.status >= 200 && dv2.status < 300, `${dv2.status} ${j(dv2.corpo)}`);
    check("a gaveta pagou os 40", (await saldoDoCaixa(db, reg)) === gAntes - 4000, `${gAntes} -> ${await saldoDoCaixa(db, reg)}`);
    const dv3 = await devolver(1);
    check("mais R$ 10 em dinheiro: 422, o dinheiro que entrou já voltou", erroDe(dv3, 422, "amount"), `${dv3.status} ${j(dv3.corpo)}`);

    // ------------------------------------------------------------------ Seção 6
    console.log("\nSeção 6: o Resultado da Loja (C13) e os leitores de dinheiro do cliente");
    const Res = await import("@/lib/actions/emporio-resultado");
    const { mesAtualEmBrasilia, textoDoMes } = await import("@/lib/emporio/mes");
    const mesR = textoDoMes(mesAtualEmBrasilia());
    const resultadoDe = async (id: string) => {
      const r = await Res.resultadoDaLojaAction(db, ator, { establishment_id: id, month: mesR });
      if (!r.ok) throw new Error(`resultado: ${j(r)}`);
      return r.data;
    };
    const cent = (n: number) => Math.round(n * 100);
    const linhas = (r: Dado) => [cent(r.discount_given), cent(r.charges_received), cent(r.discount_obtained), cent(r.charges_paid)];
    const delta = (a: Dado, b: Dado) => linhas(b).map((x, i) => x - linhas(a)[i]);
    const antesLoja = await resultadoDe(loja.id);
    const antesTodas = await resultadoDe(Res.TODAS_AS_LOJAS);

    const Ra = await fiado("Resultado desconto", 1000);
    const Rb = await fiado("Resultado juros", 100);
    const Rc = await fiado("Resultado comum", 50);
    const ra = await receber(Ra.cliente.id, { operation_key: chave("r"), amount: 500, valores: [{ entry_id: Ra.entry.id, discount: 500, discount_reason: "Combinado" }] });
    const rb = await receber(Rb.cliente.id, { operation_key: chave("r"), amount: 130, valores: [{ entry_id: Rb.entry.id, interest: 30 }] });
    const rc = await receber(Rc.cliente.id, { operation_key: chave("r"), amount: 50, valores: [{ entry_id: Rc.entry.id }] });
    check("os três recebimentos de preparação: 201", ra.status === 201 && rb.status === 201 && rc.status === 201, `${ra.status} ${rb.status} ${rc.status}`);
    const Pa = await titulo(1000, "Resultado: desconto obtido");
    const Pb = await titulo(100, "Resultado: multa paga");
    const pa = await pagar({ entry_ids: [Pa], valores: [{ entry_id: Pa, amount: 980, discount: 20, discount_reason: "Antecipou" }] });
    const pb = await pagar({ entry_ids: [Pb], valores: [{ entry_id: Pb, amount: 110, fine: 10 }] });
    check("os dois pagamentos de preparação: 201", pa.status === 201 && pb.status === 201, `${pa.status} ${pb.status}`);

    const depoisLoja = await resultadoDe(loja.id);
    const depoisTodas = await resultadoDe(Res.TODAS_AS_LOJAS);
    check(
      "as quatro linhas da loja mostram 500, 30, 20 e 10 (desconto dado, juros recebidos, desconto obtido, multa paga); a baixa comum não mexe",
      j(delta(antesLoja, depoisLoja)) === j([50000, 3000, 2000, 1000]),
      j(delta(antesLoja, depoisLoja)),
    );
    check("na visão 'Todas as lojas' as quatro linhas são as mesmas", j(delta(antesTodas, depoisTodas)) === j([50000, 3000, 2000, 1000]), j(delta(antesTodas, depoisTodas)));
    const linhaDaLoja = depoisTodas.stores?.find((s: Dado) => s.establishment_id === loja.id);
    check("a linha da loja dentro da visão somada traz as mesmas quatro", !!linhaDaLoja && j(linhas(linhaDaLoja)) === j(linhas(depoisLoja)));
    const efeito = (a: Dado, b: Dado) => cent(b.result) - cent(a.result) - (cent(b.margin) - cent(a.margin));
    check("o resultado muda por -500 +30 +20 -10 = -460, além da margem das vendas", efeito(antesLoja, depoisLoja) === -46000, String(efeito(antesLoja, depoisLoja)));
    check("e o mesmo na visão somada", efeito(antesTodas, depoisTodas) === -46000, String(efeito(antesTodas, depoisTodas)));

    // Os leitores de dinheiro do Empório que importam aqui já leem o `CashMovement` (o "Recebido" do cliente e a lista de
    // recebimentos) ou o dinheiro da baixa: o "Recebido" depois do recebimento com desconto e do estorno.
    const Cli = await import("@/lib/actions/emporio-clientes");
    const fichaA = await Cli.lerFicha(db, ator, Ra.cliente.id, 10);
    const listaA = await Cli.listarRecebimentosDoClienteAction(db, ator, Ra.cliente.id);
    check(
      "o 'Recebido' do cliente depois do recebimento com desconto é o dinheiro (500), não o principal (1.000)",
      fichaA.ok && Math.round(fichaA.data.resumo.recebido * 100) === 50000,
      fichaA.ok ? String(fichaA.data.resumo.recebido) : j(fichaA),
    );
    check(
      "a lista de recebimentos do cliente mostra o dinheiro (500) e soma o mesmo que o cartão",
      listaA.ok && listaA.data.items.length === 1 && Math.round(listaA.data.items[0].amount * 100) === 50000,
      listaA.ok ? j(listaA.data.items.map((i) => i.amount)) : j(listaA),
    );
    const fichaB = await Cli.lerFicha(db, ator, Rb.cliente.id, 10);
    check("o 'Recebido' do cliente com juros é o dinheiro (130)", fichaB.ok && Math.round(fichaB.data.resumo.recebido * 100) === 13000, fichaB.ok ? String(fichaB.data.resumo.recebido) : j(fichaB));

    // C32: a ficha precisa saber quando a baixa só se estorna inteira (desconto ou encargos).
    const soInteira = async (clienteId: string) => {
      const r = await Cli.listarRecebimentosDoClienteAction(db, ator, clienteId);
      return r.ok ? (r.data.items as Dado[]).map((i) => i.reversal_must_be_whole) : r;
    };
    const comDesconto = await soInteira(Ra.cliente.id);
    check("C32: a baixa com desconto vem com reversal_must_be_whole true", j(comDesconto) === "[true]", j(comDesconto));
    const comJuros = await soInteira(Rb.cliente.id);
    check("C32: a baixa com encargos também vem com true", j(comJuros) === "[true]", j(comJuros));
    const simples = await soInteira(Rc.cliente.id);
    check("C32: a baixa simples vem com false", j(simples) === "[false]", j(simples));

    const eRb = await estornar(String(rb.corpo.data?.parts?.[0]?.financial_payment_id), { operation_key: chave("e"), reason: "Juros indevidos" });
    const aposEstorno = await resultadoDe(loja.id);
    check(
      "estornar o recebimento com juros zera os 30 (o estorno leva os encargos com sinal trocado)",
      eRb.status === 201 && j(delta(antesLoja, aposEstorno)) === j([50000, 0, 2000, 1000]),
      `${eRb.status} ${j(delta(antesLoja, aposEstorno))}`,
    );
    const fichaBApos = await Cli.lerFicha(db, ator, Rb.cliente.id, 10);
    check("e o 'Recebido' do cliente volta a 0 depois do estorno", fichaBApos.ok && Math.round(fichaBApos.data.resumo.recebido * 100) === 0, fichaBApos.ok ? String(fichaBApos.data.resumo.recebido) : j(fichaBApos));

    // ------------------------------------------------------------------ Seção 7
    console.log("\nSeção 7 (Q412): desconto só da gestão; motivo sempre; o teto do pagar compara o principal");
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M142 ${suf}`, email: `m142-${suf}-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", ...extra } });
    const vendU = await mkU("vend", { emporio_role: "vendedor", emporio_keys: [] });
    const gestU = await mkU("gest", { emporio_role: "gestor", emporio_keys: [] });
    for (const u of [vendU, gestU]) await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: u.id, establishment_id: loja.id } });
    const tokDe = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokVend = await tokDe(vendU);
    const tokGest = await tokDe(gestU);
    const receberCom = (tk: string, clienteId: string, corpo: Dado) =>
      chamar(tk, R.receber, "POST", "emporio/receivables/receive", { customer_id: clienteId, establishment_id: loja.id, kind: "pix", bank_account_id: B1, ...corpo });
    const F7 = await fiado("Q412 vendedor", 100);
    const v1 = await receberCom(tokVend, F7.cliente.id, { operation_key: chave("r"), amount: 40, valores: [{ entry_id: F7.entry.id, discount: 10, discount_reason: "Combinado" }] });
    check("Vendedor recebendo COM desconto: 403 DISCOUNT_NOT_ALLOWED no campo discount", erroDe(v1, 403, "discount", "DISCOUNT_NOT_ALLOWED"), `${v1.status} ${j(v1.corpo)}`);
    check("a recusa não gravou baixa", (await prisma.financialPayment.count({ where: { entry_id: F7.entry.id } })) === 0);
    const v1l = await receberCom(tokVend, F7.cliente.id, { operation_key: chave("r"), linhas: [{ method: "pix", bank_account_id: B1, amount: 40, entry_id: F7.entry.id, discount: 10, discount_reason: "Combinado" }] });
    check("Vendedor recebendo por linhas COM desconto: 403 DISCOUNT_NOT_ALLOWED", erroDe(v1l, 403, "discount", "DISCOUNT_NOT_ALLOWED"), `${v1l.status} ${j(v1l.corpo)}`);
    check("a recusa por linhas não gravou baixa", (await prisma.financialPayment.count({ where: { entry_id: F7.entry.id } })) === 0);
    const v2 = await receberCom(tokVend, F7.cliente.id, { operation_key: chave("r"), amount: 30 });
    check("Vendedor recebendo SEM desconto: 201", v2.status === 201, `${v2.status} ${j(v2.corpo)}`);
    const v3 = await receberCom(tokGest, F7.cliente.id, { operation_key: chave("r"), amount: 60, valores: [{ entry_id: F7.entry.id, discount: 10, discount_reason: "Cliente antigo" }] });
    check("Gestor da loja com desconto e motivo: 201", v3.status === 201 && v3.corpo.data?.discount_amount === 10, `${v3.status} ${j(v3.corpo)}`);
    const F7b = await fiado("Q412 sem motivo", 100);
    const v4 = await receberCom(tokGest, F7b.cliente.id, { operation_key: chave("r"), amount: 60, valores: [{ entry_id: F7b.entry.id, discount: 10 }] });
    check("desconto sem motivo, com dinheiro maior que zero: 422 DISCOUNT_REASON_REQUIRED no campo discount_reason", erroDe(v4, 422, "discount_reason", "DISCOUNT_REASON_REQUIRED"), `${v4.status} ${j(v4.corpo)}`);
    check("a recusa não gravou baixa", (await prisma.financialPayment.count({ where: { entry_id: F7b.entry.id } })) === 0);
    const P7 = await titulo(1000, "Q412 teto pelo principal");
    await prisma.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: 500 } });
    const pagarCom = (tk: string, corpo: Dado) => chamar(tk, R.pagar, "POST", "emporio/payables/pay", { from: { bank_account_id: B1 }, ...corpo });
    const pg7 = await pagarCom(tokGest, { entry_ids: [P7], valores: [{ entry_id: P7, amount: 400, discount: 600, discount_reason: "Acordo" }] });
    check(
      "pagar com principal 1.000 acima do teto (500) e dinheiro 400 abaixo dele, por quem não é da conta: segue a regra do teto (abre o pedido de aprovação, que guarda os valores)",
      pg7.status === 201 && pg7.corpo.data?.waiting_approval === true,
      `${pg7.status} ${j(pg7.corpo)}`,
    );
    check("o pedido não gravou baixa (só a aprovação paga)", (await prisma.financialPayment.count({ where: { entry_id: P7 } })) === 0);
    await prisma.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: null } });

    // ------------------------------------------------------------------ Invariantes
    console.log("\nInvariantes");
    const baixas = await prisma.financialPayment.findMany({ where: { tenant_id: t.id } });
    check("nenhuma baixa tem principal zero", baixas.every((b) => Number(b.amount) !== 0));
    check(
      "o dinheiro de cada baixa positiva com movimento é o do movimento",
      (await Promise.all(baixas.filter((b) => Number(b.amount) > 0).map(async (b) => {
        const m = await prisma.cashMovement.findMany({ where: { financial_payment_id: b.id, origin: { in: ["recebimento_fiado", "pagamento_despesa"] } } });
        if (m.length === 0) return true;
        const dinheiro = Number(b.amount) + Number(b.interest_amount ?? 0) + Number(b.fine_amount ?? 0) + Number(b.other_charges_amount ?? 0) - Number(b.discount_amount ?? 0);
        return Math.round(dinheiro * 100) === Math.round(Number(m[0].amount) * 100);
      }))).every(Boolean),
    );
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M142 (Módulo 39, Empório): encargos e desconto na baixa passaram." : `\n❌ M142 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
