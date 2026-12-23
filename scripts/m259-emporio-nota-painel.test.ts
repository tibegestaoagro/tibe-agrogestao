/**
 * Meu Empório, Q542 a Q546: as funções puras do painel de lançar a nota. Sem banco.
 *
 *   npx tsx scripts/m259-emporio-nota-painel.test.ts
 */
import {
  aplicarATodos,
  destinoDaEscolha,
  escolhaDoDestino,
  itemDaRecusa,
  resumoDosItens,
  usaProduto,
  type LinhaDoItem,
} from "../src/app/(dashboard)/emporio/compras/notas/_components/nota-lancamento";

let falhas = 0;
function confere(nome: string, obtido: unknown, esperado: unknown) {
  const passou = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!passou) falhas += 1;
  console.log(`${passou ? "[ok]    " : "[FALHOU]"} ${nome}${passou ? "" : `: ${JSON.stringify(obtido)}`}`);
}

console.log("Suíte das notas recebidas (Meu Empório): painel de lançar");

confere("despesa com classe é Uso e consumo", escolhaDoDestino("despesa", "st"), "uso_consumo");
confere("despesa que pede a classe é Uso e consumo", escolhaDoDestino("despesa", null, true), "uso_consumo");
confere("despesa sem classe é Outra despesa", escolhaDoDestino("despesa", null), "outra_despesa");
confere("sem destino fica vazio", escolhaDoDestino(null, null), "");
confere("matéria-prima passa direto", escolhaDoDestino("materia_prima", null), "materia_prima");

confere("Uso e consumo grava despesa com classe", destinoDaEscolha("uso_consumo", "tributado"), { destination: "despesa", consumption_class: "tributado" });
confere("Outra despesa não leva a classe que sobrou na linha", destinoDaEscolha("outra_despesa", "st"), { destination: "despesa", consumption_class: null });
confere("mercadoria não leva classe", destinoDaEscolha("mercadoria", "st"), { destination: "mercadoria", consumption_class: null });

confere(
  "só matéria-prima, revenda e bonificação pedem produto",
  (["uso_consumo", "materia_prima", "mercadoria", "bonificacao", "outra_despesa", ""] as const).map(usaProduto),
  [false, true, true, true, false, false],
);

const linhas: Record<number, LinhaDoItem> = {
  1: { escolha: "uso_consumo", classe: "st", produto: "", apresentacao: "base" },
  2: { escolha: "mercadoria", classe: "", produto: "p2", apresentacao: "caixa" },
};
confere("aplicar a todos repete destino e classe e guarda o produto de cada um", aplicarATodos(linhas, 1)[2], {
  escolha: "uso_consumo",
  classe: "st",
  produto: "p2",
  apresentacao: "caixa",
});

const reais = (c: number) => `R$ ${(c / 100).toFixed(2)}`;
confere(
  "resumo com os valores, na ordem dos destinos",
  resumoDosItens(
    [
      { escolha: "materia_prima", valorCent: 2000 },
      { escolha: "uso_consumo", valorCent: 500 },
      { escolha: "uso_consumo", valorCent: 700 },
    ],
    reais,
  ),
  "3 itens: 2 de uso e consumo (R$ 12.00), 1 de matéria-prima (R$ 20.00)",
);
confere("resumo sem total calculado", resumoDosItens([{ escolha: "bonificacao" }, { escolha: "" }], reais), "2 itens: 1 de bonificação, 1 sem destino");

confere("recusa pelo caminho usa a posição no corpo", itemDaRecusa("items.1.consumption_class", "Escolha.", [4, 7]), 7);
confere("recusa pela frase usa o número do item", itemDaRecusa("items", "Ligue o item 7 (Cola) a um produto.", [4, 7]), 7);
confere("recusa da lista inteira não aponta item", itemDaRecusa("items", "Todo item da nota precisa de um destino.", [4, 7]), null);
confere("recusa de outro campo não aponta item", itemDaRecusa("cost_center_id", "O item 4 está errado.", [4]), null);

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
