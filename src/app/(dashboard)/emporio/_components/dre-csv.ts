import type { DreView } from "@/lib/emporio/dre";
import type { ComparacaoView } from "@/lib/actions/emporio-dre";

const NAO_INFORMADO = "não informado";

/** Número para planilha em português: sem milhar, decimal com vírgula. */
const numeroDeCsv = (n: number) => n.toFixed(2).replace(".", ",");

/** Campo com `;`, aspas ou quebra de linha vai entre aspas, com as aspas dobradas. */
function campo(texto: string): string {
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

const SEM_BASE = "sem base";

/**
 * O CSV da DRE comparada: por linha, o valor da base, o do comparado e as três variações (R$, % e p.p.). Informação
 * ausente sai "não informado" e variação percentual sem base sai "sem base", nunca 0,00 (A17). O rótulo do comparado
 * vem na linha de cima, para a planilha dizer com o que a base foi comparada.
 */
export function csvDaComparacao(c: ComparacaoView): string {
  const semDeducao = new Set(c.base.lines.filter((l) => l.sem_deducoes).map((l) => l.key));
  const valor = (n: number | null) => (n === null ? NAO_INFORMADO : numeroDeCsv(n));
  const pctBase = new Map(c.base.lines.map((l) => [l.key, l.pct]));
  const pctComparado = new Map(c.comparado.lines.map((l) => [l.key, l.pct]));
  const linhas: string[] = [
    [`Comparado com: ${c.comparado_rotulo}`, "", "", "", "", ""].map(campo).join(";"),
    ["Linha", "Base", "Comparado", "Variação R$", "Variação %", "Variação p.p."].map(campo).join(";"),
  ];
  for (const l of c.linhas) {
    const rotulo = semDeducao.has(l.key) ? `${l.label} (sem a dedução)` : l.label;
    const varPct = l.var_pct !== null ? numeroDeCsv(l.var_pct) : l.var_valor === null ? NAO_INFORMADO : SEM_BASE;
    const temPct = pctBase.get(l.key) != null || pctComparado.get(l.key) != null;
    const varPp = l.var_pp !== null ? numeroDeCsv(l.var_pp) : temPct ? NAO_INFORMADO : "";
    linhas.push([rotulo, valor(l.base), valor(l.comparado), valor(l.var_valor), varPct, varPp].map(campo).join(";"));
  }
  if (c.markup_var_pp !== null) {
    linhas.push(["Markup (pct sobre o custo)", "", "", "", "", numeroDeCsv(c.markup_var_pp)].map(campo).join(";"));
  }
  return `﻿${linhas.join("\r\n")}\r\n`;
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
