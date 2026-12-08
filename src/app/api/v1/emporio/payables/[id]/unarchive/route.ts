import { withApi } from "@/lib/route";
import { desarquivarContaAction } from "@/lib/actions/emporio-despesas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/payables/:id/unarchive  traz de volta a conta arquivada (sem corpo): mesma permissão do arquivar. */

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  return respostaDaAction(await desarquivarContaAction(g.db, g.user, id));
}

export const POST = withApi(POSTHandler);
