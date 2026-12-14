import { lerNumeroBr } from "@/lib/numero-br";

/** "2,5%": o percentual como o brasileiro escreve, de 0 a 2 casas. */
export function percentualBr(n: number): string {
  return `${n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
}

/** O valor para o campo de texto: "2,5". */
export function percentualParaCampo(n: number | null): string {
  return n === null ? "" : n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/**
 * Lê o que a pessoa digitou ("2,5", "2.5", "10%"). Vazio é sem comissão (`null`); o que não é número é `undefined`.
 * A faixa (0 a 100, até 2 casas) é do servidor, que devolve a recusa no campo.
 */
export function lerPercentual(bruto: string): number | null | undefined {
  const t = bruto.replace("%", "").trim();
  if (t === "") return null;
  const n = lerNumeroBr(t);
  return n === null ? undefined : n;
}
