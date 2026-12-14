/**
 * Q493: a comissão do vendedor é round2(net x percentual / 100), sobre o valor dos itens já com todos os descontos e sem
 * o frete. Em centavos inteiros: o percentual (até 2 casas) vira inteiro em centésimos para não somar erro de ponto flutuante.
 * Sem percentual, zero.
 */
export function comissaoCent(netCent: number, pct: number | null): number {
  if (pct === null || !(pct > 0) || !(netCent > 0)) return 0;
  return Math.round((netCent * Math.round(pct * 100)) / 10000);
}
