import type { EmporioTaxRegimeKind } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigir, papelDoEmporio, type AtorPapel, recusarFiscal } from "@/lib/emporio/papel";
import { diferencas, registrarNoHistorico } from "@/lib/emporio/historico";
import { primeiroDia, type MesCivil } from "@/lib/emporio/mes";

/**
 * Meu Empório, Entrega 7a (C121, A16 a A21): as configurações neutras da Central de Resultados: regime de impostos
 * e dedução por empresa (com vigência), dias comerciais, feriados, safras e limites da curva ABC. Todas nascem "a
 * definir com a Agromax": sem nada gravado, vale o padrão neutro. Escrever é só do Dono e do Financeiro. Ninguém
 * lê calendário, safra e ABC nesta entrega fora da tela: eles servem às entregas 7b e 7c.
 */

type Ator = AtorPapel;

export const REGIMES_DE_IMPOSTO = ["nao_informado", "simples_nacional", "lucro_presumido", "lucro_real"] as const;
export const DIAS_COMERCIAIS_PADRAO: readonly number[] = [1, 2, 3, 4, 5];
export const LIMITE_ABC_A_PADRAO = 80;
export const LIMITE_ABC_B_PADRAO = 95;

const MAXIMO_DO_NOME = 80;

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));

/** "AAAA-MM-DD" válido como data de calendário (meia-noite UTC), ou nulo. */
function lerData(v: unknown): Date | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (ano < 2000 || ano > 2200) return null;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia ? d : null;
}

const diaTexto = (d: Date) => d.toISOString().slice(0, 10);
const dataBR = (iso: unknown) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : iso);

const recusa = (campo: string, mensagem: string) => fail("VALIDATION_ERROR", mensagem, 422, campo);

async function exigirLeitura(db: TenantPrismaClient, ator: Ator) {
  const c = await papelDoEmporio(db, ator);
  if (!c.papel) return fail("FORBIDDEN", "Você não tem permissão para isso.", 403);
  return recusarFiscal(db, ator, "as configurações");
}

const exigirEscrita = (db: TenantPrismaClient, ator: Ator, oQue: string) => exigir(db, ator, "acordo", oQue);

// ---------------------------------------------------------------------------------------------------------------------
// Regime de impostos e dedução (A16, A17)
// ---------------------------------------------------------------------------------------------------------------------

export type RegimeView = {
  id: string;
  company_id: string;
  valid_from: string;
  regime: EmporioTaxRegimeKind;
  sales_deduction_pct: number | null;
  updated_by_user_id: string | null;
  created_at: string;
};

const SELECAO_REGIME = {
  id: true,
  company_id: true,
  valid_from: true,
  regime: true,
  sales_deduction_pct: true,
  updated_by_user_id: true,
  created_at: true,
} as const;

function viewRegime(l: {
  id: string;
  company_id: string;
  valid_from: Date;
  regime: EmporioTaxRegimeKind;
  sales_deduction_pct: unknown;
  updated_by_user_id: string | null;
  created_at: Date;
}): RegimeView {
  return {
    id: l.id,
    company_id: l.company_id,
    valid_from: diaTexto(l.valid_from),
    regime: l.regime,
    sales_deduction_pct: decToNum(l.sales_deduction_pct as never) ?? null,
    updated_by_user_id: l.updated_by_user_id,
    created_at: l.created_at.toISOString(),
  };
}

/**
 * O regime e a dedução que valem no mês: a vigência de maior `valid_from` que já começou no 1º dia do mês. Sem
 * vigência: `nao_informado` e dedução nula (A17: ausente não é zero). Sem checagem de papel: é leitura de motor
 * (a DRE), e quem chama já checou o escopo.
 */
export async function regimeDaEmpresaNoMes(
  db: TenantPrismaClient,
  companyId: string,
  mes: MesCivil,
): Promise<{ regime: EmporioTaxRegimeKind; sales_deduction_pct: number | null }> {
  const l = await db.emporioTaxRegime.findFirst({
    where: { company_id: companyId, valid_from: { lte: primeiroDia(mes) } },
    orderBy: { valid_from: "desc" },
    select: { regime: true, sales_deduction_pct: true },
  });
  if (!l) return { regime: "nao_informado", sales_deduction_pct: null };
  return { regime: l.regime, sales_deduction_pct: decToNum(l.sales_deduction_pct as never) ?? null };
}

export async function listarRegimesAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id?: string } = {},
): Promise<ActionResult<RegimeView[]>> {
  const neg = await exigirLeitura(db, ator);
  if (neg) return neg;
  const company_id = typeof input.company_id === "string" && input.company_id.trim() ? input.company_id.trim() : undefined;
  if (company_id) {
    const e = await db.emporioCompany.findFirst({ where: { id: company_id }, select: { id: true } });
    if (!e) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  }
  const linhas = await db.emporioTaxRegime.findMany({
    where: company_id ? { company_id } : {},
    orderBy: [{ company_id: "asc" }, { valid_from: "desc" }],
    select: SELECAO_REGIME,
  });
  return ok(linhas.map(viewRegime));
}

export type RegimeInput = {
  company_id: string;
  valid_from: string;
  regime: string;
  sales_deduction_pct?: number | null;
};

const ROTULOS_DO_REGIME: Record<string, string> = { regime: "Regime de impostos", sales_deduction_pct: "Dedução sobre a venda (%)" };
const NOME_DO_REGIME: Record<string, string> = {
  nao_informado: "Não informado",
  simples_nacional: "Simples Nacional",
  lucro_presumido: "Lucro presumido",
  lucro_real: "Lucro real",
};

/** Cria a vigência da empresa na data; se já existe uma nessa data, ela é corrigida. */
export async function salvarRegimeAction(db: TenantPrismaClient, ator: Ator, input: RegimeInput): Promise<ActionResult<RegimeView>> {
  const neg = await exigirEscrita(db, ator, "definir o regime de impostos");
  if (neg) return neg;

  const companyId = typeof input?.company_id === "string" ? input.company_id.trim() : "";
  if (!companyId) return recusa("company_id", "Escolha a empresa.");
  const empresa = await db.emporioCompany.findFirst({ where: { id: companyId }, select: { id: true, name: true } });
  if (!empresa) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");

  const desde = lerData(input.valid_from);
  if (!desde) return recusa("valid_from", "Informe a data de início no formato AAAA-MM-DD.");
  if (!(REGIMES_DE_IMPOSTO as readonly string[]).includes(input.regime)) {
    return recusa("regime", "Escolha o regime: não informado, Simples Nacional, lucro presumido ou lucro real.");
  }
  const regime = input.regime as EmporioTaxRegimeKind;

  let pct: number | null = null;
  const bruto = input.sales_deduction_pct;
  if (bruto !== undefined && bruto !== null) {
    if (typeof bruto !== "number" || !Number.isFinite(bruto) || bruto < 0 || bruto > 100) {
      return recusa("sales_deduction_pct", "A dedução deve ser de 0 a 100%.");
    }
    pct = centavos(bruto) / 100;
  }

  const existente = await db.emporioTaxRegime.findFirst({ where: { company_id: empresa.id, valid_from: desde }, select: SELECAO_REGIME });
  const depois = await db.$transaction(async (tx) => {
    const l = existente
      ? await tx.emporioTaxRegime.update({
          where: { id: existente.id },
          data: { regime, sales_deduction_pct: pct, updated_by_user_id: ator.id },
          select: SELECAO_REGIME,
        })
      : await tx.emporioTaxRegime.create({
          data: scoped({ company_id: empresa.id, valid_from: desde, regime, sales_deduction_pct: pct, updated_by_user_id: ator.id }),
          select: SELECAO_REGIME,
        });
    const view = viewRegime(l);
    const mudancas = existente
      ? diferencas(
          { regime: viewRegime(existente).regime, sales_deduction_pct: viewRegime(existente).sales_deduction_pct },
          { regime: view.regime, sales_deduction_pct: view.sales_deduction_pct },
          ROTULOS_DO_REGIME,
          { regime: (v) => NOME_DO_REGIME[String(v)] ?? v },
        )
      : [
          { campo: ROTULOS_DO_REGIME.regime, antes: null, depois: NOME_DO_REGIME[view.regime] },
          { campo: ROTULOS_DO_REGIME.sales_deduction_pct, antes: null, depois: view.sales_deduction_pct },
        ];
    await registrarNoHistorico(tx, ator, {
      action: "configuracoes.editar",
      target_type: "regime_tributario",
      target_id: l.id,
      summary: `${existente ? "Corrigiu" : "Definiu"} o regime de impostos de ${empresa.name} a partir de ${dataBR(view.valid_from)}`,
      changes: mudancas,
    });
    return l;
  });
  return ok(viewRegime(depois));
}

// ---------------------------------------------------------------------------------------------------------------------
// Dias comerciais e limites da curva ABC (A18, A21)
// ---------------------------------------------------------------------------------------------------------------------

export type CalendarioView = {
  commercial_weekdays: number[];
  abc_limit_a: number;
  abc_limit_b: number;
  /** Verdadeiro enquanto os valores são os neutros de fábrica: a tela diz "a definir com a Agromax". */
  is_default: boolean;
};

const SELECAO_CALENDARIO = { commercial_weekdays: true, abc_limit_a: true, abc_limit_b: true } as const;

function viewCalendario(l: { commercial_weekdays: number[] | null; abc_limit_a: number; abc_limit_b: number } | null): CalendarioView {
  const dias = l?.commercial_weekdays ? [...l.commercial_weekdays].sort((a, b) => a - b) : [...DIAS_COMERCIAIS_PADRAO];
  const a = l?.abc_limit_a ?? LIMITE_ABC_A_PADRAO;
  const b = l?.abc_limit_b ?? LIMITE_ABC_B_PADRAO;
  const padrao = dias.join(",") === DIAS_COMERCIAIS_PADRAO.join(",") && a === LIMITE_ABC_A_PADRAO && b === LIMITE_ABC_B_PADRAO;
  return { commercial_weekdays: dias, abc_limit_a: a, abc_limit_b: b, is_default: padrao };
}

export async function lerCalendarioAction(db: TenantPrismaClient, ator: Ator): Promise<ActionResult<CalendarioView>> {
  const neg = await exigirLeitura(db, ator);
  if (neg) return neg;
  return ok(viewCalendario(await db.emporioSettings.findFirst({ select: SELECAO_CALENDARIO })));
}

export type CalendarioInput = Partial<{ commercial_weekdays: number[]; abc_limit_a: number; abc_limit_b: number }>;

const ROTULOS_DO_CALENDARIO: Record<string, string> = {
  commercial_weekdays: "Dias comerciais",
  abc_limit_a: "Limite da classe A (%)",
  abc_limit_b: "Limite da classe B (%)",
};
const NOMES_DOS_DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export async function salvarCalendarioAction(db: TenantPrismaClient, ator: Ator, input: CalendarioInput): Promise<ActionResult<CalendarioView>> {
  const neg = await exigirEscrita(db, ator, "mudar os dias comerciais e os limites da curva ABC");
  if (neg) return neg;

  const antes = viewCalendario(await db.emporioSettings.findFirst({ select: SELECAO_CALENDARIO }));
  const dados: Record<string, unknown> = {};

  if (input.commercial_weekdays !== undefined) {
    const d = input.commercial_weekdays;
    if (!Array.isArray(d) || d.length === 0 || d.some((x) => typeof x !== "number" || !Number.isInteger(x) || x < 0 || x > 6)) {
      return recusa("commercial_weekdays", "Escolha ao menos um dia da semana, de 0 (domingo) a 6 (sábado).");
    }
    dados.commercial_weekdays = [...new Set(d)].sort((a, b) => a - b);
  }

  const inteiro = (v: unknown) => typeof v === "number" && Number.isInteger(v);
  if (input.abc_limit_a !== undefined) {
    if (!inteiro(input.abc_limit_a) || input.abc_limit_a <= 0 || input.abc_limit_a >= 100) {
      return recusa("abc_limit_a", "O limite da classe A deve ser um inteiro de 1 a 99.");
    }
    dados.abc_limit_a = input.abc_limit_a;
  }
  if (input.abc_limit_b !== undefined) {
    if (!inteiro(input.abc_limit_b) || input.abc_limit_b <= 0 || input.abc_limit_b >= 100) {
      return recusa("abc_limit_b", "O limite da classe B deve ser um inteiro de 1 a 99.");
    }
    dados.abc_limit_b = input.abc_limit_b;
  }
  const a = (dados.abc_limit_a as number | undefined) ?? antes.abc_limit_a;
  const b = (dados.abc_limit_b as number | undefined) ?? antes.abc_limit_b;
  if (a >= b) {
    return recusa(input.abc_limit_b !== undefined ? "abc_limit_b" : "abc_limit_a", "O limite da classe A deve ser menor que o da classe B (e os dois, menores que 100).");
  }

  const depois = await db.$transaction(async (tx) => {
    const l = await tx.emporioSettings.upsert({
      where: scoped({}),
      create: scoped({ ...dados }),
      update: dados,
      select: SELECAO_CALENDARIO,
    });
    const view = viewCalendario(l);
    const mudancas = diferencas({ ...antes }, { ...view }, ROTULOS_DO_CALENDARIO, {
      commercial_weekdays: (v) => (Array.isArray(v) ? v.map((x) => NOMES_DOS_DIAS[Number(x)]).join(", ") : v),
    });
    if (mudancas.length > 0) {
      await registrarNoHistorico(tx, ator, {
        action: "configuracoes.editar",
        target_type: "calendario_comercial",
        summary: "Editou os dias comerciais e os limites da curva ABC",
        changes: mudancas,
      });
    }
    return view;
  });
  return ok(depois);
}

// ---------------------------------------------------------------------------------------------------------------------
// Feriados (A19)
// ---------------------------------------------------------------------------------------------------------------------

export type FeriadoView = { id: string; date: string; name: string; establishment_id: string | null; establishment_name: string | null };

const SELECAO_FERIADO = { id: true, date: true, name: true, establishment_id: true, establishment: { select: { name: true } } } as const;

function viewFeriado(l: { id: string; date: Date; name: string; establishment_id: string | null; establishment: { name: string } | null }): FeriadoView {
  return { id: l.id, date: diaTexto(l.date), name: l.name, establishment_id: l.establishment_id, establishment_name: l.establishment?.name ?? null };
}

export async function listarFeriadosAction(db: TenantPrismaClient, ator: Ator): Promise<ActionResult<FeriadoView[]>> {
  const neg = await exigirLeitura(db, ator);
  if (neg) return neg;
  const l = await db.emporioHoliday.findMany({ orderBy: [{ date: "asc" }, { name: "asc" }], select: SELECAO_FERIADO });
  return ok(l.map(viewFeriado));
}

function lerNome(v: unknown, rotulo: string): { nome: string } | { erro: ReturnType<typeof recusa> } {
  const nome = typeof v === "string" ? v.trim() : "";
  if (!nome) return { erro: recusa("name", `Informe o nome ${rotulo}.`) };
  if (nome.length > MAXIMO_DO_NOME) return { erro: recusa("name", `O nome aceita até ${MAXIMO_DO_NOME} caracteres.`) };
  return { nome };
}

export async function criarFeriadoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { date: string; name: string; establishment_id?: string | null },
): Promise<ActionResult<FeriadoView>> {
  const neg = await exigirEscrita(db, ator, "cadastrar feriados");
  if (neg) return neg;

  const data = lerData(input?.date);
  if (!data) return recusa("date", "Informe a data no formato AAAA-MM-DD.");
  const n = lerNome(input.name, "do feriado");
  if ("erro" in n) return n.erro;

  const lojaId = typeof input.establishment_id === "string" && input.establishment_id.trim() ? input.establishment_id.trim() : null;
  let loja: { id: string; name: string } | null = null;
  if (lojaId) {
    loja = await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true, name: true } });
    if (!loja) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  // O índice único do Postgres não pega o "todas as lojas" repetido (nulo é distinto), então a conferência é aqui.
  const repetido = await db.emporioHoliday.findFirst({ where: { date: data, establishment_id: lojaId }, select: { id: true } });
  if (repetido) {
    return fail("DUPLICATE_HOLIDAY", loja ? `Já existe um feriado em ${dataBR(diaTexto(data))} para ${loja.name}.` : `Já existe um feriado em ${dataBR(diaTexto(data))} para todas as lojas.`, 409, "date");
  }

  const criado = await db.$transaction(async (tx) => {
    const l = await tx.emporioHoliday.create({
      data: scoped({ date: data, name: n.nome, establishment_id: lojaId }),
      select: SELECAO_FERIADO,
    });
    await registrarNoHistorico(tx, ator, {
      action: "configuracoes.editar",
      target_type: "feriado",
      target_id: l.id,
      establishment_id: lojaId,
      summary: `Cadastrou o feriado ${n.nome} em ${dataBR(diaTexto(data))}${loja ? ` (${loja.name})` : " (todas as lojas)"}`,
    });
    return l;
  });
  return ok(viewFeriado(criado));
}

export async function removerFeriadoAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<{ id: string }>> {
  const neg = await exigirEscrita(db, ator, "remover feriados");
  if (neg) return neg;
  const atual = await db.emporioHoliday.findFirst({ where: { id: String(id ?? "") }, select: SELECAO_FERIADO });
  if (!atual) return fail("NOT_FOUND", "Feriado não encontrado.", 404, "id");
  await db.$transaction(async (tx) => {
    await tx.emporioHoliday.delete({ where: { id: atual.id } });
    await registrarNoHistorico(tx, ator, {
      action: "configuracoes.editar",
      target_type: "feriado",
      target_id: atual.id,
      establishment_id: atual.establishment_id,
      summary: `Removeu o feriado ${atual.name} de ${dataBR(diaTexto(atual.date))}`,
    });
  });
  return ok({ id: atual.id });
}

// ---------------------------------------------------------------------------------------------------------------------
// Safras (A20)
// ---------------------------------------------------------------------------------------------------------------------

export type SafraView = { id: string; name: string; starts_on: string; ends_on: string };

const SELECAO_SAFRA = { id: true, name: true, starts_on: true, ends_on: true } as const;

const viewSafra = (l: { id: string; name: string; starts_on: Date; ends_on: Date }): SafraView => ({
  id: l.id,
  name: l.name,
  starts_on: diaTexto(l.starts_on),
  ends_on: diaTexto(l.ends_on),
});

export async function listarSafrasAction(db: TenantPrismaClient, ator: Ator): Promise<ActionResult<SafraView[]>> {
  const neg = await exigirLeitura(db, ator);
  if (neg) return neg;
  const l = await db.emporioHarvest.findMany({ orderBy: [{ starts_on: "desc" }, { name: "asc" }], select: SELECAO_SAFRA });
  return ok(l.map(viewSafra));
}

export async function criarSafraAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { name: string; starts_on: string; ends_on: string },
): Promise<ActionResult<SafraView>> {
  const neg = await exigirEscrita(db, ator, "cadastrar safras");
  if (neg) return neg;

  const n = lerNome(input?.name, "da safra");
  if ("erro" in n) return n.erro;
  const inicio = lerData(input.starts_on);
  if (!inicio) return recusa("starts_on", "Informe o início no formato AAAA-MM-DD.");
  const fim = lerData(input.ends_on);
  if (!fim) return recusa("ends_on", "Informe o fim no formato AAAA-MM-DD.");
  if (fim.getTime() < inicio.getTime()) return recusa("ends_on", "O fim da safra não pode ser antes do início.");

  const criada = await db.$transaction(async (tx) => {
    const l = await tx.emporioHarvest.create({ data: scoped({ name: n.nome, starts_on: inicio, ends_on: fim }), select: SELECAO_SAFRA });
    await registrarNoHistorico(tx, ator, {
      action: "configuracoes.editar",
      target_type: "safra",
      target_id: l.id,
      summary: `Cadastrou a safra ${n.nome} (${dataBR(diaTexto(inicio))} a ${dataBR(diaTexto(fim))})`,
    });
    return l;
  });
  return ok(viewSafra(criada));
}

export async function removerSafraAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<{ id: string }>> {
  const neg = await exigirEscrita(db, ator, "remover safras");
  if (neg) return neg;
  const atual = await db.emporioHarvest.findFirst({ where: { id: String(id ?? "") }, select: SELECAO_SAFRA });
  if (!atual) return fail("NOT_FOUND", "Safra não encontrada.", 404, "id");
  await db.$transaction(async (tx) => {
    await tx.emporioHarvest.delete({ where: { id: atual.id } });
    await registrarNoHistorico(tx, ator, {
      action: "configuracoes.editar",
      target_type: "safra",
      target_id: atual.id,
      summary: `Removeu a safra ${atual.name}`,
    });
  });
  return ok({ id: atual.id });
}
