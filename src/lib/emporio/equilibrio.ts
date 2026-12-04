/**
 * Meu Empório, Entrega 7c (C135, C136): o equilíbrio, o objetivo de lucro e os dias comerciais. Funções puras: as
 * contas são em centavos e o arredondamento é um só, no fim; a saída vai em reais (2 casas).
 */

export type EntradaDoEquilibrio = {
  receitaCent: number;
  contribuicaoCent: number;
  fixasCent: number;
  complementoCent: number;
  objetivoCent: number | null;
  objetivoPct: number | null;
};

export type AlvoDoEquilibrio = {
  amount: number | null;
  pct: number | null;
  required: number | null;
  remaining: number | null;
  driver: "valor" | "pct" | null;
  status: "ok" | "inalcancavel";
  message?: string;
};

export type CalculoDoEquilibrio = {
  status: "ok" | "sem_margem";
  message?: string;
  margin_pct: number | null;
  break_even: number | null;
  remaining: number | null;
  target: AlvoDoEquilibrio | null;
};

const reais = (cent: number) => Math.round(cent) / 100;
const pct2 = (n: number) => Math.round(n * 100) / 100;
const textoPct = (n: number) => `${pct2(n).toFixed(2).replace(".", ",")}%`;

export function calcularEquilibrio(e: EntradaDoEquilibrio): CalculoDoEquilibrio {
  const { receitaCent, contribuicaoCent } = e;
  if (!(receitaCent > 0) || !(contribuicaoCent > 0)) {
    return {
      status: "sem_margem",
      message: "Sem margem de contribuição no mês: não há como calcular o equilíbrio.",
      margin_pct: null,
      break_even: null,
      remaining: null,
      target: null,
    };
  }
  const margem = contribuicaoCent / receitaCent;
  const base = e.fixasCent + e.complementoCent;
  const equilibrioCent = (base * receitaCent) / contribuicaoCent;
  const equilibrio = reais(equilibrioCent);
  const falta = Math.max(0, reais(equilibrioCent - receitaCent));

  const comValor = e.objetivoCent !== null;
  const comPct = e.objetivoPct !== null;
  let target: AlvoDoEquilibrio | null = null;
  if (comValor || comPct) {
    target = {
      amount: comValor ? reais(e.objetivoCent as number) : null,
      pct: comPct ? (e.objetivoPct as number) : null,
      required: null,
      remaining: null,
      driver: null,
      status: "ok",
    };
    const requeridoValor = comValor ? ((base + (e.objetivoCent as number)) * receitaCent) / contribuicaoCent : null;
    let requeridoPct: number | null = null;
    if (comPct) {
      const pct = e.objetivoPct as number;
      if (pct / 100 >= margem) {
        target.status = "inalcancavel";
        target.driver = "pct";
        target.message = `A margem de contribuição de ${textoPct(margem * 100)} não comporta um lucro de ${textoPct(pct)} da receita líquida.`;
      } else {
        requeridoPct = (base * receitaCent) / (contribuicaoCent - (pct / 100) * receitaCent);
      }
    }
    if (target.status === "ok") {
      let cent: number;
      if (requeridoValor !== null && requeridoPct !== null) {
        const pctManda = requeridoPct > requeridoValor;
        cent = pctManda ? requeridoPct : requeridoValor;
        target.driver = pctManda ? "pct" : "valor";
      } else if (requeridoValor !== null) {
        cent = requeridoValor;
        target.driver = "valor";
      } else {
        cent = requeridoPct as number;
        target.driver = "pct";
      }
      target.required = reais(cent);
      target.remaining = Math.max(0, reais(cent - receitaCent));
    }
  }
  return { status: "ok", margin_pct: pct2(margem * 100), break_even: equilibrio, remaining: falta, target };
}

export type DiasComerciais = { total: number; remaining: number; situacao: "passado" | "corrente" | "futuro" };

/** Conta os dias do mês (`AAAA-MM`) na semana comercial e fora dos feriados; `remaining` vai de `hoje` (inclusive) ao fim. */
export function diasComerciais(mes: string, hoje: string, diasDaSemana: number[], feriados: string[]): DiasComerciais {
  const ano = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const situacao = mes < hoje.slice(0, 7) ? "passado" : mes > hoje.slice(0, 7) ? "futuro" : "corrente";
  const folgas = new Set(feriados);
  let total = 0;
  let remaining = 0;
  for (let d = 1; d <= ultimo; d++) {
    const dia = `${mes}-${String(d).padStart(2, "0")}`;
    if (!diasDaSemana.includes(new Date(Date.UTC(ano, m - 1, d)).getUTCDay()) || folgas.has(dia)) continue;
    total += 1;
    if (situacao === "futuro" || (situacao === "corrente" && dia >= hoje)) remaining += 1;
  }
  return { total, remaining, situacao };
}
