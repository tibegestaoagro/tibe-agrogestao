# Entrega 2 do Documento Mestre: auditoria dos leitores de `FinancialPayment` (regra C1)

Data: 2026-12-01. Só leitura: nenhum arquivo de `src/` ou `prisma/` foi alterado, nenhum banco consultado.
Pergunta: o estorno entra como baixa NEGATIVA (plano A) ou a baixa original ganha "estornada" e todo leitor filtra (plano B)?

## 1. Método e resultado em números

Busca ampla em `src/` (sem `src/generated`) por `financialPayment`, `FinancialPayment`, `financial_payment_id`, `payments:`, `.payments`, `_sum`, `somaPagaDe`, `resumoDePagamento`.
Importante: `venda.payments`, `payments: { kind }` etc. em `emporio-vendas`, `emporio-impressao`, `emporio-clientes`, `emporio-relatorios` e nas telas do balcão são `EmporioSalePayment` (outro model, `amount` sempre positivo, intocado). Ficam fora.

- 49 pontos de código tocam `FinancialPayment` (incluindo 10 escritas).
- 39 são leitura; 10 são escrita (criar baixa) ou apagar baixa.
- Dos 39 leitores, **29 continuam certos** com baixa negativa, **10 precisam de ajuste ou quebram** (os 10 estão marcados "QUEBRA" ou "AJUSTE" abaixo).
- Para desconto/juros/multa (`amount` = principal): os 29 leitores de SOMA continuam certos (a soma do principal é o saldo do título); **5 pontos leem `amount` como dinheiro** e vão errar.
- Não existe nenhum `CHECK` em `FinancialPayment` (conferido em todo `prisma/migrations/**/migration.sql`). A regra "amount > 0" vive só no comentário do schema (`prisma/schema.prisma:3288`), em `registrarPagamentoAction` (`financial-payments.ts:108`) e no zod da rota (`payments/route.ts:21`).

## 2. Tabela dos pontos (arquivo:linha | função | uso | com baixa negativa | com desconto | ajuste)

Legenda de uso: SOMA, EXISTE (tem baixa?), LISTA, DINHEIRO (lê amount como dinheiro efetivo), ESCREVE, APAGA.

### 2.1 Núcleo do Financeiro (fazenda, mas as funções são compartilhadas)

| arquivo:linha | função | uso | com baixa negativa | com desconto | ajuste |
|---|---|---|---|---|---|
| `lib/actions/financial-payments.ts:57` | `somaPagaDe` | SOMA | certo (soma líquida) | certo (principal) | nenhum |
| `lib/actions/financial-payments.ts:64-76` | `resumoDePagamento` | SOMA | certo; `Math.max(0, ...)` do saldo cobre pago negativo transitório | certo | nenhum |
| `lib/actions/financial-payments.ts:139` | `registrarPagamentoAction` (cria) | ESCREVE | recusa `amount <= 0` (108) e `ehDoEmporio` (98): a baixa negativa NÃO nasce aqui, bom | n/a | manter as duas guardas; estorno é action nova do Empório |
| `lib/actions/financial-payments.ts:188-195` | `cancelarPagamentoAction` | APAGA | recusa Empório (193); fazenda nunca vê negativa | n/a | nenhum (ver 2.2: o apagar do Empório é outro) |
| `lib/actions/financial-payments.ts:221` | `listarPagamentosAction` | LISTA | mostra a negativa como linha comum, na ordem de `paid_at` | mostra principal | AJUSTE: só consumido pela rota GET abaixo |
| `lib/financial.ts:186` | `createLinkedEntry` (cria baixa de lançamento nascido pago) | ESCREVE | n/a | amount = total do título | decidir se o desconto entra aqui ou só nas actions novas |
| `lib/actions/financial-entries.ts:108` | `markAsPaid` via `resumoDePagamento` | SOMA | n/a (recusa Empório, 101) | n/a | nenhum |
| `lib/actions/financial-entries.ts:165` | `cancelEntryAction` via `somaPagaDe` | SOMA/EXISTE | n/a (recusa Empório, 153) | n/a | nenhum |
| `lib/actions/contas-do-contato.ts:86,124` | contas do contato | SOMA (saldo) | filtro `related_module: "servico"`: Empório nunca entra | n/a | nenhum |
| `lib/actions/whatsapp-handlers/financeiro.ts:409` | pagar conta pelo WhatsApp | SOMA | conta `pending` qualquer; handler chama `registrarPagamentoAction` que recusa Empório | n/a | nenhum |
| `app/api/v1/financial-entries/[id]/payments/route.ts:37-40` | GET lista baixas | LISTA | **AJUSTE**: o GET não recusa lançamento do Empório (só o POST recusa); devolveria baixa com `amount` negativo sem marca | principal sem o dinheiro | acrescentar `reverses_payment_id`, `reversed_at`, e os campos novos ao serializer (aditivo) |
| `app/api/v1/financial-entries/[id]/payments/[paymentId]/route.ts:24` | DELETE | APAGA | action recusa Empório | n/a | nenhum |
| `lib/serializers.ts:195` | `serializeFinancialPayment` | LISTA | emite `amount` negativo sem marca | n/a | AJUSTE (campos aditivos, contrato de API documentado) |
| `app/(dashboard)/financeiro/page.tsx:160` | tabela do Financeiro | SOMA por título | só `filtroDeArea` (Empório fora) | n/a | nenhum |
| `app/(dashboard)/financeiro/page.tsx:187` | "a receber/a pagar" | SOMA | idem | n/a | nenhum |
| `lib/actions/financial-reports.ts:98-118` | `getCashFlow` | DINHEIRO (soma `amount` por dia, por tipo) | `filtroDeArea` força `establishment_id: null` (`financial-area.ts:47`): a negativa do Empório não chega | n/a para Empório (fora); atenção: se um dia o fluxo de caixa passar a incluir Empório, esta leitura precisa virar `CashMovement` | nenhum agora; registrar a dívida |
| `lib/actions/meu-dia.ts:108,167` | contas do Meu Dia | SOMA | `establishment_id: null` (104) | n/a | nenhum |
| `lib/actions/meu-dia.ts:359-371` | registros do dia (baixas) | LISTA | `entry: { establishment_id: null }`, Empório fora | n/a | nenhum |
| `lib/actions/meu-dia.ts:486,513` | resumo a receber/pagar | SOMA | `establishment_id: null` | n/a | nenhum |
| `lib/actions/herd-ledger.ts:836` | apagar compra do rebanho | SOMA/EXISTE ("jaPago === 0 apaga a conta e cascateia") | fazenda: negativa não existe | n/a | ver nota 4 |
| `lib/actions/herd-stays.ts:743` | idem, estadia | SOMA/EXISTE | fazenda | n/a | ver nota 4 |
| `lib/actions/service-jobs.ts:769` | cancelar serviço: `payments: { none: {} }` | EXISTE | fazenda | n/a | nenhum |

### 2.2 Empório

| arquivo:linha | função | uso | com baixa negativa | com desconto | ajuste |
|---|---|---|---|---|---|
| `emporio-acordos.ts:97-101` | parcelas do acordo | SOMA por título | certo | certo (principal) | nenhum |
| `emporio-aprovacoes.ts:111-115` | conferência na aprovação | SOMA (aberto) | certo | certo | nenhum |
| `emporio-caixa.ts:173-179` | contas a receber (fiado) | SOMA (`paid_cent`, `open_cent`) | certo; estornada volta a abrir | certo | nenhum |
| `emporio-caixa.ts:525-533` | receber fiado | ESCREVE | n/a | `amount` = `parte` e o `CashMovement` (544) grava o MESMO `parte` | AJUSTE: com desconto/juros/multa o `CashMovement.amount` é o dinheiro (principal + acréscimos - desconto), não o `amount` da baixa |
| `emporio-caixa.ts:553` | `feitas[].amount` devolvido ao cliente da API | DINHEIRO | n/a | mostra principal | AJUSTE: decidir se o recibo mostra principal, dinheiro ou os dois |
| `emporio-caixa.ts:2290-2295` | cheque devolvido: `findFirst` + `delete` da baixa | APAGA | **QUEBRA**: se a baixa do cheque já foi estornada, apagar a original deixa a negativa solta e o título com pago NEGATIVO; e a FK `reverses_payment_id` (se Restrict) faz a transação falhar | n/a | recusar (ou tratar) cheque cuja baixa já foi estornada; nunca apagar baixa com estorno ligado |
| `emporio-caixa.ts:2329` | cheque devolvido: reabre título | SOMA | certo | certo | nenhum |
| `emporio-caixa.ts:2604-2609` | boleto devolvido: `findFirst` + `delete` | APAGA | **QUEBRA**, mesmo defeito do cheque | n/a | idem |
| `emporio-caixa.ts:2643` | boleto devolvido: reabre título | SOMA | certo | certo | nenhum |
| `emporio-caixa.ts:2959` | diferença de caixa: `findFirst` da baixa recém-criada | EXISTE (pega "a" baixa) | certo (título novo, uma baixa só) | certo | nenhum |
| `emporio-compras.ts:612-614` | compra paga: acha a baixa de `createLinkedEntry` e a atualiza | ESCREVE | certo (título novo) | certo | nenhum |
| `emporio-compras.ts:815` | cancelar compra: `count > 0` bloqueia | EXISTE | **AJUSTE**: conta estornada tem 2 baixas (a original e a negativa), então `count > 0` e a compra nunca mais cancela, embora o líquido seja zero | n/a | trocar por "tem baixa viva" (soma líquida diferente de zero ou baixa sem estorno), ou assumir a regra "estornada não cancela" de propósito |
| `emporio-despesas.ts:897-902` | `comPagamento` (`distinct entry_id`) | EXISTE | **AJUSTE**: mesmo caso; usado para impedir mexer em conta com baixa | n/a | idem |
| `emporio-despesas.ts:1456` | recálculo: `payments: { none: {} }` | EXISTE | **AJUSTE**: estornada fica fora do recálculo para sempre | n/a | idem (precisa ser decisão de produto) |
| `emporio-despesas.ts:1674,1695` | `INCLUDE_CONTA` e `viewDaConta` (pago/aberto) | SOMA | certo | certo | nenhum |
| `emporio-despesas.ts:1935-1970` | aba "Pagos" (`paid_items`, total, `expected_pct`) | LISTA + DINHEIRO | **AJUSTE**: aparece linha com valor negativo; `count` conta 2 linhas por baixa estornada; total líquido do período fica certo | **ERRA**: "Pago" soma o principal (4.500), o dinheiro foi 4.000 | exibir a negativa rotulada, e somar o dinheiro (via `CashMovement`) em vez de `amount` |
| `emporio-despesas.ts:2039` | corrigir valor da conta: `count > 0` | EXISTE | **AJUSTE**: idem compras | n/a | idem |
| `emporio-despesas.ts:2134` | pagar contas: aberto por título | SOMA | certo | certo | nenhum |
| `emporio-despesas.ts:2196-2204` | pagar contas | ESCREVE | n/a | `amount` = aberto e `CashMovement.amount` (2216) = o mesmo | AJUSTE: mesma regra do receber fiado |
| `emporio-despesas.ts:2538` | cancelar conta: `count > 0` | EXISTE | **AJUSTE**: idem compras | n/a | idem |
| `emporio-meu-dia.ts:78,89` | contas a pagar no Meu Dia | SOMA | certo | certo | nenhum |
| `emporio-meu-dia.ts:277,284` | total a pagar | SOMA | certo | certo | nenhum |
| `emporio-vendas.ts:396-403` | `montarVendas` (pago por venda) | SOMA | certo | certo | nenhum |
| `emporio-vendas.ts:1750,1834,1865,1894,1930` | criação da venda (5 baixas) | ESCREVE | n/a | `amount` = valor da parte | nenhum para venda (sem desconto de baixa); desconto de título é do fiado |
| `emporio-vendas.ts:2334-2370` | cancelar venda: percorre TODAS as baixas do título e cria a saída inversa de cada `CashMovement` de entrada | LISTA + DINHEIRO | **QUEBRA**: a baixa negativa não tem entrada de origem `venda`/`recebimento_fiado` (tem saída), então é pulada; já a ORIGINAL estornada tem entrada, e recebe uma segunda saída: devolve duas vezes o mesmo dinheiro | usa o `CashMovement` (dinheiro real): certo | pular baixa estornada (marca `reversed_at`/par) e baixa negativa |
| `emporio-vendas.ts:2888-2890` | devolução abatida do fiado: aberto | SOMA | certo | certo | nenhum |
| `emporio-vendas.ts:2925` | devolução em dinheiro: teto "recebido" | DINHEIRO | certo com a negativa (o recebido cai) | **ERRA**: teto = principal pago (4.500), mas entrou 4.000: dá para devolver em dinheiro mais do que entrou | teto deve usar o dinheiro (`CashMovement` de entrada) e não `amount` |
| `emporio-vendas.ts:2932-2935` | idem, acordo inteiro | DINHEIRO | certo | **ERRA** (mesmo motivo) | idem |
| `emporio-vendas.ts:2997` | devolução em dinheiro: acha a baixa da despesa recém-criada | EXISTE | certo | certo | nenhum |
| `emporio-vendas.ts:3028-3033` | abatimento no acordo: pago por parcela | SOMA | certo | certo | nenhum |
| `lib/emporio/vendeu-pagou.ts:216` | cancelar venda: despesa "vendeu pagou" só se sem baixa | EXISTE | **AJUSTE**: idem compras (despesa paga e estornada não cancela) | n/a | idem |

Contagem: 10 pontos em "QUEBRA/AJUSTE por negativa" (compras 815, despesas 897, 1456, 2039, 2538, vendeu-pagou 216, despesas 1935, vendas 2334, caixa 2290, caixa 2604), mais o GET e o serializer (2 pontos de contrato de API). Desconto erra em 5 pontos de DINHEIRO (despesas 1935-1970, vendas 2925, vendas 2932, e a leitura do `amount` como dinheiro em caixa 553 e nas duas escritas de `CashMovement`: caixa 544 e despesas 2216).

## 3. Os pontos da fazenda, e se a negativa alcança

A baixa negativa só nasce em lançamento do Empório. Os leitores da fazenda (`financial-reports.ts:98`, `financeiro/page.tsx:160,187`, `meu-dia.ts:108,359,486`, `herd-ledger.ts:836`, `herd-stays.ts:743`, `service-jobs.ts:769`, `contas-do-contato.ts:86,124`) filtram `establishment_id: null` (via `filtroDeArea`, `financial-area.ts:47`) ou `related_module` de fazenda. As escritas da fazenda recusam `ehDoEmporio` (`financial-payments.ts:98,193`; `financial-entries.ts:101,153`). Conclusão: a negativa não alcança a fazenda, pelo desenho atual.

Duas ressalvas:
1. A garantia é de convenção, não de banco: `FinancialEntry.establishment` é `onDelete: SetNull` (`schema.prisma`, model FinancialEntry). Se uma loja for apagada, as contas dela viram `establishment_id: null` e passam a ser lidas pelos leitores da fazenda, agora com baixas negativas. Verificar se há apagamento de `Establishment` na prática (a desconfiança é: não deve haver, mas a trava é só de uso).
2. O GET `/api/v1/financial-entries/:id/payments` serve qualquer lançamento do tenant, inclusive do Empório (ver tabela). É o único leitor de fazenda que alcança baixa de Empório.

## 4. Notas

1. `herd-ledger.ts:842` e `herd-stays.ts:749` usam "soma zero" para dizer "intocado, pode apagar o lançamento (cascata nas baixas)". Sob o plano A, "soma zero" deixa de significar "sem baixa" (original + estorno somam zero). É fazenda e a negativa não chega lá, então hoje é inofensivo; mas se o estorno um dia for aberto à fazenda, esses dois apagariam a conta e levariam o histórico junto (a FK é `onDelete: Cascade`).
2. Hoje o Empório já tem dois caminhos que APAGAM baixa (cheque e boleto devolvido, `emporio-caixa.ts:2295,2609`), e `cancelarPagamentoAction` apaga também. O estorno da spec é diferente (preserva). Convivem duas semânticas de desfazer: apagar (digitação/cheque devolvido) e estornar (baixa real revertida). O ponto de colisão está nas linhas 2290 e 2604.
3. Valor do título com juros/multa: `FinancialEntry.amount` não muda; o título quita pela soma de `amount` (principal). Os acréscimos entram só no dinheiro. Isso mantém todos os leitores de SOMA certos.
4. O "estornada em" do plano A precisa de um dono: ou a baixa original ganha `reversed_at` (denormalizado, para os leitores que pulam) ou a negativa tem `reverses_payment_id` e quem quiser saber procura o par. Recomendado: gravar os DOIS (a original com `reversed_at`, a negativa com `reverses_payment_id`), porque os leitores de existência e de cancelar venda precisam do marcador sem fazer join.

## 5. CHECKs do banco

- `FinancialPayment`: nenhum CHECK (nem de amount, nem de nada). Sem migração de remoção. Aceitar `amount < 0` não exige mexer em constraint; vale acrescentar `CHECK ("amount" <> 0)` e, se a ligação existir, `CHECK (reverses_payment_id IS NULL OR amount < 0)` e `CHECK (reverses_payment_id IS NOT NULL OR amount > 0)` para a invariante deixar de ser só comentário.
- `CashMovement_amount_positive` (`20261028180000_emporio_f3a`, linha 300): `amount > 0`. Continua válido: o estorno grava movimento INVERSO (`direction` oposta, `amount` positivo), nunca amount negativo.
- `CashMovement_exactly_one_place` (recriado em `20261105120000_emporio_caixa_turno`, linha 182, com a gerência como terceiro lugar): o movimento inverso copia as colunas de lugar do original (`establishment_id`, `bank_account_id`, `manager_establishment_id`), então continua com exatamente um. Atenção: a cópia precisa incluir `manager_establishment_id`, que é fácil esquecer.
- `CashMovement_register_in_drawer` (mesma migração, linha 187): `cash_register_id` só com `establishment_id`. O inverso na gaveta precisa de turno aberto hoje (padrão de `emporio-vendas.ts:2340`).

## 6. Recomendação: plano A, com os ajustes abaixo

Plano A (baixa negativa ligada à original) é o certo, porque:
- Os 29 leitores de SOMA, que são a maioria e os que carregam o saldo (fiado, a pagar, vendas, acordo, Meu Dia, aprovações), ficam corretos sem tocar uma linha, e falham do lado seguro: esquecer de ajustar um leitor de soma não existe.
- O plano B inverte o risco: cada um dos 29 leitores precisaria de `reversed_at: null`, e o esquecimento de UM dá saldo errado silencioso (o título volta a "aberto" mas a baixa estornada continua somando, ou o contrário). É exatamente a classe de defeito que o projeto já pagou caro (CLAUDE.md, invariante 8).

### O que o plano A exige mudar (lista exata)

Contrato e schema:
1. `prisma/schema.prisma:3288`: trocar o comentário "Sempre > 0" por "positiva na baixa, negativa no estorno (`reverses_payment_id`)"; acrescentar `reverses_payment_id`, `reversed_at`, `settlement_id` e os campos de principal/juros/multa/acréscimo/desconto; `onDelete: Restrict` na autorreferência; CHECKs da seção 5.
2. `lib/serializers.ts:195` e `payments/route.ts:37`: expor os campos novos (aditivo). Documentar em `docs/api` (o `test:docs-api` reprova rota fora de sincronia).

Dinheiro versus principal (obrigatórios por causa do desconto):
3. `emporio-caixa.ts:544` e `emporio-despesas.ts:2216`: `CashMovement.amount` = dinheiro efetivo (principal + juros + multa + acréscimos - desconto), não `amount` da baixa.
4. `emporio-vendas.ts:2925,2932`: teto de devolução em dinheiro deve vir da soma dos `CashMovement` de entrada do título (ou de uma soma de "dinheiro" gravada), não de `amount`.
5. `emporio-despesas.ts:1967,1970`: o total "Pago" do período deve somar o dinheiro (via `CashMovement` ligado, que já é lido em 1943-1954), e a lista deve rotular a baixa negativa e a estornada.
6. `emporio-caixa.ts:553`: decidir e documentar o que a API de recebimento devolve (principal, dinheiro, ou os dois).

Existência (`count > 0` / `none`) e apagar:
7. `emporio-compras.ts:815`, `emporio-despesas.ts:897,1456,2039,2538`, `lib/emporio/vendeu-pagou.ts:216`: decidir o que significa "conta com baixa" depois de estornada. Opção recomendada: "baixa viva" = baixa sem `reversed_at` e sem `reverses_payment_id` (a conta estornada volta a ser cancelável e corrigível). A opção contrária (estornada não cancela) também é coerente, mas é produto, não detalhe: perguntar.
8. `emporio-vendas.ts:2334-2370`: no `for (const fp of pagamentos)`, pular baixa com `reversed_at` e baixa com `reverses_payment_id`. Sem isso, cancelar venda cuja baixa foi estornada devolve o dinheiro duas vezes.
9. `emporio-caixa.ts:2290-2295` e `2604-2609`: recusar (ou tratar) cheque/boleto cuja baixa já foi estornada; nunca apagar baixa com par de estorno.
10. `financial.ts:186`/`createLinkedEntry`: sem mudança, mas o estorno novo deve ser função própria no módulo do Empório e passar por `ehDoEmporio`, para a fazenda continuar sem caminho de nascer negativa.

Testes: nova suíte do estorno deve incluir, no mínimo: cancelar venda após estorno (a ponta que falta), cheque devolvido após estorno, título com desconto (principal 4.500, dinheiro 4.000) e teto de devolução em dinheiro.

### Risco de cada plano

| | Plano A (negativa) | Plano B (marcar e filtrar) |
|---|---|---|
| mudanças certas de fazer | 10 pontos pontuais (acima), todos nomeados | 33 leitores do Empório (todos os `findMany/aggregate/groupBy/include payments`), mais o `include payments` de `INCLUDE_CONTA` |
| esquecer um ponto dá | erro visível e localizado (cancelar venda dobra a saída; conta estornada não cancela) | saldo errado silencioso em qualquer tela de soma |
| convivência com o banco | sem CHECK a derrubar; `CashMovement` continua positivo | sem CHECK a derrubar |
| novos leitores no futuro | entram certos por padrão | nascem errados por padrão (precisam lembrar do filtro) |
| trilha de auditoria | completa: a baixa e o estorno aparecem, com data própria | baixa fica, estorno é só um carimbo na original |
| risco que sobra | "soma zero" deixa de significar "sem baixa" (notas 1 e 4) | filtro esquecido; índice `[entry_id]` ganha filtro extra |

Decisões de produto que a spec não resolve e que o plano A deixa abertas (perguntar antes de codar): (a) conta estornada pode ser cancelada ou corrigida (pontos 7); (b) o que o recibo/API de recebimento mostra com desconto (ponto 6); (c) se o estorno tem teto (estornar mais de uma vez a mesma baixa deve ser recusado: unicidade em `reverses_payment_id`, índice único parcial).
