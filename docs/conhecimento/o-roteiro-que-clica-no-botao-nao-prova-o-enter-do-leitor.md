---
tipo: licao
data: 2026-12-15
tags: [roteiro, navegador, leitor-de-codigo-de-barras, teste]
origem: 5a66366b
---

# O roteiro que clica no botão não prova o Enter do leitor, e o foco que já nasce no campo não prova que volta

## O que aconteceu

Na Onda B3 do Empório (15/12/2026), o bipar da nota é feito pelo leitor de
código de barras, que digita a chave e manda Enter. O roteiro
`emporio-notas-b3` passou verde com 60 confere, mas todo envio era
`button[type=submit].click()` (o `enviar_painel` de `scripts/navegador/_lib.py`).
A docstring do passo dizia "o leitor faz o mesmo: digita e manda Enter", e não
era verdade: trocar o `<form onSubmit>` por um `onClick` no botão deixaria o
roteiro verde e o leitor quebrado no balcão.

A mesma revisão achou um segundo caso do mesmo tipo: três confere de "o foco
volta ao campo depois da recusa" passavam sem provar nada. O campo nasce com
`autoFocus`, preencher não mexe no foco e o clique por JS não o tira, então o
foco já estava no campo antes e depois, com ou sem o código que refoca.

## Por que importa

O roteiro de navegador é a última barreira antes do mundo (invariante 8). Se
ele exercita um atalho diferente do caminho real, ou parte de um estado que já
satisfaz a conferência, ele dá o verde exatamente no ponto que devia vigiar. O
defeito só apareceria com o leitor físico na loja do cliente.

## Como aplicar

- **Envie do jeito que o usuário envia.** Para o leitor (e para quem tecla
  Enter), foque o campo e mande a tecla pelo cdp: `Input.dispatchKeyEvent`
  com `keyDown` (`key: "Enter"`, `text: "\r"`) e `keyUp`, sem tocar no botão.
  Prove com uma quebra que mata só o Enter (um `onKeyDown` com
  `preventDefault` no campo): o confere do Enter tem que reprovar.
- **Confere de estado precisa partir do estado contrário.** Antes de conferir
  que o foco volta, tire o foco (`document.activeElement.blur()`) e confira a
  premissa; só então envie.
- Ao ler um roteiro, desconfie de docstring que descreve o caminho do usuário:
  confira qual função ele chama de fato.

## Relacionado

- [[trava-so-vale-depois-de-voce-a-ver-falhar]]
- [[assercao-pode-passar-com-o-defeito-plantado]]
- [[a-ausencia-so-prova-com-o-contexto-presente]]
