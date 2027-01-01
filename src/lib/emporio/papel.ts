import { perRequestCache } from "@/lib/per-request-cache";
import type { TenantPrismaClient } from "@/lib/prisma";
import { fail } from "@/lib/actions/types";
import type { AppUserRole } from "@/types/next-auth";

/**
 * Meu Empório, F6b (Q118 a Q133): quem é quem e o que cada um pode. É o único
 * lugar da tabela de permissão do Empório. O papel sai do banco a cada
 * request, nunca do JWT, para mudar na hora.
 */

export type PapelEmporio = "dono" | "gerente_geral" | "gestor" | "vendedor" | "caixa" | "financeiro" | "fiscal" | "administrativo";

/** Q129: as chaves de confiança do Vendedor, com o rótulo da tela. */
export const EMPORIO_KEYS = [
  { id: "devolver_trocar", label: "Devolver e trocar" },
  { id: "lancar_compra", label: "Lançar compra" },
  { id: "contagem", label: "Fazer contagem de estoque" },
  { id: "perda", label: "Registrar perda" },
  { id: "registrar_uso", label: "Registrar uso de material" },
  { id: "estoque_inicial", label: "Informar estoque inicial" },
  { id: "producao", label: "Registrar produção" },
  { id: "depositar_cheque", label: "Depositar cheque" },
  { id: "cadastrar_produto", label: "Cadastrar e editar produto" },
] as const;
export type EmporioKey = (typeof EMPORIO_KEYS)[number]["id"];
export const EMPORIO_KEY_IDS: readonly string[] = EMPORIO_KEYS.map((k) => k.id);

export type PapelContexto = {
  papel: PapelEmporio | null;
  /** Lojas do ator; nulo para Dono, Gerente geral, Financeiro, Fiscal e Administrativo, que veem todas. */
  lojas: Set<string> | null;
  chaves: Set<string>;
  /** Q120 e Q190: todo membro da equipe do Empório (todos menos o Dono). */
  soDaLoja: boolean;
  /** Q190: usuário desativado (ou inexistente). Fica bloqueado: sem papel E só da loja, nunca liberado. */
  inativo?: boolean;
};

export type AtorPapel = { id: string; role?: AppUserRole };

const SEM_PAPEL: PapelContexto = { papel: null, lojas: new Set(), chaves: new Set(), soDaLoja: false };

/**
 * Q190: o desativado não é "sem papel". Sem papel libera a fazenda (é o usuário
 * do Tibé), e um Vendedor desativado com o cookie ainda válido ganharia a
 * fazenda. Bloqueado é: nenhuma ação do Empório (`papel` nulo) e a trava do só
 * da loja ligada para o resto.
 */
const BLOQUEADO: PapelContexto = { papel: null, lojas: new Set(), chaves: new Set(), soDaLoja: true, inativo: true };

/**
 * Memoizado por request. O client escopado não expõe o tenant, então ele entra
 * na chave por identidade: `prismaForTenant` devolve sempre o mesmo objeto por
 * tenant, e o `user_id` é string (e já pertence a um tenant só).
 */
const carregar = perRequestCache(async function carregarPapel(
  db: TenantPrismaClient,
  userId: string,
): Promise<PapelContexto> {
  const u = await db.user.findFirst({
    where: { id: userId },
    select: { active: true, role: true, emporio_role: true, emporio_keys: true },
  });
  if (!u || !u.active) return BLOQUEADO;
  if (u.role === "OWNER") return { papel: "dono", lojas: null, chaves: new Set(), soDaLoja: false };
  if (!u.emporio_role) return SEM_PAPEL;
  // Q190: toda a equipe do Empório é só do Empório, o Gerente geral inclusive.
  // Quem precisa da fazenda ganha outra conta, de usuário do Tibé.
  if (u.emporio_role === "gerente_geral") {
    return { papel: "gerente_geral", lojas: null, chaves: new Set(), soDaLoja: true };
  }
  // Q215: o Financeiro cuida do dinheiro de todas as lojas, sem vínculo com loja.
  if (u.emporio_role === "financeiro") {
    return { papel: "financeiro", lojas: null, chaves: new Set(), soDaLoja: true };
  }
  // Q606: o Fiscal vale em todas as lojas.
  if (u.emporio_role === "fiscal") {
    return { papel: "fiscal", lojas: null, chaves: new Set(), soDaLoja: true };
  }
  // Q624: o Administrativo vale em todas as lojas.
  if (u.emporio_role === "administrativo") {
    return { papel: "administrativo", lojas: null, chaves: new Set(u.emporio_keys), soDaLoja: true };
  }
  const links = await db.userEstablishment.findMany({
    where: { user_id: userId },
    select: { establishment_id: true },
  });
  return {
    papel: u.emporio_role,
    lojas: new Set(links.map((l) => l.establishment_id)),
    chaves: new Set(u.emporio_role === "vendedor" ? u.emporio_keys : []),
    soDaLoja: true,
  };
});

export function papelDoEmporio(db: TenantPrismaClient, ator: AtorPapel): Promise<PapelContexto> {
  return carregar(db, ator.id);
}

export type AcaoEmporio =
  | "conta"
  | "gestor_da_loja"
  | "vendedor_da_loja"
  /** Verdadeira para todo papel com Empório, menos o Caixa (que só vende, recebe fiado e opera o caixa). */
  | "fora_do_caixa"
  /** Quem muda o pedido para entrega: Dono e Gerente geral sempre; Gestor, Caixa e Vendedor nas lojas deles; o Administrativo em todas. */
  | "fatura_na_loja"
  /** Q215: mexer no dinheiro das lojas (pagar, receber, conciliar): Financeiro, Gerente geral e Dono. */
  | "dinheiro"
  /** Onda B1: importar, ler, descartar e voltar as notas recebidas (NF-e). Mesmo conjunto do dinheiro. */
  | "notas"
  /** Q233: acordo de fiado em parcelas. Só Dono e Financeiro. */
  | "acordo"
  /** Q416: dinheiro entre empresas do grupo (transferir, devolver, estornar). Só Dono e Financeiro. */
  | "entre_empresas"
  /** Q416 (4c-2): o encontro de contas, ler a tela, compensar e estornar. Só Dono e Financeiro. */
  | "encontro_de_contas"
  /** C100 (4c-3): mudar as regras de juros e multa. Só Dono e Financeiro. */
  | "encargos"
  /** Q608: abrir o A pagar e lançar conta avulsa pendente. */
  | "lancar_conta"
  /** Q607, Q625: só o Fiscal e o Administrativo. Compra, entrada no estoque, fornecedor, produto e apresentação; entra por `exigirUma`. */
  | "entrada_fiscal"
  /** Q607, Q625: só o Fiscal e o Administrativo. Abrir orçamento e buscá-lo pelo número. */
  | "consulta_fiscal"
  /** Q613: ver Caixa e Fiado. Todo papel menos o Fiscal. */
  | "ve_caixa_e_fiado"
  /** Q670: taxa, líquido do cartão e comissão na resposta da venda (com loja). */
  | "ve_valores_da_venda"
  /** Q672: percentual, saldo e extrato de comissão do vendedor (sem loja). */
  | "ve_comissao"
  | `chave:${EmporioKey}`;

/** Q607: a lista fechada do Fiscal; fora dela, `pode()` nega, chaves inclusive. */
export const ACOES_DO_FISCAL: ReadonlySet<AcaoEmporio> = new Set<AcaoEmporio>([
  "notas",
  "fora_do_caixa",
  "lancar_conta",
  "entrada_fiscal",
  "consulta_fiscal",
]);

/** Q625: a do Fiscal, mais balcão e leitura de Caixa e Fiado; fora dela, só as chaves marcadas. */
export const ACOES_DO_ADMINISTRATIVO: ReadonlySet<AcaoEmporio> = new Set<AcaoEmporio>([
  ...ACOES_DO_FISCAL,
  "vendedor_da_loja",
  "fatura_na_loja",
  "ve_caixa_e_fiado",
]);

/** Q627: lança a conta e não paga, e só mexe no que lançou. */
export const lancaSemPagar = (c: PapelContexto): boolean => c.papel === "fiscal" || c.papel === "administrativo";

/** Q628: no Caixa, só vê e opera o próprio turno. */
export const soOProprioTurno = (c: PapelContexto): boolean => c.papel === "administrativo";

const noAlcance = (c: PapelContexto, lojaId?: string) => !lojaId || !c.lojas || c.lojas.has(lojaId);

/**
 * `lojaId` ausente significa "em alguma loja dele" (Gestor e Vendedor) e é
 * como se checa uma ação que não pertence a uma loja só.
 */
export function pode(c: PapelContexto, acao: AcaoEmporio, lojaId?: string): boolean {
  if (!c.papel) return false;
  if (c.papel === "fiscal") return ACOES_DO_FISCAL.has(acao);
  if (c.papel === "administrativo") {
    return ACOES_DO_ADMINISTRATIVO.has(acao) || (acao.startsWith("chave:") && c.chaves.has(acao.slice("chave:".length)));
  }
  if (acao === "ve_caixa_e_fiado") return true;
  if (acao === "entrada_fiscal" || acao === "consulta_fiscal") return false;
  const conta = c.papel === "dono" || c.papel === "gerente_geral";
  if (acao === "conta") return conta;
  if (acao === "dinheiro" || acao === "notas") return conta || c.papel === "financeiro";
  // Q233: o acordo renegocia dívida do cliente; o gerente geral NÃO passa, de propósito.
  if (acao === "acordo" || acao === "entre_empresas" || acao === "encontro_de_contas" || acao === "encargos") return c.papel === "dono" || c.papel === "financeiro";
  if (acao === "fora_do_caixa") return c.papel !== "caixa";
  if (acao === "lancar_conta") return conta || c.papel === "financeiro" || (c.papel === "gestor" && noAlcance(c, lojaId));
  if (acao === "ve_valores_da_venda") return conta || c.papel === "financeiro" || (c.papel === "gestor" && noAlcance(c, lojaId));
  if (acao === "ve_comissao") return conta || c.papel === "financeiro" || c.papel === "gestor";
  if (c.papel === "financeiro") return false;
  if (conta) return true;
  if (acao === "gestor_da_loja") return c.papel === "gestor" && noAlcance(c, lojaId);
  if (acao === "vendedor_da_loja") return noAlcance(c, lojaId);
  if (acao === "fatura_na_loja") return noAlcance(c, lojaId);
  const chave = acao.slice("chave:".length);
  if (c.papel === "gestor") return noAlcance(c, lojaId);
  return c.papel === "vendedor" && c.chaves.has(chave) && noAlcance(c, lojaId);
}

export type PermissaoFechamento = "fechar_financeiro" | "reabrir_financeiro" | "fechar_economico" | "reabrir_economico";
export const PERMISSOES_FECHAMENTO: readonly PermissaoFechamento[] = [
  "fechar_financeiro",
  "reabrir_financeiro",
  "fechar_economico",
  "reabrir_economico",
];

/**
 * C105: fechar e reabrir mês. Dono sempre; Financeiro salvo o que o Dono negou
 * (`User.emporio_close_denied`); nenhum outro papel. Não lê o banco.
 */
export function podeFechamento(papel: PapelEmporio, negadas: string[], qual: PermissaoFechamento): boolean {
  if (papel === "dono") return true;
  if (papel === "financeiro") return !negadas.includes(qual);
  return false;
}

/** Lojas que o ator enxerga por inteiro: nulo = todas. Papel nulo não vê nenhuma. */
export function lojasDoPapel(c: PapelContexto): Set<string> | null {
  return c.papel ? c.lojas : new Set();
}

/** Q128: o Gestor lê o ESTOQUE de qualquer loja (só leitura). */
export function alcanceDeLeitura(c: PapelContexto): Set<string> | null {
  if (c.papel === "gestor") return null;
  return lojasDoPapel(c);
}

const FRASES: Record<string, string> = {
  conta: "Só o dono e o gerente geral podem fazer isso.",
  gestor_da_loja: "Só o gestor da loja, o gerente geral e o dono podem fazer isso.",
  vendedor_da_loja: "Seu acesso não permite fazer isso nessa loja.",
  fora_do_caixa: "O acesso de caixa não inclui isso.",
  fatura_na_loja: "Seu acesso não permite fazer isso nessa loja.",
  dinheiro: "Só o financeiro, o gerente geral e o dono podem fazer isso.",
  notas: "Só o financeiro, o gerente geral e o dono podem cuidar das notas recebidas.",
  acordo: "Só o financeiro e o dono podem fazer isso.",
  entre_empresas: "Só o financeiro e o dono podem transferir entre empresas.",
  encontro_de_contas: "Só o financeiro e o dono podem fazer o encontro de contas.",
  encargos: "Só o financeiro e o dono podem mudar juros e multa.",
  lancar_conta: "Seu acesso não permite lançar contas a pagar.",
  entrada_fiscal: "Seu acesso não permite dar entrada em notas e compras.",
  consulta_fiscal: "Seu acesso não permite consultar orçamentos.",
  ve_caixa_e_fiado: "O acesso fiscal não inclui o caixa e o fiado.",
  ve_valores_da_venda: "Só o gestor da loja, o financeiro, o gerente geral e o dono podem ver isso.",
  ve_comissao: "Só o gestor da loja, o financeiro, o gerente geral e o dono podem ver isso.",
};

/** Frase de recusa por papel (403). `oQue` complementa: "cancelar uma venda". */
export function recusaDe(acao: AcaoEmporio, oQue?: string) {
  if (acao.startsWith("chave:")) {
    return fail(
      "FORBIDDEN",
      `Você não tem a chave para ${oQue ?? "fazer isso"}. Peça ao gestor da loja ou ao dono.`,
      403,
    );
  }
  if (oQue && acao === "conta") return fail("FORBIDDEN", `Só o dono e o gerente geral podem ${oQue}.`, 403);
  if (oQue && (acao === "dinheiro" || acao === "notas")) {
    return fail("FORBIDDEN", `Só o financeiro, o gerente geral e o dono podem ${oQue}.`, 403);
  }
  if (oQue && (acao === "acordo" || acao === "entre_empresas" || acao === "encontro_de_contas" || acao === "encargos")) return fail("FORBIDDEN", `Só o financeiro e o dono podem ${oQue}.`, 403);
  if (oQue && acao === "gestor_da_loja") {
    return fail("FORBIDDEN", `Só o gestor da loja pode ${oQue}.`, 403);
  }
  // `fatura_na_loja`: toda função do Empório passa nas lojas dela, e a venda de outra loja já
  // é 404 na leitura. A recusa só sobra como defesa (conta sem função), então a frase é a
  // genérica de FRASES, sem listar quem pode.
  if (oQue && acao === "fatura_na_loja") {
    return fail("FORBIDDEN", `Seu acesso não permite ${oQue} nessa loja.`, 403);
  }
  return fail("FORBIDDEN", FRASES[acao] ?? "Você não tem permissão para isso.", 403);
}

/**
 * Recusa (403) só o Caixa. Para as leituras que já devolviam lista vazia a quem
 * não tem função: elas seguem assim, e o Caixa passa a receber a recusa.
 */
export async function recusarCaixa(db: TenantPrismaClient, ator: AtorPapel, oQue: string) {
  const c = await papelDoEmporio(db, ator);
  return c.papel === "caixa" ? fail("FORBIDDEN", `O acesso de caixa não inclui ${oQue}.`, 403) : null;
}

/** Recusa (403) só o Fiscal, nas leituras de dinheiro que não passam por `pode()` (Q613). */
export async function recusarFiscal(db: TenantPrismaClient, ator: AtorPapel, oQue: string) {
  const c = await papelDoEmporio(db, ator);
  return c.papel === "fiscal" ? fail("FORBIDDEN", `O acesso fiscal não inclui ${oQue}.`, 403) : null;
}

/** Recusa (403) as listas fechadas, Fiscal e Administrativo, cada um com a sua frase. */
export async function recusarListaFechada(db: TenantPrismaClient, ator: AtorPapel, oQue: string) {
  const c = await papelDoEmporio(db, ator);
  if (c.papel !== "fiscal" && c.papel !== "administrativo") return null;
  return fail("FORBIDDEN", `O acesso ${c.papel} não inclui ${oQue}.`, 403);
}

const FRASE_DE_QUEM_NAO_PAGA = {
  a_prazo: "Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar.",
  pendente: "Quem dá entrada não paga. Lance a conta como pendente.",
} as const;

/** Q608, Q611, Q627: chame antes de qualquer gravação que pague no ato. */
export async function recusarPagamentoDeQuemLanca(
  db: TenantPrismaClient,
  ator: AtorPapel,
  como: keyof typeof FRASE_DE_QUEM_NAO_PAGA,
  field: string,
) {
  const c = await papelDoEmporio(db, ator);
  return lancaSemPagar(c) ? fail("FORBIDDEN", FRASE_DE_QUEM_NAO_PAGA[como], 403, field) : null;
}

/**
 * Checa a permissão e devolve a recusa pronta (ou nulo quando pode):
 * `const neg = await exigir(db, ator, "conta", "criar uma loja"); if (neg) return neg;`
 */
export async function exigir(
  db: TenantPrismaClient,
  ator: AtorPapel,
  acao: AcaoEmporio,
  oQue?: string,
  lojaId?: string,
) {
  const c = await papelDoEmporio(db, ator);
  return pode(c, acao, lojaId) ? null : recusaDe(acao, oQue);
}

/** Nulo se ALGUMA das ações passa; senão a recusa da primeira da lista. */
export async function exigirUma(
  db: TenantPrismaClient,
  ator: AtorPapel,
  acoes: [AcaoEmporio, ...AcaoEmporio[]],
  oQue?: string,
  lojaId?: string,
) {
  const c = await papelDoEmporio(db, ator);
  return acoes.some((a) => pode(c, a, lojaId)) ? null : recusaDe(acoes[0], oQue);
}
