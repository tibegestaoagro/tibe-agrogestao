import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { chequeRepassadoVoltouAction } from "@/lib/actions/emporio-caixa";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/checks/:id/supplier-return  { reason }: o fornecedor devolveu o cheque repassado. A conta do
 * fornecedor volta a aberta e a dívida do cliente volta, sem mexer em caixa nem em conta (a action exige gestor da loja ou Financeiro, permissão `dinheiro`).
 */

const schema = z.object({
  reason: z.string({ error: "Diga por que o fornecedor devolveu o cheque." }).trim().min(1, "Diga por que o fornecedor devolveu o cheque."),
  operation_key: z.string().nullish(),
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

  return respostaDaAction(await chequeRepassadoVoltouAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
