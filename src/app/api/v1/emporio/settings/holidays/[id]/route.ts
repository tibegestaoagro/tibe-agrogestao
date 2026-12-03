import { withApi } from "@/lib/route";
import { removerFeriadoAction } from "@/lib/actions/emporio-configuracoes-resultado";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** DELETE /api/v1/emporio/settings/holidays/:id  remove o feriado. Só Dono e Financeiro; inexistente ou de outra conta: 404. */

type Props = { params: Promise<{ id: string }> };

async function DELETEHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await removerFeriadoAction(g.db, g.user, id));
}

export const DELETE = withApi(DELETEHandler);
