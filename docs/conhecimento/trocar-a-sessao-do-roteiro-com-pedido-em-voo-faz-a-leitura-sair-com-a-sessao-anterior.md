---
tipo: armadilha
data: 2026-12-31
tags: [validacao, navegador, roteiro, sessao, ambiente]
origem: rodada em pistas de 31/12/2026 (roteiro emporio-turno) e scripts/navegador/_lib.py
---

# Trocar a sessão do roteiro com pedido em voo faz a leitura sair com a sessão anterior

## O que aconteceu

Na rodada completa de 31/12/2026 o roteiro `emporio-turno` reprovou uma conferência ("o pedido pendente é de
R$ 34,00", lista vazia) e passou na repetição, sem mudança de código. O log do servidor da pista mostrou a causa: a
leitura `GET /api/v1/emporio/finance/payment-requests?status=pendente` respondeu 403 na passada ruim e 200 na boa.

O roteiro enviava o painel como Gestor, via o aviso de sucesso, chamava `entrar("owner")` e lia a API em seguida.
`entrar()` só troca o cookie. A página do Gestor ainda tinha o refresh em voo, e a leitura saiu com a sessão dele. O
servidor recusou o Gestor, que é o comportamento certo, e o roteiro leu a recusa como "nenhum pedido".

A prova: com a primeira leitura feita de propósito na sessão do Gestor, o log mostra 403 e depois 200, e o roteiro
passa (132 conferências), porque a leitura agora repete a troca até ser aceita.

## Por que importa

O sintoma é o de um defeito de produto que some sozinho: uma lista vazia logo depois de uma escrita que deu certo. Só
aparece com a máquina carregada, que é quando o refresh demora. Sem o log do servidor, a saída barata é repetir até
passar, e a causa fica.

## Como aplicar

- Depois de `entrar()`, não leia a API direto. Confira o status da resposta: 401 ou 403 logo depois de trocar a
  sessão pede repetir a troca, não concluir que o dado não existe.
- Conferência que lê lista pela API imprime o status junto, para a recusa não se passar por lista vazia.
- Roteiro que reprova e passa na repetição: abra o log do servidor da pista antes de repetir de novo.
- O conserto geral é no `entrar()` de `scripts/navegador/_lib.py` e pede rodada completa. Em 31/12 ficou só no
  `emporio-turno.py`; os outros lugares com o mesmo desenho estão na dívida 5.86.

## Relacionado

- [[a-aba-oculta-e-a-leitura-cedo-imitam-defeito-no-navegador]]
- [[a-suite-e-o-roteiro-no-mesmo-banco-reprovam-sem-defeito]]
