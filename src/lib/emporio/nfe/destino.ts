/**
 * Meu Empório: para onde a nota manda cada item (§5.4 da Onda B2; Q542 a Q544 de 23/12/2026). Função pura, sem banco:
 * o servidor e a tela usam as mesmas tabelas.
 */

/** O destino gravado. `materia_prima` entra no estoque e no custo como a mercadoria. */
export type Destino = "mercadoria" | "materia_prima" | "despesa" | "bonificacao";

/**
 * A classe do item de Uso e consumo. Na tela, "Uso e consumo" é `despesa` com classe, e "Outra despesa" é `despesa` sem
 * classe (o banco grava `nao_se_aplica`, para não confundir com o vínculo de antes desta entrega, que é nulo).
 */
export type ClasseDeConsumo = "tributado" | "st" | "servico";

/** As que a pessoa escolhe dentro de Uso e consumo; `servico` é o destino Prestação de serviço (Q601). */
export const CLASSES_DE_USO_E_CONSUMO = ["tributado", "st"] as const;

/** Classificações, e não produtos com saldo; os dois primeiros nomes são os combinados com a contabilidade. */
export const NOME_DO_CONSUMO: Record<ClasseDeConsumo, string> = {
  tributado: "PRODUTO USO E CONSUMO (TRIBUTADO)",
  st: "PRODUTO USO E CONSUMO ST",
  servico: "PRESTAÇÃO DE SERVIÇO",
};

/** Q603: Bonificação só com motivo (CFOP x910, fora do total, ou já sugerida ou gravada). */
export function cabeBonificacao(i: { cfop: string; in_total: boolean; sugerido: Destino | null; gravado: Destino | null }): boolean {
  return soNumeros(i.cfop).endsWith("910") || !i.in_total || i.sugerido === "bonificacao" || i.gravado === "bonificacao";
}

/** O item vira linha da compra (tem produto, embalagem e estoque). */
export function entraNaCompra(d: Destino | null | undefined): boolean {
  return d === "mercadoria" || d === "materia_prima" || d === "bonificacao";
}

/** O item é mercadoria paga: soma no custo e na conta da compra. A bonificação entra com custo zero. */
export function ehMercadoriaPaga(d: Destino | null | undefined): boolean {
  return d === "mercadoria" || d === "materia_prima";
}

export type SugestaoPeloCfop = {
  destino: Destino;
  classe: ClasseDeConsumo | null;
  /** É Uso e consumo, mas a pessoa precisa dizer se é Tributado ou ST. */
  pede_classe: boolean;
};

const s = (destino: Destino, classe: ClasseDeConsumo | null = null, pede_classe = false): SugestaoPeloCfop => ({ destino, classe, pede_classe });
const TRIBUTADO = s("despesa", "tributado");
const ST = s("despesa", "st");
const OUTRA = s("despesa");

/** Os três últimos números do CFOP de entrada (1 no estado, 2 de fora): a nota já escriturada por quem compra. */
const ENTRADA: Record<string, SugestaoPeloCfop> = {
  "101": s("mercadoria"),
  "102": s("mercadoria"),
  "118": s("mercadoria"),
  "120": s("mercadoria"),
  "122": s("mercadoria"),
  "401": s("mercadoria"),
  "403": s("mercadoria"),
  "407": ST,
  "556": TRIBUTADO,
  "252": OUTRA,
  "253": OUTRA,
  "303": OUTRA,
  "653": OUTRA,
  "910": s("bonificacao"),
};

/**
 * Os três últimos números do CFOP de saída (5 no estado, 6 de fora), que é o que vem no XML do fornecedor. Q543: a venda
 * comum vem como Uso e consumo, porque é o que a operação mais recebe. 35x é o serviço de transporte (o CT-e).
 */
const SAIDA: Record<string, SugestaoPeloCfop> = {
  "101": TRIBUTADO,
  "102": TRIBUTADO,
  "401": ST,
  "403": ST,
  "405": ST,
  "351": OUTRA,
  "352": OUTRA,
  "353": OUTRA,
  "354": OUTRA,
  "355": OUTRA,
  "356": OUTRA,
  "357": OUTRA,
  "359": OUTRA,
  "360": OUTRA,
  "653": OUTRA,
  "656": OUTRA,
  "667": OUTRA,
  "910": s("bonificacao"),
};

const soNumeros = (cfop: string) => String(cfop ?? "").replace(/\D/g, "");

export function sugestaoPeloCfop(cfop: string): SugestaoPeloCfop | null {
  const n = soNumeros(cfop);
  if (n.length !== 4) return null;
  // 6.405 não existe na tabela da contabilidade: é Uso e consumo, e a classe é da pessoa.
  if (n === "6405") return s("despesa", null, true);
  const fim = n.slice(1);
  if (n[0] === "1" || n[0] === "2") return ENTRADA[fim] ?? null;
  if (n[0] === "5" || n[0] === "6") return SAIDA[fim] ?? null;
  return null;
}

/** Q544: o CFOP de entrada que a contabilidade usa no Uso e consumo. Só mostrado, nunca gravado. */
export function cfopDeEntradaSugerido(cfop: string, classe: ClasseDeConsumo | null): string | null {
  const n = soNumeros(cfop);
  if (!classe || classe === "servico" || n.length !== 4) return null;
  const frente = n[0] === "5" || n[0] === "1" ? "1" : n[0] === "6" || n[0] === "2" ? "2" : null;
  if (!frente) return null;
  return `${frente}.${classe === "st" ? "407" : "556"}`;
}
