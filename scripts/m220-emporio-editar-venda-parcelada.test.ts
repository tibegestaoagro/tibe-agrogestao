import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M220: Módulo 39 (Empório), ajustes do financeiro, Onda 7, Task 4 (Q479): editar a venda antiga no crédito
 * parcelado. A tela de edição chega sem forma, e com o parcelado desligado a nova venda saía em 1x enquanto a
 * maquininha seguia em 3x. O servidor recusa o crédito sem o mesmo número de parcelas.
 * Roda: `npm run test:m220`
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💳 M220: Módulo 39 (Empório), Onda 7: editar a venda parcelada antiga (Q479)\n");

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
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");

  try {
    const t = await prisma.tenant.create({
      data: { name: `M220 ${stamp}`, document: `M220${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M220 own", email: `m220-own-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const ator = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: "M220 categoria" }) });
    const L1 = (await C.criarEstabelecimentoAction(db, ator, { name: "M220 L1", kind: "ponto_venda" })).data;
    const empresa1 = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
    await abrirTurnoDeTeste(db, ator, L1.id);
    const conta = (await X.criarContaAction(db, ator, { name: "Conta M220", bank: "Banco", company_id: empresa1.id })).data;
    const prod = (await C.criarProdutoEmporioAction(db, ator, { name: "M220 Produto", category_id: cat.id, base_unit: "quilograma" })).data;
    const pres = (await C.criarApresentacaoAction(db, ator, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).data;
    await C.definirPrecoAction(db, ator, { establishment_id: L1.id, presentation_id: pres.id, price: 10 });
    await E.implantarEstoqueAction(db, ator, { establishment_id: L1.id, emporio_product_id: prod.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    const cf = (await garantirConsumidorFinal(db)).id as string;
    let seq = 0;
    const chave = (p: string) => `m220-${p}-${stamp}-${(seq += 1)}`;
    const item = (qty: number) => ({ emporio_product_id: prod.id, presentation_id: pres.id, quantity: qty });
    const forma = (nome: string, sobre: Dado = {}) =>
      F.criarFormaAction(db, ator, {
        name: nome, kind: "credito", acquirer_id: null, bank_account_id: conta.id, days: 30, installments_enabled: true,
        all_establishments: true, establishment_ids: [] as string[], enabled: true,
        fees: [{ installments: 1, fee_pct: 2.5, fee_fixed: 0 }, { installments: 2, fee_pct: 3, fee_fixed: 0 }, { installments: 3, fee_pct: 4, fee_fixed: 0 }],
        ...sobre,
      });
    const vender = (pagamento: Dado) =>
      V.venderAction(db, ator, { operation_key: chave("v"), establishment_id: L1.id, customer_id: cf, items: [item(pagamento.amount / 10)], payments: [pagamento] });
    const editar = (id: string, pagamento: Dado) =>
      V.editarVendaAction(db, ator, id, { operation_key: chave("ed"), customer_id: cf, items: [item(pagamento.amount / 10)], payments: [pagamento] });
    const statusDe = async (id: string) => (await db.emporioSale.findFirst({ where: { id } })).status;

    const fVelha = (await forma("Rede antiga")).data;
    const fNova = (await forma("Rede nova")).data;
    const fVista = (await forma("Só à vista", { installments_enabled: false, fees: [{ installments: 1, fee_pct: 2 }] })).data;

    const mk3x = async () => {
      const r = await vender({ kind: "forma", payment_method_id: fVelha.id, amount: 300, installments: 3 });
      if (!r.ok) throw new Error(`venda 3x: ${j(r)}`);
      return r.data.id as string;
    };
    const s1 = await mk3x();
    const s2 = await mk3x();
    const s3 = await mk3x();
    const rUm = await vender({ kind: "forma", payment_method_id: fVista.id, amount: 100 });
    const s4 = rUm.data.id as string;
    const s5 = await mk3x();

    // O parcelado da forma velha é desligado depois das vendas.
    await F.editarFormaAction(db, ator, fVelha.id, {
      name: fVelha.name, kind: fVelha.kind, acquirer_id: fVelha.acquirer_id, bank_account_id: fVelha.bank_account_id, days: fVelha.days,
      installments_enabled: false, all_establishments: true, establishment_ids: [], enabled: true, fees: fVelha.fees,
    });

    console.log("Caso 1: a mesma forma em 1x é recusada");
    const r1 = await editar(s1, { kind: "forma", payment_method_id: fVelha.id, amount: 300 });
    check(
      "422 VALIDATION_ERROR em payments com o texto da Q479 (N = 3)",
      !r1.ok && r1.code === "VALIDATION_ERROR" && r1.status === 422 && r1.field === "payments" &&
        r1.message === "Esta venda foi feita no crédito em 3x. Escolha uma forma que parcele em 3x, ou ligue o parcelado da forma em Configurações.",
      j(r1),
    );
    check("a venda original segue concluída", (await statusDe(s1)) === "concluida", await statusDe(s1));

    console.log("Caso 2: uma forma que parcela, em 3x, grava");
    const r2 = await editar(s2, { kind: "forma", payment_method_id: fNova.id, amount: 300, installments: 3 });
    check("grava", r2.ok, j(r2));
    const p2 = r2.ok ? await db.emporioSalePayment.findFirst({ where: { sale_id: r2.data.id } }) : null;
    check("a nova venda tem installments 3", !!p2 && p2.installments === 3 && p2.kind === "credito_parcelado", j(p2));

    console.log("Caso 3: trocar o crédito por PIX grava");
    const r3 = await editar(s3, { kind: "pix", amount: 300, bank_account_id: conta.id });
    check("grava", r3.ok, j(r3));

    console.log("Caso 4: original sem parcelado, crédito 1x, grava");
    const r4 = await editar(s4, { kind: "forma", payment_method_id: fVista.id, amount: 100 });
    check("grava como hoje", r4.ok, j(r4));

    console.log("Caso 5: forma que aceita 3x, escolhida de propósito em 1x, grava");
    const r5 = await editar(s5, { kind: "forma", payment_method_id: fNova.id, amount: 300, installments: 1 });
    check("grava", r5.ok, j(r5));
    const p5 = r5.ok ? await db.emporioSalePayment.findFirst({ where: { sale_id: r5.data.id } }) : null;
    check("a nova venda é credito_vista, sem parcelas", !!p5 && p5.kind === "credito_vista" && p5.installments === null, j(p5));
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.cashMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.cashCount.deleteMany({ where: { tenant_id: id } });
        await prisma.cardReceivable.deleteMany({ where: { tenant_id: id } });
        await prisma.cardAnticipation.deleteMany({ where: { tenant_id: id } });
        await prisma.stockMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSalePayment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, replaces_sale_id: null } });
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
  console.log("\n✅ M220 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
