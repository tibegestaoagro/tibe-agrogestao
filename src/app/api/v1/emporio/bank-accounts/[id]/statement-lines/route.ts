import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { sugerirParesAction } from "@/lib/actions/emporio-conciliacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/bank-accounts/:id/statement-lines?de=AAAA-MM-DD&ate=AAAA-MM-DD&status=aberta|casada|ignorada|todas
 * Por padrão (`aberta`), as linhas abertas do extrato da conta, cada uma com os candidatos do Tibé e a marca `strong`,
 * mais o que o Tibé tem e o banco não mostrou (`unmatched_movements`). Com `casada` ou `ignorada`, as linhas daquela
 * situação, com o par ou o motivo. Quem pode: Dono, Gerente geral e Financeiro.
 */

const querySchema = z.object({ status: z.enum(["aberta", "casada", "ignorada", "todas"]).optional() });

type Props = { params: Promise<{ id: string }> };

async function GETHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({ status: sp.get("status") ?? undefined });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(
    await sugerirParesAction(g.db, g.user, id, { de: sp.get("de") ?? undefined, ate: sp.get("ate") ?? undefined, status: parsed.data.status }),
  );
}

export const GET = withApi(GETHandler);
