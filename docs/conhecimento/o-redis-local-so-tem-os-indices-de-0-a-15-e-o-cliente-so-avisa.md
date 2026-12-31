---
tipo: armadilha
data: 2026-12-31
tags: [ambiente, redis, suites, paralelismo]
origem: dced1889
---

# O Redis local só tem os índices de 0 a 15, e o cliente só avisa

## O que aconteceu

Em 31/12/2026, um plano deu a cada agente em paralelo um banco próprio e um
índice próprio do Redis, de 21 a 25. O container `tibe-redis` tem os 16
índices padrão, de 0 a 15. O ioredis escreveu "DB index is out of range" e
seguiu conectado no índice 0. Os agentes, que deviam estar isolados, dividiram
um índice só.

Nenhuma falha veio disso naquele dia. O aviso passou no meio da saída da suíte
e só foi visto na leitura de um relato.

## Por que importa

Três suítes leem travas diárias globais no Redis, e outras guardam fila e
limite de tentativas. Duas rodadas no mesmo índice se atropelam, e o sintoma é
uma suíte que reprova na segunda execução, sem mudança de código. Quem achava
que tinha isolado as rodadas procura o defeito no lugar errado.

## Como aplicar

- Índice do Redis em rodada paralela: de 0 a 15, um por rodada. O que este
  projeto usa: sem índice (o 0) para o `next dev`, e os mais altos para a
  suíte inteira em cópias.
- Ao planejar mais de 16 rodadas ao mesmo tempo, suba outro container em vez
  de inventar índice.
- "DB index is out of range" na saída é sinal de que o isolamento não existe.

## Relacionado

- [[a-conta-do-seed-acumula-o-que-os-cenarios-deixam]]
- [[suite-que-importa-a-rota-de-token-nao-encerra-sozinha]]
