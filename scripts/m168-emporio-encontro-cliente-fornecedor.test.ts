import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M168: Módulo 39 (Empório), Documento Mestre, Entrega 4c-2, Task 3: compensar e estornar com cliente e fornecedor,
 * as travas no que já existe (OFFSET_PAYMENT, TEM_ENCONTRO) e os históricos (C79, C83 a C86, C88, C91).
 * Roda: `npm run test:m168`
 *
 * Compensar e estornar passam pelas ROTAS (Request construído com token); as travas passam pelas actions vizinhas.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🤝 M168: Módulo 39 (Empório), Entrega 4c-2: compensar e estornar com cliente e fornecedor\n");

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
const chave = (p: string) => `m168-${p}-${stamp}-${(seq += 1)}`;
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const somaDias = (k: number) => new Date(Date.now() + k * DIA);
const num6 = (n: number) => String(n).padStart(6, "0");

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
  const { papelFinanceiro, papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const V = await import("@/lib/actions/emporio-vendas");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Cp = await import("@/lib/actions/emporio-compras");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Fin = await import("@/lib/actions/emporio-financeiro");
  const Es = await import("@/lib/actions/emporio-estornos");
  const Ac = await import("@/lib/actions/emporio-acordos");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = {
    offsets: () => import("@/app/api/v1/emporio/finance/offsets/route"),
    reverter: () => import("@/app/api/v1/emporio/finance/offsets/[id]/reverse/route"),
  };

  try {
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M168 ${nome} ${stamp}`, document: `M168${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M168" } });
    const emp2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M168" } });
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M168", company_id: emp1.id } });
    const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M168", company_id: emp2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (tenantId: string, suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({
        data: { tenant_id: tenantId, name: `M168 ${suf}`, email: `m168-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra },
      });
    const ownerRow = await mkUser(t.id, "own", "OWNER");
    const finRow = await mkUser(t.id, "fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gerRow = await mkUser(t.id, "ger", "ADMIN", papelDeFixture("ADMIN"));
    const ownerB = await mkUser(tB.id, "ownB", "OWNER");
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokGer = await token(gerRow.email);
    const tokB = await token(ownerB.email);
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });

    const cat = await db.productCategory.create({ data: scoped({ name: `M168 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M168 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja1.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja1.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja1.id, number: 1 } });
    await abrirTurnoDeTeste(db, ator, loja1.id);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const hoje = diaBr(new Date());

    const ana = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M168 Ana", phone: "(65) 99999-1234", document: "123.456.789-09" } });
    const anaForn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "M168 Ana ME", document: "12345678909" } });
    const bia = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M168 Bia", phone: "(65) 99999-1234", document: "90000000001" } });

    const fiado = async (cli: Dado, valor: number) => {
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja1.id, cash_register_id: caixa.id, customer_id: cli.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
        payments: [{ kind: "fiado", amount: valor, due_date: new Date(`${diaBr(somaDias(5))}T12:00:00.000Z`) }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const vendaId = (r.data as Dado).id as string;
      const entry = await prisma.financialEntry.findFirstOrThrow({ where: { tenant_id: t.id, related_module: "emporio", related_id: vendaId, entry_type: "income" } });
      return { vendaId, entryId: entry.id };
    };
    const aReceber = async (cli: Dado, valor: number, descricao: string, lojaId = loja1.id) => {
      const r = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: lojaId, cost_center_id: receita, description: descricao, amount: valor, issued_on: new Date(`${hoje}T00:00:00.000Z`),
        parcelas: [{ amount: valor, due_date: new Date(`${hoje}T00:00:00.000Z`) }], customer_id: cli.id,
      } as Dado);
      if (!r.ok) throw new Error(`conta a receber: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const aPagar = async (valor: number, descricao: string, lojaId = loja1.id) => {
      const r = await Dp.criarContaAvulsaAction(db, ator, {
        establishment_id: lojaId, description: descricao, amount: valor, due_date: somaDias(7), status: "pending",
        emporio_supplier_id: anaForn.id, cost_center_id: despesa,
      });
      if (!r.ok) throw new Error(`conta avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const compraAPagar = async (valor: number) => {
      const r = await Cp.criarCompraAction(db, ator, {
        operation_key: chave("compra"), establishment_id: loja1.id, supplier_id: anaForn.id, purchased_at: new Date(), received: true, freight: 0,
        items: [{ emporio_product_id: prod.data.id, quantity: 10, item_total: valor }],
        payment: { kind: "a_prazo", due_date: somaDias(9) },
      } as Dado);
      if (!r.ok) throw new Error(`compra: ${j(r)}`);
      const id = (r.data as Dado).id as string;
      const entry = await prisma.financialEntry.findFirstOrThrow({ where: { tenant_id: t.id, related_id: id, entry_type: "expense" } });
      return { compraId: id, entryId: entry.id };
    };

    const aberto = async (entryId: string) => {
      const e = await prisma.financialEntry.findUniqueOrThrow({ where: { id: entryId }, include: { payments: true } });
      return Math.round(Number(e.amount) * 100 - e.payments.reduce((s, p) => s + Number(p.amount) * 100, 0)) / 100;
    };
    const statusDe = async (entryId: string) => (await prisma.financialEntry.findUniqueOrThrow({ where: { id: entryId } })).status;
    const offsetsDoTenant = () => prisma.emporioOffset.count({ where: { tenant_id: t.id } });
    const baixasDeEncontro = () => prisma.financialPayment.count({ where: { tenant_id: t.id, settlement: { offset_id: { not: null } } } });
    const parte = (entry_id: string, amount: number) => ({ entry_id, amount });
    const compensar = (rec: Dado[], pag: Dado[], extra: Dado = {}, tk = tok, cliente = ana.id, forn = anaForn.id, emp = emp1.id) =>
      chamar(tk, R.offsets, "POST", "emporio/finance/offsets", {
        operation_key: chave("enc"), company_id: emp, customer_id: cliente, supplier_id: forn, receivables: rec, payables: pag, ...extra,
      });
    const estornar = (id: string, extra: Dado = {}, tk = tok) =>
      chamar(tk, R.reverter, "POST", "emporio/finance/offsets/x/reverse", { operation_key: chave("est"), reason: "Valor errado", ...extra }, id);

    // ------------------------------------------------------------------ compensar
    console.log("Seção 1: compensar (C79)");
    const vendaA = await fiado(ana, 100);
    const rA2 = await aReceber(ana, 50, "Aluguel do silo");
    const pA1 = await aPagar(80, "Conserto do silo");
    const pA2 = await aPagar(70, "Frete avulso");
    const movimentosAntes = await prisma.cashMovement.count({ where: { tenant_id: t.id } });
    const k1 = chave("enc-1");
    const e1 = await compensar([parte(vendaA.entryId, 100), parte(rA2, 50)], [parte(pA1, 80), parte(pA2, 70)], { operation_key: k1 });
    check("compensa_varios_titulos_dos_dois_lados_com_o_mesmo_valor: 201 e o valor de cada lado", e1.status === 201 && e1.corpo?.data?.amount === 150 && !!e1.corpo?.data?.offset_id, j(e1));
    const off1 = await prisma.emporioOffset.findFirstOrThrow({ where: { tenant_id: t.id, operation_key: k1 }, include: { settlements: { include: { payments: true } } } });
    const liqR = off1.settlements.find((s) => s.kind === "receber");
    const liqP = off1.settlements.find((s) => s.kind === "pagar");
    check("duas liquidações ligadas ao encontro, uma de cada lado, com duas baixas cada e a chave por lado",
      off1.settlements.length === 2 && liqR?.payments.length === 2 && liqP?.payments.length === 2 &&
        liqR?.operation_key === `encontro:${k1}:receber` && liqP?.operation_key === `encontro:${k1}:pagar`, j(off1.settlements.map((s) => [s.kind, s.operation_key, s.payments.length])));
    check("o CHECK aceita o cliente_fornecedor válido: o encontro gravado tem cliente, fornecedor e nenhuma contraparte",
      off1.kind === "cliente_fornecedor" && off1.customer_id === ana.id && off1.supplier_id === anaForn.id && off1.counterparty_company_id === null && Number(off1.amount) === 150);
    const todas = [...(liqR?.payments ?? []), ...(liqP?.payments ?? [])];
    check("a baixa é o principal, sem método, juros, multa, acréscimo nem desconto", todas.every((p) => p.method === null && p.interest_amount === null && p.fine_amount === null && p.other_charges_amount === null && p.discount_amount === null), j(todas[0]));
    check("os quatro títulos quitam e ficam pagos", (await Promise.all([vendaA.entryId, rA2, pA1, pA2].map(statusDe))).every((s) => s === "paid"));
    check("nenhum_movimento_de_caixa_nem_saldo_de_conta_muda: a contagem de movimentos é a mesma",
      (await prisma.cashMovement.count({ where: { tenant_id: t.id } })) === movimentosAntes);
    const numero1 = e1.corpo?.data?.number as number;
    check("numero_sequencial_e_resposta_com_o_numero: o número da resposta é o do encontro gravado", numero1 === off1.number && numero1 >= 1, j(e1.corpo));

    // Parcial e quitar.
    const rB = await aReceber(ana, 200, "Silo grande");
    const pB = await aPagar(100, "Reforma");
    const e2 = await compensar([parte(rB, 50)], [parte(pB, 50)]);
    check("parcial_deixa_parcial_e_quitar_deixa_paid: 50 de 200 e 50 de 100 deixam os dois pendentes com o aberto certo",
      e2.status === 201 && e2.corpo.data.number === numero1 + 1 && (await statusDe(rB)) === "pending" && (await aberto(rB)) === 150 && (await aberto(pB)) === 50, j(e2));
    const e3 = await compensar([parte(rB, 50)], [parte(pB, 50)]);
    check("quitar o resto deixa o título pago", e3.status === 201 && (await statusDe(pB)) === "paid" && (await aberto(pB)) === 0 && (await statusDe(rB)) === "pending", j(e3));
    check("o terceiro encontro leva o número seguinte", e3.corpo?.data?.number === numero1 + 2);

    // ------------------------------------------------------------------ recusas
    console.log("\nSeção 2: recusas de conferência e releitura (C82, C83, Review Focus 3)");
    const rC = await aReceber(ana, 100, "Para as recusas");
    const pC = await aPagar(100, "Pagar as recusas");
    const antesRecusas = { o: await offsetsDoTenant(), b: await baixasDeEncontro() };
    const dSoma = await compensar([parte(rC, 100)], [parte(pC, 90)]);
    check("soma_diferente_recusa_field_receivables: 422", erroDe(dSoma, 422, "receivables"), j(dSoma));
    const dAcima = await compensar([parte(rC, 150)], [parte(pC, 150)]);
    check("parte_acima_do_aberto_recusa_com_o_field_do_titulo: 422 AMOUNT_EXCEEDS_OPEN no lado a receber", erroDe(dAcima, 422, "receivables", "AMOUNT_EXCEEDS_OPEN") && dAcima.corpo.error.details?.entry_id === rC && dAcima.corpo.error.message.includes("Para as recusas"), j(dAcima));
    const pQuitada = await aPagar(30, "Quitada");
    const rQuitada = await aReceber(ana, 30, "Para a quitada");
    const dAcimaP2 = await compensar([parte(rQuitada, 30)], [parte(pQuitada, 40)]);
    check("lados diferentes (30 a receber, 40 a pagar) caem na soma, em receivables", erroDe(dAcimaP2, 422, "receivables"), j(dAcimaP2));
    const rExtra = await aReceber(ana, 100, "Extra para igualar");
    const dAcimaP3 = await compensar([parte(rQuitada, 30), parte(rExtra, 10)], [parte(pQuitada, 40)]);
    check("parte de 40 num a pagar de 30 (os dois lados somam 40) recusa AMOUNT_EXCEEDS_OPEN em payables", erroDe(dAcimaP3, 422, "payables", "AMOUNT_EXCEEDS_OPEN") && dAcimaP3.corpo.error.details?.entry_id === pQuitada, j(dAcimaP3));
    const dZero = await compensar([parte(rC, 0)], [parte(pC, 0)]);
    check("parte zero recusa 422", dZero.status === 422 && ["receivables", "payables"].includes(dZero.corpo?.error?.field), j(dZero));
    const dRepetido = await compensar([parte(rC, 50), parte(rC, 50)], [parte(pC, 100)]);
    check("título repetido recusa 422 em receivables", erroDe(dRepetido, 422, "receivables"), j(dRepetido));

    // Recebido no balcão entre abrir a tela e confirmar: o aberto some do banco.
    const rMeio = await aReceber(ana, 40, "Recebido no meio");
    const pMeio = await aPagar(40, "Para o meio");
    await prisma.financialPayment.create({ data: { tenant_id: t.id, entry_id: rMeio, amount: 40, paid_at: new Date(), method: "dinheiro" } });
    await prisma.financialEntry.update({ where: { id: rMeio }, data: { status: "paid", paid_at: new Date() } });
    const dMeio = await compensar([parte(rMeio, 40)], [parte(pMeio, 40)]);
    check("titulo_recebido_no_meio_recusa_e_nada_grava: 409 TITULO_INDISPONIVEL em receivables, sem encontro nem baixa nova",
      erroDe(dMeio, 409, "receivables", "TITULO_INDISPONIVEL") && dMeio.corpo.error.details?.entry_id === rMeio && dMeio.corpo.error.message.includes("Recebido no meio") && (await aberto(pMeio)) === 40, j(dMeio));
    const rMeio2 = await aReceber(ana, 25, "Cancelado no meio");
    await prisma.financialEntry.update({ where: { id: rMeio2 }, data: { status: "cancelled" } });
    const dMeio2 = await compensar([parte(rMeio2, 25)], [parte(pMeio, 25)]);
    check("o título cancelado no meio também recusa, e o a pagar segue intacto", erroDe(dMeio2, 409, "receivables", "TITULO_INDISPONIVEL") && dMeio2.corpo.error.details?.entry_id === rMeio2 && (await aberto(pMeio)) === 40, j(dMeio2));
    const pPago = await aPagar(20, "Pago no meio");
    await prisma.financialEntry.update({ where: { id: pPago }, data: { status: "paid" } });
    const dMeio3 = await compensar([parte(rC, 20)], [parte(pPago, 20)]);
    check("o a pagar pago no meio recusa 409 TITULO_INDISPONIVEL em payables", erroDe(dMeio3, 409, "payables", "TITULO_INDISPONIVEL") && dMeio3.corpo.error.details?.entry_id === pPago, j(dMeio3));

    // Outro cliente e outra empresa.
    const rBia = await fiado(bia, 30);
    const dBia = await compensar([parte(rBia.entryId, 30)], [parte(pC, 30)]);
    check("titulo_de_outra_empresa_ou_outro_cliente_recusa: o fiado da Bia não entra no encontro da Ana (409)", erroDe(dBia, 409, "receivables", "TITULO_INDISPONIVEL") && dBia.corpo.error.details?.entry_id === rBia.entryId, j(dBia));
    const rLoja2 = await aReceber(ana, 30, "Da loja da outra empresa", loja2.id);
    const dLoja2 = await compensar([parte(rLoja2, 30)], [parte(pC, 30)]);
    check("o título de loja de outra empresa não entra no encontro da empresa 1 (409)", erroDe(dLoja2, 409, "receivables", "TITULO_INDISPONIVEL") && dLoja2.corpo.error.details?.entry_id === rLoja2, j(dLoja2));
    const pLoja2 = await aPagar(30, "A pagar da loja da outra empresa", loja2.id);
    const dLoja2b = await compensar([parte(rC, 30)], [parte(pLoja2, 30)]);
    check("o a pagar de loja de outra empresa também recusa (409 em payables)", erroDe(dLoja2b, 409, "payables", "TITULO_INDISPONIVEL") && dLoja2b.corpo.error.details?.entry_id === pLoja2, j(dLoja2b));
    const outroForn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "M168 Outro", document: "99988877766" } });
    const dDocs = await compensar([parte(rC, 30)], [parte(pC, 30)], {}, tok, ana.id, outroForn.id);
    check("cliente e fornecedor de documentos diferentes recusam 422 DOCUMENTOS_DIFERENTES", erroDe(dDocs, 422, "supplier_id", "DOCUMENTOS_DIFERENTES"), j(dDocs));

    // Em aprovação.
    const pAprov = await aPagar(30, "Em aprovação");
    await prisma.emporioPaymentRequest.create({ data: { tenant_id: t.id, requested_by_user_id: ownerRow.id, entry_ids: [pAprov], total: 30, status: "pendente" } });
    const dAprov = await compensar([parte(rC, 30)], [parte(pAprov, 30)]);
    check("conta_em_aprovacao_recusa_CONTA_EM_APROVACAO: 409 em payables", erroDe(dAprov, 409, "payables", "CONTA_EM_APROVACAO") && dAprov.corpo.error.details?.entry_id === pAprov && dAprov.corpo.error.message.includes("Em aprovação"), j(dAprov));

    // Data.
    const amanha = diaBr(somaDias(1));
    const dFutura = await compensar([parte(rC, 30)], [parte(pC, 30)], { occurred_on: amanha });
    check("data_futura_ou_antes_da_emissao_recusa_field_occurred_on: a futura recusa 422", erroDe(dFutura, 422, "occurred_on"), j(dFutura));
    const dAntes = await compensar([parte(rC, 30)], [parte(pC, 30)], { occurred_on: diaBr(somaDias(-1)) });
    check("ontem, antes da emissão do título mais novo (hoje), recusa 422 em occurred_on", erroDe(dAntes, 422, "occurred_on"), j(dAntes));
    check("depois de todas as recusas nada foi gravado: os mesmos encontros e baixas",
      (await offsetsDoTenant()) === antesRecusas.o && (await baixasDeEncontro()) === antesRecusas.b, `${await offsetsDoTenant()} / ${await baixasDeEncontro()}`);
    check("e a conta a receber da Ana segue com 100 aberto", (await aberto(rC)) === 100 && (await aberto(pC)) === 100);

    // ------------------------------------------------------------------ idempotência
    console.log("\nSeção 3: idempotência e concorrência (Review Focus 2)");
    const rD = await aReceber(ana, 60, "Chave repetida");
    const pD = await aPagar(60, "Chave repetida");
    const kD = chave("enc-dupla");
    const corpoD = { operation_key: kD, company_id: emp1.id, customer_id: ana.id, supplier_id: anaForn.id, receivables: [parte(rD, 60)], payables: [parte(pD, 60)] };
    const [d1, d2] = await Promise.all([
      chamar(tok, R.offsets, "POST", "emporio/finance/offsets", corpoD),
      chamar(tok, R.offsets, "POST", "emporio/finance/offsets", corpoD),
    ]);
    const ids = new Set([d1.corpo?.data?.offset_id, d2.corpo?.data?.offset_id]);
    check("mesma_chave_duas_vezes_e_concorrente_grava_uma_vez: em paralelo, um 201 e um 200 com o mesmo encontro",
      [d1.status, d2.status].sort().join() === "200,201" && ids.size === 1 && d1.corpo?.data?.number === d2.corpo?.data?.number, j([d1, d2]));
    check("um encontro, dois por lado: um registro e quatro baixas", (await prisma.emporioOffset.count({ where: { tenant_id: t.id, operation_key: kD } })) === 1 &&
      (await prisma.financialPayment.count({ where: { tenant_id: t.id, entry_id: { in: [rD, pD] } } })) === 2);
    const d3 = await chamar(tok, R.offsets, "POST", "emporio/finance/offsets", corpoD);
    check("repetir depois dos títulos quitados devolve 200 com o mesmo número, replay sem regravar", d3.status === 200 && d3.corpo?.data?.number === d1.corpo?.data?.number);
    const d4 = await chamar(tok, R.offsets, "POST", "emporio/finance/offsets", { ...corpoD, receivables: [parte(rC, 60)], payables: [parte(pC, 60)] });
    check("a mesma chave com outros títulos recusa 409 CONFLICT em operation_key", erroDe(d4, 409, "operation_key", "CONFLICT"), j(d4));

    // ------------------------------------------------------------------ papéis e isolamento
    console.log("\nSeção 4: papéis e isolamento (C84)");
    const gerP = await compensar([parte(rC, 10)], [parte(pC, 10)], {}, tokGer);
    check("gerente_geral_recusa_403: compensar, listar e estornar", gerP.status === 403 &&
      (await chamar(tokGer, R.offsets, "GET", "emporio/finance/offsets")).status === 403 &&
      (await estornar(off1.id, {}, tokGer)).status === 403, j(gerP));
    const rF = await aReceber(ana, 15, "Do financeiro");
    const pF = await aPagar(15, "Do financeiro");
    const finP = await compensar([parte(rF, 15)], [parte(pF, 15)], {}, tokFin);
    check("o financeiro compensa (201)", finP.status === 201, j(finP));
    const outro = await compensar([parte(rC, 10)], [parte(pC, 10)], {}, tokB);
    check("outra conta: a empresa de outro tenant é 404 em company_id", erroDe(outro, 404, "company_id"), j(outro));
    const semChave = await chamar(tok, R.offsets, "POST", "emporio/finance/offsets", { company_id: emp1.id, customer_id: ana.id, supplier_id: anaForn.id, receivables: [], payables: [] });
    check("sem operation_key: 422 em operation_key", erroDe(semChave, 422, "operation_key"), j(semChave));
    const checkRuim = await prisma.emporioOffset
      .create({ data: { tenant_id: t.id, number: 9999, kind: "cliente_fornecedor", company_id: emp1.id, customer_id: ana.id, amount: 1, occurred_at: new Date() } })
      .then(() => false, () => true);
    check("o CHECK do banco recusa cliente_fornecedor sem fornecedor", checkRuim);

    // ------------------------------------------------------------------ travas
    console.log("\nSeção 5: travas no que já existe (C86, Review Focus 1)");
    const vendaT = await fiado(ana, 30);
    const rT = await aReceber(ana, 20, "Receber da trava");
    const compraT = await compraAPagar(60);
    const pT = await aPagar(20, "Pagar da trava");
    const eT = await compensar([parte(vendaT.entryId, 30), parte(rT, 20)], [parte(compraT.entryId, 30), parte(pT, 20)]);
    if (eT.status !== 201) throw new Error(`encontro das travas: ${j(eT)}`);
    const numT = eT.corpo.data.number as number;
    const baixaDaVenda = await prisma.financialPayment.findFirstOrThrow({ where: { tenant_id: t.id, entry_id: vendaT.entryId } });
    const gEst = await Es.estornarBaixaAction(db, ator, baixaDaVenda.id, { operation_key: chave("g"), reason: "x" });
    check("estorno_generico_e_da_liquidacao_recusam_OFFSET_PAYMENT: o estorno de baixa recusa 409 com o número do encontro",
      !gEst.ok && gEst.code === "OFFSET_PAYMENT" && gEst.status === 409 && gEst.message.includes(`nº ${num6(numT)}`), j(gEst));
    const liqId = baixaDaVenda.settlement_id as string;
    const gLiq = await Es.estornarLiquidacaoAction(db, ator, liqId, { operation_key: chave("gl"), reason: "x" });
    check("o estorno da liquidação do encontro recusa OFFSET_PAYMENT (409)", !gLiq.ok && gLiq.code === "OFFSET_PAYMENT" && gLiq.status === 409, j(gLiq));
    const cV = await V.cancelarVendaAction(db, ator, vendaT.vendaId, { reason: "Teste" });
    check("cancelar_venda_com_encontro_recusa_TEM_ENCONTRO: 409 com o número e o field sale_id", !cV.ok && cV.code === "TEM_ENCONTRO" && cV.status === 409 && cV.field === "sale_id" && cV.message.includes(num6(numT)), j(cV));
    const cC = await Cp.cancelarCompraAction(db, ator, compraT.compraId, { reason: "Teste" });
    check("cancelar a compra com encontro recusa TEM_ENCONTRO (purchase_id)", !cC.ok && cC.code === "TEM_ENCONTRO" && cC.field === "purchase_id", j(cC));
    const cP = await Dp.cancelarContaAction(db, ator, { entry_id: pT, reason: "Teste" });
    check("cancelar a conta a pagar com encontro recusa TEM_ENCONTRO (entry_id)", !cP.ok && cP.code === "TEM_ENCONTRO" && cP.field === "entry_id", j(cP));
    const cR = await Rc.cancelarContaAReceberAction(db, ator, { entry_id: rT, reason: "Teste" });
    check("cancelar a conta a receber com encontro recusa TEM_ENCONTRO (entry_id)", !cR.ok && cR.code === "TEM_ENCONTRO" && cR.field === "entry_id", j(cR));

    // Estorno do encontro.
    console.log("\nSeção 6: estornar o encontro (C85)");
    const semMotivo = await estornar(eT.corpo.data.offset_id, { reason: "  " });
    check("estornar exige motivo: 422 REASON_REQUIRED em reason", erroDe(semMotivo, 422, "reason", "REASON_REQUIRED"), j(semMotivo));
    const kEst = chave("est-fixa");
    const est = await estornar(eT.corpo.data.offset_id, { operation_key: kEst, reason: "Valor errado" });
    const offT = await prisma.emporioOffset.findUniqueOrThrow({ where: { id: eT.corpo.data.offset_id } });
    check("estornar_reabre_todos_os_titulos_com_motivo: 201, encontro marcado com motivo e usuário",
      est.status === 201 && offT.reversed_at !== null && offT.reversal_reason === "Valor errado" && offT.reversed_by_user_id === ownerRow.id, j(est));
    const reabertos = await Promise.all([vendaT.entryId, rT, compraT.entryId, pT].map(async (id) => [await statusDe(id), await aberto(id)] as const));
    check("os quatro títulos voltam a pending com o aberto de antes (30, 20, 60, 20)",
      j(reabertos) === j([["pending", 30], ["pending", 20], ["pending", 60], ["pending", 20]]), j(reabertos));
    const vivasT = await prisma.financialPayment.findMany({ where: { tenant_id: t.id, entry_id: { in: [vendaT.entryId, rT, compraT.entryId, pT] } } });
    check("as baixas originais ficam com reversed_at e cada uma tem o estorno negativo (nada foi apagado)",
      vivasT.length === 8 && vivasT.filter((p) => p.reversed_at !== null).length === 4 && vivasT.filter((p) => Number(p.amount) < 0).length === 4, j(vivasT.map((p) => [Number(p.amount), p.reversed_at !== null])));
    check("estornar não mexeu em caixa: a contagem de movimentos é a de antes", (await prisma.cashMovement.count({ where: { tenant_id: t.id } })) === movimentosAntes);
    const estRep = await estornar(eT.corpo.data.offset_id, { operation_key: kEst, reason: "Valor errado" });
    check("a mesma chave repete com 200 e sem novo estorno", estRep.status === 200 && (await prisma.financialPayment.count({ where: { tenant_id: t.id, entry_id: { in: [vendaT.entryId, rT, compraT.entryId, pT] } } })) === 8, j(estRep));
    const estDois = await estornar(eT.corpo.data.offset_id, { reason: "De novo" });
    check("estornar_duas_vezes_recusa_ALREADY_REVERSED: outra chave recusa 409", erroDe(estDois, 409, undefined, "ALREADY_REVERSED"), j(estDois));
    const estOutro = await estornar(e1.corpo.data.offset_id, { operation_key: kEst });
    check("a chave de um estorno usada em outro encontro recusa 409 CONFLICT em operation_key", erroDe(estOutro, 409, "operation_key", "CONFLICT"), j(estOutro));
    // Estorno concorrente com a mesma chave: um conjunto de estornos, e o perdedor recebe o replay (nunca ALREADY_REVERSED).
    const rCo = await aReceber(ana, 22, "Estorno concorrente");
    const pCo = await aPagar(22, "Estorno concorrente");
    const eCo = await compensar([parte(rCo, 22)], [parte(pCo, 22)]);
    if (eCo.status !== 201) throw new Error(`encontro do estorno concorrente: ${j(eCo)}`);
    const kCo = chave("est-conc");
    const [x1, x2] = await Promise.all([
      estornar(eCo.corpo.data.offset_id, { operation_key: kCo }),
      estornar(eCo.corpo.data.offset_id, { operation_key: kCo }),
    ]);
    const negativasCo = await prisma.financialPayment.count({ where: { tenant_id: t.id, entry_id: { in: [rCo, pCo] }, amount: { lt: 0 } } });
    check("estorno_concorrente_com_a_mesma_chave_grava_uma_vez: um 201 e um 200 (replay), nunca ALREADY_REVERSED, e só duas baixas negativas",
      [x1.status, x2.status].sort().join() === "200,201" && x1.corpo?.data?.offset_id === x2.corpo?.data?.offset_id && negativasCo === 2, j([x1, x2, negativasCo]));
    const estB = await estornar(e1.corpo.data.offset_id, {}, tokB);
    check("outra conta não acha o encontro: 404 em id", erroDe(estB, 404, "id"), j(estB));
    const cV2 = await V.cancelarVendaAction(db, ator, vendaT.vendaId, { reason: "Depois do estorno" });
    check("depois do estorno do encontro o cancelamento da venda passa", cV2.ok, j(cV2));
    const cC2 = await Cp.cancelarCompraAction(db, ator, compraT.compraId, { reason: "Depois do estorno" });
    check("depois do estorno a compra também cancela", cC2.ok, j(cC2));
    const cP2 = await Dp.cancelarContaAction(db, ator, { entry_id: pT, reason: "Depois do estorno" });
    check("depois do estorno a conta a pagar cancela", cP2.ok, j(cP2));
    const cR2 = await Rc.cancelarContaAReceberAction(db, ator, { entry_id: rT, reason: "Depois do estorno" });
    check("depois do estorno a conta a receber cancela", cR2.ok, j(cR2));
    const gEst2 = await Es.estornarBaixaAction(db, ator, baixaDaVenda.id, { operation_key: chave("g2"), reason: "x" });
    check("a baixa de um encontro já estornado volta a recusar pelo motivo comum, não por OFFSET_PAYMENT", !gEst2.ok && gEst2.code !== "OFFSET_PAYMENT", j(gEst2));

    // ------------------------------------------------------------------ históricos
    console.log("\nSeção 7: históricos (C88, C91)");
    // Um encontro estornado com os títulos ainda vivos (os da seção 5 foram cancelados e saem das listas).
    const rH = await aReceber(ana, 12, "Para o histórico");
    const pH = await aPagar(12, "Para o histórico");
    const eH = await compensar([parte(rH, 12)], [parte(pH, 12)]);
    const estH = await estornar(eH.corpo?.data?.offset_id, { reason: "Para ver o estorno no histórico" });
    if (eH.status !== 201 || estH.status !== 201) throw new Error(`encontro do histórico: ${j([eH, estH])}`);
    const numH = eH.corpo.data.number as number;
    const hoje0 = await Dp.resumoDoAPagarAction(db, ator, {});
    const itens: Dado[] = hoje0.ok ? (hoje0.data.paid_items as Dado[]) : [];
    const doEncontro1 = itens.find((i) => i.offset_number === numero1);
    check("historico_do_pagar: a baixa de encontro diz 'Encontro de contas nº' com o número no lugar da origem do dinheiro",
      !!doEncontro1 && doEncontro1.source_label === `Encontro de contas nº ${num6(numero1)}`, j(itens.slice(0, 2)));
    check("e fica fora do pago no período: nenhum dinheiro saiu, então o total e a contagem são zero, com os itens na lista",
      hoje0.ok && hoje0.data.summary.paid.total === 0 && hoje0.data.summary.paid.count === 0 && itens.length >= 6, hoje0.ok ? j(hoje0.data.summary.paid) : j(hoje0));
    const estItem = itens.find((i) => i.offset_number === numH && i.is_reversal);
    check("o estorno de uma baixa de encontro leva o mesmo número", !!estItem && estItem.source_label === `Encontro de contas nº ${num6(numH)}`, j(itens.map((i) => [i.offset_number, i.is_reversal])));
    const receberView = await Fin.listarContasAReceberAction(db, ator, {});
    const doFiado: Dado[] = receberView.ok ? (receberView.data.offset_items as Dado[]) : [];
    check("historico_do_fiado: a baixa de encontro do título a receber traz o número e o rótulo",
      doFiado.some((i) => i.offset_number === numero1 && i.source_label === `Encontro de contas nº ${num6(numero1)}` && i.customer_id === ana.id && !i.is_reversal), j(doFiado.slice(0, 2)));
    check("e fica fora do recebido no período (nenhuma entrada de dinheiro), mesmo com as baixas na lista",
      receberView.ok && receberView.data.summary.received.total === 0 && receberView.data.summary.received.count === 0 && doFiado.length >= 6, receberView.ok ? j(receberView.data.summary.received) : j(receberView));

    const logs = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: { in: ["encontro.compensar", "encontro.estornar"] } }, orderBy: { created_at: "asc" } });
    const logCompensar = logs.find((l) => l.action === "encontro.compensar" && l.target_id === off1.id);
    const logEstornar = logs.find((l) => l.action === "encontro.estornar" && l.target_id === eT.corpo.data.offset_id);
    check("historico_do_encontro_e_do_estorno: encontro.compensar traz o número, a contraparte e o valor",
      !!logCompensar && logCompensar.summary.includes(num6(numero1)) && logCompensar.summary.includes("M168 Ana") && logCompensar.summary.includes("150,00") && logCompensar.target_type === "encontro", logCompensar?.summary);
    check("encontro.estornar traz o número, o valor e o motivo", !!logEstornar && logEstornar.summary.includes(num6(numT)) && logEstornar.summary.includes("Valor errado"), logEstornar?.summary);
    check("um registro por encontro compensado e um por estornado (a repetição da chave não duplica: três estornos, três registros)",
      logs.filter((l) => l.action === "encontro.estornar").length === 3 && logs.filter((l) => l.action === "encontro.compensar").length === (await offsetsDoTenant()), j(logs.map((l) => l.action)));

    // ------------------------------------------------------------------ lista
    console.log("\nSeção 8: lista (C90)");
    const rE = await aReceber(ana, 17, "Da loja 2", loja2.id);
    const pE = await aPagar(17, "Da loja 2", loja2.id);
    const eE = await compensar([parte(rE, 17)], [parte(pE, 17)], {}, tok, ana.id, anaForn.id, emp2.id);
    check("compensar na empresa 2", eE.status === 201, j(eE));
    const todos = await chamar(tok, R.offsets, "GET", "emporio/finance/offsets");
    const lista: Dado[] = todos.corpo?.data?.offsets ?? [];
    check("lista_por_empresa_tipo_e_periodo: sem filtro devolve todos, do número maior para o menor",
      todos.status === 200 && lista.length === (await offsetsDoTenant()) && lista.every((o, i) => i === 0 || lista[i - 1].number > o.number), j(todos.corpo).slice(0, 300));
    const lE1 = await chamar(tok, R.offsets, "GET", `emporio/finance/offsets?company_id=${emp2.id}`);
    check("por empresa: a empresa 2 tem só o dela, com os dois itens e o rótulo da contraparte",
      lE1.status === 200 && lE1.corpo.data.offsets.length === 1 && lE1.corpo.data.offsets[0].amount === 17 && lE1.corpo.data.offsets[0].items.length === 2 &&
        lE1.corpo.data.offsets[0].counterparty_label === "M168 Ana e M168 Ana ME" && lE1.corpo.data.offsets[0].company.id === emp2.id, j(lE1.corpo).slice(0, 400));
    const lK = await chamar(tok, R.offsets, "GET", "emporio/finance/offsets?kind=entre_empresas");
    check("por tipo: entre_empresas não tem nenhum; cliente_fornecedor tem todos",
      lK.status === 200 && lK.corpo.data.offsets.length === 0 &&
        (await chamar(tok, R.offsets, "GET", "emporio/finance/offsets?kind=cliente_fornecedor")).corpo.data.offsets.length === lista.length);
    const lP = await chamar(tok, R.offsets, "GET", `emporio/finance/offsets?from=${amanha}`);
    const lP2 = await chamar(tok, R.offsets, "GET", `emporio/finance/offsets?from=${hoje}&to=${hoje}`);
    check("por período: a partir de amanhã não há nenhum; hoje tem todos", lP.corpo.data.offsets.length === 0 && lP2.corpo.data.offsets.length === lista.length, j([lP.corpo, lP2.corpo]).slice(0, 200));
    const itemVenda = lista.find((o) => o.number === numero1)?.items.find((i: Dado) => i.entry_id === vendaA.entryId);
    check("os itens trazem o lado, o rótulo (Venda nº) e o valor; o estornado vem marcado",
      itemVenda?.side === "receber" && /^Venda nº \d+$/.test(itemVenda?.label) && itemVenda?.amount === 100 && lista.find((o) => o.number === numT)?.reversed === true &&
        lista.find((o) => o.number === numT)?.reversal_reason === "Valor errado", j(itemVenda));
    const lBad = await chamar(tok, R.offsets, "GET", "emporio/finance/offsets?from=ontem");
    check("data inválida: 422 em from", erroDe(lBad, 422, "from"), j(lBad));

    // ------------------------------------------------------------------ correção do juiz
    console.log("\nSeção 9: correção do juiz (acordo, chave exata do estorno, centavos)");
    const venceAcordo = diaBr(somaDias(10));
    const acordosAntes = await prisma.emporioCreditAgreement.count({ where: { tenant_id: t.id } });
    const fAc = await fiado(ana, 100);
    const pAc = await aPagar(40, "Para o acordo");
    const eAc = await compensar([parte(fAc.entryId, 40)], [parte(pAc, 40)]);
    if (eAc.status !== 201) throw new Error(`encontro do acordo: ${j(eAc)}`);
    const aRec = await Ac.fazerAcordoAction(db, ator, ana.id, { entry_ids: [fAc.entryId], installments: [{ due_date: venceAcordo, amount: 60 }] });
    check("acordo_que_absorve_titulo_com_encontro_recusa_TEM_ENCONTRO: 409 com o número e o field entry_ids",
      !aRec.ok && aRec.code === "TEM_ENCONTRO" && aRec.status === 409 && aRec.field === "entry_ids" && aRec.message.includes(num6(eAc.corpo.data.number)), j(aRec));
    check("a recusa não gravou nada: o fiado segue pendente com 60 aberto e nenhum acordo novo",
      (await statusDe(fAc.entryId)) === "pending" && (await aberto(fAc.entryId)) === 60 && (await prisma.emporioCreditAgreement.count({ where: { tenant_id: t.id } })) === acordosAntes);
    const estAc = await estornar(eAc.corpo.data.offset_id, { reason: "Para o acordo passar" });
    check("estornar o encontro do fiado", estAc.status === 201, j(estAc));
    const aOk = await Ac.fazerAcordoAction(db, ator, ana.id, { entry_ids: [fAc.entryId], installments: [{ due_date: venceAcordo, amount: 100 }] });
    check("depois de estornar o encontro, o acordo passa (o fiado reaberto em 100)", aOk.ok, j(aOk));
    if (aOk.ok) {
      const parcela = aOk.data.installments[0].entry_id;
      const pPar = await aPagar(30, "Para a parcela do acordo");
      const ePar = await compensar([parte(parcela, 30)], [parte(pPar, 30)]);
      check("a parcela do acordo entra num encontro (201)", ePar.status === 201, j(ePar));
      const desfaz = await Ac.desfazerAcordoAction(db, ator, aOk.data.id, { reason: "Teste" });
      check("desfazer_acordo_com_parcela_em_encontro_recusa: a baixa de encontro conta como movimento (ACORDO_COM_MOVIMENTO 409)",
        !desfaz.ok && desfaz.code === "ACORDO_COM_MOVIMENTO" && desfaz.status === 409, j(desfaz));
    }

    // A chave `a` e a chave `a:b` não se confundem: o prefixo de uma é pedaço da outra.
    const rX1 = await aReceber(ana, 11, "Chave curta");
    const pX1 = await aPagar(11, "Chave curta");
    const rX2 = await aReceber(ana, 13, "Chave longa");
    const pX2 = await aPagar(13, "Chave longa");
    const eX1 = await compensar([parte(rX1, 11)], [parte(pX1, 11)]);
    const eX2 = await compensar([parte(rX2, 13)], [parte(pX2, 13)]);
    if (eX1.status !== 201 || eX2.status !== 201) throw new Error(`encontros das chaves: ${j([eX1, eX2])}`);
    const kCurta = chave("est-a");
    const kLonga = `${kCurta}:b`;
    const estLonga = await estornar(eX2.corpo.data.offset_id, { operation_key: kLonga });
    const estCurta = await estornar(eX1.corpo.data.offset_id, { operation_key: kCurta });
    check("chave_a_e_a_b_nao_se_confundem: estornar com `a` depois de `a:b` em outro encontro passa (201, não CONFLICT)",
      estLonga.status === 201 && estCurta.status === 201, j([estLonga, estCurta]));
    const repLonga = await estornar(eX2.corpo.data.offset_id, { operation_key: kLonga });
    const repCurta = await estornar(eX1.corpo.data.offset_id, { operation_key: kCurta });
    check("cada uma repete o próprio estorno com 200 (replay)", repLonga.status === 200 && repCurta.status === 200, j([repLonga, repCurta]));
    const cruzada = await estornar(eX1.corpo.data.offset_id, { operation_key: kLonga });
    check("e a chave longa usada no outro encontro recusa 409 CONFLICT em operation_key", erroDe(cruzada, 409, "operation_key", "CONFLICT"), j(cruzada));

    // Fração de centavo: recusa, não arredonda em silêncio.
    const rFr = await aReceber(ana, 20, "Fração");
    const pFr = await aPagar(20, "Fração");
    const dFr1 = await compensar([parte(rFr, 10.004)], [parte(pFr, 10)]);
    check("parte_com_fracao_de_centavo_recusa: 10,004 a receber vira 422 VALIDATION_ERROR em receivables, com a frase",
      erroDe(dFr1, 422, "receivables", "VALIDATION_ERROR") && dFr1.corpo.error.message === "Informe o valor em reais e centavos.", j(dFr1));
    const dFr2 = await compensar([parte(rFr, 10)], [parte(pFr, 10.004)]);
    check("e 10,004 a pagar recusa em payables", erroDe(dFr2, 422, "payables", "VALIDATION_ERROR") && dFr2.corpo.error.message === "Informe o valor em reais e centavos.", j(dFr2));
    const dFr3 = await compensar([parte(rFr, 10.1)], [parte(pFr, 10.1)]);
    check("o valor com centavos normais (10,10) segue valendo", dFr3.status === 201, j(dFr3));
  } finally {
    for (const id of [...tenantIds].reverse()) {
      await prisma.emporioSettlement.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.emporioOffset.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M168 (Módulo 39, Empório): compensar e estornar com cliente e fornecedor passaram." : `\n❌ M168 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
