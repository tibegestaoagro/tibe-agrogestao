import { withApi } from "@/lib/route";
import { lerComprasDoMaterialAction } from "@/lib/actions/emporio-material";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/products/:id/material-purchases: as notas ligadas ao material de uso e consumo (Q723). */

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerComprasDoMaterialAction(g.db, g.user, id));
}

export const GET = withApi(GETHandler);
