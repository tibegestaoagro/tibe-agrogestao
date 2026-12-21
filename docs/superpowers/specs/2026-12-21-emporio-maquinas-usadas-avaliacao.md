# Empório: máquinas e implementos usados (avaliação técnica e rascunho de spec)

Data: 2026-12-21. Estado: rascunho para decisão, sem código e sem migração (Q514).
Origem: proposta da Agromax de 15/12 ("Gestão de Máquinas e Implementos Usados"), que ela
mesma marca como "para aprovação, avaliação técnica e validação contábil". O texto
original fica fora do git (repositório público); aqui só há o resumo.

## 1. O que a proposta pede

Cada máquina ou implemento usado, comprado para reformar e revender, vira um item
individual com código próprio (mesmo quando há outro igual em marca, modelo e ano). A
ficha guarda dados do equipamento (tipo, marca, modelo, ano, série, horímetro, empresa
dona, local, fornecedor, documentos, fotos) e uma situação (em reforma, disponível,
vendida). O custo é específico por máquina, exceção ao custo médio: compra, frete, peças
do estoque, serviços de terceiros e outros gastos diretos somam na ficha, e a venda baixa
exatamente esse custo (CMV individual). Despesas administrativas e juros ficam fora, como
despesa do período. Há ainda uma "central de máquinas" (quantidade, capital parado a
custo, dias em estoque, previsto versus realizado) e uma simulação de preço (tributo,
comissão, margem, markup, preço mínimo). Nada pode ser lançado em dobro, e não se quer um
centro de custo permanente por máquina nem um sistema de oficina.

## 2. Viabilidade

### 2.1 O que já existe e serve

- **Produto de unidade única.** `EmporioProduct` (`prisma/schema.prisma`) tem `base_unit`
  "unidade", `internal_code` único por conta (serve para o código MAQ-nnnnnn),
  `ProductPresentation` e `PresentationPrice` (preço por loja).
- **Estoque por movimentação, sem saldo gravado.** `StockMovement` (`establishment_id`,
  `unit_cost`, `purchase_id`, `sale_id`, `transfer_id`); saldo e custo vêm de
  `src/lib/emporio/custo-medio.ts` (`custoMedio`, `deltaDaLoja`), função pura.
- **Compra.** `EmporioPurchase` e `EmporioPurchaseItem` (`src/lib/actions/emporio-compras.ts`):
  frete rateado (`freight_share`), conta a pagar em `FinancialEntry`, entrada de estoque no
  recebimento. Notas recebidas: `EmporioReceivedInvoice*` (`emporio-notas.ts`).
- **Venda.** `EmporioSaleItem.unit_cost` congela o custo médio no momento da venda;
  `emporio-vendas.ts`. Devolução: `EmporioSaleReturn*` (`emporio-estornos.ts`).
- **Transferência entre lojas.** `StockTransfer` (`emporio-transferencias.ts`), já com a
  regra de custo por empresa (Entrega 7d, A03).
- **Peças usadas.** Saída por `StockMovement` do tipo `utilizacao` (`emporio-estoque.ts`),
  que já carrega o custo médio vigente no `unit_cost`. Hoje não aponta para nada que seja
  "uma máquina".
- **Resultado e DRE.** O CMV da DRE (`emporio-dre.ts`) soma `unit_cost` x `base_qty` dos
  itens vendidos. Se a máquina for item de venda com o custo certo, o CMV individual sai
  sem mexer na DRE.
- **Centros de custo.** `EmporioCostCenter` (com `system_key` e classificação) e o
  `ORDEM`/guarda de período: lançamento do Empório já exige centro de custo, e as actions
  de escrita de dinheiro já passam pela guarda do período.

### 2.2 O que falta

1. Um lugar para os dados individuais (série, horímetro, ano, situação, local, fotos,
   documentos). `EmporioProduct` não tem nada disso.
2. **Incorporar custo de reforma à máquina.** Hoje, despesa vai para centro de custo e DRE
   como despesa; peça sai do estoque como `utilizacao` sem destino. Falta o lançamento
   "este custo pertence à máquina X" e que ele deixe de ser despesa do período (senão
   conta duas vezes: uma na DRE como despesa, outra no CMV na venda).
3. Custo da máquina na venda: o `unit_cost` da venda precisa ser o custo acumulado, não o
   da última entrada.
4. Previsto versus realizado, tempo em reforma e dias em estoque (derivados de datas).
5. Tela da central e da ficha. Simulação de preço (conta simples, pode ser só cálculo na
   tela).
6. Impressão e histórico (`registrarNoHistorico`, exigido pelas conferências do `npm run check`).

### 2.3 Onde bate de frente com uma regra do projeto

- **Invariante 2 (saldo nunca gravado).** Fica de pé se o "custo acumulado" for sempre a
  soma de lançamentos de custo da máquina, e nunca um campo. A proposta diz "atualizar o
  custo acumulado": deve ser lido como derivado, não como coluna. Não há conflito se o
  desenho respeitar isso; há se alguém quiser uma coluna `custo_total` por performance.
- **Custo médio por empresa (A03, `custo-medio.ts`, `custos-da-loja.ts`).** A proposta pede
  exceção. Se a máquina fosse um produto compartilhado (por exemplo "Trator MF 275") com
  duas unidades, o médio misturaria as duas, que é justamente o que se quer evitar. A saída
  limpa: **um `EmporioProduct` por máquina, com saldo 0 ou 1**. Com uma única entrada e uma
  única saída, o custo médio ponderado é, por definição, o custo da entrada: a exceção
  nasce sem tocar na função pura. O problema é só que o custo de reforma entra depois da
  compra e precisa subir esse custo (ver abordagens).
- **Estoque movimentado por entrada com custo.** `custoMedio` refaz a média a cada entrada
  com custo. Reforma não é entrada de estoque. Somar reforma ao custo exigiria ou uma
  "entrada de custo com quantidade zero" (a função ignora `d === 0`: `if (d === 0) continue`), ou um
  ajuste de custo novo, ou ler o custo da máquina fora de `custo-medio.ts`. Mexer na
  função pura central do Empório é o ponto mais arriscado: ela é usada por venda,
  transferência, produção, relatórios e DRE.
- **Custo congelado nas vendas passadas nunca muda.** Compatível: a venda congela o custo
  acumulado na hora. Lançar custo depois da venda não pode reescrever o CMV (precisa
  travar lançamento em máquina vendida, ou tratar como ajuste de resultado).
- **Máquinas (Módulo 26, `Machine`, `MachineMaintenance`).** Outra coisa: maquinário
  próprio da fazenda, com manutenção e horas de uso, ligado a `Property`, fora do Empório.
  **Não reaproveitar o model.** Dá para copiar ideias de campo (série, horímetro, ano,
  tipo) mas misturar traria o ativo imobilizado da fazenda para dentro de estoque de
  revenda, com regras contábeis opostas (ativo versus estoque). Reaproveitar só, se for o
  caso, o padrão de tela e de foto/anexo.
- **Notas fiscais.** O XML de entrada traz o item da compra; para virar uma máquina é
  preciso criar o produto-máquina antes ou na hora do vínculo
  (`EmporioSupplierItemLink`).
- **Multi-tenant (invariante 1).** Model novo com `tenant_id` entra em `TENANT_SCOPED_MODELS`.
- **Regra no `actions` (invariante 6)** e **migração antes do push (invariante 3)**: valem
  como sempre.

## 3. Abordagens de desenho

### A. Máquina como produto de unidade única, mais ficha e lançamentos de custo (recomendada)

- Novo model `EmporioUsedMachine` (1 para 1 com um `EmporioProduct` criado junto, `base_unit`
  unidade, uma apresentação "Unidade"): código, tipo, marca/modelo/ano, série, horímetro,
  situação, empresa, local, data de aquisição, anexos, preço pretendido.
- Novo model `EmporioUsedMachineCost`: lançamentos de custo da máquina (tipo: aquisição,
  frete, peça, serviço, pneu, pintura, outro; valor; data; origem opcional: compra, item de
  nota, movimentação de estoque, lançamento financeiro; elegível ou não; previsto ou
  realizado). Custo acumulado = soma dos realizados elegíveis, calculado, nunca gravado.
- Compra: usa o fluxo de compra existente (a máquina entra como item de compra, uma
  unidade). O custo da aquisição e do frete vira o primeiro lançamento de custo.
- Peça do estoque: ao aplicar na máquina, a ação grava a saída `utilizacao` normal e um
  lançamento de custo ligado à movimentação, pelo custo vigente dela. Uma só origem, sem
  digitar duas vezes.
- Serviço terceirizado: a conta a pagar nasce no financeiro existente e o lançamento de
  custo da máquina aponta para ela, com centro de custo de estoque de máquinas (não
  despesa), para não cair na DRE como despesa.
- Venda: o item vendido da máquina grava `unit_cost` igual ao custo acumulado, em vez do
  médio. Isso é uma regra nova no ponto onde `emporio-vendas.ts` resolve o custo
  (`custoVigente`): "se o produto é máquina usada, usa o acumulado". Nada muda em
  `custo-medio.ts`.
- Estoque físico: o `StockMovement` de entrada leva `unit_cost` = custo da compra, e o
  saldo vira 0 na venda, como qualquer produto.
- Prós: reaproveita compra, nota, venda, transferência, devolução, DRE e centro de custo;
  não mexe na função pura do custo médio; o histórico fica completo; cresce para outros
  usados.
- Contras: cria um produto por máquina (o catálogo enche de itens de unidade única; precisa
  de filtro "máquinas usadas" para não poluir Vender e relatórios); devolução da venda
  precisa respeitar o custo acumulado; dois lugares guardam custo (movimentação de compra e
  lançamento de custo), e a venda lê o segundo.
- Tamanho: médio (2 models, 1 regra de custo na venda, ficha, central, vínculo de peça e de
  serviço). Em torno de uma entrega de tamanho comparável às entregas 4 a 7 do Empório.

### B. Só marcar custo em movimentações de estoque (mínimo)

- Cada máquina é um `EmporioProduct` comum (código em `internal_code`), sem model novo. As
  peças e serviços entram como `StockMovement` do tipo `utilizacao` com um vínculo novo
  (campo `used_machine_product_id` na movimentação) e o custo é a soma.
- Prós: quase nada de schema; reaproveita tudo.
- Contras: não guarda série, horímetro, situação, fotos; serviço terceirizado (que não é
  estoque) não tem onde ficar; sem previsto versus realizado; empurra para uma planilha o
  que a Agromax quer na tela. Atende o custo, não a gestão.
- Tamanho: pequeno, mas provavelmente insuficiente para a proposta.

### C. Módulo completo, com subledger de custo e ordem de serviço

- Ficha, ordem de reforma com itens previstos, apropriação automática de pagamentos,
  workflow de situação, avaliação de valor realizável líquido, fotos antes e depois, central
  completa e simulação com cenários.
- Prós: cobre tudo que a proposta sonha.
- Contras: é o "sistema de oficina completo" que a própria proposta diz não querer agora;
  muito mais superfície contábil sem validação ainda.
- Tamanho: grande.

### Recomendação

**A, em duas etapas**: primeiro a ficha com custo acumulado e a venda pelo custo individual
(o coração contábil), depois a central e a simulação. Motivos: o ponto de maior risco
contábil (custo individual na baixa) fica isolado em um lugar só, a função pura do custo
médio não é tocada, o fluxo financeiro e fiscal já existente é usado como está, e dá para
parar depois da etapa 1 se a contabilidade pedir outro critério. B é pouco para a
gestão pedida; C desrespeita o escopo da própria proposta.

## 4. Primeiro corte enxuto

Entra na primeira entrega:

1. Cadastro da máquina com código automático (MAQ-nnnnnn), campos essenciais (tipo,
   marca/modelo, ano, série, horímetro, local, empresa, fornecedor, data de compra),
   situação (em reforma, disponível, vendida) e preço pretendido. Foto e documento: só se o
   Empório já tiver o padrão de anexo; senão ficam para depois.
2. Compra da máquina pelo fluxo de compra existente, criando o produto-máquina de unidade
   única e o primeiro lançamento de custo (aquisição e frete).
3. Lançamentos de custo da reforma: peça do estoque (saída `utilizacao` mais lançamento
   ligados), serviço terceirizado e outros custos, cada um marcado como elegível ou despesa
   do período (despesa do período não entra no custo e segue para a DRE como hoje).
4. Custo acumulado calculado, com a memória (lista dos lançamentos e suas origens).
5. Venda pelo custo individual (CMV individual) e baixa da máquina; bloqueio de novo custo
   depois de vendida.
6. Lista simples ("máquinas") com código, situação, custo acumulado, dias em estoque e
   totais (quantidade, capital a custo, em reforma, disponíveis).

Fica para depois: previsto versus realizado e custo final estimado; simulação de preço e
markup; foto antes e depois; valor realizável líquido; transferência entre empresas com
custo de máquina; devolução de venda de máquina; outros tipos de usado; lançamento
automático a partir de XML de serviço; importação em lote. Fica fora: ordem de serviço,
agenda de oficina, mão de obra por hora.

## 5. Perguntas

Para a Agromax:

1. **Quanto da proposta é "custo" e quanto é "gestão"?** Se o essencial é só o custo certo
   na venda, a primeira entrega do item 4 basta. Se precisam da central e da simulação
   desde já, o tamanho sobe para o fim da etapa 2.
2. **Mão de obra de reforma é de funcionário da casa ou de terceiro?** Folha de
   funcionário não é conta a pagar avulsa: se for interna, precisamos de um jeito de
   apropriar horas ou um valor, o que muda o desenho (lançamento manual de custo, sem
   financeiro por trás).
3. **Peça que sai do estoque para a máquina vem sempre do estoque do Empório?** Se pode
   haver compra de peça direto para a máquina (sem passar pelo estoque), o lançamento de
   custo precisa aceitar compra e nota como origem, não só movimentação.
4. **A máquina fica sempre na mesma empresa e loja, ou circula entre empresas do grupo?**
   Se circula, a transferência precisa carregar o custo acumulado, e a regra de custo por
   empresa (A03) entra no desenho, o que empurra o tamanho para cima.
5. **Quantas máquinas por mês e quantas ativas ao mesmo tempo?** Define se uma lista
   simples basta e se o catálogo de produtos precisa esconder as máquinas.
6. **Como a máquina é vendida hoje (pela tela Vender, orçamento, pedido)?** Se é por
   orçamento com negociação de preço, o custo individual precisa aparecer no orçamento.
7. **Máquina comprada com troca (parte do pagamento em outra máquina)?** Se sim, é o caso
   de permuta e entra um fluxo à parte.
8. **A venda é financiada ou parcelada com entrada em outro bem?** Define quanto da venda
   usa a forma de pagamento comum.
9. **Onde as fotos e os documentos precisam ficar, e quem consulta?** Define se anexo entra
   já, ou fica para depois.
10. **Máquina que não vende e é desmontada (peças viram estoque)?** Se acontece, é fluxo
    inverso (a máquina vira peças) e precisa de decisão própria.

Para a contabilidade:

11. **O critério de custo específico (CPC 16) é aceito para essas máquinas, e o que entra
    no custo?** Aquisição, frete e reforma são claros; confirmar peças, serviços,
    pneus e pintura, e o que é despesa do período (administrativo, juros, comissão). Muda
    a lista de tipos de lançamento e a marca de "elegível".
12. **Impostos na compra (ICMS, IPI, ST) e crédito**: o custo é líquido de impostos
    recuperáveis? Pessoa física vendendo para a Agromax não gera crédito; empresa pode
    gerar. Muda o valor que entra no custo e pode exigir campos de imposto no lançamento.
13. **Valor realizável líquido**: se o custo passar do preço provável de venda, a provisão
    é lançada à mão ou o sistema alerta? Define se a primeira entrega precisa do campo de
    preço pretendido e de um aviso, ou se isso fica para a etapa 2.
14. **Reconhecimento da despesa financeira e da comissão** (a comissão incide no preço, o
    financiamento é despesa financeira): o sistema só classifica no centro de custo certo,
    ou precisa ratear por máquina para o relatório de rentabilidade?
15. **Venda de máquina de pessoa física (nota de entrada, produtor rural)**: a nota de
    entrada do produtor entra como compra normal? Muda o vínculo com notas recebidas.
16. **Tributo sobre a venda de máquina usada** é o mesmo percentual do resto das vendas?
    O exemplo da proposta usa um percentual fixo sobre o preço; se for regime próprio por
    máquina (base reduzida sobre a margem, por exemplo), a simulação precisa de campo por
    máquina, e não da regra geral do Resultado.
17. **Período fechado**: lançar custo (peça aplicada, serviço) em período já fechado deve
    ser recusado (como já é nas actions do Empório) ou reabrir o período? Hoje a guarda do
    período recusa.

## 6. Riscos

- **Custo duplicado.** Peça comprada vira estoque (custo), sai como `utilizacao` e também é
  lançada como despesa em centro de custo; ou serviço aparece como despesa e como custo da
  máquina. É o risco que a proposta mais teme. Mitigação: cada lançamento de custo tem uma
  origem única e um bloqueio de repetição (mesma origem não entra duas vezes), e o
  lançamento financeiro da origem usa um centro de custo de "estoque de máquinas" que a DRE
  não conta como despesa.
- **Mexer em `custo-medio.ts`.** É função pura central usada por vendas, transferências,
  produção, relatórios e DRE. A recomendação evita mexer; qualquer variante que mude essa
  função precisa de suíte nova desenhada da spec e prova no navegador (invariante 8).
- **Catálogo poluído.** Um produto por máquina aparece em Vender, compras, etiquetas,
  sugestões. Precisa de uma marca "máquina usada" que esses lugares respeitem, e conferência
  no `npm run check` para não esquecermos.
- **Conflito com custo por empresa (A03).** Transferência de máquina entre empresas hoje
  levaria o médio da empresa de origem; para máquina precisa levar o acumulado. Fora do
  primeiro corte, mas precisa de trava (bloquear transferência de máquina até o desenho).
- **Venda e devolução.** O custo congelado na venda não pode mudar; a devolução de uma
  máquina vendida precisa devolver ao estoque com o mesmo custo. Fora do primeiro corte,
  bloquear devolução.
- **Contabilidade ainda não validou.** Construir antes da resposta do item 11 a 13 arrisca
  refazer a lista de custos elegíveis. Mitigação: primeira entrega com o tipo e a marca
  "elegível" como dado editável, não como regra fixa no código.
- **Migração antes do push (invariante 3)**, `TENANT_SCOPED_MODELS` e `seed:demo` (tabelas
  novas que apontam para loja ou produto): checar na hora de construir.
- **Interpretação "atualização automática do custo acumulado"** virar coluna gravada por
  performance: contraria o invariante 2. Decidido aqui: sempre soma de lançamentos.
- **Validação contra o mundo.** A tela e o fluxo (compra, reforma, venda) só provam em
  navegador com a Agromax, não só em suíte.
