import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { exigir } from "@/lib/emporio/papel";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { decToNum } from "@/lib/serialize";
import { idDoCentroDeSistema, empresaUnica } from "@/lib/emporio/estrutura";
import { temBaixaViva } from "@/lib/emporio/baixas";
import { createLinkedEntry, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import {
  RecusaCaixa,
  gravarEstornoDeTransferenciaNaTx,
  gravarTransferenciaNaTx,
  transferenciaEhEntreEmpresas,
} from "@/lib/actions/emporio-caixa";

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
          throw new RecusaCaixa(fail("TEM_DEVOLUCAO", "Estorne as devoluções antes.", 409));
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
