import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { lancarCustoAction, ligarContaAction, type LancarCustoInput, type LigarContaInput } from "@/lib/actions/emporio-maquinas-custos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/used-machines/:id/costs  lança um custo de reforma: peça do estoque ou conta nova.
 * Com `financial_entry_id`, liga uma conta que já existe (sem chave de operação).
 */

const data = (mensagem: string) =>
  z
    .string({ error: mensagem })
    .refine((v) => !Number.isNaN(Date.parse(v)), mensagem)
    .transform((v) => new Date(v));

const schema = z.object({
  operation_key: z.string({ error: "Falta a chave da operação." }).nullish(),
  kind: z.string({ error: "Escolha o que é este custo." }),
  description: z.string({ error: "Informe a descrição em texto." }).nullish(),
  occurred_at: data("Informe uma data válida.").nullish(),
  product_id: z.string({ error: "Escolha a peça." }).nullish(),
  presentation_id: z.string({ error: "Escolha a apresentação." }).nullish(),
  quantity: z.number({ error: "Informe a quantidade em números." }).nullish(),
  base_unit: z.string({ error: "Unidade inválida. Recarregue a tela." }).nullish(),
  supplier_id: z.string({ error: "Escolha o fornecedor." }).nullish(),
  amount: z.number({ error: "Informe o valor em números." }).nullish(),
  due_date: data("Informe o vencimento.").nullish(),
  financial_entry_id: z.string({ error: "Escolha a conta." }).nullish(),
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

  // Nulo vale como ausente: a action distingue só o que veio.
  const d = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== null)) as unknown;
  const res =
    parsed.data.financial_entry_id != null
      ? await ligarContaAction(g.db, g.user, id, d as LigarContaInput)
      : await lancarCustoAction(g.db, g.user, id, d as LancarCustoInput);
  return respostaDaAction(res, 201);
}

export const POST = withApi(POSTHandler);
