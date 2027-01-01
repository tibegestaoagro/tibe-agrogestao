import type { Prisma } from "@/generated/prisma/client";
import { scoped } from "@/lib/prisma";

/**
 * Q698: "a conta aparece na loja". Conta sem linha aparece em todas; com linhas, só nelas.
 * É só visão: não muda para onde o dinheiro vai.
 */

/** O `db` escopado ou a transação. */
type ClientLojas = Pick<Prisma.TransactionClient, "emporioBankAccountStore" | "bankAccount">;

/** Filtro de `BankAccount`: sem linha nenhuma, ou com a linha desta loja. */
export function contaValeNaLojaWhere(lojaId: string) {
  return {
    OR: [{ stores: { none: {} } }, { stores: { some: { establishment_id: lojaId } } }],
  } satisfies Prisma.BankAccountWhereInput;
}

/** Só as contas restritas, com as lojas marcadas. Conta ausente do mapa vale em todas. */
export async function lerLojasDasContas(c: unknown, contaIds?: string[]): Promise<Map<string, Set<string>>> {
  const saida = new Map<string, Set<string>>();
  if (contaIds && contaIds.length === 0) return saida;
  const linhas = await (c as ClientLojas).emporioBankAccountStore.findMany({
    where: contaIds ? { bank_account_id: { in: contaIds } } : {},
    select: { bank_account_id: true, establishment_id: true },
  });
  for (const l of linhas) {
    const lojas = saida.get(l.bank_account_id);
    if (lojas) lojas.add(l.establishment_id);
    else saida.set(l.bank_account_id, new Set([l.establishment_id]));
  }
  return saida;
}

/** Q699: as contas ativas marcadas só para esta loja: as únicas que entram na projeção e na posição dela. */
export async function contasSoDaLoja(c: unknown, lojaId: string): Promise<Set<string>> {
  const contas = await (c as ClientLojas).bankAccount.findMany({
    where: {
      archived_at: null,
      AND: [{ stores: { some: { establishment_id: lojaId } } }, { stores: { every: { establishment_id: lojaId } } }],
    },
    select: { id: true },
  });
  return new Set(contas.map((x) => x.id));
}

/** Substitui as linhas da conta; nulo apaga todas. Quem chama já conferiu que conta e lojas são do tenant. */
export async function gravarLojasDaConta(tx: unknown, contaId: string, storeIds: string[] | null): Promise<void> {
  const c = tx as ClientLojas;
  await c.emporioBankAccountStore.deleteMany({ where: { bank_account_id: contaId } });
  if (storeIds === null) return;
  // Duas gravações juntas não podem virar P2002.
  await c.emporioBankAccountStore.createMany({
    data: [...new Set(storeIds)].map((establishment_id) => scoped({ bank_account_id: contaId, establishment_id })),
    skipDuplicates: true,
  });
}
