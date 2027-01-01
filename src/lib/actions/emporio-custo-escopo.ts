import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import { NAO_E_USO_E_CONSUMO } from "@/lib/emporio/tipo-do-produto";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { delegates } from "@/lib/prisma-delegates";
import { exigir, papelDoEmporio } from "@/lib/emporio/papel";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { chaveLojaProduto, lerCustosPorEmpresa, lerCustosPorLoja, lerEscopoDoCusto, type EscopoDoCusto } from "@/lib/emporio/custos-da-loja";
import type { Ator } from "@/lib/actions/emporio-catalogo";

/**
 * Entrega 7d (C144): a prévia do custo por empresa e a troca da chave `cost_scope`.
 * Nada aqui grava dinheiro ou movimentação: o custo congelado das vendas passadas não muda.
 */

export type LojaDaPrevia = { establishment_id: string; name: string; saldo: number; custo_medio: number | null };
export type ProdutoDaPrevia = {
  emporio_product_id: string;
  name: string;
  base_unit: string;
  lojas: LojaDaPrevia[];
  custo_empresa: number | null;
  diferenca_max_pct: number | null;
};
export type EmpresaDaPrevia = { company_id: string; name: string; produtos: ProdutoDaPrevia[] };
export type EscopoDoCustoView = { cost_scope: EscopoDoCusto; empresas: EmpresaDaPrevia[] };

const arred = (n: number, casas: number) => {
  const f = 10 ** casas;
  return Math.round(n * f) / f;
};

/**
 * A prévia compara os dois modos, então não depende da chave gravada: o custo de cada loja é sempre o
 * da própria loja, e o da empresa é sempre o da empresa. Entram só os produtos com saldo diferente de
 * zero em alguma loja. Quem pode ler: o dinheiro das lojas (Financeiro, Gerente geral e Dono).
 */
export async function lerEscopoDoCustoAction(db: TenantPrismaClient, ator: Ator): Promise<ActionResult<EscopoDoCustoView>> {
  const neg = await exigir(db, ator, "dinheiro", "ver o custo médio por empresa");
  if (neg) return neg;

  const view = await db.$transaction(async (tx): Promise<EscopoDoCustoView> => {
    const cost_scope = await lerEscopoDoCusto(delegates(tx));
    const empresas = await tx.emporioCompany.findMany({ where: { archived_at: null }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const lojas = await tx.establishment.findMany({ select: { id: true, name: true, company_id: true, archived_at: true }, orderBy: { name: "asc" } });
    const lojaIds = lojas.map((l) => l.id);
    const comMovimento = lojaIds.length
      ? await tx.stockMovement.groupBy({ by: ["product_id"], where: { canceled_at: null, establishment_id: { in: lojaIds } } })
      : [];
    const produtos = comMovimento.length
      ? await tx.emporioProduct.findMany({
          where: { ...NAO_E_MAQUINA, ...NAO_E_USO_E_CONSUMO, product_id: { in: comMovimento.map((m) => m.product_id) } },
          select: { id: true, product_id: true, base_unit: true, product: { select: { name: true } } },
        })
      : [];
    const productIds = produtos.map((p) => p.product_id);
    const porLoja = await lerCustosPorLoja(delegates(tx), lojaIds, productIds);
    const porEmpresa = await lerCustosPorEmpresa(delegates(tx), lojaIds, productIds);
    produtos.sort((a, b) => a.product.name.localeCompare(b.product.name, "pt-BR"));

    return {
      cost_scope,
      empresas: empresas.map((e) => {
        const lojasDaEmpresa = lojas.filter((l) => l.company_id === e.id);
        const prods: ProdutoDaPrevia[] = [];
        for (const p of produtos) {
          const linhas = lojasDaEmpresa.map((l) => {
            const k = chaveLojaProduto(l.id, p.product_id);
            return { loja: l, saldo: porLoja.get(k)?.saldo ?? 0, custo_loja: porLoja.get(k)?.custo_medio ?? null, custo_emp: porEmpresa.get(k)?.custo_medio ?? null };
          });
          if (!linhas.some((l) => l.saldo !== 0)) continue;
          const custoEmpresa = linhas.find((l) => l.custo_emp !== null)?.custo_emp ?? null;
          // A loja arquivada só aparece se ainda guarda saldo, e a diferença é calculada sobre as que aparecem.
          const visiveis = linhas.filter((l) => !l.loja.archived_at || l.saldo !== 0);
          let dif: number | null = null;
          if (custoEmpresa !== null && custoEmpresa !== 0) {
            for (const l of visiveis) {
              if (l.custo_loja === null) continue;
              const d = (Math.abs(l.custo_loja - custoEmpresa) / custoEmpresa) * 100;
              if (dif === null || d > dif) dif = d;
            }
          }
          prods.push({
            emporio_product_id: p.id,
            name: p.product.name,
            base_unit: p.base_unit,
            lojas: visiveis
              .map((l) => ({ establishment_id: l.loja.id, name: l.loja.name, saldo: l.saldo, custo_medio: l.custo_loja === null ? null : arred(l.custo_loja, 4) })),
            custo_empresa: custoEmpresa === null ? null : arred(custoEmpresa, 4),
            diferenca_max_pct: dif === null ? null : arred(dif, 2),
          });
        }
        return { company_id: e.id, name: e.name, produtos: prods };
      }),
    };
  });
  return ok(view);
}

/** Troca a chave. Só o Dono: ela muda o custo de tudo o que o Empório vender daqui para a frente. */
export async function definirEscopoDoCustoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { cost_scope: string },
): Promise<ActionResult<{ cost_scope: EscopoDoCusto }>> {
  semEfeitoNoPeriodo("vale só para o que acontecer depois: a chave não grava dinheiro nem movimentação, e o custo congelado nas vendas passadas não muda");
  const papel = await papelDoEmporio(db, ator);
  if (papel.papel !== "dono") return fail("FORBIDDEN", "Só o dono pode mudar o custo médio entre loja e empresa.", 403);

  const v = input?.cost_scope;
  if (v !== "loja" && v !== "empresa") {
    return fail("VALIDATION_ERROR", "Escolha o custo por loja ou por empresa.", 422, "cost_scope");
  }

  const novo = await db.$transaction(async (tx) => {
    const atual = await lerEscopoDoCusto(delegates(tx));
    if (atual === v) return v;
    await tx.emporioSettings.upsert({
      where: scoped({}),
      create: scoped({ cost_scope: v }),
      update: { cost_scope: v },
      select: { id: true },
    });
    await registrarNoHistorico(tx, ator, {
      action: "configuracoes.editar",
      target_type: "configuracoes",
      summary: v === "empresa" ? "Ligou o custo médio por empresa" : "Voltou ao custo médio por loja",
      changes: [{ campo: "Custo médio", antes: atual === "empresa" ? "Por empresa" : "Por loja", depois: v === "empresa" ? "Por empresa" : "Por loja" }],
    });
    return v;
  });
  return ok({ cost_scope: novo });
}
