import { fail } from "@/lib/actions/types";

/**
 * Onda 3 (C168 a C170): arquivar a conta (o antigo "Cancelar") e trazê-la de volta. O que as duas pontas, A pagar e A
 * receber, dividem: as notas e a leitura do motivo.
 */

export const NOTA_ARQUIVADA = "Arquivada: ";
export const NOTA_CANCELADA_ANTIGA = "Cancelada: ";
export const NOTA_VOLTOU_DO_ARQUIVO = "Voltou do arquivo.";
const SEPARADOR = " | ";

/** Junta uma nota nova às notas da conta, como as demais notas do Empório. */
export function juntarNota(notas: string | null, nova: string): string {
  // A barra vertical separa as notas, então a do texto novo vira "/" (C29).
  const limpa = nova.replaceAll("|", "/");
  return notas ? `${notas}${SEPARADOR}${limpa}` : limpa;
}

/** O motivo da última nota `Arquivada: ` ou `Cancelada: ` (a de antes da marca); nulo se não houver. */
export function motivoDoArquivamento(notas: string | null): string | null {
  if (!notas) return null;
  const pedacos = notas.split(SEPARADOR);
  for (let i = pedacos.length - 1; i >= 0; i--) {
    const p = pedacos[i];
    if (p.startsWith(NOTA_ARQUIVADA)) return p.slice(NOTA_ARQUIVADA.length);
    if (p.startsWith(NOTA_CANCELADA_ANTIGA)) return p.slice(NOTA_CANCELADA_ANTIGA.length);
  }
  return null;
}

export const NAO_ARQUIVADA = () => fail("ENTRY_NOT_ARCHIVED", "Esta conta não está arquivada.", 422);
