import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { definirTransportadoraDoFreteAction } from "@/lib/actions/emporio-despesas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/** POST /api/v1/emporio/payables/:id/carrier  { operation_key, supplier_id }  define (ou tira, com null) a transportadora de uma conta de frete pendente: Dono e Gerente geral. */

const schema = z.object({
  operation_key: chaveDeOperacao,
  supplier_id: z.string({ error: "Escolha o fornecedor." }).min(1, "Escolha o fornecedor.").nullable(),
});

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await definirTransportadoraDoFreteAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
