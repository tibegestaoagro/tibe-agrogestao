/**
 * M205: Módulo 39 (Empório), ajustes do financeiro, Onda 3, Task 6: a busca do Manual acha "arquivar", "excluir",
 * "apagar" e "lançamento errado" no A pagar e no Dinheiro (A receber), e "agendado" e "saldo futuro" no Caixa.
 * Roda: `npm run test:m205` (sem banco)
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

console.log("📖 M205: Módulo 39 (Empório), Onda 3: a busca do Manual\n");

const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);

for (const termo of ["arquivar", "excluir", "apagar", "lançamento errado", "lancamento errado", "EXCLUIR"]) {
  const s = slugs(termo);
  check(`"${termo}" traz a-pagar`, s.includes("a-pagar"), s.join(","));
  check(`"${termo}" traz dinheiro (A receber)`, s.includes("dinheiro"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

for (const termo of ["agendado", "saldo futuro", "Com Agendados"]) {
  const s = slugs(termo);
  check(`"${termo}" traz caixa`, s.includes("caixa"), s.join(","));
  check(`"${termo}" não traz o Glossário`, !s.includes("glossario"), s.join(","));
}

check("arquivar não traz o Caixa", !slugs("arquivar").includes("caixa"));
check("xyzw não traz nenhuma", slugs("xyzw").length === 0);
check("as palavras da Onda 2 continuam: contas pagas acha a-pagar", slugs("contas pagas").includes("a-pagar"));
check("as palavras da Onda 2 continuam: extrato acha caixa", slugs("extrato").includes("caixa"));

console.log(falhas === 0 ? "\n✅ M205 verde" : `\n❌ M205: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
