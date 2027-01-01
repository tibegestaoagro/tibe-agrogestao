/**
 * M214: Módulo 39 (Empório), ajustes do financeiro, Onda 5b, Task 3: a busca do Manual acha a parte do "Recebido com
 * taxa" (o cartão recebido com a taxa da antecipação, pela venda), que mora em Financeiro › A receber.
 * Roda: `npm run test:m214` (sem banco)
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

console.log("📖 M214: Módulo 39 (Empório), Onda 5b: a busca do Manual\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

for (const termo of ["taxa da antecipação", "taxa da antecipacao", "recebido com taxa", "Recebido com taxa", "cartão recebido", "cartao recebido"]) {
  const s = slugs(termo);
  check(`"${termo}" traz dinheiro`, s.includes("dinheiro"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

check(`"antecipação" sozinha traz dinheiro`, slugs("antecipação").includes("dinheiro"), slugs("antecipação").join(","));
check("xyzw não traz nenhuma", slugs("xyzw").length === 0);
check("as palavras da Onda 5a continuam: maquininha acha vender", slugs("maquininha").includes("vender"));
check("as palavras da Onda 3 continuam: arquivar acha a-pagar", slugs("arquivar").includes("a-pagar"));

console.log(falhas === 0 ? "\n✅ M214 verde" : `\n❌ M214: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
