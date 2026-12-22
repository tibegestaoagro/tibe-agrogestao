import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario das abas Pagas (A pagar) e Recebidas (A receber) do Emporio (Q498) para o roteiro
 * `scripts/navegador/emporio-abas-pagas.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "AP Grupo" (dono ap-dono@teste.local), com UMA empresa e a loja "AP Loja":
 *   pagas hoje: "AP Cimento" 120 (fornecedor "José Álvaro Materiais") e "AP Folha" 800 (Outros "Maria da Conceição");
 *   aberta: "AP Conta aberta" 45 (fornecedor), a vencer;
 *   recebidos hoje: "Clara Açúcar" 200 de um titulo de 500 e "Zé da Padaria" 120; um titulo aberto "AP Titulo aberto" 90.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email do dono da rodada anterior e trocado
 * (`ap-old-...`). `--limpar` so libera o email. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "ap-dono@teste.local";

type Dado = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `ap-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email ap-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `AP Grupo ${stamp}`, document: `AP${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "AP Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "AP Loja", company_id: empresa.id } });
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "AP Banco", company_id: empresa.id, receives_pix: false } });
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 10000, origin: "implantacao", occurred_at: new Date() } });

  const folha = async (type: "despesa" | "receita") => {
    const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type, parent_id: null } });
    return prisma.emporioCostCenter.create({
      data: { tenant_id: t.id, code: type === "despesa" ? 9001 : 9002, name: `AP Folha ${type}`, parent_id: raiz.id, sort_order: 99, type },
    });
  };
  const centroDespesa = (await folha("despesa")).id;
  const centroReceita = (await folha("receita")).id;

  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Rc = (await import("@/lib/actions/emporio-receber")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const ator = { id: dono.id, role: dono.role };
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const hoje = hojeEmBrasilia();
  const dia = (n: number) => new Date(hoje.getTime() + n * DIA);
  let seq = 0;

  const forn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "José Álvaro Materiais", person_kind: "pj" } });

  const avulsa = async (descricao: string, valor: number, destino: Dado) => {
    const r = (await Dp.criarContaAvulsaAction(db, ator, {
      establishment_id: loja.id, description: descricao, amount: valor, due_date: dia(3), status: "pending", cost_center_id: centroDespesa, ...destino,
    })) as Dado;
    if (!r.ok) throw new Error(`conta ${descricao}: ${r.message}`);
    return r.data.entry.entry_id as string;
  };
  const pagar = async (id: string) => {
    const r = (await Dp.pagarDespesasAction(db, ator, { entry_ids: [id], from: { bank_account_id: banco.id } })) as Dado;
    if (!r.ok) throw new Error(`pagar ${id}: ${r.message}`);
  };
  await pagar(await avulsa("AP Cimento", 120, { emporio_supplier_id: forn.id }));
  await pagar(await avulsa("AP Folha", 800, { emporio_other_name: "Maria da Conceição" }));
  await avulsa("AP Conta aberta", 45, { emporio_supplier_id: forn.id });

  const clara = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "Clara Açúcar", person_kind: "pf", phone: "34990000501" } as never });
  const titulo = async (valor: number, destino: Dado, descricao?: string) => {
    const r = (await Rc.criarContaAReceberAction(db, ator, {
      establishment_id: loja.id, cost_center_id: centroReceita, description: descricao ?? `AP Titulo ${++seq}`, amount: valor, issued_on: hoje,
      parcelas: [{ amount: valor, due_date: dia(5) }], ...destino,
    })) as Dado;
    if (!r.ok) throw new Error(`titulo: ${r.message}`);
    return r.data.entries[0].id as string;
  };
  const receber = async (cli: Dado | null, id: string, valor: number) => {
    const r = (await Cx.receberPorLinhas(db, ator, {
      operation_key: `ap-r-${stamp}-${++seq}`, establishment_id: loja.id,
      linhas: [{ ...(cli ? { customer_id: cli.id } : {}), entry_id: id, method: "transferencia", amount: valor, bank_account_id: banco.id }],
    })) as Dado;
    if (!r.ok) throw new Error(`receber: ${r.message}`);
  };
  await receber(clara, await titulo(500, { customer_id: clara.id }), 200);
  await receber(null, await titulo(120, { other_name: "Zé da Padaria" }), 120);
  await titulo(90, { customer_id: clara.id }, "AP Titulo aberto");

  console.log("Conta:", t.id, "Loja:", loja.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
