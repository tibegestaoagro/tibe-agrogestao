/**
 * M251: Módulo 39 (Empório), máquinas usadas: a busca do Manual acha a parte "maquinas-usadas" pelas
 * palavras que a loja usa, e as palavras antigas das outras partes continuam valendo.
 * Roda: `npm run test:m251` (sem banco)
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PARTES_DO_EMPORIO, partesQueBatem } from "../src/app/(dashboard)/manual/_conteudo/indice";
import { FIGURAS } from "../src/app/(dashboard)/manual/_conteudo/figuras";
import { CONTEUDOS } from "../src/app/(dashboard)/manual/_conteudo/conteudos";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📖 M251: Módulo 39 (Empório): a busca do Manual acha as máquinas usadas\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

for (const termo of ["máquina usada", "Maquina Usada", "trator", "reforma", "oficina", "MAQ", "troca de máquina", "margem da máquina"]) {
  const s = slugs(termo);
  check(`"${termo}" traz maquinas-usadas`, s.includes("maquinas-usadas"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

const indice = PARTES_DO_EMPORIO.map((p) => p.slug);
check("a parte vem logo depois de estoque", indice.indexOf("maquinas-usadas") === indice.indexOf("estoque") + 1, indice.join(","));

const Conteudo = CONTEUDOS["maquinas-usadas"];
check("a parte tem conteúdo ligado", typeof Conteudo === "function");
const html = typeof Conteudo === "function" ? renderToStaticMarkup(createElement(Conteudo)) : "";
for (const id of ["cadastrar", "reforma", "anexos", "vender", "depois-da-venda", "troca", "duvidas"]) {
  check(`a âncora #${id} existe`, html.includes(`id="${id}"`));
}
check("o passo a passo da troca leva ao Encontro de contas", html.includes("/manual/emporio/dinheiro#encontro-de-contas"));

for (const slug of ["produtos", "estoque", "compras", "notas-recebidas", "vender", "devolver", "dinheiro", "estoque-a-custo"]) {
  const Vizinha = CONTEUDOS[slug];
  const texto = typeof Vizinha === "function" ? renderToStaticMarkup(createElement(Vizinha)) : "";
  check(`a parte ${slug} leva às máquinas usadas`, texto.includes("/manual/emporio/maquinas-usadas"));
}

const figuras = ["maquinas-lista", "maquina-ficha", "maquina-cadastrar"].map((id) => FIGURAS.find((f) => f.id === id));
check("as três figuras novas existem", figuras.every(Boolean));
check("as figuras têm marcas numeradas em sequência", figuras.every((f) => f && f.marcas.every((m, n) => m.numero === n + 1)));

check("a palavra antiga sangria continua achando caixa", slugs("sangria").includes("caixa"));
check("a palavra antiga bipar continua achando notas-recebidas", slugs("bipar").includes("notas-recebidas"));
check("xyzw não traz nenhuma", slugs("xyzw").length === 0);

console.log(falhas === 0 ? "\n✅ M251 verde" : `\n❌ M251: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
