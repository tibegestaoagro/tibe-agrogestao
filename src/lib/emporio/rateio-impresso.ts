/**
 * O rateio de um valor em centavos pelos itens de uma venda: a parte do crédito do franqueado (Q379) e a da comissão do
 * vendedor (Q493) que voltam numa devolução, e o crédito rateado nos itens do papel das vendas em que o cliente o paga
 * (`franchisee_credit_charged`, Q504). Funções puras, em centavos inteiros.
 */

/**
 * Q308 (de volta pela Q504): o crédito do franqueado nunca sai como linha no papel do cliente. Para o impresso somar
 * o que o cliente paga, o crédito é rateado nos itens pelo valor: reparte `creditoCent` nos totais de linha,
 * proporcional a cada uma (60 e 40 com crédito 10 saem 66 e 44); o que sobrar de centavo vai para a última linha com
 * valor. Sem linhas ou sem crédito devolve os totais como vieram.
 */
export function ratearCreditoNosItens(totaisCent: number[], creditoCent: number): number[] {
  if (totaisCent.length === 0 || creditoCent <= 0) return [...totaisCent];
  const partes = rateioPorItemCent(creditoCent, totaisCent);
  return totaisCent.map((t, i) => t + partes[i]);
}

/** Preço unitário de exibição a partir do total da linha rateado: arredondado, só para mostrar. */
export function precoUnitarioDoRateio(totalCent: number, quantidade: number): number {
  if (!(quantidade > 0)) return totalCent / 100;
  return Math.round(totalCent / quantidade) / 100;
}

/**
 * Reparte `totalCent` pelos `pesos`, proporcional a cada um (arredondado para baixo); o que sobrar de centavo vai para a
 * ÚLTIMA linha com peso, para a soma fechar exata (60 e 40 com 10 saem 6 e 4). Peso zero (brinde) não ganha centavo,
 * salvo se todos forem zero: aí o valor inteiro cai na última. Sem linhas ou sem valor devolve zeros.
 */
export function rateioPorItemCent(totalCent: number, pesos: number[]): number[] {
  if (pesos.length === 0 || totalCent <= 0) return pesos.map(() => 0);
  const soma = pesos.reduce((s, t) => s + t, 0);
  const partes = pesos.map((t) => (soma > 0 ? Math.floor((totalCent * t) / soma) : 0));
  const sobra = totalCent - partes.reduce((s, p) => s + p, 0);
  let alvo = pesos.length - 1;
  while (alvo > 0 && pesos[alvo] <= 0) alvo--;
  if (pesos[alvo] <= 0) alvo = pesos.length - 1;
  partes[alvo] += sobra;
  return partes;
}

/**
 * Q379: a parte do crédito do franqueado que cabe em cada item, pelos totais por item (quantidade x preço praticado,
 * mais a diferença até o sugerido) e pelo mesmo rateio. Os itens vêm na ordem do papel (id crescente). Usada pelo
 * servidor (devolução) e pela tela (prévia), para não divergirem.
 */
export function parteDoCreditoPorItemCent(
  itens: { id: string; quantity: number; unit_price: number; suggested_price: number | null }[],
  creditoCent: number,
): Map<string, number> {
  const exato = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
  const totais = itens.map((i) => {
    const preco = i.suggested_price != null && i.unit_price < i.suggested_price ? i.suggested_price : i.unit_price;
    return exato(i.quantity * i.unit_price) + exato((preco - i.unit_price) * i.quantity);
  });
  const partes = rateioPorItemCent(creditoCent, totais);
  return new Map(itens.map((i, k) => [i.id, partes[k]]));
}

/**
 * Q379: o valor que volta numa devolução de `quantidade` do item: o devolvido até agora é
 * round(parte x acumulado / vendida), e esta devolução leva a diferença. Tudo devolvido fecha exato na parte.
 */
export function creditoDaDevolucaoCent(parteCent: number, vendida: number, jaDevolvida: number, quantidade: number): number {
  const arred3 = (n: number) => Math.round(n * 1000) / 1000;
  const ate = (qtd: number) => (qtd >= vendida ? parteCent : Math.round((parteCent * qtd) / vendida));
  return ate(arred3(jaDevolvida + quantidade)) - ate(jaDevolvida);
}
