import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { fail } from "@/lib/actions/types";

/**
 * Entrega 4c-1 (C55): título entre empresas só anda pela devolução. As baixas comuns (pagar, receber, lote, lançamento
 * direto) recusam o título que tem `emporio_counterparty_company_id`, no campo que cada uma usa.
 */

export const FRASE_TITULO_ENTRE_EMPRESAS = "Este título é entre empresas: devolva pela tela Entre empresas.";

/** Nulo quando nenhum dos ids é título entre empresas; senão a recusa 409 `TITULO_ENTRE_EMPRESAS` no `campo`. */
export async function recusaDeTituloEntreEmpresas(
  leitor: TenantPrismaClient | Prisma.TransactionClient,
  ids: readonly string[],
  campo: string,
) {
  const alvos = ids.filter((id): id is string => typeof id === "string" && id.length > 0);
  if (alvos.length === 0) return null;
  const achado = await (leitor as Prisma.TransactionClient).financialEntry.findFirst({
    where: { id: { in: alvos }, emporio_counterparty_company_id: { not: null } },
    select: { id: true },
  });
  return achado ? fail("TITULO_ENTRE_EMPRESAS", FRASE_TITULO_ENTRE_EMPRESAS, 409, campo) : null;
}

export const MOTIVO_DEVOLUCAO_NAO_ESTORNA = "Esta é uma devolução: estorne pela devolução, em Entre empresas.";

/** Verdadeiro quando algum movimento original da transferência carrega uma baixa: é a transferência de uma devolução. */
export async function transferenciaEhDevolucao(leitor: TenantPrismaClient | Prisma.TransactionClient, transferId: string): Promise<boolean> {
  const m = await (leitor as Prisma.TransactionClient).cashMovement.findFirst({
    where: { cash_transfer_id: transferId, origin: "transferencia", reverses_movement_id: null, financial_payment_id: { not: null } },
    select: { id: true },
  });
  return m !== null;
}
