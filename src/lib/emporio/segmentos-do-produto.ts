import type { Prisma } from "@/generated/prisma/client";
import { scoped } from "@/lib/prisma";
import { normalizar } from "@/lib/emporio/dinheiro-telas";

/** A regra única do segmento do produto (Q632 a Q636): filtra onde a pessoa pede e nunca esconde produto. */

export type SegmentoDoProduto = { id: string; name: string; archived: boolean };

/** O `db` escopado ou a transação. */
type ClientSegmentos = Pick<Prisma.TransactionClient, "emporioProductSegment">;

/** D6: o nome como se grava e a chave de unicidade (minúsculas, sem acento). */
export function prepararNome(nome: string): { name: string; name_key: string } {
  const name = nome.trim().replace(/\s+/g, " ");
  return { name, name_key: normalizar(name) };
}

/** D12: o `?segmento=` da tela como o `segment_id` da API. */
export function segmentoDaUrl(segmento: string | undefined): string | undefined {
  if (!segmento) return undefined;
  return segmento === "sem" ? "none" : segmento;
}

/** O vazio do Estoque com o filtro ligado; `filtro` é o `?segmento=` da tela. */
export function fraseDoVazioDoSegmento(filtro: string): string {
  return filtro === "sem" ? "Nenhum produto sem segmento." : "Nenhum produto com esse segmento.";
}

/** Os nomes para o Histórico. */
export function segmentosPorExtenso(lista: { name: string }[]): string {
  return lista.map((s) => s.name).join(", ") || "Sem segmento";
}

/** Filtro de `EmporioProduct`:`"none"` é sem ligação nenhuma, nem com arquivado (D12). */
export function temSegmentoWhere(filtro: string) {
  return (
    filtro === "none" ? { segments: { none: {} } } : { segments: { some: { segment_id: filtro } } }
  ) satisfies Prisma.EmporioProductWhereInput;
}

/** Por nome, arquivados inclusive. Produto ausente do mapa não tem segmento. */
export async function lerSegmentosDosProdutos(
  c: unknown,
  emporioProductIds?: string[],
): Promise<Map<string, SegmentoDoProduto[]>> {
  const saida = new Map<string, SegmentoDoProduto[]>();
  if (emporioProductIds && emporioProductIds.length === 0) return saida;
  const linhas = await (c as ClientSegmentos).emporioProductSegment.findMany({
    where: emporioProductIds ? { emporio_product_id: { in: emporioProductIds } } : {},
    select: { emporio_product_id: true, segment: { select: { id: true, name: true, archived_at: true } } },
  });
  for (const l of linhas) {
    const item = { id: l.segment.id, name: l.segment.name, archived: l.segment.archived_at !== null };
    const lista = saida.get(l.emporio_product_id);
    if (lista) lista.push(item);
    else saida.set(l.emporio_product_id, [item]);
  }
  for (const lista of saida.values()) lista.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return saida;
}

/** D10: substitui as ligações com segmento ativo; as de arquivado ficam. Quem chama já validou os ids. */
export async function gravarSegmentosAtivosDoProduto(
  tx: unknown,
  emporioProductId: string,
  segmentIds: string[],
): Promise<void> {
  const c = tx as ClientSegmentos;
  await c.emporioProductSegment.deleteMany({
    where: { emporio_product_id: emporioProductId, segment: { archived_at: null } },
  });
  if (segmentIds.length === 0) return;
  // Duas gravações juntas do mesmo produto: sem `skipDuplicates`, a segunda estoura P2002.
  await c.emporioProductSegment.createMany({
    data: [...new Set(segmentIds)].map((segment_id) => scoped({ emporio_product_id: emporioProductId, segment_id })),
    skipDuplicates: true,
  });
}
