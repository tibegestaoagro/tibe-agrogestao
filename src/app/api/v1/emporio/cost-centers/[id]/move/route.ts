import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { moverCentroAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/cost-centers/:id/move  { parent_id }: leva os descendentes e vai ao fim dos irmãos. */

const schema = z.object({
  parent_id: z.string({ error: "Escolha para onde mover." }).min(1, "Escolha para onde mover."),
});

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await moverCentroAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
