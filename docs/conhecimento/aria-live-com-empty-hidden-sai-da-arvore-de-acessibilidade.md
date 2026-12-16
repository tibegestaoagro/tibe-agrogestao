---
tipo: armadilha
data: 2026-12-16
tags: [ui, acessibilidade, tailwind]
origem: 08d435e5
---

# aria-live com empty:hidden sai da árvore de acessibilidade

## O que aconteceu

Em 16/12/2026 a revisão pediu que a região `aria-live="polite"` do andamento
do lote ("Importando 7 de 25") ficasse sempre montada, para o leitor de tela
anunciar a mudança. A correção do implementador montou a região e, para não
deixar um parágrafo vazio no painel, pôs `empty:hidden`. O `tsc`, o `lint`, o
`check` e o roteiro passaram, porque o texto aparece normalmente quando chega.

`hidden` é `display: none`: enquanto vazia, a região não existe na árvore de
acessibilidade, e o texto que chega depois pode não ser anunciado. Era o mesmo
defeito de antes, com outra cara. Trocado por `empty:sr-only`.

## Por que importa

Nenhuma conferência automática deste projeto vê isso: o texto está na tela, o
`innerText` confere, a região tem o atributo certo. Quem perde é só quem usa
leitor de tela, e ninguém aqui testa com um.

## Como aplicar

- Região viva vazia se esconde com `sr-only` (ou `empty:sr-only`), nunca com
  `hidden`, `display: none` ou renderização condicional.
- Monte a região antes do texto chegar; o anúncio é da MUDANÇA dentro dela.
- O fim de um processo longo também é mudança: anuncie o resultado na mesma
  região, não só no resumo que aparece fora dela.

## Relacionado

- [[o-lote-feito-na-tela-herda-o-limite-de-tentativas-da-rota]]
