import { withApi } from "@/lib/route";
import { arquivarMaquinaAction } from "@/lib/actions/emporio-maquinas-usadas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/used-machines/:id/archive  só cadastro feito por engano: sem compra, sem custo ativo e não
 * vendida. A entrada "já era nossa" é cancelada junto.
 */

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await arquivarMaquinaAction(g.db, g.user, id));
}

export const POST = withApi(POSTHandler);
