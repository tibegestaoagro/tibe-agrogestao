import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { confirmarAnexoAction } from "@/lib/actions/emporio-maquinas-anexos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/used-machines/:id/attachments  confirma um envio: confere o arquivo no Blob e grava o anexo. */

const schema = z.object({
  pathname: z.string({ error: "Envie o arquivo de novo." }),
  file_name: z.string({ error: "Informe o nome do arquivo." }),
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

  return respostaDaAction(await confirmarAnexoAction(g.db, g.user, id, parsed.data), 201);
}

export const POST = withApi(POSTHandler);
