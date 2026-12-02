import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { respostaCsv } from "@/lib/csv";
import { csvDoExtrato } from "@/lib/emporio/csv-financeiro";
import { lerExtratoAction, lerExtratoConsolidadoAction, type LugarDoExtrato } from "@/lib/actions/emporio-financeiro";
import { diaIso, guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/statement  ?kind=conta|gaveta|gerencia (padrão conta) &id= &de= &ate= (AAAA-MM-DD) &apenas_sem_carimbo=1 &origem_carimbo=manual|ofx|sem
 * o extrato do lugar no período, de até 92 dias. `id` é a conta, ou a loja (gaveta e gerência);
 * `bank_account_id` segue valendo como sinônimo de `kind=conta&id=`.
 *
 * Entrega 4a (aditivo): `places=conta:ID,gaveta:ID,gerencia:ID` (até 10; a lista pode vir em vários `places`) devolve o
 * extrato consolidado, e `format=csv` baixa a planilha (de `places` ou do lugar de `kind` e `id`). Sem as duas, a
 * resposta é a de sempre.
 */

const MENSAGEM_PLACES = "Informe os lugares como conta:ID, gaveta:ID ou gerencia:ID, separados por vírgula (até 10).";
const LUGAR = /^(conta|gaveta|gerencia):\S+$/;

const schema = z
  .object({
    kind: z.enum(["conta", "gaveta", "gerencia"], { error: "Escolha o lugar: conta, gaveta ou gerência." }).default("conta"),
    id: z.string().min(1, "Escolha o lugar do extrato.").optional(),
    bank_account_id: z.string().min(1, "Escolha a conta.").optional(),
    de: diaIso("de"),
    ate: diaIso("ate"),
    apenas_sem_carimbo: z.boolean().optional(),
    origem_carimbo: z.enum(["manual", "ofx", "sem"], { error: "Escolha a origem do carimbo: manual, ofx ou sem." }).optional(),
    company_id: z.string().min(1, "Escolha a empresa.").optional(),
    places: z
      .array(z.string())
      .max(10, MENSAGEM_PLACES)
      .refine((l) => l.length > 0 && l.every((x) => LUGAR.test(x)), MENSAGEM_PLACES)
      .optional(),
    format: z.enum(["json", "csv"], { error: "Escolha json ou csv." }).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.places || v.id || (v.kind === "conta" && v.bank_account_id)) return;
    const conta = v.kind === "conta";
    ctx.addIssue({
      code: "custom",
      path: [conta ? "bank_account_id" : "id"],
      message: conta ? "Escolha a conta." : "Escolha a loja.",
    });
  });

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const places = sp
    .getAll("places")
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter((v) => v !== "");
  const parsed = schema.safeParse({
    kind: sp.get("kind") ?? undefined,
    id: sp.get("id") ?? undefined,
    bank_account_id: sp.get("bank_account_id") ?? undefined,
    de: sp.get("de") ?? undefined,
    ate: sp.get("ate") ?? undefined,
    apenas_sem_carimbo: sp.get("apenas_sem_carimbo") === "1" || sp.get("apenas_sem_carimbo") === "true",
    origem_carimbo: sp.get("origem_carimbo") || undefined,
    company_id: sp.get("company_id") || undefined,
    places: sp.has("places") ? places : undefined,
    format: sp.get("format") ?? undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  const { kind, id, bank_account_id, de, ate, apenas_sem_carimbo, origem_carimbo, company_id, places: lista, format } = parsed.data;
  const umLugar: LugarDoExtrato = { kind, id: (id ?? bank_account_id) as string };

  if (!lista && format !== "csv") {
    return respostaDaAction(await lerExtratoAction(g.db, g.user, { lugar: umLugar, de, ate, apenas_sem_carimbo, origem_carimbo, company_id }));
  }
  const lugares: LugarDoExtrato[] = lista
    ? lista.map((x) => ({ kind: x.slice(0, x.indexOf(":")) as LugarDoExtrato["kind"], id: x.slice(x.indexOf(":") + 1) }))
    : [umLugar];
  const res = await lerExtratoConsolidadoAction(g.db, g.user, { lugares, de, ate, company_id, origem_carimbo });
  if (format === "csv" && res.ok) return respostaCsv(csvDoExtrato(res.data), "extrato", new Date());
  return respostaDaAction(res);
}

export const GET = withApi(GETHandler);
