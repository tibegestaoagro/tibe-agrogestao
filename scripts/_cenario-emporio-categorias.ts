import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario das categorias de produto (Q700) para `emporio-categorias.py`.
 * Conta NOVA a cada rodada (emails ct-*@teste.local), com perfil de fazenda (para Estoque e Lista de compra)
 * e de Emporio. Categorias: a inicial "Sal mineral" (um produto), "CT Uma" (um produto), "CT Várias" (tres
 * produtos e um arquivado, que nao conta), "Máquinas usadas" (a de sistema) e "CT Antiga" (arquivada).
 * Os ids vao para <tmp>/tibe-categorias/dados.json. So banco local: `exigirBancoLocal()`.
 */
exigirBancoLocal();

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const stamp = Date.now().toString(36);
const EMAILS = {
  dono: "ct-dono@teste.local",
  gestor: "ct-gestor@teste.local",
  comchave: "ct-comchave@teste.local",
  semchave: "ct-semchave@teste.local",
  caixa: "ct-caixa@teste.local",
  fiscal: "ct-fiscal@teste.local",
  adm: "ct-adm@teste.local",
};
const PASTA = path.join(tmpdir(), "tibe-categorias");
const SEM_SENHA = "sem-senha-o-cookie-vem-do-script";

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
    if (antigo) await P.user.update({ where: { id: antigo.id }, data: { email: `ct-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }

  const { vincularTodas, papelFiscal, papelAdministrativo } = await import("./_emporio-papel");
  const Cat: Dado = await import("@/lib/actions/emporio-catalogo");

  const t = await P.tenant.create({
    data: { name: `CT Grupo ${stamp}`, document: `CT${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * 86_400_000) },
  });
  for (const profile_type of ["fazenda", "emporio"]) {
    await P.tenantProfile.create({ data: { tenant_id: t.id, profile_type, active: true } });
  }
  await P.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const usuario = (email: string, name: string, extra: Dado) =>
    P.user.create({ data: { tenant_id: t.id, name, email, password_hash: SEM_SENHA, role: "OPERADOR", ...extra } });

  const u = await usuario(EMAILS.dono, "CT Dono", { role: "OWNER" });
  const db = prismaForTenant(t.id) as Dado;
  const dono = { id: u.id as string, role: "OWNER" as const };
  const loja = exigir(await Cat.criarEstabelecimentoAction(db, dono, { name: "CT Matriz" }), "loja").id as string;

  const gestor = await usuario(EMAILS.gestor, "CT Gestor", { emporio_role: "gestor", emporio_keys: [] });
  const comchave = await usuario(EMAILS.comchave, "CT Vendedor Com Chave", { emporio_role: "vendedor", emporio_keys: ["cadastrar_produto"] });
  const semchave = await usuario(EMAILS.semchave, "CT Vendedor Sem Chave", { emporio_role: "vendedor", emporio_keys: [] });
  const caixa = await usuario(EMAILS.caixa, "CT Caixa", { emporio_role: "caixa", emporio_keys: [] });
  await usuario(EMAILS.fiscal, "CT Fiscal", papelFiscal());
  await usuario(EMAILS.adm, "CT Administrativo", papelAdministrativo([]));
  await vincularTodas(P, t.id, [gestor.id, comchave.id, semchave.id, caixa.id], [loja]);

  const categoria = async (name: string, archived = false) =>
    (await db.productCategory.create({ data: scoped({ name, archived_at: archived ? new Date() : null }) })).id as string;
  const produto = async (name: string, category_id: string) =>
    exigir(await Cat.criarProdutoEmporioAction(db, dono, { name, category_id, base_unit: "unidade", store_ids: null }), name).id as string;

  const sal = await categoria("Sal mineral");
  const uma = await categoria("CT Uma");
  const varias = await categoria("CT Várias");
  await categoria("Máquinas usadas");
  await categoria("CT Antiga", true);

  await produto("CT Sal Branco", sal);
  // O Estoque da fazenda so lista produto sem vinculo com o Emporio (ou ja movimentado em propriedade).
  const { createProduct } = await import("@/lib/actions/products");
  const { STOCK_UNITS } = await import("@/lib/stock/units");
  exigir(await createProduct(db, { name: "CT Sal da Fazenda", category_id: sal, unit: STOCK_UNITS[0].id }), "produto da fazenda");
  const produtoDaUma = await produto("CT Produto Único", uma);
  for (const n of ["CT Vário 1", "CT Vário 2", "CT Vário 3"]) await produto(n, varias);
  const arquivado = await produto("CT Vário Arquivado", varias);
  await P.emporioProduct.update({ where: { id: arquivado }, data: { archived_at: new Date() } });

  mkdirSync(PASTA, { recursive: true });
  writeFileSync(path.join(PASTA, "dados.json"), JSON.stringify({ tenant: t.id, loja, produtoDaUma, uma }));
  console.log("Conta:", t.id, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
