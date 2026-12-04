import type { CurvaAbcMedida } from "@/lib/actions/emporio-relatorios";

/** A medida da curva ABC como ela anda na URL (`medida=`), em português. */
export type MedidaDaUrl = "faturamento" | "lucro" | "contribuicao";

/**
 * Lê `medida=` da URL. Quem não vê o lucro cai sempre no faturamento: lucro e contribuição são a mesma
 * permissão no servidor, e a tela nem oferece o seletor para essa pessoa.
 */
export function medidaDaUrl(texto: string | undefined, podeVerLucro: boolean): MedidaDaUrl {
  if (!podeVerLucro) return "faturamento";
  return texto === "lucro" || texto === "contribuicao" ? texto : "faturamento";
}

export const MEDIDA_DO_SERVIDOR: Record<MedidaDaUrl, CurvaAbcMedida> = {
  faturamento: "revenue",
  lucro: "profit",
  contribuicao: "contribution",
};

export const URL_DA_MEDIDA: Record<CurvaAbcMedida, MedidaDaUrl> = {
  revenue: "faturamento",
  profit: "lucro",
  contribution: "contribuicao",
};

export const ROTULO_DA_MEDIDA: Record<CurvaAbcMedida, string> = {
  revenue: "Faturamento",
  profit: "Lucro",
  contribution: "Contribuição",
};

/** Os limites lidos: "A até 80%, B até 95%". */
export function limitesPorExtenso(l: { a: number; b: number }): string {
  const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return `A até ${n(l.a)}%, B até ${n(l.b)}%`;
}

export const AVISO_SEM_DEDUCAO = "sem a dedução sobre a venda (não informada)";
