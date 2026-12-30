import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { delegates } from "@/lib/prisma-delegates";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { ehErroUnico, type Ator } from "@/lib/actions/emporio-catalogo";
import { NAO_E_MAQUINA, recusaSeMaquina, recusaUseAFicha, type ActionFail } from "@/lib/emporio/maquina";
import { exigir, exigirUma, recusarCaixa, type AcaoEmporio } from "@/lib/emporio/papel";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import {
  lerSegmentosDosProdutos,
  prepararNome,
  segmentosPorExtenso,
  type SegmentoDoProduto,
} from "@/lib/emporio/segmentos-do-produto";
import { runSerializableTenantTransaction } from "@/lib/financial";

/** Meu Empório, segmento do produto: o cadastro e a marcação de vários produtos (Q632 a Q636). */

const MAXIMO_DE_PRODUTOS = 500;
const MAXIMO_DO_NOME = 40;
/** D9: a exigência de editar produto. */
const EDITAR_PRODUTO: [AcaoEmporio, ...AcaoEmporio[]] = ["chave:cadastrar_produto", "entrada_fiscal"];

export type SegmentView = { id: string; name: string; archived: boolean; product_count: number };

/** `product_count` não conta produto arquivado nem máquina. */
const COM_CONTAGEM = {
  _count: { select: { products: { where: { emporio_product: { archived_at: null, ...NAO_E_MAQUINA } } } } },
} as const;

type SegmentoRow = { id: string; name: string; archived_at: Date | null; _count: { products: number } };

function viewSegmento(s: SegmentoRow): SegmentView {
  return { id: s.id, name: s.name, archived: s.archived_at !== null, product_count: s._count.products };
}

const NAO_ACHADO = (field?: string) => fail("NOT_FOUND", "Segmento não encontrado.", 404, field);
const NOME_REPETIDO = "Já existe um segmento com esse nome.";

function recusaNome(name: string) {
  if (!name) return fail("VALIDATION_ERROR", "Informe o nome do segmento.", 422, "name");
  if (name.length > MAXIMO_DO_NOME) {
    return fail("VALIDATION_ERROR", `O nome do segmento tem até ${MAXIMO_DO_NOME} caracteres.`, 422, "name");
  }
  return null;
}

/** D6: o arquivado continua dono do nome, e a frase dele manda reativar. */
async function recusaNomeRepetido(db: TenantPrismaClient, name_key: string, selfId: string | null) {
  const dono = await db.emporioSegment.findFirst({
    where: { name_key, ...(selfId ? { NOT: { id: selfId } } : {}) },
    select: { archived_at: true },
  });
  if (!dono) return null;
  return fail(
    "DUPLICATE_NAME",
    dono.archived_at ? "Já existe um segmento arquivado com esse nome. Reative em vez de criar outro." : NOME_REPETIDO,
    409,
    "name",
  );
}

async function lerSegmento(db: TenantPrismaClient, id: string): Promise<ActionResult<SegmentView>> {
  const s = await db.emporioSegment.findFirst({ where: { id }, include: COM_CONTAGEM });
  return s ? ok(viewSegmento(s)) : NAO_ACHADO();
}

export async function listarSegmentosAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { incluir_arquivados?: boolean } = {},
): Promise<ActionResult<SegmentView[]>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver os segmentos");
  if (foraDoCaixa) return foraDoCaixa;
  const linhas = await db.emporioSegment.findMany({
    where: opts.incluir_arquivados ? {} : { archived_at: null },
    include: COM_CONTAGEM,
  });
  return ok(linhas.map(viewSegmento).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")));
}

export async function criarSegmentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { name: unknown },
): Promise<ActionResult<SegmentView>> {
  const neg = await exigir(db, ator, "gestor_da_loja", "mexer nos segmentos");
  if (neg) return neg;
  const { name, name_key } = prepararNome(typeof input.name === "string" ? input.name : "");
  const invalido = recusaNome(name);
  if (invalido) return invalido;
  const repetido = await recusaNomeRepetido(db, name_key, null);
  if (repetido) return repetido;

  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      const criado = await tx.emporioSegment.create({ data: scoped({ name, name_key }) });
      await registrarNoHistorico(tx, ator, {
        action: "segmento.criar",
        target_type: "segmento",
        target_id: criado.id,
        summary: `Criou o segmento ${name}`,
      });
      return criado.id;
    });
  } catch (err) {
    if (!ehErroUnico(err)) throw err;
    return (await recusaNomeRepetido(db, name_key, null)) ?? fail("DUPLICATE_NAME", NOME_REPETIDO, 409, "name");
  }
  return lerSegmento(db, id);
}

export async function editarSegmentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { name?: unknown; archived?: unknown },
): Promise<ActionResult<SegmentView>> {
  const neg = await exigir(db, ator, "gestor_da_loja", "mexer nos segmentos");
  if (neg) return neg;
  if (input.name === undefined && input.archived === undefined) {
    return fail("VALIDATION_ERROR", "Informe o que mudar.", 422, "name");
  }
  const pedido = input.name === undefined ? null : prepararNome(typeof input.name === "string" ? input.name : "");
  if (pedido) {
    const invalido = recusaNome(pedido.name);
    if (invalido) return invalido;
  }
  if (input.archived !== undefined && typeof input.archived !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se é para arquivar ou desarquivar.", 422, "archived");
  }
  const atual = await db.emporioSegment.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADO();
  if (pedido) {
    const repetido = await recusaNomeRepetido(db, pedido.name_key, id);
    if (repetido) return repetido;
  }

  const renomeia = pedido !== null && pedido.name !== atual.name;
  const arquiva = input.archived !== undefined && input.archived !== (atual.archived_at !== null);
  if (!renomeia && !arquiva) return lerSegmento(db, id);
  const nomeDepois = renomeia ? pedido.name : atual.name;

  try {
    await db.$transaction(async (tx) => {
      await tx.emporioSegment.update({
        where: { id },
        data: {
          ...(renomeia ? { name: pedido.name, name_key: pedido.name_key } : {}),
          ...(arquiva ? { archived_at: input.archived ? new Date() : null } : {}),
        },
      });
      if (renomeia) {
        await registrarNoHistorico(tx, ator, {
          action: "segmento.editar",
          target_type: "segmento",
          target_id: id,
          summary: `Renomeou o segmento ${atual.name} para ${nomeDepois}`,
          changes: [{ campo: "Nome", antes: atual.name, depois: nomeDepois }],
        });
      }
      if (arquiva) {
        await registrarNoHistorico(tx, ator, {
          action: input.archived ? "segmento.arquivar" : "segmento.reativar",
          target_type: "segmento",
          target_id: id,
          summary: `${input.archived ? "Arquivou" : "Reativou"} o segmento ${nomeDepois}`,
        });
      }
    });
  } catch (err) {
    if (!ehErroUnico(err) || !pedido) throw err;
    return (await recusaNomeRepetido(db, pedido.name_key, id)) ?? fail("DUPLICATE_NAME", NOME_REPETIDO, 409, "name");
  }
  return lerSegmento(db, id);
}

/** D9: quem edita produto marca segmento, sem a condição de enxergar todas as lojas. */
export async function podeMarcarSegmentos(db: TenantPrismaClient, ator: Ator): Promise<boolean> {
  return !(await exigirUma(db, ator, EDITAR_PRODUTO));
}

/** Lista de ids sem repetidos; nulo quando o que veio não é uma lista de ids (o WhatsApp não passa pelo Zod). */
function listaDeIds(v: unknown): string[] | null {
  return Array.isArray(v) && v.every((x) => typeof x === "string" && x) ? [...new Set(v as string[])] : null;
}

const SEM_MARCACAO = "Marque o que acrescentar ou o que tirar.";

/** D11: o que o produto passa a ter; nulo quando o conjunto não muda. */
function mudanca(antes: SegmentoDoProduto[], acrescentar: SegmentoDoProduto[], tirar: Set<string>) {
  const tinha = new Set(antes.map((s) => s.id));
  const saem = antes.filter((s) => tirar.has(s.id)).map((s) => s.id);
  const entram = acrescentar.filter((s) => !tinha.has(s.id));
  if (saem.length === 0 && entram.length === 0) return null;
  const depois = [...antes.filter((s) => !tirar.has(s.id)), ...entram].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return { saem, entram, depois };
}

/** Uma transação e uma linha de histórico por produto que muda (D11). */
export async function definirSegmentosDosProdutosAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { product_ids: string[]; add_segment_ids: string[]; remove_segment_ids: string[] },
): Promise<ActionResult<{ changed: string[] }>> {
  const neg = await exigirUma(db, ator, EDITAR_PRODUTO, "editar produto");
  if (neg) return neg;

  const ids = listaDeIds(input.product_ids);
  if (!ids || ids.length === 0) {
    return fail("VALIDATION_ERROR", "Escolha pelo menos um produto.", 422, "product_ids");
  }
  if (ids.length > MAXIMO_DE_PRODUTOS) {
    return fail("VALIDATION_ERROR", `Escolha até ${MAXIMO_DE_PRODUTOS} produtos por vez.`, 422, "product_ids");
  }
  const add = listaDeIds(input.add_segment_ids);
  if (!add) return fail("VALIDATION_ERROR", SEM_MARCACAO, 422, "add_segment_ids");
  const remove = listaDeIds(input.remove_segment_ids);
  if (!remove) return fail("VALIDATION_ERROR", SEM_MARCACAO, 422, "remove_segment_ids");
  if (add.length === 0 && remove.length === 0) {
    return fail("VALIDATION_ERROR", SEM_MARCACAO, 422, "add_segment_ids");
  }
  const tirar = new Set(remove);
  if (add.some((id) => tirar.has(id))) {
    return fail("VALIDATION_ERROR", "O mesmo segmento não pode ser acrescentado e tirado.", 422, "add_segment_ids");
  }

  const ativos = await db.emporioSegment.findMany({
    where: { id: { in: add }, archived_at: null },
    select: { id: true, name: true },
  });
  if (ativos.length !== add.length) return NAO_ACHADO("add_segment_ids");
  const paraTirar = await db.emporioSegment.findMany({ where: { id: { in: remove } }, select: { id: true } });
  if (paraTirar.length !== remove.length) return NAO_ACHADO("remove_segment_ids");
  const acrescentar = ativos.map((s) => ({ ...s, archived: false }));

  const produtos = await db.emporioProduct.findMany({
    where: { id: { in: ids } },
    select: { id: true, product: { select: { name: true } } },
  });
  if (produtos.length !== ids.length) return fail("NOT_FOUND", "Produto não encontrado.", 404, "product_ids");
  const ehMaquina = await recusaSeMaquina(delegates(db), ids, () => ({
    ...recusaUseAFicha(),
    status: 422,
    field: "product_ids",
  }) as ActionFail);
  if (ehMaquina) return ehMaquina;
  produtos.sort((a, b) => a.product.name.localeCompare(b.product.name, "pt-BR"));

  // Quem já está como pedido não abre transação; a conferência de dentro dela é a que vale.
  const atuais = await lerSegmentosDosProdutos(db, ids);
  const changed: string[] = [];
  for (const produto of produtos) {
    if (!mudanca(atuais.get(produto.id) ?? [], acrescentar, tirar)) continue;
    const mudou = await runSerializableTenantTransaction(db, async (tx) => {
      const antes = (await lerSegmentosDosProdutos(tx, [produto.id])).get(produto.id) ?? [];
      const m = mudanca(antes, acrescentar, tirar);
      if (!m) return false;
      if (m.saem.length > 0) {
        await tx.emporioProductSegment.deleteMany({
          where: { emporio_product_id: produto.id, segment_id: { in: m.saem } },
        });
      }
      if (m.entram.length > 0) {
        await tx.emporioProductSegment.createMany({
          data: m.entram.map((s) => scoped({ emporio_product_id: produto.id, segment_id: s.id })),
          skipDuplicates: true,
        });
      }
      await registrarNoHistorico(tx, ator, {
        action: "produto.segmentos",
        target_type: "produto",
        target_id: produto.id,
        summary: `Mudou os segmentos de ${produto.product.name}`,
        changes: [{ campo: "Segmentos", antes: segmentosPorExtenso(antes), depois: segmentosPorExtenso(m.depois) }],
      });
      return true;
    });
    if (mudou) changed.push(produto.id);
  }
  return ok({ changed });
}
