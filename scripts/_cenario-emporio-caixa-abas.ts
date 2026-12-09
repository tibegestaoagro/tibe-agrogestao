import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-caixa-abas.py` (ajustes do financeiro, Onda 6:
 * o Caixa em abas). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "CA Grupo", sem encostar na conta do seed (duas empresas ativas na conta do
 * seed derrubariam os cenarios antigos em "Escolha a empresa"):
 *   duas empresas: "CA Empresa A" (a padrao, renomeada) e "CA Empresa B";
 *   uma loja da empresa A, "CA Loja", com o Caixa 1 aberto (R$ 300,00 na gaveta) e uma sangria de R$ 40,00 para a
 *   conta "CA Banco", pendente (entrega aguardando confirmacao);
 *   contas: "CA Banco" (A, com 25 movimentos de entrada, para o Movimentos passar de 20 e ter a pagina 2) e "CA Banco B" (B);
 *   ca-dono (Dono), ca-gestor (Gestor da loja), ca-vendedor (Vendedor da loja) e ca-fin (Financeiro, sem loja).
 *
 * `--limpar`: so libera os emails. Tenant nao se apaga (varias tabelas apontam com Restrict). So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAILS = {
  dono: "ca-dono@teste.local",
  gestor: "ca-gestor@teste.local",
  vendedor: "ca-vendedor@teste.local",
  fin: "ca-fin@teste.local",
};
const SENHA_INUTIL = "sem-senha-o-cookie-vem-do-script";

async function main() {
  for (const email of Object.values(EMAILS)) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) await prisma.user.update({ where: { id: u.id }, data: { email: `ca-old-${stamp}-${u.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails ca-* liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `CA Grupo ${stamp}`, document: `CA${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "CA Dono", email: EMAILS.dono, password_hash: SENHA_INUTIL, role: "OWNER" } });
  const base = { tenant_id: t.id, password_hash: SENHA_INUTIL, role: "OPERADOR" as const, emporio_keys: [] as string[] };
  const gestor = await prisma.user.create({ data: { ...base, name: "CA Gestor", email: EMAILS.gestor, emporio_role: "gestor", emporio_only: false } });
  const vendedor = await prisma.user.create({ data: { ...base, name: "CA Vendedor", email: EMAILS.vendedor, emporio_role: "vendedor", emporio_only: false } });
  await prisma.user.create({ data: { ...base, name: "CA Financeiro", email: EMAILS.fin, emporio_role: "financeiro", emporio_only: true } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const empresaA = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: "CA Empresa A" } });
  const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "CA Empresa B" } });

  const cat = await import("@/lib/actions/emporio-catalogo");
  const caixaActions = await import("@/lib/actions/emporio-caixa");
  const turnoActions = await import("@/lib/actions/emporio-turno");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const ator = { id: dono.id, role: dono.role };
  const r = await cat.criarEstabelecimentoAction(db, ator, { name: "CA Loja", company_id: empresaA.id } as never);
  if (!r.ok) throw new Error(`loja: ${r.message}`);
  const loja = (r.data as { id: string }).id;
  await prisma.userEstablishment.createMany({ data: [gestor, vendedor].map((u) => ({ tenant_id: t.id, user_id: u.id, establishment_id: loja })) });
  const registro = await prisma.cashRegister.findFirstOrThrow({ where: { tenant_id: t.id, establishment_id: loja, number: 1 } });
  const s = await caixaActions.saldoInicialCaixaAction(db, ator, { cash_register_id: registro.id, amount: 300 });
  if (!s.ok) throw new Error(`saldo inicial: ${s.message}`);
  const turno = await abrirTurnoDeTeste(db, ator, loja);
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "CA Banco", company_id: empresaA.id, receives_pix: false } });
  const sg = await turnoActions.sangriaAction(db, ator, turno.id, { operation_key: `ca-sangria-${stamp}`, amount: 40, bank_account_id: banco.id });
  if (!sg.ok) throw new Error(`sangria: ${sg.message}`);
  await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "CA Banco B", company_id: empresaB.id, receives_pix: false } });
  for (let i = 1; i <= 25; i++) {
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 10 + i, origin: "implantacao", occurred_at: new Date(Date.now() - DIA - i * 60_000), notes: `CA mov ${i}` },
    });
  }

  console.log("Conta:", t.id, "Loja:", loja);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
