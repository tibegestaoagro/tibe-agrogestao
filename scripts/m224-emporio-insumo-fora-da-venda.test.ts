import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M224: Módulo 39 (Empório), Onda A (Q486): o insumo e a embalagem só para compra somem da venda, e o servidor recusa.
 * Roda: `npm run test:m224`
 *
 * Seção 1: o catálogo do balcão não traz o insumo nem a embalagem só para compra; `manter` traz de volta.
 * Seção 2: vender a embalagem só para compra e vender o insumo são 422 no campo `items`, com as frases fixas.
 * Seção 3: a venda que já tinha o item edita (mudando a quantidade); uma venda nova do mesmo item é recusada.
 * Seção 4: o orçamento salvo antes da marca, faturado depois, é recusado; editar o orçamento mantém o item.
 * Seção 5: "produtos sem vendas" e os dados das etiquetas não trazem o insumo nem a embalagem só para compra.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🌱 M224: Módulo 39 (Empório), Onda A: o insumo fora da venda\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const O: Dado = await import("@/lib/actions/emporio-orcamentos");
  const R: Dado = await import("@/lib/actions/emporio-estoque-resultado");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");
  const { carregarCatalogoDeVenda } = await import("@/app/(dashboard)/emporio/_components/catalogo-venda");
  const { itensDeEtiqueta } = await import("@/app/(dashboard)/emporio/produtos/etiquetas/_dados");

  try {
    const t = await prisma.tenant.create({
      data: { name: `M224 ${stamp}`, document: `M224${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M224 own", email: `m224-own-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const ator = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: "M224 categoria" }) });
    const L1 = (await C.criarEstabelecimentoAction(db, ator, { name: "M224 L1", kind: "ponto_venda" })).data;
    const empresa1 = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
    await abrirTurnoDeTeste(db, ator, L1.id);
    const conta = (await X.criarContaAction(db, ator, { name: "Conta M224", bank: "Banco", company_id: empresa1.id })).data;
    const cf = (await garantirConsumidorFinal(db)).id as string;

    async function produto(nome: string, apresentacoes: { name: string; base_qty: number; purchase_only?: boolean }[], insumo = false) {
      const p = (await C.criarProdutoEmporioAction(db, ator, { name: nome, category_id: cat.id, base_unit: "quilograma" })).data;
      const aps: Dado[] = [];
      for (const a of apresentacoes) {
        const ap = (await C.criarApresentacaoAction(db, ator, p.id, { name: a.name, base_qty: a.base_qty, is_sealed_package: false })).data;
        if (a.purchase_only) await db.productPresentation.update({ where: { id: ap.id }, data: { purchase_only: true } });
        await C.definirPrecoAction(db, ator, { establishment_id: L1.id, presentation_id: ap.id, price: 10 * a.base_qty });
        aps.push(ap);
      }
      if (insumo) await db.emporioProduct.update({ where: { id: p.id }, data: { is_supply: true, kind: "materia_prima" } });
      await E.implantarEstoqueAction(db, ator, { establishment_id: L1.id, emporio_product_id: p.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
      return { p, aps };
    }
    const P = await produto(`M224 Produto ${stamp}`, [{ name: "Unidade", base_qty: 1 }, { name: "Caixa com 600", base_qty: 600, purchase_only: true }]);
    const I = await produto(`M224 Insumo ${stamp}`, [{ name: "Saco", base_qty: 1 }], true);
    const Q = await produto(`M224 Só caixa ${stamp}`, [{ name: "Caixa com 600", base_qty: 600, purchase_only: true }]);
    const unidade = P.aps[0];
    const caixa = P.aps[1];

    let seq = 0;
    const chave = (pf: string) => `m224-${pf}-${stamp}-${(seq += 1)}`;
    const item = (prod: Dado, ap: Dado, qty: number) => ({ emporio_product_id: prod.id, presentation_id: ap.id, quantity: qty });
    const pagto = (valor: number) => [{ kind: "dinheiro", amount: valor }];
    const vender = (items: Dado[], total: number, extra: Dado = {}) =>
      V.venderAction(db, ator, { operation_key: chave("v"), establishment_id: L1.id, customer_id: cf, items, payments: pagto(total), ...extra });

    console.log("Seção 1: o catálogo do balcão");
    const cat1 = await carregarCatalogoDeVenda(db, [L1.id]);
    const noCat = (id: string) => (cat1.produtos as Dado[]).find((x) => x.id === id);
    check("traz o produto P", !!noCat(P.p.id), j(cat1.produtos.map((x: Dado) => x.name)));
    check("P vem só com a Unidade", noCat(P.p.id)?.apresentacoes.length === 1 && noCat(P.p.id)?.apresentacoes[0].id === unidade.id, j(noCat(P.p.id)));
    check("não traz o insumo", !noCat(I.p.id));

    console.log("Seção 2: o servidor recusa");
    const rCaixa = await vender([item(P.p, caixa, 1)], 6000);
    check(
      "a Caixa com 600: 422 em items, com a frase da embalagem",
      !rCaixa.ok && rCaixa.status === 422 && rCaixa.code === "VALIDATION_ERROR" && rCaixa.field === "items" &&
        rCaixa.message === `A embalagem Caixa com 600 de M224 Produto ${stamp} é só para compra e não se vende.`,
      j(rCaixa),
    );
    const rInsumo = await vender([item(I.p, I.aps[0], 1)], 10);
    check(
      "o insumo: 422 em items, com a frase do insumo",
      !rInsumo.ok && rInsumo.status === 422 && rInsumo.code === "VALIDATION_ERROR" && rInsumo.field === "items" &&
        rInsumo.message === `M224 Insumo ${stamp} é matéria-prima e não se vende.`,
      j(rInsumo),
    );

    console.log("Seção 3: a venda que já tinha o item");
    const v1 = await vender([item(P.p, unidade, 2)], 20);
    check("vende a Unidade de P", v1.ok, j(v1));
    // Orçamento salvo ANTES da marca, para a seção 4.
    const orc = await O.salvarOrcamentoAction(db, ator, {
      operation_key: chave("o"), establishment_id: L1.id, customer_id: cf, items: [item(P.p, unidade, 3)],
    });
    check("salva o orçamento antes da marca", orc.ok, j(orc));
    await db.emporioProduct.update({ where: { id: P.p.id }, data: { is_supply: true, kind: "materia_prima" } });
    const ed = await V.editarVendaAction(db, ator, v1.data.id, {
      operation_key: chave("ed"), customer_id: cf, items: [item(P.p, unidade, 3)], payments: pagto(30),
    });
    check("editar a venda mudando só a quantidade: grava", ed.ok, j(ed));
    const nova = await vender([item(P.p, unidade, 1)], 10);
    check(
      "uma venda nova do mesmo item: 422 em items",
      !nova.ok && nova.status === 422 && nova.field === "items" && nova.message === `M224 Produto ${stamp} é matéria-prima e não se vende.`,
      j(nova),
    );

    console.log("Seção 4: o orçamento");
    const fat = await vender([item(P.p, unidade, 3)], 30, { quote_id: orc.ok ? orc.data.id : "x" });
    check("faturar o orçamento antigo depois da marca: 422 em items", !fat.ok && fat.status === 422 && fat.field === "items", j(fat));
    const edOrc = await O.editarOrcamentoAction(db, ator, orc.data.id, {
      customer_id: cf, items: [item(P.p, unidade, 4)],
    });
    check("editar o orçamento mantendo o item: grava", edOrc.ok, j(edOrc));
    const salvarNovo = await O.salvarOrcamentoAction(db, ator, {
      operation_key: chave("o"), establishment_id: L1.id, customer_id: cf, items: [item(P.p, unidade, 1)],
    });
    check("orçamento novo do mesmo item: 422 em items", !salvarNovo.ok && salvarNovo.status === 422 && salvarNovo.field === "items", j(salvarNovo));
    const edAcrescenta = await O.editarOrcamentoAction(db, ator, orc.data.id, {
      customer_id: cf, items: [item(P.p, unidade, 4), item(I.p, I.aps[0], 1)],
    });
    check("editar o orçamento incluindo um insumo novo: 422 em items", !edAcrescenta.ok && edAcrescenta.field === "items", j(edAcrescenta));

    console.log("Seção 1b: `manter` traz o produto de volta");
    const cat2 = await carregarCatalogoDeVenda(db, [L1.id], { manter: new Set([unidade.id]) });
    const p2 = (cat2.produtos as Dado[]).find((x) => x.id === P.p.id);
    check("P volta com a Unidade", !!p2 && p2.apresentacoes.length === 1 && p2.apresentacoes[0].id === unidade.id, j(p2));
    check("a Caixa só para compra continua de fora", !p2?.apresentacoes.some((a: Dado) => a.id === caixa.id));
    check("o insumo I continua de fora", !(cat2.produtos as Dado[]).some((x) => x.id === I.p.id));
    const cat3 = await carregarCatalogoDeVenda(db, [L1.id]);
    check("sem `manter`, P (agora insumo) some", !(cat3.produtos as Dado[]).some((x) => x.id === P.p.id));

    console.log("Seção 5: sem vendas e etiquetas");
    // Volta P a produto comum para ser o controle positivo.
    await db.emporioProduct.update({ where: { id: P.p.id }, data: { is_supply: false, kind: "venda" } });
    const hoje = new Date().toISOString().slice(0, 10);
    const sem: Dado[] = await R.produtosSemVendas(db, [{ id: L1.id, name: L1.name }], { from: "2020-01-01", to: "2020-01-31" }, hoje);
    check("controle: P aparece em sem vendas", sem.some((s) => s.emporio_product_id === P.p.id), j(sem.map((s) => s.name)));
    check("o insumo não aparece em sem vendas", !sem.some((s) => s.emporio_product_id === I.p.id));
    check("o produto só com a Caixa para compra não aparece em sem vendas", !sem.some((s) => s.emporio_product_id === Q.p.id));
    const etiquetas: Dado[] = await itensDeEtiqueta(db, [L1.id]);
    check("controle: a Unidade de P está nas etiquetas", etiquetas.some((e) => e.id === unidade.id), j(etiquetas.map((e) => e.apresentacao)));
    check("a Caixa com 600 não está nas etiquetas", !etiquetas.some((e) => e.id === caixa.id || e.id === Q.aps[0].id));
    check("o insumo não está nas etiquetas", !etiquetas.some((e) => e.id === I.aps[0].id));
    void conta;
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.cashMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.cashCount.deleteMany({ where: { tenant_id: id } });
        await prisma.stockMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSalePayment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, replaces_sale_id: null } });
        await prisma.emporioSaleItem.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioQuoteItem.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioQuote.deleteMany({ where: { tenant_id: id } });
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
  console.log("\n✅ M224 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
