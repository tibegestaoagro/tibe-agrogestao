/**
 * M208: Módulo 39 (Empório), ajustes do financeiro, Onda 4, Task 5: a busca do Manual acha a sangria para a conta
 * bancária ("depósito", "confirmar sangria", "malote") e a passagem entre gavetas ("passar troco", "outra gaveta",
 * "transferir gaveta") na parte Caixa.
 * Roda: `npm run test:m208` (sem banco)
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

console.log("📖 M208: Módulo 39 (Empório), Onda 4: a busca do Manual\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

for (const termo of ["depósito", "deposito", "confirmar sangria", "sangria", "malote", "DEPÓSITO"]) {
  const s = slugs(termo);
  check(`"${termo}" traz caixa`, s.includes("caixa"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

for (const termo of ["passar troco", "outra gaveta", "transferir gaveta", "Passar para outra gaveta"]) {
  const s = slugs(termo);
  check(`"${termo}" traz caixa`, s.includes("caixa"), s.join(","));
  check(`"${termo}" não traz o Glossário`, !s.includes("glossario"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

check("xyzw não traz nenhuma", slugs("xyzw").length === 0);
check("as palavras da Onda 3 continuam: agendado acha caixa", slugs("agendado").includes("caixa"));
check("as palavras da Onda 3 continuam: arquivar acha a-pagar", slugs("arquivar").includes("a-pagar"));

console.log(falhas === 0 ? "\n✅ M208 verde" : `\n❌ M208: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
