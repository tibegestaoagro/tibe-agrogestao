import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M219: Módulo 39 (Empório), ajustes do financeiro, Onda 7, Task 3: o relatório do turno
 * nomeia a venda pela forma de pagamento (o nome da forma), não pelo tipo interno.
 * Roda: `npm run test:m219`
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M219: Módulo 39 (Empório), Onda 7: o relatório do turno com o nome da forma\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const F: Dado = await import("@/lib/actions/emporio-formas-pagamento");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const Rel: Dado = await import("@/lib/actions/emporio-relatorio-turno");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");

  try {
    const t = await prisma.tenant.create({
      data: { name: `M219 ${stamp}`, document: `M219${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M219 own", email: `m219-own-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const ator = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: "M219 categoria" }) });
    const L1 = (await C.criarEstabelecimentoAction(db, ator, { name: "M219 L1", kind: "ponto_venda" })).data;
    const empresa = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
    const turno = await abrirTurnoDeTeste(db, ator, L1.id);
    const conta = (await X.criarContaAction(db, ator, { name: "Conta M219", bank: "Banco", company_id: empresa.id })).data;
    const prod = (await C.criarProdutoEmporioAction(db, ator, { name: "M219 Produto", category_id: cat.id, base_unit: "quilograma" })).data;
    const pres = (await C.criarApresentacaoAction(db, ator, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).data;
    await C.definirPrecoAction(db, ator, { establishment_id: L1.id, presentation_id: pres.id, price: 10 });
    await E.implantarEstoqueAction(db, ator, { establishment_id: L1.id, emporio_product_id: prod.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    const cf = (await garantirConsumidorFinal(db)).id as string;
    let seq = 0;
    const vender = (pagamento: Dado) =>
      V.venderAction(db, ator, {
        operation_key: `m219-${stamp}-${(seq += 1)}`,
        establishment_id: L1.id,
        customer_id: cf,
        items: [{ emporio_product_id: prod.id, presentation_id: pres.id, quantity: pagamento.amount / 10 }],
        payments: [pagamento],
      });
    const forma = (name: string, kind: string, fees: Dado[]) =>
      F.criarFormaAction(db, ator, {
        name, kind, acquirer_id: null, bank_account_id: conta.id, days: 30, installments_enabled: fees.length > 1,
        all_establishments: true, establishment_ids: [], enabled: true, fees,
      });
    const rml = await forma("Mercado Livre", "outro", [{ installments: 1, fee_pct: 5, fee_fixed: 0 }]);
    if (!rml.ok) throw new Error(j(rml));
    const ml = rml.data;
    const maq = (await forma("Maquininha crédito", "credito", [
      { installments: 1, fee_pct: 2.5, fee_fixed: 0 },
      { installments: 3, fee_pct: 4, fee_fixed: 0 },
    ])).data;

    const vs = [
      await vender({ kind: "dinheiro", amount: 10 }),
      await vender({ kind: "forma", payment_method_id: ml.id, amount: 20, installments: 1 }),
      await vender({ kind: "forma", payment_method_id: maq.id, amount: 30, installments: 1 }),
      await vender({ kind: "forma", payment_method_id: maq.id, amount: 60, installments: 3 }),
    ];
    check("as quatro vendas passam", vs.every((v: Dado) => v.ok), j(vs.filter((v: Dado) => !v.ok)));

    const r = await Rel.lerRelatorioDoTurnoAction(db, ator, turno.id);
    check("o relatório lê", r.ok, j(r));
    const linhas = r.ok ? r.data.vendas_por_forma : [];
    check(
      "vendas_por_forma: Dinheiro, Maquininha crédito (soma 1x e 3x), Mercado Livre",
      j(linhas) === j([{ forma: "Dinheiro", valor: 10 }, { forma: "Maquininha crédito", valor: 90 }, { forma: "Mercado Livre", valor: 20 }]),
      j(linhas),
    );
    check("nenhuma linha se chama Crédito nem Parcelado", !linhas.some((l: Dado) => l.forma === "Crédito" || l.forma === "Parcelado"), j(linhas));
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.cashMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.cashCount.deleteMany({ where: { tenant_id: id } });
        await prisma.cardReceivable.deleteMany({ where: { tenant_id: id } });
        await prisma.cardAnticipation.deleteMany({ where: { tenant_id: id } });
        await prisma.stockMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSalePayment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null } });
        await prisma.emporioSaleItem.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.deleteMany({ where: { tenant_id: id } });
        await prisma.cardFeeRate.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioPaymentMethod.deleteMany({ where: { tenant_id: id } });
        await prisma.cardAcquirer.deleteMany({ where: { tenant_id: id } });
        await prisma.financialEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.presentationPrice.deleteMany({ where: { tenant_id: id } });
        await prisma.productPresentation.deleteMany({ where: { tenant_id: id } });
        await prisma.userEstablishment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioProduct.deleteMany({ where: { tenant_id: id } });
        await prisma.product.deleteMany({ where: { tenant_id: id } });
        await prisma.establishment.deleteMany({ where: { tenant_id: id } });
        await prisma.bankAccount.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioCustomer.deleteMany({ where: { tenant_id: id } });
        await prisma.productCategory.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        console.log(`limpeza: ${String(e).slice(-400)}`);
      }
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M219 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
