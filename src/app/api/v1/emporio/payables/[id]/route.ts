import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { corrigirDespesaAction } from "@/lib/actions/emporio-despesas";
import { editarContaAvulsaAction } from "@/lib/actions/emporio-conta-editar";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { dataIso } from "@/lib/emporio/venda-schema";

/**
 * PATCH /api/v1/emporio/payables/:id
 * Só `amount`: corrige o valor de uma conta sem pagamento (qualquer origem, menos compra).
 * Com outro campo: edita a conta avulsa pura (Q597). Todos opcionais; a permissão é por campo, na action.
 */

const SEM_VALOR = "Informe o valor da conta.";

const campos = z.object({
  amount: z.number({ error: SEM_VALOR }).optional(),
  description: z.string({ error: "Informe a descrição." }).optional(),
  supplier_id: z.string({ error: "Escolha o fornecedor." }).nullable().optional(),
  other_name: z.string({ error: "Informe o nome de quem recebe." }).nullable().optional(),
  cost_center_id: z.string({ error: "Escolha o centro de custo." }).optional(),
  due_date: dataIso.optional(),
});

// Corpo sem campo nenhum é a correção de valor sem o valor.
const schema = campos.superRefine((c, ctx) => {
  if (Object.values(c).every((v) => v === undefined)) ctx.addIssue({ code: "custom", path: ["amount"], message: SEM_VALOR });
});

type Props = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const { amount, ...outros } = parsed.data;
  if (Object.values(outros).every((v) => v === undefined)) {
    return respostaDaAction(await corrigirDespesaAction(g.db, g.user, id, { amount: amount as number }));
  }
  return respostaDaAction(await editarContaAvulsaAction(g.db, g.user, id, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
