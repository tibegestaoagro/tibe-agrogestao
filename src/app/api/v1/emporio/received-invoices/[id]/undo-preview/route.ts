import { withApi } from "@/lib/route";
import { lerPreviaDaCorrecaoAction } from "@/lib/actions/emporio-notas-desfazer";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/received-invoices/:id/undo-preview  o dinheiro que volta se o lançamento for corrigido (Q557). */

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerPreviaDaCorrecaoAction(g.db, g.user, id));
}

export const GET = withApi(GETHandler);
