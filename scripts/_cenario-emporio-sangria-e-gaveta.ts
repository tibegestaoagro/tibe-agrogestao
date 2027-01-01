import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario da sangria na hora e do Desfazer (Q695, Q696, Q703), da confirmacao de quem recebe
 * e da passagem entre gavetas, para o roteiro `scripts/navegador/emporio-sangria-e-gaveta.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "SG Grupo", sem encostar na conta do seed:
 *   duas empresas: "SG Empresa A" (a padrao, renomeada) e "SG Empresa B";
 *   tres lojas da empresa A, cada uma com o Caixa 1 aberto: "SG Loja 1" (R$ 300,00) e "SG Loja 2" (R$ 100,00) com a
 *   confirmacao desligada, e "SG Loja 3" (R$ 200,00) com ela LIGADA;
 *   contas: "SG Banco" (A, R$ 1.000,00), "SG Banco Mudou" (A, zerada) e "SG Banco Outra" (B);
 *   sg-dono@teste.local (Dono), sg-fin@teste.local (Financeiro, sem vinculo de loja), sg-gestor@teste.local (Gestor da
 *   Loja 1) e sg-vend e sg-vend2@teste.local (Vendedores da Loja 1).
 *
 * `--mover`: passa a "SG Banco Mudou" para a empresa B, para o roteiro provar a recusa "A conta e de outra empresa" no
 * campo (o seletor lista so contas da empresa da loja; a recusa aparece quando a conta muda depois de a lista carregar).
 * `--limpar`: so libera os emails. Tenant nao se apaga (varias tabelas apontam com Restrict). So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAILS = {
  dono: "sg-dono@teste.local",
  fin: "sg-fin@teste.local",
  gestor: "sg-gestor@teste.local",
  vend: "sg-vend@teste.local",
  vend2: "sg-vend2@teste.local",
};
const SENHA_INUTIL = "sem-senha-o-cookie-vem-do-script";

async function mover() {
  const dono = await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.dono } });
  const conta = await prisma.bankAccount.findFirstOrThrow({ where: { tenant_id: dono.tenant_id, name: "SG Banco Mudou" } });
  const outra = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: dono.tenant_id, name: "SG Empresa B" } });
  await prisma.bankAccount.update({ where: { id: conta.id }, data: { company_id: outra.id } });
  console.log("SG Banco Mudou agora e da SG Empresa B.");
  await prisma.$disconnect();
}

async function main() {
  if (process.argv.includes("--mover")) return mover();
  for (const email of Object.values(EMAILS)) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) await prisma.user.update({ where: { id: u.id }, data: { email: `sg-old-${stamp}-${u.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails sg-* liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `SG Grupo ${stamp}`, document: `SG${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "SG Dono", email: EMAILS.dono, password_hash: SENHA_INUTIL, role: "OWNER" } });
  await prisma.user.create({
    data: { tenant_id: t.id, name: "SG Financeiro", email: EMAILS.fin, password_hash: SENHA_INUTIL, role: "OPERADOR", emporio_role: "financeiro", emporio_only: true },
  });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const empresaA = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: "SG Empresa A" } });
  const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "SG Empresa B" } });

  const cat = await import("@/lib/actions/emporio-catalogo");
  const caixaActions = await import("@/lib/actions/emporio-caixa");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const ator = { id: dono.id, role: dono.role };
  const lojas: string[] = [];
  for (const [nome, troco] of [["SG Loja 1", 300], ["SG Loja 2", 100], ["SG Loja 3", 200]] as const) {
    const r = await cat.criarEstabelecimentoAction(db, ator, { name: nome, company_id: empresaA.id } as never);
    if (!r.ok) throw new Error(`loja ${nome}: ${r.message}`);
    const loja = r.data as { id: string };
    lojas.push(loja.id);
    const registro = await prisma.cashRegister.findFirstOrThrow({ where: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const s = await caixaActions.saldoInicialCaixaAction(db, ator, { cash_register_id: registro.id, amount: troco });
    if (!s.ok) throw new Error(`saldo inicial ${nome}: ${s.message}`);
    await abrirTurnoDeTeste(db, ator, loja.id);
  }
  // Q695: a chave nasce desligada; so a Loja 3 pede a confirmacao de quem recebe.
  await prisma.establishment.update({ where: { id: lojas[2] }, data: { handover_confirmation_required: true } });  for (const [nome, email, papel] of [
    ["SG Gestor", EMAILS.gestor, "gestor"],
    ["SG Vendedor", EMAILS.vend, "vendedor"],
    ["SG Vendedor Dois", EMAILS.vend2, "vendedor"],
  ] as const) {
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: nome, email, password_hash: SENHA_INUTIL, role: "OPERADOR", emporio_role: papel, emporio_only: false },
    });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: u.id, establishment_id: lojas[0] } });
  }

  const conta = async (name: string, company_id: string, saldo: number) => {
    const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name, company_id, receives_pix: false } });
    if (saldo > 0) {
      await prisma.cashMovement.create({
        data: { tenant_id: t.id, bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: new Date(Date.now() - DIA) },
      });
    }
  };
  await conta("SG Banco", empresaA.id, 1000);
  await conta("SG Banco Mudou", empresaA.id, 0);
  await conta("SG Banco Outra", empresaB.id, 0);

  console.log("Conta:", t.id, "Lojas:", lojas.join(", "));
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
