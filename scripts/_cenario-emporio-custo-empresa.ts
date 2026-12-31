import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-custo-empresa.py` (Entrega 7d do Meu Emporio:
 * o custo medio por empresa, C145). Nao e suite.
 *
 * Cria DUAS contas (tenants) novas a cada rodada, ambas com a chave `cost_scope` em "loja":
 *
 *   Conta com duas empresas (dono ce-dono@teste.local):
 *     empresa 1 ("CE Empresa Um"): lojas "CE MOC" e "CE BLOCO B", e o produto "CE Racao" com
 *       MOC comprando 10 kg a R$ 10,00 e BLOCO B comprando 10 kg a R$ 20,00: o custo da empresa e R$ 15,00;
 *     empresa 2 ("CE Empresa Dois"): a loja "CE DA MATTA", sem estoque (a previa mostra "sem produto").
 *     E o Gerente geral dela (ce-gerente@teste.local).
 *   Conta com uma empresa so (dono ce-solo@teste.local): uma empresa, uma loja ("CE Solo Loja"), para o aviso.
 *
 * So banco local: `exigirBancoLocal()` barra o resto, e nada aqui toca a conta Da Mata. `--limpar` so libera os emails.
 * Com `--nomes-do-manual` os nomes saem como numa conta de verdade.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAILS = { dono: "ce-dono@teste.local", solo: "ce-solo@teste.local", gerente: "ce-gerente@teste.local" };
const N = process.argv.includes("--nomes-do-manual")
  ? { dono: "Paulo Mendes", solo: "Marcos Lima", empresa1: "Sementes Matriz", empresa2: "Sementes Filial", moc: "Loja Matriz", bloco: "Loja Bloco B", dm: "Loja Filial", produto: "Ração", categoria: "Grãos", soloLoja: "Loja Única" }
  : { dono: "CE Dono", solo: "CE Solo", empresa1: "CE Empresa Um", empresa2: "CE Empresa Dois", moc: "CE MOC", bloco: "CE BLOCO B", dm: "CE DA MATTA", produto: "CE Racao", categoria: "CE Categoria", soloLoja: "CE Solo Loja" };

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function liberar(email: string) {
  const antigo = await prisma.user.findUnique({ where: { email } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `ce-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
}

async function main() {
  await liberar(EMAILS.dono);
  await liberar(EMAILS.solo);
  await liberar(EMAILS.gerente);
  if (process.argv.includes("--limpar")) {
    console.log("Emails ce-dono, ce-solo e ce-gerente liberados (as contas antigas ficam no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");

  const conta = async (nome: string, sigla: string, email: string, nomeDoDono: string) => {
    const t = await prisma.tenant.create({
      data: { name: `${nome} ${stamp}`, document: `${sigla}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
    });
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const dono = await prisma.user.create({ data: { tenant_id: t.id, name: nomeDoDono, email, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
    const db = prismaForTenant(t.id);
    await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const primeira = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
    return { t, db, ator: { id: dono.id, role: dono.role }, primeira };
  };

  // --- A conta com duas empresas
  const g = await conta("CE Conta", "CEG", EMAILS.dono, N.dono);
  const empresa1 = await prisma.emporioCompany.update({ where: { id: g.primeira.id }, data: { name: N.empresa1 } });
  const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: g.t.id, name: N.empresa2 } });
  const loja = async (nome: string, company_id: string) =>
    (exigir(await cat.criarEstabelecimentoAction(g.db, g.ator, { name: nome, company_id } as never), nome) as { id: string }).id;
  const moc = await loja(N.moc, empresa1.id);
  const bloco = await loja(N.bloco, empresa1.id);
  await loja(N.dm, empresa2.id);
  // O Gerente geral da mesma conta: ve a previa do custo medio e nao troca a chave (Q675).
  await prisma.user.create({
    data: { tenant_id: g.t.id, name: "CE Gerente", email: EMAILS.gerente, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "gerente_geral", emporio_only: true },
  });

  const categoria = await prisma.productCategory.create({ data: { tenant_id: g.t.id, name: N.categoria } });
  const produto = exigir(await cat.criarProdutoEmporioAction(g.db, g.ator, { name: N.produto, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string };
  exigir(await cat.criarApresentacaoAction(g.db, g.ator, produto.id, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo");
  const linha = await prisma.emporioProduct.findUniqueOrThrow({ where: { id: produto.id } });
  // A compra entra direto: o que o roteiro prova e a leitura do custo, nao a action de compra (como a m190).
  let minutos = 0;
  for (const [estab, qtd, custo] of [[moc, 10, 10], [bloco, 10, 20]] as const) {
    await prisma.stockMovement.create({
      data: {
        tenant_id: g.t.id,
        product_id: linha.product_id,
        establishment_id: estab,
        movement_type: "compra",
        quantity: qtd,
        unit_cost: custo,
        occurred_at: new Date(Date.now() - 3 * DIA + (minutos += 1) * 60_000),
      },
    });
  }

  // --- A conta com uma empresa so
  const s = await conta("CE Solo Conta", "CES", EMAILS.solo, N.solo);
  await prisma.emporioCompany.update({ where: { id: s.primeira.id }, data: { name: N.empresa1 } });
  exigir(await cat.criarEstabelecimentoAction(s.db, s.ator, { name: N.soloLoja, company_id: s.primeira.id } as never), "loja solo");

  console.log("Contas:", g.t.id, s.t.id, "Lojas MOC/BLOCO:", moc, bloco);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
