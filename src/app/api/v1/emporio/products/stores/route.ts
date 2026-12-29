import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { definirLojasDosProdutosAction } from "@/lib/actions/emporio-produto-lojas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * PUT /api/v1/emporio/products/stores: `{ product_ids, store_ids }`, com `store_ids` nulo para todas as lojas.
 * Responde `{ changed, refused }`.
 */

const lojas = "Marque pelo menos uma loja, ou escolha Todas as lojas.";

const schema = z.object({
  product_ids: z.array(z.string(), { error: "Escolha pelo menos um produto." }),
  store_ids: z.array(z.string(), { error: lojas }).nullable(),
});

async function PUTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await definirLojasDosProdutosAction(g.db, g.user, parsed.data));
}

export const PUT = withApi(PUTHandler);
