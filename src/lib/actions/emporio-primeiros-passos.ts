import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, type ActionResult } from "@/lib/actions/types";
import { exigir, papelDoEmporio, pode } from "@/lib/emporio/papel";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { lojasSemGestor } from "@/lib/actions/emporio-equipe";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import { SO_USO_E_CONSUMO } from "@/lib/emporio/tipo-do-produto";
import { enderecoDoCaixa } from "@/lib/emporio/dinheiro-telas";
import { contarFormasLigadasDaLoja } from "@/lib/actions/emporio-formas-pagamento";

/**
 * Meu Empório, F5: "Primeiros passos" por loja (Módulo 39, Q116).
 *
 * Só leitura do que as fases anteriores gravam. Os essenciais são os passos
 * sem os quais o Resultado da loja é estimado; os recomendados melhoram o dia
 * a dia. Cada passo aponta para a tela onde o formulário normal vive.
 */

export type PassoKey =
  | "preco"
  | "estoque_inicial"
  | "saldo_caixa"
  | "taxa_cartao"
  | "despesa_fixa"
  | "minimo_maximo"
  | "conta_pix";

export type PassoView = {
  key: PassoKey;
  essential: boolean;
  done: boolean;
  detail?: string;
  href: string;
};

export type PrimeirosPassosLojaView = {
  establishment_id: string;
  name: string;
  steps: PassoView[];
  /** Q132: aviso de loja sem Gestor ativo; recomendado, nunca essencial. Nulo quando não se aplica. */
  sem_gestor: { essential: false; message: string; href: string } | null;
};

export type PrimeirosPassosView = {
  /** Verdadeiro quando todos os essenciais de todas as lojas estão feitos. */
  complete: boolean;
  establishments: PrimeirosPassosLojaView[];
};

const ROTULO_CARTAO: Record<string, string> = {
  debito: "débito",
  credito_vista: "crédito à vista",
  credito_parcelado: "crédito parcelado",
};

export async function primeirosPassosAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { agora?: Date } = {},
): Promise<ActionResult<PrimeirosPassosView>> {
  const neg = await exigir(db, ator, "gestor_da_loja", "ver os primeiros passos da loja");
  if (neg) return neg;
  const agora = opts.agora ?? new Date();
  const hoje = hojeEmBrasilia(agora);
  const visiveis = await lojasDoAtor(db, ator);
  const lojas = await db.establishment.findMany({
    where: { archived_at: null, ...(visiveis ? { id: { in: [...visiveis] } } : {}) },
    select: { id: true, name: true, pix_bank_account_id: true },
    orderBy: { name: "asc" },
  });

  const podeDefinirGestor = pode(await papelDoEmporio(db, ator), "conta");
  const semGestor = podeDefinirGestor ? await lojasSemGestor(db, lojas.map((l) => l.id)) : new Set<string>();

  const establishments: PrimeirosPassosLojaView[] = [];
  for (const loja of lojas) {
    const [precos, implantacoes, saldo, cartaoVendido, regras, fixas, limites] = await Promise.all([
      db.presentationPrice.count({
        where: { establishment_id: loja.id, price: { not: null }, presentation: { emporio_product: NAO_E_MAQUINA } },
      }),
      db.stockMovement.findMany({
        where: {
          establishment_id: loja.id,
          movement_type: "implantacao",
          canceled_at: null,
          // Fora do passo: a máquina "que já era nossa" e o material de uso e consumo, que não tem custo (Q720).
          NOT: [
            { product: { emporio: { is: { used_machine: { isNot: null } } } } },
            { product: { emporio: { is: SO_USO_E_CONSUMO } } },
          ],
        },
        select: { product_id: true, unit_cost: true },
      }),
      db.cashMovement.count({ where: { establishment_id: loja.id, origin: "implantacao" } }),
      db.emporioSalePayment.findMany({
        where: {
          kind: { in: ["debito", "credito_vista", "credito_parcelado"] },
          sale: { establishment_id: loja.id, status: "concluida" },
        },
        select: { kind: true },
        distinct: ["kind"],
      }),
      db.cardFeeRate.findMany({
        where: {
          establishment_id: loja.id,
          valid_from: { lte: hoje },
          OR: [{ valid_to: null }, { valid_to: { gte: hoje } }],
        },
        select: { kind: true },
      }),
      db.fixedExpenseSplit.count({
        where: {
          establishment_id: loja.id,
          template: { OR: [{ ended_at: null }, { ended_at: { gt: agora } }] },
        },
      }),
      db.stockLimit.count({
        where: { establishment_id: loja.id, min_qty: { not: null }, max_qty: { not: null } },
      }),
    ]);

    const semCusto = new Set(implantacoes.filter((m) => m.unit_cost === null).map((m) => m.product_id));
    const comRegra = new Set(regras.map((r) => r.kind as string));
    const faltam = cartaoVendido.map((p) => p.kind as string).filter((k) => !comRegra.has(k));
    // Onda 5a (C190): uma forma de pagamento ligada que vale na loja também faz o passo. A tabela antiga
    // continua valendo para quem ainda não migrou (a conversão da Tarefa 4 a leva para as formas).
    const formasLigadas = cartaoVendido.length > 0 ? await contarFormasLigadasDaLoja(db, loja.id) : 0;
    const cartaoPronto = formasLigadas > 0 || faltam.length === 0;

    const steps: PassoView[] = [
      { key: "preco", essential: true, done: precos > 0, href: "/emporio/produtos" },
      {
        key: "estoque_inicial",
        essential: true,
        done: implantacoes.length > 0 && semCusto.size === 0,
        ...(semCusto.size > 0
          ? { detail: `${semCusto.size} ${semCusto.size === 1 ? "produto sem custo" : "produtos sem custo"}` }
          : {}),
        href: "/emporio/produtos",
      },
      { key: "saldo_caixa", essential: true, done: saldo > 0, href: enderecoDoCaixa("gavetas", {}, loja.id) },
    ];
    if (cartaoVendido.length > 0) {
      steps.push({
        key: "taxa_cartao",
        essential: true,
        done: cartaoPronto,
        ...(!cartaoPronto
          ? {
              detail: `Ligue uma forma de pagamento em Formas de pagamento, em Configurações. Falta a taxa de ${faltam.map((k) => ROTULO_CARTAO[k] ?? k).join(", ")}`,
            }
          : {}),
        href: "/emporio/configuracoes#formas-de-pagamento",
      });
    }
    steps.push(
      { key: "despesa_fixa", essential: true, done: fixas > 0, href: "/emporio/financeiro/pagar?aba=fixas" },
      { key: "minimo_maximo", essential: false, done: limites > 0, href: "/emporio/produtos" },
      { key: "conta_pix", essential: false, done: loja.pix_bank_account_id !== null, href: enderecoDoCaixa("gavetas", {}, loja.id) },
    );
    // Q132: só quem pode definir o Gestor vê o aviso, e ele nunca conta como essencial
    // (nem entra em `steps`: `PassoKey` é fechado e a tela mapeia cada chave a um rótulo).
    establishments.push({
      establishment_id: loja.id,
      name: loja.name,
      steps,
      sem_gestor:
        podeDefinirGestor && semGestor.has(loja.id)
          ? { essential: false, message: `Defina um Gestor para a ${loja.name}`, href: "/emporio/equipe" }
          : null,
    });
  }

  const complete = establishments.every((l) => l.steps.every((s) => !s.essential || s.done));
  return ok({ complete, establishments });
}
