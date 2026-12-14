import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { descartarNotaAction } from "@/lib/actions/emporio-notas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/received-invoices/:id/discard  { reason }  descarta uma nota pendente (motivo de 3 a 500 caracteres).
 * Quem pode: Dono, Gerente geral e Financeiro.
 */

const schema = z.object({ reason: z.string({ error: "Diga por que a nota não gera nada aqui." }).optional() });

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await descartarNotaAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
