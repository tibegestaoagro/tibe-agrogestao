import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario do segmento do produto (Q632 a Q637) para `emporio-segmentos.py`.
 * Contas NOVAS a cada rodada (emails seg-*@teste.local), sem segmento nenhum: quem cria e o roteiro.
 * Os ids vao para <tmp>/tibe-seg/dados.json. So banco local: `exigirBancoLocal()`.
 */
exigirBancoLocal();

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const stamp = Date.now().toString(36);
const EMAILS = { dono: "seg-dono@teste.local", gestor: "seg-gestor@teste.local", vendedor: "seg-vend@teste.local", outra: "seg-outra@teste.local" };
const PASTA = path.join(tmpdir(), "tibe-seg");

function exigir(r: Dado, oQue: string): Dado {
  if (!r.ok) throw new Error(`${oQue}: ${JSON.stringify(r)}`);
  return r.data;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  for (const email of Object.values(EMAILS)) {
    const antigo = await P.user.findUnique({ where: { email } });
    if (antigo) await P.user.update({ where: { id: antigo.id }, data: { email: `seg-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }

  const { vincularTodas } = await import("./_emporio-papel");
  const Cat: Dado = await import("@/lib/actions/emporio-catalogo");
  const Est: Dado = await import("@/lib/actions/emporio-estoque");

  async function conta(sigla: string, email: string) {
    const t = await P.tenant.create({
      data: { name: `${sigla} Grupo ${stamp}`, document: `${sigla}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * 86_400_000) },
    });
    await P.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await P.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await P.user.create({ data: { tenant_id: t.id, name: `${sigla} Dono`, email, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
    const db = prismaForTenant(t.id) as Dado;
    const owner = { id: u.id as string, role: "OWNER" as const };
    const loja = async (name: string) => {
      const id = exigir(await Cat.criarEstabelecimentoAction(db, owner, { name }), name).id as string;
      await P.establishment.update({ where: { id }, data: { allow_negative_stock: true } });
      return id;
    };
    const categoria = await db.productCategory.create({ data: scoped({ name: "SG Insumos" }) });
    const produto = async (name: string, store_ids: string[] | null = null, species: string[] = []) =>
      exigir(await Cat.criarProdutoEmporioAction(db, owner, { name, category_id: categoria.id, base_unit: "unidade", store_ids, species }), name).id as string;
    const vendavel = async (id: string, establishment_id: string, price: number) => {
      const a = exigir(await Cat.criarApresentacaoAction(db, owner, id, { name: "Unidade", base_qty: 1, is_sealed_package: false }), "apresentacao").id as string;
      exigir(await Cat.definirPrecoAction(db, owner, { establishment_id, presentation_id: a, price }), "preco");
    };
    const saldo = async (establishment_id: string, emporio_product_id: string, loose_qty: number, unit_cost: number) =>
      exigir(await Est.implantarEstoqueAction(db, owner, { establishment_id, emporio_product_id, sealed: [], loose_qty, unit_cost }), "saldo");
    const perda = async (establishment_id: string, emporio_product_id: string, quantity: number) =>
      exigir(await Est.registrarPerdaAction(db, owner, { establishment_id, emporio_product_id, package_state: "avulso", quantity, reason: "avaria" }), "perda");
    return { t, db, owner, loja, produto, vendavel, saldo, perda };
  }

  const a = await conta("SG", EMAILS.dono);
  const M = await a.loja("SG Matriz");
  const F = await a.loja("SG Filial");
  const vend = await P.user.create({
    data: { tenant_id: a.t.id, name: "SG Vendedor", email: EMAILS.vendedor, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "vendedor", emporio_keys: [] },
  });
  await vincularTodas(P, a.t.id, [vend.id], [M, F]);

  // Lote NN: saldo NN na Matriz a R$ 10,00 (vale NN x 10; os 25 somam 3.250,00).
  const lote: string[] = [];
  for (let i = 1; i <= 25; i += 1) {
    const id = await a.produto(`SG Lote ${String(i).padStart(2, "0")}`);
    lote.push(id);
    await a.saldo(M, id, i, 10);
  }
  await a.vendavel(lote[0], M, 15);

  const negativo = await a.produto("SG Extra Negativo", null, ["bovino"]);
  await a.perda(M, negativo, 3);
  const semCusto = await a.produto("SG Extra Sem Custo", null, ["bovino"]);
  exigir(await Est.registrarContagemAction(a.db, a.owner, { establishment_id: M, emporio_product_id: semCusto, sealed: [], loose_qty: 4, reason: "SG contagem" }), "contagem");
  const duas = await a.produto("SG Extra Duas Lojas", null, ["bovino"]);
  await a.saldo(M, duas, 2, 10);
  await a.saldo(F, duas, 3, 10);
  // Positivo na Matriz e negativo na Filial: a loja negativa nao pode abater a positiva.
  const mista = await a.produto("SG Extra Mista", null, ["bovino"]);
  await a.saldo(M, mista, 4, 10);
  await a.perda(F, mista, 2);
  // Fica sem segmento ate o fim, e so vale na Matriz (na Filial, "sem segmento" nao acha nada).
  const fora = await a.produto("SG Fora", [M]);
  await a.saldo(M, fora, 5, 4);
  await a.vendavel(fora, M, 9);

  // O Gestor so tem Matriz e Filial: o saldo do Deposito entra no total do Dono e nao no dele (D14).
  const Dep = await a.loja("SG Deposito");
  await a.saldo(Dep, duas, 1, 10);
  // Uma loja negativa (Filial) e outra sem custo medio (Deposito) no mesmo produto: a nota comprida.
  exigir(await Est.registrarContagemAction(a.db, a.owner, { establishment_id: Dep, emporio_product_id: mista, sealed: [], loose_qty: 3, reason: "SG contagem" }), "contagem");
  const gestor = await P.user.create({
    data: { tenant_id: a.t.id, name: "SG Gestor", email: EMAILS.gestor, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] },
  });
  await vincularTodas(P, a.t.id, [gestor.id], [M, F]);

  const b = await conta("SGB", EMAILS.outra);
  const lojaB = await b.loja("SG Loja Outra");
  const produtoB = await b.produto("SG Outro Produto");
  await b.saldo(lojaB, produtoB, 2, 10);

  mkdirSync(PASTA, { recursive: true });
  writeFileSync(
    path.join(PASTA, "dados.json"),
    JSON.stringify({ tenant: a.t.id, matriz: M, filial: F, lote, negativo, semCusto, duas, mista, fora, produtoB }),
  );
  console.log("Conta:", a.t.id, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
