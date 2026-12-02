import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarCentroAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * PATCH /api/v1/emporio/cost-centers/:id  { name?, description?, code_label? }
 * O `code` nunca muda: se vier no corpo, o schema o descarta (chave desconhecida é removida).
 */

const schema = z.object({
  name: z.string({ error: "Dê um nome ao centro de custo." }).trim().min(1, "Dê um nome ao centro de custo.").optional(),
  description: z.string().nullish(),
  code_label: z.string().nullish(),
});

type Props = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await editarCentroAction(g.db, g.user, id, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
