/**
 * M202: Módulo 39 (Empório), ajustes do financeiro, Onda 2, Task 8: a busca do Manual acha "contas pagas",
 * "pesquisar fornecedor" e "folha".
 * Roda: `npm run test:m202` (sem banco)
 *
 * O leitor procura pelo que quer fazer, e nenhuma dessas palavras está no título nem no resumo de uma parte:
 * `palavras` cobre isso.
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

console.log("📖 M202: Módulo 39 (Empório), Onda 2: a busca do Manual\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

const pagas = slugs("contas pagas");
check("contas pagas traz a-pagar e fornecedores", pagas.includes("a-pagar") && pagas.includes("fornecedores"), pagas.join(","));
check("contas pagas não traz o Glossário", !pagas.includes("glossario"), pagas.join(","));

const folha = slugs("folha");
check("folha traz a-pagar", folha.includes("a-pagar"), folha.join(","));
check("folha não traz tudo", folha.length < PARTES_DO_EMPORIO.length, folha.join(","));

for (const termo of ["FOLHA", "Contas Pagas", "contás pagas"]) {
  const s = slugs(termo);
  check(`"${termo}" traz a-pagar`, s.includes("a-pagar"), s.join(","));
}

check("pesquisar fornecedor traz fornecedores", slugs("pesquisar fornecedor").includes("fornecedores"));
check("pesquisar fornecedor traz a-pagar", slugs("pesquisar fornecedor").includes("a-pagar"));
check("destinatário traz a-pagar", slugs("destinatario").includes("a-pagar"));
check("xyzw não traz nenhuma", slugs("xyzw").length === 0);
check("o estorno da Onda 1 continua achando a-pagar", slugs("estorno").includes("a-pagar"));

console.log(falhas === 0 ? "\n✅ M202 verde" : `\n❌ M202: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
