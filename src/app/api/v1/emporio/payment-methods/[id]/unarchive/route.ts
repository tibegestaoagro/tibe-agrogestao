import { withApi } from "@/lib/route";
import { reativarFormaAction } from "@/lib/actions/emporio-formas-pagamento";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/payment-methods/:id/unarchive  sem corpo: volta desligada se a forma não tem conta. */

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await reativarFormaAction(g.db, g.user, id));
}

export const POST = withApi(POSTHandler);
