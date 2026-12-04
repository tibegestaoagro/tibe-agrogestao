import type { EscopoDaDre } from "./dre-endereco";

/**
 * O filtro da aba Equilíbrio (C140). O complemento e o objetivo (em R$ e em %) são o texto lido de volta da URL:
 * nada é gravado (Q440), então o endereço é o único lugar onde eles moram.
 */
export type FiltroDoEquilibrio = {
  escopo: EscopoDaDre;
  empresa: string;
  loja: string;
  /** Um mês só, "AAAA-MM". */
  mes: string;
  complemento: string;
  objetivo: string;
  objetivoPct: string;
};

/** O endereço da aba Equilíbrio com um filtro. Puro, para servir à página server, ao cartão da aba Resultado e ao filtro. */
export function enderecoDoEquilibrio(f: FiltroDoEquilibrio): string {
  const p = new URLSearchParams({ aba: "equilibrio", escopo: f.escopo, mes: f.mes });
  if (f.escopo === "empresa" && f.empresa) p.set("empresa", f.empresa);
  if (f.escopo === "loja" && f.loja) p.set("dre_loja", f.loja);
  if (f.complemento) p.set("complemento", f.complemento);
  if (f.objetivo) p.set("objetivo", f.objetivo);
  if (f.objetivoPct) p.set("objetivo_pct", f.objetivoPct);
  return `/emporio/estatisticas?${p.toString()}`;
}
