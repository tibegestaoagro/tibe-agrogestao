# Empório: máquinas e implementos usados, etapa 1 (custo individual na venda)

Data: 2026-12-22. Estado: desenho para aprovação do usuário.
Base: a avaliação [2026-12-21-emporio-maquinas-usadas-avaliacao.md](2026-12-21-emporio-maquinas-usadas-avaliacao.md)
(abordagem A) e as respostas da Agromax às perguntas 1 a 10, recebidas em 22/12. O documento
das respostas fica fora do git (`docs/ajustes-21122026/gestao-de-maquias/perguntas/`), porque o
repositório é público. As perguntas 11 a 17 (contabilidade) a Agromax deixou para nós decidirmos
"por hora": as decisões estão na seção 4 e são reversíveis.

## 1. Intenção

A Agromax compra máquinas e implementos usados, reforma e revende. Hoje o custo de cada máquina se
perde: a compra entra como mercadoria, as peças da reforma saem do estoque sem destino, e o serviço
de oficina vira despesa do mês. Na venda, o CMV sai errado e a margem de cada máquina não existe.

O que a Agromax pediu nesta etapa (resposta 1): **o custo certo na venda de cada máquina.** A central
de máquinas (capital parado, dias em estoque, previsto contra realizado) e a simulação de preço
ficam para depois.

**Sucesso:** vendida a máquina, o Resultado e a DRE mostram como custo dela exatamente a compra, o
frete e a reforma que foram lançados na ficha, nem um centavo a mais (nada contado duas vezes) nem a
menos; e a ficha mostra a margem da máquina.

## 2. Respostas da Agromax (22/12) e o que cada uma decide

| # | resposta | decide |
|---|---|---|
| 1 | só o custo certo na venda | etapa 1 só: sem central, sem simulação |
| 2 | mão de obra da casa e de oficina de fora; a da casa não entra no custo | só o serviço de fora vira custo; nada de horas |
| 3 | peça sai do estoque OU é comprada direto para a máquina | duas origens de custo: saída de estoque e conta a pagar |
| 4 | a máquina fica sempre na mesma empresa e loja | transferência de máquina é recusada; custo por empresa (A03) não entra |
| 5 | volume ainda desconhecido | a máquina fica fora das listas comuns do catálogo, por segurança |
| 6 | vende pelo Vender e por orçamento | os dois caminhos usam a mesma regra de custo |
| 7 | há compra de máquina recebendo outra na troca | resolvido com o que existe (seção 5.6), sem fluxo novo |
| 8 | às vezes financiada, parcelada ou com bem na entrada | formas de pagamento atuais; o bem na entrada é a troca |
| 9 | querem anexar fotos e documentos | anexos na ficha, no Vercel Blob (decisão do usuário, 22/12) |
| 10 | máquina não é desmontada | sem fluxo inverso |

## 3. Metas, não metas e antimetas

**Metas**
- Ficha individual da máquina, com código próprio, dados, situação e anexos.
- Custo acumulado = custo da entrada + custos da reforma lançados na ficha, sempre calculado.
- Venda (Vender e orçamento) grava como custo do item o custo acumulado da máquina.
- Margem da máquina vendida visível na ficha.
- Nenhum custo contado duas vezes (DRE como despesa e CMV na venda).

**Não metas (ficam para depois)**
- Central de máquinas, previsto contra realizado, custo final estimado.
- Simulação de preço, markup, preço mínimo.
- Transferência de máquina entre lojas ou empresas.
- Devolução e troca de venda com máquina.
- Valor realizável líquido com provisão.
- Importação de máquinas em lote; custo a partir de XML de serviço.

**Antimetas (se acontecer, falhou mesmo funcionando)**
- O serviço de oficina aparecer na DRE como despesa E no CMV da máquina vendida.
- Mexer em `src/lib/emporio/custo-medio.ts` (função pura usada por venda, transferência, produção,
  relatórios e DRE).
- Gravar o custo acumulado numa coluna (invariante 2).
- Máquina aparecendo na lista de Produtos, nas etiquetas e nas sugestões de compra como se fosse
  mercadoria comum.
- Virar sistema de oficina (ordem de serviço, horas, agenda).

## 4. Decisões de contabilidade tomadas por nós (perguntas 11 a 17)

A Agromax deixou que escolhêssemos "por hora". Cada uma é reversível sem migração de dados.

- **Q527 (pergunta 11, o que é custo).** Custo específico por máquina (CPC 16). Entram: aquisição,
  frete da aquisição, peças (do estoque ou compradas direto), serviço de terceiros, pneus, pintura
  e outros gastos diretos de reforma. Ficam fora, como despesa do período e pelo financeiro de
  sempre: administrativo, juros, comissão de venda e mão de obra da casa. Na ficha só se lança o
  que é custo; o que é despesa do período nunca passa pela ficha.
- **Q528 (pergunta 12, impostos).** O custo é o valor pago (nota ou conta), sem separar crédito de
  ICMS, IPI ou ST. A maior parte das máquinas usadas vem de pessoa física, sem crédito.
- **Q529 (pergunta 13, valor realizável).** Sem provisão. A ficha e a lista avisam quando o custo
  acumulado passa do preço de venda da loja.
- **Q530 (pergunta 14, comissão e financiamento).** Só a classificação no centro de custo, como
  hoje. Sem rateio por máquina.
- **Q531 (pergunta 15, compra de pessoa física).** A compra da máquina de produtor ou pessoa física
  entra como compra normal (fornecedor com CPF), pela ficha ou pelas Notas recebidas.
- **Q532 (pergunta 16, tributo na venda).** A mesma regra variável do Resultado que vale para as
  outras vendas. Sem regime por máquina.
- **Q533 (pergunta 17, período fechado).** A pessoa informa a data do custo (padrão hoje, nunca
  futura). Lançar, ligar ou desfazer custo com data em mês fechado é recusado, **por uma guarda
  própria da ficha**: o centro novo fica fora das linhas da DRE, então
  `efeitosEconomicosDosLancamentos` devolve vazio para ele e a guarda comum não recusaria nada.

### Decisões do usuário (22/12) e as tomadas depois da leitura de construtor

- **Q534 (usuário).** Existe a entrada "máquina que já era nossa": custo informado, sem conta a
  pagar (5.3).
- **Q535 (usuário).** Conta já lançada (Notas recebidas ou A pagar) pode ser ligada à máquina (5.4).
- **Q536 (nossa, apresentada ao usuário).** O custo acompanha o valor atual da conta. Depois da
  venda, corrigir ou cancelar a conta ligada, ou cancelar a compra da máquina, é recusado. A conta
  que chega depois da venda entra como despesa comum, fora da ficha.
- **Q537 (nossa, apresentada ao usuário).** Só vende máquina com a entrada lançada e recebida e com a
  situação "Disponível". Vale mesmo em loja que permite estoque negativo.
- **Q538 (nossa, apresentada ao usuário).** O centro "Estoque de máquinas usadas" só é usado pela
  ficha. Nenhuma outra tela o oferece e o servidor o recusa: escolhido à mão, o custo sairia da DRE
  e nunca chegaria ao CMV.

## 5. O desenho (abordagem A, escolhida pelo usuário em 22/12)

### 5.1 A máquina é um produto de unidade única, com uma ficha

- Model novo **`EmporioUsedMachine`**, 1 para 1 com um `EmporioProduct` criado junto (unidade
  "unidade", uma apresentação "Unidade"). Campos: código, tipo (trator, colheitadeira,
  plantadeira, pulverizador, implemento, outro), marca, modelo, ano, série ou chassi, horímetro,
  loja (fixa, resposta 4), situação, data de entrada, observação, `archived_at`.
- **Código `MAQ-nnnnnn`**, sequencial por conta, gravado também no `internal_code` do produto (a
  busca do Vender já acha por código).
- **Situação**: `em_reforma` ou `disponivel`, escolhida pela pessoa. **"Vendida" é derivada**
  (existe venda não cancelada do produto e o saldo é zero), nunca gravada.
- **Preço de venda** é o `PresentationPrice` da loja da máquina (o mesmo que o Vender usa). A ficha
  edita esse preço; não existe "preço pretendido" separado.
- O nome do produto é montado da ficha (tipo, marca, modelo, ano), por exemplo
  "Trator MF 275 2010 (MAQ-000012)", para o cupom e a busca.

### 5.2 Fora do catálogo comum, dentro do Vender

- A máquina **não aparece** nas listas comuns de Produtos e de Estoque, nas etiquetas, nas
  sugestões de compra nem no limite de estoque. Ela tem a sua lista (5.7).
- A máquina **aparece** na busca do Vender e do orçamento (resposta 6), como qualquer item, com o
  código MAQ.
- Marca: o próprio vínculo com `EmporioUsedMachine`. Quem lista produto filtra por "não é máquina".
  Uma conferência nova no `npm run check` (ou suíte) lista os pontos que leem produto para não
  esquecer nenhum (ver 7).

### 5.3 Entrada da máquina (custo de aquisição): três caminhos

1. **Compra agora.** A ficha cria a máquina e, no mesmo passo, a compra dela pelo fluxo que já existe
   (`criarCompraAction` e o recebimento), com tudo o que ele pede: fornecedor, valor, frete, data da
   compra, forma de pagamento, de onde saiu o dinheiro, vencimento ou parcelas e a chave de
   repetição. A conta a pagar nasce no centro `mercadorias` (fora das linhas da DRE) e a entrada de
   estoque leva o `unit_cost` com a parte do frete.
2. **Aguardando a nota.** A máquina é cadastrada sem entrada, e a entrada vem pelas Notas recebidas,
   ligando o item da nota ao produto da máquina (Q531). A ficha mostra "Aguardando a nota" e, depois,
   "Entrada: compra nº X".
3. **Já era nossa (Q534).** Para a máquina que estava no pátio antes desta função: a pessoa informa a
   data e o custo de compra, e o servidor grava só a entrada de estoque `implantacao` com esse custo.
   Nada vai para o financeiro. A tela avisa, junto do campo, que não se soma reforma já lançada como
   despesa (ela já pesou no resultado do mês dela, e somá-la contaria duas vezes). Se a máquina já
   está no estoque como produto comum, o Manual manda zerar esse produto por contagem antes.
   Lançamentos antigos não são alterados.

- **Uma entrada só.** Uma segunda entrada, por qualquer dos três caminhos, é recusada no servidor. É
  a trava contra a compra lançada duas vezes (ficha e nota).
- **Custo de aquisição** = o custo da movimentação de entrada, lido dela, não copiado.
- Cancelar a compra de uma máquina não vendida volta a ficha para "Aguardando a nota"; de uma
  vendida, é recusado (Q536).
- **Cadastro por engano: Arquivar.** Só para máquina não vendida e sem custo de reforma ativo. Com
  compra, mesmo pendente, é recusado até a compra ser cancelada em Compras. Na "Já era nossa", a
  entrada informada é cancelada na mesma transação (mesmo em mês fechado: não mexe em dinheiro nem
  em resultado), e o Histórico registra. A arquivada sai da lista, do saldo e do capital a custo.

### 5.4 Custos da reforma: duas origens, cada uma uma vez só

Model novo **`EmporioUsedMachineCost`**: máquina, tipo (`peca_estoque`, `peca_comprada`, `servico`,
`pneu`, `pintura`, `outro`), descrição, data, quem lançou, `canceled_at`, o centro anterior da conta ligada (caminho 3) e
**exatamente uma** origem: `stock_movement_id` ou `financial_entry_id`, cada uma em no máximo uma
linha ativa. **A linha não guarda valor**: ele é lido da origem (quantidade x `unit_cost` da
movimentação, ou o valor atual da conta), então custo e conta nunca divergem (Q536).

1. **Peça do estoque** (resposta 3, primeira metade). Na ficha: produto, quantidade. O servidor
   grava, na mesma transação, a saída `utilizacao` na loja da máquina pelo custo vigente
   (`custoVigente`, sem mexer em `custo-medio.ts`, que já trata `utilizacao` como saída) e a linha
   de custo ligada a ela, com valor = quantidade x custo vigente. Nada vai para o financeiro.
2. **Peça comprada direto, serviço de oficina, pneu, pintura, outro** (respostas 2 e 3). Na ficha:
   fornecedor, descrição, valor, vencimento. O servidor cria a conta a pagar (`FinancialEntry`
   despesa, loja da máquina, o fornecedor) no **centro de sistema novo `estoque_maquinas_usadas`**,
   e a linha de custo ligada a ela. A conta é paga depois pelo A pagar, como qualquer outra.
   - O centro novo entra em `CHAVES_FORA_DAS_LINHAS` (`src/lib/emporio/entra-na-dre.ts`): a DRE não
     o conta como despesa. É o que impede o custo duplicado.
   - Nó de sistema novo, nome "Estoque de máquinas usadas", com a trava de nome (`nomeTravado`) e
     criado onde a estrutura cria os outros; a Agromax pode movê-lo, não renomeá-lo.
   - **Reclassificar** essa conta para outro centro no A pagar é recusado enquanto a linha de custo
     estiver ativa (senão viraria despesa E custo).
   - **O centro é exclusivo da ficha (Q538):** não aparece nas escolhas de centro (notas, A pagar,
     despesa fixa, regra variável, lançamento direto) e o servidor o recusa nelas. O ponto comum é
     `exigirFolhaAtiva` (`src/lib/actions/emporio-centros-de-custo.ts`).
3. **Ligar conta já lançada (Q535).** Para a peça ou o serviço que já entrou por Notas recebidas ou
   pelo A pagar. Na ficha, a pessoa busca a conta (fornecedor, número, valor) e a liga. O servidor
   troca o centro dela para `estoque_maquinas_usadas` e cria a linha de custo, na mesma transação.
   - Pode ligar conta em aberto ou já paga, da mesma loja, que seja despesa. Não pode: conta
     cancelada, de compra de mercadoria (essa peça está no estoque: usa-se o caminho 1), nascida de
     venda ou de despesa fixa, ou já ligada a uma máquina.
   - Como a conta sai da DRE do mês do vencimento dela, a guarda comum do período vale aqui: se esse
     mês está fechado, recusa.
   - Uma conta vai inteira para uma máquina. Nota parcelada: as parcelas são ligadas juntas. Nota que
     cobre duas máquinas é dividida em duas contas antes (rateio fica para depois).

**Custo acumulado** = custo de aquisição + soma das linhas não canceladas cuja origem também não foi
cancelada (movimentação com `canceled_at` nulo, conta com status diferente de `cancelled`). Juros e
multa pagos na conta não entram (Q527). Sempre
calculado, numa função pura nova e testada (por exemplo `src/lib/emporio/custo-da-maquina.ts`).

**Desfazer uma linha** (só antes da venda): peça do estoque estorna a movimentação (volta ao
estoque); conta criada pela ficha, em aberto, é cancelada junto, e já paga é recusada ("estorne o
pagamento no A pagar antes"); conta ligada (caminho 3) só se desliga e volta ao centro anterior, sem
ser cancelada.

### 5.5 Venda pelo custo individual

- Em `planejarBaixa` (`src/lib/actions/emporio-vendas.ts`), onde hoje o custo vem de `custoMedio` ou
  `custoVigente`: **se o produto é máquina, o custo é o custo acumulado**. É o único ponto da venda
  que muda. Vender e faturar orçamento passam por ali (`prepararVenda` chama `orcamentoAFaturar`).
- Quantidade da máquina na venda é sempre 1. **Recusas próprias da máquina** (Q537), sem depender do
  saldo, porque a loja com `allow_negative_stock` não recusa saldo zero: "Esta máquina já foi
  vendida", "Lance a entrada da máquina antes de vender" e "Marque a máquina como Disponível antes de
  vender". Orçamento pode ser feito em qualquer situação; as recusas valem ao faturar.
- Depois da venda: a ficha mostra a venda, o preço, o custo congelado no item e a margem; **lançar,
  ligar ou desfazer custo é recusado**, e também corrigir o valor ou cancelar as contas ligadas
  (Q536). Pagar a conta continua livre.
- Cancelar a venda, se o fluxo existente permitir, devolve a máquina ao estoque e reabre a ficha.
- **Devolução e troca** de venda com máquina: recusadas nesta etapa, com mensagem clara. A
  **edição** da venda passa pela mesma `planejarBaixa` e mantém a regra; se o construtor achar
  caminho em que a edição reescreva o custo de uma máquina já baixada, recusa também.
- **Transferência** de máquina: recusada em `enviarTransferenciaAction` (resposta 4).
- O acréscimo e o desconto do Vender (Q520 a Q523) valem para a máquina como para qualquer item.

### 5.6 Troca (resposta 7): sem fluxo novo

O cliente que compra uma máquina e dá outra como parte do pagamento:

1. A máquina do cliente entra como **Nova máquina**, com a compra tendo o cliente como fornecedor
   (cadastrado também como fornecedor, com o mesmo CPF ou CNPJ). Isso gera uma conta a pagar ao
   cliente.
2. A venda da máquina da Agromax é feita normalmente (Vender ou orçamento), com a parte da troca em
   fiado, gerando a conta a receber do cliente. Boleto não serve: a venda já grava o pagamento, e o
   título não aparece no Encontro de contas.
3. O **Encontro de contas** (`emporio-encontro.ts`, que já casa cliente e fornecedor pelo documento)
   abate uma da outra.

Vai para o Manual como passo a passo. Se a Agromax achar pesado, um atalho fica para depois.

### 5.7 Telas

- **Lista "Máquinas usadas"** no menu do Estoque: código, máquina, situação (Em reforma, Disponível,
  Vendida), dias desde a entrada, custo acumulado, preço de venda, aviso "custo acima do preço"
  (Q529), e no topo a quantidade e o capital a custo das não vendidas. Filtro por situação. Segue a
  loja do topo.
- **Ficha da máquina**: dados (editáveis até a venda, exceto a loja), anexos, situação, preço,
  entrada (a compra), lista de custos com a origem de cada um (link para a movimentação ou para a
  conta no A pagar), total, e depois da venda a venda e a margem. Ações: Lançar peça do estoque,
  Lançar custo com conta a pagar, Ligar conta já lançada, Desfazer (por linha), Mudar situação.
- Kit e receita de painel de escrita de sempre (`FormSheet`, `Field` com o nome da API,
  `useErrosDeFormulario`), cabeçalho padrão do Empório.

### 5.8 Anexos (resposta 9, Vercel Blob)

- Model novo **`EmporioUsedMachineAttachment`**: máquina, nome do arquivo, tipo MIME, tamanho, a
  chave ou URL do blob, quem enviou, quando, `deleted_at`.
- Fotos (JPEG, PNG, WEBP) e PDF, até 10 MB cada (ajustável), sem limite de quantidade nesta etapa.
- **Blob Store privado, em São Paulo (`gru1`)**, junto do app e do banco. Modo e região não mudam
  depois de criado. O usuário cria dois no painel da Vercel: `tibe-anexos` (produção) e
  `tibe-anexos-teste` (só desenvolvimento). Pacote `@vercel/blob` 2.3 ou mais novo.
- **Envio direto do navegador para o Blob**: a função da Vercel aceita só 4,5 MB por requisição. A
  rota do Tibé confere sessão, tenant, papel, tipo e tamanho e emite o token de envio. O aviso de
  conclusão da Vercel não alcança o `localhost`, então a tela confirma o envio numa segunda rota, que
  confere o arquivo no Blob e só então grava o anexo.
- **Leitura só por rota autenticada do Tibé**, que confere o tenant e transmite o arquivo. O caminho
  do blob nunca aparece na página.
- `BLOB_READ_WRITE_TOKEN` só no ambiente da Vercel e no `.env.local`, nunca no repositório (público).
  **Nunca usar `vercel env pull` aqui**: ele grava no `.env.local`, que guarda as URLs locais.
- Sem o token configurado, a ficha funciona e a parte de anexos avisa que está desligada. Assim o
  Blob não trava o resto da entrega.
- Apagar anexo: some da ficha e é apagado no Blob.

### 5.9 Papéis, histórico e período

- Quem pode cadastrar máquina e lançar custo: os mesmos papéis que lançam compra. Ver a lista e a
  ficha: quem vê o Estoque. Custo e margem seguem a regra de quem vê custo hoje.
- Toda escrita chama `registrarNoHistorico` (conferência do `npm run check`).
- Toda escrita que move dinheiro passa pela guarda do período (`guardaDoPeriodo` com os efeitos de
  `efeitosEconomicosDosLancamentos`), ou declara `semEfeitoNoPeriodo` com motivo, como as outras
  actions do Empório; a saída de peça segue o padrão de `registrarPerdaAction`.

## 6. Contrato e dados (para o construtor)

- Schema: 3 models novos (`EmporioUsedMachine`, `EmporioUsedMachineCost`,
  `EmporioUsedMachineAttachment`), todos com `tenant_id` e em `TENANT_SCOPED_MODELS`; valor novo
  `estoque_maquinas_usadas` em `EmporioCostCenterSystemKey`; os três apontam para loja ou produto, e
  o que apontar para `Property` (nenhum, previsto) entraria no `seed:demo`. Migração aplicada no
  Neon ANTES do push (invariante 3), com ensaio.
- O nó de sistema novo precisa existir nas contas que já têm a estrutura (a Da Mata): a migração ou
  a `garantirEstruturaDoEmporio` cria; o construtor decide e prova.
- Rotas `/api/v1/emporio/used-machines` (listar, criar, ler, editar, situação), `.../costs`
  (lançar, desfazer) e `.../attachments` (enviar, ler, apagar), finas sobre actions novas em
  `src/lib/actions/emporio-maquinas-usadas.ts`. Nomes de campo da API em snake_case, decididos aqui
  e iguais aos `id` dos `Field`: `machine_type`, `brand`, `model`, `year`, `serial`, `hour_meter`,
  `establishment_id`, `stage`, `notes`, `price`, `entry_mode` (`purchase`, `awaiting_invoice`,
  `owned`), `entry_date` e `entry_cost` (só em `owned`); compra: os mesmos nomes que
  `criarCompraAction` já usa, sem inventar outros; custo: `kind`, `description`, `occurred_at`,
  `amount`, `product_id`, `presentation_id`, `quantity`, `supplier_id`, `due_date`, e
  `financial_entry_id` ao ligar uma conta. `/docs/api` atualizado.
- Ordem de entrega: action, rota, tela (CLAUDE.md).
- Suítes novas a partir de `m245`: custo acumulado (função pura), venda pelo custo individual
  (Vender e orçamento), nada duplicado na DRE, os três caminhos de entrada, ligar e desligar conta,
  recusas (segunda entrada, transferência, devolução, custo depois da venda, reclassificar, centro
  escolhido à mão, venda sem entrada ou em reforma com `allow_negative_stock` ligado, mês fechado),
  isolamento entre contas e entre anexos. Roteiro de navegador novo
  `emporio-maquinas-usadas` com o fluxo inteiro, e o Manual (página nova e a troca da 5.6).

## 7. Riscos e o que o construtor confere

- **Listas que leem produto**: Produtos, Estoque, etiquetas, sugestão de compra, limites,
  relatórios (curva ABC, itens, equilíbrio de estoque). Cada uma decide se mostra máquina; o padrão
  é esconder, exceto Vender, orçamento, vendas e relatórios de venda.
- **`utilizacao` já usada pelo Vendeu, Pagou** (`src/lib/emporio/vendeu-pagou.ts`): conferir que a
  saída de peça para a máquina não aparece nas telas e somas dele.
- **Edição de venda** (`editarVendaAction`) e **troca** (`trocarAction`) reusam `prepararVenda`:
  provar que a máquina não é baixada duas vezes nem volta com outro custo.
- **Fechamento do mês**: confirmar se o retrato do período inclui valor de estoque e como a saída de
  peça entra nele.
- **Anexo de cliente em repositório público**: nenhuma URL de blob, token ou arquivo de teste com
  dado real no git.
- **Validação contra o mundo** (invariante 8): o roteiro no navegador e, depois do deploy, a Agromax
  lançando uma máquina real.

## 8. Abordagens consideradas

- **A. Ficha com lançamentos de custo (escolhida).** Reaproveita compra, venda, financeiro, DRE e
  centros de custo; muda um ponto da venda; não toca o custo médio.
- **B. Só marcar a saída de peças.** Não guarda ficha nem anexos e não tem onde pôr o serviço de
  oficina (resposta 2). Insuficiente.
- **C. Módulo de oficina completo.** Ordem de serviço, previsto contra realizado, central. A
  Agromax disse que não quer agora (resposta 1).
- **Variante descartada de A:** somar a reforma no cálculo do custo médio, com entradas de custo
  sem quantidade. Exigiria mexer em `custo-medio.ts`, usada pelo Empório inteiro.

## 9. Fica com o construtor

Layout fino das telas, nomes de componentes, a função pura do custo acumulado, onde exatamente
filtrar "não é máquina" em cada lista, a numeração das suítes e o recorte em tarefas do plano.
