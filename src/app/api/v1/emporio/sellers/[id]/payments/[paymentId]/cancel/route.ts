import { z } from "zod";
import { apiError, apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { cancelarPagamentoDoVendedorAction } from "@/lib/actions/emporio-vendedores";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/sellers/:id/payments/:paymentId/cancel: cancela o pagamento da comissão e devolve o
 * dinheiro ao lugar de onde saiu. O corpo é opcional (`{ "reason": "..." }`).
 */

const schema = z.object({ reason: z.string().trim().max(500).nullish() });

async function POSTHandler(request: Request, props: { params: Promise<{ id: string; paymentId: string }> }) {
  const { id, paymentId } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const texto = await request.text();
  let json: unknown = {};
  if (texto.trim()) {
    try {
      json = JSON.parse(texto);
    } catch {
      return apiError("INVALID_JSON", "Corpo da requisição inválido", 400);
    }
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await cancelarPagamentoDoVendedorAction(g.db, g.user, id, paymentId, parsed.data));
}

export const POST = withApi(POSTHandler);
