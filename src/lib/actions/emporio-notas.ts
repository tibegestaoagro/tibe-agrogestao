import { createHash } from "node:crypto";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { Prisma } from "@/generated/prisma/client";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir } from "@/lib/emporio/papel";
import { isSerializableConflict, runSerializableTenantTransaction } from "@/lib/financial";
import { diaIsoEmBrasilia, ehDataCalendario, periodoDeDatasEmSaoPaulo } from "@/lib/dia-calendario";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { lerPagina, recortar } from "@/lib/emporio/paginacao";
import { formatarDocumento } from "@/lib/contatos/cadastro";
import { lerNfe } from "@/lib/emporio/nfe/ler-nfe";
import { formatarChave } from "@/lib/emporio/nfe/chave";
import { registrarFalha } from "@/lib/rate-limit";
import { destinoPeloCfop, type Destino } from "@/lib/emporio/nfe/destino";

/**
 * Meu Empório, Onda B1: as notas recebidas pelo XML da NF-e. Importar guarda a nota como veio (itens, duplicatas
 * e o XML) na situação `pendente`; descartar e voltar mudam só a situação. Nada aqui cria compra, estoque nem
 * lançamento financeiro: lançar a nota é a etapa seguinte. A permissão é a do dinheiro (`notas`).
 */

export type SituacaoDaNota = "pendente" | "lancada" | "descartada";
const SITUACOES: readonly string[] = ["pendente", "lancada", "descartada"];

export type NotaResumoView = {
  id: string;
  number: number;
  series: number;
  issued_at: string;
  supplier: { id: string; name: string };
  emitter_document: string;
  company: { id: string; name: string };
  total_invoice: number;
  status: SituacaoDaNota;
  discard_reason: string | null;
  created_at: string;
  /** false: a cadeia do certificado não fecha na ICP-Brasil e alguém aceitou assim mesmo */
  signature_official: boolean;
  signature_issuer: string | null;
  signature_accepted_by: { id: string; name: string } | null;
};

export type SugestaoDoItem = {
  destination: Destino | null;
  emporio_product_id: string | null;
  presentation_id: string | null;
  cost_center_id: string | null;
  source: "vinculo" | "ean" | "cfop" | null;
  warning: string | null;
};

export type EscolhaDoItem = {
  destination: Destino;
  product: { id: string; name: string } | null;
  presentation: { id: string; name: string } | null;
  cost_center: { id: string; name: string } | null;
};

const AVISO_ARQUIVADO = "O produto ligado antes foi arquivado.";
const AVISO_EAN_REPETIDO = "Mais de uma embalagem tem este código de barras. Escolha o produto.";

export type NotaView = NotaResumoView & {
  access_key: string;
  protocol: string;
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
  file_name: string;
};

const NAO_ACHADA = () => fail("NOT_FOUND", "Nota não encontrada.", 404);
const RECUSA_FILE = (code: string, message: string) => fail(code, message, 422, "file");

class RecusaDaNota extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa da nota");
  }
}

const ehUnico = (e: unknown) => (e as { code?: unknown })?.code === "P2002";
const curto = (sha256: string) => sha256.slice(0, 12);
const reais = (centavos: number) => (centavos / 100).toFixed(2);
const diaBr = (iso: string) => iso.split("-").reverse().join("/");
const ROTULO_DA_SITUACAO: Record<string, string> = { pendente: "Pendente", lancada: "Lançada", descartada: "Descartada" };

const DENTRO_DA_NOTA = {
  supplier: { select: { id: true, name: true } },
  company: { select: { id: true, name: true } },
  imported_by: { select: { id: true, name: true } },
  discarded_by: { select: { id: true, name: true } },
  signature_accepted_by: { select: { id: true, name: true } },
  items: { orderBy: { item_number: "asc" as const } },
  installments: { orderBy: { due_date: "asc" as const } },
} satisfies Prisma.EmporioReceivedInvoiceInclude;

type NotaCompleta = Prisma.EmporioReceivedInvoiceGetPayload<{ include: typeof DENTRO_DA_NOTA; omit: { xml: true } }>;
type NotaDaLista = Prisma.EmporioReceivedInvoiceGetPayload<{
  select: {
    id: true; number: true; series: true; issued_at: true; emitter_document: true; total_invoice: true;
    status: true; discard_reason: true; created_at: true; signature_official: true; signature_issuer: true;
    signature_accepted_by: { select: { id: true; name: true } };
    supplier: { select: { id: true; name: true } }; company: { select: { id: true; name: true } };
  };
}>;

const SELECT_DA_LISTA = {
  id: true, number: true, series: true, issued_at: true, emitter_document: true, total_invoice: true,
  status: true, discard_reason: true, created_at: true, signature_official: true, signature_issuer: true,
  signature_accepted_by: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
  company: { select: { id: true, name: true } },
} as const;

const n = (v: unknown) => decToNum(v) ?? 0;

function viewResumo(x: NotaDaLista): NotaResumoView {
  return {
    id: x.id,
    number: x.number,
    series: x.series,
    issued_at: isoOrNull(x.issued_at) as string,
    supplier: x.supplier,
    emitter_document: x.emitter_document,
    company: x.company,
    total_invoice: n(x.total_invoice),
    status: x.status,
    discard_reason: x.discard_reason,
    created_at: isoOrNull(x.created_at) as string,
    signature_official: x.signature_official,
    signature_issuer: x.signature_issuer,
    signature_accepted_by: x.signature_accepted_by,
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
  };
}

const CODIGO_DE_BARRAS = /^\d{8,14}$/;

/** Sugestão de cada item da nota pendente: o vínculo do fornecedor, depois o código de barras, depois o CFOP (§5.4). */
async function sugerirItens(db: TenantPrismaClient, nota: NotaCompleta): Promise<Map<number, SugestaoDoItem>> {
  const links = await db.emporioSupplierItemLink.findMany({
    where: { supplier_id: nota.supplier_id, supplier_code: { in: nota.items.map((i) => i.supplier_code) } },
    include: {
      emporio_product: { select: { archived_at: true } },
      presentation: { select: { archived_at: true } },
    },
  });
  const porCodigo = new Map(links.map((l) => [l.supplier_code, l]));

  const eans = [...new Set(nota.items.map((i) => i.ean).filter((e): e is string => !!e && CODIGO_DE_BARRAS.test(e)))];
  const embalagens = eans.length
    ? await db.productPresentation.findMany({
        where: { barcode: { in: eans }, archived_at: null, emporio_product: { archived_at: null } },
        select: { id: true, barcode: true, emporio_product_id: true },
      })
    : [];
  const porEan = new Map<string, typeof embalagens>();
  for (const e of embalagens) porEan.set(e.barcode as string, [...(porEan.get(e.barcode as string) ?? []), e]);

  const mapa = new Map<number, SugestaoDoItem>();
  for (const item of nota.items) {
    const s: SugestaoDoItem = {
      destination: null, emporio_product_id: null, presentation_id: null, cost_center_id: null, source: null, warning: null,
    };
    const link = porCodigo.get(item.supplier_code);
    if (link) {
      const arquivado = !!link.emporio_product?.archived_at || !!link.presentation?.archived_at;
      if (arquivado) s.warning = AVISO_ARQUIVADO;
      else {
        s.destination = link.destination;
        s.emporio_product_id = link.emporio_product_id;
        s.presentation_id = link.presentation_id;
        s.cost_center_id = link.cost_center_id;
        s.source = "vinculo";
      }
    }
    if (!s.source && item.ean && CODIGO_DE_BARRAS.test(item.ean)) {
      const achadas = porEan.get(item.ean) ?? [];
      if (achadas.length === 1) {
        s.emporio_product_id = achadas[0].emporio_product_id;
        s.presentation_id = achadas[0].id;
        s.warning = null;
        s.source = "ean";
      } else if (achadas.length > 1) {
        s.warning = AVISO_EAN_REPETIDO;
      }
    }
    if (s.source !== "vinculo") {
      const pelaNota = destinoPeloCfop(item.cfop);
      if (pelaNota) {
        s.destination = pelaNota;
        if (!s.source) s.source = "cfop";
      }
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
      product: comNome(i.emporio_product_id, nomeProduto),
      presentation: comNome(i.presentation_id, nomeEmbalagem),
      cost_center: comNome(i.cost_center_id, nomeCentro),
    });
  }
  return mapa;
}

/** A view completa: sugestão na pendente, escolha gravada na lançada. */
async function viewDe(db: TenantPrismaClient, nota: NotaCompleta): Promise<NotaView> {
  const sugestoes = nota.status === "pendente" ? await sugerirItens(db, nota) : new Map<number, SugestaoDoItem>();
  const escolhas = nota.status === "lancada" ? await escolhasDosItens(db, nota) : new Map<number, EscolhaDoItem>();
  return viewCompleta(nota, { sugestoes, escolhas });
}

async function acharCompleta(db: TenantPrismaClient, id: string): Promise<NotaCompleta | null> {
  if (typeof id !== "string" || !id) return null;
  return db.emporioReceivedInvoice.findFirst({ where: { id }, include: DENTRO_DA_NOTA, omit: { xml: true } });
}

/** A nota que já tem a chave, como recusa 409 com o id dela; nulo se não existe. */
async function recusaDeRepetida(db: TenantPrismaClient, chave: string): Promise<ActionResult<never> | null> {
  const antiga = await db.emporioReceivedInvoice.findFirst({ where: { access_key: chave }, select: { id: true, status: true, created_at: true } });
  if (!antiga) return null;
  return fail(
    "NFE_REPETIDA",
    `Esta nota já foi recebida em ${diaBr(diaIsoEmBrasilia(antiga.created_at)).slice(0, 5)}, situação ${ROTULO_DA_SITUACAO[antiga.status]}.`,
    409,
    "file",
    { id: antiga.id },
  );
}

export async function importarNotaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { file_name?: string; content?: string; aceitar_assinatura_nao_oficial?: boolean },
): Promise<ActionResult<NotaView>> {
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
  const lido = lerNfe({ file_name: nome, content: conteudo }, { aceitarAssinaturaNaoOficial: aceitou });
  const sha256 = createHash("sha256").update(conteudo, "utf8").digest("hex");

  if (!lido.ok) {
    if (lido.code === "NFE_CERTIFICADO") {
      const emissor = typeof lido.details?.emissor === "string" ? lido.details.emissor : "desconhecido";
      await db.$transaction(async (tx) => {
        await registrarNoHistorico(tx, ator, {
          action: "nota.recusada_certificado",
          target_type: "nota",
          summary: `Recusou uma NF pelo certificado de quem a emitiu (emissor ${emissor}, arquivo ${curto(sha256)})`,
        });
      });
    }
    return lido;
  }
  const nfe = lido.data;

  const empresa = await db.emporioCompany.findFirst({
    where: { document: nfe.destinatario_cnpj },
    select: { id: true, name: true, archived_at: true },
  });
  if (!empresa) {
    return RECUSA_FILE("NFE_OUTRO_CNPJ", `Esta nota é para o CNPJ ${formatarDocumento(nfe.destinatario_cnpj)}, que não é de nenhuma empresa desta conta.`);
  }
  if (empresa.archived_at) {
    return RECUSA_FILE("NFE_EMPRESA_ARQUIVADA", `Esta nota é para a empresa ${empresa.name}, que está arquivada.`);
  }

  const gravar = () =>
    runSerializableTenantTransaction(db, async (tx) => {
      const repetida = await recusaDeRepetida(tx as unknown as TenantPrismaClient, nfe.chave);
      if (repetida) throw new RecusaDaNota(repetida);

      // Fornecedor arquivado com o mesmo CNPJ: a nota se liga a ele, sem desarquivar.
      let fornecedor = await tx.emporioSupplier.findFirst({ where: { document: nfe.emitente.documento }, select: { id: true, name: true } });
      if (!fornecedor) {
        const e = nfe.emitente.endereco;
        fornecedor = await tx.emporioSupplier.create({
          data: scoped({
            kind: "externo" as const,
            person_kind: nfe.emitente.tipo === "cpf" ? ("pf" as const) : ("pj" as const),
            name: nfe.emitente.nome,
            document: nfe.emitente.documento,
            state_registration: nfe.emitente.ie,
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
          summary: `Cadastrou o fornecedor ${fornecedor.name} pela nota ${nfe.numero}`,
        });
      }

      const t = nfe.totais;
      const nota = await tx.emporioReceivedInvoice.create({
        data: scoped({
          company_id: empresa.id,
          supplier_id: fornecedor.id,
          access_key: nfe.chave,
          number: nfe.numero,
          series: nfe.serie,
          issued_at: nfe.emitida_em,
          authorized_at: nfe.autorizada_em,
          protocol: nfe.protocolo,
          emitter_document: nfe.emitente.documento,
          emitter_name: nfe.emitente.nome,
          recipient_document: nfe.destinatario_cnpj,
          total_products: reais(t.produtos),
          total_freight: reais(t.frete),
          total_insurance: reais(t.seguro),
          total_discount: reais(t.desconto),
          total_other: reais(t.outras),
          total_ipi: reais(t.ipi),
          total_icms_st: reais(t.icms_st),
          total_invoice: reais(t.nota),
          status: "pendente" as const,
          signature_official: nfe.assinatura_oficial,
          signature_issuer: nfe.assinatura_oficial ? null : nfe.certificado_emissor,
          signature_accepted_by_id: nfe.assinatura_oficial ? null : ator.id,
          imported_by_id: ator.id,
          file_name: nome.trim(),
          sha256,
          xml: conteudo,
        }),
        select: { id: true },
      });
      await tx.emporioReceivedInvoiceItem.createMany({
        data: nfe.itens.map((i) =>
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
      if (nfe.duplicatas.length > 0) {
        await tx.emporioReceivedInvoiceInstallment.createMany({
          data: nfe.duplicatas.map((d) =>
            scoped({ invoice_id: nota.id, number: d.numero, due_date: new Date(`${d.vencimento}T00:00:00Z`), amount: reais(d.valor) }),
          ),
        });
      }
      await registrarNoHistorico(tx, ator, {
        action: nfe.assinatura_oficial ? "nota.importar" : "nota.importar_assinatura_nao_oficial",
        target_type: "nota",
        target_id: nota.id,
        summary: nfe.assinatura_oficial
          ? `Importou a NF ${nfe.numero} de ${fornecedor.name} (chave ${formatarChave(nfe.chave)}, arquivo ${curto(sha256)})`
          : `Importou a NF ${nfe.numero} de ${fornecedor.name} aceitando a assinatura não oficial de ${nfe.certificado_emissor} (chave ${formatarChave(nfe.chave)}, arquivo ${curto(sha256)})`,
      });
      return nota.id;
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
    return criada ? ok(await viewDe(db, criada)) : NAO_ACHADA();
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

const SO_PENDENTE = () => fail("NFE_SITUACAO", "Só uma nota pendente pode ser descartada.", 422);
const SO_DESCARTADA = () => fail("NFE_SITUACAO", "Só uma nota descartada pode voltar para pendente.", 422);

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
      summary: `Descartou a NF ${nota.number} de ${nota.supplier.name} (chave ${formatarChave(nota.access_key)}, arquivo ${curto(hash)}): ${motivo}`,
    });
    return true;
  });
  if (!resultado) return SO_PENDENTE();
  const nova = await acharCompleta(db, nota.id);
  return nova ? ok(await viewDe(db, nova)) : NAO_ACHADA();
}

export async function voltarNotaParaPendenteAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<NotaView>> {
  const neg = await exigir(db, ator, "notas", "cuidar das notas recebidas");
  if (neg) return neg;
  semEfeitoNoPeriodo("voltar só muda a situação da nota: não cria nem altera dinheiro");

  const nota = await acharCompleta(db, id);
  if (!nota) return NAO_ACHADA();
  // Nesta onda só a descartada volta; a lançada volta quando a nota gerar compra ou despesa (B2).
  if (nota.status !== "descartada") return SO_DESCARTADA();

  const hash = await sha(db, nota.id);
  const resultado = await db.$transaction(async (tx) => {
    const r = await tx.emporioReceivedInvoice.updateMany({
      where: { id: nota.id, status: "descartada" },
      data: { status: "pendente", discard_reason: null, discarded_at: null, discarded_by_id: null },
    });
    if (r.count === 0) return false;
    await registrarNoHistorico(tx, ator, {
      action: "nota.voltar_pendente",
      target_type: "nota",
      target_id: nota.id,
      summary: `Voltou a NF ${nota.number} de ${nota.supplier.name} para pendente (chave ${formatarChave(nota.access_key)}, arquivo ${curto(hash)})`,
    });
    return true;
  });
  if (!resultado) return SO_DESCARTADA();
  const nova = await acharCompleta(db, nota.id);
  return nova ? ok(await viewDe(db, nova)) : NAO_ACHADA();
}

/** O hash do arquivo fica fora do `include` da view (que nunca leva o XML nem o hash). */
async function sha(db: TenantPrismaClient, id: string): Promise<string> {
  const r = await db.emporioReceivedInvoice.findFirst({ where: { id }, select: { sha256: true } });
  return r?.sha256 ?? "";
}
