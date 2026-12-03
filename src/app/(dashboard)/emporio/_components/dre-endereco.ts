export type EscopoDaDre = "consolidada" | "empresa" | "loja";

export type FiltroDaDre = {
  escopo: EscopoDaDre;
  empresa: string;
  loja: string;
  mesDe: string;
  mesAte: string;
  regime: "competencia" | "caixa";
};

/**
 * O endereço da aba DRE com um filtro. `origem` (a chave da linha) e `centro` (o subcentro) abrem a lista da origem
 * embaixo do quadro; sem eles, só o quadro. Puro, para servir à página server e ao filtro do navegador.
 */
export function enderecoDaDre(f: FiltroDaDre, origem?: { linha: string; centro?: string }): string {
  const p = new URLSearchParams({ aba: "dre", escopo: f.escopo, mes_de: f.mesDe, mes_ate: f.mesAte, regime: f.regime });
  if (f.escopo === "empresa" && f.empresa) p.set("empresa", f.empresa);
  if (f.escopo === "loja" && f.loja) p.set("dre_loja", f.loja);
  if (origem) {
    p.set("origem", origem.linha);
    if (origem.centro) p.set("centro", origem.centro);
  }
  return `/emporio/estatisticas?${p.toString()}${origem ? "#origem-da-dre" : ""}`;
}
