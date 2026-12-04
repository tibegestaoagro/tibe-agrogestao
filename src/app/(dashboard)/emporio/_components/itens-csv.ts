import type { ResultadoPorItemView } from "@/lib/actions/emporio-itens";

const NAO_INFORMADO = "não informado";

/** Número para planilha em português: sem milhar, decimal com vírgula. */
const numeroDeCsv = (n: number | null, casas = 2) => (n === null ? "" : n.toFixed(casas).replace(".", ","));

/** Campo com `;`, aspas ou quebra de linha vai entre aspas, com as aspas dobradas. */
function campo(texto: string): string {
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/**
 * O CSV do resultado por item: uma linha por item e a linha de total. Separador `;` e decimal com vírgula.
 * A dedução ausente sai "não informado", nunca 0,00. Começa com o BOM para o Excel ler os acentos.
 */
export function csvDosItens(view: ResultadoPorItemView): string {
  const porProduto = view.group_by === "produto";
  const cabecalho = [
    porProduto ? "Produto" : "Categoria",
    "Quantidade",
    "Preço médio",
    "Desconto",
    "Vendido",
    "Deduções",
    "Receita líquida",
    "CMV",
    "Despesa variável",
    "Markup %",
    "Lucro bruto",
    "Contribuição",
    "Margem bruta %",
    "Margem de contribuição %",
    "Participação no vendido %",
    "Participação no lucro bruto %",
    "Participação na contribuição %",
    ...(porProduto ? ["Custo congelado", "Reposição (última compra)", "Data da última compra", "Fornecedor da última compra"] : []),
  ];
  const linhas: string[] = [cabecalho.map(campo).join(";")];
  const comuns = (g: ResultadoPorItemView["total"], nome: string) => [
    nome,
    numeroDeCsv(g.quantity, 3),
    numeroDeCsv(g.preco_medio),
    numeroDeCsv(g.desconto),
    numeroDeCsv(g.vendido),
    g.deducoes === null ? NAO_INFORMADO : numeroDeCsv(g.deducoes),
    g.sem_deducoes ? `${numeroDeCsv(g.receita_liquida)} (sem a dedução)` : numeroDeCsv(g.receita_liquida),
    numeroDeCsv(g.cmv),
    numeroDeCsv(g.variavel),
    numeroDeCsv(g.markup_pct),
    numeroDeCsv(g.lucro_bruto),
    numeroDeCsv(g.contribuicao),
    numeroDeCsv(g.margem_bruta_pct),
    numeroDeCsv(g.margem_contribuicao_pct),
    numeroDeCsv(g.part_vendido_pct),
    numeroDeCsv(g.part_lucro_bruto_pct),
    numeroDeCsv(g.part_contribuicao_pct),
  ];
  for (const i of view.itens) {
    const extra = porProduto
      ? [
          i.unit_cost_frozen == null ? NAO_INFORMADO : numeroDeCsv(i.unit_cost_frozen, 4),
          i.replacement ? numeroDeCsv(i.replacement.unit_cost, 4) : "sem compra",
          i.replacement ? dataBr(i.replacement.date) : "",
          i.replacement?.supplier_name ?? "",
        ]
      : [];
    linhas.push([...comuns(i, i.name), ...extra].map(campo).join(";"));
  }
  linhas.push([...comuns(view.total, "Total"), ...(porProduto ? ["", "", "", ""] : [])].map(campo).join(";"));
  return `﻿${linhas.join("\r\n")}\r\n`;
}
