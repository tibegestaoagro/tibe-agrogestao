import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { taxaPadraoDeCenario } from "./_cartao-cenario";
import { papelDeFixture } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M218: Módulo 39 (Empório), ajustes do financeiro, Onda 7, Task 2: arquivar a adquirente com taxa antiga vigente.
 * Roda: `npm run test:m218`
 *
 * A tabela antiga (CardFeeRate) é só consulta desde a Onda 5a: ninguém consegue encerrá-la, então a guarda
 * "encerre as taxas antes de arquivar" saiu. Fica a guarda da forma de pagamento ligada.
 *
 * Seção 1: adquirente com taxa vigente e sem forma ligada arquiva pela rota, e a taxa não muda.
 * Seção 2: adquirente com forma ligada segue recusada.
 * Seção 3: a venda pelo caminho antigo com a adquirente arquivada recusa.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💳 M218: Módulo 39 (Empório), Onda 7: arquivar a adquirente com taxa antiga vigente\n");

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
  const { signAccessToken } = await import("@/lib/auth-token");
  const { withBearer } = await import("./_escopo-de-requisicao");

  const t = await prisma.tenant.create({
    data: { name: `M218 ${stamp}`, document: `M218${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const u = await prisma.user.create({
    data: { tenant_id: t.id, name: "M218 owner", email: `m218-own-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
  });
  const owner = { id: u.id as string, role: "OWNER" as const };
  const db = prismaForTenant(t.id) as Dado;
  const cat = await db.productCategory.create({ data: scoped({ name: "M218 categoria" }) });
  const L1 = (await C.criarEstabelecimentoAction(db, owner, { name: `M218 L1 ${stamp}`, kind: "ponto_venda" })).data;
  const empresa = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
  await abrirTurnoDeTeste(db, owner, L1.id);
  const conta = (await X.criarContaAction(db, owner, { name: `Conta M218 ${stamp}`, bank: "Banco", company_id: empresa.id })).data;
  const prod = (await C.criarProdutoEmporioAction(db, owner, { name: "M218 Produto", category_id: cat.id, base_unit: "quilograma" })).data;
  const pres = (await C.criarApresentacaoAction(db, owner, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).data;
  await C.definirPrecoAction(db, owner, { establishment_id: L1.id, presentation_id: pres.id, price: 10 });
  await E.implantarEstoqueAction(db, owner, { establishment_id: L1.id, emporio_product_id: prod.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
  const cf = (await garantirConsumidorFinal(db)).id as string;

  type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
  const rota = (await import("@/app/api/v1/emporio/card-acquirers/[id]/route")) as unknown as Record<string, Handler>;
  const arquivarPelaRota = async (id: string) => {
    const go = () =>
      rota.PATCH(
        new Request(`http://localhost/api/v1/emporio/card-acquirers/${id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ archived: true }),
        }),
        { params: Promise.resolve({ id }) },
      );
    const res = await withBearer(signAccessToken(owner.id), go);
    return { status: res.status, json: (await res.json().catch(() => null)) as Dado };
  };

  console.log("Seção 1: taxa antiga vigente, nenhuma forma ligada");
  await taxaPadraoDeCenario(prisma as Dado, { tenant_id: t.id, establishment_id: L1.id, kind: "credito_vista", fee_pct: 3.3, days: 30, bank_account_id: conta.id });
  const adq = await db.cardAcquirer.findFirst({ where: { archived_at: null } });
  const vigentesAntes = await db.cardFeeRate.findMany({ where: { acquirer_id: adq.id } });
  check("a adquirente tem uma taxa vigente (valid_to nulo)", vigentesAntes.length === 1 && vigentesAntes[0].valid_to === null, j(vigentesAntes));
  const r1 = await arquivarPelaRota(adq.id);
  check("arquivar pela rota: 200 com archived_at preenchido", r1.status === 200 && typeof r1.json?.data?.archived_at === "string", j(r1));
  check("o banco guarda archived_at", !!(await db.cardAcquirer.findFirst({ where: { id: adq.id } }))?.archived_at);
  const vigentesDepois = await db.cardFeeRate.findMany({ where: { acquirer_id: adq.id } });
  check(
    "a taxa continua no banco, sem mudança",
    vigentesDepois.length === 1 && vigentesDepois[0].valid_to === null && vigentesDepois[0].id === vigentesAntes[0].id && String(vigentesDepois[0].fee_pct) === String(vigentesAntes[0].fee_pct),
    j(vigentesDepois),
  );

  console.log("Seção 2: forma ligada segue recusada");
  const adqLigada = await db.cardAcquirer.create({ data: { name: `Maq ligada ${stamp}`, updated_by_user_id: owner.id } });
  const forma = await F.criarFormaAction(db, owner, {
    name: `Forma M218 ${stamp}`,
    kind: "debito",
    acquirer_id: adqLigada.id,
    bank_account_id: conta.id,
    days: 1,
    installments_enabled: false,
    all_establishments: true,
    establishment_ids: [] as string[],
    enabled: true,
    fees: [{ installments: 1, fee_pct: 1, fee_fixed: 0 }],
  });
  check("forma ligada criada com a maquininha", forma.ok && forma.data.acquirer_id === adqLigada.id, j(forma));
  const r2 = await arquivarPelaRota(adqLigada.id);
  check(
    "arquivar com forma ligada: 409 com o nome da forma",
    r2.status === 409 && r2.json?.error?.message === `Desligue ou troque a maquininha das formas Forma M218 ${stamp} antes de arquivar.`,
    j(r2),
  );
  check("a maquininha segue ativa", (await db.cardAcquirer.findFirst({ where: { id: adqLigada.id } }))?.archived_at === null);

  console.log("Seção 3: a venda pelo caminho antigo com a adquirente arquivada");
  const venda = await V.venderAction(db, owner, {
    operation_key: `m218-${stamp}-1`,
    establishment_id: L1.id,
    customer_id: cf,
    items: [{ emporio_product_id: prod.id, presentation_id: pres.id, quantity: 10 }],
    payments: [{ kind: "credito_vista", amount: 100, acquirer_id: adq.id }],
  });
  check(
    "recusa com a mensagem da adquirente arquivada",
    !venda.ok && venda.code === "VALIDATION_ERROR" && venda.status === 422 && venda.message === `A adquirente ${adq.name} está arquivada: escolha outra.`,
    j(venda),
  );
  check("nenhuma venda foi gravada", (await db.emporioSale.count()) === 0);
}

main()
  .catch((e) => {
    falhas += 1;
    console.error(e);
  })
  .finally(async () => {
    const { prisma } = await import("@/lib/prisma");
    for (const id of tenantIds) {
      try {
        await prisma.cashMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.cashCount.deleteMany({ where: { tenant_id: id } });
        await prisma.cardReceivable.deleteMany({ where: { tenant_id: id } });
        await prisma.stockMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSalePayment.deleteMany({ where: { tenant_id: id } });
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
    if (falhas > 0) {
      console.log(`\n❌ ${falhas} falha(s)`);
      process.exit(1);
    }
    console.log("\n✅ M218 verde");
  });
