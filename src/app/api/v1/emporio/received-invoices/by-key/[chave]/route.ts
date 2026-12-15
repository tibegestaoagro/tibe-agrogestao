import { withApi } from "@/lib/route";
import { buscarNotaPelaChaveAction } from "@/lib/actions/emporio-notas";
import { chaveDaUrl } from "@/lib/emporio/nfe/chave";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/received-invoices/by-key/:chave  acha a nota pela chave de acesso (bipada ou digitada).
 * Só lê. Quem pode: Dono, Gerente geral e Financeiro.
 */

type Props = { params: Promise<{ chave: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { chave } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await buscarNotaPelaChaveAction(g.db, g.user, chaveDaUrl(chave)));
}

export const GET = withApi(GETHandler);
