# Empório: aba Pagas no A pagar e aba Recebidas no A receber

Data: 14/12/2026. Origem: mensagem da Agromax no WhatsApp com print da tela
"A pagar": "eu não achei aonde olha CONTAS PAGAS" (fora do git).

## Por que

Hoje a lista das contas pagas só abre clicando no quarto cartão do topo do
"A pagar" ("Pago no período", `?ver=pago`). O cartão não parece clicável, e
quem procura as contas pagas não acha. O "A receber" tem o mesmo desenho
("Recebido no período", `?ver=recebido`).

## Decisões (do usuário, 14/12)

**Q498.** O "A pagar" ganha a aba **Pagas** nas abas do topo, na ordem
Contas, Pagas, Despesas fixas, Vendeu, Pagou. O "A receber" ganha a aba
**Recebidas**, por último. Cada aba abre direto a lista do período que hoje
o cartão abre, com o filtro de período e o de quem pagou ou recebeu.

## O que muda

- `abaDoPagar` aceita `pagas`; `abaDoReceber` aceita `recebidas`
  (`src/lib/emporio/dinheiro-telas.ts`).
- A aba nova mostra o mesmo conteúdo de `?ver=pago` e `?ver=recebido`
  (`PagosLista`, `RecebidosLista`), com o filtro de período e o de quem.
- Os cartões "Pago no período" e "Recebido no período" passam a levar para a
  aba nova. `?ver=pago` e `?ver=recebido` continuam funcionando (links salvos,
  outras telas, roteiros).
- Manual: as passagens que mandam clicar no cartão passam a mandar abrir a aba.

## Fora

- Nada de servidor, rota ou banco: é só tela. Sem migração.
- O conteúdo da lista de pagas e de recebidas não muda.

## Fracasso

- Quem abre o "A pagar" não vê "Pagas" sem rolar a tela.
- Um link antigo com `?ver=pago` ou `?ver=recebido` deixa de abrir a lista.
- A aba nova perde o período ou o filtro de quem pagou ao trocar de período.
