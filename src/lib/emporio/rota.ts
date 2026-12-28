import { z } from "zod";
import { apiError, apiOk } from "@/lib/api";
import { guard } from "@/lib/api-guard";
import { requireFeatureApi } from "@/lib/features";
import type { ActionResult } from "@/lib/actions/types";

/**
 * Cabeçalho comum das rotas do Meu Empório: sessão, permissão, perfil
 * `emporio` ativo e recurso liberado (404 quando desligado). Existe só para
 * as doze rotas da F1 não repetirem as mesmas seis linhas.
 */
export async function guardEmporio(modo: "read" | "write") {
  const g = await guard("emporio", modo, { profile: "emporio" });
  if ("error" in g) return g;
  const recusa = await requireFeatureApi(g.user, "emporio");
  if (recusa) return recusa;
  return g;
}

export function respostaDaAction<T>(res: ActionResult<T>, status = 200) {
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  return apiOk(res.data, {}, status === 200 ? undefined : { status });
}

/** A resposta de uma lista paginada: as linhas em `data` e `meta: { total, page, per_page }` (o padrão da Q365). */
export function respostaPaginada<T>(res: ActionResult<{ linhas: T[]; total: number; page: number; per_page: number }>) {
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field);
  const { linhas, total, page, per_page } = res.data;
  return apiOk(linhas, { total, page, per_page });
}

/** Os três parâmetros de página de uma lista. */
export function paginaSchema(rotulo: string) {
  const msg = `Escolha 20, 40, 80 ou 100 ${rotulo} por página.`;
  return z.object({
    page: z.coerce.number({ error: "A página deve ser um número." }).int({ error: "A página deve ser um número inteiro." }).min(1, "A página começa em 1.").optional(),
    per_page: z.coerce
      .number({ error: msg })
      .refine((n) => [20, 40, 80, 100].includes(n), { error: msg })
      .optional(),
    order: z.enum(["asc", "desc"], { error: "Escolha a ordem: crescente (asc) ou decrescente (desc)." }).optional(),
  });
}

/** Lê `page`, `per_page` e `order` da query. */
export function paginaDaQuery(sp: URLSearchParams, rotulo: string) {
  return paginaSchema(rotulo).safeParse({
    page: sp.get("page") ?? undefined,
    per_page: sp.get("per_page") ?? undefined,
    order: sp.get("order") ?? undefined,
  });
}

/** `?incluir_arquivados=1` (ou `true`). */
export function incluirArquivados(request: Request): boolean {
  const v = new URL(request.url).searchParams.get("incluir_arquivados");
  return v === "1" || v === "true";
}

/** Um dia `AAAA-MM-DD` de query string, como `Date` à meia-noite UTC. `campo` é `de` ou `ate`, só para a mensagem. */
export const diaIso = (campo: string) =>
  z
    .string({ error: `Informe a data ${campo === "de" ? "inicial" : "final"}.` })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida (AAAA-MM-DD).")
    .refine((v) => {
      const t = Date.parse(`${v}T00:00:00Z`);
      // O Date.parse aceita 2026-02-31 e rola para março: só vale a data que volta igual.
      return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
    }, "Informe uma data válida (AAAA-MM-DD).")
    .transform((v) => new Date(`${v}T00:00:00Z`));

/**
 * Um dia do corpo que também pode vir como instante ISO completo. Dia que não existe e formato que não
 * comece por `AAAA-MM-DD` são recusados: o `Date.parse` sozinho rola 31/02 para março e lê 05/12 como maio.
 */
export const diaOuInstante = (mensagem: string) =>
  z.union([diaComMensagem(mensagem), z.iso.datetime({ offset: true, local: true }).transform((v) => new Date(v))], {
    error: mensagem,
  });

/** Um dia `AAAA-MM-DD` de query string, mantido como texto (o período do A receber e do A pagar). */
export const diaEmTexto = z
  .string({ error: "Informe uma data válida (AAAA-MM-DD)." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida (AAAA-MM-DD).")
  .refine((v) => {
    const t = Date.parse(`${v}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
  }, "Informe uma data válida (AAAA-MM-DD).");

/** `?establishment_id=&de=&ate=` das rotas de resumo do A receber e do A pagar. Parâmetro vazio vale como ausente. */
export const filtroDeResumo = z.object({
  establishment_id: z.string().optional(),
  de: diaEmTexto.optional(),
  ate: diaEmTexto.optional(),
  /** C163, Q592: filtros dos resumos do A pagar e do A receber; cada rota ignora o que não usa. */
  quem: z.string().optional(),
  supplier_id: z.string().optional(),
  customer_id: z.string().optional(),
  /** Q592: só o resumo do A pagar lê estes três. */
  cost_center_id: z.string().optional(),
  due_from: diaEmTexto.optional(),
  due_to: diaEmTexto.optional(),
});

/** Os parâmetros da query como objeto, com o vazio fora (para o Zod ler "ausente"). */
export function queryComoObjeto(request: Request): Record<string, string> {
  const o: Record<string, string> = {};
  for (const [k, v] of new URL(request.url).searchParams) if (v !== "") o[k] = v;
  return o;
}

/** Um dia `AAAA-MM-DD` do corpo ou da query, como `Date` à meia-noite UTC, com a mensagem de quem pede. */
export const diaComMensagem = (mensagem: string) =>
  z
    .string({ error: mensagem })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida (AAAA-MM-DD).")
    .refine((v) => {
      const t = Date.parse(`${v}T00:00:00Z`);
      return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
    }, "Informe uma data válida (AAAA-MM-DD).")
    .transform((v) => new Date(`${v}T00:00:00Z`));
