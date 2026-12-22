import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario dos ajustes do financeiro do Emporio (Onda 1, Task 8) para o roteiro
 * `scripts/navegador/emporio-ajustes-financeiro.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "AF Grupo" (dono af-grupo@teste.local), para nunca deixar uma segunda
 * empresa ativa na conta do seed (os roteiros antigos morrem em "Escolha a empresa" nesse caso):
 *   empresa "AF Matriz": loja "AF Loja Matriz", conta "AF Banco Matriz" SEM PIX (saldo R$ 5.000,00);
 *   empresa "AF Filial": loja "AF Loja Filial", conta "AF Banco Filial" (saldo R$ 1.000,00);
 *   clientes "AF Cliente Um" (duas contas a receber: R$ 100,00 e R$ 150,00) e "AF Cliente Dois" (R$ 80,00), na Matriz;
 *   "AF Cliente Tres" (R$ 60,00), na Filial;
 *   contas a pagar "AF Aluguel" (R$ 200,00, fornecedor "AF Fornecedor Aluguel") na Matriz e "AF Energia Filial"
 *   (R$ 90,00) na Filial.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email do dono da rodada anterior e trocado
 * (`af-old-...`), e o fixo passa para a conta nova. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "af-grupo@teste.local";
const EMAIL_SOLO = "af-solo@teste.local";

async function main() {
  for (const email of [EMAIL, EMAIL_SOLO]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `af-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Email af-grupo liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `AF Grupo ${stamp}`, document: `AF${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "AF Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const matriz = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: "AF Matriz" } });
  const filial = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AF Filial" } });
  const lojaM = await prisma.establishment.create({ data: { tenant_id: t.id, name: "AF Loja Matriz", company_id: matriz.id } });
  const lojaF = await prisma.establishment.create({ data: { tenant_id: t.id, name: "AF Loja Filial", company_id: filial.id } });
  const bancoM = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "AF Banco Matriz", company_id: matriz.id, receives_pix: false } });
  const bancoF = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "AF Banco Filial", company_id: filial.id } });
  for (const [conta, valor] of [[bancoM.id, 5000], [bancoF.id, 1000]] as const) {
    await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: conta, direction: "entrada", amount: valor, origin: "implantacao", occurred_at: new Date() } });
  }

  const folha = async (type: "despesa" | "receita") => {
    const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type, parent_id: null } });
    return prisma.emporioCostCenter.create({
      data: { tenant_id: t.id, code: type === "despesa" ? 9001 : 9002, name: `AF Folha ${type}`, parent_id: raiz.id, sort_order: 99, type },
    });
  };
  const centroDespesa = (await folha("despesa")).id;
  const centroReceita = (await folha("receita")).id;

  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { criarContaAReceberAction } = await import("@/lib/actions/emporio-receber");
  const ator = { id: dono.id, role: dono.role };
  const dia = (n: number) => new Date(`${new Date(Date.now() + n * DIA).toISOString().slice(0, 10)}T00:00:00Z`);

  const receber = async (nome: string, documento: string, loja: string, valor: number, clienteId: string, dias: number) => {
    const r = await criarContaAReceberAction(db, ator, {
      establishment_id: loja,
      customer_id: clienteId,
      cost_center_id: centroReceita,
      description: `AF ${nome}`,
      amount: valor,
      issued_on: new Date(),
      document: documento,
      parcelas: [{ amount: valor, due_date: dia(dias) }],
    } as never);
    if (!r.ok) throw new Error(`conta a receber ${documento}: ${r.message}`);
  };
  const um = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "AF Cliente Um", person_kind: "pf", phone: "34990000301" } as never });
  const dois = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "AF Cliente Dois", person_kind: "pf", phone: "34990000302" } as never });
  const tres = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "AF Cliente Tres", person_kind: "pf", phone: "34990000303" } as never });
  await receber("Venda a prazo 1", "AF-U1", lojaM.id, 100, um.id, 10);
  await receber("Venda a prazo 2", "AF-U2", lojaM.id, 150, um.id, 20);
  await receber("Venda a prazo 3", "AF-D1", lojaM.id, 80, dois.id, 15);
  await receber("Venda a prazo da filial", "AF-T1", lojaF.id, 60, tres.id, 12);

  const forn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "AF Fornecedor Aluguel", person_kind: "pj" } });
  for (const [desc, loja, valor, extra] of [
    ["AF Aluguel", lojaM.id, 200, { emporio_supplier_id: forn.id }],
    ["AF Energia Filial", lojaF.id, 90, { emporio_other_name: "Companhia de Energia" }],
  ] as const) {
    const r = await criarContaAvulsaAction(db, ator, {
      establishment_id: loja,
      description: desc,
      amount: valor,
      due_date: dia(10),
      status: "pending",
      cost_center_id: centroDespesa,
      ...extra,
    } as never);
    if (!r.ok) throw new Error(`conta a pagar ${desc}: ${r.message}`);
  }

  // Uma conta de UMA empresa so: o filtro de empresa nao pode aparecer nela.
  const solo = await prisma.tenant.create({
    data: { name: `AF Solo ${stamp}`, document: `AS${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: solo.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: solo.id, feature_key: "emporio", enabled: true } });
  await prisma.user.create({ data: { tenant_id: solo.id, name: "AF Solo Dono", email: EMAIL_SOLO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  await runSerializableTenantTransaction(prismaForTenant(solo.id), (tx) => garantirEstruturaDoEmporio(tx as never));
  const empresaSolo = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: solo.id }, orderBy: { created_at: "asc" } });
  await prisma.establishment.create({ data: { tenant_id: solo.id, name: "AF Loja Solo", company_id: empresaSolo.id } });

  console.log("Conta:", t.id, "Matriz:", matriz.id, "Filial:", filial.id, "Banco Matriz:", bancoM.id, "Banco Filial:", bancoF.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
