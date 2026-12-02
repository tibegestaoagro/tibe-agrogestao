import { withApi } from "@/lib/route";
import { listarSugestoesDeParesAction } from "@/lib/actions/emporio-conciliacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/bank-accounts/:id/statement-lines?de=AAAA-MM-DD&ate=AAAA-MM-DD
 * As linhas abertas do extrato da conta, cada uma com os candidatos do Tibé e a marca `strong`, mais o que o Tibé
 * tem e o banco não mostrou (`unmatched_movements`). Quem pode: Dono, Gerente geral e Financeiro.
 */

type Props = { params: Promise<{ id: string }> };

async function GETHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  return respostaDaAction(await listarSugestoesDeParesAction(g.db, g.user, id, { de: sp.get("de") ?? undefined, ate: sp.get("ate") ?? undefined }));
}

export const GET = withApi(GETHandler);
