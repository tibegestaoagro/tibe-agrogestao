import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario da Onda A do Emporio (saldo projetado no extrato e produto insumo / embalagem so para
 * compra) para o roteiro `scripts/navegador/emporio-onda-a.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "OA Grupo" (dono oa-dono@teste.local), com a loja "OA Loja":
 *   Extrato: a conta "OA Banco" com R$ 10.000,00 de saldo, uma baixa agendada de R$ 300,00 (hoje + 3) e uma parcela de
 *     cartao de R$ 150,00 (hoje + 3): o "Com agendados" e R$ 9.850,00. A "OA Poupanca" (R$ 500,00) entra no consolidado.
 *   Produtos: "OA Ovo" com a apresentacao "Unidade" (7891000100103) e a "Caixa com 600" so para compra (5901234123457);
 *     "OA Milho insumo" (insumo) com o "Saco" (9780201379624). Os tres tem preco na loja.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email do dono da rodada anterior e trocado
 * (`oa-old-...`). So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "oa-dono@teste.local";

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `oa-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email oa-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const Dp: Dado = await import("@/lib/actions/emporio-despesas");

  const t = await prisma.tenant.create({
    data: { name: `OA Grupo ${stamp}`, document: `OA${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "OA Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER", ...papelDeFixture("OWNER") },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });
  const ator = { id: dono.id as string, role: "OWNER" as const };

  const L1 = (await C.criarEstabelecimentoAction(db, ator, { name: "OA Loja", kind: "ponto_venda" })).data;
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await abrirTurnoDeTeste(db, ator, L1.id);
  const banco = (await X.criarContaAction(db, ator, { name: "OA Banco", bank: "Banco", company_id: empresa.id })).data;
  const poupanca = (await X.criarContaAction(db, ator, { name: "OA Poupanca", bank: "Banco", company_id: empresa.id })).data;
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 10000, origin: "implantacao", occurred_at: new Date(Date.now() - 2 * DIA) } });
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: poupanca.id, direction: "entrada", amount: 500, origin: "implantacao", occurred_at: new Date(Date.now() - 2 * DIA) } });

  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const centroDespesa = (
    await prisma.emporioCostCenter.create({ data: { tenant_id: t.id, code: 9001, name: "OA Folha despesa", parent_id: raiz.id, sort_order: 99, type: "despesa" } })
  ).id;
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const hoje = hojeEmBrasilia();
  const dia = (n: number) => new Date(hoje.getTime() + n * DIA);

  // A baixa agendada (hoje + 3, sai da OA Banco) e a parcela de cartao (hoje + 3, entra na OA Banco).
  const conta = (await Dp.criarContaAvulsaAction(db, ator, {
    establishment_id: L1.id, description: "OA Fornecedor agendado", amount: 300, due_date: dia(4), status: "pending", cost_center_id: centroDespesa, emporio_other_name: "Fornecedor Agendado OA",
  })) as Dado;
  if (!conta.ok) throw new Error(`conta: ${conta.message}`);
  const pg = (await Dp.pagarDespesasAction(db, ator, { entry_ids: [conta.data.entry.entry_id], from: { bank_account_id: banco.id }, paid_at: new Date(dia(3).getTime() + DIA / 2) })) as Dado;
  if (!pg.ok) throw new Error(`pagamento agendado: ${pg.message}`);
  const venda = await prisma.emporioSale.create({ data: { tenant_id: t.id, establishment_id: L1.id, operation_key: `oa-v-${stamp}`, number: 1, sold_at: new Date(), net_amount: 150 } });
  const pagVenda = await prisma.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: venda.id, kind: "credito_vista", amount: 150, bank_account_id: banco.id } });
  await prisma.cardReceivable.create({
    data: {
      tenant_id: t.id, sale_id: venda.id, sale_payment_id: pagVenda.id, establishment_id: L1.id, bank_account_id: banco.id, installment: 1, installments: 1,
      gross_amount: 150, net_amount: 150, expected_on: dia(3), effective_on: dia(3), effective_net: 150,
    },
  });

  // Produtos: o que vende, a embalagem so para compra e o insumo.
  const cat = await db.productCategory.create({ data: { tenant_id: t.id, name: "OA categoria" } });
  const preco = (apresentacaoId: string, valor: number) => C.definirPrecoAction(db, ator, { establishment_id: L1.id, presentation_id: apresentacaoId, price: valor });
  const ovo = (await C.criarProdutoEmporioAction(db, ator, { name: "OA Ovo", category_id: cat.id, base_unit: "unidade" })).data;
  const unidade = await C.criarApresentacaoAction(db, ator, ovo.id, { name: "Unidade", base_qty: 1, is_sealed_package: false, barcode: "7891000100103" });
  if (!unidade.ok) throw new Error(`Unidade: ${unidade.message}`);
  const caixa = await C.criarApresentacaoAction(db, ator, ovo.id, { name: "Caixa com 600", base_qty: 600, is_sealed_package: true, purchase_only: true, barcode: "5901234123457" });
  if (!caixa.ok) throw new Error(`Caixa com 600: ${caixa.message}`);
  await preco(unidade.data.id, 1);
  await preco(caixa.data.id, 500);
  const milho = (await C.criarProdutoEmporioAction(db, ator, { name: "OA Milho insumo", category_id: cat.id, base_unit: "quilograma", is_supply: true })).data;
  const saco = await C.criarApresentacaoAction(db, ator, milho.id, { name: "Saco", base_qty: 25, is_sealed_package: true, barcode: "9780201379624" });
  if (!saco.ok) throw new Error(`Saco: ${saco.message}`);
  await preco(saco.data.id, 200);

  console.log("Conta:", t.id, "Loja:", L1.id, "Banco:", banco.id, "Poupanca:", poupanca.id, "Ovo:", ovo.id, "Milho:", milho.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
