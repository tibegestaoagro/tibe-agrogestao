# Empório: ajustes de 23/12 (A pagar, fornecedor, notas recebidas e CT-e)

Data: 2026-12-23. Estado: aprovado pelo usuário em 23/12.
Base: áudios, vídeos, prints, a reunião de 23/12 e o documento RF-NFE-001 da Agromax. O material fica
fora do git (`docs/ajustes-23122026/`), porque o repositório é público.

## 1. Intenção

A Agromax começou a lançar notas de verdade em 22/12. Quase toda nota é de uso e consumo
(papelaria, peças, material de manutenção), com até 32 itens, e o lançamento pede escolhas que não
cabem nesse caso. O A pagar e a ficha do fornecedor escondem o que ela acabou de lançar.

**Sucesso:** uma nota de uso e consumo se lança conferindo, sem escolher item por item; a de
matéria-prima acha o produto pela busca; o que foi lançado errado se corrige pela própria nota; o CT-e
entra pelo mesmo Importar; e o A pagar e o fornecedor mostram o que a pessoa filtrou.

## 2. O que foi relatado e a causa

| # | relato | causa conferida | tipo |
|---|---|---|---|
| R1 | Hoje, Esta semana e Este mês não mudam a lista do A pagar | o período só chega ao "Pago no período" | defeito |
| R2 | marca duas contas e o Imprimir puxa todas | a folha não sabe das marcadas | falta |
| R3 | quer marcar todas de uma loja | não existe | falta |
| R4 | ficha do fornecedor sem "Últimas compras" e sem o que está a pagar | nota toda de despesa não cria compra; a ficha só lê compras e pagas | defeito |
| R5 | uso e consumo: não cadastrar cada item, usar dois cadastros (Tributado e ST), já escolhidos pelo CFOP | o Tibé sugere "Mercadoria" e pede produto | pedido |
| R6 | faltam os destinos Matéria-prima e Uso e consumo | só há Mercadoria, Despesa e Bonificação | pedido |
| R7 | o nome na nota não é o nome do cadastro | o vínculo já se aprende, mas a lista de 100 produtos não tem busca | falta |
| R8 | NCM em destaque | é guardado e não aparece em tela nenhuma | falta |
| R9 | nota lançada errada não se corrige | só volta para pendente depois de cancelar cada conta e a compra à mão, em outras telas | falta |
| R10 | CT-e não entra nem pelo XML | o leitor só aceita NF-e modelo 55 | pedido |
| R11 | a opção de estornar sumiu de dentro do fornecedor | o estorno abre clicando no nome da conta paga; aquele fornecedor não tem conta paga, e nada na lista diz onde estornar | falta |
| R12 | "bipar não está funcionando" | bipar só acha a nota já importada; a chave não traz os itens, e o Tibé não baixa a nota da Receita | falta |
| R13 | Vendas não filtra por data | não existe | falta |
| R14 | não acha as contas em aberto de um fornecedor no A pagar | a busca só existe na aba Pagas | falta |

## 3. Decisões

- **Q539 (R1).** Sem período escolhido, a aba Contas mostra todas ("Todas"), porque abrir em Este mês
  esconderia as vencidas de meses anteriores. Com período, só o que vence nele. Período e cartão da
  faixa não se somam.
- **Q540 (R2, R3).** Um botão "Imprimir marcadas (N)" e um quadradinho por loja. O servidor relê as
  contas: os ids só recortam.
- **Q541 (R4).** A ficha mostra A pagar, Contas pagas e "Últimas compras e notas", com a nota de despesa
  e a pendente de lançar.
- **Q542 (R5, R6). Os destinos do item** passam a ser, nesta ordem: **Uso e consumo**, **Matéria-prima**,
  **Mercadoria para revenda**, **Bonificação** e **Outra despesa**.
  - Matéria-prima entra no estoque e no custo exatamente como a mercadoria. O produto criado pela nota
    com esse destino nasce como Insumo (`is_supply`), que não aparece no Vender.
  - Uso e consumo não cadastra produto e não entra no estoque: vira conta a pagar no centro escolhido,
    como a Despesa de hoje. O campo Produto mostra um dos dois nomes combinados com a contabilidade:
    `PRODUTO USO E CONSUMO (TRIBUTADO)` ou `PRODUTO USO E CONSUMO ST`. São classificações, e não
    produtos com saldo: criar produto de verdade daria um estoque que ninguém baixa.
  - Outra despesa é o que não tem ST a informar (combustível, energia, telefone, frete).
- **Q543 (R5). O que já vem escolhido**, na ordem: o vínculo do fornecedor (a última escolha para aquele
  código), o código de barras de um produto do cadastro, e o CFOP. Pelo CFOP do fornecedor, 5.101, 5.102,
  6.101 e 6.102 vêm como Uso e consumo Tributado; 5.401, 5.403, 5.405, 6.401 e 6.403 como Uso e consumo
  ST; 6.405 vem como Uso e consumo e pede a classificação à pessoa. O vínculo antigo, gravado como
  Despesa antes desta entrega, ganha a classificação pelo CFOP. Foi o pedido da reunião
  ("as notas de uso e consumo são infinitamente mais"). O documento pede cuidado para não classificar
  revenda por engano: por isso o painel mostra o resumo ("11 itens: 11 de uso e consumo") antes de
  confirmar, e a escolha é sempre trocável.
- **Q544 (R5). CFOP de entrada sugerido:** 1.556 ou 2.556 no Tributado, 1.407 ou 2.407 no ST (1 no
  estado, 2 de fora). É calculado e mostrado, não gravado: o Tibé não faz escrituração fiscal. O XML, o
  NCM e o CFOP originais nunca mudam. O NCM 4407.11.00 do documento não é usado (é de madeira de pinho).
- **Q545. Aplicar a todos:** com mais de um item, "Aplicar a todos os itens" repete destino e
  classificação. São 32 itens numa nota.
- **Q546 (R7).** O campo Produto vira uma busca por nome, sem acento nem maiúscula, no padrão do campo
  Subcentro.
- **Q547 (R8).** NCM e CFOP aparecem no painel de lançar e na tabela de itens da nota.
- **Q548 (R9). Corrigir lançamento:** na nota lançada, um botão desfaz tudo o que ela gerou numa operação
  só (contas, compra e estoque) e a devolve para pendente, com as escolhas de antes já preenchidas pelo
  vínculo. Exige motivo e fica no Histórico. Recusa, sem mexer em nada, quando há pagamento, encontro de
  contas, conta em aprovação, mês fechado ou máquina vendida, e diz qual é o impedimento. Exige as mesmas
  permissões de fazer cada passo à mão.
- **Q549 (R10). CT-e:** entra pelo mesmo Importar e vira uma nota pendente do tipo CT-e, com um item
  ("Frete, CT-e 123") e o destino Outra despesa. Aceita o CT-e 4.00 modelo 57 autorizado (cStat 100 ou
  150), com as mesmas conferências da NF-e: chave, protocolo, assinatura e certificado. A empresa é a do
  **tomador** (quem paga o frete); se o tomador não é da conta, recusa com a frase que explica isso. O
  fornecedor é a transportadora. As NF-e transportadas aparecem em Informações da nota. O centro fica
  para a pessoa escolher na primeira vez, e o vínculo da transportadora lembra dele nas seguintes. O
  repasse de frete de uma venda que já criou conta para a transportadora é avisado na tela, para não
  pagar duas vezes: não há ligação automática nesta entrega. CT-e OS, substituição, anulação e
  complementar ficam de fora, com recusa clara.

- **Q550 (R11).** Cada conta paga ganha a ação visível "Estornar", na ficha do fornecedor e na aba Pagas, que
  leva ao lançamento, onde o estorno já existe com as conferências dele. Conta já estornada não a mostra.
- **Q551 (R12).** Quando a chave bipada não está no Tibé, o painel oferece ali mesmo Importar XML e Digitar
  esta nota, com a chave já preenchida. Buscar a nota direto na Receita pede o certificado digital da
  empresa e fica para uma conversa própria.
- **Q552 (R13).** Vendas ganha o mesmo filtro de período do A pagar. Abre em Todas; com período, mostra a
  quantidade e a soma das concluídas.
- **Q553 (R14).** A aba Contas ganha a busca "Fornecedor ou pessoa" que a aba Pagas já tem, somada aos
  outros filtros e levada para a folha. A ficha do fornecedor abre o A pagar já com ela.

## 4. Fora desta entrega

- **Centro de custo por item:** o próprio documento diz que ainda não foi aprovado. Tem um custo que a
  Agromax precisa conhecer: uma nota com três centros vira três contas por parcela, e um boleto só
  apareceria em três linhas no A pagar.
- Escrituração fiscal, CST e as regras novas de tributação (IBS e CBS): a contabilidade ainda não fechou.
- Editar valores da nota: vêm do XML e não mudam. Corrige-se o lançamento.

## 5. Banco

Uma migração só aditiva: o valor `materia_prima` em `EmporioInvoiceItemDestination`, o enum
`EmporioConsumptionClass` (`tributado`, `st`, `nao_se_aplica`), a coluna nula `consumption_class` em
`EmporioReceivedInvoiceItem` e em `EmporioSupplierItemLink`. O CT-e se reconhece pelo modelo dentro da
chave de acesso (posições 21 e 22), sem coluna. `Uso e consumo` e `Outra despesa` gravam o destino
`despesa` que já existe: o primeiro com `tributado` ou `st`, o segundo com `nao_se_aplica`. Nulo fica só para o
que foi gravado antes desta entrega. Sem o terceiro valor, a "Outra despesa" escolhida pela pessoa se confundiria com o
vínculo antigo e voltaria como Uso e consumo na nota seguinte.

## 6. Ondas

| onda | tarefas em paralelo |
|---|---|
| 1 | T1 A pagar (R1 a R3) · T2 ficha do fornecedor (R4) · T10 período em Vendas (R13) · T11 busca no A pagar (R14) |
| 2 | T3 banco e servidor do lançamento (Q542 a Q544) · T4 leitor do CT-e, função pura (Q549) · T9 Estornar visível (Q550) |
| 3 | T5 Corrigir lançamento, servidor (Q548) · T6 painel de lançar, bipar e ficha da nota (Q542 a Q547, Q551) |
| 4 | T7 CT-e no Importar e na lista · T8 botão Corrigir lançamento |
| 5 | navegador, Manual, juiz independente |
