/**
 * Meu Empório, Entrega 7a (C122, C123, A17): a DRE de competência. Função PURA: recebe os fatos já apurados (só
 * números, textos e listas, em centavos) e devolve as linhas. Nada aqui lê banco, e é por isso que o mesmo
 * `FatosDaDre` serve à leitura viva e ao retrato congelado do fechamento econômico.
 *
 * Sinais: nas linhas de despesa o valor é a grandeza positiva (o rótulo traz o "(-)"); `resultado_financeiro` é
 * assinado (positivo = ganho). Informação ausente NÃO é zero: dedução sem regra vira `null` e marca as linhas
 * seguintes com `sem_deducoes`; regime não informado deixa o lucro líquido `null`.
 */

export type Comportamento = "fixo" | "variavel";
export type Natureza = "operacional" | "financeira" | "tributaria_resultado";

/** Um lançamento do Empório já com a classificação efetiva resolvida (a exceção do lançamento vence a vigência do subcentro). */
export type LancamentoDaDre = {
  id: string;
  /** Data de competência `AAAA-MM-DD`. */
  data: string;
  descricao: string;
  tipo: "income" | "expense";
  cent: number;
  centro_id: string | null;
  centro: string;
  centro_pai: string | null;
  /** `system_key` do centro (nó de sistema), ou nulo. */
  sistema: string | null;
  behavior: Comportamento | null;
  nature: Natureza | null;
  /** Desembolso: `false` é depreciação e afins; nulo vale como desembolso. */
  cash: boolean | null;
};

/** Os fatos de UMA loja num mês, ou o bloco "sem loja" de uma empresa (`establishment_id` nulo). */
export type FatosDaDre = {
  company_id: string;
  establishment_id: string | null;
  /** `AAAA-MM`. */
  mes: string;
  brutoCent: number;
  descontosCent: number;
  devolvidoCent: number;
  custoCent: number;
  ajusteCartaoCent: number;
  /** Perdas de estoque, diferença de transferência e conferência de caixa (as mesmas do quadro). */
  perdasCent: number;
  /** Diferença das entregas (sangria e malote) confirmadas no mês: falta soma, sobra abate. */
  diferencaEntregaCent: number;
  /** Onda C: comissão do vendedor mais o crédito do franqueado do mês. Opcional: retrato antigo vale 0. */
  comissaoCent?: number;
  freteRecebidoCent: number;
  boletoJurosCent: number;
  boletoDescontoCent: number;
  descontoDadoCent: number;
  descontoRecebidoCent: number;
  encargosRecebidosCent: number;
  encargosPagosCent: number;
  itensEstimados: number;
  perdaSemCusto: number;
  lancamentos: LancamentoDaDre[];
};

export type DeducaoDaEmpresa = {
  company_id: string;
  mes: string;
  regime: "nao_informado" | "simples_nacional" | "lucro_presumido" | "lucro_real";
  pct: number | null;
};

export type DreScope = "consolidada" | "empresa" | "loja";
export type DreRegime = "competencia" | "caixa";

export type DreCostCenter = { id: string; name: string; parent_name: string | null; amount: number };

export type DreLine = {
  key: string;
  label: string;
  amount: number | null;
  pct: number | null;
  sem_deducoes?: boolean;
  cost_centers?: DreCostCenter[];
};

export type DreGap = { key: string; message: string; count?: number; total?: number };

export type DreView = {
  scope: DreScope;
  from: string;
  to: string;
  regime: DreRegime;
  lines: DreLine[];
  markup: { factor: number | null; pct: number | null };
  gaps: DreGap[];
};

/** Onde cada lançamento cai (as chaves das linhas de lançamento da C123). */
export type LinhaDeLancamento =
  | "despesas_variaveis"
  | "outras_receitas"
  | "receitas_sem_classificacao"
  | "despesas_fixas"
  | "sem_classificacao"
  | "depreciacao"
  | "resultado_financeiro"
  | "tributos";

const reais = (cent: number) => Math.round(cent) / 100;
const pct2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A linha do lançamento. Despesa: sem natureza ou no "A classificar" é sem classificação; financeira e tributária
 * pela natureza; operacional com desembolso falso é depreciação; sem comportamento é sem classificação; senão
 * variável ou fixa. Receita: no centro de sistema "Receitas a classificar" (ou sem centro) é "receitas sem
 * classificação" (C149); financeira e tributária pela natureza; o resto é "outras receitas". Receita não tem
 * classificação de subcentro (só despesa tem): o centro que o usuário escolheu é a classificação dela.
 *
 * Mês fechado lê o retrato, que guarda fatos (com `sistema`) e não linhas: um retrato anterior à C149 passa a mostrar
 * a receita do "Receitas a classificar" na linha nova. O EBITDA não muda, o valor só troca de linha dentro dele.
 */
export function linhaDoLancamento(l: LancamentoDaDre): LinhaDeLancamento {
  if (l.tipo === "income") {
    if (l.sistema === "receitas_a_classificar" || l.centro_id === null) return "receitas_sem_classificacao";
    if (l.nature === "financeira") return "resultado_financeiro";
    if (l.nature === "tributaria_resultado") return "tributos";
    return "outras_receitas";
  }
  if (l.sistema === "a_classificar" || l.nature === null) return "sem_classificacao";
  if (l.nature === "financeira") return "resultado_financeiro";
  if (l.nature === "tributaria_resultado") return "tributos";
  if (l.cash === false) return "depreciacao";
  if (l.behavior === null) return "sem_classificacao";
  return l.behavior === "variavel" ? "despesas_variaveis" : "despesas_fixas";
}

/** Quanto o lançamento pesa na linha dele, em centavos: despesa soma, receita abate (e o inverso no financeiro e nas outras receitas). */
export function pesoDoLancamentoCent(l: LancamentoDaDre): number {
  const linha = linhaDoLancamento(l);
  const aFavor = linha === "outras_receitas" || linha === "receitas_sem_classificacao" || linha === "resultado_financeiro";
  const positivo = l.tipo === "income" ? aFavor : !aFavor;
  return positivo ? l.cent : -l.cent;
}

export type ContextoDaDre = {
  scope: DreScope;
  from: string;
  to: string;
  regime: DreRegime;
  /** A dedução e o regime de cada empresa em cada mês dos fatos; o que falta vale "não informado". */
  deducoes: DeducaoDaEmpresa[];
};

function subcentros(lancamentos: LancamentoDaDre[], extras: { id: string; name: string; cent: number }[]): DreCostCenter[] {
  const mapa = new Map<string, { id: string; name: string; parent_name: string | null; cent: number }>();
  for (const l of lancamentos) {
    const id = l.centro_id ?? "sem_centro";
    const atual = mapa.get(id) ?? { id, name: l.centro_id ? l.centro : "Sem centro de custo", parent_name: l.centro_pai, cent: 0 };
    atual.cent += pesoDoLancamentoCent(l);
    mapa.set(id, atual);
  }
  const lista = [...mapa.values()];
  lista.sort((a, b) => (a.parent_name ?? "").localeCompare(b.parent_name ?? "", "pt-BR") || a.name.localeCompare(b.name, "pt-BR"));
  const saida = lista.map((c) => ({ id: c.id, name: c.name, parent_name: c.parent_name, amount: reais(c.cent) }));
  for (const e of extras) if (e.cent !== 0) saida.push({ id: e.id, name: e.name, parent_name: null, amount: reais(e.cent) });
  return saida;
}

// ---------------------------------------------------------------------------------------------------------------------
// DRE de caixa (C124)
// ---------------------------------------------------------------------------------------------------------------------

/** As linhas da DRE de caixa. `entre_empresas` aparece na visão mas fica FORA do resultado de caixa. */
export type LinhaDeCaixa =
  | "entradas_vendas"
  | "recebimentos_prazo"
  | "outras_entradas"
  | "pagamento_mercadorias"
  | "despesas_variaveis_pagas"
  | "despesas_fixas_pagas"
  | "sem_classificacao"
  | "financeiras"
  | "tributos"
  | "outras_saidas"
  | "entre_empresas";

export const LINHAS_DE_CAIXA: readonly LinhaDeCaixa[] = [
  "entradas_vendas",
  "recebimentos_prazo",
  "outras_entradas",
  "pagamento_mercadorias",
  "despesas_variaveis_pagas",
  "despesas_fixas_pagas",
  "sem_classificacao",
  "financeiras",
  "tributos",
  "outras_saidas",
  "entre_empresas",
];

const ENTRADAS_DE_CAIXA: readonly LinhaDeCaixa[] = ["entradas_vendas", "recebimentos_prazo", "outras_entradas"];
const SAIDAS_DE_CAIXA: readonly LinhaDeCaixa[] = [
  "pagamento_mercadorias",
  "despesas_variaveis_pagas",
  "despesas_fixas_pagas",
  "sem_classificacao",
  "financeiras",
  "tributos",
  "outras_saidas",
];

/** Um movimento de dinheiro que entrou ou saiu (uma linha do extrato), já com a linha de caixa resolvida. */
export type FatoDeCaixa = {
  /** O id da linha do extrato (movimento ou parcela de cartão). */
  id: string;
  kind: "movimento" | "cartao";
  /** Dia do dinheiro, `AAAA-MM-DD`. */
  data: string;
  mes: string;
  company_id: string;
  /** A loja do movimento, ou nulo (a parte "sem loja" da empresa). */
  establishment_id: string | null;
  origem: string;
  linha: LinhaDeCaixa;
  /** O efeito no caixa, em centavos, com sinal: entrada positiva, saída negativa. */
  cent: number;
  centro_id: string | null;
  centro: string;
  centro_pai: string | null;
  descricao: string;
  sale_id: string | null;
  entry_id: string | null;
  /** A origem não está no mapa: a linha é "Outras" e a lacuna a nomeia. */
  nao_mapeada: boolean;
};

/** O título que a baixa pagou, quando o movimento nasceu de uma baixa. */
export type TituloDeCaixa = {
  /** Título de venda a prazo ou de acordo de fiado (chave `vendas` ou `acordo`). */
  aPrazo: boolean;
  tarifa: boolean;
  mercadorias: boolean;
  lancamento: LancamentoDaDre;
};

/**
 * A linha de caixa de um movimento pela origem. `fora` é o que não é entrada nem saída da empresa: saldo inicial,
 * sangria, malote, reforço, entrega à gerência e transferência entre lugares dela mesma (a que é entre empresas quem
 * decide é a action, que a manda para `entre_empresas` antes de chamar). Origem fora da lista vai para "Outras" e
 * volta marcada, para a lacuna a nomear.
 */
export function linhaDeCaixaDaOrigem(
  origem: string,
  direcao: "entrada" | "saida",
  titulo: TituloDeCaixa | null,
): { linha: LinhaDeCaixa | "fora"; naoMapeada: boolean } {
  const outras: LinhaDeCaixa = direcao === "entrada" ? "outras_entradas" : "outras_saidas";
  switch (origem) {
    case "venda":
    case "cartao":
    case "estorno_cartao":
    case "ajuste_cartao":
    case "devolucao":
    case "cancelamento_venda":
      return { linha: "entradas_vendas", naoMapeada: false };
    case "cheque_compensado":
    case "boleto_pago":
      return { linha: "recebimentos_prazo", naoMapeada: false };
    case "conferencia":
    case "pagamento_franqueado":
      return { linha: outras, naoMapeada: false };
    // Onda C: o pagamento de comissão quita uma despesa variável (competência). A entrada (estorno, cancelamento
    // do pagamento) abate a mesma linha: pagar 100 e cancelar dá zero.
    // O pagamento ao franqueado NÃO entra aqui (Q504, C4): o crédito das vendas da regra antiga é repasse, e o saldo
    // mistura vendas das duas regras, então a saída fica em "outras", como antes da Onda C.
    case "pagamento_comissao":
      return { linha: "despesas_variaveis_pagas", naoMapeada: false };
    case "implantacao":
    case "sangria":
    case "malote":
    case "reforco":
    case "entrega_gerencia":
    case "transferencia":
      return { linha: "fora", naoMapeada: false };
    case "recebimento_fiado":
    case "lancamento_direto":
    case "pagamento_despesa":
    case "pagamento_compra":
    case "estorno_baixa": {
      if (!titulo) return { linha: outras, naoMapeada: true };
      if (titulo.tarifa) return { linha: "financeiras", naoMapeada: false };
      if (titulo.mercadorias) return { linha: "pagamento_mercadorias", naoMapeada: false };
      if (titulo.aPrazo && titulo.lancamento.tipo === "income") return { linha: "recebimentos_prazo", naoMapeada: false };
      const l = linhaDoLancamento(titulo.lancamento);
      const mapa: Record<LinhaDeLancamento, LinhaDeCaixa> = {
        outras_receitas: "outras_entradas",
        receitas_sem_classificacao: "outras_entradas",
        despesas_variaveis: "despesas_variaveis_pagas",
        despesas_fixas: "despesas_fixas_pagas",
        depreciacao: "despesas_fixas_pagas",
        sem_classificacao: "sem_classificacao",
        resultado_financeiro: "financeiras",
        tributos: "tributos",
      };
      return { linha: mapa[l], naoMapeada: false };
    }
    default:
      return { linha: outras, naoMapeada: true };
  }
}

/**
 * C124: as linhas da DRE de caixa. Percentuais sobre o total das três linhas de entrada (nulos quando é zero);
 * sem CMV, sem dedução e sem markup. Linha de entrada soma o efeito no caixa; linha de saída é a grandeza positiva
 * (o estorno de uma saída a abate). O resultado de caixa é entradas menos saídas e NÃO inclui `entre_empresas`.
 */
export function montarLinhasDeCaixa(fatos: FatoDeCaixa[], ctx: ContextoDaDre): DreView {
  const doTipo = (linha: LinhaDeCaixa) => fatos.filter((f) => f.linha === linha);
  const efeito = (fs: FatoDeCaixa[]) => fs.reduce((s, f) => s + f.cent, 0);
  const entradasCent = ENTRADAS_DE_CAIXA.reduce((s, k) => s + efeito(doTipo(k)), 0);
  const saidasCent = SAIDAS_DE_CAIXA.reduce((s, k) => s - efeito(doTipo(k)), 0);
  const resultadoCent = entradasCent - saidasCent;
  const pct = (cent: number) => (entradasCent === 0 ? null : pct2((cent / entradasCent) * 100));

  /** Por subcentro, com o sinal da linha (de saída, a grandeza positiva). */
  const porCentro = (fs: FatoDeCaixa[], sinal: 1 | -1): DreCostCenter[] => {
    const mapa = new Map<string, { id: string; name: string; parent_name: string | null; cent: number }>();
    for (const f of fs) {
      const id = f.centro_id ?? "sem_centro";
      const atual = mapa.get(id) ?? { id, name: f.centro_id ? f.centro : "Sem centro de custo", parent_name: f.centro_pai, cent: 0 };
      atual.cent += sinal * f.cent;
      mapa.set(id, atual);
    }
    return [...mapa.values()]
      .sort((a, b) => (a.parent_name ?? "").localeCompare(b.parent_name ?? "", "pt-BR") || a.name.localeCompare(b.name, "pt-BR"))
      .map((c) => ({ id: c.id, name: c.name, parent_name: c.parent_name, amount: reais(c.cent) }));
  };

  const linhaDe = (key: LinhaDeCaixa, label: string, sinal: 1 | -1, comCentros: boolean): DreLine => {
    const fs = doTipo(key);
    const cent = sinal * efeito(fs);
    return { key, label, amount: reais(cent), pct: pct(cent), ...(comCentros ? { cost_centers: porCentro(fs, sinal) } : {}) };
  };

  const lines: DreLine[] = [
    linhaDe("entradas_vendas", "Entradas de vendas", 1, false),
    linhaDe("recebimentos_prazo", "Recebimentos de vendas a prazo", 1, false),
    linhaDe("outras_entradas", "Outras entradas", 1, true),
    linhaDe("pagamento_mercadorias", "(-) Pagamento de mercadorias", -1, true),
    linhaDe("despesas_variaveis_pagas", "(-) Despesas variáveis pagas", -1, true),
    linhaDe("despesas_fixas_pagas", "(-) Despesas fixas pagas", -1, true),
    linhaDe("sem_classificacao", "(-) Sem classificação", -1, true),
    linhaDe("financeiras", "(-) Financeiras (líquidas)", -1, true),
    linhaDe("tributos", "(-) Tributos", -1, true),
    linhaDe("outras_saidas", "(-) Outras saídas", -1, true),
    { key: "resultado_caixa", label: "Resultado de caixa", amount: reais(resultadoCent), pct: pct(resultadoCent) },
    { ...linhaDe("entre_empresas", "Entre empresas (fora do resultado)", 1, false), pct: null },
  ];

  const gaps: DreGap[] = [];
  const semClasse = doTipo("sem_classificacao");
  if (semClasse.length > 0) {
    gaps.push({
      key: "sem_classificacao",
      message: "Há pagamentos sem classificação (no A classificar ou em subcentro sem comportamento ou natureza).",
      count: semClasse.length,
      total: reais(-efeito(semClasse)),
    });
  }
  const origens = new Map<string, { count: number; cent: number }>();
  for (const f of fatos) {
    if (!f.nao_mapeada) continue;
    const o = origens.get(f.origem) ?? { count: 0, cent: 0 };
    o.count += 1;
    o.cent += Math.abs(f.cent);
    origens.set(f.origem, o);
  }
  for (const [origem, o] of [...origens.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    gaps.push({ key: "origem_nao_mapeada", message: `origem não mapeada: ${origem}`, count: o.count, total: reais(o.cent) });
  }

  return { scope: ctx.scope, from: ctx.from, to: ctx.to, regime: ctx.regime, lines, markup: { factor: null, pct: null }, gaps };
}

export function montarLinhasDaDre(fatos: FatosDaDre[], ctx: ContextoDaDre): DreView {
  const soma = (f: (x: FatosDaDre) => number) => fatos.reduce((s, x) => s + f(x), 0);
  const doTipo = (linha: LinhaDeLancamento) => fatos.flatMap((x) => x.lancamentos).filter((l) => linhaDoLancamento(l) === linha);
  const totalDe = (ls: LancamentoDaDre[]) => ls.reduce((s, l) => s + pesoDoLancamentoCent(l), 0);

  const brutoCent = soma((x) => x.brutoCent);
  const descontosCent = soma((x) => x.descontosCent);
  const devolvidoCent = soma((x) => x.devolvidoCent);
  const vendidoCent = brutoCent - descontosCent - devolvidoCent;

  // A17: cada empresa e mês tem a sua dedução; uma sem regra deixa a linha 5 "não informado".
  const regraDe = (x: FatosDaDre) => ctx.deducoes.find((d) => d.company_id === x.company_id && d.mes === x.mes);
  let deducaoInformada = true;
  let regimeInformado = true;
  let regimeComTributo = false;
  let deducoesCent = 0;
  for (const x of fatos) {
    const r = regraDe(x);
    if (!r || r.pct === null) deducaoInformada = false;
    else deducoesCent += Math.round(Number((((x.brutoCent - x.descontosCent - x.devolvidoCent) * r.pct) / 100).toPrecision(12)));
    if (!r || r.regime === "nao_informado") regimeInformado = false;
    if (r && (r.regime === "lucro_presumido" || r.regime === "lucro_real")) regimeComTributo = true;
  }

  const receitaLiquidaCent = vendidoCent - (deducaoInformada ? deducoesCent : 0);
  const cmvCent = soma((x) => x.custoCent);
  const lucroBrutoCent = receitaLiquidaCent - cmvCent;

  const variaveis = doTipo("despesas_variaveis");
  const ajusteCartaoCent = soma((x) => x.ajusteCartaoCent);
  const comissaoCent = soma((x) => x.comissaoCent ?? 0);
  const variaveisCent = totalDe(variaveis) + ajusteCartaoCent + comissaoCent;
  const contribuicaoCent = lucroBrutoCent - variaveisCent;

  const outras = doTipo("outras_receitas");
  const freteCent = soma((x) => x.freteRecebidoCent);
  const outrasCent = totalDe(outras) + freteCent;
  const perdasCent = soma((x) => x.perdasCent) + soma((x) => x.diferencaEntregaCent);
  const fixas = doTipo("despesas_fixas");
  const fixasCent = totalDe(fixas);
  const semClasse = doTipo("sem_classificacao");
  const semClasseCent = totalDe(semClasse);
  const receitasSemClasse = doTipo("receitas_sem_classificacao");
  const receitasSemClasseCent = totalDe(receitasSemClasse);
  const ebitdaCent = contribuicaoCent + outrasCent + receitasSemClasseCent - perdasCent - fixasCent - semClasseCent;

  const depreciacao = doTipo("depreciacao");
  const depreciacaoCent = totalDe(depreciacao);
  const operacionalCent = ebitdaCent - depreciacaoCent;

  const financeiras = doTipo("resultado_financeiro");
  const boletoCent = soma((x) => x.boletoJurosCent) - soma((x) => x.boletoDescontoCent);
  const descontosFinCent = soma((x) => x.descontoRecebidoCent) - soma((x) => x.descontoDadoCent);
  const encargosCent = soma((x) => x.encargosRecebidosCent) - soma((x) => x.encargosPagosCent);
  const financeiroCent = totalDe(financeiras) + boletoCent + descontosFinCent + encargosCent;
  const antesCent = operacionalCent + financeiroCent;

  const tributos = doTipo("tributos");
  const tributosCent = totalDe(tributos);
  const liquidoCent = regimeInformado ? antesCent - tributosCent : null;

  const pct = (cent: number | null) => (cent === null || vendidoCent === 0 ? null : pct2((cent / vendidoCent) * 100));
  const marca = (l: DreLine): DreLine => (deducaoInformada ? l : { ...l, sem_deducoes: true });
  const linha = (key: string, label: string, cent: number | null, extra: Partial<DreLine> = {}): DreLine => ({
    key,
    label,
    amount: cent === null ? null : reais(cent),
    pct: pct(cent),
    ...extra,
  });

  const lines: DreLine[] = [
    linha("valor_bruto", "Valor bruto", brutoCent),
    linha("descontos", "(-) Descontos comerciais", descontosCent),
    linha("devolucoes", "(-) Devoluções", devolvidoCent),
    linha("valor_vendido", "Valor vendido", vendidoCent),
    linha("deducoes", deducaoInformada ? "(-) Deduções sobre a venda" : "(-) Deduções sobre a venda: não informado", deducaoInformada ? deducoesCent : null),
    marca(linha("receita_liquida", "Receita líquida", receitaLiquidaCent)),
    marca(linha("cmv", "(-) CMV", cmvCent)),
    marca(linha("lucro_bruto", "Lucro bruto", lucroBrutoCent)),
    marca(
      linha("despesas_variaveis", "(-) Despesas variáveis", variaveisCent, {
        cost_centers: subcentros(variaveis, [
          { id: "ajuste_cartao", name: "Ajuste do cartão", cent: ajusteCartaoCent },
          { id: "comissoes", name: "Comissões", cent: comissaoCent },
        ]),
      }),
    ),
    marca(linha("contribuicao", "Contribuição", contribuicaoCent)),
    marca(
      linha("outras_receitas", "(+) Outras receitas operacionais", outrasCent, {
        cost_centers: subcentros(outras, [{ id: "frete_cobrado", name: "Frete cobrado do cliente", cent: freteCent }]),
      }),
    ),
    marca(linha("perdas", "(-) Perdas e quebras", perdasCent)),
    marca(linha("despesas_fixas", "(-) Despesas fixas", fixasCent, { cost_centers: subcentros(fixas, []) })),
    marca(linha("sem_classificacao", "(-) Despesas sem classificação", semClasseCent, { cost_centers: subcentros(semClasse, []) })),
    marca(
      linha("receitas_sem_classificacao", "(+) Receitas sem classificação", receitasSemClasseCent, {
        cost_centers: subcentros(receitasSemClasse, []),
      }),
    ),
    marca(linha("ebitda", "EBITDA", ebitdaCent)),
    marca(linha("depreciacao", "(-) Depreciação e afins", depreciacaoCent, { cost_centers: subcentros(depreciacao, []) })),
    marca(linha("resultado_operacional", "Resultado operacional", operacionalCent)),
    marca(
      linha("resultado_financeiro", "(+/-) Resultado financeiro", financeiroCent, {
        cost_centers: subcentros(financeiras, [
          { id: "boleto", name: "Juros e desconto de boleto", cent: boletoCent },
          { id: "descontos", name: "Descontos dados e obtidos", cent: descontosFinCent },
          { id: "encargos", name: "Encargos recebidos e pagos", cent: encargosCent },
        ]),
      }),
    ),
    marca(linha("antes_dos_tributos", "Resultado antes dos tributos", antesCent)),
    marca(linha("tributos", "(-) Tributos sobre o lucro", tributosCent, { cost_centers: subcentros(tributos, []) })),
    marca(linha("lucro_liquido", regimeInformado ? "Lucro líquido" : "Lucro líquido: não informado", liquidoCent)),
  ];

  const markupFator = cmvCent > 0 ? vendidoCent / cmvCent : null;
  const gaps: DreGap[] = [];
  if (semClasse.length > 0) {
    gaps.push({
      key: "sem_classificacao",
      message: "Há lançamentos sem classificação (no A classificar ou em subcentro sem comportamento ou natureza).",
      count: semClasse.length,
      total: reais(semClasseCent),
    });
  }
  if (receitasSemClasse.length > 0) {
    gaps.push({
      key: "receitas_sem_classificacao",
      message: "Há receitas no Receitas a classificar ou sem centro: confira antes de ler o EBITDA.",
      count: receitasSemClasse.length,
      total: reais(receitasSemClasseCent),
    });
  }
  const estimados = soma((x) => x.itensEstimados);
  if (estimados > 0) {
    gaps.push({ key: "custo_estimado", message: "Itens vendidos com custo estimado ou provisório.", count: estimados });
  }
  const semCusto = soma((x) => x.perdaSemCusto);
  if (semCusto > 0) gaps.push({ key: "perda_sem_custo", message: "Perdas sem custo conhecido, contadas como zero.", count: semCusto });
  if (!deducaoInformada) gaps.push({ key: "deducao_nao_informada", message: "Dedução sobre a venda não informada: as linhas seguintes saem sem a dedução." });
  if (!regimeInformado) gaps.push({ key: "regime_nao_informado", message: "Regime de impostos não informado: o lucro líquido não é calculado." });
  // O Simples não entra: o tributo dele já está na dedução sobre a venda.
  if (regimeComTributo && tributosCent === 0) {
    gaps.push({
      key: "tributos_nao_lancados",
      message: "Regime com tributo sobre o lucro, mas nenhum tributo lançado no período: o lucro líquido sai sem ele.",
    });
  }

  return {
    scope: ctx.scope,
    from: ctx.from,
    to: ctx.to,
    regime: ctx.regime,
    lines,
    markup: {
      factor: markupFator === null ? null : Math.round(markupFator * 10000) / 10000,
      pct: markupFator === null ? null : pct2((markupFator - 1) * 100),
    },
    gaps,
  };
}
