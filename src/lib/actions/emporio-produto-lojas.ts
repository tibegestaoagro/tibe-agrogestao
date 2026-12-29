import type { TenantPrismaClient } from "@/lib/prisma";
import { delegates } from "@/lib/prisma-delegates";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import {
  RECUSA_QUEM_MUDA_AS_LOJAS,
  podeMudarLojasDoProduto,
  validarLojasPedidas,
  type Ator,
} from "@/lib/actions/emporio-catalogo";
import { lerMovimentos } from "@/lib/actions/emporio-estoque";
import { custoMedio } from "@/lib/emporio/custo-medio";
import { gravarLojasDoProduto, lerLojasDosProdutos } from "@/lib/emporio/lojas-do-produto";
import { recusaSeMaquina, type ActionFail } from "@/lib/emporio/maquina";
import { exigirUma } from "@/lib/emporio/papel";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { runSerializableTenantTransaction } from "@/lib/financial";

/** Meu Empório, produto por loja: a gravação das lojas de um ou de vários produtos (Q642 a Q648). */

const MAXIMO_DE_PRODUTOS = 500;

export type LojaRecusada = {
  emporio_product_id: string;
  product_name: string;
  establishment_id: string;
  establishment_name: string;
  balance: number;
  base_unit: string;
};

/** Q643: nulo (todas) e a lista com todas as lojas são estados diferentes. */
function mesmaLista(a: Set<string> | null, b: Set<string> | null): boolean {
  if (a === null || b === null) return a === b;
  return a.size === b.size && [...a].every((id) => b.has(id));
}

/**
 * `store_ids` nulo = todas as lojas. Cada produto é gravado por si (Q644): o que tem saldo numa loja que sai
 * fica como estava e vai em `refused`, um item por loja bloqueada.
 */
export async function definirLojasDosProdutosAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { product_ids: string[]; store_ids: string[] | null },
): Promise<ActionResult<{ changed: string[]; refused: LojaRecusada[] }>> {
  const neg = await exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"], "editar produto");
  if (neg) return neg;
  if (!(await podeMudarLojasDoProduto(db, ator))) return fail("FORBIDDEN", RECUSA_QUEM_MUDA_AS_LOJAS, 403);

  const enviados: unknown = input.product_ids;
  if (!Array.isArray(enviados) || enviados.length === 0 || !enviados.every((p) => typeof p === "string" && p)) {
    return fail("VALIDATION_ERROR", "Escolha pelo menos um produto.", 422, "product_ids");
  }
  const ids = [...new Set(enviados as string[])];
  if (ids.length > MAXIMO_DE_PRODUTOS) {
    return fail("VALIDATION_ERROR", `Escolha até ${MAXIMO_DE_PRODUTOS} produtos por vez.`, 422, "product_ids");
  }
  let pedido: Set<string> | null = null;
  if (input.store_ids !== null) {
    const lojasPedidas = await validarLojasPedidas(db, input.store_ids);
    if (!lojasPedidas.ok) return lojasPedidas;
    pedido = new Set(lojasPedidas.data);
  }

  const produtos = await db.emporioProduct.findMany({
    where: { id: { in: ids } },
    select: { id: true, product_id: true, base_unit: true, product: { select: { name: true } } },
  });
  if (produtos.length !== ids.length) return fail("NOT_FOUND", "Produto não encontrado.", 404, "product_ids");
  const ehMaquina = await recusaSeMaquina(
    delegates(db),
    ids,
    () =>
      fail(
        "USE_MACHINE_PAGE",
        "Este produto é uma máquina usada: mexa nele pela ficha, em Gestão de Máquinas.",
        422,
        "product_ids",
      ) as ActionFail,
  );
  if (ehMaquina) return ehMaquina;
  produtos.sort((a, b) => a.product.name.localeCompare(b.product.name, "pt-BR"));

  const lojas = await db.establishment.findMany({
    select: { id: true, name: true, allow_negative_stock: true, archived_at: true },
    orderBy: { name: "asc" },
  });
  const ativas = lojas.filter((l) => !l.archived_at).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const nomes = (marcadas: Set<string> | null): string =>
    marcadas === null
      ? "Todas as lojas"
      : lojas
          .filter((l) => marcadas.has(l.id))
          .map((l) => l.name)
          .join(", ");

  // Quem já está com a lista pedida não abre transação; a conferência de dentro dela é a que vale.
  const atuais = await lerLojasDosProdutos(db, ids);
  const changed: string[] = [];
  const refused: LojaRecusada[] = [];
  for (const produto of produtos) {
    if (mesmaLista(atuais.get(produto.id) ?? null, pedido)) continue;
    const nome = produto.product.name;
    const resultado = await runSerializableTenantTransaction(db, async (tx) => {
      const antes = (await lerLojasDosProdutos(tx, [produto.id])).get(produto.id) ?? null;
      if (mesmaLista(antes, pedido)) return { mudou: false, bloqueios: [] as LojaRecusada[] };

      // Q642: o saldo das lojas que saem é lido aqui dentro, para ver o que entrou durante o lote.
      const saem =
        pedido === null ? [] : ativas.filter((l) => (antes === null || antes.has(l.id)) && !pedido.has(l.id));
      const movs = await lerMovimentos(delegates(tx), saem.map((l) => l.id), [produto.product_id]);
      const bloqueios: LojaRecusada[] = [];
      for (const loja of saem) {
        // O mesmo `total_qty` da linha de estoque: o saldo físico da loja, nos dois modos de custo.
        const saldo = custoMedio(movs.filter((m) => m.establishment_id === loja.id)).saldo;
        if (saldo === 0) continue;
        bloqueios.push({
          emporio_product_id: produto.id,
          product_name: nome,
          establishment_id: loja.id,
          establishment_name: loja.name,
          balance: saldo,
          base_unit: produto.base_unit,
        });
      }
      if (bloqueios.length > 0) return { mudou: false, bloqueios };

      await gravarLojasDoProduto(tx, produto.id, pedido === null ? null : [...pedido]);
      await registrarNoHistorico(tx, ator, {
        action: "produto.lojas",
        target_type: "produto",
        target_id: produto.id,
        summary: `Mudou as lojas de ${nome}`,
        changes: [{ campo: "Lojas", antes: nomes(antes), depois: nomes(pedido) }],
      });
      return { mudou: true, bloqueios };
    });
    if (resultado.mudou) changed.push(produto.id);
    refused.push(...resultado.bloqueios);
  }
  return ok({ changed, refused });
}
