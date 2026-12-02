import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { devolverEntreEmpresasAction } from "@/lib/actions/emporio-entre-empresas";
import { diaEmTexto, guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/finance/intercompany/repayments  devolve (parte de) um empréstimo entre empresas: o dinheiro anda
 * da conta de quem deve para a de quem emprestou e as duas baixas (a pagar e o espelho a receber) nascem juntas, com o
 * mesmo valor e a mesma data. Só Dono e Financeiro. Chave repetida: a mesma devolução, 200.
 */

const schema = z.object({
  operation_key: chaveDeOperacao,
  payable_entry_id: z.string({ error: "Diga qual título a pagar está sendo devolvido." }),
  amount: z.number({ error: "Informe o valor da devolução." }),
  from_bank_account_id: z.string({ error: "Diga de qual conta sai o dinheiro." }),
  to_bank_account_id: z.string({ error: "Diga para qual conta vai o dinheiro." }),
  occurred_on: diaEmTexto.optional(),
  /** Q402: reenviar com `true` depois de `SALDO_NEGATIVO_CONFIRMAR` deixa a conta de saída ficar negativa. */
  confirmar_saldo_negativo: z.boolean({ error: "Informe true ou false." }).optional(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await devolverEntreEmpresasAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...devolucao } = res.data;
  return apiOk(devolucao, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
