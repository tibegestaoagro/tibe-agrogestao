/**
 * Q480: o saldo corrido de uma lista de linhas, puro e sem banco. Entra e sai em reais; a conta é em centavos,
 * para o saldo de cada linha não carregar erro de ponto flutuante.
 */
export function comSaldoCorrido<T extends { direction: "entrada" | "saida"; amount: number }>(
  abertura: number,
  linhas: T[],
): { linhas: (T & { running_balance: number })[]; fechamento: number } {
  let corrido = Math.round(abertura * 100);
  const saida = linhas.map((l) => {
    const c = Math.round(l.amount * 100);
    corrido += l.direction === "entrada" ? c : -c;
    return { ...l, running_balance: corrido / 100 };
  });
  return { linhas: saida, fechamento: corrido / 100 };
}
