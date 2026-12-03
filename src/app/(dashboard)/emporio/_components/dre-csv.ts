import type { DreView } from "@/lib/emporio/dre";

const NAO_INFORMADO = "não informado";

/** Número para planilha em português: sem milhar, decimal com vírgula. */
const numeroDeCsv = (n: number) => n.toFixed(2).replace(".", ",");

/** Campo com `;`, aspas ou quebra de linha vai entre aspas, com as aspas dobradas. */
function campo(texto: string): string {
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/**
 * O CSV da DRE: uma linha por linha da DRE (rótulo, valor e percentual), com os subcentros logo abaixo, recuados.
 * Separador `;` e decimal com vírgula, como o Excel em português abre. Valor ausente sai "não informado", nunca 0,00.
 * Começa com o BOM para o Excel ler os acentos.
 */
export function csvDaDre(view: DreView): string {
  const linhas: string[] = [["Linha", "Valor", "Percentual"].map(campo).join(";")];
  for (const l of view.lines) {
    const rotulo = l.sem_deducoes ? `${l.label} (sem a dedução)` : l.label;
    linhas.push([rotulo, l.amount === null ? NAO_INFORMADO : numeroDeCsv(l.amount), l.pct === null ? "" : numeroDeCsv(l.pct)].map(campo).join(";"));
    for (const c of l.cost_centers ?? []) {
      const nome = c.parent_name ? `    ${c.parent_name} > ${c.name}` : `    ${c.name}`;
      linhas.push([nome, numeroDeCsv(c.amount), ""].map(campo).join(";"));
    }
  }
  return `﻿${linhas.join("\r\n")}\r\n`;
}
