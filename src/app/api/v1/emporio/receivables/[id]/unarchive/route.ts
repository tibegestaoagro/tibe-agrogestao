import { withApi } from "@/lib/route";
import { desarquivarContaAReceberAction } from "@/lib/actions/emporio-receber";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/receivables/:id/unarchive  traz de volta UMA parcela arquivada (sem corpo): as irmãs seguem arquivadas. */

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  return respostaDaAction(await desarquivarContaAReceberAction(g.db, g.user, id));
}

export const POST = withApi(POSTHandler);
