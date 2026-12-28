import { z } from "zod";
import { apiOk, apiError, apiErroDeZod } from "@/lib/api";
import { guard, readJson } from "@/lib/api-guard";
import { listContactsParaAtor, createContact, CONTACT_TYPES } from "@/lib/actions/contacts";
import { withApi } from "@/lib/route";

/**
 * GET  /api/v1/contacts   lista contatos de negociação (Módulo 31, §5)
 * POST /api/v1/contacts   cadastro simplificado
 *
 * Wrapper fino: a regra vive em `src/lib/actions/contacts.ts`. O caminho do
 * WhatsApp cria contato pela mesma porta (`findOrCreateContact`, chamada de
 * dentro da transação da negociação), atendendo o §18.1 ("comprei 20 bezerros
 * DO JOÃO") sem uma segunda implementação.
 *
 * Reusa o guard de "rebanho": o PRD §5.2 não define um módulo de permissão
 * para Negociações, e as matrizes de `rebanho` e `financeiro` são idênticas
 * hoje (OWNER, ADMIN e OPERADOR escrevem; VISUALIZADOR lê). Se um dia elas
 * divergirem, esta escolha precisa ser revisitada, porque uma negociação
 * escreve nos dois módulos.
 */

const TIPOS = CONTACT_TYPES;

// §5 do Módulo 31: a regra "sem CPF obrigatório" vale FORA do balcão do Empório.
// Os campos PF/PJ são aceitos e opcionais; a Zod só tipa e apara, a conferência é da action.
const texto = z.string().trim().max(200).nullish();

const createSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do contato"),
  type: z.enum(TIPOS).nullish(),
  phone: z.string().trim().max(40).nullish(),
  city: z.string().trim().max(120).nullish(),
  notes: z.string().trim().max(1000).nullish(),
  person_kind: z.enum(["pf", "pj"]).nullish(),
  document: texto,
  state_registration: texto,
  birth_date: texto,
  responsible_name: texto,
  address_zip: texto,
  address_street: texto,
  address_number: texto,
  address_complement: texto,
  address_district: texto,
  address_state: texto,
  delivery_zip: texto,
  delivery_street: texto,
  delivery_number: texto,
  delivery_complement: texto,
  delivery_district: texto,
  delivery_city: texto,
  delivery_state: texto,
});

async function GETHandler(request: Request) {
  const g = await guard("rebanho", "read", { profile: ["fazenda", "emporio"], lojaOk: true });
  if ("error" in g) return g.error;

  const params = new URL(request.url).searchParams;
  const busca = params.get("q")?.trim();
  const tipo = params.get("type");

  const res = await listContactsParaAtor(g.db, g.user, {
    busca,
    type: tipo && (TIPOS as readonly string[]).includes(tipo) ? (tipo as (typeof TIPOS)[number]) : null,
  });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field);

  return apiOk(res.data, { total: res.data.length });
}

async function POSTHandler(request: Request) {
  const g = await guard("rebanho", "write", { profile: ["fazenda", "emporio"], lojaOk: true });
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;

  const parsed = createSchema.safeParse(body.json);
  if (!parsed.success) {
    return apiErroDeZod(parsed.error);
  }
  const d = parsed.data;

  const resultado = await createContact(g.db, d, g.user);
  if (!resultado.ok) return apiError(resultado.code, resultado.message, resultado.status, resultado.field);

  return apiOk(resultado.data, {}, { status: 201 });
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
