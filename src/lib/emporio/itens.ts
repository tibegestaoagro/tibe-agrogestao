/**
 * Meu Empório, Entrega 7b (C128 e C129): as linhas apuradas de item e a soma delas. Função pura: nada de banco.
 * Tudo se soma em centavos e os índices só nascem depois da soma, então o total recalcula do mesmo jeito que cada
 * grupo, e média de percentual nunca entra.
 */

export type LinhaApurada = {
  emporio_product_id: string;
  category_id: string;
  brand: string | null;
  customer_id: string | null;
  seller_user_id: string | null;
  /** O vendedor do cadastro (`EmporioSeller`), nulo sem vendedor. */
  seller_id: string | null;
  establishment_id: string;
  company_id: string;
  /** `AAAA-MM` de Brasília: o da venda, ou o da devolução. */
  mes: string;
  /** Na unidade-base; negativa na linha da devolução. */
  qty: number;
  brutoCent: number;
  descontoCent: number;
  devolvidoCent: number;
  /** Nulo quando a empresa não tem fração de dedução no mês (ausente não é zero). */
  deducaoCent: number | null;
  /** Negativo na linha da devolução (o custo devolvido sai). */
  cmvCent: number;
  variavelCent: number;
  custo_estimado: boolean;
  custo_ausente: boolean;
  /** A venda da linha; na devolução, a venda original. */
  sale_id: string;
  /** Verdadeiro na venda nova de uma troca. */
  troca: boolean;
};

export type GrupoDeItens = {
  key: string;
  quantity: number;
  preco_medio: number | null;
  bruto: number;
  desconto: number;
  devolvido: number;
  vendido: number;
  /** Nulo quando alguma linha do grupo está sem dedução informada. */
  deducoes: number | null;
  receita_liquida: number;
  cmv: number;
  lucro_bruto: number;
  variavel: number;
  contribuicao: number;
  markup_fator: number | null;
  markup_pct: number | null;
  margem_bruta_pct: number | null;
  margem_contribuicao_pct: number | null;
  part_vendido_pct: number | null;
  part_lucro_bruto_pct: number | null;
  part_contribuicao_pct: number | null;
  sem_deducoes: boolean;
  custo_estimado: boolean;
  custo_ausente: boolean;
};

const reais = (cent: number) => Math.round(cent) / 100;
const arred = (n: number, casas: number) => {
  const f = 10 ** casas;
  return Math.round(n * f) / f;
};

type Soma = {
  qty: number;
  bruto: number;
  desconto: number;
  devolvido: number;
  deducao: number;
  semDeducao: boolean;
  cmv: number;
  variavel: number;
  estimado: boolean;
  ausente: boolean;
};

function somar(linhas: LinhaApurada[]): Soma {
  const s: Soma = { qty: 0, bruto: 0, desconto: 0, devolvido: 0, deducao: 0, semDeducao: false, cmv: 0, variavel: 0, estimado: false, ausente: false };
  for (const l of linhas) {
    s.qty += l.qty;
    s.bruto += l.brutoCent;
    s.desconto += l.descontoCent;
    s.devolvido += l.devolvidoCent;
    if (l.deducaoCent === null) s.semDeducao = true;
    else s.deducao += l.deducaoCent;
    s.cmv += l.cmvCent;
    s.variavel += l.variavelCent;
    if (l.custo_estimado) s.estimado = true;
    if (l.custo_ausente) s.ausente = true;
  }
  return s;
}

const vendidoDe = (s: Soma) => s.bruto - s.desconto - s.devolvido;
const receitaDe = (s: Soma) => vendidoDe(s) - (s.semDeducao ? 0 : s.deducao);
const lucroDe = (s: Soma) => receitaDe(s) - s.cmv;
const contribuicaoDe = (s: Soma) => lucroDe(s) - s.variavel;

/** O grupo em reais e índices, com a participação sobre os totais do conjunto (nula sem base positiva). */
function grupoDe(key: string, s: Soma, base: Soma): GrupoDeItens {
  const vendido = vendidoDe(s);
  const lucro = lucroDe(s);
  const contribuicao = contribuicaoDe(s);
  const part = (parte: number, total: number) => (total > 0 ? arred((parte / total) * 100, 2) : null);
  const fator = s.cmv > 0 ? vendido / s.cmv : null;
  return {
    key,
    quantity: arred(s.qty, 3),
    preco_medio: s.qty > 0 ? reais(Math.round(vendido / s.qty)) : null,
    bruto: reais(s.bruto),
    desconto: reais(s.desconto),
    devolvido: reais(s.devolvido),
    vendido: reais(vendido),
    deducoes: s.semDeducao ? null : reais(s.deducao),
    receita_liquida: reais(receitaDe(s)),
    cmv: reais(s.cmv),
    lucro_bruto: reais(lucro),
    variavel: reais(s.variavel),
    contribuicao: reais(contribuicao),
    markup_fator: fator === null ? null : arred(fator, 4),
    markup_pct: fator === null ? null : arred((fator - 1) * 100, 2),
    margem_bruta_pct: vendido > 0 ? arred((lucro / vendido) * 100, 2) : null,
    margem_contribuicao_pct: vendido > 0 ? arred((contribuicao / vendido) * 100, 2) : null,
    part_vendido_pct: part(vendido, vendidoDe(base)),
    part_lucro_bruto_pct: part(lucro, lucroDe(base)),
    part_contribuicao_pct: part(contribuicao, contribuicaoDe(base)),
    sem_deducoes: s.semDeducao,
    custo_estimado: s.estimado,
    custo_ausente: s.ausente,
  };
}

export const SEM_CLIENTE = "sem_cliente";

function chaveDe(l: LinhaApurada, por: "produto" | "categoria" | "cliente"): string {
  if (por === "produto") return l.emporio_product_id;
  if (por === "categoria") return l.category_id;
  return l.customer_id ?? SEM_CLIENTE;
}

/** C129: soma as linhas por produto, categoria ou cliente e calcula os índices em cima da soma. */
export function somarLinhas(
  linhas: LinhaApurada[],
  por: "produto" | "categoria" | "cliente",
): { grupos: GrupoDeItens[]; total: GrupoDeItens; sem_deducoes: boolean } {
  const mapa = new Map<string, LinhaApurada[]>();
  for (const l of linhas) {
    const k = chaveDe(l, por);
    const lista = mapa.get(k);
    if (lista) lista.push(l);
    else mapa.set(k, [l]);
  }
  const base = somar(linhas);
  const grupos = [...mapa.entries()].map(([k, ls]) => grupoDe(k, somar(ls), base));
  const total = grupoDe("total", base, base);
  return { grupos, total, sem_deducoes: base.semDeducao };
}
