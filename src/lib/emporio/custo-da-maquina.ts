/**
 * Custo acumulado da máquina usada: a soma das origens (aquisição, peças e contas),
 * nunca um campo gravado. Função pura, sem banco.
 */

export type LinhaDeCusto = {
  canceled_at: Date | null;
  movimento: { quantity: number; unit_cost: number | null; canceled_at: Date | null } | null;
  conta: { amount: number; status: string } | null;
};

export type Aquisicao = { quantity: number; unit_cost: number | null };

// toPrecision tira o ruído do ponto flutuante antes de arredondar (1,005 x 100 dá 100,4999...).
const cent = (n: number) => Math.round(Number((n * 100).toPrecision(12)));

function centavosDaLinha({ canceled_at, movimento, conta }: LinhaDeCusto): number | null {
  if (canceled_at || movimento?.canceled_at || conta?.status === "cancelled") return null;
  if (conta) return cent(conta.amount);
  // O banco garante uma origem por linha: faltar aqui é consulta sem o include.
  if (!movimento) throw new Error("Linha de custo sem origem: carregue o movimento e a conta junto com a linha.");
  // Peça sem custo vale 0: quem recusa esse lançamento é a action.
  return cent(movimento.quantity * (movimento.unit_cost ?? 0));
}

/** Em reais, 2 casas. `null` quando a linha não conta (desfeita, ou origem cancelada). */
export function valorDaLinha(l: LinhaDeCusto): number | null {
  const centavos = centavosDaLinha(l);
  return centavos === null ? null : centavos / 100;
}

export function custoDaMaquina(
  a: Aquisicao | null,
  linhas: LinhaDeCusto[],
): { aquisicao: number | null; reforma: number; total: number } {
  const aquisicao = a && a.unit_cost !== null ? cent(a.quantity * a.unit_cost) : null;
  const reforma = linhas.reduce((soma, l) => soma + (centavosDaLinha(l) ?? 0), 0);
  return {
    aquisicao: aquisicao === null ? null : aquisicao / 100,
    reforma: reforma / 100,
    total: ((aquisicao ?? 0) + reforma) / 100,
  };
}
