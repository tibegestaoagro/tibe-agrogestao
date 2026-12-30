/**
 * Meu Empório, Entrega 7c (C138): o estoque a custo, os índices sobre ele e a cobertura. Funções puras, em
 * centavos onde há dinheiro. Informação ausente não é zero (A17): saldo negativo e custo ausente ficam sem valor
 * (`null`), fora dos totais, e os índices sem base positiva são `null`. Os nomes não usam "giro" nem "GMROI".
 */

export type SituacaoDoEstoque = "positivo" | "zerado" | "negativo" | "custo_ausente";

const DIA_MS = 86_400_000;
const arred = (n: number, casas: number) => {
  const f = 10 ** casas;
  return Math.round(Number((n * f).toPrecision(12))) / f;
};

export function situacaoDoEstoque(quantity: number, unitCost: number | null): SituacaoDoEstoque {
  if (quantity < 0) return "negativo";
  if (quantity === 0) return "zerado";
  return unitCost === null ? "custo_ausente" : "positivo";
}

/** O valor do estoque em centavos: nulo no negativo e no custo ausente; zero no zerado. */
export function valorDoEstoqueCent(quantity: number, unitCost: number | null, situacao: SituacaoDoEstoque): number | null {
  if (situacao === "zerado") return 0;
  if (situacao !== "positivo" || unitCost === null) return null;
  return Math.round(Number((quantity * unitCost * 100).toPrecision(12)));
}

export type ResumoDoValorEmEstoque = {
  /** Nulo quando nenhuma linha tem valor (A17). */
  value: number | null;
  products: number;
  no_cost: number;
  negative: number;
};

/** D15: soma em centavos as linhas recebidas (`products` é quantas são) e os contadores delas. */
export function resumirValorEmEstoque(
  linhas: { stock_value: number | null; no_cost_stores: number; negative_stores: number }[],
): ResumoDoValorEmEstoque {
  let cent = 0;
  let comValor = 0;
  let semCusto = 0;
  let negativos = 0;
  for (const l of linhas) {
    semCusto += l.no_cost_stores;
    negativos += l.negative_stores;
    if (l.stock_value === null) continue;
    comValor += 1;
    cent += Math.round(l.stock_value * 100);
  }
  return { value: comValor === 0 ? null : cent / 100, products: linhas.length, no_cost: semCusto, negative: negativos };
}

/** As frases do que fica fora do total, as mesmas na tela e na folha (D14). */
export function frasesDoQueFicaFora(r: ResumoDoValorEmEstoque): string[] {
  const linhas = (n: number) => `${n} ${n === 1 ? "linha" : "linhas"}`;
  const frases: string[] = [];
  if (r.no_cost > 0) frases.push(`${linhas(r.no_cost)} com saldo e sem custo médio: o valor fica fora do total.`);
  if (r.negative > 0) frases.push(`${linhas(r.negative)} com saldo negativo: o valor fica fora do total.`);
  return frases;
}

/** A linha de "todas as lojas" diz qual parte ficou fora do valor dela; nulo quando nada ficou. */
export function notaDoValor(l: { no_cost_stores: number; negative_stores: number }): string | null {
  const lojas = (n: number) => `${n} ${n === 1 ? "loja" : "lojas"}`;
  const partes: string[] = [];
  if (l.negative_stores > 0) partes.push(`${lojas(l.negative_stores)} com saldo negativo`);
  if (l.no_cost_stores > 0) partes.push(`${lojas(l.no_cost_stores)} sem custo médio`);
  return partes.length > 0 ? `Fora do valor: ${partes.join(" e ")}` : null;
}

export type IndicesSobreEstoque = {
  cmv_sobre_estoque: number | null;
  lucro_bruto_sobre_estoque_pct: number | null;
  contribuicao_sobre_estoque_pct: number | null;
};

/** Os três índices sobre o estoque; todos nulos com o valor nulo ou menor ou igual a zero. */
export function indicesSobreEstoque(
  valorCent: number | null,
  cmvCent: number,
  lucroBrutoCent: number,
  contribuicaoCent: number,
): IndicesSobreEstoque {
  if (valorCent === null || valorCent <= 0) {
    return { cmv_sobre_estoque: null, lucro_bruto_sobre_estoque_pct: null, contribuicao_sobre_estoque_pct: null };
  }
  return {
    cmv_sobre_estoque: arred(cmvCent / valorCent, 2),
    lucro_bruto_sobre_estoque_pct: arred((lucroBrutoCent / valorCent) * 100, 2),
    contribuicao_sobre_estoque_pct: arred((contribuicaoCent / valorCent) * 100, 2),
  };
}

/** Dias corridos do período, de `from` até o menor entre `to` e `hoje`, contando as duas pontas. Começa depois de hoje: 0. */
export function diasCorridosAteHoje(from: string, to: string, hoje: string): number {
  const fim = to < hoje ? to : hoje;
  if (from > fim) return 0;
  return Math.round((Date.parse(`${fim}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DIA_MS) + 1;
}

/** Dias de calendário entre duas datas AAAA-MM-DD (nunca negativo). */
export function diasEntre(de: string, ate: string): number {
  return Math.max(0, Math.round((Date.parse(`${ate}T00:00:00.000Z`) - Date.parse(`${de}T00:00:00.000Z`)) / DIA_MS));
}

/**
 * A média diária vendida e a cobertura em dias. Sem dias no período, `daily_avg` é nulo. A cobertura é nula com média
 * menor ou igual a zero (devolução maior que a venda) ou saldo menor ou igual a zero: nunca dias negativos.
 */
export function coberturaEmDias(quantity: number, soldQty: number, dias: number): { daily_avg: number | null; coverage_days: number | null } {
  if (dias <= 0) return { daily_avg: null, coverage_days: null };
  if (soldQty < 0) return { daily_avg: null, coverage_days: null };
  const media = soldQty / dias;
  const cobertura = media > 0 && quantity > 0 ? arred(quantity / media, 1) : null;
  return { daily_avg: arred(media, 3), coverage_days: cobertura };
}

export type EntradaDeTotal = {
  situacao: SituacaoDoEstoque;
  valueCent: number | null;
  cmvCent: number;
  lucroBrutoCent: number;
  contribuicaoCent: number;
};

export type TotalDeEstoque = IndicesSobreEstoque & {
  /** Nulo quando nenhuma linha do grupo tem valor (A17): só negativo e sem custo não é R$ 0,00. */
  value: number | null;
  cmv: number;
  lucro_bruto: number;
  contribuicao: number;
  /** CMV do período das linhas sem valor, que ficam fora do `cmv` acima. */
  cmv_fora_do_valor: number;
  zerados: number;
  negativos: number;
  custo_ausente: number;
};

/** Soma as linhas e recalcula os índices DEPOIS de somar. Negativo e custo ausente ficam fora do valor e são contados. */
export function somarEstoque(linhas: EntradaDeTotal[]): TotalDeEstoque {
  let valor = 0;
  let cmv = 0;
  let lucro = 0;
  let contribuicao = 0;
  let zerados = 0;
  let negativos = 0;
  let ausentes = 0;
  let comValor = 0;
  let cmvFora = 0;
  for (const l of linhas) {
    if (l.situacao === "negativo") negativos += 1;
    else if (l.situacao === "custo_ausente") ausentes += 1;
    // Só as linhas com valor entram: o número mostrado e o índice usam o mesmo conjunto.
    if (l.valueCent === null) {
      cmvFora += l.cmvCent;
      continue;
    }
    comValor += 1;
    valor += l.valueCent;
    cmv += l.cmvCent;
    lucro += l.lucroBrutoCent;
    contribuicao += l.contribuicaoCent;
    if (l.situacao === "zerado") zerados += 1;
  }
  return {
    value: comValor === 0 ? null : valor / 100,
    cmv: cmv / 100,
    lucro_bruto: lucro / 100,
    contribuicao: contribuicao / 100,
    cmv_fora_do_valor: cmvFora / 100,
    ...indicesSobreEstoque(comValor === 0 ? null : valor, cmv, lucro, contribuicao),
    zerados,
    negativos,
    custo_ausente: ausentes,
  };
}
