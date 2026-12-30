import { withApi } from "@/lib/route";
import { fail } from "@/lib/actions/types";
import { saldoDaLojaAction } from "@/lib/actions/emporio-estoque";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/stock?establishment_id=&segment_id=: saldo de uma loja, por produto. */

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;

  const params = new URL(request.url).searchParams;
  const id = params.get("establishment_id");
  if (!id) {
    return respostaDaAction(fail("VALIDATION_ERROR", "Escolha a loja.", 422, "establishment_id"));
  }
  const segment_id = params.get("segment_id") || undefined;
  return respostaDaAction(await saldoDaLojaAction(g.db, g.user, id, { segment_id }));
}

export const GET = withApi(GETHandler);
