/**
 * M280: Módulo 39 (Empório), Q618 e Q619: a busca e o teto da escolha com busca. Sem banco.
 * Roda: `npx tsx scripts/m280-escolha-com-busca.test.ts`
 */

import { TETO_DE_OPCOES, filtrarOpcoes, semAcento, type OpcaoDeEscolha } from "../src/components/ui/filtrar-opcoes";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const gerar = (n: number): OpcaoDeEscolha[] => Array.from({ length: n }, (_, i) => ({ id: `id-${i}`, rotulo: `Produto ${i}` }));
const ids = (opcoes: readonly OpcaoDeEscolha[]) => opcoes.map((o) => o.id).join(",");

console.log("🔎 M280: escolha com busca\n");

{
  const r = filtrarOpcoes(gerar(60), "");
  check("teto é 50", TETO_DE_OPCOES === 50);
  check("termo vazio devolve as primeiras 50 de 60", ids(r.visiveis) === ids(gerar(50)));
  check("total conta as 60", r.total === 60, String(r.total));
  check("termo só de espaços vale como vazio", filtrarOpcoes(gerar(60), "   ").total === 60);
}

{
  const oleo = [{ id: "a", rotulo: "ÓLEO MOTOR 15W40" }];
  check("sem acento e sem maiúscula", filtrarOpcoes(oleo, "oleo 15w40").total === 1);
  check("palavras em qualquer ordem", filtrarOpcoes(oleo, "15w40 oleo").total === 1);
  check("toda palavra precisa aparecer", filtrarOpcoes(oleo, "oleo 20w").total === 0);
}

{
  const opcoes = [{ id: "a", rotulo: "Salários", detalhe: "Despesas > Pessoal", busca: "3.1.02" }];
  check("termo que só existe no detalhe acha", filtrarOpcoes(opcoes, "pessoal").total === 1);
  check("termo que só existe em busca acha", filtrarOpcoes(opcoes, "3.1.02").total === 1);
  check("palavras espalhadas entre os três campos", filtrarOpcoes(opcoes, "salarios despesas 3.1").total === 1);
}

{
  const muitas = gerar(5000);
  const inicio = performance.now();
  const r = filtrarOpcoes(muitas, "");
  const ms = performance.now() - inicio;
  check("5.000 opções: 50 visíveis e total 5000", r.visiveis.length === 50 && r.total === 5000);
  check("5.000 opções em menos de 200 ms", ms < 200, `${ms.toFixed(0)} ms`);

  const fixa = filtrarOpcoes(muitas, "", ["id-4999"]);
  check("a fixa fora do teto entra entre as 50", fixa.visiveis.length === 50 && fixa.visiveis.some((o) => o.id === "id-4999"));
  check("entra no lugar da última, na ordem de entrada", ids(fixa.visiveis) === ids([...muitas.slice(0, 49), muitas[4999]]));

  const duas = filtrarOpcoes(muitas, "", ["id-4999", "id-49"]);
  check("uma fixa nunca empurra outra para fora", ids(duas.visiveis) === ids([...muitas.slice(0, 48), muitas[49], muitas[4999]]));

  const fora = filtrarOpcoes(muitas, "produto 12", ["id-4999"]);
  check("fixa que não casa com o termo não entra", !fora.visiveis.some((o) => o.id === "id-4999"));
  check("fixa vazia ou nula não atrapalha", filtrarOpcoes(muitas, "", [""]).visiveis.length === 50);
}

check("semAcento tira o acento e baixa a caixa", semAcento("Ração Çã") === "racao ca", semAcento("Ração Çã"));

console.log(falhas === 0 ? "\n✅ 0 falhas" : `\n❌ ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
