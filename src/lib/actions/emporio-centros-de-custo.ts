import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { dataCalendario, diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigir, exigirUma, papelDoEmporio, pode } from "@/lib/emporio/papel";
import { diferencas, registrarNoHistorico, type MudancaDoHistorico } from "@/lib/emporio/historico";
import { garantirEstruturaDoEmporio } from "@/lib/emporio/estrutura";
import { empresaDoTitulo, guardaDoPeriodo, mesDe, semEfeitoNoPeriodo, type EfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { recusaDeTituloEntreEmpresas } from "@/lib/emporio/entre-empresas";
import { proximoNumero } from "@/lib/emporio/numeracao";
import { rotuloComNumero } from "@/lib/emporio/centros";
import { maquinaDaConta } from "@/lib/emporio/maquina";
import { nomeTravado } from "@/lib/emporio/nos-de-sistema";
import type { Ator } from "@/lib/actions/emporio-catalogo";

/**
 * Meu Empório, Documento Mestre, Entrega 1: a árvore de centros de custo (spec §6.2).
 * INV-CC-01: só as folhas recebem lançamento. INV-CC-02: o código nunca muda; mover leva os
 * descendentes, sem ciclo, e o item movido vai para o fim dos irmãos. INV-CC-05: os lançamentos
 * de um centro incluem os cancelados, paginados, do mais novo para o mais antigo.
 *
 * "Nó de sistema": as duas raízes (Despesas e Receitas) e os 15 nós com `system_key`. Não se
 * inativam, e a raiz não se move. Subcentro dentro de nó de sistema não existe: o nó é onde o
 * sistema lança sozinho, e precisa continuar folha.
 */

type Tx = Prisma.TransactionClient;
type ActionFail = Extract<ActionResult<never>, { ok: false }>;
type Tipo = "despesa" | "receita";
type Natureza = "operacional" | "financeira" | "tributaria_resultado";

export type ClassificacaoView = {
  valid_from: string;
  behavior: "fixo" | "variavel" | null;
  nature: Natureza | null;
  recurring: boolean | null;
  cash: boolean | null;
};

export type CentroView = {
  id: string;
  code: number;
  /** C62: o código de texto da conta (ex.: 01.01.03); nulo quando não há. */
  code_label: string | null;
  name: string;
  description: string | null;
  parent_id: string | null;
  sort_order: number;
  type: Tipo;
  system_key: string | null;
  active: boolean;
  children_count: number;
  entries_count: number;
  is_leaf: boolean;
  /** A classificação vigente hoje; nula quando nenhuma começou. */
  classification: ClassificacaoView | null;
};

export type LancamentoDoCentroView = {
  id: string;
  entry_type: "income" | "expense";
  category: string | null;
  /** C37: a descrição digitada no lançamento manual; nula nos demais. */
  description: string | null;
  amount: number;
  status: string;
  due_date: string | null;
  paid_at: string | null;
  notes: string | null;
  establishment_id: string | null;
  created_at: string;
};

const POR_PAGINA_LANCAMENTOS = 50;

const NAO_ACHADO = () => fail("NOT_FOUND", "Centro de custo não encontrado.", 404);

export type Linha = {
  id: string;
  code: number;
  code_label: string | null;
  name: string;
  description: string | null;
  parent_id: string | null;
  sort_order: number;
  type: Tipo;
  system_key: string | null;
  active: boolean;
};

const ehDeSistema = (c: Linha) => c.parent_id === null || c.system_key !== null;

function validarNome(v: unknown): ActionResult<string> {
  const n = typeof v === "string" ? v.trim() : "";
  if (!n) return fail("VALIDATION_ERROR", "Dê um nome ao centro de custo.", 422, "name");
  if (n.length > 120) return fail("VALIDATION_ERROR", "O nome do centro de custo pode ter até 120 letras.", 422, "name");
  return ok(n);
}

function validarDescricao(v: unknown): ActionResult<string | null> {
  if (v == null) return ok(null);
  if (typeof v !== "string") return fail("VALIDATION_ERROR", "A descrição precisa ser um texto.", 422, "description");
  const d = v.trim();
  if (d.length > 500) return fail("VALIDATION_ERROR", "A descrição pode ter até 500 letras.", 422, "description");
  return ok(d || null);
}

/** C62: texto livre de até 20 caracteres, sem espaço nas pontas; vazio grava nulo. */
function validarCodigo(v: unknown): ActionResult<string | null> {
  if (v == null) return ok(null);
  if (typeof v !== "string") return fail("VALIDATION_ERROR", "O código precisa ser um texto.", 422, "code_label");
  const c = v.trim();
  if (c.length > 20) return fail("VALIDATION_ERROR", "O código tem no máximo 20 caracteres.", 422, "code_label");
  return ok(c || null);
}

const idTexto = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

export async function lerTodos(tx: Tx): Promise<Map<string, Linha>> {
  const linhas = await tx.emporioCostCenter.findMany({
    select: { id: true, code: true, code_label: true, name: true, description: true, parent_id: true, sort_order: true, type: true, system_key: true, active: true },
    orderBy: [{ sort_order: "asc" }, { id: "asc" }],
  });
  return new Map(linhas.map((l) => [l.id, l as Linha]));
}

function irmaos(todos: Map<string, Linha>, paiId: string | null): Linha[] {
  return [...todos.values()].filter((c) => c.parent_id === paiId);
}

/** O id e todos os descendentes. */
function comDescendentes(todos: Map<string, Linha>, id: string): Linha[] {
  const saida: Linha[] = [];
  const pilha = [id];
  while (pilha.length > 0) {
    const atual = pilha.pop() as string;
    const c = todos.get(atual);
    if (c) saida.push(c);
    for (const f of irmaos(todos, atual)) pilha.push(f.id);
  }
  return saida;
}

/** O dia de hoje em Brasília, como data de calendário (meia-noite UTC), comparável com `valid_from`. */
export function hojeEmData(): Date {
  return dataCalendario(diaIsoEmBrasilia(new Date()));
}

/** A lista plana, em ordem de árvore (cada pai seguido dos filhos, irmãos por `sort_order`). */
async function carregarViews(tx: Tx): Promise<CentroView[]> {
  const todos = await lerTodos(tx);
  const grupos = await tx.financialEntry.groupBy({
    by: ["emporio_cost_center_id"],
    where: { emporio_cost_center_id: { not: null } },
    _count: { _all: true },
  });
  const lancamentos = new Map(grupos.map((g) => [g.emporio_cost_center_id as string, g._count._all]));
  const classificacoes = await tx.emporioCostCenterClassification.findMany({
    where: { valid_from: { lte: hojeEmData() } },
    orderBy: [{ valid_from: "desc" }, { id: "asc" }],
  });
  const vigente = new Map<string, ClassificacaoView>();
  for (const c of classificacoes) {
    if (vigente.has(c.cost_center_id)) continue;
    vigente.set(c.cost_center_id, {
      valid_from: c.valid_from.toISOString().slice(0, 10),
      behavior: c.behavior,
      nature: c.nature,
      recurring: c.recurring,
      cash: c.cash,
    });
  }
  const saida: CentroView[] = [];
  const visitar = (c: Linha) => {
    const filhos = irmaos(todos, c.id);
    saida.push({
      id: c.id,
      code: c.code,
      code_label: c.code_label,
      name: c.name,
      description: c.description,
      parent_id: c.parent_id,
      sort_order: c.sort_order,
      type: c.type,
      system_key: c.system_key,
      active: c.active,
      children_count: filhos.length,
      entries_count: lancamentos.get(c.id) ?? 0,
      is_leaf: filhos.length === 0,
      classification: vigente.get(c.id) ?? null,
    });
    for (const f of filhos) visitar(f);
  };
  for (const raiz of irmaos(todos, null)) visitar(raiz);
  return saida;
}

const viewDe = (views: CentroView[], id: string): CentroView => views.find((v) => v.id === id) as CentroView;

export async function listarArvoreAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { incluir_inativos?: boolean } = {},
): Promise<ActionResult<CentroView[]>> {
  const neg = await exigir(db, ator, "fora_do_caixa", "ver os centros de custo");
  if (neg) return neg;
  const views = await runSerializableTenantTransaction(db, async (tx) => {
    if ((await tx.emporioCostCenter.count()) === 0) await garantirEstruturaDoEmporio(tx);
    return carregarViews(tx);
  });
  return ok(opts.incluir_inativos ? views : views.filter((v) => v.active));
}

/** O pai aceita um filho novo (criar ou mover): não é nó de sistema com chave, está ativo e não tem lançamentos. */
export async function exigirPaiQueAceita(tx: Tx, pai: Linha, semChecarLancamentos = false): Promise<ActionFail | null> {
  if (pai.system_key !== null) {
    return fail("SYSTEM_NODE", "Este centro é do sistema e não recebe subcentros.", 409, "parent_id") as ActionFail;
  }
  if (!pai.active) {
    return fail("PARENT_INACTIVE", "O centro de destino está inativo. Reative-o antes.", 409, "parent_id") as ActionFail;
  }
  if (!semChecarLancamentos) {
    const n = await tx.financialEntry.count({ where: { emporio_cost_center_id: pai.id } });
    if (n > 0) {
      return fail(
        "HAS_ENTRIES",
        `Este subcentro tem ${n} ${n === 1 ? "lançamento" : "lançamentos"}. Mova-os antes de criar um subcentro dentro dele.`,
        409,
        "parent_id",
      ) as ActionFail;
    }
    // O centro padrão de uma despesa fixa ou regra ativa também precisa continuar folha: a próxima
    // ocorrência gerada lê esse padrão sem revalidar.
    const [fixas, regras] = await Promise.all([
      tx.fixedExpenseTemplate.count({ where: { cost_center_id: pai.id, ended_at: null } }),
      tx.variableExpenseRule.count({ where: { cost_center_id: pai.id, archived_at: null } }),
    ]);
    if (fixas + regras > 0) {
      return fail(
        "HAS_DEFAULTS",
        `Este subcentro é o padrão de ${fixas + regras} ${fixas + regras === 1 ? "despesa fixa ou regra" : "despesas fixas ou regras"}. Troque o padrão antes de criar um subcentro dentro dele.`,
        409,
        "parent_id",
      ) as ActionFail;
    }
  }
  return null;
}

export async function criarCentroAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { name: string; description?: string | null; parent_id: string },
): Promise<ActionResult<CentroView>> {
  const neg = await exigir(db, ator, "dinheiro", "criar um centro de custo");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastrar um centro de custo não lança nem move dinheiro");
  const nome = validarNome(input?.name);
  if (!nome.ok) return nome;
  const descricao = validarDescricao(input?.description);
  if (!descricao.ok) return descricao;
  if (!idTexto(input?.parent_id)) return fail("VALIDATION_ERROR", "Escolha onde o centro fica.", 422, "parent_id");
  const paiId = input.parent_id;

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<CentroView>> => {
    await garantirEstruturaDoEmporio(tx);
    const todos = await lerTodos(tx);
    const pai = todos.get(paiId);
    if (!pai) return fail("VALIDATION_ERROR", "Escolha um centro de custo que exista.", 422, "parent_id");
    const recusa = await exigirPaiQueAceita(tx, pai);
    if (recusa) return recusa;

    const code = await proximoNumero(tx, "centro_de_custo");
    const fim = irmaos(todos, pai.id).reduce((m, c) => Math.max(m, c.sort_order), 0) + 1;
    const criado = await tx.emporioCostCenter.create({
      data: scoped({
        code,
        name: nome.data,
        description: descricao.data,
        parent_id: pai.id,
        sort_order: fim,
        type: pai.type,
      }),
      select: { id: true },
    });
    await registrarNoHistorico(tx, ator, {
      action: "centro_de_custo.criar",
      target_type: "centro_de_custo",
      target_id: criado.id,
      summary: `Criou o centro de custo ${code} ${nome.data} dentro de ${pai.name}`,
    });
    return ok(viewDe(await carregarViews(tx), criado.id));
  });
}

export async function editarCentroAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { name?: string; description?: string | null; code_label?: string | null },
): Promise<ActionResult<CentroView>> {
  const neg = await exigir(db, ator, "dinheiro", "mudar um centro de custo");
  if (neg) return neg;
  semEfeitoNoPeriodo("mudar o nome ou o código de um centro de custo não lança nem move dinheiro");
  const data: { name?: string; description?: string | null; code_label?: string | null } = {};
  if (input?.code_label !== undefined) {
    const c = validarCodigo(input.code_label);
    if (!c.ok) return c;
    data.code_label = c.data;
  }
  if (input?.name !== undefined) {
    const nome = validarNome(input.name);
    if (!nome.ok) return nome;
    data.name = nome.data;
  }
  if (input?.description !== undefined) {
    const d = validarDescricao(input.description);
    if (!d.ok) return d;
    data.description = d.data;
  }
  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<CentroView>> => {
    await garantirEstruturaDoEmporio(tx);
    const atual = (await lerTodos(tx)).get(id);
    if (!atual) return NAO_ACHADO();
    // O nome do nó de sistema e das raízes não se troca: só volta ao de fábrica. Mandar o nome atual
    // de novo (a tela manda o formulário inteiro) não é troca, para o código e a descrição seguirem editáveis.
    const travado = nomeTravado(atual);
    if (travado !== null && data.name !== undefined && data.name !== atual.name && data.name !== travado) {
      const volta = atual.name !== travado ? `: ele só pode voltar a ${travado}` : "";
      return fail(
        "SYSTEM_NAME_LOCKED",
        `O nome de ${atual.name} é do sistema e não se troca${volta}. Para organizar em grupos, crie o grupo e mova este centro para dentro dele.`,
        409,
        "name",
      );
    }
    if (data.code_label) {
      const outro = await tx.emporioCostCenter.findFirst({ where: { code_label: data.code_label, id: { not: id } }, select: { id: true } });
      if (outro) return fail("CODE_TAKEN", `Já existe um centro de custo com o código ${data.code_label}.`, 409, "code_label");
    }
    if (Object.keys(data).length > 0) {
      await tx.emporioCostCenter.update({ where: { id }, data });
      await registrarNoHistorico(tx, ator, {
        action: "centro_de_custo.editar",
        target_type: "centro_de_custo",
        target_id: id,
        summary: `Editou o centro de custo ${atual.code} ${atual.name}`,
        changes: diferencas(
          { name: atual.name, description: atual.description, code_label: atual.code_label },
          {
            name: data.name ?? atual.name,
            description: data.description !== undefined ? data.description : atual.description,
            code_label: data.code_label !== undefined ? data.code_label : atual.code_label,
          },
          { name: "Nome", description: "Descrição", code_label: "Código" },
        ),
      });
    }
    return ok(viewDe(await carregarViews(tx), id));
  });
}

export async function moverCentroAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { parent_id: string },
): Promise<ActionResult<CentroView>> {
  const neg = await exigir(db, ator, "dinheiro", "mover um centro de custo");
  if (neg) return neg;
  semEfeitoNoPeriodo("mover não grava dinheiro nem muda data ou valor de lançamento, e o mês fechado lê o retrato do fechamento; a árvore congelada é assunto do retrato da DRE (Entrega 7)");
  if (!idTexto(input?.parent_id)) return fail("VALIDATION_ERROR", "Escolha para onde mover.", 422, "parent_id");
  const destinoId = input.parent_id;

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<CentroView>> => {
    await garantirEstruturaDoEmporio(tx);
    const todos = await lerTodos(tx);
    const no = todos.get(id);
    if (!no) return NAO_ACHADO();
    const destino = todos.get(destinoId);
    if (!destino) return fail("VALIDATION_ERROR", "Escolha um centro de custo que exista.", 422, "parent_id");
    if (no.parent_id === null) {
      return fail("SYSTEM_NODE", "As raízes Despesas e Receitas não se movem.", 409, "parent_id");
    }
    // O ciclo sobe pelos pais do destino até a raiz: se passar pelo próprio nó, o destino é ele ou descendente dele.
    for (let cur: Linha | undefined = destino; cur; cur = cur.parent_id ? todos.get(cur.parent_id) : undefined) {
      if (cur.id === no.id) {
        return fail("CYCLE", "Um centro não pode ficar dentro dele mesmo nem de um subcentro dele.", 409, "parent_id");
      }
    }
    if (destino.type !== no.type) {
      return fail(
        "TYPE_MISMATCH",
        `Este é um centro de ${no.type === "despesa" ? "despesa" : "receita"}: ele só pode ficar dentro de ${no.type === "despesa" ? "Despesas" : "Receitas"}.`,
        409,
        "parent_id",
      );
    }
    // C64: o nó de sistema pode morar dentro de um grupo do mesmo tipo (a verificação de tipo acima já vale);
    // o destino que não aceita filhos (outro nó de sistema, inativo, com lançamentos) é recusado por exigirPaiQueAceita.
    const mesmoPai = destino.id === no.parent_id;
    const recusa = await exigirPaiQueAceita(tx, destino, mesmoPai);
    if (recusa) return recusa;

    const fim = irmaos(todos, destino.id).filter((c) => c.id !== no.id).reduce((m, c) => Math.max(m, c.sort_order), 0) + 1;
    await tx.emporioCostCenter.update({ where: { id }, data: { parent_id: destino.id, sort_order: fim } });
    await registrarNoHistorico(tx, ator, {
      action: "centro_de_custo.mover",
      target_type: "centro_de_custo",
      target_id: id,
      summary: `Moveu o centro de custo ${no.code} ${no.name} para dentro de ${destino.name}`,
    });
    return ok(viewDe(await carregarViews(tx), id));
  });
}

/**
 * Regrava a ordem dos irmãos ativos de um pai. `operation_key` é obrigatória (a tela a manda a
 * cada gesto), mas o projeto não tem onde guardá-la sem tabela nova: a repetição é reconhecida
 * por a ordem pedida já ser a gravada, e então a resposta é sucesso sem regravar nada.
 */
export async function ordenarIrmaosAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { parent_id: string; ids: string[]; operation_key: string },
): Promise<ActionResult<CentroView[]>> {
  const neg = await exigir(db, ator, "dinheiro", "reordenar os centros de custo");
  if (neg) return neg;
  semEfeitoNoPeriodo("reordenar irmãos só muda a ordem de exibição");
  if (!idTexto(input?.operation_key)) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  if (!idTexto(input?.parent_id)) return fail("VALIDATION_ERROR", "Escolha o centro que tem os subcentros.", 422, "parent_id");
  if (!Array.isArray(input.ids) || input.ids.some((x) => !idTexto(x))) {
    return fail("VALIDATION_ERROR", "Informe a lista dos subcentros na ordem desejada.", 422, "ids");
  }
  const ids = input.ids;
  const paiId = input.parent_id;

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<CentroView[]>> => {
    await garantirEstruturaDoEmporio(tx);
    const todos = await lerTodos(tx);
    if (!todos.has(paiId)) return fail("VALIDATION_ERROR", "Escolha um centro de custo que exista.", 422, "parent_id");
    const todosOsFilhos = irmaos(todos, paiId);
    const ativos = todosOsFilhos.filter((c) => c.active);
    const mesmoConjunto = ids.length === ativos.length && new Set(ids).size === ids.length && ids.every((x) => ativos.some((a) => a.id === x));
    if (!mesmoConjunto) return fail("ORDER_STALE", "A ordem mudou em outra tela. Recarregue.", 409, "ids");

    const jaNaOrdem = ativos.every((c, i) => c.id === ids[i]);
    if (!jaNaOrdem) {
      const inativos = todosOsFilhos.filter((c) => !c.active);
      const nova = [...ids, ...inativos.map((c) => c.id)];
      for (let i = 0; i < nova.length; i++) {
        if (todos.get(nova[i])?.sort_order !== i + 1) {
          await tx.emporioCostCenter.update({ where: { id: nova[i] }, data: { sort_order: i + 1 } });
        }
      }
      await registrarNoHistorico(tx, ator, {
        action: "centro_de_custo.ordenar",
        target_type: "centro_de_custo",
        target_id: paiId,
        summary: `Mudou a ordem dos subcentros de ${todos.get(paiId)?.name}`,
      });
    }
    const views = await carregarViews(tx);
    return ok(views.filter((v) => v.parent_id === paiId));
  });
}

export async function definirAtivoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { active: boolean },
): Promise<ActionResult<CentroView>> {
  const neg = await exigir(db, ator, "dinheiro", "ativar ou inativar um centro de custo");
  if (neg) return neg;
  semEfeitoNoPeriodo("ativar ou inativar um centro só vale para lançamentos novos, os existentes não mudam");
  if (typeof input?.active !== "boolean") return fail("VALIDATION_ERROR", "Informe se o centro fica ativo.", 422, "active");
  const ativo = input.active;

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<CentroView>> => {
    await garantirEstruturaDoEmporio(tx);
    const todos = await lerTodos(tx);
    const no = todos.get(id);
    if (!no) return NAO_ACHADO();
    if (!ativo && ehDeSistema(no)) {
      return fail("SYSTEM_NODE", "Este centro é do sistema e não pode ser inativado.", 409, "active");
    }
    if (ativo && !no.active) {
      const pai = no.parent_id ? todos.get(no.parent_id) : undefined;
      if (pai && !pai.active) {
        return fail("PARENT_INACTIVE", "O centro de cima está inativo. Reative-o antes.", 409, "active");
      }
    }
    if (no.active !== ativo) {
      const alvo = ativo ? [no] : comDescendentes(todos, id).filter((c) => c.active);
      // C64: o nó de sistema pode morar dentro de um grupo, e inativar o grupo o levaria junto sem a tela poder reativá-lo.
      const doSistema = ativo ? undefined : alvo.find((c) => c.system_key !== null);
      if (doSistema) {
        return fail("SYSTEM_NODE", `Dentro deste centro está o centro do sistema ${doSistema.name}: mova-o para fora antes de inativar.`, 409, "active");
      }
      await tx.emporioCostCenter.updateMany({ where: { id: { in: alvo.map((c) => c.id) } }, data: { active: ativo } });
      await registrarNoHistorico(tx, ator, {
        action: ativo ? "centro_de_custo.reativar" : "centro_de_custo.inativar",
        target_type: "centro_de_custo",
        target_id: id,
        summary: `${ativo ? "Reativou" : "Inativou"} o centro de custo ${no.code} ${no.name}${alvo.length > 1 ? ` e mais ${alvo.length - 1}` : ""}`,
      });
    }
    return ok(viewDe(await carregarViews(tx), id));
  });
}

/**
 * C118, econômico: criar ou mudar a vigência de um centro vale a partir de `desde` até a vigência seguinte (ou sem
 * fim), então toca cada mês com o resultado fechado dentro desse intervalo: um efeito por fechamento econômico
 * vigente, na empresa dele. O mês de `desde` entra sempre, mesmo que a vigência seguinte comece no mesmo mês.
 */
export async function efeitosDaVigencia(tx: Tx, centroId: string, desde: Date): Promise<EfeitoNoPeriodo[]> {
  const primeiro = mesDe(desde);
  const seguinte = await tx.emporioCostCenterClassification.findFirst({
    where: { cost_center_id: centroId, valid_from: { gt: desde } },
    orderBy: { valid_from: "asc" },
    select: { valid_from: true },
  });
  let ultimo: string | null = null;
  if (seguinte) {
    const [a, m] = mesDe(seguinte.valid_from).split("-").map(Number);
    const anterior = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
    ultimo = anterior < primeiro ? primeiro : anterior;
  }
  const fechamentos = await tx.emporioPeriodClose.findMany({
    where: { reopened_at: null, kind: "economico", month: { gte: primeiro, ...(ultimo ? { lte: ultimo } : {}) } },
    select: { company_id: true, month: true },
  });
  return fechamentos.map((f) => ({ companyId: f.company_id, data: `${f.month}-01`, tipo: "economico" as const, field: "valid_from" }));
}

const COMPORTAMENTOS = ["fixo", "variavel"] as const;
const NATUREZAS = ["operacional", "financeira", "tributaria_resultado"] as const;

export function diaValido(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v ? null : new Date(t);
}

export async function classificarCentroAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: {
    valid_from: string;
    behavior?: "fixo" | "variavel" | null;
    nature?: Natureza | null;
    recurring?: boolean | null;
    cash?: boolean | null;
  },
): Promise<ActionResult<CentroView>> {
  const neg = await exigir(db, ator, "dinheiro", "classificar um centro de custo");
  if (neg) return neg;
  // C118: não grava dinheiro do caixa; o valid_from passa pela guarda econômica de cada mês fechado que a vigência alcança.
  const desde = diaValido(input?.valid_from);
  if (!desde) return fail("VALIDATION_ERROR", "Informe a data de início (AAAA-MM-DD).", 422, "valid_from");
  const behavior = input.behavior ?? null;
  const nature = input.nature ?? null;
  const recurring = input.recurring ?? null;
  const cash = input.cash ?? null;
  if (behavior !== null && !COMPORTAMENTOS.includes(behavior)) {
    return fail("VALIDATION_ERROR", "Escolha fixo ou variável.", 422, "behavior");
  }
  if (nature !== null && !NATUREZAS.includes(nature)) {
    return fail("VALIDATION_ERROR", "Escolha operacional, financeira ou tributária sobre resultado.", 422, "nature");
  }
  if (recurring !== null && typeof recurring !== "boolean") return fail("VALIDATION_ERROR", "Informe sim ou não.", 422, "recurring");
  if (cash !== null && typeof cash !== "boolean") return fail("VALIDATION_ERROR", "Informe sim ou não.", 422, "cash");

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<CentroView>> => {
    await garantirEstruturaDoEmporio(tx);
    const todos = await lerTodos(tx);
    const no = todos.get(id);
    if (!no) return NAO_ACHADO();
    if (irmaos(todos, id).length > 0) {
      return fail("NOT_A_LEAF", "Só um centro sem subcentros tem classificação. Classifique os subcentros.", 409, "cost_center_id");
    }
    if (no.type !== "despesa") {
      return fail("TYPE_MISMATCH", "Só centros de despesa têm classificação.", 409, "cost_center_id");
    }
    const fechado = await guardaDoPeriodo(tx, await efeitosDaVigencia(tx, id, desde));
    if (!fechado.ok) return fechado;
    const existente = await tx.emporioCostCenterClassification.findFirst({ where: { cost_center_id: id, valid_from: desde } });
    if (existente) {
      await tx.emporioCostCenterClassification.update({ where: { id: existente.id }, data: { behavior, nature, recurring, cash } });
    } else {
      await tx.emporioCostCenterClassification.create({
        data: scoped({ cost_center_id: id, valid_from: desde, behavior, nature, recurring, cash, created_by_user_id: ator.id }),
      });
    }
    await registrarNoHistorico(tx, ator, {
      action: "centro_de_custo.classificar",
      target_type: "centro_de_custo",
      target_id: id,
      summary: `Classificou o centro de custo ${no.code} ${no.name} a partir de ${input.valid_from}`,
    });
    return ok(viewDe(await carregarViews(tx), id));
  });
}

export async function lancamentosDoCentroAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { cursor?: string } = {},
): Promise<ActionResult<{ items: LancamentoDoCentroView[]; next_cursor: string | null }>> {
  // Dinheiro de todas as lojas: Dono, Gerente geral e Financeiro. O Gestor lê só o das lojas dele
  // (lançamento sem loja fica de fora); Vendedor, Caixa e quem não tem função recebem 403.
  const neg = await exigirUma(db, ator, ["dinheiro", "gestor_da_loja"], "ver os lançamentos de um centro de custo");
  if (neg) return neg;
  const contexto = await papelDoEmporio(db, ator);
  const soLojas = pode(contexto, "dinheiro") ? null : [...(contexto.lojas ?? [])];
  const filtroLoja = soLojas ? { establishment_id: { in: soLojas } } : {};
  const no = await db.emporioCostCenter.findFirst({ where: { id }, select: { id: true } });
  if (!no) return NAO_ACHADO();
  const cursor = input?.cursor;
  if (cursor !== undefined && cursor !== "") {
    const existe = await db.financialEntry.findFirst({
      where: { id: cursor, emporio_cost_center_id: id, ...filtroLoja },
      select: { id: true },
    });
    if (!existe) return fail("VALIDATION_ERROR", "A página pedida não existe mais. Recarregue a lista.", 422, "cursor");
  }
  const linhas = await db.financialEntry.findMany({
    where: { emporio_cost_center_id: id, ...filtroLoja },
    orderBy: [{ due_date: { sort: "desc", nulls: "last" } }, { created_at: "desc" }, { id: "desc" }],
    take: POR_PAGINA_LANCAMENTOS + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 0 } : {}),
  });
  const pagina = linhas.slice(0, POR_PAGINA_LANCAMENTOS);
  const proxima = linhas.length > POR_PAGINA_LANCAMENTOS ? linhas[POR_PAGINA_LANCAMENTOS].id : null;
  return ok({
    items: pagina.map((e) => ({
      id: e.id,
      entry_type: e.entry_type,
      category: e.category,
      description: e.emporio_manual_description,
      amount: decToNum(e.amount) ?? 0,
      status: e.status,
      due_date: isoOrNull(e.due_date),
      paid_at: isoOrNull(e.paid_at),
      notes: e.notes,
      establishment_id: e.establishment_id,
      created_at: e.created_at.toISOString(),
    })),
    next_cursor: proxima,
  });
}

export type LancamentoReclassificadoView = {
  id: string;
  cost_center: { id: string; code: number; code_label: string | null; name: string };
};

/** Só o lançamento do Empório: o da fazenda não tem subcentro e nunca passa por aqui. */
const NAO_E_LANCAMENTO = () => fail("NOT_FOUND", "Lançamento não encontrado.", 404, "entry_id");

/**
 * Muda o subcentro de um lançamento do Empório (spec §6.2): folha ativa do mesmo tipo do lançamento
 * (receita ou despesa). A `category` não muda: os relatórios de hoje agrupam por ela.
 */
export async function reclassificarLancamentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: string,
  input: { cost_center_id: string },
): Promise<ActionResult<LancamentoReclassificadoView>> {
  const neg = await exigir(db, ator, "dinheiro", "mudar o centro de custo de um lançamento");
  if (neg) return neg;
  if (!idTexto(input?.cost_center_id)) return fail("VALIDATION_ERROR", "Escolha o centro de custo.", 422, "cost_center_id");
  if (!idTexto(entryId)) return NAO_E_LANCAMENTO();
  const centroId = input.cost_center_id;

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<LancamentoReclassificadoView>> => {
    const r = await reclassificarNaTx(tx, ator, entryId, centroId);
    if (!r.ok) return r;
    const { lanc, novo, changes } = r.data;
    if (changes.length > 0) {
      await registrarNoHistorico(tx, ator, {
        action: "lancamento.reclassificar",
        establishment_id: lanc.establishment_id,
        target_type: "lancamento",
        target_id: lanc.id,
        summary: `Mudou o centro de custo de ${lanc.emporio_manual_description ?? lanc.category ?? "um lançamento"} para ${rotuloComNumero(novo)}`,
        changes,
      });
    }
    return ok({ id: lanc.id, cost_center: novo });
  });
}

/**
 * Na transação serializável do chamador, que registra no Histórico (`changes` vazio: já estava nesse centro).
 * Não grava nada antes de uma recusa.
 */
export async function reclassificarNaTx(tx: Tx, ator: Ator, entryId: string, centroId: string) {
  const lanc = await tx.financialEntry.findFirst({
    where: { id: entryId, related_module: "emporio" },
    select: { id: true, entry_type: true, category: true, establishment_id: true, due_date: true, emporio_manual_description: true, emporio_cost_center: { select: { code: true, code_label: true, name: true } } },
  });
  if (!lanc) return NAO_E_LANCAMENTO();
  // Fora do centro das máquinas, a conta da ficha seria despesa E custo da máquina.
  const naMaquina = await maquinaDaConta(tx, lanc.id);
  if (naMaquina) {
    return fail("ENTRY_IN_MACHINE", `Esta conta está ligada à máquina ${naMaquina.code}. Desfaça na ficha antes de mudar o centro.`, 409, "cost_center_id");
  }
  // C107: reclassificar muda o resultado do mês da competência do lançamento (`due_date`, a data que o Resultado usa).
  const empresa = await empresaDoTitulo(tx, lanc.id);
  if (empresa && lanc.due_date) {
    const fechado = await guardaDoPeriodo(tx, [{ companyId: empresa, data: lanc.due_date, tipo: "economico", field: "cost_center_id" }]);
    if (!fechado.ok) return fechado;
  }
  // C150: a DRE de caixa classifica o PAGO pelo centro do lançamento, então reclassificar muda o mês de cada baixa
  // (e de cada estorno, que é uma baixa de valor negativo) dele, mesmo quando o vencimento está num mês aberto.
  if (empresa) {
    const baixas = await tx.financialPayment.findMany({ where: { entry_id: lanc.id }, select: { paid_at: true } });
    const meses = [...new Set(baixas.map((b) => mesDe(b.paid_at)))];
    const fechadoNoPago = await guardaDoPeriodo(
      tx,
      meses.map((m) => ({ companyId: empresa, data: `${m}-01`, tipo: "financeiro" as const, field: "cost_center_id" })),
    );
    if (!fechadoNoPago.ok) return fechadoNoPago;
  }
  // C55: o título entre empresas fica no nó de sistema; sair dele o faria contar nos relatórios por centro.
  const entreEmpresas = await recusaDeTituloEntreEmpresas(tx, [lanc.id], "entry_id");
  if (entreEmpresas) return entreEmpresas;
  const recusa = await exigirFolhaAtiva(tx, centroId, lanc.entry_type === "expense" ? "despesa" : "receita");
  if (recusa) return recusa;
  const novo = await tx.emporioCostCenter.findFirstOrThrow({ where: { id: centroId }, select: { id: true, code: true, code_label: true, name: true } });
  const antes = lanc.emporio_cost_center ? rotuloComNumero(lanc.emporio_cost_center) : null;
  const changes: MudancaDoHistorico[] = [];
  if (antes !== rotuloComNumero(novo)) {
    await tx.financialEntry.update({ where: { id: lanc.id }, data: { emporio_cost_center_id: novo.id, updated_by_user_id: ator.id } });
    changes.push({ campo: "Centro de custo", antes, depois: rotuloComNumero(novo) });
  }
  return ok({ lanc, novo, changes });
}

export type ExcecaoView = {
  id: string;
  behavior: "fixo" | "variavel" | null;
  nature: Natureza | null;
  recurring: boolean | null;
  cash: boolean | null;
  reason: string | null;
  by_user_id: string | null;
  at: string | null;
};

/**
 * A exceção individual (DC-41054): este lançamento difere do padrão do subcentro, com justificativa, e o
 * padrão do subcentro continua o mesmo. Cada chamada regrava os quatro campos (o que não vem fica nulo e
 * herda do subcentro). `limpar: true` volta ao padrão, e aí a justificativa não é pedida.
 */
export async function sobrescreverClassificacaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: string,
  input: {
    behavior?: "fixo" | "variavel" | null;
    nature?: Natureza | null;
    recurring?: boolean | null;
    cash?: boolean | null;
    reason?: string;
    limpar?: boolean;
  },
): Promise<ActionResult<ExcecaoView>> {
  const neg = await exigir(db, ator, "dinheiro", "abrir exceção na classificação de um lançamento");
  if (neg) return neg;
  if (!idTexto(entryId)) return NAO_E_LANCAMENTO();
  const limpar = input?.limpar === true;
  const behavior = limpar ? null : (input?.behavior ?? null);
  const nature = limpar ? null : (input?.nature ?? null);
  const recurring = limpar ? null : (input?.recurring ?? null);
  const cash = limpar ? null : (input?.cash ?? null);
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!limpar) {
    if (!motivo) return fail("VALIDATION_ERROR", "Diga o motivo da exceção.", 422, "reason");
    if (motivo.length > 500) return fail("VALIDATION_ERROR", "O motivo pode ter até 500 letras.", 422, "reason");
    if (behavior !== null && !COMPORTAMENTOS.includes(behavior)) return fail("VALIDATION_ERROR", "Escolha fixo ou variável.", 422, "behavior");
    if (nature !== null && !NATUREZAS.includes(nature)) return fail("VALIDATION_ERROR", "Escolha operacional, financeira ou tributária sobre resultado.", 422, "nature");
    if (recurring !== null && typeof recurring !== "boolean") return fail("VALIDATION_ERROR", "Informe sim ou não.", 422, "recurring");
    if (cash !== null && typeof cash !== "boolean") return fail("VALIDATION_ERROR", "Informe sim ou não.", 422, "cash");
    if (behavior === null && nature === null && recurring === null && cash === null) {
      return fail("VALIDATION_ERROR", "Mude ao menos um dos quatro itens da classificação.", 422, "behavior");
    }
  }

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<ExcecaoView>> => {
    const lanc = await tx.financialEntry.findFirst({
      where: { id: entryId, related_module: "emporio" },
      select: { id: true, entry_type: true, category: true, establishment_id: true, due_date: true, emporio_manual_description: true },
    });
    if (!lanc) return NAO_E_LANCAMENTO();
    // C107: a exceção muda a classificação, e com ela o resultado do mês da competência (`due_date`).
    const empresaDoLancamento = await empresaDoTitulo(tx, lanc.id);
    if (empresaDoLancamento && lanc.due_date) {
      const fechado = await guardaDoPeriodo(tx, [{ companyId: empresaDoLancamento, data: lanc.due_date, tipo: "economico", field: "entry_id" }]);
      if (!fechado.ok) return fechado;
    }
    const entreEmpresas = await recusaDeTituloEntreEmpresas(tx, [lanc.id], "entry_id");
    if (entreEmpresas) return entreEmpresas;
    if (lanc.entry_type !== "expense") {
      return fail("TYPE_MISMATCH", "Só despesa tem classificação.", 409, "entry_id");
    }
    const agora = new Date();
    const atualizado = await tx.financialEntry.update({
      where: { id: lanc.id },
      data: {
        emporio_override_behavior: behavior,
        emporio_override_nature: nature,
        emporio_override_recurring: recurring,
        emporio_override_cash: cash,
        emporio_override_reason: limpar ? null : motivo,
        emporio_override_by_user_id: limpar ? null : ator.id,
        emporio_override_at: limpar ? null : agora,
        updated_by_user_id: ator.id,
      },
    });
    const nome = lanc.emporio_manual_description ?? lanc.category ?? "um lançamento";
    await registrarNoHistorico(tx, ator, {
      action: limpar ? "lancamento.excecao_limpar" : "lancamento.excecao",
      establishment_id: lanc.establishment_id,
      target_type: "lancamento",
      target_id: lanc.id,
      summary: limpar ? `Voltou ${nome} à classificação do centro de custo` : `Abriu exceção na classificação de ${nome}: ${motivo}`,
      ...(limpar
        ? {}
        : {
            changes: [
              { campo: "Comportamento", antes: null, depois: behavior },
              { campo: "Natureza", antes: null, depois: nature },
              { campo: "Recorrente", antes: null, depois: recurring },
              { campo: "Sai do caixa", antes: null, depois: cash },
            ].filter((c) => c.depois !== null),
          }),
    });
    return ok({
      id: atualizado.id,
      behavior: atualizado.emporio_override_behavior,
      nature: atualizado.emporio_override_nature,
      recurring: atualizado.emporio_override_recurring,
      cash: atualizado.emporio_override_cash,
      reason: atualizado.emporio_override_reason,
      by_user_id: atualizado.emporio_override_by_user_id,
      at: isoOrNull(atualizado.emporio_override_at),
    });
  });
}

/**
 * INV-CC-01, para quem lança (a Tarefa 5 consome): o centro existe, está ativo, não tem filhos e é do
 * tipo certo. Devolve a recusa pronta (campo `cost_center_id`) ou `null`.
 * Q538: o centro das máquinas usadas só recebe lançamento pela ficha (`daFichaDaMaquina`): escolhido à mão,
 * o custo sairia da DRE e nunca chegaria ao CMV.
 */
export async function exigirFolhaAtiva(tx: Tx, id: string, tipo: Tipo, opts: { daFichaDaMaquina?: boolean } = {}): Promise<ActionFail | null> {
  const c = await tx.emporioCostCenter.findFirst({ where: { id }, select: { id: true, name: true, type: true, active: true, system_key: true } });
  if (!c) return fail("VALIDATION_ERROR", "Escolha um centro de custo que exista.", 422, "cost_center_id") as ActionFail;
  if (!c.active) {
    return fail("COST_CENTER_INACTIVE", `O centro de custo ${c.name} está inativo. Escolha outro.`, 409, "cost_center_id") as ActionFail;
  }
  if (c.type !== tipo) {
    return fail(
      "TYPE_MISMATCH",
      `${c.name} é um centro de ${c.type}: este lançamento pede um centro de ${tipo}.`,
      409,
      "cost_center_id",
    ) as ActionFail;
  }
  if (c.system_key === "estoque_maquinas_usadas" && !opts.daFichaDaMaquina) {
    return fail(
      "COST_CENTER_RESERVED",
      "Estoque de máquinas usadas só recebe lançamento pela ficha da máquina. Escolha outro centro.",
      409,
      "cost_center_id",
    ) as ActionFail;
  }
  const filhos = await tx.emporioCostCenter.count({ where: { parent_id: id } });
  if (filhos > 0) {
    return fail("NOT_A_LEAF", `${c.name} tem subcentros. Escolha um deles: só os subcentros recebem lançamento.`, 409, "cost_center_id") as ActionFail;
  }
  return null;
}
