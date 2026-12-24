import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario do pagar com o dinheiro da gerencia (Q585, Q586) para o roteiro
 * `scripts/navegador/emporio-pagar-gerencia.py`. Nao e suite.
 *
 * Conta NOVA a cada rodada, "PG Grupo", com tres sessoes: pg-dono (Dono), pg-gestor (Gestor so da "PG Matriz") e
 * pg-fin (Financeiro). Duas lojas com dinheiro na gerencia (Matriz R$ 500,00; Filial R$ 90,00, que o gestor NAO ve),
 * nenhum turno aberto, a conta "PG Banco" e tres contas a pagar da Matriz: "PG Racao" 200, "PG Adubo" 600 e
 * "PG Frete" 100 (a do pedido de aprovacao).
 *
 * Tenant nao se apaga: os emails da rodada anterior sao trocados. So banco local: `exigirBancoLocal()`.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAILS = { dono: "pg-dono@teste.local", gestor: "pg-gestor@teste.local", fin: "pg-fin@teste.local" };

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  for (const email of Object.values(EMAILS)) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `pg-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `PG Grupo ${stamp}`, document: `PG${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const usuario = (email: string, name: string, role: "OWNER" | "OPERADOR", extra: Record<string, unknown> = {}) =>
    prisma.user.create({ data: { tenant_id: t.id, name, email, password_hash: "sem-senha-o-cookie-vem-do-script", role, ...extra } });
  const dono = await usuario(EMAILS.dono, "PG Dono", "OWNER");
  const gestor = await usuario(EMAILS.gestor, "PG Gestor", "OPERADOR", { emporio_role: "gestor" });
  await usuario(EMAILS.fin, "PG Financeiro", "OPERADOR", { emporio_role: "financeiro", emporio_only: true });

  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const cat = await import("@/lib/actions/emporio-catalogo");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const ator = { id: dono.id, role: dono.role };
  const matriz = exigir(await cat.criarEstabelecimentoAction(db, ator, { name: "PG Matriz" }), "loja matriz") as { id: string };
  const filial = exigir(await cat.criarEstabelecimentoAction(db, ator, { name: "PG Filial" }), "loja filial") as { id: string };
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: matriz.id } });

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "PG Banco", company_id: empresa.id, receives_pix: false } });
  const entrada = (lugar: Record<string, string>, amount: number) =>
    prisma.cashMovement.create({ data: { tenant_id: t.id, ...lugar, direction: "entrada", amount, origin: "implantacao", occurred_at: new Date() } });
  await entrada({ bank_account_id: banco.id }, 10000);
  await entrada({ manager_establishment_id: matriz.id }, 500);
  await entrada({ manager_establishment_id: filial.id }, 90);

  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const centro = await prisma.emporioCostCenter.create({
    data: { tenant_id: t.id, code: 9001, name: "PG Folha despesa", parent_id: raiz.id, sort_order: 99, type: "despesa" },
  });
  const forn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "PG Fornecedor", person_kind: "pj" } });
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const vence = new Date(hojeEmBrasilia().getTime() + 3 * DIA);
  for (const [descricao, valor] of [["PG Racao", 200], ["PG Adubo", 600], ["PG Frete", 100]] as const) {
    exigir(
      await Dp.criarContaAvulsaAction(db, ator, {
        establishment_id: matriz.id, description: descricao, amount: valor, due_date: vence, status: "pending", cost_center_id: centro.id, emporio_supplier_id: forn.id,
      } as never),
      descricao,
    );
  }

  console.log("Conta:", t.id, "Lojas:", matriz.id, filial.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
