import { PAGINAS_DO_EMPORIO, veAPagina } from "@/lib/emporio/paginas";
import type { PapelContexto } from "@/lib/emporio/papel";

export type ItemDoMenu = { href: string; rotulo: string; exact?: boolean; destaque?: boolean };
export type EntradaDoMenu = ({ tipo: "item" } & ItemDoMenu) | { tipo: "grupo"; rotulo: string; itens: ItemDoMenu[] };

/** O menu lateral: quatro folhas no topo (Início, Vender, Gestão de Máquinas, Estatísticas) e cinco grupos, na ordem em que a pessoa trabalha. */
const ESTRUTURA: readonly EntradaDoMenu[] = [
  { tipo: "item", href: "/emporio", rotulo: "Início", exact: true },
  { tipo: "item", href: "/emporio/vender", rotulo: "Vender", destaque: true },
  {
    tipo: "grupo",
    rotulo: "Vendas",
    itens: [
      { href: "/emporio/vendas", rotulo: "Vendas" },
      { href: "/emporio/orcamentos", rotulo: "Orçamentos" },
      { href: "/emporio/clientes", rotulo: "Clientes" },
      { href: "/emporio/fiado", rotulo: "Fiado" },
      { href: "/emporio/franqueados", rotulo: "Franqueados" },
      { href: "/emporio/vendedores", rotulo: "Vendedores" },
    ],
  },
  {
    tipo: "grupo",
    rotulo: "Estoque",
    itens: [
      { href: "/emporio/produtos", rotulo: "Produtos" },
      { href: "/emporio/estoque", rotulo: "Estoque" },
      { href: "/emporio/transferencias", rotulo: "Transferências" },
    ],
  },
  {
    tipo: "grupo",
    rotulo: "Compras",
    itens: [
      { href: "/emporio/compras", rotulo: "Compras" },
      { href: "/emporio/compras/notas", rotulo: "Notas recebidas" },
      { href: "/emporio/fornecedores", rotulo: "Fornecedores" },
    ],
  },
  { tipo: "item", href: "/emporio/maquinas-usadas", rotulo: "Gestão de Máquinas" },
  {
    tipo: "grupo",
    rotulo: "Financeiro",
    itens: [
      { href: "/emporio/financeiro", rotulo: "Hoje" },
      { href: "/emporio/caixa", rotulo: "Caixa" },
      { href: "/emporio/financeiro/receber", rotulo: "A receber" },
      { href: "/emporio/financeiro/pagar", rotulo: "A pagar" },
      { href: "/emporio/financeiro/encontro-de-contas", rotulo: "Encontro de contas" },
      { href: "/emporio/financeiro/aprovacoes", rotulo: "Aprovações" },
      { href: "/emporio/financeiro/fechamentos", rotulo: "Fechamentos" },
      { href: "/emporio/centros-de-custo", rotulo: "Centros de custo" },
    ],
  },
  { tipo: "item", href: "/emporio/estatisticas", rotulo: "Estatísticas" },
  {
    tipo: "grupo",
    rotulo: "Ajustes",
    itens: [
      { href: "/emporio/estabelecimentos", rotulo: "Lojas" },
      { href: "/emporio/equipe", rotulo: "Equipe" },
      { href: "/emporio/historico", rotulo: "Histórico" },
      { href: "/emporio/configuracoes", rotulo: "Configurações" },
    ],
  },
];

/** Subtela com entrada própria em PAGINAS_DO_EMPORIO decide por ela; sem entrada, a página-mãe do financeiro decide. */
function abre(c: PapelContexto, href: string): boolean {
  const propria = PAGINAS_DO_EMPORIO.some((p) => p.href === href);
  return veAPagina(c, !propria && href.startsWith("/emporio/financeiro/") ? "/emporio/financeiro" : href);
}

/** Papel exatamente `caixa` que abre Vender: o Início dele é o balcão. A página e o menu leem esta mesma regra. */
export function caixaEntraEmVender(c: PapelContexto): boolean {
  return c.papel === "caixa" && veAPagina(c, "/emporio/vender");
}

/**
 * O menu do Empório para o papel: só o que ele abre, sem grupo vazio, com o
 * grupo de um item só virando item. Sobrando até 5 itens além de Início e
 * Vender, o menu sai plano (é o menu do Caixa, sem Início).
 */
export function menuDoEmporio(c: PapelContexto): EntradaDoMenu[] {
  const entradas: EntradaDoMenu[] = [];
  for (const e of ESTRUTURA) {
    if (e.tipo === "item") {
      // O Caixa não passa pelo Início: /emporio manda ele a Vender, então o menu não oferece o desvio.
      if (e.href === "/emporio" && caixaEntraEmVender(c)) continue;
      if (abre(c, e.href)) entradas.push(e);
      continue;
    }
    const itens = e.itens.filter((i) => abre(c, i.href));
    if (itens.length === 0) continue;
    if (itens.length === 1) entradas.push({ tipo: "item", ...itens[0] });
    else entradas.push({ tipo: "grupo", rotulo: e.rotulo, itens });
  }

  const folhas = entradas.flatMap((e) => (e.tipo === "item" ? [e] : e.itens.map((i) => ({ tipo: "item" as const, ...i }))));
  const semTopo = folhas.filter((f) => f.href !== "/emporio" && f.href !== "/emporio/vender");
  return semTopo.length <= 5 ? folhas : entradas;
}
