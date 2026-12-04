import type { Prisma } from "@/generated/prisma/client";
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

export const ENTRA_NA_DRE_PELO_VENCIMENTO: Prisma.FinancialEntryWhereInput = {
  related_module: "emporio",
  status: { not: "cancelled" },
  establishment_id: { not: null },
  NOT: FORA_DE_LANCAMENTO_DA_VENDA,
};

/**
 * C147: os efeitos econômicos (mês do vencimento ATUAL, na empresa da loja) dos lançamentos dados que a DRE lê pelo
 * vencimento, receita ou despesa. Quem cria, cancela, estorna ou muda um deles passa o resultado por `guardaDoPeriodo`.
 * Lançamento fora do predicado (cancelado, de venda, sem loja) não gera efeito.
 */
export async function efeitosEconomicosDosLancamentos(tx: TenantTx, entryIds: string[], field: string): Promise<EfeitoNoPeriodo[]> {
  if (entryIds.length === 0) return [];
  const linhas = await tx.financialEntry.findMany({
    where: { AND: [ENTRA_NA_DRE_PELO_VENCIMENTO, { id: { in: entryIds } }] },
    select: { due_date: true, establishment: { select: { company_id: true } } },
  });
  return linhas.flatMap((l) => (l.due_date && l.establishment ? [{ companyId: l.establishment.company_id, data: l.due_date, tipo: "economico" as const, field }] : []));
}
