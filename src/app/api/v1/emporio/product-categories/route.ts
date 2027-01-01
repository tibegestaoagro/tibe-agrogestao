import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarCategoriaAction, listarCategoriasAction } from "@/lib/actions/emporio-categorias";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET e POST /api/v1/emporio/product-categories: a lista (`?incluir_arquivadas=1`) e a categoria nova (`{ name }`). */

const schema = z.object({ name: z.string({ error: "Informe o nome da categoria." }) });

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const v = new URL(request.url).searchParams.get("incluir_arquivadas");
  return respostaDaAction(
    await listarCategoriasAction(g.db, g.user, { incluir_arquivadas: v === "1" || v === "true" }),
  );
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarCategoriaAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
