import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

/**
 * Banco LOCAL: cenario de `scripts/navegador/emporio-escolha-com-busca.py`. Nao e suite.
 *
 * Conta propria, para a lista ter exatamente 60 produtos: uma loja, um fornecedor, uma categoria,
 * o dono busca-dono@teste.local e, em "ÓLEO MOTOR 15W40", a apresentacao "Galão 5 L".
 * O roteiro nao grava nada, entao o cenario so cria o que falta.
 */
exigirBancoLocal();

const DOCUMENTO = "CENARIOBUSCA";
const EMAIL = "busca-dono@teste.local";
const PRODUTOS = [
  "ÓLEO MOTOR 15W40",
  "RAÇÃO CÃO 15 KG",
  "ZINCO EM PÓ 1 KG",
  ...Array.from({ length: 57 }, (_, i) => `PRODUTO INVENTADO ${String(i + 1).padStart(2, "0")}`),
];

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  const tenant =
    (await prisma.tenant.findFirst({ where: { document: DOCUMENTO } })) ??
    (await prisma.tenant.create({
      data: { name: "Busca Cenario", document: DOCUMENTO, plan: "grupo", status: "trial", trial_ends_at: new Date() },
    }));
  const tenant_id = tenant.id;
  await prisma.tenant.update({ where: { id: tenant_id }, data: { trial_ends_at: new Date(Date.now() + 30 * 86_400_000) } });

  const dono =
    (await prisma.user.findUnique({ where: { email: EMAIL } })) ??
    (await prisma.user.create({
      // Hash que nenhuma senha produz: a sessao vem do cookie.
      data: { tenant_id, name: "Busca Dono", email: EMAIL, password_hash: "sem-senha", role: "OWNER" },
    }));
  if (!(await prisma.tenantProfile.findFirst({ where: { tenant_id, profile_type: "emporio" } }))) {
    await prisma.tenantProfile.create({ data: { tenant_id, profile_type: "emporio", active: true } });
  }
  if (!(await prisma.tenantFeature.findFirst({ where: { tenant_id, feature_key: "emporio" } }))) {
    await prisma.tenantFeature.create({ data: { tenant_id, feature_key: "emporio", enabled: true } });
  }

  const db = prismaForTenant(tenant_id);
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  if ((await prisma.emporioCostCenter.count({ where: { tenant_id } })) === 0) {
    await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx));
  }
  await empresaDeTeste(tenant_id);

  const cat = await import("@/lib/actions/emporio-catalogo");
  const ator = { id: dono.id, role: dono.role };

  if (!(await prisma.establishment.findFirst({ where: { tenant_id } }))) {
    exigir(await cat.criarEstabelecimentoAction(db, ator, { name: "Busca Loja" }), "loja");
  }
  if (!(await prisma.emporioSupplier.findFirst({ where: { tenant_id } }))) {
    await prisma.emporioSupplier.create({ data: { tenant_id, kind: "externo", name: "Busca Fornecedor Inventado" } });
  }
  const categoria =
    (await prisma.productCategory.findFirst({ where: { tenant_id, name: "Busca Categoria" } })) ??
    (await prisma.productCategory.create({ data: { tenant_id, name: "Busca Categoria" } }));

  for (const name of PRODUTOS) {
    if (await prisma.product.findFirst({ where: { tenant_id, name } })) continue;
    const criado = exigir(
      await cat.criarProdutoEmporioAction(db, ator, { name, category_id: categoria.id, base_unit: "litro" } as never),
      name,
    ) as { id: string };
    if (name === "ÓLEO MOTOR 15W40") {
      exigir(await cat.criarApresentacaoAction(db, ator, criado.id, { name: "Galão 5 L", base_qty: 5, is_sealed_package: false } as never), "galao");
    }
  }

  console.log("Conta:", tenant_id, "produtos:", await prisma.emporioProduct.count({ where: { tenant_id } }));
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
