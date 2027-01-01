/**
 * Meu Empório, Q542 a Q546: as funções puras do painel de lançar a nota. Sem banco.
 *
 *   npx tsx scripts/m259-emporio-nota-painel.test.ts
 */
import {
  ESCOLHAS,
  aplicarATodos,
  destinoDaEscolha,
  destinoFixoDoDocumento,
  escolhaDoDestino,
  escolhasDoItem,
  itemDaRecusa,
  resumoDosItens,
  trocaLadoDoProduto,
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

// Q714: material e produto que entra na compra não se cruzam; quem cruza perde o produto escolhido.
const DE_FORA = ["", ...ESCOLHAS.filter((e) => e !== "uso_consumo")] as const;
confere(
  "entrar em Uso e consumo limpa o produto, de qualquer outro destino",
  DE_FORA.filter((de) => !trocaLadoDoProduto(de, "uso_consumo")),
  [],
);
confere(
  "sair de Uso e consumo limpa o material, para qualquer outro destino",
  DE_FORA.filter((para) => !trocaLadoDoProduto("uso_consumo", para)),
  [],
);
confere("Uso e consumo para Uso e consumo não limpa o material", trocaLadoDoProduto("uso_consumo", "uso_consumo"), false);
confere(
  "do lado de fora, trocar de destino não limpa o produto",
  DE_FORA.flatMap((de) => DE_FORA.filter((para) => trocaLadoDoProduto(de, para)).map((para) => `${de} > ${para}`)),
  [],
);

// Q601 e Q603: o destino Prestação de serviço e a Bonificação só com motivo.
confere("a ordem dos destinos", ESCOLHAS, ["uso_consumo", "materia_prima", "mercadoria", "servico", "outra_despesa", "bonificacao"]);
confere("com motivo, a lista inteira", escolhasDoItem(true), ESCOLHAS);
confere("sem motivo, sem Bonificação", escolhasDoItem(false), ["uso_consumo", "materia_prima", "mercadoria", "servico", "outra_despesa"]);
confere("despesa com classe servico é Prestação de serviço", escolhaDoDestino("despesa", "servico"), "servico");
confere("Prestação de serviço grava despesa com a classe", destinoDaEscolha("servico", ""), { destination: "despesa", consumption_class: "servico" });
confere("Uso e consumo não herda a classe de serviço", destinoDaEscolha("uso_consumo", "servico"), { destination: "despesa", consumption_class: null });
confere("serviço não pede produto", usaProduto("servico"), false);

const tres: Record<number, LinhaDoItem> = {
  1: { escolha: "bonificacao", classe: "", produto: "p1", apresentacao: "base" },
  2: { escolha: "uso_consumo", classe: "st", produto: "", apresentacao: "base" },
  3: { escolha: "mercadoria", classe: "", produto: "p3", apresentacao: "base" },
};
const espalhada = aplicarATodos(tres, 1, new Set(), new Set([1, 3]));
confere("bonificação só vai para quem tem motivo", [espalhada[1].escolha, espalhada[2].escolha, espalhada[3].escolha], ["bonificacao", "uso_consumo", "bonificacao"]);
confere("quem não tem motivo fica como estava", espalhada[2], tres[2]);

const reais = (c: number) => `R$ ${(c / 100).toFixed(2)}`;
confere("resumo do serviço", resumoDosItens([{ escolha: "servico" }], reais), "1 item: 1 de prestação de serviço");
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

// Q582 e Q584: no CT-e e na NFS-e o destino é um texto, não uma escolha.
confere("no CT-e o destino é fixo", destinoFixoDoDocumento("cte"), "Prestação de serviço de transporte");
confere("na NFS-e o destino é fixo", destinoFixoDoDocumento("nfse"), "Prestação de serviço");
confere("na NF-e o destino é escolha", destinoFixoDoDocumento("nfe"), null);
confere(
  "resumo da NFS-e usa o texto fixo",
  resumoDosItens([{ escolha: "outra_despesa" }], reais, "nfse"),
  "1 item: 1 de prestação de serviço",
);
confere(
  "resumo do CT-e usa o texto fixo, com o valor",
  resumoDosItens([{ escolha: "outra_despesa", valorCent: 48000 }], reais, "cte"),
  "1 item: 1 de prestação de serviço de transporte (R$ 480.00)",
);
confere("resumo da NF-e continua igual", resumoDosItens([{ escolha: "outra_despesa" }], reais, "nfe"), "1 item: 1 de outra despesa");

confere("recusa pelo caminho usa a posição no corpo", itemDaRecusa("items.1.consumption_class", "Escolha.", [4, 7]), 7);
confere("recusa pela frase usa o número do item", itemDaRecusa("items", "Ligue o item 7 (Cola) a um produto.", [4, 7]), 7);
confere("recusa da lista inteira não aponta item", itemDaRecusa("items", "Todo item da nota precisa de um destino.", [4, 7]), null);
confere("recusa de outro campo não aponta item", itemDaRecusa("cost_center_id", "O item 4 está errado.", [4]), null);

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
