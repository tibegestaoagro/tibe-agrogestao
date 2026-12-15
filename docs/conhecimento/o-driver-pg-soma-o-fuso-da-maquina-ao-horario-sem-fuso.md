---
tipo: armadilha
data: 2026-12-15
tags: [banco, producao, fuso, migracao, emporio]
origem: docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md
---

# O driver pg soma o fuso da máquina ao horário gravado sem fuso, e a medição de produção sai 3 horas errada

## O que aconteceu

Em 15/12/2026, um script de leitura de produção (`pg` mais o `.env`) contou
quais vendas tinham sido feitas depois do deploy da Onda C. Ele mostrou a
venda 4 às 21:48 UTC, depois do deploy (21:06 UTC), e o plano da Onda D foi
escrito esperando "duas vendas" na regra nova. O ensaio da migração em
ROLLBACK discordou: só uma venda caiu no corte. Lendo `created_at::text`, a
venda 4 era de 18:48 UTC, antes do deploy, e o cliente tinha pago o crédito.

As colunas `DateTime` do Prisma são `timestamp without time zone` e guardam
UTC. O `pg` do Node converte esse tipo como hora LOCAL da máquina (-03:00) e,
ao virar JSON, soma 3 horas.

## Por que importa

A decisão do usuário ("as vendas ficam como foram feitas") foi tomada em cima
de um número errado. Se o corte da migração tivesse sido ajustado ao número
lido, uma venda paga pelo cliente teria virado despesa da loja. Só não
aconteceu porque a migração usava o corte em SQL e o ensaio conferiu os
pagamentos de cada venda, não só a contagem.

## Como aplicar

- Em script de leitura de produção que mostra ou compara horário, leia
  `created_at::text` (ou compare dentro do SQL), nunca o `Date` que o `pg`
  devolve.
- O ensaio de migração que marca linhas confere um efeito que discrimina (aqui,
  a soma dos pagamentos de cada venda), não só quantas linhas mudaram.
- O SQL da migração não sofre disso: o literal `'... +00'` comparado a
  `timestamp` descarta o fuso sem deslocar a hora.

## Relacionado

- [[o-cenario-com-data-relativa-muda-de-mes-conforme-o-dia-em-que-roda]]
