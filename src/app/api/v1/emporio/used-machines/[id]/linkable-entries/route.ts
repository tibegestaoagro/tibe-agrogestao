import { withApi } from "@/lib/route";
import { listarContasParaLigarAction } from "@/lib/actions/emporio-maquinas-custos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/used-machines/:id/linkable-entries  ?q=  as contas que dá para ligar à máquina (até 50). */

type Props = { params: Promise<{ id: string }> };

async function GETHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const q = new URL(request.url).searchParams.get("q") ?? undefined;
  return respostaDaAction(await listarContasParaLigarAction(g.db, g.user, id, q));
}

export const GET = withApi(GETHandler);
