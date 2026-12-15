import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M237: Onda D (Módulo 39, Meu Empório), o crédito do franqueado volta a ser cobrado do cliente (Q504) e as vendas
 * da Q490 (coluna `franchisee_credit_charged = false`) seguem como foram (Q505). Roda: `npm run test:m237`
 *
 * Venda de hoje e venda da Q490 lado a lado (a segunda gravada direto no banco, como a migração deixou a de
 * 15/12/2026), nos quatro lugares em que a regra aparece:
 * 1: o total, os pagamentos e a receita. 2: o impresso (rateio nos itens x papel de sempre).
 * 3: a devolução, parcial e total. 4: a troca. 5: o orçamento com crédito, no total, no papel e faturado.
 * 6: a venda editada mantém a regra que tinha.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💼 M237: Onda D, o crédito do franqueado nas duas regras (Q504, Q505)\n");

const SENHA = "SenhaForte#2026";
const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

const j = (x: unknown) => JSON.stringify(x);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const n = (x: unknown) => Number(x);
const cent = (x: unknown) => Math.round(Number(x) * 100);

type Mundo = {
  tenantId: string;
  db: Dado;
  owner: Dado;
  tok: string;
  L1: string;
  reg: string;
  prodId: string;
  presId: string;
  prod2Id: string;
  pres2Id: string;
};

async function montar(rotulo: string): Promise<Mundo> {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { papelDeFixture } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const t = await prisma.tenant.create({
    data: { name: `M237 ${rotulo} ${stamp}`, document: `M237${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "fazenda", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const u = await prisma.user.create({
    data: { tenant_id: t.id, name: `M237 own`, email: `m237-${rotulo}-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
  });
  const owner = { id: u.id, role: "OWNER" as const, email: u.email };

  const db = prismaForTenant(t.id) as Dado;
  const l1 = await Cat.criarEstabelecimentoAction(db, owner, { name: `M237 ${rotulo} Loja 1` });
  if (!l1.ok) throw new Error(`loja: ${j(l1)}`);
  const L1 = l1.data.id as string;

  const cat = await db.productCategory.create({ data: scoped({ name: `M237 categoria ${rotulo}` }) });
  const produto = async (nome: string, preco: number) => {
    const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `M237 ${nome} ${rotulo} ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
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
  return { tenantId: t.id, db, owner, tok, L1, reg, prodId: p1.prodId, presId: p1.presId, prod2Id: p2.prodId, pres2Id: p2.presId };
}

const R = {
  sales: () => import("@/app/api/v1/emporio/sales/route"),
  sale: () => import("@/app/api/v1/emporio/sales/[id]/route"),
  receipt: () => import("@/app/api/v1/emporio/sales/[id]/receipt/route"),
  ret: () => import("@/app/api/v1/emporio/sales/[id]/return/route"),
  replace: () => import("@/app/api/v1/emporio/sales/[id]/replace/route"),
  exchange: () => import("@/app/api/v1/emporio/sales/[id]/exchange/route"),
  cancel: () => import("@/app/api/v1/emporio/sales/[id]/cancel/route"),
  agreements: () => import("@/app/api/v1/emporio/customers/[id]/agreements/route"),
  receive: () => import("@/app/api/v1/emporio/receivables/receive/route"),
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

async function rodar(nome: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 3).join(" | ") : String(e));
  }
}

let seq = 0;
const chave = (p: string) => `m237-${p}-${stamp}-${(seq += 1)}`;
const idDe = (r: Resp) => String(r.corpo?.data?.id ?? "");
const itensDe = (w: Mundo, ...q: [("a" | "b"), number][]) =>
  q.map(([k, quantity]) => (k === "a" ? { emporio_product_id: w.prodId, presentation_id: w.presId, quantity } : { emporio_product_id: w.prod2Id, presentation_id: w.pres2Id, quantity }));
const dinheiro = (amount: number) => ({ kind: "dinheiro", amount });

const vender = (w: Mundo, cli: Dado, items: Dado[], payments: Dado[], extra: Dado = {}) =>
  chamar(w.tok, R.sales, "POST", "emporio/sales", { operation_key: chave("venda"), establishment_id: w.L1, cash_register_id: w.reg, customer_id: cli.id, items, payments, seller_id: null, ...extra });
const orcar = (w: Mundo, cli: Dado, items: Dado[], extra: Dado = {}) =>
  chamar(w.tok, R.quotes, "POST", "emporio/quotes", { operation_key: chave("orc"), establishment_id: w.L1, customer_id: cli.id, items, seller_id: null, ...extra });
const lerVenda = (w: Mundo, id: string) => chamar(w.tok, R.sale, "GET", `emporio/sales/${id}`, undefined, id);
const papel = (w: Mundo, id: string) => chamar(w.tok, R.receipt, "GET", `emporio/sales/${id}/receipt`, undefined, id);

/**
 * Uma venda da regra da Q490 (a de 15/12/2026): o cliente pagou só os itens (mais o frete) e o crédito foi custo da
 * loja. A action de hoje não a cria mais: ela nasce sem franqueado e o banco recebe o franqueado, o crédito e a
 * coluna em `false`, como a migração deixou a venda daquele dia.
 */
async function venderPelaQ490(w: Mundo, cli: Dado, items: Dado[], pago: number, franchisee_id: string, credito: number, extra: Dado = {}) {
  const r = await vender(w, cli, items, [dinheiro(pago)], extra);
  if (r.status === 201) {
    await w.db.emporioSale.update({ where: { id: idDe(r) }, data: { franchisee_id, franchisee_credit: credito, franchisee_credit_charged: false } });
  }
  return r;
}

async function main() {
  const { prisma, scoped } = await import("@/lib/prisma");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const P = prisma as Dado;
  try {
    const A = await montar("A");
    const cli = (await P.emporioCustomer.create({
      data: { tenant_id: A.tenantId, name: "M237 Cliente", person_kind: "pf", document: "39053344705", phone: "11999990000" } as Dado,
    })) as Dado;
    const F = ((await A.db.emporioFranchisee.create({ data: scoped({ name: "M237 Franqueado", phone: "11988887777" }) })) as Dado).id as string;
    const receitaDe = async (vendaId: string) =>
      n((await P.financialEntry.findFirst({ where: { related_module: "emporio", entry_type: "income", related_id: vendaId } }))?.amount);
    const caixaDe = async (devolucaoId: string) => {
      const mov = await P.cashMovement.findMany({ where: { sale_return_id: devolucaoId } });
      return mov.reduce((s: number, m: Dado) => s + cent(m.amount), 0);
    };
    const devolver = (id: string, itemId: string, quantity: number, k: string) =>
      chamar(A.tok, R.ret, "POST", `emporio/sales/${id}/return`, { operation_key: chave(k), refund_kind: "dinheiro", cash_register_id: A.reg, items: [{ sale_item_id: itemId, quantity }] }, id);

    // -------------------------------------------------------------------- 1
    await rodar("total", async () => {
      console.log("1. Total, pagamentos e receita: venda de hoje e venda da Q490, lado a lado");
      // 6 kg de Ração (60,00) e 2 kg de Sal (40,00) = 100,00, crédito de 10,00.
      const hoje = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(110)], { franchisee_id: F, franchisee_credit: 10 });
      check("venda de hoje paga 110,00 (itens mais crédito): 201", hoje.status === 201, `${hoje.status} ${j(hoje.corpo)}`);
      const dh = (await lerVenda(A, idDe(hoje))).corpo?.data ?? {};
      check("charged true, total_amount 110,00, net_amount 100,00", dh.franchisee_credit_charged === true && n(dh.total_amount) === 110 && n(dh.net_amount) === 100, `${dh.franchisee_credit_charged} ${dh.total_amount} ${dh.net_amount}`);
      check("a receita lançada é 110,00", (await receitaDe(idDe(hoje))) === 110, String(await receitaDe(idDe(hoje))));
      const curto = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(100)], { franchisee_id: F, franchisee_credit: 10 });
      check("venda de hoje paga só 100,00: recusada no campo payments, com a frase do crédito", curto.status === 422 && curto.corpo?.error?.field === "payments" && String(curto.corpo?.error?.message).includes("crédito do franqueado"), `${curto.status} ${j(curto.corpo)}`);
      const demais = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(120)], { franchisee_id: F, franchisee_credit: 10 });
      check("venda de hoje paga 120,00 (sobra): recusada", demais.status === 422, `${demais.status}`);
      const antigaV = await venderPelaQ490(A, cli, itensDe(A, ["a", 6], ["b", 2]), 100, F, 10);
      const da = (await lerVenda(A, idDe(antigaV))).corpo?.data ?? {};
      check("venda da Q490: charged false, total_amount 100,00 (sem o crédito), crédito 10,00 gravado", da.franchisee_credit_charged === false && n(da.total_amount) === 100 && n(da.franchisee_credit) === 10, `${da.franchisee_credit_charged} ${da.total_amount} ${da.franchisee_credit}`);
      check("a receita da venda da Q490 é 100,00", (await receitaDe(idDe(antigaV))) === 100, String(await receitaDe(idDe(antigaV))));
      const gravada = await P.emporioSale.findUnique({ where: { id: idDe(hoje) } });
      check("a coluna gravada na venda de hoje é true", gravada?.franchisee_credit_charged === true, String(gravada?.franchisee_credit_charged));
    });

    // -------------------------------------------------------------------- 2
    await rodar("impresso", async () => {
      console.log("\n2. O impresso: crédito rateado nos itens (hoje) x papel de sempre (Q490)");
      const hoje = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(110)], { franchisee_id: F, franchisee_credit: 10 });
      const rh = await papel(A, idDe(hoje));
      const th = ((rh.corpo?.data?.itens ?? []) as Dado[]).map((i) => cent(i.total));
      check("venda de hoje: os itens saem 66,00 e 44,00 e o total é 110,00", th.length === 2 && th[0] === 6600 && th[1] === 4400 && cent(rh.corpo?.data?.total) === 11000, `${j(th)} ${rh.corpo?.data?.total}`);
      check("nenhum texto de franqueado no papel", !j(rh.corpo).toLowerCase().includes("franqueado") && !j(rh.corpo).toLowerCase().includes("franchisee"), j(rh.corpo).slice(0, 200));
      const antiga = await venderPelaQ490(A, cli, itensDe(A, ["a", 6], ["b", 2]), 100, F, 10);
      const ra = await papel(A, idDe(antiga));
      const ta = ((ra.corpo?.data?.itens ?? []) as Dado[]).map((i) => cent(i.total));
      check("venda da Q490: os itens saem 60,00 e 40,00 (sem rateio) e o total é 100,00", ta.length === 2 && ta[0] === 6000 && ta[1] === 4000 && cent(ra.corpo?.data?.total) === 10000, `${j(ta)} ${ra.corpo?.data?.total}`);
      const tres = await vender(A, cli, itensDe(A, ["a", 1], ["a", 1], ["a", 1]), [dinheiro(40)], { franchisee_id: F, franchisee_credit: 10 });
      const rt = ((await papel(A, idDe(tres))).corpo?.data ?? {}) as Dado;
      const t3 = ((rt.itens ?? []) as Dado[]).map((i) => cent(i.total));
      check("três itens de 10,00 com crédito 10,00: a soma fecha em 40,00, cada um perto de 13,33", t3.length === 3 && t3.reduce((a, b) => a + b, 0) === 4000 && cent(rt.total) === 4000 && t3.every((c) => c >= 1333 && c <= 1334), `${j(t3)} ${rt.total}`);
      const comFrete = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(115)], { franchisee_id: F, franchisee_credit: 10, freight_amount: 5 });
      const rf = ((await papel(A, idDe(comFrete))).corpo?.data ?? {}) as Dado;
      check("com frete 5,00: total do papel 115,00 e itens 66,00 e 44,00", cent(rf.total) === 11500 && (rf.itens ?? []).length === 2 && cent(rf.itens[0].total) === 6600, `${rf.total} ${j(rf.itens)}`);

      // O total do papel é sempre o que o cliente paga, e as linhas fecham com ele (granel quebrado, desconto no total,
      // crédito e frete juntos): 1,333 kg a 10,00 e 1,5 kg a 20,00 = 43,33; desconto 3,00; crédito 10,00; frete 5,00.
      const quebrada = await vender(A, cli, itensDe(A, ["a", 1.333], ["b", 1.5]), [dinheiro(55.33)], { franchisee_id: F, franchisee_credit: 10, freight_amount: 5, order_discount_amount: 3 });
      check("(fixture) a venda de granel quebrado com desconto, crédito e frete passa", quebrada.status === 201, `${quebrada.status} ${j(quebrada.corpo)}`);
      const vq = (await lerVenda(A, idDe(quebrada))).corpo?.data ?? {};
      const rq = ((await papel(A, idDe(quebrada))).corpo?.data ?? {}) as Dado;
      const somaLinhas = ((rq.itens ?? []) as Dado[]).reduce((s: number, i: Dado) => s + cent(i.total), 0);
      const somaPago = ((rq.pagamentos ?? []) as Dado[]).reduce((s: number, p: Dado) => s + cent(p.valor), 0);
      check("granel quebrado: o total do papel é o total da venda e a soma dos pagamentos", cent(rq.total) === cent(vq.total_amount) && cent(rq.total) === somaPago, `${rq.total} ${vq.total_amount} ${somaPago}`);
      check("granel quebrado: soma das linhas menos desconto mais frete é o total do papel", somaLinhas - cent(vq.discount_amount) + cent(rq.frete) === cent(rq.total), `${somaLinhas} ${vq.discount_amount} ${rq.frete} ${rq.total}`);
      check("granel quebrado: o subtotal do papel é a soma das linhas", cent(rq.subtotal) === somaLinhas, `${rq.subtotal} ${somaLinhas}`);
      // Varre combinações de quantidade quebrada e desconto: o papel nunca se afasta do total pago.
      let divergentes = 0;
      const amostra: string[] = [];
      const combos = [[0.333, 0.777, 0.01], [2.449, 1.001, 0.07], [0.005, 3.333, 0.5], [7.777, 0.123, 1.11], [1.666, 1.666, 0.33], [0.015, 0.025, 0], [3.141, 2.718, 2.99]] as [number, number, number][];
      // a segunda volta põe o desconto de 3% na primeira linha (preço praticado abaixo do sugerido)
      for (const [volta, qa, qb, desc] of [0, 1].flatMap((vo) => combos.map((c) => [vo, ...c] as [number, number, number, number]))) {
        const itensV = itensDe(A, ["a", qa], ["b", qb]).map((it, k) => (volta === 1 && k === 0 ? { ...it, discount_pct: 3 } : it));
        const prov = await vender(A, cli, itensV, [dinheiro(1)], { franchisee_id: F, franchisee_credit: 10, freight_amount: 5, order_discount_amount: desc });
        // a recusa por pagamento curto devolve o total esperado na mensagem: usa-se a venda criada com o valor certo
        const valoresDaRecusa = String(prov.corpo?.error?.message ?? "").match(/\d+,\d{2}/g) ?? [];
        const alvo = Number((valoresDaRecusa[valoresDaRecusa.length - 1] ?? "0").replace(",", "."));
        const v2 = await vender(A, cli, itensV, [dinheiro(alvo)], { franchisee_id: F, franchisee_credit: 10, freight_amount: 5, order_discount_amount: desc });
        if (v2.status !== 201) { amostra.push(`recusa ${qa}/${qb}/${desc}: ${j(prov.corpo?.error)}`); continue; }
        const vv = (await lerVenda(A, idDe(v2))).corpo?.data ?? {};
        const pp = ((await papel(A, idDe(v2))).corpo?.data ?? {}) as Dado;
        const sl = ((pp.itens ?? []) as Dado[]).reduce((s: number, i: Dado) => s + cent(i.total), 0);
        if (cent(pp.total) !== cent(vv.total_amount) || sl - cent(vv.discount_amount) + cent(pp.frete) !== cent(pp.total)) { divergentes += 1; amostra.push(`${qa}/${qb}/${desc}: papel ${pp.total} venda ${vv.total_amount} linhas ${sl}`); }
      }
      check("varredura de granel quebrado: nenhuma venda em que o papel se afaste do total pago ou as linhas não fechem", divergentes === 0 && amostra.length === 0, amostra.join(" | "));
      // A varredura acima não achou divergência com os preços de hoje; este caso a força: o `net_amount` gravado tem 1
      // centavo a mais do que as linhas (o que um arredondamento do granel faria). O papel segue o que o cliente paga.
      const umCentavo = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(110)], { franchisee_id: F, franchisee_credit: 10 });
      await A.db.emporioSale.update({ where: { id: idDe(umCentavo) }, data: { net_amount: 100.01 } });
      const rc = ((await papel(A, idDe(umCentavo))).corpo?.data ?? {}) as Dado;
      const linhasC = ((rc.itens ?? []) as Dado[]).reduce((s: number, i: Dado) => s + cent(i.total), 0);
      check("1 centavo de sobra no total gravado: o papel mostra 110,01 e a última linha leva o centavo", cent(rc.total) === 11001 && linhasC - cent(rc.desconto) + cent(rc.frete) === 11001 && cent(rc.itens[1].total) === 4401, `${rc.total} ${linhasC} ${j(rc.itens)}`);
      const oq = await orcar(A, cli, itensDe(A, ["a", 1.333], ["b", 1.5]), { franchisee_id: F, franchisee_credit: 10, freight_amount: 5, order_discount_amount: 3 });
      const Imp = await import("@/lib/actions/emporio-impressao");
      const ipq = await Imp.lerImpressoDoOrcamentoAction(A.db, A.owner, idDe(oq));
      const linhasOq = ipq.ok ? ipq.data.itens.reduce((s, i) => s + cent(i.total), 0) : 0;
      check(
        "granel quebrado, orçamento: o total do papel é o total_amount do orçamento e as linhas fecham com ele",
        oq.status === 201 && ipq.ok && cent(ipq.data.total) === cent(oq.corpo?.data?.total_amount) && linhasOq - cent(ipq.data.desconto + ipq.data.desconto_no_total) + cent(ipq.data.frete) === cent(ipq.data.total),
        `${oq.status} ${j(ipq.ok ? { t: ipq.data.total, l: linhasOq, d: ipq.data.desconto, dt: ipq.data.desconto_no_total } : ipq)} ${oq.corpo?.data?.total_amount}`,
      );
    });

    // -------------------------------------------------------------------- 3
    await rodar("devolução", async () => {
      console.log("\n3. A devolução herda a regra da venda");
      // 10 kg de Ração = 100,00, crédito 10,00.
      const hoje = await vender(A, cli, itensDe(A, ["a", 10]), [dinheiro(110)], { franchisee_id: F, franchisee_credit: 10 });
      const ih = ((hoje.corpo?.data?.items ?? []) as Dado[])[0];
      const d1 = await devolver(idDe(hoje), ih.id, 5, "dh1");
      check("hoje: devolve 5 de 10 e grava amount 50,00 e crédito 5,00", d1.status === 201 && n(d1.corpo?.data?.amount) === 50 && n(d1.corpo?.data?.franchisee_credit) === 5, `${d1.status} ${j(d1.corpo)}`);
      check("hoje: o dinheiro que sai da gaveta é 55,00 (itens mais a parte do crédito)", (await caixaDe(idDe(d1))) === 5500, String(await caixaDe(idDe(d1))));
      const d2 = await devolver(idDe(hoje), ih.id, 5, "dh2");
      check("hoje: devolver o resto leva mais 55,00 e fecha 110,00 no total", d2.status === 201 && (await caixaDe(idDe(d2))) === 5500, `${d2.status} ${j(d2.corpo)}`);
      const alem = await devolver(idDe(hoje), ih.id, 1, "dh3");
      check("hoje: nada além do vendido", alem.status === 422, `${alem.status}`);

      const antiga = await venderPelaQ490(A, cli, itensDe(A, ["a", 10]), 100, F, 10);
      const ia = ((antiga.corpo?.data?.items ?? []) as Dado[])[0];
      const e1 = await devolver(idDe(antiga), ia.id, 5, "da1");
      check("Q490: devolve 5 de 10 e grava amount 50,00 e crédito 5,00", e1.status === 201 && n(e1.corpo?.data?.amount) === 50 && n(e1.corpo?.data?.franchisee_credit) === 5, `${e1.status} ${j(e1.corpo)}`);
      check("Q490: o dinheiro que sai da gaveta é só 50,00", (await caixaDe(idDe(e1))) === 5000, String(await caixaDe(idDe(e1))));
      const e2 = await devolver(idDe(antiga), ia.id, 5, "da2");
      check("Q490: devolver o resto leva mais 50,00", e2.status === 201 && (await caixaDe(idDe(e2))) === 5000, `${e2.status} ${j(e2.corpo)}`);
    });

    // -------------------------------------------------------------------- 4
    await rodar("troca", async () => {
      console.log("\n4. A troca: o valor devolvido leva o crédito só na venda de hoje");
      const troca = (id: string, itemId: string, k: string) =>
        chamar(A.tok, R.exchange, "POST", `emporio/sales/${id}/exchange`, {
          operation_key: chave(k), cash_register_id: A.reg, items_devolvidos: [{ sale_item_id: itemId, quantity: 5 }],
          venda: { customer_id: cli.id, items: itensDe(A, ["a", 4]), payments: [] },
        }, id);
      const hoje = await vender(A, cli, itensDe(A, ["a", 10]), [dinheiro(110)], { franchisee_id: F, franchisee_credit: 10 });
      const th = await troca(idDe(hoje), ((hoje.corpo?.data?.items ?? []) as Dado[])[0].id, "th");
      // Devolve 5 de 10: 50,00 e 5,00 de crédito = 55,00. A venda nova é de 40,00: sobram 15,00 na gaveta.
      check("hoje: troca 201 e a venda nova de 40,00 fica paga pela troca", th.status === 201 && n(th.corpo?.data?.venda?.total_amount) === 40, `${th.status} ${j(th.corpo)}`);
      const movH = await P.cashMovement.findMany({ where: { sale_return_id: th.corpo?.data?.devolucao?.id, origin: "devolucao" } });
      check("hoje: a diferença devolvida em dinheiro é 15,00 (55,00 menos 40,00)", movH.reduce((s: number, m: Dado) => s + cent(m.amount), 0) === 1500, j(movH.map((m: Dado) => m.amount)));
      const antiga = await venderPelaQ490(A, cli, itensDe(A, ["a", 10]), 100, F, 10);
      const ta = await troca(idDe(antiga), ((antiga.corpo?.data?.items ?? []) as Dado[])[0].id, "ta");
      const movA = await P.cashMovement.findMany({ where: { sale_return_id: ta.corpo?.data?.devolucao?.id, origin: "devolucao" } });
      check("Q490: troca 201 e a diferença devolvida em dinheiro é 10,00 (50,00 menos 40,00)", ta.status === 201 && movA.reduce((s: number, m: Dado) => s + cent(m.amount), 0) === 1000, `${ta.status} ${j(ta.corpo)} ${j(movA.map((m: Dado) => m.amount))}`);
    });

    // -------------------------------------------------------------------- 5
    await rodar("orçamento", async () => {
      console.log("\n5. O orçamento com crédito: total, papel e a venda que nasce dele");
      const Imp = await import("@/lib/actions/emporio-impressao");
      const o = await orcar(A, cli, itensDe(A, ["a", 6], ["b", 2]), { franchisee_id: F, franchisee_credit: 10 });
      check("orçamento de 100,00 com crédito 10,00: total_amount 110,00", o.status === 201 && n(o.corpo?.data?.total_amount) === 110 && n(o.corpo?.data?.net_amount) === 100, `${o.status} ${j(o.corpo)}`);
      const ip = await Imp.lerImpressoDoOrcamentoAction(A.db, A.owner, idDe(o));
      const ti = ip.ok ? ip.data.itens.map((i) => cent(i.total)) : [];
      check("o papel do orçamento reparte o crédito: 66,00 e 44,00, total 110,00", ip.ok && ti[0] === 6600 && ti[1] === 4400 && cent(ip.data.total) === 11000, j(ip));
      const fat = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(110)], { quote_id: idDe(o) });
      const df = (await lerVenda(A, idDe(fat))).corpo?.data ?? {};
      check("faturar paga 110,00: 201, crédito 10,00 herdado e charged true", fat.status === 201 && n(df.franchisee_credit) === 10 && df.franchisee_credit_charged === true && n(df.total_amount) === 110, `${fat.status} ${j(fat.corpo)}`);
      const pagarCem = await orcar(A, cli, itensDe(A, ["a", 6], ["b", 2]), { franchisee_id: F, franchisee_credit: 10 });
      const curto = await vender(A, cli, itensDe(A, ["a", 6], ["b", 2]), [dinheiro(100)], { quote_id: idDe(pagarCem) });
      check("faturar pagando só 100,00 é recusado", curto.status === 422 && curto.corpo?.error?.field === "payments", `${curto.status} ${j(curto.corpo)}`);
    });

    // -------------------------------------------------------------------- 6
    await rodar("edição", async () => {
      console.log("\n6. A venda editada mantém a regra que tinha");
      const corpo = (pago: number) => ({ operation_key: chave("repl"), cash_register_id: A.reg, customer_id: cli.id, items: itensDe(A, ["a", 10]), payments: [dinheiro(pago)], reason: "ajuste" });
      const hoje = await vender(A, cli, itensDe(A, ["a", 10]), [dinheiro(110)], { franchisee_id: F, franchisee_credit: 10 });
      const eh = await chamar(A.tok, R.replace, "POST", `emporio/sales/${idDe(hoje)}/replace`, corpo(110), idDe(hoje));
      check("hoje: editar paga 110,00 e a nova segue charged true", eh.status === 201 && eh.corpo?.data?.franchisee_credit_charged === true && n(eh.corpo?.data?.total_amount) === 110, `${eh.status} ${j(eh.corpo)}`);
      const antiga = await venderPelaQ490(A, cli, itensDe(A, ["a", 10]), 100, F, 10);
      const ea = await chamar(A.tok, R.replace, "POST", `emporio/sales/${idDe(antiga)}/replace`, corpo(100), idDe(antiga));
      check("Q490: editar paga 100,00 e a nova segue charged false", ea.status === 201 && ea.corpo?.data?.franchisee_credit_charged === false && n(ea.corpo?.data?.total_amount) === 100, `${ea.status} ${j(ea.corpo)}`);
    });

    // -------------------------------------------------------------------- 7
    await rodar("acordo misto, cancelamento e abatimento", async () => {
      console.log("\n7. Acordo com uma venda cobrada e uma da Q490; cancelar e abater fiado numa venda cobrada");
      const Cx = await import("@/lib/actions/emporio-caixa");
      const venc = new Date(Date.now() + 10 * DIA);
      const fiado = (valor: number) => ({ kind: "fiado", amount: valor, due_date: new Date(`${venc.toISOString().slice(0, 10)}T12:00:00Z`) });
      const cf = (await P.emporioCustomer.create({
        data: { tenant_id: A.tenantId, name: "M237 Cliente fiado", person_kind: "pf", document: "52998224725", phone: "11999991111", fiado_limit: 5000 } as Dado,
      })) as Dado;
      const entradaDe = async (vendaId: string) => (await P.financialEntry.findFirst({ where: { related_module: "emporio", entry_type: "income", related_id: vendaId } })) as Dado;

      // (a) a venda cobrada (itens 100, crédito 10, total 110) e a da Q490 (itens 100, crédito 10 só despesa) no mesmo acordo.
      const vA = await vender(A, cf, itensDe(A, ["a", 10]), [fiado(110)], { franchisee_id: F, franchisee_credit: 10 });
      // Só a migração gera `charged = false`: a action de hoje nunca o cria. Grava-se a venda e muda-se a coluna.
      const vB = await vender(A, cf, itensDe(A, ["a", 10]), [fiado(100)]);
      await A.db.emporioSale.update({ where: { id: idDe(vB) }, data: { franchisee_id: F, franchisee_credit: 10, franchisee_credit_charged: false } });
      check("(fixture) venda A cobrada de 110,00 e venda B da Q490 de 100,00 em fiado", vA.status === 201 && vB.status === 201 && (await receitaDe(idDe(vA))) === 110 && (await receitaDe(idDe(vB))) === 100, `${vA.status} ${vB.status}`);
      const eA = await entradaDe(idDe(vA));
      const eB = await entradaDe(idDe(vB));
      const dia = (d: number) => new Date(Date.now() + d * DIA).toISOString().slice(0, 10);
      const ac = await chamar(A.tok, R.agreements, "POST", `emporio/customers/${cf.id}/agreements`, { entry_ids: [eA.id, eB.id], installments: [{ due_date: dia(15), amount: 210 }] }, cf.id);
      check("(fixture) acordo de 210,00 em 1 parcela: 201", ac.status === 201, `${ac.status} ${j(ac.corpo)}`);
      const conta = await Cx.criarContaAction(A.db, A.owner, { name: `M237 Conta ${stamp}`, bank: "Banco M237" });
      if (!conta.ok) throw new Error(`conta: ${j(conta)}`);
      const rec = await chamar(A.tok, R.receive, "POST", "emporio/receivables/receive", { operation_key: chave("rec"), customer_id: cf.id, establishment_id: A.L1, amount: 210, kind: "pix", bank_account_id: conta.data.id });
      check("(fixture) o cliente paga os 210,00 do acordo: 201", rec.status === 201, `${rec.status} ${j(rec.corpo)}`);
      const itemDe = async (id: string) => (await A.db.emporioSaleItem.findFirst({ where: { sale_id: id } })) as Dado;
      const dA = await devolver(idDe(vA), (await itemDe(idDe(vA))).id, 10, "acA");
      check("acordo misto: devolver tudo da venda A cobrada leva 110,00", dA.status === 201 && (await caixaDe(idDe(dA))) === 11000, `${dA.status} ${j(dA.corpo)}`);
      const dB = await devolver(idDe(vB), (await itemDe(idDe(vB))).id, 10, "acB");
      check("acordo misto: devolver tudo da venda B da Q490 leva 100,00 e não 110,00", dB.status === 201 && (await caixaDe(idDe(dB))) === 10000, `${dB.status} ${j(dB.corpo)}`);

      // (b) cancelar uma venda cobrada a fiado zera a receita de 110 (itens mais crédito).
      const vC = await vender(A, cf, itensDe(A, ["a", 10]), [fiado(110)], { franchisee_id: F, franchisee_credit: 10 });
      check("(fixture) venda cobrada a fiado: receita de 110,00", vC.status === 201 && (await receitaDe(idDe(vC))) === 110, `${vC.status} ${j(vC.corpo)}`);
      const cn = await chamar(A.tok, R.cancel, "POST", `emporio/sales/${idDe(vC)}/cancel`, { reason: "M237 teste" }, idDe(vC));
      const eC = await entradaDe(idDe(vC));
      check("cancelar a venda cobrada a fiado: a receita de 110,00 fica cancelled", cn.status === 200 && eC?.status === "cancelled", `${cn.status} ${j(cn.corpo)} ${eC?.status} ${eC?.amount}`);

      // (c) devolução com abater_fiado numa venda cobrada abate itens mais a parte do crédito.
      const vD = await vender(A, cf, itensDe(A, ["a", 10]), [fiado(110)], { franchisee_id: F, franchisee_credit: 10 });
      const ab = await chamar(A.tok, R.ret, "POST", `emporio/sales/${idDe(vD)}/return`, { operation_key: chave("ab"), refund_kind: "abater_fiado", items: [{ sale_item_id: (await itemDe(idDe(vD))).id, quantity: 5 }] }, idDe(vD));
      const eD = await entradaDe(idDe(vD));
      check("abater fiado de 5 kg (50,00 de itens mais 5,00 de crédito): a conta de 110,00 fica em 55,00", ab.status === 201 && n(eD?.amount) === 55, `${ab.status} ${j(ab.corpo)} ${eD?.amount}`);
    });
  } finally {
    for (const id of tenantIds.reverse()) {
      await P.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, quote_id: null, replaces_sale_id: null } }).catch(() => undefined);
      await P.emporioQuote.updateMany({ where: { tenant_id: id }, data: { sale_id: null, based_on_quote_id: null } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 100) : e})`));
    }
    await prisma.$disconnect();
  }
  console.log(falhas === 0 ? "\n✅ M237 passou" : `\n❌ M237: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
