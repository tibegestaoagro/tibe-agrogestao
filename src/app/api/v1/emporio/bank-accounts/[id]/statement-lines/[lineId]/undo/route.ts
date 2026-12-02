import { withApi } from "@/lib/route";
import { desfazerParAction } from "@/lib/actions/emporio-conciliacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/bank-accounts/:id/statement-lines/:lineId/undo
 * Desfaz o par da linha casada (o carimbo vindo do OFX sai; o manual não) ou devolve a ignorada a aberta.
 * Quem pode: Dono, Gerente geral e Financeiro.
 */

type Props = { params: Promise<{ id: string; lineId: string }> };

async function POSTHandler(_request: Request, props: Props) {
  const { id, lineId } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await desfazerParAction(g.db, g.user, id, lineId));
}

export const POST = withApi(POSTHandler);
