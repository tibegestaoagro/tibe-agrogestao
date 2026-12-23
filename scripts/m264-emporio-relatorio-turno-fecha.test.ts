import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M264: Módulo 39 (Empório), Q566: as linhas do papel do fechamento de caixa somam o esperado.
 * Roda: `npx tsx scripts/m264-emporio-relatorio-turno-fecha.test.ts`
 *
 * 1 turno com venda, despesa, compras da gaveta (uma estornada), comissão, sangria, passagem e contagem livre;
 * 2 os dois papéis; 3 cada origem de movimento cai numa linha ou em Outros.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧮 M264: Módulo 39 (Empório), Q566: o relatório do turno fecha a conta\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];
let seq = 0;
const k = (p: string) => `m264-${stamp}-${p}-${(seq += 1)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const c = (n: unknown) => Math.round(Number(n ?? 0) * 100);

/** O que o papel soma, em centavos, só com o que está impresso como dinheiro da gaveta. */
function somaDoPapel(d: Dado): number {
  const dinheiro = (l: Dado[]) => l.filter((x) => x.forma === "Dinheiro").reduce((s, x) => s + c(x.valor), 0);
  const total = (l: Dado[]) => l.reduce((s, x) => s + c(x.valor), 0);
  return (
    c(d.troco_inicial) +
    dinheiro(d.vendas_por_forma) +
    dinheiro(d.fiado_recebido) +
    dinheiro(d.lancamentos_diretos) -
    total(d.sangrias) -
    total(d.gavetas_enviadas) +
    total(d.gavetas_recebidas) +
    c(d.ajustes_conferencia) -
    c(d.devolucoes_dinheiro) -
    c(d.cancelamentos_dinheiro) -
    c(d.despesas_dinheiro) -
    c(d.compras_dinheiro) +
    c(d.estornos_dinheiro) +
    c(d.outros_dinheiro)
  );
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { CashMovementOrigin } = await import("@/generated/prisma/client");
  const Est: Dado = await import("@/lib/emporio/estrutura");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const Tu: Dado = await import("@/lib/actions/emporio-turno");
  const Dp: Dado = await import("@/lib/actions/emporio-despesas");
  const Co: Dado = await import("@/lib/actions/emporio-compras");
  const Vd: Dado = await import("@/lib/actions/emporio-vendedores");
  const Rel: Dado = await import("@/lib/actions/emporio-relatorio-turno");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");

  try {
    const t = await prisma.tenant.create({
      data: { name: `M264 ${stamp}`, document: `M264${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M264 own", email: `m264-own-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const ator = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => Est.garantirEstruturaDoEmporio(tx));
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => Est.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const cat = await db.productCategory.create({ data: scoped({ name: "M264 categoria" }) });
    const L1 = (await C.criarEstabelecimentoAction(db, ator, { name: "M264 L1", kind: "ponto_venda" })).data;
    const naLoja = { establishment_id: L1.id };
    const ok = <T,>(nome: string, r: Dado): T => {
      if (!r.ok) throw new Error(`${nome}: ${j(r)}`);
      return r.data as T;
    };

    ok("saldo da gaveta", await X.saldoInicialCaixaAction(db, ator, { establishment_id: L1.id, amount: 200 }));
    ok("saldo da gerência", await X.saldoInicialCaixaAction(db, ator, { manager_establishment_id: L1.id, amount: 100 }));
    const turno = await abrirTurnoDeTeste(db, ator, L1.id, undefined, { reinforcement: 50 });
    const r2 = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: L1.id, number: 2 } });
    const outroTurno = await abrirTurnoDeTeste(db, ator, L1.id, undefined, { cash_register_id: r2.id });

    const prod = ok<Dado>("produto", await C.criarProdutoEmporioAction(db, ator, { name: "M264 Produto", category_id: cat.id, base_unit: "quilograma" }));
    const pres = ok<Dado>("apresentação", await C.criarApresentacaoAction(db, ator, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false }));
    await C.definirPrecoAction(db, ator, { establishment_id: L1.id, presentation_id: pres.id, price: 10 });
    await E.implantarEstoqueAction(db, ator, { establishment_id: L1.id, emporio_product_id: prod.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
    const cf = (await garantirConsumidorFinal(db)).id as string;

    const vendedor = ok<Dado>("vendedor", await Vd.cadastrarVendedorAction(db, ator, { name: "M264 Vendedor", commission_pct: 10 }));
    ok("venda", await V.venderAction(db, ator, {
      operation_key: k("venda"), establishment_id: L1.id, customer_id: cf, cash_register_id: turno.cash_register_id, seller_id: vendedor.id,
      items: [{ emporio_product_id: prod.id, presentation_id: pres.id, quantity: 10 }], payments: [{ kind: "dinheiro", amount: 100 }],
    }));
    ok("despesa", await Dp.criarContaAvulsaAction(db, ator, {
      emporio_other_name: "Fornecedor de teste", establishment_id: L1.id, description: "Despesa da gaveta", amount: 10,
      due_date: new Date(`${hojeEmBrasilia()}T00:00:00.000Z`), status: "paid", paid_at: new Date(), from: naLoja, cash_register_id: turno.cash_register_id, cost_center_id: centro,
    }));
    const comprar = async (total: number) =>
      ok<Dado>("compra", await Co.criarCompraAction(db, ator, {
        operation_key: k("compra"), establishment_id: L1.id, purchased_at: new Date(), received: true,
        items: [{ emporio_product_id: prod.id, quantity: 1, item_total: total }],
        payment: { kind: "a_vista", paid_from: { ...naLoja, cash_register_id: turno.cash_register_id } },
      }));
    await comprar(20);
    const estornada = await comprar(30);
    ok("cancelar compra", await Co.cancelarCompraAction(db, ator, estornada.id, { reason: "lançada errada", refund_total: 30 }));
    ok("comissão", await Vd.pagarVendedorAction(db, ator, vendedor.id, {
      operation_key: k("comissao"), amount: 5, paid_from: { ...naLoja, cash_register_id: turno.cash_register_id },
    }));
    ok("sangria", await Tu.sangriaAction(db, ator, turno.id, { operation_key: k("sangria"), amount: 40 }));
    ok("passagem", await Tu.transferirEntreGavetasAction(db, ator, turno.id, { operation_key: k("passagem"), to_session_id: outroTurno.id, amount: 15 }));
    const antesDaContagem = (await X.saldoDoCaixa(db, turno.cash_register_id)) as number;
    ok("contagem livre", await X.conferirGavetaAction(db, ator, {
      cash_register_id: turno.cash_register_id, counted: (antesDaContagem - 200) / 100, justification: "faltou troco",
    }));
    const esperado = (await X.saldoDoCaixa(db, turno.cash_register_id)) as number;
    ok("encerrar", await Tu.encerrarTurnoAction(db, ator, turno.id, { operation_key: k("fim"), counted: esperado / 100, malote_amount: 10 }));

    console.log("1. o turno fechado");
    const d = ok<Dado>("relatório", await Rel.lerRelatorioDoTurnoAction(db, ator, turno.id));
    check("troco inicial 250 (200 + reforço 50)", d.troco_inicial === 250 && d.reforco === 50, j([d.troco_inicial, d.reforco]));
    check("venda em dinheiro 100", j(d.vendas_por_forma) === j([{ forma: "Dinheiro", valor: 100 }]), j(d.vendas_por_forma));
    check("despesas 10 (sem a compra e sem a comissão)", d.despesas_dinheiro === 10, j(d.despesas_dinheiro));
    check("compras 50 (a mantida e a estornada)", d.compras_dinheiro === 50, j(d.compras_dinheiro));
    check("estornos +30", d.estornos_dinheiro === 30, j(d.estornos_dinheiro));
    check("outros -5 (a comissão)", d.outros_dinheiro === -5, j(d.outros_dinheiro));
    check("sangria 40", d.sangrias.length === 1 && d.sangrias[0].valor === 40, j(d.sangrias));
    check("passagem 15", d.gavetas_enviadas.length === 1 && d.gavetas_enviadas[0].valor === 15 && d.gavetas_recebidas.length === 0, j(d.gavetas_enviadas));
    check("ajuste da contagem livre -2", d.ajustes_conferencia === -2, j(d.ajustes_conferencia));
    check("esperado 258", d.esperado === 258 && d.diferenca === 0, j([d.esperado, d.diferenca]));
    check("as linhas do papel somam o esperado", somaDoPapel(d) === c(d.esperado), `papel ${somaDoPapel(d) / 100} x esperado ${d.esperado}`);
    const destino = ok<Dado>("relatório do destino", await Rel.lerRelatorioDoTurnoAction(db, ator, outroTurno.id));
    check("no turno de destino, a passagem não entra em Outros", destino.outros_dinheiro === 0 && somaDoPapel(destino) === 1500, j([destino.outros_dinheiro, somaDoPapel(destino) / 100]));

    console.log("\n2. os dois papéis");
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { RelatorioTurnoA4 } = await import("@/components/emporio/impresso/relatorio-turno-a4");
    const { RelatorioTurnoCupom } = await import("@/components/emporio/impresso/relatorio-turno-cupom");
    (globalThis as Dado).React = React;
    for (const [nome, Papel] of [["A4", RelatorioTurnoA4], ["bobina", RelatorioTurnoCupom]] as const) {
      const html = renderToStaticMarkup(React.createElement(Papel as Dado, { d }));
      const [desp, comp, est, outr] = ["Despesas", "Compras", "Estornos", "Outros ("].map((r) => html.indexOf(r));
      check(`${nome}: Compras e Estornos depois de Despesas, e Outros`, desp >= 0 && comp > desp && est > comp && outr > est, j([desp, comp, est, outr]));
      const texto = html.replace(/<[^>]*>/g, "").replace(/\u00a0/g, " ");
      check(
        `${nome}: cada linha imprime o próprio valor, e Estornos e Outros dizem o sentido`,
        ["DespesasR$ 10,00", "ComprasR$ 50,00", "Estornos (entrou)R$ 30,00", "Outros (saiu)R$ 5,00"].every((x) => texto.includes(x)),
        texto.slice(texto.indexOf("Despesas"), texto.indexOf("Despesas") + 140),
      );
      const saiu = renderToStaticMarkup(React.createElement(Papel as Dado, { d: { ...d, estornos_dinheiro: -30 } })).replace(/<[^>]*>/g, "").replace(/\u00a0/g, " ");
      check(`${nome}: estorno que tira dinheiro diz que saiu`, saiu.includes("Estornos (saiu)R$ 30,00"));
      const semOutros = renderToStaticMarkup(React.createElement(Papel as Dado, { d: { ...d, outros_dinheiro: 0 } }));
      check(`${nome}: Outros some quando é zero`, !semOutros.includes("Outros ("));
    }

    console.log("\n3. cada origem de movimento cai numa linha ou em Outros");
    const aberto = await abrirTurnoDeTeste(db, ator, L1.id);
    const ler = async () => ok<Dado>("relatório", await Rel.lerRelatorioDoTurnoAction(db, ator, aberto.id));
    // Estas linhas saem da venda, da entrega, do turno ou da contagem, não do movimento solto: provadas na seção 1.
    const provadasNaSecao1 = new Set<string>(["venda", "sangria", "reforco", "malote", "conferencia"]);
    let valorC = 100;
    for (const origin of Object.values(CashMovementOrigin) as string[]) {
      if (provadasNaSecao1.has(origin)) continue;
      for (const direction of ["entrada", "saida"] as const) {
        valorC += 1;
        const antes = somaDoPapel(await ler());
        await db.cashMovement.create({
          data: scoped({
            establishment_id: L1.id, cash_register_id: aberto.cash_register_id, cash_session_id: aberto.id,
            direction, origin: origin as Dado, amount: valorC / 100, occurred_at: new Date(),
          }),
        });
        const delta = somaDoPapel(await ler()) - antes;
        const esperadoDelta = direction === "entrada" ? valorC : -valorC;
        check(`${origin} (${direction})`, delta === esperadoDelta, `papel mexeu ${delta / 100}, gaveta mexeu ${esperadoDelta / 100}`);
      }
    }
  } finally {
    for (const id of tenantIds) {
      const w = { where: { tenant_id: id } };
      try {
        await prisma.cashMovement.deleteMany(w);
        await prisma.cashTransfer.deleteMany(w);
        await prisma.cashHandover.deleteMany(w);
        await prisma.cashCount.deleteMany(w);
        await prisma.emporioSellerPayment.deleteMany(w);
        await prisma.stockMovement.deleteMany(w);
        await prisma.emporioSalePayment.deleteMany(w);
        await prisma.emporioSaleItem.deleteMany(w);
        await prisma.emporioSale.deleteMany(w);
        await prisma.emporioPurchaseItem.deleteMany(w);
        await prisma.financialEntry.deleteMany(w);
        await prisma.emporioSettlement.deleteMany(w);
        await prisma.emporioPurchase.deleteMany(w);
        await prisma.presentationPrice.deleteMany(w);
        await prisma.productPresentation.deleteMany(w);
        await prisma.userEstablishment.deleteMany(w);
        await prisma.emporioProduct.deleteMany(w);
        await prisma.product.deleteMany(w);
        await prisma.establishment.deleteMany(w);
        await prisma.emporioCustomer.deleteMany(w);
        await prisma.productCategory.deleteMany(w);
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
  console.log("\n✅ M264 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
