import { withApi } from "@/lib/route";
import { estoqueConsolidadoAction } from "@/lib/actions/emporio-estoque";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/stock/consolidated?segment_id=: um saldo por produto, somando as lojas visíveis. */

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const segment_id = new URL(request.url).searchParams.get("segment_id") || undefined;
  return respostaDaAction(await estoqueConsolidadoAction(g.db, g.user, { segment_id }));
}

export const GET = withApi(GETHandler);
