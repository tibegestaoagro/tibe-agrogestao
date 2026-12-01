import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { ordenarIrmaosAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PUT /api/v1/emporio/cost-centers/order  { parent_id, ids, operation_key }: regrava a ordem dos irmãos ativos. */

const schema = z.object({
  parent_id: z.string({ error: "Escolha o centro que tem os subcentros." }).min(1, "Escolha o centro que tem os subcentros."),
  ids: z.array(z.string({ error: "Informe a lista dos subcentros na ordem desejada." }), { error: "Informe a lista dos subcentros na ordem desejada." }),
  operation_key: z.string({ error: "Falta a chave da operação." }).trim().min(1, "Falta a chave da operação."),
});

async function PUTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await ordenarIrmaosAction(g.db, g.user, parsed.data));
}

export const PUT = withApi(PUTHandler);
