import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M229: Onda C (Módulo 39, Meu Empório), a comissão do vendedor na venda e no orçamento (Q490 a Q493) e o
 * crédito do franqueado fora do total que o cliente paga. Roda: `npm run test:m229`
 *
 * Escrita da spec `2026-12-14-emporio-notas-e-saldo-projetado-design.md` (§11) e do brief da Task 3. Tudo passa
 * pela ROTA (Request construído), salvo o saldo do vendedor, lido pela action de saldo.
 *
 * 1: comissão sobre os itens com desconto, sem o frete; o pagamento soma itens mais frete.
 * 2: vendedor sem percentual. 3: o vendedor que vem marcado, "sem vendedor", e o Caixa.
 * 4: o franqueado: o cliente paga só os itens; vendedor e franqueado juntos.
 * 5: devolução proporcional da comissão e reembolso só dos itens. 6: cancelar tira do saldo.
 * 7: orçamento com vendedor faturado com franqueado. 8: vendedor arquivado.
 * 9: o percentual fica gravado; editar a venda. 10: o papel sem rateio do crédito. 11: isolamento.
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
const n = (x: unknown) => Number(x);
const cent = (x: unknown) => Math.round(Number(x) * 100);

console.log("💼 M229: Onda C, comissão do vendedor na venda e crédito do franqueado fora do total (Q490 a Q493)\n");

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
  tokCaixa: string;
  L1: string;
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
    data: { name: `M229 ${rotulo} ${stamp}`, document: `M229${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "fazenda", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const usuario = (sufixo: string, extra: Dado) =>
    prisma.user.create({
      data: { tenant_id: t.id, name: `M229 ${sufixo}`, email: `m229-${rotulo}-${sufixo}-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...extra },
    });
  const u = await usuario("own", papelDeFixture("OWNER"));
  const owner: Usuario = { id: u.id, role: "OWNER", email: u.email };
  const uCaixa = await usuario("caixa", { role: "OPERADOR", emporio_role: "caixa", emporio_keys: [] });

  const db = prismaForTenant(t.id) as Dado;
  const l1 = await Cat.criarEstabelecimentoAction(db, owner, { name: `M229 ${rotulo} Loja 1` });
  if (!l1.ok) throw new Error(`loja: ${j(l1)}`);
  const L1 = l1.data.id as string;
  await vincularTodas(prisma as Dado, t.id, [uCaixa.id], [L1]);

  const cat = await db.productCategory.create({ data: scoped({ name: `M229 categoria ${rotulo}` }) });
  const produto = async (nome: string, preco: number) => {
    const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `M229 ${nome} ${rotulo} ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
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

  const token = async (email: string) =>
    String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
  return {
    tenantId: t.id, db, owner, tok: await token(owner.email), tokCaixa: await token(uCaixa.email), L1, reg,
    prodId: p1.prodId, presId: p1.presId, prod2Id: p2.prodId, pres2Id: p2.presId,
  };
}

const R = {
  sellers: () => import("@/app/api/v1/emporio/sellers/route"),
  seller: () => import("@/app/api/v1/emporio/sellers/[id]/route"),
  archive: () => import("@/app/api/v1/emporio/sellers/[id]/archive/route"),
  franchisees: () => import("@/app/api/v1/emporio/franchisees/route"),
  sales: () => import("@/app/api/v1/emporio/sales/route"),
  sale: () => import("@/app/api/v1/emporio/sales/[id]/route"),
  cancel: () => import("@/app/api/v1/emporio/sales/[id]/cancel/route"),
  receipt: () => import("@/app/api/v1/emporio/sales/[id]/receipt/route"),
  ret: () => import("@/app/api/v1/emporio/sales/[id]/return/route"),
  replace: () => import("@/app/api/v1/emporio/sales/[id]/replace/route"),
  exchange: () => import("@/app/api/v1/emporio/sales/[id]/exchange/route"),
  quotes: () => import("@/app/api/v1/emporio/quotes/route"),
  quote: () => import("@/app/api/v1/emporio/quotes/[id]/route"),
};

type Resp = { status: number; corpo: Dado };
async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  let m: Dado;
  try {
    m = await rota();
  } catch (e) {
    return { status: 0, corpo: { import_error: e instanceof Error ? e.message.slice(0, 120) : String(e) } };
  }
  if (typeof m[metodo] !== "function") return { status: 0, corpo: { sem_metodo: metodo } };
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}
const erro = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

async function rodar(nome: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 3).join(" | ") : String(e));
  }
}

let seq = 0;
let cpfSeq = 0;
const chave = (p: string) => `m229-${p}-${stamp}-${(seq += 1)}`;
const idDe = (r: Resp) => String(r.corpo?.data?.id ?? "");

async function cliente(w: Mundo, nome: string) {
  const { prisma } = await import("@/lib/prisma");
  const cpfs = ["39053344705", "52998224725", "11144477735", "86288366757", "16899535009"];
  const cpf = cpfs[(cpfSeq += 1) % cpfs.length];
  return (await prisma.emporioCustomer.create({ data: { tenant_id: w.tenantId, name: nome, person_kind: "pf", document: cpf, phone: "11999990000" } as Dado })) as Dado;
}
const itensDe = (w: Mundo, ...q: [("a" | "b"), number][]) =>
  q.map(([k, quantity]) => (k === "a" ? { emporio_product_id: w.prodId, presentation_id: w.presId, quantity } : { emporio_product_id: w.prod2Id, presentation_id: w.pres2Id, quantity }));
const dinheiro = (amount: number) => ({ kind: "dinheiro", amount });

const vender = (w: Mundo, cli: Dado, items: Dado[], payments: Dado[], extra: Dado = {}, tok?: string) =>
  chamar(tok ?? w.tok, R.sales, "POST", "emporio/sales", { operation_key: chave("venda"), establishment_id: w.L1, cash_register_id: w.reg, customer_id: cli.id, items, payments, ...extra });
const orcar = (w: Mundo, cli: Dado, items: Dado[], extra: Dado = {}, tok?: string) =>
  chamar(tok ?? w.tok, R.quotes, "POST", "emporio/quotes", { operation_key: chave("orc"), establishment_id: w.L1, customer_id: cli.id, items, ...extra });
const vendedor = async (w: Mundo, corpo: Dado) => {
  const r = await chamar(w.tok, R.sellers, "POST", "emporio/sellers", corpo);
  if (r.status !== 201) throw new Error(`vendedor: ${r.status} ${j(r.corpo)}`);
  return idDe(r);
};
/**
 * Uma venda da regra da Q490 (a de 15/12/2026): o cliente pagou só os itens (mais o frete) e o crédito do franqueado
 * foi custo da loja. A action de hoje não a cria mais, então ela nasce sem franqueado e o banco recebe o franqueado,
 * o crédito e a coluna `franchisee_credit_charged = false`, como a migração deixou as vendas daquele dia.
 */
async function venderPelaQ490(w: Mundo, cli: Dado, items: Dado[], pago: number, franchisee_id: string, credito: number, extra: Dado = {}) {
  const r = await vender(w, cli, items, [dinheiro(pago)], { seller_id: null, ...extra });
  if (r.status === 201) {
    await w.db.emporioSale.update({
      where: { id: idDe(r) },
      data: { franchisee_id, franchisee_credit: credito, franchisee_credit_charged: false },
    });
  }
  return r;
}
const lerVenda = (w: Mundo, id: string) => chamar(w.tok, R.sale, "GET", `emporio/sales/${id}`, undefined, id);

async function main() {
  const { prisma, scoped } = await import("@/lib/prisma");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const P = prisma as Dado;
  try {
    const A = await montar("A");
    const B = await montar("B");
    const CA = await cliente(A, "M229 Cliente A");
    const saldoDoVendedorCent = (await import("@/lib/actions/emporio-vendedores")).saldoDoVendedorCent;
    const saldoDe = async (id: string) => (await saldoDoVendedorCent(A.db, [id])).get(id) ?? 0;
    const receitaDe = async (vendaId: string) =>
      n((await P.financialEntry.findFirst({ where: { related_module: "emporio", entry_type: "income", related_id: vendaId } }))?.amount);

    // -------------------------------------------------------------------- 1
    let S1 = "";
    await rodar("comissão", async () => {
      console.log("1. Comissão sobre os itens com desconto, sem o frete");
      S1 = await vendedor(A, { name: "M229 Vendedor Um", commission_pct: 2.5 });
      // 20 kg a R$ 10 = 200,00; desconto de 20,00 no total; frete de 15,00; paga 195,00.
      const v = await vender(A, CA, itensDe(A, ["a", 20]), [dinheiro(195)], { seller_id: S1, order_discount_amount: 20, freight_amount: 15 });
      check("a venda fecha: 201", v.status === 201, `${v.status} ${j(v.corpo)}`);
      const d = v.corpo?.data ?? {};
      check("net_amount 180,00 (itens menos desconto, sem frete)", n(d.net_amount) === 180, String(d.net_amount));
      check("seller_commission 4,50 e seller_commission_pct 2,5", n(d.seller_commission) === 4.5 && n(d.seller_commission_pct) === 2.5, `${d.seller_commission} ${d.seller_commission_pct}`);
      check("total_amount 195,00", n(d.total_amount) === 195, String(d.total_amount));
      check("seller_id e seller_name na resposta", d.seller_id === S1 && d.seller_name === "M229 Vendedor Um", `${d.seller_id} ${d.seller_name}`);
      check("os pagamentos somam 195,00", (d.payments ?? []).reduce((s: number, p: Dado) => s + cent(p.amount), 0) === 19500);
      check("a receita lançada é 195,00", (await receitaDe(idDe(v))) === 195, String(await receitaDe(idDe(v))));
      const a = await vender(A, CA, itensDe(A, ["a", 20]), [dinheiro(194)], { seller_id: S1, order_discount_amount: 20, freight_amount: 15 });
      check("pagar 194,00 (a menos) é recusado", a.status === 422 && a.corpo?.error?.field === "payments", `${a.status} ${j(a.corpo)}`);
      check("o saldo do vendedor tem a comissão (4,50)", (await saldoDe(S1)) === 450, String(await saldoDe(S1)));
    });

    // -------------------------------------------------------------------- 2
    await rodar("sem percentual", async () => {
      console.log("\n2. Vendedor sem percentual");
      const S = await vendedor(A, { name: "M229 Sem Percentual" });
      const v = await vender(A, CA, itensDe(A, ["a", 5]), [dinheiro(50)], { seller_id: S });
      check("201", v.status === 201, `${v.status} ${j(v.corpo)}`);
      const d = v.corpo?.data ?? {};
      check("comissão 0,00, percentual nulo e seller_id gravado", n(d.seller_commission) === 0 && d.seller_commission_pct === null && d.seller_id === S, `${d.seller_commission} ${d.seller_commission_pct} ${d.seller_id}`);
    });

    // -------------------------------------------------------------------- 3
    await rodar("vendedor marcado e Caixa", async () => {
      console.log("\n3. O vendedor que vem marcado, sem vendedor, e o Caixa");
      const SO = await vendedor(A, { name: "M229 Do Dono", commission_pct: 1, user_id: A.owner.id });
      const padrao = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)]);
      check("sem seller_id no corpo: vem o vendedor ligado a quem lança", padrao.status === 201 && padrao.corpo?.data?.seller_id === SO && n(padrao.corpo?.data?.seller_commission) === 1, `${padrao.status} ${padrao.corpo?.data?.seller_id}`);
      check("seller_user_id gravado é o usuário do vendedor", padrao.corpo?.data?.seller_user_id === A.owner.id, String(padrao.corpo?.data?.seller_user_id));
      const nenhum = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_id: null });
      check("seller_id null: sem vendedor", nenhum.status === 201 && nenhum.corpo?.data?.seller_id === null && n(nenhum.corpo?.data?.seller_commission) === 0 && nenhum.corpo?.data?.seller_user_id === null, `${nenhum.status} ${j(nenhum.corpo?.data?.seller_id)}`);
      const antigo = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_user_id: A.owner.id, seller_id: null });
      check("seller_user_id no corpo é descartado", antigo.status === 201 && antigo.corpo?.data?.seller_id === null, `${antigo.status} ${j(antigo.corpo)}`);
      const caixa = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], {}, A.tokCaixa);
      check("o Caixa sem vendedor fecha a venda (sem SELLER_REQUIRED)", caixa.status === 201 && caixa.corpo?.data?.seller_id === null, `${caixa.status} ${j(caixa.corpo)}`);
      const caixaEscolhe = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_id: S1 }, A.tokCaixa);
      check("o Caixa escolhendo um vendedor: ele vale", caixaEscolhe.status === 201 && caixaEscolhe.corpo?.data?.seller_id === S1, `${caixaEscolhe.status} ${j(caixaEscolhe.corpo)}`);
    });

    // -------------------------------------------------------------------- 4
    let F1 = "";
    await rodar("franqueado", async () => {
      console.log("\n4. O franqueado: a venda de hoje cobra o crédito (Q504), a da Q490 (coluna false) só os itens");
      const f = (await A.db.emporioFranchisee.create({ data: scoped({ name: "M229 Franqueado", phone: "11988887777" }) })) as Dado;
      F1 = f.id;
      // 8,5 kg a R$ 10 = 85,00, crédito de 100,00. Regra da Q490 (coluna false): o cliente pagou 85,00.
      const v = await venderPelaQ490(A, CA, itensDe(A, ["a", 8.5]), 85, F1, 100);
      check("venda da Q490 paga 85,00: 201", v.status === 201, `${v.status} ${j(v.corpo)}`);
      const d = (await lerVenda(A, idDe(v))).corpo?.data ?? {};
      check("total_amount 85,00 (sem o crédito), crédito 100,00 gravado e franchisee_credit_charged false", n(d.total_amount) === 85 && n(d.franchisee_credit) === 100 && d.franchisee_credit_charged === false, `${d.total_amount} ${d.franchisee_credit} ${d.franchisee_credit_charged}`);
      check("a receita lançada é 85,00", (await receitaDe(idDe(v))) === 85, String(await receitaDe(idDe(v))));
      check("seller_id nulo e comissão 0 (o vendedor do dono saiu, sem recusa)", d.seller_id === null && n(d.seller_commission) === 0, `${d.seller_id} ${d.seller_commission}`);
      // A venda de hoje: itens 85,00 mais o crédito 100,00 = 185,00.
      const hoje = await vender(A, CA, itensDe(A, ["a", 8.5]), [dinheiro(185)], { franchisee_id: F1, franchisee_credit: 100 });
      check("venda de hoje paga 185,00 (itens mais crédito): 201, total 185,00 e charged true", hoje.status === 201 && n(hoje.corpo?.data?.total_amount) === 185 && hoje.corpo?.data?.franchisee_credit_charged === true, `${hoje.status} ${j(hoje.corpo)}`);
      check("a receita da venda de hoje é 185,00", (await receitaDe(idDe(hoje))) === 185, String(await receitaDe(idDe(hoje))));
      const a = await vender(A, CA, itensDe(A, ["a", 8.5]), [dinheiro(85)], { franchisee_id: F1, franchisee_credit: 100 });
      check("venda de hoje paga só 85,00 (sem o crédito) é recusada no campo payments", a.status === 422 && a.corpo?.error?.field === "payments", `${a.status} ${j(a.corpo)}`);
      const dois = await vender(A, CA, itensDe(A, ["a", 8.5]), [dinheiro(185)], { franchisee_id: F1, franchisee_credit: 100, seller_id: S1 });
      check("seller_id e franqueado juntos: 422 SELLER_AND_FRANCHISEE no campo seller_id", erro(dois, 422, "seller_id", "SELLER_AND_FRANCHISEE"), `${dois.status} ${j(dois.corpo)}`);
      check("a mensagem é a combinada", dois.corpo?.error?.message === "Escolha o vendedor ou o franqueado, não os dois.", String(dois.corpo?.error?.message));
      const comNulo = await vender(A, CA, itensDe(A, ["a", 8.5]), [dinheiro(185)], { franchisee_id: F1, franchisee_credit: 100, seller_id: null });
      check("seller_id null com franqueado: vale", comNulo.status === 201, `${comNulo.status} ${j(comNulo.corpo)}`);
      const orc = await orcar(A, CA, itensDe(A, ["a", 8.5]), { seller_id: S1, franchisee_id: F1, franchisee_credit: 100 });
      check("orçamento com os dois: 422 SELLER_AND_FRANCHISEE", erro(orc, 422, "seller_id", "SELLER_AND_FRANCHISEE"), `${orc.status} ${j(orc.corpo)}`);
      const orcF = await orcar(A, CA, itensDe(A, ["a", 8.5]), { franchisee_id: F1, franchisee_credit: 100 });
      check("orçamento com franqueado: total 185,00 (com o crédito, Q504) e vendedor nulo", orcF.status === 201 && n(orcF.corpo?.data?.total_amount) === 185 && orcF.corpo?.data?.seller_id === null, `${orcF.status} ${orcF.corpo?.data?.total_amount} ${orcF.corpo?.data?.seller_id}`);
    });

    // -------------------------------------------------------------------- 5
    await rodar("devolução", async () => {
      console.log("\n5. A devolução tira a comissão na proporção");
      // 3 linhas de R$ 60,00 (3 kg do Sal): 180,00 a 2,5% = 4,50.
      const v = await vender(A, CA, itensDe(A, ["b", 3], ["b", 3], ["b", 3]), [dinheiro(180)], { seller_id: S1 });
      check("venda de 180,00 com comissão 4,50", v.status === 201 && n(v.corpo?.data?.seller_commission) === 4.5, `${v.status} ${j(v.corpo)}`);
      const itens = (v.corpo?.data?.items ?? []) as Dado[];
      const saldo0 = await saldoDe(S1);
      const dev = (item: Dado, quantity: number) =>
        chamar(A.tok, R.ret, "POST", `emporio/sales/${idDe(v)}/return`, { operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: A.reg, items: [{ sale_item_id: item.id, quantity }] }, idDe(v));
      const d1 = await dev(itens[0], 3);
      check("devolve 1 de 3 itens iguais: grava comissão 1,50 e reembolsa 60,00", d1.status === 201 && n(d1.corpo?.data?.seller_commission) === 1.5 && n(d1.corpo?.data?.amount) === 60, `${d1.status} ${j(d1.corpo)}`);
      const d2 = await dev(itens[1], 3);
      const d3 = await dev(itens[2], 3);
      const soma = cent(d1.corpo?.data?.seller_commission) + cent(d2.corpo?.data?.seller_commission) + cent(d3.corpo?.data?.seller_commission);
      check("os outros dois: 1,50 e 1,50, total igual a 4,50", n(d2.corpo?.data?.seller_commission) === 1.5 && n(d3.corpo?.data?.seller_commission) === 1.5 && soma === 450, `${d2.corpo?.data?.seller_commission} ${d3.corpo?.data?.seller_commission}`);
      check("o saldo do vendedor voltou ao de antes da venda", (await saldoDe(S1)) === saldo0 - 450, `${saldo0} -> ${await saldoDe(S1)}`);

      // Venda da Q490 (crédito não cobrado): o reembolso é só o valor dos itens, mesmo com crédito de franqueado.
      const vf = await venderPelaQ490(A, CA, itensDe(A, ["b", 3]), 60, F1, 10);
      const itF = (vf.corpo?.data?.items ?? []) as Dado[];
      const df = await chamar(A.tok, R.ret, "POST", `emporio/sales/${idDe(vf)}/return`, { operation_key: chave("devf"), refund_kind: "dinheiro", cash_register_id: A.reg, items: [{ sale_item_id: itF[0].id, quantity: 1 }] }, idDe(vf));
      check("com crédito de franqueado: devolve 1 de 3 e o cliente recebe só os itens (20,00)", df.status === 201 && n(df.corpo?.data?.amount) === 20, `${df.status} ${j(df.corpo)}`);
      check("a parte do crédito que volta ao franqueado fica gravada (3,33), fora do reembolso", n(df.corpo?.data?.franchisee_credit) === 3.33, String(df.corpo?.data?.franchisee_credit));
      const despesa = await P.financialEntry.findFirst({ where: { related_module: "emporio", entry_type: "expense", related_id: idDe(df) } });
      check("a despesa da devolução é 20,00", n(despesa?.amount) === 20, String(despesa?.amount));
      const mov = await P.cashMovement.findMany({ where: { sale_return_id: idDe(df) } });
      check("o dinheiro que sai da gaveta é 20,00", mov.length > 0 && mov.reduce((s: number, m: Dado) => s + cent(m.amount), 0) === 2000, j(mov.map((m: Dado) => m.amount)));
      const dfAlem = await chamar(A.tok, R.ret, "POST", `emporio/sales/${idDe(vf)}/return`, { operation_key: chave("devf2"), refund_kind: "dinheiro", cash_register_id: A.reg, items: [{ sale_item_id: itF[0].id, quantity: 2 }] }, idDe(vf));
      check("devolver o resto: reembolso 40,00 e o crédito fecha em 10,00 no total", dfAlem.status === 201 && n(dfAlem.corpo?.data?.amount) === 40 && cent(df.corpo?.data?.franchisee_credit) + cent(dfAlem.corpo?.data?.franchisee_credit) === 1000, `${dfAlem.status} ${j(dfAlem.corpo)}`);
    });

    // -------------------------------------------------------------------- 6
    await rodar("cancelar", async () => {
      console.log("\n6. Venda cancelada sai do saldo do vendedor");
      const S = await vendedor(A, { name: "M229 Cancela", commission_pct: 10 });
      const v = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_id: S });
      check("a comissão (10,00) está no saldo", (await saldoDe(S)) === 1000, String(await saldoDe(S)));
      const c = await chamar(A.tok, R.cancel, "POST", `emporio/sales/${idDe(v)}/cancel`, { reason: "teste", cash_register_id: A.reg }, idDe(v));
      check("cancelar: 200", c.status === 200, `${c.status} ${j(c.corpo)}`);
      check("o saldo do vendedor volta a 0", (await saldoDe(S)) === 0, String(await saldoDe(S)));
    });

    // -------------------------------------------------------------------- 7
    await rodar("orçamento faturado", async () => {
      console.log("\n7. Orçamento com vendedor faturado com franqueado");
      const SQ = await vendedor(A, { name: "M229 Do Orçamento", commission_pct: 4 });
      const q = await orcar(A, CA, itensDe(A, ["a", 10]), { seller_id: SQ });
      check("orçamento com vendedor: seller_id e seller_name na resposta", q.status === 201 && q.corpo?.data?.seller_id === SQ && q.corpo?.data?.seller_name === "M229 Do Orçamento", `${q.status} ${j(q.corpo)}`);
      const fat = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(120)], { quote_id: idDe(q), franchisee_id: F1, franchisee_credit: 20 });
      check("faturar com franchisee_id no corpo: o franqueado vence, sem recusa", fat.status === 201 && fat.corpo?.data?.franchisee_id === F1, `${fat.status} ${j(fat.corpo)}`);
      check("o vendedor do orçamento saiu e a comissão é 0", fat.corpo?.data?.seller_id === null && n(fat.corpo?.data?.seller_commission) === 0, `${fat.corpo?.data?.seller_id}`);
      const q2 = await orcar(A, CA, itensDe(A, ["a", 10]), { seller_id: SQ });
      const fat2 = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { quote_id: idDe(q2) });
      check("faturar sem franqueado: o vendedor do orçamento vale, com o percentual de hoje (4%: 4,00)", fat2.status === 201 && fat2.corpo?.data?.seller_id === SQ && n(fat2.corpo?.data?.seller_commission) === 4, `${fat2.status} ${j(fat2.corpo)}`);
    });

    // -------------------------------------------------------------------- 8
    await rodar("arquivado", async () => {
      console.log("\n8. Vendedor arquivado depois do orçamento");
      const S = await vendedor(A, { name: "M229 Vai Arquivar", commission_pct: 3 });
      const q = await orcar(A, CA, itensDe(A, ["a", 10]), { seller_id: S });
      const arq = await chamar(A.tok, R.archive, "POST", `emporio/sellers/${S}/archive`, {}, S);
      check("arquivar: 200", arq.status === 200, `${arq.status}`);
      const fat = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { quote_id: idDe(q) });
      check("o orçamento fatura com o vendedor arquivado", fat.status === 201 && fat.corpo?.data?.seller_id === S && n(fat.corpo?.data?.seller_commission) === 3, `${fat.status} ${j(fat.corpo)}`);
      const nova = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_id: S });
      check("venda nova com ele: 422 INVALID_SELLER no campo seller_id", erro(nova, 422, "seller_id", "INVALID_SELLER"), `${nova.status} ${j(nova.corpo)}`);
      const novoOrc = await orcar(A, CA, itensDe(A, ["a", 10]), { seller_id: S });
      check("orçamento novo com ele: 422 INVALID_SELLER", erro(novoOrc, 422, "seller_id", "INVALID_SELLER"), `${novoOrc.status}`);
    });

    // -------------------------------------------------------------------- 9
    await rodar("percentual gravado", async () => {
      console.log("\n9. O percentual fica gravado na venda");
      const S = await vendedor(A, { name: "M229 Muda", commission_pct: 2.5 });
      const S2 = await vendedor(A, { name: "M229 Outro", commission_pct: 10 });
      const v = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_id: S });
      check("comissão 2,50", n(v.corpo?.data?.seller_commission) === 2.5, String(v.corpo?.data?.seller_commission));
      await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${S}`, { commission_pct: 5 }, S);
      const relida = await lerVenda(A, idDe(v));
      check("mudar o percentual do vendedor não muda a venda antiga", n(relida.corpo?.data?.seller_commission) === 2.5 && n(relida.corpo?.data?.seller_commission_pct) === 2.5, j([relida.corpo?.data?.seller_commission, relida.corpo?.data?.seller_commission_pct]));
      const igual = await chamar(A.tok, R.replace, "POST", `emporio/sales/${idDe(v)}/replace`, { operation_key: chave("rep"), items: itensDe(A, ["a", 20]), payments: [dinheiro(200)], seller_id: S, reason: "teste" }, idDe(v));
      check("editar com o mesmo vendedor mantém o percentual gravado (2,5%: 5,00)", igual.status === 201 && n(igual.corpo?.data?.seller_commission_pct) === 2.5 && n(igual.corpo?.data?.seller_commission) === 5, `${igual.status} ${j(igual.corpo)}`);
      const omitido = await chamar(A.tok, R.replace, "POST", `emporio/sales/${idDe(igual)}/replace`, { operation_key: chave("rep"), items: itensDe(A, ["a", 10]), payments: [dinheiro(100)], reason: "teste" }, idDe(igual));
      check("editar sem seller_id mantém o vendedor e o percentual gravado", omitido.status === 201 && omitido.corpo?.data?.seller_id === S && n(omitido.corpo?.data?.seller_commission_pct) === 2.5, `${omitido.status} ${j(omitido.corpo)}`);
      const troca = await chamar(A.tok, R.replace, "POST", `emporio/sales/${idDe(omitido)}/replace`, { operation_key: chave("rep"), items: itensDe(A, ["a", 10]), payments: [dinheiro(100)], seller_id: S2, reason: "teste" }, idDe(omitido));
      check("trocar de vendedor usa o percentual de hoje do novo (10%: 10,00)", troca.status === 201 && troca.corpo?.data?.seller_id === S2 && n(troca.corpo?.data?.seller_commission_pct) === 10 && n(troca.corpo?.data?.seller_commission) === 10, `${troca.status} ${j(troca.corpo)}`);
      const sem = await chamar(A.tok, R.replace, "POST", `emporio/sales/${idDe(troca)}/replace`, { operation_key: chave("rep"), items: itensDe(A, ["a", 10]), payments: [dinheiro(100)], seller_id: null, reason: "teste" }, idDe(troca));
      check("editar com seller_id null tira o vendedor", sem.status === 201 && sem.corpo?.data?.seller_id === null && n(sem.corpo?.data?.seller_commission) === 0, `${sem.status} ${j(sem.corpo)}`);
    });

    // -------------------------------------------------------------------- 10
    await rodar("impresso", async () => {
      console.log("\n10. O papel da venda da Q490 com crédito de franqueado (sem rateio)");
      // 2 kg de Ração (10,00) e 1 kg de Sal (20,00) = 40,00, mais frete de 5,00, com crédito de 8,00 não cobrado.
      const v = await venderPelaQ490(A, CA, itensDe(A, ["a", 2], ["b", 1]), 45, F1, 8, { freight_amount: 5 });
      check("a venda da Q490 com crédito e frete fecha em 45,00", v.status === 201 && n((await lerVenda(A, idDe(v))).corpo?.data?.total_amount) === 45, `${v.status} ${j(v.corpo)}`);
      const r = await chamar(A.tok, R.receipt, "GET", `emporio/sales/${idDe(v)}/receipt`, undefined, idDe(v));
      const totais = ((r.corpo?.data?.itens ?? []) as Dado[]).map((i) => cent(i.total)).sort((a, b) => a - b);
      check("os itens saem com o preço de lista, sem rateio do crédito (20,00 e 20,00)", totais.length === 2 && totais[0] === 2000 && totais[1] === 2000, j(totais));
      check("o total do papel é itens mais frete (45,00)", cent(r.corpo?.data?.total) === 4500, String(r.corpo?.data?.total));
    });

    // -------------------------------------------------------------------- 11
    await rodar("isolamento", async () => {
      console.log("\n11. Isolamento entre contas");
      const SB = await vendedor(B, { name: "M229 Vendedor de B", commission_pct: 5 });
      const v = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_id: SB });
      check("seller_id de outra conta na venda: 422 INVALID_SELLER", erro(v, 422, "seller_id", "INVALID_SELLER"), `${v.status} ${j(v.corpo)}`);
      const q = await orcar(A, CA, itensDe(A, ["a", 10]), { seller_id: SB });
      check("seller_id de outra conta no orçamento: 422 INVALID_SELLER", erro(q, 422, "seller_id", "INVALID_SELLER"), `${q.status} ${j(q.corpo)}`);
    });

    // -------------------------------------------------------------------- 12
    await rodar("troca", async () => {
      console.log("\n12. A troca: a venda nova tem comissão própria e a devolvida estorna a da antiga");
      const S = await vendedor(A, { name: "M229 Da Troca", commission_pct: 10 });
      // 10 kg de Ração (10,00) = 100,00, comissão 10,00.
      const v = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { seller_id: S });
      check("a venda original tem comissão 10,00", v.status === 201 && n(v.corpo?.data?.seller_commission) === 10, `${v.status} ${j(v.corpo)}`);
      const saldo0 = await saldoDe(S);
      const itemId = ((v.corpo?.data?.items ?? []) as Dado[])[0]?.id;
      // Devolve os 10 kg (100,00) e leva 4 kg de Sal (20,00) = 80,00: a venda nova sai de graça pela troca e sobra 20,00 ao cliente.
      const tr = await chamar(
        A.tok, R.exchange, "POST", `emporio/sales/${idDe(v)}/exchange`,
        { operation_key: chave("tr"), cash_register_id: A.reg, items_devolvidos: [{ sale_item_id: itemId, quantity: 10 }], venda: { customer_id: CA.id, items: itensDe(A, ["b", 4]), payments: [] } },
        idDe(v),
      );
      check("a troca fecha: 201", tr.status === 201, `${tr.status} ${j(tr.corpo)}`);
      const dev = tr.corpo?.data?.devolucao ?? {};
      const nova = tr.corpo?.data?.venda ?? {};
      check("a devolvida estorna a comissão da antiga (10,00)", n(dev.seller_commission) === 10, String(dev.seller_commission));
      check("a venda nova tem o mesmo vendedor e comissão própria: 10% de 80,00 = 8,00", nova.seller_id === S && n(nova.net_amount) === 80 && n(nova.seller_commission) === 8, `${nova.seller_id} ${nova.net_amount} ${nova.seller_commission}`);
      check("o saldo do vendedor: menos 10,00 da devolvida, mais 8,00 da nova", (await saldoDe(S)) === saldo0 - 1000 + 800, `${saldo0} -> ${await saldoDe(S)}`);
    });

    // -------------------------------------------------------------------- 13
    await rodar("desconto no total", async () => {
      console.log("\n13. Itens desiguais com desconto no total: a comissão é sobre o net já descontado");
      const S = await vendedor(A, { name: "M229 Desconto", commission_pct: 3 });
      // 7 kg de Ração (70,00) e 3 kg de Sal (60,00) = 130,00, menos 13,00 no total = 117,00; 3% de 117,00 = 3,51.
      const v = await vender(A, CA, itensDe(A, ["a", 7], ["b", 3]), [dinheiro(117)], { seller_id: S, order_discount_amount: 13 });
      check("a venda fecha: 201", v.status === 201, `${v.status} ${j(v.corpo)}`);
      const d = v.corpo?.data ?? {};
      const somaItens = ((d.items ?? []) as Dado[]).reduce((s, i) => s + cent(i.total), 0);
      check("net_amount 117,00 e os itens (já com o rateio do desconto) somam 117,00", n(d.net_amount) === 117 && somaItens === 11700, `${d.net_amount} ${somaItens}`);
      check("seller_commission = round2(net_amount x pct / 100) = 3,51", n(d.seller_commission) === 3.51, String(d.seller_commission));
      check("o saldo do vendedor é 3,51", (await saldoDe(S)) === 351, String(await saldoDe(S)));
    });

    // -------------------------------------------------------------------- 14
    await rodar("orçamento sem vendedor", async () => {
      console.log("\n14. Orçamento salvo sem vendedor, faturado por quem tem vendedor ligado, sai sem vendedor");
      // O Dono tem vendedor ligado (seção 3): sem `seller_id` no corpo, uma venda direta dele sai com ele.
      const direta = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)]);
      check("a venda direta do Dono sai com o vendedor ligado a ele (o padrão existe)", !!direta.corpo?.data?.seller_id, j(direta.corpo?.data?.seller_id));
      const q = await orcar(A, CA, itensDe(A, ["a", 10]), { seller_id: null });
      check("o orçamento nasce sem vendedor", q.status === 201 && q.corpo?.data?.seller_id === null, `${q.status} ${j(q.corpo?.data?.seller_id)}`);
      const fat = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { quote_id: idDe(q) });
      check("faturado: 201, sem vendedor e comissão 0 (não herda o de quem fatura)", fat.status === 201 && fat.corpo?.data?.seller_id === null && n(fat.corpo?.data?.seller_commission) === 0, `${fat.status} ${j(fat.corpo?.data?.seller_id)} ${fat.corpo?.data?.seller_commission}`);
    });

    // -------------------------------------------------------------------- 15
    await rodar("editar venda de orçamento", async () => {
      console.log("\n15. Editar a venda que veio de orçamento: o vendedor é o do corpo ou o da venda, nunca o do orçamento");
      const SO = await vendedor(A, { name: "M229 Orçou", commission_pct: 4 });
      const SN = await vendedor(A, { name: "M229 Vendeu", commission_pct: 10 });
      const SA = await vendedor(A, { name: "M229 Saiu", commission_pct: 3 });
      await chamar(A.tok, R.archive, "POST", `emporio/sellers/${SA}/archive`, {}, SA);
      const q = await orcar(A, CA, itensDe(A, ["a", 10]), { seller_id: SO });
      const v = await vender(A, CA, itensDe(A, ["a", 10]), [dinheiro(100)], { quote_id: idDe(q) });
      check("a venda nasce com o vendedor do orçamento", v.corpo?.data?.seller_id === SO, `${v.status} ${j(v.corpo?.data?.seller_id)}`);
      const editar = (id: string, extra: Dado) =>
        chamar(A.tok, R.replace, "POST", `emporio/sales/${id}/replace`, { operation_key: chave("rep"), items: itensDe(A, ["a", 10]), payments: [dinheiro(100)], reason: "teste", ...extra }, id);
      const viu = (r: Resp) => `${r.status} ${j([r.corpo?.data?.seller_id, r.corpo?.data?.seller_commission, r.corpo?.error])}`;

      const arquivado = await editar(idDe(v), { seller_id: SA });
      check("trocar por vendedor arquivado: 422 INVALID_SELLER", erro(arquivado, 422, "seller_id", "INVALID_SELLER"), viu(arquivado));
      await P.emporioSeller.update({ where: { id: SO }, data: { commission_pct: 6 } });
      const omitido = await editar(idDe(v), {});
      check("sem seller_id: fica o da venda, com o percentual gravado (4%)", omitido.status === 201 && omitido.corpo?.data?.seller_id === SO && n(omitido.corpo?.data?.seller_commission) === 4, viu(omitido));
      const troca = await editar(idDe(omitido), { seller_id: SN });
      check("trocar o vendedor vale, com a comissão do novo (10,00)", troca.status === 201 && troca.corpo?.data?.seller_id === SN && n(troca.corpo?.data?.seller_commission) === 10, viu(troca));
      check("a venda editada segue ligada ao orçamento", (await P.emporioQuote.findFirst({ where: { id: idDe(q) } }))?.sale_id === idDe(troca), "");
      check("a comissão saiu do vendedor antigo e foi para o novo", (await saldoDe(SO)) === 0 && (await saldoDe(SN)) === 1000, j([await saldoDe(SO), await saldoDe(SN)]));
      const sem = await editar(idDe(troca), { seller_id: null });
      check("seller_id null tira o vendedor", sem.status === 201 && sem.corpo?.data?.seller_id === null && n(sem.corpo?.data?.seller_commission) === 0, viu(sem));
      const semOmitido = await editar(idDe(sem), {});
      check("venda sem vendedor, editada sem seller_id, continua sem", semOmitido.status === 201 && semOmitido.corpo?.data?.seller_id === null, viu(semOmitido));
    });
  } finally {
    for (const id of tenantIds.reverse()) {
      await P.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, quote_id: null } }).catch(() => undefined);
      await P.emporioQuote.updateMany({ where: { tenant_id: id }, data: { sale_id: null, based_on_quote_id: null } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 100) : e})`));
    }
    await prisma.$disconnect();
  }
  console.log(falhas === 0 ? "\n✅ M229 passou" : `\n❌ M229: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
