import { createHash, randomUUID } from "node:crypto";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { Prisma } from "@/generated/prisma/client";
import { planejarApresentacao, planejarProdutoEmporio, type Ator, type PlanoDeApresentacao } from "@/lib/actions/emporio-catalogo";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { aoMeioDia, momentoDaEntrada } from "@/lib/emporio/datas";
import { exigir, papelDoEmporio, recusarCaixa, exigirUma, recusarPagamentoDeQuemLanca, lancaSemPagar } from "@/lib/emporio/papel";
import { isSerializableConflict, runSerializableTenantTransaction } from "@/lib/financial";
import { diaIsoEmBrasilia, ehDataCalendario, periodoDeDatasEmSaoPaulo } from "@/lib/dia-calendario";
import { registrarNoHistorico, type AcaoDoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { lerPagina, recortar } from "@/lib/emporio/paginacao";
import { SO_USO_E_CONSUMO, type TipoDoProduto } from "@/lib/emporio/tipo-do-produto";
import { lerNfe, type FretePorConta, type NfeLida } from "@/lib/emporio/nfe/ler-nfe";
import { chaveNfseValida, chaveValida, formatarChave, normalizarChave, tipoDoDocumento, type TipoDoDocumento } from "@/lib/emporio/nfe/chave";
import { FRASE_CHAVE_DE_NFSE } from "@/lib/emporio/nfe/digitada";
import { registrarFalha } from "@/lib/rate-limit";
import { cabeBonificacao, ehMercadoriaPaga, entraNaCompra, sugestaoPeloCfop, type ClasseDeConsumo, type Destino } from "@/lib/emporio/nfe/destino";
import { empresaDaNota } from "@/lib/emporio/nfe/empresa-da-nota";
import { calcularLancamento, dividirParcelas } from "@/lib/emporio/nfe/lancamento";
import { AbortarCompra, gravarCompraNaTx, lerCompraAction, planejarCompra, type CompraInput, type CompraView, type PlanoDeCompra } from "@/lib/actions/emporio-compras";
import { RecusaDespesa, gravarContaAvulsaNaTx, validarContaAvulsa, type CriarContaAvulsaInput } from "@/lib/actions/emporio-despesas";
import { avisarAprovadores, type PedidoDePagamentoView } from "@/lib/emporio/pedido-pagamento";
import { avisarFinanceiroDeContaLancada } from "@/lib/emporio/aviso-de-conta-lancada";
import { lojaVisivel, lojasDoAtor } from "@/lib/actions/emporio-catalogo";
import { exigirFolhaAtiva } from "@/lib/actions/emporio-centros-de-custo";
import { reaisBr } from "@/lib/numero-br";
import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";

/**
 * Meu Empório, Onda B1: as notas recebidas pelo XML da NF-e. Importar guarda a nota como veio (itens, duplicatas
 * e o XML) na situação `pendente`; descartar e voltar mudam só a situação. Nada aqui cria compra, estoque nem
 * lançamento financeiro: lançar a nota é a etapa seguinte. A permissão é a do dinheiro (`notas`).
 */

export type SituacaoDaNota = "pendente" | "lancada" | "descartada";
const SITUACOES: readonly string[] = ["pendente", "lancada", "descartada"];

export type NotaResumoView = {
  id: string;
  /** de onde a nota veio: XML assinado, XML sem a assinatura (aceito) ou digitada à mão */
  origin: "xml_assinado" | "xml_sem_assinatura" | "digitada";
  number: number;
  series: number;
  issued_at: string;
  supplier: { id: string; name: string; archived: boolean };
  emitter_document: string;
  company: { id: string; name: string };
  /** pela chave de acesso (Q571): 50 caracteres é NFS-e; 44 com modelo 57 é CT-e */
  document_kind: TipoDoDocumento;
  total_invoice: number;
  status: SituacaoDaNota;
  discard_reason: string | null;
  created_at: string;
  /** false: a cadeia do certificado não fecha na ICP-Brasil e alguém aceitou assim mesmo */
  signature_official: boolean;
  signature_issuer: string | null;
  signature_accepted_by: { id: string; name: string } | null;
  /** só na lançada: o que a nota gerou (bonificação conta como compra) */
  launched_as: "compra" | "despesa" | "compra_e_despesa" | null;
};

export type LancamentoDaNotaView = {
  establishment: { id: string; name: string };
  launched_at: string;
  launched_by: { id: string; name: string };
  purchase: { id: string; total: number; received_at: string | null; canceled_at: string | null } | null;
  entries: { id: string; description: string; amount: number; due_date: string | null; status: string }[];
  /** true: nada do que a nota gerou está ativo, e ela pode voltar para pendente */
  can_reopen: boolean;
};

export type SugestaoDoItem = {
  destination: Destino | null;
  /** só na despesa: nulo é Outra despesa */
  consumption_class: ClasseDeConsumo | null;
  /** é Uso e consumo, mas a pessoa precisa dizer se é Tributado ou ST */
  asks_consumption_class: boolean;
  emporio_product_id: string | null;
  presentation_id: string | null;
  cost_center_id: string | null;
  /** `correcao`: a escolha que o próprio item tinha antes do Corrigir lançamento */
  source: "correcao" | "vinculo" | "ean" | "cfop" | null;
  warning: string | null;
};

export type EscolhaDoItem = {
  destination: Destino;
  consumption_class: ClasseDeConsumo | null;
  product: { id: string; name: string } | null;
  presentation: { id: string; name: string } | null;
  cost_center: { id: string; name: string } | null;
};

const AVISO_ARQUIVADO = "O produto ligado antes foi arquivado.";
const AVISO_CENTRO_INVALIDO = "O centro de custo ligado antes foi desativado.";
const AVISO_EAN_REPETIDO = "Mais de uma embalagem tem este código de barras. Escolha o produto.";

export type NotaView = NotaResumoView & {
  access_key: string;
  protocol: string | null;
  /** `natOp` da nota; nulo nas notas antigas */
  operation_nature: string | null;
  carrier_name: string | null;
  carrier_document: string | null;
  freight_payer: FretePorConta | null;
  /** só XML: informações do fisco e complementares, só leitura */
  additional_info: string | null;
  /** anotação da própria empresa, editável em qualquer situação */
  notes: string | null;
  authorized_at: string | null;
  totals: {
    products: number;
    freight: number;
    insurance: number;
    discount: number;
    other: number;
    ipi: number;
    icms_st: number;
    invoice: number;
  };
  items: {
    item_number: number;
    supplier_code: string;
    description: string;
    ean: string | null;
    ncm: string | null;
    cfop: string;
    unit: string;
    quantity: number;
    unit_price: number;
    amount: number;
    freight: number;
    insurance: number;
    discount: number;
    other: number;
    ipi: number;
    icms_st: number;
    /** false: o valor do item não compõe o total da nota (`indTot` 0) */
    in_total: boolean;
    /** só na nota pendente: de onde vem a sugestão de destino e de ligação do item */
    suggestion: SugestaoDoItem | null;
    /** só na nota lançada: o que ficou gravado no item; nulo se o item não tem destino */
    chosen: EscolhaDoItem | null;
  }[];
  installments: { number: string; due_date: string; amount: number }[];
  imported_by: { id: string; name: string };
  discarded_by: { id: string; name: string } | null;
  discarded_at: string | null;
  file_name: string | null;
  launch: LancamentoDaNotaView | null;
  /** só na pendente: a loja cujo CNPJ é o do destinatário (Q518); o Lançar já vem com ela escolhida */
  suggested_establishment_id: string | null;
};

const NAO_ACHADA = () => fail("NOT_FOUND", "Nota não encontrada.", 404);

export class RecusaDaNota extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa da nota");
  }
}

export const ehUnico = (e: unknown) => (e as { code?: unknown })?.code === "P2002";
export const reais = (centavos: number) => (centavos / 100).toFixed(2);
const diaBr = (iso: string) => iso.split("-").reverse().join("/");
const ROTULO_DA_SITUACAO: Record<string, string> = { pendente: "Pendente", lancada: "Lançada", descartada: "Descartada" };

const DENTRO_DA_NOTA = {
  supplier: { select: { id: true, name: true, archived_at: true } },
  company: { select: { id: true, name: true } },
  imported_by: { select: { id: true, name: true } },
  discarded_by: { select: { id: true, name: true } },
  signature_accepted_by: { select: { id: true, name: true } },
  items: { orderBy: { item_number: "asc" as const } },
  installments: { orderBy: { due_date: "asc" as const } },
  establishment: { select: { id: true, name: true } },
  launched_by: { select: { id: true, name: true } },
  purchase: { select: { id: true, received_at: true, canceled_at: true, freight: true, items: { select: { item_total: true } } } },
  entries: {
    orderBy: { created_at: "asc" as const },
    include: { financial_entry: { select: { id: true, amount: true, due_date: true, status: true, emporio_manual_description: true } } },
  },
} satisfies Prisma.EmporioReceivedInvoiceInclude;

type NotaCompleta = Prisma.EmporioReceivedInvoiceGetPayload<{ include: typeof DENTRO_DA_NOTA; omit: { xml: true } }>;
type NotaDaLista = Prisma.EmporioReceivedInvoiceGetPayload<{
  select: {
    id: true; origin: true; access_key: true; number: true; series: true; issued_at: true; emitter_document: true; total_invoice: true;
    status: true; discard_reason: true; created_at: true; signature_official: true; signature_issuer: true;
    signature_accepted_by: { select: { id: true; name: true } };
    supplier: { select: { id: true; name: true; archived_at: true } }; company: { select: { id: true; name: true } };
    items: { select: { destination: true; in_total: true } };
  };
}>;

const SELECT_DA_LISTA = {
  id: true, origin: true, access_key: true, number: true, series: true, issued_at: true, emitter_document: true, total_invoice: true,
  status: true, discard_reason: true, created_at: true, signature_official: true, signature_issuer: true,
  signature_accepted_by: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true, archived_at: true } },
  company: { select: { id: true, name: true } },
  items: { select: { destination: true, in_total: true } },
} as const;

const n = (v: unknown) => decToNum(v) ?? 0;

/** Como as frases chamam o documento, com o artigo no gênero certo: "a NF 10", "o CT-e 10". */
export function documentoDaNota(nota: { access_key: string; number: number }) {
  const tipo = tipoDoDocumento(nota.access_key);
  if (tipo === "cte") return { nome: `CT-e ${nota.number}`, o: "o", do: "do", pelo: "pelo", no: "no", lancado: "lançado", ele: "ele" };
  return { nome: `${tipo === "nfse" ? "NFS-e" : "NF"} ${nota.number}`, o: "a", do: "da", pelo: "pela", no: "na", lancado: "lançada", ele: "ela" };
}

function lancadaComo(x: NotaDaLista): NotaResumoView["launched_as"] {
  if (x.status !== "lancada") return null;
  const compra = x.items.some((i) => entraNaCompra(i.destination));
  const despesas = x.items.filter((i) => i.destination === "despesa");
  // O brinde fora do total não gera despesa: junto de uma compra, ele não muda o nome do lançamento (Q563).
  if (compra) return despesas.some((i) => i.in_total) ? "compra_e_despesa" : "compra";
  return despesas.length > 0 ? "despesa" : null;
}

function viewDoLancamento(x: NotaCompleta): LancamentoDaNotaView | null {
  if (x.status !== "lancada" || !x.establishment || !x.launched_at || !x.launched_by) return null;
  const compra = x.purchase
    ? {
        id: x.purchase.id,
        total: (x.purchase.items.reduce((s, i) => s + Math.round(n(i.item_total) * 100), 0) + Math.round(n(x.purchase.freight) * 100)) / 100,
        received_at: isoOrNull(x.purchase.received_at),
        canceled_at: isoOrNull(x.purchase.canceled_at),
      }
    : null;
  const entries = x.entries
    .map((e) => ({
      id: e.financial_entry.id,
      description: e.financial_entry.emporio_manual_description ?? "Compra de mercadorias",
      amount: n(e.financial_entry.amount),
      due_date: isoOrNull(e.financial_entry.due_date),
      status: e.financial_entry.status as string,
    }))
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  return {
    establishment: x.establishment,
    launched_at: isoOrNull(x.launched_at) as string,
    launched_by: x.launched_by,
    purchase: compra,
    entries,
    can_reopen: (!compra || compra.canceled_at !== null) && entries.every((e) => e.status === "cancelled"),
  };
}

function viewResumo(x: NotaDaLista): NotaResumoView {
  return {
    id: x.id,
    origin: x.origin,
    number: x.number,
    series: x.series,
    issued_at: isoOrNull(x.issued_at) as string,
    supplier: { id: x.supplier.id, name: x.supplier.name, archived: x.supplier.archived_at !== null },
    emitter_document: x.emitter_document,
    company: x.company,
    document_kind: tipoDoDocumento(x.access_key),
    total_invoice: n(x.total_invoice),
    status: x.status,
    discard_reason: x.discard_reason,
    created_at: isoOrNull(x.created_at) as string,
    signature_official: x.signature_official,
    signature_issuer: x.signature_issuer,
    signature_accepted_by: x.signature_accepted_by,
    launched_as: lancadaComo(x),
  };
}

/** Nunca leva o XML. */
function viewCompleta(
  x: NotaCompleta,
  extras: { sugestoes: Map<number, SugestaoDoItem>; escolhas: Map<number, EscolhaDoItem> },
): NotaView {
  return {
    ...viewResumo(x),
    access_key: x.access_key,
    protocol: x.protocol,
    operation_nature: x.operation_nature,
    carrier_name: x.carrier_name,
    carrier_document: x.carrier_document,
    freight_payer: x.freight_payer,
    additional_info: x.additional_info,
    notes: x.notes,
    authorized_at: isoOrNull(x.authorized_at),
    totals: {
      products: n(x.total_products),
      freight: n(x.total_freight),
      insurance: n(x.total_insurance),
      discount: n(x.total_discount),
      other: n(x.total_other),
      ipi: n(x.total_ipi),
      icms_st: n(x.total_icms_st),
      invoice: n(x.total_invoice),
    },
    items: x.items.map((i) => ({
      item_number: i.item_number,
      supplier_code: i.supplier_code,
      description: i.description,
      ean: i.ean,
      ncm: i.ncm,
      cfop: i.cfop,
      unit: i.unit,
      quantity: n(i.quantity),
      unit_price: n(i.unit_price),
      amount: n(i.amount),
      freight: n(i.freight),
      insurance: n(i.insurance),
      discount: n(i.discount),
      other: n(i.other),
      ipi: n(i.ipi),
      icms_st: n(i.icms_st),
      in_total: i.in_total,
      suggestion: extras.sugestoes.get(i.item_number) ?? null,
      chosen: extras.escolhas.get(i.item_number) ?? null,
    })),
    installments: x.installments.map((p) => ({ number: p.number, due_date: p.due_date.toISOString().slice(0, 10), amount: n(p.amount) })),
    imported_by: x.imported_by,
    discarded_by: x.discarded_by,
    discarded_at: isoOrNull(x.discarded_at),
    file_name: x.file_name,
    launch: viewDoLancamento(x),
    suggested_establishment_id: x.status === "pendente" ? x.establishment_id : null,
  };
}

const CODIGO_DE_BARRAS = /^\d{8,14}$/;

/**
 * Sugestão de cada item da nota pendente: a escolha que ele tinha antes de corrigir (Q548), o vínculo do fornecedor, o
 * código de barras e o CFOP (§5.4, Q543), nesta ordem. No CT-e e na NFS-e o destino é fixo (Q583).
 */
async function sugerirItens(db: TenantPrismaClient, nota: NotaCompleta): Promise<Map<number, SugestaoDoItem>> {
  const links = await db.emporioSupplierItemLink.findMany({
    where: { supplier_id: nota.supplier_id, supplier_code: { in: nota.items.map((i) => i.supplier_code) } },
    include: {
      emporio_product: { select: { archived_at: true, kind: true } },
      presentation: { select: { archived_at: true } },
    },
  });
  const porCodigo = new Map(links.map((l) => [l.supplier_code, l]));

  // O item da nota corrigida ainda guarda a escolha dele: o vínculo é por código, e dois itens podem dividir um código.
  const corrigidos = nota.items.filter((i) => i.destination);
  const idsDosCorrigidos = (campo: "emporio_product_id" | "presentation_id") =>
    corrigidos.map((i) => i[campo]).filter((v): v is string => !!v);
  const arquivados = new Set(
    corrigidos.length === 0
      ? []
      : [
          ...(await db.emporioProduct.findMany({ where: { id: { in: idsDosCorrigidos("emporio_product_id") }, archived_at: { not: null } }, select: { id: true } })),
          ...(await db.productPresentation.findMany({ where: { id: { in: idsDosCorrigidos("presentation_id") }, archived_at: { not: null } }, select: { id: true } })),
        ].map((x) => x.id),
  );

  // Q715: na despesa, só vale o material ainda ativo e de uso e consumo, com a embalagem ativa dele.
  const idsDeDespesa = [...links, ...corrigidos]
    .filter((l) => l.destination === "despesa")
    .map((l) => l.emporio_product_id)
    .filter((v): v is string => !!v);
  const materiais = new Map(
    idsDeDespesa.length === 0
      ? []
      : (
          await db.emporioProduct.findMany({
            where: { id: { in: idsDeDespesa }, archived_at: null, ...SO_USO_E_CONSUMO, ...NAO_E_MAQUINA },
            select: { id: true, presentations: { where: { archived_at: null }, select: { id: true } } },
          })
        ).map((p) => [p.id, new Set(p.presentations.map((a) => a.id))] as const),
  );

  // Centro do vínculo que não serve mais para despesa (inativo, de outro tipo ou com subcentros) não vem pré-selecionado.
  const idsDeCentro = [...new Set([...links, ...corrigidos].map((l) => l.cost_center_id).filter((v): v is string => !!v))];
  const centrosBons = new Set<string>();
  if (idsDeCentro.length) {
    const centros = await db.emporioCostCenter.findMany({
      where: { id: { in: idsDeCentro }, active: true, type: "despesa", children: { none: {} } },
      select: { id: true },
    });
    for (const c of centros) centrosBons.add(c.id);
  }

  const eans = [...new Set(nota.items.map((i) => i.ean).filter((e): e is string => !!e && CODIGO_DE_BARRAS.test(e)))];
  const embalagens = eans.length
    ? await db.productPresentation.findMany({
        where: { barcode: { in: eans }, archived_at: null, emporio_product: { archived_at: null } },
        select: { id: true, barcode: true, emporio_product_id: true, emporio_product: { select: { kind: true } } },
      })
    : [];
  const porEan = new Map<string, typeof embalagens>();
  for (const e of embalagens) porEan.set(e.barcode as string, [...(porEan.get(e.barcode as string) ?? []), e]);

  // Q583: no CT-e e na NFS-e o item é o serviço. O vínculo e a correção só servem para lembrar o centro de custo.
  const destinoFixo = tipoDoDocumento(nota.access_key) !== "nfe";

  const mapa = new Map<number, SugestaoDoItem>();
  for (const item of nota.items) {
    const s: SugestaoDoItem = {
      destination: null, consumption_class: null, asks_consumption_class: false,
      emporio_product_id: null, presentation_id: null, cost_center_id: null, source: null, warning: null,
    };
    const peloCfop = sugestaoPeloCfop(item.cfop);
    const vinculo = porCodigo.get(item.supplier_code);
    const link = item.destination ? item : vinculo;
    if (link) {
      // Com destino fixo o produto ligado não é usado, então arquivado não esconde o centro de custo.
      const deDespesa = link.destination === "despesa";
      const arquivado =
        !destinoFixo &&
        !deDespesa &&
        (item.destination
          ? arquivados.has(item.emporio_product_id ?? "") || arquivados.has(item.presentation_id ?? "")
          : !!vinculo?.emporio_product?.archived_at || !!vinculo?.presentation?.archived_at);
      if (arquivado) s.warning = AVISO_ARQUIVADO;
      else {
        s.destination = link.destination;
        // Brinde é desta nota, e não do código: lembrado de outra, o item pago entraria a custo zero e sem conta a pagar.
        if (!item.destination && peloCfop && entraNaCompra(link.destination)) {
          if (peloCfop.destino === "bonificacao") s.destination = "bonificacao";
          else if (link.destination === "bonificacao") s.destination = vinculo?.emporio_product?.kind === "materia_prima" ? "materia_prima" : "mercadoria";
        }
        if (link.destination === "despesa") {
          if (link.consumption_class === null) {
            // Vínculo de antes da classificação: ela vem do CFOP, se ele disser despesa.
            if (peloCfop?.destino === "despesa") {
              s.consumption_class = peloCfop.classe;
              s.asks_consumption_class = peloCfop.pede_classe;
            }
          } else if (link.consumption_class !== "nao_se_aplica") {
            s.consumption_class = link.consumption_class;
          }
        }
        const embalagensDoMaterial = deDespesa ? materiais.get(link.emporio_product_id ?? "") : undefined;
        const semMaterial =
          deDespesa && (!embalagensDoMaterial || (!!link.presentation_id && !embalagensDoMaterial.has(link.presentation_id)));
        s.emporio_product_id = semMaterial ? null : link.emporio_product_id;
        s.presentation_id = semMaterial ? null : link.presentation_id;
        if (link.cost_center_id && centrosBons.has(link.cost_center_id)) s.cost_center_id = link.cost_center_id;
        else if (link.cost_center_id) s.warning = AVISO_CENTRO_INVALIDO;
        s.source = item.destination ? "correcao" : "vinculo";
      }
    }
    if (!destinoFixo && !s.source && item.ean && CODIGO_DE_BARRAS.test(item.ean)) {
      const achadas = porEan.get(item.ean) ?? [];
      const kind = achadas.length === 1 ? achadas[0].emporio_product.kind : null;
      // Q715: material não entra como bonificação; nesse CFOP a linha vem sem produto.
      if (achadas.length === 1 && !(kind === "uso_consumo" && peloCfop?.destino === "bonificacao")) {
        s.emporio_product_id = achadas[0].emporio_product_id;
        s.presentation_id = achadas[0].id;
        if (kind === "uso_consumo") {
          s.destination = "despesa";
          s.consumption_class = peloCfop?.destino === "despesa" ? peloCfop.classe : null;
          s.asks_consumption_class = s.consumption_class === null;
        } else {
          // O produto achado vale mais que o CFOP (5.102 é Uso e consumo e o esconderia); só a bonificação vence.
          s.destination = peloCfop?.destino === "bonificacao" ? "bonificacao" : kind === "materia_prima" ? "materia_prima" : "mercadoria";
        }
        s.warning = null;
        s.source = "ean";
      } else if (achadas.length > 1) {
        s.warning = AVISO_EAN_REPETIDO;
      }
    }
    if (!s.source && peloCfop) {
      s.destination = peloCfop.destino;
      s.consumption_class = peloCfop.classe;
      s.asks_consumption_class = peloCfop.pede_classe;
      s.source = "cfop";
    }
    // Q563: o lançamento recusa o item fora do total como mercadoria paga, venha a sugestão de onde vier.
    if (!item.in_total && ehMercadoriaPaga(s.destination)) s.destination = "bonificacao";
    // Q549 e Q583: frete e serviço são despesa sem classe, venha o que vier do CFOP ou do vínculo.
    if (destinoFixo) {
      s.destination = "despesa";
      s.consumption_class = null;
      s.asks_consumption_class = false;
      s.emporio_product_id = null;
      s.presentation_id = null;
    }
    mapa.set(item.item_number, s);
  }
  return mapa;
}

/** Nome não achado vira nulo, nunca texto vazio. */
function comNome(id: string | null, nomes: Map<string, string>): { id: string; name: string } | null {
  const name = id ? nomes.get(id) : undefined;
  return id && name ? { id, name } : null;
}

/** O que está gravado nos itens da nota lançada, com os nomes. */
async function escolhasDosItens(db: TenantPrismaClient, nota: NotaCompleta): Promise<Map<number, EscolhaDoItem>> {
  const comDestino = nota.items.filter((i) => i.destination);
  const ids = (campo: "emporio_product_id" | "presentation_id" | "cost_center_id") => [
    ...new Set(comDestino.map((i) => i[campo]).filter((v): v is string => !!v)),
  ];
  const [produtos, embalagens, centros] = await Promise.all([
    db.emporioProduct.findMany({ where: { id: { in: ids("emporio_product_id") } }, select: { id: true, product: { select: { name: true } } } }),
    db.productPresentation.findMany({ where: { id: { in: ids("presentation_id") } }, select: { id: true, name: true } }),
    db.emporioCostCenter.findMany({ where: { id: { in: ids("cost_center_id") } }, select: { id: true, name: true } }),
  ]);
  const nomeProduto = new Map(produtos.map((p) => [p.id, p.product.name]));
  const nomeEmbalagem = new Map(embalagens.map((p) => [p.id, p.name]));
  const nomeCentro = new Map(centros.map((c) => [c.id, c.name]));
  const mapa = new Map<number, EscolhaDoItem>();
  for (const i of comDestino) {
    mapa.set(i.item_number, {
      destination: i.destination as Destino,
      consumption_class: i.consumption_class === "nao_se_aplica" ? null : i.consumption_class,
      product: comNome(i.emporio_product_id, nomeProduto),
      presentation: comNome(i.presentation_id, nomeEmbalagem),
      cost_center: comNome(i.cost_center_id, nomeCentro),
    });
  }
  return mapa;
}

/** A view completa: sugestão na pendente, escolha gravada na lançada. */
export async function viewDe(db: TenantPrismaClient, nota: NotaCompleta): Promise<NotaView> {
  const sugestoes = nota.status === "pendente" ? await sugerirItens(db, nota) : new Map<number, SugestaoDoItem>();
  const escolhas = nota.status === "lancada" ? await escolhasDosItens(db, nota) : new Map<number, EscolhaDoItem>();
  return viewCompleta(nota, { sugestoes, escolhas });
}

export async function acharCompleta(db: TenantPrismaClient, id: string): Promise<NotaCompleta | null> {
  if (typeof id !== "string" || !id) return null;
  return db.emporioReceivedInvoice.findFirst({ where: { id }, include: DENTRO_DA_NOTA, omit: { xml: true } });
}

/**
 * A nota que já tem a chave, como recusa 409 com o id dela; nulo se não existe. `campo` é onde a tela mostra a
 * recusa: `file` no XML, `access_key` na nota digitada. A nota que alguém digitou à mão diz isso na frase.
 */
export async function recusaDeRepetida(db: TenantPrismaClient, chave: string, campo = "file"): Promise<ActionResult<never> | null> {
  const antiga = await db.emporioReceivedInvoice.findFirst({
    where: { access_key: chave },
    select: { id: true, status: true, created_at: true, origin: true },
  });
  if (!antiga) return null;
  const dia = diaBr(diaIsoEmBrasilia(antiga.created_at)).slice(0, 5);
  const como = antiga.origin === "digitada" ? "digitada à mão" : "recebida";
  return fail("NFE_REPETIDA", `Esta nota já foi ${como} em ${dia}, situação ${ROTULO_DA_SITUACAO[antiga.status]}.`, 409, campo, { id: antiga.id });
}

type EmitenteDaNota = {
  documento: string;
  tipo: "cnpj" | "cpf";
  nome: string;
  ie: string | null;
  endereco: {
    logradouro: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
    cep: string | null;
  };
};

/** Fornecedor arquivado com o mesmo CNPJ: a nota se liga a ele, sem desarquivar. Sem fornecedor, cadastra. */
export async function acharOuCriarFornecedor(
  tx: Prisma.TransactionClient,
  ator: Ator,
  dados: { emitente: EmitenteDaNota; numero_da_nota: number },
): Promise<{ id: string; name: string }> {
  const { emitente, numero_da_nota } = dados;
  const achado = await tx.emporioSupplier.findFirst({ where: { document: emitente.documento }, select: { id: true, name: true } });
  if (achado) return achado;
  const e = emitente.endereco;
  const fornecedor = await tx.emporioSupplier.create({
    data: scoped({
      kind: "externo" as const,
      person_kind: emitente.tipo === "cpf" ? ("pf" as const) : ("pj" as const),
      name: emitente.nome,
      document: emitente.documento,
      state_registration: emitente.ie,
      address_street: e.logradouro,
      address_number: e.numero,
      address_complement: e.complemento,
      address_district: e.bairro,
      city: e.cidade,
      address_state: e.uf,
      address_zip: e.cep,
    }) as Prisma.EmporioSupplierUncheckedCreateInput,
    select: { id: true, name: true },
  });
  await registrarNoHistorico(tx, ator, {
    action: "fornecedor.cadastrar",
    target_type: "fornecedor",
    target_id: fornecedor.id,
    summary: `Cadastrou o fornecedor ${fornecedor.name} pela nota ${numero_da_nota}`,
  });
  return fornecedor;
}

export type DadosDaNotaParaGravar = {
  company_id: string;
  establishment_id: string | null;
  supplier_id: string;
  origin: "xml_assinado" | "xml_sem_assinatura" | "digitada";
  access_key: string;
  number: number;
  series: number;
  issued_at: Date;
  authorized_at: Date | null;
  protocol: string | null;
  emitter_document: string;
  emitter_name: string;
  recipient_document: string;
  /** em centavos, como o leitor devolve */
  totals: { produtos: number; frete: number; seguro: number; desconto: number; outras: number; ipi: number; icms_st: number; nota: number };
  signature_official: boolean;
  signature_issuer: string | null;
  signature_accepted_by_id: string | null;
  file_name: string | null;
  sha256: string | null;
  xml: string | null;
  operation_nature: string | null;
  carrier_name: string | null;
  carrier_document: string | null;
  freight_payer: FretePorConta | null;
  additional_info: string | null;
  notes: string | null;
  /** valores em centavos, como o leitor devolve */
  items: NfeLida["itens"];
  installments: NfeLida["duplicatas"];
  /**
   * O registro no Histórico. `null` quando quem chama registra ele mesmo, na mesma transação: a conferência 19
   * do `npm run check` exige o `registrarNoHistorico` no arquivo da action (a nota digitada, em outro arquivo).
   */
  history: { action: AcaoDoHistorico; summary: string } | null;
};

/** Cria a nota pendente com os itens, as parcelas e, se pedido, o registro no Histórico. Devolve o id. */
export async function gravarNotaNaTx(tx: Prisma.TransactionClient, ator: Ator, dados: DadosDaNotaParaGravar): Promise<string> {
  const t = dados.totals;
  const nota = await tx.emporioReceivedInvoice.create({
    data: scoped({
      company_id: dados.company_id,
      establishment_id: dados.establishment_id,
      supplier_id: dados.supplier_id,
      origin: dados.origin,
      access_key: dados.access_key,
      number: dados.number,
      series: dados.series,
      issued_at: dados.issued_at,
      authorized_at: dados.authorized_at,
      protocol: dados.protocol,
      emitter_document: dados.emitter_document,
      emitter_name: dados.emitter_name,
      recipient_document: dados.recipient_document,
      total_products: reais(t.produtos),
      total_freight: reais(t.frete),
      total_insurance: reais(t.seguro),
      total_discount: reais(t.desconto),
      total_other: reais(t.outras),
      total_ipi: reais(t.ipi),
      total_icms_st: reais(t.icms_st),
      total_invoice: reais(t.nota),
      status: "pendente" as const,
      signature_official: dados.signature_official,
      signature_issuer: dados.signature_issuer,
      signature_accepted_by_id: dados.signature_accepted_by_id,
      imported_by_id: ator.id,
      file_name: dados.file_name,
      sha256: dados.sha256,
      xml: dados.xml,
      operation_nature: dados.operation_nature,
      carrier_name: dados.carrier_name,
      carrier_document: dados.carrier_document,
      freight_payer: dados.freight_payer,
      additional_info: dados.additional_info,
      notes: dados.notes,
    }),
    select: { id: true },
  });
  await tx.emporioReceivedInvoiceItem.createMany({
    data: dados.items.map((i) =>
      scoped({
        invoice_id: nota.id,
        item_number: i.numero,
        supplier_code: i.codigo,
        description: i.descricao,
        ean: i.ean,
        ncm: i.ncm,
        cfop: i.cfop,
        unit: i.unidade,
        quantity: i.quantidade,
        unit_price: i.valor_unitario,
        amount: reais(i.valor),
        freight: reais(i.frete),
        insurance: reais(i.seguro),
        discount: reais(i.desconto),
        other: reais(i.outras),
        ipi: reais(i.ipi),
        icms_st: reais(i.icms_st),
        in_total: i.em_total,
      }),
    ),
  });
  if (dados.installments.length > 0) {
    await tx.emporioReceivedInvoiceInstallment.createMany({
      data: dados.installments.map((d) =>
        scoped({ invoice_id: nota.id, number: d.numero, due_date: new Date(`${d.vencimento}T00:00:00Z`), amount: reais(d.valor) }),
      ),
    });
  }
  if (dados.history) {
    await registrarNoHistorico(tx, ator, {
      action: dados.history.action,
      target_type: "nota",
      target_id: nota.id,
      summary: dados.history.summary,
    });
  }
  return nota.id;
}

/** A nota guardada, no que a troca pelo XML original compara (Q688). Valores como o banco devolve. */
type GuardadaParaComparar = {
  emitter_document: string;
  recipient_document: string;
  protocol: string | null;
  number: number;
  series: number;
  issued_at: Date;
  total_products: unknown;
  total_freight: unknown;
  total_insurance: unknown;
  total_discount: unknown;
  total_other: unknown;
  total_ipi: unknown;
  total_icms_st: unknown;
  total_invoice: unknown;
  items: { item_number: number; supplier_code: string; unit: string; cfop: string; quantity: unknown; amount: unknown }[];
};

/** O CNPJ pode ter letras: tira só a pontuação. */
const soDocumento = (d: string) => d.replace(/[^0-9A-Za-z]/g, "").toUpperCase();

/** Os campos em que o XML original difere da cópia guardada; vazio é igual (Q688). */
export function diferencasDaOriginal(guardada: GuardadaParaComparar, lida: NfeLida): string[] {
  const dif: string[] = [];
  const comparar = (campo: string, a: unknown, b: unknown) => {
    if (a !== b) dif.push(campo);
  };
  comparar("emitter_document", soDocumento(guardada.emitter_document), soDocumento(lida.emitente.documento));
  comparar("recipient_document", soDocumento(guardada.recipient_document), soDocumento(lida.destinatario_cnpj));
  comparar("protocol", guardada.protocol, lida.protocolo);
  comparar("number", Number(guardada.number), Number(lida.numero));
  comparar("series", Number(guardada.series), Number(lida.serie));
  comparar("issued_at", guardada.issued_at.getTime(), lida.emitida_em.getTime());

  const t = lida.totais;
  const totais: [string, unknown, number][] = [
    ["products", guardada.total_products, t.produtos],
    ["freight", guardada.total_freight, t.frete],
    ["insurance", guardada.total_insurance, t.seguro],
    ["discount", guardada.total_discount, t.desconto],
    ["other", guardada.total_other, t.outras],
    ["ipi", guardada.total_ipi, t.ipi],
    ["icms_st", guardada.total_icms_st, t.icms_st],
    ["invoice", guardada.total_invoice, t.nota],
  ];
  for (const [nome, antes, cent] of totais) comparar(`totals.${nome}`, centavos(n(antes)), cent);

  if (guardada.items.length !== lida.itens.length) {
    dif.push("items");
    return dif;
  }
  const antigos = [...guardada.items].sort((a, b) => a.item_number - b.item_number);
  const novos = [...lida.itens].sort((a, b) => a.numero - b.numero);
  antigos.forEach((a, i) => {
    const b = novos[i];
    const item = `items[${a.item_number}]`;
    comparar(`${item}.item_number`, a.item_number, b.numero);
    comparar(`${item}.supplier_code`, a.supplier_code, b.codigo);
    comparar(`${item}.unit`, a.unit, b.unidade);
    comparar(`${item}.cfop`, a.cfop, b.cfop);
    comparar(`${item}.quantity`, n(a.quantity).toFixed(4), Number(b.quantidade).toFixed(4));
    comparar(`${item}.amount`, centavos(n(a.amount)), b.valor);
  });
  return dif;
}

export async function importarNotaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { file_name?: string; content?: string; aceitar_assinatura_nao_oficial?: boolean; aceitar_sem_assinatura?: boolean },
): Promise<ActionResult<NotaView & { replaced_original?: true }>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;

  // Toda tentativa conta, antes de ler o arquivo: ler assinatura e certificado custa.
  if ((await registrarFalha("emporio-nfe", ator.id, 30, 600)) > 30) {
    return fail("RATE_LIMITED", "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo.", 429);
  }

  // Importar guarda a nota na situação pendente: nenhum dinheiro, estoque nem compra muda.
  semEfeitoNoPeriodo("importar guarda a nota como pendente: não cria compra, estoque nem lançamento");

  const nome = typeof input?.file_name === "string" ? input.file_name : "";
  const conteudo = typeof input?.content === "string" ? input.content : "";
  // O aceite só vale com `true` de verdade (o agente do WhatsApp não passa pelo Zod da rota).
  const aceitou = input?.aceitar_assinatura_nao_oficial === true;
  const aceitouSemAssinatura = input?.aceitar_sem_assinatura === true;
  const lido = lerNfe(
    { file_name: nome, content: conteudo },
    { aceitarAssinaturaNaoOficial: aceitou, aceitarSemAssinatura: aceitouSemAssinatura },
  );
  const sha256 = createHash("sha256").update(conteudo, "utf8").digest("hex");

  if (!lido.ok) {
    if (lido.code === "NFE_CERTIFICADO" || lido.code === "NFE_ASSINATURA_NAO_OFICIAL") {
      const frase =
        lido.code === "NFE_ASSINATURA_NAO_OFICIAL"
          ? `Recusou uma NF assinada fora da ICP-Brasil (titular ${String(lido.details?.emissor ?? "desconhecido")}, autoridade ${String(lido.details?.autoridade ?? "desconhecida")}, arquivo ${sha256})`
          : `Recusou uma NF pelo certificado de quem a emitiu (certificado ilegível, arquivo ${sha256})`;
      await db.$transaction(async (tx) => {
        await registrarNoHistorico(tx, ator, { action: "nota.recusada_certificado", target_type: "nota", summary: frase });
      });
    }
    return lido;
  }
  const nfe = lido.data;

  const daNota = await empresaDaNota(db, nfe.destinatario_cnpj);
  if (!daNota.ok) return daNota;
  const { empresa, lojaDaNota } = daNota.data;

  let trocada = false;
  const gravar = () =>
    runSerializableTenantTransaction(db, async (tx) => {
      // A transação repete no conflito: quem perdeu a corrida relê a nota já trocada e cai na repetida.
      trocada = false;
      // Q688: só o original assinado sobre a cópia sem assinatura troca; só o arquivo e a assinatura mudam.
      const guardada =
        nfe.origem === "xml_assinado"
          ? await tx.emporioReceivedInvoice.findFirst({
              where: { access_key: nfe.chave, origin: "xml_sem_assinatura" },
              omit: { xml: true },
              include: { items: true, supplier: { select: { name: true } } },
            })
          : null;
      if (guardada) {
        const diferentes = diferencasDaOriginal(guardada, nfe);
        if (diferentes.length > 0) {
          throw new RecusaDaNota(
            fail("NFE_ORIGINAL_DIFERENTE", "O XML original não bate com a cópia guardada. A nota não foi trocada.", 409, "file", {
              id: guardada.id,
              differences: diferentes,
            }),
          );
        }
        semEfeitoNoPeriodo("a troca do arquivo não muda valor, estoque nem conta");
        await tx.emporioReceivedInvoice.update({
          where: { id: guardada.id },
          data: {
            origin: "xml_assinado",
            xml: conteudo,
            sha256,
            file_name: nome.trim(),
            signature_official: nfe.assinatura_oficial,
            signature_issuer: nfe.assinatura_oficial ? null : nfe.certificado_emissor,
            signature_accepted_by_id: nfe.assinatura_oficial ? null : ator.id,
          },
        });
        const naoOficial = nfe.assinatura_oficial ? "" : `, aceitando a assinatura não oficial de ${nfe.certificado_emissor}`;
        await registrarNoHistorico(tx, ator, {
          action: "nota.trocar_xml",
          target_type: "nota",
          target_id: guardada.id,
          summary: `Trocou a cópia da NF ${guardada.number} de ${guardada.supplier.name} pelo XML original${naoOficial} (chave ${formatarChave(nfe.chave)}, arquivo antes ${guardada.sha256}, depois ${sha256})`,
          changes: [{ campo: "Arquivo da nota (sha256)", antes: guardada.sha256, depois: sha256 }],
        });
        trocada = true;
        return guardada.id;
      }

      const repetida = await recusaDeRepetida(tx as unknown as TenantPrismaClient, nfe.chave);
      if (repetida) throw new RecusaDaNota(repetida);

      const fornecedor = await acharOuCriarFornecedor(tx, ator, { emitente: nfe.emitente, numero_da_nota: nfe.numero });

      const semAssinatura = nfe.origem === "xml_sem_assinatura";
      const chave = formatarChave(nfe.chave);
      const id = await gravarNotaNaTx(tx, ator, {
        company_id: empresa.id,
        // Q518: a loja que o CNPJ da nota apontou. Só sugestão: a nota segue pendente e nada muda até o Lançar.
        establishment_id: lojaDaNota,
        supplier_id: fornecedor.id,
        origin: nfe.origem,
        access_key: nfe.chave,
        number: nfe.numero,
        series: nfe.serie,
        issued_at: nfe.emitida_em,
        authorized_at: nfe.autorizada_em,
        protocol: nfe.protocolo,
        emitter_document: nfe.emitente.documento,
        emitter_name: nfe.emitente.nome,
        recipient_document: nfe.destinatario_cnpj,
        totals: nfe.totais,
        signature_official: nfe.assinatura_oficial,
        signature_issuer: nfe.assinatura_oficial || semAssinatura ? null : nfe.certificado_emissor,
        signature_accepted_by_id: nfe.assinatura_oficial ? null : ator.id,
        file_name: nome.trim(),
        sha256,
        xml: conteudo,
        operation_nature: nfe.natureza_operacao,
        carrier_name: nfe.transportadora.nome,
        carrier_document: nfe.transportadora.documento,
        freight_payer: nfe.transportadora.frete,
        additional_info: nfe.informacoes_complementares,
        notes: null,
        items: nfe.itens,
        installments: nfe.duplicatas,
        history: {
          action: semAssinatura ? "nota.importar_sem_assinatura" : nfe.assinatura_oficial ? "nota.importar" : "nota.importar_assinatura_nao_oficial",
          summary: semAssinatura
            ? `Importou a NF ${nfe.numero} de ${fornecedor.name} aceitando o XML sem a assinatura do emitente (chave ${chave}, arquivo ${sha256})`
            : nfe.assinatura_oficial
              ? `Importou a NF ${nfe.numero} de ${fornecedor.name} (chave ${chave}, arquivo ${sha256})`
              : `Importou a NF ${nfe.numero} de ${fornecedor.name} aceitando a assinatura não oficial de ${nfe.certificado_emissor} (chave ${chave}, arquivo ${sha256})`,
        },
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
      if (!ehUnico(err) || (await recusaDeRepetida(db, nfe.chave))) throw err;
      id = await gravar();
    }
    const criada = await acharCompleta(db, id);
    if (!criada) return NAO_ACHADA();
    const view = await viewDe(db, criada);
    return ok(trocada ? { ...view, replaced_original: true as const } : view);
  } catch (err) {
    if (err instanceof RecusaDaNota) return err.recusa;
    if (isSerializableConflict(err) || ehUnico(err)) {
      const repetida = await recusaDeRepetida(db, nfe.chave);
      if (repetida) return repetida;
      return fail("NFE_CONFLITO", "Outra importação estava em andamento. Tente de novo.", 409, "file");
    }
    throw err;
  }
}

export async function listarNotasAction(
  db: TenantPrismaClient,
  ator: Ator,
  filtros: {
    status?: string;
    company_id?: string;
    supplier_id?: string;
    issued_from?: string;
    issued_to?: string;
    page?: number;
    per_page?: number;
    order?: "asc" | "desc";
  } = {},
): Promise<ActionResult<{ linhas: NotaResumoView[]; total: number; page: number; per_page: number }>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  const pg = lerPagina(filtros, "notas");
  if (!pg.ok) return pg;
  if (filtros.status !== undefined && !SITUACOES.includes(filtros.status)) {
    return fail("VALIDATION_ERROR", "Escolha a situação: pendente, lançada ou descartada.", 422, "status");
  }
  for (const campo of ["issued_from", "issued_to"] as const) {
    if (filtros[campo] !== undefined && !ehDataCalendario(filtros[campo])) {
      return fail("VALIDATION_ERROR", "Informe uma data válida (AAAA-MM-DD).", 422, campo);
    }
  }
  const { since, until } = periodoDeDatasEmSaoPaulo(filtros.issued_from, filtros.issued_to);
  const where: Prisma.EmporioReceivedInvoiceWhereInput = {
    ...(filtros.status ? { status: filtros.status as SituacaoDaNota } : {}),
    ...(filtros.company_id ? { company_id: filtros.company_id } : {}),
    ...(filtros.supplier_id ? { supplier_id: filtros.supplier_id } : {}),
    ...(since || until ? { issued_at: { ...(since ? { gte: since } : {}), ...(until ? { lte: until } : {}) } } : {}),
  };
  const total = await db.emporioReceivedInvoice.count({ where });
  const { page, skip, take } = recortar(total, pg.data);
  const linhas = await db.emporioReceivedInvoice.findMany({
    where,
    select: SELECT_DA_LISTA,
    orderBy: [{ issued_at: pg.data.order }, { id: pg.data.order }],
    skip,
    take,
  });
  return ok({ linhas: linhas.map(viewResumo), total, page, per_page: pg.data.porPagina });
}

export async function lerNotaAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  const nota = await acharCompleta(db, id);
  return nota ? ok(await viewDe(db, nota)) : NAO_ACHADA();
}

// ---------------------------------------------------------------------------
// Bipar a chave (Onda B3, §5.5): só leitura. Nada aqui grava, nem no Histórico: quem grava é o receber.
// ---------------------------------------------------------------------------

const CHAVE_RUIM = () => fail("CHAVE_INVALIDA", "Este código não é uma chave de NF-e.", 422, "chave");
const CHAVE_DE_NFSE = () => fail("CHAVE_DE_NFSE", FRASE_CHAVE_DE_NFSE, 422, "chave");

/** Acha a nota pela chave, em qualquer situação. Para quem cuida das notas recebidas. */
export async function buscarNotaPelaChaveAction(
  db: TenantPrismaClient,
  ator: Ator,
  chave: string,
): Promise<ActionResult<{ id: string; status: SituacaoDaNota }>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  const accessKey = normalizarChave(chave);
  // Q689: a chave de 50 (NFS-e) também abre a nota; sem ela, a tela abre o formulário.
  if (!chaveValida(accessKey) && !chaveNfseValida(accessKey)) return CHAVE_RUIM();
  const nota = await db.emporioReceivedInvoice.findFirst({ where: { access_key: accessKey }, select: { id: true, status: true } });
  if (!nota) return fail("NOTA_NAO_ENCONTRADA", "Nenhuma nota com esta chave foi importada. Use Importar XML.", 404, "chave");
  return ok({ id: nota.id, status: nota.status });
}

/**
 * Acha a compra que a nota gerou, para quem recebe na loja. A nota que ainda não gerou compra recusa sem
 * devolver valor, itens nem fornecedor: o corpo da recusa só tem a frase.
 */
export async function buscarCompraPelaChaveAction(
  db: TenantPrismaClient,
  ator: Ator,
  chave: string,
): Promise<ActionResult<{ nota: { id: string; numero: number; serie: number; emitida_em: string }; compra: CompraView }>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "receber compra");
  if (foraDoCaixa) return foraDoCaixa;
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "entrada_fiscal"], "receber compra");
  if (neg) return neg;
  const accessKey = normalizarChave(chave);
  if (chaveNfseValida(accessKey)) return CHAVE_DE_NFSE();
  if (!chaveValida(accessKey)) return CHAVE_RUIM();

  const nota = await db.emporioReceivedInvoice.findFirst({
    where: { access_key: accessKey },
    select: { id: true, number: true, series: true, issued_at: true, status: true, purchase_id: true },
  });
  if (!nota) return fail("NOTA_NAO_ENCONTRADA", "Nenhuma nota com esta chave chegou ao escritório.", 404, "chave");
  if (nota.status === "pendente") return fail("NOTA_PENDENTE", "Esta nota ainda não foi lançada pelo escritório.", 409, "chave");
  if (nota.status === "descartada") {
    return fail("NOTA_DESCARTADA", "Esta nota foi descartada pelo escritório: ela não gera compra.", 409, "chave");
  }
  if (!nota.purchase_id) {
    return fail("NOTA_SEM_COMPRA", "Esta nota foi lançada sem compra de mercadoria: não há o que receber.", 409, "chave");
  }

  const compra = await db.emporioPurchase.findFirst({ where: { id: nota.purchase_id }, select: { establishment_id: true } });
  const visiveis = await lojasDoAtor(db, ator);
  if (!compra || (visiveis && !visiveis.has(compra.establishment_id))) {
    return fail("NOTA_DE_OUTRA_LOJA", "A compra desta nota é de outra loja.", 404, "chave");
  }
  const lida = await lerCompraAction(db, ator, nota.purchase_id);
  if (!lida.ok) return lida;
  return ok({
    nota: { id: nota.id, numero: nota.number, serie: nota.series, emitida_em: isoOrNull(nota.issued_at) as string },
    compra: lida.data,
  });
}

const SO_PENDENTE = () => fail("NFE_SITUACAO", "Só uma nota pendente pode ser descartada.", 422);
const SO_DESCARTADA = () => fail("NFE_SITUACAO", "Só uma nota descartada ou lançada pode voltar para pendente.", 422);
const GEROU_ATIVO = () =>
  fail("NFE_GEROU_ATIVO", "Para voltar esta nota, cancele antes a compra e arquive as contas que ela gerou.", 422);

export async function descartarNotaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason?: string },
): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  semEfeitoNoPeriodo("descartar só muda a situação da nota: não cria nem altera dinheiro");

  const nota = await acharCompleta(db, id);
  if (!nota) return NAO_ACHADA();
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  const doc = documentoDaNota(nota);
  if (!motivo) return fail("VALIDATION_ERROR", "Diga por que a nota não gera nada aqui.", 422, "reason");
  if (motivo.length < 3 || motivo.length > 500) {
    return fail("VALIDATION_ERROR", "O motivo deve ter de 3 a 500 caracteres.", 422, "reason");
  }
  if (nota.status !== "pendente") return SO_PENDENTE();

  const hash = await sha(db, nota.id);
  const resultado = await db.$transaction(async (tx) => {
    // Só vira descartada quem ainda está pendente: dois descartes ao mesmo tempo, um só vale.
    const r = await tx.emporioReceivedInvoice.updateMany({
      where: { id: nota.id, status: "pendente" },
      data: { status: "descartada", discard_reason: motivo, discarded_at: new Date(), discarded_by_id: ator.id },
    });
    if (r.count === 0) return false;
    await registrarNoHistorico(tx, ator, {
      action: "nota.descartar",
      target_type: "nota",
      target_id: nota.id,
      summary: `Descartou ${doc.o} ${doc.nome} de ${nota.supplier.name} (chave ${formatarChave(nota.access_key)}${trechoDoArquivo(hash)}): ${motivo}`,
    });
    return true;
  });
  if (!resultado) return SO_PENDENTE();
  const nova = await acharCompleta(db, nota.id);
  return nova ? ok(await viewDe(db, nova)) : NAO_ACHADA();
}

/** Q715: nota que deixa de estar lançada leva junto as entradas de material, mesmo que o saldo fique negativo. */
export async function cancelarEntradasDeMaterialNaTx(tx: Prisma.TransactionClient, notaId: string): Promise<number> {
  const r = await tx.stockMovement.updateMany({
    where: { received_invoice_item: { invoice_id: notaId }, canceled_at: null },
    data: { canceled_at: new Date(), canceled_reason: "A nota voltou para pendente" },
  });
  return r.count;
}

export const trechoDasEntradas = (total: number) =>
  total === 0 ? "" : total === 1 ? "; 1 entrada de material saiu do estoque" : `; ${total} entradas de material saíram do estoque`;

/** Q612, Q627: a recusa de quem lança sem pagar, no lançamento que não é dele ou já foi pago. */
export const recusaDeDesfazerDoFiscal = () =>
  fail("FORBIDDEN", "Você só desfaz o lançamento que fez e que ainda não tem pagamento.", 403);

export async function voltarNotaParaPendenteAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  semEfeitoNoPeriodo("voltar só muda a situação da nota: não cria nem altera dinheiro");

  const nota = await acharCompleta(db, id);
  if (!nota) return NAO_ACHADA();
  if (nota.status === "pendente") return SO_DESCARTADA();
  const daLancada = nota.status === "lancada";
  const soOQueLancou = daLancada && lancaSemPagar(await papelDoEmporio(db, ator));
  if (soOQueLancou && nota.launched_by_id !== ator.id) return recusaDeDesfazerDoFiscal();
  const doc = documentoDaNota(nota);

  const hash = await sha(db, nota.id);
  const resultado = await db.$transaction(async (tx) => {
    if (daLancada) {
      // Só volta quando nada do que a nota gerou está ativo: a compra cancelada (ou sem compra) e toda conta cancelada.
      const gerou = await tx.emporioReceivedInvoice.findFirst({
        where: { id: nota.id },
        select: { purchase: { select: { canceled_at: true } }, entries: { select: { financial_entry: { select: { status: true } } } } },
      });
      const ativo = !!gerou && ((!!gerou.purchase && !gerou.purchase.canceled_at) || gerou.entries.some((e) => e.financial_entry.status !== "cancelled"));
      if (ativo) return "ativo" as const;
    }
    const r = await tx.emporioReceivedInvoice.updateMany({
      where: { id: nota.id, status: daLancada ? "lancada" : "descartada", ...(soOQueLancou ? { launched_by_id: ator.id } : {}) },
      data: daLancada
        ? { status: "pendente", establishment_id: null, purchase_id: null, launched_at: null, launched_by_id: null }
        : { status: "pendente", discard_reason: null, discarded_at: null, discarded_by_id: null },
    });
    if (r.count === 0) return "mudou" as const;
    const saidas = daLancada ? await cancelarEntradasDeMaterialNaTx(tx as unknown as Prisma.TransactionClient, nota.id) : 0;
    if (daLancada) {
      await tx.emporioReceivedInvoiceEntry.deleteMany({ where: { invoice_id: nota.id } });
      await tx.emporioReceivedInvoiceItem.updateMany({
        where: { invoice_id: nota.id },
        data: { destination: null, consumption_class: null, emporio_product_id: null, presentation_id: null, cost_center_id: null },
      });
    }
    await registrarNoHistorico(tx, ator, {
      action: "nota.voltar_pendente",
      target_type: "nota",
      target_id: nota.id,
      summary: `Voltou ${doc.o} ${doc.nome} de ${nota.supplier.name} para pendente${daLancada ? ` (estava ${doc.lancado})` : ""} (chave ${formatarChave(nota.access_key)}${trechoDoArquivo(hash)})${trechoDasEntradas(saidas)}`,
    });
    return "ok" as const;
  });
  if (resultado === "ativo") return GEROU_ATIVO();
  if (resultado === "mudou") return SO_DESCARTADA();
  const nova = await acharCompleta(db, nota.id);
  return nova ? ok(await viewDe(db, nova)) : NAO_ACHADA();
}

// ---------------------------------------------------------------------------
// Lançar a nota (Onda B2, §5.4): a compra, as contas da despesa e o vínculo de cada item, numa transação só.
// ---------------------------------------------------------------------------

const DESTINOS: readonly string[] = ["mercadoria", "materia_prima", "despesa", "bonificacao"];
const CLASSES: readonly string[] = ["tributado", "st", "servico"];

export type LancarNotaInput = {
  establishment_id: string;
  purchased_at: Date;
  received: boolean;
  items: {
    item_number: number;
    destination: Destino;
    /** só na despesa: Tributado ou ST é Uso e consumo, `servico` é Prestação de serviço; ausente ou nulo é Outra despesa */
    consumption_class?: ClasseDeConsumo | null;
    /** na despesa (Q714), só em Uso e consumo: o material que entra no estoque */
    emporio_product_id?: string | null;
    presentation_id?: string | null;
  }[];
  cost_center_id?: string | null;
  payment?:
    | { kind: "a_vista"; paid_from: { establishment_id?: string | null; bank_account_id?: string | null; cash_register_id?: string | null } }
    | { kind: "parcelas"; installments: { due_date: Date; amount: number }[] };
  confirmar_saldo_negativo?: boolean;
};

const idOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const dataOk = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const centavos = (v: number) => Math.round(v * 100);
const brl = (cent: number) => reaisBr(cent / 100);
const RECUSA_ITENS = (msg: string) => fail("VALIDATION_ERROR", msg, 422, "items");
const DESTINO_FIXO: Record<Exclude<TipoDoDocumento, "nfe">, string> = {
  cte: "No CT-e o destino é sempre Prestação de serviço de transporte.",
  nfse: "Na NFS-e o destino é sempre Prestação de serviço.",
};

/** A origem do dinheiro vem da rota como `paid_from`; a conta avulsa a chama de `from`. */
function recusaDoCampo(r: ActionResult<never>): ActionResult<never> {
  if (r.ok) return r;
  // O `paid_at` da despesa paga é a própria data da compra.
  if (r.field === "from") return { ...r, field: "paid_from" };
  if (r.field === "paid_at") return { ...r, field: "purchased_at" };
  return r;
}

export async function lancarNotaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: LancarNotaInput,
): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  if (input?.payment?.kind === "a_vista") {
    const semPagar = await recusarPagamentoDeQuemLanca(db, ator, "a_prazo", "payment");
    if (semPagar) return semPagar;
  }

  const nota = await acharCompleta(db, id);
  if (!nota) return NAO_ACHADA();
  if (nota.status !== "pendente") return fail("NFE_SITUACAO", "Só uma nota pendente pode ser lançada.", 422);

  const fornecedor = await db.emporioSupplier.findFirst({ where: { id: nota.supplier_id }, select: { kind: true, name: true, archived_at: true } });
  if (fornecedor?.archived_at) {
    return fail(
      "FORNECEDOR_ARQUIVADO",
      `O fornecedor ${fornecedor.name} está arquivado: desarquive em Fornecedores para lançar esta nota.`,
      422,
    );
  }

  // A loja: ativa, visível e da empresa da nota.
  const lojaId = idOuNulo(input?.establishment_id);
  if (!lojaId) return fail("VALIDATION_ERROR", "Escolha a loja.", 422, "establishment_id");
  const loja = await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true, name: true, company_id: true, archived_at: true } });
  if (!loja || !(await lojaVisivel(db, ator, loja.id))) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  if (loja.archived_at) return fail("VALIDATION_ERROR", "Essa loja está arquivada.", 422, "establishment_id");
  if (loja.company_id !== nota.company_id) return fail("VALIDATION_ERROR", "Esta loja não é da empresa da nota.", 422, "establishment_id");
  if (!dataOk(input.purchased_at)) return fail("VALIDATION_ERROR", "Informe a data da compra.", 422, "purchased_at");
  input = { ...input, purchased_at: aoMeioDia(input.purchased_at) };
  if (typeof input.received !== "boolean") return fail("VALIDATION_ERROR", "Informe se a mercadoria já chegou.", 422, "received");

  // Itens: todo item da nota aparece uma vez, com destino.
  if (!Array.isArray(input.items)) return RECUSA_ITENS("Confira o destino de cada item da nota.");
  const tipo = tipoDoDocumento(nota.access_key);
  const escolhidos = new Map<number, LancarNotaInput["items"][number]>();
  let sugestoes: Map<number, SugestaoDoItem> | null = null;
  for (const [indice, it] of input.items.entries()) {
    const num = it?.item_number;
    if (!Number.isInteger(num) || !nota.items.some((x) => x.item_number === num) || escolhidos.has(num)) {
      return RECUSA_ITENS("Confira os itens: algum não é desta nota ou aparece mais de uma vez.");
    }
    if (typeof it.destination !== "string" || !DESTINOS.includes(it.destination)) return RECUSA_ITENS(`Escolha o destino do item ${num}.`);
    // Q583: vale também para o Corrigir lançamento, que volta a nota para este mesmo Lançar.
    if (tipo !== "nfe" && (it.destination !== "despesa" || (it.consumption_class ?? null) !== null)) {
      return fail("VALIDATION_ERROR", DESTINO_FIXO[tipo], 422, `items.${indice}.destination`);
    }
    // Q563: o brinde não é pago, então no estoque ele só entra como bonificação (custo zero).
    if (ehMercadoriaPaga(it.destination) && nota.items.find((x) => x.item_number === num)?.in_total === false) {
      return fail("VALIDATION_ERROR", `O item ${num} não entra no total da nota. Escolha Bonificação.`, 422, `items.${indice}.destination`);
    }
    const classe = it.consumption_class ?? null;
    if (classe !== null && !CLASSES.includes(classe)) return RECUSA_ITENS(`Escolha Tributado, ST ou Prestação de serviço no item ${num}.`);
    if (classe !== null && it.destination !== "despesa") {
      return RECUSA_ITENS(`O item ${num} não é despesa: tire a classificação Tributado, ST ou Prestação de serviço.`);
    }
    // Q603: o motivo vem só do que o servidor conhece da nota, nunca do corpo.
    if (it.destination === "bonificacao") {
      const item = nota.items.find((x) => x.item_number === num)!;
      sugestoes ??= await sugerirItens(db, nota);
      const sugerido = sugestoes.get(num)?.destination ?? null;
      if (!cabeBonificacao({ cfop: item.cfop, in_total: item.in_total, sugerido, gravado: item.destination })) {
        return fail("VALIDATION_ERROR", `O item ${num} não é bonificação: escolha outro destino.`, 422, `items.${indice}.destination`);
      }
    }
    escolhidos.set(num, it);
  }
  if (escolhidos.size !== nota.items.length) return RECUSA_ITENS("Todo item da nota precisa de um destino.");

  const centroDaDespesa = idOuNulo(input.cost_center_id);
  const temDespesa = [...escolhidos.values()].some((i) => i.destination === "despesa");
  if (temDespesa && !centroDaDespesa) return fail("VALIDATION_ERROR", "Escolha o centro de custo da despesa.", 422, "cost_center_id");
  // A folha vale mesmo quando a parte da despesa dá zero e nenhuma conta chega a validá-la.
  if (temDespesa) {
    const recusaDoCentro = await exigirFolhaAtiva(db as unknown as Parameters<typeof exigirFolhaAtiva>[0], centroDaDespesa as string, "despesa");
    if (recusaDoCentro) return recusaDoCentro;
  }
  if (fornecedor?.kind === "propriedade") return RECUSA_ITENS("Esta nota é de uma propriedade do Dono: lance pela tela de Compras.");

  const idsDeProduto = [...new Set([...escolhidos.values()].map((i) => idOuNulo(i.emporio_product_id)).filter((v): v is string => !!v))];
  const produtos = idsDeProduto.length
    ? await db.emporioProduct.findMany({
        where: { id: { in: idsDeProduto } },
        select: {
          id: true, product_id: true, base_unit: true, kind: true, archived_at: true,
          product: { select: { name: true } },
          presentations: { select: { id: true, base_qty: true, archived_at: true } },
        },
      })
    : [];
  const produtoPorId = new Map(produtos.map((p) => [p.id, p]));
  const recusaDeQuantidade = (numero: number, base: number, unidade: string) =>
    unidade === "unidade" && !Number.isInteger(base)
      ? RECUSA_ITENS(
          `O item ${numero} dá ${base.toLocaleString("pt-BR")} na unidade-base, e o produto só aceita quantidade inteira. Escolha outra embalagem.`,
        )
      : null;

  // Q714: o produto na linha de despesa (e o material fora dela), antes de qualquer gravação.
  const NAO_E_MATERIAL = (num: number, campo: string) =>
    fail("NAO_E_USO_E_CONSUMO", `O item ${num}: só material de uso e consumo pode ser ligado a uma despesa.`, 422, campo);
  const MATERIAL_ARQUIVADO = () => RECUSA_ITENS("Um dos produtos está arquivado.");
  const entradas = new Map<number, { emporio_product_id: string; campo: string; product_id: string; quantity: number }>();
  for (const [indice, e] of input.items.entries()) {
    const produtoId = idOuNulo(e.emporio_product_id);
    if (!produtoId) continue;
    const campo = `items.${indice}.emporio_product_id`;
    const num = e.item_number;
    const p = produtoPorId.get(produtoId);
    if (e.destination !== "despesa") {
      if (p?.kind !== "uso_consumo") continue;
      return fail(
        "PRODUTO_DE_USO_E_CONSUMO",
        `O item ${num} aponta para ${p.product.name}, que é material de uso e consumo. Escolha o destino Uso e consumo.`,
        422,
        campo,
      );
    }
    if (tipo !== "nfe" || (e.consumption_class !== "tributado" && e.consumption_class !== "st")) {
      return fail("NAO_E_USO_E_CONSUMO", `O item ${num}: só a linha de Uso e consumo aceita produto.`, 422, campo);
    }
    // Produto e embalagem: as mesmas recusas da linha de mercadoria.
    if (!p) return fail("NOT_FOUND", "Produto não encontrado.", 404, "items");
    if (p.kind !== "uso_consumo") return NAO_E_MATERIAL(num, campo);
    if (p.archived_at) return MATERIAL_ARQUIVADO();
    const embalagemId = idOuNulo(e.presentation_id);
    const emb = embalagemId ? p.presentations.find((x) => x.id === embalagemId) : undefined;
    if (embalagemId && !emb) return RECUSA_ITENS("A apresentação não pertence ao produto.");
    if (emb?.archived_at) return RECUSA_ITENS("Uma das apresentações está arquivada.");
    const base = Math.round(n(nota.items.find((x) => x.item_number === num)!.quantity) * (emb ? n(emb.base_qty) : 1) * 1000) / 1000;
    if (!(base > 0)) return RECUSA_ITENS("A quantidade de cada item deve ser maior que zero.");
    const quebrada = recusaDeQuantidade(num, base, p.base_unit);
    if (quebrada) return quebrada;
    entradas.set(num, { emporio_product_id: p.id, campo, product_id: p.product_id, quantity: base });
  }

  for (const item of nota.items) {
    const e = escolhidos.get(item.item_number)!;
    if (!entraNaCompra(e.destination)) continue;
    const produtoId = idOuNulo(e.emporio_product_id);
    if (!produtoId) return RECUSA_ITENS(`Ligue o item ${item.item_number} (${item.description}) a um produto.`);
    const p = produtoPorId.get(produtoId);
    if (!p) return fail("NOT_FOUND", "Produto não encontrado.", 404, "items");
    const emb = idOuNulo(e.presentation_id) ? p.presentations.find((x) => x.id === idOuNulo(e.presentation_id)) : undefined;
    const base = Math.round(n(item.quantity) * (emb ? n(emb.base_qty) : 1) * 1000) / 1000;
    const quebrada = recusaDeQuantidade(item.item_number, base, p.base_unit);
    if (quebrada) return quebrada;
  }

  const doc = documentoDaNota(nota);

  // O cálculo (§5.4).
  const destinos = new Map<number, Destino>([...escolhidos].map(([num, it]) => [num, it.destination]));
  const calc = calcularLancamento(
    {
      total_invoice: n(nota.total_invoice),
      items: nota.items.map((i) => ({
        item_number: i.item_number, amount: n(i.amount), freight: n(i.freight), insurance: n(i.insurance), other: n(i.other),
        ipi: n(i.ipi), icms_st: n(i.icms_st), discount: n(i.discount), in_total: i.in_total,
      })),
    },
    destinos,
  );
  if (calc.ajuste_sem_destino_cent !== 0) {
    // Item fora do total como despesa não carrega valor (Q563): a frase de "tudo bonificação" seria falsa.
    if ([...destinos.values()].some((d) => d !== "bonificacao")) {
      return RECUSA_ITENS(`A nota tem ${brl(calc.ajuste_sem_destino_cent)} a pagar e nenhum item do total está com destino pago. Escolha outro destino para um item do total, ou confira a nota com o fornecedor.`);
    }
    return RECUSA_ITENS(`A nota tem ${brl(calc.ajuste_sem_destino_cent)} a pagar e todos os itens estão como bonificação. Escolha outro destino para pelo menos um item.`);
  }
  if (calc.algum_valor_negativo) {
    return RECUSA_ITENS(`Os valores desta nota não fecham com o total: o item ${calc.primeiro_item_negativo} ficaria com valor negativo. Confira a nota com o fornecedor.`);
  }

  // O pagamento: à vista é uma parcela paga na data da compra; a prazo, as parcelas da nota.
  const aPagar = calc.a_pagar_cent;
  type Parcela = { due_date: Date; cent: number; paid: boolean };
  let parcelas: Parcela[] = [];
  const pg = input.payment;
  if (aPagar === 0) {
    if (pg != null) return fail("VALIDATION_ERROR", "Esta nota não tem nada a pagar: tire o pagamento.", 422, "payment");
  } else {
    if (!pg || (pg.kind !== "a_vista" && pg.kind !== "parcelas")) {
      return fail("VALIDATION_ERROR", "Escolha como a nota será paga: à vista ou em parcelas.", 422, "payment");
    }
    if (pg.kind === "a_vista") {
      parcelas = [{ due_date: input.purchased_at, cent: aPagar, paid: true }];
    } else {
      const lista = pg.installments;
      if (!Array.isArray(lista) || lista.length === 0) return fail("VALIDATION_ERROR", "Informe as parcelas.", 422, "installments");
      for (const p of lista) {
        if (typeof p?.amount !== "number" || !Number.isFinite(p.amount) || centavos(p.amount) <= 0 || !dataOk(p.due_date)) {
          return fail("VALIDATION_ERROR", "Cada parcela precisa de valor maior que zero e vencimento.", 422, "installments");
        }
      }
      const soma = lista.reduce((s, p) => s + centavos(p.amount), 0);
      if (soma !== aPagar) {
        return fail("VALIDATION_ERROR", `As parcelas somam ${brl(soma)} e a nota tem ${brl(aPagar)} a pagar.`, 422, "installments");
      }
      parcelas = lista.map((p) => ({ due_date: p.due_date, cent: centavos(p.amount), paid: false }));
    }
  }
  const divisao = parcelas.length > 0 ? dividirParcelas(parcelas.map((p) => p.cent), calc.compra_cent) : { compra: [], despesa: [] };
  if (!divisao) {
    return fail("VALIDATION_ERROR", "As parcelas são pequenas demais para dividir entre a compra e a despesa. Ajuste os valores das parcelas.", 422, "installments");
  }
  const paidFrom = pg?.kind === "a_vista" ? pg.paid_from : undefined;

  // A compra (mercadoria e bonificação), planejada fora da transação.
  const itensDaCompra = nota.items
    .map((i) => ({ i, e: escolhidos.get(i.item_number)!, c: calc.itens.find((x) => x.item_number === i.item_number)! }))
    .filter((x) => entraNaCompra(x.e.destination));
  let plano: PlanoDeCompra | null = null;
  if (itensDaCompra.length > 0) {
    const lancamentos = divisao.compra
      .map((c, idx) => ({ amount: c / 100, due_date: parcelas[idx].due_date, paid: parcelas[idx].paid }))
      .filter((l) => l.amount > 0);
    const planejada = await planejarCompra(
      db,
      ator,
      {
        operation_key: `nota-${nota.id}-${randomUUID()}`,
        establishment_id: loja.id,
        supplier_id: nota.supplier_id,
        purchased_at: input.purchased_at,
        received: input.received,
        items: itensDaCompra.map(({ i, e, c }) => ({
          emporio_product_id: idOuNulo(e.emporio_product_id) as string,
          presentation_id: idOuNulo(e.presentation_id),
          quantity: n(i.quantity),
          item_total: ehMercadoriaPaga(e.destination) ? (c.valor_cent - c.frete_cent) / 100 : 0,
        })),
        payment: paidFrom ? ({ paid_from: paidFrom } as unknown as CompraInput["payment"]) : undefined,
        notes: doc.nome,
        confirmar_saldo_negativo: input.confirmar_saldo_negativo,
      },
      { partes_do_frete: itensDaCompra.map(({ e, c }) => (ehMercadoriaPaga(e.destination) ? c.frete_cent / 100 : 0)), lancamentos },
    );
    if (!planejada.ok) return recusaDoCampo(planejada);
    plano = planejada.data;
  }

  // As contas da despesa: uma por parcela que tem parte de despesa.
  const contas: { input: CriarContaAvulsaInput; validada: Extract<Awaited<ReturnType<typeof validarContaAvulsa>>, { ok: true }>["data"] }[] = [];
  for (let idx = 0; idx < parcelas.length; idx++) {
    if (divisao.despesa[idx] <= 0) continue;
    const p = parcelas[idx];
    const entrada: CriarContaAvulsaInput = {
      establishment_id: loja.id,
      description: parcelas.length === 1 ? doc.nome : `${doc.nome}, parcela ${idx + 1} de ${parcelas.length}`,
      amount: divisao.despesa[idx] / 100,
      due_date: p.due_date,
      status: p.paid ? "paid" : "pending",
      emporio_supplier_id: nota.supplier_id,
      cost_center_id: centroDaDespesa as string,
      ...(p.paid
        ? { paid_at: input.purchased_at, from: { establishment_id: paidFrom?.establishment_id, bank_account_id: paidFrom?.bank_account_id }, cash_register_id: paidFrom?.cash_register_id }
        : {}),
      confirmar_saldo_negativo: input.confirmar_saldo_negativo,
    };
    const v = await validarContaAvulsa(db, ator, entrada);
    if (!v.ok) return recusaDoCampo(v);
    contas.push({ input: entrada, validada: v.data });
  }

  const hash = await sha(db, nota.id);
  const rotulo = plano && contas.length > 0 ? "compra e despesa" : plano ? "compra" : "despesa";
  try {
    const pedidos = await runSerializableTenantTransaction(db, async (tx) => {
      // Só sai de pendente quem ainda está pendente: dois lançamentos ao mesmo tempo, um só passa.
      const r = await tx.emporioReceivedInvoice.updateMany({
        where: { id: nota.id, status: "pendente" },
        data: { status: "lancada", establishment_id: loja.id, launched_at: new Date(), launched_by_id: ator.id },
      });
      if (r.count === 0) throw new RecusaDaNota(fail("NFE_SITUACAO", "Só uma nota pendente pode ser lançada.", 422));

      // O material relido aqui: se acabou de virar venda, a entrada sem custo mexeria no custo médio dele.
      if (entradas.size > 0) {
        const agora = await tx.emporioProduct.findMany({
          where: { id: { in: [...entradas.values()].map((x) => x.emporio_product_id) } },
          select: { id: true, kind: true, archived_at: true },
        });
        for (const [num, x] of entradas) {
          const p = agora.find((a) => a.id === x.emporio_product_id);
          if (p?.kind !== "uso_consumo") throw new RecusaDaNota(NAO_E_MATERIAL(num, x.campo));
          if (p.archived_at) throw new RecusaDaNota(MATERIAL_ARQUIVADO());
        }
      }
      // Q298: nota lançada hoje entra na hora do lançamento, depois de uma contagem feita antes.
      const entrouEm = momentoDaEntrada(input.purchased_at);

      const ids: string[] = [];
      if (plano) {
        const compraId = await gravarCompraNaTx(tx, ator, plano);
        await tx.emporioReceivedInvoice.update({ where: { id: nota.id }, data: { purchase_id: compraId } });
        const deCompra = await tx.financialEntry.findMany({ where: { related_module: "emporio", related_id: compraId }, select: { id: true } });
        ids.push(...deCompra.map((e) => e.id));
      }
      const aAvisar: PedidoDePagamentoView[] = [];
      for (const c of contas) {
        const feita = await gravarContaAvulsaNaTx(tx, ator, c.input, c.validada);
        ids.push(feita.entry.entry_id);
        if (feita.payment?.waiting_approval) aAvisar.push(feita.payment.request);
      }
      if (ids.length > 0) {
        await tx.emporioReceivedInvoiceEntry.createMany({ data: ids.map((financial_entry_id) => scoped({ invoice_id: nota.id, financial_entry_id })) });
      }

      const maquinas = new Set(
        (await tx.emporioUsedMachine.findMany({ where: { emporio_product_id: { in: idsDeProduto } }, select: { emporio_product_id: true } })).map(
          (m) => m.emporio_product_id,
        ),
      );
      // O brinde vai antes: com o mesmo código no item pago, o vínculo do fornecedor fica com a escolha do pago.
      for (const item of [...nota.items].sort((a, b) => Number(a.in_total) - Number(b.in_total))) {
        const e = escolhidos.get(item.item_number)!;
        const despesa = e.destination === "despesa";
        const dados = {
          destination: e.destination,
          // `nao_se_aplica` distingue a Outra despesa escolhida do vínculo de antes, que é nulo.
          // Q602: no CT-e e na NFS-e a classe é do servidor.
          consumption_class: despesa ? (tipo !== "nfe" ? ("servico" as const) : (e.consumption_class ?? ("nao_se_aplica" as const))) : null,
          emporio_product_id: idOuNulo(e.emporio_product_id),
          // Na despesa, embalagem sem produto não quer dizer nada.
          presentation_id: despesa && !entradas.has(item.item_number) ? null : idOuNulo(e.presentation_id),
          cost_center_id: despesa ? centroDaDespesa : null,
        };
        await tx.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: nota.id, item_number: item.item_number }, data: dados });
        // Q714, Q722: a quantidade do material entra como movimento, sem custo (o dinheiro está na conta).
        const entrada = entradas.get(item.item_number);
        if (entrada) {
          await tx.stockMovement.create({
            data: scoped({
              product_id: entrada.product_id,
              establishment_id: loja.id,
              movement_type: "compra" as const,
              quantity: entrada.quantity,
              occurred_at: entrouEm,
              received_invoice_item_id: item.id,
              recorded_by_user_id: ator.id,
            }),
          });
        }
        // Cada máquina usada é peça única: aprendida, a nota seguinte sugeriria uma que já entrou.
        if (dados.emporio_product_id && maquinas.has(dados.emporio_product_id)) continue;
        // O vínculo do fornecedor guarda a última escolha do código dele.
        const vinculo = await tx.emporioSupplierItemLink.findFirst({ where: { supplier_id: nota.supplier_id, supplier_code: item.supplier_code }, select: { id: true } });
        // O brinde fora do total não ensina Bonificação ao código: na nota seguinte o item pago viria a custo zero e sem conta.
        // Fora do total ele volta a ser sugerido como Bonificação de qualquer jeito.
        const brinde = !item.in_total && e.destination === "bonificacao";
        if (brinde && vinculo) continue;
        if (brinde) dados.destination = produtoPorId.get(dados.emporio_product_id ?? "")?.kind === "materia_prima" ? "materia_prima" : "mercadoria";
        if (vinculo) {
          await tx.emporioSupplierItemLink.update({ where: { id: vinculo.id }, data: { ...dados, updated_by_user_id: ator.id } });
        } else {
          await tx.emporioSupplierItemLink.create({
            data: scoped({ supplier_id: nota.supplier_id, supplier_code: item.supplier_code, ...dados, updated_by_user_id: ator.id }),
          });
        }
      }

      const materiais = new Set([...entradas.values()].map((x) => x.product_id)).size;
      const noEstoque = materiais === 0 ? "" : materiais === 1 ? "; 1 material entrou no estoque" : `; ${materiais} materiais entraram no estoque`;
      await registrarNoHistorico(tx, ator, {
        action: "nota.lancar",
        establishment_id: loja.id,
        target_type: "nota",
        target_id: nota.id,
        summary: `Lançou ${doc.o} ${doc.nome} de ${nota.supplier.name} como ${rotulo} na ${loja.name} (chave ${formatarChave(nota.access_key)}${trechoDoArquivo(hash)})${noEstoque}`,
      });
      return aAvisar;
    });
    for (const pedido of pedidos) await avisarAprovadores(db, pedido);
    // Q630: um aviso só, com o total a prazo da nota (compra e despesa juntas).
    if (parcelas.some((p) => !p.paid)) {
      await avisarFinanceiroDeContaLancada(db, ator, {
        descricao: `${doc.nome} de ${nota.supplier.name}`,
        total: aPagar / 100,
        parcelas: parcelas.length,
      });
    }
  } catch (err) {
    if (err instanceof RecusaDaNota) return err.recusa;
    if (err instanceof AbortarCompra) return recusaDoCampo(err.recusa);
    if (err instanceof RecusaDespesa) return recusaDoCampo(err.recusa);
    if (isSerializableConflict(err)) return fail("NFE_CONFLITO", "Outra operação estava em andamento nesta nota. Tente de novo.", 409);
    throw err;
  }
  const nova = await acharCompleta(db, nota.id);
  return nova ? ok(await viewDe(db, nova)) : NAO_ACHADA();
}

// ---------------------------------------------------------------------------
// Criar o produto de dentro da nota (Q501): quem lança a nota não precisa da chave `cadastrar_produto`.
// ---------------------------------------------------------------------------

export type ProdutoPelaNotaInput = {
  name?: string;
  category_id?: string;
  base_unit?: string;
  content_qty?: number | null;
  content_unit?: string | null;
  /** Q716: o tipo do produto; sem ele, `is_supply` (Q542) ainda vale */
  kind?: TipoDoProduto;
  is_supply?: boolean;
  presentation?: { name?: string; base_qty?: number; barcode?: string | null } | null;
};

export type ProdutoPelaNotaView = {
  product: { id: string; name: string; base_unit: string };
  presentation: { id: string; name: string; base_qty: number } | null;
};

/** A recusa da embalagem leva o campo com o prefixo `presentation.`, para a tela pôr no campo certo. */
function daEmbalagem<T>(r: ActionResult<T>): ActionResult<never> | null {
  if (r.ok) return null;
  return { ...r, field: r.field ? `presentation.${r.field}` : "presentation" } as ActionResult<never>;
}

export async function criarProdutoPelaNotaAction(
  db: TenantPrismaClient,
  ator: Ator,
  notaId: string,
  input: ProdutoPelaNotaInput,
): Promise<ActionResult<ProdutoPelaNotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;

  const nota = await db.emporioReceivedInvoice.findFirst({
    where: { id: typeof notaId === "string" ? notaId : "" },
    select: { id: true, status: true, number: true, access_key: true, supplier: { select: { name: true } } },
  });
  if (!nota) return NAO_ACHADA();
  if (nota.status !== "pendente") return fail("NFE_SITUACAO", "Só uma nota pendente pode ser lançada.", 422);

  const plano = await planejarProdutoEmporio(db, ator, {
    name: input?.name,
    category_id: input?.category_id,
    base_unit: input?.base_unit,
    content_qty: input?.content_qty,
    content_unit: input?.content_unit,
    kind: input?.kind,
    is_supply: input?.is_supply,
  });
  if (!plano.ok) return plano;

  // O produto nasce sem conteúdo próprio de embalagem: a embalagem é validada contra o que ele vai ser.
  const pedida = input?.presentation ?? null;
  let planoEmb: PlanoDeApresentacao | null = null;
  if (pedida) {
    const conteudoQty = input.content_qty ?? null;
    const r = await planejarApresentacao(
      ator,
      {
        base_unit: plano.data.baseUnit,
        content_qty: conteudoQty,
        content_unit: conteudoQty == null ? null : (input.content_unit ?? null),
        archived_at: null,
        kind: plano.data.kind,
      },
      plano.data.nome,
      { name: pedida.name, base_qty: pedida.base_qty, barcode: pedida.barcode },
    );
    const recusa = daEmbalagem(r);
    if (recusa) return recusa;
    planoEmb = (r as { ok: true; data: PlanoDeApresentacao }).data;
  }

  try {
    return await runSerializableTenantTransaction(db, async (tx) => {
      // Só cria quem ainda está pendente: a nota lançada ou descartada no meio do caminho desfaz tudo.
      const ainda = await tx.emporioReceivedInvoice.findFirst({ where: { id: nota.id, status: "pendente" }, select: { id: true } });
      if (!ainda) throw new RecusaDaNota(fail("NFE_SITUACAO", "Só uma nota pendente pode ser lançada.", 422));
      const produtoId = await plano.data.gravar(tx);
      let embalagem: ProdutoPelaNotaView["presentation"] = null;
      if (planoEmb) {
        const g = await planoEmb.gravar(tx, produtoId);
        if (g.conflito !== undefined) {
          throw new RecusaDaNota(fail("BARCODE_IN_USE", `Este código já está em ${g.conflito}.`, 409, "presentation.barcode"));
        }
        embalagem = { id: g.criada.id, name: g.criada.name, base_qty: n(g.criada.base_qty) };
      }
      // Quem cria sem a chave `cadastrar_produto` fica rastreável pela nota (Q501).
      await registrarNoHistorico(tx, ator, {
        action: "nota.criar_produto",
        target_type: "nota",
        target_id: nota.id,
        summary: `Criou o produto ${plano.data.nome}${embalagem ? ` (e a embalagem ${embalagem.name})` : ""} ${documentoDaNota(nota).pelo} ${documentoDaNota(nota).nome} de ${nota.supplier.name} (chave ${formatarChave(nota.access_key)})`,
      });
      return ok({ product: { id: produtoId, name: plano.data.nome, base_unit: plano.data.baseUnit }, presentation: embalagem });
    });
  } catch (err) {
    if (err instanceof RecusaDaNota) return err.recusa;
    if (ehUnico(err)) {
      // Quem bateu na chave única: o produto (nome ou código) ou a embalagem (nome igual a "Saca 10 kg" automática).
      const doProduto = await plano.data.recusaDeUnico(db);
      if (!doProduto.ok && doProduto.field === "name" && planoEmb) {
        const jaTem = await db.emporioProduct.findFirst({ where: { product: { name: { equals: plano.data.nome, mode: "insensitive" } } }, select: { id: true } });
        if (!jaTem) return fail("DUPLICATE_NAME", `Esse produto já tem a apresentação "${planoEmb.nome}".`, 409, "presentation.name");
      }
      return doProduto;
    }
    if (isSerializableConflict(err)) return fail("NFE_CONFLITO", "Outra operação estava em andamento nesta nota. Tente de novo.", 409);
    throw err;
  }
}

/** O hash do arquivo fica fora do `include` da view (que nunca leva o XML nem o hash). Nulo na nota digitada. */
async function sha(db: TenantPrismaClient, id: string): Promise<string | null> {
  const r = await db.emporioReceivedInvoice.findFirst({ where: { id }, select: { sha256: true } });
  return r?.sha256 ?? null;
}

/** O trecho do resumo do Histórico: só a nota que veio de um arquivo tem hash. */
const trechoDoArquivo = (hash: string | null) => (hash ? `, arquivo ${hash}` : "");

// ---------------------------------------------------------------------------
// Anotação da Agromax (Q519): vale em qualquer situação e não mexe em dinheiro, estoque nem compra.
// ---------------------------------------------------------------------------

const LIMITE_DA_ANOTACAO = 2000;

export async function anotarNotaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { notes: string | null },
): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  semEfeitoNoPeriodo("a anotação não muda compra, estoque nem lançamento");

  const nota = await acharCompleta(db, id);
  if (!nota) return NAO_ACHADA();

  const bruto = input?.notes;
  if (bruto !== null && bruto !== undefined && typeof bruto !== "string") {
    return fail("VALIDATION_ERROR", "A anotação deve ser um texto.", 422, "notes");
  }
  const texto = typeof bruto === "string" ? bruto.trim() : "";
  if (texto.length > LIMITE_DA_ANOTACAO) {
    return fail("VALIDATION_ERROR", `A anotação passa de ${LIMITE_DA_ANOTACAO} caracteres.`, 422, "notes");
  }
  const novo = texto === "" ? null : texto;
  const doc = documentoDaNota(nota);

  await db.$transaction(async (tx) => {
    await tx.emporioReceivedInvoice.updateMany({ where: { id: nota.id }, data: { notes: novo } });
    await registrarNoHistorico(tx, ator, {
      action: "nota.anotar",
      target_type: "nota",
      target_id: nota.id,
      summary: novo === null ? `Apagou a anotação ${doc.do} ${doc.nome} de ${nota.supplier.name}` : `Anotou ${doc.no} ${doc.nome} de ${nota.supplier.name}`,
    });
  });
  const nova = await acharCompleta(db, nota.id);
  return nova ? ok(await viewDe(db, nova)) : NAO_ACHADA();
}
