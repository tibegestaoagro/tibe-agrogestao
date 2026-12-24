import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { pagarDespesasAction } from "@/lib/actions/emporio-despesas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { caixaDoTurno, dataIso } from "@/lib/emporio/venda-schema";

/** POST /api/v1/emporio/payables/pay  paga várias contas de uma vez, saindo da gaveta de uma loja, do dinheiro que está com a gerência dela ou de uma conta (Q585). */

const schema = z.object({
  entry_ids: z.array(z.string({ error: "Escolha as contas." }), { error: "Escolha as contas para pagar." }),
  paid_at: dataIso.nullish(),
  /** Obrigatório sem `origens`; a action recusa (campo `from`) quando faltam os dois. */
  from: z
    .object(
      {
        establishment_id: z.string().nullish(),
        manager_establishment_id: z.string().nullish(),
        bank_account_id: z.string().nullish(),
      },
      { error: "Diga de onde sai o dinheiro." },
    )
    .optional(),
  /** Entrega 2b: várias origens, cada uma com o seu dinheiro; a soma tem de bater com o das contas. */
  origens: z
    .array(
      z.object({
        from: z.object(
          { establishment_id: z.string().nullish(), manager_establishment_id: z.string().nullish(), bank_account_id: z.string().nullish() },
          { error: "Diga de onde sai o dinheiro desta origem." },
        ),
        amount: z.number({ error: "Informe o valor desta origem." }),
        cash_register_id: caixaDoTurno,
      }),
      { error: "Informe as origens do dinheiro." },
    )
    .optional(),
  cash_register_id: caixaDoTurno,
  /** Baixa parcial: o valor de cada conta (sem ele, paga o aberto de cada uma). */
  valores: z
    .array(
      z.object({
        entry_id: z.string({ error: "Escolha a conta de cada valor." }),
        amount: z.number({ error: "Informe o valor a pagar." }),
        /** Entrega 2b: com desconto ou encargos, `amount` é o dinheiro que sai. */
        discount: z.number({ error: "Informe o desconto." }).nullish(),
        discount_reason: z.string({ error: "Informe o motivo do desconto." }).nullish(),
        interest: z.number({ error: "Informe os juros." }).nullish(),
        fine: z.number({ error: "Informe a multa." }).nullish(),
        other_charges: z.number({ error: "Informe os acréscimos." }).nullish(),
        /** Entrega 4c-3: o motivo de cobrar menos juros ou multa que o calculado (só da gestão). */
        charges_waiver_reason: z.string({ error: "Informe o motivo de cobrar menos juros ou multa." }).nullish(),
      }),
      { error: "Informe os valores a pagar." },
    )
    .optional(),
  confirmar_saldo_negativo: z.boolean({ error: "Informe true ou false." }).optional(),
  operation_key: z.string().nullish(),
  /** Repasse de cheque da carteira ao fornecedor: vale para uma conta só (a action recusa o lote com `CHECK_SINGLE_ENTRY`). */
  check_ids: z.array(z.string({ error: "Escolha os cheques do repasse." }), { error: "Escolha os cheques do repasse." }).optional(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await pagarDespesasAction(g.db, g.user, parsed.data), 201);
}

export const POST = withApi(POSTHandler);
