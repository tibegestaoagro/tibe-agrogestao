import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { transferirCaixaAction } from "@/lib/actions/emporio-caixa";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/cash/transfers  dinheiro mudando de lugar (conta ou gerência de uma loja), sem tocar no
 * Financeiro. A gaveta (`establishment_id`) é recusada pela action: vai ao gerente pela sangria ou pelo malote.
 */

const ponta = (campo: string) =>
  z.object(
    {
      establishment_id: z.string().nullish(),
      bank_account_id: z.string().nullish(),
      manager_establishment_id: z.string().nullish(),
    },
    { error: campo },
  );

const schema = z.object({
  operation_key: chaveDeOperacao,
  from: ponta("Diga de onde sai o dinheiro."),
  to: ponta("Diga para onde vai o dinheiro."),
  amount: z.number({ error: "Informe o valor da transferência." }),
  notes: z.string().nullish(),
  /** C32: tarifa bancária, só com origem em conta. */
  fee_amount: z.number({ error: "A tarifa deve ser um número." }).nullish(),
  /** R2: loja da despesa da tarifa; sem ela vale a única loja ativa da empresa da conta. */
  fee_establishment_id: z.string({ error: "A loja da tarifa deve ser um texto." }).nullish(),
  /** C36: número do comprovante, até 60 caracteres (a action confere). */
  receipt_ref: z.string({ error: "O comprovante deve ser um texto." }).nullish(),
  /** Q402: reenviar com `true` depois de `SALDO_NEGATIVO_CONFIRMAR` deixa a conta de origem ficar negativa. */
  confirmar_saldo_negativo: z.boolean({ error: "Informe true ou false." }).optional(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await transferirCaixaAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  // Chave repetida: a transferência já gravada, 200, sem escrever nada.
  const { replayed, ...transferencia } = res.data;
  return apiOk(transferencia, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
