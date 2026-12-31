/**
 * M292: Módulo 39 (Empório), decisões de 31/12, plano A: textos e telas (itens A4, A5, A6, A8 e A9; Q672 e Q673),
 * escrita da spec `docs/superpowers/specs/2026-12-31-emporio-decisoes-31-12-design.md`.
 * Roda: `npm run test:m292` (sem banco, leitura de fonte).
 */

import { readFileSync } from "node:fs";

let falhas = 0;
let falhasNaSecao = 0;
let feitasNaSecao = 0;
const placar: string[] = [];
function check(nome: string, cond: boolean, detalhe?: unknown) {
  feitasNaSecao += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    falhasNaSecao += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 600)}`}`);
  }
}

function secao(nome: string, fn: () => void) {
  console.log(`\n${nome}`);
  falhasNaSecao = 0;
  feitasNaSecao = 0;
  try {
    fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? e.message : String(e));
  }
  placar.push(`${nome}: ${feitasNaSecao - falhasNaSecao}/${feitasNaSecao}`);
}

const fonte = (caminho: string) => readFileSync(new URL(`../src/${caminho}`, import.meta.url), "utf8");

/** O texto do Manual como a pessoa o lê: sem o negrito e com as quebras de linha viradas em espaço. */
const lido = (texto: string) => texto.replace(/<\/?(strong|em)>/g, "").replace(/\s+/g, " ");

/** Um `check` por literal: `tem` é `includes`, `naoTem` é `!includes`. O nome começa pelo código do conserto. */
function noFonte(codigo: string, caminho: string, tem: string[], naoTem: string[] = []) {
  const manual = caminho.includes("/manual/");
  const texto = manual ? lido(fonte(caminho)) : fonte(caminho);
  const arquivo = caminho.split("/").slice(-2).join("/");
  for (const t of tem) check(`${codigo}: ${arquivo} tem ${t}`, texto.includes(t));
  for (const t of naoTem) check(`${codigo}: ${arquivo} não tem ${t}`, !texto.includes(t));
}

const EMP = "app/(dashboard)/emporio";
const COMP = `${EMP}/_components`;
const MAN = "app/(dashboard)/manual/_conteudo";

console.log("M292: Módulo 39 (Empório), decisões de 31/12, plano A: textos e telas (A4, A5, A6, A8, A9)");

secao("1. A4: a prévia do custo médio para o Gerente geral", () => {
  noFonte("A4", `${EMP}/configuracoes/page.tsx`, ['pode(papel, "dinheiro") ? lerEscopoDoCustoAction'], ["veResultados ? lerEscopoDoCustoAction"]);
  // Ler o custo não basta: a seção própria de quem passa em `dinheiro` e não em `acordo` tem de ser desenhada.
  noFonte("A4", `${EMP}/configuracoes/page.tsx`, ['{!veResultados && pode(papel, "dinheiro") && (', "<CustoMedioSecao"]);
  noFonte("A4", `${MAN}/partes-tarefa-3.tsx`, ["O Dono, o Gerente geral e o Financeiro veem a prévia"], ["O Dono e o Financeiro veem a prévia"]);
});

secao("2. A5: duas frases do Manual", () => {
  noFonte("A5", `${MAN}/partes-tarefa-2.tsx`, ["aba Fiado, depois de clicar em"]);
  noFonte("A5", `${MAN}/partes-tarefa-4.tsx`, ["O Gestor da loja não abre o A receber: ele prevê pela ficha do cliente ou pelo A pagar."]);
});

secao("3. A6: a frase do painel Compra sem nota", () => {
  noFonte(
    "A6",
    `${COMP}/compra-form.tsx`,
    [
      "Tem nota com chave de 44 números? Feche este painel e use Bipar nota ou Lançar nota impressa. Talão sem chave se lança aqui. Nota de serviço entra em Notas recebidas, por Importar XML ou Bipar nota.",
      "Tem nota com chave de 44 números? Feche este painel e use Bipar nota; se ela ainda não chegou ao Tibé, peça ao escritório para lançá-la. Talão sem chave se lança aqui.",
    ],
    ["Tem a nota fiscal? Feche este painel"],
  );
});

secao("4. Q672: o Manual diz quem vê a comissão", () => {
  noFonte("Q672", `${MAN}/partes-tarefa-3.tsx`, [
    "O percentual, o saldo e o extrato de comissão aparecem só para o Dono, o Gerente geral, o Gestor da loja e o Financeiro.",
  ]);
});

secao("5. A7: a linha do estorno diz o desconto e os encargos", () => {
  noFonte("A7", `${EMP}/clientes/_components/recebimentos-do-cliente.tsx`, ["de desconto", "de juros e multa", "discount_amount", "charges_amount"]);
});

secao("6. A8: o cursor volta à busca de Orçamentos", () => {
  noFonte("A8", `${EMP}/orcamentos/page.tsx`, [], ["key={q}"]);
  noFonte("A8", `${EMP}/orcamentos/_components/orcamentos-filtro.tsx`, ["setAnterior(q)", ".focus()"]);
});

secao("7. A9: o CPF do cheque só no campo", () => {
  noFonte("A9", `${COMP}/cheque-campos.tsx`, ["forcarAvisoDoDocumento"]);
  for (const arquivo of ["receber-fiado-form", "receber-titulos-form"]) {
    noFonte("A9", `${COMP}/${arquivo}.tsx`, ["forcarAvisoDoDocumento"]);
  }
  noFonte("A9", `${COMP}/venda-estado.ts`, ["chequeComDocumentoInvalido"]);
});

secao("8. Q673: o balcão lê fees_visible", () => {
  noFonte("Q673", `${COMP}/venda-estado.ts`, ["fees_visible"]);
});

console.log("\nPlacar:");
for (const linha of placar) console.log(`  ${linha}`);
console.log(falhas === 0 ? "\nM292 (Módulo 39, decisões de 31/12): tudo passou" : `\nM292 (Módulo 39, decisões de 31/12): ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
