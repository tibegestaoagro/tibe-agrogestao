import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { estornarTransferenciaEntreEmpresasAction } from "@/lib/actions/emporio-entre-empresas";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/finance/intercompany/transfers/:id/reverse  { reason, operation_key, confirmar_saldo_negativo? }
 * estorna a transferência entre empresas e cancela os dois títulos. Recusa (`TEM_DEVOLUCAO`) se já houve devolução.
 * Chave repetida devolve o estorno gravado com 200. Só Dono e Financeiro.
 */

const schema = z.object({
  operation_key: chaveDeOperacao,
  // O motivo obrigatório é regra da action (`REASON_REQUIRED`): vale também para quem não passa pela rota.
  reason: z.string({ error: "O motivo deve ser um texto." }).nullish(),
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

  const res = await estornarTransferenciaEntreEmpresasAction(g.db, g.user, id, {
    reason: parsed.data.reason ?? "",
    operation_key: parsed.data.operation_key,
    confirmar_saldo_negativo: parsed.data.confirmar_saldo_negativo,
  });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...estorno } = res.data;
  return apiOk(estorno, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
