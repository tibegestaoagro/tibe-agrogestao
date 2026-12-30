import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { definirSegmentosDosProdutosAction } from "@/lib/actions/emporio-segmentos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PUT /api/v1/emporio/products/segments: `{ product_ids, add_segment_ids, remove_segment_ids }`; responde `{ changed }`. */

const marcacao = "Marque o que acrescentar ou o que tirar.";

const schema = z.object({
  product_ids: z.array(z.string(), { error: "Escolha pelo menos um produto." }),
  add_segment_ids: z.array(z.string(), { error: marcacao }),
  remove_segment_ids: z.array(z.string(), { error: marcacao }),
});

async function PUTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await definirSegmentosDosProdutosAction(g.db, g.user, parsed.data));
}

export const PUT = withApi(PUTHandler);
