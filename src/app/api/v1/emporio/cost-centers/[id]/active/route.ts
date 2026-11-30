import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { definirAtivoAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PUT /api/v1/emporio/cost-centers/:id/active  { active }: inativar leva os descendentes; reativar exige pai ativo. */

const schema = z.object({
  active: z.boolean({ error: "Informe se o centro fica ativo." }),
});

type Props = { params: Promise<{ id: string }> };

async function PUTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await definirAtivoAction(g.db, g.user, id, parsed.data));
}

export const PUT = withApi(PUTHandler);
