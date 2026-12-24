/**
 * A parte pura do painel de lançar a nota (Q542 a Q546): a tradução entre o que a tela mostra e o que o servidor grava,
 * o "Aplicar a todos", o resumo antes de confirmar e de qual item fala uma recusa.
 * Prova: `npx tsx scripts/m259-emporio-nota-painel.test.ts`.
 */
import type { TipoDoDocumento } from "@/lib/emporio/nfe/chave";
import { entraNaCompra, type ClasseDeConsumo, type Destino } from "@/lib/emporio/nfe/destino";

/** O destino como a tela o mostra: "Uso e consumo" e "Outra despesa" são os dois `despesa` do banco. */
export type Escolha = "uso_consumo" | "materia_prima" | "mercadoria" | "bonificacao" | "outra_despesa";

/** Na ordem da Q542. */
export const ESCOLHAS: Escolha[] = ["uso_consumo", "materia_prima", "mercadoria", "bonificacao", "outra_despesa"];

export const ROTULO_DA_ESCOLHA: Record<Escolha, string> = {
  uso_consumo: "Uso e consumo",
  materia_prima: "Matéria-prima",
  mercadoria: "Mercadoria para revenda",
  bonificacao: "Bonificação",
  outra_despesa: "Outra despesa",
};

const NO_RESUMO: Record<Escolha, string> = {
  uso_consumo: "de uso e consumo",
  materia_prima: "de matéria-prima",
  mercadoria: "de mercadoria para revenda",
  bonificacao: "de bonificação",
  outra_despesa: "de outra despesa",
};

/** Q584: o destino como texto, para os documentos em que ele não é escolha. Nulo na NF-e. */
export function destinoFixoDoDocumento(tipo: TipoDoDocumento): string | null {
  if (tipo === "cte") return "Prestação de serviço de transporte";
  if (tipo === "nfse") return "Prestação de serviço";
  return null;
}

/** Do que o servidor mandou (sugestão ou o gravado) para a opção da tela; `""` sem destino. */
export function escolhaDoDestino(
  destino: Destino | null | undefined,
  classe: ClasseDeConsumo | null | undefined,
  pedeClasse = false,
): Escolha | "" {
  if (!destino) return "";
  if (destino !== "despesa") return destino;
  return classe || pedeClasse ? "uso_consumo" : "outra_despesa";
}

/** O que vai no corpo do lançamento. A classe só existe no Uso e consumo. */
export function destinoDaEscolha(
  escolha: Escolha,
  classe: ClasseDeConsumo | "",
): { destination: Destino; consumption_class: ClasseDeConsumo | null } {
  if (escolha === "uso_consumo") return { destination: "despesa", consumption_class: classe || null };
  if (escolha === "outra_despesa") return { destination: "despesa", consumption_class: null };
  return { destination: escolha, consumption_class: null };
}

/** Matéria-prima, revenda e bonificação pedem produto. */
export function usaProduto(escolha: Escolha | ""): boolean {
  return escolha !== "" && entraNaCompra(destinoDaEscolha(escolha, "").destination);
}

export type LinhaDoItem = { escolha: Escolha | ""; classe: ClasseDeConsumo | ""; produto: string; apresentacao: string };

/**
 * Q545: repete destino e classe do item `origem` em todos. O produto e a embalagem de cada um ficam.
 * Q564: com mercadoria ou matéria-prima, o item fora do total da nota vai para Bonificação.
 */
export function aplicarATodos(
  linhas: Record<number, LinhaDoItem>,
  origem: number,
  foraDoTotal: ReadonlySet<number> = new Set(),
): Record<number, LinhaDoItem> {
  const { escolha, classe } = linhas[origem];
  const paga = escolha === "mercadoria" || escolha === "materia_prima";
  return Object.fromEntries(
    Object.entries(linhas).map(([numero, l]) => [
      numero,
      paga && foraDoTotal.has(Number(numero))
        ? { ...l, escolha: "bonificacao" as const, classe: "" as const }
        : { ...l, escolha, classe },
    ]),
  );
}

/**
 * "11 itens: 9 de uso e consumo (R$ 90,00), 2 de matéria-prima (R$ 20,00)". Sem `valorCent` (o total ainda não foi
 * calculado), só as quantidades.
 */
export function resumoDosItens(
  itens: { escolha: Escolha | ""; valorCent?: number }[],
  dinheiro: (cent: number) => string,
  tipo: TipoDoDocumento = "nfe",
): string {
  const fixo = destinoFixoDoDocumento(tipo);
  const partes = ESCOLHAS.flatMap((e) => {
    const doGrupo = itens.filter((i) => i.escolha === e);
    if (doGrupo.length === 0) return [];
    const temValor = doGrupo.every((i) => i.valorCent !== undefined);
    const valor = temValor ? ` (${dinheiro(doGrupo.reduce((s, i) => s + (i.valorCent as number), 0))})` : "";
    return [`${doGrupo.length} ${fixo ? `de ${fixo.toLowerCase()}` : NO_RESUMO[e]}${valor}`];
  });
  const semDestino = itens.filter((i) => i.escolha === "").length;
  if (semDestino > 0) partes.push(`${semDestino} sem destino`);
  return `${itens.length} ${itens.length === 1 ? "item" : "itens"}: ${partes.join(", ")}`;
}

/**
 * De qual item fala a recusa do servidor: pelo caminho (`items.2.destination`, na ordem do corpo enviado) ou pelo
 * "item 3" da frase. `null` quando a recusa é da lista inteira.
 */
export function itemDaRecusa(campo: string | undefined, mensagem: string, numeros: number[]): number | null {
  if (campo?.split(".")[0] !== "items") return null;
  const indice = /^items\.(\d+)/.exec(campo);
  if (indice) return numeros[Number(indice[1])] ?? null;
  const naFrase = /\bitem (\d+)\b/i.exec(mensagem);
  const numero = naFrase ? Number(naFrase[1]) : NaN;
  return numeros.includes(numero) ? numero : null;
}
