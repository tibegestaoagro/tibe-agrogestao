import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import type { OrigemDaVenda } from "@/lib/emporio/frete";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { listarVendasAction, venderAction } from "@/lib/actions/emporio-vendas";
import { guardEmporio, paginaDaQuery, respostaPaginada } from "@/lib/emporio/rota";
import { periodoDeDatasEmSaoPaulo } from "@/lib/dia-calendario";
import { chaveDeOperacao, corpoDaVendaSchema, dataIso } from "@/lib/emporio/venda-schema";

/**
 * GET  /api/v1/emporio/sales  ?establishment_id= &customer_id= &status=concluida|cancelada &origin=balcao|ecommerce &de= &ate= &page= &per_page= (20, 40, 80, 100) &order= (desc|asc) &limit= (antigo, sem page); meta: total, page, per_page
 * POST /api/v1/emporio/sales  registra a venda (chave de operação): wrapper fino.
 */

const schema = corpoDaVendaSchema.extend({
  /** Q301: o franqueado e o crédito dele; a regra (crédito sem franqueado, arquivado) é da action. */
  franchisee_id: z.string().nullish(),
  franchisee_credit: z
    .number({ error: "O crédito do franqueado deve ser um número." })
    .min(0, { error: "O crédito do franqueado não pode ser negativo." })
    .nullish(),
  operation_key: chaveDeOperacao,
  establishment_id: z.string({ error: "Escolha a loja." }).min(1, "Escolha a loja."),
});

// Só o dia (AAAA-MM-DD) vale o dia inteiro em Brasília, nas duas pontas; instante completo passa como veio.
const soDia = /^\d{4}-\d{2}-\d{2}$/;
const periodoSchema = z
  .object({ de: z.string().optional(), ate: z.string().optional() })
  .transform(({ de, ate }, ctx) => {
    const ler = (campo: "de" | "ate", texto: string | undefined) => {
      if (texto === undefined) return undefined;
      const data = dataIso.safeParse(texto);
      if (!data.success) {
        ctx.addIssue({ code: "custom", path: [campo], message: "Informe uma data válida." });
        return undefined;
      }
      if (!soDia.test(texto)) return data.data;
      return campo === "de" ? periodoDeDatasEmSaoPaulo(texto, null).since : periodoDeDatasEmSaoPaulo(null, texto).until;
    };
    return { de: ler("de", de), ate: ler("ate", ate) };
  });

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const status = sp.get("status");
  const datas = periodoSchema.safeParse({ de: sp.get("de") || undefined, ate: sp.get("ate") || undefined });
  if (!datas.success) return apiErroDeZod(datas.error);
  const pagina = paginaDaQuery(sp, "vendas");
  if (!pagina.success) return apiErroDeZod(pagina.error);
  const limit = Number(sp.get("limit"));
  return respostaPaginada(
    await listarVendasAction(g.db, g.user, {
      ...pagina.data,
      establishment_id: sp.get("establishment_id") ?? undefined,
      customer_id: sp.get("customer_id") ?? undefined,
      status: status === "concluida" || status === "cancelada" ? status : undefined,
      // Valor inválido segue para a action, que recusa com o campo `origin`.
      origin: (sp.get("origin") ?? undefined) as OrigemDaVenda | undefined,
      ...datas.data,
      limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
    }),
  );
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await venderAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field);
  // Chave repetida: a venda já gravada, 200, sem escrever nada.
  const { replayed, ...venda } = res.data;
  return apiOk(venda, {}, replayed ? undefined : { status: 201 });
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
