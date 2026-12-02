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
  /** O valor lido (em texto) de uma célula de Código ou Código pai que NÃO era texto no arquivo (número ou data). */
  nao_texto?: { codigo?: string; codigo_pai?: string };
};

/** B2: número ou data em Código perde o zero à esquerda ("01" vira 1) ou some; a linha é recusada, nunca adivinhada. */
export function erroDeCelulaNaoTexto(l: LinhaDaPlanilha): string | null {
  const nt = l.nao_texto;
  if (nt?.codigo !== undefined) return `Linha ${l.linha}: a coluna Código precisa estar formatada como texto (o valor lido foi ${nt.codigo}).`;
  if (nt?.codigo_pai !== undefined) return `Linha ${l.linha}: a coluna Código pai precisa estar formatada como texto (o valor lido foi ${nt.codigo_pai}).`;
  return null;
}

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

type CampoDaPlanilha = keyof Omit<LinhaDaPlanilha, "linha">;

const COLUNAS: Record<string, CampoDaPlanilha> = {
  codigo: "codigo",
  "codigo pai": "codigo_pai",
  nivel: "nivel",
  descricao: "descricao",
  "aceita despesa": "aceita_despesa",
  comportamento: "comportamento",
  natureza: "natureza",
  recorrencia: "recorrencia",
  "efeito financeiro": "efeito_financeiro",
};
const OBRIGATORIAS = ["codigo", "codigo_pai", "descricao"] as const;
const NOME_DA_COLUNA: Record<string, string> = { codigo: "Código", codigo_pai: "Código pai", descricao: "Descrição" };
const LINHAS_PARA_ACHAR_O_CABECALHO = 10;

/** C65: acha as colunas pelo NOME do cabeçalho (sem acento, sem caixa). Colunas desconhecidas ficam de fora. */
export function detectarColunas(cabecalho: unknown[]): Partial<Record<CampoDaPlanilha, number>> {
  const achadas: Partial<Record<CampoDaPlanilha, number>> = {};
  cabecalho.forEach((c, i) => {
    const campo = COLUNAS[normalizarTexto(c)];
    if (campo && achadas[campo] === undefined) achadas[campo] = i;
  });
  return achadas;
}

const celulaEmTexto = (v: unknown): string | undefined => {
  if (v === null || v === undefined || v instanceof Date) return undefined;
  const t = String(v).trim();
  return t === "" ? undefined : t;
};

/**
 * C65: a primeira aba cujo cabeçalho tem Código e Descrição. Devolve as linhas (com o número no arquivo)
 * ou a frase do que faltou. Linha sem Código e sem Descrição é pulada.
 */
export function lerLinhasDasAbas(
  abas: { sheet: string; data: unknown[][] }[],
): { ok: true; linhas: LinhaDaPlanilha[] } | { ok: false; message: string } {
  for (const aba of abas) {
    const limite = Math.min(aba.data.length, LINHAS_PARA_ACHAR_O_CABECALHO);
    for (let h = 0; h < limite; h++) {
      const cols = detectarColunas(aba.data[h]);
      if (cols.codigo === undefined || cols.descricao === undefined) continue;
      const faltando = OBRIGATORIAS.filter((c) => cols[c] === undefined).map((c) => NOME_DA_COLUNA[c]);
      if (faltando.length > 0) {
        return { ok: false, message: `A aba ${aba.sheet} não tem a coluna ${faltando.join(", ")}.` };
      }
      const linhas: LinhaDaPlanilha[] = [];
      for (let i = h + 1; i < aba.data.length; i++) {
        const l: LinhaDaPlanilha = { linha: i + 1 };
        for (const [campo, idx] of Object.entries(cols) as [CampoDaPlanilha, number][]) {
          const bruto = aba.data[i][idx];
          if ((campo === "codigo" || campo === "codigo_pai") && bruto !== null && bruto !== undefined && typeof bruto !== "string") {
            const lido = bruto instanceof Date && !Number.isNaN(bruto.getTime()) ? bruto.toISOString().slice(0, 10) : String(bruto).trim();
            if (lido !== "") {
              l[campo] = lido;
              l.nao_texto = { ...l.nao_texto, [campo]: lido };
            }
            continue;
          }
          const t = celulaEmTexto(bruto);
          if (t !== undefined) l[campo] = t;
        }
        if (l.codigo === undefined && l.descricao === undefined) continue;
        linhas.push(l);
      }
      return { ok: true, linhas };
    }
  }
  return { ok: false, message: "Não achei uma aba com as colunas Código e Descrição." };
}
