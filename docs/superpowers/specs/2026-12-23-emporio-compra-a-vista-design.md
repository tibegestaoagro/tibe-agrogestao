# Empório: corrigir e cancelar o que foi pago à vista

Data: 2026-12-23. Estado: caminho B escolhido pelo usuário; **falta aprovar este desenho**.
Fecha o primeiro item da dívida 5.70 e o quarto da 5.71.

## 1. Intenção

Quem lança uma compra ou uma nota à vista com erro não consegue desfazer: "Cancelar compra" e "Corrigir
lançamento" recusam por causa do pagamento, e esse pagamento não tem estorno. A pessoa fica sem saída na tela.

**Sucesso:** a pessoa corrige a nota ou cancela a compra num passo só, sabendo antes quanto dinheiro volta e para
onde. O saldo, o extrato e a DRE ficam certos, e nada é apagado.

**Não é objetivo:** desfazer sem aviso um pagamento feito depois, pelo A pagar; editar um pagamento já gravado;
trocar as regras de devolução de venda.

## 2. Como é hoje

- O dinheiro que sai no lançamento da compra (à vista ou entrada) grava o movimento `pagamento_compra`. Ele não
  está em `ORIGENS_ESTORNAVEIS` (`emporio-estornos.ts`), então o estorno recusa.
- `cancelarCompraNaTx` e `desfazerLancamentoDaNotaAction` recusam qualquer conta com pagamento vivo.
- A nota à vista só de uso e consumo grava `pagamento_despesa`, que já se estorna: hoje ela se corrige em dois
  passos.
- O estorno dentro de outra transação já existe (`estornarBaixaNaTransacao`), com saldo, turno, período e Histórico.
- Produção em 23/12, só leitura: as 4 notas lançadas estão a prazo. Existem 3 compras à vista, de 30 e 31/10, em
  outra conta, sem saída de caixa registrada.

## 3. Caminhos considerados

| caminho | troca | decisão |
|---|---|---|
| A. Só liberar o Estornar | menor; a pessoa faz dois passos e precisa saber a ordem | entra dentro do B |
| **B. Desfazer junto, com aviso** | um passo; exige mostrar o dinheiro antes de confirmar | **escolhido** |
| C. Editar o pagamento | mexe em dinheiro gravado e não corrige produto nem destino | descartado |

## 4. Decisões

- **Q554. O Estornar vale para a compra paga no lançamento.** `pagamento_compra` entra nas origens estornáveis, e o
  botão aparece na aba Pagas, na ficha do fornecedor e no lançamento. A compra fica como está, e a conta volta
  para o A pagar. É o caminho de quem errou só o pagamento. A permissão é a do estorno de hoje (`dinheiro`).
- **Q555. Cancelar compra e Corrigir lançamento desfazem o pagamento do próprio lançamento**, na mesma transação:
  primeiro o estorno, depois o que já fazem hoje. Se qualquer parte recusa, nada muda.
- **Q556. O que conta como pagamento do lançamento:** na compra, o movimento `pagamento_compra`. Na despesa da nota,
  a baixa gravada até um minuto depois da conta, porque as duas nascem na mesma operação. Qualquer outro pagamento
  segue recusado, com a frase de hoje, que manda estornar antes.
- **Q557. O aviso antes de confirmar.** O painel mostra cada volta: "R$ 1.156,00 voltam para a conta Banco X" ou
  "para a gaveta da Loja Centro". O servidor devolve a lista, e a tela não calcula. Ao confirmar, a tela envia o
  total que mostrou; se ele mudou nesse meio tempo, o servidor recusa e o painel mostra o valor novo.
- **Q558. A data da volta.** Da conta bancária, a do pagamento original: o banco só teve uma saída, e assim o saldo
  de cada dia continua batendo com o extrato depois de lançar de novo. Se aquele mês está fechado, a data é hoje.
  Da gaveta, sempre hoje, no turno aberto da loja; sem caixa aberto, recusa e pede para abrir. O aviso mostra a data.
- **Q559. Permissões.** As mesmas de hoje para cada botão. Quem pode cancelar a compra pode desfazer o pagamento
  dela por esse botão, inclusive o Gestor da loja, que já pode pagar por ela. O Estornar solto continua só com quem
  cuida do dinheiro.
- **Q560. O que continua impedindo**, sempre dizendo qual conta: máquina já vendida, encontro de contas, conta em
  aprovação, mês fechado da despesa e pagamento feito depois. **Novo:** saída já conciliada com o banco (par com a linha do extrato ou marcada como conferida)
  recusa e manda desfazer a conferência, para a linha do banco não ficar presa a um pagamento desfeito.
- **Q561. Compra antiga sem saída de caixa registrada** (de antes de o Tibé perguntar de onde saiu o dinheiro):
  continua recusada, com uma frase própria. Inventar a volta de um dinheiro que o Tibé nunca viu sair erraria o saldo.
- **Q562. Histórico.** Um registro do estorno e um do cancelamento ou da correção, com o mesmo motivo.

## 5. O que a pessoa vê

```
Corrigir lançamento
------------------------------------------------
A nota volta para pendente, com as suas escolhas.

  Dinheiro que volta
  R$ 1.156,00  para a conta Banco X, em 20/12/2026

Motivo *  [ centro de custo errado            ]

            [ Desfazer e corrigir ]
```

Nota ou compra a prazo não mostra o bloco "Dinheiro que volta". "Cancelar compra" usa o mesmo bloco.

## 6. Banco e relatórios

Sem migração. A DRE de caixa já trata `pagamento_compra` e já põe o estorno na linha do movimento que ele desfaz.

## 7. Provas

- Suíte nova `m261`: à vista da conta e da gaveta, entrada com parcelas, nota mista, só despesa, pagamento posterior
  recusado, mês fechado (volta com data de hoje), sem caixa aberto, conciliada, máquina vendida e não vendida,
  compra antiga sem saída, total que mudou, clique duplo, Gestor da loja, outra conta (isolamento). Saldo do lugar e
  soma do A pagar iguais aos de antes do lançamento.
- Mudam de expectativa: `m79`, `m141`, `m257` e o roteiro `emporio-f2a`, que hoje esperam a recusa.
- Navegador, computador e celular: lançar uma nota à vista, corrigir, lançar de novo e conferir o extrato da conta.
- Manual: trocar "Fale com o suporte" pelo caminho novo, e `endpoints.ts`.

## 8. Fora desta entrega

- **Relatório do turno:** ele não tem linha para a compra paga da gaveta nem para o estorno, embora o valor esperado
  os conte. É anterior a esta frente e vai para as dívidas.
- Avisar na mensagem do lançamento à vista que ele pode ser corrigido.

## 9. Fica com quem constrói

O texto exato das frases novas, o formato da leitura prévia (rota própria ou campo na leitura da nota e da compra) e
como o clique duplo devolve o mesmo resultado, seguindo o padrão das actions de estorno.
