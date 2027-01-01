import type { EmporioMachineCostKind, Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { isSerializableConflict, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { INCLUDE_PRODUTO, lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import {
  acharLojaParaEscrita,
  chaveDoEstado,
  conferirUnidadeDaTela,
  lerMovimentos,
  recusaSeUnidadeMudou,
  saldosPorEstado,
  separarSaida,
  tamanhosDe,
} from "@/lib/actions/emporio-estoque";
import {
  RecusaDespesa,
  gravarContaAvulsaNaTx,
  validarContaAvulsa,
  type CriarContaAvulsaInput,
} from "@/lib/actions/emporio-despesas";
import { exigirFolhaAtiva } from "@/lib/actions/emporio-centros-de-custo";
import { recusaDeDesfazerDoFiscal } from "@/lib/actions/emporio-notas";
import { CONFLITO, RecusaDaMaquina, fichaParaEscrita, lerMaquinaAction, type MaquinaView } from "@/lib/actions/emporio-maquinas-usadas";
import { exigir, lancaSemPagar, papelDoEmporio } from "@/lib/emporio/papel";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { empresaDaLoja, guardaDoPeriodo, mesDe, type EfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { diaDoInstante, hojeEmBrasilia } from "@/lib/emporio/datas";
import { idDoCentroDeSistema } from "@/lib/emporio/estrutura";
import { avisarFinanceiroDeContaLancada } from "@/lib/emporio/aviso-de-conta-lancada";
import { custoVigente } from "@/lib/emporio/custos-da-loja";
import { contaEmAprovacao, EM_APROVACAO } from "@/lib/emporio/pedido-pagamento";
import { encontroVivoDosTitulos, recusaTemEncontro } from "@/lib/emporio/encontro-trava";
import { temBaixaViva } from "@/lib/emporio/baixas";
import { juntarNota } from "@/lib/emporio/arquivo-de-conta";
import {
  contasForaDoAlcance,
  gruposDoDesfazer,
  maquinaDaConta,
  recusaSeMaquina,
  somaDasContas,
  type ActionFail,
  type FichaCompleta,
  type LinhaDaFicha,
} from "@/lib/emporio/maquina";
import { recusaSeUsoEConsumo } from "@/lib/emporio/tipo-do-produto";
import { descreverQuantidade } from "@/lib/stock/units";
import { decToNum, isoOrNull } from "@/lib/serialize";

/**
 * Meu Empório, máquinas usadas: os custos da reforma. Cada linha de custo aponta para UMA origem (a saída de
 * estoque ou a conta a pagar) e não guarda valor. Lançar, ligar e desfazer só antes da venda, numa transação
 * serializável, que é o que impede lançar custo e vender a máquina ao mesmo tempo.
 */

type Tx = Prisma.TransactionClient;

const TIPOS_DE_CUSTO: readonly EmporioMachineCostKind[] = ["peca_estoque", "peca_comprada", "servico", "pneu", "pintura", "outro"];

export type LancarCustoInput = {
  operation_key: string;
  kind: EmporioMachineCostKind;
  description?: string | null;
  /** Dia do custo; sem ele, hoje. */
  occurred_at?: Date;
  /** Peça do estoque: `product_id` é o id do `EmporioProduct`. */
  product_id?: string | null;
  presentation_id?: string | null;
  quantity?: number;
  /** A unidade em que a tela montou a quantidade; se o produto já mudou, 409 UNIT_CHANGED. */
  base_unit?: string;
  /** Conta nova. */
  supplier_id?: string | null;
  amount?: number;
  due_date?: Date;
};

export type LigarContaInput = {
  kind: Exclude<EmporioMachineCostKind, "peca_estoque">;
  description?: string | null;
  occurred_at?: Date;
  financial_entry_id: string;
};

export type ContaParaLigarView = {
  id: string;
  description: string;
  supplier_name: string | null;
  amount: number;
  due_date: string | null;
  status: string;
  /** As parcelas da mesma nota e centro vão juntas. */
  installments_count: number;
  installments_total: number;
};

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const centavos = (v: number) => Math.round(Number((v * 100).toPrecision(12)));
const arred4 = (v: number) => Math.round(v * 10000) / 10000;
const recusaCampo = (field: string, message: string) => fail("VALIDATION_ERROR", message, 422, field);
const abortar = (r: ActionResult<never>): never => {
  throw new RecusaDaMaquina(r);
};
const comoTx = (tx: TenantTransactionClient) => tx as unknown as Tx;

/** Os mesmos papéis que lançam compra, na loja da máquina; devolve a ficha visível. Serve aos custos e aos anexos. */
export async function acesso(db: TenantPrismaClient, ator: Ator, machineId: string, acao: string): Promise<ActionResult<MaquinaView>> {
  const neg = await exigir(db, ator, "chave:lancar_compra", acao);
  if (neg) return neg;
  const atual = await lerMaquinaAction(db, ator, machineId);
  if (!atual.ok) return atual;
  const negLoja = await exigir(db, ator, "chave:lancar_compra", acao, atual.data.establishment_id);
  return negLoja ?? atual;
}

/** O dia do custo como data de calendário: padrão hoje, nunca futura. */
function lerDia(v: unknown): ActionResult<Date> {
  if (v != null && (!(v instanceof Date) || Number.isNaN(v.getTime()))) return recusaCampo("occurred_at", "Informe uma data válida.");
  const hoje = hojeEmBrasilia();
  const d = v ? diaDoInstante(v as Date) : hoje;
  if (d > hoje) return recusaCampo("occurred_at", "A data do custo não pode ser futura.");
  return ok(new Date(`${d}T00:00:00.000Z`));
}

function lerDescricao(v: unknown): ActionResult<string> {
  const d = texto(v);
  return d.length > 200 ? recusaCampo("description", "A descrição tem no máximo 200 caracteres.") : ok(d);
}

/** Q533: guarda própria da ficha. O centro das máquinas fica fora da DRE, então a guarda comum não a cobre. */
async function guardarDiaDoCusto(tx: TenantTransactionClient, lojaId: string, dia: Date): Promise<void> {
  const r = await guardaDoPeriodo(tx, [{ companyId: await empresaDaLoja(tx, lojaId), data: dia, tipo: "economico", field: "occurred_at" }]);
  if (!r.ok) abortar(r);
}

/**
 * Trocar o centro de uma conta que já existe muda o mês do vencimento (econômico) e o de cada baixa (financeiro),
 * como em `reclassificarLancamentoAction`. Confira ANTES de trocar.
 */
async function guardarTrocaDeCentro(tx: TenantTransactionClient, lojaId: string, contas: { id: string; due_date: Date | null }[]): Promise<void> {
  const companyId = await empresaDaLoja(tx, lojaId);
  const baixas = await tx.financialPayment.findMany({ where: { entry_id: { in: contas.map((c) => c.id) } }, select: { paid_at: true } });
  const efeitos: EfeitoNoPeriodo[] = [
    ...contas.flatMap((c) => (c.due_date ? [{ companyId, data: c.due_date, tipo: "economico" as const, field: "financial_entry_id" }] : [])),
    ...[...new Set(baixas.map((b) => mesDe(b.paid_at)))].map((m) => ({
      companyId,
      data: `${m}-01`,
      tipo: "financeiro" as const,
      field: "financial_entry_id",
    })),
  ];
  const r = await guardaDoPeriodo(tx, efeitos);
  if (!r.ok) abortar(r);
}

// ---------------------------------------------------------------------------
// Lançar
// ---------------------------------------------------------------------------

type Lancamento = { ficha: FichaCompleta; chave: string; dia: Date; description: string; input: LancarCustoInput };

/** A saída `utilizacao`, pelo custo vigente de hoje. Lacrado, fração e saldo como em `registrarPerdaAction`. */
async function lancarPeca(tx: TenantTransactionClient, ator: Ator, l: Lancamento): Promise<void> {
  const { ficha, input } = l;
  const loja = await acharLojaParaEscrita(tx as unknown as TenantPrismaClient, ator, ficha.establishment_id);
  if (!loja.ok) return abortar(loja);
  const productId = texto(input.product_id);
  if (!productId) abortar(recusaCampo("product_id", "Escolha a peça."));
  const p = await tx.emporioProduct.findFirst({ where: { id: productId }, include: INCLUDE_PRODUTO });
  if (!p) return abortar(fail("NOT_FOUND", "Produto não encontrado.", 404, "product_id"));
  const ehMaquina = await recusaSeMaquina(
    comoTx(tx),
    [p.id],
    () => fail("USE_MACHINE_PAGE", "Este produto é uma máquina usada: mexa nele pela ficha, em Gestão de Máquinas.", 409, "product_id") as ActionFail,
  );
  if (ehMaquina) abortar(ehMaquina);
  const deUso = await recusaSeUsoEConsumo(tx, [p.id], (nome) =>
    fail("PRODUTO_DE_USO_E_CONSUMO", `${nome} é material de uso e consumo e não é peça de máquina.`, 422, "product_id") as ActionFail,
  );
  if (deUso) abortar(deUso);

  const telaVelha = conferirUnidadeDaTela(p, input.base_unit);
  if (telaVelha) abortar(telaVelha);
  const saida = separarSaida(p, { presentation_id: texto(input.presentation_id) || null, quantity: input.quantity }, {
    fechadaPerdida: "Escolha a apresentação fechada que foi usada.",
    avulsaComApresentacao: "Peça avulsa não leva apresentação.",
  });
  if (!saida.ok) return abortar(saida);
  const { estado, apresentacao, base } = saida.data;
  // `Decimal(14,3)`, em milésimos: na loja que permite estoque negativo o saldo não segura o número.
  if (Math.round(base * 1000) > 99_999_999_999_999) {
    abortar(recusaCampo("quantity", "A quantidade é grande demais. Confira o número."));
  }

  const mudou = await recusaSeUnidadeMudou(comoTx(tx), [{ id: p.id, nome: p.product.name, base_unit: p.base_unit }]);
  if (mudou) abortar(mudou);
  const tamanhos = tamanhosDe(p);
  const movs = await lerMovimentos(comoTx(tx), [loja.data.id], [p.product_id]);
  const saldo = saldosPorEstado(movs, tamanhos).get(chaveDoEstado(apresentacao?.id ?? null, tamanhos)) ?? 0;
  if (base > saldo && !loja.data.allow_negative_stock) {
    abortar(
      fail(
        "INSUFFICIENT_STOCK",
        `Saldo insuficiente: há ${descreverQuantidade(saldo, p.base_unit)} e a ficha pede ${descreverQuantidade(base, p.base_unit)}.`,
        409,
        "quantity",
      ),
    );
  }
  const custo = (await custoVigente(comoTx(tx), loja.data.id, p.product_id)).custo_medio;
  if (custo === null) {
    abortar(fail("PART_WITHOUT_COST", "Este produto está sem custo no estoque. Informe o custo dele antes de lançar na máquina.", 422, "product_id"));
  }
  const unitCost = arred4(custo as number);
  const movimento = await tx.stockMovement.create({
    data: scoped({
      product_id: p.product_id,
      establishment_id: loja.data.id,
      movement_type: "utilizacao" as const,
      quantity: base,
      occurred_at: new Date(),
      package_state: estado,
      presentation_id: apresentacao?.id ?? null,
      unit_cost: unitCost,
      notes: `Usado na máquina ${ficha.code}`,
      recorded_by_user_id: ator.id,
    }),
  });
  const description = l.description || p.product.name;
  await tx.emporioUsedMachineCost.create({
    data: scoped({
      machine_id: ficha.id,
      kind: input.kind,
      description,
      occurred_at: l.dia,
      operation_key: l.chave,
      stock_movement_id: movimento.id,
      created_by_user_id: ator.id,
    }),
  });
  await registrarNoHistorico(tx, ator, {
    action: "maquina.custo.lancar",
    establishment_id: ficha.establishment_id,
    target_type: "maquina",
    target_id: ficha.id,
    summary: `Lançou na máquina ${ficha.code}: ${descreverQuantidade(base, p.base_unit)} de ${p.product.name} do estoque (${dinheiro(centavos(base * unitCost) / 100)})`,
  });
}

/** A conta a pagar nova, no centro das máquinas, pelo mesmo caminho da conta avulsa. */
async function lancarConta(tx: TenantTransactionClient, ator: Ator, l: Lancamento) {
  const { ficha, input } = l;
  const supplierId = texto(input.supplier_id);
  if (!supplierId) abortar(recusaCampo("supplier_id", "Escolha o fornecedor."));
  const conta: CriarContaAvulsaInput = {
    establishment_id: ficha.establishment_id,
    description: l.description,
    amount: input.amount as number,
    due_date: input.due_date as Date,
    status: "pending",
    emporio_supplier_id: supplierId,
    cost_center_id: await idDoCentroDeSistema(comoTx(tx), "estoque_maquinas_usadas"),
  };
  const opts = { daFichaDaMaquina: true };
  const v = await validarContaAvulsa(tx as unknown as TenantPrismaClient, ator, conta, opts);
  if (!v.ok) return abortar(v.field === "emporio_supplier_id" ? { ...v, field: "supplier_id" } : v);
  const feita = await gravarContaAvulsaNaTx(comoTx(tx), ator, conta, v.data, opts);
  await tx.emporioUsedMachineCost.create({
    data: scoped({
      machine_id: ficha.id,
      kind: input.kind,
      description: v.data.description,
      occurred_at: l.dia,
      operation_key: l.chave,
      financial_entry_id: feita.entry.entry_id,
      created_by_user_id: ator.id,
    }),
  });
  await registrarNoHistorico(tx, ator, {
    action: "maquina.custo.lancar",
    establishment_id: ficha.establishment_id,
    target_type: "maquina",
    target_id: ficha.id,
    summary: `Lançou na máquina ${ficha.code}: ${v.data.description} (${dinheiro(feita.entry.amount)}), a pagar`,
  });
  return { descricao: v.data.description, total: feita.entry.amount, parcelas: 1 };
}

export async function lancarCustoAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  input: LancarCustoInput,
): Promise<ActionResult<MaquinaView>> {
  const atual = await acesso(db, ator, machineId, "lançar custo de máquina");
  if (!atual.ok) return atual;
  const chave = texto(input?.operation_key);
  if (!chave) return recusaCampo("operation_key", "Falta a chave da operação.");

  const gravada = () => db.emporioUsedMachineCost.findFirst({ where: { operation_key: chave }, select: { machine_id: true } });
  const repetida = (machine: string) =>
    machine === machineId
      ? lerMaquinaAction(db, ator, machineId)
      : Promise.resolve(fail("CONFLITO", "Essa chave de operação já foi usada em outro lançamento.", 409, "operation_key"));
  const antes = await gravada();
  if (antes) return repetida(antes.machine_id);

  if (!TIPOS_DE_CUSTO.includes(input.kind)) return recusaCampo("kind", "Escolha o que é este custo.");
  const dia = lerDia(input.occurred_at);
  if (!dia.ok) return dia;
  const description = lerDescricao(input.description);
  if (!description.ok) return description;
  const visiveis = await lojasDoAtor(db, ator);

  let aPagar: Awaited<ReturnType<typeof lancarConta>> | null = null;
  try {
    await runSerializableTenantTransaction(
      db,
      async (tx) => {
        aPagar = null; // A transação pode ser repetida.
        // Repetida depois de um conflito: a outra requisição já gravou.
        if (await tx.emporioUsedMachineCost.findFirst({ where: { operation_key: chave }, select: { id: true } })) return;
        const ficha = await fichaParaEscrita(tx, machineId, visiveis);
        await guardarDiaDoCusto(tx, ficha.establishment_id, dia.data);
        const l: Lancamento = { ficha, chave, dia: dia.data, description: description.data, input };
        if (input.kind === "peca_estoque") await lancarPeca(tx, ator, l);
        else aPagar = await lancarConta(tx, ator, l);
      },
      undefined,
      { timeout: 15_000 },
    );
  } catch (err) {
    const recusa = err instanceof RecusaDaMaquina || err instanceof RecusaDespesa ? err.recusa : null;
    const unico = (err as { code?: unknown })?.code === "P2002";
    if (!recusa && !unico && !isSerializableConflict(err)) throw err;
    // A mesma chave em paralelo: a perdedora devolve a ficha que a outra gravou.
    const igual = await gravada();
    if (igual) return repetida(igual.machine_id);
    if (recusa) return recusa;
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
  if (aPagar) await avisarFinanceiroDeContaLancada(db, ator, aPagar);
  // Relida depois da transação: a repetida de dentro pode ser de outra máquina.
  const feita = await gravada();
  return repetida(feita?.machine_id ?? machineId);
}

// ---------------------------------------------------------------------------
// Ligar conta já lançada (Q535)
// ---------------------------------------------------------------------------

/** Conta avulsa desta loja, não cancelada. Compra de mercadoria, despesa fixa e despesa de venda não entram. */
const ligaveis = (lojaId: string) =>
  ({
    related_module: "emporio",
    entry_type: "expense",
    emporio_manual: true,
    establishment_id: lojaId,
    status: { not: "cancelled" },
    fixed_occurrence: { is: null },
    sale_variable_expense: { is: null },
  }) satisfies Prisma.FinancialEntryWhereInput;

/** Sem linha de custo ativa. */
const LIVRE = { used_machine_costs: { none: { canceled_at: null } } } satisfies Prisma.FinancialEntryWhereInput;

export async function ligarContaAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  input: LigarContaInput,
): Promise<ActionResult<MaquinaView>> {
  const atual = await acesso(db, ator, machineId, "ligar uma conta à máquina");
  if (!atual.ok) return atual;
  const kind = input?.kind as EmporioMachineCostKind;
  if (!TIPOS_DE_CUSTO.includes(kind) || kind === "peca_estoque") return recusaCampo("kind", "Escolha o que é este custo.");
  const dia = lerDia(input.occurred_at);
  if (!dia.ok) return dia;
  const description = lerDescricao(input.description);
  if (!description.ok) return description;
  const entryId = texto(input.financial_entry_id);
  if (!entryId) return recusaCampo("financial_entry_id", "Escolha a conta.");
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  const visiveis = await lojasDoAtor(db, ator);

  try {
    await runSerializableTenantTransaction(
      db,
      async (tx) => {
        const ficha = await fichaParaEscrita(tx, machineId, visiveis);
        await guardarDiaDoCusto(tx, ficha.establishment_id, dia.data);
        const onde = ligaveis(ficha.establishment_id);
        const alvo = await tx.financialEntry.findFirst({
          where: { ...onde, id: entryId },
          select: { id: true, emporio_cost_center_id: true, received_invoice_entry: { select: { invoice_id: true } } },
        });
        if (!alvo) {
          return abortar(
            fail(
              "ENTRY_NOT_LINKABLE",
              "Só dá para ligar conta avulsa desta loja, não cancelada. Compra de mercadoria, despesa fixa e despesa de venda não entram.",
              422,
              "financial_entry_id",
            ),
          );
        }
        const ja = await maquinaDaConta(comoTx(tx), alvo.id);
        if (ja) abortar(fail("COST_ALREADY_LINKED", `Esta conta já está ligada à máquina ${ja.code}.`, 409, "financial_entry_id"));

        const nota = alvo.received_invoice_entry?.invoice_id;
        const contas = await tx.financialEntry.findMany({
          where: nota
            ? { ...onde, ...LIVRE, emporio_cost_center_id: alvo.emporio_cost_center_id, received_invoice_entry: { is: { invoice_id: nota } } }
            : { id: alvo.id },
          orderBy: [{ due_date: "asc" }, { id: "asc" }],
          select: {
            id: true,
            amount: true,
            due_date: true,
            category: true,
            emporio_manual_description: true,
            emporio_cost_center_id: true,
          },
        });
        // Q627: ligar troca o centro de custo, que tira a despesa do resultado do mês.
        if (soOQueLancou && (await contasForaDoAlcance(comoTx(tx), ator.id, [alvo.id, ...contas.map((c) => c.id)])).size > 0) {
          abortar(fail("FORBIDDEN", "Você só liga a conta que lançou e que ainda não tem pagamento.", 403, "financial_entry_id"));
        }
        await guardarTrocaDeCentro(tx, ficha.establishment_id, contas);
        const centro = await idDoCentroDeSistema(comoTx(tx), "estoque_maquinas_usadas");
        for (const c of contas) {
          await tx.financialEntry.update({ where: { id: c.id }, data: { emporio_cost_center_id: centro, updated_by_user_id: ator.id } });
          await tx.emporioUsedMachineCost.create({
            data: scoped({
              machine_id: ficha.id,
              kind,
              description: description.data || c.emporio_manual_description || c.category || "Conta",
              occurred_at: dia.data,
              financial_entry_id: c.id,
              linked: true,
              previous_cost_center_id: c.emporio_cost_center_id,
              created_by_user_id: ator.id,
            }),
          });
        }
        const total = contas.reduce((s, c) => s + centavos(decToNum(c.amount) ?? 0), 0) / 100;
        await registrarNoHistorico(tx, ator, {
          action: "maquina.custo.ligar",
          establishment_id: ficha.establishment_id,
          target_type: "maquina",
          target_id: ficha.id,
          summary: `Ligou à máquina ${ficha.code} ${contas.length === 1 ? "uma conta" : `${contas.length} parcelas`} (${dinheiro(total)})`,
        });
      },
      undefined,
      { timeout: 15_000 },
    );
  } catch (err) {
    if (err instanceof RecusaDaMaquina) return err.recusa;
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
  return lerMaquinaAction(db, ator, machineId);
}

// ---------------------------------------------------------------------------
// Desfazer
// ---------------------------------------------------------------------------

/** A conta que nasceu na ficha é cancelada junto, pelo sistema (sem a marca de arquivo, ela não volta). */
async function cancelarContaDaFicha(tx: TenantTransactionClient, ator: Ator, ficha: FichaCompleta, linha: LinhaDaFicha): Promise<void> {
  const e = linha.financial_entry!;
  if (e.status !== "cancelled") {
    if (await contaEmAprovacao(tx, [e.id])) abortar(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "financial_entry_id"));
    const noEncontro = await encontroVivoDosTitulos(tx, [e.id]);
    if (noEncontro) abortar(recusaTemEncontro(noEncontro.number, "financial_entry_id"));
    if (e.status === "paid" || (await temBaixaViva(comoTx(tx), e.id))) {
      abortar(fail("COST_PAID", "Esta conta já foi paga. Estorne o pagamento no A pagar antes de desfazer.", 409));
    }
    if (e.due_date) {
      const companyId = await empresaDaLoja(tx, ficha.establishment_id);
      const r = await guardaDoPeriodo(tx, [{ companyId, data: e.due_date, tipo: "economico", field: "financial_entry_id" }]);
      if (!r.ok) abortar(r);
    }
  }
  await tx.financialEntry.update({
    where: { id: e.id },
    data: {
      status: "cancelled",
      emporio_archived_at: null,
      notes: juntarNota(e.notes, `Desfeito na ficha da máquina ${ficha.code}.`),
      updated_by_user_id: ator.id,
    },
  });
}

/**
 * A conta ligada só se desliga e volta ao centro anterior, com as parcelas da mesma nota que vieram dele. Devolve as
 * linhas desfeitas.
 */
async function desligarContas(
  tx: TenantTransactionClient,
  ator: Ator,
  ficha: FichaCompleta,
  linha: LinhaDaFicha,
  soOQueLancou: boolean,
): Promise<LinhaDaFicha[]> {
  const grupo = (await gruposDoDesfazer(comoTx(tx), ficha.costs))(linha);
  if (soOQueLancou && (await contasForaDoAlcance(comoTx(tx), ator.id, grupo.map((c) => c.financial_entry_id!))).size > 0) {
    abortar(fail("FORBIDDEN", "Você só desliga a conta que lançou e que ainda não tem pagamento.", 403));
  }

  // Linhas ligadas em momentos diferentes têm datas diferentes: nenhuma pode estar em mês fechado.
  for (const dia of new Set(grupo.map((c) => c.occurred_at.getTime()))) {
    await guardarDiaDoCusto(tx, ficha.establishment_id, new Date(dia));
  }
  await guardarTrocaDeCentro(
    tx,
    ficha.establishment_id,
    grupo.map((c) => c.financial_entry!),
  );
  // O centro de antes pode ter sumido, sido desativado ou ganhado filhos desde a ligação.
  const anterior = linha.previous_cost_center_id;
  const serve = anterior !== null && !(await exigirFolhaAtiva(comoTx(tx), anterior, "despesa"));
  const destino = serve ? anterior : await idDoCentroDeSistema(comoTx(tx), "a_classificar");
  for (const c of grupo) {
    await tx.financialEntry.update({ where: { id: c.financial_entry_id! }, data: { emporio_cost_center_id: destino, updated_by_user_id: ator.id } });
  }
  return grupo;
}

export async function desfazerCustoAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  costId: string,
): Promise<ActionResult<MaquinaView>> {
  const atual = await acesso(db, ator, machineId, "desfazer um custo de máquina");
  if (!atual.ok) return atual;
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  const visiveis = await lojasDoAtor(db, ator);

  try {
    await runSerializableTenantTransaction(
      db,
      async (tx) => {
        const ficha = await fichaParaEscrita(tx, machineId, visiveis);
        const linha = ficha.costs.find((c) => c.id === costId);
        if (!linha) return abortar(fail("NOT_FOUND", "Lançamento não encontrado.", 404));
        if (linha.canceled_at) abortar(fail("COST_CANCELED", "Esse lançamento já foi desfeito.", 409));
        await guardarDiaDoCusto(tx, ficha.establishment_id, linha.occurred_at);

        let desfeitas = [linha];
        if (linha.stock_movement_id) {
          await tx.stockMovement.updateMany({
            where: { id: linha.stock_movement_id, canceled_at: null },
            data: { canceled_at: new Date(), canceled_reason: `Desfeito na ficha da máquina ${ficha.code}` },
          });
        } else if (linha.linked) {
          desfeitas = await desligarContas(tx, ator, ficha, linha, soOQueLancou);
        } else {
          // Q627: desfazer aqui cancela a conta no A pagar.
          if (soOQueLancou && linha.created_by_user_id !== ator.id) abortar(recusaDeDesfazerDoFiscal());
          await cancelarContaDaFicha(tx, ator, ficha, linha);
        }
        await tx.emporioUsedMachineCost.updateMany({
          where: { id: { in: desfeitas.map((c) => c.id) } },
          data: { canceled_at: new Date(), canceled_by_user_id: ator.id },
        });
        await registrarNoHistorico(tx, ator, {
          action: "maquina.custo.desfazer",
          establishment_id: ficha.establishment_id,
          target_type: "maquina",
          target_id: ficha.id,
          summary:
            desfeitas.length === 1
              ? `Desfez o custo "${linha.description}" da máquina ${ficha.code}`
              : `Desligou da máquina ${ficha.code} ${desfeitas.length} parcelas (${dinheiro(somaDasContas(desfeitas))})`,
        });
      },
      undefined,
      { timeout: 15_000 },
    );
  } catch (err) {
    if (err instanceof RecusaDaMaquina) return err.recusa;
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
  return lerMaquinaAction(db, ator, machineId);
}

// ---------------------------------------------------------------------------
// Contas para ligar
// ---------------------------------------------------------------------------

/** "1.200,50", "1200,50" ou "1200.50"; nulo se não é um número. */
function valorDaBusca(q: string): number | null {
  if (!/^\d[\d.,]*$/.test(q)) return null;
  const n = Number(q.includes(",") ? q.replace(/\./g, "").replace(",", ".") : q);
  return Number.isFinite(n) && n < 1e10 ? n : null;
}

export async function listarContasParaLigarAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  q?: string,
): Promise<ActionResult<ContaParaLigarView[]>> {
  const atual = await acesso(db, ator, machineId, "ver as contas para ligar à máquina");
  if (!atual.ok) return atual;
  const onde = { ...ligaveis(atual.data.establishment_id), ...LIVRE };
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  const termo = texto(q);
  const contem = { contains: termo, mode: "insensitive" as const };
  const valor = valorDaBusca(termo);
  const busca: Prisma.FinancialEntryWhereInput = termo
    ? {
        OR: [
          { emporio_manual_description: contem },
          { emporio_other_name: contem },
          { emporio_supplier: { is: { name: contem } } },
          { emporio_document: contem },
          ...(valor === null ? [] : [{ amount: valor }]),
        ],
      }
    : {};
  const contas = await db.financialEntry.findMany({
    where: { ...onde, ...busca, ...(soOQueLancou ? { created_by_user_id: ator.id, status: "pending" as const } : {}) },
    orderBy: [{ due_date: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    take: 50,
    include: { emporio_supplier: { select: { name: true } }, received_invoice_entry: { select: { invoice_id: true } } },
  });

  // O grupo de parcelas conta todas, mesmo as que a busca deixou de fora.
  const chaveDoGrupo = (nota: string, centro: string | null) => `${nota}|${centro ?? ""}`;
  const idsDeNota = [...new Set(contas.flatMap((c) => (c.received_invoice_entry ? [c.received_invoice_entry.invoice_id] : [])))];
  const parcelas = idsDeNota.length
    ? await db.financialEntry.findMany({
        where: { ...onde, received_invoice_entry: { is: { invoice_id: { in: idsDeNota } } } },
        select: { id: true, amount: true, emporio_cost_center_id: true, received_invoice_entry: { select: { invoice_id: true } } },
      })
    : [];
  const fora = soOQueLancou
    ? await contasForaDoAlcance(db as unknown as Tx, ator.id, [...contas, ...parcelas].map((c) => c.id))
    : new Set<string>();
  // Uma parcela fora do alcance prende o grupo inteiro, como em `ligarContaAction`.
  const gruposPresos = new Set(
    parcelas.filter((p) => fora.has(p.id)).map((p) => chaveDoGrupo(p.received_invoice_entry!.invoice_id, p.emporio_cost_center_id)),
  );
  const presa = (c: (typeof contas)[number]) =>
    fora.has(c.id) || (c.received_invoice_entry !== null && gruposPresos.has(chaveDoGrupo(c.received_invoice_entry.invoice_id, c.emporio_cost_center_id)));
  const grupos = new Map<string, { n: number; cent: number }>();
  for (const p of parcelas) {
    const k = chaveDoGrupo(p.received_invoice_entry!.invoice_id, p.emporio_cost_center_id);
    const g = grupos.get(k) ?? { n: 0, cent: 0 };
    grupos.set(k, { n: g.n + 1, cent: g.cent + centavos(decToNum(p.amount) ?? 0) });
  }

  return ok(
    contas.filter((c) => !presa(c)).map((c) => {
      const amount = decToNum(c.amount) ?? 0;
      const g = c.received_invoice_entry
        ? grupos.get(chaveDoGrupo(c.received_invoice_entry.invoice_id, c.emporio_cost_center_id))
        : undefined;
      return {
        id: c.id,
        description: c.emporio_manual_description ?? c.category ?? "Conta",
        supplier_name: c.emporio_supplier?.name ?? c.emporio_other_name,
        amount,
        due_date: isoOrNull(c.due_date),
        status: c.status,
        installments_count: g?.n ?? 1,
        installments_total: g ? g.cent / 100 : amount,
      };
    }),
  );
}
