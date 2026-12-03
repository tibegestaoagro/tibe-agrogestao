import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { exigirUma } from "@/lib/emporio/papel";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { CATEGORIA_ACORDO } from "@/lib/emporio/acordo";
import { CATEGORIA_VENDAS } from "@/lib/actions/emporio-vendas";
import { CATEGORIA_RECEBER_AVULSA } from "@/lib/actions/emporio-receber";
import { lojaVisivel, type Ator } from "@/lib/actions/emporio-catalogo";
import { acharContaDoEmporio } from "@/lib/actions/emporio-despesas";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";

/**
 * Meu Empório, Documento Mestre 2b-2 (RF-FIN-031, Q408, C19, C20): a previsão de liquidação.
 *
 * `expected_on` é quando a loja espera receber ou pagar o título, e só move o fluxo projetado: o vencimento não muda.
 * Vale para título aberto (fiado, parcela de acordo, conta a receber avulsa, conta a pagar). O motivo é obrigatório,
 * inclusive ao limpar, e vai só para o Histórico (C20). Validação em TypeScript puro.
 */

const CATEGORIAS_A_RECEBER = [CATEGORIA_VENDAS, CATEGORIA_ACORDO, CATEGORIA_RECEBER_AVULSA];

const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const diaIso = (d: Date) => d.toISOString().slice(0, 10);

export type PreverLiquidacaoInput = { entry_id: string; expected_on: Date | null; reason: string };
export type PrevisaoView = { entry_id: string; expected_on: string | null };

class Recusa extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa da previsão");
  }
}

const NAO_ACHADO = () => fail("NOT_FOUND", "Título não encontrado.", 404, "entry_id");
const NAO_ABERTO = () => fail("NOT_PENDING", "Só um título em aberto aceita previsão de liquidação.", 422, "entry_id");

export async function preverLiquidacaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: PreverLiquidacaoInput,
): Promise<ActionResult<PrevisaoView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "prever a liquidação dos títulos");
  if (neg) return neg;
  semEfeitoNoPeriodo("a previsão (`expected_on`) só move o fluxo projetado: não é paid_at, occurred_at nem due_date, e nenhum dinheiro nem resultado muda");
  const id = typeof input?.entry_id === "string" ? input.entry_id : "";
  if (!id) return NAO_ACHADO();

  const quando = input?.expected_on;
  if (quando !== null && !dataValida(quando)) {
    return fail("VALIDATION_ERROR", "Informe a data prevista ou limpe a previsão.", 422, "expected_on");
  }
  if (quando !== null && diaIso(quando) < diaIso(hojeEmBrasilia())) {
    return fail("VALIDATION_ERROR", "A previsão não pode ser antes de hoje.", 422, "expected_on");
  }
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("VALIDATION_ERROR", "Diga o motivo da previsão.", 422, "reason");

  const titulo = await acharTitulo(db, ator, id);
  if (!titulo) return NAO_ACHADO();
  if (titulo.status !== "pending" || titulo.emporio_direct) return NAO_ABERTO();

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      // Relê dentro da transação: uma baixa ou um cancelamento que entrou agora fecha a previsão.
      const e = await tx.financialEntry.findFirst({ where: { id }, select: { status: true, expected_on: true, emporio_direct: true } });
      if (!e || e.status !== "pending" || e.emporio_direct) throw new Recusa(NAO_ABERTO());
      await tx.financialEntry.update({ where: { id }, data: { expected_on: quando, updated_by_user_id: ator.id } });
      await registrarNoHistorico(tx, ator, {
        action: "titulo.prever",
        establishment_id: titulo.establishment_id,
        target_type: "titulo",
        target_id: id,
        summary: quando
          ? `Previu a liquidação para ${diaIso(quando)}: ${motivo}`
          : `Limpou a previsão de liquidação: ${motivo}`,
        changes: [{ campo: "Previsão de liquidação", antes: e.expected_on ? diaIso(e.expected_on) : null, depois: quando ? diaIso(quando) : null }],
      });
    });
  } catch (err) {
    if (err instanceof Recusa) return err.recusa;
    throw err;
  }
  return ok({ entry_id: id, expected_on: quando ? diaIso(quando) : null });
}

/** O título do Empório (a receber de venda, acordo ou avulsa; a pagar das origens do Empório) ao alcance do ator. */
async function acharTitulo(db: TenantPrismaClient, ator: Ator, id: string) {
  const receber = await db.financialEntry.findFirst({
    where: { id, related_module: "emporio", entry_type: "income", category: { in: CATEGORIAS_A_RECEBER } },
    select: { id: true, status: true, emporio_direct: true, establishment_id: true },
  });
  if (receber) {
    if (receber.establishment_id && !(await lojaVisivel(db, ator, receber.establishment_id))) return null;
    return receber;
  }
  const pagar = await acharContaDoEmporio(db, ator, id);
  return pagar ? { id: pagar.id, status: pagar.status, emporio_direct: pagar.emporio_direct, establishment_id: pagar.establishment_id } : null;
}
