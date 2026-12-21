---
tipo: spec
data: 2026-12-21
modulo: 39 (Meu Empório)
---

# Empório, ajustes de 21/12 (acréscimo): preço para cima no Vender, e A pagar e A receber por loja com impressão

Material fora do git, em `docs/ajustes-21122026/acrescimo/` (3 áudios e um print do Vender, aba Orçamento) e
`docs/ajustes-21122026/a-receber/` (1 áudio e um print de A pagar com "Loja: Todas"). Decisões do usuário na
conversa de 21/12/2026, todas na opção recomendada.

## Frente A: acréscimo no preço do item (Vender: venda e orçamento)

### O pedido

A Laiza vendeu um produto de R$ 85,00 por R$ 90,00 e não conseguiu: desde a Q327 (16/11, `355bcf33`) o preço do
item é do cadastro e só leitura; o servidor recusa preço acima do cadastro ("Para vender por menos, dê desconto").
Ela pede: o preço parte do valor da tabela, **editável para cima**; para baixo, **não**: valor menor só pelo campo
de desconto, "para a gente poder separar isso".

### Decisões

- **Q520.** O preço do item se edita **para cima** do preço que vale (o do cadastro na loja; no orçamento faturado
  dentro da validade, o que vale dele). Abaixo, a tela não aceita: a recusa fica embaixo do campo e diz para usar o
  Desconto (%). O preço do cadastro nunca muda (Q40).
- **Q521.** **Um ou outro** no mesmo item: preço acima do cadastro OU desconto (%), nunca os dois. O desconto no
  total (Q329) segue valendo para a venda inteira, rateado nas linhas como hoje, inclusive na linha com acréscimo.
- **Q522.** **Qualquer vendedor** sobe o preço. Acréscimo não passa pelo limite de desconto nem pelo PIN do gestor.
- **Q523.** O acréscimo **não compensa desconto**: a referência do desconto segue sendo o preço do cadastro, e item
  acima do cadastro conta desconto zero (como já diz a regra do `suggested_price`: "item acima do cadastrado não
  compensa item abaixo").
- **Q524.** **Orçamento com acréscimo fatura pelo preço orçado** dentro da validade. Hoje o que vale ao faturar é o
  menor entre o orçado e o de hoje (`precoQueVale`), e o acréscimo se perderia em silêncio. Item cujo orçado ficou
  acima da referência do próprio orçamento (o cadastro de quando se orçou) vale pelo orçado. Vencido, segue o de
  hoje (sem acréscimo; o vendedor sobe de novo se quiser). Sem acréscimo, nada muda.

### Contrato

- `itemDeVendaSchema` (venda e orçamento) não muda: `unit_price` opcional, `discount_pct` opcional, os dois juntos
  continuam recusados (422 em `items`).
- `precificarItens`: `unit_price` **acima** do piso deixa de ser recusado; vale como preço da linha, com
  `suggested_price` = o piso (desconto zero). `unit_price` **abaixo** do piso segue aceito e medido como desconto,
  com limite e autorização, como hoje (outros clientes da API dependem disso); quem recusa o "abaixo" é a tela.
- O "Preço R$" do item no Vender vira campo. A tela só manda `unit_price` quando ele é maior que o preço que vale.

### Fora do escopo

Tabela de preço por cliente; acréscimo no total da venda; mudar o preço do cadastro pela venda.

## Frente B: A pagar e A receber por loja, e imprimir o que está na tela

### O pedido

Com "Loja: Todas", a Laiza não vê de qual loja é cada conta (o nome da loja está escondido na segunda linha, entre
a origem e o fornecedor). Ela quer separar por loja, de preferência com subtotal, e um botão para imprimir o
relatório do dia, tanto das contas a pagar quanto das contas a receber.

### Decisões

- **Q525.** Com "Loja: Todas" (o seletor do topo, que já filtra por loja), as listas de contas vêm **em blocos por
  loja, cada um com o nome da loja e o subtotal**, e o total geral no fim. Com uma loja escolhida no topo, a lista
  fica como hoje. Vale para A pagar (as contas em aberto e as pagas) e para A receber na vista por título. A vista
  por cliente de A receber não muda (ela soma por cliente, que pode dever em mais de uma loja).
- **Q526.** **Imprimir o que está na tela**: um botão "Imprimir" em A pagar e em A receber abre a folha A4 (a rota
  `/emporio/imprimir/relatorio/[tipo]` que os relatórios já usam) com a mesma lista da tela: o mesmo período, loja,
  empresa e subcentro, agrupada por loja com subtotais e o total geral. Com o período "Hoje", é o relatório do dia.

### Fora do escopo

Planilha (CSV) nova; relatório por cliente; mudar os cartões do topo.
