/**
 * Fora do componente client de propósito: uma constante exportada de um
 * arquivo "use client" chega ao servidor como referência, e `FUNCAO_ROTULO[x]`
 * na página devolveria `undefined`.
 */
export type FuncaoDaEquipe = "gerente_geral" | "financeiro" | "fiscal" | "administrativo" | "gestor" | "vendedor" | "caixa";

export const FUNCAO_ROTULO: Record<FuncaoDaEquipe, string> = {
  gerente_geral: "Gerente geral",
  financeiro: "Financeiro",
  fiscal: "Fiscal",
  administrativo: "Administrativo",
  gestor: "Gestor",
  vendedor: "Vendedor",
  caixa: "Caixa",
};

/** Funções que valem para todas as lojas e não escolhem loja. */
export const FUNCAO_DE_TODAS_AS_LOJAS: readonly FuncaoDaEquipe[] = ["gerente_geral", "financeiro", "fiscal", "administrativo"];

export const FUNCAO_DESCRICAO: Partial<Record<FuncaoDaEquipe, string>> = {
  financeiro:
    "Cuida do dinheiro de todas as lojas: paga, recebe, concilia e cobra. Não vende nem mexe em catálogo ou equipe.",
  fiscal:
    "Dá entrada nas notas recebidas e nas compras, lança contas a pagar e cadastra fornecedores e produtos. Consulta vendas e orçamentos. Não paga, não recebe e não vê o caixa.",
  administrativo:
    "Vende, faz orçamento, dá entrada em notas e compras, lança contas a pagar, consulta o fiado e opera o caixa da loja. Não paga contas e não vê saldos de banco, o dinheiro da gerência nem relatórios.",
};
