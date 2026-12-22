import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction, createLinkedEntry } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario de arquivar conta e saldo com agendados do Emporio (ajustes do financeiro, Onda 3,
 * Task 6) para o roteiro `scripts/navegador/emporio-arquivar-e-agendados.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "AA Grupo" (dono aa-dono@teste.local), com uma empresa, a loja "AA Loja" e a
 * conta "AA Banco" (R$ 10.000,00 de saldo inicial):
 *   A pagar, abertas: "AA Aluguel" R$ 500,00 e "AA Energia" R$ 200,00 (contas avulsas, para o roteiro arquivar e voltar);
 *   item 3 da Review Focus: "AA Compra de mercadoria" R$ 60,00, conta de uma compra que foi ARQUIVADA e depois a COMPRA
 *     foi cancelada (o roteiro clica em "Voltar para a lista" e confere a recusa);
 *   A receber: "AA Titulo" R$ 400,00 (devedora "AA Devedora" (Outro), aberto, para o roteiro arquivar e voltar);
 *   agendados da "AA Banco": um pagamento de R$ 300,00 com data daqui a 2 dias ("AA Fornecedor agendado") e uma parcela de
 *     cartao de R$ 150,00 que cai daqui a 3 dias. Saldo hoje R$ 10.000,00, Com agendados R$ 9.850,00.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email do dono da rodada anterior e trocado
 * (`aa-old-...`). So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "aa-dono@teste.local";

type Dado = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `aa-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email aa-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `AA Grupo ${stamp}`, document: `AA${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "AA Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "AA Loja", company_id: empresa.id } });
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "AA Banco", company_id: empresa.id, receives_pix: false } });
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 10000, origin: "implantacao", occurred_at: new Date(Date.now() - 2 * DIA) } });

  const folha = async (type: "despesa" | "receita") => {
    const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type, parent_id: null } });
    return prisma.emporioCostCenter.create({
      data: { tenant_id: t.id, code: type === "despesa" ? 9001 : 9002, name: `AA Folha ${type}`, parent_id: raiz.id, sort_order: 99, type },
    });
  };
  const centroDespesa = (await folha("despesa")).id;
  const centroReceita = (await folha("receita")).id;

  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Rc = (await import("@/lib/actions/emporio-receber")) as Dado;
  const Cp = (await import("@/lib/actions/emporio-compras")) as Dado;
  const ator = { id: dono.id, role: dono.role };
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const hoje = hojeEmBrasilia();
  const dia = (n: number) => new Date(hoje.getTime() + n * DIA);

  const avulsa = async (descricao: string, valor: number, nome: string) => {
    const r = (await Dp.criarContaAvulsaAction(db, ator, {
      establishment_id: loja.id, description: descricao, amount: valor, due_date: dia(4), status: "pending", cost_center_id: centroDespesa, emporio_other_name: nome,
    })) as Dado;
    if (!r.ok) throw new Error(`conta ${descricao}: ${r.message}`);
    return r.data.entry.entry_id as string;
  };
  await avulsa("AA Aluguel", 500, "Locador AA");
  await avulsa("AA Energia", 200, "Companhia AA");

  // Item 3 da Review Focus: a conta de uma compra, arquivada, e depois a compra cancelada.
  const forn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "AA Fornecedor", person_kind: "pj" } });
  const compra = await prisma.emporioPurchase.create({ data: { tenant_id: t.id, establishment_id: loja.id, operation_key: `aa-c-${stamp}`, purchased_at: hoje, supplier_id: forn.id } });
  const eCompra = (await runSerializableTenantTransaction(db, (tx) =>
    createLinkedEntry(tx as never, { entry_type: "expense", category: "AA Compra de mercadoria", amount: 60, related_module: "emporio", related_id: compra.id, occurred_at: new Date(), status: "pending", due_date: dia(6), establishment_id: loja.id, emporio_supplier_id: forn.id } as never),
  )) as Dado;
  await prisma.financialEntry.update({ where: { id: eCompra.id }, data: { emporio_cost_center_id: centroDespesa } });
  const arq = (await Dp.cancelarContaAction(db, ator, { entry_id: eCompra.id, reason: "AA arquivada antes de cancelar a compra" })) as Dado;
  if (!arq.ok) throw new Error(`arquivar a conta da compra: ${arq.message}`);
  const cc = (await Cp.cancelarCompraAction(db, ator, compra.id, { reason: "AA compra cancelada" })) as Dado;
  if (!cc.ok) throw new Error(`cancelar a compra: ${cc.message}`);

  // A receber.
  const titulo = (await Rc.criarContaAReceberAction(db, ator, {
    establishment_id: loja.id, cost_center_id: centroReceita, description: "AA Titulo", amount: 400, issued_on: hoje,
    parcelas: [{ amount: 400, due_date: dia(5) }], other_name: "AA Devedora",
  })) as Dado;
  if (!titulo.ok) throw new Error(`titulo: ${titulo.message}`);

  // Agendados: o pagamento com data futura (sai de conta bancaria) e a parcela de cartao que ainda vai cair.
  const agendada = await avulsa("AA Fornecedor agendado", 300, "Fornecedor Agendado AA");
  const pg = (await Dp.pagarDespesasAction(db, ator, { entry_ids: [agendada], from: { bank_account_id: banco.id }, paid_at: new Date(Date.now() + 2 * DIA) })) as Dado;
  if (!pg.ok) throw new Error(`pagamento agendado: ${pg.message}`);
  const venda = await prisma.emporioSale.create({ data: { tenant_id: t.id, establishment_id: loja.id, operation_key: `aa-v-${stamp}`, number: 1, sold_at: new Date(), net_amount: 150 } });
  const pagVenda = await prisma.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: venda.id, kind: "credito_vista", amount: 150, bank_account_id: banco.id } });
  await prisma.cardReceivable.create({
    data: {
      tenant_id: t.id, sale_id: venda.id, sale_payment_id: pagVenda.id, establishment_id: loja.id, bank_account_id: banco.id, installment: 1, installments: 1,
      gross_amount: 150, net_amount: 150, expected_on: dia(3), effective_on: dia(3), effective_net: 150,
    },
  });

  console.log("Conta:", t.id, "Loja:", loja.id, "Banco:", banco.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
