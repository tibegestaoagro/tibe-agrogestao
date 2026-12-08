import { encontroVivoDosTitulos, recusaTemEncontro } from "@/lib/emporio/encontro-trava";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { exigirUma } from "@/lib/emporio/papel";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { guardaDoPeriodo } from "@/lib/emporio/fechamento";
import { efeitosEconomicosDosLancamentos } from "@/lib/emporio/entra-na-dre";
import { createLinkedEntry, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { exigirFolhaAtiva } from "@/lib/actions/emporio-centros-de-custo";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { acharLojaParaEscrita } from "@/lib/actions/emporio-estoque";
import { temBaixaViva } from "@/lib/emporio/baixas";
import { NOTA_ARQUIVADA, NOTA_VOLTOU_DO_ARQUIVO, NAO_ARQUIVADA, juntarNota, motivoDoArquivamento } from "@/lib/emporio/arquivo-de-conta";

/**
 * Meu Empório, Documento Mestre 2b-2 (RF-FIN-008, C15, C16, C17, C21): a conta a receber manual.
 *
 * Cada parcela é um `FinancialEntry` de receita do Empório com o mesmo `emporio_title_group_id`. O devedor é um
 * cliente do Empório OU um nome livre (C15). Ela entra em A receber, na ficha e no limite do cliente (C16), e fica
 * fora do Resultado da Loja (C17). Validação em TypeScript puro: o agente do WhatsApp não passa pelo Zod da rota.
 */

export const CATEGORIA_RECEBER_AVULSA = "Conta a receber avulsa";

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const arred2 = (n: number) => centavos(n) / 100;
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const idOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const diaIso = (d: Date) => d.toISOString().slice(0, 10);

export class RecusaReceber extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa da conta a receber");
  }
}

export type ParcelaDaContaAReceber = { amount: number; due_date: Date };

export type CriarContaAReceberInput = {
  establishment_id: string;
  customer_id?: string | null;
  other_name?: string | null;
  /** A folha de receita da conta. */
  cost_center_id: string;
  description: string;
  amount: number;
  issued_on: Date;
  /** C21: o número do documento (contrato, nota, recibo), até 60 caracteres. */
  document?: string | null;
  notes?: string | null;
  parcelas: ParcelaDaContaAReceber[];
  /** Lançamento direto (C18): só a Task 8 liga; a conta a receber comum nasce sem. */
  emporio_direct?: boolean;
};

export type ContaAReceberCriadaView = {
  group_id: string;
  entries: { id: string; installment_no: number; amount: number; due_date: string }[];
};

type LojaDaConta = { id: string; name: string };

/**
 * O devedor da conta a receber (C15): um cliente ativo do Empório OU um nome livre de "Outros", e não os dois.
 * Serve à conta avulsa e ao recorrente a receber (C42). A recusa cai no campo `customer_id`.
 */
export async function lerDevedor(
  tx: Pick<TenantTransactionClient, "emporioCustomer">,
  input: { customer_id?: unknown; other_name?: unknown },
): Promise<ActionResult<{ customerId: string | null; otherName: string }>> {
  const customerId = idOuNulo(input.customer_id);
  const otherName = texto(input.other_name);
  if (input.other_name != null && otherName.length > 200) {
    return fail("VALIDATION_ERROR", "O nome pode ter até 200 caracteres.", 422, "customer_id");
  }
  if ((customerId && otherName) || (!customerId && !otherName)) {
    return fail("VALIDATION_ERROR", "Escolha um cliente ou informe um nome de Outros, e não os dois.", 422, "customer_id");
  }
  if (customerId) {
    const c = await tx.emporioCustomer.findFirst({ where: { id: customerId }, select: { id: true, archived_at: true, system_key: true } });
    if (!c || c.archived_at || c.system_key === "consumidor_final") {
      return fail("VALIDATION_ERROR", "Escolha um cliente ativo.", 422, "customer_id");
    }
  }
  return ok({ customerId, otherName });
}

export type EntradaAReceber = {
  loja_id: string;
  customer_id: string | null;
  other_name: string;
  cost_center_id: string;
  description: string;
  amount: number;
  due_date: Date;
  issued_on: Date;
  group_id: string;
  installment_no: number;
  document?: string | null;
  notes?: string | null;
  emporio_direct?: boolean;
};

/** Grava UMA parcela de conta a receber avulsa (sem validar): a conta manual e a ocorrência do recorrente passam por aqui. */
export async function criarEntradaAReceber(tx: TenantTransactionClient, e: EntradaAReceber) {
  return createLinkedEntry(tx, {
    entry_type: "income",
    category: CATEGORIA_RECEBER_AVULSA,
    amount: arred2(e.amount),
    related_module: "emporio",
    related_id: e.loja_id,
    occurred_at: new Date(),
    status: "pending",
    due_date: e.due_date,
    establishment_id: e.loja_id,
    emporio_customer_id: e.customer_id,
    emporio_other_name: e.customer_id ? null : e.other_name,
    emporio_manual: true,
    emporio_manual_description: e.description,
    emporio_cost_center_id: e.cost_center_id,
    emporio_title_group_id: e.group_id,
    emporio_installment_no: e.installment_no,
    emporio_document: e.document || null,
    emporio_issued_on: e.issued_on,
    emporio_direct: e.emporio_direct === true,
    notes: e.notes || null,
  });
}

/**
 * O núcleo, dentro da transação do chamador: valida tudo ANTES de gravar (uma recusa devolvida não deixa rastro)
 * e grava as parcelas e o Histórico. A permissão e a loja são do chamador.
 */
export async function criarContaAReceberNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  input: CriarContaAReceberInput,
  loja: LojaDaConta,
): Promise<ActionResult<ContaAReceberCriadaView>> {
  const description = texto(input?.description);
  if (!description || description.length > 200) return fail("VALIDATION_ERROR", "Informe uma descrição com até 200 caracteres.", 422, "description");
  if (!numero(input.amount) || arred2(input.amount) <= 0 || input.amount > 9999999999.99) {
    return fail("VALIDATION_ERROR", "Informe um valor positivo válido.", 422, "amount");
  }
  if (!dataValida(input.issued_on)) return fail("VALIDATION_ERROR", "Informe uma data de emissão válida.", 422, "issued_on");
  const document = texto(input.document);
  if (document.length > 60) return fail("VALIDATION_ERROR", "O número do documento pode ter até 60 caracteres.", 422, "document");
  const notes = texto(input.notes);
  if (notes.length > 500) return fail("VALIDATION_ERROR", "A observação pode ter até 500 caracteres.", 422, "notes");

  const devedor = await lerDevedor(tx, input);
  if (!devedor.ok) return devedor;
  const { customerId, otherName } = devedor.data;

  const centroId = idOuNulo(input.cost_center_id);
  if (!centroId) return fail("VALIDATION_ERROR", "Escolha o centro de custo.", 422, "cost_center_id");
  const recusaDoCentro = await exigirFolhaAtiva(tx as unknown as Prisma.TransactionClient, centroId, "receita");
  if (recusaDoCentro) return recusaDoCentro;

  if (!Array.isArray(input.parcelas) || input.parcelas.length < 1 || input.parcelas.length > 60) {
    return fail("VALIDATION_ERROR", "Informe de 1 a 60 parcelas.", 422, "parcelas");
  }
  let somaCent = 0;
  for (const p of input.parcelas) {
    if (!numero(p?.amount) || centavos(p.amount) <= 0) {
      return fail("VALIDATION_ERROR", "Cada parcela precisa de um valor positivo.", 422, "parcelas");
    }
    if (!dataValida(p.due_date)) return fail("VALIDATION_ERROR", "Cada parcela precisa de um vencimento válido.", 422, "parcelas");
    if (diaIso(p.due_date) < diaIso(input.issued_on)) {
      return fail("VALIDATION_ERROR", "O vencimento de uma parcela não pode ser antes da emissão.", 422, "parcelas");
    }
    somaCent += centavos(p.amount);
  }
  if (somaCent !== centavos(input.amount)) {
    return fail(
      "TOTAL_MISMATCH",
      `As parcelas somam ${dinheiro(somaCent / 100)}, e a conta é de ${dinheiro(arred2(input.amount))}. Confira os valores.`,
      422,
      "parcelas",
    );
  }

  const groupId = randomUUID();
  const entries: ContaAReceberCriadaView["entries"] = [];
  for (let i = 0; i < input.parcelas.length; i++) {
    const p = input.parcelas[i];
    const e = await criarEntradaAReceber(tx, {
      loja_id: loja.id,
      customer_id: customerId,
      other_name: otherName,
      cost_center_id: centroId,
      description,
      amount: p.amount,
      due_date: p.due_date,
      issued_on: input.issued_on,
      group_id: groupId,
      installment_no: i + 1,
      document,
      notes,
      emporio_direct: input.emporio_direct,
    });
    entries.push({ id: e.id, installment_no: i + 1, amount: arred2(p.amount), due_date: p.due_date.toISOString() });
  }
  await registrarNoHistorico(tx, ator, {
    action: "receber.avulsa.criar",
    establishment_id: loja.id,
    target_type: "receber",
    target_id: entries[0].id,
    summary: `Criou a conta a receber ${description} (${dinheiro(arred2(input.amount))} em ${entries.length} ${entries.length === 1 ? "parcela" : "parcelas"}) na ${loja.name}`,
  });
  return ok({ group_id: groupId, entries });
}

export async function criarContaAReceberAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarContaAReceberInput,
): Promise<ActionResult<ContaAReceberCriadaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas contas a receber da loja");
  if (neg) return neg;
  if (!idOuNulo(input?.establishment_id)) return fail("VALIDATION_ERROR", "Escolha a loja.", 422, "establishment_id");
  const loja = await acharLojaParaEscrita(db, ator, input.establishment_id);
  if (!loja.ok) return { ...loja, field: "establishment_id" };
  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !visiveis.has(loja.data.id)) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  try {
    return await runSerializableTenantTransaction(db, async (tx) => {
      const r = await criarContaAReceberNaTx(tx, ator, input, { id: loja.data.id, name: loja.data.name });
      if (!r.ok) throw new RecusaReceber(r);
      // C147: a DRE conta a receita pelo vencimento; parcela em mês de resultado fechado recusa e desfaz a transação
      // inteira (a guarda lê os títulos já criados, pelo mesmo predicado que a DRE usa).
      const fechado = await guardaDoPeriodo(tx, await efeitosEconomicosDosLancamentos(tx, r.data.entries.map((e) => e.id), "parcelas"));
      if (!fechado.ok) throw new RecusaReceber(fechado);
      return r;
    });
  } catch (err) {
    if (err instanceof RecusaReceber) return err.recusa;
    throw err;
  }
}

export type CancelarContaAReceberInput = { entry_id: string; reason: string; whole_group?: boolean };

export type ContaAReceberCanceladaView = { cancelled_ids: string[]; kept_ids: string[]; archived_at: string };

export async function cancelarContaAReceberAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CancelarContaAReceberInput,
): Promise<ActionResult<ContaAReceberCanceladaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas contas a receber da loja");
  if (neg) return neg;
  const entryId = idOuNulo(input?.entry_id);
  const alvo = entryId
    ? await db.financialEntry.findFirst({
        where: { id: entryId, related_module: "emporio", entry_type: "income", category: CATEGORIA_RECEBER_AVULSA },
        select: { id: true, establishment_id: true },
      })
    : null;
  const visiveis = await lojasDoAtor(db, ator);
  if (!alvo || (visiveis && (!alvo.establishment_id || !visiveis.has(alvo.establishment_id)))) {
    return fail("NOT_FOUND", "Conta a receber não encontrada.", 404, "entry_id");
  }
  const motivo = texto(input.reason);
  if (!motivo) return fail("VALIDATION_ERROR", "Diga o motivo do cancelamento.", 422, "reason");

  try {
    return await runSerializableTenantTransaction(db, async (tx) => {
      const e = await tx.financialEntry.findFirst({
        where: { id: alvo.id },
        select: { id: true, status: true, notes: true, emporio_direct: true, emporio_title_group_id: true, emporio_manual_description: true },
      });
      if (!e) throw new RecusaReceber(fail("NOT_FOUND", "Conta a receber não encontrada.", 404, "entry_id"));
      if (e.emporio_direct) {
        throw new RecusaReceber(fail("DIRECT_ENTRY", "O lançamento direto não se cancela: estorne a baixa dele.", 409, "entry_id"));
      }
      if (e.status === "cancelled") throw new RecusaReceber(fail("ENTRY_CANCELED", "Essa conta já foi cancelada.", 409, "entry_id"));
      const noEncontro = await encontroVivoDosTitulos(tx, [e.id]);
      if (noEncontro) throw new RecusaReceber(recusaTemEncontro(noEncontro.number, "entry_id"));
      if (e.status === "paid" || (await temBaixaViva(tx, e.id))) {
        throw new RecusaReceber(fail("ENTRY_HAS_PAYMENTS", "Esta conta já tem recebimento registrado.", 422, "entry_id"));
      }
      const alvos = [e];
      if (input.whole_group && e.emporio_title_group_id) {
        const irmas = await tx.financialEntry.findMany({
          where: { emporio_title_group_id: e.emporio_title_group_id, id: { not: e.id }, status: "pending", emporio_direct: false },
          select: { id: true, status: true, notes: true, emporio_direct: true, emporio_title_group_id: true, emporio_manual_description: true },
        });
        alvos.push(...irmas);
      }
      const canceladas: string[] = [];
      const mantidas: string[] = [];
      const nota = `${NOTA_ARQUIVADA}${motivo}`;
      const arquivadaEm = new Date();
      const aCancelar: typeof alvos = [];
      for (const a of alvos) {
        if (a.id !== e.id && (await temBaixaViva(tx, a.id))) mantidas.push(a.id);
        else aCancelar.push(a);
      }
      // C147: cancelar tira a receita do mês em que ela vence (a DRE a conta pelo vencimento).
      const fechado = await guardaDoPeriodo(tx, await efeitosEconomicosDosLancamentos(tx, aCancelar.map((a) => a.id), "entry_id"));
      if (!fechado.ok) throw new RecusaReceber(fechado);
      for (const a of aCancelar) {
        await tx.financialEntry.update({
          where: { id: a.id },
          data: { status: "cancelled", emporio_archived_at: arquivadaEm, notes: juntarNota(a.notes, nota), updated_by_user_id: ator.id },
        });
        canceladas.push(a.id);
      }
      await registrarNoHistorico(tx, ator, {
        action: "receber.avulsa.cancelar",
        establishment_id: alvo.establishment_id,
        target_type: "receber",
        target_id: e.id,
        summary: `Arquivou ${canceladas.length === 1 ? "a conta a receber" : `${canceladas.length} parcelas da conta a receber`} ${e.emporio_manual_description ?? ""}: ${motivo}`.replace(/\s+:/, ":"),
      });
      return ok({ cancelled_ids: canceladas, kept_ids: mantidas, archived_at: arquivadaEm.toISOString() });
    });
  } catch (err) {
    if (err instanceof RecusaReceber) return err.recusa;
    throw err;
  }
}

export type ContaAReceberDesarquivadaView = { entry_id: string; status: "pending"; archived_at: null };

/**
 * C169: traz de volta UMA parcela arquivada (as irmãs do grupo continuam arquivadas): volta a `pending`, sem a marca,
 * com a nota "Voltou do arquivo.". Só vale com `emporio_archived_at` preenchido (a cancelada pelo sistema recusa
 * `ENTRY_NOT_ARCHIVED`). Mesma permissão e mesma guarda do período do arquivar.
 */
export async function desarquivarContaAReceberAction(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: string,
): Promise<ActionResult<ContaAReceberDesarquivadaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas contas a receber da loja");
  if (neg) return neg;
  const id = idOuNulo(entryId);
  const alvo = id
    ? await db.financialEntry.findFirst({
        where: { id, related_module: "emporio", entry_type: "income", category: CATEGORIA_RECEBER_AVULSA },
        select: { id: true, establishment_id: true, emporio_direct: true, emporio_manual_description: true },
      })
    : null;
  const visiveis = await lojasDoAtor(db, ator);
  if (!alvo || (visiveis && (!alvo.establishment_id || !visiveis.has(alvo.establishment_id)))) {
    return fail("NOT_FOUND", "Conta a receber não encontrada.", 404, "entry_id");
  }
  if (alvo.emporio_direct) return fail("DIRECT_ENTRY", "O lançamento direto não tem arquivo: estorne a baixa dele.", 409, "entry_id");

  try {
    return await runSerializableTenantTransaction(db, async (tx) => {
      const e = await tx.financialEntry.findFirst({ where: { id: alvo.id }, select: { notes: true, emporio_archived_at: true } });
      if (!e) throw new RecusaReceber(fail("NOT_FOUND", "Conta a receber não encontrada.", 404, "entry_id"));
      if (!e.emporio_archived_at) throw new RecusaReceber(NAO_ARQUIVADA());
      // C147: voltar põe a receita de novo no mês em que ela vence.
      const fechado = await guardaDoPeriodo(tx, await efeitosEconomicosDosLancamentos(tx, [alvo.id], "entry_id", { reabre: true }));
      if (!fechado.ok) throw new RecusaReceber(fechado);
      await tx.financialEntry.update({
        where: { id: alvo.id },
        data: {
          status: "pending",
          emporio_archived_at: null,
          notes: juntarNota(e.notes, NOTA_VOLTOU_DO_ARQUIVO),
          updated_by_user_id: ator.id,
        },
      });
      await registrarNoHistorico(tx, ator, {
        action: "receber.avulsa.desarquivar",
        establishment_id: alvo.establishment_id,
        target_type: "receber",
        target_id: alvo.id,
        summary: `Trouxe de volta do arquivo a conta a receber ${alvo.emporio_manual_description ?? ""}`.trimEnd(),
      });
      return ok({ entry_id: alvo.id, status: "pending" as const, archived_at: null });
    });
  } catch (err) {
    if (err instanceof RecusaReceber) return err.recusa;
    throw err;
  }
}

export type ContaAReceberArquivadaView = {
  entry_id: string;
  group_id: string | null;
  installment_no: number | null;
  description: string | null;
  customer_id: string | null;
  /** O cliente cadastrado ou o nome livre de "Outros". */
  customer_name: string | null;
  establishment_id: string | null;
  establishment_name: string | null;
  amount: number;
  due_date: string | null;
  archived_at: string;
  archive_reason: string | null;
};

/**
 * C170: as contas a receber arquivadas (cancelada com `emporio_archived_at`), da mais recente para a mais antiga.
 * Mesmo recorte de loja e de empresa do A receber (`lojas`, cruzado com o alcance do papel) e mesma permissão do arquivar.
 */
export async function listarContasAReceberArquivadasAction(
  db: TenantPrismaClient,
  ator: Ator,
  filtro: { establishment_id?: string; customer_id?: string; lojas?: Set<string> | null; limit?: number } = {},
): Promise<ActionResult<ContaAReceberArquivadaView[]>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas contas a receber da loja");
  if (neg) return neg;
  const visiveis = await lojasDoAtor(db, ator);
  const lojaId = idOuNulo(filtro?.establishment_id);
  if (lojaId && ((visiveis && !visiveis.has(lojaId)) || (filtro.lojas && !filtro.lojas.has(lojaId)))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const alcance = filtro.lojas ? (visiveis ? [...filtro.lojas].filter((l) => visiveis.has(l)) : [...filtro.lojas]) : visiveis ? [...visiveis] : null;
  const limite = filtro.limit && filtro.limit > 0 ? Math.min(Math.floor(filtro.limit), 5000) : 200;
  const clienteId = idOuNulo(filtro?.customer_id);
  const linhas = await db.financialEntry.findMany({
    where: {
      related_module: "emporio",
      entry_type: "income",
      category: CATEGORIA_RECEBER_AVULSA,
      emporio_direct: false,
      status: "cancelled",
      emporio_archived_at: { not: null },
      ...(lojaId ? { establishment_id: lojaId } : alcance ? { establishment_id: { in: alcance } } : {}),
      ...(clienteId ? { emporio_customer_id: clienteId } : {}),
    },
    include: { establishment: { select: { name: true } }, emporio_customer: { select: { name: true } } },
    orderBy: [{ emporio_archived_at: "desc" }, { created_at: "desc" }],
    take: limite,
  });
  return ok(
    linhas.map((e) => ({
      entry_id: e.id,
      group_id: e.emporio_title_group_id,
      installment_no: e.emporio_installment_no,
      description: e.emporio_manual_description,
      customer_id: e.emporio_customer_id,
      customer_name: e.emporio_customer?.name ?? e.emporio_other_name,
      establishment_id: e.establishment_id,
      establishment_name: e.establishment?.name ?? null,
      amount: Number(e.amount),
      due_date: e.due_date ? diaIso(e.due_date) : null,
      archived_at: (e.emporio_archived_at as Date).toISOString(),
      archive_reason: motivoDoArquivamento(e.notes),
    })),
  );
}
