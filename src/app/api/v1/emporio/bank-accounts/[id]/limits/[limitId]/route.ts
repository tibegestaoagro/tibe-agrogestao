import { z } from "zod";
import { apiError, apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarLimiteAction, encerrarLimiteAction } from "@/lib/actions/emporio-limites";
import { diaComMensagem, guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * PATCH /api/v1/emporio/bank-accounts/:id/limits/:limitId
 * Edita (`amount`, `starts_on`, `ends_on`, `monthly_rate`, `notes`) ou encerra (`encerrar: true`, com `ends_on` opcional:
 * sem ele vale hoje). Não existe apagar. Só OWNER e ADMIN.
 */

const schema = z.object({
  encerrar: z.boolean({ error: "Informe true ou false." }).optional(),
  amount: z.number({ error: "Informe o valor do limite." }).optional(),
  starts_on: diaComMensagem("Informe o dia em que o limite começa.").optional(),
  ends_on: diaComMensagem("Informe uma data de fim válida.").nullish(),
  monthly_rate: z.number({ error: "A taxa mensal deve ser um número." }).nullish(),
  notes: z.string({ error: "A observação deve ser um texto." }).nullish(),
});

type Props = { params: Promise<{ id: string; limitId: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { id, limitId } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const { encerrar, ...campos } = parsed.data;
  if (encerrar) {
    if (Object.keys(campos).some((k) => k !== "ends_on" && campos[k as keyof typeof campos] !== undefined)) {
      return apiError("VALIDATION_ERROR", "Para encerrar, informe só o fim (ou nada: vale hoje).", 422, "encerrar");
    }
    return respostaDaAction(await encerrarLimiteAction(g.db, g.user, id, limitId, { ends_on: campos.ends_on }));
  }
  return respostaDaAction(await editarLimiteAction(g.db, g.user, id, limitId, campos));
}

export const PATCH = withApi(PATCHHandler);
