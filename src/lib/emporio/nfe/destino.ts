/**
 * Meu Empório, Onda B2: para onde a nota manda cada item. A tabela de CFOP fica aqui, fácil de estender (§5.4).
 * Vale para a entrada (primeiro número 1, no estado, ou 2, de fora) e, desde a Q502, para a saída (5, no
 * estado, ou 6, de fora): o XML que o fornecedor emite traz o CFOP DELE, de saída, e é esse que chega aqui.
 * O resto não tem sugestão.
 */

export type Destino = "mercadoria" | "despesa" | "bonificacao";

/** Os três últimos números do CFOP de entrada, sem o 1 ou 2 da frente. */
export const CFOP_PARA_DESTINO: Record<string, Destino> = {
  "101": "mercadoria",
  "102": "mercadoria",
  "403": "mercadoria",
  "401": "mercadoria",
  "118": "mercadoria",
  "120": "mercadoria",
  "122": "mercadoria",
  "653": "despesa",
  "407": "despesa",
  "556": "despesa",
  "252": "despesa",
  "253": "despesa",
  "303": "despesa",
  "910": "bonificacao",
};

/** Os três últimos números do CFOP de saída, sem o 5 ou 6 da frente. Tabela própria: não reaproveita a de entrada. */
export const CFOP_DE_SAIDA_PARA_DESTINO: Record<string, Destino> = {
  "101": "mercadoria",
  "102": "mercadoria",
  "401": "mercadoria",
  "403": "mercadoria",
  "405": "mercadoria",
  "910": "bonificacao",
  "653": "despesa",
  "656": "despesa",
  "667": "despesa",
};

export function destinoPeloCfop(cfop: string): Destino | null {
  const numeros = String(cfop ?? "").replace(/\D/g, "");
  if (numeros.length !== 4) return null;
  const fim = numeros.slice(1);
  if (numeros[0] === "1" || numeros[0] === "2") return CFOP_PARA_DESTINO[fim] ?? null;
  if (numeros[0] === "5" || numeros[0] === "6") return CFOP_DE_SAIDA_PARA_DESTINO[fim] ?? null;
  return null;
}
