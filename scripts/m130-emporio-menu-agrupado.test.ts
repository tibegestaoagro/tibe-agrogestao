import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { menuDoEmporio, type EntradaDoMenu } from "@/lib/emporio/menu";
import { veAPagina } from "@/lib/emporio/paginas";
import type { PapelContexto, PapelEmporio } from "@/lib/emporio/papel";

exigirBancoLocal();

/**
 * M130: Meu Empório, frente de UX, onda 1: o menu lateral agrupado.
 * Roda: `npm run test:m130`
 *
 * Escrita do briefing da Task 1, sem ler a implementação. Só funções puras:
 * não toca no banco (a trava acima é só a convenção das suítes).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const j = (x: unknown) => JSON.stringify(x);

function ctx(papel: PapelEmporio, lojas: string[] | null): PapelContexto {
  return { papel, lojas: lojas ? new Set(lojas) : null, chaves: new Set(), soDaLoja: papel !== "dono" };
}

const PAPEIS: PapelEmporio[] = ["dono", "gerente_geral", "gestor", "vendedor", "caixa", "financeiro", "fiscal", "administrativo"];
const CONTEXTOS: Record<PapelEmporio, PapelContexto> = {
  dono: ctx("dono", null),
  gerente_geral: ctx("gerente_geral", null),
  gestor: ctx("gestor", ["L"]),
  vendedor: ctx("vendedor", ["L"]),
  caixa: ctx("caixa", ["L"]),
  financeiro: ctx("financeiro", null),
  fiscal: ctx("fiscal", null),
  administrativo: ctx("administrativo", null),
};

type Grupo = Extract<EntradaDoMenu, { tipo: "grupo" }>;
type Item = Extract<EntradaDoMenu, { tipo: "item" }>;

const grupos = (m: EntradaDoMenu[]) => m.filter((e): e is Grupo => e.tipo === "grupo");
const grupo = (m: EntradaDoMenu[], rotulo: string) => grupos(m).find((g) => g.rotulo === rotulo);
const itemSolto = (m: EntradaDoMenu[], rotulo: string) =>
  m.find((e): e is Item => e.tipo === "item" && e.rotulo === rotulo);
const rotulosDe = (g: Grupo | undefined) => (g ? g.itens.map((i) => i.rotulo) : null);
const todosOsItens = (m: EntradaDoMenu[]) => m.flatMap((e) => (e.tipo === "item" ? [e] : e.itens));
const hrefDe = (m: EntradaDoMenu[], rotulo: string) => todosOsItens(m).find((i) => i.rotulo === rotulo)?.href;

console.log("🧭 M130: Empório UX onda 1: menu agrupado\n");

console.log("1. Dono: a ordem e o conteúdo");
const dono = menuDoEmporio(CONTEXTOS.dono);
const ordemEsperada = ["Início", "Vender", "Vendas", "Estoque", "Compras", "Gestão de Máquinas", "Financeiro", "Estatísticas", "Ajustes"];
check("entradas na ordem combinada, com Gestão de Máquinas entre Compras e Financeiro", j(dono.map((e) => e.rotulo)) === j(ordemEsperada), j(dono.map((e) => e.rotulo)));
const inicio = dono[0];
check("Início é item com exact", inicio?.tipo === "item" && inicio.exact === true, j(inicio));
const vender = dono[1];
check("Vender é item com destaque", vender?.tipo === "item" && vender.destaque === true, j(vender));
check(
  "Vendas, Estoque, Compras, Financeiro e Ajustes são grupos, e Gestão de Máquinas e Estatísticas são itens",
  j(dono.slice(2).map((e) => e.tipo)) === j(["grupo", "grupo", "grupo", "item", "grupo", "item", "grupo"]),
  j(dono.slice(2).map((e) => e.tipo)),
);
check(
  "grupo Vendas",
  j(rotulosDe(grupo(dono, "Vendas"))) === j(["Vendas", "Orçamentos", "Clientes", "Fiado", "Franqueados", "Vendedores"]),
  j(rotulosDe(grupo(dono, "Vendas"))),
);
check(
  "grupo Estoque",
  j(rotulosDe(grupo(dono, "Estoque"))) === j(["Produtos", "Estoque", "Transferências"]),
  j(rotulosDe(grupo(dono, "Estoque"))),
);
check(
  "grupo Compras",
  j(rotulosDe(grupo(dono, "Compras"))) === j(["Compras", "Notas recebidas", "Fornecedores"]),
  j(rotulosDe(grupo(dono, "Compras"))),
);
check(
  "Gestão de Máquinas é item solto, para /emporio/maquinas-usadas",
  itemSolto(dono, "Gestão de Máquinas")?.href === "/emporio/maquinas-usadas",
  j(itemSolto(dono, "Gestão de Máquinas")),
);
check(
  "Gestão de Máquinas é item de topo para quem abre a página, e some para quem não abre (Caixa)",
  PAPEIS.every((p) => {
    const m = menuDoEmporio(CONTEXTOS[p]);
    const abre = veAPagina(CONTEXTOS[p], "/emporio/maquinas-usadas");
    return (itemSolto(m, "Gestão de Máquinas") !== undefined) === abre && todosOsItens(m).some((i) => i.href === "/emporio/maquinas-usadas") === abre;
  }) && !veAPagina(CONTEXTOS.caixa, "/emporio/maquinas-usadas"),
  j(PAPEIS.map((p) => [p, hrefDe(menuDoEmporio(CONTEXTOS[p]), "Gestão de Máquinas") ?? null])),
);
check(
  "Notas recebidas só aparece para dono, gerente geral, financeiro, fiscal e administrativo: gestor, vendedor e caixa não a veem",
  PAPEIS.every(
    (p) =>
      (hrefDe(menuDoEmporio(CONTEXTOS[p]), "Notas recebidas") === "/emporio/compras/notas") ===
      (p === "dono" || p === "gerente_geral" || p === "financeiro" || p === "fiscal" || p === "administrativo"),
  ),
  j(PAPEIS.map((p) => [p, hrefDe(menuDoEmporio(CONTEXTOS[p]), "Notas recebidas") ?? null])),
);
check(
  "grupo Financeiro",
  j(rotulosDe(grupo(dono, "Financeiro"))) === j(["Hoje", "Caixa", "A receber", "A pagar", "Encontro de contas", "Aprovações", "Fechamentos", "Centros de custo"]),
  j(rotulosDe(grupo(dono, "Financeiro"))),
);
check(
  "Estatísticas é item solto, sem grupo",
  grupo(dono, "Estatísticas") === undefined && itemSolto(dono, "Estatísticas")?.href === "/emporio/estatisticas",
  j(itemSolto(dono, "Estatísticas")),
);
check(
  "nenhum dos quatro itens antigos sobra",
  ["Relatórios", "Resultado", "Projeção", "Relatórios do dinheiro"].every((r) => !todosOsItens(dono).some((i) => i.rotulo === r)),
  j(todosOsItens(dono).map((i) => i.rotulo)),
);
check(
  "grupo Ajustes",
  j(rotulosDe(grupo(dono, "Ajustes"))) === j(["Lojas", "Equipe", "Histórico", "Configurações"]),
  j(rotulosDe(grupo(dono, "Ajustes"))),
);

console.log("\n2. Dono: os endereços");
const hrefs: Record<string, string> = {
  Hoje: "/emporio/financeiro",
  Caixa: "/emporio/caixa",
  "A receber": "/emporio/financeiro/receber",
  "A pagar": "/emporio/financeiro/pagar",
  Aprovações: "/emporio/financeiro/aprovacoes",
  Estatísticas: "/emporio/estatisticas",
  Lojas: "/emporio/estabelecimentos",
};
for (const [rotulo, href] of Object.entries(hrefs)) {
  check(`${rotulo} aponta para ${href}`, hrefDe(dono, rotulo) === href, String(hrefDe(dono, rotulo)));
}

console.log("\n3. Caixa: menu plano");
const caixa = menuDoEmporio(CONTEXTOS.caixa);
check("nenhum grupo", grupos(caixa).length === 0, j(caixa));
check(
  "exatamente Vender, Vendas, Clientes, Fiado, Caixa (sem Início: ele entra direto em Vender)",
  j(caixa.map((e) => e.rotulo)) === j(["Vender", "Vendas", "Clientes", "Fiado", "Caixa"]),
  j(caixa.map((e) => e.rotulo)),
);

console.log("\n4. Gestor da loja");
const gestor = menuDoEmporio(CONTEXTOS.gestor);
const hrefsGestor = todosOsItens(gestor).map((i) => i.href);
check(
  "do /emporio/financeiro só A pagar",
  j(hrefsGestor.filter((h) => h.startsWith("/emporio/financeiro"))) === j(["/emporio/financeiro/pagar"]),
  j(hrefsGestor.filter((h) => h.startsWith("/emporio/financeiro"))),
);
check("grupo Financeiro com Caixa e A pagar", j(rotulosDe(grupo(gestor, "Financeiro"))) === j(["Caixa", "A pagar", "Centros de custo"]), j(rotulosDe(grupo(gestor, "Financeiro"))));
check(
  "sem Despesas, Hoje nem A receber",
  !hrefsGestor.includes("/emporio/despesas") && !hrefsGestor.includes("/emporio/financeiro") && !hrefsGestor.includes("/emporio/financeiro/receber"),
  j(hrefsGestor),
);
check("gestor tem o item Estatísticas", itemSolto(gestor, "Estatísticas")?.href === "/emporio/estatisticas", j(gestor.map((e) => e.rotulo)));
check(
  "gestor não tem Relatórios, Resultado nem Projeção",
  !todosOsItens(gestor).some((i) => ["Relatórios", "Resultado", "Projeção", "Relatórios do dinheiro"].includes(i.rotulo)),
  j(todosOsItens(gestor).map((i) => i.rotulo)),
);

console.log("\n5. Financeiro");
const fin = menuDoEmporio(CONTEXTOS.financeiro);
const rotulosFin = todosOsItens(fin).map((i) => i.rotulo);
check("não tem Vender", !rotulosFin.includes("Vender"), j(rotulosFin));
check("não tem Equipe", !rotulosFin.includes("Equipe"), j(rotulosFin));
check(
  "Financeiro com os 8 itens (inclui Encontro de contas, só do financeiro e do dono)",
  j(rotulosDe(grupo(fin, "Financeiro"))) === j(["Hoje", "Caixa", "A receber", "A pagar", "Encontro de contas", "Aprovações", "Fechamentos", "Centros de custo"]),
  j(rotulosDe(grupo(fin, "Financeiro"))),
);
check("Financeiro tem o item Estatísticas", itemSolto(fin, "Estatísticas")?.href === "/emporio/estatisticas", j(fin.map((e) => e.rotulo)));

check(
  "Encontro de contas só aparece para dono e financeiro: gerente geral, gestor, vendedor e caixa não o veem",
  PAPEIS.every((p) => (hrefDe(menuDoEmporio(CONTEXTOS[p]), "Encontro de contas") === "/emporio/financeiro/encontro-de-contas") === (p === "dono" || p === "financeiro")),
  j(PAPEIS.map((p) => [p, hrefDe(menuDoEmporio(CONTEXTOS[p]), "Encontro de contas") ?? null])),
);

console.log("\n6. Grupo de um item só vira item solto (vendedor)");
const vend = menuDoEmporio(CONTEXTOS.vendedor);
check("Caixa é item solto", itemSolto(vend, "Caixa") !== undefined, j(vend));
check("Lojas é item solto", itemSolto(vend, "Lojas") !== undefined, j(vend));
check("Caixa não está dentro de grupo", !grupos(vend).some((g) => g.itens.some((i) => i.rotulo === "Caixa")));
check("Lojas não está dentro de grupo", !grupos(vend).some((g) => g.itens.some((i) => i.rotulo === "Lojas")));
check("vendedor sem Estatísticas", itemSolto(vend, "Estatísticas") === undefined && grupo(vend, "Estatísticas") === undefined);
check("caixa sem Estatísticas", itemSolto(caixa, "Estatísticas") === undefined);
check("sem grupo Financeiro nem Ajustes", grupo(vend, "Financeiro") === undefined && grupo(vend, "Ajustes") === undefined);
check("não é plano: tem Vendas e Estoque", grupo(vend, "Vendas") !== undefined && grupo(vend, "Estoque") !== undefined, j(vend.map((e) => e.rotulo)));

check(
  "vendedor: grupo Compras sem Notas recebidas",
  j(rotulosDe(grupo(vend, "Compras"))) === j(["Compras", "Fornecedores"]),
  j(rotulosDe(grupo(vend, "Compras"))),
);

console.log("\n6a. Fiscal: compra, nota e A pagar, sem balcão");
const fiscal = menuDoEmporio(CONTEXTOS.fiscal);
const rotulosFiscal = todosOsItens(fiscal).map((i) => i.rotulo);
check(
  "grupo Compras com os três itens",
  j(rotulosDe(grupo(fiscal, "Compras"))) === j(["Compras", "Notas recebidas", "Fornecedores"]),
  j(rotulosDe(grupo(fiscal, "Compras"))),
);
check("tem A pagar", rotulosFiscal.includes("A pagar"), j(rotulosFiscal));
check(
  "não tem Vender, Clientes, Fiado nem Caixa",
  !rotulosFiscal.some((r) => ["Vender", "Clientes", "Fiado", "Caixa"].includes(r)),
  j(rotulosFiscal),
);

console.log("\n6b. Centros de custo: Dono, Gerente geral, Financeiro e Gestor veem; Vendedor, Caixa, Fiscal e Administrativo não");
for (const p of PAPEIS) {
  const tem = todosOsItens(menuDoEmporio(CONTEXTOS[p])).some((i) => i.href === "/emporio/centros-de-custo");
  const deveTer = p !== "vendedor" && p !== "caixa" && p !== "fiscal" && p !== "administrativo";
  check(`${p}: ${deveTer ? "vê" : "não vê"} Centros de custo`, tem === deveTer);
}

console.log("\n7. Nenhum grupo vazio, em nenhum papel");
for (const p of PAPEIS) {
  const vazios = grupos(menuDoEmporio(CONTEXTOS[p])).filter((g) => g.itens.length === 0).map((g) => g.rotulo);
  check(`${p}: sem grupo vazio`, vazios.length === 0, j(vazios));
}

console.log("\n8. Todo endereço do menu abre para o papel");
for (const p of PAPEIS) {
  const c = CONTEXTOS[p];
  const fechados = todosOsItens(menuDoEmporio(c))
    .map((i) => i.href)
    .filter((h) => !(veAPagina(c, h) || (h.startsWith("/emporio/financeiro") && veAPagina(c, "/emporio/financeiro"))));
  check(`${p}: nenhum item que o papel não abre`, fechados.length === 0, j(fechados));
}

if (falhas > 0) {
  console.log(`\n❌ ${falhas} afirmação(ões) falharam`);
  process.exit(1);
}
console.log("\n✅ M130: tudo verde");
