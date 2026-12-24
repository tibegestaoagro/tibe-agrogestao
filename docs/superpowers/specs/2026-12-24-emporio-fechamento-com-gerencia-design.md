# Empório: fechamento do mês com a gerência e saldo no dia do pagamento

Data: 2026-12-24. Aprovado pelo usuário na conversa ("aprovado, pode escrever o
plano"). Fecha três sobras da dívida 5.73, sem depender da Agromax.
**Não tem migração de banco.**

## 1. Por quê

Desde 24/12 a gerência da loja paga contas (Q585, Q586). Duas coisas ficaram
para trás:

- o resumo do fechamento do mês lista cada conta bancária e cada gaveta, e não
  o dinheiro que está com a gerência. O mês fecha sem mostrar um dos três
  lugares onde o dinheiro mora;
- ao pagar com data passada, o Tibé confere o saldo de hoje. O extrato da
  gerência (e o da gaveta, que sempre foi assim) pode mostrar um dia negativo
  no passado.

E cinco imagens do Manual ainda mostram o menu antigo ao fundo.

## 2. Objetivo, e o que não é

- **Objetivo:** o fechamento mostra a gerência; nenhuma saída com data passada
  deixa a gaveta ou a gerência negativa no fim de um dia; o Manual mostra o
  menu atual.
- **Fora:** a gerência como origem em compra, nota, custo de máquina e lote
  (dívida 5.73, espera pedido da Agromax). A conta bancária, que continua
  podendo ficar negativa com confirmação (Q402).
- **Seria fracasso:** recusar um pagamento com a data de hoje que hoje passa.

## 3. Caminhos considerados

- **Saldo no instante informado.** Exato na linha do extrato, mas a tela manda
  só o dia, e o servidor lê o dia como meio-dia de Brasília: o dinheiro que
  entrou às 14h não contaria para um pagamento "de hoje". Descartado.
- **Saldo só no fim do dia informado.** Simples, mas deixa passar o caso em que
  o dinheiro daquele dia já foi gasto no dia seguinte. Descartado.
- **Escolhido: o fim de cada dia, do dia informado até hoje.** É o que "nunca
  fica negativo" quer dizer para quem lê o extrato por dia. Limite conhecido:
  dentro de um mesmo dia, a linha do pagamento pode vir antes da linha da
  entrada, e o saldo corrido daquela linha fica negativo. O fim do dia, não.

Para o fechamento só há um caminho: o extrato da gerência já existe
(`lerExtratoAction` com `kind: "gerencia"`), e o resumo passa a chamá-lo.

## 4. Decisões

- **Q587, o fechamento ganha a gerência.** `summary.places` passa a trazer, para
  cada loja da empresa, um lugar `kind: "gerencia"`, com `id` e `name` da loja e
  os mesmos quatro números (`opening_balance`, `inflow`, `outflow`,
  `closing_balance`). Vale a mesma regra da gaveta: some quando saldo inicial,
  saldo final e linhas são todos zero. Ordem: contas, depois gavetas, depois
  gerências. Na tela o rótulo é `Com a gerência: <loja>`, e a frase do resumo
  vazio vira "Nenhuma conta, gaveta ou gerência teve movimento nem saldo neste
  mês.".
- **Q588, o passado não é reescrito.** O retrato dos meses já fechados fica
  como foi gravado. Só mostra a gerência quem reabrir e fechar de novo.
- **Q589, o saldo no dia.** Toda saída da gaveta ou da gerência que aceita data
  confere o **pior saldo de fim de dia**, do dia informado (dia de Brasília)
  até hoje, e também o saldo total, que é a conferência de hoje. Se o valor
  passa de qualquer um deles, recusa. Com a data de hoje nada muda. Onde vale:
  pagar contas (gaveta e gerência), compra paga no lançamento (que cobre a nota
  à vista e a compra de máquina), crédito do franqueado, comissão do vendedor e
  estorno de recebimento em dinheiro (`occurred_on`). Onde não vale, porque a
  data é sempre agora: as operações do turno (reforço, sangria, retirada) e a
  transferência saindo da gerência. (Acertado na execução: a versão aprovada
  trocava os dois últimos. O estorno aceita data; a transferência da gerência
  não, porque só a devolução entre empresas aceita, e ela é de conta para
  conta.) **Fora, como dívida:** a diferença da troca devolvida em dinheiro, que
  nem hoje confere o saldo da gaveta. Recusar ali muda o balcão, e é decisão do
  usuário.
- **Q590, a frase.** O código, o status e o campo da recusa não mudam
  (`INSUFFICIENT_CASH`, 409). Quando o pior ponto é um dia, a frase diz o dia:
  `Em 20/12 havia R$ 150,00 <onde>, e <o que foi pedido>.` Quando o pior ponto
  é o saldo total, a frase de hoje fica igual. `<onde>` é "na gaveta" ou "com a
  <nome que a frase de hoje já usa para a gerência>". `<o que foi pedido>` é a
  cauda que cada frase de hoje já tem: "as contas somam R$ X", "a parte paga da
  compra é R$ X", "o pagamento é R$ X", "o estorno tira R$ X".
- **Q591, o Manual.** A parte dos Fechamentos ganha uma frase dizendo que o
  resumo traz o dinheiro com a gerência. As figuras de produtos, compras,
  estoque, transferências e fornecedores são refeitas; só entra no commit a
  imagem que mudou de verdade.

## 5. Como provar

1. Suítes novas, escritas deste desenho: `m273` (fechamento) e `m274` (saldo no
   dia). Cada uma vista falhar com a regra desfeita.
2. Navegador, um roteiro por vez: `emporio-fechamento` com a linha da gerência
   na prévia, e `emporio-pagar-gerencia` com a recusa do pagamento datado de
   ontem.
3. Juiz independente sobre o range, antes de pedir o merge.

## 6. O que fica para quem executa

- Como o pior saldo é calculado por dentro (uma leitura agrupada ou duas),
  desde que respeite o contrato do plano.
- Os nomes internos e a montagem dos cenários das suítes.
