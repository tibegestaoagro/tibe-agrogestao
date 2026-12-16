---
tipo: licao
data: 2026-12-16
tags: [emporio, notas, rate-limit, juiz, roteiro]
origem: 45610463
---

# O lote feito na tela herda o limite de tentativas da rota

## O que aconteceu

Em 16/12/2026 o painel "Importar XML" de Notas recebidas passou a enviar vários
XMLs, um por vez, para a rota que já existia. O desenho dizia "só tela, sem regra
nova no servidor", e ninguém leu o que a rota já impunha: a
`importarNotaAction` chama `registrarFalha("emporio-nfe", ator.id, 30, 600)`
ANTES de ler o arquivo, então toda importação conta, inclusive a que dá certo.
Da 31ª em diante, dentro de 10 minutos, o servidor devolve `RATE_LIMITED`.

A spec citava 25 a 40 notas por semana e CT-e com mais de 40. A suíte (`m238`,
sem banco) e o roteiro (lote de 10 arquivos) passaram, as três revisões de
tarefa e a revisão final aprovaram. Só o juiz, lendo a action, viu: nota 6/10.
Virou a Q510 (o limite fica, o lote espera numa fila no painel aberto).

## Por que importa

Com 40 notas, o escritório da Agromax veria dez linhas "Recusada: muitos envios
em pouco tempo" no primeiro uso, sem saber que bastava esperar. Um limite contra
abuso pensado para um envio por vez vira defeito quando a tela passa a
multiplicar as chamadas, e nada no cliente avisa: o `tsc`, o `lint` e a suíte
continuam limpos.

## Como aplicar

- Desenho "só tela" que repete uma chamada (lote, importação em massa, laço de
  envios) começa lendo a action atrás da rota: `registrarFalha`, `rate-limit`,
  teto de corpo, trava de período. Compare o teto com o volume que a spec cita.
- O roteiro do lote usa um volume acima do limite, ou simula a recusa do limite
  com o `fetch` envolvido pela página (`429` com o código do Tibé).
- Para provar uma espera longa (fila de 60 s) sem esperar: o roteiro envolve
  `window.setTimeout` e encurta SÓ o atraso exato da fila (60000 para 300), e
  desfaz no fim. Encurtar todo atraso mexe em toast e foco, e a prova deixa de
  dizer o que diz. Para isso funcionar, a espera tem de ser UM `setTimeout` com
  o valor da constante, não um laço de 1 s.
- A espera precisa ser acordável pelo Parar, e o Parar tem de valer também
  quando chega com o envio em voo (a resposta limitada volta depois do clique).

## Relacionado

- [[a-guarda-que-supoe-o-que-a-leitura-ignora-abre-quando-a-leitura-muda]]
- [[trava-so-vale-depois-de-voce-a-ver-falhar]]
- [[o-roteiro-que-clica-no-botao-nao-prova-o-enter-do-leitor]]
- [[aria-live-com-empty-hidden-sai-da-arvore-de-acessibilidade]]
