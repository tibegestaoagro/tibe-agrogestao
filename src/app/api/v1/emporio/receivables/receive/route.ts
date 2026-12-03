import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { receberFiadoAction } from "@/lib/actions/emporio-caixa";
import { guardEmporio } from "@/lib/emporio/rota";
import { caixaDoTurno, chaveDeOperacao, chequeDaLinha, dataIso } from "@/lib/emporio/venda-schema";

/** POST /api/v1/emporio/receivables/receive  recebe pagamento de fiado (chave de operação): wrapper fino. */

const schema = z.object({
  operation_key: chaveDeOperacao,
  /** Obrigatório sem `linhas`; com `linhas`, o título de um devedor "outro" dispensa. */
  customer_id: z.string({ error: "Escolha o cliente." }).min(1, "Escolha o cliente.").nullish(),
  establishment_id: z.string({ error: "Escolha a loja." }).min(1, "Escolha a loja."),
  /** Com `linhas`, é o total (opcional) e tem de bater com a soma delas. */
  amount: z.number({ error: "Informe o valor recebido." }).optional(),
  kind: z.string({ error: "Escolha como o cliente pagou." }).min(1, "Escolha como o cliente pagou.").optional(),
  /** Entrega 2b: vários meios e contas; cada linha tem o seu meio e vale o seu dinheiro. */
  linhas: z
    .array(
      z.object({
        entry_id: z.string().nullish(),
        method: z.string({ error: "Escolha o meio da linha." }).min(1, "Escolha o meio da linha."),
        amount: z.number({ error: "Informe o valor da linha." }),
        bank_account_id: z.string().nullish(),
        cash_register_id: caixaDoTurno,
        discount: z.number({ error: "Informe o desconto." }).nullish(),
        discount_reason: z.string({ error: "Informe o motivo do desconto." }).nullish(),
        interest: z.number({ error: "Informe os juros." }).nullish(),
        fine: z.number({ error: "Informe a multa." }).nullish(),
        other_charges: z.number({ error: "Informe os acréscimos." }).nullish(),
        charges_waiver_reason: z.string({ error: "Informe o motivo de cobrar menos juros ou multa." }).nullish(),
        /** Entrega 3: os dados do cheque, na linha `cheque`. */
        check: chequeDaLinha,
      }),
      { error: "Informe as linhas do recebimento." },
    )
    .optional(),
  entry_id: z.string().nullish(),
  bank_account_id: z.string().nullish(),
  cash_register_id: caixaDoTurno,
  received_on: dataIso.nullish(),
  /** Entrega 2b: desconto, motivo, juros, multa e acréscimos por conta; com eles `amount` é o dinheiro recebido. */
  valores: z
    .array(
      z.object({
        entry_id: z.string({ error: "Escolha a conta de cada ajuste." }).min(1, "Escolha a conta de cada ajuste."),
        discount: z.number({ error: "Informe o desconto." }).nullish(),
        discount_reason: z.string({ error: "Informe o motivo do desconto." }).nullish(),
        interest: z.number({ error: "Informe os juros." }).nullish(),
        fine: z.number({ error: "Informe a multa." }).nullish(),
        other_charges: z.number({ error: "Informe os acréscimos." }).nullish(),
        charges_waiver_reason: z.string({ error: "Informe o motivo de cobrar menos juros ou multa." }).nullish(),
      }),
      { error: "Informe os ajustes de cada conta." },
    )
    .optional(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await receberFiadoAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field);
  const { replayed, ...recebimento } = res.data;
  return apiOk(recebimento, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
