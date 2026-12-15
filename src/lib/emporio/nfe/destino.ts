/**
 * Meu Empório, Onda B2: para onde a nota manda cada item. A tabela de CFOP fica aqui, fácil de estender (§5.4).
 * Só vale para entrada (primeiro número 1, no estado, ou 2, de fora): o resto não tem sugestão.
 */

export type Destino = "mercadoria" | "despesa" | "bonificacao";

/** Os três últimos números do CFOP, sem o 1 ou 2 da frente. */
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

export function destinoPeloCfop(cfop: string): Destino | null {
  const numeros = String(cfop ?? "").replace(/\D/g, "");
  if (numeros.length !== 4 || (numeros[0] !== "1" && numeros[0] !== "2")) return null;
  return CFOP_PARA_DESTINO[numeros.slice(1)] ?? null;
}
