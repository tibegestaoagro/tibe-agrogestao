import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarSegmentoAction } from "@/lib/actions/emporio-segmentos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PATCH /api/v1/emporio/segments/:id: `{ name?, archived? }`. */

const schema = z.object({
  name: z.string({ error: "Informe o nome do segmento." }).optional(),
  archived: z.boolean({ error: "Informe se é para arquivar ou desarquivar." }).optional(),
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

  return respostaDaAction(await editarSegmentoAction(g.db, g.user, id, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
