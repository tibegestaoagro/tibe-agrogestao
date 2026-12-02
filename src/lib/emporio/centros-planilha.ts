/**
 * C65 a C68: a tradução do texto cru da planilha de centros de custo. Puro, sem Prisma: a suíte testa
 * cada valor sem banco, e a action usa a mesma função na prévia e na gravação.
 */

export type LinhaDaPlanilha = {
  /** O número da linha no arquivo (a frase da recusa a cita). */
  linha: number;
  codigo?: string;
  codigo_pai?: string;
  nivel?: string;
  descricao?: string;
  aceita_despesa?: string;
  comportamento?: string;
  natureza?: string;
  recorrencia?: string;
  efeito_financeiro?: string;
};

export type ValoresDaLinha = {
  behavior: "fixo" | "variavel" | null;
  nature: "operacional" | "financeira" | "tributaria_resultado" | null;
  recurring: boolean | null;
  cash: boolean | null;
};

/** C68 (Q423): o código da planilha que corresponde a um nó de sistema do Empório. */
export const NOS_DE_SISTEMA_DA_PLANILHA: Record<string, "frete" | "taxas_cartao" | "tarifas_bancarias" | "antecipacao"> = {
  "04.01.01": "frete",
  "09.01.04": "taxas_cartao",
  "09.01.01": "tarifas_bancarias",
  "09.02.05": "antecipacao",
};

/** Sem acento, sem caixa, espaços das pontas e do meio normalizados. */
export function normalizarTexto(v: unknown): string {
  if (typeof v !== "string") return "";
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

type Tabela<T> = { coluna: string; aceitos: string; mapa: Record<string, T>; vazio: T };

const COMPORTAMENTO: Tabela<ValoresDaLinha["behavior"]> = {
  coluna: "Comportamento",
  aceitos: "Fixa, Variável ou A validar",
  mapa: { fixa: "fixo", fixo: "fixo", variavel: "variavel", "a validar": null },
  vazio: null,
};
const NATUREZA: Tabela<ValoresDaLinha["nature"]> = {
  coluna: "Natureza",
  aceitos: "Operacional, Financeira ou Tributária sobre resultado",
  mapa: { operacional: "operacional", financeira: "financeira", "tributaria sobre resultado": "tributaria_resultado" },
  vazio: null,
};
const RECORRENCIA: Tabela<boolean | null> = {
  coluna: "Recorrência",
  aceitos: "Recorrente ou Não recorrente",
  mapa: { recorrente: true, "nao recorrente": false },
  vazio: null,
};
const EFEITO: Tabela<boolean | null> = {
  coluna: "Efeito financeiro",
  aceitos: "Com desembolso, Sem desembolso ou A validar",
  mapa: { "com desembolso": true, "sem desembolso": false, "a validar": null },
  vazio: null,
};

function traduzir<T>(t: Tabela<T>, bruto: string | undefined, linha: number, erros: string[]): T {
  const n = normalizarTexto(bruto);
  if (n === "") return t.vazio;
  if (Object.prototype.hasOwnProperty.call(t.mapa, n)) return t.mapa[n];
  erros.push(`Linha ${linha}: ${t.coluna} '${String(bruto).trim()}' não é um valor aceito (use ${t.aceitos}).`);
  return t.vazio;
}

/** Traduz as quatro colunas de classificação; cada valor fora da lista vira uma frase com a linha, a coluna e o valor. */
export function traduzirLinhaDaPlanilha(l: LinhaDaPlanilha): { valores: ValoresDaLinha; erros: string[] } {
  const erros: string[] = [];
  const valores: ValoresDaLinha = {
    behavior: traduzir(COMPORTAMENTO, l.comportamento, l.linha, erros),
    nature: traduzir(NATUREZA, l.natureza, l.linha, erros),
    recurring: traduzir(RECORRENCIA, l.recorrencia, l.linha, erros),
    cash: traduzir(EFEITO, l.efeito_financeiro, l.linha, erros),
  };
  return { valores, erros };
}
