/** `detalhe` é a linha de baixo; `busca` conta na pesquisa e não aparece. */
export type OpcaoDeEscolha = { id: string; rotulo: string; detalhe?: string; busca?: string };

// Q619: milhares de botões numa lista travam o celular.
export const TETO_DE_OPCOES = 50;

/** Sem acento e em minúscula. */
export function semAcento(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** Q618: toda palavra precisa casar; `total` conta antes do teto, e uma opção de `fixas` que casa nunca é cortada. */
export function filtrarOpcoes(
  opcoes: readonly OpcaoDeEscolha[],
  termo: string,
  fixas: readonly string[] = [],
  teto: number = TETO_DE_OPCOES,
): { visiveis: OpcaoDeEscolha[]; total: number } {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  const casam =
    palavras.length === 0
      ? [...opcoes]
      : opcoes.filter((o) => {
          const texto = semAcento(`${o.rotulo} ${o.detalhe ?? ""} ${o.busca ?? ""}`);
          return palavras.every((p) => texto.includes(p));
        });
  if (casam.length <= teto) return { visiveis: casam, total: casam.length };

  const garantidas = casam.filter((o) => fixas.includes(o.id)).slice(0, teto);
  const demais = casam.filter((o) => !fixas.includes(o.id)).slice(0, teto - garantidas.length);
  const escolhidas = new Set([...garantidas, ...demais]);
  return { visiveis: casam.filter((o) => escolhidas.has(o)), total: casam.length };
}
