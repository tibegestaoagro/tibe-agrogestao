import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { reabrirMesFinanceiroAction } from "@/lib/actions/emporio-fechamentos";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/finance/period-closes/:id/reopen  { reason, operation_key? }
 * Reabre um mês fechado. O motivo é obrigatório (até 300 caracteres, regra da action). Mês já reaberto: 409 `JA_REABERTO`.
 * Só Dono e Financeiro com a permissão. Chave repetida devolve o mesmo resultado, 200.
 */

const schema = z.object({
  // O motivo obrigatório é regra da action (`REASON_REQUIRED`): vale também para quem não passa pela rota.
  reason: z.string({ error: "O motivo deve ser um texto." }).nullish(),
  operation_key: chaveDeOperacao.optional(),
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

  const res = await reabrirMesFinanceiroAction(g.db, g.user, {
    close_id: id,
    reason: parsed.data.reason ?? "",
    operation_key: parsed.data.operation_key,
  });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  return apiOk(res.data);
}

export const POST = withApi(POSTHandler);
