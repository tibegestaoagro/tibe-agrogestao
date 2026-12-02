import { createHash } from "node:crypto";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir, exigirUma } from "@/lib/emporio/papel";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { lerOfx } from "@/lib/emporio/ofx";
import type { Ator } from "@/lib/actions/emporio-catalogo";

/**
 * Meu Empório, Entrega 5 (C43 a C46, C50): a importação do extrato OFX. O Tibé não guarda o arquivo: guarda o
 * resumo da importação e as linhas do extrato (situação `aberta`). Nada aqui cria `CashMovement`, `FinancialEntry`
 * nem `FinancialPayment`: importar só traz o que o banco diz; casar com o que o Tibé tem é outra etapa.
 * A permissão é a de carimbar o extrato (`dinheiro`).
 */

/** O limite do conteúdo, em BYTES (UTF-8) do texto recebido: 2 MiB. */
export const OFX_TAMANHO_MAXIMO = 2 * 1024 * 1024;

export type ImportacaoView = {
  id: string;
  bank_account_id: string;
  file_name: string;
  format: "ofx1" | "ofx2";
  period_start: string | null;
  period_end: string | null;
  bank_balance: number | null;
  bank_balance_on: string | null;
  new_lines: number;
  repeated_lines: number;
  created_at: string;
};

type LinhaDaImportacao = {
  id: string;
  bank_account_id: string;
  file_name: string;
  format: "ofx1" | "ofx2";
  period_start: Date | null;
  period_end: Date | null;
  bank_balance: unknown;
  bank_balance_on: Date | null;
  new_lines: number;
  repeated_lines: number;
  created_at: Date;
};

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const diaBr = (iso: string) => iso.split("-").reverse().join("/");
const diaDeCalendario = (iso: string) => new Date(`${iso}T00:00:00Z`);

function viewDaImportacao(i: LinhaDaImportacao): ImportacaoView {
  return {
    id: i.id,
    bank_account_id: i.bank_account_id,
    file_name: i.file_name,
    format: i.format,
    period_start: dia(i.period_start),
    period_end: dia(i.period_end),
    bank_balance: i.bank_balance == null ? null : (decToNum(i.bank_balance as never) ?? 0),
    bank_balance_on: dia(i.bank_balance_on),
    new_lines: i.new_lines,
    repeated_lines: i.repeated_lines,
    created_at: isoOrNull(i.created_at) as string,
  };
}

class RecusaDaImportacao extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa da importação");
  }
}

const CONTA_NAO_ACHADA = () => fail("NOT_FOUND", "Conta não encontrada.", 404, "bank_account_id");

/** Finais de linha unificados e sem BOM nem espaço final: o mesmo extrato baixado em Windows e em Linux dá o mesmo hash. */
const normalizar = (c: string) => c.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trimEnd();

export async function importarOfxAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  input: { file_name?: string; content?: string },
): Promise<ActionResult<ImportacaoView>> {
  const neg = await exigir(db, ator, "dinheiro", "importar o extrato do banco");
  if (neg) return neg;

  const nome = typeof input?.file_name === "string" ? input.file_name.trim() : "";
  if (!nome) return fail("VALIDATION_ERROR", "Informe o nome do arquivo.", 422, "file_name");
  if (nome.length > 200) return fail("VALIDATION_ERROR", "O nome do arquivo deve ter até 200 caracteres.", 422, "file_name");
  const conteudo = input?.content;
  if (typeof conteudo !== "string" || !conteudo.trim()) return fail("VALIDATION_ERROR", "O arquivo OFX está vazio.", 422, "file");
  if (Buffer.byteLength(conteudo, "utf8") > OFX_TAMANHO_MAXIMO) {
    return fail("FILE_TOO_LARGE", "O arquivo passa de 2 MB. Exporte um período menor no banco.", 422, "file");
  }
  if (typeof contaId !== "string" || !contaId || !(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }))) {
    return CONTA_NAO_ACHADA();
  }

  const lido = lerOfx(conteudo);
  if (!lido.ok) return lido;
  const ofx = lido.data;
  const sha256 = createHash("sha256").update(normalizar(conteudo)).digest("hex");
  const ref = ofx.account.bankId ? `${ofx.account.bankId}:${ofx.account.acctId}` : ofx.account.acctId;

  try {
    const criada = await runSerializableTenantTransaction(db, async (tx) => {
      const leitor = tx as unknown as TenantPrismaClient;
      const conta = await leitor.bankAccount.findFirst({ where: { id: contaId }, select: { id: true, name: true, ofx_account_ref: true } });
      if (!conta) throw new RecusaDaImportacao(CONTA_NAO_ACHADA());

      const repetido = await tx.emporioBankStatementImport.findFirst({ where: { bank_account_id: contaId, sha256 }, select: { file_name: true } });
      if (repetido) {
        throw new RecusaDaImportacao(
          fail("IMPORT_REPEATED", `Este arquivo já foi importado nesta conta (como ${repetido.file_name}). Nada foi alterado.`, 409, "file"),
        );
      }

      if (conta.ofx_account_ref && conta.ofx_account_ref !== ref) {
        throw new RecusaDaImportacao(
          fail("OFX_OTHER_ACCOUNT", "Este arquivo é de outra conta bancária: o identificador não bate com o desta conta. Nada foi importado.", 422, "file"),
        );
      }
      const ligouAConta = !conta.ofx_account_ref;
      if (ligouAConta) {
        await tx.bankAccount.update({ where: { id: contaId }, data: { ofx_account_ref: ref } });
        await registrarNoHistorico(tx, ator, {
          action: "conciliacao.conta_do_arquivo",
          target_type: "conta",
          target_id: contaId,
          summary: `Ligou a conta ${conta.name} ao identificador ${ref} do extrato do banco`,
        });
      }

      const jaExistem = new Set(
        (await tx.emporioBankStatementLine.findMany({
          where: { bank_account_id: contaId, fitid: { in: ofx.transactions.map((t) => t.fitid) } },
          select: { fitid: true },
        })).map((l) => l.fitid),
      );
      const novas = ofx.transactions.filter((t) => !jaExistem.has(t.fitid));
      const repetidas = ofx.transactions.length - novas.length;

      const imp = await tx.emporioBankStatementImport.create({
        data: scoped({
          bank_account_id: contaId,
          file_name: nome,
          sha256,
          format: ofx.format,
          period_start: ofx.period ? diaDeCalendario(ofx.period.start) : null,
          period_end: ofx.period ? diaDeCalendario(ofx.period.end) : null,
          bank_balance: ofx.ledger ? ofx.ledger.balance : null,
          bank_balance_on: ofx.ledger ? diaDeCalendario(ofx.ledger.on) : null,
          new_lines: novas.length,
          repeated_lines: repetidas,
          created_by_user_id: ator.id,
        }),
      });

      if (novas.length > 0) {
        await tx.emporioBankStatementLine.createMany({
          data: novas.map((t) =>
            scoped({
              import_id: imp.id,
              bank_account_id: contaId,
              fitid: t.fitid,
              posted_on: diaDeCalendario(t.postedOn),
              amount: t.amount,
              trn_type: t.trnType,
              description: t.description,
            }),
          ),
          skipDuplicates: true,
        });
      }

      if (ofx.ledger) {
        await tx.emporioBankBalanceCheck.create({
          data: scoped({
            bank_account_id: contaId,
            balance_on: diaDeCalendario(ofx.ledger.on),
            bank_balance: ofx.ledger.balance,
            source: "ofx" as const,
            notes: null,
            import_id: imp.id,
            created_by_user_id: ator.id,
          }),
        });
      }

      const saldo = ofx.ledger ? `, saldo do banco ${dinheiro(ofx.ledger.balance)} em ${diaBr(ofx.ledger.on)}` : "";
      await registrarNoHistorico(tx, ator, {
        action: "conciliacao.importar",
        target_type: "conta",
        target_id: contaId,
        summary: `Importou o extrato ${nome} na conta ${conta.name}: ${novas.length} linha(s) nova(s), ${repetidas} já importada(s)${saldo}`,
      });
      return imp;
    });
    return ok(viewDaImportacao(criada as unknown as LinhaDaImportacao));
  } catch (err) {
    if (err instanceof RecusaDaImportacao) return err.recusa;
    throw err;
  }
}

/** As importações da conta, da mais recente para a mais antiga. */
export async function listarImportacoesAction(db: TenantPrismaClient, ator: Ator, contaId: string): Promise<ActionResult<ImportacaoView[]>> {
  const neg = await exigirUma(db, ator, ["dinheiro", "conta"], "ver os extratos importados");
  if (neg) return neg;
  if (typeof contaId !== "string" || !contaId || !(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }))) {
    return CONTA_NAO_ACHADA();
  }
  const linhas = await db.emporioBankStatementImport.findMany({
    where: { bank_account_id: contaId },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
  });
  return ok(linhas.map((l) => viewDaImportacao(l as unknown as LinhaDaImportacao)));
}
