/**
 * M191: Módulo 39 (Empório), Documento Mestre, Entrega 7d, Task 3: a prévia do custo por empresa e a
 * troca da chave `cost_scope` (C144), pela action e pela rota.
 * Roda: `npm run test:m191`
 */

import "./_env-local";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const perto = (a: number | null | undefined, b: number, eps = 1e-6) => typeof a === "number" && Math.abs(a - b) < eps;

async function main() {
  const { exigirBancoLocal } = await import("./_banco-local");
  exigirBancoLocal();
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture, papelFinanceiro, vincularTodas } = await import("./_emporio-papel");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Esc = await import("@/lib/actions/emporio-custo-escopo");
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rota = await import("@/app/api/v1/emporio/settings/cost-scope/route");
  const bcrypt = (await import("bcryptjs")).default;
  const P = prisma as Dado;
  const hash = await bcrypt.hash(SENHA, 4);
  const tenantIds: string[] = [];

  const token = async (email: string) =>
    String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
  const chamar = async (tok: string, metodo: "GET" | "PUT", corpo?: unknown) => {
    const req = new Request("http://localhost/api/v1/emporio/settings/cost-scope", {
      method: metodo,
      headers: { "content-type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    const res = await withBearer(tok, (): Promise<Response> => (rota as Dado)[metodo](req));
    return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
  };

  async function mundo(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M191 ${rotulo} ${stamp}`, document: `M191${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa ${rotulo} ${stamp}` } });
    const mk = async (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) => {
      const u = await prisma.user.create({
        data: { tenant_id: t.id, name: `M191 ${suf}`, email: `m191-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra },
      });
      return { id: u.id as string, role, email: u.email as string };
    };
    const dono = await mk("own", "OWNER");
    const gerente = await mk("ger", "ADMIN");
    const fin = await mk("fin", "OPERADOR", papelFinanceiro());
    const vend = await mk("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkLoja = async (nome: string) => {
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `${nome} ${rotulo} ${stamp}`, company_id: empresa.id } as Dado);
      if (!l.ok) throw new Error(`loja ${nome}: ${j(l)}`);
      return l.data.id as string;
    };
    const MOC = await mkLoja("MOC");
    const BLOCO = await mkLoja("BLOCO B");
    await vincularTodas(prisma, t.id, [vend.id], [MOC]);
    const cat = (await db.productCategory.create({ data: scoped({ name: `M191 cat ${rotulo}` }) })).id as string;
    const mkProd = async (nome: string) => {
      const p = await Cat.criarProdutoEmporioAction(db, dono, { name: `${nome} ${rotulo} ${stamp}`, category_id: cat, base_unit: "quilograma" });
      if (!p.ok) throw new Error(`produto ${nome}: ${j(p)}`);
      const row = await P.emporioProduct.findUniqueOrThrow({ where: { id: p.data.id } });
      return { id: p.data.id as string, productId: row.product_id as string, nome: `${nome} ${rotulo} ${stamp}` };
    };
    let min = 0;
    const mov = (productId: string, loja: string, tipo: string, qtd: number, custo: number | null) =>
      P.stockMovement.create({
        data: {
          tenant_id: t.id, product_id: productId, establishment_id: loja, movement_type: tipo, quantity: qtd, unit_cost: custo,
          occurred_at: new Date(Date.now() - 3 * DIA + (min += 1) * 60_000),
        },
      });
    const escopo = (v: "loja" | "empresa") => P.emporioSettings.update({ where: { tenant_id: t.id }, data: { cost_scope: v } });
    const lerEscopo = async () => (await P.emporioSettings.findUniqueOrThrow({ where: { tenant_id: t.id } })).cost_scope as string;
    const historico = (resumo: string) => P.emporioAuditLog.count({ where: { tenant_id: t.id, summary: resumo } });
    const tok = { dono: await token(dono.email), gerente: await token(gerente.email), fin: await token(fin.email), vend: await token(vend.email) };
    return { t, empresa, dono, gerente, fin, vend, db, MOC, BLOCO, mkProd, mov, escopo, lerEscopo, historico, tok };
  }

  try {
    const A = await mundo("A");
    const B = await mundo("B");

    console.log("M191: a prévia do custo por empresa e a troca da chave (C144)\n");
    const X = await A.mkProd("Ração X");
    const Y = await A.mkProd("Ração Y");
    await A.mkProd("Ração Z sem movimento");
    await A.mov(X.productId, A.MOC, "compra", 10, 10);
    await A.mov(X.productId, A.BLOCO, "compra", 10, 20);
    await A.mov(Y.productId, A.MOC, "compra", 5, 8);
    await A.mov(Y.productId, A.MOC, "perda", 5, 8);
    // W: uma loja arquivada com saldo zero e custo de loja (50) bem diferente do da empresa (10).
    const W = await A.mkProd("Ração W");
    const arqCriada = await Cat.criarEstabelecimentoAction(A.db, A.dono, { name: `ARQ A ${stamp}`, company_id: A.empresa.id } as Dado);
    if (!arqCriada.ok) throw new Error(`loja arquivada: ${j(arqCriada)}`);
    const ARQ = arqCriada.data.id as string;
    await A.mov(W.productId, ARQ, "compra", 10, 50);
    await A.mov(W.productId, ARQ, "venda", 10, null);
    await A.mov(W.productId, A.MOC, "compra", 10, 10);
    await A.mov(W.productId, A.BLOCO, "compra", 10, 10);
    await P.establishment.update({ where: { id: ARQ }, data: { archived_at: new Date() } });
    // N: só entrada sem custo, então não há custo de loja nem de empresa.
    const N = await A.mkProd("Ração N");
    await A.mov(N.productId, A.MOC, "compra", 5, null);

    console.log("Prévia (modo loja)");
    const pr = await Esc.lerEscopoDoCustoAction(A.db, A.dono);
    if (!pr.ok) throw new Error(`prévia: ${j(pr)}`);
    const emp = pr.data.empresas.find((e) => e.company_id === A.empresa.id);
    const px = emp?.produtos.find((p) => p.name === X.nome);
    const lojaMoc = px?.lojas.find((l) => l.establishment_id === A.MOC);
    const lojaBloco = px?.lojas.find((l) => l.establishment_id === A.BLOCO);
    check("a chave vem como loja", pr.data.cost_scope === "loja", pr.data.cost_scope);
    check("o produto X entra com os custos de loja 10 e 20", perto(lojaMoc?.custo_medio, 10) && perto(lojaBloco?.custo_medio, 20), j(px?.lojas));
    check("os saldos são os da loja (10 e 10)", lojaMoc?.saldo === 10 && lojaBloco?.saldo === 10, j(px?.lojas));
    check("custo da empresa 15", perto(px?.custo_empresa, 15), String(px?.custo_empresa));
    check("diferenca_max_pct 33,33", perto(px?.diferenca_max_pct, 33.33, 1e-9), String(px?.diferenca_max_pct));
    check("base_unit e id do Empório vêm no produto", px?.base_unit === "quilograma" && px?.emporio_product_id === X.id, j(px));
    check("produto com saldo zero não entra", !emp?.produtos.some((p) => p.name === Y.nome), j(emp?.produtos.map((p) => p.name)));
    check("produto sem movimento não entra", !emp?.produtos.some((p) => p.name.startsWith("Ração Z")), j(emp?.produtos.map((p) => p.name)));
    const pw = emp?.produtos.find((p) => p.name === W.nome);
    check("loja arquivada com saldo zero não aparece na lista do produto W", !!pw && !pw.lojas.some((l) => l.establishment_id === ARQ) && pw.lojas.length === 2, j(pw?.lojas));
    check("e o custo dela (50) não entra no diferenca_max_pct: custo 10 nas lojas que aparecem, diferença 0", perto(pw?.custo_empresa, 10) && pw?.diferenca_max_pct === 0, j([pw?.custo_empresa, pw?.diferenca_max_pct]));
    const pn = emp?.produtos.find((p) => p.name === N.nome);
    check("produto com custo nulo: custo_empresa e diferenca_max_pct nulos", !!pn && pn.custo_empresa === null && pn.diferenca_max_pct === null, j(pn));

    console.log("\nPrévia com a chave já em empresa (não depende da chave)");
    await A.escopo("empresa");
    const pr2 = await Esc.lerEscopoDoCustoAction(A.db, A.dono);
    if (!pr2.ok) throw new Error(`prévia 2: ${j(pr2)}`);
    const px2 = pr2.data.empresas.find((e) => e.company_id === A.empresa.id)?.produtos.find((p) => p.name === X.nome);
    check("a chave vem como empresa", pr2.data.cost_scope === "empresa", pr2.data.cost_scope);
    check(
      "os custos de loja seguem 10 e 20, a empresa 15 e a diferença 33,33",
      perto(px2?.lojas.find((l) => l.establishment_id === A.MOC)?.custo_medio, 10) &&
        perto(px2?.lojas.find((l) => l.establishment_id === A.BLOCO)?.custo_medio, 20) &&
        perto(px2?.custo_empresa, 15) &&
        perto(px2?.diferenca_max_pct, 33.33, 1e-9),
      j(px2),
    );
    await A.escopo("loja");

    console.log("\nLeitura da prévia: quem pode");
    const gerLe = await Esc.lerEscopoDoCustoAction(A.db, A.gerente);
    const finLe = await Esc.lerEscopoDoCustoAction(A.db, A.fin);
    const vendLe = await Esc.lerEscopoDoCustoAction(A.db, A.vend);
    check("Gerente geral e Financeiro leem", gerLe.ok && finLe.ok, j([gerLe.ok, finLe.ok]));
    check("vendedor recebe 403", !vendLe.ok && vendLe.status === 403, j(vendLe));

    console.log("\nTroca da chave");
    const liga = await Esc.definirEscopoDoCustoAction(A.db, A.dono, { cost_scope: "empresa" });
    check("o Dono liga: 200 e a chave grava", liga.ok && liga.data.cost_scope === "empresa" && (await A.lerEscopo()) === "empresa", j(liga));
    check("uma linha no Histórico: Ligou o custo médio por empresa", (await A.historico("Ligou o custo médio por empresa")) === 1);
    const repete = await Esc.definirEscopoDoCustoAction(A.db, A.dono, { cost_scope: "empresa" });
    check("repetir o valor atual: 200 e sem Histórico novo", repete.ok && (await A.historico("Ligou o custo médio por empresa")) === 1, j(repete));
    const volta = await Esc.definirEscopoDoCustoAction(A.db, A.dono, { cost_scope: "loja" });
    check("voltar grava a chave", volta.ok && volta.data.cost_scope === "loja" && (await A.lerEscopo()) === "loja", j(volta));
    check("uma linha no Histórico: Voltou ao custo médio por loja", (await A.historico("Voltou ao custo médio por loja")) === 1);
    const repete2 = await Esc.definirEscopoDoCustoAction(A.db, A.dono, { cost_scope: "loja" });
    check("repetir loja: sem Histórico novo", repete2.ok && (await A.historico("Voltou ao custo médio por loja")) === 1, j(repete2));

    console.log("\nRecusas");
    for (const [nome, ator] of [["Gerente geral", A.gerente], ["Financeiro", A.fin], ["vendedor", A.vend]] as const) {
      const r = await Esc.definirEscopoDoCustoAction(A.db, ator, { cost_scope: "empresa" });
      check(`${nome} recebe 403`, !r.ok && r.status === 403 && r.code === "FORBIDDEN", j(r));
    }
    check("e a chave não mudou", (await A.lerEscopo()) === "loja");
    const rede = await Esc.definirEscopoDoCustoAction(A.db, A.dono, { cost_scope: "rede" });
    check("cost_scope rede: 422 no field cost_scope", !rede.ok && rede.status === 422 && rede.field === "cost_scope", j(rede));

    console.log("\nPela rota");
    const g1 = await chamar(A.tok.dono, "GET");
    check("GET devolve a chave e a prévia", g1.status === 200 && g1.corpo.data?.cost_scope === "loja" && Array.isArray(g1.corpo.data?.empresas), j(g1));
    const p1 = await chamar(A.tok.dono, "PUT", { cost_scope: "empresa" });
    check("PUT do Dono liga", p1.status === 200 && p1.corpo.data?.cost_scope === "empresa" && (await A.lerEscopo()) === "empresa", j(p1));
    const g2 = await chamar(A.tok.dono, "GET");
    check("GET depois do PUT mostra empresa", g2.corpo.data?.cost_scope === "empresa", j(g2.corpo.data?.cost_scope));
    for (const k of ["gerente", "fin", "vend"] as const) {
      const r = await chamar(A.tok[k], "PUT", { cost_scope: "loja" });
      check(`PUT do ${k} recebe 403`, r.status === 403, j(r));
    }
    check("a chave segue empresa", (await A.lerEscopo()) === "empresa");
    const pv = await chamar(A.tok.dono, "PUT", { cost_scope: "rede" });
    check("PUT rede: 422 no field", pv.status === 422 && pv.corpo.error?.field === "cost_scope", j(pv));
    const pt = await chamar(A.tok.dono, "PUT", {});
    check("PUT sem o campo: 422 no field", pt.status === 422 && pt.corpo.error?.field === "cost_scope", j(pt));
    const gv = await chamar(A.tok.vend, "GET");
    check("GET do vendedor: 403", gv.status === 403, j(gv));

    console.log("\nOutra conta");
    const gb = await chamar(B.tok.dono, "GET");
    check("a conta B vê a chave dela (loja) e nenhum produto da A", gb.status === 200 && gb.corpo.data?.cost_scope === "loja" && !j(gb.corpo.data).includes(X.nome), j(gb.corpo.data));
    const pb = await chamar(B.tok.dono, "PUT", { cost_scope: "empresa" });
    check("a B troca a dela", pb.status === 200 && (await B.lerEscopo()) === "empresa");
    check("e a chave da A não mudou (segue empresa pelo PUT anterior)", (await A.lerEscopo()) === "empresa");
    const pb2 = await chamar(B.tok.dono, "PUT", { cost_scope: "loja" });
    check("a B volta e a A segue empresa", pb2.status === 200 && (await B.lerEscopo()) === "loja" && (await A.lerEscopo()) === "empresa");
    check("o Histórico da A só tem as linhas da A", (await A.historico("Ligou o custo médio por empresa")) === 2 && (await B.historico("Ligou o custo médio por empresa")) === 1);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }
  console.log(falhas === 0 ? "\n✅ M191: tudo verde" : `\n❌ M191: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
