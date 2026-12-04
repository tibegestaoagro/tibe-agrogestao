/**
 * Custo médio ponderado móvel do Meu Empório (Módulo 39, Q64).
 *
 * Função PURA: recebe as movimentações de um produto numa loja e devolve saldo,
 * custo médio e a marca de estimado. Nada aqui é gravado: o que fica gravado é
 * o `unit_cost` de cada movimentação, como registro do momento.
 *
 * Regras:
 * - ordem de `occurred_at`, desempate por `created_at`;
 * - entrada com custo refaz a média ponderada (se o saldo antes era zero ou
 *   negativo, a média passa a ser o custo da entrada);
 * - entrada sem custo soma a quantidade pela média vigente (a média não muda)
 *   e marca `estimado`;
 * - saída mantém a média.
 *
 * Arredonda-se só na apresentação: o custo médio sai sem arredondar. O saldo é
 * fixado em 3 casas a cada passo (a coluna é Decimal(14,3)), só para a soma de
 * ponto flutuante não deixar resíduo.
 */

export type MovimentoDeCusto = {
  movement_type: string;
  /** Sempre positiva, como no livro-razão. O sinal vem de `deltaDaLoja`. */
  quantity: number;
  previous_balance?: number | null;
  corrected_balance?: number | null;
  unit_cost?: number | null;
  occurred_at: Date | string;
  created_at?: Date | string;
  /** Movimentação cancelada não conta, nem no saldo nem na média. */
  canceled_at?: Date | string | null;
};

export type ResultadoCusto = {
  saldo: number;
  custo_medio: number | null;
  estimado: boolean;
  /** Custo da entrada `compra` mais recente com custo: o custo do produto sem estoque (Q297). */
  ultima_compra_custo: number | null;
};

export type OrigemCustoSugerido = "medio" | "ultima_compra" | "referencia";

const SAIDAS_DA_LOJA: ReadonlySet<string> = new Set([
  "venda",
  "utilizacao",
  "permuta_saida",
  "perda",
  // F2b: a transferência sai da origem no envio; o componente sai na produção.
  "transferencia_saida",
  "producao_consumo",
  // F3a: a perna lacrada da saca aberta na venda; a avulsa é entrada.
  "abertura_lacrado",
]);

/**
 * Quanto a movimentação mexe no saldo, COM sinal. O ajuste vem dos dois saldos
 * guardados (corrigido menos anterior), igual ao estoque da fazenda. `perda` é
 * saída: o `deltaDoMovimento` da fazenda não a conhece, por isso a loja tem a
 * sua.
 */
export function deltaDaLoja(m: Pick<MovimentoDeCusto, "movement_type" | "quantity" | "previous_balance" | "corrected_balance">): number {
  if (m.movement_type === "ajuste") {
    const antes = m.previous_balance ?? 0;
    const depois = m.corrected_balance ?? antes;
    return depois - antes;
  }
  return SAIDAS_DA_LOJA.has(m.movement_type) ? -m.quantity : m.quantity;
}

const arred3 = (n: number) => Math.round(n * 1000) / 1000;
const tempo = (d: Date | string | undefined) => (d === undefined ? 0 : new Date(d).getTime());

const porTempo = (a: MovimentoDeCusto, b: MovimentoDeCusto) =>
  tempo(a.occurred_at) - tempo(b.occurred_at) || tempo(a.created_at) - tempo(b.created_at);

export function custoMedio(movimentos: MovimentoDeCusto[]): ResultadoCusto {
  return reduzirCusto(movimentos.filter((m) => m.canceled_at == null).sort(porTempo));
}

/** O laço do custo, sobre movimentações já filtradas e na ordem do tempo. */
function reduzirCusto(ordenados: MovimentoDeCusto[]): ResultadoCusto {
  let saldo = 0;
  let medio: number | null = null;
  let estimado = false;
  let ultimaCusto: number | null = null;

  for (const m of ordenados) {
    if (m.movement_type === "compra" && m.unit_cost != null) ultimaCusto = m.unit_cost;
    const d = deltaDaLoja(m);
    if (d === 0) continue;
    if (d > 0) {
      const custo = m.unit_cost ?? null;
      if (custo === null) {
        estimado = true;
      } else if (saldo > 0 && medio !== null) {
        medio = (saldo * medio + d * custo) / (saldo + d);
      } else {
        medio = custo;
      }
    }
    saldo = arred3(saldo + d);
  }

  if (saldo > 0 && medio === null) estimado = true;
  return { saldo, custo_medio: medio, estimado, ultima_compra_custo: ultimaCusto };
}

export type TransferenciaDaEmpresa = {
  /** Origem e destino são lojas da mesma empresa. */
  interna: boolean;
  /** Status diferente de `em_transito` e de `aguardando_gestor`. */
  final: boolean;
  received_at: Date | string | null;
};

/**
 * O custo médio do produto na EMPRESA (C142, Entrega 7d): as movimentações de
 * todas as lojas dela, na mesma ordem e com as mesmas regras de `custoMedio`,
 * salvo a transferência INTERNA: as pernas dela (saída, entrada e o estorno
 * `nao_enviada`) não mexem em saldo nem em custo, porque a mercadoria em
 * trânsito continua da empresa. Quando a interna fecha, a perda no caminho
 * (saídas menos entradas, se positiva) sai do saldo no `received_at`, sem mexer
 * no custo. A transferência com outra empresa conta como hoje: o `unit_cost` da
 * entrada é o custo da empresa de origem (Q443).
 */
export function custoMedioDaEmpresa(
  movimentos: (MovimentoDeCusto & { establishment_id: string | null; transfer_id: string | null })[],
  transferencias: Map<string, TransferenciaDaEmpresa>,
): ResultadoCusto {
  const vivos = movimentos.filter((m) => m.canceled_at == null);
  const internas = (m: { transfer_id: string | null }) => m.transfer_id !== null && transferencias.get(m.transfer_id)?.interna === true;

  const eventos: MovimentoDeCusto[] = vivos.filter((m) => !internas(m));

  const saidas = new Map<string, number>();
  const entradas = new Map<string, number>();
  for (const m of vivos) {
    if (!internas(m) || m.transfer_id === null) continue;
    if (m.movement_type === "transferencia_saida") saidas.set(m.transfer_id, (saidas.get(m.transfer_id) ?? 0) + m.quantity);
    else if (m.movement_type === "transferencia_entrada") entradas.set(m.transfer_id, (entradas.get(m.transfer_id) ?? 0) + m.quantity);
  }
  for (const [id, t] of transferencias) {
    if (!t.interna || !t.final || t.received_at === null) continue;
    const perdido = arred3((saidas.get(id) ?? 0) - (entradas.get(id) ?? 0));
    if (perdido > 0) {
      eventos.push({ movement_type: "perda", quantity: perdido, unit_cost: null, occurred_at: t.received_at, created_at: t.received_at });
    }
  }

  return reduzirCusto(eventos.sort(porTempo));
}

/**
 * O custo do produto na loja, um só (Q299): o médio enquanto há estoque. Sem
 * estoque, o médio velho não representa nada (Q297), então vale a última
 * compra e, sem compra nenhuma, o custo de referência (Q52). É o custo que a
 * tela mostra e o que o preço sugerido usa.
 */
export function custoDoSugerido(dados: {
  saldo: number;
  custo_medio: number | null;
  ultima_compra_custo: number | null;
  referencia: number | null;
}): { custo: number | null; origem: OrigemCustoSugerido | null } {
  const { saldo, custo_medio: medio, ultima_compra_custo: ultima, referencia } = dados;
  if (saldo > 0 && medio !== null) return { custo: medio, origem: "medio" };
  if (ultima !== null) return { custo: ultima, origem: "ultima_compra" };
  return referencia !== null ? { custo: referencia, origem: "referencia" } : { custo: null, origem: null };
}
