import type { Prisma } from "@/generated/prisma/client";
import { scoped } from "@/lib/prisma";

/**
 * A regra única de "o produto vale na loja" (Q638, Q639): produto sem linha vale em todas; com linhas, só nelas.
 * Loja arquivada não tem tratamento próprio: a regra já a deixa fora das lojas ativas.
 */

/** O `db` escopado ou a transação. */
type ClientLojas = Pick<Prisma.TransactionClient, "emporioProductStore">;

/** Filtro de `EmporioProduct`: sem linha nenhuma, ou com a linha desta loja. */
export function valeNaLojaWhere(lojaId: string) {
  return {
    OR: [{ stores: { none: {} } }, { stores: { some: { establishment_id: lojaId } } }],
  } satisfies Prisma.EmporioProductWhereInput;
}

/** Só os produtos restritos, com as lojas marcadas. Produto ausente do mapa vale em todas. */
export async function lerLojasDosProdutos(c: unknown, emporioProductIds?: string[]): Promise<Map<string, Set<string>>> {
  const saida = new Map<string, Set<string>>();
  if (emporioProductIds && emporioProductIds.length === 0) return saida;
  const linhas = await (c as ClientLojas).emporioProductStore.findMany({
    where: emporioProductIds ? { emporio_product_id: { in: emporioProductIds } } : {},
    select: { emporio_product_id: true, establishment_id: true },
  });
  for (const l of linhas) {
    const lojas = saida.get(l.emporio_product_id);
    if (lojas) lojas.add(l.establishment_id);
    else saida.set(l.emporio_product_id, new Set([l.establishment_id]));
  }
  return saida;
}

export function valeNaLoja(restritos: Map<string, Set<string>>, emporioProductId: string, lojaId: string): boolean {
  const lojas = restritos.get(emporioProductId);
  return !lojas || lojas.has(lojaId);
}

/** Substitui as linhas do produto; nulo apaga todas. Quem chama já conferiu que produto e lojas são do tenant. */
export async function gravarLojasDoProduto(
  tx: unknown,
  emporioProductId: string,
  storeIds: string[] | null,
): Promise<void> {
  const c = tx as ClientLojas;
  await c.emporioProductStore.deleteMany({ where: { emporio_product_id: emporioProductId } });
  if (storeIds === null) return;
  // Duas gravações juntas: o conflito vira falha de serialização, que a transação repete, e não P2002.
  await c.emporioProductStore.createMany({
    data: [...new Set(storeIds)].map((establishment_id) =>
      scoped({ emporio_product_id: emporioProductId, establishment_id }),
    ),
    skipDuplicates: true,
  });
}
