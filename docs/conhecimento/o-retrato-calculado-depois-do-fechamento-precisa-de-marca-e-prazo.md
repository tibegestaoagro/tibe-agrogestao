---
tipo: decisao
data: 2026-12-04
tags: [emporio, fechamento, concorrencia, idempotencia]
origem: 99f3c44f, 2014817e, fd8eaa7a
---

# O retrato calculado depois do fechamento precisa de marca e de prazo, e o 409 puro quebra o clique duplo

## O que aconteceu

O fechamento econômico guardava o retrato da DRE lido ANTES de gravar o mês
fechado: uma escrita no meio entrava no mês e ficava fora do retrato. A
correção (Entrega 7e) inverteu: grava o fechamento com
`snapshot: {retrato_pendente: true}`, calcula o retrato e grava por cima. A
DRE é lenta demais para caber na transação serializável junto.

Duas surpresas no caminho:

- Repetir a mesma chave com o retrato pendente devolvendo 409 na hora quebrou
  a `m173` (clique duplo): o segundo clique virou erro. A saída foi esperar
  até 3 s e só então dizer "em andamento".
- O juiz apontou que, se o processo morre entre as duas gravações, a linha
  fica pendente para sempre. Decisão: pendente há mais de 2 minutos (pelo
  `closed_at`) é abandonado, e quem fecha o mesmo mês de novo o reabre com
  "o retrato não terminou".

Descartado: calcular o retrato dentro da transação (lenta, aborta por
conflito); um job de limpeza (mais uma peça para cair).

## Por que importa

Todo "grava, depois completa" fora de transação tem três estados que a tela
precisa tratar: completo, em andamento e abandonado. Esquecer o terceiro trava
o mês sem saída; tratar o segundo como erro pune o usuário que clicou duas
vezes.

## Como aplicar

- Marque o registro incompleto e dê a ele um prazo que alguém verifica no
  próximo uso, em vez de confiar que o processo sobrevive.
- A gravação final confere que a linha ainda é a vigente (`reopened_at: null`
  no `updateMany`), para o processo lento não sobrescrever quem o reabriu.
- Repetição durante o "em andamento" espera um pouco antes de recusar.

## Relacionado

- [[a-guarda-que-supoe-o-que-a-leitura-ignora-abre-quando-a-leitura-muda]]
- [[a-transacao-que-passa-local-cai-em-producao-pela-distancia-ate-o-banco]]
