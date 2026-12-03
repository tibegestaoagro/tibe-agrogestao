import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { definirPermissoesDeFechamentoAction } from "@/lib/actions/emporio-equipe";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * PATCH /api/v1/emporio/team/:userId/close-permissions  { denied }
 * Só o dono. `denied` lista o que o Financeiro NÃO pode: `fechar_financeiro`, `reabrir_financeiro`,
 * `fechar_economico`, `reabrir_economico`. Lista vazia devolve as quatro.
 */

const schema = z.object({
  // Valor desconhecido é recusa da action, no campo `denied` (e não em `denied.0`).
  denied: z.array(z.string({ error: "As permissões negadas precisam ser uma lista." }), {
    error: "As permissões negadas precisam ser uma lista.",
  }),
});

type Props = { params: Promise<{ userId: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { userId } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await definirPermissoesDeFechamentoAction(g.db, g.user, userId, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
