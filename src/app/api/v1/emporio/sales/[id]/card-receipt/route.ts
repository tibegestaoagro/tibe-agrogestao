import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { receberCartaoDaVendaAction } from "@/lib/actions/emporio-antecipacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/sales/:id/card-receipt  { received_on, fee_amount, notes? }: recebe as parcelas de cartão
 * abertas da venda, pagas com a taxa da antecipação que a adquirente cobrou (zero ou mais). Devolve a operação;
 * só quem gere a loja da venda ou cuida do dinheiro.
 */

type Props = { params: Promise<{ id: string }> };

const schema = z.object({
  received_on: z.string({ error: "Informe a data do recebimento (AAAA-MM-DD)." }),
  fee_amount: z.number({ error: "Informe a taxa da antecipação, zero ou mais." }),
  notes: z.string({ error: "A observação deve ser um texto." }).nullish(),
});

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await receberCartaoDaVendaAction(g.db, g.user, id, parsed.data), 201);
}

export const POST = withApi(POSTHandler);
