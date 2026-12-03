import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { resolverBaixa, type AjusteDaBaixa } from "@/lib/emporio/baixas";

/**
 * Meu Empório, Entrega 4c-3 (C96 a C98): juros e multa automáticos. Funções PURAS, importáveis pela tela, que recalcula
 * o parcial com a mesma conta do servidor. A leitura da regra e a gravação vivem em `actions/emporio-encargos.ts`.
 */

export type RegraDeEncargo = { finePct: number; interestMonthPct: number; graceDays: number };

const MS_DIA = 86_400_000;

/** Dias corridos entre o vencimento e a data da baixa (AAAA-MM-DD, as duas como data local). 0 sem vencimento ou antes dele. */
export function diasDeAtraso(vencimento: string | null, dataBaixa: string): number {
  if (!vencimento) return 0;
  const v = Date.parse(`${vencimento.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${dataBaixa.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(v) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - v) / MS_DIA));
}

/** Divisão inteira arredondando meio para cima (tudo em inteiros: sem ponto flutuante no meio da conta). */
const dividirArredondando = (numerador: number, denominador: number) => Math.floor((2 * numerador + denominador) / (2 * denominador));

/**
 * C96: multa = principal x multa% / 100; juros = principal x juros% ao mês / 100 / 30 x dias de atraso (juros simples, mês
 * de 30 dias). Zero com regra nula, sem principal ou com atraso de até `graceDays` dias. Cada componente arredonda para o
 * centavo mais próximo (meio centavo sobe).
 */
export function calcularEncargos(principalCent: number, regra: RegraDeEncargo | null, dias: number): { multaCent: number; jurosCent: number } {
  if (!regra || principalCent <= 0 || dias <= regra.graceDays) return { multaCent: 0, jurosCent: 0 };
  // A multa tem 2 casas decimais e o juros 3: viram inteiros (centésimos e milésimos de ponto percentual).
  const multaCent = dividirArredondando(principalCent * Math.round(regra.finePct * 100), 100 * 100);
  const jurosCent = dividirArredondando(principalCent * Math.round(regra.interestMonthPct * 1000) * dias, 100 * 1000 * 30);
  return { multaCent, jurosCent };
}

export type ResolucaoComRegra = {
  principalCent: number;
  dinheiroCent: number;
  ajuste: AjusteDaBaixa | null;
  calculado: { multaCent: number; jurosCent: number } | null;
};

/**
 * C98: como `resolverBaixa`, mas com os encargos automáticos. Os que o pedido NÃO informa viram os calculados sobre o
 * principal achado, e o dinheiro cobre primeiro os encargos: o principal é o maior valor tal que
 * `principal + juros + multa + outros - desconto <= dinheiro` e `principal <= aberto`. Sem regra (ou sem encargo a
 * cobrar), o resultado é o de `resolverBaixa`, com o ajuste como veio.
 */
export function resolverBaixaComRegra(
  abertoCent: number,
  disponivelCent: number,
  ajuste: AjusteDaBaixa | null,
  informados: { juros: boolean; multa: boolean },
  regra: RegraDeEncargo | null,
  dias: number,
): ActionResult<ResolucaoComRegra> {
  const semRegra = (): ActionResult<ResolucaoComRegra> => {
    const r = resolverBaixa(abertoCent, disponivelCent, ajuste);
    return r.ok ? ok({ ...r.data, ajuste, calculado: null }) : r;
  };
  // Os encargos só crescem com o principal: se nem sobre o aberto inteiro há o que cobrar, não há sobre parte nenhuma.
  const maximo = calcularEncargos(abertoCent, regra, dias);
  if (!regra || (maximo.multaCent === 0 && maximo.jurosCent === 0)) return semRegra();
  const ajusteBase: AjusteDaBaixa = ajuste ?? { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: null };
  // As recusas do desconto são as de `resolverBaixa`: ele as confere antes de qualquer conta.
  if (ajusteBase.descontoCent > abertoCent) return fail("DISCOUNT_EXCEEDS_OPEN", `O desconto passa do que falta na conta.`, 422, "discount");
  if (ajusteBase.descontoCent > 0 && !ajusteBase.motivo) {
    return fail("DISCOUNT_REASON_REQUIRED", "Todo desconto precisa de motivo.", 422, "discount_reason");
  }
  const dosEncargos = (principal: number) => {
    const c = calcularEncargos(principal, regra, dias);
    return { calculado: c, juros: informados.juros ? ajusteBase.jurosCent : c.jurosCent, multa: informados.multa ? ajusteBase.multaCent : c.multaCent };
  };
  const dinheiroDe = (principal: number) => {
    const e = dosEncargos(principal);
    return principal + e.juros + e.multa + ajusteBase.outrosCent - ajusteBase.descontoCent;
  };
  // Maior principal que cabe: a função é crescente no principal, então busca binária.
  let baixo = 0;
  let alto = Math.max(0, Math.min(abertoCent, disponivelCent + ajusteBase.descontoCent));
  while (baixo < alto) {
    const meio = Math.ceil((baixo + alto) / 2);
    if (dinheiroDe(meio) <= disponivelCent) baixo = meio;
    else alto = meio - 1;
  }
  const principalCent = baixo;
  if (principalCent <= 0 || dinheiroDe(principalCent) > disponivelCent) return ok({ principalCent: 0, dinheiroCent: 0, ajuste, calculado: null });
  const e = dosEncargos(principalCent);
  return ok({
    principalCent,
    dinheiroCent: dinheiroDe(principalCent),
    ajuste: { ...ajusteBase, jurosCent: e.juros, multaCent: e.multa },
    calculado: e.calculado,
  });
}
