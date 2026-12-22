import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { lancarCustoAction, ligarContaAction, type LancarCustoInput, type LigarContaInput } from "@/lib/actions/emporio-maquinas-custos";
import { diaOuInstante, guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/used-machines/:id/costs  lança um custo de reforma: peça do estoque ou conta nova.
 * Com `financial_entry_id`, liga uma conta que já existe (sem chave de operação).
 */

const schema = z.object({
  operation_key: z.string({ error: "Falta a chave da operação." }).nullish(),
  kind: z.string({ error: "Escolha o que é este custo." }),
  description: z.string({ error: "Informe a descrição em texto." }).nullish(),
  occurred_at: diaOuInstante("Informe uma data válida.").nullish(),
  product_id: z.string({ error: "Escolha a peça." }).nullish(),
  presentation_id: z.string({ error: "Escolha a apresentação." }).nullish(),
  quantity: z.number({ error: "Informe a quantidade em números." }).nullish(),
  base_unit: z.string({ error: "Unidade inválida. Recarregue a tela." }).nullish(),
  supplier_id: z.string({ error: "Escolha o fornecedor." }).nullish(),
  amount: z.number({ error: "Informe o valor em números." }).nullish(),
  due_date: diaOuInstante("Informe o vencimento.").nullish(),
  financial_entry_id: z.string({ error: "Escolha a conta." }).nullish(),
});

type Props = { params: Promise<{ id: string }> };

/** Toda chave da entrada da action, mesmo a opcional: campo novo ou renomeado nela quebra o `tsc` aqui. */
type Campos<T> = { [K in keyof Required<T>]: T[K] };

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const d = parsed.data;
  // `kind` vai como veio: quem confere a lista é a action.
  const comum = {
    description: d.description ?? undefined,
    occurred_at: d.occurred_at ?? undefined,
  };
  if (d.financial_entry_id != null) {
    const ligar: Campos<LigarContaInput> = {
      ...comum,
      kind: d.kind as LigarContaInput["kind"],
      financial_entry_id: d.financial_entry_id,
    };
    return respostaDaAction(await ligarContaAction(g.db, g.user, id, ligar), 201);
  }
  const lancar: Campos<LancarCustoInput> = {
    ...comum,
    operation_key: d.operation_key ?? "",
    kind: d.kind as LancarCustoInput["kind"],
    product_id: d.product_id,
    presentation_id: d.presentation_id,
    quantity: d.quantity ?? undefined,
    base_unit: d.base_unit ?? undefined,
    supplier_id: d.supplier_id,
    amount: d.amount ?? undefined,
    due_date: d.due_date ?? undefined,
  };
  return respostaDaAction(await lancarCustoAction(g.db, g.user, id, lancar), 201);
}

export const POST = withApi(POSTHandler);
