import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { acharCompleta, cancelarEntradasDeMaterialNaTx, documentoDaNota, ehUnico, recusaDeDesfazerDoFiscal, trechoDasEntradas, viewDe, type NotaView } from "@/lib/actions/emporio-notas";
import { AbortarCompra, algumaContaPaga, cancelarCompraNaTx } from "@/lib/actions/emporio-compras";
import { estornarBaixasDoLancamentoNaTx } from "@/lib/actions/emporio-estornos";
import { baixasDoLancamento, previaDasVoltas, recusaDoDesfazer, type PreviaDoDesfazer } from "@/lib/emporio/desfazer-pagamento";
import { acharContaDoEmporio, cancelarContaNaTx, RecusaDespesa } from "@/lib/actions/emporio-despesas";
import { exigir, lancaSemPagar, papelDoEmporio } from "@/lib/emporio/papel";
import { guardaDoPeriodo } from "@/lib/emporio/fechamento";
import { temBaixaViva } from "@/lib/emporio/baixas";
import { encontroVivoDosTitulos, recusaTemEncontro } from "@/lib/emporio/encontro-trava";
import { contaEmAprovacao, EM_APROVACAO } from "@/lib/emporio/pedido-pagamento";
import { lerMaquinas, maquinaDaConta } from "@/lib/emporio/maquina";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { isSerializableConflict, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { formatarChave } from "@/lib/emporio/nfe/chave";
import { decToNum } from "@/lib/serialize";
import { reaisBr } from "@/lib/numero-br";

/**
 * Meu Empório, Q548: "Corrigir lançamento". Desfaz numa transação só o que o Lançar gerou (a compra com as contas
 * e o estoque dela, as contas da despesa e, desde a Q555, o pagamento feito no ato) e devolve a nota para pendente. Os passos são os mesmos das ações à mão
 * (`cancelarCompraNaTx` e `cancelarContaNaTx`), com as mesmas permissões e conferências. O vínculo do fornecedor
 * fica: é ele que traz as escolhas de volta.
 */

const NAO_LANCADA = () => fail("NFE_SITUACAO", "Só uma nota lançada pode ser corrigida.", 422);
const CONFLITO = () => fail("NFE_CONFLITO", "Outra operação estava em andamento nesta nota. Tente de novo.", 409);

class RecusaDoDesfazer extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("desfazer recusado");
  }
}
const recusar = (r: ActionResult<never>): never => {
  throw new RecusaDoDesfazer(r);
};

const CONTA_DA_NOTA = {
  id: true,
  amount: true,
  due_date: true,
  status: true,
  emporio_manual_description: true,
  emporio_company_id: true,
  establishment: { select: { company_id: true } },
} as const;

/** O que a nota gerou e como está agora. Serve de fora (permissões) e de dentro da transação (conferências). */
function lerGerado(db: TenantTransactionClient, id: string) {
  return db.emporioReceivedInvoice.findFirst({
    where: { id },
    select: {
      status: true,
      launched_by_id: true,
      purchase: { select: { id: true, establishment_id: true, canceled_at: true } },
      entries: { select: { financial_entry: { select: CONTA_DA_NOTA } } },
    },
  });
}

type ContaGerada = NonNullable<Awaited<ReturnType<typeof lerGerado>>>["entries"][number]["financial_entry"];

/** `"NF 12, parcela 1 de 3" de R$ 77,50, com vencimento em 10/01/2027`: a pessoa precisa saber QUAL conta impede. */
function nomeDaConta(c: ContaGerada): string {
  const vence = c.due_date ? `, com vencimento em ${c.due_date.toISOString().slice(0, 10).split("-").reverse().join("/")}` : "";
  return `"${c.emporio_manual_description ?? "Compra de mercadorias"}" de ${reaisBr(decToNum(c.amount) ?? 0)}${vence}`;
}

/**
 * Os impedimentos, dizendo qual conta e o que fazer. Roda depois do estorno do que foi pago no ato: o pagamento que
 * ainda está vivo aqui foi feito depois, pelo A pagar.
 */
async function conferirImpedimentos(tx: TenantTransactionClient, contas: ContaGerada[], compraId: string | null): Promise<void> {
  for (const c of contas) {
    const noEncontro = await encontroVivoDosTitulos(tx, [c.id]);
    if (noEncontro) {
      const r = recusaTemEncontro(noEncontro.number, "entry_id");
      if (!r.ok) recusar(fail(r.code, `A conta ${nomeDaConta(c)} está em um encontro de contas. ${r.message}`, r.status));
    }
    if (await contaEmAprovacao(tx, [c.id])) {
      recusar(fail("CONTA_EM_APROVACAO", `A conta ${nomeDaConta(c)} impede a correção. ${EM_APROVACAO} Aprove ou recuse o pedido antes.`, 409));
    }
    if (c.status === "paid" || (await temBaixaViva(tx, c.id))) {
      recusar(fail("ENTRY_HAS_PAYMENTS", `A conta ${nomeDaConta(c)} já tem pagamento. Estorne o pagamento antes de corrigir o lançamento.`, 409));
    }
    const maquina = await maquinaDaConta(tx, c.id);
    if (maquina?.vendida) {
      recusar(fail("ENTRY_IN_SOLD_MACHINE", `A conta ${nomeDaConta(c)} faz parte do custo da máquina ${maquina.code}, já vendida: não dá para corrigir o lançamento.`, 409));
    }
    if (maquina) {
      recusar(fail("ENTRY_IN_MACHINE", `A conta ${nomeDaConta(c)} está ligada à máquina usada ${maquina.code}. Desfaça esse custo na ficha da máquina antes.`, 409));
    }
  }

  if (compraId) {
    const itens = await tx.emporioPurchaseItem.findMany({ where: { purchase_id: compraId }, select: { emporio_product_id: true } });
    const vendida = [...(await lerMaquinas(tx, itens.map((i) => i.emporio_product_id))).values()].find((m) => m.venda_id);
    if (vendida) recusar(fail("MACHINE_SOLD", `A máquina ${vendida.code}, que entrou por esta nota, já foi vendida: não dá para corrigir o lançamento.`, 409));
  }

  // Cancelar tira cada conta do resultado do mês do vencimento (a mesma conferência do arquivar à mão).
  for (const c of contas) {
    const companyId = c.establishment?.company_id ?? c.emporio_company_id;
    if (!companyId || !c.due_date) continue;
    const r = await guardaDoPeriodo(tx, [{ companyId, data: c.due_date, tipo: "economico", field: "entry_id" }]);
    if (!r.ok) recusar(fail(r.code, `A conta ${nomeDaConta(c)} é de um mês fechado. ${r.message}`, r.status));
  }
}

/** As contas vivas que a nota gerou. */
const contasVivas = (g: NonNullable<Awaited<ReturnType<typeof lerGerado>>>) =>
  g.entries.map((e) => e.financial_entry).filter((c) => c.status !== "cancelled");

/** Q612, Q627: quem lança sem pagar só desfaz o que lançou, sem pagamento vivo na nota e na compra. Nulo = pode. */
async function recusaDoFiscalNaCorrecao(tx: TenantTransactionClient, ator: Ator, g: NonNullable<Awaited<ReturnType<typeof lerGerado>>>) {
  const daCompra = g.purchase
    ? await tx.financialEntry.findMany({ where: { related_module: "emporio", related_id: g.purchase.id }, select: { id: true } })
    : [];
  const ids = [...contasVivas(g), ...daCompra].map((c) => c.id);
  if (g.launched_by_id === ator.id && !(await algumaContaPaga(tx, ids))) return null;
  return recusaDeDesfazerDoFiscal();
}

/** Q557: o dinheiro que volta se o lançamento for corrigido agora. */
export async function lerPreviaDaCorrecaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<PreviaDoDesfazer & { material_entries: number }>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  const leitor = db as unknown as TenantTransactionClient;
  const gerado = await lerGerado(leitor, id);
  if (!gerado) return fail("NOT_FOUND", "Nota não encontrada.", 404);
  if (gerado.status !== "lancada") return NAO_LANCADA();
  if (lancaSemPagar(await papelDoEmporio(db, ator))) {
    const alheia = await recusaDoFiscalNaCorrecao(leitor, ator, gerado);
    if (alheia) return alheia;
  }
  const entradas = await db.stockMovement.count({ where: { received_invoice_item: { invoice_id: id }, canceled_at: null } });
  const voltas = previaDasVoltas(await baixasDoLancamento(leitor, contasVivas(gerado).map((c) => c.id)));
  return ok({ ...voltas, material_entries: entradas });
}

/** `refund_total` é o total que a tela mostrou (Q557): o pagamento feito no próprio lançamento volta junto. */
export async function desfazerLancamentoDaNotaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason?: string; refund_total?: number },
): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;

  const nota = await acharCompleta(db, id);
  if (!nota) return fail("NOT_FOUND", "Nota não encontrada.", 404);
  if (nota.status !== "lancada") return NAO_LANCADA();
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("VALIDATION_ERROR", "Diga o motivo da correção.", 422, "reason");

  // A permissão de cada passo que ESTA nota ainda exige: o que já foi cancelado à mão não pede nada.
  const antes = await lerGerado(db as unknown as TenantTransactionClient, nota.id);
  if (!antes) return fail("NOT_FOUND", "Nota não encontrada.", 404);
  // Para quem lança sem pagar, esta conferência vale no lugar das duas exigências de cada passo.
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  if (soOQueLancou) {
    const alheia = await recusaDoFiscalNaCorrecao(db as unknown as TenantTransactionClient, ator, antes);
    if (alheia) return alheia;
  }
  const compraViva = antes.purchase && !antes.purchase.canceled_at ? antes.purchase : null;
  if (compraViva && !soOQueLancou) {
    const semCompra = await exigir(db, ator, "gestor_da_loja", "cancelar uma compra");
    if (semCompra) return semCompra;
  }
  // As contas da compra saem pelo cancelar compra; as outras, uma a uma, como no A pagar.
  const contas = new Map<string, NonNullable<Awaited<ReturnType<typeof acharContaDoEmporio>>>>();
  const daCompra = new Set<string>();
  if (antes.purchase) {
    const linhas = await db.financialEntry.findMany({
      where: { related_module: "emporio", related_id: antes.purchase.id },
      select: { id: true },
    });
    for (const l of linhas) daCompra.add(l.id);
  }
  const avulsas = antes.entries.map((e) => e.financial_entry).filter((c) => !daCompra.has(c.id));
  if (avulsas.some((c) => c.status !== "cancelled")) {
    const semDinheiro = soOQueLancou ? null : await exigir(db, ator, "dinheiro", "mexer nas contas da loja");
    if (semDinheiro) return semDinheiro;
    for (const c of avulsas) {
      const conta = await acharContaDoEmporio(db, ator, c.id);
      if (conta) contas.set(c.id, conta);
    }
  }
  const doc = documentoDaNota(nota);
  const hash = (await db.emporioReceivedInvoice.findFirst({ where: { id: nota.id }, select: { sha256: true } }))?.sha256;

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      // Tudo relido aqui dentro: o que foi lido fora pode ter mudado.
      const agora = await lerGerado(tx, nota.id);
      if (!agora || agora.status !== "lancada") return recusar(NAO_LANCADA());
      // Antes do estorno: o pagamento que o Financeiro fez no meio do caminho não volta.
      const alheia = soOQueLancou ? await recusaDoFiscalNaCorrecao(tx, ator, agora) : null;
      if (alheia) return recusar(alheia);
      const compra = agora.purchase && !agora.purchase.canceled_at ? agora.purchase : null;
      const ids = contasVivas(agora).map((c) => c.id);
      const baixas = await baixasDoLancamento(tx, ids);
      const recusa = await recusaDoDesfazer(tx, ids, baixas, input.refund_total);
      if (recusa) return recusar(recusa);
      const estorno = await estornarBaixasDoLancamentoNaTx(tx as unknown as Parameters<typeof estornarBaixasDoLancamentoNaTx>[0], ator, baixas, motivo);
      if (!estorno.ok) return recusar(estorno);
      // Relidas: a conta estornada voltou a pendente.
      const depois = baixas.length > 0 ? await lerGerado(tx, nota.id) : agora;
      const vivas = depois ? contasVivas(depois) : [];
      await conferirImpedimentos(tx, vivas, compra?.id ?? null);

      if (compra) await cancelarCompraNaTx(tx, ator, compra, motivo);
      for (const c of vivas) {
        if (daCompra.has(c.id)) continue;
        const conta = contas.get(c.id);
        // Voltou do arquivo (ou sumiu) entre a leitura de fora e esta: recomeça.
        if (!conta) return recusar(CONFLITO());
        await cancelarContaNaTx(tx, ator, conta, motivo);
      }

      const r = await tx.emporioReceivedInvoice.updateMany({
        where: { id: nota.id, status: "lancada" },
        data: { status: "pendente", establishment_id: null, purchase_id: null, launched_at: null, launched_by_id: null },
      });
      if (r.count === 0) return recusar(NAO_LANCADA());
      const saidas = await cancelarEntradasDeMaterialNaTx(tx as unknown as Parameters<typeof cancelarEntradasDeMaterialNaTx>[0], nota.id);
      await tx.emporioReceivedInvoiceEntry.deleteMany({ where: { invoice_id: nota.id } });
      // Os itens guardam as escolhas de propósito: é delas que o painel de lançar parte (`sugerirItens`).
      await registrarNoHistorico(tx, ator, {
        action: "nota.voltar_pendente",
        establishment_id: nota.establishment?.id,
        target_type: "nota",
        target_id: nota.id,
        summary: `Corrigiu o lançamento ${doc.do} ${doc.nome} de ${nota.supplier.name}: desfez o que ${doc.ele} gerou e voltou para pendente (chave ${formatarChave(nota.access_key)}${hash ? `, arquivo ${hash}` : ""})${trechoDasEntradas(saidas)}. Motivo: ${motivo}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDoDesfazer) return err.recusa;
    if (err instanceof AbortarCompra || err instanceof RecusaDespesa) return err.recusa;
    // Único: a outra correção gravou o mesmo estorno primeiro.
    if (isSerializableConflict(err) || ehUnico(err)) return CONFLITO();
    throw err;
  }
  const nova = await acharCompleta(db, nota.id);
  return nova ? ok(await viewDe(db, nova)) : fail("NOT_FOUND", "Nota não encontrada.", 404);
}
