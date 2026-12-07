/**
 * M198: Módulo 39 (Empório), ajustes do financeiro, Onda 1, Task 7: a busca do Manual acha "estorno" (C157).
 * Roda: `npm run test:m198` (sem banco)
 *
 * O leitor procura "estorno" e a palavra não está no título nem no resumo de nenhuma parte: `palavras` cobre isso.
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

console.log("📖 M198: Módulo 39 (Empório), Onda 1: a busca do Manual\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

const estorno = slugs("estorno");
check("estorno traz a-pagar e fiado", estorno.includes("a-pagar") && estorno.includes("fiado"), estorno.join(","));
check("estorno não traz o Glossário nem o Vendedor", !estorno.includes("glossario") && !estorno.includes("vendedor"), estorno.join(","));

for (const termo of ["ESTORNAR", "Estornar", "estornar", "éstorno"]) {
  const s = slugs(termo);
  check(`"${termo}" traz a-pagar e fiado`, s.includes("a-pagar") && s.includes("fiado"), s.join(","));
}

check("subcentro traz centros-de-custo", slugs("subcentro").includes("centros-de-custo"));
check("extrato traz caixa", slugs("extrato").includes("caixa"));
check("estornar transferência traz caixa", slugs("estornar transferencia").includes("caixa"));
check("pagamento errado traz a-pagar", slugs("pagamento errado").includes("a-pagar"));
check("desfazer recebimento traz fiado", slugs("desfazer recebimento").includes("fiado"));
check("termo vazio traz todas", slugs("").length === PARTES_DO_EMPORIO.length);
check("termo só de espaços traz todas", slugs("   ").length === PARTES_DO_EMPORIO.length);
check("xyzw não traz nenhuma", slugs("xyzw").length === 0);
check("o título continua achando (fiado)", slugs("fiado").includes("fiado"));

console.log(falhas === 0 ? "\n✅ M198 verde" : `\n❌ M198: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
