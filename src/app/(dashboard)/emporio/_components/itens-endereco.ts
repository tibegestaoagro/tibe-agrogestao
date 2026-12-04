/** O que a aba Itens guarda na URL (a página server relê). Vazio é "sem filtro". */
export type FiltroDeItens = {
  de?: string;
  ate?: string;
  empresa?: string;
  agrupar: "produto" | "categoria";
  categoria: string;
  marca: string;
  fornecedor: string;
  vendedor: string;
  cliente: string;
  busca: string;
};

export const CAMINHO_DAS_ESTATISTICAS = "/emporio/estatisticas";

/** O endereço da aba Itens para um filtro; só entram os campos preenchidos. */
export function enderecoDosItens(filtro: Partial<FiltroDeItens>): string {
  const p = new URLSearchParams({ aba: "itens" });
  const campos: [string, string | undefined][] = [
    ["de", filtro.de],
    ["ate", filtro.ate],
    ["empresa", filtro.empresa],
    ["agrupar", filtro.agrupar === "categoria" ? "categoria" : undefined],
    ["categoria", filtro.categoria],
    ["marca", filtro.marca],
    ["fornecedor", filtro.fornecedor],
    ["vendedor", filtro.vendedor],
    ["cliente", filtro.cliente],
    ["busca", filtro.busca],
  ];
  for (const [k, v] of campos) if (v) p.set(k, v);
  return `${CAMINHO_DAS_ESTATISTICAS}?${p.toString()}`;
}
