import { createHash } from "node:crypto";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { Ator } from "@/lib/actions/emporio-catalogo";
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
import { lerNfse, type NfseAssinada } from "@/lib/emporio/nfe/ler-nfse";
import { empresaDaNota } from "@/lib/emporio/nfe/empresa-da-nota";
import { formatarChave } from "@/lib/emporio/nfe/chave";
import { reaisBr } from "@/lib/numero-br";
import { registrarFalha } from "@/lib/rate-limit";

/**
 * Meu Empório (Q577 a Q580): a nota de serviço (NFS-e) entra pelo mesmo Importar da NF-e e do CT-e e vira uma nota
 * pendente com um item só, o serviço. A empresa é a de quem tomou o serviço e o fornecedor é o prestador. O que se
 * deve ao prestador é o valor líquido: a diferença para o valor do serviço entra como desconto.
 */

const LIMITE_DA_DESCRICAO = 120;
const LIMITE_DAS_INFORMACOES = 5000;

/** `centavos` para a frase, no formato brasileiro. */
const dinheiro = (centavos: number) => reaisBr(centavos / 100);

function informacoesDaNfse(nfse: NfseAssinada): string {
  const retido = nfse.valor_servico - nfse.valor_liquido;
  const linhas = [
    nfse.descricao,
    nfse.competencia && `Competência: ${nfse.competencia.split("-").reverse().join("/")}`,
    `Valor do serviço: ${dinheiro(nfse.valor_servico)}`,
    // A nota soma desconto e imposto retido na mesma diferença: a frase não pode afirmar que é imposto.
    retido > 0 &&
      `Descontos e retenções: ${dinheiro(retido)}. O Tibé lança o valor líquido a pagar ao prestador. Se houver imposto retido, a guia dele se lança à parte, em A pagar.`,
    `Valor líquido: ${dinheiro(nfse.valor_liquido)}`,
    nfse.informacoes,
  ];
  return linhas.filter(Boolean).join("\n").slice(0, LIMITE_DAS_INFORMACOES);
}

export async function importarNfseAction(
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

  semEfeitoNoPeriodo("importar guarda a NFS-e como nota pendente: não cria compra, estoque nem lançamento");

  const nome = typeof input?.file_name === "string" ? input.file_name : "";
  const conteudo = typeof input?.content === "string" ? input.content : "";
  const lido = lerNfse(
    { file_name: nome, content: conteudo },
    { aceitarAssinaturaNaoOficial: input?.aceitar_assinatura_nao_oficial === true },
  );
  const sha256 = createHash("sha256").update(conteudo, "utf8").digest("hex");

  if (!lido.ok) {
    if (lido.code === "NFE_CERTIFICADO" || lido.code === "NFE_ASSINATURA_NAO_OFICIAL") {
      const frase =
        lido.code === "NFE_ASSINATURA_NAO_OFICIAL"
          ? `Recusou uma NFS-e assinada fora da ICP-Brasil (titular ${String(lido.details?.emissor ?? "desconhecido")}, autoridade ${String(lido.details?.autoridade ?? "desconhecida")}, arquivo ${sha256})`
          : `Recusou uma NFS-e pelo certificado de quem a assinou (certificado ilegível, arquivo ${sha256})`;
      await db.$transaction(async (tx) => {
        await registrarNoHistorico(tx, ator, { action: "nota.recusada_certificado", target_type: "nota", summary: frase });
      });
    }
    return lido;
  }
  const nfse = lido.data;

  const daNota = await empresaDaNota(db, nfse.tomador.documento, { frase: "Quem tomou este serviço é", tipo: nfse.tomador.tipo });
  if (!daNota.ok) return daNota;
  const { empresa, lojaDaNota } = daNota.data;

  const desconto = nfse.valor_servico - nfse.valor_liquido;
  const gravar = () =>
    runSerializableTenantTransaction(db, async (tx) => {
      const repetida = await recusaDeRepetida(tx as unknown as TenantPrismaClient, nfse.chave);
      if (repetida) throw new RecusaDaNota(repetida);

      const fornecedor = await acharOuCriarFornecedor(tx, ator, { emitente: nfse.emitente, numero_da_nota: nfse.numero });
      const chave = formatarChave(nfse.chave);
      return gravarNotaNaTx(tx, ator, {
        company_id: empresa.id,
        establishment_id: lojaDaNota,
        supplier_id: fornecedor.id,
        origin: nfse.origem,
        access_key: nfse.chave,
        number: nfse.numero,
        series: nfse.serie,
        issued_at: nfse.emitida_em,
        authorized_at: nfse.autorizada_em,
        protocol: nfse.documento_nacional,
        emitter_document: nfse.emitente.documento,
        emitter_name: nfse.emitente.nome,
        recipient_document: nfse.tomador.documento,
        totals: { produtos: nfse.valor_servico, frete: 0, seguro: 0, desconto, outras: 0, ipi: 0, icms_st: 0, nota: nfse.valor_liquido },
        signature_official: nfse.assinatura_oficial,
        signature_issuer: nfse.assinatura_oficial ? null : nfse.certificado_emissor,
        signature_accepted_by_id: nfse.assinatura_oficial ? null : ator.id,
        file_name: nome.trim(),
        sha256,
        xml: conteudo,
        operation_nature: nfse.natureza,
        carrier_name: null,
        carrier_document: null,
        freight_payer: null,
        additional_info: informacoesDaNfse(nfse),
        notes: null,
        items: [
          {
            numero: 1,
            // É por este código que o vínculo do prestador lembra o centro de custo na próxima (Q578).
            codigo: `SERVICO-${nfse.codigo_do_servico}`,
            descricao: nfse.descricao.replace(/\s+/g, " ").slice(0, LIMITE_DA_DESCRICAO).trim(),
            ean: null,
            ncm: null,
            cfop: "",
            unidade: "UN",
            quantidade: "1",
            valor_unitario: reais(nfse.valor_servico),
            valor: nfse.valor_servico,
            frete: 0,
            seguro: 0,
            desconto,
            outras: 0,
            ipi: 0,
            icms_st: 0,
            em_total: true,
          },
        ],
        // A NFS-e não traz vencimento.
        installments: [],
        history: {
          action: nfse.assinatura_oficial ? "nota.importar" : "nota.importar_assinatura_nao_oficial",
          summary: nfse.assinatura_oficial
            ? `Importou a NFS-e ${nfse.numero} de ${fornecedor.name} (chave ${chave}, arquivo ${sha256})`
            : `Importou a NFS-e ${nfse.numero} de ${fornecedor.name} aceitando a assinatura não oficial de ${nfse.certificado_emissor} (chave ${chave}, arquivo ${sha256})`,
        },
      });
    });

  try {
    let id: string;
    try {
      id = await gravar();
    } catch (err) {
      // Duas notas diferentes do mesmo prestador novo: a segunda bate na unique do documento e, na segunda volta,
      // acha o fornecedor que a primeira criou.
      if (!ehUnico(err) || (await recusaDeRepetida(db, nfse.chave))) throw err;
      id = await gravar();
    }
    const criada = await acharCompleta(db, id);
    return criada ? ok(await viewDe(db, criada)) : fail("NOT_FOUND", "Nota não encontrada.", 404);
  } catch (err) {
    if (err instanceof RecusaDaNota) return err.recusa;
    if (isSerializableConflict(err) || ehUnico(err)) {
      const repetida = await recusaDeRepetida(db, nfse.chave);
      if (repetida) return repetida;
      return fail("NFE_CONFLITO", "Outra importação estava em andamento. Tente de novo.", 409, "file");
    }
    throw err;
  }
}
