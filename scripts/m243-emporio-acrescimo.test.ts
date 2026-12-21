import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M243: Módulo 39 (Meu Empório), acréscimo no preço do item (Q520 a Q524).
 * Roda: `npm run test:m243`.
 *
 * Escrita da spec `2026-12-21-emporio-acrescimo-e-contas-por-loja-design.md` (Frente A). Montagem copiada da m118.
 * Seções: 1 acréscimo e desconto na linha, 2 acréscimo não compensa desconto, 3 desconto no total,
 * 4 orçamento com acréscimo, 5 isolamento.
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
console.log("🏷️ M243: Módulo 39 (Meu Empório), acréscimo no preço do item (Q520 a Q524)\n");

const SENHA = "SenhaForte#2026";
const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

type Ator = { id: string; role: "OWNER" | "ADMIN" | "OPERADOR" | "VISUALIZADOR" };
type Qual = "quilo" | "sal" | "saco" | "tranca" | "bonus";
type Mundo = {
  tenantId: string;
  db: Dado;
  owner: Ator;
  ids: { vend: string; vend2: string; g1: string; g12: string; glock: string; gsem: string; gerente: string };
  tok: { owner: string; vend: string; vend2: string; g1: string; g12: string; glock: string; gsem: string; gerente: string };
  L1: string;
  L2: string;
  reg1: string;
  reg2: string;
  cli: Dado;
  p: Record<Qual, { e: string; p: string }>;
  trancaProductId: string;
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
    data: { name: `M243 ${rotulo} ${stamp}`, document: `M243${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "fazenda", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });

  const mk = async (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR" | "VISUALIZADOR", extra: Dado = {}) => {
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: `M243 ${suf}`, email: `m243-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra },
    });
    return { id: u.id as string, role, email: u.email as string };
  };
  const owner = await mk("own", "OWNER");
  // O vendedor leva a chave de devolver e trocar (a troca com desconto autorizado, seção 4).
  const vend = await mk("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: ["devolver_trocar"] });
  const vend2 = await mk("vend2", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });
  const g1 = await mk("g1", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const g12 = await mk("g12", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const glock = await mk("glock", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const gsem = await mk("gsem", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const gerente = await mk("ger", "ADMIN");

  const db = prismaForTenant(t.id) as Dado;
  const l1 = await Cat.criarEstabelecimentoAction(db, owner, { name: `M243 ${rotulo} Loja 1` });
  const l2 = await Cat.criarEstabelecimentoAction(db, owner, { name: `M243 ${rotulo} Loja 2` });
  if (!l1.ok || !l2.ok) throw new Error(`loja: ${j(l1)} ${j(l2)}`);
  const L1 = l1.data.id as string;
  const L2 = l2.data.id as string;
  await vincularTodas(prisma as Dado, t.id, [vend.id, g1.id, glock.id, gsem.id, vend2.id], [L1]);
  await vincularTodas(prisma as Dado, t.id, [vend.id, g12.id], [L1, L2]);
  // O limite de desconto das duas lojas: 10%.
  await prisma.establishment.updateMany({ where: { id: { in: [L1, L2] } }, data: { max_discount_pct: 10 } });

  const cat = await db.productCategory.create({ data: scoped({ name: `M243 categoria ${rotulo}` }) });
  const produto = async (nome: string) => {
    const r = await Cat.criarProdutoEmporioAction(db, owner, { name: `M243 ${nome} ${rotulo} ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!r.ok) throw new Error(`produto: ${j(r)}`);
    return r.data as Dado;
  };
  const apres = async (prodId: string, name: string, base_qty = 1) => {
    const r = await Cat.criarApresentacaoAction(db, owner, prodId, { name, base_qty, is_sealed_package: false });
    if (!r.ok) throw new Error(`apresentação: ${j(r)}`);
    return r.data.id as string;
  };
  const preco = async (loja: string, presId: string, price: number) => {
    const r = await Cat.definirPrecoAction(db, owner, { establishment_id: loja, presentation_id: presId, price });
    if (!r.ok) throw new Error(`preço: ${j(r)}`);
  };
  const estoque = async (loja: string, prodId: string) => {
    const r = await Est.implantarEstoqueAction(db, owner, { establishment_id: loja, emporio_product_id: prodId, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!r.ok) throw new Error(`implantar: ${j(r)}`);
  };

  const ração = await produto("Ração");
  const quilo = await apres(ração.id, "Quilo");
  const saco = await apres(ração.id, "Saco", 25); // sem preço em nenhuma loja
  const sal = await produto("Sal");
  const salQ = await apres(sal.id, "Quilo");
  const tranca = await produto("Tranca");
  const trancaQ = await apres(tranca.id, "Tranca");
  const bonus = await apres(tranca.id, "BONUS");
  for (const loja of [L1, L2]) {
    await preco(loja, quilo, 10);
    await preco(loja, salQ, 7);
    await preco(loja, trancaQ, 10);
    await preco(loja, bonus, 0);
    for (const pr of [ração, sal, tranca]) await estoque(loja, pr.id);
  }
  await abrirTurnoDeTeste(db, owner, L1);
  await abrirTurnoDeTeste(db, owner, L2);
  const reg1 = (await db.cashRegister.findFirst({ where: { establishment_id: L1, number: 1 } }))?.id as string;
  const reg2 = (await db.cashRegister.findFirst({ where: { establishment_id: L2, number: 1 } }))?.id as string;

  const cli = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M243 Cliente ${rotulo}`, person_kind: "pf", phone: "11999990000" } as Dado });

  const token = async (u: { email: string }) =>
    String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
  return {
    tenantId: t.id, db, owner, L1, L2, reg1, reg2, cli,
    ids: { vend: vend.id, vend2: vend2.id, g1: g1.id, g12: g12.id, glock: glock.id, gsem: gsem.id, gerente: gerente.id },
    tok: {
      owner: await token(owner), vend: await token(vend), vend2: await token(vend2), g1: await token(g1),
      g12: await token(g12), glock: await token(glock), gsem: await token(gsem), gerente: await token(gerente),
    },
    p: {
      quilo: { e: ração.id, p: quilo }, saco: { e: ração.id, p: saco }, sal: { e: sal.id, p: salQ },
      tranca: { e: tranca.id, p: trancaQ }, bonus: { e: tranca.id, p: bonus },
    },
    trancaProductId: tranca.id,
  };
}

const R = {
  sales: () => import("@/app/api/v1/emporio/sales/route"),
  replace: () => import("@/app/api/v1/emporio/sales/[id]/replace/route"),
  devolver: () => import("@/app/api/v1/emporio/sales/[id]/return/route"),
  trocar: () => import("@/app/api/v1/emporio/sales/[id]/exchange/route"),
  quotes: () => import("@/app/api/v1/emporio/quotes/route"),
  autoriza: () => import("@/app/api/v1/emporio/discount-authorizations/route"),
  autorizadores: () => import("@/app/api/v1/emporio/establishments/[id]/authorizers/route"),
  meuPin: () => import("@/app/api/v1/me/emporio-pin/route"),
  apagarPin: () => import("@/app/api/v1/emporio/team/[userId]/pin/route"),
  team: () => import("@/app/api/v1/emporio/team/route"),
};

type Resp = { status: number; corpo: Dado };
async function chamar(
  tok: string,
  rota: () => Promise<Dado>,
  metodo: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  corpo?: unknown,
  params?: string | Record<string, string>,
): Promise<Resp> {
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
  const props = params === undefined ? undefined : { params: Promise.resolve(typeof params === "string" ? { id: params } : params) };
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, props));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}
const erro = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);
const recusada = (r: Resp) => r.status >= 400 && r.status < 500;
const sobra = (r: Resp) => j(r.corpo?.error ?? r.corpo?.data ?? r.corpo).slice(0, 220);

async function rodar(nome: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 3).join(" | ") : String(e));
  }
}

let seq = 0;
const chave = (p: string) => `m243-${p}-${stamp}-${(seq += 1)}`;
const arred = (n: number) => Math.round(n * 100) / 100;
const perto = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 0.005;

type Linha = { q: Qual; qty: number; discount_pct?: number; unit_price?: number };
const itens = (w: Mundo, ls: Linha[]) =>
  ls.map((l) => ({
    emporio_product_id: w.p[l.q].e,
    presentation_id: w.p[l.q].p,
    quantity: l.qty,
    ...(l.discount_pct === undefined ? {} : { discount_pct: l.discount_pct }),
    ...(l.unit_price === undefined ? {} : { unit_price: l.unit_price }),
  }));
const din = (amount: number) => [{ kind: "dinheiro", amount }];

type Loja = "L1" | "L2";
const vender = (w: Mundo, tok: string, ls: Linha[], pagar: number, extra: Dado = {}, loja: Loja = "L1") =>
  chamar(tok, R.sales, "POST", "emporio/sales", {
    operation_key: chave("v"),
    establishment_id: w[loja],
    cash_register_id: loja === "L1" ? w.reg1 : w.reg2,
    customer_id: w.cli.id,
    items: itens(w, ls),
    payments: pagar > 0 ? din(pagar) : [],
    ...extra,
  });
const somaTotais = (v: Dado) => arred(((v?.items ?? []) as Dado[]).reduce((s, i) => s + Number(i.total), 0));


async function main() {
  const { prisma } = await import("@/lib/prisma");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const P = prisma as Dado;
  try {
    const A = await montar("A");
    const B = await montar("B");
    const Orc = (await import("@/lib/actions/emporio-orcamentos")) as Dado;
    const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
    const cadastro = (preco: number) => Cat.definirPrecoAction(A.db, A.owner, { establishment_id: A.L1, presentation_id: A.p.quilo.p, price: preco });
    const faturar = (tok: string, quoteId: string, pagar: number) =>
      chamar(tok, R.sales, "POST", "emporio/sales", {
        operation_key: chave("v"), establishment_id: A.L1, cash_register_id: A.reg1, customer_id: A.cli.id,
        quote_id: quoteId, items: itens(A, [{ q: "quilo", qty: 1 }]), payments: din(pagar),
      });
    const orcarAction = (ls: Linha[]) =>
      Orc.salvarOrcamentoAction(A.db, A.owner, { operation_key: chave("orc"), establishment_id: A.L1, customer_id: A.cli.id, items: itens(A, ls) });

    await rodar("acréscimo e desconto na linha", async () => {
      console.log("1. Acréscimo e desconto na linha (Q520, Q521, Q522)");
      const acima = await vender(A, A.tok.vend, [{ q: "quilo", qty: 1, unit_price: 12 }], 12);
      const li = acima.corpo?.data?.items?.[0];
      check("vendedor comum vende acima do cadastro (12 contra 10): 201", acima.status === 201, `${acima.status} ${sobra(acima)}`);
      check("a linha grava 12 e a referência (suggested_price) é o cadastro, 10", perto(li?.unit_price, 12) && perto(li?.suggested_price, 10), j(li));
      check("sem desconto na venda e sem autorizador", perto(acima.corpo?.data?.discount_amount, 0) && !acima.corpo?.data?.discount_authorized_by_user_id, j(acima.corpo?.data));
      const abaixo = await vender(A, A.tok.vend, [{ q: "quilo", qty: 1, unit_price: 9 }], 9);
      check("abaixo do cadastro dentro do limite segue valendo como desconto (9, 10%)", abaixo.status === 201 && perto(abaixo.corpo?.data?.discount_amount, 1), `${abaixo.status} ${sobra(abaixo)}`);
      const juntos = await vender(A, A.tok.vend, [{ q: "quilo", qty: 1, unit_price: 11, discount_pct: 5 }], 11);
      check("unit_price e discount_pct juntos: 422 items", erro(juntos, 422, "items"), `${juntos.status} ${sobra(juntos)}`);
    });

    await rodar("acréscimo não compensa desconto", async () => {
      console.log("\n2. O acréscimo não compensa desconto (Q523)");
      // Quilo a 12 (+2) e sal a 3,50 (50% de 7): sem a regra o desconto líquido seria 1,50 de 17 (8,8%), dentro do limite de 10%.
      const r = await vender(A, A.tok.vend, [{ q: "quilo", qty: 1, unit_price: 12 }, { q: "sal", qty: 1, discount_pct: 50 }], 15.5);
      check("acréscimo numa linha não paga o desconto de outra: 403 DISCOUNT_ABOVE_LIMIT", erro(r, 403, "items", "DISCOUNT_ABOVE_LIMIT"), `${r.status} ${sobra(r)}`);
      const dono = await vender(A, A.tok.owner, [{ q: "quilo", qty: 1, unit_price: 12 }, { q: "sal", qty: 1, discount_pct: 50 }], 15.5);
      check("o gestor autoriza o mesmo corpo (201), e o desconto é só o do sal (3,50)", dono.status === 201 && perto(dono.corpo?.data?.discount_amount, 3.5), `${dono.status} ${sobra(dono)}`);
    });

    await rodar("desconto no total", async () => {
      console.log("\n3. Desconto no total com linha acima do cadastro (Q521)");
      const r = await vender(A, A.tok.vend, [{ q: "quilo", qty: 10, unit_price: 12 }], 112, { order_discount_amount: 8 });
      check("acréscimo mais R$ 8 no total: 201, net 112", r.status === 201 && perto(r.corpo?.data?.net_amount, 112) && perto(r.corpo?.data?.order_discount_amount, 8), `${r.status} ${sobra(r)}`);
      check("o rateio fecha: a soma das linhas é o net", perto(somaTotais(r.corpo?.data), 112), j(r.corpo?.data?.items));
    });

    await rodar("orçamento com acréscimo", async () => {
      console.log("\n4. Orçamento com acréscimo fatura pelo orçado (Q524)");
      const o1 = await orcarAction([{ q: "quilo", qty: 1, unit_price: 12 }]);
      check("orçamento a 12 (cadastro 10) é aceito", o1.ok === true && perto(o1.data?.items?.[0]?.preco_orcado, 12) && perto(o1.data?.items?.[0]?.preco_sugerido, 10), j(o1.data ?? o1));
      const f1 = await faturar(A.tok.vend, o1.data?.id, 12);
      check("faturado dentro da validade: a venda sai a 12", f1.status === 201 && perto(f1.corpo?.data?.items?.[0]?.unit_price, 12), `${f1.status} ${sobra(f1)}`);

      const o2 = await orcarAction([{ q: "quilo", qty: 1, unit_price: 12 }]);
      const o3 = await orcarAction([{ q: "quilo", qty: 1, unit_price: 12 }]);
      const o4 = await orcarAction([{ q: "quilo", qty: 1 }]);
      const o5 = await orcarAction([{ q: "quilo", qty: 1, unit_price: 12 }]);
      await P.emporioQuote.update({ where: { id: o3.data?.id }, data: { valid_until: new Date(Date.now() - 3 * DIA) } });
      await cadastro(8);
      try {
        const lido = await Orc.lerOrcamentoAction(A.db, A.owner, o2.data?.id);
        check("a tela vê o preço que vale 12 mesmo com o cadastro a 8", perto(lido.data?.items?.[0]?.preco_que_vale, 12), j(lido.data?.items?.[0]));
        const f2 = await faturar(A.tok.vend, o2.data?.id, 12);
        check("cadastro baixado para 8 depois: a venda segue a 12", f2.status === 201 && perto(f2.corpo?.data?.items?.[0]?.unit_price, 12), `${f2.status} ${sobra(f2)}`);
        const f3 = await faturar(A.tok.vend, o3.data?.id, 8);
        check("orçamento vencido: sai pelo preço de hoje (8)", f3.status === 201 && perto(f3.corpo?.data?.items?.[0]?.unit_price, 8), `${f3.status} ${sobra(f3)}`);
        const f4 = await faturar(A.tok.vend, o4.data?.id, 8);
        check("orçamento sem acréscimo com o cadastro baixado: continua o menor (8)", f4.status === 201 && perto(f4.corpo?.data?.items?.[0]?.unit_price, 8), `${f4.status} ${sobra(f4)}`);
        await cadastro(15);
        const f5 = await faturar(A.tok.vend, o5.data?.id, 12);
        check("cadastro subido para 15 depois: o orçado 12 ainda vale (não passa do orçado)", f5.status === 201 && perto(f5.corpo?.data?.items?.[0]?.unit_price, 12), `${f5.status} ${sobra(f5)}`);
      } finally {
        await cadastro(10);
      }
    });

    await rodar("isolamento", async () => {
      console.log("\n5. Isolamento entre contas");
      const r = await chamar(B.tok.vend, R.sales, "POST", "emporio/sales", {
        operation_key: chave("v"), establishment_id: B.L1, cash_register_id: B.reg1, customer_id: B.cli.id,
        items: itens(A, [{ q: "quilo", qty: 1, unit_price: 12 }]), payments: din(12),
      });
      check("o B não vende produto do A, nem com acréscimo (4xx)", recusada(r), `${r.status} ${sobra(r)}`);
      check("e nenhuma venda foi gravada no B", (await P.emporioSale.count({ where: { tenant_id: B.tenantId } })) === 0);
    });
  } finally {
    for (const id of tenantIds.reverse()) {
      await limpar(id);
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M243 (Módulo 39, Empório): o acréscimo no preço do item passou." : `\n❌ M243 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

async function limpar(id: string) {
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  await P.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, quote_id: null, replaces_sale_id: null } }).catch(() => undefined);
  await P.emporioQuote.updateMany({ where: { tenant_id: id }, data: { sale_id: null, based_on_quote_id: null } }).catch(() => undefined);
  await P.saleVariableExpense.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
  await P.variableExpenseRule.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
  await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 100) : e})`));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
