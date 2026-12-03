import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { podeFechamento, PERMISSOES_FECHAMENTO, type PapelEmporio } from "../src/lib/emporio/papel";

exigirBancoLocal();

/**
 * M173: Módulo 39 (Empório), Documento Mestre, Entrega 6a: fechamento financeiro do mês (C104 a C113).
 * Roda: `npm run test:m173`
 *
 * Seção 1 (Task 1, sem banco): a tabela de `podeFechamento`. As seções com banco entram na Task 2.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M173: Módulo 39 (Empório), Entrega 6a: fechamento do mês\n");

console.log("Seção 1: podeFechamento (C105), sem banco");
for (const qual of PERMISSOES_FECHAMENTO) {
  check(`dono sempre pode ${qual}`, podeFechamento("dono", [], qual) && podeFechamento("dono", [qual], qual));
  check(`financeiro sem negadas pode ${qual}`, podeFechamento("financeiro", [], qual));
  check(`financeiro com ${qual} negada não pode`, !podeFechamento("financeiro", [qual], qual));
  const outras = PERMISSOES_FECHAMENTO.filter((q) => q !== qual);
  check(`financeiro com as outras negadas ainda pode ${qual}`, podeFechamento("financeiro", outras, qual));
  for (const papel of ["gerente_geral", "gestor", "vendedor", "caixa"] as PapelEmporio[]) {
    check(`${papel} nunca pode ${qual}`, !podeFechamento(papel, [], qual));
  }
}

if (falhas > 0) {
  console.log(`\n❌ ${falhas} falha(s)`);
  process.exit(1);
}
console.log("\n✅ M173 (seção 1) verde");
