import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { importarCentrosAction } from "@/lib/actions/emporio-centros-importar";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/cost-centers/import  { rows, valid_from?, dry_run }
 * A planilha de centros de custo (C65 a C72). Wrapper fino: a tradução, a prévia e a gravação estão em
 * `emporio-centros-importar.ts`.
 */

const celula = z.string({ error: "Cada coluna da planilha precisa ser um texto." }).max(200, "Cada coluna da planilha pode ter até 200 letras.").optional();

const schema = z.object({
  rows: z
    .array(
      z.object({
        linha: z.number({ error: "Cada linha precisa do número dela no arquivo." }).int("Cada linha precisa do número dela no arquivo.").min(1, "Cada linha precisa do número dela no arquivo."),
        codigo: celula,
        codigo_pai: celula,
        nivel: celula,
        descricao: celula,
        aceita_despesa: celula,
        comportamento: celula,
        natureza: celula,
        recorrencia: celula,
        efeito_financeiro: celula,
        nao_texto: z.object({ codigo: celula, codigo_pai: celula }).optional(),
      }),
      { error: "Envie as linhas da planilha." },
    )
    .min(1, "A planilha não tem nenhuma linha para importar.")
    .max(1000, "A planilha pode ter até 1000 linhas."),
  valid_from: z.string({ error: "Informe a data de início (AAAA-MM-DD)." }).optional(),
  dry_run: z.boolean({ error: "Informe se é só a prévia." }),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await importarCentrosAction(g.db, g.user, parsed.data));
}

export const POST = withApi(POSTHandler);
