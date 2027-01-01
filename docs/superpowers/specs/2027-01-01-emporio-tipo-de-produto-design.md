# Meu Empório: tipo de produto (venda, matéria-prima, uso e consumo)

Desenho de 01/01/2027, para aprovação do usuário. Pedido 8 da reunião de 28/12 (Entrega B do desenho
`2026-12-28-emporio-ajustes-28-12-design.md`, §8). Decisões Q704 a Q727. Passou por revisão independente em 01/01; as
seis perguntas dela estão respondidas no texto (Q711, Q723 e Q725 a Q727, e a bonificação na seção 4).

## O pedido e o porquê

A Agromax pediu que produto de venda, de matéria-prima e de uso e consumo sejam tipos diferentes. Hoje a lista de
produtos fica longa, o cadastro trata como produto de venda o que não se vende, e o material de uso e consumo (papel,
limpeza, copo) não existe como produto: a nota dele vira só uma conta a pagar com o texto da nota. A loja não sabe
quanto tem guardado nem quanto gastou com cada material. O usuário marcou este pedido como importante, e o uso real
começa em 04/01.

## Objetivos

- O cadastro do produto diz o tipo: Venda, Matéria-prima ou Uso e consumo.
- O material de uso e consumo tem estoque em quantidade: entra pela nota, sai por "Registrar uso" e pela contagem.
- A linha de uso e consumo da nota pode apontar para um produto, e o sistema lembra a escolha.
- Quem cadastra e quem vende vê listas mais curtas: cada tela mostra só os tipos que fazem sentido nela.

## Fora desta entrega

- Transferir material de uso e consumo entre lojas e usá-lo na produção.
- Comprar uso e consumo pela tela de Compras (com ou sem nota). Sem a nota eletrônica, o estoque dele entra pela
  contagem.
- Relatório de consumo por período ou por centro de custo.
- Dar valor em dinheiro ao estoque de uso e consumo.
- Obrigar toda linha de despesa a ter produto.
- A avaliação de compra de máquina (desenho próprio).

## O que seria fracasso, mesmo funcionando

- Um produto de uso e consumo aparecer no Vender, no orçamento ou nas etiquetas.
- O valor do estoque, a DRE ou o fechamento mudarem para os dados que já existem.
- O mesmo gasto entrar duas vezes no resultado (na compra e de novo numa perda ou no uso).
- O lançamento da nota travar porque falta cadastrar um produto.
- Um insumo de hoje mudar de comportamento depois da migração.

## Como é hoje (levantado e conferido no código em 01/01)

- O produto do Empório (`EmporioProduct`) tem só a marca `is_supply` ("Insumo: não se vende", Q486). Ela tira o
  produto do Vender, do orçamento, das etiquetas e do "Sem vendas". Na lista e na ficha de Produtos ela só acrescenta
  o selo "Insumo": o produto aparece do mesmo jeito.
- O insumo tem estoque normal: entra pela compra e pela nota, entra na produção e sai como peça na reforma de máquina.
- Na nota recebida o destino é por linha (`mercadoria`, `materia_prima`, `despesa`, `bonificacao`). "Uso e consumo" é
  `despesa` com a classe Tributado ou ST; "Outra despesa" é `despesa` sem classe; CT-e e NFS-e são sempre despesa de
  serviço. A marca de insumo só sugere entre mercadoria e matéria-prima.
- A linha de despesa não aponta para produto: vira conta a pagar com centro de custo, sem estoque. As colunas de
  produto e de embalagem existem no item da nota (`EmporioReceivedInvoiceItem`) e no vínculo do fornecedor
  (`EmporioSupplierItemLink`), e na despesa são gravadas vazias de propósito.
- O movimento de estoque é o `StockMovement`, o mesmo da fazenda. O saldo é a soma dos movimentos.
- A contagem já existe. "Contar estoque" fica na ficha do produto, pede a chave "Fazer contagem de estoque" e grava a
  diferença como `ajuste`, com o saldo de antes e o de depois (`registrarContagemAction`, em
  `src/lib/actions/emporio-estoque.ts`). O `ajuste` não entra em "Perdas e quebras".
- "Registrar perda" fica ao lado, grava `perda` com motivo e com o custo do dia. Só o `perda` soma em "Perdas e
  quebras", no quadro do Resultado e na DRE.
- O tipo `utilizacao` já sai do estoque da loja em dois lugares: a peça lançada no custo de uma máquina usada e a
  embalagem da regra "vendeu, pagou". Ninguém soma `utilizacao` por tipo para achar dinheiro.
- O valor do estoque (tela Estoque, folha impressa, aba Estoque das Estatísticas, "Estoque e resultado" e a prévia
  do custo médio) soma todo produto que não é máquina usada. Saldo com custo ausente fica fora do total e vira aviso.
- O custo da mercadoria entra no resultado pela venda (CMV). A despesa da nota entra pela conta a pagar.
- Na nota, a linha que entra no estoque pede produto e embalagem; a embalagem diz quantas unidades-base entram. Já
  existe embalagem "Só para compra". O produto pode nascer sem embalagem.
- "Voltar a nota para pendente" (`voltarNotaParaPendenteAction`) só passa quando a compra e as contas que a nota
  gerou estão canceladas, e limpa o destino de cada item.

## Decisões do usuário (01/01/2027)

- **Q704.** Uso e consumo tem estoque: entra pela nota e alguém dá baixa quando usa.
- **Q705.** A peça de reforma de máquina é matéria-prima. O insumo de hoje vira o tipo Matéria-prima. Não há quarto
  tipo.
- **Q706.** A linha de despesa da nota aponta para um produto de uso e consumo de forma opcional, com sugestão: o
  sistema lembra a escolha para o mesmo item do mesmo fornecedor. Sem escolher, a nota entra como hoje.
- **Q707.** O gasto entra no resultado na compra, como hoje. O estoque de uso e consumo controla só a quantidade. A
  DRE, o fechamento e o valor do estoque de mercadoria não mudam.
- **Q708.** O uso se registra por um botão "Registrar uso" e pela contagem: a diferença da contagem vira uso, sem
  virar perda.
- **Q709.** Caminho de construção A: um cadastro só, com o campo Tipo.

## Caminhos considerados

| caminho | o que é | por que sim ou não |
|---|---|---|
| A (escolhido) | Um cadastro só. A caixinha "Insumo" vira o campo Tipo, e o uso e consumo usa o mesmo estoque, a mesma contagem e o mesmo histórico | Aproveita o que existe. Custa mexer em cerca de 25 arquivos que leem a marca de insumo |
| B | Manter "Insumo" e criar uma segunda caixinha, "Uso e consumo" | Menos arquivos agora, mas duas marcas que não podem valer juntas, e cada lista precisa lembrar das duas |
| C | Cadastro separado de materiais, fora de Produtos | Nada chega perto do Vender, mas estoque, contagem e histórico teriam de ser feitos de novo, e a loja contaria em dois lugares |

## O desenho

### 1. O tipo do produto

- **Q710.** `EmporioProduct` ganha o campo `kind`, com três valores: `venda`, `materia_prima`, `uso_consumo`. O
  padrão é `venda`. A migração preenche `materia_prima` onde `is_supply` é verdadeiro.
- O código passa a ler só `kind`. A coluna `is_supply` fica no banco por esta entrega e é gravada junto
  (`is_supply` verdadeiro quando `kind` não é `venda`), para o código anterior continuar funcionando num rollback.
  Tirar a coluna é dívida registrada, para uma entrega seguinte.
- Na tela, a palavra "Insumo" dá lugar a "Matéria-prima" em todo lugar (cadastro, selo da lista, recusas).
- **Q711.** Trocar entre Venda e Matéria-prima continua livre, como a caixinha de hoje.
  - Virar Uso e consumo é aceito quando o produto nunca foi vendido, nunca entrou por compra nem por nota, não tem
    preço de venda, não está em composição de produção, em transferência nem em regra de "vendeu, pagou". Saldo que
    veio de estoque inicial ou de contagem não impede: a quantidade fica, e o custo deixa de contar. As embalagens
    dele passam a "Só para compra".
  - Com compra ou venda no passado a troca é recusada: aquele dinheiro entrou como mercadoria, e trocar o tipo
    tiraria o valor do estoque sem passar pelo resultado. A recusa explica e manda renomear o produto antigo,
    arquivá-lo e cadastrar o material (o nome é único, arquivados inclusive).
  - Sair de Uso e consumo só é aceito sem nenhum movimento e sem nota ligada.
- **Q712.** O produto de uso e consumo não tem preço nem embalagem de venda. Toda embalagem dele é "Só para compra"
  e nunca é controlada como embalagem fechada: o estoque dele é sempre na unidade-base.

### 2. Onde cada tipo aparece

**Q713.**

| lugar | Venda | Matéria-prima | Uso e consumo |
|---|---|---|---|
| Vender, orçamento, etiquetas, "Sem vendas" | sim | não | não |
| Lista de Produtos | sim | sim | sim, com filtro por tipo e selo |
| Compras (com e sem nota) | sim | sim | não, com recusa que aponta a nota |
| Nota: linha Mercadoria, Matéria-prima, Bonificação | sim | sim | não |
| Nota: linha Uso e consumo | não | não | sim |
| Produção e transferência | sim | sim | não |
| Peça no custo de máquina usada | sim | sim | não |
| Embalagem da regra "vendeu, pagou" | sim | sim | não |
| Estoque: saldo | sim | sim | sim, em vista própria |
| Valor do estoque, Estatísticas, "Estoque e resultado", prévia do custo | sim | sim | não |
| Contagem, mínimo e máximo | sim | sim | sim |
| Estoque inicial | sim | sim | sim, sem custo |
| "Encaminhar à Lista" | sim | sim | não |
| Registrar perda | sim | sim | não |
| Registrar uso | não | não | sim |

Cada "não" vale nos dois lados: a lista não mostra e a action recusa com uma frase que diz o caminho certo.

- **Q725.** A embalagem do "vendeu, pagou" (sacola, copo, saco) não pode ser de uso e consumo: a regra gera despesa
  pelo custo médio, e o uso e consumo não tem custo. Ela continua como Venda ou Matéria-prima.
- **Q726.** O estoque inicial vale para o uso e consumo, sem o campo de custo. É o caminho para o material que já
  está na loja no começo do uso.
- **Q727.** O uso e consumo não é encaminhado à Lista nesta entrega: o "comprei" de um item de loja cria uma compra
  (`src/lib/actions/shopping-items.ts`), e a compra recusa o uso e consumo. A Lista recusa o material em item de
  loja e o material criado no Empório em qualquer item. Produto da fazenda que também é material no Empório
  continua valendo em item da fazenda, porque a compra dela não passa por essa recusa.

### 3. Cadastro

- No formulário de produto (novo e Dados comerciais), a caixinha "Insumo: não se vende" vira o campo "Tipo", com
  uma linha de apoio por opção: Venda ("aparece no Vender"), Matéria-prima ("tem estoque e custo, não se vende") e
  Uso e consumo ("material da loja: só quantidade, sem preço").
- Com Uso e consumo escolhido, somem os campos que só servem à venda, e a ficha do produto não mostra preço.
- A lista de Produtos ganha o filtro "Tipo" (Todos, Venda, Matéria-prima, Uso e consumo), que fica no endereço como
  os outros filtros. O selo "Insumo" da lista vira o selo do tipo (nada no produto de venda).

### 4. Entrada pela nota

- **Q714.** Só a linha "Uso e consumo" de uma NF-e (classe Tributado ou ST) ganha um campo opcional que
  lista só produtos de uso e consumo, e o campo "Embalagem", como na linha de mercadoria. Na tela ele se chama
  "Material", porque a linha já tem um campo "Produto" (Tributado ou ST). "Outra despesa", CT-e e NFS-e não mudam.
- Sem produto, a linha é gravada como hoje. Com produto:
  - a conta a pagar, o centro de custo e a classe não mudam (o dinheiro segue igual);
  - entra no estoque da loja a quantidade da nota vezes a embalagem (ou vezes 1, sem embalagem), com a mesma regra
    de quantidade inteira da mercadoria;
  - a entrada é um movimento `compra` sem custo, na data da compra com a hora do lançamento (Q298), ligado ao item
    da nota;
  - a entrada acontece ao lançar, qualquer que seja a resposta de "a mercadoria já chegou" (não há compra para
    receber depois).
- "Voltar a nota para pendente" e "Corrigir lançamento" cancelam essas entradas junto, mesmo que o saldo fique
  negativo: a contagem acerta. O Histórico registra.
- **Q715.** A sugestão: o vínculo do fornecedor passa a guardar produto e embalagem também na despesa, e a nota
  seguinte do mesmo código vem com os dois preenchidos. O EAN de um produto de uso e consumo sugere o destino "Uso e
  consumo" com o produto; a classe continua vindo do CFOP.
- **Q716.** O "produto rápido" criado de dentro da nota, a partir de uma linha de uso e consumo, nasce com o tipo
  Uso e consumo.
- Os nomes combinados com a contabilidade ("PRODUTO USO E CONSUMO (TRIBUTADO)" e "ST") continuam sendo a classe da
  linha. O produto é informação a mais, e não troca a classe.
- Material que chega como bonificação ou brinde não tem linha para apontar produto (a Bonificação recusa o uso e
  consumo): o estoque dele entra pela contagem.

### 5. Registrar uso

- **Q717.** Botão "Registrar uso" na ficha do produto de uso e consumo, no lugar onde os outros tipos têm "Registrar
  perda". Campos: loja, quantidade (na unidade-base) e observação opcional.
- Grava um movimento `utilizacao` sem custo, com data de agora, e registra no Histórico.
- Saldo insuficiente é recusado, salvo na loja que permite estoque negativo (a mesma regra da perda).
- **Q719.** O produto de uso e consumo não tem "Registrar perda": a perda lançaria de novo no resultado um gasto
  que já entrou na compra. Material estragado ou sumido sai por "Registrar uso", com a observação.

### 6. Contagem

- **Q718.** A contagem do produto de uso e consumo é a mesma tela. A diferença para menos é gravada como uso
  (`utilizacao`, com o motivo da contagem na observação); a diferença para mais continua `ajuste`. Para os outros
  tipos a contagem não muda.

### 7. Estoque e valor

- **Q720.** A tela Estoque ganha a aba "Uso e consumo", ao lado de "Tudo" e "Precisa repor": produto, loja, saldo,
  mínimo e máximo, sem coluna de custo nem de valor e sem total em dinheiro. As duas abas de hoje não mudam de número.
- O uso e consumo fica fora de todo total em dinheiro: valor do estoque, folha impressa, aba Estoque das
  Estatísticas, "Estoque e resultado" e a prévia do custo médio. Também não gera o aviso "com saldo e sem custo".
- **Q723.** A ficha do produto de uso e consumo mostra "Compras deste material": as linhas de nota ligadas a ele
  (data, fornecedor, quantidade, valor) e o total dos últimos 12 meses. É onde se vê quanto se gastou com cada coisa.
  Quem vê: Dono, Gerente geral, Financeiro, Fiscal, Administrativo e o Gestor da loja. Para Vendedor e Caixa o
  quadro não aparece e a API não devolve os valores.


### 8. Quem pode

- **Q721.** Chave nova, "Registrar uso de material". Vale como as outras chaves: Dono e Gerente geral sempre; Gestor
  na loja dele; Vendedor e Administrativo só com a chave marcada na Equipe; Caixa, Financeiro e Fiscal não.
- Escolher o produto na linha da nota é de quem já lança a nota. Criar produto de uso e consumo segue a chave
  "Cadastrar e editar produto".

### 9. API

- Produto: o campo `kind` entra e sai (`venda`, `materia_prima`, `uso_consumo`). `is_supply` continua na resposta,
  derivado, e continua aceito na entrada quando `kind` não vem (verdadeiro vira `materia_prima`). A lista aceita
  `?kind=`.
- `POST /api/v1/emporio/stock/usage`: `establishment_id`, `emporio_product_id`, `base_unit`, `quantity`, `notes`
  opcional. Resposta igual à da perda (a linha de saldo). Recusas com `field` `quantity` e `emporio_product_id`.
- Lançar nota: o item de despesa passa a aceitar `emporio_product_id` e `presentation_id`. Produto que não é de uso
  e consumo numa linha de despesa, ou de uso e consumo numa linha que entra na compra, é recusado no campo do item.
- `/docs/api` acompanha as três mudanças.

### 10. Banco

Uma migração, só aditiva:

- enum `EmporioProductKind` e a coluna `EmporioProduct.kind`, com o preenchimento a partir de `is_supply`;
- `StockMovement.received_invoice_item_id`, nula, para ligar a entrada ao item da nota e cancelá-la junto;
- **Q722.** nenhum campo de quantidade ou de saldo: o saldo continua sendo a soma dos movimentos.

A chave nova não pede coluna se as chaves do usuário forem texto livre; quem constrói confere.

### 11. Manual, roteiros e textos

- O Manual ganha a parte "Tipo de produto e material de uso e consumo", e os trechos que dizem "insumo" passam a
  dizer "matéria-prima". As figuras do formulário de produto e da linha da nota são refeitas.
- Roteiro de navegador novo para o caminho inteiro: cadastrar o material, lançar a nota com o produto, ver o saldo,
  registrar uso, contar, e conferir que ele não aparece no Vender.
- A rotina `npm run textos-defasados` fecha a entrega.

## Escolhas minhas, para o usuário conferir

- **Q711.** Um produto que já teve compra ou venda não vira uso e consumo: renomeia-se o antigo, arquiva-se e
  cadastra-se o material. Com saldo só de estoque inicial ou de contagem, a troca é aceita.
- **Q714.** O material entra no estoque ao lançar a nota, mesmo que ainda não tenha chegado; e só a linha "Uso e
  consumo" aceita produto ("Outra despesa" não).
- **Q719 e Q713.** Sem "Registrar perda", sem transferência, sem produção e sem compra pela tela de Compras para o
  uso e consumo.
- **Q721.** Chave própria para registrar uso, em vez de usar a chave da contagem ou a da perda.
- **Q723.** "Compras deste material" na ficha, com o total de 12 meses, escondido de Vendedor e Caixa.
- **Q724.** Material comprado sem nota eletrônica, e o que chega como brinde: o dinheiro entra como hoje (conta a
  pagar avulsa) e o estoque entra pela contagem ou pelo estoque inicial. Não há um botão "Registrar entrada".
- **Q725.** Sacola, copo e saco da regra "vendeu, pagou" não são uso e consumo: ficam como Matéria-prima.
- **Q727.** O uso e consumo não vai para a Lista de compras nesta entrega.

## O que fica com quem constrói

- Como centralizar os filtros por tipo (hoje há `NAO_E_MAQUINA` num lugar só; o tipo merece o mesmo).
- A frase de cada recusa e de cada linha de apoio, no tom das que existem.

- O desenho da vista "Uso e consumo" do Estoque dentro do kit de telas.

## Como se prova

- Suíte nova escrita deste desenho: os três tipos em cada linha da tabela da seção 2, nos dois lados (lista e
  recusa); a nota com produto entra no estoque e volta; o uso e a contagem; a migração do insumo.
- Prova de que nada mudou para os dados de hoje: o valor do estoque, o quadro do Resultado e a DRE do cenário de
  demonstração iguais antes e depois.
- Travas vistas falhando antes de passar. Roteiro de navegador, suíte inteira e rodada completa dos roteiros.
- Migração: Docker local, ensaio em produção com ROLLBACK e só então o Neon, cada passo com autorização.
