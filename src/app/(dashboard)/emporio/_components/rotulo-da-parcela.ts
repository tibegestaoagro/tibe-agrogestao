import type { TituloAvulsoAReceberView } from "@/lib/actions/emporio-financeiro";

/**
 * "Parcela 2/3" quando o grupo tem mais de uma; conta de parcela única não leva rótulo.
 * Mora fora de `titulos-avulsos-lista.tsx` (um arquivo "use client"): a tela A receber, que é servidor, também a usa,
 * e uma função exportada de arquivo client não pode ser chamada pelo servidor.
 */
export function rotuloDaParcela(t: Pick<TituloAvulsoAReceberView, "installment_no" | "installments">): string | null {
  return t.installments > 1 && t.installment_no !== null ? `Parcela ${t.installment_no}/${t.installments}` : null;
}
