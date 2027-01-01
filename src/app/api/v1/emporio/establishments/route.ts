import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import {
  criarEstabelecimentoAction,
  listarEstabelecimentosAction,
} from "@/lib/actions/emporio-catalogo";
import { guardEmporio, incluirArquivados, respostaDaAction } from "@/lib/emporio/rota";

/** GET e POST /api/v1/emporio/establishments: wrapper fino, a regra vive na action. */

const pct = z.number().min(0, "Use um valor entre 0 e 1000.").max(1000, "Use um valor entre 0 e 1000.");

const criarSchema = z.object({
  name: z.string({ error: "Informe o nome da loja." }).trim().min(1, "Informe o nome da loja."),
  address: z.string().trim().max(200).nullish(),
  city: z.string().trim().max(120).nullish(),
  document: z.string().trim().max(40).nullish(),
  state_registration: z.string().trim().max(30, "A inscrição estadual aceita até 30 caracteres.").nullish(),
  phone: z.string().trim().max(40).nullish(),
  whatsapp: z.string().trim().max(40).nullish(),
  state: z.string().trim().max(40).nullish(),
  zip: z.string().trim().max(20).nullish(),
  company_id: z.string().nullish(),
  responsible_user_id: z.string().nullish(),
  allow_negative_stock: z.boolean().optional(),
  handover_confirmation_required: z.boolean().optional(),
  max_discount_pct: z.number().min(0, "Use um valor entre 0 e 100.").max(100, "Use um valor entre 0 e 100.").nullish(),
  default_expense_pct: pct.nullish(),
  default_profit_pct: pct.nullish(),
  area_m2: z.number().min(0, "Informe a área em m², de 0 a 999.999,99.").max(999999.99, "Informe a área em m², de 0 a 999.999,99.").nullish(),
  employees_count: z.number().int("Informe o número de funcionários, inteiro, de 0 a 100.000.").min(0, "Informe o número de funcionários, inteiro, de 0 a 100.000.").max(100000, "Informe o número de funcionários, inteiro, de 0 a 100.000.").nullish(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(
    await listarEstabelecimentosAction(g.db, g.user, { incluir_arquivados: incluirArquivados(request) }),
  );
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = criarSchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarEstabelecimentoAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
