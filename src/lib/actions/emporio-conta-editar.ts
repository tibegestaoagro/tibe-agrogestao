import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { lancaSemPagar, papelDoEmporio, pode, recusaDe, type AcaoEmporio, type PapelContexto } from "@/lib/emporio/papel";
import { registrarNoHistorico, type MudancaDoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { reclassificarNaTx } from "@/lib/actions/emporio-centros-de-custo";
import {
  RecusaDespesa,
  acharContaDoEmporio,
  adiarVencimentoNaTx,
  contasComOrigemPropria,
  corrigirValorNaTx,
  ehAContaDoFiscal,
  gravarDestinatarioNaTx,
  lerDescricao,
  lerDestinatarioDaConta,
  recusaDoValor,
  recusaDoVencimento,
  viewsDasContas,
  type ContaAPagarView,
  type ContaDoEmporio,
} from "@/lib/actions/emporio-despesas";

/** Meu Empório, Q597 a Q600: editar a conta avulsa pura. Campo ausente não muda; a validação não depende do Zod da rota. */

export type EditarContaAvulsaInput = {
  description?: string;
  supplier_id?: string | null;
  other_name?: string | null;
  cost_center_id?: string;
  due_date?: Date;
  amount?: number;
};

type Campo = keyof EditarContaAvulsaInput;

const NAO_ACHADA = () => fail("NOT_FOUND", "Conta não encontrada.", 404, "entry_id");
const NAO_EDITAVEL = () =>
  fail("NOT_EDITABLE", "Esta conta se corrige na origem: a nota, a compra, a máquina ou a despesa fixa.", 422, "entry_id");

/** Q599: o que cada campo exige; basta uma das ações. */
const QUEM_MUDA: Record<Campo, { acoes: [AcaoEmporio, ...AcaoEmporio[]]; oQue: string }> = {
  description: { acoes: ["gestor_da_loja", "dinheiro"], oQue: "mexer nas despesas da loja" },
  amount: { acoes: ["gestor_da_loja", "dinheiro"], oQue: "mexer nas despesas da loja" },
  due_date: { acoes: ["dinheiro"], oQue: "mudar o vencimento de uma conta" },
  cost_center_id: { acoes: ["dinheiro"], oQue: "mudar o centro de custo de um lançamento" },
  supplier_id: { acoes: ["dinheiro"], oQue: "mudar o destinatário de uma conta" },
  other_name: { acoes: ["dinheiro"], oQue: "mudar o destinatário de uma conta" },
};

function recusaDoCampo(papel: PapelContexto, campo: Campo, lojaId: string | undefined) {
  const { acoes, oQue } = QUEM_MUDA[campo];
  if (acoes.some((a) => pode(papel, a, lojaId))) return null;
  return recusaNoCampo(acoes[0], oQue, campo);
}

function recusaNoCampo(acao: AcaoEmporio, oQue: string, campo: Campo) {
  const r = recusaDe(acao, oQue);
  return r.ok ? r : fail(r.code, r.message, r.status, campo);
}

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** O campo que leva a recusa do pedido inteiro. O `supplier_id` vazio que acompanha um nome de Outros não conta. */
function primeiroCampoPedido(pedido: EditarContaAvulsaInput): Campo {
  const soOutros = !texto(pedido.supplier_id) && !!texto(pedido.other_name);
  return (Object.keys(QUEM_MUDA) as Campo[]).find((c) => pedido[c] !== undefined && !(soOutros && c === "supplier_id")) ?? "description";
}

type Mudancas = {
  description?: unknown;
  /** O par inteiro: trocar um lado limpa o outro. */
  destinatario?: { supplier_id: string | null; other_name: string | null; campo: "supplier_id" | "other_name" };
  cost_center_id?: unknown;
  due_date?: unknown;
  amount?: unknown;
};

/** Só o que difere do gravado. Valor inválido conta como mudança, para a regra do campo recusar. */
function mudancasPedidas(conta: ContaDoEmporio, input: EditarContaAvulsaInput): Mudancas {
  const m: Mudancas = {};
  const { description, supplier_id, other_name, cost_center_id, due_date, amount } = input;
  if (description !== undefined && texto(description) !== (conta.emporio_manual_description ?? "")) {
    m.description = description;
  }
  if (supplier_id !== undefined || other_name !== undefined) {
    const sup = texto(supplier_id) || null;
    const outro = texto(other_name) || null;
    // Lado ausente não conta: só o que veio e difere do gravado.
    if ((supplier_id !== undefined && sup !== conta.emporio_supplier_id) || (other_name !== undefined && outro !== conta.emporio_other_name)) {
      m.destinatario = {
        supplier_id: sup,
        other_name: outro,
        campo: !sup && outro ? "other_name" : "supplier_id",
      };
    }
  }
  if (cost_center_id !== undefined && cost_center_id !== conta.emporio_cost_center_id) m.cost_center_id = cost_center_id;
  if (due_date !== undefined) {
    const igual = !recusaDoVencimento(due_date) && conta.due_date?.toISOString().slice(0, 10) === due_date.toISOString().slice(0, 10);
    if (!igual) m.due_date = due_date;
  }
  if (amount !== undefined) {
    const igual = !recusaDoValor(amount) && Math.round(amount * 100) === Math.round((decToNum(conta.amount) ?? 0) * 100);
    if (!igual) m.amount = amount;
  }
  return m;
}

const camposDe = (m: Mudancas): Campo[] =>
  (Object.keys(m) as (keyof Mudancas)[]).map((k) => (k === "destinatario" ? m.destinatario!.campo : k));

export async function editarContaAvulsaAction(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: string,
  input: EditarContaAvulsaInput,
): Promise<ActionResult<ContaAPagarView>> {
  const pedido = input ?? {};
  const papel = await papelDoEmporio(db, ator);
  // Quem não muda campo nenhum é recusado antes de saber se a conta existe.
  const soOQueLancou = lancaSemPagar(papel);
  if (!soOQueLancou && !pode(papel, "gestor_da_loja") && !pode(papel, "dinheiro")) {
    return recusaNoCampo("gestor_da_loja", QUEM_MUDA.description.oQue, primeiroCampoPedido(pedido));
  }
  const conta = await acharContaDoEmporio(db, ator, entryId);
  if (!conta) return NAO_ACHADA();
  if (!conta.emporio_manual || conta.emporio_direct) return NAO_EDITAVEL();
  semEfeitoNoPeriodo(
    "descrição e destinatário não mudam valor, data nem classificação; valor, vencimento e subcentro passam pela guarda em corrigirValorNaTx, adiarVencimentoNaTx e reclassificarNaTx",
  );

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const t = tx as unknown as Prisma.TransactionClient;
      if ((await contasComOrigemPropria(t, [conta.id])).size > 0) throw new RecusaDespesa(NAO_EDITAVEL());
      // Relê na transação: o "antes" e a comparação valem sobre o que está gravado agora.
      const atual = await acharContaDoEmporio(t as unknown as TenantPrismaClient, ator, entryId);
      if (!atual) throw new RecusaDespesa(NAO_ACHADA());
      // Q609, Q627: quem lança sem pagar muda os campos da própria conta, e nenhum das outras.
      if (soOQueLancou && !(await ehAContaDoFiscal(t, ator, atual))) {
        const campo = (Object.keys(QUEM_MUDA) as Campo[]).find((c) => pedido[c] !== undefined) ?? "description";
        throw new RecusaDespesa(fail("FORBIDDEN", "Você só edita a conta que lançou e que ainda não tem pagamento.", 403, campo));
      }
      if (atual.status === "cancelled") {
        throw new RecusaDespesa(fail("ENTRY_CANCELED", "Essa conta foi cancelada.", 409, primeiroCampoPedido(pedido)));
      }
      const m = mudancasPedidas(atual, pedido);
      const campos = camposDe(m);
      if (campos.length === 0) return;
      for (const campo of campos) {
        const neg = soOQueLancou ? null : recusaDoCampo(papel, campo, atual.establishment_id ?? undefined);
        if (neg) throw new RecusaDespesa(neg);
      }

      const changes: MudancaDoHistorico[] = [];
      let nome = atual.emporio_manual_description ?? "Conta avulsa";
      if (m.description !== undefined) {
        const lida = lerDescricao(m.description);
        if (!lida.ok) throw new RecusaDespesa(lida);
        await t.financialEntry.update({ where: { id: atual.id }, data: { emporio_manual_description: lida.data, updated_by_user_id: ator.id } });
        changes.push({ campo: "Descrição", antes: atual.emporio_manual_description, depois: lida.data });
        nome = lida.data;
      }
      if (m.destinatario) {
        const lido = await lerDestinatarioDaConta(t as unknown as TenantPrismaClient, m.destinatario);
        if (!lido.ok) throw new RecusaDespesa(lido);
        changes.push(...(await gravarDestinatarioNaTx(t, ator, atual, lido.data)));
      }
      if (m.amount !== undefined) {
        const recusa = recusaDoValor(m.amount);
        if (recusa) throw new RecusaDespesa(recusa);
        changes.push(...(await corrigirValorNaTx(t, ator, atual, Math.round((m.amount as number) * 100) / 100)));
      }
      if (m.due_date !== undefined) {
        const recusa = recusaDoVencimento(m.due_date);
        if (recusa) throw new RecusaDespesa(recusa);
        changes.push(...(await adiarVencimentoNaTx(t, ator, atual, m.due_date as Date)));
      }
      if (m.cost_center_id !== undefined) {
        const centro = texto(m.cost_center_id);
        if (!centro) throw new RecusaDespesa(fail("VALIDATION_ERROR", "Escolha o centro de custo.", 422, "cost_center_id"));
        // Depois do vencimento, de propósito: a guarda do subcentro lê a data já gravada.
        const r = await reclassificarNaTx(t, ator, atual.id, centro);
        if (!r.ok) throw new RecusaDespesa(r);
        changes.push(...r.data.changes);
      }

      await registrarNoHistorico(t, ator, {
        action: "conta.editada",
        establishment_id: atual.establishment_id,
        target_type: "despesa",
        target_id: atual.id,
        summary: `Editou a conta avulsa ${nome}`,
        changes,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const atualizada = await acharContaDoEmporio(db, ator, entryId);
  return atualizada ? ok((await viewsDasContas(db, [atualizada]))[0]) : NAO_ACHADA();
}
