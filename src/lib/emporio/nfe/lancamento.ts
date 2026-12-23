/**
 * Meu Empório, Onda B2: o cálculo puro do lançamento da nota (§5.4), em centavos inteiros. Sem banco.
 */
import { ehMercadoriaPaga, type Destino } from "@/lib/emporio/nfe/destino";

/** Os valores vêm em reais, como a view da nota os entrega. */
export type ValoresDoItem = {
  amount: number;
  freight: number;
  insurance: number;
  other: number;
  ipi: number;
  icms_st: number;
  discount: number;
};
/** `in_total` (`prod/indTot`): false quando o valor do item não compõe o vNF. */
export type ItemDaNota = ValoresDoItem & { item_number: number; in_total: boolean };

const cent = (reais: number) => Math.round(reais * 100);

/** vProd + vFrete + vSeg + vOutro + vIPI + vICMSST - vDesc, em centavos. */
export function valorDoItemCent(i: ValoresDoItem): number {
  return cent(i.amount) + cent(i.freight) + cent(i.insurance) + cent(i.other) + cent(i.ipi) + cent(i.icms_st) - cent(i.discount);
}

export type LancamentoCalculado = {
  /** `valor_cent` já leva a parte do ajuste (item bonificado não leva); `frete_cent` é o vFrete do XML */
  itens: { item_number: number; destino: Destino; valor_cent: number; frete_cent: number }[];
  compra_cent: number;
  despesa_cent: number;
  bonificacao_cent: number;
  a_pagar_cent: number;
  /** vNF menos a soma do valor dos itens que compõem o total (`in_total`): imposto que o Tibé não lê */
  ajuste_cent: number;
  /** o ajuste quando não há item não bonificado para carregá-lo; 0 no resto. A Task 4 recusa lançar com ele */
  ajuste_sem_destino_cent: number;
  /** algum item não bonificado ficou com valor negativo (ou menor que o próprio frete) depois do rateio: a action recusa */
  algum_valor_negativo: boolean;
  /** o número do primeiro item que causa `algum_valor_negativo`; null quando não há */
  primeiro_item_negativo: number | null;
};

/**
 * A diferença entre o total da nota e a soma dos itens que compõem o total é rateada entre os itens do total que
 * não são bonificação, pelo valor de cada um, com os centavos que sobram no último. O item fora do vNF
 * (`in_total` false) não entra na soma nem no a pagar. `a_pagar_cent` = compra + despesa.
 * Sem item pago no total, o ajuste não tem onde cair: sai em `ajuste_sem_destino_cent`.
 */
export function calcularLancamento(
  nota: { total_invoice: number; items: ItemDaNota[] },
  destinos: Map<number, Destino>,
): LancamentoCalculado {
  const base = nota.items.map((i) => {
    const destino = destinos.get(i.item_number);
    if (!destino) throw new Error(`Item ${i.item_number} sem destino`);
    return { item_number: i.item_number, destino, valor_cent: valorDoItemCent(i), frete_cent: cent(i.freight), in_total: i.in_total };
  });
  const somaTodos = base.filter((i) => i.in_total).reduce((a, i) => a + i.valor_cent, 0);
  const ajuste = cent(nota.total_invoice) - somaTodos;

  // O item fora do total (o brinde) nunca é pago (Q563): vale zero fora da bonificação e não recebe ajuste.
  for (const i of base) if (!i.in_total && i.destino !== "bonificacao") i.valor_cent = 0;

  const pagos = base.filter((i) => i.in_total && i.destino !== "bonificacao");
  if (ajuste !== 0 && pagos.length > 0) {
    const somaPagos = pagos.reduce((a, i) => a + i.valor_cent, 0);
    let dado = 0;
    pagos.forEach((i, idx) => {
      const ultimo = idx === pagos.length - 1;
      const parte = ultimo ? ajuste - dado : somaPagos === 0 ? 0 : Math.trunc((ajuste * i.valor_cent) / somaPagos);
      i.valor_cent += parte;
      dado += parte;
    });
  }

  // A compra desconta o frete do valor do item (valor - frete): menor que zero ali também é nota que não fecha.
  const ruim = pagos.find((i) => i.valor_cent < 0 || (ehMercadoriaPaga(i.destino) && i.valor_cent - i.frete_cent < 0));
  const soma = (d: Destino) => base.filter((i) => i.destino === d).reduce((a, i) => a + i.valor_cent, 0);
  const compra = base.filter((i) => ehMercadoriaPaga(i.destino)).reduce((a, i) => a + i.valor_cent, 0);
  const despesa = soma("despesa");
  return {
    itens: base.map(({ item_number, destino, valor_cent, frete_cent }) => ({ item_number, destino, valor_cent, frete_cent })),
    compra_cent: compra,
    despesa_cent: despesa,
    bonificacao_cent: soma("bonificacao"),
    a_pagar_cent: compra + despesa,
    ajuste_cent: ajuste,
    ajuste_sem_destino_cent: pagos.length === 0 ? ajuste : 0,
    algum_valor_negativo: !!ruim,
    primeiro_item_negativo: ruim ? ruim.item_number : null,
  };
}

/**
 * A parte da compra de cada parcela (o resto é despesa): proporcional, com o que sobra na última.
 * `null` quando alguma parte dá negativa ou passa da parcela.
 */
export function dividirParcelas(parcelasCent: number[], compraCent: number): { compra: number[]; despesa: number[] } | null {
  const total = parcelasCent.reduce((a, p) => a + p, 0);
  if (parcelasCent.length === 0 || total <= 0) return null;
  const compra: number[] = [];
  let dado = 0;
  parcelasCent.forEach((p, idx) => {
    const parte = idx === parcelasCent.length - 1 ? compraCent - dado : Math.round((compraCent * p) / total);
    compra.push(parte);
    dado += parte;
  });
  if (compra.some((c, idx) => c < 0 || c > parcelasCent[idx])) return null;
  return { compra, despesa: parcelasCent.map((p, idx) => p - compra[idx]) };
}
