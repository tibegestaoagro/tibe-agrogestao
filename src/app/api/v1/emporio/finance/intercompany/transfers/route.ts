import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { transferirEntreEmpresasAction } from "@/lib/actions/emporio-entre-empresas";
import { diaEmTexto, guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/finance/intercompany/transfers  dinheiro de uma empresa do grupo para outra (conta para conta),
 * com ou sem obrigação de devolver. Com obrigação nascem, na mesma transação, o título a receber da origem e o a pagar
 * do destino, em `parcelas`. Só Dono e Financeiro. Chave repetida: a mesma transferência, 200.
 */

const schema = z.object({
  operation_key: chaveDeOperacao,
  from_bank_account_id: z.string({ error: "Diga de qual conta sai o dinheiro." }),
  to_bank_account_id: z.string({ error: "Diga para qual conta vai o dinheiro." }),
  amount: z.number({ error: "Informe o valor da transferência." }),
  obrigacao_de_devolver: z.boolean({ error: "Diga se a empresa de destino precisa devolver o dinheiro." }),
  parcelas: z
    .array(
      z.object({
        due_date: diaEmTexto,
        amount: z.number({ error: "Informe o valor da parcela." }),
      }),
      { error: "Informe as parcelas." },
    )
    .optional(),
  notes: z.string({ error: "A observação deve ser um texto." }).nullish(),
  receipt_ref: z.string({ error: "O comprovante deve ser um texto." }).nullish(),
  fee_amount: z.number({ error: "A tarifa deve ser um número." }).nullish(),
  fee_establishment_id: z.string({ error: "A loja da tarifa deve ser um texto." }).nullish(),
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

  const res = await transferirEntreEmpresasAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...transferencia } = res.data;
  return apiOk(transferencia, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
