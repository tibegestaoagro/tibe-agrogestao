import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { CATEGORIA_TAXAS_CARTAO } from "@/lib/emporio/cartao";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import { diaDoInstante, lerMes, somarMeses, compararMeses, textoDoMes, type MesCivil } from "@/lib/emporio/mes";
import { linhaDoLancamento, type DreGap } from "@/lib/emporio/dre";
import { somarLinhas, type GrupoDeItens, type LinhaApurada } from "@/lib/emporio/itens";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { carregarVendasDoPeriodo, type RelatorioDeVendasInput } from "@/lib/actions/emporio-relatorios";
import {
  comissaoDaVendaPorProduto,
  comissaoDevolvidaNaJanela,
  ratear,
  SELECAO_DA_COMISSAO,
  valorDevolvidoDoItemCent,
} from "@/lib/actions/emporio-resultado";
import { regimeDaEmpresaNoMes } from "@/lib/actions/emporio-configuracoes-resultado";
import {
  carregarClassificador,
  lancamentoDaDre,
  SELECAO_LANCAMENTO,
  type LinhaDeLancamentoBruta,
} from "@/lib/actions/emporio-dre";
import { FORA_DE_LANCAMENTO_DA_VENDA } from "@/lib/emporio/entra-na-dre";

/**
 * Meu Empório, Entrega 7b (C128 a C131): as linhas apuradas de item e o resultado por item. Só leitura, calculado
 * na hora; nada é gravado. A permissão, o período de Brasília e as lojas visíveis são os do relatório de vendas
 * (`carregarVendasDoPeriodo`). A despesa da venda (Q437) é rateada entre TODOS os itens da venda antes de qualquer
 * filtro, para o item filtrado guardar a parte dele e não ganhar a dos itens que o filtro tirou. A comissão e o
 * crédito antigo entram com o rateio por item do Resultado (Q681).
 */

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const DIA_MS = 86_400_000;
const TRES_HORAS = 3 * 3_600_000;

type Dec = Parameters<typeof decToNum>[0];
const custoCent = (unitCost: Dec, baseQty: Dec) => Math.round((decToNum(unitCost) ?? 0) * (decToNum(baseQty) ?? 0) * 100);

export type ApuracaoDeItens = {
  periodo: { from: string; to: string };
  lojas: { id: string; name: string }[];
  linhas: LinhaApurada[];
  gaps: DreGap[];
};

function contagem(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`;
}

export async function apurarLinhasDoPeriodo(
  db: TenantPrismaClient,
  ator: Ator,
  input: RelatorioDeVendasInput,
): Promise<ActionResult<ApuracaoDeItens>> {
  const carga = await carregarVendasDoPeriodo(db, ator, input);
  if (!carga.ok) return carga;
  const { periodo, lojas, lojaIds, vendas, devolucoes } = carga.data;
  if (lojaIds.length === 0) return ok({ periodo, lojas, linhas: [], gaps: [] });

  const estabelecimentos = await db.establishment.findMany({ where: { id: { in: lojaIds } }, select: { id: true, company_id: true } });
  const empresaDaLoja = new Map(estabelecimentos.map((e) => [e.id, e.company_id]));

  // O produto de cada linha: categoria e marca.
  const idsDosProdutos = new Set<string>();
  for (const v of vendas) for (const i of v.items) idsDosProdutos.add(i.emporio_product_id);
  for (const d of devolucoes) for (const i of d.items) idsDosProdutos.add(i.sale_item.emporio_product_id);
  const produtos =
    idsDosProdutos.size === 0
      ? []
      : await db.emporioProduct.findMany({
          where: { id: { in: [...idsDosProdutos] } },
          select: { id: true, product: { select: { category_id: true, brand: true } } },
        });
  const doProduto = new Map(produtos.map((p) => [p.id, p.product]));

  // A despesa da venda (Q437): "Vendeu, Pagou", taxa do cartão e frete pago ligado à venda.
  const idsDasVendas = vendas.map((v) => v.id);
  const despesas =
    idsDasVendas.length === 0
      ? []
      : await db.saleVariableExpense.findMany({
          where: { sale_id: { in: idsDasVendas }, canceled_at: null },
          select: { sale_id: true, amount: true, rule_snapshot: true },
          orderBy: { id: "asc" },
        });
  const daVendaToda =
    idsDasVendas.length === 0
      ? []
      : await db.financialEntry.findMany({
          where: {
            related_module: "emporio",
            entry_type: "expense",
            category: { in: [CATEGORIA_TAXAS_CARTAO, CATEGORIA_FRETE] },
            status: { not: "cancelled" },
            related_id: { in: idsDasVendas },
          },
          select: { related_id: true, amount: true },
        });
  const despesasPorVenda = new Map<string, typeof despesas>();
  for (const d of despesas) despesasPorVenda.set(d.sale_id, [...(despesasPorVenda.get(d.sale_id) ?? []), d]);
  const vendaTodaPorVenda = new Map<string, number>();
  for (const t of daVendaToda) {
    const id = t.related_id as string;
    vendaTodaPorVenda.set(id, (vendaTodaPorVenda.get(id) ?? 0) + centavos(decToNum(t.amount) ?? 0));
  }

  // Q681: comissão e crédito antigo, lidos à parte porque o rateio pede os itens na ordem do papel.
  const comComissao =
    idsDasVendas.length === 0
      ? []
      : await db.emporioSale.findMany({ where: { id: { in: idsDasVendas } }, select: { id: true, ...SELECAO_DA_COMISSAO } });
  const comissaoPorVenda = new Map(comComissao.map((v) => [v.id, comissaoDaVendaPorProduto(v)]));
  // A mesma janela de Brasília das devoluções de `carregarVendasDoPeriodo`.
  const janela = {
    de: new Date(Date.parse(`${periodo.from}T00:00:00.000Z`) + TRES_HORAS),
    ate: new Date(Date.parse(`${periodo.to}T00:00:00.000Z`) + DIA_MS + TRES_HORAS),
  };
  const comissaoDevolvida = new Map<string, number>();
  for (const c of await comissaoDevolvidaNaJanela(db, lojaIds, janela)) {
    const chave = `${c.sale_id}|${c.emporio_product_id}`;
    comissaoDevolvida.set(chave, (comissaoDevolvida.get(chave) ?? 0) + c.cent);
  }

  // A fração de dedução vigente da empresa no mês da linha.
  const fracoes = new Map<string, number | null>();
  const fracaoDe = async (companyId: string, mes: string): Promise<number | null> => {
    const chave = `${companyId}|${mes}`;
    if (!fracoes.has(chave)) {
      const m = lerMes(mes) as MesCivil;
      fracoes.set(chave, (await regimeDaEmpresaNoMes(db, companyId, m)).sales_deduction_pct);
    }
    return fracoes.get(chave) ?? null;
  };
  const deducaoDe = (liquidoCent: number, pct: number | null) =>
    pct === null ? null : Math.round(Number(((liquidoCent * pct) / 100).toPrecision(12)));

  const linhas: LinhaApurada[] = [];
  for (const v of vendas) {
    const companyId = empresaDaLoja.get(v.establishment_id) as string;
    const mes = diaDoInstante(v.sold_at).slice(0, 7);
    const pct = await fracaoDe(companyId, mes);
    const valores = v.items.map((i) => centavos(decToNum(i.total) ?? 0));
    const variavel = v.items.map(() => 0);

    // Cada despesa do "Vendeu, Pagou" segue o `rule_snapshot` (produto e apresentação), como nos produtos do mês.
    for (const d of despesasPorVenda.get(v.id) ?? []) {
      const snap = (d.rule_snapshot ?? {}) as { emporio_product_id?: string | null; presentation_id?: string | null };
      let alvo = v.items.map((_, idx) => idx).filter((idx) => {
        const i = v.items[idx];
        return (
          (!snap.emporio_product_id || i.emporio_product_id === snap.emporio_product_id) &&
          (!snap.presentation_id || i.presentation_id === snap.presentation_id)
        );
      });
      if (alvo.length === 0) alvo = v.items.map((_, idx) => idx);
      const partes = ratear(centavos(decToNum(d.amount) ?? 0), alvo.map((idx) => valores[idx]));
      alvo.forEach((idx, k) => (variavel[idx] += partes[k]));
    }
    const daVenda = vendaTodaPorVenda.get(v.id) ?? 0;
    if (daVenda > 0) ratear(daVenda, valores).forEach((parte, idx) => (variavel[idx] += parte));
    // Por produto, na primeira linha dele: toda leitura daqui agrupa ou filtra o produto inteiro da venda.
    const comissao = comissaoPorVenda.get(v.id);
    v.items.forEach((i, idx) => {
      variavel[idx] += comissao?.get(i.emporio_product_id) ?? 0;
      comissao?.delete(i.emporio_product_id);
    });

    v.items.forEach((i, idx) => {
      const totalCent = valores[idx];
      const sugerido = decToNum(i.suggested_price);
      const brutoCent = sugerido === null ? totalCent : Math.round((decToNum(i.quantity) ?? 0) * sugerido * 100);
      const p = doProduto.get(i.emporio_product_id);
      linhas.push({
        emporio_product_id: i.emporio_product_id,
        category_id: p?.category_id ?? "",
        brand: p?.brand ?? null,
        customer_id: v.customer_id,
        seller_user_id: v.seller_user_id,
        seller_id: v.seller_id,
        establishment_id: v.establishment_id,
        company_id: companyId,
        mes,
        qty: decToNum(i.base_qty) ?? 0,
        brutoCent,
        descontoCent: brutoCent - totalCent,
        devolvidoCent: 0,
        deducaoCent: deducaoDe(totalCent, pct),
        cmvCent: custoCent(i.unit_cost, i.base_qty),
        variavelCent: variavel[idx],
        custo_estimado: i.cost_estimated || i.cost_provisional,
        custo_ausente: i.unit_cost === null,
        sale_id: v.id,
        troca: v.exchange_return_id !== null,
      });
    });
  }

  const nDeVendas = linhas.length;

  // A devolução do período é uma linha negativa no item ORIGINAL; da despesa da venda só a comissão e o crédito voltam.
  for (const d of devolucoes) {
    const companyId = empresaDaLoja.get(d.sale.establishment_id) as string;
    const mes = diaDoInstante(d.returned_at).slice(0, 7);
    const pct = await fracaoDe(companyId, mes);
    for (const i of d.items) {
      const devolvidoCent = valorDevolvidoDoItemCent(i);
      const chave = `${d.sale_id}|${i.sale_item.emporio_product_id}`;
      const comissaoCent = comissaoDevolvida.get(chave) ?? 0;
      comissaoDevolvida.delete(chave);
      const p = doProduto.get(i.sale_item.emporio_product_id);
      linhas.push({
        emporio_product_id: i.sale_item.emporio_product_id,
        category_id: p?.category_id ?? "",
        brand: p?.brand ?? null,
        customer_id: d.sale.customer_id,
        seller_user_id: d.sale.seller_user_id,
        seller_id: d.sale.seller_id,
        establishment_id: d.sale.establishment_id,
        company_id: companyId,
        mes,
        qty: -(decToNum(i.base_qty) ?? 0),
        brutoCent: 0,
        descontoCent: 0,
        devolvidoCent,
        deducaoCent: deducaoDe(-devolvidoCent, pct),
        cmvCent: -custoCent(i.sale_item.unit_cost, i.base_qty),
        variavelCent: 0 - comissaoCent,
        custo_estimado: i.sale_item.cost_estimated || i.sale_item.cost_provisional,
        custo_ausente: i.sale_item.unit_cost === null,
        sale_id: d.sale_id,
        troca: false,
      });
    }
  }

  return ok({ periodo, lojas, linhas, gaps: await lacunasDosItens(db, periodo, lojaIds, [...new Set(estabelecimentos.map((e) => e.company_id))], linhas, linhas.slice(0, nDeVendas)) });
}

async function lacunasDosItens(
  db: TenantPrismaClient,
  periodo: { from: string; to: string },
  lojaIds: string[],
  empresas: string[],
  linhas: LinhaApurada[],
  vendidas: LinhaApurada[],
): Promise<DreGap[]> {
  const gaps: DreGap[] = [];
  const semDeducao = linhas.filter((l) => l.deducaoCent === null).length;
  if (semDeducao > 0) {
    gaps.push({
      key: "deducao_nao_informada",
      message: `Dedução sobre a venda não informada para ${contagem(semDeducao, "linha", "linhas")}: a receita líquida sai sem dedução.`,
      count: semDeducao,
    });
  }
  const estimados = vendidas.filter((l) => l.custo_estimado).length;
  if (estimados > 0) {
    gaps.push({ key: "custo_estimado", message: `${contagem(estimados, "item vendido", "itens vendidos")} com custo estimado ou provisório.`, count: estimados });
  }
  const ausentes = vendidas.filter((l) => l.custo_ausente).length;
  if (ausentes > 0) {
    gaps.push({ key: "custo_ausente", message: `${contagem(ausentes, "item vendido", "itens vendidos")} sem custo: o CMV deles entra como zero.`, count: ausentes });
  }

  // Lançamentos variáveis que não são de uma venda: ficam fora do item, e o valor aparece aqui.
  const de = new Date(`${periodo.from}T00:00:00.000Z`);
  const ateExclusivo = new Date(new Date(`${periodo.to}T00:00:00.000Z`).getTime() + DIA_MS);
  const soltos = await db.financialEntry.findMany({
    where: {
      related_module: "emporio",
      status: { not: "cancelled" },
      establishment_id: { in: lojaIds },
      due_date: { gte: de, lt: ateExclusivo },
      NOT: FORA_DE_LANCAMENTO_DA_VENDA,
    },
    select: SELECAO_LANCAMENTO,
  });
  if (soltos.length > 0) {
    const c = await carregarClassificador(db);
    let n = 0;
    let totalCent = 0;
    for (const e of soltos) {
      const l = lancamentoDaDre(e as LinhaDeLancamentoBruta, (e.due_date as Date).toISOString().slice(0, 10), c);
      if (l && linhaDoLancamento(l) === "despesas_variaveis") {
        n += 1;
        totalCent += l.cent;
      }
    }
    if (n > 0) {
      gaps.push({
        key: "variaveis_nao_rateadas",
        message: `${contagem(n, "despesa variável", "despesas variáveis")} do período não ligada(s) a uma venda: fica(m) fora do item.`,
        count: n,
        total: totalCent / 100,
      });
    }
  }

  // Mês com o resultado fechado: o item é calculado agora, o fechamento congela só o quadro e a DRE.
  const meses: string[] = [];
  const primeiro = lerMes(periodo.from.slice(0, 7)) as MesCivil;
  const ultimo = lerMes(periodo.to.slice(0, 7)) as MesCivil;
  for (let m = primeiro; compararMeses(m, ultimo) <= 0; m = somarMeses(m, 1)) meses.push(textoDoMes(m));
  const fechados = await db.emporioPeriodClose.count({
    where: { company_id: { in: empresas }, month: { in: meses }, kind: "economico", reopened_at: null },
  });
  if (fechados > 0) {
    gaps.push({ key: "mes_fechado", message: "Itens calculados agora; o mês fechado congela só o quadro e a DRE.", count: fechados });
  }
  return gaps;
}

// ---------------------------------------------------------------------------------------------------------------------
// Resultado por item
// ---------------------------------------------------------------------------------------------------------------------

export type ReposicaoView = {
  unit_cost: number;
  date: string;
  purchase_id: string;
  supplier_name: string | null;
  establishment_name: string;
  source: "ultima_compra";
};

export type ItemDoResultadoView = GrupoDeItens & {
  id: string;
  name: string;
  base_unit?: string;
  replacement?: ReposicaoView | null;
  unit_cost_frozen?: number | null;
};

export type ResultadoPorItemInput = RelatorioDeVendasInput & {
  group_by?: "produto" | "categoria";
  emporio_product_id?: string;
  category_id?: string;
  brand?: string;
  product_search?: string;
  supplier_id?: string;
  customer_id?: string;
  /** O vendedor do cadastro (Onda C). */
  seller_id?: string;
  /** O usuário do vendedor: apelido antigo, só para quem já o consome; prefira `seller_id`. */
  seller_user_id?: string;
};

export type ResultadoPorItemView = {
  periodo: { from: string; to: string };
  group_by: "produto" | "categoria";
  itens: ItemDoResultadoView[];
  total: GrupoDeItens;
  sem_deducoes: boolean;
  gaps: DreGap[];
  opcoes: {
    categorias: { id: string; name: string }[];
    marcas: string[];
    fornecedores: { id: string; name: string }[];
    vendedores: { id: string; name: string }[];
    clientes: { id: string; name: string }[];
  };
};

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const porNome = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "pt-BR");

export async function lerResultadoPorItemAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: ResultadoPorItemInput,
): Promise<ActionResult<ResultadoPorItemView>> {
  const grupoPor = input?.group_by === undefined ? "produto" : input.group_by;
  if (grupoPor !== "produto" && grupoPor !== "categoria") {
    return fail("VALIDATION_ERROR", "Agrupe por produto ou por categoria.", 422, "group_by");
  }
  const busca = texto(input?.product_search);
  if (busca.length > 80) {
    return fail("VALIDATION_ERROR", "A busca por produto aceita até 80 caracteres.", 422, "product_search");
  }
  const apuracao = await apurarLinhasDoPeriodo(db, ator, input);
  if (!apuracao.ok) return apuracao;
  const { periodo, lojas, linhas: todas, gaps } = apuracao.data;
  const lojaIds = lojas.map((l) => l.id);

  // O filtro de nome vale depois do rateio da despesa (feito sobre todos os itens da venda), como os demais.
  let produtosDaBusca: Set<string> | null = null;
  if (busca) {
    const achados = await db.emporioProduct.findMany({
      where: { product: { name: { contains: busca, mode: "insensitive" } } },
      select: { id: true },
    });
    produtosDaBusca = new Set(achados.map((p) => p.id));
  }

  const fornecedorId = texto(input.supplier_id);
  let produtosDoFornecedor: Set<string> | null = null;
  if (fornecedorId) {
    if (!(await db.emporioSupplier.findFirst({ where: { id: fornecedorId }, select: { id: true } }))) {
      return fail("NOT_FOUND", "Fornecedor não encontrado.", 404, "supplier_id");
    }
    const compras = await db.emporioPurchaseItem.findMany({
      where: { purchase: { supplier_id: fornecedorId, canceled_at: null } },
      select: { emporio_product_id: true },
    });
    produtosDoFornecedor = new Set(compras.map((c) => c.emporio_product_id));
  }

  const produtoId = texto(input.emporio_product_id);
  const categoriaId = texto(input.category_id);
  const marca = texto(input.brand).toLowerCase();
  const clienteId = texto(input.customer_id);
  const vendedorId = texto(input.seller_id);
  const vendedorUserId = texto(input.seller_user_id);
  const linhas = todas.filter(
    (l) =>
      (!produtoId || l.emporio_product_id === produtoId) &&
      (!categoriaId || l.category_id === categoriaId) &&
      (!marca || (l.brand ?? "").trim().toLowerCase() === marca) &&
      (!produtosDoFornecedor || produtosDoFornecedor.has(l.emporio_product_id)) &&
      (!produtosDaBusca || produtosDaBusca.has(l.emporio_product_id)) &&
      (!clienteId || l.customer_id === clienteId) &&
      (!vendedorId || l.seller_id === vendedorId) &&
      (!vendedorUserId || l.seller_user_id === vendedorUserId),
  );

  // As opções dos selects: o que existe no escopo, antes dos filtros de produto, cliente e vendedor.
  const idsDeProdutos = [...new Set(todas.map((l) => l.emporio_product_id))];
  const idsDeCategorias = [...new Set(todas.map((l) => l.category_id).filter(Boolean))];
  const idsDeClientes = [...new Set(todas.map((l) => l.customer_id).filter((x): x is string => !!x))];
  const idsDeVendedores = [...new Set(todas.map((l) => l.seller_id).filter((x): x is string => !!x))];
  const categorias = idsDeCategorias.length ? await db.productCategory.findMany({ where: { id: { in: idsDeCategorias } }, select: { id: true, name: true } }) : [];
  const clientes = idsDeClientes.length ? await db.emporioCustomer.findMany({ where: { id: { in: idsDeClientes } }, select: { id: true, name: true } }) : [];
  const vendedores = idsDeVendedores.length ? await db.emporioSeller.findMany({ where: { id: { in: idsDeVendedores } }, select: { id: true, name: true } }) : [];
  const comprasDosProdutos = idsDeProdutos.length
    ? await db.emporioPurchaseItem.findMany({
        where: { emporio_product_id: { in: idsDeProdutos }, purchase: { canceled_at: null, supplier_id: { not: null } } },
        select: { purchase: { select: { supplier: { select: { id: true, name: true } } } } },
      })
    : [];
  const fornecedores = new Map<string, string>();
  for (const c of comprasDosProdutos) if (c.purchase.supplier) fornecedores.set(c.purchase.supplier.id, c.purchase.supplier.name);
  const marcas = new Map<string, string>();
  for (const l of todas) if (l.brand && l.brand.trim()) marcas.set(l.brand.trim().toLowerCase(), l.brand.trim());

  const { grupos, total, sem_deducoes } = somarLinhas(linhas, grupoPor);

  // Nomes (e a reposição, só por produto).
  const nomes = new Map<string, { name: string; base_unit?: string }>();
  if (grupoPor === "produto") {
    const ps = grupos.length
      ? await db.emporioProduct.findMany({ where: { id: { in: grupos.map((g) => g.key) } }, select: { id: true, base_unit: true, product: { select: { name: true } } } })
      : [];
    for (const p of ps) nomes.set(p.id, { name: p.product.name, base_unit: p.base_unit });
  } else {
    for (const c of categorias) nomes.set(c.id, { name: c.name });
  }

  const reposicao = new Map<string, ReposicaoView>();
  if (grupoPor === "produto" && grupos.length > 0 && lojaIds.length > 0) {
    const compras = await db.emporioPurchaseItem.findMany({
      where: { emporio_product_id: { in: grupos.map((g) => g.key) }, purchase: { canceled_at: null, establishment_id: { in: lojaIds } } },
      select: {
        emporio_product_id: true,
        unit_cost: true,
        purchase: { select: { id: true, purchased_at: true, supplier: { select: { name: true } }, establishment: { select: { name: true } } } },
      },
    });
    const melhor = new Map<string, (typeof compras)[number]>();
    for (const c of compras) {
      const atual = melhor.get(c.emporio_product_id);
      const t = c.purchase.purchased_at.getTime();
      const ta = atual?.purchase.purchased_at.getTime() ?? -Infinity;
      if (!atual || t > ta || (t === ta && c.purchase.id > atual.purchase.id)) melhor.set(c.emporio_product_id, c);
    }
    for (const [id, c] of melhor) {
      reposicao.set(id, {
        unit_cost: decToNum(c.unit_cost) ?? 0,
        date: diaDoInstante(c.purchase.purchased_at),
        purchase_id: c.purchase.id,
        supplier_name: c.purchase.supplier?.name ?? null,
        establishment_name: c.purchase.establishment.name,
        source: "ultima_compra",
      });
    }
  }

  const itens: ItemDoResultadoView[] = grupos
    .map((g) => ({
      ...g,
      id: g.key,
      name: nomes.get(g.key)?.name ?? "",
      ...(grupoPor === "produto"
        ? {
            base_unit: nomes.get(g.key)?.base_unit,
            replacement: reposicao.get(g.key) ?? null,
            unit_cost_frozen: g.quantity > 0 && !g.custo_ausente ? Math.round((g.cmv / g.quantity) * 10000) / 10000 : null,
          }
        : {}),
    }))
    .sort((a, b) => b.vendido - a.vendido || a.name.localeCompare(b.name, "pt-BR"));

  return ok({
    periodo,
    group_by: grupoPor,
    itens,
    total,
    sem_deducoes,
    gaps,
    opcoes: {
      categorias: [...categorias].sort(porNome),
      marcas: [...marcas.values()].sort((a, b) => a.localeCompare(b, "pt-BR")),
      fornecedores: [...fornecedores.entries()].map(([id, name]) => ({ id, name })).sort(porNome),
      vendedores: [...vendedores].sort(porNome),
      clientes: [...clientes].sort(porNome),
    },
  });
}
