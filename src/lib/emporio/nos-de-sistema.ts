import type { EmporioCostCenterSystemKey } from "@/generated/prisma/enums";
import { rotuloDoCentro } from "./centros";

export type DadosDoNoDeSistema = {
  /** O nome de fábrica, o mesmo da migração e de `garantirEstruturaDoEmporio`. */
  nome_original: string;
  tipo: "despesa" | "receita";
  /** A frase que completa "O sistema lança aqui: ", em minúscula e SEM ponto final. */
  finalidade: string;
};

/**
 * Os 15 valores do enum, na mesma ordem de `NOS_DE_SISTEMA` em `estrutura.ts`. O `Record` faz o `tsc`
 * reprovar chave esquecida. Cada finalidade foi conferida no ponto de uso da chave (as actions
 * `emporio-*.ts` que chamam `idDoCentroDeSistema`).
 */
export const NOS_DE_SISTEMA_DO_EMPORIO: Record<EmporioCostCenterSystemKey, DadosDoNoDeSistema> = {
  mercadorias: { nome_original: "Mercadorias para revenda", tipo: "despesa", finalidade: "a compra de mercadorias para revenda" },
  frete: { nome_original: "Frete de entrega", tipo: "despesa", finalidade: "o frete cobrado do cliente, que é repassado à transportadora" },
  taxas_cartao: { nome_original: "Taxas de cartão", tipo: "despesa", finalidade: "as taxas que o cartão cobra nas vendas" },
  antecipacao: { nome_original: "Antecipação de recebíveis", tipo: "despesa", finalidade: "o custo das antecipações de recebíveis do cartão" },
  diferenca_caixa_falta: { nome_original: "Diferença de caixa (falta)", tipo: "despesa", finalidade: "a falta de dinheiro achada ao contar o caixa (na abertura, na conferência ou no encerramento do turno) ou ao confirmar uma entrega (à gerência ou ao banco)" },
  devolucoes: { nome_original: "Devoluções de vendas", tipo: "despesa", finalidade: "as devoluções de vendas" },
  tarifas_bancarias: { nome_original: "Tarifas bancárias", tipo: "despesa", finalidade: "a tarifa bancária cobrada nas transferências entre contas" },
  a_classificar: {
    nome_original: "A classificar",
    tipo: "despesa",
    finalidade: "a despesa lançada sem centro de custo, até alguém reclassificar",
  },
  vendas: { nome_original: "Vendas", tipo: "receita", finalidade: "o valor das vendas" },
  acordo: { nome_original: "Acordo de fiado", tipo: "receita", finalidade: "as parcelas dos acordos de fiado" },
  diferenca_caixa_sobra: { nome_original: "Diferença de caixa (sobra)", tipo: "receita", finalidade: "a sobra de dinheiro achada ao contar o caixa (na abertura, na conferência ou no encerramento do turno) ou ao confirmar uma entrega (à gerência ou ao banco)" },
  receitas_a_classificar: {
    nome_original: "Receitas a classificar",
    tipo: "receita",
    finalidade: "a receita que chegou sem centro de custo na implantação do sistema, até alguém classificar",
  },
  entre_empresas_receber: {
    nome_original: "Entre empresas (a receber)",
    tipo: "receita",
    finalidade: "o que uma empresa do grupo tem a receber de outra",
  },
  entre_empresas_pagar: {
    nome_original: "Entre empresas (a pagar)",
    tipo: "despesa",
    finalidade: "o que uma empresa do grupo tem a pagar a outra",
  },
  estoque_maquinas_usadas: {
    nome_original: "Estoque de máquinas usadas",
    tipo: "despesa",
    finalidade: "o gasto de reforma das máquinas usadas, que só vira custo quando a máquina é vendida",
  },
};

/** null para chave nula ou desconhecida (a raiz, ou um valor que o enum ainda não tem). */
export function dadosDoNoDeSistema(chave: string | null): DadosDoNoDeSistema | null {
  if (chave === null || !Object.hasOwn(NOS_DE_SISTEMA_DO_EMPORIO, chave)) return null;
  return NOS_DE_SISTEMA_DO_EMPORIO[chave as EmporioCostCenterSystemKey];
}

/** O nome de fábrica das duas raízes, o mesmo de `garantirEstruturaDoEmporio`. */
export const NOMES_DAS_RAIZES = { despesa: "Despesas", receita: "Receitas" } as const;

/**
 * O nome que não se troca (21/12/2026, a pedido do usuário): o de fábrica, nas duas raízes e nos 15
 * nós com `system_key`. null num centro comum, cujo nome é livre. Os relatórios e a DRE mostram o
 * nome, e o sistema lança pela chave: um nó renomeado como grupo ("Despesas financeiras") seguia
 * recebendo outra coisa ("A classificar"). Para organizar, cria-se o grupo e move-se o nó.
 */
export function nomeTravado(c: { parent_id: string | null; system_key: string | null; type: "despesa" | "receita" }): string | null {
  if (c.system_key !== null) return dadosDoNoDeSistema(c.system_key)?.nome_original ?? null;
  return c.parent_id === null ? NOMES_DAS_RAIZES[c.type] : null;
}

/** O nó tem `system_key`, e o nome atual difere do original (comparação exata depois de `trim`). */
export function foiRenomeado(c: { system_key: string | null; name: string }): boolean {
  const dados = dadosDoNoDeSistema(c.system_key);
  return dados !== null && c.name.trim() !== dados.nome_original;
}

type CentroDaLista = {
  id: string;
  name: string;
  code_label: string | null;
  parent_id: string | null;
  type: "despesa" | "receita";
  system_key: string | null;
  active: boolean;
  entries_count: number;
};

/**
 * Onde um centro novo pode ficar: a raiz do tipo (parent_id nulo) e todo centro do tipo que está
 * ativo, não é de sistema e não tem lançamentos. Cada item traz o caminho "Despesas > Grupo > Sub"
 * (com `rotuloDoCentro` de `centros.ts`). A raiz vem primeiro; o resto na ordem recebida.
 * O servidor continua sendo a palavra final (padrão de despesa fixa ou regra só ele conhece).
 */
export function lugaresParaCentroNovo(centros: CentroDaLista[], tipo: "despesa" | "receita"): { id: string; caminho: string }[] {
  const porId = new Map(centros.map((c) => [c.id, c]));
  const caminhoDe = (c: CentroDaLista): string => {
    const partes: string[] = [];
    const vistos = new Set<string>();
    let atual: CentroDaLista | undefined = c;
    while (atual && !vistos.has(atual.id)) {
      vistos.add(atual.id);
      partes.unshift(rotuloDoCentro(atual));
      atual = atual.parent_id ? porId.get(atual.parent_id) : undefined;
    }
    return partes.join(" > ");
  };
  const doTipo = centros.filter((c) => c.type === tipo);
  const raizes = doTipo.filter((c) => c.parent_id === null && c.active && c.system_key === null);
  const demais = doTipo.filter((c) => c.parent_id !== null && c.active && c.system_key === null && c.entries_count === 0);
  return [...raizes, ...demais].map((c) => ({ id: c.id, caminho: caminhoDe(c) }));
}

/** Por que NÃO há "Novo subcentro" neste nó de sistema, ou null. Só para nó com `system_key`. */
export function motivoSemSubcentroDoSistema(c: { system_key: string | null; name: string }): string | null {
  const dados = dadosDoNoDeSistema(c.system_key);
  if (!dados) return null;
  return "Este centro é do sistema e não recebe subcentros. Para criar um centro novo, use Novo centro, no topo da tela. Para agrupar, crie o grupo e mova este centro para dentro dele.";
}
