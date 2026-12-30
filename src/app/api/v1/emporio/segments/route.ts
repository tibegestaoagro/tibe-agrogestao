import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarSegmentoAction, listarSegmentosAction } from "@/lib/actions/emporio-segmentos";
import { guardEmporio, incluirArquivados, respostaDaAction } from "@/lib/emporio/rota";

/** GET e POST /api/v1/emporio/segments: a lista (`?incluir_arquivados=1`) e o segmento novo (`{ name }`). */

const schema = z.object({ name: z.string({ error: "Informe o nome do segmento." }) });

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(
    await listarSegmentosAction(g.db, g.user, { incluir_arquivados: incluirArquivados(request) }),
  );
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarSegmentoAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
