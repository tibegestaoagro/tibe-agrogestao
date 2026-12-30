import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { isoOrNull } from "@/lib/serialize";
import { exigir, exigirUma } from "@/lib/emporio/papel";
import { diferencas, registrarNoHistorico } from "@/lib/emporio/historico";
import { cnpjValido, normalizarCnpj } from "@/lib/contatos/cadastro";
import { empresaUnica, garantirEstruturaDoEmporio } from "@/lib/emporio/estrutura";
import type { Ator } from "@/lib/actions/emporio-catalogo";

/**
 * Meu Empório, Documento Mestre, Entrega 1: as empresas da conta. Uma conta (tenant) tem uma ou mais
 * empresas; cada loja e cada conta bancária pertencem a uma. Aqui o dinheiro não atravessa empresas
 * (`exigirMesmaEmpresa`): entre elas, só por `transferirEntreEmpresasAction`.
 */

type Tx = Prisma.TransactionClient;
export type TxEmpresa = Tx;
type ActionFail = Extract<ActionResult<never>, { ok: false }>;

export type EmpresaView = {
  id: string;
  name: string;
  /** Só os 14 caracteres do CNPJ; nulo quando não informado. */
  document: string | null;
  archived_at: string | null;
  establishments_count: number;
  bank_accounts_count: number;
};

/** Recusa lançada de dentro da transação (loja ou conta) para desfazê-la e devolver o `fail` pronto. */
export class RecusaDeEmpresa extends Error {
  constructor(public recusa: ActionFail) {
    super("recusa de empresa");
  }
}

const NAO_ACHADA = () => fail("NOT_FOUND", "Empresa não encontrada.", 404);

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

function validarNome(v: unknown): ActionResult<string> {
  const n = typeof v === "string" ? v.trim() : "";
  if (!n) return fail("VALIDATION_ERROR", "Dê um nome à empresa.", 422, "name");
  if (n.length > 120) return fail("VALIDATION_ERROR", "O nome da empresa pode ter até 120 letras.", 422, "name");
  return ok(n);
}

/** CNPJ opcional: vazio vira nulo; o mesmo validador da conta bancária, do fornecedor e do contato. */
function validarCnpj(v: unknown): ActionResult<string | null> {
  if (v == null) return ok(null);
  if (typeof v !== "string") return fail("VALIDATION_ERROR", "Informe um CNPJ válido.", 422, "document");
  if (!v.trim()) return ok(null);
  const cnpj = normalizarCnpj(v);
  if (!cnpjValido(cnpj)) return fail("VALIDATION_ERROR", "O CNPJ não é válido: confira os 14 caracteres.", 422, "document");
  return ok(cnpj);
}

const DOCUMENTO_REPETIDO = (nome: string) =>
  fail("DUPLICATE_DOCUMENT", `Já existe uma empresa com esse CNPJ: ${nome}.`, 409, "document");

type LinhaDaEmpresa = {
  id: string;
  name: string;
  document: string | null;
  archived_at: Date | null;
  _count: { establishments: number; bank_accounts: number };
};

const CONTAGENS = { _count: { select: { establishments: true, bank_accounts: true } } } as const;

function viewDaEmpresa(e: LinhaDaEmpresa): EmpresaView {
  return {
    id: e.id,
    name: e.name,
    document: e.document,
    archived_at: isoOrNull(e.archived_at),
    establishments_count: e._count.establishments,
    bank_accounts_count: e._count.bank_accounts,
  };
}

/** As lojas e as contas bancárias de uma empresa: o recorte do filtro "Empresa" nas leituras de dinheiro (C29). */
export type RecorteDaEmpresa = { lojas: Set<string>; contas: Set<string> };

/**
 * O filtro "Empresa" calculado no servidor (C29). Vazio ou ausente: `null`, e a leitura fica como era. Empresa
 * inexistente ou de outro tenant: 404 (o client é escopado). Empresa arquivada ainda filtra, porque é leitura.
 * Entram todas as lojas e contas da empresa, arquivadas ou não: o que já se moveu nelas continua dela.
 */
export async function recorteDaEmpresa(db: TenantPrismaClient, companyId: unknown): Promise<ActionResult<RecorteDaEmpresa | null>> {
  if (companyId === undefined || companyId === null || (typeof companyId === "string" && !companyId.trim())) return ok(null);
  if (typeof companyId !== "string") return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  const id = companyId.trim();
  if (!(await db.emporioCompany.findFirst({ where: { id }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  }
  const [lojas, contas] = await Promise.all([
    db.establishment.findMany({ where: { company_id: id }, select: { id: true } }),
    db.bankAccount.findMany({ where: { company_id: id }, select: { id: true } }),
  ]);
  return ok({ lojas: new Set(lojas.map((l) => l.id)), contas: new Set(contas.map((c) => c.id)) });
}

/** Cruza o alcance do papel com o recorte da empresa (`null` é "todas"): nunca amplia o alcance. */
export function cruzarLojas(alcance: Set<string> | null, recorte: Set<string> | null): Set<string> | null {
  if (!recorte) return alcance;
  if (!alcance) return recorte;
  return new Set([...recorte].filter((l) => alcance.has(l)));
}

export async function listarEmpresasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { incluir_arquivadas?: boolean } = {},
): Promise<ActionResult<EmpresaView[]>> {
  const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "ver as empresas");
  if (neg) return neg;
  const linhas = await db.emporioCompany.findMany({
    where: opts.incluir_arquivadas ? {} : { archived_at: null },
    include: CONTAGENS,
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
  return ok(linhas.map(viewDaEmpresa));
}

export async function criarEmpresaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { name: string; document?: string | null },
): Promise<ActionResult<EmpresaView>> {
  const neg = await exigir(db, ator, "conta", "criar uma empresa");
  if (neg) return neg;
  const nome = validarNome(input?.name);
  if (!nome.ok) return nome;
  const cnpj = validarCnpj(input?.document);
  if (!cnpj.ok) return cnpj;
  if (cnpj.data) {
    const igual = await db.emporioCompany.findFirst({ where: { document: cnpj.data }, select: { name: true } });
    if (igual) return DOCUMENTO_REPETIDO(igual.name);
  }
  try {
    const criada = await db.$transaction(async (tx) => {
      const e = await tx.emporioCompany.create({
        data: scoped({ name: nome.data, document: cnpj.data }),
        include: CONTAGENS,
      });
      await registrarNoHistorico(tx, ator, {
        action: "empresa.criar",
        target_type: "empresa",
        target_id: e.id,
        summary: `Criou a empresa ${e.name}`,
        changes: diferencas({ document: null }, { document: cnpj.data }, { document: "CNPJ" }),
      });
      return e;
    });
    return ok(viewDaEmpresa(criada));
  } catch (err) {
    if (ehErroUnico(err)) return DOCUMENTO_REPETIDO(nome.data);
    throw err;
  }
}

export async function editarEmpresaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { name?: string; document?: string | null },
): Promise<ActionResult<EmpresaView>> {
  const neg = await exigir(db, ator, "conta", "mudar uma empresa");
  if (neg) return neg;
  const atual = await db.emporioCompany.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADA();

  const data: { name?: string; document?: string | null } = {};
  if (input?.name !== undefined) {
    const nome = validarNome(input.name);
    if (!nome.ok) return nome;
    data.name = nome.data;
  }
  if (input?.document !== undefined) {
    const cnpj = validarCnpj(input.document);
    if (!cnpj.ok) return cnpj;
    if (cnpj.data) {
      const igual = await db.emporioCompany.findFirst({ where: { document: cnpj.data, id: { not: id } }, select: { name: true } });
      if (igual) return DOCUMENTO_REPETIDO(igual.name);
    }
    data.document = cnpj.data;
  }
  try {
    if (Object.keys(data).length > 0) {
      await db.$transaction(async (tx) => {
        await tx.emporioCompany.update({ where: { id }, data });
        await registrarNoHistorico(tx, ator, {
          action: "empresa.editar",
          target_type: "empresa",
          target_id: id,
          summary: `Editou a empresa ${atual.name}`,
          changes: diferencas(
            { name: atual.name, document: atual.document },
            { name: data.name ?? atual.name, document: data.document !== undefined ? data.document : atual.document },
            { name: "Nome", document: "CNPJ" },
          ),
        });
      });
    }
  } catch (err) {
    if (ehErroUnico(err)) return DOCUMENTO_REPETIDO(data.name ?? atual.name);
    throw err;
  }
  const e = await db.emporioCompany.findFirstOrThrow({ where: { id }, include: CONTAGENS });
  return ok(viewDaEmpresa(e));
}

export async function arquivarEmpresaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<EmpresaView>> {
  const neg = await exigir(db, ator, "conta", "arquivar uma empresa");
  if (neg) return neg;
  const atual = await db.emporioCompany.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADA();
  const lojas = await db.establishment.count({ where: { company_id: id, archived_at: null } });
  if (lojas > 0) {
    return fail(
      "COMPANY_HAS_ESTABLISHMENTS",
      `Essa empresa ainda tem ${lojas} ${lojas === 1 ? "loja ativa" : "lojas ativas"}. Passe-as para outra empresa ou arquive-as antes.`,
      409,
    );
  }
  if (!atual.archived_at) {
    const outras = await db.emporioCompany.count({ where: { archived_at: null, id: { not: id } } });
    if (outras === 0) {
      return fail("COMPANY_LAST_ACTIVE", "A conta precisa de ao menos uma empresa ativa.", 409);
    }
  }
  await db.$transaction(async (tx) => {
    await tx.emporioCompany.update({ where: { id }, data: { archived_at: atual.archived_at ?? new Date() } });
    await registrarNoHistorico(tx, ator, {
      action: "empresa.arquivar",
      target_type: "empresa",
      target_id: id,
      summary: `Arquivou a empresa ${atual.name}`,
    });
  });
  const e = await db.emporioCompany.findFirstOrThrow({ where: { id }, include: CONTAGENS });
  return ok(viewDaEmpresa(e));
}

// ---------------------------------------------------------------------------
// Empresa da loja e da conta bancária
// ---------------------------------------------------------------------------

/**
 * A empresa de uma loja ou conta nova, DENTRO da transação do cadastro. Com `company_id`, ele precisa ser de
 * uma empresa ativa; sem ele, vale a única empresa ativa, e com mais de uma a pessoa escolhe (`COMPANY_REQUIRED`).
 * Conta nova sem empresa ainda (nem loja): cria a estrutura primeiro, e a empresa única criada vale para o
 * cadastro. `company_id` é obrigatório na loja e na conta bancária, então nunca devolve `null`.
 */
export async function empresaParaCadastro(tx: Tx, companyId: unknown): Promise<ActionResult<string>> {
  if (companyId !== undefined && companyId !== null && companyId !== "") {
    if (typeof companyId !== "string") return fail("VALIDATION_ERROR", "Escolha a empresa.", 422, "company_id");
    const e = await tx.emporioCompany.findFirst({ where: { id: companyId, archived_at: null }, select: { id: true } });
    if (!e) return fail("VALIDATION_ERROR", "Escolha uma empresa ativa.", 422, "company_id");
    return ok(e.id);
  }
  if ((await tx.emporioCompany.count()) === 0) await garantirEstruturaDoEmporio(tx);
  const unica = await empresaUnica(tx);
  if (!unica) return fail("COMPANY_REQUIRED", "Escolha a empresa.", 422, "company_id");
  return ok(unica);
}

/** A empresa de uma troca de `company_id` na edição: obrigatória e ativa (não existe loja ou conta sem empresa). */
export async function empresaParaTroca(tx: Tx, companyId: unknown): Promise<ActionResult<string>> {
  if (typeof companyId !== "string" || !companyId) return fail("COMPANY_REQUIRED", "Escolha a empresa.", 422, "company_id");
  const e = await tx.emporioCompany.findFirst({ where: { id: companyId, archived_at: null }, select: { id: true } });
  if (!e) return fail("VALIDATION_ERROR", "Escolha uma empresa ativa.", 422, "company_id");
  return ok(e.id);
}

// ---------------------------------------------------------------------------
// A mesma empresa no dinheiro
// ---------------------------------------------------------------------------

const EMPRESAS_DIFERENTES = () =>
  fail(
    "EMPRESAS_DIFERENTES",
    "Esta conta é de outra empresa. Escolha uma conta da empresa desta loja.",
    409,
    "bank_account_id",
  ) as ActionFail;

/** Quem ainda está sem empresa (`company_id` nulo) é da única empresa da conta. */
async function resolverNulos(tx: Tx, a: string | null, b: string | null): Promise<[string | null, string | null]> {
  if (a !== null && b !== null) return [a, b];
  const unica = await empresaUnica(tx);
  return [a ?? unica, b ?? unica];
}

/** Recusa o dinheiro que sairia ou entraria numa conta de empresa diferente da loja. */
export async function exigirMesmaEmpresa(tx: Tx, establishmentId: string, bankAccountId: string): Promise<ActionFail | null> {
  const loja = await tx.establishment.findFirst({ where: { id: establishmentId }, select: { company_id: true } });
  const conta = await tx.bankAccount.findFirst({ where: { id: bankAccountId }, select: { company_id: true } });
  const [a, b] = await resolverNulos(tx, loja?.company_id ?? null, conta?.company_id ?? null);
  return a && b && a !== b ? EMPRESAS_DIFERENTES() : null;
}

/** O mesmo, entre duas lojas (a gerência ou a gaveta de uma loja para a de outra). */
export async function exigirMesmaEmpresaDeLojas(tx: Tx, lojaA: string, lojaB: string): Promise<ActionFail | null> {
  const a = await tx.establishment.findFirst({ where: { id: lojaA }, select: { company_id: true } });
  const b = await tx.establishment.findFirst({ where: { id: lojaB }, select: { company_id: true } });
  const [ea, eb] = await resolverNulos(tx, a?.company_id ?? null, b?.company_id ?? null);
  return ea && eb && ea !== eb
    ? (fail(
        "EMPRESAS_DIFERENTES",
        "Esta loja é de outra empresa. Escolha o dinheiro de uma loja da mesma empresa da conta que está pagando ou recebendo.",
        409,
        "bank_account_id",
      ) as ActionFail)
    : null;
}

/** O mesmo, entre duas contas bancárias. */
export async function exigirMesmaEmpresaDeContas(tx: Tx, contaA: string, contaB: string): Promise<ActionFail | null> {
  const a = await tx.bankAccount.findFirst({ where: { id: contaA }, select: { company_id: true } });
  const b = await tx.bankAccount.findFirst({ where: { id: contaB }, select: { company_id: true } });
  const [ea, eb] = await resolverNulos(tx, a?.company_id ?? null, b?.company_id ?? null);
  return ea && eb && ea !== eb ? EMPRESAS_DIFERENTES() : null;
}
