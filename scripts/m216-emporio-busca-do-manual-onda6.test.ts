/**
 * M216: Módulo 39 (Empório), ajustes do financeiro, Onda 6, Task 4: a busca do Manual acha a parte "caixa"
 * pelas abas do Caixa, e as palavras antigas dela continuam valendo.
 * Roda: `npm run test:m216` (sem banco)
 */
import { PARTES_DO_EMPORIO, partesQueBatem } from "../src/app/(dashboard)/manual/_conteudo/indice";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📖 M216: Módulo 39 (Empório), Onda 6: a busca do Manual\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

for (const termo of ["abas do caixa", "aba contas", "aba gavetas", "Abas do Caixa"]) {
  const s = slugs(termo);
  check(`"${termo}" traz caixa`, s.includes("caixa"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

for (const termo of ["sangria", "extrato"]) {
  const s = slugs(termo);
  check(`a palavra antiga "${termo}" continua achando caixa`, s.includes("caixa"), s.join(","));
}

check("xyzw não traz nenhuma", slugs("xyzw").length === 0);
check("as palavras da Onda 5b continuam: recebido com taxa acha dinheiro", slugs("recebido com taxa").includes("dinheiro"));

console.log(falhas === 0 ? "\n✅ M216 verde" : `\n❌ M216: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
