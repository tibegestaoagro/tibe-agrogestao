export type EscopoDaDre = "consolidada" | "empresa" | "loja";

/** "Comparar com" (C133): vazio é sem comparação. */
export type ComparacaoDaDreEscolhida = "" | "periodo_anterior" | "ano_anterior" | "periodo" | "safra" | "escopo";

export const COMPARACOES_DA_DRE: readonly ComparacaoDaDreEscolhida[] = ["", "periodo_anterior", "ano_anterior", "periodo", "safra", "escopo"];

export type FiltroDaDre = {
  escopo: EscopoDaDre;
  empresa: string;
  loja: string;
  mesDe: string;
  mesAte: string;
  regime: "competencia" | "caixa";
  /** O que a base é comparada com; vazio, nada. */
  comparar: ComparacaoDaDreEscolhida;
  /** Os meses do período livre ("AAAA-MM"). */
  compDe: string;
  compAte: string;
  /** A safra do "Comparar com Safra". */
  safra: string;
  /** O outro escopo do "Outra empresa ou loja": "empresa" ou "loja", e o id dela. */
  compEscopo: "empresa" | "loja";
  compId: string;
};

/**
 * O endereço da aba DRE com um filtro. `origem` (a chave da linha) e `centro` (o subcentro) abrem a lista da origem
 * embaixo do quadro; sem eles, só o quadro. Puro, para servir à página server e ao filtro do navegador.
 */
export function enderecoDaDre(f: FiltroDaDre, origem?: { linha: string; centro?: string }): string {
  const p = new URLSearchParams({ aba: "dre", escopo: f.escopo, mes_de: f.mesDe, mes_ate: f.mesAte, regime: f.regime });
  if (f.escopo === "empresa" && f.empresa) p.set("empresa", f.empresa);
  if (f.escopo === "loja" && f.loja) p.set("dre_loja", f.loja);
  if (f.comparar) {
    p.set("comparar", f.comparar);
    if (f.comparar === "periodo") {
      if (f.compDe) p.set("comp_de", f.compDe);
      if (f.compAte) p.set("comp_ate", f.compAte);
    }
    if (f.comparar === "safra" && f.safra) p.set("safra", f.safra);
    if (f.comparar === "escopo") {
      p.set("comp_escopo", f.compEscopo);
      if (f.compId) p.set("comp_id", f.compId);
    }
  }
  if (origem) {
    p.set("origem", origem.linha);
    if (origem.centro) p.set("centro", origem.centro);
  }
  return `/emporio/estatisticas?${p.toString()}${origem ? "#origem-da-dre" : ""}`;
}
