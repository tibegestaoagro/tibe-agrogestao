import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { estornarBaixaAction } from "@/lib/actions/emporio-estornos";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/payments/:id/reverse  estorna uma baixa (inteira, ou `amount`) sem apagá-la: Financeiro,
 * Gerente geral e Dono (os outros papéis: 403). Chave repetida devolve o estorno gravado com 200.
 */

const schema = z.object({
  operation_key: chaveDeOperacao,
  // O motivo obrigatório é regra da action (`REASON_REQUIRED`): vale também para quem não passa pela rota.
  reason: z.string({ error: "O motivo deve ser um texto." }).nullish(),
  amount: z.number({ error: "Informe o valor do estorno." }).optional(),
  occurred_on: z.string({ error: "Informe uma data válida." }).nullish(),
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

  const res = await estornarBaixaAction(g.db, g.user, id, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...estorno } = res.data;
  return apiOk(estorno, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
