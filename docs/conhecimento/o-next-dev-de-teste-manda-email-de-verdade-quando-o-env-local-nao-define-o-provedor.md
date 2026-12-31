---
tipo: armadilha
data: 2026-12-31
tags: [validacao, ambiente, email, next-dev, navegador]
origem: ece762c0
---

# O next dev de teste manda email de verdade quando o .env.local não define o provedor

## O que aconteceu

Em 31/12/2026, na prova de navegador do pedido de pagamento que vence com o
caixa, o roteiro do turno fechou caixas de teste e o servidor local enviou 12
emails de verdade. O `EmailLog` do banco local marcou todos como `sent`.

A causa foi medida: o `.env.local` desta máquina aponta o banco e o Redis para
o Docker, mas não define o provedor de email. O Next lê o `.env.local` e
completa o que falta com o `.env`, que é o de produção. O banco era local, e o
SMTP era o de produção.

Os destinatários eram endereços do seed, então nenhum cliente recebeu nada.
Com um banco de teste copiado de dados reais, receberia.

## Por que importa

Toda action que avisa por email (fechamento de caixa, pedido vencido, alerta,
resumo diário) dispara de verdade quando um roteiro passa por ela. O roteiro
fica verde, a suíte fica verde, e o envio só aparece em quem olhar o
`EmailLog` ou a caixa de saída. O risco cresce no dia em que o banco de teste
tiver email de gente de verdade.

## Como aplicar

- Ligue o `next dev` de teste com o provedor trocado e uma chave de fachada,
  inline: `EMAIL_PROVIDER=resend` e `RESEND_API_KEY=bloqueado-em-teste`. Sem o
  remetente do Resend configurado, `src/lib/email-send.ts` falha antes de
  qualquer chamada de rede e grava `failed`. A variável inline vence o
  `.env.local` e o `.env`.
- O lançador que sobe servidores por conta própria (as pistas de roteiros)
  precisa receber as mesmas duas variáveis no ambiente.
- Depois de uma rodada que passe por action com email, conte no `EmailLog`
  local: nenhum `sent`.
- No notebook, o `.env.local` pode nem existir. Confira antes da primeira
  rodada de roteiros.

## Relacionado

- [[o-preview-da-vercel-escreve-em-producao]]
- [[next-dev-mais-cookie-valida-o-servidor-sem-navegador]]
