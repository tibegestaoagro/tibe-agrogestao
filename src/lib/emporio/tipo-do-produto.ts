/**
 * O tipo do produto do Empório (Q710, Q713): a única leitura é `kind`.
 * `is_supply` só é gravado junto, para o código anterior num rollback.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { ActionFail } from "@/lib/emporio/maquina";
import { delegates } from "@/lib/prisma-delegates";

export type TipoDoProduto = "venda" | "materia_prima" | "uso_consumo";

export const TIPOS_DO_PRODUTO = ["venda", "materia_prima", "uso_consumo"] as const satisfies readonly TipoDoProduto[];

export const NOME_DO_TIPO: Record<TipoDoProduto, string> = {
  venda: "Venda",
  materia_prima: "Matéria-prima",
  uso_consumo: "Uso e consumo",
};

export const SO_DE_VENDA = { kind: "venda" } satisfies Prisma.EmporioProductWhereInput;
export const NAO_E_USO_E_CONSUMO = { kind: { not: "uso_consumo" } } satisfies Prisma.EmporioProductWhereInput;
export const SO_USO_E_CONSUMO = { kind: "uso_consumo" } satisfies Prisma.EmporioProductWhereInput;

/** O valor gravado em `is_supply`. */
export function ehInsumo(kind: TipoDoProduto): boolean {
  return kind !== "venda";
}

/** Como `recusaSeMaquina`: a recusa do primeiro produto de uso e consumo da lista, com o nome dele. */
export async function recusaSeUsoEConsumo(
  c: unknown,
  emporioProductIds: string[],
  recusa: (nome: string) => ActionFail,
): Promise<ActionFail | null> {
  if (emporioProductIds.length === 0) return null;
  const achado = await delegates(c).emporioProduct.findFirst({
    where: { id: { in: emporioProductIds }, ...SO_USO_E_CONSUMO },
    select: { product: { select: { name: true } } },
  });
  return achado ? recusa(achado.product.name) : null;
}
