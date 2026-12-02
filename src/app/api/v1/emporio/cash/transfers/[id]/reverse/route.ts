import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { estornarTransferenciaAction } from "@/lib/actions/emporio-caixa";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/cash/transfers/:id/reverse  { reason, operation_key, confirmar_saldo_negativo? }  estorna a
 * transferência inteira (e a tarifa dela), numa transação só. Chave repetida devolve o estorno gravado com 200.
 */

const schema = z.object({
  operation_key: chaveDeOperacao,
  // O motivo obrigatório é regra da action (`REASON_REQUIRED`): vale também para quem não passa pela rota.
  reason: z.string({ error: "O motivo deve ser um texto." }).nullish(),
  /** Q402: reenviar com `true` depois de `SALDO_NEGATIVO_CONFIRMAR` deixa a conta de destino ficar negativa. */
  confirmar_saldo_negativo: z.boolean({ error: "Informe true ou false." }).optional(),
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

  const res = await estornarTransferenciaAction(g.db, g.user, id, {
    reason: parsed.data.reason ?? "",
    operation_key: parsed.data.operation_key,
    confirmar_saldo_negativo: parsed.data.confirmar_saldo_negativo,
  });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...transferencia } = res.data;
  return apiOk(transferencia, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
