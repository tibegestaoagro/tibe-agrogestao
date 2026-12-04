import { compararMeses, diasNoMes, lerMes, somarMeses, textoDoMes } from "@/lib/emporio/mes";
import type { DreView } from "@/lib/emporio/dre";

/**
 * Meu Empório, Entrega 7b (C133, Q438): as comparações da DRE, por mês. Funções puras: a action lê as duas DREs
 * e entrega as views para cá. Informação ausente não é zero (A17): lado nulo dá variação nula.
 */

const MAXIMO_DE_MESES = 12;

export type PeriodoComparado = { from: string; to: string; arredondada: boolean };
export type ErroDePeriodo = { erro: string; field: string };

export type ExtraDoPeriodo = {
  compare_from?: string;
  compare_to?: string;
  safra?: { starts_on: string; ends_on: string };
};

export type LinhaComparada = {
  key: string;
  label: string;
  base: number | null;
  comparado: number | null;
  var_valor: number | null;
  var_pct: number | null;
  var_pp: number | null;
};

export type AvisoDaComparacao = { key: string; message: string };

export type ComparacaoDaDre = {
  linhas: LinhaComparada[];
  markup_var_pp: number | null;
  avisos: AvisoDaComparacao[];
};

const arred2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;

/** O período a comparar com a base, em meses "AAAA-MM". */
export function periodoComparado(
  kind: string,
  base: { from: string; to: string },
  extra: ExtraDoPeriodo,
): PeriodoComparado | ErroDePeriodo {
  const de = lerMes(base.from);
  const ate = lerMes(base.to);
  if (!de || !ate) return { erro: "O período da DRE é inválido.", field: "from" };
  const n = compararMeses(ate, de) + 1;

  if (kind === "periodo_anterior") {
    return { from: textoDoMes(somarMeses(de, -n)), to: textoDoMes(somarMeses(de, -1)), arredondada: false };
  }
  if (kind === "ano_anterior") {
    return { from: textoDoMes(somarMeses(de, -12)), to: textoDoMes(somarMeses(ate, -12)), arredondada: false };
  }
  if (kind === "escopo") return { from: base.from, to: base.to, arredondada: false };
  if (kind === "periodo") {
    const cd = lerMes(extra.compare_from);
    if (!cd) return { erro: "Informe o mês inicial da comparação no formato AAAA-MM.", field: "compare_from" };
    const ca = lerMes(extra.compare_to);
    if (!ca) return { erro: "Informe o mês final da comparação no formato AAAA-MM.", field: "compare_to" };
    const m = compararMeses(ca, cd) + 1;
    if (m < 1) return { erro: "O mês final da comparação não pode ser anterior ao inicial.", field: "compare_to" };
    if (m > MAXIMO_DE_MESES) return { erro: `O período da comparação vai de 1 a ${MAXIMO_DE_MESES} meses.`, field: "compare_to" };
    return { from: textoDoMes(cd), to: textoDoMes(ca), arredondada: false };
  }
  if (kind === "safra") {
    const s = extra.safra;
    if (!s) return { erro: "Escolha a safra.", field: "harvest_id" };
    const ini = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.starts_on);
    const fim = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.ends_on);
    if (!ini || !fim) return { erro: "A safra tem datas inválidas.", field: "harvest_id" };
    const mi = { ano: Number(ini[1]), mes: Number(ini[2]) };
    const mf = { ano: Number(fim[1]), mes: Number(fim[2]) };
    const m = compararMeses(mf, mi) + 1;
    if (m < 1) return { erro: "O fim da safra é anterior ao início.", field: "harvest_id" };
    if (m > MAXIMO_DE_MESES) {
      return { erro: `A safra toca ${m} meses e a comparação vai até ${MAXIMO_DE_MESES}: escolha um período livre.`, field: "harvest_id" };
    }
    const arredondada = Number(ini[3]) !== 1 || Number(fim[3]) !== diasNoMes(mf);
    return { from: textoDoMes(mi), to: textoDoMes(mf), arredondada };
  }
  return { erro: "Escolha como comparar.", field: "compare" };
}

/** A comparação linha a linha. As linhas seguem a ordem da base; a que só existe no comparado vai ao fim. */
export function compararDres(base: DreView, comparado: DreView, hoje: string): ComparacaoDaDre {
  const doComparado = new Map(comparado.lines.map((l) => [l.key, l]));
  const doBase = new Map(base.lines.map((l) => [l.key, l]));
  const ordem = [...base.lines, ...comparado.lines.filter((l) => !doBase.has(l.key))];
  let baseZero = false;

  const linhas: LinhaComparada[] = ordem.map((l) => {
    const b = doBase.get(l.key) ?? null;
    const c = doComparado.get(l.key) ?? null;
    const vb = b?.amount ?? null;
    const vc = c?.amount ?? null;
    const var_valor = vb !== null && vc !== null ? arred2(vb - vc) : null;
    let var_pct: number | null = null;
    if (var_valor !== null) {
      if (vc === 0) {
        // Dois zeros não escondem variação nenhuma: o aviso é só para quando a base tem valor e o comparado não.
        if (vb !== 0) baseZero = true;
      } else {
        var_pct = arred2(((vb as number) - (vc as number)) / Math.abs(vc as number) * 100);
      }
    }
    const pb = b?.pct ?? null;
    const pc = c?.pct ?? null;
    const var_pp = pb !== null && pc !== null ? arred2(pb - pc) : null;
    return { key: l.key, label: b?.label ?? l.label, base: vb, comparado: vc, var_valor, var_pct, var_pp };
  });

  const avisos: AvisoDaComparacao[] = [];
  const mesDeHoje = hoje.slice(0, 7);
  if (base.to >= mesDeHoje) {
    avisos.push({ key: "periodo_incompleto_base", message: "O período base inclui o mês em curso: os números ainda estão incompletos." });
  }
  if (comparado.to >= mesDeHoje) {
    avisos.push({ key: "periodo_incompleto_comparado", message: "O período comparado inclui o mês em curso: os números ainda estão incompletos." });
  }
  if (baseZero) {
    avisos.push({ key: "base_zero", message: "Em alguma linha o comparado é zero: a variação percentual não se calcula." });
  }

  const mb = base.markup.pct;
  const mc = comparado.markup.pct;
  return { linhas, markup_var_pp: mb !== null && mc !== null ? arred2(mb - mc) : null, avisos };
}
