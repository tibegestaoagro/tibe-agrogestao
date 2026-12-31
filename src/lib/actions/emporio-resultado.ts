import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigirUma } from "@/lib/emporio/papel";
import { CATEGORIA_ANTECIPACAO, CATEGORIA_TAXAS_CARTAO } from "@/lib/emporio/cartao";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import {
  diaDoInstante,
  diasNoMes,
  inicioDoMesInstante,
  lerMes,
  mesAtualEmBrasilia,
  primeiroDia,
  somarMeses,
  textoDoMes,
  compararMeses,
  type MesCivil,
} from "@/lib/emporio/mes";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { garantirOcorrenciasDoMes } from "@/lib/actions/emporio-despesas";
import { faturamentoLiquidoCent } from "@/lib/emporio/faturamento";
import { somarResultados } from "@/lib/emporio/estatisticas";
import { creditoDaDevolucaoCent, parteDoCreditoPorItemCent, rateioPorItemCent } from "@/lib/emporio/rateio-impresso";

export { faturamentoLiquidoDoMes } from "@/lib/emporio/faturamento";

/**
 * Meu Empório, F4a e F4b: o Resultado da Loja (Módulo 39, Q26, Q101), a visão
 * somada (Q103), os produtos do mês (Q104) e as vendas com margem negativa
 * (Q105).
 *
 * Calculado na LEITURA, por competência no mês (datas em Brasília): nada do
 * resultado, do custo ou do ponto de equilíbrio é gravado (invariante 2). O
 * que está gravado são os fatos: a venda e o custo do item, o "Vendeu, Pagou"
 * da venda, a perda, a conta fixa. Só OWNER e ADMIN; quem tem vínculo vê as
 * lojas dele, menos a visão somada (regra 10).
 */

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const reais = (cent: number) => Math.round(cent) / 100;
const pct2 = (n: number) => Math.round(n * 100) / 100;
const DIA_MS = 86_400_000;

/** `establishment_id` da visão somada (Q103). */
export const TODAS_AS_LOJAS = "all";

/** `company_id` (C126) só vale com `establishment_id = "all"`: o quadro soma só as lojas daquela empresa. */
export type ResultadoInput = { establishment_id: string; month: string; company_id?: string };

export type PontoDeEquilibrioView = {
  status: "ok" | "sem_dados" | "nao_se_paga";
  /** Vendas do mês necessárias para cobrir as fixas; nulo fora do `ok`. */
  amount: number | null;
  /** Ponto menos as vendas do mês, nunca negativo; nulo fora do `ok`. */
  missing: number | null;
  /** A margem % usada na conta e de onde ela veio. */
  margin_pct_used: number | null;
  basis: "mes" | "ultimos_30_dias" | null;
  message: string;
};

export type LojaDoResultadoView = {
  establishment_id: string;
  name: string;
  sales: number;
  margin: number;
  margin_pct: number | null;
  losses: number;
  fixed_expenses: number;
  /** Frete de entrega (repasse): já dentro de `result`. */
  freight: { received: number; paid: number; difference: number };
  /** Onda C: comissões do mês, já dentro de `margin` e `result`. */
  commissions: { sellers: number; franchisees: number };
  /** Crédito de franqueado: só o extrato (`paid` é o pago no mês); o custo é `commissions.franchisees`. */
  franchisee_credit: { received: number; returned: number; paid: number };
  /** Despesa financeira "Antecipação de recebíveis" do mês: fora da margem, já dentro de `result`. */
  anticipation_costs: number;
  boleto_interest: number;
  boleto_discount: number;
  discount_given: number;
  discount_obtained: number;
  charges_received: number;
  charges_paid: number;
  result: number;
  card_cost: CustoDoCartaoView;
  /** Q684: loja arquivada que entrou no quadro porque a apuração dela no período não é zero. */
  archived: boolean;
};

/** Q272: o custo efetivo do cartão no mês, `pct` = (taxa + antecipação) / vendas no cartão, nulo sem venda no cartão. */
export type CustoDoCartaoView = {
  card_sales: number;
  mdr: number;
  anticipation: number;
  /** Frente B: a soma dos ajustes da conferência do cartão no mês (positivo: caiu menos que o previsto, custo a mais). */
  adjustments: number;
  pct: number | null;
};

function custoDoCartao(cartaoCent: number, mdrCent: number, antecipacaoCent: number, ajusteCent: number): CustoDoCartaoView {
  return {
    card_sales: reais(cartaoCent),
    mdr: reais(mdrCent),
    anticipation: reais(antecipacaoCent),
    adjustments: reais(ajusteCent),
    pct: cartaoCent > 0 ? pct2(((mdrCent + antecipacaoCent + ajusteCent) / cartaoCent) * 100) : null,
  };
}

export type ResultadoDaLojaView = {
  /** C117: as lojas do quadro cujo número vem do retrato do fechamento econômico (vazio quando nada está congelado). */
  frozen: { establishment_id: string; close_id: string; closed_at: string; closed_by: string | null }[];
  establishment_id: string;
  establishment_name: string;
  month: string;
  sales: number;
  sales_count: number;
  returns_amount: number;
  cost: number;
  /** "Vendeu, Pagou" do mês: as regras mais as taxas de cartão. */
  variable_expenses: number;
  /** Onda C (Q490): comissão do vendedor e crédito do franqueado do mês, já dentro de `variable_expenses`, `margin` e `result`. O do franqueado soma só as vendas com `franchisee_credit_charged = false` (Q504). */
  commissions: { sellers: number; franchisees: number };
  variable_expenses_by_rule: { name: string; amount: number }[];
  card_fees: number;
  margin: number;
  margin_pct: number | null;
  /** Perdas e quebras: linha própria, fora do custo. */
  losses: number;
  /** Q684: `handover_differences` é a diferença de sangria e malote confirmados no mês (positivo é perda). */
  losses_detail: { stock_losses: number; transfer_differences: number; cash_count_differences: number; handover_differences: number };
  fixed_expenses: number;
  fixed_expenses_items: { name: string; establishment_id: string; amount: number; due_date: string; status: string }[];
  /** Frete cobrado do cliente (repasse): fora da margem, a diferença entra no resultado. */
  freight: { received: number; paid: number; difference: number };
  /**
   * Q504: crédito de franqueado das vendas do mês da regra do crédito cobrado (`franchisee_credit_charged = true`),
   * o devolvido dessas vendas e o pago aos franqueados no mês (pagamentos não cancelados da loja). É só repasse,
   * informativo: fora da margem, do `result` e da DRE. As vendas da Q490 (coluna em `false`) não entram aqui: o
   * crédito delas é despesa de comissão, em `commissions.franchisees`.
   */
  franchisee_credit: { received: number; returned: number; paid: number };
  /** Antecipação de recebíveis (despesa financeira): subtraída de `result`, fora da margem e de `variable_expenses`. */
  anticipation_costs: number;
  /** Q373: juros recebidos nos boletos pagos a mais no mês (pelo `paid_on`): somados a `result`. */
  boleto_interest: number;
  /** Q373: desconto concedido nos boletos pagos a menos no mês: subtraído de `result`. */
  boleto_discount: number;
  /** Entrega 2b (C13), pela data da baixa e já líquidos de estorno: o desconto dado na baixa de fiado (despesa financeira). */
  discount_given: number;
  /** O desconto obtido ao pagar uma conta (receita financeira). */
  discount_obtained: number;
  /** Juros, multa e acréscimos recebidos nas baixas de fiado (receita financeira). */
  charges_received: number;
  /** Juros, multa e acréscimos pagos nas baixas de contas a pagar (despesa financeira). */
  charges_paid: number;
  result: number;
  card_cost: CustoDoCartaoView;
  break_even: PontoDeEquilibrioView;
  tracking: {
    days: { date: string; sales: number; cumulative: number | null }[];
    days_in_month: number;
    days_elapsed: number;
    /** Projeção linear até o fim do mês; nulo quando o mês ainda não começou. */
    projected_sales: number | null;
  };
  estimated: boolean;
  estimated_reasons: string[];
  /** Só na visão somada (`all`): uma linha por loja, com as arquivadas que têm apuração no período (Q684). */
  stores?: LojaDoResultadoView[];
};

type Janela = { de: Date; ate: Date };

/** Vendas, custo e "Vendeu, Pagou" de uma janela: a conta da margem, usada no mês e nos últimos 30 dias. */
async function margemDaJanela(db: TenantPrismaClient, lojaId: string, j: Janela) {
  const vendas = await db.emporioSale.findMany({
    where: { establishment_id: lojaId, status: "concluida", sold_at: { gte: j.de, lt: j.ate } },
    select: {
      id: true,
      sold_at: true,
      net_amount: true,
      freight_amount: true,
      franchisee_credit: true,
      franchisee_credit_charged: true,
      seller_commission: true,
      items: { select: { unit_cost: true, base_qty: true, cost_estimated: true, cost_provisional: true } },
    },
  });
  const devolucoes = await db.emporioSaleReturn.findMany({
    where: { returned_at: { gte: j.de, lt: j.ate }, sale: { establishment_id: lojaId } },
    select: {
      amount: true,
      franchisee_credit: true,
      // A devolução herda a regra do crédito da venda dela (Q504).
      sale: { select: { franchisee_credit_charged: true } },
      seller_commission: true,
      returned_at: true,
      items: { select: { base_qty: true, sale_item: { select: { unit_cost: true } } } },
    },
  });
  const ids = vendas.map((v) => v.id);
  const despesas =
    ids.length === 0
      ? []
      : await db.saleVariableExpense.findMany({
          where: { sale_id: { in: ids }, canceled_at: null },
          select: { amount: true, cost_provisional: true, rule: { select: { name: true } } },
        });
  const taxas =
    ids.length === 0
      ? []
      : await db.financialEntry.findMany({
          where: {
            related_module: "emporio",
            entry_type: "expense",
            category: CATEGORIA_TAXAS_CARTAO,
            status: { not: "cancelled" },
            related_id: { in: ids },
          },
          select: { amount: true },
        });

  const fretes =
    ids.length === 0
      ? []
      : await db.financialEntry.findMany({
          where: {
            related_module: "emporio",
            entry_type: "expense",
            category: CATEGORIA_FRETE,
            status: { not: "cancelled" },
            related_id: { in: ids },
          },
          select: { amount: true },
        });
  const freteRecebidoCent = vendas.reduce((s, v) => s + centavos(decToNum(v.freight_amount) ?? 0), 0);
  const fretePagoCent = fretes.reduce((s, f) => s + centavos(decToNum(f.amount) ?? 0), 0);
  // Q504: nas vendas da regra do crédito cobrado (`franchisee_credit_charged = true`) o crédito é repasse: o cliente o
  // paga e a loja o repassa, então fica fora do Resultado e da DRE e só aparece aqui, como informação. O pago no
  // período também é só informação: quita o extrato.
  // Q379: o crédito devolvido com as devoluções do período é uma linha própria (`returned`, positivo), pela data
  // da devolução (como o faturamento); nunca um "recebido" negativo. O líquido é recebido - devolvido - pago.
  // Q490: as vendas com a coluna em `false` (as feitas enquanto o crédito era custo da loja) são a exceção: o crédito
  // delas é despesa de comissão na data da venda (`comissaoFranqueadoCent`, que subtrai de `margemCent`).
  const creditoRecebidoCent = vendas
    .filter((v) => v.franchisee_credit_charged)
    .reduce((s, v) => s + centavos(decToNum(v.franchisee_credit) ?? 0), 0);
  const creditoDevolvidoCent = devolucoes
    .filter((d) => d.sale.franchisee_credit_charged)
    .reduce((s, d) => s + centavos(decToNum(d.franchisee_credit) ?? 0), 0);
  const pagamentosDeCredito = await db.emporioFranchiseePayment.findMany({
    where: { establishment_id: lojaId, canceled_at: null, paid_at: { gte: j.de, lt: j.ate } },
    select: { amount: true },
  });
  const creditoPagoCent = pagamentosDeCredito.reduce((s, p) => s + centavos(decToNum(p.amount) ?? 0), 0);

  const devolvidoCent = devolucoes.reduce((s, d) => s + centavos(decToNum(d.amount) ?? 0), 0);
  const vendasCent = faturamentoLiquidoCent(vendas, devolucoes);
  let custoCent = 0;
  let itensEstimados = 0;
  for (const v of vendas) {
    for (const i of v.items) {
      custoCent += Math.round((decToNum(i.unit_cost) ?? 0) * (decToNum(i.base_qty) ?? 0) * 100);
      if (i.cost_estimated || i.cost_provisional) itensEstimados++;
    }
  }
  for (const d of devolucoes) {
    for (const i of d.items) {
      custoCent -= Math.round((decToNum(i.sale_item.unit_cost) ?? 0) * (decToNum(i.base_qty) ?? 0) * 100);
    }
  }

  const regras = new Map<string, number>();
  let regrasCent = 0;
  let embalagensProvisorias = 0;
  for (const d of despesas) {
    const c = centavos(decToNum(d.amount) ?? 0);
    regrasCent += c;
    regras.set(d.rule.name, (regras.get(d.rule.name) ?? 0) + c);
    if (d.cost_provisional) embalagensProvisorias++;
  }
  const taxasCent = taxas.reduce((s, t) => s + centavos(decToNum(t.amount) ?? 0), 0);
  const vendeuPagouCent = regrasCent + taxasCent;

  // Onda C (Q490): a comissão do vendedor é despesa na data da venda; a devolução tira a parte devolvida, na data da
  // devolução. O pagamento depois só quita o extrato. O crédito do franqueado só é despesa nas vendas da Q490 (acima).
  const comissaoVendedorCent =
    vendas.reduce((s, v) => s + centavos(decToNum(v.seller_commission) ?? 0), 0) -
    devolucoes.reduce((s, d) => s + centavos(decToNum(d.seller_commission) ?? 0), 0);
  const comissaoFranqueadoCent =
    vendas.filter((v) => !v.franchisee_credit_charged).reduce((s, v) => s + centavos(decToNum(v.franchisee_credit) ?? 0), 0) -
    devolucoes.filter((d) => !d.sale.franchisee_credit_charged).reduce((s, d) => s + centavos(decToNum(d.franchisee_credit) ?? 0), 0);

  return {
    vendas,
    devolucoes,
    vendasCent,
    devolvidoCent,
    custoCent,
    regras,
    taxasCent,
    vendeuPagouCent,
    comissaoVendedorCent,
    comissaoFranqueadoCent,
    margemCent: vendasCent - custoCent - vendeuPagouCent - comissaoVendedorCent - comissaoFranqueadoCent,
    freteRecebidoCent,
    fretePagoCent,
    creditoRecebidoCent,
    creditoDevolvidoCent,
    creditoPagoCent,
    itensEstimados,
    embalagensProvisorias,
  };
}

/**
 * C114: tudo o que o resultado de UMA loja precisa no mês, em centavos, só com números, textos e listas (sem `Date`,
 * `Decimal` nem `Map`). É o que o fechamento econômico congela, e o que o quadro lê, vivo ou congelado: a conta do
 * quadro é a mesma função nos dois casos (`montarQuadro`).
 */
export type ApuracaoDaLoja = {
  vendasCent: number;
  devolvidoCent: number;
  custoCent: number;
  taxasCent: number;
  vendeuPagouCent: number;
  /** Onda C: comissão do vendedor do mês (vendas menos devoluções). Opcional: retrato antigo vale 0. `margemCent` já a subtrai. */
  comissaoVendedorCent?: number;
  /** Onda C: crédito do franqueado do mês nas vendas da Q490, como despesa de comissão. Opcional: retrato antigo vale 0. */
  comissaoFranqueadoCent?: number;
  margemCent: number;
  freteRecebidoCent: number;
  fretePagoCent: number;
  creditoRecebidoCent: number;
  creditoDevolvidoCent: number;
  creditoPagoCent: number;
  itensEstimados: number;
  embalagensProvisorias: number;
  /** As regras do "Vendeu, Pagou" do mês, na ordem em que aparecem. */
  regras: { name: string; cent: number }[];
  n_vendas: number;
  /** Dia `AAAA-MM-DD` em Brasília: vendas menos devoluções, em centavos. */
  por_dia: Record<string, number>;
  cartaoCent: number;
  boletoJurosCent: number;
  boletoDescontoCent: number;
  descontoDadoCent: number;
  descontoRecebidoCent: number;
  encargosRecebidosCent: number;
  encargosPagosCent: number;
  antecipacaoCent: number;
  ajusteCartaoCent: number;
  perdasEstoqueCent: number;
  diferencaTransfCent: number;
  conferenciaCent: number;
  perdasCent: number;
  /** Q684: diferença de sangria e malote (positivo é perda), fora de `perdasCent`. Opcional: retrato antigo vale 0. */
  diferencaEntregaCent?: number;
  perdaSemCusto: number;
  fixas: { name: string; establishment_id: string; amount: number; due_date: string; status: string }[];
  fixasCent: number;
  fixasNaoPagas: number;
  /**
   * A janela de 30 dias que termina no fim do mês (ou hoje, se o mês não acabou): preenchido só no retrato do
   * fechamento (`comUltimos30`). Na leitura viva é nulo e o quadro calcula quando faz falta.
   */
  ultimos30: { vendasCent: number; margemCent: number; n: number } | null;
};

/** A janela de 30 dias do ponto de equilíbrio: termina no fim do mês, ou agora se o mês ainda não acabou. */
function janelaDosUltimos30(mesJanela: Janela): Janela {
  const fim = new Date(Math.min(new Date().getTime(), mesJanela.ate.getTime()));
  return { de: new Date(fim.getTime() - 30 * DIA_MS), ate: new Date(fim.getTime() + 1) };
}

async function ultimos30Da(db: TenantPrismaClient, lojaId: string, mesJanela: Janela): Promise<NonNullable<ApuracaoDaLoja["ultimos30"]>> {
  const u = await margemDaJanela(db, lojaId, janelaDosUltimos30(mesJanela));
  return { vendasCent: u.vendasCent, margemCent: u.margemCent, n: u.vendas.length };
}

export async function apurarLoja(
  db: TenantPrismaClient,
  lojaId: string,
  mes: MesCivil,
  mesJanela: Janela,
  opcoes: { comUltimos30?: boolean } = {},
): Promise<ApuracaoDaLoja> {
  const m = await margemDaJanela(db, lojaId, mesJanela);

  // Perdas e quebras
  const perdas = await db.stockMovement.findMany({
    where: {
      establishment_id: lojaId,
      movement_type: "perda",
      canceled_at: null,
      occurred_at: { gte: mesJanela.de, lt: mesJanela.ate },
    },
    select: { quantity: true, unit_cost: true },
  });
  let perdaSemCusto = 0;
  const perdasEstoqueCent = perdas.reduce((s, p) => {
    const custo = decToNum(p.unit_cost);
    if (custo === null) perdaSemCusto++;
    return s + Math.round((custo ?? 0) * (decToNum(p.quantity) ?? 0) * 100);
  }, 0);

  // A diferença da transferência é perda só da origem: o destino não a recebe como venda nem como custo.
  const transferencias = await db.stockTransfer.findMany({
    where: {
      origin_establishment_id: lojaId,
      received_at: { gte: mesJanela.de, lt: mesJanela.ate },
      // Q131: "não foi enviada" devolve a diferença ao saldo da origem, então não é perda.
      OR: [{ resolution: null }, { resolution: "perda_no_caminho" }],
    },
    select: { items: { select: { sent_qty: true, received_qty: true, unit_cost: true } } },
  });
  let diferencaTransfCent = 0;
  for (const t of transferencias) {
    for (const i of t.items) {
      if (i.received_qty === null) continue;
      const falta = (decToNum(i.sent_qty) ?? 0) - (decToNum(i.received_qty) ?? 0);
      const custo = decToNum(i.unit_cost);
      if (custo === null && falta !== 0) perdaSemCusto++;
      diferencaTransfCent += Math.round(falta * (custo ?? 0) * 100);
    }
  }

  const conferencias = await db.cashCount.findMany({
    where: { establishment_id: lojaId, counted_at: { gte: mesJanela.de, lt: mesJanela.ate } },
    select: { difference: true },
  });
  // `difference` = contado menos esperado: negativo é falta, que soma nas perdas.
  // `0 -` e não o sinal de menos: sem conferência o resultado seria -0, que o JSON do retrato grava como 0.
  const conferenciaCent = 0 - conferencias.reduce((s, c) => s + centavos(decToNum(c.difference) ?? 0), 0);
  const perdasCent = perdasEstoqueCent + diferencaTransfCent + conferenciaCent;

  // Q684: a diferença de sangria e malote confirmados no mês; a conferência de caixa já está em `perdasCent`.
  const entregas = await db.cashHandover.findMany({
    where: { establishment_id: lojaId, confirmed_at: { gte: mesJanela.de, lt: mesJanela.ate }, difference: { not: null } },
    select: { difference: true },
  });
  const diferencaEntregaCent = 0 - entregas.reduce((s, e) => s + centavos(decToNum(e.difference) ?? 0), 0);

  // Fixas: pelo vencimento no mês (data de calendário, meia-noite UTC). A despesa
  // dividida entra pelas partes de cada loja, que somam o total.
  const fixas = await db.financialEntry.findMany({
    where: {
      related_module: "emporio",
      entry_type: "expense",
      establishment_id: lojaId,
      status: { not: "cancelled" },
      fixed_occurrence: { isNot: null },
      due_date: { gte: primeiroDia(mes), lt: primeiroDia(somarMeses(mes, 1)) },
    },
    select: {
      amount: true,
      status: true,
      due_date: true,
      establishment_id: true,
      fixed_occurrence: { select: { template: { select: { name: true } } } },
    },
    orderBy: { due_date: "asc" },
  });
  const fixasCent = fixas.reduce((s, f) => s + centavos(decToNum(f.amount) ?? 0), 0);

  // Antecipação de recebíveis (Q265): despesa paga na data da operação, fora da margem. A cancelada (desfeita) não conta.
  const antecipacoes = await db.financialEntry.findMany({
    where: {
      related_module: "emporio",
      entry_type: "expense",
      category: CATEGORIA_ANTECIPACAO,
      establishment_id: lojaId,
      status: { not: "cancelled" },
      due_date: { gte: primeiroDia(mes), lt: primeiroDia(somarMeses(mes, 1)) },
    },
    select: { amount: true },
  });
  const antecipacaoCent = antecipacoes.reduce((s, e) => s + centavos(decToNum(e.amount) ?? 0), 0);

  // Q272: o que passou no cartão nas vendas concluídas do mês (a mesma janela do Resultado), base do custo efetivo.
  const idsDasVendas = m.vendas.map((v) => v.id);
  const noCartao =
    idsDasVendas.length === 0
      ? []
      : await db.emporioSalePayment.findMany({
          where: { sale_id: { in: idsDasVendas }, kind: { in: ["debito", "credito_vista", "credito_parcelado"] } },
          select: { amount: true },
        });
  const cartaoCent = noCartao.reduce((s, p) => s + centavos(decToNum(p.amount) ?? 0), 0);

  // Frente B: o ajuste da conferência do cartão no mês. A data é a da PARCELA (o movimento nasce no `effective_on`),
  // não a do dia em que se conferiu: conferir em dezembro uma parcela de novembro mexe no Resultado de novembro.
  // A saída soma, a entrada abate;
  // o da venda cancelada fica de fora, porque a taxa dela também sai e a venda deixa a base do custo.
  const ajustes = await db.cashMovement.findMany({
    where: {
      origin: "ajuste_cartao",
      occurred_at: { gte: mesJanela.de, lt: mesJanela.ate },
      card_receivable: { establishment_id: lojaId, sale: { status: { not: "cancelada" } } },
    },
    select: { direction: true, amount: true },
  });
  const ajusteCartaoCent = ajustes.reduce(
    (s, a) => s + (a.direction === "saida" ? 1 : -1) * centavos(decToNum(a.amount) ?? 0),
    0,
  );

  // Q373: o boleto pago por mais ou menos que o original. Pelo `paid_on` (data de calendário) e pela loja da venda;
  // juros somam ao resultado, desconto subtrai. Sem `paid_amount` a diferença é zero.
  const boletosPagos = await db.emporioBoleto.findMany({
    where: {
      establishment_id: lojaId,
      status: "pago",
      paid_amount: { not: null },
      paid_on: { gte: primeiroDia(mes), lt: primeiroDia(somarMeses(mes, 1)) },
    },
    select: { amount: true, paid_amount: true },
  });
  let boletoJurosCent = 0;
  let boletoDescontoCent = 0;
  for (const b of boletosPagos) {
    const dif = centavos(decToNum(b.paid_amount) ?? 0) - centavos(decToNum(b.amount) ?? 0);
    if (dif > 0) boletoJurosCent += dif;
    else boletoDescontoCent += -dif;
  }

  // Entrega 2b (C13): juros, multa, acréscimos e desconto das baixas de título (fiado e contas a pagar). Pela data da
  // baixa (`paid_at`, no mês de Brasília) e pela loja do lançamento. O estorno carrega os mesmos valores com sinal
  // trocado, então estornar no mesmo mês zera e estornar em outro mês corrige o mês do estorno. Desconto dado e
  // encargo pago são despesa financeira; desconto recebido e encargo recebido são receita financeira.
  const baixasComEncargo = await db.financialPayment.findMany({
    where: {
      paid_at: { gte: mesJanela.de, lt: mesJanela.ate },
      OR: [
        { interest_amount: { not: null } },
        { fine_amount: { not: null } },
        { other_charges_amount: { not: null } },
        { discount_amount: { not: null } },
      ],
      entry: { related_module: "emporio", establishment_id: lojaId, status: { not: "cancelled" } },
    },
    select: {
      interest_amount: true,
      fine_amount: true,
      other_charges_amount: true,
      discount_amount: true,
      entry: { select: { entry_type: true } },
    },
  });
  let descontoDadoCent = 0;
  let descontoRecebidoCent = 0;
  let encargosRecebidosCent = 0;
  let encargosPagosCent = 0;
  for (const p of baixasComEncargo) {
    const desconto = centavos(decToNum(p.discount_amount) ?? 0);
    const encargos =
      centavos(decToNum(p.interest_amount) ?? 0) +
      centavos(decToNum(p.fine_amount) ?? 0) +
      centavos(decToNum(p.other_charges_amount) ?? 0);
    if (p.entry.entry_type === "income") {
      descontoDadoCent += desconto;
      encargosRecebidosCent += encargos;
    } else {
      descontoRecebidoCent += desconto;
      encargosPagosCent += encargos;
    }
  }

  // Vendas por dia (líquidas das devoluções), para o acompanhamento do mês.
  const porDia = new Map<string, number>();
  for (const v of m.vendas) {
    const d = diaDoInstante(v.sold_at);
    porDia.set(d, (porDia.get(d) ?? 0) + centavos(decToNum(v.net_amount) ?? 0));
  }
  for (const d of m.devolucoes) {
    const dia = diaDoInstante(d.returned_at);
    porDia.set(dia, (porDia.get(dia) ?? 0) - centavos(decToNum(d.amount) ?? 0));
  }

  return {
    vendasCent: m.vendasCent,
    devolvidoCent: m.devolvidoCent,
    custoCent: m.custoCent,
    taxasCent: m.taxasCent,
    vendeuPagouCent: m.vendeuPagouCent,
    comissaoVendedorCent: m.comissaoVendedorCent,
    comissaoFranqueadoCent: m.comissaoFranqueadoCent,
    margemCent: m.margemCent,
    freteRecebidoCent: m.freteRecebidoCent,
    fretePagoCent: m.fretePagoCent,
    creditoRecebidoCent: m.creditoRecebidoCent,
    creditoDevolvidoCent: m.creditoDevolvidoCent,
    creditoPagoCent: m.creditoPagoCent,
    itensEstimados: m.itensEstimados,
    embalagensProvisorias: m.embalagensProvisorias,
    regras: [...m.regras.entries()].map(([name, cent]) => ({ name, cent })),
    n_vendas: m.vendas.length,
    por_dia: Object.fromEntries(porDia),
    cartaoCent,
    boletoJurosCent,
    boletoDescontoCent,
    descontoDadoCent,
    descontoRecebidoCent,
    encargosRecebidosCent,
    encargosPagosCent,
    antecipacaoCent,
    ajusteCartaoCent,
    perdasEstoqueCent,
    diferencaTransfCent,
    conferenciaCent,
    perdasCent,
    diferencaEntregaCent,
    perdaSemCusto,
    fixas: fixas.map((f) => ({
      name: f.fixed_occurrence?.template.name ?? "",
      establishment_id: f.establishment_id as string,
      amount: decToNum(f.amount) ?? 0,
      due_date: (f.due_date as Date).toISOString().slice(0, 10),
      status: f.status,
    })),
    fixasCent,
    fixasNaoPagas: fixas.filter((f) => f.status !== "paid").length,
    ultimos30: opcoes.comUltimos30 ? await ultimos30Da(db, lojaId, mesJanela) : null,
  };
}

/** Q684: nenhum valor em centavos da apuração da loja no período é diferente de zero. */
export function semMovimento(apuracao: ApuracaoDaLoja): boolean {
  return Object.entries(apuracao).every(([campo, valor]) => !campo.endsWith("Cent") || !valor);
}

type LojaDaVisao = { id: string; name: string; archived_at: Date | null };

type Visao = {
  lojas: LojaDaVisao[];
  todas: boolean;
  mes: MesCivil;
  janela: Janela;
  /** Filtro Empresa (C126), só na visão somada. */
  empresaId?: string;
};

/** O que as três leituras do Resultado validam igual: papel, loja (ou "all") e mês. */
async function lerVisao(db: TenantPrismaClient, ator: Ator, input: ResultadoInput): Promise<ActionResult<Visao>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "ver o resultado da loja");
  if (neg) return neg;
  const lojaId = typeof input?.establishment_id === "string" ? input.establishment_id.trim() : "";
  if (!lojaId) return fail("VALIDATION_ERROR", "Escolha a loja.", 422, "establishment_id");
  const mes = lerMes(input?.month);
  if (!mes) return fail("VALIDATION_ERROR", "Informe o mês no formato AAAA-MM.", 422, "month");
  const empresaId = typeof input?.company_id === "string" ? input.company_id.trim() : "";
  if (empresaId && lojaId !== TODAS_AS_LOJAS) {
    return fail("VALIDATION_ERROR", "O filtro de empresa só vale na visão de todas as lojas.", 422, "company_id");
  }

  await garantirOcorrenciasDoMes(db, ator);
  const visiveis = await lojasDoAtor(db, ator);
  const janela: Janela = { de: inicioDoMesInstante(mes), ate: inicioDoMesInstante(somarMeses(mes, 1)) };

  if (lojaId === TODAS_AS_LOJAS) {
    if (visiveis) {
      return fail(
        "FORBIDDEN",
        "Só o dono e o gerente geral veem a visão de todas as lojas.",
        403,
        "establishment_id",
      );
    }
    // Empresa arquivada ainda filtra: o mês dela pode ter fechamento e lojas com movimento.
    if (empresaId && !(await db.emporioCompany.findFirst({ where: { id: empresaId }, select: { id: true } }))) {
      return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
    }
    // Q684: as arquivadas vêm junto; quem apura tira as que estão sem movimento.
    const lojas = await db.establishment.findMany({
      where: empresaId ? { company_id: empresaId } : {},
      select: { id: true, name: true, archived_at: true },
      orderBy: { name: "asc" },
    });
    return ok({ lojas, todas: true, mes, janela, ...(empresaId ? { empresaId } : {}) });
  }

  const loja = await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true, name: true, archived_at: true } });
  if (!loja || (visiveis && !visiveis.has(lojaId))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  return ok({ lojas: [loja], todas: false, mes, janela });
}

export async function resultadoDaLojaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: ResultadoInput,
): Promise<ActionResult<ResultadoDaLojaView>> {
  const visao = await lerVisao(db, ator, input);
  if (!visao.ok) return visao;
  const { lojas, todas, mes, janela, empresaId } = visao.data;

  const { apuradas, frozen } = await apurarAsLojas(db, lojas, mes, janela, todas);
  const quadro = await montarQuadro(apuradas, { todas, mes, janela, empresaId }, db);
  quadro.frozen = frozen;
  return ok(quadro);
}

/**
 * As apurações das lojas, do retrato quando o mês está fechado e vivas no resto. Com `tirarArquivadas` (Q684), a
 * arquivada sai se não tem movimento, ou se o mês da empresa dela foi fechado sem ela (o quadro fechado não muda).
 */
async function apurarAsLojas(
  db: TenantPrismaClient,
  lojas: LojaDaVisao[],
  mes: MesCivil,
  janela: Janela,
  tirarArquivadas: boolean,
): Promise<{ apuradas: ApuradaDaLoja[]; frozen: ResultadoDaLojaView["frozen"] }> {
  const foraDoRetrato = new Set<string>();
  const congeladas = await lerCongeladas(db, lojas, mes, foraDoRetrato);
  const apuradas: ApuradaDaLoja[] = [];
  const frozen: ResultadoDaLojaView["frozen"] = [];
  for (const l of lojas) {
    const podeSair = tirarArquivadas && !!l.archived_at;
    const c = congeladas.get(l.id);
    if (!c && podeSair && foraDoRetrato.has(l.id)) continue;
    const apuracao = c ? c.apuracao : await apurarLoja(db, l.id, mes, janela);
    if (podeSair && semMovimento(apuracao)) continue;
    apuradas.push({ loja: l, apuracao });
    if (c) frozen.push(c.frozen);
  }
  return { apuradas, frozen };
}

/**
 * C117: para cada loja pedida, a apuração do retrato do fechamento econômico vigente da empresa dela naquele mês, se o
 * retrato traz a loja. Uma consulta só para todas as empresas. Retrato sem `formato: 1` ou torto: a loja sai viva.
 * `foraDoRetrato` recebe as lojas de empresa com o mês fechado que um retrato válido não traz.
 */
async function lerCongeladas(
  db: TenantPrismaClient,
  lojas: { id: string }[],
  mes: MesCivil,
  foraDoRetrato: Set<string>,
): Promise<Map<string, { apuracao: ApuracaoDaLoja; frozen: ResultadoDaLojaView["frozen"][number] }>> {
  const saida = new Map<string, { apuracao: ApuracaoDaLoja; frozen: ResultadoDaLojaView["frozen"][number] }>();
  if (lojas.length === 0) return saida;
  const estabelecimentos = await db.establishment.findMany({
    where: { id: { in: lojas.map((l) => l.id) } },
    select: { id: true, company_id: true },
  });
  const empresas = [...new Set(estabelecimentos.map((e) => e.company_id).filter((c): c is string => !!c))];
  if (empresas.length === 0) return saida;
  const fechamentos = await db.emporioPeriodClose.findMany({
    where: { company_id: { in: empresas }, month: textoDoMes(mes), kind: "economico", reopened_at: null },
    orderBy: { closed_at: "desc" },
  });
  if (fechamentos.length === 0) return saida;
  const idsUsuarios = [...new Set(fechamentos.map((f) => f.closed_by_user_id).filter((u): u is string => !!u))];
  const nomes = new Map(
    idsUsuarios.length ? (await db.user.findMany({ where: { id: { in: idsUsuarios } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]) : [],
  );
  const porEmpresa = new Map<string, (typeof fechamentos)[number]>();
  for (const f of fechamentos) if (!porEmpresa.has(f.company_id)) porEmpresa.set(f.company_id, f);
  for (const e of estabelecimentos) {
    const f = e.company_id ? porEmpresa.get(e.company_id) : undefined;
    if (!f) continue;
    const snap = f.snapshot as { formato?: unknown; lojas?: unknown } | null;
    const valido = !!snap && typeof snap === "object" && snap.formato === 1 && Array.isArray(snap.lojas);
    const doRetrato = valido
      ? (snap.lojas as { establishment_id?: unknown; apuracao?: unknown }[]).find(
          (l) => l && l.establishment_id === e.id && l.apuracao && typeof l.apuracao === "object",
        )
      : undefined;
    if (!doRetrato) {
      if (valido) foraDoRetrato.add(e.id);
      continue;
    }
    saida.set(e.id, {
      apuracao: doRetrato.apuracao as ApuracaoDaLoja,
      frozen: {
        establishment_id: e.id,
        close_id: f.id,
        closed_at: f.closed_at.toISOString(),
        closed_by: f.closed_by_user_id ? (nomes.get(f.closed_by_user_id) ?? null) : null,
      },
    });
  }
  return saida;
}

export type ApuradaDaLoja = { loja: { id: string; name: string; archived_at?: Date | null }; apuracao: ApuracaoDaLoja };

/**
 * A conta do quadro do Resultado a partir das apurações das lojas, vivas ou congeladas (C114): a mesma função nos
 * dois casos, para o retrato lido logo depois de fechar ser igual à leitura viva. Só o que não é de loja (o
 * pagamento de crédito sem loja, na visão somada) e o recuo de 30 dias de quem não trouxe o seu vão ao banco.
 */
export async function montarQuadro(
  apuradas: ApuradaDaLoja[],
  ctx: { todas: boolean; mes: MesCivil; janela: Janela; empresaId?: string },
  db: TenantPrismaClient,
): Promise<ResultadoDaLojaView> {
  const { todas, mes, janela: mesJanela } = ctx;
  const lojas = apuradas.map((a) => a.loja);
  const lista = apuradas.map((a) => a.apuracao);
  const soma = (f: (a: ApuracaoDaLoja) => number) => lista.reduce((s, a) => s + f(a), 0);
  const m = {
    vendasCent: soma((a) => a.vendasCent),
    devolvidoCent: soma((a) => a.devolvidoCent),
    custoCent: soma((a) => a.custoCent),
    taxasCent: soma((a) => a.taxasCent),
    vendeuPagouCent: soma((a) => a.vendeuPagouCent),
    comissaoVendedorCent: soma((a) => a.comissaoVendedorCent ?? 0),
    comissaoFranqueadoCent: soma((a) => a.comissaoFranqueadoCent ?? 0),
    margemCent: soma((a) => a.margemCent),
    freteRecebidoCent: soma((a) => a.freteRecebidoCent),
    fretePagoCent: soma((a) => a.fretePagoCent),
    creditoRecebidoCent: soma((a) => a.creditoRecebidoCent),
    creditoDevolvidoCent: soma((a) => a.creditoDevolvidoCent),
    creditoPagoCent: soma((a) => a.creditoPagoCent),
    itensEstimados: soma((a) => a.itensEstimados),
    embalagensProvisorias: soma((a) => a.embalagensProvisorias),
    nVendas: soma((a) => a.n_vendas),
  };
  const regras = new Map<string, number>();
  for (const a of lista) for (const r of a.regras) regras.set(r.name, (regras.get(r.name) ?? 0) + r.cent);
  const perdasEstoqueCent = soma((a) => a.perdasEstoqueCent);
  const diferencaTransfCent = soma((a) => a.diferencaTransfCent);
  const conferenciaCent = soma((a) => a.conferenciaCent);
  const perdasCent = soma((a) => a.perdasCent);
  const diferencaEntregaCent = soma((a) => a.diferencaEntregaCent ?? 0);
  const perdaSemCusto = soma((a) => a.perdaSemCusto);
  const fixasCent = soma((a) => a.fixasCent);
  const fixasNaoPagas = soma((a) => a.fixasNaoPagas);
  const fixas = lista.flatMap((a) => a.fixas).sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0));

  // Pagamento ao franqueado por conta bancária grava establishment_id nulo: não é de loja nenhuma, então
  // só a visão somada o consolida (a da loja mostra o que saiu da gaveta dela). Só informativo.
  let creditoPagoCent = m.creditoPagoCent;
  if (todas) {
    const semLoja = await db.emporioFranchiseePayment.findMany({
      where: {
        establishment_id: null,
        canceled_at: null,
        paid_at: { gte: mesJanela.de, lt: mesJanela.ate },
        // Com o filtro Empresa, o pagamento sem loja chega à empresa pela conta bancária de onde saiu; sem conta, fica de fora.
        ...(ctx.empresaId ? { bank_account: { company_id: ctx.empresaId } } : {}),
      },
      select: { amount: true },
    });
    creditoPagoCent += semLoja.reduce((s, p) => s + centavos(decToNum(p.amount) ?? 0), 0);
  }

  const freteDifCent = m.freteRecebidoCent - m.fretePagoCent;
  const antecipacaoCent = soma((a) => a.antecipacaoCent);
  // Frente B: a diferença da conferência do cartão é dinheiro que entrou a menos (ou a mais) de verdade.
  const ajusteCartaoCent = soma((a) => a.ajusteCartaoCent);
  const boletoJurosCent = soma((a) => a.boletoJurosCent);
  const boletoDescontoCent = soma((a) => a.boletoDescontoCent);
  const descontoDadoCent = soma((a) => a.descontoDadoCent);
  const descontoRecebidoCent = soma((a) => a.descontoRecebidoCent);
  const encargosRecebidosCent = soma((a) => a.encargosRecebidosCent);
  const encargosPagosCent = soma((a) => a.encargosPagosCent);
  const resultadoCent =
    m.margemCent - perdasCent - diferencaEntregaCent - fixasCent + freteDifCent - antecipacaoCent - ajusteCartaoCent + boletoJurosCent - boletoDescontoCent -
    descontoDadoCent + descontoRecebidoCent + encargosRecebidosCent - encargosPagosCent;

  // Ponto de equilíbrio (Q26): no somado, o recuo de 30 dias também sai da soma das lojas.
  let base = { vendasCent: m.vendasCent, margemCent: m.margemCent, n: m.nVendas };
  let origem: "mes" | "ultimos_30_dias" = "mes";
  if (m.nVendas < 10) {
    base = { vendasCent: 0, margemCent: 0, n: 0 };
    for (const { loja, apuracao } of apuradas) {
      const u = apuracao.ultimos30 ?? (await ultimos30Da(db, loja.id, mesJanela));
      base = { vendasCent: base.vendasCent + u.vendasCent, margemCent: base.margemCent + u.margemCent, n: base.n + u.n };
    }
    origem = "ultimos_30_dias";
  }
  let pe: PontoDeEquilibrioView;
  if (base.n === 0 || base.vendasCent <= 0) {
    pe = {
      status: "sem_dados",
      amount: null,
      missing: null,
      margin_pct_used: null,
      basis: null,
      message: "Sem dados ainda: faça algumas vendas para calcular o ponto de equilíbrio.",
    };
  } else if (base.margemCent <= 0) {
    pe = {
      status: "nao_se_paga",
      amount: null,
      missing: null,
      margin_pct_used: pct2((base.margemCent / base.vendasCent) * 100),
      basis: origem,
      message: todas
        ? "As lojas juntas não se pagam com os preços atuais: a margem não cobre nem o custo das vendas."
        : "A loja não se paga com os preços atuais: a margem não cobre nem o custo das vendas.",
    };
  } else {
    const pontoCent = Math.round((fixasCent * base.vendasCent) / base.margemCent);
    pe = {
      status: "ok",
      amount: reais(pontoCent),
      missing: reais(Math.max(0, pontoCent - m.vendasCent)),
      margin_pct_used: pct2((base.margemCent / base.vendasCent) * 100),
      basis: origem,
      message:
        origem === "mes"
          ? "Calculado pela margem das vendas do mês."
          : "Poucas vendas no mês (menos de 10): calculado pela margem dos últimos 30 dias.",
    };
  }

  // Acompanhamento do mês: vendas por dia (líquidas das devoluções), acumulado e projeção linear.
  const nDias = diasNoMes(mes);
  const porDia = new Map<string, number>();
  for (const a of lista) for (const [dia, cent] of Object.entries(a.por_dia)) porDia.set(dia, (porDia.get(dia) ?? 0) + cent);
  const hoje = mesAtualEmBrasilia();
  const cmp = compararMeses(mes, hoje);
  const diaDeHoje = Number(diaDoInstante(new Date()).slice(8, 10));
  const decorridos = cmp < 0 ? nDias : cmp === 0 ? Math.min(diaDeHoje, nDias) : 0;
  let acumulado = 0;
  const dias: ResultadoDaLojaView["tracking"]["days"] = [];
  for (let d = 1; d <= nDias; d++) {
    const chave = `${textoDoMes(mes)}-${String(d).padStart(2, "0")}`;
    const dia = porDia.get(chave) ?? 0;
    if (d <= decorridos) acumulado += dia;
    dias.push({ date: chave, sales: reais(dia), cumulative: d <= decorridos ? reais(acumulado) : null });
  }
  const projetado = decorridos > 0 ? reais(Math.round((acumulado / decorridos) * nDias)) : null;

  // Estimado, com os motivos (na visão somada, os das lojas juntos)
  const motivos: string[] = [];
  if (m.itensEstimados > 0) {
    motivos.push(
      `${m.itensEstimados} ${m.itensEstimados === 1 ? "item vendido" : "itens vendidos"} com custo estimado ou provisório.`,
    );
  }
  if (m.embalagensProvisorias > 0) {
    motivos.push(
      `${m.embalagensProvisorias} ${m.embalagensProvisorias === 1 ? "baixa de embalagem" : "baixas de embalagem"} com custo provisório.`,
    );
  }
  if (perdaSemCusto > 0) {
    motivos.push(`${perdaSemCusto} ${perdaSemCusto === 1 ? "perda" : "perdas"} sem custo conhecido, contada(s) como zero.`);
  }
  if (fixasNaoPagas > 0) {
    motivos.push(
      `${fixasNaoPagas} ${fixasNaoPagas === 1 ? "conta fixa do mês ainda não paga" : "contas fixas do mês ainda não pagas"}.`,
    );
  }

  const view: ResultadoDaLojaView = {
    frozen: [],
    establishment_id: todas ? TODAS_AS_LOJAS : lojas[0]?.id ?? "",
    establishment_name: todas ? "Todas as lojas" : lojas[0]?.name ?? "",
    month: textoDoMes(mes),
    sales: reais(m.vendasCent),
    sales_count: m.nVendas,
    returns_amount: reais(m.devolvidoCent),
    cost: reais(m.custoCent),
    variable_expenses: reais(m.vendeuPagouCent + m.comissaoVendedorCent + m.comissaoFranqueadoCent),
    commissions: { sellers: reais(m.comissaoVendedorCent), franchisees: reais(m.comissaoFranqueadoCent) },
    variable_expenses_by_rule: [...regras.entries()].map(([name, c]) => ({ name, amount: reais(c) })),
    card_fees: reais(m.taxasCent),
    margin: reais(m.margemCent),
    margin_pct: m.vendasCent > 0 ? pct2((m.margemCent / m.vendasCent) * 100) : null,
    losses: reais(perdasCent + diferencaEntregaCent),
    losses_detail: {
      stock_losses: reais(perdasEstoqueCent),
      transfer_differences: reais(diferencaTransfCent),
      cash_count_differences: reais(conferenciaCent),
      handover_differences: reais(diferencaEntregaCent),
    },
    fixed_expenses: reais(fixasCent),
    fixed_expenses_items: fixas,
    freight: {
      received: reais(m.freteRecebidoCent),
      paid: reais(m.fretePagoCent),
      difference: reais(freteDifCent),
    },
    franchisee_credit: { received: reais(m.creditoRecebidoCent), returned: reais(m.creditoDevolvidoCent), paid: reais(creditoPagoCent) },
    anticipation_costs: reais(antecipacaoCent),
    boleto_interest: reais(boletoJurosCent),
    boleto_discount: reais(boletoDescontoCent),
    discount_given: reais(descontoDadoCent),
    discount_obtained: reais(descontoRecebidoCent),
    charges_received: reais(encargosRecebidosCent),
    charges_paid: reais(encargosPagosCent),
    result: reais(resultadoCent),
    card_cost: custoDoCartao(soma((a) => a.cartaoCent), m.taxasCent, antecipacaoCent, soma((a) => a.ajusteCartaoCent)),
    break_even: pe,
    tracking: { days: dias, days_in_month: nDias, days_elapsed: decorridos, projected_sales: projetado },
    estimated: motivos.length > 0,
    estimated_reasons: motivos,
  };
  if (todas) {
    view.stores = lojas.map((l, i) => {
      const a = lista[i];
      return {
        establishment_id: l.id,
        name: l.name,
        sales: reais(a.vendasCent),
        margin: reais(a.margemCent),
        margin_pct: a.vendasCent > 0 ? pct2((a.margemCent / a.vendasCent) * 100) : null,
        losses: reais(a.perdasCent + (a.diferencaEntregaCent ?? 0)),
        fixed_expenses: reais(a.fixasCent),
        freight: {
          received: reais(a.freteRecebidoCent),
          paid: reais(a.fretePagoCent),
          difference: reais(a.freteRecebidoCent - a.fretePagoCent),
        },
        commissions: { sellers: reais(a.comissaoVendedorCent ?? 0), franchisees: reais(a.comissaoFranqueadoCent ?? 0) },
        franchisee_credit: { received: reais(a.creditoRecebidoCent), returned: reais(a.creditoDevolvidoCent), paid: reais(a.creditoPagoCent) },
        anticipation_costs: reais(a.antecipacaoCent),
        boleto_interest: reais(a.boletoJurosCent),
        boleto_discount: reais(a.boletoDescontoCent),
        discount_given: reais(a.descontoDadoCent),
        discount_obtained: reais(a.descontoRecebidoCent),
        charges_received: reais(a.encargosRecebidosCent),
        charges_paid: reais(a.encargosPagosCent),
        result: reais(
          a.margemCent -
            a.descontoDadoCent +
            a.descontoRecebidoCent +
            a.encargosRecebidosCent -
            a.encargosPagosCent -
            a.perdasCent -
            (a.diferencaEntregaCent ?? 0) -
            a.fixasCent +
            a.freteRecebidoCent -
            a.fretePagoCent -
            a.antecipacaoCent -
            a.ajusteCartaoCent +
            a.boletoJurosCent -
            a.boletoDescontoCent,
        ),
        card_cost: custoDoCartao(a.cartaoCent, a.taxasCent, a.antecipacaoCent, a.ajusteCartaoCent),
        archived: !!l.archived_at,
      };
    });
  }
  return view;
}

export type ResultadoPorLojaView = {
  month: string;
  /** C39: as lojas do quadro lidas do retrato do fechamento; [] antes dele. */
  frozen: ResultadoDaLojaView["frozen"];
  lojas: LojaDoResultadoView[];
  total: ReturnType<typeof somarResultados>;
};

/** O resultado de uma loja no formato de uma linha da visão somada. */
function linhaDaLoja(v: ResultadoDaLojaView, arquivada: boolean): LojaDoResultadoView {
  return {
    establishment_id: v.establishment_id,
    name: v.establishment_name,
    sales: v.sales,
    margin: v.margin,
    margin_pct: v.margin_pct,
    losses: v.losses,
    fixed_expenses: v.fixed_expenses,
    freight: v.freight,
    commissions: v.commissions,
    franchisee_credit: v.franchisee_credit,
    anticipation_costs: v.anticipation_costs,
    boleto_interest: v.boleto_interest,
    boleto_discount: v.boleto_discount,
    discount_given: v.discount_given,
    discount_obtained: v.discount_obtained,
    charges_received: v.charges_received,
    charges_paid: v.charges_paid,
    result: v.result,
    card_cost: v.card_cost,
    archived: arquivada,
  };
}

/** A linha de uma loja só. `linha` é nula quando ela está arquivada, sem movimento, e `tirarArquivada` vale. */
async function linhaDeUmaLoja(
  db: TenantPrismaClient,
  ator: Ator,
  input: ResultadoInput,
  tirarArquivada: boolean,
): Promise<ActionResult<{ linha: LojaDoResultadoView | null; frozen: ResultadoDaLojaView["frozen"]; month: string }>> {
  const visao = await lerVisao(db, ator, input);
  if (!visao.ok) return visao;
  const { lojas, mes, janela } = visao.data;
  const { apuradas, frozen } = await apurarAsLojas(db, lojas, mes, janela, tirarArquivada);
  if (apuradas.length === 0) return ok({ linha: null, frozen, month: textoDoMes(mes) });
  const quadro = await montarQuadro(apuradas, { todas: false, mes, janela }, db);
  return ok({ linha: linhaDaLoja(quadro, !!apuradas[0].loja.archived_at), frozen, month: quadro.month });
}

/**
 * O resultado do mês loja por loja, dentro do alcance de quem pede (Onda 5, Estatísticas). Sem loja (ou com
 * "all"), "todas" quer dizer todas as lojas do alcance: quem alcança todas recebe a visão somada de sempre, e quem
 * alcança algumas recebe uma apuração por loja dele (a visão `all` é recusada para ele em `lerVisao`). Com
 * `establishment_id`, só aquela loja, e fora do alcance é a mesma recusa de hoje. Mesma permissão do Resultado.
 */
export async function resultadoPorLojaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { month: string; establishment_id?: string; company_id?: string },
): Promise<ActionResult<ResultadoPorLojaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "ver o resultado da loja");
  if (neg) return neg;
  const pedida = typeof input?.establishment_id === "string" ? input.establishment_id.trim() : "";
  const todas = !pedida || pedida === TODAS_AS_LOJAS;
  const empresaId = typeof input?.company_id === "string" ? input.company_id.trim() : "";
  if (empresaId && !todas) {
    return fail("VALIDATION_ERROR", "O filtro de empresa só vale na visão de todas as lojas.", 422, "company_id");
  }

  let lojas: LojaDoResultadoView[];
  let month: string;
  const frozen: ResultadoDaLojaView["frozen"] = [];
  if (!todas) {
    const r = await linhaDeUmaLoja(db, ator, { establishment_id: pedida, month: input?.month }, false);
    if (!r.ok) return r;
    lojas = r.data.linha ? [r.data.linha] : [];
    frozen.push(...r.data.frozen);
    month = r.data.month;
  } else {
    const visiveis = await lojasDoAtor(db, ator);
    // Com empresa, é sempre a visão "Todas as lojas" (quem vê só algumas recebe a recusa dela).
    if (!visiveis || empresaId) {
      const r = await resultadoDaLojaAction(db, ator, {
        establishment_id: TODAS_AS_LOJAS,
        month: input?.month,
        ...(empresaId ? { company_id: empresaId } : {}),
      });
      if (!r.ok) return r;
      lojas = r.data.stores ?? [];
      frozen.push(...r.data.frozen);
      month = r.data.month;
    } else {
      const alcance = await db.establishment.findMany({
        where: { id: { in: [...visiveis] } },
        select: { id: true },
        orderBy: { name: "asc" },
      });
      lojas = [];
      month = "";
      for (const l of alcance) {
        const r = await linhaDeUmaLoja(db, ator, { establishment_id: l.id, month: input?.month }, true);
        if (!r.ok) return r;
        if (r.data.linha) lojas.push(r.data.linha);
        frozen.push(...r.data.frozen);
        month = r.data.month;
      }
      if (alcance.length === 0) {
        const mes = lerMes(input?.month);
        if (!mes) return fail("VALIDATION_ERROR", "Informe o mês no formato AAAA-MM.", 422, "month");
        month = textoDoMes(mes);
      }
    }
  }
  return ok({ month, lojas, total: somarResultados(lojas), frozen });
}

// ---------------------------------------------------------------------------
// Produtos do mês e vendas com margem negativa (F4b, Q104 e Q105)
// ---------------------------------------------------------------------------

/** Reparte `totalCent` na proporção dos pesos, sem perder centavo (maior resto primeiro). */
export function ratear(totalCent: number, pesos: number[]): number[] {
  if (pesos.length === 0) return [];
  let soma = pesos.reduce((s, p) => s + p, 0);
  const p = soma > 0 ? pesos : pesos.map(() => 1);
  if (soma <= 0) soma = p.length;
  const partes = p.map((w) => (totalCent * w) / soma);
  const base = partes.map((x) => Math.floor(x));
  let falta = totalCent - base.reduce((s, x) => s + x, 0);
  const ordem = partes.map((x, i) => ({ i, resto: x - Math.floor(x) })).sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (let k = 0; falta > 0 && k < ordem.length; k++, falta--) base[ordem[k].i] += 1;
  return base;
}

/** Vendas concluídas do mês das lojas, com tudo o que as duas leituras abaixo cruzam. */
async function vendasDetalhadas(db: TenantPrismaClient, lojaIds: string[], j: Janela) {
  const vendas = await db.emporioSale.findMany({
    where: { establishment_id: { in: lojaIds }, status: "concluida", sold_at: { gte: j.de, lt: j.ate } },
    select: {
      id: true,
      number: true,
      sold_at: true,
      net_amount: true,
      discount_amount: true,
      seller_commission: true,
      franchisee_credit: true,
      franchisee_credit_charged: true,
      establishment: { select: { name: true } },
      items: {
        orderBy: { id: "asc" },
        select: {
          id: true,
          emporio_product_id: true,
          presentation_id: true,
          quantity: true,
          base_qty: true,
          unit_price: true,
          suggested_price: true,
          total: true,
          unit_cost: true,
          cost_provisional: true,
        },
      },
    },
    orderBy: [{ sold_at: "asc" }, { id: "asc" }],
  });
  const ids = vendas.map((v) => v.id);
  const despesas =
    ids.length === 0
      ? []
      : await db.saleVariableExpense.findMany({
          where: { sale_id: { in: ids }, canceled_at: null },
          select: { sale_id: true, amount: true, rule_snapshot: true },
          orderBy: { id: "asc" },
        });
  const taxas =
    ids.length === 0
      ? []
      : await db.financialEntry.findMany({
          where: {
            related_module: "emporio",
            entry_type: "expense",
            category: CATEGORIA_TAXAS_CARTAO,
            status: { not: "cancelled" },
            related_id: { in: ids },
          },
          select: { related_id: true, amount: true },
        });
  const despesasPorVenda = new Map<string, typeof despesas>();
  for (const d of despesas) despesasPorVenda.set(d.sale_id, [...(despesasPorVenda.get(d.sale_id) ?? []), d]);
  const taxaPorVenda = new Map<string, number>();
  for (const t of taxas) {
    const id = t.related_id as string;
    taxaPorVenda.set(id, (taxaPorVenda.get(id) ?? 0) + centavos(decToNum(t.amount) ?? 0));
  }
  return { vendas, despesasPorVenda, taxaPorVenda };
}

type Dec = Parameters<typeof decToNum>[0];
const custoDoItemCent = (i: { unit_cost: Dec; base_qty: Dec }) =>
  Math.round((decToNum(i.unit_cost) ?? 0) * (decToNum(i.base_qty) ?? 0) * 100);

/**
 * O valor devolvido de um item, em centavos: a fração devolvida do total do
 * item vendido. Usado pelos produtos do mês e pelo relatório de vendas, para
 * os dois descontarem a devolução do mesmo jeito.
 */
export function valorDevolvidoDoItemCent(i: { quantity: Dec; sale_item: { quantity: Dec; total: Dec } }): number {
  const qVendida = decToNum(i.sale_item.quantity) ?? 0;
  const fracao = qVendida > 0 ? (decToNum(i.quantity) ?? 0) / qVendida : 0;
  return Math.round(centavos(decToNum(i.sale_item.total) ?? 0) * fracao);
}

type ItemDoPapel = { id: string; emporio_product_id: string; quantity: Dec; unit_price: Dec; suggested_price: Dec; total: Dec };
type VendaComComissao = { seller_commission: Dec; franchisee_credit: Dec; franchisee_credit_charged: boolean; items: ItemDoPapel[] };

/** A comissão do vendedor e o crédito de franqueado que é despesa (Q490), em centavos, como em `margemDaJanela`. */
const comissaoDaVenda = (v: Omit<VendaComComissao, "items">) => ({
  comissaoCent: centavos(decToNum(v.seller_commission) ?? 0),
  creditoCent: v.franchisee_credit_charged ? 0 : centavos(decToNum(v.franchisee_credit) ?? 0),
});

/**
 * Q681: o que cabe em cada item, com o rateio da devolução. Os itens vêm na ordem do papel (`id` crescente):
 * o centavo que sobra depende dela.
 */
function partesPorItem(v: VendaComComissao) {
  const { comissaoCent, creditoCent } = comissaoDaVenda(v);
  const comissao = rateioPorItemCent(comissaoCent, v.items.map((i) => centavos(decToNum(i.total) ?? 0)));
  const credito = parteDoCreditoPorItemCent(
    v.items.map((i) => ({
      id: i.id,
      quantity: decToNum(i.quantity) ?? 0,
      unit_price: decToNum(i.unit_price) ?? 0,
      suggested_price: decToNum(i.suggested_price),
    })),
    creditoCent,
  );
  return v.items.map((i, k) => ({ item: i, comissaoCent: comissao[k], creditoCent: credito.get(i.id) ?? 0 }));
}

/** Q681: comissão e crédito antigo da venda por produto, em centavos; `items` na ordem do papel. */
export function comissaoDaVendaPorProduto(v: VendaComComissao): Map<string, number> {
  const porProduto = new Map<string, number>();
  for (const p of partesPorItem(v)) {
    const id = p.item.emporio_product_id;
    porProduto.set(id, (porProduto.get(id) ?? 0) + p.comissaoCent + p.creditoCent);
  }
  return porProduto;
}

/** O que `comissaoDaVendaPorProduto` precisa ler de uma venda. */
export const SELECAO_DA_COMISSAO = {
  seller_commission: true,
  franchisee_credit: true,
  franchisee_credit_charged: true,
  items: {
    orderBy: { id: "asc" },
    select: { id: true, emporio_product_id: true, quantity: true, unit_price: true, suggested_price: true, total: true },
  },
} as const;

/**
 * Q681: a comissão e o crédito antigo que as devoluções da janela tiraram, item a item. Nada é gravado por item: refaz
 * a conta de `validarItensDevolvidos` (emporio-vendas), com o já devolvido antes de cada devolução.
 */
export async function comissaoDevolvidaNaJanela(
  db: TenantPrismaClient,
  lojaIds: string[],
  j: Janela,
): Promise<{ sale_id: string; emporio_product_id: string; cent: number }[]> {
  const devolucoes = await db.emporioSaleReturn.findMany({
    where: { returned_at: { gte: j.de, lt: j.ate }, sale: { establishment_id: { in: lojaIds } } },
    select: {
      id: true,
      sale_id: true,
      created_at: true,
      items: { select: { sale_item_id: true, quantity: true } },
      sale: {
        select: {
          ...SELECAO_DA_COMISSAO,
          items: {
            ...SELECAO_DA_COMISSAO.items,
            select: {
              ...SELECAO_DA_COMISSAO.items.select,
              return_items: { select: { quantity: true, sale_return: { select: { id: true, created_at: true } } } },
            },
          },
        },
      },
    },
  });
  const saida: { sale_id: string; emporio_product_id: string; cent: number }[] = [];
  for (const d of devolucoes) {
    const partes = partesPorItem(d.sale);
    for (const devolvido of d.items) {
      const k = d.sale.items.findIndex((i) => i.id === devolvido.sale_item_id);
      if (k < 0) continue;
      const item = d.sale.items[k];
      const antes = item.return_items
        .filter((r) => {
          const t = r.sale_return.created_at.getTime() - d.created_at.getTime();
          return t < 0 || (t === 0 && r.sale_return.id < d.id);
        })
        .reduce((s, r) => s + (decToNum(r.quantity) ?? 0), 0);
      const jaDevolvida = Math.round(antes * 1000) / 1000;
      const vendida = decToNum(item.quantity) ?? 0;
      const quantidade = decToNum(devolvido.quantity) ?? 0;
      const volta = (parteCent: number) => creditoDaDevolucaoCent(parteCent, vendida, jaDevolvida, quantidade);
      saida.push({
        sale_id: d.sale_id,
        emporio_product_id: item.emporio_product_id,
        cent: volta(partes[k].comissaoCent) + volta(partes[k].creditoCent),
      });
    }
  }
  return saida;
}

/** Q684: como o quadro somado, a arquivada que o retrato válido do mês fechado não traz fica de fora. */
async function lojasDasListas(db: TenantPrismaClient, { lojas, todas, mes }: Visao): Promise<LojaDaVisao[]> {
  if (!todas || !lojas.some((l) => l.archived_at)) return lojas;
  const fora = new Set<string>();
  await lerCongeladas(db, lojas, mes, fora);
  return lojas.filter((l) => !l.archived_at || !fora.has(l.id));
}

export type ProdutoDoMesView = {
  emporio_product_id: string;
  name: string;
  base_unit: string;
  /** Na unidade-base, já descontadas as devoluções do mês. */
  quantity: number;
  sales: number;
  cost: number;
  variable_expenses: number;
  margin: number;
  margin_pct: number | null;
};

export type ProdutosDoMesView = {
  establishment_id: string;
  establishment_name: string;
  month: string;
  top_sales: ProdutoDoMesView[];
  top_margin: ProdutoDoMesView[];
};

const LIMITE_PRODUTOS = 10;

export async function produtosDoMesAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: ResultadoInput,
): Promise<ActionResult<ProdutosDoMesView>> {
  const visao = await lerVisao(db, ator, input);
  if (!visao.ok) return visao;
  const { todas, mes, janela } = visao.data;
  const lojas = await lojasDasListas(db, visao.data);
  const lojaIds = lojas.map((l) => l.id);

  type Acc = { qty: number; salesCent: number; costCent: number; despCent: number };
  const porProduto = new Map<string, Acc>();
  const acc = (id: string) => {
    let a = porProduto.get(id);
    if (!a) porProduto.set(id, (a = { qty: 0, salesCent: 0, costCent: 0, despCent: 0 }));
    return a;
  };

  if (lojaIds.length > 0) {
    const { vendas, despesasPorVenda, taxaPorVenda } = await vendasDetalhadas(db, lojaIds, janela);
    for (const v of vendas) {
      const valores = v.items.map((i) => centavos(decToNum(i.total) ?? 0));
      v.items.forEach((i, idx) => {
        const a = acc(i.emporio_product_id);
        a.qty += decToNum(i.base_qty) ?? 0;
        a.salesCent += valores[idx];
        a.costCent += custoDoItemCent(i);
      });
      // Cada despesa do "Vendeu, Pagou" é rateada pelo valor entre os itens que a regra alcançava.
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
        alvo.forEach((idx, k) => (acc(v.items[idx].emporio_product_id).despCent += partes[k]));
      }
      // A taxa de cartão é da venda toda: rateada pelo valor entre todos os itens.
      const taxa = taxaPorVenda.get(v.id) ?? 0;
      if (taxa > 0) {
        const partes = ratear(taxa, valores);
        v.items.forEach((i, idx) => (acc(i.emporio_product_id).despCent += partes[idx]));
      }
      for (const [produto, cent] of comissaoDaVendaPorProduto(v)) acc(produto).despCent += cent;
    }

    // Devolvido no mês desconta do produto venda, custo, comissão e crédito (Q681); o "Vendeu, Pagou" não volta.
    const devolucoes = await db.emporioSaleReturn.findMany({
      where: { returned_at: { gte: janela.de, lt: janela.ate }, sale: { establishment_id: { in: lojaIds } } },
      select: {
        items: {
          select: {
            quantity: true,
            base_qty: true,
            sale_item: { select: { emporio_product_id: true, quantity: true, total: true, unit_cost: true } },
          },
        },
      },
    });
    for (const d of devolucoes) {
      for (const i of d.items) {
        const a = acc(i.sale_item.emporio_product_id);
        a.salesCent -= valorDevolvidoDoItemCent(i);
        a.costCent -= custoDoItemCent({ unit_cost: i.sale_item.unit_cost, base_qty: i.base_qty });
        a.qty -= decToNum(i.base_qty) ?? 0;
      }
    }
    for (const c of await comissaoDevolvidaNaJanela(db, lojaIds, janela)) acc(c.emporio_product_id).despCent -= c.cent;
  }

  const produtos =
    porProduto.size === 0
      ? []
      : await db.emporioProduct.findMany({
          where: { id: { in: [...porProduto.keys()] } },
          select: { id: true, base_unit: true, product: { select: { name: true } } },
        });
  const linhas: ProdutoDoMesView[] = produtos.map((p) => {
    const a = porProduto.get(p.id) as Acc;
    const margemCent = a.salesCent - a.costCent - a.despCent;
    return {
      emporio_product_id: p.id,
      name: p.product.name,
      base_unit: p.base_unit,
      quantity: Math.round(a.qty * 1000) / 1000,
      sales: reais(a.salesCent),
      cost: reais(a.costCent),
      variable_expenses: reais(a.despCent),
      margin: reais(margemCent),
      margin_pct: a.salesCent > 0 ? pct2((margemCent / a.salesCent) * 100) : null,
    };
  });

  const ordenar = (chave: "sales" | "margin") =>
    [...linhas]
      .sort((a, b) => b[chave] - a[chave] || a.name.localeCompare(b.name, "pt-BR"))
      .slice(0, LIMITE_PRODUTOS);

  return ok({
    establishment_id: todas ? TODAS_AS_LOJAS : lojas[0].id,
    establishment_name: todas ? "Todas as lojas" : lojas[0].name,
    month: textoDoMes(mes),
    top_sales: ordenar("sales"),
    top_margin: ordenar("margin"),
  });
}

export type CausaDaMargemNegativa =
  | "custo_provisorio"
  | "preco_abaixo_do_custo"
  | "desconto"
  | "taxa_cartao"
  | "despesas_da_venda";

export type VendaComMargemNegativaView = {
  sale_id: string;
  sale_number: number;
  sold_at: string;
  establishment_name: string;
  net_amount: number;
  margin: number;
  cause: CausaDaMargemNegativa;
};

export async function vendasComMargemNegativaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: ResultadoInput,
): Promise<ActionResult<VendaComMargemNegativaView[]>> {
  const visao = await lerVisao(db, ator, input);
  if (!visao.ok) return visao;
  const { janela } = visao.data;
  const lojas = await lojasDasListas(db, visao.data);
  if (lojas.length === 0) return ok([]);

  const { vendas, despesasPorVenda, taxaPorVenda } = await vendasDetalhadas(
    db,
    lojas.map((l) => l.id),
    janela,
  );

  const negativas: (VendaComMargemNegativaView & { margemCent: number })[] = [];
  for (const v of vendas) {
    const custoCent = v.items.reduce((s, i) => s + custoDoItemCent(i), 0);
    const despesasCent = (despesasPorVenda.get(v.id) ?? []).reduce((s, d) => s + centavos(decToNum(d.amount) ?? 0), 0);
    const taxaCent = taxaPorVenda.get(v.id) ?? 0;
    const liquidoCent = centavos(decToNum(v.net_amount) ?? 0);
    const { comissaoCent, creditoCent } = comissaoDaVenda(v);
    const semComissaoCent = liquidoCent - custoCent - despesasCent - taxaCent;
    const margemCent = semComissaoCent - comissaoCent - creditoCent;
    if (margemCent >= 0) continue;

    const abaixoDoCusto = v.items.some((i) => {
      const custo = decToNum(i.unit_cost);
      const qtd = decToNum(i.quantity) ?? 0;
      // Q334: o brinde (linha de total zero) não é "preço abaixo do custo": o custo dele é escolha, não erro de preço.
      if (custo === null || qtd <= 0 || centavos(decToNum(i.total) ?? 0) === 0) return false;
      const custoDaApresentacaoCent = Math.round(custo * ((decToNum(i.base_qty) ?? 0) / qtd) * 100);
      return centavos(decToNum(i.unit_price) ?? 0) < custoDaApresentacaoCent;
    });
    let cause: CausaDaMargemNegativa = v.items.some((i) => i.cost_provisional)
      ? "custo_provisorio"
      : abaixoDoCusto
        ? "preco_abaixo_do_custo"
        : (decToNum(v.discount_amount) ?? 0) > 0
          ? "desconto"
          : taxaCent > 0
            ? "taxa_cartao"
            : "despesas_da_venda";
    // Q681: quem só fica negativo pela comissão ou pelo crédito é `despesas_da_venda`, mesmo com desconto ou taxa.
    if (semComissaoCent >= 0) cause = "despesas_da_venda";

    negativas.push({
      sale_id: v.id,
      sale_number: v.number,
      sold_at: v.sold_at.toISOString(),
      establishment_name: v.establishment.name,
      net_amount: reais(liquidoCent),
      margin: reais(margemCent),
      cause,
      margemCent,
    });
  }
  negativas.sort((a, b) => a.margemCent - b.margemCent || a.sale_id.localeCompare(b.sale_id));
  return ok(negativas.map(({ margemCent: _m, ...v }) => v));
}
