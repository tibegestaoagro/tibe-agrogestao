# Meu Empório: tipo de produto (venda, matéria-prima, uso e consumo)

Rascunho em 01/01/2027. Pedido 8 da reunião de 28/12 (Entrega B do desenho
`2026-12-28-emporio-ajustes-28-12-design.md`, §8). Este arquivo ainda NÃO é o desenho
aprovado: guarda as respostas do usuário para o desenho não depender da conversa.

## O pedido

Produto de venda, de matéria-prima e de uso e consumo deveriam ser tipos diferentes. Hoje a lista de produtos fica
longa, e o cadastro trata como produto de venda o que não se vende.

## Como é hoje (levantado no código em 01/01)

- O produto do Empório tem só a marca `is_supply` ("Insumo: não se vende", Q486). Ela tira o produto do Vender, do
  orçamento, das etiquetas e do "Sem vendas". O cadastro e a lista de Produtos não mudam com ela.
- O insumo tem estoque normal: entra pela compra e pela nota, entra na produção e sai como peça na reforma de máquina.
- Na nota recebida, o destino é por linha (`mercadoria`, `materia_prima`, `despesa`, `bonificacao`), e a marca de
  insumo só sugere entre mercadoria e matéria-prima.
- A linha de despesa (uso e consumo) não aponta para produto: vira conta a pagar com centro de custo e o texto da
  nota, sem estoque.

## Respostas do usuário em 01/01/2027

1. **Uso e consumo tem estoque.** Entra pela nota e alguém dá baixa quando usa.
2. **A peça de reforma de máquina é matéria-prima.** O insumo de hoje vira o tipo Matéria-prima; não há quarto tipo.
3. **A linha de despesa da nota aponta para um produto de uso e consumo de forma opcional, com sugestão:** o sistema
   lembra a escolha para o mesmo item do mesmo fornecedor. Sem escolher, a nota entra como hoje.
4. **O gasto entra no resultado na compra, como hoje.** O estoque de uso e consumo controla só a quantidade. A DRE, o
   fechamento e o valor do estoque de mercadoria não mudam.
5. **O uso se registra por um botão "Registrar uso" no Estoque e pela contagem:** a diferença da contagem de um
   produto de uso e consumo vira uso, sem virar perda.

## Falta

Levantar no código o movimento de estoque, a contagem e onde o valor do estoque é calculado; apresentar os caminhos
de construção; escrever o desenho completo; revisão independente; aprovação do usuário.
