import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { ehErroUnico, type Ator } from "@/lib/actions/emporio-catalogo";
import { CATEGORIA_MAQUINAS } from "@/lib/actions/emporio-maquinas-usadas";
import { exigirUma, type AcaoEmporio } from "@/lib/emporio/papel";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";

/**
 * Meu Empório, categorias de produto (Q700). São as mesmas do Estoque da fazenda e da Lista de compra
 * (`ProductCategory`, por conta). Arquiva-se; não se apaga.
 */

const MAXIMO_DO_NOME = 60;
const MEXER: [AcaoEmporio, ...AcaoEmporio[]] = ["chave:cadastrar_produto", "entrada_fiscal"];
const O_QUE = "mexer nas categorias";

export type CategoriaView = { id: string; name: string; archived: boolean; products_count: number; system: boolean };

/** `products_count` não conta produto arquivado, no estoque ou no Empório. */
const COM_CONTAGEM = {
  _count: {
    select: {
      products: {
        where: { archived_at: null, OR: [{ emporio: { is: null } }, { emporio: { is: { archived_at: null } } }] },
      },
    },
  },
};

type CategoriaRow = {
  id: string;
  name: string;
  origin_name: string | null;
  archived_at: Date | null;
  _count: { products: number };
};

const chave = (nome: string) => nome.trim().toLowerCase();

/** D17: a de máquinas é a que tem o nome ou o nome de origem dela. */
const deSistema = (c: { name: string; origin_name: string | null }) =>
  [c.name, c.origin_name ?? ""].some((n) => chave(n) === chave(CATEGORIA_MAQUINAS));

function viewCategoria(c: CategoriaRow): CategoriaView {
  return {
    id: c.id,
    name: c.name,
    archived: c.archived_at !== null,
    products_count: c._count.products,
    system: deSistema(c),
  };
}

const NAO_ACHADA = () => fail("NOT_FOUND", "Categoria não encontrada.", 404);
const repetida = (frase: string) => fail("CATEGORIA_REPETIDA", frase, 409, "name");
const JA_EXISTE = "Já existe uma categoria com esse nome.";

function recusaNome(name: string) {
  if (!name) return fail("VALIDATION_ERROR", "Informe o nome da categoria.", 422, "name");
  if (name.length > MAXIMO_DO_NOME) return fail("VALIDATION_ERROR", "O nome vai até 60 caracteres.", 422, "name");
  return null;
}

/** Sem diferenciar maiúscula, contando as arquivadas e o nome de origem das outras. */
async function recusaRepetido(tx: TenantTransactionClient, name: string, selfId: string | null) {
  const outras = (
    await tx.productCategory.findMany({ select: { id: true, name: true, origin_name: true, archived_at: true } })
  ).filter((c) => c.id !== selfId);
  const alvo = chave(name);
  const mesmoNome = outras.filter((c) => chave(c.name) === alvo);
  if (mesmoNome.some((c) => !c.archived_at)) return repetida(JA_EXISTE);
  if (mesmoNome.length > 0) {
    return repetida("Já existe uma categoria arquivada com esse nome. Reative a que existe.");
  }
  const nascida = outras.find((c) => c.origin_name && chave(c.origin_name) === alvo);
  return nascida ? repetida(`Esse era o nome de origem da categoria ${nascida.name}. Escolha outro nome.`) : null;
}

async function lerCategoria(db: TenantPrismaClient, id: string): Promise<ActionResult<CategoriaView>> {
  const c = await db.productCategory.findFirst({ where: { id }, include: COM_CONTAGEM });
  return c ? ok(viewCategoria(c)) : NAO_ACHADA();
}

export async function listarCategoriasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { incluir_arquivadas?: boolean } = {},
): Promise<ActionResult<CategoriaView[]>> {
  const neg = await exigirUma(db, ator, MEXER, O_QUE);
  if (neg) return neg;
  const linhas = await db.productCategory.findMany({
    where: opts.incluir_arquivadas ? {} : { archived_at: null },
    include: COM_CONTAGEM,
  });
  return ok(linhas.map(viewCategoria).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")));
}

export async function criarCategoriaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { name: string },
): Promise<ActionResult<CategoriaView>> {
  const neg = await exigirUma(db, ator, MEXER, O_QUE);
  if (neg) return neg;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const invalido = recusaNome(name);
  if (invalido) return invalido;

  let feito: { id: string } | NonNullable<Awaited<ReturnType<typeof recusaRepetido>>>;
  try {
    feito = await runSerializableTenantTransaction(db, async (tx) => {
      const ja = await recusaRepetido(tx, name, null);
      if (ja) return ja;
      const criada = await tx.productCategory.create({ data: scoped({ name }) });
      await registrarNoHistorico(tx, ator, {
        action: "categoria.criar",
        target_type: "categoria",
        target_id: criada.id,
        summary: `Criou a categoria ${name}`,
      });
      return { id: criada.id };
    });
  } catch (err) {
    if (!ehErroUnico(err)) throw err;
    return repetida(JA_EXISTE);
  }
  return "ok" in feito ? feito : lerCategoria(db, feito.id);
}

export async function editarCategoriaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { name?: string; archived?: boolean },
): Promise<ActionResult<CategoriaView>> {
  const neg = await exigirUma(db, ator, MEXER, O_QUE);
  if (neg) return neg;
  if (input.name === undefined && input.archived === undefined) {
    return fail("VALIDATION_ERROR", "Informe o que mudar.", 422, "name");
  }
  const pedido = input.name === undefined ? null : typeof input.name === "string" ? input.name.trim() : "";
  if (pedido !== null) {
    const invalido = recusaNome(pedido);
    if (invalido) return invalido;
  }
  if (input.archived !== undefined && typeof input.archived !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se é para arquivar ou reativar.", 422, "archived");
  }

  let recusa: Awaited<ReturnType<typeof recusaRepetido>> | ReturnType<typeof NAO_ACHADA>;
  try {
    recusa = await runSerializableTenantTransaction(db, async (tx) => {
      const atual = await tx.productCategory.findFirst({ where: { id } });
      if (!atual) return NAO_ACHADA();
      const renomeia = pedido !== null && pedido !== atual.name;
      const arquiva = input.archived !== undefined && input.archived !== (atual.archived_at !== null);
      if (arquiva && input.archived && deSistema(atual)) {
        return fail(
          "CATEGORIA_DE_SISTEMA",
          "A Gestão de Máquinas grava nesta categoria: ela pode ser renomeada, mas não arquivada.",
          409,
          "archived",
        );
      }
      if (renomeia) {
        const ja = await recusaRepetido(tx, pedido, id);
        if (ja) return ja;
      }
      if (!renomeia && !arquiva) return null;
      const nomeDepois = renomeia ? pedido : atual.name;

      await tx.productCategory.update({
        where: { id },
        data: {
          // O nome de origem é o da primeira renomeação, e não muda mais (D16).
          ...(renomeia ? { name: pedido, origin_name: atual.origin_name ?? atual.name } : {}),
          ...(arquiva ? { archived_at: input.archived ? new Date() : null } : {}),
        },
      });
      if (renomeia) {
        await registrarNoHistorico(tx, ator, {
          action: "categoria.editar",
          target_type: "categoria",
          target_id: id,
          summary: `Renomeou a categoria ${atual.name} para ${nomeDepois}`,
          changes: [{ campo: "Nome", antes: atual.name, depois: nomeDepois }],
        });
      }
      if (arquiva) {
        await registrarNoHistorico(tx, ator, {
          action: input.archived ? "categoria.arquivar" : "categoria.reativar",
          target_type: "categoria",
          target_id: id,
          summary: `${input.archived ? "Arquivou" : "Reativou"} a categoria ${nomeDepois}`,
        });
      }
      return null;
    });
  } catch (err) {
    if (!ehErroUnico(err)) throw err;
    return repetida(JA_EXISTE);
  }
  return recusa ?? lerCategoria(db, id);
}
