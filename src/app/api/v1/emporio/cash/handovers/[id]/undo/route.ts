import { apiError, apiOk } from "@/lib/api";
import { withApi } from "@/lib/route";
import { desfazerSangriaAction } from "@/lib/actions/emporio-turno";
import { guardEmporio } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/cash/handovers/:id/undo  desfaz a sangria com o turno aberto (Q703). Sem corpo. */

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const res = await desfazerSangriaAction(g.db, g.user, id);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field);
  const { replayed: _replayed, ...entrega } = res.data;
  return apiOk(entrega);
}

export const POST = withApi(POSTHandler);
