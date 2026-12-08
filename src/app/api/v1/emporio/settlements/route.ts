import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { liquidarEmLoteAction } from "@/lib/actions/emporio-lote";
import { guardEmporio } from "@/lib/emporio/rota";
import { caixaDoTurno, chaveDeOperacao, chequeDaLinha, dataIso } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/settlements  liquida em lote (C14): receber de vários clientes ou pagar a vários fornecedores
 * numa liquidação só, numa transação só. Estorna-se por `settlements/:id/reverse`. Wrapper fino.
 */

const ajustes = {
  discount: z.number({ error: "Informe o desconto." }).nullish(),
  discount_reason: z.string({ error: "Informe o motivo do desconto." }).nullish(),
  interest: z.number({ error: "Informe os juros." }).nullish(),
  fine: z.number({ error: "Informe a multa." }).nullish(),
  other_charges: z.number({ error: "Informe os acréscimos." }).nullish(),
};

const origem = z.object(
  { establishment_id: z.string().nullish(), bank_account_id: z.string().nullish() },
  { error: "Diga de onde sai o dinheiro." },
);

const receber = z.object({
  kind: z.literal("receber"),
  operation_key: chaveDeOperacao,
  establishment_id: z.string({ error: "Escolha a loja." }).min(1, "Escolha a loja."),
  total: z.number({ error: "Informe o total." }).nullish(),
  cash_register_id: caixaDoTurno,
  received_on: dataIso.nullish(),
  linhas: z.array(
    z.object({
      // Nulo só vale na linha de um título sem cliente (devedor "outro", C15): a action recusa a linha sem cliente e sem `entry_id`.
      customer_id: z.string({ error: "Escolha o cliente da linha." }).min(1, "Escolha o cliente da linha.").nullish(),
      entry_id: z.string().nullish(),
      method: z.string({ error: "Escolha o meio da linha." }).min(1, "Escolha o meio da linha."),
      amount: z.number({ error: "Informe o valor da linha." }),
      bank_account_id: z.string().nullish(),
      cash_register_id: caixaDoTurno,
      ...ajustes,
      charges_waiver_reason: z.string({ error: "Informe o motivo de cobrar menos juros ou multa." }).nullish(),
      /** Entrega 3: os dados do cheque, na linha `cheque`. */
      check: chequeDaLinha,
      check_key: z.string().nullish(),
    }),
    { error: "Informe as linhas da liquidação." },
  ),
});

const pagar = z.object({
  kind: z.literal("pagar"),
  entry_ids: z.array(z.string({ error: "Escolha as contas." }), { error: "Escolha as contas para pagar." }),
  paid_at: dataIso.nullish(),
  from: origem.optional(),
  origens: z
    .array(
      z.object({
        from: origem,
        amount: z.number({ error: "Informe o valor desta origem." }),
        cash_register_id: caixaDoTurno,
      }),
      { error: "Informe as origens do dinheiro." },
    )
    .optional(),
  cash_register_id: caixaDoTurno,
  valores: z
    .array(
      z.object({
        entry_id: z.string({ error: "Escolha a conta de cada valor." }),
        amount: z.number({ error: "Informe o valor a pagar." }),
        ...ajustes,
        charges_waiver_reason: z.string({ error: "Informe o motivo de cobrar menos juros ou multa." }).nullish(),
      }),
      { error: "Informe os valores a pagar." },
    )
    .optional(),
  confirmar_saldo_negativo: z.boolean({ error: "Informe true ou false." }).optional(),
  operation_key: z.string().nullish(),
});

const schema = z.discriminatedUnion("kind", [receber, pagar], { error: "Diga se a liquidação é de receber ou de pagar." });

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await liquidarEmLoteAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { result } = res.data;
  const { replayed, ...resto } = result as typeof result & { replayed?: boolean };
  return apiOk({ kind: res.data.kind, ...resto }, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
