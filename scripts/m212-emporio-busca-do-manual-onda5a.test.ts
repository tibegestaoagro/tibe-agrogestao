/**
 * M212: Módulo 39 (Empório), ajustes do financeiro, Onda 5a, Task 7: a busca do Manual acha a parte das formas de
 * pagamento ("forma de pagamento", "link de pagamento", "taxa do cartão", "parcelado", "Mercado Livre", "maquininha").
 * Roda: `npm run test:m212` (sem banco)
 *
 * O leitor procura pelo que quer fazer, e nenhuma dessas palavras está no título nem no resumo de uma parte:
 * `palavras` cobre isso. As formas moram em Configurações e aparecem no Vender.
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

console.log("📖 M212: Módulo 39 (Empório), Onda 5a: a busca do Manual\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

for (const termo of ["forma de pagamento", "link de pagamento", "Mercado Livre", "mercado livre", "taxa do cartão", "taxa do cartao", "maquininha", "parcelado"]) {
  const s = slugs(termo);
  check(`"${termo}" traz configuracoes`, s.includes("configuracoes"), s.join(","));
  check(`"${termo}" traz vender`, s.includes("vender"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

check("xyzw não traz nenhuma", slugs("xyzw").length === 0);
check("as palavras da Onda 4 continuam: sangria acha caixa", slugs("sangria").includes("caixa"));
check("as palavras da Onda 3 continuam: arquivar acha a-pagar", slugs("arquivar").includes("a-pagar"));

console.log(falhas === 0 ? "\n✅ M212 verde" : `\n❌ M212: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
