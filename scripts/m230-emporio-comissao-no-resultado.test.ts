import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M230: Onda C (Módulo 39, Meu Empório), a comissão do vendedor e o crédito do franqueado como despesa no Resultado
 * e na DRE (Q490), o relatório de vendas por vendedor e por franqueado, e a inscrição estadual no papel.
 * Roda: `npm run test:m230`
 *
 * Escrita do brief da Task 4 e da spec `2026-12-14-emporio-notas-e-saldo-projetado-design.md` (§11). As vendas e
 * a devolução passam pela ROTA (como a m229); o resto lê as actions.
 *
 * Mês: venda A de R$ 180,00 (vendedor a 2,5%: 4,50), venda B de franqueado com crédito de R$ 10,00, venda sem vendedor
 * (R$ 50,00) e a devolução de 1/3 da A (comissão 1,50).
 * 1: Resultado. 2: DRE por competência. 3: DRE por caixa. 4: retrato antigo (sem os campos novos).
 * 5: relatório de vendas. 6: inscrição estadual no papel (A4 e cupom).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const j = (x: unknown) => JSON.stringify(x);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

console.log("💼 M230: Onda C, comissão no Resultado e na DRE, relatório por vendedor e inscrição estadual no papel\n");

const SENHA = "SenhaForte#2026";
const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

type Usuario = { id: string; role: "OWNER"; email: string };
type Mundo = {
  tenantId: string;
  db: Dado;
  owner: Usuario;
  tok: string;
  L1: string;
  companyId: string;
  reg: string;
  prodId: string;
  presId: string;
  prod2Id: string;
  pres2Id: string;
};

async function montar(rotulo: string): Promise<Mundo> {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { papelDeFixture, vincularTodas } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const t = await prisma.tenant.create({
    data: { name: `M230 ${rotulo} ${stamp}`, document: `M230${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "fazenda", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const u = await prisma.user.create({
    data: { tenant_id: t.id, name: `M230 own`, email: `m230-${rotulo}-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
  });
  const owner: Usuario = { id: u.id, role: "OWNER", email: u.email };

  const db = prismaForTenant(t.id) as Dado;
  const l1 = await Cat.criarEstabelecimentoAction(db, owner, { name: `M230 ${rotulo} Loja 1` });
  if (!l1.ok) throw new Error(`loja: ${j(l1)}`);
  const L1 = l1.data.id as string;
  await vincularTodas(prisma as Dado, t.id, [], [L1]);
  const companyId = (await db.establishment.findFirst({ where: { id: L1 }, select: { company_id: true } })).company_id as string;

  const cat = await db.productCategory.create({ data: scoped({ name: `M230 categoria ${rotulo}` }) });
  const produto = async (nome: string, preco: number) => {
    const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `M230 ${nome} ${rotulo} ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, owner, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, owner, { establishment_id: L1, presentation_id: pres.data.id, price: preco });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, owner, { establishment_id: L1, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    return { prodId: prod.data.id as string, presId: pres.data.id as string };
  };
  const p1 = await produto("Ração", 10);
  const p2 = await produto("Sal", 20);
  await abrirTurnoDeTeste(db, owner, L1);
  const reg = (await db.cashRegister.findFirst({ where: { establishment_id: L1, number: 1 } }))?.id as string;

  const tok = String(
    ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "",
  );
  return { tenantId: t.id, db, owner, tok, L1, companyId, reg, prodId: p1.prodId, presId: p1.presId, prod2Id: p2.prodId, pres2Id: p2.presId };
}

const R = {
  sellers: () => import("@/app/api/v1/emporio/sellers/route"),
  sales: () => import("@/app/api/v1/emporio/sales/route"),
  ret: () => import("@/app/api/v1/emporio/sales/[id]/return/route"),
  quadro: () => import("@/app/api/v1/emporio/result/route"),
  produtos: () => import("@/app/api/v1/emporio/result/products/route"),
  itens: () => import("@/app/api/v1/emporio/result/items/route"),
  negativas: () => import("@/app/api/v1/emporio/result/negative-sales/route"),
};

type Resp = { status: number; corpo: Dado };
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

async function rodar(nome: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 3).join(" | ") : String(e));
  }
}

let seq = 0;
let cpfSeq = 0;
const chave = (p: string) => `m230-${p}-${stamp}-${(seq += 1)}`;
const idDe = (r: Resp) => String(r.corpo?.data?.id ?? "");

async function cliente(w: Mundo, nome: string, extra: Dado = {}) {
  const { prisma } = await import("@/lib/prisma");
  const cpfs = ["39053344705", "52998224725", "11144477735", "86288366757", "16899535009"];
  const cpf = cpfs[(cpfSeq += 1) % cpfs.length];
  return (await prisma.emporioCustomer.create({ data: { tenant_id: w.tenantId, name: nome, person_kind: "pf", document: cpf, phone: "11999990000", ...extra } as Dado })) as Dado;
}
const itensDe = (w: Mundo, ...q: [("a" | "b"), number][]) =>
  q.map(([k, quantity]) => (k === "a" ? { emporio_product_id: w.prodId, presentation_id: w.presId, quantity } : { emporio_product_id: w.prod2Id, presentation_id: w.pres2Id, quantity }));
const dinheiro = (amount: number) => ({ kind: "dinheiro", amount });
const vender = (w: Mundo, cli: Dado, items: Dado[], payments: Dado[], extra: Dado = {}) =>
  chamar(w.tok, R.sales, "POST", "emporio/sales", { operation_key: chave("venda"), establishment_id: w.L1, cash_register_id: w.reg, customer_id: cli.id, items, payments, ...extra });
const vendedor = async (w: Mundo, corpo: Dado) => {
  const r = await chamar(w.tok, R.sellers, "POST", "emporio/sellers", corpo);
  if (r.status !== 201) throw new Error(`vendedor: ${r.status} ${j(r.corpo)}`);
  return idDe(r);
};

async function main() {
  const { prisma, scoped } = await import("@/lib/prisma");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const P = prisma as Dado;
  try {
    const { mesAtualEmBrasilia, textoDoMes, inicioDoMesInstante, somarMeses } = await import("@/lib/emporio/mes");
    const { diaIsoEmBrasilia } = await import("@/lib/dia-calendario");
    const Res = await import("@/lib/actions/emporio-resultado");
    const Dre = await import("@/lib/actions/emporio-dre");
    const Rel = await import("@/lib/actions/emporio-relatorios");
    const Pagar = await import("@/lib/actions/emporio-vendedores");
    const PagarF = await import("@/lib/actions/emporio-franqueados");
    const Imp = await import("@/lib/actions/emporio-impressao");
    const mes = mesAtualEmBrasilia();
    const mesTxt = textoDoMes(mes);
    const janela = { de: inicioDoMesInstante(mes), ate: inicioDoMesInstante(somarMeses(mes, 1)) };
    const hoje = diaIsoEmBrasilia(new Date());

    const A = await montar("A");
    const CA = await cliente(A, "M230 Cliente A", { state_registration: "123.456.789" });
    const CSem = await cliente(A, "M230 Cliente sem IE");
    const S1 = await vendedor(A, { name: "M230 Vendedor Um", commission_pct: 2.5 });
    const F1 = ((await A.db.emporioFranchisee.create({ data: scoped({ name: "M230 Franqueado", phone: "11988887777" }) })) as Dado).id as string;

    // 3 linhas de R$ 60,00: 180,00 a 2,5% = 4,50.
    const vA = await vender(A, CA, itensDe(A, ["b", 3], ["b", 3], ["b", 3]), [dinheiro(180)], { seller_id: S1 });
    // Franqueado: 5 kg a R$ 10 = 50,00, crédito de 10,00 (custo da loja, o cliente paga só 50,00).
    // A action é a da Q504: o cliente paga os itens mais o crédito. A coluna é gravada à mão logo abaixo, então o que o
    // cliente pagou não muda a conta do Resultado.
    const venderComCredito = (kg: number, itensCent: number, credito: number, extra: Dado) =>
      vender(A, CA, itensDe(A, ["a", kg]), [dinheiro(itensCent + credito)], { ...extra, franchisee_credit: credito });
    const vB = await venderComCredito(5, 50, 10, { franchisee_id: F1 });
    // Sem vendedor: 50,00.
    const vC = await vender(A, CA, itensDe(A, ["a", 5]), [dinheiro(50)], { seller_id: null });
    // Onda D (Q504): a venda de franqueado da regra da Q490 (crédito despesa de comissão) leva a coluna em false.
    // A coluna não vem da API: em produção é a migração que a marca. Aqui a gravamos direto, como a migração fez.
    if (vB.status === 201) await A.db.emporioSale.update({ where: { id: idDe(vB) }, data: { franchisee_credit_charged: false } });
    // Venda da regra antiga (coluna em true): o cliente paga os itens mais o crédito e o crédito é só repasse, fora
    // do Resultado e da DRE. Tenta cobrar o crédito (regra antiga).
    const F2 = ((await A.db.emporioFranchisee.create({ data: scoped({ name: "M230 Franqueado Antigo", phone: "11977776666" }) })) as Dado).id as string;
    const vD = await venderComCredito(4, 40, 4, { franchisee_id: F2 });
    if (vD.status === 201) await A.db.emporioSale.update({ where: { id: idDe(vD) }, data: { franchisee_credit_charged: true } });
    console.log(`(fixture) vendas: ${vA.status} ${vB.status} ${vC.status} ${vD.status}`);
    if (vA.status !== 201 || vB.status !== 201 || vC.status !== 201 || vD.status !== 201) throw new Error(j([vA.corpo, vB.corpo, vC.corpo, vD.corpo]).slice(0, 600));
    const itA = (vA.corpo.data.items ?? []) as Dado[];
    const dev = await chamar(A.tok, R.ret, "POST", `emporio/sales/${idDe(vA)}/return`, { operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: A.reg, items: [{ sale_item_id: itA[0].id, quantity: 3 }] }, idDe(vA));
    if (dev.status !== 201) throw new Error(`devolução: ${dev.status} ${j(dev.corpo)}`);
    // Devolve 1 kg da venda antiga (crédito 4,00 em 4 kg: 1,00 volta): herda a regra da venda, fica fora da despesa.
    const itD = (vD.corpo.data.items ?? []) as Dado[];
    const devD = await chamar(A.tok, R.ret, "POST", `emporio/sales/${idDe(vD)}/return`, { operation_key: chave("devD"), refund_kind: "dinheiro", cash_register_id: A.reg, items: [{ sale_item_id: itD[0].id, quantity: 1 }] }, idDe(vD));
    if (devD.status !== 201) throw new Error(`devolução D: ${devD.status} ${j(devD.corpo)}`);
    // Devolve 1 kg da venda da Q490 (coluna em false, crédito 10,00 em 5 kg: 2,00 voltam): a devolução herda a regra
    // da venda e TIRA 2,00 da despesa de comissão do franqueado (10,00 viram 8,00). É o caso da venda de 15/12/2026 em produção.
    const itB = (vB.corpo.data.items ?? []) as Dado[];
    const devB = await chamar(A.tok, R.ret, "POST", `emporio/sales/${idDe(vB)}/return`, { operation_key: chave("devB"), refund_kind: "dinheiro", cash_register_id: A.reg, items: [{ sale_item_id: itB[0].id, quantity: 1 }] }, idDe(vB));
    if (devB.status !== 201) throw new Error(`devolução B: ${devB.status} ${j(devB.corpo)}`);

    // -------------------------------------------------------------------- 1
    await rodar("resultado", async () => {
      console.log("1. Resultado da loja");
      const r = await Res.resultadoDaLojaAction(A.db, A.owner, { establishment_id: A.L1, month: mesTxt });
      if (!r.ok) throw new Error(j(r));
      const v = r.data;
      check("commissions.sellers 3,00 (4,50 da venda menos 1,50 da devolução)", v.commissions.sellers === 3, j(v.commissions));
      check("commissions.franchisees 8,00 (10,00 menos 2,00 da devolução)", v.commissions.franchisees === 8, j(v.commissions));
      check("variable_expenses 11,00 (nenhuma outra despesa no mês)", v.variable_expenses === 11, String(v.variable_expenses));
      const semComissao = v.sales - v.cost;
      check("margin é vendas menos custo menos 11,00 (diminui 11,00 em relação ao mês sem as comissões)", Math.round((semComissao - v.margin) * 100) === 1100, `${v.sales} ${v.cost} ${v.margin}`);
      check("result também diminui 11,00 (sem outra linha no mês)", Math.round((semComissao - v.result) * 100) === 1100, `${semComissao} ${v.result}`);
      // Onda D (Q504): a venda antiga (coluna em true) tem 4,00 de crédito e 1,00 devolvido: é só repasse, informativo.
      check("franchisee_credit é o informativo das vendas da regra antiga (recebido 4, devolvido 1, pago 0)", v.franchisee_credit.paid === 0 && v.franchisee_credit.received === 4 && v.franchisee_credit.returned === 1, j(v.franchisee_credit));
      check("a venda antiga não entra na despesa: commissions.franchisees segue 8,00 (e não 12,00 nem 11,00)", v.commissions.franchisees === 8, j(v.commissions));
      const todas = await Res.resultadoDaLojaAction(A.db, A.owner, { establishment_id: "all", month: mesTxt });
      check("a visão somada traz commissions e a linha da loja também", todas.ok && todas.data.commissions.sellers === 3 && todas.data.stores?.[0]?.commissions.franchisees === 8, j(todas.ok ? todas.data.commissions : todas));
    });

    // -------------------------------------------------------------------- 2
    await rodar("dre competência", async () => {
      console.log("\n2. DRE por competência");
      const d = await Dre.lerDreAction(A.db, A.owner, { scope: "empresa", id: A.companyId, from: mesTxt, to: mesTxt, regime: "competencia" });
      if (!d.ok) throw new Error(j(d));
      const linha = d.data.lines.find((l) => l.key === "despesas_variaveis");
      const com = linha?.cost_centers?.find((c) => c.id === "comissoes");
      check('a linha "(-) Despesas variáveis" tem o subcentro "Comissões" de 11,00', com?.name === "Comissões" && com.amount === 11, j(linha));
      check("a linha soma 11,00", linha?.amount === 11, String(linha?.amount));
    });

    // -------------------------------------------------------------------- 3
    await rodar("dre caixa", async () => {
      console.log("\n3. DRE por caixa: o pagamento quita a despesa variável");
      const paidFrom = { establishment_id: A.L1, cash_register_id: A.reg };
      const pv = await Pagar.pagarVendedorAction(A.db, A.owner, S1, { operation_key: chave("pv"), amount: 3, paid_from: paidFrom });
      const pf = await PagarF.pagarFranqueadoAction(A.db, A.owner, F1, { operation_key: chave("pf"), amount: 8, paid_from: paidFrom });
      check("pagar 3,00 ao vendedor e 8,00 ao franqueado", pv.ok && pf.ok, j([pv, pf]).slice(0, 300));
      const d = await Dre.lerDreAction(A.db, A.owner, { scope: "empresa", id: A.companyId, from: mesTxt, to: mesTxt, regime: "caixa" });
      if (!d.ok) throw new Error(j(d));
      const pagas = d.data.lines.find((l) => l.key === "despesas_variaveis_pagas");
      const outras = d.data.lines.find((l) => l.key === "outras_saidas");
      check("despesas variáveis pagas: 3,00 (só a comissão do vendedor, Q504)", pagas?.amount === 3, String(pagas?.amount));
      check("outras saídas: 8,00 (o pagamento ao franqueado volta para ali, C4)", outras?.amount === 8, String(outras?.amount));
      check("nenhuma origem não mapeada", !d.data.gaps.some((g) => g.key === "origem_nao_mapeada"), j(d.data.gaps));
      const r = await Res.resultadoDaLojaAction(A.db, A.owner, { establishment_id: A.L1, month: mesTxt });
      check("pagar não conta a despesa de novo no Resultado (continua 11,00)", r.ok && r.data.variable_expenses === 11, r.ok ? String(r.data.variable_expenses) : j(r));

      // A entrada do cancelamento abate a mesma linha: pagar 3,00 e cancelar no mesmo mês deixa só os 8,00 do franqueado, em outras saídas.
      const { linhaDeCaixaDaOrigem } = await import("@/lib/emporio/dre");
      check("a entrada de pagamento_comissao cai em despesas_variaveis_pagas e a de pagamento_franqueado em outras",
        linhaDeCaixaDaOrigem("pagamento_comissao", "entrada", null).linha === "despesas_variaveis_pagas" &&
          linhaDeCaixaDaOrigem("pagamento_franqueado", "entrada", null).linha === "outras_entradas" && linhaDeCaixaDaOrigem("pagamento_franqueado", "saida", null).linha === "outras_saidas");
      const pagamentoId = String(pv.ok ? pv.data.payment.id : "");
      const canc = await Pagar.cancelarPagamentoDoVendedorAction(A.db, A.owner, S1, pagamentoId, { reason: "teste" });
      check("cancelar o pagamento de 3,00 ao vendedor", canc.ok, j(canc).slice(0, 300));
      const depois = await Dre.lerDreAction(A.db, A.owner, { scope: "empresa", id: A.companyId, from: mesTxt, to: mesTxt, regime: "caixa" });
      if (!depois.ok) throw new Error(j(depois));
      const pagasDepois = depois.data.lines.find((l) => l.key === "despesas_variaveis_pagas");
      const entradasDepois = depois.data.lines.find((l) => l.key === "outras_entradas");
      const entradasAntes = d.data.lines.find((l) => l.key === "outras_entradas");
      check("despesas variáveis pagas caem para 0,00 (o estorno abate a linha)", pagasDepois?.amount === 0, String(pagasDepois?.amount));
      check("o estorno não vira outras entradas", entradasDepois?.amount === entradasAntes?.amount, `${entradasAntes?.amount} -> ${entradasDepois?.amount}`);
      // Volta ao estado de antes para as seções seguintes.
      const repago = await Pagar.pagarVendedorAction(A.db, A.owner, S1, { operation_key: chave("pv2"), amount: 3, paid_from: paidFrom });
      check("pagar de novo os 3,00", repago.ok, j(repago).slice(0, 300));
    });

    // -------------------------------------------------------------------- 4
    await rodar("retrato antigo", async () => {
      console.log("\n4. Retrato de fechamento sem os campos novos");
      const B = await montar("B");
      const CB = await cliente(B, "M230 Cliente B");
      const SB = await vendedor(B, { name: "M230 Vendedor B", commission_pct: 10 });
      const v = await vender(B, CB, itensDe(B, ["a", 10]), [dinheiro(100)], { seller_id: SB });
      if (v.status !== 201) throw new Error(`venda B: ${v.status} ${j(v.corpo)}`);
      const vivo = await Res.resultadoDaLojaAction(B.db, B.owner, { establishment_id: B.L1, month: mesTxt });
      const dreVivo = await Dre.lerDreAction(B.db, B.owner, { scope: "empresa", id: B.companyId, from: mesTxt, to: mesTxt, regime: "competencia" });
      check("(controle) ao vivo, a comissão de 10,00 aparece", vivo.ok && vivo.data.commissions.sellers === 10, vivo.ok ? j(vivo.data.commissions) : j(vivo));

      const apuracao = JSON.parse(JSON.stringify(await Res.apurarLoja(B.db, B.L1, mes, janela))) as Dado;
      delete apuracao.comissaoVendedorCent;
      delete apuracao.comissaoFranqueadoCent;
      // O retrato antigo foi gravado antes da comissão: a margem dele não a subtraía.
      apuracao.margemCent += 1000;
      const dre = JSON.parse(JSON.stringify(await Dre.fatosParaORetrato(B.db, B.companyId, [{ id: B.L1 }], mes))) as Dado;
      for (const l of dre.lojas) delete l.comissaoCent;
      await B.db.emporioPeriodClose.create({
        data: scoped({
          company_id: B.companyId,
          month: mesTxt,
          kind: "economico",
          closed_at: new Date(),
          snapshot: { formato: 1, lojas: [{ establishment_id: B.L1, apuracao }], dre },
        }),
      });
      const r = await Res.resultadoDaLojaAction(B.db, B.owner, { establishment_id: B.L1, month: mesTxt });
      check("o Resultado do mês fechado abre sem erro", r.ok, j(r).slice(0, 200));
      check("comissão 0 e vem do retrato (frozen)", r.ok && r.data.commissions.sellers === 0 && r.data.commissions.franchisees === 0 && r.data.frozen.length === 1, r.ok ? j(r.data.commissions) : "");
      const d = await Dre.lerDreAction(B.db, B.owner, { scope: "empresa", id: B.companyId, from: mesTxt, to: mesTxt, regime: "competencia" });
      check("a DRE do mês fechado abre sem erro", d.ok, j(d).slice(0, 200));
      const var1 = d.ok ? d.data.lines.find((l) => l.key === "despesas_variaveis") : undefined;
      check("sem comissão na DRE do retrato antigo (sem subcentro Comissões)", !!var1 && !var1.cost_centers?.some((c) => c.id === "comissoes"), j(var1));
      const var0 = dreVivo.ok ? dreVivo.data.lines.find((l) => l.key === "despesas_variaveis") : undefined;
      check("(controle) a DRE viva tinha o subcentro Comissões de 10,00", !!var0?.cost_centers?.some((c) => c.id === "comissoes" && c.amount === 10), j(var0));
    });

    // -------------------------------------------------------------------- 5
    await rodar("relatório", async () => {
      console.log("\n5. Relatório de vendas por vendedor e por franqueado");
      const r = await Rel.relatorioDeVendasAction(A.db, A.owner, { from: hoje, to: hoje, establishment_id: A.L1 });
      if (!r.ok) throw new Error(j(r));
      const v = r.data.por_vendedor.find((x) => x.seller_id === S1);
      check("o vendedor tem comissão 3,00, 1 venda e total 120,00 (já sem a devolução)", v?.commission === 3 && v.sales_count === 1 && v.total === 120 && v.name === "M230 Vendedor Um", j(v));
      const sem = r.data.por_vendedor.find((x) => x.seller_id === null);
      check('a venda sem vendedor cai em "Sem vendedor" (50,00, comissão 0)', sem?.name === "Sem vendedor" && sem.total === 50 && sem.sales_count === 1 && sem.commission === 0, j(sem));
      check("a venda de franqueado não entra em por_vendedor (só 2 linhas)", r.data.por_vendedor.length === 2, j(r.data.por_vendedor));
      const f = r.data.por_franqueado.find((x) => x.franchisee_id === F1);
      check("por_franqueado: crédito 8,00, 1 venda de 40,00 (já sem a devolução)", f?.credit === 8 && f.sales_count === 1 && f.total === 40 && f.name === "M230 Franqueado", j(r.data.por_franqueado));
      check("por_loja continua somando tudo (50 + 50 + 120 + 30 da venda antiga já sem a devolução - 10 da devolução da venda do franqueado = 240)", r.data.por_loja.find((l) => l.establishment_id === A.L1)?.total === 240, j(r.data.por_loja.map((l) => l.total)));
      const { csvDosVendedores } = await import("@/lib/emporio/csv-estatisticas");
      const csv = csvDosVendedores(r.data).split("\r\n");
      check("o CSV tem a coluna Comissão", csv[0].replace(/^﻿/, "") === "Vendedor;Vendas;Total;Ticket médio;Comissão" && csv.some((l) => l.endsWith(";3,00")), csv.join(" | "));
      const { renderToStaticMarkup } = await import("react-dom/server");
      const React = await import("react");
      const { RelatorioEstatisticasA4 } = await import("@/components/emporio/impresso/relatorio-estatisticas-a4");
      const html = renderToStaticMarkup(React.createElement(RelatorioEstatisticasA4, { d: { tipo: "vendedores", r: r.data.por_vendedor }, loja: "Loja", periodo: null, emitidoEm: hoje } as never));
      check("o impresso tem a coluna Comissão", html.includes("Comissão") && html.includes("3,00"), html.slice(-300));
    });

    // -------------------------------------------------------------------- 6
    await rodar("inscrição estadual", async () => {
      console.log("\n6. Inscrição estadual no papel");
      const { renderToStaticMarkup } = await import("react-dom/server");
      const React = await import("react");
      const { PapelA4 } = await import("@/components/emporio/impresso/papel-a4");
      const { PapelCupom } = await import("@/components/emporio/impresso/papel-cupom");
      const impresso = async (cli: Dado) => {
        const v = await vender(A, cli, itensDe(A, ["a", 1]), [dinheiro(10)], { seller_id: null });
        const i = await Imp.lerImpressoDaVendaAction(A.db, A.owner, idDe(v));
        if (!i.ok) throw new Error(j(i));
        return i.data;
      };
      const com = await impresso(CA);
      check("o dado do papel traz inscricao_estadual 123.456.789", com.cliente?.inscricao_estadual === "123.456.789", j(com.cliente));
      const a4 = renderToStaticMarkup(React.createElement(PapelA4, { d: com }));
      const cupom = renderToStaticMarkup(React.createElement(PapelCupom, { d: com }));
      check('o A4 mostra "IE 123.456.789"', a4.includes("IE 123.456.789"), a4.slice(0, 200));
      check('o cupom mostra "IE 123.456.789"', cupom.includes("IE 123.456.789"), cupom.slice(0, 200));
      const sem = await impresso(CSem);
      check("sem inscrição: nulo no dado", sem.cliente?.inscricao_estadual === null, j(sem.cliente));
      const a4s = renderToStaticMarkup(React.createElement(PapelA4, { d: sem }));
      const cupons = renderToStaticMarkup(React.createElement(PapelCupom, { d: sem }));
      check("sem inscrição: nada de IE no A4 nem no cupom", !a4s.includes("IE ") && !cupons.includes("IE "), "");
    });

    // -------------------------------------------------------------------- 7
    await rodar("margem por produto", async () => {
      console.log("\n7. A margem por produto, por item e das vendas negativas fecha com o mês (Q681)");
      const Cat = await import("@/lib/actions/emporio-catalogo");
      const Est = await import("@/lib/actions/emporio-estoque");
      const C = await montar("C");
      const CC = await cliente(C, "M230 Cliente C");
      const S = await vendedor(C, { name: "M230 Vendedor C", commission_pct: 3.33 });
      const S30 = await vendedor(C, { name: "M230 Vendedor C30", commission_pct: 30 });
      const F = ((await C.db.emporioFranchisee.create({ data: scoped({ name: "M230 Franqueado C", phone: "11966665555" }) })) as Dado).id as string;
      // Produto de preço 5,00 e custo 4,00: margem de 1,00 antes da comissão.
      const catId = (await C.db.productCategory.findFirst({ select: { id: true } })).id as string;
      const prod = await Cat.criarProdutoEmporioAction(C.db, C.owner, { name: `M230 Milho C ${stamp}`, category_id: catId, base_unit: "quilograma" });
      if (!prod.ok) throw new Error(j(prod));
      const pres = await Cat.criarApresentacaoAction(C.db, C.owner, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
      if (!pres.ok) throw new Error(j(pres));
      const preco = await Cat.definirPrecoAction(C.db, C.owner, { establishment_id: C.L1, presentation_id: pres.data.id, price: 5 });
      const imp = await Est.implantarEstoqueAction(C.db, C.owner, { establishment_id: C.L1, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
      if (!preco.ok || !imp.ok) throw new Error(j([preco, imp]));

      const devolver = async (vendaId: string, produtoId: string, quantity: number) => {
        const item = await C.db.emporioSaleItem.findFirst({ where: { sale_id: vendaId, emporio_product_id: produtoId } });
        const r = await chamar(C.tok, R.ret, "POST", `emporio/sales/${vendaId}/return`, { operation_key: chave("devC"), refund_kind: "dinheiro", cash_register_id: C.reg, items: [{ sale_item_id: item.id, quantity }] }, vendaId);
        if (r.status !== 201) throw new Error(`devolução C: ${r.status} ${j(r.corpo)}`);
      };
      const comissionada = await vender(C, CC, itensDe(C, ["a", 3], ["b", 2]), [dinheiro(70)], { seller_id: S });
      const antiga = await vender(C, CC, itensDe(C, ["a", 5]), [dinheiro(60)], { franchisee_id: F, franchisee_credit: 10 });
      const negativa = await vender(C, CC, [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 1 }], [dinheiro(5)], { seller_id: S30 });
      if (comissionada.status !== 201 || antiga.status !== 201 || negativa.status !== 201) throw new Error(j([comissionada.corpo, antiga.corpo, negativa.corpo]).slice(0, 600));
      // Venda da regra antiga com crédito de franqueado como despesa (a migração é que marca a coluna).
      await C.db.emporioSale.update({ where: { id: idDe(antiga) }, data: { franchisee_credit_charged: false } });
      await devolver(idDe(comissionada), C.prodId, 1);
      await devolver(idDe(antiga), C.prodId, 1);

      const q = `establishment_id=${C.L1}&month=${mesTxt}`;
      const quadro = await chamar(C.tok, R.quadro, "GET", `emporio/result?${q}`);
      const margemDoMes = Math.round(Number(quadro.corpo?.data?.margin) * 100);
      check("(controle) o quadro do mês traz comissão de vendedor e 8,00 de crédito de franqueado",
        quadro.status === 200 && quadro.corpo.data.commissions.sellers > 0 && quadro.corpo.data.commissions.franchisees === 8, j(quadro.corpo?.data?.commissions));
      const soma = (xs: Dado[], campo: string) => xs.reduce((s, x) => s + Math.round(Number(x[campo]) * 100), 0);

      const prods = await chamar(C.tok, R.produtos, "GET", `emporio/result/products?${q}`);
      const linhas = (prods.corpo?.data?.top_margin ?? []) as Dado[];
      check("a soma das margens por produto é igual à margem do mês, ao centavo",
        prods.status === 200 && linhas.length === 3 && soma(linhas, "margin") === margemDoMes, `produtos ${soma(linhas, "margin") / 100}, mês ${margemDoMes / 100} (${linhas.length} produtos)`);

      const itens = await chamar(C.tok, R.itens, "GET", `emporio/result/items?from=${mesTxt}-01&to=${hoje}&establishment_id=${C.L1}`);
      const porItem = (itens.corpo?.data?.itens ?? []) as Dado[];
      check("a soma das margens do Resultado por item é igual à margem do mês",
        itens.status === 200 && porItem.length === 3 && soma(porItem, "contribuicao") === margemDoMes, `itens ${soma(porItem, "contribuicao") / 100}, mês ${margemDoMes / 100} ${itens.status}`);
      check("e o total do Resultado por item também", Math.round(Number(itens.corpo?.data?.total?.contribuicao) * 100) === margemDoMes, `total ${itens.corpo?.data?.total?.contribuicao}, mês ${margemDoMes / 100}`);

      // Rateio pelo valor do item (Q681), à mão:
      // comissão 3,33% de 70,00 = 2,33 sobre 30,00 (a) e 40,00 (b): 0,99 e 1,34 (o centavo que sobra vai para b).
      // Devolvido 1 de 3 kg de a: volta 0,99 / 3 = 0,33. Crédito 10,00 todo em a, devolvido 1 de 5 kg: 2,00.
      // a: vendas 60,00 - custo 24,00 - comissão 0,66 - crédito 8,00 = 27,34.
      // b: 40,00 - 8,00 - 1,34 = 30,66. Milho: 5,00 - 4,00 - 1,50 = -0,50. Soma 57,50.
      const esperado: [string, string, number][] = [["Ração", C.prodId, 27.34], ["Sal", C.prod2Id, 30.66], ["Milho", prod.data.id, -0.5]];
      for (const [nome, id, margem] of esperado) {
        const noProduto = linhas.find((l) => l.emporio_product_id === id);
        check(`por produto, ${nome}: margem ${margem}`, noProduto?.margin === margem, j(noProduto?.margin ?? "ausente"));
        const noItem = porItem.find((l) => l.id === id);
        check(`Resultado por item, ${nome}: margem ${margem}`, noItem?.contribuicao === margem, j(noItem?.contribuicao ?? "ausente"));
      }

      const neg = await chamar(C.tok, R.negativas, "GET", `emporio/result/negative-sales?${q}`);
      const lista = (neg.corpo?.data ?? []) as Dado[];
      const achada = lista.find((v) => v.sale_id === idDe(negativa));
      check("a venda de margem 1,00 antes da comissão aparece nas negativas, com -0,50", neg.status === 200 && achada?.margin === -0.5, j(lista));
      check('e a causa dela é "despesas_da_venda"', achada?.cause === "despesas_da_venda", j(achada ?? null));
      check("(continua) só ela está nas negativas", lista.every((v) => v.sale_id === idDe(negativa)), j(lista));
    });
  } finally {
    for (const id of tenantIds.reverse()) {
      await P.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, quote_id: null } }).catch(() => undefined);
      await P.emporioQuote.updateMany({ where: { tenant_id: id }, data: { sale_id: null, based_on_quote_id: null } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 100) : e})`));
    }
    await prisma.$disconnect();
  }
  console.log(falhas === 0 ? "\n✅ M230 passou" : `\n❌ M230: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
