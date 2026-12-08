import { withApi } from "@/lib/route";
import { listarGavetasDeDestinoAction } from "@/lib/actions/emporio-turno";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/cash/sessions/:id/drawer-targets  os turnos abertos dos outros caixas da mesma empresa, para escolher a gaveta de destino. */

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarGavetasDeDestinoAction(g.db, g.user, id));
}

export const GET = withApi(GETHandler);
