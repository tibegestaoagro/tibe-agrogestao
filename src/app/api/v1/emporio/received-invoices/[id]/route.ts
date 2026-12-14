import { withApi } from "@/lib/route";
import { lerNotaAction } from "@/lib/actions/emporio-notas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/received-invoices/:id  a nota com itens e duplicatas (nunca o XML).
 * Quem pode: Dono, Gerente geral e Financeiro.
 */

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerNotaAction(g.db, g.user, id));
}

export const GET = withApi(GETHandler);
