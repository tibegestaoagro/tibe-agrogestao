import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { chequeDevolvidoTemporarioAction } from "@/lib/actions/emporio-caixa";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { dataIso } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/checks/:id/temporary-return  { reason, good_for }: o banco devolveu o cheque depositado, mas ele
 * será reapresentado na nova previsão. A dívida do cliente segue quitada. A action exige gestor da loja ou Financeiro (permissão `dinheiro`) e recusa previsão antes de hoje.
 */

const schema = z.object({
  reason: z.string({ error: "Diga por que o banco devolveu o cheque." }).trim().min(1, "Diga por que o banco devolveu o cheque."),
  good_for: dataIso,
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

  return respostaDaAction(await chequeDevolvidoTemporarioAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
