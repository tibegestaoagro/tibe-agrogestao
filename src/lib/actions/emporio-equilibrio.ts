import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { lerMes } from "@/lib/emporio/mes";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { lerDreAction } from "@/lib/actions/emporio-dre";
import { lerCalendarioAction, listarFeriadosAction } from "@/lib/actions/emporio-configuracoes-resultado";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { calcularEquilibrio, diasComerciais, type CalculoDoEquilibrio } from "@/lib/emporio/equilibrio";

/**
 * Meu Empório, Entrega 7c (C137): o equilíbrio e o lucro desejado de um mês, sobre a DRE de competência do mesmo
 * escopo. Só leitura: o complemento e o objetivo vêm na chamada e não são gravados nem entram em linha da DRE.
 */

export type EquilibrioInput = {
  scope: string;
  id?: string;
  month: string;
  complement?: number;
  target_amount?: number;
  target_pct?: number;
};

export type EquilibrioAviso = { key: string; message: string };

export type EquilibrioView = CalculoDoEquilibrio & {
  scope: string;
  id: string | null;
  month: string;
  fixed_expenses: number | null;
  complement: number;
  net_revenue: number | null;
  contribution: number | null;
  sem_deducoes: boolean;
  days: { total: number; remaining: number };
  daily: {
    /** `sem_margem` é aditivo à C136: sem margem não há meta, então não há diária a dizer. */
    status: "ok" | "mes_encerrado" | "sem_dias" | "atingido" | "sem_margem";
    need: number | null;
    message?: string;
  };
  avisos: EquilibrioAviso[];
};

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Reais não negativos com até 2 casas, ou a recusa no próprio campo. */
function lerReais(v: unknown, field: string, rotulo: string): { cent: number | null } | { erro: ActionResult<never> } {
  if (v === undefined || v === null) return { cent: null };
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) {
    return { erro: fail("VALIDATION_ERROR", `${rotulo} aceita um valor em reais, de zero para cima, com até 2 casas.`, 422, field) };
  }
  return { cent: centavos(v) };
}

export async function lerEquilibrioAction(db: TenantPrismaClient, ator: Ator, input: EquilibrioInput): Promise<ActionResult<EquilibrioView>> {
  const mes = lerMes(input?.month);
  if (!mes) return fail("VALIDATION_ERROR", "Informe o mês no formato AAAA-MM.", 422, "month");
  const month = `${mes.ano}-${String(mes.mes).padStart(2, "0")}`;

  const comp = lerReais(input.complement, "complement", "O complemento");
  if ("erro" in comp) return comp.erro as ActionResult<never>;
  const objV = lerReais(input.target_amount, "target_amount", "O objetivo em reais");
  if ("erro" in objV) return objV.erro as ActionResult<never>;
  let objetivoPct: number | null = null;
  if (input.target_pct !== undefined && input.target_pct !== null) {
    const p = input.target_pct;
    if (typeof p !== "number" || !Number.isFinite(p) || p <= 0 || p >= 100 || Math.abs(p * 100 - Math.round(p * 100)) > 1e-6) {
      return fail("VALIDATION_ERROR", "O objetivo em percentual fica entre 0 e 100 (sem incluir os dois), com até 2 casas.", 422, "target_pct");
    }
    objetivoPct = p;
  }

  const dre = await lerDreAction(db, ator, { scope: input.scope, id: input.id, from: month, to: month, regime: "competencia" });
  if (!dre.ok) return dre;
  const linha = (key: string) => dre.data.lines.find((l) => l.key === key);
  const receita = linha("receita_liquida");
  const contribuicao = linha("contribuicao");
  const fixas = linha("despesas_fixas");
  const semClasse = linha("sem_classificacao");
  const receitaSemClasse = linha("receitas_sem_classificacao");

  const calculo = calcularEquilibrio({
    receitaCent: receita?.amount === null || receita?.amount === undefined ? 0 : centavos(receita.amount),
    contribuicaoCent: contribuicao?.amount === null || contribuicao?.amount === undefined ? 0 : centavos(contribuicao.amount),
    fixasCent: Math.abs(centavos(fixas?.amount ?? 0)),
    complementoCent: comp.cent ?? 0,
    objetivoCent: objV.cent,
    objetivoPct,
  });

  // Calendário: os dias da semana comercial e os feriados cadastrados que valem para o escopo.
  const cal = await lerCalendarioAction(db, ator);
  if (!cal.ok) return cal;
  const fer = await listarFeriadosAction(db, ator);
  if (!fer.ok) return fer;
  const lojaDoEscopo = dre.data.scope === "loja" ? (input.id ?? "").trim() : null;
  const feriados = fer.data.filter((f) => f.establishment_id === null || (lojaDoEscopo !== null && f.establishment_id === lojaDoEscopo)).map((f) => f.date);
  const hoje = diaIsoEmBrasilia(new Date());
  const dias = diasComerciais(month, hoje, cal.data.commercial_weekdays, feriados);

  // A meta do mês: o objetivo, se der para alcançá-lo; senão o equilíbrio.
  const alvoOk = calculo.target && calculo.target.status === "ok" ? calculo.target : null;
  const falta = alvoOk ? alvoOk.remaining : calculo.remaining;
  const daily: EquilibrioView["daily"] = { status: "ok", need: null };
  if (calculo.status === "sem_margem") {
    daily.status = "sem_margem";
    daily.message = "Sem margem de contribuição no mês: não há como dizer quanto vender por dia.";
  } else if (dias.situacao === "passado") {
    daily.status = "mes_encerrado";
    daily.message = "O mês já terminou: não há dias restantes.";
  } else if (falta === 0) {
    daily.status = "atingido";
    daily.message = alvoOk ? "A meta do mês já foi atingida." : "O equilíbrio do mês já foi atingido.";
  } else if (dias.remaining === 0) {
    daily.status = "sem_dias";
    daily.message = "Não restam dias comerciais no mês.";
  } else {
    daily.need = Math.round(((falta as number) / dias.remaining) * 100) / 100;
    if (calculo.target?.status === "inalcancavel") daily.message = "O objetivo é inalcançável: a diária é a do equilíbrio.";
  }

  const avisos: EquilibrioAviso[] = [];
  const gap = (key: string) => dre.data.gaps.find((g) => g.key === key);
  const semDeducoes = receita?.sem_deducoes === true;
  if (gap("deducao_nao_informada")) avisos.push({ key: "deducao_nao_informada", message: gap("deducao_nao_informada")!.message });
  if (gap("regime_nao_informado")) avisos.push({ key: "regime_nao_informado", message: "O lucro líquido não é estimado: o regime de impostos não está informado." });
  if (semClasse && semClasse.amount !== null && semClasse.amount !== 0) {
    avisos.push({
      key: "sem_classificacao",
      message: `${brl(Math.abs(semClasse.amount))} em despesas sem classificação ficaram fora das despesas fixas.`,
    });
  }
  if (receitaSemClasse && receitaSemClasse.amount !== null && receitaSemClasse.amount !== 0) {
    avisos.push({
      key: "receitas_sem_classificacao",
      message: `${brl(Math.abs(receitaSemClasse.amount))} em receitas sem classificação ficaram fora da receita e da margem deste cálculo.`,
    });
  }
  if (dias.situacao === "corrente") avisos.push({ key: "mes_em_curso", message: "A margem é a realizada até hoje." });

  return ok({
    ...calculo,
    scope: dre.data.scope,
    id: lojaDoEscopo || (input.scope === "empresa" ? (input.id ?? null) : null),
    month,
    fixed_expenses: fixas?.amount === null || fixas?.amount === undefined ? null : Math.abs(fixas.amount),
    complement: (comp.cent ?? 0) / 100,
    net_revenue: receita?.amount ?? null,
    contribution: contribuicao?.amount ?? null,
    sem_deducoes: semDeducoes,
    days: { total: dias.total, remaining: dias.remaining },
    daily,
    avisos,
  });
}
