import type { Prisma } from "@/generated/prisma/client";
import { fail, type ActionResult } from "@/lib/actions/types";
import { formatarNumero } from "@/lib/emporio/numeracao";

/**
 * Entrega 4c-2 (C86): a trava dos cancelamentos. Fica num arquivo-folha para venda, compra e contas a importarem sem
 * ciclo com `emporio-encontro.ts` (que importa todas elas); a action reexporta os dois nomes.
 */

/**
 * O encontro vivo (não estornado) a que algum dos títulos pertence, pela baixa positiva ainda viva de uma liquidação
 * do encontro. Os cancelamentos de venda, compra e conta recusam `TEM_ENCONTRO` com ele.
 */
export async function encontroVivoDosTitulos(tx: object, entryIds: string[]): Promise<{ number: number } | null> {
  if (entryIds.length === 0) return null;
  const p = await (tx as Prisma.TransactionClient).financialPayment.findFirst({
    where: { entry_id: { in: entryIds }, amount: { gt: 0 }, reversed_at: null, settlement: { offset: { reversed_at: null } } },
    select: { settlement: { select: { offset: { select: { number: true } } } } },
    orderBy: { created_at: "asc" },
  });
  const numero = p?.settlement?.offset?.number;
  return numero === undefined ? null : { number: numero };
}

export const recusaTemEncontro = (numero: number, field: string): ActionResult<never> =>
  fail("TEM_ENCONTRO", `Este título está no encontro de contas nº ${formatarNumero(numero)}: estorne o encontro antes.`, 409, field);
