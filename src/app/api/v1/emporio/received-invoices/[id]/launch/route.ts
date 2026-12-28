import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { lancarNotaAction } from "@/lib/actions/emporio-notas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { dataIso } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/received-invoices/:id/launch  lança a nota pendente: a compra (mercadoria, matéria-prima e bonificação),
 * as contas da despesa e o vínculo de cada item, numa transação só. Datas AAAA-MM-DD.
 * Quem pode: Dono, Gerente geral e Financeiro.
 */

const itemSchema = z.object({
  item_number: z.number({ error: "Informe o número do item." }).int("Informe o número do item."),
  destination: z.enum(["mercadoria", "materia_prima", "despesa", "bonificacao"], { error: "Escolha o destino do item." }),
  consumption_class: z.enum(["tributado", "st", "servico"], { error: "Escolha Tributado, ST ou Prestação de serviço." }).nullish(),
  emporio_product_id: z.string().nullish(),
  presentation_id: z.string().nullish(),
});

const origemSchema = z.object({
  establishment_id: z.string().nullish(),
  bank_account_id: z.string().nullish(),
  cash_register_id: z.string().nullish(),
});

const schema = z.object({
  establishment_id: z.string({ error: "Escolha a loja." }).min(1, "Escolha a loja."),
  purchased_at: dataIso,
  received: z.boolean({ error: "Informe se a mercadoria já chegou." }),
  items: z.array(itemSchema, { error: "Confira o destino de cada item da nota." }),
  cost_center_id: z.string().nullish(),
  payment: z
    .discriminatedUnion(
      "kind",
      [
        z.object({ kind: z.literal("a_vista"), paid_from: origemSchema }),
        z.object({
          kind: z.literal("parcelas"),
          installments: z.array(z.object({ due_date: dataIso, amount: z.number({ error: "Informe o valor da parcela." }) }), {
            error: "Informe as parcelas.",
          }),
        }),
      ],
      { error: "Escolha como a nota será paga: à vista ou em parcelas." },
    )
    .nullish(),
  confirmar_saldo_negativo: z.boolean().optional(),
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

  return respostaDaAction(await lancarNotaAction(g.db, g.user, id, { ...parsed.data, payment: parsed.data.payment ?? undefined }));
}

export const POST = withApi(POSTHandler);
