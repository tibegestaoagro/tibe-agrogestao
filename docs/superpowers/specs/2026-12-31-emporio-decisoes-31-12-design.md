# Empório: implementar as decisões de 31/12 antes do uso real (Q669 a Q693)

Desenho escrito em 31/12/2026. Nasce das decisões que o usuário tomou em 31/12 sobre a lista de
[dividas.md](../../agents/dividas.md) e do pedido que veio junto: "tudo, 04/01 tem que estar o mais próximo do ideal".
Cada item abaixo foi conferido no código, só lendo, em 31/12: os arquivos e linhas citados são os daquele dia.

Abreviações: `EMP` = `src/app/(dashboard)/emporio`; `ACT` = `src/lib/actions`; `docs` =
`src/app/(public)/docs/api/endpoints.ts`.

## 1. O problema

O usuário decidiu 20 itens que mudam o sistema: quem enxerga comissão e líquido do cartão, oito regras de dinheiro,
cinco textos e três construções novas. O uso real da cliente começa em 04/01/2027, e ele quer tudo no ar antes.

Medido em produção em 31/12, só lendo: uma empresa, 8 lojas (nenhuma arquivada), 5 maquininhas, nenhum acordo de
fiado, nenhum pedido de pagamento, nenhuma conta de devedor sem cadastro, nenhuma cópia de nota sem assinatura, uma
NFS-e, teto de aprovação desligado. **Nenhuma mudança precisa tratar dado antigo.**

## 2. O que se quer, e o que não

- **Objetivo:** os 20 itens em produção até 03/01, com um dia de folga antes do uso real.
- **Não é objetivo:** a onda 2 das dívidas, os 134 itens que pedem desenho, o material de 29/12 (Caixa e Vender), a
  conta bancária na visão por loja (2.47) e os tempos da tela de centros de custo (2.96).
- **Seria um fracasso:** esconder um valor só na tela e deixá-lo na resposta da API; mudar para onde o dinheiro de uma
  venda vai; reescrever mês fechado; trocar ou tirar campo de contrato (campo novo e valor nulo podem); publicar código
  antes da migração; um item sem prova que o veja falhar antes do conserto.

## 3. Caminhos considerados

1. **Três planos, um por natureza do risco, publicados em sequência (escolhido).** Plano A: quem vê o quê e textos, sem
   regra de dinheiro. Plano B: regras de dinheiro, sem banco. Plano C: o que muda o banco ou é construção nova. Cada um
   fecha com suíte inteira, juiz e roteiros, e publica sozinho. Um defeito num plano não segura os outros.
2. **Um plano só, com os 20 itens.** Um fecho a menos, mas a migração e as construções novas seguram a publicação dos
   textos e da visão, que são o que a equipe vê no primeiro dia.
3. **Só visão e textos antes de 04/01.** Era a recomendação anterior; o usuário preferiu tudo.

## 4. Decisões

As Q672, Q673, Q678 e Q687 foram confirmadas pelo usuário em 31/12, por pergunta própria. As demais são escolhas de
quem desenhou, a conferir na aprovação.

- **Q669, divisão.** Planos A, B e C, nessa ordem. Itens A1 a A9, B1 a B7, C1 a C4 (seção 5).
- **Q670, quem é "a gerência".** Dono, Gerente geral, Gestor da loja e Financeiro. A decisão citou "Dono, Gestor e
  Financeiro"; o Gerente geral entra porque vê tudo o que o Gestor vê, em todas as lojas. Duas ações novas em
  `src/lib/emporio/papel.ts`: `ve_valores_da_venda` (com loja) = `gestor_da_loja` na loja da venda, ou papel
  `financeiro`; `ve_comissao` (sem loja) = papel `dono`, `gerente_geral`, `gestor` ou `financeiro`. O vendedor não tem
  loja no cadastro (`EmporioSeller`), e o saldo dele soma todas as lojas: por isso todo Gestor vê percentual, saldo e
  extrato inteiros, sem recorte por loja.
- **Q671, o recorte vale no servidor.** Campo que a pessoa não pode ver volta `null` (lista, vazia) em toda resposta
  de venda. Nunca `0`, que seria mentira. O que está gravado no banco não muda.
- **Q672, tela Vendedores (confirmada).** Percentual, saldo e extrato de comissão só para quem passa em `ve_comissao`,
  também em `/emporio/vendedores` e em `GET /sellers`. Os outros veem nome e contato. Cadastrar ou editar vendedor
  continua com a chave `lancar_compra`, mas enviar `commission_pct` sem passar em `ve_comissao` é recusado com 403 em
  `commission_pct`; a edição que não envia o campo mantém o percentual gravado.
- **Q673, taxa do cartão no Vender (confirmada).** A linha "Taxa X%: líquido R$ ..." some para quem não passa em
  `ve_valores_da_venda`; o aviso "A forma não tem taxa para Nx" continua para todos. Para valer no servidor (Q671): em
  `listarFormasDoBalcaoAction` (`ACT/emporio-formas-pagamento.ts:434`), quem não passa recebe `fees` só com as parcelas
  que existem, e percentual, valor fixo e prazo nulos; a tela usa a lista para o aviso. As leituras de configuração
  (`GET card-fee-rates` e `GET card-acquirers`) passam a recusar quem não é da gerência, se nenhuma tela desses papéis
  as consome; se alguma consome, recebem o mesmo recorte. O plano confere os consumidores antes de escolher.
- **Q674, contatos da fazenda.** A recusa fica na action (`ACT/contacts.ts`), para todo ator "só do Empório". Isso
  inclui Gerente geral e Financeiro, que são só do Empório desde a Q190. As rotas não mudam.
- **Q675, prévia do custo médio.** O Gerente geral vê só a seção "Custo médio". O resto de Resultados (regime,
  calendário, feriados, safras) continua de Dono e Financeiro.
- **Q676, foco da busca.** Só Orçamentos. O filtro deixa de ser remontado e o cursor volta à caixa também depois do
  clique em "Buscar".
- **Q677, CPF do cheque.** A checagem roda na tela antes do envio, nos quatro lugares (Vender, troca, receber fiado,
  receber títulos). O servidor não muda: a recusa dele continua como garantia.
- **Q678, teto e desconto (confirmada).** O teto compara o maior entre o principal (com cheques) e o dinheiro que sai.
  Juros e multa sobem a conta; desconto não baixa. Mantém a Q412 ("desconto não esconde conta grande").
- **Q679, teto: muda a comparação, não o pedido.** A conferência do teto passa a calcular com juros e multa
  automáticos na data da baixa. O que o pedido grava (`total`, `origens`, `pay_input`) e o que a aprovação compara não
  mudam nos casos que funcionam hoje: a `m172` seção 6 (pedido sem `valores`, total de 1.000 sem encargo, aprovação
  pagando 1.022,33) fica verde sem alteração. O caso que hoje é recusado (a tela envia `valores` já com o encargo
  automático) passa a virar pedido com `total` igual ao dinheiro enviado, somando com as origens; esse pedido ganha
  prova própria: aprovado no mesmo dia, paga o valor do pedido.
- **Q693, pedido com juros aprovado em outro dia (confirmada pelo usuário em 31/12, durante a execução do plano B).**
  O juiz do plano B mediu: o pedido que nasce com juros e multa automáticos, aprovado um dia depois, pagava o valor do
  pedido, os juros do dia comiam parte dele e sobravam centavos em aberto na conta, sem aviso (conta de R$ 490,00,
  pedido de R$ 510,00, sobravam R$ 0,19). Decisão: o pedido que nasce para QUITAR uma conta com juros e multa
  automáticos é quitado pela aprovação com os encargos do dia da aprovação. A conta fica sem resto em aberto, e sai o
  que a conta pede naquele dia (um pouco mais que o `total` do pedido quando os juros cresceram). É o que a aprovação já
  faz com o pedido sem `valores` (a `m172` seção 6: total de 1.000, aprovação pagando 1.022,33). Não muda: o pedido de
  pagamento parcial e o pedido com juros ou multa digitados pagam exatamente os valores guardados; aprovado no mesmo
  dia, o pedido paga o valor dele; e se o aberto da conta mudou desde o pedido, a aprovação recusa. A tela de
  Aprovações mostra o valor de hoje antes de confirmar.
- **Q680, pedido de gaveta.** Estado novo `vencido`. Vence pelo caixa gravado no pedido, inteiro, mesmo com várias
  origens. Quem fecha o caixa é avisado antes de confirmar; quem pediu recebe email; a conta volta ao A pagar.
- **Q681, margem.** A comissão é rateada por item, pelo valor do item, como `parteDaComissaoPorItem` já faz. Entram
  também o crédito de franqueado das vendas antigas (Q490) e o "Resultado por item", para as três telas fecharem.
- **Q682, recalcular.** O código já faz o decidido (`ACT/emporio-despesas.ts:1844`, provado na `m203`): a dívida 2.66
  estava descrita errado. Entra só a correção do texto e uma prova dos valores das outras lojas.
- **Q683, extrato em mês fechado.** O saldo do arquivo não é gravado em nenhum dos dois lugares
  (`EmporioBankStatementImport` e `EmporioBankBalanceCheck`). Os lançamentos entram. A resposta ganha `balance_skipped`.
- **Q684, quadro e DRE.** `apurarLoja` devolve um campo novo, `diferencaEntregaCent`, sem somar em `perdasCent`: a DRE
  passa a ler esse campo, e não dobra. Loja arquivada entra quando a apuração dela no período não é zero, em tudo o
  que usa `lerVisao` (quadro, resultado por loja, produtos e margem negativa), com ou sem empresa filtrada: assim a
  soma por produto fecha com o quadro. Mês já fechado continua mostrando o retrato gravado.
- **Q685, devedor sem cadastro.** Entra nos vencidos do resumo, na idade da dívida e no Meu Dia, agrupado pelo nome
  digitado (aparado, sem diferença de maiúscula). A tela Cobrança fica de fora (não há telefone). No Meu Dia, só para
  quem abre o A receber.
- **Q686, acordo desfeito.** Coluna nova `EmporioCreditAgreement.undone_origins` (JSON). Parcelas do desfeito ganham o
  estado `desfeita`. Acordo desfeito antes da publicação mostraria só as parcelas; não existe nenhum em produção.
- **Q687, maquininha (confirmada).** `CardAcquirer.bank_account_id` opcional, como conta padrão. A conta que vale em
  cada venda continua sendo a da forma de pagamento, como hoje. Uma maquininha serve a uma empresa.
- **Q688, troca pelo XML original.** Automática, no próprio Importar, só para a nota guardada como cópia sem
  assinatura. Vale nos três estados (pendente, lançada, descartada) e não muda o estado.
- **Q689, NFS-e bipada.** Formulário curto, aberto pelo "Bipar nota" das Notas recebidas. A chave é aceita digitada ou
  dentro de um endereço lido do QR Code (50 dígitos seguidos, com dígito verificador válido). Nota de prefeitura pode
  ser digitada. Sem campo de ISS.
- **Q690, migrações.** As duas (Q686 e Q687) são coluna nula, sem preencher linha existente, e vão no plano C. Ensaio
  em produção com ROLLBACK e aplicação no Neon, cada um com autorização do usuário, antes do push.
- **Q691, o que fica de fora** vira a dívida 5.84 (seção 7).
- **Q692, calendário.** Plano A em 31/12, B em 01/01, C em 02/01, folga em 03/01. Nos dias 01 a 03, teste ou roteiro
  que reprove por data tem a causa medida antes de qualquer conserto.

## 5. Os itens

### 5.1 Plano A: quem vê o quê, e textos

- **A1, comissão na ficha da venda (5.62).** Hoje `EMP/vendas/[id]/page.tsx:238` mostra "Vendedor: X, comissão de N%
  (R$ ...)" a quem abrir. Passa a aparecer só para a gerência (Q670). Em `ACT/emporio-vendas.ts`, uma função de recorte
  aplicada a todo retorno público: `lerVendaAction`, `listarVendasAction`, `venderAction` (inclusive a repetição por
  chave), `cancelarVendaAction`, `editarVendaAction`, `mudarPedidoParaEntregaAction`, `devolverAction`, `trocarAction`.
  `seller_commission_pct` e `seller_commission` (venda e devolução) voltam `null`. O nome do vendedor continua.
  Pela Q672: `listarVendedoresAction` e `lerVendedorAction` (`ACT/emporio-vendedores.ts`) devolvem `commission_pct`,
  `balance` e o extrato só para quem passa em `ve_comissao` (`null` e lista vazia para os outros);
  `cadastrarVendedorAction` e `editarVendedorAction` recusam `commission_pct` de quem não passa; e o campo de
  percentual, o saldo e o extrato somem das telas de Vendedores para esses papéis. O Manual
  (`partes-tarefa-3.tsx`, comissão do vendedor) passa a dizer quem vê.
- **A2, líquido do cartão (5.62).** O mesmo recorte: `fee_pct`, `fee_amount`, `fee_fixed_amount`, `fee_rate_id` nulos
  e `receivables: []`. A tela não muda: sem `fee_pct`, o bloco de taxa, líquido, parcelas e "antecipada" some
  (`EMP/vendas/[id]/page.tsx:433`). Ficam o valor e a forma. Pela Q673: `InfoDaForma` em
  `EMP/_components/venda-campos-pagamento.tsx:186` mostra a linha de taxa e líquido só para a gerência, e as três
  leituras de taxa seguem o recorte descrito na decisão.
- **A3, contatos da fazenda (5.76).** `recusaDosContatos` (`ACT/contacts.ts:189`) e `getContactDetail` (387) passam a
  recusar todo ator com `soDaLoja`, com 403. Página `/contatos` e agente do WhatsApp chamam sem ator e não mudam.
  Mudam de sentido: `m87` (498 a 512, e o controle da Q190 em 609 a 626, que passa a usar `/api/v1/meu-dia`), `m279`
  (575, 576, 597 a 600) e `m284` (503, 504).
- **A4, prévia do custo médio (5.44).** `EMP/configuracoes/page.tsx`: ler o custo com `pode(papel, "dinheiro")` e, para
  quem passa em `dinheiro` e não em `acordo`, renderizar só `CustoMedioSecao`. `veResultados` continua em `acordo`. O
  servidor não muda (`m191` já cobre). Manual: `partes-tarefa-3.tsx`, perto da linha 182, cita o Gerente geral.
- **A5, duas frases do Manual (5.83).** `partes-tarefa-2.tsx:270`: "Em **Fiado**, ou em **A receber**, aba Fiado,
  depois de clicar em **Por cliente**, marque a caixinha de cada cliente, ou **Marcar todos**." `partes-tarefa-4.tsx:145`:
  "Clique em **Prever**: em **A receber**, aba Fiado, vista **Por cliente**, na linha do cliente ou da conta avulsa; em
  **A pagar**, na linha da conta; ou na ficha do cliente, no topo. O Gestor da loja não abre o A receber: ele prevê
  pela ficha do cliente ou pelo A pagar."
- **A6, frase do painel "Compra sem nota" (5.82).** `EMP/_components/compra-form.tsx:233`. Com a chave `notas`: "Tem
  nota com chave de 44 números? Feche este painel e use Bipar nota ou Lançar nota impressa. Talão sem chave se lança
  aqui. Nota de serviço entra em Notas recebidas, por Importar XML." Sem a chave: "Tem nota com chave de 44 números?
  Feche este painel e use Bipar nota; se ela ainda não chegou ao Tibé, peça ao escritório para lançá-la. Talão sem
  chave se lança aqui." Mudam junto `m289` (105, 106), o roteiro `emporio-compra-sem-nota` (36, 37, 234), o passo 2 do
  Manual (`partes-tarefa-1.tsx:423`) e a figura `compra-nova` (computador e celular). O C4 troca o fim da primeira
  frase para "por Importar XML ou Bipar nota", quando o caminho passar a existir.
- **A7, linha do estorno (5.83).** `RecebimentoView` (`ACT/emporio-financeiro.ts:134`) ganha `discount_amount` e
  `charges_amount` (juros, multa e outros), preenchidos em `leituraFinanceiraDoCliente` (`ACT/emporio-clientes.ts`). Em
  `EMP/clientes/_components/recebimentos-do-cliente.tsx:150`, a descrição do painel e uma linha pequena embaixo do
  valor na tabela dizem: só desconto, "Recebimento de R$ 45,00, mais R$ 5,00 de desconto"; só encargos, "Recebimento
  de R$ 55,00, sendo R$ 5,00 de juros e multa"; os dois, "Recebimento de R$ X, sendo R$ J de juros e multa, com R$ D
  de desconto". Sem desconto nem encargo, a frase de hoje.
- **A8, cursor da busca de Orçamentos (5.83).** Tirar `key={q}` de `EMP/orcamentos/page.tsx:104`; em
  `orcamentos-filtro.tsx`, o padrão `anterior` das outras listas, mais `ref` e `focus()` no envio. A `m290:78` exige
  hoje o `key={q}` e muda junto. O roteiro `emporio-orcamento` (286 a 295) ganha a conferência do elemento em foco.
- **A9, CPF do cheque só no campo (5.83).** Antes de enviar, se algum cheque tem documento preenchido e inválido: não
  chamar o servidor, abrir o aviso do campo e levar o foco a ele, sem gravar erro em `payments`, `check` ou `linhas`.
  Vender e troca: `EMP/_components/venda-estado.ts` e `venda-campos-pagamento.tsx`. Recebimentos:
  `receber-fiado-form.tsx`, `receber-titulos-form.tsx` e uma prop nova em `cheque-campos.tsx`. O passo 5 do roteiro
  `emporio-cheques` (653 a 673) passa a conferir a frase no campo e nada em "Outros meios", e conta uma ocorrência.

### 5.2 Plano B: regras de dinheiro, sem banco

- **B1, teto pelo total que sai (5.36).** `pagarDespesas` (`ACT/emporio-despesas.ts:3839` a 3850). Primeiro passo:
  provar, com teste, o defeito visto na leitura (com teto ligado, quem não é da conta e paga título vencido com regra
  automática pode receber `AMOUNT_EXCEEDS_OPEN`, porque a conferência calcula sem os encargos e a tela envia com eles).
  Conserto: no bloco do teto, `carregarContasDoPagamento` com `{ dataBaixa }` (menos na conta que nasce paga), e a
  comparação da Q678. Q679 mantém o total do pedido. Provas: caso novo na `m172` (aberto abaixo do teto, com multa
  passa do teto e vira pedido); a `m142` seção 7 continua valendo com a Q678 recomendada.
- **B2, pedido de gaveta vence com o caixa (2.63).** Em `encerrarTurnoAction` (`ACT/emporio-turno.ts:813`), dentro da
  transação: pedidos `pendente` com esse `cash_register_id`, ou com uma origem desse caixa em `pay_input.origens`,
  passam a `vencido`, com `reason` "O caixa do pedido foi fechado antes da aprovação." e `decided_at`; Histórico
  `pagamento.vencer` (ação nova). Depois da transação, email a quem pediu (falha de envio nunca quebra o fechamento). A resposta
  do fechamento informa quantos venceram. A leitura do fechamento devolve quantos pedidos pendentes a gaveta tem, e a
  tela avisa antes de confirmar: "Há N pedido(s) de pagamento desta gaveta aguardando aprovação. Ao fechar, eles são
  cancelados e as contas voltam ao A pagar." `ACT/emporio-aprovacoes.ts` (STATUS e filtros), `pedido-pagamento.ts`
  (tipo, aviso), `financeiro-aprovacoes.tsx` (rótulo "Vencido") e o enum do filtro da rota. Aprovar ou recusar um
  vencido devolve `PEDIDO_NAO_PENDENTE`, que já existe. Não há hoje suíte que feche o caixa com pedido pendente.
- **B3, margem com comissão (5.62).** `ACT/emporio-resultado.ts`: `vendasDetalhadas` seleciona `seller_commission`;
  `produtosDoMesAction` rateia a comissão da venda pelos itens e subtrai a das devoluções;
  `vendasComMargemNegativaAction` subtrai a comissão. O crédito de franqueado antigo entra do mesmo jeito (Q681).
  `lerResultadoPorItemAction` (`ACT/emporio-itens.ts`) segue a mesma regra. Prova: na `m230`, a soma das margens por
  produto fecha com a margem do mês na mesma massa, e uma venda negativa só pela comissão aparece na lista.
- **B4, recalcular (2.66).** Sem código (Q682). Prova nova na `m203`: com uma conta arquivada à mão, o recálculo não a
  recria e as outras lojas recebem a parte delas. Texto da dívida corrigido. Limite conhecido, para a 5.84: se a base
  do rateio mudou depois do arquivamento, arquivada mais ativas não soma o valor do modelo.
- **B5, extrato em mês fechado (5.45).** `importarOfxAction` (`ACT/emporio-conciliacao.ts:84`): com `ofx.ledger`,
  chamar `guardaDoPeriodo` (tipo `financeiro`, empresa da conta, data do saldo). Se recusar: não criar o
  `EmporioBankBalanceCheck`, gravar `bank_balance` e `bank_balance_on` nulos, frase própria no Histórico e
  `balance_skipped: { balance_on, bank_balance, message }` na resposta (`null` no caso comum).
  `importar-ofx-form.tsx` mostra: "O extrato entrou, mas o saldo de dd/mm/aaaa não foi gravado: o mês está fechado. Para
  gravá-lo, reabra o mês e informe o saldo." Prova: `m176` seção 6 (zero conferência de saldo, aviso presente).
- **B6, quadro igual à DRE (5.47).** Q684. `apurarLoja` (`ACT/emporio-resultado.ts:376`) lê `CashHandover.difference`
  por `confirmed_at`; `montarQuadro` soma em `losses` e `result`, com `?? 0` para retrato antigo; `losses_detail`
  ganha `handover_differences`; `ACT/emporio-dre.ts:210` passa a ler o campo da apuração. `lerVisao` (654),
  `resultadoPorLojaAction` (1073) e `montarRetratoEconomico` (`ACT/emporio-fechamentos.ts:223`) incluem a loja
  arquivada com apuração diferente de zero, marcada `archived: true`. Tela `resultado-mes.tsx`: linha "Diferença de
  entrega" nas perdas e "(arquivada)" na lista. Muda de sentido: `m182:453`. Prova: quadro e DRE na mesma massa, com
  diferença de malote e loja arquivada, dão o mesmo resultado, e a DRE não dobra.
- **B7, devedor sem cadastro na cobrança (5.50).** Q685. `entradasAbertas` (`ACT/emporio-caixa.ts:161`) passa a
  devolver `emporio_other_name`. As três leituras somam as contas avulsas vencidas sem cliente: Meu Dia
  (`ACT/emporio-meu-dia.ts:116`, chave `outro:<nome>`, link para `/emporio/financeiro/receber`), idade da dívida
  (`lerAReceberPorIdadeAction`, com tela, CSV e impressão; `customer_id` e `phone` passam a poder ser nulos) e
  vencidos do resumo (`ACT/emporio-financeiro.ts:476` e 542). `listarFiadoAction` não muda (limite de crédito e ficha
  dependem dela). Prova: casos novos na `m144`.

### 5.3 Plano C: o que muda o banco e as construções novas

- **C1, acordo desfeito com detalhe (2.44).** Q686. Migração: `EmporioCreditAgreement.undone_origins Json?`.
  `desfazerAcordoAction` (`ACT/emporio-acordos.ts:321`) grava a lista (`entry_id`, `sale_id`, `sold_at`, `amount`) no
  mesmo `update`; `montarAcordos` devolve `origins` dessa coluna e `installments[].status = "desfeita"`. A ficha
  (`EMP/clientes/_components/acordos-do-cliente.tsx`) lista parcelas e dívidas de origem, marcadas "Desfeita". Prova:
  `m106` seção 1 e o roteiro `emporio-acordo-rateio`.
- **C2, maquininha com conta de recebimento (5.42).** Q687. Achado: a conta do cartão já existe na forma de pagamento
  (`EmporioPaymentMethod.bank_account_id`), a forma só vale em loja da empresa da conta, e cada parcela guarda a conta
  dela. O que falta é a maquininha lembrar a conta. Migração: `CardAcquirer.bank_account_id TEXT NULL`, sem preencher.
  `POST` e `PATCH` de `card-acquirers` aceitam o campo e devolvem `bank_account_id`, `bank_account_name`, `company_id`,
  `company_name`. No cadastro da forma, escolher a maquininha preenche a conta. O servidor recusa com 409
  `EMPRESAS_DIFERENTES` a forma cuja conta é de outra empresa que a da maquininha (em `acquirer_id`), e a troca de
  conta da maquininha que deixaria uma forma ligada nessa situação (em `bank_account_id`, dizendo o nome das formas).
  A tela diz: "A conta que vale em cada venda é a da forma de pagamento. Esta é a conta sugerida ao criar uma forma."
  Vendas e parcelas gravadas não mudam.
- **C3, troca da cópia pelo XML original (5.64).** Q688. Em `importarNotaAction` (`ACT/emporio-notas.ts:695`): se a
  nota guardada tem `origin = xml_sem_assinatura` e chega um XML assinado e aceito da mesma chave, compara emitente,
  destinatário, protocolo, número, série, emissão, os oito totais, a quantidade de itens e, por item, número, código
  do fornecedor, unidade, CFOP, quantidade e valor. Tudo igual: atualiza `origin`, `xml`, `sha256`, `file_name` e os
  três campos de assinatura, e grava o Histórico `nota.trocar_xml` com os dois hashes. Itens, parcelas, compra,
  estoque, conta e estado não mudam (`semEfeitoNoPeriodo`). Algo diferente: 409 `NFE_ORIGINAL_DIFERENTE` em `file`,
  com `details.id` e a lista do que difere. A resposta da troca traz `replaced_original: true`; o lote mostra
  "Trocada pela original". Muda de sentido: `m242:252`.
- **C4, NFS-e bipada abre formulário (5.73).** Q689. `GET received-invoices/by-key/:chave` aceita chave de 50: se a
  nota existe, abre; se não, o "Bipar nota" das Notas recebidas abre o formulário com a chave, mostrando documento do
  prestador, número, UF e mês. Campos: empresa, nome do prestador (se novo), data de emissão, descrição, valor do
  serviço, descontos e retenções (opcional), vencimento (opcional), anotação. Rota nova `POST
  /api/v1/emporio/received-invoices/manual-service`, permissão `notas`; grava `digitada` e pendente, com um item
  `SERVICO`, série 0. Recusas: 422 `CHAVE_INVALIDA`, 422 `NFSE_NUMERO`, 409 `NFE_REPETIDA` (com `details.id`), data
  futura, valor líquido maior que zero, empresa arquivada ou sem CNPJ. O Lançar já decide pelo tamanho da chave
  (despesa, classe `servico`, conta a pagar). "Lançar nota impressa" com chave de 50 continua recusando, com a frase
  apontando para o "Bipar nota". Mudam de sentido: `m270` (265 a 278) e o passo 6 do roteiro `emporio-notas-nfse`.
  Depois dele, a frase do A6 ganha "ou Bipar nota".

## 6. Como se prova

- Cada item: teste escrito antes, visto falhar, depois o conserto. Teste que muda de sentido é citado no plano com a
  linha, e a mudança é conferida contra esta spec, não contra o código novo.
- Suíte nova de papéis para A1 e A2 (matriz papel por rota), no próximo número livre.
- Cada plano fecha com: `tsc`, `lint`, `check`, a suíte inteira em quatro cópias do banco, `textos-defasados`, os
  roteiros `emporio-*`, o juiz (Sonnet) sobre o range, e a tela aberta nos itens que mudam o que a pessoa vê.
- Figuras do Manual: `compra-nova` (A6), e as que o plano C tocar.

## 7. O que fica de fora (Q691), para a dívida 5.84

- A nota digitada (de produto ou de serviço) continua bloqueando o XML original da mesma chave.
- O caminho antigo de venda por API (taxa sem forma) não confere se a conta é da empresa da loja.
- Uma maquininha serve a uma empresa: a mesma operadora em duas empresas pede dois cadastros.
- Recebimento todo em desconto não gera movimento de caixa e não aparece na ficha do cliente.
- O Gestor da loja não prevê conta avulsa em tela nenhuma.
- O limite do recálculo quando a base do rateio muda (B4).
- Amostra real do QR Code da NFS-e: pedir à Agromax, para conferir a leitura do endereço.
- As outras quatro listas (Clientes, Fornecedores, Franqueados, Vendedores) não devolvem o cursor depois do clique.

## 8. Ordem e publicação

1. Plano A, plano B, plano C, cada um escrito, aprovado, executado e publicado sozinho.
2. Plano C: a migração é aplicada no Docker local, ensaiada em produção com ROLLBACK e aplicada no Neon antes do push,
   cada passo com autorização do usuário na conversa.
3. Merge, push da `main` e deploy pedem autorização do usuário, a cada vez.
