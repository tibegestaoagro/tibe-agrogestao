import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { exigir, exigirUma } from "@/lib/emporio/papel";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { decToNum } from "@/lib/serialize";
import { idDoCentroDeSistema, empresaUnica } from "@/lib/emporio/estrutura";
import { pagoLiquido, situacaoDoTitulo, temBaixaViva } from "@/lib/emporio/baixas";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { scoped } from "@/lib/prisma";
import { createLinkedEntry, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import {
  RecusaCaixa,
  gravarEstornoDeTransferenciaNaTx,
  gravarTransferenciaNaTx,
  lerDataDaBaixaDoAtor,
  transferenciaEhEntreEmpresas,
} from "@/lib/actions/emporio-caixa";
import { estornarBaixaSemDinheiroNaTransacao } from "@/lib/actions/emporio-estornos";
import { MOTIVO_DEVOLUCAO_NAO_ESTORNA } from "@/lib/emporio/entre-empresas";
import { escritaComDataDeHoje, guardaDoPeriodo } from "@/lib/emporio/fechamento";

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

/**
 * Meu Empório, Documento Mestre, Entrega 4c-1 (RF-FIN-017, C52 a C55, C57, C61): dinheiro entre empresas do mesmo
 * grupo (o grupo é o tenant). É um `CashTransfer` de conta bancária para conta bancária, gravado pelo mesmo núcleo da
 * transferência do Caixa. Com obrigação de devolver (Q414), nascem na mesma transação um título a receber na empresa
 * de origem e um a pagar na de destino, espelhados, sem loja e com a empresa gravada (Q415). Sem obrigação, o dinheiro
 * muda de lugar e nada mais: fica fora do resultado. Só Dono e Financeiro (Q416). Validação em TypeScript puro.
 */

export const CATEGORIA_ENTRE_EMPRESAS_RECEBER = "Entre empresas: a receber";
export const CATEGORIA_ENTRE_EMPRESAS_PAGAR = "Entre empresas: a pagar";

const MAX_PARCELAS = 24;

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const idOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export type TransferirEntreEmpresasInput = {
  operation_key: string;
  from_bank_account_id: string;
  to_bank_account_id: string;
  amount: number;
  obrigacao_de_devolver: boolean;
  /** Com obrigação: de 1 a 24, somando `amount`. Sem obrigação: proibido. `due_date` é AAAA-MM-DD. */
  parcelas?: { due_date: string; amount: number }[];
  notes?: string | null;
  receipt_ref?: string | null;
  fee_amount?: number | null;
  fee_establishment_id?: string | null;
  confirmar_saldo_negativo?: boolean;
};

export type TransferenciaEntreEmpresasView = {
  transfer_id: string;
  receivable_ids: string[];
  payable_ids: string[];
  replayed: boolean;
};

export type EstornoEntreEmpresasView = { transfer_id: string; replayed: boolean };

type Leitor = Pick<Prisma.TransactionClient, "bankAccount" | "emporioCompany" | "financialEntry" | "cashTransfer">;

const dataIsoValida = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
};

/** A empresa de cada conta (conta sem empresa vale como a única empresa ativa, como no resto do Empório) e o nome delas. */
async function empresasDasContas(
  tx: Leitor,
  deId: string,
  paraId: string,
): Promise<ActionResult<{ de: { id: string; name: string }; para: { id: string; name: string } }>> {
  const contas = await tx.bankAccount.findMany({ where: { id: { in: [deId, paraId] } }, select: { id: true, company_id: true } });
  const unica = await empresaUnica(tx as unknown as Prisma.TransactionClient);
  const idDe = (contas.find((c) => c.id === deId)?.company_id ?? unica) as string | null;
  const idPara = (contas.find((c) => c.id === paraId)?.company_id ?? unica) as string | null;
  if (!idDe) return fail("COMPANY_REQUIRED", "A conta de origem não tem empresa.", 422, "from_bank_account_id");
  if (!idPara) return fail("COMPANY_REQUIRED", "A conta de destino não tem empresa.", 422, "to_bank_account_id");
  if (idDe === idPara) {
    return fail(
      "VALIDATION_ERROR",
      "As duas contas são da mesma empresa. Entre empresas, escolha uma conta de outra empresa; dentro da mesma, use Transferir, no Caixa.",
      422,
      "to_bank_account_id",
    );
  }
  const empresas = await tx.emporioCompany.findMany({ where: { id: { in: [idDe, idPara] } }, select: { id: true, name: true } });
  const de = empresas.find((e) => e.id === idDe);
  const para = empresas.find((e) => e.id === idPara);
  if (!de || !para) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "to_bank_account_id");
  return ok({ de, para });
}

async function viewDaTransferencia(
  leitor: TenantPrismaClient | TenantTransactionClient,
  transferId: string,
  replayed: boolean,
): Promise<TransferenciaEntreEmpresasView> {
  const titulos = await (leitor as TenantTransactionClient).financialEntry.findMany({
    where: { emporio_cash_transfer_id: transferId },
    select: { id: true, entry_type: true, emporio_installment_no: true },
    orderBy: [{ emporio_installment_no: "asc" }, { id: "asc" }],
  });
  return {
    transfer_id: transferId,
    receivable_ids: titulos.filter((t) => t.entry_type === "income").map((t) => t.id),
    payable_ids: titulos.filter((t) => t.entry_type === "expense").map((t) => t.id),
    replayed,
  };
}

async function jaGravada(db: TenantPrismaClient, chave: string): Promise<ActionResult<TransferenciaEntreEmpresasView> | null> {
  const t = await db.cashTransfer.findFirst({
    where: { operation_key: chave },
    select: { id: true, from_bank_account_id: true, to_bank_account_id: true },
  });
  if (!t) return null;
  if (!(await transferenciaEhEntreEmpresas(db, t))) {
    return fail("CONFLICT", "Essa chave de operação já foi usada em outra operação.", 409, "operation_key");
  }
  return ok(await viewDaTransferencia(db, t.id, true));
}

export async function transferirEntreEmpresasAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: TransferirEntreEmpresasInput,
): Promise<ActionResult<TransferenciaEntreEmpresasView>> {
  const neg = await exigir(db, ator, "entre_empresas", "transferir entre empresas");
  if (neg) return neg;
  // A transferência grava sempre com a data de hoje; os títulos espelhados nascem sem loja e sem entrar no Resultado.
  escritaComDataDeHoje();
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const gravada = await jaGravada(db, chave);
  if (gravada) return gravada;

  const deId = idOuNulo(input.from_bank_account_id);
  const paraId = idOuNulo(input.to_bank_account_id);
  if (!deId) return fail("VALIDATION_ERROR", "Diga de qual conta sai o dinheiro.", 422, "from_bank_account_id");
  if (!paraId) return fail("VALIDATION_ERROR", "Diga para qual conta vai o dinheiro.", 422, "to_bank_account_id");
  if (deId === paraId) return fail("VALIDATION_ERROR", "A origem e o destino precisam ser diferentes.", 422, "to_bank_account_id");
  if (!numero(input.amount) || centavos(input.amount) <= 0 || input.amount > 9999999999.99) {
    return fail("VALIDATION_ERROR", "O valor da transferência deve ser maior que zero.", 422, "amount");
  }
  const valorCent = centavos(input.amount);
  if (typeof input.obrigacao_de_devolver !== "boolean") {
    return fail("VALIDATION_ERROR", "Diga se a empresa de destino precisa devolver o dinheiro.", 422, "obrigacao_de_devolver");
  }
  const parcelas: { due: string; cent: number }[] = [];
  if (input.obrigacao_de_devolver) {
    if (!Array.isArray(input.parcelas) || input.parcelas.length < 1 || input.parcelas.length > MAX_PARCELAS) {
      return fail("VALIDATION_ERROR", `Informe de 1 a ${MAX_PARCELAS} parcelas.`, 422, "parcelas");
    }
    let soma = 0;
    for (const p of input.parcelas) {
      if (!numero(p?.amount) || centavos(p.amount) <= 0) {
        return fail("VALIDATION_ERROR", "Cada parcela precisa de um valor positivo.", 422, "parcelas");
      }
      if (!dataIsoValida(p.due_date)) return fail("VALIDATION_ERROR", "Cada parcela precisa de um vencimento válido.", 422, "parcelas");
      soma += centavos(p.amount);
      parcelas.push({ due: p.due_date, cent: centavos(p.amount) });
    }
    if (soma !== valorCent) {
      return fail(
        "TOTAL_MISMATCH",
        `As parcelas somam ${dinheiro(soma / 100)}, e a transferência é de ${dinheiro(valorCent / 100)}. Confira os valores.`,
        422,
        "parcelas",
      );
    }
  } else if (input.parcelas !== undefined && input.parcelas !== null && !(Array.isArray(input.parcelas) && input.parcelas.length === 0)) {
    return fail("VALIDATION_ERROR", "Sem obrigação de devolver, a transferência não tem parcelas.", 422, "parcelas");
  }
  if (input.fee_amount != null && (!numero(input.fee_amount) || centavos(input.fee_amount) < 0 || input.fee_amount > 9999999999.99)) {
    return fail("VALIDATION_ERROR", "A tarifa deve ser zero ou mais.", 422, "fee_amount");
  }
  const tarifaCent = input.fee_amount == null ? 0 : centavos(input.fee_amount);
  if (input.receipt_ref != null && typeof input.receipt_ref !== "string") {
    return fail("VALIDATION_ERROR", "O comprovante deve ser um texto.", 422, "receipt_ref");
  }
  const comprovante = typeof input.receipt_ref === "string" && input.receipt_ref.trim() ? input.receipt_ref.trim() : null;
  if (comprovante && comprovante.length > 60) return fail("VALIDATION_ERROR", "O comprovante deve ter até 60 caracteres.", 422, "receipt_ref");
  if (input.notes != null && typeof input.notes !== "string") return fail("VALIDATION_ERROR", "A observação deve ser um texto.", 422, "notes");
  const notas = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : null;
  if (notas && notas.length > 500) return fail("VALIDATION_ERROR", "A observação pode ter até 500 caracteres.", 422, "notes");

  // Conta de outro tenant não existe para o client escopado: 404, no campo da conta.
  const origem = await db.bankAccount.findFirst({ where: { id: deId }, select: { archived_at: true } });
  if (!origem) return fail("NOT_FOUND", "Conta de origem não encontrada.", 404, "from_bank_account_id");
  const destino = await db.bankAccount.findFirst({ where: { id: paraId }, select: { archived_at: true } });
  if (!destino) return fail("NOT_FOUND", "Conta de destino não encontrada.", 404, "to_bank_account_id");
  if (destino.archived_at) return fail("VALIDATION_ERROR", "Escolha uma conta ativa para receber.", 422, "to_bank_account_id");

  try {
    const r = await runSerializableTenantTransaction(db, async (tx) => {
      const empresas = await empresasDasContas(tx, deId, paraId);
      if (!empresas.ok) throw new RecusaCaixa(empresas);
      const { de, para } = empresas.data;
      const t = await gravarTransferenciaNaTx(tx, ator, {
        chave,
        origem: { gerenciaId: null, contaId: deId },
        destino: { gerenciaId: null, contaId: paraId },
        valorCent,
        notas,
        comprovante,
        tarifaCent,
        feeEstablishmentId: input.fee_establishment_id,
        confirmarSaldoNegativo: input.confirmar_saldo_negativo,
        historico: null,
      });
      const contas = await tx.bankAccount.findMany({ where: { id: { in: [deId, paraId] } }, select: { id: true, name: true } });
      const nomeDe = contas.find((c) => c.id === deId)?.name ?? "";
      const nomePara = contas.find((c) => c.id === paraId)?.name ?? "";
      await registrarNoHistorico(tx, ator, {
        action: "entre_empresas.transferir",
        target_type: "caixa",
        target_id: t.id,
        summary: `Transferiu ${dinheiro(valorCent / 100)} da ${de.name} (conta ${nomeDe}) para a ${para.name} (conta ${nomePara}), ${
          input.obrigacao_de_devolver ? `com obrigação de devolver em ${parcelas.length} ${parcelas.length === 1 ? "parcela" : "parcelas"}` : "sem obrigação de devolver"
        }${comprovante ? ` (comprovante ${comprovante})` : ""}`,
      });
      if (input.obrigacao_de_devolver) {
        await gravarTitulosEspelhados(tx, { transferId: t.id, de, para, parcelas, notas, deNome: de.name, paraNome: para.name });
      }
      return viewDaTransferencia(tx, t.id, false);
    });
    return ok(r);
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    if (ehErroUnico(err)) {
      const igual = await jaGravada(db, chave);
      if (igual) return igual;
    }
    throw err;
  }
}

/**
 * Os dois títulos de cada parcela: a receber na empresa de origem, a pagar na de destino. Sem loja (a CHECK do banco
 * exige), no nó de sistema de cada lado, ligados um ao outro pelos dois `emporio_mirror_entry_id`.
 */
async function gravarTitulosEspelhados(
  tx: TenantTransactionClient,
  p: {
    transferId: string;
    de: { id: string };
    para: { id: string };
    parcelas: { due: string; cent: number }[];
    notas: string | null;
    deNome: string;
    paraNome: string;
  },
) {
  const centroReceber = await idDoCentroDeSistema(tx, "entre_empresas_receber");
  const centroPagar = await idDoCentroDeSistema(tx, "entre_empresas_pagar");
  const grupoReceber = randomUUID();
  const grupoPagar = randomUUID();
  const agora = new Date();
  for (let i = 0; i < p.parcelas.length; i++) {
    const parcela = p.parcelas[i];
    const vencimento = new Date(`${parcela.due}T00:00:00Z`);
    const comum = {
      amount: parcela.cent / 100,
      related_module: "emporio" as const,
      related_id: p.transferId,
      occurred_at: agora,
      status: "pending" as const,
      due_date: vencimento,
      establishment_id: null,
      emporio_manual: false,
      emporio_installment_no: i + 1,
      emporio_cash_transfer_id: p.transferId,
    };
    const parcelaTexto = `parcela ${i + 1}/${p.parcelas.length}`;
    const aReceber = await createLinkedEntry(tx, {
      ...comum,
      entry_type: "income",
      category: CATEGORIA_ENTRE_EMPRESAS_RECEBER,
      emporio_cost_center_id: centroReceber,
      emporio_title_group_id: grupoReceber,
      emporio_company_id: p.de.id,
      emporio_counterparty_company_id: p.para.id,
      notes: `Entre empresas, ${parcelaTexto}: a ${p.paraNome} devolve à ${p.deNome}${p.notas ? ` | ${p.notas}` : ""}`,
    });
    const aPagar = await createLinkedEntry(tx, {
      ...comum,
      entry_type: "expense",
      category: CATEGORIA_ENTRE_EMPRESAS_PAGAR,
      emporio_cost_center_id: centroPagar,
      emporio_title_group_id: grupoPagar,
      emporio_company_id: p.para.id,
      emporio_counterparty_company_id: p.de.id,
      notes: `Entre empresas, ${parcelaTexto}: a ${p.paraNome} devolve à ${p.deNome}${p.notas ? ` | ${p.notas}` : ""}`,
    });
    await tx.financialEntry.update({ where: { id: aReceber.id }, data: { emporio_mirror_entry_id: aPagar.id } });
    await tx.financialEntry.update({ where: { id: aPagar.id }, data: { emporio_mirror_entry_id: aReceber.id } });
  }
}

/**
 * C57: estorna a transferência entre empresas. Recusa (`TEM_DEVOLUCAO`) se algum dos títulos tem baixa viva; senão
 * estorna a transferência pelo núcleo do Caixa e cancela os dois títulos de cada parcela. A repetição da mesma chave
 * devolve o mesmo estorno.
 */
export async function estornarTransferenciaEntreEmpresasAction(
  db: TenantPrismaClient,
  ator: Ator,
  transferId: string,
  input: { operation_key: string; reason: string; confirmar_saldo_negativo?: boolean },
): Promise<ActionResult<EstornoEntreEmpresasView>> {
  const neg = await exigir(db, ator, "entre_empresas", "estornar uma transferência entre empresas");
  if (neg) return neg;
  escritaComDataDeHoje(); // o estorno grava na data de hoje; a transferência original não é tocada (§6.7)
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("REASON_REQUIRED", "Diga o motivo do estorno.", 422, "reason");
  if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo deve ter até 300 caracteres.", 422, "reason");
  const chave = typeof input?.operation_key === "string" ? input.operation_key.trim() : "";
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const alvo =
    typeof transferId === "string" && transferId
      ? await db.cashTransfer.findFirst({
          where: { id: transferId },
          select: { id: true, from_bank_account_id: true, to_bank_account_id: true, reversed_at: true },
        })
      : null;
  if (!alvo || !(await transferenciaEhEntreEmpresas(db, alvo))) {
    return fail("NOT_FOUND", "Transferência entre empresas não encontrada.", 404, "id");
  }
  // A transferência de uma devolução tem baixas penduradas nos movimentos: só se desfaz estornando a devolução.
  if ((await baixasDaDevolucao(db, alvo.id)).length > 0) {
    return fail("E_DEVOLUCAO", MOTIVO_DEVOLUCAO_NAO_ESTORNA, 409, "id");
  }

  const repetida = async (): Promise<ActionResult<EstornoEntreEmpresasView> | null> => {
    const usada = await db.cashTransfer.findFirst({ where: { reversed_operation_key: chave }, select: { id: true } });
    if (!usada) return null;
    return usada.id === alvo.id
      ? ok({ transfer_id: alvo.id, replayed: true })
      : fail("CONFLICT", "Essa chave de operação já foi usada em outro estorno.", 409, "operation_key");
  };
  const igual = await repetida();
  if (igual) return igual;
  if (alvo.reversed_at) return fail("TRANSFER_ALREADY_REVERSED", "Essa transferência já foi estornada.", 409);

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      // Só para o nome das empresas no Histórico: o estorno vale mesmo se a empresa de uma conta mudou depois.
      const empresas = await empresasDasContas(tx, alvo.from_bank_account_id as string, alvo.to_bank_account_id as string);
      const titulos = await tx.financialEntry.findMany({
        where: { emporio_cash_transfer_id: alvo.id },
        select: { id: true, status: true, notes: true },
      });
      for (const t of titulos) {
        if (t.status !== "cancelled" && (await temBaixaViva(tx, t.id))) {
          throw new RecusaCaixa(fail("TEM_DEVOLUCAO", "Estorne as devoluções e os encontros de contas antes.", 409));
        }
      }
      const nomes = empresas.ok ? `${empresas.data.de.name} e ${empresas.data.para.name}` : "as duas empresas";
      const estornada = await gravarEstornoDeTransferenciaNaTx(tx, ator, {
        alvoId: alvo.id,
        motivo,
        chave,
        confirmarSaldoNegativo: input.confirmar_saldo_negativo,
        historico: null,
      });
      await registrarNoHistorico(tx, ator, {
        action: "entre_empresas.estornar_transferencia",
        target_type: "caixa",
        target_id: alvo.id,
        summary: `Estornou a transferência de ${dinheiro((decToNum(estornada.amount) ?? 0))} entre ${nomes}${estornada.fee_entry_id ? " e a tarifa dela" : ""}${
          titulos.length > 0 ? `, cancelando os ${titulos.length} títulos` : ""
        }: ${motivo}`,
      });
      const nota = `Cancelado: estorno da transferência (${motivo})`;
      for (const t of titulos) {
        if (t.status === "cancelled") continue;
        await tx.financialEntry.update({
          where: { id: t.id },
          data: { status: "cancelled", notes: t.notes ? `${t.notes} | ${nota}` : nota, updated_by_user_id: ator.id },
        });
      }
    });
    return ok({ transfer_id: alvo.id, replayed: false });
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    if (ehErroUnico(err)) {
      const outra = await repetida();
      if (outra) return outra;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Task 3 (C56, C57 segunda parte): devolver e estornar a devolução
// ---------------------------------------------------------------------------------------------------------------------

export type DevolverEntreEmpresasInput = {
  operation_key: string;
  /** O título a pagar (da empresa que deve). O espelho a receber baixa junto, com o mesmo valor e a mesma data. */
  payable_entry_id: string;
  amount: number;
  from_bank_account_id: string;
  to_bank_account_id: string;
  occurred_on?: string;
  confirmar_saldo_negativo?: boolean;
};

export type DevolucaoEntreEmpresasView = {
  transfer_id: string;
  payable_payment_id: string;
  receivable_payment_id: string;
  replayed: boolean;
};

/**
 * As baixas que uma transferência de devolução carrega: cada movimento original da transferência leva a sua baixa
 * (a saída da conta de quem deve leva a baixa do a pagar, a entrada da conta de quem recebe leva a do a receber).
 * Vazio quando a transferência não é uma devolução.
 */
async function baixasDaDevolucao(
  leitor: TenantPrismaClient | TenantTransactionClient,
  transferId: string,
): Promise<{ payment_id: string; entry_id: string; entry_type: string }[]> {
  const movs = await (leitor as TenantTransactionClient).cashMovement.findMany({
    where: { cash_transfer_id: transferId, origin: "transferencia", reverses_movement_id: null, financial_payment_id: { not: null } },
    select: { financial_payment: { select: { id: true, entry_id: true, entry: { select: { entry_type: true } } } } },
  });
  return movs.flatMap((m) =>
    m.financial_payment ? [{ payment_id: m.financial_payment.id, entry_id: m.financial_payment.entry_id, entry_type: m.financial_payment.entry.entry_type }] : [],
  );
}

async function devolucaoGravada(
  db: TenantPrismaClient,
  chave: string,
  payableEntryId: string | null,
): Promise<ActionResult<DevolucaoEntreEmpresasView> | null> {
  const t = await db.cashTransfer.findFirst({ where: { operation_key: chave }, select: { id: true } });
  if (!t) return null;
  const baixas = await baixasDaDevolucao(db, t.id);
  const pagar = baixas.find((b) => b.entry_type === "expense");
  const receber = baixas.find((b) => b.entry_type === "income");
  if (!pagar || !receber || (payableEntryId !== null && pagar.entry_id !== payableEntryId)) {
    return fail("CONFLICT", "Essa chave de operação já foi usada em outra operação.", 409, "operation_key");
  }
  return ok({ transfer_id: t.id, payable_payment_id: pagar.payment_id, receivable_payment_id: receber.payment_id, replayed: true });
}

/**
 * C56: devolve (parte de) um empréstimo entre empresas. O dinheiro anda da conta de quem deve para a de quem
 * emprestou, por uma transferência entre empresas comum (mesmo núcleo do Caixa), e as duas baixas (a pagar e o espelho
 * a receber) nascem na mesma transação, com o mesmo valor e a mesma data, ligadas aos dois movimentos. O pago nunca é
 * gravado: é a soma das baixas. Só Dono e Financeiro.
 */
export async function devolverEntreEmpresasAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: DevolverEntreEmpresasInput,
): Promise<ActionResult<DevolucaoEntreEmpresasView>> {
  const neg = await exigir(db, ator, "entre_empresas", "devolver dinheiro entre empresas");
  if (neg) return neg;
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  const pagarId = idOuNulo(input.payable_entry_id);

  const gravada = await devolucaoGravada(db, chave, pagarId);
  if (gravada) return gravada;

  if (!pagarId) return fail("VALIDATION_ERROR", "Diga qual título a pagar está sendo devolvido.", 422, "payable_entry_id");
  const deId = idOuNulo(input.from_bank_account_id);
  const paraId = idOuNulo(input.to_bank_account_id);
  if (!deId) return fail("VALIDATION_ERROR", "Diga de qual conta sai o dinheiro.", 422, "from_bank_account_id");
  if (!paraId) return fail("VALIDATION_ERROR", "Diga para qual conta vai o dinheiro.", 422, "to_bank_account_id");
  if (deId === paraId) return fail("VALIDATION_ERROR", "A origem e o destino precisam ser diferentes.", 422, "to_bank_account_id");
  if (!numero(input.amount) || centavos(input.amount) <= 0 || input.amount > 9999999999.99) {
    return fail("VALIDATION_ERROR", "O valor da devolução deve ser maior que zero.", 422, "amount");
  }
  const valorCent = centavos(input.amount);
  const data = await lerDataDaBaixaDoAtor(db, ator, input.occurred_on ?? null, "occurred_on");
  if (!data.ok) return data;
  if (data.data.dia.getTime() > hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "A devolução não pode ter data futura.", 422, "occurred_on");
  }
  const instante = data.data.instante(new Date());

  try {
    const r = await runSerializableTenantTransaction(db, async (tx) => {
      const aPagar = await tx.financialEntry.findFirst({
        where: { id: pagarId },
        select: {
          id: true,
          entry_type: true,
          amount: true,
          status: true,
          emporio_company_id: true,
          emporio_counterparty_company_id: true,
          emporio_mirror_entry_id: true,
          emporio_cash_transfer_id: true,
        },
      });
      if (!aPagar) throw new RecusaCaixa(fail("NOT_FOUND", "Título a pagar não encontrado.", 404, "payable_entry_id"));
      if (aPagar.entry_type !== "expense" || !aPagar.emporio_counterparty_company_id || !aPagar.emporio_mirror_entry_id) {
        throw new RecusaCaixa(
          fail("NAO_ENTRE_EMPRESAS", "Este título não é um a pagar entre empresas: escolha o título da devolução.", 422, "payable_entry_id"),
        );
      }
      if (aPagar.status === "cancelled") {
        throw new RecusaCaixa(fail("ENTRY_CANCELED", "Esse título foi cancelado: não há o que devolver.", 409, "payable_entry_id"));
      }
      // C107: a transferência e as duas baixas caem em `occurred_on`, nas duas empresas do par (a que deve e a que
      // recebe). Vem antes das outras datas: um mês fechado recusa primeiro, seja qual for o dia do empréstimo.
      const fechado = await guardaDoPeriodo(
        tx,
        [...new Set([aPagar.emporio_company_id, aPagar.emporio_counterparty_company_id])].flatMap((companyId) =>
          companyId ? [{ companyId, data: instante, tipo: "financeiro" as const, field: "occurred_on" }] : [],
        ),
      );
      if (!fechado.ok) throw new RecusaCaixa(fechado);
      // Não se devolve antes de o dinheiro ter sido emprestado: o dia da devolução não é anterior ao da transferência.
      const emprestimo = aPagar.emporio_cash_transfer_id
        ? await tx.cashTransfer.findFirst({ where: { id: aPagar.emporio_cash_transfer_id }, select: { created_at: true } })
        : null;
      if (emprestimo && data.data.dia.getTime() < hojeEmBrasilia(emprestimo.created_at).getTime()) {
        throw new RecusaCaixa(
          fail("VALIDATION_ERROR", "A devolução não pode ter data anterior à do empréstimo.", 422, "occurred_on"),
        );
      }
      const aReceber = await tx.financialEntry.findFirst({
        where: { id: aPagar.emporio_mirror_entry_id },
        select: { id: true, amount: true, status: true, emporio_company_id: true },
      });
      if (!aReceber || aReceber.status === "cancelled") {
        throw new RecusaCaixa(fail("CONFLICT", "O título espelho não está disponível: confira a transferência.", 409, "payable_entry_id"));
      }
      const baixasPagar = await tx.financialPayment.findMany({ where: { entry_id: aPagar.id }, select: { amount: true } });
      const baixasReceber = await tx.financialPayment.findMany({ where: { entry_id: aReceber.id }, select: { amount: true } });
      const pagoPagar = pagoLiquido(baixasPagar);
      const pagoReceber = pagoLiquido(baixasReceber);
      const abertoCent = Math.min(
        centavos(decToNum(aPagar.amount) ?? 0) - centavos(pagoPagar),
        centavos(decToNum(aReceber.amount) ?? 0) - centavos(pagoReceber),
      );
      if (valorCent > abertoCent) {
        throw new RecusaCaixa(
          fail(
            "AMOUNT_EXCEEDS_OPEN",
            abertoCent > 0 ? `O valor passa do que falta devolver: faltam ${dinheiro(abertoCent / 100)}.` : "Esse título já foi devolvido por inteiro.",
            422,
            "amount",
          ),
        );
      }

      const contas = await tx.bankAccount.findMany({ where: { id: { in: [deId, paraId] } }, select: { id: true, company_id: true, archived_at: true } });
      const de = contas.find((c) => c.id === deId);
      const para = contas.find((c) => c.id === paraId);
      if (!de) throw new RecusaCaixa(fail("NOT_FOUND", "Conta de saída não encontrada.", 404, "from_bank_account_id"));
      if (!para) throw new RecusaCaixa(fail("NOT_FOUND", "Conta de entrada não encontrada.", 404, "to_bank_account_id"));
      if (para.archived_at) throw new RecusaCaixa(fail("VALIDATION_ERROR", "Escolha uma conta ativa para receber.", 422, "to_bank_account_id"));
      const unica = await empresaUnica(tx as unknown as Prisma.TransactionClient);
      if ((de.company_id ?? unica) !== aPagar.emporio_company_id) {
        throw new RecusaCaixa(
          fail("VALIDATION_ERROR", "A conta de saída precisa ser da empresa que deve: escolha uma conta dela.", 422, "from_bank_account_id"),
        );
      }
      if ((para.company_id ?? unica) !== aReceber.emporio_company_id) {
        throw new RecusaCaixa(
          fail("VALIDATION_ERROR", "A conta de entrada precisa ser da empresa que recebe a devolução: escolha uma conta dela.", 422, "to_bank_account_id"),
        );
      }

      const t = await gravarTransferenciaNaTx(tx, ator, {
        chave,
        origem: { gerenciaId: null, contaId: deId },
        destino: { gerenciaId: null, contaId: paraId },
        valorCent,
        notas: "Devolução entre empresas",
        comprovante: null,
        tarifaCent: 0,
        confirmarSaldoNegativo: input.confirmar_saldo_negativo,
        instante,
        historico: null,
      });

      const novaBaixa = (entryId: string) =>
        tx.financialPayment.create({
          data: scoped({
            entry_id: entryId,
            amount: valorCent / 100,
            paid_at: instante,
            method: "transferencia" as const,
            notes: "Devolução entre empresas",
            created_by_user_id: ator.id,
          }),
        });
      const baixaPagar = await novaBaixa(aPagar.id);
      const baixaReceber = await novaBaixa(aReceber.id);
      const movs = await tx.cashMovement.findMany({
        where: { cash_transfer_id: t.id, origin: "transferencia", reverses_movement_id: null },
        select: { id: true, direction: true },
      });
      for (const m of movs) {
        await tx.cashMovement.update({
          where: { id: m.id },
          data: { financial_payment_id: m.direction === "saida" ? baixaPagar.id : baixaReceber.id },
        });
      }
      for (const [titulo, pago] of [
        [aPagar, pagoPagar],
        [aReceber, pagoReceber],
      ] as const) {
        if (situacaoDoTitulo(decToNum(titulo.amount) ?? 0, pago + valorCent / 100) === "liquidada") {
          await tx.financialEntry.update({ where: { id: titulo.id }, data: { status: "paid", paid_at: instante } });
        }
      }

      const empresas = await tx.emporioCompany.findMany({
        where: { id: { in: [aPagar.emporio_company_id as string, aReceber.emporio_company_id as string] } },
        select: { id: true, name: true },
      });
      const nome = (id: string | null) => empresas.find((e) => e.id === id)?.name ?? "";
      await registrarNoHistorico(tx, ator, {
        action: "entre_empresas.devolver",
        target_type: "caixa",
        target_id: t.id,
        summary: `Devolveu ${dinheiro(valorCent / 100)} da ${nome(aPagar.emporio_company_id)} para a ${nome(aReceber.emporio_company_id)}, baixando os dois títulos`,
      });
      return { transfer_id: t.id, payable_payment_id: baixaPagar.id, receivable_payment_id: baixaReceber.id, replayed: false };
    });
    return ok(r);
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    if (ehErroUnico(err)) {
      const igual = await devolucaoGravada(db, chave, pagarId);
      if (igual) return igual;
    }
    throw err;
  }
}

/**
 * C57 (segunda parte): estorna uma devolução. O dinheiro volta pelos movimentos inversos do estorno da transferência
 * (mesmo núcleo do Caixa), e as duas baixas ganham a baixa negativa, reabrindo os dois títulos pela soma. O estorno
 * genérico de baixa segue recusando essas baixas: este é o único caminho. A mesma chave devolve o mesmo estorno.
 */
export async function estornarDevolucaoEntreEmpresasAction(
  db: TenantPrismaClient,
  ator: Ator,
  transferId: string,
  input: { operation_key: string; reason: string; confirmar_saldo_negativo?: boolean },
): Promise<ActionResult<EstornoEntreEmpresasView>> {
  const neg = await exigir(db, ator, "entre_empresas", "estornar uma devolução entre empresas");
  if (neg) return neg;
  escritaComDataDeHoje(); // o estorno e as baixas negativas gravam hoje (guarda financeira em `executarEstornos`, e também a do resultado no mês do estorno quando a baixa desfaz juros, multa ou desconto, C148); a devolução original não é tocada (§6.7)
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("REASON_REQUIRED", "Diga o motivo do estorno.", 422, "reason");
  if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo deve ter até 300 caracteres.", 422, "reason");
  const chave = typeof input?.operation_key === "string" ? input.operation_key.trim() : "";
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const alvo =
    typeof transferId === "string" && transferId
      ? await db.cashTransfer.findFirst({ where: { id: transferId }, select: { id: true, reversed_at: true } })
      : null;
  if (!alvo || (await baixasDaDevolucao(db, alvo.id)).length === 0) {
    return fail("NOT_FOUND", "Devolução entre empresas não encontrada.", 404, "id");
  }

  const repetida = async (): Promise<ActionResult<EstornoEntreEmpresasView> | null> => {
    const usada = await db.cashTransfer.findFirst({ where: { reversed_operation_key: chave }, select: { id: true } });
    if (!usada) return null;
    return usada.id === alvo.id
      ? ok({ transfer_id: alvo.id, replayed: true })
      : fail("CONFLICT", "Essa chave de operação já foi usada em outro estorno.", 409, "operation_key");
  };
  const igual = await repetida();
  if (igual) return igual;
  if (alvo.reversed_at) return fail("TRANSFER_ALREADY_REVERSED", "Essa devolução já foi estornada.", 409);

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const baixas = await baixasDaDevolucao(tx, alvo.id);
      const estornada = await gravarEstornoDeTransferenciaNaTx(tx, ator, {
        alvoId: alvo.id,
        motivo,
        chave,
        confirmarSaldoNegativo: input.confirmar_saldo_negativo,
        historico: null,
      });
      for (const b of baixas) {
        const r = await estornarBaixaSemDinheiroNaTransacao(tx, ator, b.payment_id, motivo, `${chave}:${b.entry_type === "expense" ? "pagar" : "receber"}`);
        if (!r.ok) throw new RecusaCaixa(r);
      }
      await registrarNoHistorico(tx, ator, {
        action: "entre_empresas.estornar_devolucao",
        target_type: "caixa",
        target_id: alvo.id,
        summary: `Estornou a devolução de ${dinheiro(decToNum(estornada.amount) ?? 0)}, reabrindo os dois títulos: ${motivo}`,
      });
    });
    return ok({ transfer_id: alvo.id, replayed: false });
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    if (ehErroUnico(err)) {
      const outra = await repetida();
      if (outra) return outra;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// C59: a posição entre empresas (RF-FIN-018)
// ---------------------------------------------------------------------------

export type TotaisDaPosicao = { original: number; settled: number; open: number; overdue: number };

export type TituloDaPosicao = {
  entry_id: string;
  direction: "receber" | "pagar";
  installment_no: number | null;
  due_date: string | null;
  amount: number;
  open: number;
  /** `offset_number`: o número do encontro de contas, quando a baixa (ou o estorno dela) é de um encontro. */
  payments: { id: string; amount: number; paid_at: string; reversed: boolean; offset_number: number | null }[];
};

export type ParDaPosicao = {
  company: { id: string; name: string };
  counterparty: { id: string; name: string };
  rights: TotaisDaPosicao;
  obligations: TotaisDaPosicao;
  /** Direitos em aberto menos obrigações em aberto. Os dois lados nunca se compensam nos totais. */
  net: number;
  titles: TituloDaPosicao[];
};

export type PosicaoEntreEmpresasView = { today: string; until: string; company_id: string | null; pairs: ParDaPosicao[] };

/**
 * C59: um par por (empresa, contraparte), com direitos (a receber) e obrigações (a pagar) entre empresas. O aberto é
 * sempre o valor menos a soma das baixas (o estorno é baixa negativa); nada é gravado. Vencido é o aberto com vencimento
 * antes de `ate` (padrão: hoje em Brasília). Título cancelado fica de fora. Nunca compensa um lado com o outro.
 */
export async function lerPosicaoEntreEmpresasAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id?: string; ate?: string } = {},
): Promise<ActionResult<PosicaoEntreEmpresasView>> {
  const neg = await exigirUma(db, ator, ["entre_empresas", "dinheiro"], "ver a posição entre empresas");
  if (neg) return neg;
  const hojeTxt = hojeEmBrasilia().toISOString().slice(0, 10);
  const ate = typeof input?.ate === "string" && input.ate.trim() ? input.ate.trim() : hojeTxt;
  if (!dataIsoValida(ate)) return fail("VALIDATION_ERROR", "Informe a data (AAAA-MM-DD).", 422, "ate");
  const empresaId = typeof input?.company_id === "string" && input.company_id.trim() ? input.company_id.trim() : null;
  if (empresaId && !(await db.emporioCompany.findFirst({ where: { id: empresaId }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  }

  const titulos = await db.financialEntry.findMany({
    where: {
      emporio_counterparty_company_id: { not: null },
      emporio_company_id: empresaId ?? { not: null },
      status: { not: "cancelled" },
    },
    select: {
      id: true,
      entry_type: true,
      amount: true,
      due_date: true,
      emporio_installment_no: true,
      emporio_company_id: true,
      emporio_counterparty_company_id: true,
      payments: {
        select: {
          id: true,
          amount: true,
          paid_at: true,
          reversed_at: true,
          settlement: { select: { offset: { select: { number: true } } } },
          reverses_payment: { select: { settlement: { select: { offset: { select: { number: true } } } } } },
        },
        orderBy: [{ paid_at: "asc" }, { id: "asc" }],
      },
    },
    orderBy: [{ due_date: "asc" }, { emporio_installment_no: "asc" }, { id: "asc" }],
  });

  const ids = [...new Set(titulos.flatMap((t) => [t.emporio_company_id, t.emporio_counterparty_company_id]).filter((x): x is string => !!x))];
  const empresas = ids.length ? await db.emporioCompany.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const nome = (id: string) => ({ id, name: empresas.find((e) => e.id === id)?.name ?? "" });

  type Acc = { original: number; settled: number; open: number; overdue: number };
  const zero = (): Acc => ({ original: 0, settled: 0, open: 0, overdue: 0 });
  const grupos = new Map<string, { company: string; counterparty: string; rights: Acc; obligations: Acc; titles: TituloDaPosicao[] }>();
  for (const t of titulos) {
    const empresa = t.emporio_company_id as string;
    const contra = t.emporio_counterparty_company_id as string;
    const k = `${empresa}|${contra}`;
    const g = grupos.get(k) ?? { company: empresa, counterparty: contra, rights: zero(), obligations: zero(), titles: [] };
    grupos.set(k, g);
    const original = centavos(decToNum(t.amount) ?? 0);
    const pago = centavos(pagoLiquido(t.payments));
    const aberto = original - pago;
    const vencimento = t.due_date ? t.due_date.toISOString().slice(0, 10) : null;
    const lado = t.entry_type === "income" ? g.rights : g.obligations;
    lado.original += original;
    lado.settled += pago;
    lado.open += aberto;
    if (aberto > 0 && vencimento !== null && vencimento < ate) lado.overdue += aberto;
    g.titles.push({
      entry_id: t.id,
      direction: t.entry_type === "income" ? "receber" : "pagar",
      installment_no: t.emporio_installment_no ?? null,
      due_date: vencimento,
      amount: original / 100,
      open: aberto / 100,
      payments: t.payments.map((p) => ({
        id: p.id,
        amount: decToNum(p.amount) ?? 0,
        paid_at: p.paid_at.toISOString(),
        reversed: p.reversed_at !== null,
        offset_number: p.settlement?.offset?.number ?? p.reverses_payment?.settlement?.offset?.number ?? null,
      })),
    });
  }
  const view = (a: Acc): TotaisDaPosicao => ({ original: a.original / 100, settled: a.settled / 100, open: a.open / 100, overdue: a.overdue / 100 });
  const pairs = [...grupos.values()]
    .map((g): ParDaPosicao => ({
      company: nome(g.company),
      counterparty: nome(g.counterparty),
      rights: view(g.rights),
      obligations: view(g.obligations),
      net: (g.rights.open - g.obligations.open) / 100,
      titles: g.titles,
    }))
    .sort((a, b) => a.company.name.localeCompare(b.company.name, "pt-BR") || a.counterparty.name.localeCompare(b.counterparty.name, "pt-BR"));
  return ok({ today: hojeTxt, until: ate, company_id: empresaId, pairs });
}
