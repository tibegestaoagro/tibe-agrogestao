import { createHash } from "node:crypto";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { lojasDoAtor } from "@/lib/actions/emporio-catalogo";
import {
  RecusaDaNota,
  acharCompleta,
  acharOuCriarFornecedor,
  ehUnico,
  gravarNotaNaTx,
  reais,
  recusaDeRepetida,
  viewDe,
  type NotaView,
} from "@/lib/actions/emporio-notas";
import { exigir } from "@/lib/emporio/papel";
import { isSerializableConflict, runSerializableTenantTransaction } from "@/lib/financial";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import { lerCte, type CteLido } from "@/lib/emporio/nfe/ler-cte";
import { empresaDaNota } from "@/lib/emporio/nfe/empresa-da-nota";
import { formatarChave, tipoDoDocumento } from "@/lib/emporio/nfe/chave";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { registrarFalha } from "@/lib/rate-limit";

/**
 * Meu Empório (Q549): o CT-e entra pelo mesmo Importar da NF-e e vira uma nota pendente igual às outras, com um item
 * só (o frete), que se lança pelo mesmo painel. A empresa é a do tomador (quem paga) e o fornecedor é a
 * transportadora. O tipo da nota não é gravado: sai da própria chave (`tipoDoDocumento`).
 */

/** Fixo: é por este código que o vínculo da transportadora lembra o destino e o centro na próxima. */
const CODIGO_DO_FRETE = "FRETE-CTE";
const LIMITE_DAS_INFORMACOES = 5000;
const AVISOS_DE_FRETE = 20;

const PAPEL: Record<CteLido["tomador"]["papel"], string> = {
  remetente: "remetente",
  expedidor: "expedidor",
  recebedor: "recebedor",
  destinatario: "destinatário",
  outro: "outro",
};

function informacoesDoCte(cte: CteLido): string {
  const linhas = [
    `Tomador do frete: ${cte.tomador.nome ?? "sem nome"} (${PAPEL[cte.tomador.papel]})`,
    cte.remetente_nome && `Remetente: ${cte.remetente_nome}`,
    cte.destinatario_nome && `Destinatário: ${cte.destinatario_nome}`,
    cte.municipio_origem && `Origem: ${cte.municipio_origem}`,
    cte.municipio_destino && `Destino: ${cte.municipio_destino}`,
    ...cte.chaves_nfe.map((c) => `NF-e transportada: ${formatarChave(c)}`),
    cte.observacoes && `Observações: ${cte.observacoes}`,
  ];
  return linhas.filter(Boolean).join("\n").slice(0, LIMITE_DAS_INFORMACOES);
}

export async function importarCteAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { file_name?: string; content?: string; aceitar_assinatura_nao_oficial?: boolean },
): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;

  // A mesma chave da NF-e: o limite é por envio, qualquer que seja o documento.
  if ((await registrarFalha("emporio-nfe", ator.id, 30, 600)) > 30) {
    return fail("RATE_LIMITED", "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo.", 429);
  }

  semEfeitoNoPeriodo("importar guarda o CT-e como nota pendente: não cria compra, estoque nem lançamento");

  const nome = typeof input?.file_name === "string" ? input.file_name : "";
  const conteudo = typeof input?.content === "string" ? input.content : "";
  const lido = lerCte(
    { file_name: nome, content: conteudo },
    { aceitarAssinaturaNaoOficial: input?.aceitar_assinatura_nao_oficial === true },
  );
  const sha256 = createHash("sha256").update(conteudo, "utf8").digest("hex");

  if (!lido.ok) {
    if (lido.code === "NFE_CERTIFICADO" || lido.code === "NFE_ASSINATURA_NAO_OFICIAL") {
      const frase =
        lido.code === "NFE_ASSINATURA_NAO_OFICIAL"
          ? `Recusou um CT-e assinado fora da ICP-Brasil (titular ${String(lido.details?.emissor ?? "desconhecido")}, autoridade ${String(lido.details?.autoridade ?? "desconhecida")}, arquivo ${sha256})`
          : `Recusou um CT-e pelo certificado de quem o emitiu (certificado ilegível, arquivo ${sha256})`;
      await db.$transaction(async (tx) => {
        await registrarNoHistorico(tx, ator, { action: "nota.recusada_certificado", target_type: "nota", summary: frase });
      });
    }
    return lido;
  }
  const cte = lido.data;

  const daNota = await empresaDaNota(db, cte.tomador.documento, { frase: "Quem paga este frete é", tipo: cte.tomador.tipo });
  if (!daNota.ok) return daNota;
  const { empresa, lojaDaNota } = daNota.data;

  const gravar = () =>
    runSerializableTenantTransaction(db, async (tx) => {
      const repetida = await recusaDeRepetida(tx as unknown as TenantPrismaClient, cte.chave);
      if (repetida) throw new RecusaDaNota(repetida);

      const fornecedor = await acharOuCriarFornecedor(tx, ator, { emitente: cte.emitente, numero_da_nota: cte.numero });
      const chave = formatarChave(cte.chave);
      return gravarNotaNaTx(tx, ator, {
        company_id: empresa.id,
        establishment_id: lojaDaNota,
        supplier_id: fornecedor.id,
        origin: cte.origem,
        access_key: cte.chave,
        number: cte.numero,
        series: cte.serie,
        issued_at: cte.emitida_em,
        authorized_at: cte.autorizada_em,
        protocol: cte.protocolo,
        emitter_document: cte.emitente.documento,
        emitter_name: cte.emitente.nome,
        recipient_document: cte.tomador.documento,
        totals: { produtos: cte.valor_total, frete: 0, seguro: 0, desconto: 0, outras: 0, ipi: 0, icms_st: 0, nota: cte.valor_total },
        signature_official: cte.assinatura_oficial,
        signature_issuer: cte.assinatura_oficial ? null : cte.certificado_emissor,
        signature_accepted_by_id: cte.assinatura_oficial ? null : ator.id,
        file_name: nome.trim(),
        sha256,
        xml: conteudo,
        operation_nature: cte.natureza_operacao,
        // A transportadora já é o fornecedor desta nota.
        carrier_name: null,
        carrier_document: null,
        freight_payer: null,
        additional_info: informacoesDoCte(cte),
        notes: null,
        items: [
          {
            numero: 1,
            codigo: CODIGO_DO_FRETE,
            descricao: `Frete, CT-e ${cte.numero}`,
            ean: null,
            ncm: null,
            cfop: cte.cfop,
            unidade: "UN",
            quantidade: "1",
            valor_unitario: reais(cte.valor_total),
            valor: cte.valor_total,
            frete: 0,
            seguro: 0,
            desconto: 0,
            outras: 0,
            ipi: 0,
            icms_st: 0,
            em_total: true,
          },
        ],
        // O CT-e não traz vencimento.
        installments: [],
        history: {
          action: cte.assinatura_oficial ? "nota.importar" : "nota.importar_assinatura_nao_oficial",
          summary: cte.assinatura_oficial
            ? `Importou o CT-e ${cte.numero} de ${fornecedor.name} (chave ${chave}, arquivo ${sha256})`
            : `Importou o CT-e ${cte.numero} de ${fornecedor.name} aceitando a assinatura não oficial de ${cte.certificado_emissor} (chave ${chave}, arquivo ${sha256})`,
        },
      });
    });

  try {
    let id: string;
    try {
      id = await gravar();
    } catch (err) {
      // Dois documentos diferentes da mesma transportadora nova: o segundo bate na unique do CNPJ e, na segunda
      // volta, acha o fornecedor que o primeiro criou.
      if (!ehUnico(err) || (await recusaDeRepetida(db, cte.chave))) throw err;
      id = await gravar();
    }
    const criada = await acharCompleta(db, id);
    return criada ? ok(await viewDe(db, criada)) : fail("NOT_FOUND", "Nota não encontrada.", 404);
  } catch (err) {
    if (err instanceof RecusaDaNota) return err.recusa;
    if (isSerializableConflict(err) || ehUnico(err)) {
      const repetida = await recusaDeRepetida(db, cte.chave);
      if (repetida) return repetida;
      return fail("NFE_CONFLITO", "Outra importação estava em andamento. Tente de novo.", 409, "file");
    }
    throw err;
  }
}

/**
 * A conta de frete que uma venda já criou para esta transportadora, para a tela avisar. Só leitura. A venda não guarda
 * a transportadora: a ligação é o fornecedor gravado na conta por "Informar transportadora". Conta sem transportadora
 * informada não aparece. Nota que não é CT-e pendente devolve lista vazia.
 */
export async function lerFreteJaLancadoAction(
  db: TenantPrismaClient,
  ator: Ator,
  notaId: string,
): Promise<ActionResult<{ entry_id: string; description: string; amount: number; due_date: string | null; sale_number: number | null }[]>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;

  const nota =
    typeof notaId === "string" && notaId
      ? await db.emporioReceivedInvoice.findFirst({
          where: { id: notaId },
          select: { supplier_id: true, status: true, access_key: true },
        })
      : null;
  if (!nota) return fail("NOT_FOUND", "Nota não encontrada.", 404);
  if (nota.status !== "pendente" || tipoDoDocumento(nota.access_key) !== "cte") return ok([]);

  const visiveis = await lojasDoAtor(db, ator);
  const contas = await db.financialEntry.findMany({
    where: {
      entry_type: "expense",
      related_module: "emporio",
      category: CATEGORIA_FRETE,
      emporio_manual: false,
      emporio_supplier_id: nota.supplier_id,
      status: { not: "cancelled" },
      ...(visiveis ? { establishment_id: { in: [...visiveis] } } : {}),
    },
    select: { id: true, amount: true, due_date: true, related_id: true },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    take: AVISOS_DE_FRETE,
  });
  if (contas.length === 0) return ok([]);
  const vendas = await db.emporioSale.findMany({
    where: { id: { in: contas.map((c) => c.related_id).filter((v): v is string => !!v) } },
    select: { id: true, number: true },
  });
  const numeroDaVenda = new Map(vendas.map((v) => [v.id, v.number]));
  return ok(
    contas.map((c) => ({
      entry_id: c.id,
      description: CATEGORIA_FRETE,
      amount: decToNum(c.amount) ?? 0,
      due_date: isoOrNull(c.due_date),
      sale_number: numeroDaVenda.get(c.related_id ?? "") ?? null,
    })),
  );
}
