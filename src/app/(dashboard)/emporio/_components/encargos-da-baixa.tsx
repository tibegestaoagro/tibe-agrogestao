"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import { calcularEncargos, resolverBaixaComRegra, type RegraDeEncargo, type ResolucaoComRegra } from "@/lib/emporio/encargos";
import type { PreviaDeEncargo } from "@/lib/actions/emporio-encargos";

/**
 * Meu Empório, Entrega 4c-3 (C103): o que as telas de baixa sabem de juros e multa automáticos. A prévia vem do
 * servidor (`GET finance/charges`: qual regra vale e os dias de atraso); a conta do parcial é a MESMA função pura que o
 * servidor usa (`resolverBaixaComRegra`), então a tela e a baixa não divergem por um centavo.
 */

export type { PreviaDeEncargo };

const SEM_PREVIAS = new Map<string, PreviaDeEncargo>();
const TETO = 100;

/** As prévias dos títulos na data da baixa. Vazio enquanto carrega, desligado ou sem regra: a tela fica como hoje. */
export function usePreviaDeEncargos(entryIds: string[], data: string, ligado: boolean): Map<string, PreviaDeEncargo> {
  const ids = [...new Set(entryIds)].sort().slice(0, TETO).join(",");
  const chave = `${ids}|${data}`;
  const [lida, setLida] = useState<{ chave: string; mapa: Map<string, PreviaDeEncargo> } | null>(null);
  useEffect(() => {
    if (!ligado || !ids || !data) return;
    let vivo = true;
    void apiGet<{ charges: PreviaDeEncargo[] }>(`/api/v1/emporio/finance/charges?entry_ids=${encodeURIComponent(ids)}&date=${encodeURIComponent(data)}`).then((res) => {
      if (vivo && res.ok) setLida({ chave: `${ids}|${data}`, mapa: new Map(res.data.charges.map((c) => [c.entry_id, c])) });
    });
    return () => {
      vivo = false;
    };
  }, [ligado, ids, data]);
  return ligado && lida && lida.chave === chave ? lida.mapa : SEM_PREVIAS;
}

export type EncargoDoTitulo = {
  regra: RegraDeEncargo;
  dias: number;
  origem: PreviaDeEncargo["origem"];
  /** Os encargos sobre o aberto inteiro: o que o título cobra se for quitado de uma vez. */
  maximo: { multaCent: number; jurosCent: number };
};

/** A regra que vale e o encargo sobre o aberto, ou nulo quando não há o que cobrar (sem regra, isento, na carência). */
export function encargoDoTitulo(p: PreviaDeEncargo | undefined, abertoCent: number): EncargoDoTitulo | null {
  if (!p || !p.ativo || p.fine_pct === null || p.interest_month_pct === null || p.grace_days === null) return null;
  const regra: RegraDeEncargo = { finePct: p.fine_pct, interestMonthPct: p.interest_month_pct, graceDays: p.grace_days };
  const maximo = calcularEncargos(abertoCent, regra, p.dias_atraso);
  if (maximo.multaCent === 0 && maximo.jurosCent === 0) return null;
  return { regra, dias: p.dias_atraso, origem: p.origem, maximo };
}

export type AjusteDoTitulo = {
  descontoCent: number;
  outrosCent: number;
  /** O que a pessoa digitou, valendo só se `jurosTocado`. */
  jurosCent: number;
  multaCent: number;
  jurosTocado: boolean;
  multaTocada: boolean;
  motivo: string;
};

/** A baixa do título com a regra: o principal que o dinheiro quita e os encargos que entram. Nulo se a conta recusa. */
export function resolverDoTitulo(enc: EncargoDoTitulo, abertoCent: number, dinheiroCent: number, a: AjusteDoTitulo): ResolucaoComRegra | null {
  const r = resolverBaixaComRegra(
    abertoCent,
    dinheiroCent,
    { descontoCent: a.descontoCent, jurosCent: a.jurosTocado ? a.jurosCent : 0, multaCent: a.multaTocada ? a.multaCent : 0, outrosCent: a.outrosCent, motivo: a.motivo || null },
    { juros: a.jurosTocado, multa: a.multaTocada },
    enc.regra,
    enc.dias,
  );
  return r.ok ? r.data : null;
}

/** Cobrar menos que o calculado (campo mexido e menor): é o que pede o "Motivo para cobrar menos". */
export function cobraMenos(res: ResolucaoComRegra | null, a: AjusteDoTitulo): boolean {
  if (!res?.calculado) return false;
  return (a.jurosTocado && a.jurosCent < res.calculado.jurosCent) || (a.multaTocada && a.multaCent < res.calculado.multaCent);
}

/**
 * O dinheiro que quita o título inteiro (aberto, mais juros e multa, mais outros, menos desconto): o valor que a baixa
 * já vem preenchida. O que a pessoa digitou nos campos vale no lugar do calculado.
 */
export function dinheiroParaQuitar(enc: EncargoDoTitulo | null, abertoCent: number, a: AjusteDoTitulo): number {
  const juros = a.jurosTocado ? a.jurosCent : (enc?.maximo.jurosCent ?? 0);
  const multa = a.multaTocada ? a.multaCent : (enc?.maximo.multaCent ?? 0);
  return Math.max(0, abertoCent - a.descontoCent + a.outrosCent + juros + multa);
}

const pct = (n: number) => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}%`;

/** O resumo de uma regra. Desligada (ou ainda sem regra) é a frase combinada com a Agromax (§6.9). */
export function resumoDaRegra(r: { active: boolean; fine_pct: number; interest_month_pct: number; grace_days: number } | null | undefined): string {
  if (!r || !r.active) return "Desligado. A definir com a Agromax.";
  const dias = `${r.grace_days} ${r.grace_days === 1 ? "dia" : "dias"}`;
  return `Ligado. Multa ${pct(r.fine_pct)}, juros ${pct(r.interest_month_pct)} ao mês, carência de ${dias}.`;
}

const ROTULO_DA_ORIGEM: Record<NonNullable<PreviaDeEncargo["origem"]>, string> = {
  titulo: "regra do título",
  cliente: "regra do cliente",
  fornecedor: "regra do fornecedor",
  empresa: "regra da empresa",
};

/** "Calculado: R$ X (N dias de atraso, regra da empresa)": a conta que a tela mostra embaixo de Juros e Multa. */
export function LinhaCalculado({ totalCent, dias, origem }: { totalCent: number; dias: number; origem: PreviaDeEncargo["origem"] }) {
  return (
    <p className="text-xs text-texto-secundario">
      Calculado: <span className="whitespace-nowrap">{reaisBr(totalCent / 100)}</span> ({dias} {dias === 1 ? "dia" : "dias"} de atraso
      {origem ? `, ${ROTULO_DA_ORIGEM[origem]}` : ""})
    </p>
  );
}
