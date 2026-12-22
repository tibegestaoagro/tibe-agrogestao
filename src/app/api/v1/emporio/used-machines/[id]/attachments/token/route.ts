import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { autorizarEnvioAction } from "@/lib/actions/emporio-maquinas-anexos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/used-machines/:id/attachments/token  o token para o navegador enviar UM arquivo direto ao Blob.
 * É a única resposta que traz o `pathname`: quem envia precisa dele.
 */

const schema = z.object({
  file_name: z.string({ error: "Informe o nome do arquivo." }),
  mime_type: z.string({ error: "Envie uma foto (JPEG, PNG ou WEBP) ou um PDF." }),
  size_bytes: z.number({ error: "Informe o tamanho do arquivo." }),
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

  return respostaDaAction(await autorizarEnvioAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
