import { withApi } from "@/lib/route";
import { desfazerCustoAction } from "@/lib/actions/emporio-maquinas-custos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** DELETE /api/v1/emporio/used-machines/:id/costs/:costId  desfaz o lançamento (a linha fica, marcada como desfeita). */

type Props = { params: Promise<{ id: string; costId: string }> };

async function DELETEHandler(_request: Request, props: Props) {
  const { id, costId } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await desfazerCustoAction(g.db, g.user, id, costId));
}

export const DELETE = withApi(DELETEHandler);
