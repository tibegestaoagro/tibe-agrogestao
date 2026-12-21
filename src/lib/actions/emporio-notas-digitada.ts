import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import {
  RecusaDaNota,
  acharCompleta,
  acharOuCriarFornecedor,
  ehUnico,
  gravarNotaNaTx,
  recusaDeRepetida,
  viewDe,
  type DadosDaNotaParaGravar,
  type NotaView,
} from "@/lib/actions/emporio-notas";
import { exigir } from "@/lib/emporio/papel";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { isSerializableConflict, runSerializableTenantTransaction } from "@/lib/financial";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { cnpjValido, cpfValido, normalizarCnpj } from "@/lib/contatos/cadastro";
import { formatarChave } from "@/lib/emporio/nfe/chave";
import { montarNotaDigitada, type NotaDigitadaEntrada } from "@/lib/emporio/nfe/digitada";

/**
 * Meu Empório, Notas recebidas (F2b): a nota impressa digitada à mão. Guarda a nota como pendente, igual à
 * importada: não cria compra, estoque nem lançamento. O Lançar é o mesmo das notas por XML. A regra de entrada
 * vive em `montarNotaDigitada` (TypeScript puro); o Zod da rota só protege a forma do corpo.
 */

export type DigitarNotaInput = NotaDigitadaEntrada & {
  company_id: string;
  supplier_name?: string | null;
};

const LIMITE_DO_NOME = 200;

export async function digitarNotaAction(db: TenantPrismaClient, ator: Ator, input: DigitarNotaInput): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  semEfeitoNoPeriodo("digitar guarda a nota como pendente: não cria compra, estoque nem lançamento");

  if (typeof input !== "object" || input === null) {
    return fail("VALIDATION_ERROR", "Corpo da requisição inválido.", 422);
  }

  const pronta = montarNotaDigitada(input, diaIsoEmBrasilia(new Date()));
  if (!pronta.ok) return pronta;
  const nota = pronta.data;

  const companyId = typeof input.company_id === "string" ? input.company_id.trim() : "";
  if (!companyId) return fail("VALIDATION_ERROR", "Escolha a empresa que recebeu a nota.", 422, "company_id");
  const empresa = await db.emporioCompany.findFirst({
    where: { id: companyId },
    select: { id: true, name: true, document: true, archived_at: true },
  });
  if (!empresa) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  if (empresa.archived_at) {
    return fail("VALIDATION_ERROR", `A empresa ${empresa.name} está arquivada.`, 422, "company_id");
  }
  const cnpjDaEmpresa = normalizarCnpj(empresa.document ?? "");
  if (cnpjDaEmpresa.length !== 14 || !cnpjValido(cnpjDaEmpresa)) {
    return fail("VALIDATION_ERROR", "Cadastre o CNPJ da empresa em Configurações > Empresas para lançar notas dela.", 422, "company_id");
  }

  let nomeInformado = "";
  if (input.supplier_name !== undefined && input.supplier_name !== null) {
    if (typeof input.supplier_name !== "string") {
      return fail("VALIDATION_ERROR", "O nome do fornecedor precisa ser um texto.", 422, "supplier_name");
    }
    nomeInformado = input.supplier_name.trim().replace(/\s+/g, " ");
    if (nomeInformado.length > LIMITE_DO_NOME) {
      return fail("VALIDATION_ERROR", `O nome do fornecedor aceita no máximo ${LIMITE_DO_NOME} caracteres.`, 422, "supplier_name");
    }
  }

  // O fornecedor é o emitente de verdade: na nota avulsa, o `emitter_document`, e não o CNPJ da Fazenda da chave.
  const emitente = nota.emitente;

  const gravar = () =>
    runSerializableTenantTransaction(db, async (tx) => {
      const repetida = await recusaDeRepetida(tx as unknown as TenantPrismaClient, nota.chave.chave, "access_key");
      if (repetida) throw new RecusaDaNota(repetida);

      const existente = await tx.emporioSupplier.findFirst({ where: { document: emitente.documento }, select: { id: true } });
      if (!existente && !nomeInformado) {
        throw new RecusaDaNota(
          fail("VALIDATION_ERROR", "Informe o nome do fornecedor: este CNPJ ainda não está em Fornecedores.", 422, "supplier_name"),
        );
      }
      const fornecedor = await acharOuCriarFornecedor(tx, ator, {
        emitente: {
          documento: emitente.documento,
          tipo: emitente.tipo,
          nome: nomeInformado,
          ie: null,
          endereco: { logradouro: null, numero: null, complemento: null, bairro: null, cidade: null, uf: null, cep: null },
        },
        numero_da_nota: nota.chave.numero,
      });

      const itens: DadosDaNotaParaGravar["items"] = nota.items.map((i) => ({
        numero: i.item_number,
        codigo: i.supplier_code,
        descricao: i.description,
        ean: i.ean,
        ncm: i.ncm,
        cfop: i.cfop,
        unidade: i.unit,
        quantidade: i.quantity.toFixed(4),
        valor_unitario: i.unit_price.toFixed(10),
        valor: i.amount_cent,
        frete: i.freight_cent,
        seguro: 0,
        desconto: i.discount_cent,
        outras: i.other_cent,
        ipi: 0,
        icms_st: 0,
        em_total: true,
      }));
      const produtos = nota.items.reduce((a, i) => a + i.amount_cent, 0);

      const id = await gravarNotaNaTx(tx, ator, {
        company_id: empresa.id,
        establishment_id: null,
        supplier_id: fornecedor.id,
        origin: "digitada",
        access_key: nota.chave.chave,
        number: nota.chave.numero,
        series: nota.chave.serie,
        issued_at: new Date(`${nota.issued_on}T12:00:00-03:00`),
        authorized_at: null,
        protocol: null,
        emitter_document: emitente.documento,
        emitter_name: fornecedor.name,
        recipient_document: cnpjDaEmpresa,
        totals: {
          produtos,
          frete: nota.freight_cent,
          seguro: 0,
          desconto: nota.discount_cent,
          outras: nota.other_cent,
          ipi: 0,
          icms_st: 0,
          nota: nota.total_invoice_cent,
        },
        signature_official: false,
        signature_issuer: null,
        signature_accepted_by_id: null,
        file_name: null,
        sha256: null,
        xml: null,
        operation_nature: nota.operation_nature,
        carrier_name: nota.carrier_name,
        carrier_document: nota.carrier_document,
        freight_payer: nota.freight_payer,
        additional_info: null,
        notes: nota.notes,
        items: itens,
        installments: nota.installments.map((p) => ({ numero: p.number, vencimento: p.due_date, valor: p.amount_cent })),
        history: null,
      });
      await registrarNoHistorico(tx, ator, {
        action: "nota.digitar",
        target_type: "nota",
        target_id: id,
        summary: `Digitou a NF ${nota.chave.numero} de ${fornecedor.name} (chave ${formatarChave(nota.chave.chave)}, a partir da nota impressa)`,
      });
      return id;
    });

  try {
    let id: string;
    try {
      id = await gravar();
    } catch (err) {
      // Dois envios de notas diferentes do mesmo fornecedor novo: o segundo bate na unique do CNPJ e, na
      // segunda volta, acha o fornecedor que o primeiro criou.
      if (!ehUnico(err) || (await recusaDeRepetida(db, nota.chave.chave, "access_key"))) throw err;
      id = await gravar();
    }
    const criada = await acharCompleta(db, id);
    return criada ? ok(await viewDe(db, criada)) : fail("NOT_FOUND", "Nota não encontrada.", 404);
  } catch (err) {
    if (err instanceof RecusaDaNota) return err.recusa;
    if (isSerializableConflict(err) || ehUnico(err)) {
      const repetida = await recusaDeRepetida(db, nota.chave.chave, "access_key");
      if (repetida) return repetida;
      return fail("NFE_CONFLITO", "Outro envio estava em andamento. Tente de novo.", 409, "access_key");
    }
    throw err;
  }
}

/** Quem a tela mostra quando a pessoa digita o CNPJ de quem vendeu: o fornecedor da conta com esse documento. */
export async function buscarFornecedorPorDocumentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  documento: string | null | undefined,
): Promise<ActionResult<{ id: string; name: string } | null>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  const limpo = typeof documento === "string" ? normalizarCnpj(documento) : "";
  const valido = (limpo.length === 14 && cnpjValido(limpo)) || (limpo.length === 11 && cpfValido(limpo));
  if (!valido) return fail("VALIDATION_ERROR", "Este CNPJ ou CPF não é válido.", 422, "document");
  const achado = await db.emporioSupplier.findFirst({ where: { document: limpo }, select: { id: true, name: true } });
  return ok(achado ?? null);
}
