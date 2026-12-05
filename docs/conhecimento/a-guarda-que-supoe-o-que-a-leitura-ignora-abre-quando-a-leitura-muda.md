---
tipo: licao
data: 2026-12-04
tags: [emporio, fechamento, dre, juiz, auditoria]
origem: 213bf31d, 77bd889b, de2a50af
---

# A guarda que supõe o que a leitura ignora abre quando a leitura muda, e só o juiz da frente inteira vê

## O que aconteceu

A Entrega 6b (fechamento econômico) protegeu o mês fechado só nas escritas de
despesa: a premissa era "receita não mexe no resultado". A Entrega 7a (DRE)
passou a ler a receita pelo vencimento. Cada entrega teve juiz próprio com
8/10, e nenhum viu o furo: cada um julgou o seu range. O juiz final (Opus,
04/12/2026), sobre os 304 commits da frente, achou três importantes, todos de
interação entre entregas: receita e estorno com juros passavam pelo resultado
fechado, e receita "a classificar" entrava calada em "Outras receitas".

Na correção, a primeira auditoria procurou as actions que CRIAM receita e
deixou de fora o acordo de fiado, que cancela e reabre receita existente. A
revisão achou; a auditoria refeita usou o critério "cria, cancela, reabre ou
muda".

## Por que importa

Uma guarda escrita com a sua própria lista do que "conta" diverge da leitura no
primeiro dia em que a leitura cresce, sem teste nenhum falhar: o teste da
guarda prova a lista antiga. Em produção, um mês fechado mudaria de número
depois de fechado (havia 0 fechamentos, então sem dano dessa vez).

## Como aplicar

- A guarda e a leitura usam o MESMO predicado, num arquivo só (hoje
  `src/lib/emporio/entra-na-dre.ts`). Quem muda o que a DRE lê muda o que a
  guarda protege.
- Ao auditar quem escreve num dado protegido, procure quem o TOCA (cria,
  cancela, reabre, muda campo lido), não só quem o cria.
- Numa frente de várias entregas, o juiz final sobre o range inteiro não é
  formalidade: é o único que vê a premissa de uma entrega quebrada pela
  seguinte.

## Relacionado

- [[a-divida-descreve-o-sintoma-e-a-auditoria-acha-o-irmao]]
- [[teste-que-passa-antes-e-depois-da-correcao-nao-prova-nada]]
- [[lista-de-tipos-escrita-a-mao-inverte-o-sinal]]
