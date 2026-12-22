import type { TenantPrismaClient } from "@/lib/prisma";
import { scoped } from "@/lib/prisma";
import { delegates } from "@/lib/prisma-delegates";
import { recusaDeContaEmMaquinaVendida } from "@/lib/emporio/maquina";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigir, papelDoEmporio, pode } from "@/lib/emporio/papel";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { resolverTurno } from "@/lib/emporio/turno";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { acharLojaParaEscrita } from "@/lib/actions/emporio-estoque";
import { gravarBaixaDeRecebimentoNaTx, lerDataDaBaixaDoAtor } from "@/lib/actions/emporio-caixa";
import { exigirMesmaEmpresa } from "@/lib/actions/emporio-empresas";
import { criarContaAReceberNaTx } from "@/lib/actions/emporio-receber";
import { gravarContaAvulsaNaTx, validarContaAvulsa, RecusaDespesa, type CriarContaAvulsaInput } from "@/lib/actions/emporio-despesas";
import { estornarBaixaNaTransacao } from "@/lib/actions/emporio-estornos";
import { chaveDaLiquidacaoDeReceber, chavesDaLiquidacao } from "@/lib/emporio/chave-da-liquidacao";
import { empresaDaLoja, guardaDoPeriodo } from "@/lib/emporio/fechamento";
import { efeitosEconomicosDosLancamentos } from "@/lib/emporio/entra-na-dre";

/**
 * Meu Empório, Documento Mestre 2b-2 (RF-FIN-042, C18): o lançamento direto, entrada ou saída de dinheiro que já
 * nasce liquidada. É um título `emporio_direct = true` com a baixa e o movimento de caixa gravados na MESMA
 * transação: não aparece em A pagar nem em A receber, não aceita adiar, prever nem cancelar, e só se desfaz
 * estornando (o estorno inverte o movimento exato e cancela o título, para não sobrar conta pendente).
 * Só quem tem o papel `dinheiro` lança. Validação em TypeScript puro: o agente do WhatsApp não passa pelo Zod da rota.
 */

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const idOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const diaIso = (d: Date) => d.toISOString().slice(0, 10);

/** Quando a entrada não diz quem pagou, o título leva este nome livre (a conta a receber exige um devedor). */
export const DEVEDOR_NAO_IDENTIFICADO = "Sem identificação";

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

/** A recusa de `from` e `origens` da saída é, para quem lança, o lugar do dinheiro. */
function noCampoDoLugar<T extends ActionResult<never>>(r: T): T {
  return !r.ok && (r.field === "from" || r.field === "origens") ? { ...r, field: "place" } : r;
}

export type LancamentoDiretoInput = {
  operation_key: string;
  nature: "entrada" | "saida";
  establishment_id: string;
  /** Dia do lançamento (AAAA-MM-DD ou Date): hoje ou antes, nunca no futuro. */
  occurred_on: string | Date;
  amount: number;
  description: string;
  /** A folha de receita (entrada) ou de despesa (saída). */
  cost_center_id: string;
  customer_id?: string | null;
  supplier_id?: string | null;
  other_name?: string | null;
  /** Onde o dinheiro entra ou sai: a gaveta (um caixa da loja) OU uma conta bancária. */
  place: { cash_register_id?: string | null; bank_account_id?: string | null };
  /** Q402: saída de conta bancária sem saldo; reenviar com `true` depois de `SALDO_NEGATIVO_CONFIRMAR`. */
  confirmar_saldo_negativo?: boolean;
};

export type LancamentoDiretoView = {
  entry_id: string;
  nature: "entrada" | "saida";
  establishment_id: string | null;
  occurred_on: string;
  amount: number;
  description: string | null;
  cost_center_id: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  other_name: string | null;
  place: { cash_register_id: string | null; bank_account_id: string | null };
  settlement_id: string;
  financial_payment_id: string;
  replayed: boolean;
};

type Pedido = {
  chave: string;
  entrada: boolean;
  lojaId: string;
  dia: Date;
  cent: number;
  descricao: string;
  centroId: string;
  clienteId: string | null;
  fornecedorId: string | null;
  outro: string | null;
  caixaId: string | null;
  contaId: string | null;
};

/** O lançamento gravado com esta chave, no formato da resposta; nulo se a chave é nova. */
type Gravado = { direto: true; view: LancamentoDiretoView } | { direto: false; view: null };

async function lancamentoGravado(db: TenantPrismaClient, chave: string, entrada: boolean): Promise<Gravado | null> {
  // A liquidação leva o prefixo do tipo (`receber:` na entrada, `pagar:` na saída). Se só existe a do outro tipo, a
  // chave foi usada pela natureza oposta: ela volta mesmo assim, e a comparação da repetição recusa com 409.
  const achadas = await db.emporioSettlement.findMany({
    where: { operation_key: { in: [...chavesDaLiquidacao("receber", chave), ...chavesDaLiquidacao("pagar", chave)] } },
    include: {
      payments: {
        where: { amount: { gt: 0 } },
        include: { entry: true, cash_movements: true },
        orderBy: { created_at: "asc" },
      },
    },
  });
  const l = achadas.find((x) => x.kind === (entrada ? "receber" : "pagar")) ?? achadas[0];
  if (!l) return null;
  const p = l.payments[0];
  if (!p) return { view: null, direto: false };
  const mov = p.cash_movements[0];
  const e = p.entry;
  if (!e.emporio_direct) return { view: null, direto: false };
  return {
    direto: true,
    view: {
      entry_id: e.id,
      nature: e.entry_type === "income" ? "entrada" : "saida",
      establishment_id: e.establishment_id,
      occurred_on: e.due_date ? diaIso(e.due_date) : "",
      amount: decToNum(e.amount) ?? 0,
      description: e.emporio_manual_description,
      cost_center_id: e.emporio_cost_center_id,
      customer_id: e.emporio_customer_id,
      supplier_id: e.emporio_supplier_id,
      other_name: e.emporio_other_name,
      place: { cash_register_id: mov?.cash_register_id ?? null, bank_account_id: mov?.bank_account_id ?? null },
      settlement_id: l.id,
      financial_payment_id: p.id,
      replayed: true,
    },
  };
}

/** Repetição da chave: o mesmo lançamento (todo o conteúdo igual) devolve o gravado; outro conteúdo é 409. */
async function repeticao(db: TenantPrismaClient, ped: Pedido): Promise<ActionResult<LancamentoDiretoView> | null> {
  const g = await lancamentoGravado(db, ped.chave, ped.entrada);
  if (!g) return null;
  const conflito = fail("CONFLICT", "Essa chave de operação já foi usada em outro lançamento.", 409, "operation_key");
  if (!g.direto) return conflito;
  const v = g.view;
  const outroEsperado = ped.clienteId || ped.fornecedorId ? null : ped.outro;
  const mesmo =
    (v.nature === "entrada") === ped.entrada &&
    v.establishment_id === ped.lojaId &&
    v.occurred_on === diaIso(ped.dia) &&
    centavos(v.amount) === ped.cent &&
    v.description === ped.descricao &&
    v.cost_center_id === ped.centroId &&
    v.customer_id === ped.clienteId &&
    v.supplier_id === ped.fornecedorId &&
    v.other_name === outroEsperado &&
    (ped.contaId ? v.place.bank_account_id === ped.contaId : v.place.cash_register_id === ped.caixaId);
  return mesmo ? ok(v) : conflito;
}

/**
 * O núcleo da saída direta: a despesa que já nasce paga, com a baixa e o movimento na transação do chamador. É o que
 * o lançamento direto e a tarifa da transferência (Entrega 4a, C32) compartilham. A permissão e a repetição da chave
 * são de quem chama. Recusa com `RecusaDespesa` (desfaz a transação do chamador).
 */
export async function gravarSaidaDiretaNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  p: {
    loja: { id: string; name: string };
    chave: string;
    dia: Date;
    instante: Date;
    amount: number;
    description: string;
    centroId: string;
    fornecedorId: string | null;
    outro: string | null;
    caixaId: string | null;
    contaId: string | null;
    confirmar_saldo_negativo?: boolean;
  },
): Promise<{ entryId: string; nomeDoLugar: string | null }> {
  const contaDaSaida: CriarContaAvulsaInput = {
    establishment_id: p.loja.id,
    description: p.description,
    amount: p.amount,
    due_date: p.dia,
    status: "paid",
    emporio_supplier_id: p.fornecedorId,
    emporio_other_name: p.outro,
    cost_center_id: p.centroId,
    paid_at: p.instante,
    from: p.caixaId ? { establishment_id: p.loja.id } : { bank_account_id: p.contaId },
    cash_register_id: p.caixaId,
    confirmar_saldo_negativo: p.confirmar_saldo_negativo,
  };
  const v = await validarContaAvulsa(tx as unknown as TenantPrismaClient, ator, contaDaSaida);
  if (!v.ok) {
    throw new RecusaDespesa(
      v.field === "emporio_other_name" ? { ...v, field: "other_name" } : v.field === "emporio_supplier_id" ? { ...v, field: "supplier_id" } : v,
    );
  }
  let feita: Awaited<ReturnType<typeof gravarContaAvulsaNaTx>>;
  try {
    feita = await gravarContaAvulsaNaTx(tx, ator, contaDaSaida, v.data, { emporio_direct: true, operation_key: p.chave });
  } catch (err) {
    if (err instanceof RecusaDespesa) throw new RecusaDespesa(noCampoDoLugar(err.recusa));
    throw err;
  }
  if (feita.payment?.waiting_approval) {
    throw new RecusaDespesa(
      fail("PAGAMENTO_PEDE_APROVACAO", "Esse valor passa do teto de aprovação: o lançamento direto não vira pedido de aprovação. Peça ao dono ou ao gerente geral.", 409, "amount"),
    );
  }
  let nomeDoLugar: string | null = null;
  if (p.contaId) {
    const conta = await tx.bankAccount.findFirst({ where: { id: p.contaId }, select: { name: true } });
    nomeDoLugar = `conta ${conta?.name ?? "bancária"}`;
  }
  return { entryId: feita.entry.entry_id, nomeDoLugar };
}

export async function lancarDiretoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: LancamentoDiretoInput,
): Promise<ActionResult<LancamentoDiretoView>> {
  const neg = await exigir(db, ator, "dinheiro", "fazer um lançamento direto");
  if (neg) return neg;
  const chave = texto(input?.operation_key);
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  if (input.nature !== "entrada" && input.nature !== "saida") {
    return fail("VALIDATION_ERROR", "Escolha entrada ou saída.", 422, "nature");
  }
  const entrada = input.nature === "entrada";
  if (entrada && idOuNulo(input.supplier_id)) return fail("VALIDATION_ERROR", "A entrada não tem fornecedor.", 422, "supplier_id");
  if (!entrada && idOuNulo(input.customer_id)) return fail("VALIDATION_ERROR", "A saída não tem cliente.", 422, "customer_id");

  const lugar = (input.place ?? {}) as { cash_register_id?: unknown; bank_account_id?: unknown };
  const caixaId = idOuNulo(lugar.cash_register_id);
  const contaId = idOuNulo(lugar.bank_account_id);
  if ((caixaId === null) === (contaId === null)) {
    return fail("VALIDATION_ERROR", "Diga onde o dinheiro entra ou sai: a gaveta OU uma conta bancária.", 422, "place");
  }
  if (!numero(input.amount) || centavos(input.amount) <= 0 || input.amount > 9999999999.99) {
    return fail("VALIDATION_ERROR", "Informe um valor positivo válido.", 422, "amount");
  }
  if (input.occurred_on === null || input.occurred_on === undefined) {
    return fail("VALIDATION_ERROR", "Informe a data do lançamento.", 422, "occurred_on");
  }
  const data = await lerDataDaBaixaDoAtor(db, ator, input.occurred_on, "occurred_on");
  if (!data.ok) return data;
  if (data.data.dia.getTime() > hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "A data do lançamento não pode ser futura.", 422, "occurred_on");
  }
  if (caixaId && !data.data.ehHoje) return fail("VALIDATION_ERROR", "Dinheiro na gaveta é sempre de hoje.", 422, "occurred_on");

  const ped: Pedido = {
    chave,
    entrada,
    lojaId: texto(input.establishment_id),
    dia: data.data.dia,
    cent: centavos(input.amount),
    descricao: texto(input.description),
    centroId: texto(input.cost_center_id),
    clienteId: idOuNulo(input.customer_id),
    fornecedorId: idOuNulo(input.supplier_id),
    outro: texto(input.other_name) || (entrada && !idOuNulo(input.customer_id) ? DEVEDOR_NAO_IDENTIFICADO : null),
    caixaId,
    contaId,
  };
  const repetida = await repeticao(db, ped);
  if (repetida) return repetida;

  if (!idOuNulo(input.establishment_id)) return fail("VALIDATION_ERROR", "Escolha a loja.", 422, "establishment_id");
  const loja = await acharLojaParaEscrita(db, ator, input.establishment_id);
  if (!loja.ok) return { ...loja, field: "establishment_id" };
  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !visiveis.has(loja.data.id)) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  if (caixaId) {
    // O dinheiro da gaveta é da loja: o Financeiro lança pela conta bancária.
    const papel = await papelDoEmporio(db, ator);
    if (!pode(papel, entrada ? "vendedor_da_loja" : "gestor_da_loja", loja.data.id)) {
      return fail("VALIDATION_ERROR", "O Financeiro lança pela conta bancária; o dinheiro da gaveta é com a loja.", 422, "place");
    }
  }
  const lojaDoLancamento = { id: loja.data.id, name: loja.data.name };

  try {
    const entryId = await runSerializableTenantTransaction(db, async (tx) => {
      // C107, C147: o dinheiro se move em `occurred_on` (financeiro) e o lançamento, entrada ou saída, vence nesse mesmo
      // dia (econômico: a DRE conta receita e despesa pelo vencimento). Mês fechado da empresa da loja recusa no campo
      // da data, antes de gravar qualquer coisa.
      const empresaDoLancamento = await empresaDaLoja(tx, lojaDoLancamento.id);
      const fechado = await guardaDoPeriodo(tx, [
        { companyId: empresaDoLancamento, data: data.data.instante(new Date()), tipo: "financeiro", field: "occurred_on" },
        { companyId: empresaDoLancamento, data: ped.dia, tipo: "economico", field: "occurred_on" },
      ]);
      if (!fechado.ok) throw new RecusaDespesa(fechado);
      let nomeDoLugar = "gaveta";
      let id: string;
      if (entrada) {
        // O lugar primeiro: nada é gravado antes de qualquer recusa.
        let turno: { id: string; cash_register_id: string } | null = null;
        if (caixaId) {
          const t = await resolverTurno(tx, ator, lojaDoLancamento.id, caixaId, "exige");
          if (!t.ok) throw new RecusaDespesa({ ...t, field: "place" });
          turno = t.turno;
        } else {
          const conta = await tx.bankAccount.findFirst({ where: { id: contaId as string }, select: { id: true, name: true, archived_at: true } });
          if (!conta || conta.archived_at) throw new RecusaDespesa(fail("NOT_FOUND", "Conta não encontrada.", 404, "place"));
          const outraEmpresa = await exigirMesmaEmpresa(tx, lojaDoLancamento.id, conta.id);
          if (outraEmpresa) throw new RecusaDespesa({ ...outraEmpresa, field: "place" });
          nomeDoLugar = `conta ${conta.name}`;
        }
        const criada = await criarContaAReceberNaTx(
          tx,
          ator,
          {
            establishment_id: lojaDoLancamento.id,
            customer_id: ped.clienteId,
            other_name: ped.clienteId ? input.other_name : ped.outro,
            cost_center_id: ped.centroId,
            description: input.description,
            amount: input.amount,
            issued_on: ped.dia,
            parcelas: [{ amount: input.amount, due_date: ped.dia }],
            emporio_direct: true,
          },
          lojaDoLancamento,
        );
        if (!criada.ok) throw new RecusaDespesa(criada);
        id = criada.data.entries[0].id;
        const instante = data.data.instante(new Date());
        const liquidacao = await tx.emporioSettlement.create({
          data: scoped({ kind: "receber" as const, occurred_at: instante, operation_key: chaveDaLiquidacaoDeReceber(chave), created_by_user_id: ator.id }),
        });
        // Origem própria: o turno, o resumo e o extrato do cliente leem `recebimento_fiado` e não a contam.
        await gravarBaixaDeRecebimentoNaTx(tx, ator, {
          entryId: id,
          principalCent: ped.cent,
          instante,
          method: caixaId ? "dinheiro" : "outro",
          settlementId: liquidacao.id,
          quita: true,
          origin: "lancamento_direto",
          movimento: {
            dinheiroCent: ped.cent,
            establishment_id: caixaId ? lojaDoLancamento.id : null,
            cash_register_id: turno?.cash_register_id ?? null,
            cash_session_id: turno?.id ?? null,
            bank_account_id: contaId,
            sale_id: null,
            operation_key: chave,
          },
        });
      } else {
        const saida = await gravarSaidaDiretaNaTx(tx, ator, {
          loja: lojaDoLancamento,
          chave,
          dia: ped.dia,
          instante: data.data.instante(new Date()),
          amount: input.amount,
          description: input.description,
          centroId: ped.centroId,
          fornecedorId: ped.fornecedorId,
          outro: input.other_name ?? null,
          caixaId,
          contaId,
          confirmar_saldo_negativo: input.confirmar_saldo_negativo,
        });
        id = saida.entryId;
        if (saida.nomeDoLugar) nomeDoLugar = saida.nomeDoLugar;
      }
      await registrarNoHistorico(tx, ator, {
        action: "lancamento.direto.criar",
        establishment_id: lojaDoLancamento.id,
        target_type: entrada ? "receber" : "despesa",
        target_id: id,
        summary: `Lançou ${entrada ? "uma entrada" : "uma saída"} direta de ${dinheiro(ped.cent / 100)} (${ped.descricao}) pela ${nomeDoLugar} na ${lojaDoLancamento.name}`,
      });
      return id;
    });
    const g = await lancamentoGravado(db, chave, entrada);
    if (!g || g.view?.entry_id !== entryId) throw new Error("Lançamento direto gravado não encontrado.");
    return ok({ ...g.view, replayed: false });
  } catch (err) {
    // A mesma chave em paralelo: a outra gravou primeiro, e a resposta é a dela.
    if (err instanceof RecusaDespesa || ehErroUnico(err)) {
      const igual = await repeticao(db, ped);
      if (igual) return igual;
    }
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
}

export type EstornarLancamentoDiretoInput = {
  entry_id: string;
  reason: string;
  operation_key: string;
  /** Q402: estornar uma entrada que tira de conta bancária sem saldo exige confirmar. */
  confirmar_saldo_negativo?: boolean;
};

export type LancamentoDiretoEstornadoView = {
  entry_id: string;
  settlement_id: string;
  amount: number;
  replayed: boolean;
};

/**
 * O núcleo do estorno do lançamento direto, dentro da transação do chamador (o estorno da transferência o usa para
 * a tarifa, Entrega 4a, C33). Estorna a baixa inteira, cancela o título e grava o Histórico; recusa com
 * `RecusaDespesa`. Devolve o id da liquidação do estorno.
 */
export async function estornarLancamentoDiretoNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  alvo: { id: string; establishment_id: string | null; entry_type: string; emporio_manual_description: string | null; amount: unknown },
  motivo: string,
  chave: string,
  confirmar_saldo_negativo?: boolean,
): Promise<string> {
  const e = await tx.financialEntry.findFirst({ where: { id: alvo.id }, select: { status: true, notes: true, due_date: true } });
  if (!e || e.status === "cancelled") {
    throw new RecusaDespesa(fail("PAYMENT_ALREADY_REVERSED", "Esse lançamento já foi estornado.", 409, "entry_id"));
  }
  const daMaquina = await recusaDeContaEmMaquinaVendida(delegates(tx), alvo.id, "entry_id");
  if (daMaquina) throw new RecusaDespesa(daMaquina);
  // C107, C147: o estorno do dinheiro grava hoje (guarda dentro de `estornarBaixaNaTransacao`). Já cancelar o
  // lançamento direto, entrada ou saída, tira o valor do resultado do mês em que ele vence: se esse mês tem o
  // resultado fechado, recusa antes de gravar.
  const fechado = await guardaDoPeriodo(tx, await efeitosEconomicosDosLancamentos(tx, [alvo.id], "entry_id"));
  if (!fechado.ok) throw new RecusaDespesa(fechado);
  const baixa = await tx.financialPayment.findFirst({
    where: { entry_id: alvo.id, amount: { gt: 0 }, reversed_at: null },
    select: { id: true },
  });
  if (!baixa) throw new RecusaDespesa(fail("PAYMENT_ALREADY_REVERSED", "Esse lançamento já foi estornado.", 409, "entry_id"));
  const r = await estornarBaixaNaTransacao(tx, ator, baixa.id, motivo, chave, confirmar_saldo_negativo);
  if (!r.ok) throw new RecusaDespesa(r);
  const nota = `Estornado: ${motivo}`;
  await tx.financialEntry.update({
    where: { id: alvo.id },
    data: { status: "cancelled", paid_at: null, notes: e.notes ? `${e.notes} | ${nota}` : nota, updated_by_user_id: ator.id },
  });
  await registrarNoHistorico(tx, ator, {
    action: "lancamento.direto.estornar",
    establishment_id: alvo.establishment_id,
    target_type: alvo.entry_type === "income" ? "receber" : "despesa",
    target_id: alvo.id,
    summary: `Estornou o lançamento direto ${alvo.emporio_manual_description ?? ""} (${dinheiro(decToNum(alvo.amount as never) ?? 0)}): ${motivo}`.replace(/\s+\(/, " ("),
  });
  return r.data.settlement_id;
}

/**
 * Estorna o valor INTEIRO da baixa do lançamento direto e deixa o título `cancelled`, na mesma transação (C18: a C9,
 * que reabre a conta estornada, não vale aqui, para não sobrar conta pendente em A pagar ou A receber).
 */
export async function estornarLancamentoDiretoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: EstornarLancamentoDiretoInput,
): Promise<ActionResult<LancamentoDiretoEstornadoView>> {
  const neg = await exigir(db, ator, "dinheiro", "estornar um lançamento direto");
  if (neg) return neg;
  const motivo = texto(input?.reason);
  if (!motivo) return fail("REASON_REQUIRED", "Diga o motivo do estorno.", 422, "reason");
  if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo deve ter até 300 caracteres.", 422, "reason");
  const chave = texto(input?.operation_key);
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  const entryId = idOuNulo(input?.entry_id);
  const alvo = entryId
    ? await db.financialEntry.findFirst({
        where: { id: entryId, related_module: "emporio", emporio_direct: true },
        select: { id: true, status: true, notes: true, amount: true, establishment_id: true, entry_type: true, emporio_manual_description: true },
      })
    : null;
  const visiveis = await lojasDoAtor(db, ator);
  if (!alvo || (visiveis && (!alvo.establishment_id || !visiveis.has(alvo.establishment_id)))) {
    return fail("NOT_FOUND", "Lançamento direto não encontrado.", 404, "entry_id");
  }
  const valor = decToNum(alvo.amount) ?? 0;
  const resposta = (settlementId: string, replayed: boolean) => ok({ entry_id: alvo.id, settlement_id: settlementId, amount: valor, replayed });

  const repetir = async (): Promise<ActionResult<LancamentoDiretoEstornadoView> | null> => {
    const l = await db.emporioSettlement.findFirst({
      where: { operation_key: `estorno:${chave}` },
      include: { payments: { select: { entry_id: true } } },
    });
    if (!l) return null;
    return l.payments.some((p) => p.entry_id === alvo.id)
      ? resposta(l.id, true)
      : fail("CONFLICT", "Essa chave de operação já foi usada em outro estorno.", 409, "operation_key");
  };
  const repetido = await repetir();
  if (repetido) return repetido;
  if (alvo.status === "cancelled") {
    return fail("PAYMENT_ALREADY_REVERSED", "Esse lançamento já foi estornado.", 409, "entry_id");
  }

  try {
    const settlementId = await runSerializableTenantTransaction(db, (tx) =>
      estornarLancamentoDiretoNaTx(tx, ator, alvo, motivo, chave, input.confirmar_saldo_negativo),
    );
    return resposta(settlementId, false);
  } catch (err) {
    if (err instanceof RecusaDespesa || ehErroUnico(err)) {
      const igual = await repetir();
      if (igual) return igual;
    }
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
}
