import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { soltarDespesaFixa } from "./_cenario-despesa-fixa";
import { setTenantFeatureAction } from "@/lib/actions/platform-features";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario da F4b do Meu Empório (Modulo 39) para o
 * roteiro `scripts/navegador/emporio-f4b.py`. Nao e suite.
 *
 * Na conta do seed, com o prefixo "F4b ", no mes atual:
 *   - "F4b Loja 1" e "F4b Loja 2"; "F4b Ração" a R$ 20,00 o quilo, 100 kg a
 *     R$ 10,00 em cada loja;
 *   - Loja 1: tres vendas de 10 kg (R$ 600); transferencia de 10 kg para a
 *     Loja 2 que chega com 9 (perda de R$ 10 na origem);
 *   - Loja 2: duas vendas de 10 kg (R$ 400) e uma de 1 kg a R$ 5,00, abaixo
 *     do custo (a venda com margem negativa);
 *   - "F4b Aluguel" de R$ 2.000,00 dividido 50/50;
 *   - Loja 2: a "F4b Vendedora" (5%) vende "F4b Milho" (custo R$ 10,00): 10 kg
 *     a R$ 20,00 e 1 kg a R$ 10,20 (este só fica negativo pela comissão);
 *   - Loja 2: turno encerrado com malote de R$ 50,00, confirmado com R$ 46,00
 *     (diferença de entrega de R$ 4,00);
 *   - "F4b Loja 3": uma venda de R$ 20,00 (custo R$ 10,00), e a loja arquivada.
 * Esperado: Loja 1: -710; Loja 2: -719,31 (vendas 615,20, custo 320, comissão
 * 10,51, perdas 4, fixas 1.000); Loja 3: +10.
 * Apaga antes tudo o que rodadas anteriores criaram com o prefixo.
 *
 * Idempotente.
 */
exigirBancoLocal();

const PREFIXO = "F4b ";

async function limpar(tenant_id: string) {
  const lojas = (await prisma.establishment.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((l) => l.id);
  const produtos = (await prisma.product.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((p) => p.id);
  const emporio = (await prisma.emporioProduct.findMany({ where: { tenant_id, product_id: { in: produtos } }, select: { id: true } })).map((p) => p.id);
  const vendas = (await prisma.emporioSale.findMany({ where: { tenant_id, establishment_id: { in: lojas } }, select: { id: true } })).map((v) => v.id);
  const modelos = (await prisma.fixedExpenseTemplate.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((m) => m.id);
  const transferencias = (await prisma.stockTransfer.findMany({
    where: { tenant_id, OR: [{ origin_establishment_id: { in: lojas } }, { destination_establishment_id: { in: lojas } }] },
    select: { id: true },
  })).map((t) => t.id);
  const lancamentos = (await prisma.financialEntry.findMany({
    where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { related_id: { in: [...vendas, ...modelos] } }] },
    select: { id: true },
  })).map((l) => l.id);

  await prisma.cashMovement.deleteMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { manager_establishment_id: { in: lojas } }] } });
  // A contagem de abertura do turno (entrega 2) segura a loja: sai antes dela.
  await prisma.cashCount.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.stockMovement.deleteMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { product_id: { in: produtos } }] } });
  await prisma.stockTransferItem.deleteMany({ where: { tenant_id, transfer_id: { in: transferencias } } });
  await prisma.stockTransfer.deleteMany({ where: { tenant_id, id: { in: transferencias } } });
  await prisma.saleVariableExpense.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.fixedExpenseOccurrence.deleteMany({ where: { tenant_id, OR: [{ template_id: { in: modelos } }, { establishment_id: { in: lojas } }] } });
  await prisma.fixedExpenseTemplate.deleteMany({ where: { tenant_id, id: { in: modelos } } });
  await prisma.emporioSalePayment.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos } } });
  await soltarDespesaFixa(prisma, { tenant_id, lojas, lancamentos });
  await prisma.financialEntry.deleteMany({ where: { tenant_id, id: { in: lancamentos } } });
  await prisma.emporioSaleItem.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.emporioSale.deleteMany({ where: { tenant_id, id: { in: vendas } } });
  await prisma.emporioSeller.deleteMany({ where: { tenant_id, name: { startsWith: PREFIXO } } });
  await prisma.cashHandover.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashSession.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashRegister.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.presentationPrice.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.emporioProduct.deleteMany({ where: { tenant_id, id: { in: emporio } } });
  await prisma.product.deleteMany({ where: { tenant_id, id: { in: produtos } } });
  await prisma.userEstablishment.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  // O rateio e a ocorrência de despesa fixa seguram a loja (Restrict); ver a dívida 2.68.
  await prisma.fixedExpenseSplit.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.fixedExpenseOccurrence.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.establishment.deleteMany({ where: { tenant_id, id: { in: lojas } } });
  return { lojas: lojas.length, vendas: vendas.length };
}

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com: rode npm run db:seed.");
  const tenant_id = owner.tenant_id;

  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);

  const limpos = await limpar(tenant_id);

  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const desp = await import("@/lib/actions/emporio-despesas");
  const transf = await import("@/lib/actions/emporio-transferencias");
  const turnos = await import("@/lib/actions/emporio-turno");
  const vendedores = await import("@/lib/actions/emporio-vendedores");
  const { saldoDoCaixa } = await import("@/lib/actions/emporio-caixa");
  const db = prismaForTenant(tenant_id);
  const ator = { id: owner.id, role: owner.role };

  const categoria = await prisma.productCategory.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { name: "asc" } });
  if (!categoria) throw new Error("A conta do seed nao tem categoria de produto: abra o Estoque uma vez.");

  const l1 = exigir(await cat.criarEstabelecimentoAction(db, ator, { name: `${PREFIXO}Loja 1` }), "loja 1") as { id: string };
  const l2 = exigir(await cat.criarEstabelecimentoAction(db, ator, { name: `${PREFIXO}Loja 2` }), "loja 2") as { id: string };
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: `${PREFIXO}Ração`, category_id: categoria.id, base_unit: "quilograma" } as never), "racao") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  // Q695: a chave nasce desligada; a Loja 2 pede confirmacao, para o malote poder chegar com diferenca.
  await prisma.establishment.update({ where: { id: l2.id }, data: { handover_confirmation_required: true } });
  for (const loja of [l1, l2]) {
    exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: quilo, price: 20 }), "preco");
    exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: racao, sealed: [], loose_qty: 100, unit_cost: 10 } as never), "estoque");
    // Entrega 2: toda venda cai num turno aberto (a loja nasce sem troco).
    await abrirTurnoDeTeste(db, ator, loja.id);
  }

  let n = 0;
  const vender = async (loja: string, quantidade: number, preco: number) => {
    n++;
    exigir(await vendas.venderAction(db, ator, {
      operation_key: `cenario-f4b-${Date.now()}-${n}`,
      establishment_id: loja,
      customer_id: (await (await import("@/lib/actions/emporio-clientes")).garantirConsumidorFinal(db)).id,
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: quantidade, unit_price: preco }],
      payments: [{ kind: "dinheiro", amount: quantidade * preco }],
    } as never), `venda ${n}`);
  };
  for (let i = 0; i < 3; i++) await vender(l1.id, 10, 20);
  for (let i = 0; i < 2; i++) await vender(l2.id, 10, 20);
  await vender(l2.id, 1, 5);

  const t = exigir(await transf.enviarTransferenciaAction(db, ator, {
    operation_key: `cenario-f4b-transf-${Date.now()}`,
    origin_establishment_id: l1.id,
    destination_establishment_id: l2.id,
    items: [{ emporio_product_id: racao, quantity: 10 }],
  } as never), "transferencia") as { id: string };
  const item = await prisma.stockTransferItem.findFirstOrThrow({ where: { transfer_id: t.id } });
  exigir(await transf.receberTransferenciaAction(db, ator, t.id, {
    items: [{ item_id: item.id, received_qty: 9, loss_reason: "avaria" }],
    // F6b (Q130, Q131): receber a menos pede a resolução; a perda fica na origem, como o resumo do cenário espera.
    resolution: "perda_no_caminho",
    reason: "Um saco rasgou no caminho",
  }), "recebimento");

  const consumidor = (await (await import("@/lib/actions/emporio-clientes")).garantirConsumidorFinal(db)).id;
  const vendedora = exigir(await vendedores.cadastrarVendedorAction(db, ator, { name: `${PREFIXO}Vendedora`, commission_pct: 5 } as never), "vendedora") as { id: string };
  const milho = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: `${PREFIXO}Milho`, category_id: categoria.id, base_unit: "quilograma" } as never), "milho") as { id: string }).id;
  const quiloDeMilho = (exigir(await cat.criarApresentacaoAction(db, ator, milho, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo de milho") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: l2.id, presentation_id: quiloDeMilho, price: 20 }), "preco do milho");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: l2.id, emporio_product_id: milho, sealed: [], loose_qty: 100, unit_cost: 10 } as never), "estoque do milho");
  for (const [quantidade, preco] of [[10, 20], [1, 10.2]]) {
    exigir(await vendas.venderAction(db, ator, {
      operation_key: `cenario-f4b-milho-${Date.now()}-${quantidade}`,
      establishment_id: l2.id,
      customer_id: consumidor,
      seller_id: vendedora.id,
      items: [{ emporio_product_id: milho, presentation_id: quiloDeMilho, quantity: quantidade, unit_price: preco }],
      payments: [{ kind: "dinheiro", amount: Math.round(quantidade * preco * 100) / 100 }],
    } as never), `venda de ${quantidade} kg de milho`);
  }

  const encerrar = async (loja: string, malote: number) => {
    const sessao = await prisma.cashSession.findFirstOrThrow({ where: { tenant_id, establishment_id: loja, open_register_id: { not: null } } });
    exigir(await turnos.encerrarTurnoAction(db, ator, sessao.id, {
      operation_key: `cenario-f4b-encerrar-${Date.now()}-${loja}`,
      counted: (await saldoDoCaixa(db, sessao.cash_register_id)) / 100,
      malote_amount: malote,
    }), "encerrar o turno");
  };
  await encerrar(l2.id, 50);
  const malote = await prisma.cashHandover.findFirstOrThrow({ where: { tenant_id, establishment_id: l2.id, kind: "malote" } });
  exigir(await turnos.confirmarEntregaAction(db, ator, malote.id, {
    operation_key: `cenario-f4b-confirmar-${Date.now()}`,
    received_amount: 46,
    notes: "Faltaram quatro reais no malote",
  }), "confirmar o malote");

  const l3 = exigir(await cat.criarEstabelecimentoAction(db, ator, { name: `${PREFIXO}Loja 3` }), "loja 3") as { id: string };
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: l3.id, presentation_id: quilo, price: 20 }), "preco na loja 3");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: l3.id, emporio_product_id: racao, sealed: [], loose_qty: 10, unit_cost: 10 } as never), "estoque na loja 3");
  await abrirTurnoDeTeste(db, ator, l3.id);
  await vender(l3.id, 1, 20);
  await encerrar(l3.id, 0);
  exigir(await cat.arquivarEstabelecimentoAction(db, ator, l3.id, true), "arquivar a loja 3");

  // O mês do app é o de Brasília: em UTC, das 21h às 24h do último dia já é o seguinte.
  const [ano, mes] = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()).split("-").map(Number);
  exigir(await desp.criarDespesaFixaAction(db, ator, {
    other_name: "Fornecedor de teste",
    name: `${PREFIXO}Aluguel`,
    amount: 2000,
    due_day: 10,
    split_kind: "percentual",
    starts_on: new Date(Date.UTC(ano, mes - 1, 1)),
    splits: [{ establishment_id: l1.id, value: 50 }, { establishment_id: l2.id, value: 50 }],
  }), "despesa fixa");

  console.log("Conta do seed:", tenant_id, "| limpos:", limpos.lojas, "loja(s),", limpos.vendas, "venda(s)");
  console.log("Loja 1:", l1.id, "Loja 2:", l2.id, "Loja 3 (arquivada):", l3.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
