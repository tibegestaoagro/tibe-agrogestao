---
tipo: decisao
data: 2026-12-15
tags: [check, historico, emporio, nomes]
origem: ec1ec9d8
---

# A conferência 19 lê a action pelo prefixo do nome: leitura com verbo novo reprova como escrita

## O que aconteceu

Na Onda B3 do Empório (15/12/2026), duas actions só de leitura nasceram como
`acharNotaPelaChaveAction` e `acharCompraPelaChaveAction`. A conferência 19 do
`npm run check` (escrita do Empório sem `registrarNoHistorico`) reprovou as
duas: ela decide se a action escreve pelo prefixo do nome, na lista
`PREFIXOS_DE_LEITURA` de `scripts/check-repo.ts`, e `achar` não está lá.

O implementador propôs acrescentar `"achar"` na lista. A decisão foi o
contrário: renomear para `buscar...`, prefixo de leitura que já existia. As
rotas e os contratos não mudaram.

## Por que importa

Acrescentar prefixo na lista afrouxa a trava para toda action futura com
aquele verbo, inclusive uma de escrita que comece por ele (o comentário da
própria lista conta o caso de `saldoInicialCaixaAction`, que começa por
"saldo" e escreve). Mudar uma trava é conversa com o usuário, não atalho de
quem a encontrou no caminho.

## Como aplicar

- Action nova do Empório que só lê: dê a ela um prefixo que já está em
  `PREFIXOS_DE_LEITURA` (`listar`, `buscar`, `ler`, `sugerir` e os outros da
  lista).
- Se nenhum prefixo existente servir, leve a mudança da lista ao usuário, com
  o risco de falso negativo escrito.
- Leitura de verdade não chama `registrarNoHistorico` nem a guarda do período:
  se a conferência reclamar, o nome é que está errado.

## Relacionado

- [[trava-so-vale-depois-de-voce-a-ver-falhar]]
- [[tabela-feita-por-grep-mede-o-nome-da-variavel]]
