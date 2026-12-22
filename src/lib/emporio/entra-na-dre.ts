import type { Prisma } from "@/generated/prisma/client";
import type { EmporioCostCenterSystemKey } from "@/generated/prisma/enums";
import { CATEGORIA_TAXAS_CARTAO } from "@/lib/emporio/cartao";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import type { EfeitoNoPeriodo, TenantTx } from "@/lib/emporio/fechamento";

/**
 * Meu Empório, Entrega 7e (C146): UM predicado para "este lançamento entra na DRE pelo vencimento". A leitura da DRE
 * (`fatosDaLoja`) e a guarda do resultado fechado usam o mesmo, para a receita e a despesa não divergirem: o que a DRE
 * conta, a guarda protege. O título ligado a venda (C118) fica de fora: entra pelo `sold_at` da venda.
 */
export const FORA_DE_LANCAMENTO_DA_VENDA: Prisma.FinancialEntryWhereInput[] = [
  { sale_variable_expense: { isNot: null } },
  { category: { in: [CATEGORIA_FRETE, CATEGORIA_TAXAS_CARTAO] }, related_id: { not: null } },
];

/** Os centros de sistema que a DRE não põe em linha nenhuma: já aparecem em outro lugar do quadro ou não são resultado. */
export const CHAVES_FORA_DAS_LINHAS: EmporioCostCenterSystemKey[] = [
  "mercadorias",
  "vendas",
  "acordo",
  "entre_empresas_receber",
  "entre_empresas_pagar",
  "devolucoes",
  "diferenca_caixa_falta",
  "diferenca_caixa_sobra",
  // O gasto da reforma vira CMV na venda da máquina: como despesa aqui, contaria duas vezes.
  "estoque_maquinas_usadas",
];

/**
 * O predicado sem olhar o status. O lançamento sem centro, ou com centro sem chave de sistema, entra: o `OR` explícito
 * é necessário porque `notIn` sobre uma coluna nula descarta a linha em SQL.
 */
const ENTRA_NA_DRE_SEM_O_STATUS: Prisma.FinancialEntryWhereInput = {
  related_module: "emporio",
  establishment_id: { not: null },
  NOT: FORA_DE_LANCAMENTO_DA_VENDA,
  OR: [
    { emporio_cost_center_id: null },
    { emporio_cost_center: { is: { system_key: null } } },
    { emporio_cost_center: { is: { system_key: { notIn: CHAVES_FORA_DAS_LINHAS } } } },
  ],
};

export const ENTRA_NA_DRE_PELO_VENCIMENTO: Prisma.FinancialEntryWhereInput = {
  AND: [ENTRA_NA_DRE_SEM_O_STATUS, { status: { not: "cancelled" } }],
};

/**
 * C147: os efeitos econômicos (mês do vencimento ATUAL, na empresa da loja) dos lançamentos dados que a DRE lê pelo
 * vencimento, receita ou despesa. Quem cria, cancela, estorna ou muda um deles passa o resultado por `guardaDoPeriodo`.
 * Lançamento fora do predicado (cancelado, de venda, de centro fora das linhas, sem loja) não gera efeito.
 *
 * `reabre: true` é para quem TRAZ DE VOLTA um lançamento cancelado (desfazer o acordo): ele só entra na DRE depois da
 * escrita, então o status não pode filtrar. Fora isso, o status vale.
 *
 * Existe ao lado de `efeitosEconomicosDosTitulos` (`emporio-despesas.ts`) por motivo: aquela é de quem edita despesa
 * fixa e conta, e é um superconjunto de propósito (inclui o título de venda, pelo `sold_at`, C118, e o cancelado que o
 * refazer traz de volta). Esta é a estrita, do predicado da DRE, e serve a receber, lançamento direto e acordo.
 */
export async function efeitosEconomicosDosLancamentos(
  tx: TenantTx,
  entryIds: string[],
  field: string,
  opcoes: { reabre?: boolean } = {},
): Promise<EfeitoNoPeriodo[]> {
  if (entryIds.length === 0) return [];
  const linhas = await tx.financialEntry.findMany({
    where: { AND: [opcoes.reabre ? ENTRA_NA_DRE_SEM_O_STATUS : ENTRA_NA_DRE_PELO_VENCIMENTO, { id: { in: entryIds } }] },
    select: { due_date: true, establishment: { select: { company_id: true } } },
  });
  return linhas.flatMap((l) => (l.due_date && l.establishment ? [{ companyId: l.establishment.company_id, data: l.due_date, tipo: "economico" as const, field }] : []));
}
