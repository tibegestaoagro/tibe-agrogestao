import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { aprovarPedidoDePagamentoAction } from "@/lib/actions/emporio-aprovacoes";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/finance/payment-requests/:id/approve: aprova e paga (a recusa do pagamento volta como recusa da rota).
 * Corpo opcional: `{ "confirmar_saldo_negativo": true }` para pagar de conta bancária sem saldo (Q402).
 */

const schema = z.object({
  confirmar_saldo_negativo: z.boolean({ error: "Informe true ou false." }).optional(),
});

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  // O corpo é opcional: sem corpo (ou vazio) vale `{}`.
  const bruto = await request.text();
  let json: unknown = {};
  if (bruto.trim()) {
    try {
      json = JSON.parse(bruto);
    } catch {
      json = null;
    }
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await aprovarPedidoDePagamentoAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
