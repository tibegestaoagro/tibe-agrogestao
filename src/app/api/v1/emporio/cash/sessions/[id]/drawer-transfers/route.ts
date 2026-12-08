import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { transferirEntreGavetasAction } from "@/lib/actions/emporio-turno";
import { guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/** POST /api/v1/emporio/cash/sessions/:id/drawer-transfers  passa dinheiro da gaveta deste turno para a de outro turno aberto, na mesma empresa. */

const schema = z.object({
  operation_key: chaveDeOperacao,
  to_session_id: z.string({ error: "Escolha a gaveta de destino." }),
  amount: z.number({ error: "Informe o valor da transferência." }),
  notes: z.string().nullish(),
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

  const res = await transferirEntreGavetasAction(g.db, g.user, id, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  // Chave repetida: a transferência já gravada, 200, sem escrever nada.
  const { replayed, ...transferencia } = res.data;
  return apiOk(transferencia, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
