import { withApi } from "@/lib/route";
import { buscarCompraPelaChaveAction } from "@/lib/actions/emporio-notas";
import { chaveDaUrl } from "@/lib/emporio/nfe/chave";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/purchases/by-invoice-key/:chave  acha a compra que a nota gerou, pela chave de acesso.
 * Só lê. Quem pode: quem recebe compra na loja (o Caixa e o Financeiro não).
 */

type Props = { params: Promise<{ chave: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { chave } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await buscarCompraPelaChaveAction(g.db, g.user, chaveDaUrl(chave)));
}

export const GET = withApi(GETHandler);
