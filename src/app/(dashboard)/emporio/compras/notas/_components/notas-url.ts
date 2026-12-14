export type EstadoDasNotas = {
  status: string;
  empresa: string;
  fornecedor: string;
  de: string;
  ate: string;
  porPagina: number;
  ordem: string;
};

const CAMINHO = "/emporio/compras/notas";

/** O endereço da lista com o filtro dado. Sem estado de cliente, vale na página server (paginação) e no filtro. */
export function enderecoDasNotas(e: Partial<EstadoDasNotas>, pagina = 1): string {
  const q = new URLSearchParams();
  if (e.status) q.set("status", e.status);
  if (e.empresa) q.set("empresa", e.empresa);
  if (e.fornecedor) q.set("fornecedor", e.fornecedor);
  if (e.de) q.set("de", e.de);
  if (e.ate) q.set("ate", e.ate);
  if (e.porPagina && e.porPagina !== 20) q.set("por_pagina", String(e.porPagina));
  if (e.ordem && e.ordem !== "desc") q.set("ordem", e.ordem);
  if (pagina > 1) q.set("pagina", String(pagina));
  const texto = q.toString();
  return texto ? `${CAMINHO}?${texto}` : CAMINHO;
}
