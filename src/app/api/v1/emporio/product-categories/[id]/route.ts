import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarCategoriaAction } from "@/lib/actions/emporio-categorias";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PATCH /api/v1/emporio/product-categories/:id: `{ name?, archived? }`. */

const schema = z.object({
  name: z.string({ error: "Informe o nome da categoria." }).optional(),
  archived: z.boolean({ error: "Informe se é para arquivar ou reativar." }).optional(),
});

type Props = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await editarCategoriaAction(g.db, g.user, id, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
