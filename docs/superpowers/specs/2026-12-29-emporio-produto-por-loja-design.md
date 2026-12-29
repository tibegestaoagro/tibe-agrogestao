# Meu Empório: produto por loja (desenho)

- Data: 2026-12-29. Decisões novas: Q638 a Q648.
- Origem: pedido 7 da reunião de 28/12 (desenho `2026-12-28-emporio-ajustes-28-12-design.md`, seção 8), cobrado
  de novo na reunião de 29/12. O usuário prometeu a entrega para 30/12.
- Estado: aprovado pelo usuário em 29/12 e executado (plano `../plans/2026-12-29-emporio-produto-por-loja.md`).
- Plano seguinte: segmento do produto (`2026-12-29-emporio-ajustes-29-12-design.md`, seção 10), que reaproveita
  a seleção em lote desta entrega.

## 1. Por que existe

A conta da cliente tem várias lojas, e quase todo produto só tem uso em uma ou duas. Hoje o produto não tem
ligação nenhuma com loja: só o preço e o saldo são por loja. Por isso:

1. A ficha do produto mostra todas as lojas em "Estoque por loja" e em "Preço por loja" ("a perder de vista").
2. A tela Estoque de cada loja lista todos os produtos, mesmo os que nunca passaram por ela.
3. No Vender e no orçamento, a busca oferece todos os produtos, e o que não tem preço aparece como
   "(sem preço nesta loja)".

A cliente pediu para definir no cadastro onde cada produto é vendido ou usado. Vale para produto de venda e
para insumo ("às vezes só um depósito usa").

## 2. O que entra e o que não entra

Entra:

- o produto passa a ter "Lojas deste produto": todas, ou só as marcadas;
- as telas de consulta e de venda mostram o produto só nessas lojas;
- marcar vários produtos de uma vez na lista de Produtos, e filtrar a lista por loja.

Não entra (decisão do usuário ou fora do pedido):

- recusar no servidor venda, orçamento, compra, nota ou transferência fora das lojas do produto. A lista só
  esconde;
- preencher as lojas a partir do uso (preço ou estoque existente). Todos começam em todas as lojas;
- tipo do produto (venda, matéria-prima, uso e consumo) e orçamentos reais como histórico de venda;
- segmento do produto (plano seguinte);
- máquinas usadas, que já são de uma loja só;
- escrever qualquer dado na conta da cliente pelo agente. Quem marca é a cliente, pelas telas.

O que faria a entrega falhar mesmo funcionando:

- estoque escondido: mercadoria numa loja que nenhuma tela mostra;
- produto que some de uma tela sem a pessoa entender por quê, e ela cadastra outro igual;
- marcar em lote travar inteiro por causa de um produto.

## 3. Abordagens

| | abordagem | troca |
|---|---|---|
| A | A lista esconde. Escrita continua livre | Cabe no prazo; não protege contra lançar na loja errada |
| B | A lista esconde e o servidor recusa escrever fora das lojas | Protege mais; mexe em ações de dinheiro e pode travar orçamento antigo e entrada de nota real |
| C | Automático: a ficha esconde loja sem preço e sem estoque | Sem cadastro; ninguém define onde vende, e o Vender continua oferecendo tudo |

Escolhida pelo usuário: **A**. A B fica como possível evolução, depois de a cliente usar a lista.

## 4. Como funciona hoje

- `EmporioProduct` não tem relação com `Establishment`. `PresentationPrice` e `StockLimit` são por loja.
- Ficha (`produtos/[id]/page.tsx`): "Estoque por loja" vem de `saldoDoProdutoAction`, e "Preço por loja" de
  `lerProdutoEmporioAction`. Os dois montam uma linha para cada loja que a pessoa enxerga.
- `montarLinhasDeEstoque` (`emporio-estoque.ts`) faz uma linha para cada loja e cada produto que não é
  máquina. Ela alimenta `saldoDaLojaAction`, `saldoDoProdutoAction`, `estoqueConsolidadoAction`,
  `precisaReporAction` (Estoque, Início e Meu dia) e o resultado do estoque.
- `carregarCatalogoDeVenda` (`_components/catalogo-venda.ts`) entrega ao Vender, ao orçamento e à troca todos
  os produtos ativos que não são insumo. A loja é escolhida no navegador, e a busca é feita lá
  (`venda-campos-itens.tsx`, `produtoCasaBusca` e `apresentacaoDoCodigo` em `venda-estado.ts`).
- `itensDeEtiqueta` (`produtos/etiquetas/_dados.ts`) lista toda apresentação ativa de produto que não é insumo.
- A lista de Produtos (`produtos/page.tsx`, `listarProdutosEmporioAction`) filtra por texto e espécie. Não tem
  filtro de loja nem caixinha de seleção. Ela é paginada, 20 por página.
- `criarEstabelecimentoAction` não cria nada por produto.

## 5. Decisões (Q638 a Q648)

- **Q638, modelo.** Tabela de ligação nova entre produto do Empório e loja, com `tenant_id`, par único, e
  apagada em cascata com o produto ou com a loja. Entra em `TENANT_SCOPED_MODELS`. Produto sem nenhuma linha
  vale em todas as lojas. Produto com linhas vale só nelas. A migração não grava linha: todo produto começa em
  todas as lojas, e nada muda de tela no dia da publicação.
- **Q639, uma regra só.** "O produto vale na loja" quando ele não tem linha, ou tem a linha daquela loja. A
  regra fica em um arquivo de `src/lib/emporio/`, e toda leitura da Q640 usa esse arquivo. Loja arquivada não
  conta como loja: se todas as lojas marcadas de um produto estão arquivadas, ele não vale em loja ativa
  nenhuma, e a ficha diz isso (frase na seção 7).
- **Q640, a lista só esconde.** Passam a mostrar o produto só nas lojas em que ele vale:
  1. ficha do produto: "Estoque por loja" e "Preço por loja";
  2. tela Estoque: aba Tudo de uma loja, visão consolidada e Precisa repor (também no Início e no Meu dia);
  3. Vender, orçamento e troca: a busca e o leitor de código;
  4. etiquetas;
  5. lista de Produtos, quando o filtro de loja está ligado.

  Nenhuma ação de escrita muda: venda, orçamento, compra, nota recebida, transferência, lista de compra,
  produção, conversão, estoque inicial, contagem, perda, limites e peça na ficha da máquina aceitam qualquer
  loja, como hoje. As listas de escolha de produto da compra, da nota e da transferência continuam com todos os
  produtos, para ninguém cadastrar um produto repetido por não achá-lo.
- **Q641, estoque nunca fica escondido.** Como a entrada continua livre, uma loja fora da lista pode ganhar
  saldo. O par loja e produto com saldo diferente de zero aparece sempre na ficha e na tela Estoque, com a
  marca "Fora das lojas do produto". Par fora da lista nunca pede reposição. A soma do consolidado não muda,
  porque o par escondido tem saldo zero. "Zero" aqui é total, avulso e lacrados: um par com lacrado e avulso
  que se anulam continua à vista, marcado (achado do juiz final).

  Consequência aceita: estoque inicial, contagem, perda, limites e produção são lançados pelos cartões de
  "Estoque por loja" da ficha, e loja fora da lista sem saldo não tem cartão. Para lançar nela, a pessoa
  inclui a loja no produto primeiro. A ficha diz isso embaixo dos cartões (frase na seção 7). Quando a
  ficha não tem loja nenhuma para mostrar, as duas seções trocam o "Nenhuma loja cadastrada" de hoje pela
  frase do caso: lojas marcadas arquivadas, ou produto que não é das lojas de quem está olhando.
- **Q642, tirar loja com saldo é recusado** (decisão do usuário). Se o produto tem saldo diferente de zero numa
  loja, tirar essa loja da lista é recusado, com a quantidade e o que fazer. A recusa olha só o total: com
  lacrado e avulso que se anulam, a loja sai e o par fica à vista pela Q641. Mercadoria a caminho (compra não
  recebida, transferência em trânsito) não impede: quando chegar, vale a Q641. Só loja ativa é conferida:
  loja arquivada com saldo já fica fora das telas hoje, e isso não muda.
- **Q643, no cadastro.** O formulário de produto novo e a ficha ganham o campo "Lojas deste produto", com duas
  opções: "Todas as lojas" (padrão) e "Só estas", com uma caixinha por loja ativa. "Só estas" exige pelo menos
  uma loja. Marcar todas as lojas uma a uma em "Só estas" continua sendo lista: a diferença aparece quando
  nasce uma loja nova. Na ficha, o campo fica em Dados comerciais, com painel próprio de edição. Produto
  criado pela nota recebida ou trazido da fazenda nasce em todas as lojas.
- **Q644, em lote.** A lista de Produtos ganha uma caixinha por linha, uma no cabeçalho (marca a página) e,
  quando o filtro tem mais de uma página, a opção de marcar todos os produtos do filtro. Com algum marcado,
  aparece a barra "N marcados" com a ação "Definir lojas", que abre o mesmo campo da Q643 e substitui a lista
  de lojas de todos os marcados. Cada produto é gravado por si: os que passam são atualizados, e os recusados
  pela Q642 ficam como estavam e são listados na resposta, com a loja e a quantidade. A barra de seleção é
  feita para receber outras ações: o segmento (Q635) acrescenta "Definir segmentos" nela.
- **Q645, lista de Produtos.** Filtro "Loja" na URL, com "Todas as lojas" e cada loja ativa que a pessoa
  enxerga: escolhida uma loja, ficam os produtos que valem nela. Coluna nova "Lojas": "Todas", os nomes quando
  são até duas, ou "N lojas".
- **Q646, Vender e orçamento.** Com a loja escolhida, a busca só oferece o produto que vale nela. Dois avisos
  evitam que a pessoa ache que o produto não existe: o leitor de código que acha um produto de outra loja diz
  o nome dele e a loja; a busca por texto que deixou produtos de fora diz quantos. Item que já está na venda
  ou no orçamento em edição fica (regra `manter` de hoje). Trocar a loja com itens na tela não remove nem
  trava item: continua valendo só a regra de preço de hoje.
- **Q647, quem altera, e o histórico.** Altera as lojas de um produto quem já pode editar o produto e enxerga
  todas as lojas ativas da conta. Quem enxerga só parte das lojas vê o campo sem edição, e produto novo criado
  por essa pessoa nasce em todas as lojas. Motivo: quem não vê uma loja não decide por ela. Toda mudança
  entra no histórico do Empório, com a lista de antes e a de depois.
- **Q648, loja nova, preço e limite.** Loja nova vale sozinha para os produtos em "Todas as lojas", e não
  entra nos produtos restritos. Arquivar loja não muda lista nenhuma. Ao salvar, a lista gravada é exatamente
  a enviada: como loja arquivada não pode ser marcada, a linha dela sai nesse momento, e reativar a loja
  depois não a devolve ao produto. Preço e limite de estoque de uma loja desmarcada ficam guardados e somem
  da tela; se a loja voltar para a lista, eles voltam.

## 6. Contratos

Campos em snake_case, como o resto da API. Extensões aditivas, a documentar em `/docs/api`.

- **Rota nova:** `PUT /api/v1/emporio/products/stores`, corpo `{ product_ids: string[], store_ids: string[] | null }`.
  `store_ids` nulo quer dizer todas as lojas. Serve à ficha (um id) e ao lote. Até 500 produtos por chamada.
  Resposta 200: `{ changed: string[], refused: Recusado[] }`, onde `Recusado` tem `emporio_product_id`,
  `product_name`, `establishment_id`, `establishment_name`, `balance` e `base_unit`. Produto que já está com a
  lista pedida não entra em nenhuma das duas listas.
- **Recusas da rota nova**, todas com o campo:

  | caso | status | campo |
  |---|---|---|
  | `store_ids` é lista vazia | 422 | `store_ids` |
  | loja de outro tenant, inexistente ou arquivada | 404 | `store_ids` |
  | produto de outro tenant ou inexistente | 404 | `product_ids` |
  | algum produto é máquina usada | 422 | `product_ids` |
  | lista de produtos vazia ou acima do limite | 422 | `product_ids` |
  | quem pede não edita produto, ou não enxerga todas as lojas | 403 | nenhum |

  Produto recusado pela Q642 não é erro da chamada: vai em `refused`.
- `POST /api/v1/emporio/products` aceita `store_ids` (ausente ou nulo: todas). Enviado por quem não pode
  alterar (Q647): 403 no campo `store_ids`. Loja com saldo não existe na criação.
- `GET /products` e `GET /products/[id]`: cada produto ganha `all_stores: boolean` e
  `stores: { id: string, name: string }[]` (vazio quando `all_stores`). `GET /products` aceita
  `establishment_id`, que devolve só os produtos que valem na loja; loja fora do alcance de quem pede: 404.
- `GET /products/[id]`: `prices` só traz as lojas em que o produto vale.
- `StockLine` ganha `outside_product_stores: boolean`. `/stock`, `/products/[id]/stock`, `/stock/consolidated`
  e `/stock/restock` deixam de devolver o par fora da lista com saldo zero.
- O catálogo de venda continua levando ao navegador todos os produtos de hoje, e cada um ganha a lista das
  lojas em que vale (nulo: todas). Esconder é do navegador, porque é ele que sabe a loja escolhida e precisa
  do produto de outra loja para dar os dois avisos da Q646.

## 7. Frases exatas

| onde | frase |
|---|---|
| rótulo do campo | Lojas deste produto |
| opções | Todas as lojas / Só estas |
| dica do campo | Em Todas as lojas, uma loja nova entra sozinha. |
| nenhuma loja marcada | Marque pelo menos uma loja, ou escolha Todas as lojas. |
| tirar loja com saldo (ficha) | A loja {loja} ainda tem {quantidade} de {produto}. Transfira ou ajuste o estoque antes de tirar a loja. |
| lote, sucesso | {n} produtos atualizados. (singular: 1 produto atualizado.) |
| lote, recusados | Ficaram como estavam, porque ainda têm estoque na loja que saiu: |
| lote, cada recusado | {produto}: {quantidade} em {loja} |
| sem poder alterar | Só quem enxerga todas as lojas muda as lojas de um produto. |
| marca no estoque e na ficha | Fora das lojas do produto |
| lojas marcadas todas arquivadas | As lojas marcadas estão arquivadas. Este produto não aparece em nenhuma loja. |
| produto de lojas que a pessoa não acessa | Este produto não é das lojas que você acessa. |
| ficha, embaixo de "Estoque por loja", produto restrito, só para quem pode mudar as lojas | Para lançar estoque em outra loja, inclua a loja em Lojas deste produto. |
| Vender, leitor de código | {produto} não é vendido na loja {loja}. Para vender aqui, inclua a loja no cadastro do produto. |
| Vender, busca por texto | 1 produto com esse nome é de outra loja. (plural: {n} produtos com esse nome são de outras lojas.) |
| barra do lote | {n} marcados / Definir lojas (o painel abre em Só estas, sem loja marcada: salvar sem escolher não tira a restrição de ninguém) |
| coluna da lista | Lojas |

`{quantidade}` usa o formato de quantidade com unidade que a tela Estoque já usa.

## 8. Migração e prova

- Uma tabela nova, sem dado. Entra em `TENANT_SCOPED_MODELS`; `npm run test:isolation` e `npm run test:drift`
  cobrem. Ensaio em produção com ROLLBACK antes de aplicar, e aplicação só com autorização do usuário.
- Suíte nova, `test:m287` (texto impresso: Módulo 39, produto por loja), escrita da spec:
  - dois tenants: um não lê nem altera as lojas do produto do outro, e não marca loja do outro;
  - sem linha vale em todas; definir; voltar a todas; loja nova (Q648);
  - cada recusa da tabela da seção 6;
  - Q642 com um produto e com lote misto (uns passam, outros ficam em `refused`);
  - cada leitura da Q640 com um produto restrito: ficha, estoque da loja, consolidado, repor, catálogo de
    venda, etiquetas e lista com filtro;
  - Q641: loja fora da lista com saldo aparece marcada e não pede reposição;
  - Q647: quem enxerga parte das lojas recebe 403; o histórico guarda antes e depois.
- Roteiro de navegador novo, `emporio-produto-por-loja`: marcar no produto novo e na ficha, marcar em lote
  com um recusado, filtrar a lista, conferir a ficha, a tela Estoque e o Vender (busca, leitor de código e os
  dois avisos), e a recusa com saldo.
- Prova nos dois sentidos: desfazer o filtro de uma leitura e ver a suíte falhar; desfazer a recusa da Q642 e
  ver falhar.
- No fim: `npm run textos-defasados`, todos os roteiros `emporio-*`, `fiscal:matriz` e
  `administrativo:matriz` (não há rota GET nova, então as contagens não mudam), suíte inteira e juiz.

## 9. Pontos de atenção para quem constrói

- `montarLinhasDeEstoque` também é chamada para um par só, pelo `saldoAtual` de `emporio-estoque.ts`, que
  serve ao estoque inicial e à contagem e devolve "Produto não encontrado" sem a linha. Essa leitura
  interna não pode ser filtrada, para nenhum chamador: ela precisa da linha mesmo com saldo zero.
- A ficha da máquina (`lerPecas`) cruza todos os produtos com `saldoDaLojaAction`. Confira que produto sem
  linha continua tratado como saldo zero.
- O resultado do estoque soma por saldo: par com saldo zero não contribui, então ele não muda.
- A busca do Vender é no navegador. O arquivo `venda-estado.ts` não pode importar módulo que arraste o banco.
- A conferência 19 do `npm run check` exige `registrarNoHistorico` na action nova. A 23 reprova lista que
  cresce dentro de `<SelectItem>`: se ela reprovar o filtro de loja, use `EscolhaComBusca`.
- Nomes de loja, de pessoa e números da conta da cliente não entram em arquivo versionado: o repositório é
  público. Cenário e roteiro usam lojas de teste.

Fica a critério de quem constrói: nome da tabela e dos arquivos, desenho da barra de seleção e do painel, e
como a página entrega ao navegador os ids do filtro para "marcar todos".
