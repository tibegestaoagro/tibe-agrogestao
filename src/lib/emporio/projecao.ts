export type Semana = { numero: number; de: string; ate: string };

const DIA_MS = 86_400_000;

// `hoje` chega como o dia de São Paulo em meia-noite UTC (`hojeEmBrasilia()`),
// então o dia é o da parte UTC do instante. Formatar no fuso de São Paulo
// devolveria o dia anterior.
const dia = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Semanas corridas da janela: a 1 vai de hoje a hoje+6, a seguinte começa no
 * dia depois, e a última termina em hoje+dias-1 (pode ter menos de 7 dias).
 */
export function semanasDaJanela(hoje: Date, dias: 30 | 60 | 90): Semana[] {
  const semanas: Semana[] = [];
  for (let ini = 0, numero = 1; ini < dias; ini += 7, numero += 1) {
    const fim = Math.min(ini + 6, dias - 1);
    semanas.push({
      numero,
      de: dia(new Date(hoje.getTime() + ini * DIA_MS)),
      ate: dia(new Date(hoje.getTime() + fim * DIA_MS)),
    });
  }
  return semanas;
}

// ---------------------------------------------------------------------------
// Fluxo de caixa por dia (Documento Mestre, Entrega 4b, C37): calendário puro, em dias de Brasília (texto AAAA-MM-DD,
// sem fuso: a virada de mês e de ano é a do calendário civil).
// ---------------------------------------------------------------------------

export const AGRUPAMENTOS_DO_FLUXO = ["dia", "semana", "mes", "trimestre", "semestre", "ano"] as const;
export type AgrupamentoDoFluxo = (typeof AGRUPAMENTOS_DO_FLUXO)[number];

/** O período livre do fluxo de caixa, em dias corridos (as duas pontas contam). */
export const MAXIMO_DE_DIAS_DO_FLUXO = 400;

const somarTxt = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);

/** Quantos dias há de `de` a `ate`, as duas pontas incluídas. */
export function diasDoPeriodo(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / DIA_MS) + 1;
}

const brTxt = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** O grupo do dia: o intervalo inteiro do calendário (a semana vai de segunda a domingo) e o rótulo. */
export function limitesDoGrupo(d: string, agrupar: AgrupamentoDoFluxo): { from: string; to: string; label: string } {
  const ano = Number(d.slice(0, 4));
  const mes = Number(d.slice(5, 7));
  const ultimoDiaDe = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
  const iso = (a: number, m: number, dd: number) => `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  if (agrupar === "dia") return { from: d, to: d, label: brTxt(d) };
  if (agrupar === "semana") {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    const segunda = somarTxt(d, -((dow + 6) % 7));
    const domingo = somarTxt(segunda, 6);
    return { from: segunda, to: domingo, label: `Semana de ${brTxt(segunda)} a ${brTxt(domingo)}` };
  }
  if (agrupar === "mes") return { from: iso(ano, mes, 1), to: iso(ano, mes, ultimoDiaDe(ano, mes)), label: `${String(mes).padStart(2, "0")}/${ano}` };
  if (agrupar === "trimestre") {
    const q = Math.floor((mes - 1) / 3);
    const m1 = q * 3 + 1;
    return { from: iso(ano, m1, 1), to: iso(ano, m1 + 2, ultimoDiaDe(ano, m1 + 2)), label: `${q + 1}º trimestre de ${ano}` };
  }
  if (agrupar === "semestre") {
    const s = mes <= 6 ? 0 : 1;
    const m1 = s * 6 + 1;
    return { from: iso(ano, m1, 1), to: iso(ano, m1 + 5, ultimoDiaDe(ano, m1 + 5)), label: `${s + 1}º semestre de ${ano}` };
  }
  return { from: iso(ano, 1, 1), to: iso(ano, 12, 31), label: String(ano) };
}

export type DiaDoFluxoEmCentavos = { date: string; inflow: number; outflow: number; closing: number };
export type GrupoDoFluxoEmCentavos = {
  label: string;
  from: string;
  to: string;
  opening: number;
  inflow: number;
  outflow: number;
  closing: number;
  min: { balance: number; date: string };
  max: { balance: number; date: string };
};

/**
 * Soma os dias (em ordem e seguidos) por grupo do calendário. O grupo é recortado pelo período: `from` e `to` são os
 * dias presentes, não os limites do mês ou da semana. O saldo inicial do primeiro grupo é `abertura`; o dos seguintes é
 * o saldo final do anterior. Mínimo e máximo são do saldo de fim de dia, com a data (o primeiro dia, no empate).
 */
export function agruparDias(dias: DiaDoFluxoEmCentavos[], abertura: number, agrupar: AgrupamentoDoFluxo): GrupoDoFluxoEmCentavos[] {
  const grupos: GrupoDoFluxoEmCentavos[] = [];
  let atual: GrupoDoFluxoEmCentavos | null = null;
  let chave = "";
  let saldoAnterior = abertura;
  for (const dia of dias) {
    const lim = limitesDoGrupo(dia.date, agrupar);
    if (!atual || chave !== lim.from) {
      atual = {
        label: lim.label,
        from: dia.date,
        to: dia.date,
        opening: saldoAnterior,
        inflow: 0,
        outflow: 0,
        closing: dia.closing,
        min: { balance: dia.closing, date: dia.date },
        max: { balance: dia.closing, date: dia.date },
      };
      chave = lim.from;
      grupos.push(atual);
    }
    atual.to = dia.date;
    atual.inflow += dia.inflow;
    atual.outflow += dia.outflow;
    atual.closing = dia.closing;
    if (dia.closing < atual.min.balance) atual.min = { balance: dia.closing, date: dia.date };
    if (dia.closing > atual.max.balance) atual.max = { balance: dia.closing, date: dia.date };
    saldoAnterior = dia.closing;
  }
  return grupos;
}

export const FAIXAS_DE_IDADE = ["em_dia", "1-15", "16-30", "30+"] as const;
export type FaixaDeIdade = (typeof FAIXAS_DE_IDADE)[number];

export function faixaDeIdade(diasDeAtraso: number): FaixaDeIdade {
  if (diasDeAtraso <= 0) return "em_dia";
  if (diasDeAtraso <= 15) return "1-15";
  if (diasDeAtraso <= 30) return "16-30";
  return "30+";
}
