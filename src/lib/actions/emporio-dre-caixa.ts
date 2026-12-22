import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, type ActionResult } from "@/lib/actions/types";
import { primeiroDia, textoDoMes, ultimoDia, type MesCivil } from "@/lib/emporio/mes";
import { CATEGORIA_VENDAS } from "@/lib/actions/emporio-vendas";
import { CATEGORIA_ACORDO } from "@/lib/emporio/acordo";
import { MAXIMO_DE_LUGARES_DO_EXTRATO, lerExtratoConsolidadoAction, type ExtratoConsolidadoLinhaView, type LugarDoExtrato } from "@/lib/actions/emporio-financeiro";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import type { Classificador } from "@/lib/actions/emporio-dre";
import { linhaDeCaixaDaOrigem, type FatoDeCaixa, type LancamentoDaDre, type LinhaDeCaixa, type TituloDeCaixa } from "@/lib/emporio/dre";

/**
 * Meu Empório, Entrega 7a (C124): os fatos da DRE de caixa. O dinheiro vem das linhas do extrato consolidado da 4a
 * (`lerExtratoConsolidadoAction`) das contas e gavetas da empresa, mês a mês: valor, dia, sentido e origem são os do
 * extrato. O que o extrato não carrega (a loja de um PIX, o título que a baixa pagou, a transferência entre empresas)
 * se busca pelo id da linha, só para classificar. Nada é gravado aqui.
 *
 * Fica de fora a transferência entre lugares da própria empresa, a sangria, o malote, o reforço, a entrega à gerência
 * e o saldo inicial (`linhaDeCaixaDaOrigem` devolve `fora`). A gerência não é lugar lido: o que sai dela para a conta
 * é transferência, e transferência interna não entra.
 *
 * Lojas arquivadas e contas arquivadas entram, porque o dinheiro que passou por elas aconteceu. Conta sem empresa não
 * tem a quem pertencer e fica de fora.
 */

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const LOTE_DE_IDS = 500;

const SELECAO_TITULO = {
  id: true,
  entry_type: true,
  category: true,
  due_date: true,
  establishment_id: true,
  emporio_manual_description: true,
  emporio_cost_center_id: true,
  emporio_override_behavior: true,
  emporio_override_nature: true,
  emporio_override_cash: true,
  fixed_occurrence: { select: { template: { select: { name: true } } } },
} as const;

type Titulo = {
  id: string;
  entry_type: "income" | "expense";
  category: string | null;
  due_date: Date | null;
  establishment_id: string | null;
  emporio_manual_description: string | null;
  emporio_cost_center_id: string | null;
  emporio_override_behavior: LancamentoDaDre["behavior"];
  emporio_override_nature: LancamentoDaDre["nature"];
  emporio_override_cash: boolean | null;
  fixed_occurrence: { template: { name: string } } | null;
};

type MovimentoLido = {
  id: string;
  establishment_id: string | null;
  manager_establishment_id: string | null;
  cash_transfer_id: string | null;
  sale: { establishment_id: string } | null;
  reverses_movement: { origin: string } | null;
  financial_payment: { entry: Titulo | null } | null;
};

export type EscopoDeCaixa = {
  scope: "consolidada" | "empresa" | "loja";
  /** Só no escopo loja: a loja lida. */
  lojaId: string | null;
  empresas: string[];
  meses: MesCivil[];
  classificador: Classificador;
};

/** A DRE de caixa (C124) como fatos: um por linha do extrato que entra no resultado, mais a transferência entre empresas. */
export async function lerFatosDeCaixa(db: TenantPrismaClient, ator: Ator, esc: EscopoDeCaixa): Promise<ActionResult<FatoDeCaixa[]>> {
  const contas = await db.bankAccount.findMany({ where: { company_id: { in: esc.empresas } }, select: { id: true, company_id: true } });
  const gavetas =
    esc.scope === "loja" && esc.lojaId
      ? await db.establishment.findMany({ where: { id: esc.lojaId }, select: { id: true, company_id: true } })
      : await db.establishment.findMany({ where: { company_id: { in: esc.empresas } }, select: { id: true, company_id: true } });

  const lugares: LugarDoExtrato[] = [
    ...contas.map((c) => ({ kind: "conta" as const, id: c.id })),
    ...gavetas.map((g) => ({ kind: "gaveta" as const, id: g.id })),
  ];
  const empresaDoLugar = new Map<string, string>();
  for (const c of contas) if (c.company_id) empresaDoLugar.set(`conta:${c.id}`, c.company_id);
  for (const g of gavetas) empresaDoLugar.set(`gaveta:${g.id}`, g.company_id);

  const linhas: ExtratoConsolidadoLinhaView[] = [];
  for (const mes of esc.meses) {
    for (let i = 0; i < lugares.length; i += MAXIMO_DE_LUGARES_DO_EXTRATO) {
      const r = await lerExtratoConsolidadoAction(db, ator, {
        lugares: lugares.slice(i, i + MAXIMO_DE_LUGARES_DO_EXTRATO),
        de: primeiroDia(mes),
        ate: ultimoDia(mes),
      });
      if (!r.ok) return r;
      linhas.push(...r.data.lines);
    }
  }
  if (linhas.length === 0) return ok([]);

  // O que o extrato não carrega, pelo id do movimento.
  const idsDeMovimento = linhas.filter((l) => l.kind === "movimento").map((l) => l.id);
  const movimentos = new Map<string, MovimentoLido>();
  for (let i = 0; i < idsDeMovimento.length; i += LOTE_DE_IDS) {
    const lote = await db.cashMovement.findMany({
      where: { id: { in: idsDeMovimento.slice(i, i + LOTE_DE_IDS) } },
      select: {
        id: true,
        establishment_id: true,
        manager_establishment_id: true,
        cash_transfer_id: true,
        sale: { select: { establishment_id: true } },
        reverses_movement: { select: { origin: true } },
        financial_payment: { select: { entry: { select: SELECAO_TITULO } } },
      },
    });
    for (const m of lote) movimentos.set(m.id, m as MovimentoLido);
  }
  const idsDeTransferencia = [...new Set([...movimentos.values()].flatMap((m) => (m.cash_transfer_id ? [m.cash_transfer_id] : [])))];
  // Entre empresas é a transferência de conta para conta de empresas diferentes (a mesma regra de `transferenciaEhEntreEmpresas`,
  // em lote). Sem obrigação de devolver ela não gera título nenhum, então a presença de título não serve de critério.
  const entreEmpresas = new Set<string>();
  const transferencias: { id: string; from_bank_account_id: string | null; to_bank_account_id: string | null }[] = [];
  for (let i = 0; i < idsDeTransferencia.length; i += LOTE_DE_IDS) {
    transferencias.push(
      ...(await db.cashTransfer.findMany({
        where: { id: { in: idsDeTransferencia.slice(i, i + LOTE_DE_IDS) }, from_bank_account_id: { not: null }, to_bank_account_id: { not: null } },
        select: { id: true, from_bank_account_id: true, to_bank_account_id: true },
      })),
    );
  }
  if (transferencias.length > 0) {
    const ids = [...new Set(transferencias.flatMap((t) => [t.from_bank_account_id, t.to_bank_account_id]).filter((x): x is string => !!x))];
    const empresaDaConta = new Map(
      (await db.bankAccount.findMany({ where: { id: { in: ids } }, select: { id: true, company_id: true } })).map((c) => [c.id, c.company_id]),
    );
    for (const t of transferencias) {
      const de = empresaDaConta.get(t.from_bank_account_id as string) ?? null;
      const para = empresaDaConta.get(t.to_bank_account_id as string) ?? null;
      if (de !== null && para !== null && de !== para) entreEmpresas.add(t.id);
    }
  }

  const { centros, doSubcentro } = esc.classificador;
  const fatos: FatoDeCaixa[] = [];
  for (const linha of linhas) {
    const empresa = empresaDoLugar.get(`${linha.place.kind}:${linha.place.id}`);
    if (!empresa) continue;
    const mov = linha.kind === "movimento" ? (movimentos.get(linha.id) ?? null) : null;
    const dia = linha.occurred_on;
    const cent = (linha.direction === "entrada" ? 1 : -1) * centavos(linha.amount);
    const loja = linha.kind === "cartao" ? linha.establishment_id : (mov?.establishment_id ?? mov?.manager_establishment_id ?? mov?.sale?.establishment_id ?? mov?.financial_payment?.entry?.establishment_id ?? linha.establishment_id ?? null);
    if (esc.scope === "loja" && loja !== esc.lojaId) continue;

    let alvo: LinhaDeCaixa | "fora";
    let naoMapeada = false;
    const entry = mov?.financial_payment?.entry ?? null;
    let titulo: TituloDeCaixa | null = null;
    let centroId: string | null = null;
    if (linha.origin === "transferencia") {
      // Entre empresas aparece à parte; a transferência entre lugares da própria empresa não entra.
      alvo = mov?.cash_transfer_id && entreEmpresas.has(mov.cash_transfer_id) ? "entre_empresas" : "fora";
    } else {
      if (entry) {
        const centro = entry.emporio_cost_center_id ? centros.get(entry.emporio_cost_center_id) : undefined;
        const sistema = centro?.system_key ?? null;
        const data = entry.due_date ? entry.due_date.toISOString().slice(0, 10) : dia;
        const base = entry.emporio_cost_center_id ? doSubcentro(entry.emporio_cost_center_id, data) : { behavior: null, nature: null, cash: null };
        centroId = centro?.id ?? null;
        titulo = {
          aPrazo: sistema === "vendas" || sistema === "acordo" || entry.category === CATEGORIA_VENDAS || entry.category === CATEGORIA_ACORDO,
          tarifa: sistema === "tarifas_bancarias",
          mercadorias: sistema === "mercadorias" || sistema === "estoque_maquinas_usadas",
          lancamento: {
            id: entry.id,
            data,
            descricao: entry.fixed_occurrence?.template.name ?? entry.emporio_manual_description ?? entry.category ?? "Lançamento",
            tipo: entry.entry_type,
            cent: Math.abs(cent),
            centro_id: centro?.id ?? null,
            centro: centro?.name ?? "",
            centro_pai: centro?.parent_id ? (centros.get(centro.parent_id)?.name ?? null) : null,
            sistema,
            behavior: entry.emporio_override_behavior ?? base.behavior,
            nature: entry.emporio_override_nature ?? base.nature,
            cash: entry.emporio_override_cash ?? base.cash,
          },
        };
      }
      // O estorno de baixa e o cancelamento caem na linha do movimento que desfazem, com o sinal trocado pelo sentido.
      const origemDaLinha = mov?.reverses_movement && (linha.origin === "estorno_baixa" || linha.origin === "cancelamento_venda") ? mov.reverses_movement.origin : linha.origin;
      const r = linhaDeCaixaDaOrigem(origemDaLinha, linha.direction, titulo);
      alvo = r.linha;
      naoMapeada = r.naoMapeada;
    }
    if (alvo === "fora") continue;
    // O título só vale como origem quando o movimento nasceu de uma baixa dele (venda e cartão apontam para a venda).
    const doTitulo = titulo !== null && alvo !== "entradas_vendas" && alvo !== "entre_empresas" && linha.origin !== "conferencia";
    fatos.push({
      id: linha.id,
      kind: linha.kind,
      data: dia,
      mes: textoDoMes({ ano: Number(dia.slice(0, 4)), mes: Number(dia.slice(5, 7)) }),
      company_id: empresa,
      establishment_id: loja,
      origem: linha.origin,
      linha: alvo,
      cent,
      centro_id: doTitulo ? centroId : null,
      centro: doTitulo ? (titulo?.lancamento.centro ?? "") : "",
      centro_pai: doTitulo ? (titulo?.lancamento.centro_pai ?? null) : null,
      descricao: linha.description,
      sale_id: linha.sale_id,
      entry_id: doTitulo ? (titulo?.lancamento.id ?? null) : null,
      nao_mapeada: naoMapeada,
    });
  }
  return ok(fatos);
}
