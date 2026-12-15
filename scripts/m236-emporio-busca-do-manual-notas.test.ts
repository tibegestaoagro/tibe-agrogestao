/**
 * M236: Módulo 39 (Empório), Onda B3, Task 4: a busca do Manual acha a parte "notas-recebidas"
 * pelas palavras de quem importa e bipa a nota, e as palavras antigas das outras partes continuam valendo.
 * Roda: `npm run test:m236` (sem banco)
 */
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

console.log("📖 M236: Módulo 39 (Empório), Onda B3: a busca do Manual acha as notas recebidas\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

for (const termo of ["bipar", "XML", "chave de acesso", "DANFE", "bonificação", "Bonificacao", "FSist"]) {
  const s = slugs(termo);
  check(`"${termo}" traz notas-recebidas`, s.includes("notas-recebidas"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

const indice = PARTES_DO_EMPORIO.map((p) => p.slug);
check("a parte vem logo depois de compras", indice.indexOf("notas-recebidas") === indice.indexOf("compras") + 1, indice.join(","));
check("a parte tem conteúdo ligado", typeof CONTEUDOS["notas-recebidas"] === "function");

const figuras = ["notas-recebidas", "nota-lancar", "compra-bipar"].map((id) => FIGURAS.find((f) => f.id === id));
check("as três figuras novas existem", figuras.every(Boolean));
check("as figuras têm marcas numeradas em sequência", figuras.every((f) => f && f.marcas.every((m, n) => m.numero === n + 1)));

check("a palavra antiga sangria continua achando caixa", slugs("sangria").includes("caixa"));
check("a palavra antiga recebido com taxa continua achando dinheiro", slugs("recebido com taxa").includes("dinheiro"));
check("xyzw não traz nenhuma", slugs("xyzw").length === 0);

console.log(falhas === 0 ? "\n✅ M236 verde" : `\n❌ M236: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
