import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario das contas por loja (A pagar e A receber com "Loja: Todas", Q525 e Q526) para o
 * roteiro `scripts/navegador/emporio-contas-por-loja.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "CL Grupo" (dono cl-dono@teste.local), com duas lojas criadas fora da
 * ordem do nome (a "CL Beta" nasce antes da "CL Alfa"), para provar que o bloco segue o nome:
 *   a pagar, abertas: Alfa "CL Cimento" 120 (daqui 3 dias), "CL Racao" 80 (hoje, no subcentro "CL Outro"; as demais no "CL Folha despesa"); Beta "CL Frete" 50 (daqui 3 dias),
 *     "CL Aluguel" 200 (hoje);
 *   pagas hoje: Alfa "CL Pago Alfa" 70; Beta "CL Pago Beta" 30;
 *   a receber, titulos abertos: Alfa "CL Titulo Alfa 1" 90 (daqui 5 dias) e "CL Titulo Alfa 2" 60 (hoje);
 *     Beta "CL Titulo Beta" 150 (daqui 5 dias); todos do cliente "CL Cliente".
 * Nao cria conta sem loja: a conta avulsa do Empório sempre pede loja.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email do dono da rodada anterior e trocado
 * (`cl-old-...`). `--limpar` so libera o email. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "cl-dono@teste.local";

type Dado = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `cl-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email cl-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `CL Grupo ${stamp}`, document: `CL${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "CL Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const beta = await prisma.establishment.create({ data: { tenant_id: t.id, name: "CL Beta", company_id: empresa.id } });
  const alfa = await prisma.establishment.create({ data: { tenant_id: t.id, name: "CL Alfa", company_id: empresa.id } });
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "CL Banco", company_id: empresa.id, receives_pix: false } });
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 10000, origin: "implantacao", occurred_at: new Date() } });

  const folha = async (type: "despesa" | "receita", code: number, name: string) => {
    const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type, parent_id: null } });
    return prisma.emporioCostCenter.create({
      data: { tenant_id: t.id, code, name, parent_id: raiz.id, sort_order: 99, type },
    });
  };
  const centroDespesa = (await folha("despesa", 9001, "CL Folha despesa")).id;
  const centroOutro = (await folha("despesa", 9003, "CL Outro")).id;
  const centroReceita = (await folha("receita", 9002, "CL Folha receita")).id;

  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Rc = (await import("@/lib/actions/emporio-receber")) as Dado;
  const ator = { id: dono.id, role: dono.role };
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const hoje = hojeEmBrasilia();
  const dia = (n: number) => new Date(hoje.getTime() + n * DIA);

  const forn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "CL Fornecedor", person_kind: "pj" } });
  const avulsa = async (lojaId: string, descricao: string, valor: number, vence: number, centro = centroDespesa) => {
    const r = (await Dp.criarContaAvulsaAction(db, ator, {
      establishment_id: lojaId, description: descricao, amount: valor, due_date: dia(vence), status: "pending", cost_center_id: centro, emporio_supplier_id: forn.id,
    })) as Dado;
    if (!r.ok) throw new Error(`conta ${descricao}: ${r.message}`);
    return r.data.entry.entry_id as string;
  };
  const pagar = async (id: string) => {
    const r = (await Dp.pagarDespesasAction(db, ator, { entry_ids: [id], from: { bank_account_id: banco.id } })) as Dado;
    if (!r.ok) throw new Error(`pagar ${id}: ${r.message}`);
  };
  await avulsa(alfa.id, "CL Cimento", 120, 3);
  await avulsa(alfa.id, "CL Racao", 80, 0, centroOutro);
  await avulsa(beta.id, "CL Frete", 50, 3);
  await avulsa(beta.id, "CL Aluguel", 200, 0);
  await pagar(await avulsa(alfa.id, "CL Pago Alfa", 70, 1));
  await pagar(await avulsa(beta.id, "CL Pago Beta", 30, 1));

  const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "CL Cliente", person_kind: "pf", phone: "34990000777" } as never });
  const titulo = async (lojaId: string, descricao: string, valor: number, vence: number) => {
    const r = (await Rc.criarContaAReceberAction(db, ator, {
      establishment_id: lojaId, cost_center_id: centroReceita, description: descricao, amount: valor, issued_on: hoje,
      parcelas: [{ amount: valor, due_date: dia(vence) }], customer_id: cliente.id,
    })) as Dado;
    if (!r.ok) throw new Error(`titulo ${descricao}: ${r.message}`);
  };
  await titulo(alfa.id, "CL Titulo Alfa 1", 90, 5);
  await titulo(alfa.id, "CL Titulo Alfa 2", 60, 0);
  await titulo(beta.id, "CL Titulo Beta", 150, 5);

  console.log("Conta:", t.id, "Lojas:", alfa.id, beta.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
