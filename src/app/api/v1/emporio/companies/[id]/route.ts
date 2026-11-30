import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarEmpresaAction } from "@/lib/actions/emporio-empresas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PATCH /api/v1/emporio/companies/:id  { name?, document? }: só Dono e Gerente geral. */

const schema = z.object({
  name: z.string({ error: "Dê um nome à empresa." }).trim().min(1, "Dê um nome à empresa.").optional(),
  document: z.string().nullish(),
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

  return respostaDaAction(await editarEmpresaAction(g.db, g.user, id, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
