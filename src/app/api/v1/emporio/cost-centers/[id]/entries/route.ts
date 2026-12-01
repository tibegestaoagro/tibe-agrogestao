import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lancamentosDoCentroAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, queryComoObjeto, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/cost-centers/:id/entries  ?cursor=  os lançamentos do centro (com cancelados), 50 por página. */

const querySchema = z.object({ cursor: z.string().optional() });

type Props = { params: Promise<{ id: string }> };

async function GETHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;

  const parsed = querySchema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await lancamentosDoCentroAction(g.db, g.user, id, parsed.data));
}

export const GET = withApi(GETHandler);
