import { withApi } from "@/lib/route";
import { arquivarEmpresaAction } from "@/lib/actions/emporio-empresas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/companies/:id/archive  sem corpo: só Dono e Gerente geral. */

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await arquivarEmpresaAction(g.db, g.user, id));
}

export const POST = withApi(POSTHandler);
