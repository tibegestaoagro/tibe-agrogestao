/**
 * M290: Módulo 39 (Empório), dívidas, onda 1: os consertos de tela que a loja vê (C02 a C40), escrita da spec
 * `docs/superpowers/specs/2026-12-30-emporio-dividas-onda-1-design.md`.
 * Roda: `npm run test:m290` (sem banco, leitura de fonte). Cada seção leva o nome da tarefa dona.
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

/** Um `check` por literal: `tem` é `includes`, `naoTem` é `!includes`. O nome começa pelo código do conserto. */
function noFonte(codigo: string, caminho: string, tem: string[], naoTem: string[] = []) {
  const texto = fonte(caminho);
  const arquivo = caminho.split("/").slice(-2).join("/");
  for (const t of tem) check(`${codigo}: ${arquivo} tem ${t}`, texto.includes(t));
  for (const t of naoTem) check(`${codigo}: ${arquivo} não tem ${t}`, !texto.includes(t));
}

const EMP = "app/(dashboard)/emporio";
const COMP = `${EMP}/_components`;

console.log("M290: Módulo 39 (Empório), dívidas, onda 1: os consertos de tela (Q661 a Q668)");

secao("T2: o PIN sem gestor", () => {
  noFonte("C02", `${COMP}/autorizacao-gestor.tsx`, ["!gestores?.length"]);
});

secao("T3: compras e notas", () => {
  for (const arquivo of [
    `${EMP}/compras/notas/page.tsx`,
    `${EMP}/compras/notas/[id]/page.tsx`,
    `${EMP}/compras/notas/_components/importar-nota-form.tsx`,
  ]) {
    noFonte("C04", arquivo, ["ring-1 ring-inset ring-atencao-tinta"]);
  }
  const lote = `${EMP}/compras/notas/_components/importar-nota-form.tsx`;
  noFonte("C06", lote, ["Aceite parado. Falta 1 arquivo para aceitar.", "arquivos para aceitar."]);
  noFonte("C07", lote, ["Sua sessão expirou. Entre de novo e envie o arquivo."]);
});

secao("T4: produtos, Vender e paginação", () => {
  noFonte("C09", `${EMP}/produtos/etiquetas/_components/etiquetas-escolha.tsx`, [
    "Nenhum produto para etiquetar",
    "Não há produto à venda nas lojas que você acessa.",
  ]);
  noFonte("C10", `${COMP}/venda-campos-itens.tsx`, ["com esse código é de outra loja.", "com esse código são de outras lojas."]);
  noFonte("C11", `${COMP}/lojas-do-produto-form.tsx`, ["produto já estava assim.", "produtos já estavam assim."]);
  noFonte("C45", `${COMP}/paginacao-da-url.tsx`, ['closest("form")']);
});

secao("T5: cadastros, orçamentos e vendas", () => {
  noFonte("C13", `${EMP}/orcamentos/page.tsx`, ["<OrcamentosFiltro key={q}"]);
  for (const tela of ["clientes", "fornecedores", "franqueados", "vendedores"]) {
    noFonte("C14", `${EMP}/${tela}/_components/${tela}-filtro.tsx`, ["accent-primaria-tinta"], ["focus:ring-primaria"]);
  }
  noFonte("C15", `${EMP}/vendas/page.tsx`, ["Registrada por"]);
  noFonte("C16", `${EMP}/fornecedores/_components/a-pagar-do-fornecedor.tsx`, ["Este total soma todas as lojas."]);
});

secao("T6: o cabeçalho do papel A4", () => {
  // A célula da tabela já quebra texto hoje: o conserto é a segunda ocorrência, a do bloco da loja.
  for (const arquivo of ["components/emporio/impresso/romaneio-a4.tsx", "components/emporio/impresso/papel-a4.tsx"]) {
    const vezes = fonte(arquivo).split("overflow-wrap: anywhere").length - 1;
    check(`C18: ${arquivo.split("/").pop()} tem overflow-wrap: anywhere além do da célula da tabela`, vezes >= 2, vezes);
  }
});

secao("T8: dinheiro, telas de pagar e receber", () => {
  noFonte("C21", `${EMP}/financeiro/pagar/page.tsx`, ['fora do "A vencer" deste período.']);
  noFonte("C22", `${COMP}/receber-cartao-form.tsx`, ["max={hojeEmBrasilia()}"]);
  for (const arquivo of ["receber-fiado-form", "receber-titulos-form"]) {
    noFonte("C26", `${COMP}/${arquivo}.tsx`, ["Não foi possível carregar as contas. Feche este painel e abra de novo."]);
  }
});

secao("T9: formas, extrato, transferir e cheque", () => {
  noFonte("C24", `${EMP}/configuracoes/_components/forma-pagamento-form.tsx`, [
    "x, a taxa vai de 0% a 100%.",
    "x, a taxa fixa não pode ser negativa.",
  ]);
  noFonte("C25", `${COMP}/extrato-da-url.tsx`, ["de: q.de", "ate: q.ate"]);
  noFonte(
    "C30",
    `${EMP}/caixa/page.tsx`,
    ["e os destinos do formulário de transferir."],
    ["Só a lista de destinos do formulário de transferir mostra todas as contas."],
  );
  noFonte("C31", "lib/emporio/cheque.ts", ["export const CPF_DO_EMITENTE_INVALIDO"]);
  noFonte("C31", `${COMP}/cheque-campos.tsx`, ["CPF_DO_EMITENTE_INVALIDO"]);
  noFonte("C31", `${COMP}/venda-campos-pagamento.tsx`, ["CPF_DO_EMITENTE_INVALIDO"]);
});

secao("T10: Fechamentos", () => {
  noFonte("C40", `${EMP}/financeiro/fechamentos/page.tsx`, [], ["hidden sm:table-cell"]);
  noFonte(
    "C40",
    `${EMP}/financeiro/fechamentos/_components/fechar-mes-form.tsx`,
    ["movimentos sem conciliar"],
    ["movimento(s)", "cheque(s)", "parcela(s)"],
  );
  noFonte(
    "C40",
    `${EMP}/financeiro/fechamentos/_components/fechar-resultado-form.tsx`,
    ["despesas fixas do mês ainda não pagas"],
    ["despesa(s)", "item(ns)", "perda(s)"],
  );
});

console.log("\nPlacar:");
for (const linha of placar) console.log(`  ${linha}`);
console.log(falhas === 0 ? "\nM290 (Módulo 39, dívidas, onda 1): tudo passou" : `\nM290 (Módulo 39, dívidas, onda 1): ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
