import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M223: Módulo 39 (Empório), Onda A (Q486): as marcas de insumo (produto) e de só para compra (embalagem).
 * Roda: `npm run test:m223`
 *
 * Pelas rotas (com o token do aplicativo), como a tela chama.
 *
 * Seção 1: produto novo com `is_supply: true`, e a leitura devolve a marca (detalhe e lista).
 * Seção 2: PATCH com `is_supply: false` volta a falso; `is_supply: "sim"` é 422 no campo.
 * Seção 3: embalagem com `purchase_only: true`, lida no detalhe do produto; PATCH volta a falso; valor que não é booleano é 422.
 * Seção 4: produto antigo, sem o campo, lê `is_supply === false`, e a embalagem `purchase_only === false`.
 * Seção 5: isolamento: o tenant B não edita o produto nem a embalagem do A (404).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🌱 M223: Módulo 39 (Empório), Onda A: insumo e só para compra\n");

const DIA = 86_400_000;
const SENHA = "m223-senha";
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, scoped, prismaForTenant } = await import("@/lib/prisma");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rProdutos = await import("@/app/api/v1/emporio/products/route");
  const rProduto = await import("@/app/api/v1/emporio/products/[id]/route");
  const rApresentacoes = await import("@/app/api/v1/emporio/products/[id]/presentations/route");
  const rApresentacao = await import("@/app/api/v1/emporio/presentations/[id]/route");
  const hash = await bcrypt.hash(SENHA, 4);

  async function novoTenant(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M223 ${rotulo} ${stamp}`, document: `M223${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const email = `m223-${rotulo}-${stamp}@teste.local`;
    await prisma.user.create({ data: { tenant_id: t.id, name: `M223 ${rotulo}`, email, password_hash: hash, role: "OWNER" } });
    const db = prismaForTenant(t.id) as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: `M223 categoria ${rotulo}` }) });
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    return { t, db, cat, tok };
  }

  type Mundo = Awaited<ReturnType<typeof novoTenant>>;
  async function chamar(X: Mundo, fn: (req: Request) => Promise<Response>, metodo: string, corpo?: unknown) {
    const res = await withBearer(X.tok, () =>
      fn(new Request("http://localhost/api/v1/x", {
        method: metodo,
        headers: { "content-type": "application/json" },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
      })),
    );
    return { status: res.status, body: (await res.json()) as Dado };
  }
  const comId = (X: Mundo, fn: (req: Request, p: { params: Promise<{ id: string }> }) => Promise<Response>, id: string, metodo: string, corpo?: unknown) =>
    chamar(X, (req) => fn(req, { params: Promise.resolve({ id }) }), metodo, corpo);

  try {
    const A = await novoTenant("a");
    const B = await novoTenant("b");

    console.log("Seção 1: produto novo como insumo");
    const criado = await chamar(A, rProdutos.POST, "POST", { name: `Insumo ${stamp}`, category_id: A.cat.id, base_unit: "quilograma", is_supply: true });
    check("POST devolve 201 e is_supply true", criado.status === 201 && criado.body.data?.is_supply === true, j(criado));
    const prodId = criado.body.data?.id as string;
    const lido = await comId(A, rProduto.GET, prodId, "GET");
    check("o detalhe lê is_supply true", lido.body.data?.is_supply === true, j(lido.body));
    const lista = await chamar(A, rProdutos.GET, "GET");
    const naLista = (lista.body.data as Dado[]).find((p) => p.id === prodId);
    check("a lista traz is_supply true", naLista?.is_supply === true, j(naLista));

    console.log("Seção 2: editar a marca do produto");
    const volta = await comId(A, rProduto.PATCH, prodId, "PATCH", { is_supply: false });
    check("PATCH is_supply false volta a falso", volta.status === 200 && volta.body.data?.is_supply === false, j(volta));
    const liga = await comId(A, rProduto.PATCH, prodId, "PATCH", { is_supply: true });
    check("PATCH is_supply true liga de novo", liga.status === 200 && liga.body.data?.is_supply === true, j(liga));
    const sim = await comId(A, rProduto.PATCH, prodId, "PATCH", { is_supply: "sim" });
    check("is_supply 'sim' é 422 no campo is_supply", sim.status === 422 && sim.body.error?.field === "is_supply", j(sim));
    const simNaCriacao = await chamar(A, rProdutos.POST, "POST", { name: `Outro ${stamp}`, category_id: A.cat.id, base_unit: "quilograma", is_supply: "sim" });
    check("is_supply 'sim' na criação também é 422 no campo", simNaCriacao.status === 422 && simNaCriacao.body.error?.field === "is_supply", j(simNaCriacao));
    const depois = await comId(A, rProduto.GET, prodId, "GET");
    check("a recusa não mudou nada (continua true)", depois.body.data?.is_supply === true, j(depois.body));

    console.log("Seção 3: embalagem só para compra");
    const ap = await comId(A, rApresentacoes.POST, prodId, "POST", { name: "Saco 25 kg", base_qty: 25, purchase_only: true });
    check("POST da embalagem devolve 201 e purchase_only true", ap.status === 201 && ap.body.data?.purchase_only === true, j(ap));
    const apId = ap.body.data?.id as string;
    const detalhe = await comId(A, rProduto.GET, prodId, "GET");
    const naLeitura = (detalhe.body.data?.presentations as Dado[]).find((x) => x.id === apId);
    check("o detalhe do produto lê purchase_only true", naLeitura?.purchase_only === true, j(naLeitura));
    const apVolta = await comId(A, rApresentacao.PATCH, apId, "PATCH", { purchase_only: false });
    check("PATCH purchase_only false volta a falso", apVolta.status === 200 && apVolta.body.data?.purchase_only === false, j(apVolta));
    const apRuim = await comId(A, rApresentacao.PATCH, apId, "PATCH", { purchase_only: "sim" });
    check("purchase_only 'sim' é 422 no campo purchase_only", apRuim.status === 422 && apRuim.body.error?.field === "purchase_only", j(apRuim));
    const apRuimNova = await comId(A, rApresentacoes.POST, prodId, "POST", { name: "Saco 10 kg", base_qty: 10, purchase_only: "sim" });
    check("purchase_only 'sim' na criação é 422 no campo", apRuimNova.status === 422 && apRuimNova.body.error?.field === "purchase_only", j(apRuimNova));

    console.log("Seção 4: o que nasce sem a marca");
    const comum = await chamar(A, rProdutos.POST, "POST", { name: `Comum ${stamp}`, category_id: A.cat.id, base_unit: "quilograma" });
    check("produto criado sem o campo lê is_supply false", comum.status === 201 && comum.body.data?.is_supply === false, j(comum));
    const apComum = await comId(A, rApresentacoes.POST, comum.body.data?.id as string, "POST", { name: "Quilo", base_qty: 1 });
    check("embalagem criada sem o campo lê purchase_only false", apComum.status === 201 && apComum.body.data?.purchase_only === false, j(apComum));

    console.log("Seção 5: isolamento");
    const outroProduto = await comId(B, rProduto.PATCH, prodId, "PATCH", { is_supply: false });
    check("o tenant B editando o produto do A recebe 404", outroProduto.status === 404, j(outroProduto));
    const outraEmbalagem = await comId(B, rApresentacao.PATCH, apId, "PATCH", { purchase_only: true });
    check("o tenant B editando a embalagem do A recebe 404", outraEmbalagem.status === 404, j(outraEmbalagem));
    const aindaInsumo = await comId(A, rProduto.GET, prodId, "GET");
    check("o produto do A segue como estava", aindaInsumo.body.data?.is_supply === true, j(aindaInsumo.body));
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M223 verde");
  // A rota do token abre conexões (Redis) que seguram o processo; as outras suítes de rota também saem na mão.
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
