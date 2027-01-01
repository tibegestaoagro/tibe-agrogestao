import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { delegates } from "@/lib/prisma-delegates";
import { NAO_E_MAQUINA, recusaSeMaquina, recusaUseAFicha, type ActionFail } from "@/lib/emporio/maquina";
import { ehInsumo, NOME_DO_TIPO, recusaSeUsoEConsumo, TIPOS_DO_PRODUTO, type TipoDoProduto } from "@/lib/emporio/tipo-do-produto";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { alcanceDeLeitura, exigir, lojasDoPapel, papelDoEmporio, pode, recusaDe, recusarCaixa, exigirUma } from "@/lib/emporio/papel";
import { precoSugerido, percentualEfetivo } from "@/lib/emporio/preco";
import { camposDeCusto, lerCustosDasLojas, chaveLojaProduto, SEM_MOVIMENTO, type CamposDeCusto } from "@/lib/emporio/custos-da-loja";
import { findUnit } from "@/lib/stock/units";
import { diferencas, dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { gravarLojasDoProduto, lerLojasDosProdutos, valeNaLoja, valeNaLojaWhere } from "@/lib/emporio/lojas-do-produto";
import {
  gravarSegmentosAtivosDoProduto,
  lerSegmentosDosProdutos,
  segmentosPorExtenso,
  temSegmentoWhere,
  type SegmentoDoProduto,
} from "@/lib/emporio/segmentos-do-produto";
import { cnpjValido, normalizarCnpj, UFS } from "@/lib/contatos/cadastro";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { proximoNumero } from "@/lib/emporio/numeracao";
import { empresaParaCadastro, empresaParaTroca, RecusaDeEmpresa, type TxEmpresa } from "@/lib/actions/emporio-empresas";
import { digitoVerificadorEan, normalizarCodigoDeBarras } from "@/lib/emporio/codigo-de-barras";
import type { AppUserRole } from "@/types/next-auth";

/**
 * Meu Empório, F1: estabelecimentos e catálogo (Módulo 39, Q50 a Q59).
 *
 * Nada aqui grava saldo nem custo calculado: lacrado/avulso efetivo, custo da
 * apresentação, percentuais efetivos e preço sugerido são sempre derivados na
 * leitura. A validação é em TypeScript puro de propósito: o agente do WhatsApp
 * chama estas mesmas funções sem passar pelo Zod da rota.
 */

export type Ator = { id: string; role: AppUserRole };

export const EMPORIO_BASE_UNITS = ["quilograma", "litro", "metro", "unidade", "saca", "fardo"] as const;
type BaseUnit = (typeof EMPORIO_BASE_UNITS)[number];

function isBaseUnit(v: unknown): v is BaseUnit {
  return typeof v === "string" && (EMPORIO_BASE_UNITS as readonly string[]).includes(v);
}

/** Q124: espécies atendidas, lista fixa. O rótulo é o que a tela mostra. */
export const EMPORIO_SPECIES = [
  { id: "cao", label: "Cão" },
  { id: "gato", label: "Gato" },
  { id: "bovino", label: "Bovino" },
  { id: "equino", label: "Equino" },
  { id: "ovino_caprino", label: "Ovino e caprino" },
  { id: "suino", label: "Suíno" },
  { id: "aves", label: "Aves" },
  { id: "peixes", label: "Peixes" },
  { id: "outros", label: "Outros" },
] as const;
export const EMPORIO_SPECIES_LABELS: Record<string, string> = Object.fromEntries(
  EMPORIO_SPECIES.map((e) => [e.id, e.label]),
);

/** Minúsculas e sem acento, para a busca do catálogo. */
export function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const NAO_ACHADO = (o: string) => fail("NOT_FOUND", `${o} não encontrado.`, 404);

export function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

/** Percentual de 0 a 1000, ou nulo. Devolve a mensagem da recusa, ou null se vale. */
function recusaPct(v: unknown, rotulo: string): string | null {
  if (v == null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1000) {
    return `${rotulo} deve ficar entre 0 e 1000.`;
  }
  return null;
}

function recusaDinheiro(v: unknown, rotulo: string): string | null {
  if (v == null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    return `${rotulo} não pode ser negativo.`;
  }
  return null;
}

/**
 * Lojas que o ator enxerga: null = todas (Dono e Gerente geral, Q118). Gestor
 * e Vendedor veem só as deles; quem não tem função no Empório não vê nenhuma.
 */
export async function lojasDoAtor(db: TenantPrismaClient, ator: Ator): Promise<Set<string> | null> {
  return lojasDoPapel(await papelDoEmporio(db, ator));
}

/** A loja está no alcance do ator (Dono e Gerente geral veem todas). */
export async function lojaVisivel(db: TenantPrismaClient, ator: Ator, lojaId: string): Promise<boolean> {
  const v = await lojasDoAtor(db, ator);
  return !v || v.has(lojaId);
}

/** Q128: como `lojasDoAtor`, mas o Gestor lê o ESTOQUE de qualquer loja. */
export async function lojasDeEstoque(db: TenantPrismaClient, ator: Ator): Promise<Set<string> | null> {
  return alcanceDeLeitura(await papelDoEmporio(db, ator));
}

// ---------------------------------------------------------------------------
// Estabelecimentos
// ---------------------------------------------------------------------------

export type EstablishmentView = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  document: string | null;
  /** Inscrição estadual da loja (Q506): sai no cabeçalho do papel ao lado do CNPJ. */
  state_registration: string | null;
  phone: string | null;
  whatsapp: string | null;
  state: string | null;
  zip: string | null;
  responsible_user_id: string | null;
  allow_negative_stock: boolean;
  /** Q695: a sangria e o malote desta loja aguardam confirmação. */
  handover_confirmation_required: boolean;
  max_discount_pct: number | null;
  default_expense_pct: number | null;
  default_profit_pct: number | null;
  area_m2: number | null;
  employees_count: number | null;
  archived_at: string | null;
  user_ids: string[];
  /** Documento Mestre: a empresa da loja. Nulo só na conta que ainda não criou a estrutura. */
  company_id: string | null;
};

type EstablishmentRow = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  document: string | null;
  state_registration: string | null;
  phone: string | null;
  whatsapp: string | null;
  state: string | null;
  zip: string | null;
  responsible_user_id: string | null;
  allow_negative_stock: boolean;
  handover_confirmation_required: boolean;
  max_discount_pct: unknown;
  default_expense_pct: unknown;
  default_profit_pct: unknown;
  area_m2: unknown;
  employees_count: number | null;
  archived_at: Date | null;
  user_links: { user_id: string }[];
  company_id: string | null;
};

function viewEstabelecimento(e: EstablishmentRow): EstablishmentView {
  return {
    id: e.id,
    name: e.name,
    address: e.address,
    city: e.city,
    document: e.document,
    state_registration: e.state_registration,
    phone: e.phone,
    whatsapp: e.whatsapp,
    state: e.state,
    zip: e.zip,
    responsible_user_id: e.responsible_user_id,
    allow_negative_stock: e.allow_negative_stock,
    handover_confirmation_required: e.handover_confirmation_required,
    max_discount_pct: decToNum(e.max_discount_pct),
    default_expense_pct: decToNum(e.default_expense_pct),
    default_profit_pct: decToNum(e.default_profit_pct),
    area_m2: decToNum(e.area_m2),
    employees_count: e.employees_count,
    archived_at: isoOrNull(e.archived_at),
    user_ids: e.user_links.map((l) => l.user_id),
    company_id: e.company_id,
  };
}

const INCLUDE_LOJA = { user_links: { select: { user_id: true } } } as const;

export async function listarEstabelecimentosAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { incluir_arquivados?: boolean } = {},
): Promise<ActionResult<EstablishmentView[]>> {
  const visiveis = await lojasDoAtor(db, ator);
  const linhas = await db.establishment.findMany({
    where: {
      ...(opts.incluir_arquivados ? {} : { archived_at: null }),
      ...(visiveis ? { id: { in: [...visiveis] } } : {}),
    },
    include: INCLUDE_LOJA,
    orderBy: { name: "asc" },
  });
  return ok(linhas.map(viewEstabelecimento));
}

export async function lerEstabelecimentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<EstablishmentView>> {
  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !visiveis.has(id)) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  const e = await db.establishment.findFirst({ where: { id }, include: INCLUDE_LOJA });
  if (!e) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  return ok(viewEstabelecimento(e));
}

/** `kind` (Q121) não existe mais: se vier no corpo, ninguém lê. */
export type EstablishmentInput = {
  name?: string;
  address?: string | null;
  city?: string | null;
  document?: string | null;
  /** Até 30 caracteres, aparado; vazio vira nulo. */
  state_registration?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  state?: string | null;
  zip?: string | null;
  responsible_user_id?: string | null;
  allow_negative_stock?: boolean;
  /** Q695: ligado, a sangria e o malote aguardam confirmação; quem muda é o Gestor da loja. */
  handover_confirmation_required?: boolean;
  max_discount_pct?: number | null;
  default_expense_pct?: number | null;
  default_profit_pct?: number | null;
  area_m2?: number | null;
  employees_count?: number | null;
  /** Documento Mestre: a empresa. Sem ele, vale a única empresa ativa; com mais de uma, `COMPANY_REQUIRED`. */
  company_id?: string | null;
};

/** Validação comum à criação e à edição; só olha o que veio (`undefined` = não mexe). */
async function validarLoja(
  db: TenantPrismaClient,
  input: EstablishmentInput,
  selfId: string | null,
): Promise<
  ActionResult<{
    name?: string;
    document?: string | null;
    state_registration?: string | null;
    state?: string | null;
    zip?: string | null;
  }>
> {
  if (input.handover_confirmation_required !== undefined && typeof input.handover_confirmation_required !== "boolean") {
    return fail("VALIDATION_ERROR", "Diga se a loja pede confirmação.", 422, "handover_confirmation_required");
  }
  let nome: string | undefined;
  if (input.name !== undefined) {
    nome = String(input.name ?? "").trim();
    if (!nome) return fail("VALIDATION_ERROR", "Informe o nome da loja.", 422, "name");
    const igual = await db.establishment.findFirst({
      where: { name: { equals: nome, mode: "insensitive" }, ...(selfId ? { NOT: { id: selfId } } : {}) },
    });
    if (igual) {
      return fail("DUPLICATE_NAME", `Já existe uma loja chamada "${igual.name}".`, 409, "name");
    }
  }
  const descMax = input.max_discount_pct;
  if (descMax != null && (typeof descMax !== "number" || !Number.isFinite(descMax) || descMax < 0 || descMax > 100)) {
    return fail("VALIDATION_ERROR", "O desconto máximo deve ficar entre 0 e 100.", 422, "max_discount_pct");
  }
  const rd = recusaPct(input.default_expense_pct, "O percentual de despesas");
  if (rd) return fail("VALIDATION_ERROR", rd, 422, "default_expense_pct");
  const rl = recusaPct(input.default_profit_pct, "O percentual de lucro");
  if (rl) return fail("VALIDATION_ERROR", rl, 422, "default_profit_pct");
  const area = input.area_m2;
  if (area != null && (typeof area !== "number" || !Number.isFinite(area) || area < 0 || area > 999999.99)) {
    return fail("VALIDATION_ERROR", "Informe a área em m², de 0 a 999.999,99.", 422, "area_m2");
  }
  const func = input.employees_count;
  if (func != null && (typeof func !== "number" || !Number.isInteger(func) || func < 0 || func > 100000)) {
    return fail("VALIDATION_ERROR", "Informe o número de funcionários, inteiro, de 0 a 100.000.", 422, "employees_count");
  }
  if (input.responsible_user_id) {
    const u = await db.user.findFirst({ where: { id: input.responsible_user_id, active: true } });
    if (!u) return fail("VALIDATION_ERROR", "Responsável inválido.", 422, "responsible_user_id");
  }
  let document: string | null | undefined;
  if (input.document !== undefined) {
    const bruto = String(input.document ?? "").trim();
    if (!bruto) document = null;
    else {
      document = normalizarCnpj(bruto);
      if (!cnpjValido(document)) return fail("VALIDATION_ERROR", "CNPJ inválido. Confira os 14 caracteres.", 422, "document");
    }
  }
  let state_registration: string | null | undefined;
  if (input.state_registration !== undefined) {
    const bruto = String(input.state_registration ?? "").trim();
    if (bruto.length > 30) {
      return fail("VALIDATION_ERROR", "A inscrição estadual aceita até 30 caracteres.", 422, "state_registration");
    }
    state_registration = bruto || null;
  }
  let state: string | null | undefined;
  if (input.state !== undefined) {
    const bruto = String(input.state ?? "").trim().toUpperCase();
    if (!bruto) state = null;
    else {
      state = bruto;
      if (!UFS.includes(state)) return fail("VALIDATION_ERROR", "Escolha a UF da lista.", 422, "state");
    }
  }
  let zip: string | null | undefined;
  if (input.zip !== undefined) {
    const bruto = String(input.zip ?? "").trim();
    if (!bruto) zip = null;
    else {
      zip = bruto.replace(/\D/g, "");
      if (zip.length !== 8) return fail("VALIDATION_ERROR", "CEP inválido. Use os 8 números.", 422, "zip");
    }
  }
  for (const campo of ["phone", "whatsapp"] as const) {
    const v = input[campo];
    if (v != null && String(v).trim().length > 40) {
      return fail("VALIDATION_ERROR", "Use até 40 caracteres.", 422, campo);
    }
  }
  return ok({ name: nome, document, state_registration, state, zip });
}

const ROTULOS_LOJA: Record<string, string> = {
  name: "Nome",
  address: "Endereço",
  city: "Cidade",
  document: "CNPJ",
  state_registration: "Inscrição estadual",
  phone: "Telefone",
  whatsapp: "WhatsApp",
  state: "UF",
  zip: "CEP",
  responsible_user_id: "Responsável",
  allow_negative_stock: "Estoque negativo liberado",
  handover_confirmation_required: "Pedir confirmação de quem recebe o dinheiro",
  max_discount_pct: "Desconto máximo (%)",
  default_expense_pct: "Despesas padrão (%)",
  default_profit_pct: "Lucro padrão (%)",
  area_m2: "Área (m²)",
  employees_count: "Funcionários",
};

function pegarLoja(e: {
  name: string;
  address: string | null;
  city: string | null;
  document: string | null;
  state_registration: string | null;
  phone: string | null;
  whatsapp: string | null;
  state: string | null;
  zip: string | null;
  responsible_user_id: string | null;
  allow_negative_stock: boolean;
  handover_confirmation_required: boolean;
  max_discount_pct: unknown;
  default_expense_pct: unknown;
  default_profit_pct: unknown;
  area_m2: unknown;
  employees_count: number | null;
}): Record<string, unknown> {
  return {
    name: e.name,
    address: e.address,
    city: e.city,
    document: e.document,
    state_registration: e.state_registration,
    phone: e.phone,
    whatsapp: e.whatsapp,
    state: e.state,
    zip: e.zip,
    responsible_user_id: e.responsible_user_id,
    allow_negative_stock: e.allow_negative_stock,
    handover_confirmation_required: e.handover_confirmation_required,
    max_discount_pct: decToNum(e.max_discount_pct as never),
    default_expense_pct: decToNum(e.default_expense_pct as never),
    default_profit_pct: decToNum(e.default_profit_pct as never),
    area_m2: decToNum(e.area_m2 as never),
    employees_count: e.employees_count,
  };
}

export async function criarEstabelecimentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: EstablishmentInput,
): Promise<ActionResult<EstablishmentView>> {
  const neg = await exigir(db, ator, "conta", "criar uma loja");
  if (neg) return neg;
  if (input.name === undefined) return fail("VALIDATION_ERROR", "Informe o nome da loja.", 422, "name");
  const v = await validarLoja(db, input, null);
  if (!v.ok) return v;

  try {
    const e = await db.$transaction(async (tx) => {
      const empresa = await empresaParaCadastro(tx as unknown as TxEmpresa, input.company_id);
      if (!empresa.ok) throw new RecusaDeEmpresa(empresa);
      const criada = await tx.establishment.create({
        data: scoped({
          company_id: empresa.data,
          name: v.data.name as string,
          address: input.address?.trim() || null,
          city: input.city?.trim() || null,
          document: v.data.document ?? null,
          state_registration: v.data.state_registration ?? null,
          phone: input.phone?.trim() || null,
          whatsapp: input.whatsapp?.trim() || null,
          state: v.data.state ?? null,
          zip: v.data.zip ?? null,
          responsible_user_id: input.responsible_user_id ?? null,
          allow_negative_stock: input.allow_negative_stock ?? false,
          handover_confirmation_required: input.handover_confirmation_required ?? false,
          max_discount_pct: input.max_discount_pct ?? null,
          default_expense_pct: input.default_expense_pct ?? null,
          default_profit_pct: input.default_profit_pct ?? null,
          area_m2: input.area_m2 ?? null,
          employees_count: input.employees_count ?? null,
        }),
        include: INCLUDE_LOJA,
      });
      await tx.cashRegister.create({
        data: scoped({ establishment_id: criada.id, number: 1, created_by_user_id: ator.id }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "estabelecimento.criar",
        establishment_id: criada.id,
        target_type: "estabelecimento",
        target_id: criada.id,
        summary: `Criou a loja ${criada.name}`,
      });
      return criada;
    });
    return ok(viewEstabelecimento(e));
  } catch (err) {
    if (err instanceof RecusaDeEmpresa) return err.recusa;
    if (ehErroUnico(err)) return fail("DUPLICATE_NAME", "Já existe uma loja com esse nome.", 409, "name");
    throw err;
  }
}

export async function editarEstabelecimentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: EstablishmentInput,
): Promise<ActionResult<EstablishmentView>> {
  const papel = await papelDoEmporio(db, ator);
  if (!pode(papel, "gestor_da_loja")) {
    // O Financeiro só mexe nas bases do rateio (área e funcionários); o resto da loja segue com o gestor.
    const soBases =
      pode(papel, "dinheiro") &&
      Object.entries(input).every(([k, v]) => v === undefined || k === "area_m2" || k === "employees_count");
    if (!soBases) return recusaDe("gestor_da_loja", "editar os dados da loja");
  }
  if (input.allow_negative_stock !== undefined) {
    const negConta = await exigir(db, ator, "conta", "liberar o estoque negativo");
    if (negConta) return negConta;
  }
  if (input.company_id !== undefined) {
    const negEmpresa = await exigir(db, ator, "conta", "mudar a empresa da loja");
    if (negEmpresa) return negEmpresa;
  }
  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !visiveis.has(id)) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  const atual = await db.establishment.findFirst({ where: { id } });
  if (!atual) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  // Q695: a chave decide quem confere o dinheiro desta loja, então é do Gestor DELA.
  const chave = input.handover_confirmation_required;
  if (chave !== undefined && chave !== atual.handover_confirmation_required && !pode(papel, "gestor_da_loja", id)) {
    return recusaDe("gestor_da_loja", "mudar a confirmação do dinheiro desta loja");
  }

  const v = await validarLoja(db, input, id);
  if (!v.ok) return v;

  try {
    const e = await db.$transaction(async (tx) => {
      let empresaDepois: string | undefined;
      if (input.company_id !== undefined) {
        const troca = await empresaParaTroca(tx as unknown as TxEmpresa, input.company_id);
        if (!troca.ok) throw new RecusaDeEmpresa(troca);
        empresaDepois = troca.data;
      }
      const atualizada = await tx.establishment.update({
        where: { id },
        data: {
          ...(empresaDepois !== undefined ? { company_id: empresaDepois } : {}),
          ...(v.data.name !== undefined ? { name: v.data.name } : {}),
          ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
          ...(input.city !== undefined ? { city: input.city?.trim() || null } : {}),
          ...(v.data.document !== undefined ? { document: v.data.document } : {}),
          ...(v.data.state_registration !== undefined ? { state_registration: v.data.state_registration } : {}),
          ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
          ...(input.whatsapp !== undefined ? { whatsapp: input.whatsapp?.trim() || null } : {}),
          ...(v.data.state !== undefined ? { state: v.data.state } : {}),
          ...(v.data.zip !== undefined ? { zip: v.data.zip } : {}),
          ...(input.responsible_user_id !== undefined ? { responsible_user_id: input.responsible_user_id } : {}),
          ...(input.allow_negative_stock !== undefined ? { allow_negative_stock: input.allow_negative_stock } : {}),
          ...(input.handover_confirmation_required !== undefined
            ? { handover_confirmation_required: input.handover_confirmation_required }
            : {}),
          ...(input.max_discount_pct !== undefined ? { max_discount_pct: input.max_discount_pct } : {}),
          ...(input.default_expense_pct !== undefined ? { default_expense_pct: input.default_expense_pct } : {}),
          ...(input.default_profit_pct !== undefined ? { default_profit_pct: input.default_profit_pct } : {}),
          ...(input.area_m2 !== undefined ? { area_m2: input.area_m2 } : {}),
          ...(input.employees_count !== undefined ? { employees_count: input.employees_count } : {}),
        },
        include: INCLUDE_LOJA,
      });
      const mudancas = diferencas(
        pegarLoja(atual),
        pegarLoja(atualizada),
        ROTULOS_LOJA,
        { allow_negative_stock: (x) => (x ? "Sim" : "Não"), handover_confirmation_required: (x) => (x ? "Sim" : "Não") },
      );
      if (atualizada.company_id !== atual.company_id) {
        const empresas = await tx.emporioCompany.findMany({
          where: { id: { in: [atual.company_id, atualizada.company_id].filter((x): x is string => !!x) } },
          select: { id: true, name: true },
        });
        const nome = (cid: string | null) => empresas.find((x) => x.id === cid)?.name ?? null;
        mudancas.push({ campo: "Empresa", antes: nome(atual.company_id), depois: nome(atualizada.company_id) });
      }
      if (mudancas.length > 0) {
        await registrarNoHistorico(tx, ator, {
          action: "estabelecimento.editar",
          establishment_id: id,
          target_type: "estabelecimento",
          target_id: id,
          summary: `Editou os dados da ${atualizada.name}`,
          changes: mudancas,
        });
      }
      return atualizada;
    });
    return ok(viewEstabelecimento(e));
  } catch (err) {
    if (err instanceof RecusaDeEmpresa) return err.recusa;
    if (ehErroUnico(err)) return fail("DUPLICATE_NAME", "Já existe uma loja com esse nome.", 409, "name");
    throw err;
  }
}

export async function arquivarEstabelecimentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  archived: boolean,
): Promise<ActionResult<EstablishmentView>> {
  const neg = await exigir(db, ator, "conta", "arquivar uma loja");
  if (neg) return neg;
  if (typeof archived !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se é para arquivar ou desarquivar.", 422, "archived");
  }
  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !visiveis.has(id)) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  const atual = await db.establishment.findFirst({ where: { id } });
  if (!atual) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  const e = await db.$transaction(async (tx) => {
    const atualizada = await tx.establishment.update({
      where: { id },
      data: { archived_at: archived ? (atual.archived_at ?? new Date()) : null },
      include: INCLUDE_LOJA,
    });
    await registrarNoHistorico(tx, ator, {
      action: "estabelecimento.arquivar",
      establishment_id: id,
      target_type: "estabelecimento",
      target_id: id,
      summary: `${archived ? "Arquivou" : "Reativou"} a loja ${atual.name}`,
    });
    return atualizada;
  });
  return ok(viewEstabelecimento(e));
}

export async function definirVinculosAction(
  db: TenantPrismaClient,
  ator: Ator,
  establishment_id: string,
  user_ids: string[],
): Promise<ActionResult<EstablishmentView>> {
  const neg = await exigir(db, ator, "conta", "definir quem trabalha na loja");
  if (neg) return neg;
  if (!Array.isArray(user_ids) || user_ids.some((u) => typeof u !== "string")) {
    return fail("VALIDATION_ERROR", "Informe a lista de usuários.", 422, "user_ids");
  }
  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !visiveis.has(establishment_id)) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  const loja = await db.establishment.findFirst({ where: { id: establishment_id } });
  if (!loja) return fail("NOT_FOUND", "Loja não encontrada.", 404);

  const unicos = [...new Set(user_ids)];
  if (unicos.length > 0) {
    const validos = await db.user.findMany({
      where: { id: { in: unicos }, active: true },
      select: { id: true },
    });
    if (validos.length !== unicos.length) {
      return fail("VALIDATION_ERROR", "Algum usuário da lista não existe ou está inativo.", 422, "user_ids");
    }
  }

  const nomesDe = async (ids: string[]) =>
    (await db.user.findMany({ where: { id: { in: ids } }, select: { name: true }, orderBy: { name: "asc" } })).map(
      (u) => u.name,
    );
  const antesIds = (
    await db.userEstablishment.findMany({ where: { establishment_id, user: { active: true } }, select: { user_id: true } })
  ).map(
    (v) => v.user_id,
  );
  const [nomesAntes, nomesDepois] = await Promise.all([nomesDe(antesIds), nomesDe(unicos)]);

  await db.$transaction(async (tx) => {
    // Só os ativos: quem está desativado guarda as lojas para o Reativar (Q190).
    await tx.userEstablishment.deleteMany({ where: { establishment_id, user: { active: true } } });
    if (unicos.length > 0) {
      await tx.userEstablishment.createMany({
        data: unicos.map((user_id) => scoped({ user_id, establishment_id })),
      });
    }
    await registrarNoHistorico(tx, ator, {
      action: "vinculos.definir",
      establishment_id,
      target_type: "estabelecimento",
      target_id: establishment_id,
      summary: `Definiu quem trabalha na ${loja.name} (${unicos.length} ${unicos.length === 1 ? "pessoa" : "pessoas"})`,
      changes: diferencas({ pessoas: nomesAntes }, { pessoas: nomesDepois }, { pessoas: "Quem trabalha na loja" }),
    });
  });

  const e = await db.establishment.findFirst({ where: { id: establishment_id }, include: INCLUDE_LOJA });
  if (!e) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  return ok(viewEstabelecimento(e));
}

// ---------------------------------------------------------------------------
// Produtos do Empório
// ---------------------------------------------------------------------------

export type PresentationView = {
  id: string;
  name: string;
  base_qty: number;
  /** `base_qty` vezes o conteúdo do produto (3 casas); nulo em produto sem conteúdo. */
  content_equivalent: number | null;
  is_sealed_package: boolean;
  /** Q358: EAN-8 ou EAN-13 (o UPC-A de 12 fica com o "0" na frente); nulo sem código. */
  barcode: string | null;
  /** Q486: só para compra, não se vende. */
  purchase_only: boolean;
  archived_at: string | null;
};

/**
 * Os campos de custo (Q297, Q299) vêm por APRESENTAÇÃO (a unidade-base vezes a
 * `base_qty`), como o `cost` de sempre, e valem para a loja da linha.
 */
export type PriceRowView = CamposDeCusto & {
  establishment_id: string;
  establishment_name: string;
  presentation_id: string;
  price: number | null;
  cost: number | null;
  expense_pct: number | null;
  profit_pct: number | null;
  expense_pct_efetivo: number;
  profit_pct_efetivo: number;
  suggested_price: number | null;
};

export type EmporioProductView = {
  id: string;
  product_id: string;
  name: string;
  category_id: string;
  category_name: string;
  brand: string | null;
  base_unit: string;
  content_qty: number | null;
  content_unit: string | null;
  manufacturer: string | null;
  internal_code: string | null;
  species: string[];
  kind: TipoDoProduto;
  /** Derivado de `kind`, mantido pelo contrato. */
  is_supply: boolean;
  created_in_emporio: boolean;
  reference_cost: number | null;
  track_sealed: boolean | null;
  track_sealed_efetivo: boolean;
  track_lot: boolean;
  track_expiry: boolean;
  expense_pct: number | null;
  profit_pct: number | null;
  archived_at: string | null;
  /** Q638: vale em todas as lojas; `stores` vem vazio nesse caso. */
  all_stores: boolean;
  /** Só lojas ativas; vazio com `all_stores` falso = todas as marcadas estão arquivadas. */
  stores: { id: string; name: string }[];
  /** Q633: por nome, arquivados inclusive; vazio = sem segmento. */
  segments: SegmentoDoProduto[];
};

export type EmporioProductDetail = EmporioProductView & {
  presentations: PresentationView[];
  prices: PriceRowView[];
};

export type ProdutoRow = {
  id: string;
  product_id: string;
  base_unit: string;
  content_qty: unknown;
  content_unit: string | null;
  manufacturer: string | null;
  internal_code: string | null;
  species: string[];
  kind: TipoDoProduto;
  created_in_emporio: boolean;
  reference_cost: unknown;
  track_sealed: boolean | null;
  track_lot: boolean;
  track_expiry: boolean;
  expense_pct: unknown;
  profit_pct: unknown;
  archived_at: Date | null;
  product: { name: string; brand: string | null; category_id: string; category: { name: string } };
  presentations: {
    id: string;
    name: string;
    base_qty: unknown;
    is_sealed_package: boolean;
    barcode: string | null;
    purchase_only: boolean;
    archived_at: Date | null;
  }[];
};

export const INCLUDE_PRODUTO = {
  product: { include: { category: true } },
  presentations: { orderBy: { name: "asc" } },
} as const;

/** Q57: escolha explícita vale; senão, ligado quando há fechada E não fechada ativas. Uso e consumo, nunca (Q712). */
export function lacradoEfetivo(p: {
  kind?: TipoDoProduto;
  track_sealed: boolean | null;
  presentations: { is_sealed_package: boolean; archived_at: Date | null }[];
}): boolean {
  if (p.kind === "uso_consumo") return false;
  if (p.track_sealed != null) return p.track_sealed;
  const ativas = p.presentations.filter((x) => !x.archived_at);
  return ativas.some((x) => x.is_sealed_package) && ativas.some((x) => !x.is_sealed_package);
}

type LojasDaView = EmporioProductView["stores"];

/** Só os produtos restritos, com as lojas ativas em ordem de nome; ausente do mapa = todas. */
async function lerLojasDaView(
  db: TenantPrismaClient,
  restritos: Map<string, Set<string>>,
): Promise<Map<string, LojasDaView>> {
  if (restritos.size === 0) return new Map();
  const ativas = await db.establishment.findMany({
    where: { archived_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return new Map([...restritos].map(([id, marcadas]) => [id, ativas.filter((l) => marcadas.has(l.id))]));
}

/** Q647: quem edita o produto e enxerga todas as lojas ativas. */
export async function podeMudarLojasDoProduto(db: TenantPrismaClient, ator: Ator): Promise<boolean> {
  if (await exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"])) return false;
  const visiveis = await lojasDoAtor(db, ator);
  if (!visiveis) return true;
  const ativas = await db.establishment.findMany({ where: { archived_at: null }, select: { id: true } });
  return ativas.every((l) => visiveis.has(l.id));
}

export const RECUSA_QUEM_MUDA_AS_LOJAS = "Só quem enxerga todas as lojas muda as lojas de um produto.";

/** A lista "Só estas": sem repetidos, com pelo menos uma loja, todas ativas e do tenant. */
export async function validarLojasPedidas(db: TenantPrismaClient, storeIds: unknown): Promise<ActionResult<string[]>> {
  if (!Array.isArray(storeIds) || storeIds.length === 0 || !storeIds.every((s) => typeof s === "string" && s)) {
    return fail("VALIDATION_ERROR", "Marque pelo menos uma loja, ou escolha Todas as lojas.", 422, "store_ids");
  }
  const ids = [...new Set(storeIds as string[])];
  const achadas = await db.establishment.findMany({ where: { id: { in: ids }, archived_at: null }, select: { id: true } });
  if (achadas.length !== ids.length) return fail("NOT_FOUND", "Loja não encontrada.", 404, "store_ids");
  return ok(ids);
}

/** D10: a lista inteira dos segmentos ativos; arquivado só passa se o produto já o tem (`atuais`). */
async function validarSegmentosDoProduto(
  db: TenantPrismaClient,
  segmentIds: unknown,
  atuais: SegmentoDoProduto[],
): Promise<ActionResult<string[]>> {
  const recusa = () => fail("NOT_FOUND", "Segmento não encontrado.", 404, "segment_ids");
  if (!Array.isArray(segmentIds) || !segmentIds.every((s) => typeof s === "string" && s)) return recusa();
  const ids = [...new Set(segmentIds as string[])];
  const achados = await db.emporioSegment.findMany({ where: { id: { in: ids } }, select: { id: true, archived_at: true } });
  const tinha = new Set(atuais.map((s) => s.id));
  if (achados.length !== ids.length || achados.some((s) => s.archived_at && !tinha.has(s.id))) return recusa();
  return ok(achados.filter((s) => !s.archived_at).map((s) => s.id));
}

function viewProduto(
  p: ProdutoRow,
  lojas: LojasDaView | undefined,
  segmentos: SegmentoDoProduto[] | undefined,
): EmporioProductView {
  return {
    id: p.id,
    product_id: p.product_id,
    name: p.product.name,
    category_id: p.product.category_id,
    category_name: p.product.category.name,
    brand: p.product.brand,
    base_unit: p.base_unit,
    content_qty: decToNum(p.content_qty),
    content_unit: p.content_unit,
    manufacturer: p.manufacturer,
    internal_code: p.internal_code,
    species: p.species,
    kind: p.kind,
    is_supply: ehInsumo(p.kind),
    created_in_emporio: p.created_in_emporio,
    reference_cost: decToNum(p.reference_cost),
    track_sealed: p.track_sealed,
    track_sealed_efetivo: lacradoEfetivo(p),
    track_lot: p.track_lot,
    track_expiry: p.track_expiry,
    expense_pct: decToNum(p.expense_pct),
    profit_pct: decToNum(p.profit_pct),
    archived_at: isoOrNull(p.archived_at),
    all_stores: lojas === undefined,
    stores: lojas ?? [],
    segments: segmentos ?? [],
  };
}

export async function listarProdutosEmporioAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: {
    incluir_arquivados?: boolean;
    q?: string;
    species?: string;
    establishment_id?: string;
    /** Id do segmento ou `"none"` (sem segmento). */
    segment_id?: string;
    kind?: TipoDoProduto;
  } = {},
): Promise<ActionResult<EmporioProductView[]>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver os produtos");
  if (foraDoCaixa) return foraDoCaixa;
  if (opts.species != null && opts.species !== "" && !ehEspecie(opts.species)) {
    return fail("VALIDATION_ERROR", mensagemEspecie(), 422, "species");
  }
  if (opts.kind) {
    const rk = recusaTipo(opts.kind);
    if (rk) return rk;
  }
  const lojaId = opts.establishment_id || null;
  if (lojaId) {
    const loja = (await lojaVisivel(db, ator, lojaId))
      ? await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } })
      : null;
    if (!loja) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const linhas = await db.emporioProduct.findMany({
    where: {
      ...NAO_E_MAQUINA,
      ...(lojaId ? valeNaLojaWhere(lojaId) : {}),
      ...(opts.incluir_arquivados ? {} : { archived_at: null }),
      ...(opts.species ? { species: { has: opts.species } } : {}),
      ...(opts.kind ? { kind: opts.kind } : {}),
      ...(opts.segment_id ? temSegmentoWhere(opts.segment_id) : {}),
    },
    include: INCLUDE_PRODUTO,
  });
  // A busca é em memória, como o resto do projeto (NFD): o catálogo de uma loja cabe na tela.
  const termo = semAcento(String(opts.q ?? "").trim());
  const achadas = termo
    ? linhas.filter((p) =>
        [p.product.name, p.product.brand, p.manufacturer, p.internal_code].some(
          (campo) => campo != null && semAcento(campo).includes(termo),
        ),
      )
    : linhas;
  const lojasDe = await lerLojasDaView(db, await lerLojasDosProdutos(db, achadas.map((p) => p.id)));
  const segmentosDe = await lerSegmentosDosProdutos(db, achadas.map((p) => p.id));
  const views = achadas.map((p) => viewProduto(p, lojasDe.get(p.id), segmentosDe.get(p.id)));
  views.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return ok(views);
}

export type CandidatoView = {
  id: string;
  name: string;
  category_id: string;
  category_name: string;
  brand: string | null;
  unit: string;
};

export async function listarCandidatosAction(
  db: TenantPrismaClient,
  ator: Ator,
): Promise<ActionResult<CandidatoView[]>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver os produtos");
  if (foraDoCaixa) return foraDoCaixa;
  const produtos = await db.product.findMany({
    where: { archived_at: null, emporio: { is: null } },
    include: { category: true },
    orderBy: { name: "asc" },
  });
  return ok(
    produtos.map((p) => ({
      id: p.id,
      name: p.name,
      category_id: p.category_id,
      category_name: p.category.name,
      brand: p.brand,
      unit: p.unit,
    })),
  );
}

export async function lerProdutoEmporioAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<EmporioProductDetail>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver os produtos");
  if (foraDoCaixa) return foraDoCaixa;
  const p = await db.emporioProduct.findFirst({ where: { id }, include: INCLUDE_PRODUTO });
  if (!p) return NAO_ACHADO("Produto");

  const visiveis = await lojasDoAtor(db, ator);
  const doAtor = await db.establishment.findMany({
    where: {
      archived_at: null,
      ...(visiveis ? { id: { in: [...visiveis] } } : {}),
    },
    orderBy: { name: "asc" },
  });
  const restritos = await lerLojasDosProdutos(db, [id]);
  const lojas = doAtor.filter((l) => valeNaLoja(restritos, id, l.id));
  const ativas = p.presentations.filter((x) => !x.archived_at);
  const precos = ativas.length
    ? await db.presentationPrice.findMany({
        where: { presentation_id: { in: ativas.map((x) => x.id) } },
      })
    : [];
  const porPar = new Map(precos.map((x) => [`${x.establishment_id}:${x.presentation_id}`, x]));

  const custoRef = decToNum(p.reference_cost);
  const pctProdutoDesp = decToNum(p.expense_pct);
  const pctProdutoLucro = decToNum(p.profit_pct);

  const custosDaLoja = await lerCustosDasLojas(
    db as unknown as Parameters<typeof lerCustosDasLojas>[0],
    lojas.map((l) => l.id),
    [p.product_id],
  );

  const prices: PriceRowView[] = [];
  for (const loja of lojas) {
    const resultadoCusto = custosDaLoja.get(chaveLojaProduto(loja.id, p.product_id)) ?? SEM_MOVIMENTO;
    for (const ap of ativas) {
      const linha = porPar.get(`${loja.id}:${ap.id}`);
      const custo =
        custoRef == null ? null : Math.round(custoRef * (decToNum(ap.base_qty) ?? 0) * 10000) / 10000;
      const exDesp = decToNum(linha?.expense_pct);
      const exLucro = decToNum(linha?.profit_pct);
      const desp = percentualEfetivo(exDesp, pctProdutoDesp, decToNum(loja.default_expense_pct));
      const lucro = percentualEfetivo(exLucro, pctProdutoLucro, decToNum(loja.default_profit_pct));
      const baseQty = decToNum(ap.base_qty) ?? 0;
      const custoNovo = camposDeCusto(resultadoCusto, custoRef, baseQty);
      prices.push({
        ...custoNovo,
        establishment_id: loja.id,
        establishment_name: loja.name,
        presentation_id: ap.id,
        price: decToNum(linha?.price),
        cost: custo,
        expense_pct: exDesp,
        profit_pct: exLucro,
        expense_pct_efetivo: desp,
        profit_pct_efetivo: lucro,
        suggested_price: precoSugerido(custoNovo.suggested_cost, desp, lucro),
      });
    }
  }

  const lojasDe = await lerLojasDaView(db, restritos);
  return ok({
    ...viewProduto(p, lojasDe.get(id), (await lerSegmentosDosProdutos(db, [id])).get(id)),
    presentations: p.presentations.map((a) => viewApresentacao(a, p.content_qty)),
    prices,
  });
}

function viewApresentacao(a: ProdutoRow["presentations"][number], conteudo: unknown): PresentationView {
  const base = decToNum(a.base_qty) ?? 0;
  const c = decToNum(conteudo);
  return {
    id: a.id,
    name: a.name,
    base_qty: base,
    content_equivalent: c == null ? null : Math.round(base * c * 1000) / 1000,
    is_sealed_package: a.is_sealed_package,
    barcode: a.barcode,
    purchase_only: a.purchase_only,
    archived_at: isoOrNull(a.archived_at),
  };
}

/** Em que unidades o conteúdo de cada unidade-base pode ser dado (Q123). */
const CONTEUDO_PERMITIDO: Record<string, readonly string[]> = {
  saca: ["quilograma", "litro"],
  fardo: ["quilograma", "litro", "unidade"],
  unidade: ["quilograma", "litro"],
};
const CONTEUDO_OBRIGATORIO = ["saca", "fardo"];

type Recusa = { field: string; message: string };

const abbrDe = (id: string) => findUnit(id)?.abbr ?? id;

/** Número no formato brasileiro, sem casas desnecessárias: 10, 2,5, 1.000. */
function numeroBR(n: number): string {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

/** Valida o par conteúdo/unidade contra a unidade-base. Só roda na criação (o conteúdo é fixo). */
function recusaConteudo(baseUnit: string, qty: unknown, unit: unknown): Recusa | null {
  const temQtd = qty != null;
  const temUnid = unit != null && unit !== "";
  const permitidas = CONTEUDO_PERMITIDO[baseUnit];
  if (!permitidas) {
    if (temQtd || temUnid) {
      return { field: "content_qty", message: "Produto em quilograma, litro ou metro não tem conteúdo." };
    }
    return null;
  }
  const obrigatorio = CONTEUDO_OBRIGATORIO.includes(baseUnit);
  if (!temQtd && !temUnid && !obrigatorio) return null;

  if (!temQtd) {
    return { field: "content_qty", message: `Informe quanto cabe ${baseUnit === "saca" ? "na saca" : baseUnit === "fardo" ? "no fardo" : "na unidade"}.` };
  }
  if (typeof qty !== "number" || !Number.isFinite(qty) || qty <= 0) {
    return { field: "content_qty", message: "O conteúdo deve ser maior que zero." };
  }
  if (!temUnid) return { field: "content_unit", message: "Escolha a unidade do conteúdo." };
  if (typeof unit !== "string" || !permitidas.includes(unit)) {
    const nomes = permitidas.map((u) => findUnit(u)?.label.toLowerCase() ?? u).join(", ");
    return { field: "content_unit", message: `Para ${baseUnit}, a unidade do conteúdo deve ser: ${nomes}.` };
  }
  if (Math.abs(qty * 1000 - Math.round(qty * 1000)) > 1e-6) {
    return { field: "content_qty", message: "O conteúdo aceita até 3 casas decimais." };
  }
  if (unit === "unidade" && !Number.isInteger(qty)) {
    return { field: "content_qty", message: "Conteúdo em unidades deve ser um número inteiro." };
  }
  return null;
}

/** Texto opcional com teto de tamanho. */
function recusaTexto(v: unknown, max: number, rotulo: string): string | null {
  if (v == null) return null;
  if (typeof v !== "string") return `${rotulo} deve ser um texto.`;
  if (v.trim().length > max) return `${rotulo} aceita até ${max} caracteres.`;
  return null;
}

function ehEspecie(v: unknown): boolean {
  return typeof v === "string" && EMPORIO_SPECIES.some((e) => e.id === v);
}
function mensagemEspecie(): string {
  return `Escolha espécies da lista: ${EMPORIO_SPECIES.map((e) => e.label.toLowerCase()).join(", ")}.`;
}

type DadosProduto = {
  brand?: string | null;
  manufacturer?: string | null;
  internal_code?: string | null;
  species?: string[];
};

/** Marca, fabricante, código e espécie (Q124): comum à criação e à edição. */
function validarDados(input: DadosProduto): Recusa | null {
  const rb = recusaTexto(input.brand, 80, "A marca");
  if (rb) return { field: "brand", message: rb };
  const rm = recusaTexto(input.manufacturer, 80, "O fabricante");
  if (rm) return { field: "manufacturer", message: rm };
  const rc = recusaTexto(input.internal_code, 30, "O código interno");
  if (rc) return { field: "internal_code", message: rc };
  if (input.species !== undefined) {
    if (!Array.isArray(input.species) || !input.species.every(ehEspecie)) {
      return { field: "species", message: mensagemEspecie() };
    }
  }
  return null;
}

const aparar = (v: string | null | undefined): string | null => v?.trim() || null;
const especiesUnicas = (v: string[]): string[] => [...new Set(v)];

const recusaCodigo = (codigo: string) =>
  fail("DUPLICATE_CODE", `Já existe um produto com o código "${codigo}".`, 409, "internal_code");

async function codigoRepetido(db: TenantPrismaClient, codigo: string | null, selfId: string | null): Promise<boolean> {
  if (!codigo) return false;
  const igual = await db.emporioProduct.findFirst({
    where: { internal_code: codigo, ...(selfId ? { NOT: { id: selfId } } : {}) },
    select: { id: true },
  });
  return igual !== null;
}

/** "Saca 10 kg", "Fardo 12 un": a apresentação fechada que nasce com o produto. */
function nomeDaFechada(baseUnit: string, qty: number, unit: string): string {
  const rotulo = findUnit(baseUnit)?.label ?? baseUnit;
  return `${rotulo} ${numeroBR(qty)} ${abbrDe(unit)}`;
}

/**
 * Converte "quanto cabe" (kg, L, un) em quantidade na unidade-base. Precisa
 * fechar em 3 casas, que é a precisão do estoque; senão recusa dizendo o porquê.
 */
function baseQtyPeloConteudo(
  baseUnit: string,
  conteudo: number,
  conteudoUnit: string,
  qty: unknown,
): { base: number } | Recusa {
  if (typeof qty !== "number" || !Number.isFinite(qty) || qty <= 0) {
    return { field: "content_qty", message: "A quantidade deve ser maior que zero." };
  }
  const bruto = qty / conteudo;
  if (Math.abs(bruto * 1000 - Math.round(bruto * 1000)) > 1e-9) {
    const artigo = baseUnit === "fardo" ? "o" : "a";
    const un = findUnit(baseUnit);
    const rotulo = un?.label.toLowerCase() ?? baseUnit;
    const plural = un?.plural ?? `${baseUnit}s`;
    const unid = abbrDe(conteudoUnit);
    const destino = conteudoUnit === "quilograma" ? "quilo" : conteudoUnit === "litro" ? "litro" : "unidade";
    return {
      field: "content_qty",
      message: `Esse produto conta o estoque em ${plural}, e ${numeroBR(qty)} ${unid} não divide ${artigo} ${rotulo} de ${numeroBR(conteudo)} ${unid} em partes exatas. Para vender a granel, converta o produto para ${destino} (botão Converter na tela do produto).`,
    };
  }
  return { base: Math.round(bruto * 1000) / 1000 };
}

export type CriarProdutoEmporioInput = {
  product_id?: string;
  name?: string;
  category_id?: string;
  brand?: string | null;
  manufacturer?: string | null;
  internal_code?: string | null;
  species?: string[];
  /** Q710: com ele, `is_supply` é ignorado. */
  kind?: TipoDoProduto;
  /** Só vale sem `kind`: verdadeiro é matéria-prima, falso é venda. */
  is_supply?: boolean;
  base_unit?: string;
  content_qty?: number | null;
  content_unit?: string | null;
  reference_cost?: number | null;
  /** Q643: ausente ou nulo = todas as lojas. */
  store_ids?: string[] | null;
  /** Q633: ausente = sem segmento. */
  segment_ids?: string[];
};

/**
 * O produto validado e pronto para gravar: `gravar` roda dentro da transação de quem chama e devolve o id do
 * produto do Empório; `recusaDeUnico` diz qual recusa vale quando a gravação bate numa chave única.
 */
export type PlanoDeProduto = {
  nome: string;
  baseUnit: string;
  kind: TipoDoProduto;
  gravar: (tx: TenantTransactionClient) => Promise<string>;
  recusaDeUnico: (db: TenantPrismaClient) => Promise<ActionResult<never>>;
};

export async function criarProdutoEmporioAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarProdutoEmporioInput,
): Promise<ActionResult<EmporioProductDetail>> {
  const neg = await exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"], "cadastrar produto");
  if (neg) return neg;
  const plano = await planejarProdutoEmporio(db, ator, input);
  if (!plano.ok) return plano;
  let lojas: string[] | null = null;
  if (input.store_ids != null) {
    if (!(await podeMudarLojasDoProduto(db, ator))) return fail("FORBIDDEN", RECUSA_QUEM_MUDA_AS_LOJAS, 403, "store_ids");
    const pedidas = await validarLojasPedidas(db, input.store_ids);
    if (!pedidas.ok) return pedidas;
    lojas = pedidas.data;
  }
  let segmentos: string[] = [];
  if (input.segment_ids !== undefined) {
    const pedidos = await validarSegmentosDoProduto(db, input.segment_ids, []);
    if (!pedidos.ok) return pedidos;
    segmentos = pedidos.data;
  }
  let novoId: string;
  try {
    novoId = await db.$transaction(async (tx) => {
      const criado = await plano.data.gravar(tx as unknown as TenantTransactionClient);
      if (lojas) await gravarLojasDoProduto(tx, criado, lojas);
      if (segmentos.length > 0) await gravarSegmentosAtivosDoProduto(tx, criado, segmentos);
      return criado;
    });
  } catch (err) {
    if (ehErroUnico(err)) return plano.data.recusaDeUnico(db);
    throw err;
  }
  return lerProdutoEmporioAction(db, ator, novoId);
}

/** O núcleo da criação do produto, sem permissão: as validações de sempre e a gravação, por quem já checou o acesso. */
export async function planejarProdutoEmporio(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarProdutoEmporioInput,
): Promise<ActionResult<PlanoDeProduto>> {
  if (!isBaseUnit(input.base_unit)) {
    return fail(
      "VALIDATION_ERROR",
      "Escolha a unidade-base: quilograma, litro, metro, unidade, saca ou fardo.",
      422,
      "base_unit",
    );
  }
  const rc = recusaDinheiro(input.reference_cost, "O custo");
  if (rc) return fail("VALIDATION_ERROR", rc, 422, "reference_cost");
  const pedido = tipoPedido(input);
  if (!pedido.ok) return pedido;
  const kind: TipoDoProduto = pedido.data ?? "venda";

  const baseUnit = input.base_unit;
  const rcont = recusaConteudo(baseUnit, input.content_qty, input.content_unit);
  if (rcont) return fail("VALIDATION_ERROR", rcont.message, 422, rcont.field);
  const rdados = validarDados(input);
  if (rdados) return fail("VALIDATION_ERROR", rdados.message, 422, rdados.field);

  const conteudoQty = input.content_qty ?? null;
  const conteudoUnit = conteudoQty == null ? null : (input.content_unit as string);
  const codigo = aparar(input.internal_code);
  if (await codigoRepetido(db, codigo, null)) return recusaCodigo(codigo as string);

  const dadosEmporio = {
    base_unit: baseUnit,
    content_qty: conteudoQty,
    content_unit: conteudoUnit,
    manufacturer: aparar(input.manufacturer),
    internal_code: codigo,
    species: especiesUnicas(input.species ?? []),
    kind,
    is_supply: ehInsumo(kind),
    reference_cost: input.reference_cost ?? null,
  };

  /** Saca e fardo nascem com a fechada que vale 1, na mesma transação. */
  const fechadaAutomatica = async (tx: Pick<TenantTransactionClient, "productPresentation">, emporioProductId: string) => {
    if ((baseUnit !== "saca" && baseUnit !== "fardo") || conteudoQty == null || conteudoUnit == null) return;
    await tx.productPresentation.create({
      data: scoped({
        emporio_product_id: emporioProductId,
        name: nomeDaFechada(baseUnit, conteudoQty, conteudoUnit),
        base_qty: 1,
        is_sealed_package: kind !== "uso_consumo",
        purchase_only: kind === "uso_consumo",
        created_by_user_id: ator.id,
        updated_by_user_id: ator.id,
      }),
    });
  };

  if (input.product_id) {
    const produto = await db.product.findFirst({ where: { id: input.product_id }, include: { emporio: true } });
    if (!produto) return NAO_ACHADO("Produto");
    if (produto.emporio) {
      return fail("ALREADY_IN_EMPORIO", "Esse produto já está no Empório.", 409);
    }
    if (produto.archived_at) {
      return fail("VALIDATION_ERROR", "Esse produto está arquivado.", 422, "product_id");
    }
    return ok({
      nome: produto.name,
      baseUnit,
      kind,
      gravar: async (tx) => {
        if (input.brand !== undefined) {
          await tx.product.update({ where: { id: produto.id }, data: { brand: aparar(input.brand) } });
        }
        const ep = await tx.emporioProduct.create({
          data: scoped({
            product_id: produto.id,
            ...dadosEmporio,
            created_in_emporio: false,
            created_by_user_id: ator.id,
            updated_by_user_id: ator.id,
          }),
        });
        await fechadaAutomatica(tx, ep.id);
        await registrarNoHistorico(tx, ator, {
          action: "produto.criar",
          target_type: "produto",
          target_id: ep.id,
          summary: `Colocou o produto ${produto.name} no Empório`,
        });
        return ep.id;
      },
      recusaDeUnico: async (conn) => {
        if (codigo && (await codigoRepetido(conn, codigo, null))) return recusaCodigo(codigo);
        return fail("ALREADY_IN_EMPORIO", "Esse produto já está no Empório.", 409);
      },
    });
  } else {
    const nome = String(input.name ?? "").trim();
    if (!nome) return fail("VALIDATION_ERROR", "Informe o nome do produto.", 422, "name");
    if (!input.category_id) return fail("VALIDATION_ERROR", "Escolha a categoria.", 422, "category_id");
    const categoria = await db.productCategory.findFirst({ where: { id: input.category_id } });
    if (!categoria) return fail("INVALID_CATEGORY", "Categoria inválida.", 422, "category_id");

    const igual = await db.product.findFirst({ where: { name: { equals: nome, mode: "insensitive" } } });
    if (igual) return fail("DUPLICATE_NAME", mensagemProdutoRepetido(igual.name), 409, "name");

    return ok({
      nome,
      baseUnit,
      kind,
      gravar: async (tx) => {
        const produto = await tx.product.create({
          data: scoped({
            name: nome,
            category_id: categoria.id,
            unit: baseUnit,
            brand: aparar(input.brand),
          }),
        });
        const ep = await tx.emporioProduct.create({
          data: scoped({
            product_id: produto.id,
            ...dadosEmporio,
            created_in_emporio: true,
            created_by_user_id: ator.id,
            updated_by_user_id: ator.id,
          }),
        });
        await fechadaAutomatica(tx, ep.id);
        await registrarNoHistorico(tx, ator, {
          action: "produto.criar",
          target_type: "produto",
          target_id: ep.id,
          summary: `Cadastrou o produto ${nome}`,
        });
        return ep.id;
      },
      recusaDeUnico: async (conn) => {
        if (codigo && (await codigoRepetido(conn, codigo, null))) return recusaCodigo(codigo);
        return fail("DUPLICATE_NAME", mensagemProdutoRepetido(nome), 409, "name");
      },
    });
  }
}

function mensagemProdutoRepetido(nome: string): string {
  return `Já existe um produto chamado "${nome}". Use o existente pelo "usar no Empório".`;
}

function mensagemNomeRepetidoNaEdicao(nome: string): string {
  return `Já existe um produto chamado "${nome}".`;
}

const ROTULOS_PRODUTO: Record<string, string> = {
  name: "Nome",
  brand: "Marca",
  manufacturer: "Fabricante",
  internal_code: "Código interno",
  species: "Espécies",
  kind: "Tipo",
  reference_cost: "Custo de referência",
  track_sealed: "Controla lacrado e avulso",
  track_lot: "Controla lote",
  track_expiry: "Controla validade",
  expense_pct: "Despesas (%)",
  profit_pct: "Lucro (%)",
};

export type EditarProdutoEmporioInput = {
  name?: string | null;
  brand?: string | null;
  manufacturer?: string | null;
  internal_code?: string | null;
  species?: string[];
  /** Q711: com ele, `is_supply` é ignorado. */
  kind?: TipoDoProduto;
  /** Só vale sem `kind`: verdadeiro é matéria-prima, falso é venda. */
  is_supply?: boolean;
  /** Fixos depois de criado: mandar qualquer um dos dois é recusado. */
  content_qty?: number | null;
  content_unit?: string | null;
  reference_cost?: number | null;
  track_sealed?: boolean | null;
  track_lot?: boolean;
  track_expiry?: boolean;
  expense_pct?: number | null;
  profit_pct?: number | null;
  /** D10: a lista inteira dos segmentos ativos; ausente não mexe. */
  segment_ids?: string[];
};

export async function editarProdutoEmporioAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: EditarProdutoEmporioInput,
): Promise<ActionResult<EmporioProductDetail>> {
  const neg = await exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"], "editar produto");
  if (neg) return neg;
  if (input.expense_pct !== undefined || input.profit_pct !== undefined) {
    const negConta = await exigir(db, ator, "conta", "mudar os percentuais do produto");
    if (negConta) return negConta;
  }
  const atual = await db.emporioProduct.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADO("Produto");
  const ehMaquina = await recusaSeMaquina(delegates(db), [atual.id], recusaUseAFicha);
  if (ehMaquina) return ehMaquina;

  if (input.content_qty !== undefined || input.content_unit !== undefined) {
    return fail(
      "VALIDATION_ERROR",
      "O conteúdo não muda depois de criado, porque mudaria o sentido do estoque já contado. Arquive o produto e crie outro.",
      422,
      input.content_qty !== undefined ? "content_qty" : "content_unit",
    );
  }
  const rc = recusaDinheiro(input.reference_cost, "O custo");
  if (rc) return fail("VALIDATION_ERROR", rc, 422, "reference_cost");
  const rd = recusaPct(input.expense_pct, "O percentual de despesas");
  if (rd) return fail("VALIDATION_ERROR", rd, 422, "expense_pct");
  const rl = recusaPct(input.profit_pct, "O percentual de lucro");
  if (rl) return fail("VALIDATION_ERROR", rl, 422, "profit_pct");
  if (input.track_sealed != null && typeof input.track_sealed !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe sim, não ou automático.", 422, "track_sealed");
  }
  const pedido = tipoPedido(input);
  if (!pedido.ok) return pedido;
  const tipoNovo = pedido.data;

  const rdados = validarDados(input);
  if (rdados) return fail("VALIDATION_ERROR", rdados.message, 422, rdados.field);
  const codigo = input.internal_code !== undefined ? aparar(input.internal_code) : undefined;
  if (codigo && (await codigoRepetido(db, codigo, id))) return recusaCodigo(codigo);

  const base = await db.product.findFirst({ where: { id: atual.product_id }, select: { name: true, brand: true } });
  let nomeNovo: string | undefined;
  if (input.name !== undefined) {
    nomeNovo = String(input.name ?? "").trim();
    if (!nomeNovo) return fail("VALIDATION_ERROR", "Informe o nome do produto.", 422, "name");
    if (nomeNovo !== base?.name) {
      const igual = await db.product.findFirst({
        where: { name: { equals: nomeNovo, mode: "insensitive" }, NOT: { id: atual.product_id } },
      });
      if (igual) return fail("DUPLICATE_NAME", mensagemNomeRepetidoNaEdicao(igual.name), 409, "name");
    }
  }
  const nomeDepois = nomeNovo ?? base?.name ?? "";
  let segmentos: string[] | null = null;
  if (input.segment_ids !== undefined) {
    const atuais = (await lerSegmentosDosProdutos(db, [id])).get(id) ?? [];
    const pedidos = await validarSegmentosDoProduto(db, input.segment_ids, atuais);
    if (!pedidos.ok) return pedidos;
    segmentos = pedidos.data;
  }
  try {
    // Q711: a troca de tipo se confere e se grava na mesma transação serializável.
    const recusado = await runSerializableTenantTransaction(db, async (tx) => {
      const tipoAntes = (await tx.emporioProduct.findFirst({ where: { id }, select: { kind: true } }))?.kind ?? atual.kind;
      // Sem `kind`, `is_supply` que só repete o que o produto já é não muda o tipo.
      const repetido = input.kind === undefined && input.is_supply === ehInsumo(tipoAntes);
      const tipoDepois = repetido ? tipoAntes : (tipoNovo ?? tipoAntes);
      const trocaRecusada = await recusaTrocaDeTipo(tx, { id, product_id: atual.product_id }, tipoAntes, tipoDepois);
      if (trocaRecusada) return trocaRecusada;
      if (input.brand !== undefined || (nomeNovo !== undefined && nomeNovo !== base?.name)) {
        await tx.product.update({
          where: { id: atual.product_id },
          data: {
            ...(input.brand !== undefined ? { brand: aparar(input.brand) } : {}),
            ...(nomeNovo !== undefined ? { name: nomeNovo } : {}),
          },
        });
      }
      const depois = await tx.emporioProduct.update({
        where: { id },
        data: {
          updated_by_user_id: ator.id,
          ...(input.manufacturer !== undefined ? { manufacturer: aparar(input.manufacturer) } : {}),
          ...(codigo !== undefined ? { internal_code: codigo } : {}),
          ...(input.species !== undefined ? { species: especiesUnicas(input.species) } : {}),
          ...(tipoNovo !== undefined ? { kind: tipoDepois, is_supply: ehInsumo(tipoDepois) } : {}),
          ...(input.reference_cost !== undefined ? { reference_cost: input.reference_cost } : {}),
          ...(input.track_sealed !== undefined ? { track_sealed: input.track_sealed } : {}),
          ...(input.track_lot !== undefined ? { track_lot: input.track_lot } : {}),
          ...(input.track_expiry !== undefined ? { track_expiry: input.track_expiry } : {}),
          ...(input.expense_pct !== undefined ? { expense_pct: input.expense_pct } : {}),
          ...(input.profit_pct !== undefined ? { profit_pct: input.profit_pct } : {}),
        },
      });
      if (tipoDepois === "uso_consumo" && tipoAntes !== "uso_consumo") {
        await tx.productPresentation.updateMany({
          where: { emporio_product_id: id },
          data: { purchase_only: true, is_sealed_package: false, updated_by_user_id: ator.id },
        });
      }
      const brandDepois = input.brand !== undefined ? aparar(input.brand) : (base?.brand ?? null);
      const mudancas = diferencas(
        {
          name: base?.name ?? "",
          brand: base?.brand ?? null,
          manufacturer: atual.manufacturer,
          internal_code: atual.internal_code,
          species: [...atual.species].sort(),
          kind: tipoAntes,
          reference_cost: decToNum(atual.reference_cost),
          track_sealed: atual.track_sealed,
          track_lot: atual.track_lot,
          track_expiry: atual.track_expiry,
          expense_pct: decToNum(atual.expense_pct),
          profit_pct: decToNum(atual.profit_pct),
        },
        {
          name: nomeDepois,
          brand: brandDepois,
          manufacturer: depois.manufacturer,
          internal_code: depois.internal_code,
          species: [...depois.species].sort(),
          kind: depois.kind,
          reference_cost: decToNum(depois.reference_cost),
          track_sealed: depois.track_sealed,
          track_lot: depois.track_lot,
          track_expiry: depois.track_expiry,
          expense_pct: decToNum(depois.expense_pct),
          profit_pct: decToNum(depois.profit_pct),
        },
        ROTULOS_PRODUTO,
        {
          reference_cost: (v) => (v == null ? null : dinheiro(v as number)),
          kind: (v) => NOME_DO_TIPO[v as TipoDoProduto],
        },
      );
      if (segmentos) {
        const antes = (await lerSegmentosDosProdutos(tx, [id])).get(id) ?? [];
        const ativos = antes.filter((s) => !s.archived).map((s) => s.id);
        if (ativos.length !== segmentos.length || !segmentos.every((s) => ativos.includes(s))) {
          await gravarSegmentosAtivosDoProduto(tx, id, segmentos);
          const agora = (await lerSegmentosDosProdutos(tx, [id])).get(id) ?? [];
          mudancas.push({ campo: "Segmentos", antes: segmentosPorExtenso(antes), depois: segmentosPorExtenso(agora) });
        }
      }
      await registrarNoHistorico(tx, ator, {
        action: "produto.editar",
        target_type: "produto",
        target_id: id,
        summary: `Editou o produto ${nomeDepois}`.trim(),
        changes: mudancas,
      });
      return null;
    });
    if (recusado) return recusado;
  } catch (err) {
    if (ehErroUnico(err)) {
      if (codigo && (await codigoRepetido(db, codigo, id))) return recusaCodigo(codigo);
      if (nomeNovo) return fail("DUPLICATE_NAME", mensagemNomeRepetidoNaEdicao(nomeNovo), 409, "name");
    }
    throw err;
  }
  return lerProdutoEmporioAction(db, ator, id);
}

export async function arquivarProdutoEmporioAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  archived: boolean,
): Promise<ActionResult<EmporioProductDetail>> {
  const neg = await exigir(db, ator, "chave:cadastrar_produto", "arquivar produto");
  if (neg) return neg;
  if (typeof archived !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se é para arquivar ou desarquivar.", 422, "archived");
  }
  const atual = await db.emporioProduct.findFirst({ where: { id }, include: { product: { select: { name: true } } } });
  if (!atual) return NAO_ACHADO("Produto");
  const ehMaquina = await recusaSeMaquina(delegates(db), [atual.id], recusaUseAFicha);
  if (ehMaquina) return ehMaquina;
  const conflito = await runSerializableTenantTransaction(db, async (tx) => {
    // Desarquivar solta de volta os códigos das apresentações ativas dele: se algum foi para
    // outra apresentação enquanto o produto estava arquivado, recusa sem mudar nada.
    if (!archived && atual.archived_at) {
      const comCodigo = await tx.productPresentation.findMany({
        where: { emporio_product_id: id, archived_at: null, barcode: { not: null } },
        select: { barcode: true },
      });
      for (const a of comCodigo) {
        const dono = await donoDoCodigo(tx, a.barcode as string, { produtoIgnorado: id });
        if (dono) return recusaCodigoEmUso(dono);
      }
    }
    await tx.emporioProduct.update({
      where: { id },
      data: { archived_at: archived ? (atual.archived_at ?? new Date()) : null, updated_by_user_id: ator.id },
    });
    await registrarNoHistorico(tx, ator, {
      action: "produto.arquivar",
      target_type: "produto",
      target_id: id,
      summary: `${archived ? "Arquivou" : "Reativou"} o produto ${atual.product.name}`,
    });
    return null;
  });
  if (conflito) return conflito;
  return lerProdutoEmporioAction(db, ator, id);
}

// ---------------------------------------------------------------------------
// Apresentações
// ---------------------------------------------------------------------------

const ROTULOS_APRESENTACAO: Record<string, string> = {
  name: "Nome",
  base_qty: "Quantidade na unidade-base",
  is_sealed_package: "Embalagem fechada",
  barcode: "Código de barras",
  purchase_only: "Só para compra",
};

/**
 * Q358: quem já tem este código entre as apresentações ATIVAS (apresentação e
 * produto sem arquivar). Devolve "Produto · Apresentação", ou nulo se está livre.
 * Chamar dentro da transação serializável que grava.
 */
async function donoDoCodigo(
  tx: TenantTransactionClient,
  codigo: string,
  ignorar: { apresentacaoIgnorada?: string; produtoIgnorado?: string } = {},
): Promise<string | null> {
  const dono = await tx.productPresentation.findFirst({
    where: {
      barcode: codigo,
      archived_at: null,
      emporio_product: { archived_at: null },
      ...(ignorar.apresentacaoIgnorada ? { NOT: { id: ignorar.apresentacaoIgnorada } } : {}),
      ...(ignorar.produtoIgnorado ? { emporio_product_id: { not: ignorar.produtoIgnorado } } : {}),
    },
    select: { name: true, emporio_product: { select: { product: { select: { name: true } } } } },
  });
  return dono ? `${dono.emporio_product.product.name} · ${dono.name}` : null;
}

const recusaCodigoEmUso = (dono: string) =>
  fail("BARCODE_IN_USE", `Este código já está em ${dono}.`, 409, "barcode");

/** `barcode` vindo no input: undefined não mexe; vazio vira nulo; senão confere (422 em `barcode`). */
function lerCodigoDeBarras(
  input: { barcode?: string | null },
): { ok: true; codigo: string | null | undefined } | { ok: false; resposta: ReturnType<typeof fail> } {
  if (input.barcode === undefined) return { ok: true, codigo: undefined };
  if (input.barcode !== null && typeof input.barcode !== "string") {
    return { ok: false, resposta: fail("VALIDATION_ERROR", "O código de barras tem 8 ou 13 números.", 422, "barcode") };
  }
  const n = normalizarCodigoDeBarras(input.barcode);
  if (!n.ok) return { ok: false, resposta: fail("VALIDATION_ERROR", n.mensagem, 422, "barcode") };
  return { ok: true, codigo: n.codigo };
}

/**
 * Q358: o próximo código interno ("20" + 10 dígitos da sequência + verificador).
 * Não grava na apresentação: o painel só preenche o campo, e quem grava é o salvar.
 */
export async function gerarCodigoDeBarrasAction(
  db: TenantPrismaClient,
  ator: Ator,
): Promise<ActionResult<{ barcode: string }>> {
  const neg = await exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"], "gerar código de barras");
  if (neg) return neg;
  const codigo = await runSerializableTenantTransaction(db, async (tx) => {
    for (let tentativa = 0; tentativa < 100; tentativa++) {
      const n = await proximoNumero(tx, "codigo_de_barras");
      const corpo = `20${String(n).padStart(10, "0")}`;
      const candidato = `${corpo}${digitoVerificadorEan(corpo)}`;
      if (!(await donoDoCodigo(tx, candidato))) return candidato;
    }
    return null;
  });
  if (!codigo) return fail("INTERNAL_ERROR", "Não consegui gerar um código livre. Tente de novo.", 500);
  return ok({ barcode: codigo });
}

export type ApresentacaoInput = {
  name?: string;
  /** Q358: digitado ou gerado; vazio ou nulo tira o código. */
  barcode?: string | null;
  base_qty?: number;
  /** Em produto com conteúdo, no lugar de `base_qty`: quanto cabe (kg, L ou un). */
  content_qty?: number;
  is_sealed_package?: boolean;
  /** Q486: só para compra, não se vende. */
  purchase_only?: boolean;
};

const recusaTipo = (valor: unknown) =>
  (TIPOS_DO_PRODUTO as readonly unknown[]).includes(valor)
    ? null
    : fail("VALIDATION_ERROR", "Escolha o tipo: Venda, Matéria-prima ou Uso e consumo.", 422, "kind");

/** O tipo que a entrada pede; `undefined` = não mexe. `kind` vence `is_supply`. */
function tipoPedido(input: { kind?: unknown; is_supply?: unknown }): ActionResult<TipoDoProduto | undefined> {
  if (input.kind !== undefined) return recusaTipo(input.kind) ?? ok(input.kind as TipoDoProduto);
  const rmarca = recusaMarca(input.is_supply, "is_supply");
  if (rmarca) return rmarca;
  if (input.is_supply === undefined) return ok(undefined);
  return ok(input.is_supply ? "materia_prima" : "venda");
}

const RECUSA_EMBALAGEM_DE_USO = "Embalagem de material de uso e consumo é só para compra.";

/** Q712: uso e consumo não tem embalagem de venda nem fechada. */
function recusaEmbalagemDeUso(input: ApresentacaoInput): ActionFail | null {
  const recusa = (campo: "purchase_only" | "is_sealed_package") =>
    fail("PRODUTO_DE_USO_E_CONSUMO", RECUSA_EMBALAGEM_DE_USO, 422, campo) as ActionFail;
  if (input.purchase_only === false) return recusa("purchase_only");
  if (input.is_sealed_package) return recusa("is_sealed_package");
  return null;
}

/** Q711: o que impede virar uso e consumo, ou deixar de ser. Roda dentro da transação que grava. */
async function recusaTrocaDeTipo(
  tx: TenantTransactionClient,
  p: { id: string; product_id: string },
  antes: TipoDoProduto,
  depois: TipoDoProduto,
): Promise<ActionFail | null> {
  if (antes === depois || (antes !== "uso_consumo" && depois !== "uso_consumo")) return null;
  const recusa = (mensagem: string) => fail("TIPO_NAO_MUDA", mensagem, 409, "kind") as ActionFail;
  const onde = { where: { emporio_product_id: p.id }, select: { id: true } } as const;

  if (antes === "uso_consumo") {
    const usado =
      (await tx.stockMovement.findFirst({ where: { product_id: p.product_id }, select: { id: true } })) ??
      (await tx.emporioReceivedInvoiceItem.findFirst(onde));
    return usado ? recusa("Este material já tem estoque ou nota e não muda de tipo.") : null;
  }

  const semVolta = [
    () => tx.emporioSaleItem.findFirst(onde),
    () => tx.emporioQuoteItem.findFirst(onde),
    () => tx.emporioPurchaseItem.findFirst(onde),
    () => tx.emporioReceivedInvoiceItem.findFirst(onde),
    () => tx.stockTransferItem.findFirst(onde),
    // A composição do próprio produto não se apaga, só se troca.
    () => tx.composition.findFirst(onde),
    // Só estoque inicial e contagem, no avulso, deixam o produto virar material.
    () =>
      tx.stockMovement.findFirst({
        where: {
          product_id: p.product_id,
          establishment_id: { not: null },
          OR: [{ movement_type: { notIn: ["implantacao", "ajuste"] } }, { package_state: { not: null } }],
        },
        select: { id: true },
      }),
  ];
  for (const procurar of semVolta) {
    if (await procurar()) {
      return recusa(
        "Este produto já teve venda, compra ou nota e não pode virar Uso e consumo. Renomeie este produto, arquive e cadastre o material como produto novo.",
      );
    }
  }

  // A regra arquivada não conta: arquivar é o jeito da tela de tirá-la.
  const desfaziveis = [
    () => tx.compositionItem.findFirst({ where: { component_emporio_product_id: p.id }, select: { id: true } }),
    () =>
      tx.presentationPrice.findFirst({
        where: { price: { not: null }, presentation: { emporio_product_id: p.id } },
        select: { id: true },
      }),
    () =>
      tx.variableExpenseRule.findFirst({
        where: {
          archived_at: null,
          OR: [
            { emporio_product_id: p.id },
            { packaging_emporio_product_id: p.id },
            { presentation: { emporio_product_id: p.id } },
          ],
        },
        select: { id: true },
      }),
  ];
  for (const procurar of desfaziveis) {
    if (await procurar()) {
      return recusa("Este produto tem preço de venda, composição ou regra de venda. Tire isso do produto e mude o tipo de novo.");
    }
  }
  return null;
}

/** Q486: a marca, quando vem, é sim ou não (o caminho do WhatsApp não passa pelo Zod). */
function recusaMarca(valor: unknown, campo: "is_supply" | "purchase_only") {
  if (valor === undefined || typeof valor === "boolean") return null;
  return fail("VALIDATION_ERROR", "Informe sim ou não.", 422, campo);
}

/**
 * A quantidade na unidade-base que a entrada pede, seja por `base_qty` ou por
 * `content_qty` (Q125). `exigir` é a criação, que não tem o que preservar.
 */
function resolverBaseQty(
  p: { base_unit: string; content_qty: unknown; content_unit: string | null },
  input: ApresentacaoInput,
  exigir: boolean,
): { base: number | undefined } | Recusa {
  if (input.content_qty !== undefined && input.base_qty !== undefined) {
    return { field: "content_qty", message: "Informe a quantidade ou o conteúdo, não os dois." };
  }
  if (input.content_qty !== undefined) {
    const conteudo = decToNum(p.content_qty);
    if (conteudo == null || !p.content_unit) {
      return { field: "content_qty", message: "Esse produto não tem conteúdo. Informe a quantidade na unidade-base." };
    }
    const r = baseQtyPeloConteudo(p.base_unit, conteudo, p.content_unit, input.content_qty);
    if ("field" in r) return r;
    const rq = recusaBaseQty(r.base, p.base_unit);
    if (rq) return { field: "content_qty", message: rq };
    return { base: r.base };
  }
  if (input.base_qty !== undefined || exigir) {
    const rq = recusaBaseQty(input.base_qty, p.base_unit);
    if (rq) return { field: "base_qty", message: rq };
  }
  return { base: input.base_qty };
}

function recusaBaseQty(qty: unknown, baseUnit: string): string | null {
  if (typeof qty !== "number" || !Number.isFinite(qty) || qty <= 0) {
    return "A quantidade na unidade-base deve ser maior que zero.";
  }
  if (baseUnit === "unidade" && !Number.isInteger(qty)) {
    return "Para produto vendido por unidade, a quantidade deve ser inteira.";
  }
  return null;
}

export async function criarApresentacaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  emporio_product_id: string,
  input: ApresentacaoInput,
): Promise<ActionResult<PresentationView>> {
  const neg = await exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"], "cadastrar apresentação");
  if (neg) return neg;
  const p = await db.emporioProduct.findFirst({ where: { id: emporio_product_id } });
  if (!p) return NAO_ACHADO("Produto");
  const ehMaquina = await recusaSeMaquina(delegates(db), [p.id], recusaUseAFicha);
  if (ehMaquina) return ehMaquina;
  const nomeProduto = (await db.product.findFirst({ where: { id: p.product_id }, select: { name: true } }))?.name;

  const plano = await planejarApresentacao(ator, p, nomeProduto ?? null, input);
  if (!plano.ok) return plano;
  const igual = await db.productPresentation.findFirst({
    where: { emporio_product_id, name: { equals: plano.data.nome, mode: "insensitive" } },
  });
  if (igual) return fail("DUPLICATE_NAME", `Esse produto já tem a apresentação "${igual.name}".`, 409, "name");

  try {
    const r = await runSerializableTenantTransaction(db, (tx) => plano.data.gravar(tx, emporio_product_id));
    if (r.conflito !== undefined) return recusaCodigoEmUso(r.conflito);
    return ok(viewApresentacao(r.criada, p.content_qty));
  } catch (err) {
    if (ehErroUnico(err)) return fail("DUPLICATE_NAME", `Esse produto já tem a apresentação "${plano.data.nome}".`, 409, "name");
    throw err;
  }
}

export type PlanoDeApresentacao = {
  nome: string;
  /** `criada` ou, quando o código de barras já é de outra apresentação ativa, `conflito` (quem o tem). */
  gravar: (
    tx: TenantTransactionClient,
    emporioProductId: string,
  ) => Promise<{ conflito: string; criada?: undefined } | { criada: ProdutoRow["presentations"][number]; conflito?: undefined }>;
};

/**
 * O núcleo da criação da apresentação, sem permissão: valida contra o produto dado (que pode ainda não existir
 * no banco, por isso recebe os dados dele) e devolve a gravação para rodar na transação de quem chama.
 */
export async function planejarApresentacao(
  ator: Ator,
  p: { base_unit: string; content_qty: unknown; content_unit: string | null; archived_at: Date | null; kind?: TipoDoProduto },
  nomeProduto: string | null,
  input: ApresentacaoInput,
): Promise<ActionResult<PlanoDeApresentacao>> {
  const nome = String(input.name ?? "").trim();
  if (!nome) return fail("VALIDATION_ERROR", "Informe o nome da apresentação.", 422, "name");
  const rmarca = recusaMarca(input.purchase_only, "purchase_only");
  if (rmarca) return rmarca;
  const deUso = p.kind === "uso_consumo";
  if (deUso) {
    const recusa = recusaEmbalagemDeUso(input);
    if (recusa) return recusa;
  }
  const rb = resolverBaseQty(p, input, true);
  if ("field" in rb) return fail("VALIDATION_ERROR", rb.message, 422, rb.field);
  const cb = lerCodigoDeBarras(input);
  if (!cb.ok) return cb.resposta;
  const codigo = cb.codigo ?? null;

  return ok({
    nome,
    gravar: async (tx, emporio_product_id) => {
      if (codigo && !p.archived_at) {
        const dono = await donoDoCodigo(tx, codigo);
        if (dono) return { conflito: dono };
      }
      const criada = await tx.productPresentation.create({
        data: scoped({
          emporio_product_id,
          name: nome,
          base_qty: rb.base as number,
          is_sealed_package: input.is_sealed_package ?? false,
          barcode: codigo,
          purchase_only: deUso || (input.purchase_only ?? false),
          created_by_user_id: ator.id,
          updated_by_user_id: ator.id,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "apresentacao.criar",
        target_type: "produto",
        target_id: emporio_product_id,
        summary: `Criou a apresentação ${nome} de ${nomeProduto ?? "um produto"}`,
        changes: codigo ? diferencas({ barcode: null }, { barcode: codigo }, ROTULOS_APRESENTACAO) : undefined,
      });
      return { criada };
    },
  });
}

export async function editarApresentacaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: ApresentacaoInput,
): Promise<ActionResult<PresentationView>> {
  const neg = await exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"], "editar apresentação");
  if (neg) return neg;
  const atual = await db.productPresentation.findFirst({ where: { id }, include: { emporio_product: true } });
  if (!atual) return NAO_ACHADO("Apresentação");
  const ehMaquina = await recusaSeMaquina(delegates(db), [atual.emporio_product_id], recusaUseAFicha);
  if (ehMaquina) return ehMaquina;

  let nome: string | undefined;
  if (input.name !== undefined) {
    nome = String(input.name ?? "").trim();
    if (!nome) return fail("VALIDATION_ERROR", "Informe o nome da apresentação.", 422, "name");
    const igual = await db.productPresentation.findFirst({
      where: { emporio_product_id: atual.emporio_product_id, name: { equals: nome, mode: "insensitive" }, NOT: { id } },
    });
    if (igual) return fail("DUPLICATE_NAME", `Esse produto já tem a apresentação "${igual.name}".`, 409, "name");
  }
  const rmarca = recusaMarca(input.purchase_only, "purchase_only");
  if (rmarca) return rmarca;
  if (atual.emporio_product.kind === "uso_consumo") {
    const recusa = recusaEmbalagemDeUso(input);
    if (recusa) return recusa;
  }
  const rb = resolverBaseQty(atual.emporio_product, input, false);
  if ("field" in rb) return fail("VALIDATION_ERROR", rb.message, 422, rb.field);
  const cb = lerCodigoDeBarras(input);
  if (!cb.ok) return cb.resposta;
  const codigo = cb.codigo;

  try {
    const r = await runSerializableTenantTransaction(db, async (tx) => {
      // Só a apresentação ativa segura o código: a arquivada (ou de produto arquivado) guarda sem disputar.
      if (codigo && !atual.archived_at && !atual.emporio_product.archived_at) {
        const dono = await donoDoCodigo(tx, codigo, { apresentacaoIgnorada: id });
        if (dono) return { conflito: dono };
      }
      const nova = await tx.productPresentation.update({
        where: { id },
        data: {
          updated_by_user_id: ator.id,
          ...(nome !== undefined ? { name: nome } : {}),
          ...(rb.base !== undefined ? { base_qty: rb.base } : {}),
          ...(input.is_sealed_package !== undefined ? { is_sealed_package: input.is_sealed_package } : {}),
          ...(codigo !== undefined ? { barcode: codigo } : {}),
          ...(input.purchase_only !== undefined ? { purchase_only: input.purchase_only } : {}),
        },
      });
      await registrarNoHistorico(tx, ator, {
        action: "apresentacao.editar",
        target_type: "produto",
        target_id: atual.emporio_product_id,
        summary: `Editou a apresentação ${atual.name}`,
        changes: diferencas(
          {
            name: atual.name,
            base_qty: decToNum(atual.base_qty),
            is_sealed_package: atual.is_sealed_package,
            barcode: atual.barcode,
            purchase_only: atual.purchase_only,
          },
          {
            name: nova.name,
            base_qty: decToNum(nova.base_qty),
            is_sealed_package: nova.is_sealed_package,
            barcode: nova.barcode,
            purchase_only: nova.purchase_only,
          },
          ROTULOS_APRESENTACAO,
          { is_sealed_package: (v) => (v ? "Sim" : "Não"), purchase_only: (v) => (v ? "Sim" : "Não") },
        ),
      });
      return { nova };
    });
    if (r.conflito !== undefined) return recusaCodigoEmUso(r.conflito);
    return ok(viewApresentacao(r.nova, atual.emporio_product.content_qty));
  } catch (err) {
    if (ehErroUnico(err)) return fail("DUPLICATE_NAME", "Esse produto já tem uma apresentação com esse nome.", 409, "name");
    throw err;
  }
}

export async function arquivarApresentacaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  archived: boolean,
): Promise<ActionResult<PresentationView>> {
  const neg = await exigir(db, ator, "chave:cadastrar_produto", "arquivar apresentação");
  if (neg) return neg;
  if (typeof archived !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se é para arquivar ou desarquivar.", 422, "archived");
  }
  const atual = await db.productPresentation.findFirst({ where: { id }, include: { emporio_product: true } });
  if (!atual) return NAO_ACHADO("Apresentação");
  const ehMaquina = await recusaSeMaquina(delegates(db), [atual.emporio_product_id], recusaUseAFicha);
  if (ehMaquina) return ehMaquina;
  const r = await runSerializableTenantTransaction(db, async (tx) => {
    if (!archived && atual.archived_at && atual.barcode && !atual.emporio_product.archived_at) {
      const dono = await donoDoCodigo(tx, atual.barcode, { apresentacaoIgnorada: id });
      if (dono) return { conflito: dono };
    }
    const nova = await tx.productPresentation.update({
      where: { id },
      data: { archived_at: archived ? (atual.archived_at ?? new Date()) : null, updated_by_user_id: ator.id },
    });
    await registrarNoHistorico(tx, ator, {
      action: "apresentacao.arquivar",
      target_type: "produto",
      target_id: atual.emporio_product_id,
      summary: `${archived ? "Arquivou" : "Reativou"} a apresentação ${atual.name}`,
    });
    return { nova };
  });
  if (r.conflito !== undefined) return recusaCodigoEmUso(r.conflito);
  return ok(viewApresentacao(r.nova, atual.emporio_product.content_qty));
}

// ---------------------------------------------------------------------------
// Preço por loja e apresentação
// ---------------------------------------------------------------------------

export type DefinirPrecoInput = {
  establishment_id: string;
  presentation_id: string;
  price?: number | null;
  expense_pct?: number | null;
  profit_pct?: number | null;
};

export type PrecoView = {
  establishment_id: string;
  presentation_id: string;
  price: number | null;
  expense_pct: number | null;
  profit_pct: number | null;
};

export async function definirPrecoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: DefinirPrecoInput,
): Promise<ActionResult<PrecoView>> {
  const neg = await exigir(db, ator, "gestor_da_loja", "definir o preço");
  if (neg) return neg;

  const rp = recusaDinheiro(input.price, "O preço");
  if (rp) return fail("VALIDATION_ERROR", rp, 422, "price");
  const rd = recusaPct(input.expense_pct, "O percentual de despesas");
  if (rd) return fail("VALIDATION_ERROR", rd, 422, "expense_pct");
  const rl = recusaPct(input.profit_pct, "O percentual de lucro");
  if (rl) return fail("VALIDATION_ERROR", rl, 422, "profit_pct");

  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !visiveis.has(input.establishment_id)) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  const loja = await db.establishment.findFirst({ where: { id: input.establishment_id } });
  if (!loja) return fail("NOT_FOUND", "Loja não encontrada.", 404);
  const ap = await db.productPresentation.findFirst({ where: { id: input.presentation_id } });
  if (!ap) return NAO_ACHADO("Apresentação");
  const deUso = await recusaSeUsoEConsumo(
    delegates(db),
    [ap.emporio_product_id],
    () => fail("PRODUTO_DE_USO_E_CONSUMO", "Material de uso e consumo não tem preço de venda.", 422, "price") as ActionFail,
  );
  if (deUso) return deUso;

  const valores = {
    price: input.price ?? null,
    expense_pct: input.expense_pct ?? null,
    profit_pct: input.profit_pct ?? null,
    updated_by_user_id: ator.id,
  };
  const chave = {
    establishment_id_presentation_id: {
      establishment_id: input.establishment_id,
      presentation_id: input.presentation_id,
    },
  };
  const anterior = await db.presentationPrice.findUnique({ where: chave });
  const linha = await db.$transaction(async (tx) => {
    const gravada = await tx.presentationPrice.upsert({
      where: chave,
      create: scoped({
        establishment_id: input.establishment_id,
        presentation_id: input.presentation_id,
        ...valores,
      }),
      update: valores,
    });
    const mudancas = diferencas(
      {
        price: decToNum(anterior?.price),
        expense_pct: decToNum(anterior?.expense_pct),
        profit_pct: decToNum(anterior?.profit_pct),
      },
      { price: decToNum(gravada.price), expense_pct: decToNum(gravada.expense_pct), profit_pct: decToNum(gravada.profit_pct) },
      { price: "Preço", expense_pct: "Despesas (%)", profit_pct: "Lucro (%)" },
      { price: (v) => (v == null ? null : dinheiro(v as number)) },
    );
    await registrarNoHistorico(tx, ator, {
      action: "preco.definir",
      establishment_id: input.establishment_id,
      target_type: "produto",
      target_id: ap.emporio_product_id,
      summary: `Mudou o preço ${ap.name ? `da ${ap.name}` : "de um produto"} na ${loja.name}${
        gravada.price != null ? ` para ${dinheiro(Number(gravada.price))}` : ""
      }`,
      changes: mudancas,
    });
    return gravada;
  });
  return ok({
    establishment_id: linha.establishment_id,
    presentation_id: linha.presentation_id,
    price: decToNum(linha.price),
    expense_pct: decToNum(linha.expense_pct),
    profit_pct: decToNum(linha.profit_pct),
  });
}
