import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { estornarEncontroAction } from "@/lib/actions/emporio-encontro";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/finance/offsets/:id/reverse  { reason, operation_key }
 * estorna o encontro de contas inteiro (os dois tipos): todas as baixas voltam e os títulos reabrem. Chave repetida
 * devolve o estorno gravado com 200. Só Dono e Financeiro.
 */

const schema = z.object({
  operation_key: chaveDeOperacao,
  // O motivo obrigatório é regra da action (`REASON_REQUIRED`): vale também para quem não passa pela rota.
  reason: z.string({ error: "O motivo deve ser um texto." }).nullish(),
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

  const res = await estornarEncontroAction(g.db, g.user, id, { reason: parsed.data.reason ?? "", operation_key: parsed.data.operation_key });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...estorno } = res.data;
  return apiOk(estorno, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
