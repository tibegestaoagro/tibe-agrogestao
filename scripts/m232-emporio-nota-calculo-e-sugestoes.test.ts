import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M232: Módulo 39 (Empório), Onda B2: o cálculo do lançamento da nota e as sugestões de cada item.
 * Roda: `npm run test:m232` (precisa do `openssl` e do Redis local).
 *
 * 1 CFOP para destino; 2 valor do item; 3 nota mista com bonificação e ajuste; 4 parcelas;
 * 5 sugestões na leitura da nota pendente (vínculo, vínculo arquivado, código de barras, repetido, CFOP).
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";
import { destinoPeloCfop } from "../src/lib/emporio/nfe/destino";
import { calcularLancamento, dividirParcelas, valorDoItemCent } from "../src/lib/emporio/nfe/lancamento";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧮 M232: Módulo 39 (Empório), Onda B2: cálculo do lançamento e sugestões de cada item\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223344");
const OUTRA = cnpjDeTeste("99887766");
const DEST = cnpjDeTeste("55667788");
const EAN_UNICO = "7891000100103";
const EAN_REPETIDO = "7891000100202";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

function partePura() {
  console.log("1. CFOP para destino");
  check("1.102 e 2.102 são mercadoria", destinoPeloCfop("1102") === "mercadoria" && destinoPeloCfop("2.102") === "mercadoria" && destinoPeloCfop("1.403") === "mercadoria");
  check("1.653 é despesa", destinoPeloCfop("1653") === "despesa" && destinoPeloCfop("2252") === "despesa");
  check("2.910 é bonificação", destinoPeloCfop("2910") === "bonificacao");
  check("5.102, 6.102, 5.403, 5.405 e 6.401 são mercadoria", ["5102", "6.102", "5403", "5405", "6401", "5101"].every((c) => destinoPeloCfop(c) === "mercadoria"));
  check("5.910 e 6.910 são bonificação", destinoPeloCfop("5910") === "bonificacao" && destinoPeloCfop("6.910") === "bonificacao");
  check("5.656, 6.667 e 5.653 são despesa", destinoPeloCfop("5656") === "despesa" && destinoPeloCfop("6667") === "despesa" && destinoPeloCfop("5653") === "despesa");
  check("5.949, 5.118, 5.252, 3.102, 7.102 e lixo não sugerem nada", ["5949", "5118", "5252", "3102", "7102", "1999", "", "12"].every((c) => destinoPeloCfop(c) === null));
  check("a entrada continua: 1.102, 2.403, 1.653, 2.910", destinoPeloCfop("1102") === "mercadoria" && destinoPeloCfop("2403") === "mercadoria" && destinoPeloCfop("1653") === "despesa" && destinoPeloCfop("2910") === "bonificacao");

  console.log("\n2. valor do item");
  const v = valorDoItemCent({ amount: 100, freight: 5.5, insurance: 1.25, other: 2, ipi: 3.1, icms_st: 4.15, discount: 10 });
  check("vProd + frete + seguro + outras + IPI + ST - desconto", v === 10000 + 550 + 125 + 200 + 310 + 415 - 1000, String(v));

  console.log("\n3. nota mista com bonificação e ajuste de -R$ 0,07");
  const z = { freight: 0, insurance: 0, other: 0, ipi: 0, icms_st: 0, discount: 0, in_total: true };
  const itens = [
    { item_number: 1, amount: 100, ...z, freight: 4 },
    { item_number: 2, amount: 20, ...z },
    { item_number: 3, amount: 50, ...z },
  ];
  const destinos = new Map<number, "mercadoria" | "despesa" | "bonificacao">([[1, "mercadoria"], [2, "bonificacao"], [3, "mercadoria"]]);
  // soma dos itens: 104 + 20 + 50 = 174,00; vNF 173,93
  const c = calcularLancamento({ total_invoice: 173.93, items: itens }, destinos);
  check("ajuste de -7 centavos", c.ajuste_cent === -7, String(c.ajuste_cent));
  check("os centavos do rateio ficam no último item não bonificado", c.itens[0].valor_cent === 10400 - 4 && c.itens[2].valor_cent === 5000 - 3, j(c.itens));
  check("o bonificado não leva ajuste", c.itens[1].valor_cent === 2000 && c.bonificacao_cent === 2000);
  check("o frete do item é o do XML", c.itens[0].frete_cent === 400 && c.itens[2].frete_cent === 0);
  check("a compra é a soma das mercadorias já ajustadas", c.compra_cent === 10396 + 4997 && c.despesa_cent === 0, j(c));
  check("a pagar = vNF - bonificação", c.a_pagar_cent === 17393 - 2000 && c.compra_cent + c.despesa_cent === c.a_pagar_cent, j(c));
  const m = calcularLancamento({ total_invoice: 100, items: [{ item_number: 1, amount: 60, ...z }, { item_number: 2, amount: 40, ...z }] }, new Map([[1, "mercadoria" as const], [2, "despesa" as const]]));
  check("mercadoria e despesa separadas, sem ajuste", m.compra_cent === 6000 && m.despesa_cent === 4000 && m.ajuste_cent === 0);

  check("sem ajuste sem destino e sem valor negativo na nota mista", c.ajuste_sem_destino_cent === 0 && c.algum_valor_negativo === false);

  console.log("\n3b. bonificação fora do total, nota só de bonificação, valor negativo");
  const fora = calcularLancamento(
    { total_invoice: 100, items: [{ item_number: 1, amount: 100, ...z }, { item_number: 2, amount: 20, ...z, in_total: false }] },
    new Map([[1, "mercadoria" as const], [2, "bonificacao" as const]]),
  );
  check("bonificação fora do vNF não abate o custo da mercadoria", fora.ajuste_cent === 0 && fora.itens[0].valor_cent === 10000 && fora.compra_cent === 10000 && fora.a_pagar_cent === 10000, j(fora));
  check("e continua valendo para o estoque", fora.bonificacao_cent === 2000);
  const so = calcularLancamento({ total_invoice: 20.05, items: [{ item_number: 1, amount: 20, ...z }] }, new Map([[1, "bonificacao" as const]]));
  check("nota só de bonificação com ajuste: ele sai sem destino e nada a pagar", so.ajuste_cent === 5 && so.ajuste_sem_destino_cent === 5 && so.a_pagar_cent === 0 && so.compra_cent + so.despesa_cent === so.a_pagar_cent, j(so));
  const neg = calcularLancamento(
    { total_invoice: 0.5, items: [{ item_number: 1, amount: 0.1, ...z }, { item_number: 2, amount: 5, ...z }] },
    new Map([[1, "mercadoria" as const], [2, "bonificacao" as const]]),
  );
  check("ajuste que deixa a mercadoria negativa liga algum_valor_negativo", neg.algum_valor_negativo === true && neg.itens[0].valor_cent === 10 - 460, j(neg));

  const negFrete = calcularLancamento(
    { total_invoice: 5, items: [{ item_number: 1, amount: 5, ...z, freight: 10 }] },
    new Map([[1, "mercadoria" as const]]),
  );
  check(
    "valor positivo mas menor que o frete (valor - frete negativo) liga algum_valor_negativo e diz o item",
    negFrete.itens[0].valor_cent === 5 * 100 && negFrete.itens[0].frete_cent === 1000 && negFrete.algum_valor_negativo === true && negFrete.primeiro_item_negativo === 1,
    j(negFrete),
  );
  check("sem valor negativo, primeiro_item_negativo é nulo", c.primeiro_item_negativo === null && fora.primeiro_item_negativo === null);
  check("com o item 1 bonificado e o 2 ruim, o número é o do 2", calcularLancamento(
    { total_invoice: 5, items: [{ item_number: 1, amount: 1, ...z }, { item_number: 2, amount: 5, ...z, freight: 10 }] },
    new Map([[1, "bonificacao" as const], [2, "mercadoria" as const]]),
  ).primeiro_item_negativo === 2);

  console.log("\n4. parcelas");
  const p = dividirParcelas([33333, 33333, 33334], 60000);
  check("333,33 + 333,33 + 333,34 com compra de 600,00: cada lado fecha", !!p && p.compra.reduce((a, x) => a + x, 0) === 60000 && p.despesa.reduce((a, x) => a + x, 0) === 40000, j(p));
  check("a soma de cada parcela fecha", !!p && p.compra.every((x, i) => x + p.despesa[i] === [33333, 33333, 33334][i]), j(p));
  check("parcelas de R$ 0,01 que dariam parte negativa recusam", dividirParcelas([1, 1, 1, 1, 1], 3) === null);
  check("compra maior que o total recusa", dividirParcelas([100, 100], 300) === null);
  check("sem parcela recusa", dividirParcelas([], 0) === null);
  const semCompra = dividirParcelas([5000, 5000], 0);
  check("sem compra, tudo é despesa", !!semCompra && semCompra.compra.every((x) => x === 0) && semCompra.despesa[0] === 5000);
}

async function main() {
  partePura();

  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const E = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const notas = await import("@/lib/actions/emporio-notas");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  let userId = "";

  try {
    instalarPkiDeTeste(pki);
    console.log("\n5. sugestões na leitura da nota pendente");
    const t = await prisma.tenant.create({
      data: { name: `M232 ${stamp}`, document: `M232${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M232", document: DEST } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const dono = await prisma.user.create({
      data: { tenant_id: t.id, name: "M232 dono", email: `m232-dono-${stamp}@teste.local`, password_hash: "sem-senha", role: "OWNER" },
    });
    userId = dono.id;
    await resetLoginRateLimit("emporio-nfe", userId);
    const ator = { id: dono.id, role: dono.role };

    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M232" } });
    const mkProduto = async (nome: string) => {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      return r.data.id as string;
    };
    const mkEmb = (produto: string, nome: string, extra: Dado = {}) =>
      P.productPresentation.create({ data: { tenant_id: t.id, emporio_product_id: produto, name: nome, base_qty: 1, ...extra } }) as Promise<{ id: string }>;

    const pAtivo = await mkProduto("Produto ativo M232");
    const eAtiva = await mkEmb(pAtivo, "Unidade");
    const pArq = await mkProduto("Produto com embalagem arquivada M232");
    const eArq = await mkEmb(pArq, "Caixa velha", { archived_at: new Date() });
    const pEan = await mkProduto("Produto do código de barras M232");
    const eEan = await mkEmb(pEan, "Frasco", { barcode: EAN_UNICO });
    const pDup1 = await mkProduto("Repetido um M232");
    const pDup2 = await mkProduto("Repetido dois M232");
    await mkEmb(pDup1, "Frasco A", { barcode: EAN_REPETIDO });
    await mkEmb(pDup2, "Frasco B", { barcode: EAN_REPETIDO });
    const pProdArq = await mkProduto("Produto arquivado M232");
    const eDoProdArq = await mkEmb(pProdArq, "Unidade");
    await P.emporioProduct.update({ where: { id: pProdArq }, data: { archived_at: new Date() } });
    const centro = await P.emporioCostCenter.findFirst({ where: { tenant_id: t.id, type: "despesa", active: true, children: { none: {} } }, orderBy: { code: "asc" } });
    if (!centro) throw new Error("sem centro de custo no cenário");

    const xml = montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M232 Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero: 3201,
      itens: [
        { codigo: "V1", cfop: "5102", valor: 1000 },
        { codigo: "V2", cfop: "1102", valor: 1000 },
        { codigo: "V3", cfop: "1102", ean: EAN_UNICO, valor: 1000 },
        { codigo: "V4", cfop: "1102", ean: EAN_REPETIDO, valor: 1000 },
        { codigo: "V5", cfop: "1653", valor: 1000 },
        { codigo: "V6", cfop: "5102", valor: 1000 },
        { codigo: "V7", cfop: "1102", valor: 1000 },
        { codigo: "V8", cfop: "5102", valor: 1000 },
        { codigo: "V9", cfop: "2910", valor: 2000, indTot: "0" },
        { codigo: "V10", cfop: "5949", ean: EAN_UNICO, valor: 1000, indTot: "0" },
      ],
      assinar: assinarCom(pki.emitente),
    }).xml;
    const imp = (await notas.importarNotaAction(db, ator, { file_name: "n.xml", content: xml })) as Dado;
    if (!imp.ok) throw new Error(`importar: ${j(imp)}`);
    const notaId = imp.data.id as string;
    const fornecedorId = imp.data.supplier.id as string;

    // V1 tem vínculo para o produto ativo (e a nota diz 5.102, que sugeriria mercadoria: o vínculo é quem manda).
    await P.emporioSupplierItemLink.create({ data: { tenant_id: t.id, supplier_id: fornecedorId, supplier_code: "V1", destination: "mercadoria", emporio_product_id: pAtivo, presentation_id: eAtiva.id } });
    // V2 tem vínculo para uma embalagem arquivada.
    await P.emporioSupplierItemLink.create({ data: { tenant_id: t.id, supplier_id: fornecedorId, supplier_code: "V2", destination: "bonificacao", emporio_product_id: pArq, presentation_id: eArq.id } });
    // V7: vínculo para PRODUTO arquivado (a embalagem em si está ativa).
    await P.emporioSupplierItemLink.create({ data: { tenant_id: t.id, supplier_id: fornecedorId, supplier_code: "V7", destination: "mercadoria", emporio_product_id: pProdArq, presentation_id: eDoProdArq.id } });
    // V8: vínculo de despesa, com o centro de custo.
    await P.emporioSupplierItemLink.create({ data: { tenant_id: t.id, supplier_id: fornecedorId, supplier_code: "V8", destination: "despesa", cost_center_id: centro.id } });

    const lida = (await notas.lerNotaAction(db, ator, notaId)) as Dado;
    check("ler a nota funciona", lida.ok === true, j(lida).slice(0, 200));
    const s = (n: number) => lida.data?.items?.find((i: Dado) => i.item_number === n)?.suggestion;
    check("V1: vínculo ativo, fonte vinculo, com o destino e a embalagem do vínculo", s(1)?.source === "vinculo" && s(1).destination === "mercadoria" && s(1).emporio_product_id === pAtivo && s(1).presentation_id === eAtiva.id && s(1).warning === null, j(s(1)));
    check("V2: vínculo arquivado vira sem ligação, com o aviso, e o destino vem do CFOP", s(2)?.emporio_product_id === null && s(2).presentation_id === null && s(2).warning === "O produto ligado antes foi arquivado." && s(2).source === "cfop" && s(2).destination === "mercadoria", j(s(2)));
    check("V3: código de barras de uma embalagem, fonte ean", s(3)?.source === "ean" && s(3).presentation_id === eEan.id && s(3).emporio_product_id === pEan && s(3).destination === "mercadoria" && s(3).warning === null, j(s(3)));
    check("V4: código de barras em duas embalagens, sem ligação e com o aviso", s(4)?.presentation_id === null && s(4).emporio_product_id === null && s(4).warning === "Mais de uma embalagem tem este código de barras. Escolha o produto.", j(s(4)));
    check("V5: sem nada, só o CFOP (despesa)", s(5)?.source === "cfop" && s(5).destination === "despesa" && s(5).presentation_id === null && s(5).warning === null, j(s(5)));
    check("V6: CFOP de saída 5.102 sugere mercadoria, fonte cfop", s(6)?.source === "cfop" && s(6).destination === "mercadoria", j(s(6)));
    check("V10: código de barras conhecido com CFOP 5.949: fonte ean, sem destino, produto preenchido", s(10)?.source === "ean" && s(10).destination === null && s(10).emporio_product_id === pEan && s(10).presentation_id === eEan.id, j(s(10)));
    check("V7: vínculo de produto arquivado: sem ligação e com o aviso", s(7)?.emporio_product_id === null && s(7).presentation_id === null && s(7).warning === "O produto ligado antes foi arquivado." && s(7).source === "cfop", j(s(7)));
    check("V8: vínculo de despesa sugere despesa e o centro de custo", s(8)?.source === "vinculo" && s(8).destination === "despesa" && s(8).cost_center_id === centro.id && s(8).emporio_product_id === null, j(s(8)));
    // O centro do vínculo que ficou inativo, ou que ganhou subcentro, não vem pré-selecionado.
    await P.emporioCostCenter.update({ where: { id: centro.id }, data: { active: false } });
    const comCentroInativo = (await notas.lerNotaAction(db, ator, notaId)) as Dado;
    const s8a = comCentroInativo.data.items.find((i: Dado) => i.item_number === 8).suggestion;
    check(
      "V8 com centro inativo: despesa continua, sem centro e com o aviso",
      s8a.source === "vinculo" && s8a.destination === "despesa" && s8a.cost_center_id === null && s8a.warning === "O centro de custo ligado antes foi desativado.",
      j(s8a),
    );
    await P.emporioCostCenter.update({ where: { id: centro.id }, data: { active: true } });
    const filhoDoCentro = await P.emporioCostCenter.create({ data: { tenant_id: t.id, code: 9101, name: "Filho M232", sort_order: 0, type: centro.type, parent_id: centro.id } });
    const comSubcentro = (await notas.lerNotaAction(db, ator, notaId)) as Dado;
    const s8b = comSubcentro.data.items.find((i: Dado) => i.item_number === 8).suggestion;
    check("V8 com centro que deixou de ser folha: sem centro e com o aviso", s8b.destination === "despesa" && s8b.cost_center_id === null && s8b.warning === "O centro de custo ligado antes foi desativado.", j(s8b));
    await P.emporioCostCenter.delete({ where: { id: filhoDoCentro.id } });
    const itemDe = (n: number) => lida.data.items.find((i: Dado) => i.item_number === n);
    check("indTot 0 grava in_total false; os outros true", itemDe(9).in_total === false && itemDe(1).in_total === true, j([itemDe(9)?.in_total, itemDe(1)?.in_total]));
    check("o total da nota deixa o item fora do vNF", lida.data.total_invoice === 80, String(lida.data.total_invoice));
    const semTag = montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M232 Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero: 3202,
      itens: [{ valor: 1000, indTot: "2" }],
      assinar: assinarCom(pki.emitente),
    }).xml;
    const ruim = (await notas.importarNotaAction(db, ator, { file_name: "r.xml", content: semTag })) as Dado;
    check("indTot que não é 0 nem 1 recusa com NFE_VALOR", ruim.ok === false && ruim.code === "NFE_VALOR" && String(ruim.message).includes("indTot, item 1"), j(ruim));
    check("a pendente não traz escolha gravada", lida.data.items.every((i: Dado) => i.chosen === null));

    // código de barras de embalagem arquivada não conta
    await P.productPresentation.update({ where: { id: eEan.id }, data: { archived_at: new Date() } });
    const depois = (await notas.lerNotaAction(db, ator, notaId)) as Dado;
    check("embalagem arquivada não é achada pelo código de barras", depois.data.items.find((i: Dado) => i.item_number === 3).suggestion.presentation_id === null);

    // a lançada devolve a escolha gravada, com os nomes
    await P.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: notaId, item_number: 1 }, data: { destination: "mercadoria", emporio_product_id: pAtivo, presentation_id: eAtiva.id } });
    await P.emporioReceivedInvoice.update({ where: { id: notaId }, data: { status: "lancada" } });
    const lancada = (await notas.lerNotaAction(db, ator, notaId)) as Dado;
    const i1 = lancada.data.items.find((i: Dado) => i.item_number === 1);
    const i2 = lancada.data.items.find((i: Dado) => i.item_number === 2);
    check("lançada: chosen com os nomes e sem sugestão", i1.chosen?.destination === "mercadoria" && i1.chosen.product?.name === "Produto ativo M232" && i1.chosen.presentation?.name === "Unidade" && i1.chosen.cost_center === null && i1.suggestion === null, j(i1.chosen));
    check("lançada: item sem destino vem com chosen nulo", i2.chosen === null);
  } finally {
    const { prisma } = await import("@/lib/prisma");
    try {
      const { resetLoginRateLimit } = await import("@/lib/rate-limit");
      if (userId) await resetLoginRateLimit("emporio-nfe", userId);
    } catch {
      // Redis fora: o limite expira sozinho
    }
    for (const id of tenantIds) {
      try {
        // FKs NoAction: vínculos, ligações e notas antes de produto e do resto
        await prisma.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
        check("limpeza: o tenant apaga", (await prisma.emporioReceivedInvoice.count({ where: { tenant_id: id } })) === 0);
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 200));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M232 completo" : `\n❌ M232: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
