import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { lancarDiretoAction } from "@/lib/actions/emporio-lancamento-direto";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao, dataIso } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/direct-entries  lançamento direto (RF-FIN-042): entrada ou saída de dinheiro já liquidada,
 * numa transação só. Financeiro, Gerente geral e Dono (os outros papéis: 403). Wrapper fino: a regra é da action.
 * Chave repetida com o mesmo conteúdo devolve o lançamento gravado com 200.
 */

const schema = z.object({
  operation_key: chaveDeOperacao,
  nature: z.enum(["entrada", "saida"], { error: "Escolha entrada ou saída." }),
  establishment_id: z.string({ error: "Escolha a loja." }),
  occurred_on: dataIso,
  amount: z.number({ error: "Informe um valor positivo válido." }),
  description: z.string({ error: "Informe a descrição." }),
  cost_center_id: z.string({ error: "Escolha o centro de custo." }),
  customer_id: z.string().nullish(),
  supplier_id: z.string().nullish(),
  other_name: z.string().nullish(),
  place: z.object(
    { cash_register_id: z.string().nullish(), bank_account_id: z.string().nullish() },
    { error: "Diga onde o dinheiro entra ou sai." },
  ),
  confirmar_saldo_negativo: z.boolean({ error: "Informe true ou false." }).optional(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await lancarDiretoAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...lancamento } = res.data;
  return apiOk(lancamento, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
