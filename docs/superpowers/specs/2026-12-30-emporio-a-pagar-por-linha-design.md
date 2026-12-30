# Empório, A pagar: o corte da lista conta linhas (Q649 a Q651)

Desenho curto, aprovado pelo usuário em 30/12/2026. Fecha a parte urgente da dívida 5.81.

## 1. O problema

A aba Contas do A pagar, sem busca, lê as 200 primeiras contas pendentes por vencimento. Depois de ler, a tela junta as
comissões do "Vendeu, Pagou" de mesmo nome, loja e vencimento numa linha só (`agruparContas`, UX de 24/11). O corte
acontece antes de juntar: 187 comissões viram meia dúzia de linhas e mesmo assim ocupam 187 das 200 vagas. Uma conta de
fornecedor que vence depois fica fora da tela e da folha impressa, embora os cartões do topo a somem.

Medido em 30/12, num banco local com a conta de demonstração: nos cenários `estorno`, `titulos-e-previsao` e
`desconto-e-lote`, a conta do roteiro ficou nas posições 201 e 202 de 231.

Em produção, em 30/12, a única regra ativa tem condição de apresentação e as contas em aberto eram todas avulsas, bem
abaixo do limite. O conserto não é urgente para o uso de 04/01; entra agora por ser pequeno.

## 2. O que se quer, e o que não

- **Objetivo:** sem busca, a lista mostra as primeiras 200 linhas. O grupo de comissões vale uma linha e entra inteiro.
- **Não é objetivo:** paginar a lista, mudar como a conta do "Vendeu, Pagou" nasce, mexer na tela Hoje, na rota
  `payables` ou em qualquer action.
- **Seria um fracasso:** a folha impressa divergir da tela; a busca, os cartões ou a aba Pagas mudarem de comportamento;
  a tela ficar lenta em conta grande.

## 3. Caminhos considerados

1. **O corte conta linhas (escolhido).** A tela lê as pendentes até o teto de 5.000, que a busca e os cartões já usam,
   agrupa e fica com as primeiras 200 linhas. Sem banco, sem action, sem rota. Custo medido na seção 5.
2. **Paginar a lista.** Resolveria também mais de 200 contas diferentes, mas mexe nos blocos por loja com subtotal
   (Q525), no marcar todas e na folha "o que está na tela". Fica na dívida 5.81.
3. **Uma conta por regra e por mês.** Mexe no dinheiro: cancelamento da venda (Q99), baixa parcial e Resultado da Loja.
   O risco não compensa.

## 4. Decisões

- **Q649, o corte.** Na aba Contas, lista de pendentes, sem busca: a leitura vai ao teto (`TETO_DE_CONTAS_A_PAGAR`) e a
  tela mostra as contas das primeiras 200 linhas (`LIMITE_PADRAO_DE_CONTAS_A_PAGAR`), na ordem em que vieram. Linha é o
  que `agruparContas` devolve: um grupo vale uma linha e entra com todas as contas dele, mesmo as que viriam depois da
  200ª linha. Vale também com um cartão escolhido (Vencida, Vence hoje, A vencer), que já lia até o teto e cortava em 200
  contas. Com busca, nada muda: não há corte por linha. A visão Arquivadas e as outras abas continuam lendo 200.
- **Q650, a folha.** A folha impressa das contas em aberto, sem busca, sem cartão e sem contas marcadas, sai com as
  mesmas contas da tela: lê até o teto e aplica o mesmo corte. Com cartão, busca ou contas marcadas, a folha não muda
  (com cartão ela já imprimia o recorte inteiro, e continua).
- **Q651, o aviso.** O aviso embaixo da lista diz a unidade do corte. Por linha: "Atenção: a lista foi cortada no limite
  de 200 linhas e pode haver mais, então o total não é o devido. Filtre por loja ou por subcentro para ver o resto." No
  teto da leitura continua "5000 contas", com o resto da frase igual. A frase da folha não muda: ela diz quantas contas
  imprimiu.

- **Q652, imprimir só as marcadas (decidida na execução, confirmada pelo usuário em 30/12).** Com o grupo inteiro na tela, "Marcar
  todas" passa de 200 contas, e "Imprimir marcadas" leva os ids no endereço. A Vercel recusa endereço acima de 14 KB (erro 414),
  perto de 540 contas. Por isso, acima de 500 marcadas (`LIMITE_DE_MARCADAS_NA_FOLHA`) o botão sai e no lugar dele aparece:
  "Só dá para imprimir até 500 marcadas. Para a lista toda, use Imprimir." Pagar não muda.

## 5. Custo medido

Banco local descartável, 5.070 contas em aberto na conta do seed, `listarContasAPagarAction` com `limit` 200, 1000 e
5000, em 30/12: 63 ms (200 contas), 103 ms (1.000) e 269 a 286 ms (5.000). O corte é feito no servidor: para o navegador
só vão as contas das 200 linhas.

## 6. O que fica para quem constrói

- O nome e o lugar da função pura do corte estão no plano. Ela não conhece React nem banco.
- Onde o roteiro prova: numa conta própria com mais de 200 comissões do mesmo grupo e uma conta avulsa que vence
  depois. Sem o conserto, a avulsa some da tela e da folha.

## 7. O que continua em dívida (5.81)

- Mais de 200 linhas diferentes continuam cortadas, com o aviso. A saída completa é paginar.
- Com um cartão escolhido, a folha imprime o recorte inteiro e a tela mostra 200 linhas.
- A frase de corte da folha cita o número de contas impressas, e não o limite de linhas.
