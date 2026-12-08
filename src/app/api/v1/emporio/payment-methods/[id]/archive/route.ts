import { withApi } from "@/lib/route";
import { arquivarFormaAction } from "@/lib/actions/emporio-formas-pagamento";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/payment-methods/:id/archive  sem corpo. */

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await arquivarFormaAction(g.db, g.user, id));
}

export const POST = withApi(POSTHandler);
