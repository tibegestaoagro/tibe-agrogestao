import type { Prisma } from "@/generated/prisma/client";
import { decToNum } from "@/lib/serialize";
import {
  custoDoSugerido,
  custoMedio,
  custoMedioDaEmpresa,
  type MovimentoDeCusto,
  type OrigemCustoSugerido,
  type ResultadoCusto,
  type TransferenciaDaEmpresa,
} from "@/lib/emporio/custo-medio";

/**
 * Leitura do custo por loja e produto (Módulo 39, Q297 e Q299). Nada é
 * gravado: tudo sai das movimentações.
 */

type Tx = Prisma.TransactionClient;

export const chaveLojaProduto = (lojaId: string, productId: string) => `${lojaId}|${productId}`;

/**
 * `saldo` é sempre o da loja (o físico). `saldo_empresa` só vem no modo
 * "empresa" (C143): é o saldo da empresa, que decide se o médio vale; nulo no modo loja.
 */
export type CustoDaLoja = ResultadoCusto & { saldo_empresa: number | null };

export type EscopoDoCusto = "loja" | "empresa";

/** A chave da conta (C141). Sem linha de `EmporioSettings`, vale "loja". */
export async function lerEscopoDoCusto(c: Tx): Promise<EscopoDoCusto> {
  const s = await c.emporioSettings.findFirst({ select: { cost_scope: true } });
  return s?.cost_scope === "empresa" ? "empresa" : "loja";
}

/** `productIds` são ids de `Product` (é o que a movimentação guarda), não de `EmporioProduct`. */
export async function lerCustosDasLojas(
  c: Tx,
  lojaIds: string[],
  productIds: string[],
): Promise<Map<string, CustoDaLoja>> {
  if (lojaIds.length === 0 || productIds.length === 0) return new Map();
  if ((await lerEscopoDoCusto(c)) === "empresa") return lerCustosPorEmpresa(c, lojaIds, productIds);
  return lerCustosPorLoja(c, lojaIds, productIds);
}

/** O custo de cada loja só pelas movimentações dela, seja qual for a chave (a prévia da troca compara os dois modos). */
export async function lerCustosPorLoja(c: Tx, lojaIds: string[], productIds: string[]): Promise<Map<string, CustoDaLoja>> {
  if (lojaIds.length === 0 || productIds.length === 0) return new Map();
  const saida = new Map<string, CustoDaLoja>();
  const linhas = await c.stockMovement.findMany({
    where: { canceled_at: null, establishment_id: { in: lojaIds }, product_id: { in: productIds } },
    select: {
      product_id: true,
      establishment_id: true,
      movement_type: true,
      quantity: true,
      previous_balance: true,
      corrected_balance: true,
      unit_cost: true,
      occurred_at: true,
      created_at: true,
    },
  });
  const porPar = new Map<string, MovimentoDeCusto[]>();
  for (const l of linhas) {
    if (!l.establishment_id) continue;
    const k = chaveLojaProduto(l.establishment_id, l.product_id);
    const m: MovimentoDeCusto = {
      movement_type: l.movement_type,
      quantity: decToNum(l.quantity) ?? 0,
      previous_balance: decToNum(l.previous_balance),
      corrected_balance: decToNum(l.corrected_balance),
      unit_cost: decToNum(l.unit_cost),
      occurred_at: l.occurred_at,
      created_at: l.created_at,
    };
    const lista = porPar.get(k);
    if (lista) lista.push(m);
    else porPar.set(k, [m]);
  }
  for (const [k, movs] of porPar) saida.set(k, { ...custoMedio(movs), saldo_empresa: null });
  return saida;
}

/**
 * Modo "empresa": o custo (médio, estimado, última compra) é o da empresa da loja,
 * e `saldo` segue o da loja. A empresa conta todas as lojas dela, as arquivadas incluídas.
 */
export async function lerCustosPorEmpresa(c: Tx, lojaIds: string[], productIds: string[]): Promise<Map<string, CustoDaLoja>> {
  if (lojaIds.length === 0 || productIds.length === 0) return new Map();
  const todas = await c.establishment.findMany({ select: { id: true, company_id: true } });
  const empresaDaLoja = new Map(todas.map((l) => [l.id, l.company_id]));
  const empresas = new Set<string>();
  for (const id of lojaIds) {
    const e = empresaDaLoja.get(id);
    if (e) empresas.add(e);
  }
  const lojasDasEmpresas = todas.filter((l) => empresas.has(l.company_id)).map((l) => l.id);
  const linhas = await c.stockMovement.findMany({
    where: { canceled_at: null, establishment_id: { in: lojasDasEmpresas }, product_id: { in: productIds } },
    select: {
      product_id: true,
      establishment_id: true,
      transfer_id: true,
      movement_type: true,
      quantity: true,
      previous_balance: true,
      corrected_balance: true,
      unit_cost: true,
      occurred_at: true,
      created_at: true,
    },
  });

  const idsDeTransferencia = [...new Set(linhas.map((l) => l.transfer_id).filter((t): t is string => t !== null))];
  const transferencias = new Map<string, TransferenciaDaEmpresa>();
  if (idsDeTransferencia.length > 0) {
    const ts = await c.stockTransfer.findMany({
      where: { id: { in: idsDeTransferencia } },
      select: { id: true, status: true, received_at: true, origin_establishment_id: true, destination_establishment_id: true },
    });
    for (const t of ts) {
      const origem = empresaDaLoja.get(t.origin_establishment_id);
      const destino = empresaDaLoja.get(t.destination_establishment_id);
      transferencias.set(t.id, {
        interna: origem !== undefined && origem === destino,
        final: t.status !== "em_transito" && t.status !== "aguardando_gestor",
        received_at: t.received_at,
      });
    }
  }

  type Mov = MovimentoDeCusto & { establishment_id: string | null; transfer_id: string | null };
  const porEmpresaProduto = new Map<string, Mov[]>();
  const porLojaProduto = new Map<string, MovimentoDeCusto[]>();
  for (const l of linhas) {
    if (!l.establishment_id) continue;
    const m: Mov = {
      movement_type: l.movement_type,
      quantity: decToNum(l.quantity) ?? 0,
      previous_balance: decToNum(l.previous_balance),
      corrected_balance: decToNum(l.corrected_balance),
      unit_cost: decToNum(l.unit_cost),
      occurred_at: l.occurred_at,
      created_at: l.created_at,
      establishment_id: l.establishment_id,
      transfer_id: l.transfer_id,
    };
    const ke = `${empresaDaLoja.get(l.establishment_id)}|${l.product_id}`;
    const le = porEmpresaProduto.get(ke);
    if (le) le.push(m);
    else porEmpresaProduto.set(ke, [m]);
    const kl = chaveLojaProduto(l.establishment_id, l.product_id);
    const ll = porLojaProduto.get(kl);
    if (ll) ll.push(m);
    else porLojaProduto.set(kl, [m]);
  }

  const saida = new Map<string, CustoDaLoja>();
  const daEmpresa = new Map<string, ResultadoCusto>();
  for (const lojaId of lojaIds) {
    for (const productId of productIds) {
      const ke = `${empresaDaLoja.get(lojaId)}|${productId}`;
      const movsEmpresa = porEmpresaProduto.get(ke);
      if (!movsEmpresa) continue;
      let emp = daEmpresa.get(ke);
      if (!emp) {
        emp = custoMedioDaEmpresa(movsEmpresa, transferencias);
        daEmpresa.set(ke, emp);
      }
      const saldoLoja = custoMedio(porLojaProduto.get(chaveLojaProduto(lojaId, productId)) ?? []).saldo;
      saida.set(chaveLojaProduto(lojaId, productId), { ...emp, saldo: saldoLoja, saldo_empresa: emp.saldo });
    }
  }
  return saida;
}

/** O custo vigente de um produto numa loja, pela chave da conta (C143). Um ponto de leitura para venda, perda, produção e transferência. */
export async function custoVigente(c: Tx, lojaId: string, productId: string): Promise<CustoDaLoja> {
  const r = (await lerCustosDasLojas(c, [lojaId], [productId])).get(chaveLojaProduto(lojaId, productId));
  return r ?? { ...SEM_MOVIMENTO, saldo_empresa: null };
}

export const SEM_MOVIMENTO: ResultadoCusto = {
  saldo: 0,
  custo_medio: null,
  estimado: false,
  ultima_compra_custo: null,
};

const arred4 = (n: number) => Math.round(n * 10000) / 10000;
const arredOuNull = (n: number | null, f: number) => (n === null ? null : arred4(n * f));

export type CamposDeCusto = {
  average_cost: number | null;
  suggested_cost: number | null;
  suggested_cost_source: OrigemCustoSugerido | null;
};

/**
 * `fator` converte do custo por unidade-base para o da apresentação (1 no
 * estoque). O custo médio aparece como "sem estoque" (nulo) com saldo zero ou
 * negativo (Q297); `suggested_cost` é o custo único do produto (Q299).
 */
export function camposDeCusto(
  r: ResultadoCusto & { saldo_empresa?: number | null },
  referencia: number | null,
  fator = 1,
): CamposDeCusto {
  // No modo empresa o "médio vale" olha o saldo da empresa (Q297, C143); no modo loja, o da loja.
  const saldo = r.saldo_empresa ?? r.saldo;
  const medioVale = saldo > 0 ? r.custo_medio : null;
  const sug = custoDoSugerido({
    saldo,
    custo_medio: r.custo_medio,
    ultima_compra_custo: r.ultima_compra_custo,
    referencia,
  });
  return {
    average_cost: arredOuNull(medioVale, fator),
    suggested_cost: arredOuNull(sug.custo, fator),
    suggested_cost_source: sug.origem,
  };
}
