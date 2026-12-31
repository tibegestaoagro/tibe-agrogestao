# Empório, decisões de 31/12, plano B: as regras de dinheiro. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** sete regras de dinheiro decididas em 31/12 passam a valer antes de 04/01/2027: o teto de aprovação conta juros e multa, o pedido de gaveta vence com o caixa, a margem por produto desconta a comissão, o extrato de mês fechado entra sem gravar saldo, o quadro do Resultado bate com a DRE, e o devedor sem cadastro entra na cobrança. O "Recalcular o mês" ganha só uma prova.

**Architecture:** nenhuma migração e nenhuma rota nova. Cada regra muda numa action, com teste escrito antes; as telas só mostram o que a action passa a devolver (três campos aditivos e um estado novo de pedido, `vencido`, numa coluna que já é texto). As tarefas de servidor rodam em paralelo, cada uma na sua cópia do banco.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-31-emporio-decisoes-31-12-design.md` (Q678 a Q685; itens B1 a B7, seção 5.2). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write). O saldo nunca é gravado.
- **Merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` fresco.
- **Sem migração, sem rota nova, sem primitivo de `src/components/ui/`.** Quem se pegar editando `prisma/` saiu do plano: pare e relate.
- **Mês fechado não é reescrito.** Nenhuma tarefa muda retrato gravado de fechamento. A leitura de retrato antigo sem um campo novo usa `?? 0`.
- **Contrato:** campo só entra. `code`, `status` e `field` das recusas que já existem ficam como estão. O único valor novo é o estado `vencido` do pedido de pagamento.
- **Teste antes:** cada regra tem a conferência escrita na onda 1 e vista vermelha. Teste antigo só muda de sentido onde este plano cita a linha e a decisão.
- Toda action que escreve dinheiro continua com `registrarNoHistorico` e com a guarda do período (ou `semEfeitoNoPeriodo`, `escritaComDataDeHoje`, com motivo): o `npm run check` reprova sem isso.
- `EMP` é `src/app/(dashboard)/emporio`; `ACT` é `src/lib/actions`; `MAN` é `src/app/(dashboard)/manual/_conteudo`.
- **Banco: cada tarefa de servidor recebe a sua cópia** (D1), com as duas URLs inline. Nunca o `.env`, que é produção. Uma suíte por vez dentro da mesma cópia.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. Fixture nova usa nomes inventados.
- Branch de trabalho: `emporio-decisoes-31-12`, depois do plano A publicado.
- Comentário de código: até três linhas, só o que o código não mostra, com o código da decisão (Q678 a Q685).
- Modelos: implementação, suíte, roteiro, revisão e juiz em Sonnet; exploração em Haiku.
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar a tarefa, encerrar o Chrome de testes e o `next dev`.
- **Dias 01 a 03 do mês:** suíte ou roteiro que reprove por data tem a causa medida antes de qualquer conserto (Q692).
- As fichas de pesquisa ficam só no desktop, em `.superpowers/triagem-2026-12-31/` (fora do git). São apoio; as linhas citadas são as de 31/12.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano.

- **D1, uma cópia do banco por tarefa de servidor.** A sessão principal cria `tibe_b_1` a `tibe_b_5` a partir do `tibe_dev` (dump e restore) antes da onda 2, e cada tarefa usa a sua, com o Redis no índice 21 a 25. A `prova-suite` da onda 1 e os roteiros usam o `tibe_dev`. As cópias são apagadas no fecho.
- **D2, o teto (B1).** O valor comparado é o maior entre (a) o principal mais os cheques e (b) o dinheiro que sai, com juros e multa automáticos calculados na data da baixa. O que o pedido grava não muda (Q679). A tarefa começa reproduzindo o defeito visto na leitura, antes de mexer.
- **D3, o pedido vencido (B2).** Estado `vencido`. `reason`: "O caixa do pedido foi fechado antes da aprovação." Histórico com ação nova `pagamento.vencer`, rótulo "Pedido de pagamento vencido". O fechamento devolve `expired_payment_requests` (número). A leitura do turno aberto devolve `pending_payment_requests` (número). Quem pediu recebe email, assunto "Pedido de pagamento cancelado: o caixa foi fechado"; sem WhatsApp, porque o agente está sem número. Na tela de Aprovações o rótulo é "Vencido".
- **D4, o aviso antes de fechar (B2).** No painel de encerrar o caixa, com `pending_payment_requests` maior que zero: "Há N pedido(s) de pagamento desta gaveta aguardando aprovação. Ao fechar, eles são cancelados e as contas voltam ao A pagar." Com um: "Há 1 pedido de pagamento desta gaveta aguardando aprovação. Ao fechar, ele é cancelado e a conta volta ao A pagar." As duas frases inteiras no fonte.
- **D5, a margem (B3).** A comissão da venda e o crédito de franqueado das vendas antigas (Q490) são rateados por item pelo valor do item, com as mesmas funções que a devolução já usa: `rateioPorItemCent` para a comissão (é a que `parteDaComissaoPorItem` chama) e `parteDoCreditoPorItemCent` para o crédito, as duas em `src/lib/emporio/rateio-impresso.ts`, com os itens em ordem de `id`. O centavo que sobra do rateio vai para a última linha com valor, como a função já faz. (Texto corrigido em 31/12, durante a execução: a primeira redação citava `ratear` e "o item de maior valor", o que não é o que a spec, Q681, manda.)
- **D6, o recálculo (B4).** Só prova e texto. Nenhuma linha de `ACT/emporio-despesas.ts` muda por este item.
- **D7, o extrato (B5).** Frase da tela: "O extrato entrou, mas o saldo de dd/mm/aaaa não foi gravado: o mês está fechado. Para gravá-lo, reabra o mês e informe o saldo." Histórico: a frase de hoje, com ", sem gravar o saldo (mês fechado)" no fim.
- **D8, o quadro (B6).** `losses_detail.handover_differences` em reais (positivo é perda). Cada loja de `stores` ganha `archived: boolean`. "Apuração diferente de zero": algum valor em centavos da apuração da loja no período é diferente de zero. `lerVisao` passa a trazer também as lojas arquivadas, e cada leitura tira as arquivadas de apuração zerada depois de apurar.
- **D9, o devedor sem cadastro (B7).** Chave do grupo: o nome digitado, aparado e em minúsculas. Nas leituras, `customer_id: null`, `customer_name` com o nome como foi digitado no título mais antigo do grupo, `phone: null`. Nome igual ao de um cliente cadastrado não se junta ao cliente. No Meu Dia, o item aparece só para quem passa em `dinheiro`, com link para `/emporio/financeiro/receber`.
- **D10, a documentação num lugar só.** `endpoints.ts` é de uma tarefa (T8), para as de servidor não disputarem o arquivo.
- **D11, a prova nos dois sentidos dos roteiros.** Por roteiro: desfazer à mão o conserto que ele confere, ver as conferências novas reprovarem, refazer, ver passar.

## Review Focus

1. **O pedido que funciona hoje continua igual.** A `m172` seção 6 (pedido sem `valores`, total de 1.000 sem encargo, aprovação pagando 1.022,33) fica verde sem alteração; a `m142` seção 7 (desconto não esconde conta grande) também (T1; T2).
2. **Fechar o caixa nunca falha por causa do pedido.** Falha no envio do email não desfaz o fechamento; pedido de outra gaveta, e pedido pela conta bancária, não vencem; fechar duas vezes com a mesma chave não vence nada a mais nem manda dois emails (T1; T3).
3. **A DRE não dobra.** Com diferença de malote no mês, o resultado da DRE é o mesmo de antes desta entrega, e o do quadro passa a ser igual ao dela. Retrato antigo, sem o campo, é lido como zero (T1; T5).
4. **A soma por produto fecha com o mês.** Na mesma massa, com devolução parcial de venda comissionada e com uma venda antiga de franqueado, a soma das margens por produto é igual à margem do mês, ao centavo (T1; T7).
5. **O extrato em mês aberto não muda.** Continua gravando o saldo nos dois lugares, com `balance_skipped === null`; o mesmo arquivo reenviado continua `IMPORT_REPEATED` (T1; T4).
6. **O devedor sem cadastro não entra onde não deve.** `listarFiadoAction`, o limite de crédito e a ficha do cliente não mudam; título avulso ainda não vencido não entra nos vencidos; o Vendedor não recebe o item no Meu Dia (T1; T6).

## Ondas

| onda | tarefa | agente | banco | depende de |
|---|---|---|---|---|
| 1 | T1, suítes escritas da spec | `prova-suite` | `tibe_dev` | nenhuma |
| 2 | T2, teto pelo total que sai (B1) | `servidor-acao` | `tibe_b_1` | T1 |
| 2 | T3, pedido de gaveta vence com o caixa (B2, servidor) | `servidor-acao` | `tibe_b_2` | T1 |
| 2 | T4, extrato em mês fechado (B5, servidor) | `servidor-acao` | `tibe_b_3` | T1 |
| 2 | T5, quadro igual à DRE (B6, servidor) | `servidor-acao` | `tibe_b_4` | T1 |
| 2 | T6, devedor sem cadastro na cobrança (B7, servidor e telas dele) | `servidor-acao` | `tibe_b_5` | T1 |
| 3 | T7, margem com comissão (B3) | `servidor-acao` | `tibe_b_4` | T5 |
| 3 | T8, documentação da API | `servidor-acao` | `tibe_b_1` | T2 a T6 |
| 3 | T9, telas: caixa, aprovações, extrato, resultado e Manual | `tela-pagina` | não | T3, T4, T5 |
| 4 | T10, roteiros do caixa e do extrato | `prova-viva` | `tibe_dev` | T9 |
| 5 | T11, roteiros do resultado e da cobrança | `prova-viva` | `tibe_dev` | T10 |
| 6 | T12, juiz | `prova-juiz` | não | T11 |
| 7 | T13, fecho | sessão principal | sim | T12 |

As tarefas de uma mesma onda têm arquivos totalmente disjuntos. T5 e T7 mexem no mesmo arquivo (`ACT/emporio-resultado.ts`), por isso estão em ondas seguidas. As ondas 4 e 5 são em série porque dividem o navegador.

**Depois de cada onda de produto (2 e 3), a sessão principal roda:** `npx tsc --noEmit`, `npm run lint`, `npm run check`, e as suítes da T1, uma por vez, no `tibe_dev`. Depois da onda 3, a suíte inteira nas quatro cópias. Commit por tarefa, na ordem da onda, com o `HEAD` fresco antes de cada um.

---

### Task 1: suítes escritas da spec

**Agente:** `prova-suite` (sonnet). **Depende-de:** nenhuma. **Usa o `tibe_dev`.**

**Arquivos:**
- Criar: `scripts/m293-emporio-pedido-de-gaveta-vence.test.ts`; alterar `package.json` (entrada `test:m293`). Se a `m293` já existir, use o próximo número livre e diga qual.
- Alterar: `scripts/m172-*.test.ts`, `scripts/m203-emporio-arquivar-conta.test.ts`, `scripts/m176-*.test.ts`, `scripts/m182-*.test.ts`, `scripts/m230-*.test.ts`, `scripts/m144-*.test.ts`

Escreva da spec e das decisões D2 a D9, sem ler a implementação além do preciso para montar a fixture. Pela ROTA sempre que a suíte já trabalha assim. As conferências novas nascem vermelhas, menos as do B4 e as do Review Focus 1 e 5, que nascem verdes e precisam continuar verdes.

- [ ] **Passo 1: `m172`, o teto (B1, D2).** Teto de R$ 500,00, ator Financeiro (não é da conta), empresa com regra automática de multa que dá R$ 20,00 no título vencido usado.

| caso | exige |
|---|---|
| título vencido, aberto 400, pago pela tela (o corpo leva `valores` com a multa de 20, dinheiro 420) | paga direto: `status` de pago, dinheiro 420, nenhum pedido criado |
| título vencido, aberto 490, corpo com `valores` e multa de 20 (dinheiro 510) | vira pedido (`waiting_approval`); pelo banco, `total` do pedido igual a 510 e as origens somam 510; aprovado no mesmo dia pelo dono, paga 510 |
| o mesmo título (outro, igual), corpo sem `valores` | vira pedido; pelo banco, `total` igual a 490, como o pedido sem `valores` já grava hoje; aprovado no mesmo dia, paga 510 |
| título em dia, aberto 490, sem encargo | paga direto, como hoje |
| título de 1.000 com desconto de 600 (o caso da `m142` seção 7) | continua virando pedido: rode a `m142` e confirme que a seção 7 está verde sem alteração |

Antes de escrever, rode o primeiro caso contra o código de hoje e anote no relato o que ele devolve (a leitura do código sugere `AMOUNT_EXCEEDS_OPEN`).

- [ ] **Passo 2: `m293`, o pedido de gaveta (B2, D3, Review Focus 2).** Loja com dois caixas abertos (C1 e C2) e uma conta bancária; teto ligado; o Gestor pede quatro pagamentos acima do teto: P1 pela gaveta de C1; P2 pela gaveta de C2; P3 pela conta bancária; P4 com duas origens (gaveta de C1 e conta bancária).

| passo | exige |
|---|---|
| leitura do turno de C1 (`GET cash/sessions/:id`) | `pending_payment_requests === 2` |
| encerrar C1 | 200; `expired_payment_requests === 2`; pelo banco, P1 e P4 com `status === "vencido"`, `reason === "O caixa do pedido foi fechado antes da aprovação."` e `decided_at` preenchido; P2 e P3 seguem `pendente` |
| Histórico | uma linha `pagamento.vencer` por pedido vencido |
| as contas de P1 e de P4 | voltam a poder ser pagas (o pagamento direto abaixo do teto de uma delas, por outra origem, passa) |
| aprovar P1; recusar P4 | 409 `PEDIDO_NAO_PENDENTE` |
| `GET payment-requests?status=vencido` | lista P1 e P4 |
| encerrar C1 de novo, com a mesma chave | a mesma resposta, e nada mais vence |
| encerrar C2 com o envio de email falhando (troque o transporte por um que lança) | o fechamento responde 200, e P2 fica `vencido` |

- [ ] **Passo 3: `m230`, a margem (B3, D5, Review Focus 4).** Massa do mês numa loja: venda comissionada de dois produtos; devolução parcial de um item dela; uma venda antiga com crédito de franqueado (`franchisee_credit_charged = false`); uma venda de margem positiva de R$ 1,00 antes da comissão e negativa depois. Exige: a soma de `margin` de `GET result/products` é igual à margem do mês do quadro, ao centavo; a venda de R$ 1,00 aparece em `GET result/negative-sales`; a soma das margens do "Resultado por item" (`lerResultadoPorItemAction`) é igual às outras duas.

- [ ] **Passo 4: `m203`, o recálculo (B4, D6).** Despesa fixa de R$ 1.000,00 em três lojas, com base que dá 500, 300 e 200. Arquive à mão a conta de 300 e recalcule: a de 300 continua cancelada e não é recriada; as outras duas ficam com 500 e 200; a soma das ativas é 700. Nasce verde: é o comportamento de hoje, fixado.

- [ ] **Passo 5: `m176`, o extrato (B5, D7, Review Focus 5).** Na seção 6 (OFX com saldo de mês fechado): a resposta traz `balance_skipped` com `balance_on`, `bank_balance` e `message` igual à frase da D7 com a data do saldo; pelo banco, nenhum `EmporioBankBalanceCheck` daquela conta e data, e a importação com `bank_balance` e `bank_balance_on` nulos; os lançamentos entraram. Caso novo, mês aberto: `balance_skipped === null`, o `EmporioBankBalanceCheck` existe com `source === "ofx"`, e reenviar o arquivo devolve `IMPORT_REPEATED`.

- [ ] **Passo 6: `m182`, o quadro (B6, D8, Review Focus 3).** Guarde, antes de qualquer mudança de produto, o resultado da DRE do mês da seção 4 (com diferença de malote): a conferência exige que esse número não mude. Exige: `result` do quadro igual ao da DRE no mesmo mês e loja; `losses_detail.handover_differences` igual à diferença; loja arquivada com venda no mês aparece em `stores` com `archived === true`, e a arquivada sem nada no mês não aparece; a linha 453 troca de sentido (o retrato passa a gravar a arquivada com movimento no quadro); um retrato gravado antes, sem o campo, é lido com `handover_differences === 0`.

- [ ] **Passo 7: `m144`, o devedor sem cadastro (B7, D9, Review Focus 6).** Três contas a receber avulsas sem cliente: "Sitio Boa Vista" vencida de 100; "SITIO BOA VISTA " vencida de 50; "Chacara Nova" que vence no mês que vem. E um cliente cadastrado de nome "Sitio Boa Vista" com fiado vencido de 30.

| leitura | exige |
|---|---|
| idade da dívida (`finance/reports/receivables-aging`) | uma linha com `customer_id === null`, `customer_name === "Sitio Boa Vista"`, total 150; a linha do cliente cadastrado separada, com 30; "Chacara Nova" não está nos vencidos |
| vencidos do resumo (`finance/today`) | a contagem de devedores vencidos sobe em 1 pelo grupo sem cadastro, e o valor em 150 |
| Meu Dia, como Financeiro | um item do devedor "Sitio Boa Vista", com link para `/emporio/financeiro/receber` |
| Meu Dia, como Vendedor | o item não aparece |
| `listarFiadoAction`, ficha e limite de crédito do cliente cadastrado | iguais a antes (as conferências da seção 3 seguem verdes sem alteração) |
| CSV da idade da dívida | a linha do devedor sem cadastro, com o nome |

- [ ] **Passo 8: rodar e relatar.** Cada suíte tocada, uma por vez, com as URLs do `tibe_dev` inline, mais `test:m142` e `test:m158`. Relate, por suíte, quantas novas reprovaram e a frase de cada uma, e confirme que as antigas seguem verdes. Conferência nova que passa antes do conserto (fora o B4 e os casos de "continua igual") não discrimina: reescreva.

---

### Task 2: teto pelo total que sai

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Banco:** `tibe_b_1`. **Item:** B1.

**Arquivos:**
- Alterar: `ACT/emporio-despesas.ts` (só `pagarDespesas`, bloco do teto, linhas 3839 a 3920 em 31/12)

- [ ] **Passo 1: reproduzir.** Rode `test:m172` e confirme os casos novos vermelhos, com o motivo de cada um no relato.
- [ ] **Passo 2: o conserto (D2, Q678, Q679).** No bloco do teto, `carregarContasDoPagamento` passa a receber `{ dataBaixa: diaIsoEmBrasilia(pagoEm) }`, menos quando a conta nasce paga (`txExistente`). A comparação é `Math.max(dinheiro que sai, principal mais cheques) > teto`. Onde o pedido é criado sem `valores`, o `total` gravado continua sendo o aberto sem encargo automático: se a mesma variável passou a incluir o encargo, calcule o total do pedido à parte.
- [ ] **Passo 3: quem mais usa o caminho.** Confira, lendo, que lote (`ACT/emporio-lote.ts:75`), conta que nasce paga (`emporio-despesas.ts:4246`), lançamento direto, tarifa de transferência e nota lançada não mudam de resultado: nenhum deles leva encargo automático. Diga no relato o que olhou em cada um.
- [ ] **Rodar, uma por vez:** `test:m172`, `test:m142`, `test:m147`, `test:m272`, `test:m137`. Todas verdes.

---

### Task 3: pedido de gaveta vence com o caixa (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Banco:** `tibe_b_2`. **Item:** B2.

**Arquivos:**
- Alterar: `ACT/emporio-turno.ts` (`encerrarTurnoAction` e a leitura do turno), `ACT/emporio-aprovacoes.ts`
- Alterar: `src/lib/emporio/pedido-pagamento.ts`, `src/lib/emporio/historico.ts`
- Alterar: `src/app/api/v1/emporio/payment-requests/route.ts` (o enum do filtro `status`)

**Interfaces (o que T8 e T9 consomem):**
- Estado `vencido` em `StatusDoPedido`; `TurnoGravadoView.expired_payment_requests: number`; a view do turno lido com `pending_payment_requests: number`.
- `avisarSolicitanteDoVencimento(db, pedidos)` em `pedido-pagamento.ts`: envia o email da D3 e nunca lança.

- [ ] **Passo 1.** Dentro da transação de `encerrarTurnoAction`, depois de fechar o turno: buscar os pedidos `pendente` cujo `cash_register_id` é o do turno, ou que tenham uma origem com esse caixa em `pay_input.origens`; gravar `status`, `reason` e `decided_at` (D3); `registrarNoHistorico` com `pagamento.vencer`, uma linha por pedido.
- [ ] **Passo 2.** Depois da transação, `avisarSolicitanteDoVencimento`, dentro de `try` que só registra a falha. A repetição pela mesma chave (`turnoGravado`) não vence nem avisa de novo, e devolve o mesmo número.
- [ ] **Passo 3.** `emporio-aprovacoes.ts`: `vencido` em `STATUS` e nos filtros dos decididos (linhas 62 e 68). Aprovar ou recusar um vencido continua devolvendo `PEDIDO_NAO_PENDENTE`.
- [ ] **Passo 4.** A conta de um pedido vencido deixa de estar "em aprovação" (`contaEmAprovacao`, `pedido-pagamento.ts:112`): confira que a função olha só `pendente`; se não, corrija.
- [ ] **Rodar, uma por vez:** `test:m293`, `test:m92`, `test:m147`, `test:m172`, `test:m272`. Todas verdes.

---

### Task 4: extrato em mês fechado (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Banco:** `tibe_b_3`. **Item:** B5.

**Arquivos:**
- Alterar: `ACT/emporio-conciliacao.ts` (`importarOfxAction`, linhas 84 a 200 em 31/12)

**Interfaces:**
- A resposta da importação ganha `balance_skipped: { balance_on: string; bank_balance: number; message: string } | null`.

- [ ] Com `ofx.ledger`, dentro da transação: `guardaDoPeriodo` com a empresa da conta, o tipo `financeiro` e a data do saldo. Se ela recusar: não criar o `EmporioBankBalanceCheck`; gravar `bank_balance` e `bank_balance_on` nulos; frase do Histórico e `balance_skipped` conforme a D7. Se não recusar, tudo como hoje e `balance_skipped: null`.
- [ ] A action deixa de ser `semEfeitoNoPeriodo` só se o `npm run check` pedir: a guarda é chamada para decidir, não para recusar. Explique no relato como ficou a marcação.
- [ ] **Rodar, uma por vez:** `test:m176`, `test:m158`, `test:m160`. Todas verdes.

---

### Task 5: quadro igual à DRE (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Banco:** `tibe_b_4`. **Item:** B6.

**Arquivos:**
- Alterar: `ACT/emporio-resultado.ts` (`ApuracaoDaLoja`, `apurarLoja`, `montarQuadro`, `lerVisao`, `resultadoPorLojaAction`)
- Alterar: `ACT/emporio-dre.ts` (linhas 209 a 214 em 31/12), `ACT/emporio-fechamentos.ts` (`montarRetratoEconomico`)

**Interfaces (o que T7, T8 e T9 consomem):**
- `ApuracaoDaLoja.diferencaEntregaCent: number` (novo, fora de `perdasCent`).
- `losses_detail.handover_differences: number`; cada loja de `stores` com `archived: boolean`.
- `lerVisao` devolve as lojas com `archived_at`; `semMovimento(apuracao): boolean` exportada, para quem filtra depois de apurar.

- [ ] **Passo 1.** `apurarLoja` lê `CashHandover.difference` por `confirmed_at` na janela (a mesma consulta que `emporio-dre.ts` faz hoje) e devolve `diferencaEntregaCent`. `perdasCent` não muda.
- [ ] **Passo 2.** `emporio-dre.ts` deixa de consultar e lê `apuracao.diferencaEntregaCent ?? 0`. O resultado da DRE não pode mudar (Review Focus 3).
- [ ] **Passo 3.** `montarQuadro` soma o campo em `losses` e em `result`, e na linha por loja, sempre com `?? 0`; `losses_detail.handover_differences`.
- [ ] **Passo 4.** `lerVisao`, `resultadoPorLojaAction` e `montarRetratoEconomico`: lojas arquivadas entram, e saem depois de apuradas se `semMovimento`. Mês fechado continua lendo o retrato gravado, sem recalcular.
- [ ] **Rodar, uma por vez:** `test:m182`, `test:m83`, `test:m84`, `test:m179`, `test:m184`, `test:m187`, `test:m188`. Todas verdes; a `m182:453` já vem com o sentido novo da T1.

---

### Task 6: devedor sem cadastro na cobrança

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Banco:** `tibe_b_5`. **Item:** B7.

**Arquivos:**
- Alterar: `ACT/emporio-caixa.ts` (só `entradasAbertas`, perto da linha 161: devolver `emporio_other_name`)
- Alterar: `ACT/emporio-meu-dia.ts`, `ACT/emporio-relatorios-financeiro.ts`, `ACT/emporio-financeiro.ts` (os vencidos do resumo, linhas 445 a 476 e 535 a 542 em 31/12)
- Alterar: `EMP/_components/financeiro-relatorios.tsx` (a `key` da linha), `EMP/_components/csv-financeiro.ts`, e a folha impressa da idade da dívida em `EMP/imprimir/relatorio/[tipo]`

- [ ] As três leituras somam as contas avulsas vencidas sem cliente, agrupadas conforme a D9. `listarFiadoAction` não muda (Review Focus 6).
- [ ] Meu Dia: chave `outro:<nome em minúsculas>`, título com o nome, só para quem passa em `dinheiro`.
- [ ] Idade da dívida: a linha sem cadastro na tela (sem link, `NomeDoCliente` já trata id nulo), no CSV e na folha. A `key` da tabela usa o id do cliente ou, sem ele, `outro:<nome>`.
- [ ] **Rodar, uma por vez:** `test:m144`, `test:m101`, `test:m105`, `test:m85`, `test:m157`, `test:m98`, `test:m151`. Todas verdes.

---

### Task 7: margem com comissão

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T5. **Banco:** `tibe_b_4`. **Item:** B3.

**Arquivos:**
- Alterar: `ACT/emporio-resultado.ts` (`vendasDetalhadas`, `produtosDoMesAction`, `vendasComMargemNegativaAction`), `ACT/emporio-itens.ts` (`lerResultadoPorItemAction`)

- [ ] `vendasDetalhadas` seleciona `seller_commission` e o crédito de franqueado das vendas antigas, como `margemDaJanela` (linhas 282 a 302) já lê.
- [ ] Produtos: a comissão e o crédito da venda entram em `variable_expenses` de cada produto, rateados conforme a D5; a comissão devolvida sai, rateada pelo valor devolvido de cada item.
- [ ] Negativas: `margin` subtrai a comissão e o crédito da venda. A `cause` de quem fica negativo só por isso é `despesas_da_venda`.
- [ ] Resultado por item: a mesma regra, com as mesmas funções.
- [ ] **Rodar, uma por vez:** `test:m230`, `test:m84`, `test:m249`, `test:m279`, `test:m229`. Todas verdes.

---

### Task 8: documentação da API

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T2 a T6. **Banco:** `tibe_b_1`.

**Arquivos:**
- Alterar: `src/app/(public)/docs/api/endpoints.ts`

- [ ] Teto e `payables/pay` (linhas 405 e 1919 em 31/12): "o teto compara o maior entre o principal e o dinheiro que sai, com juros e multa". `payment-requests` (1728, 1736, 1744): o estado `vencido` e o filtro. Encerrar turno: `expired_payment_requests`; leitura do turno: `pending_payment_requests`. `statement-imports` (2119, 2122): `balance_skipped`. `result` (1955, 1995): `handover_differences` e `archived`. `result/products` e `negative-sales` (1963, 1971): a comissão entra. `receivables-aging` (1769) e `finance/today`: `customer_id` e `phone` podem vir nulos, devedor sem cadastro.
- [ ] **Rodar:** `test:docs-api`. Verde.

---

### Task 9: telas e Manual

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T3, T4, T5.

**Arquivos:**
- Alterar: `EMP/_components/encerrar-turno-form.tsx`, `EMP/_components/financeiro-aprovacoes.tsx`
- Alterar: `EMP/_components/importar-ofx-form.tsx`
- Alterar: `EMP/_components/resultado-mes.tsx`
- Alterar: `MAN/partes-tarefa-4.tsx` (só os trechos citados abaixo)

- [ ] **Encerrar o caixa (D4).** O painel recebe `pending_payment_requests` do turno e mostra o aviso da D4, com `role="status"`, acima do botão de confirmar. Depois de fechar, se `expired_payment_requests` for maior que zero, o aviso de sucesso diz quantos pedidos foram cancelados.
- [ ] **Aprovações.** Rótulo "Vencido" para o estado novo, com o `reason` na linha, sem botões de aprovar e recusar.
- [ ] **Extrato (D7).** Com `balance_skipped`, o painel mostra a `message`, em aviso de atenção, junto do resumo da importação.
- [ ] **Resultado.** No detalhe das perdas, a linha "Diferença de entrega" quando `handover_differences` não é zero; na lista de lojas, "(arquivada)" depois do nome quando `archived`.
- [ ] **Manual.** Em `partes-tarefa-4.tsx`: no trecho das Aprovações, "Se o caixa do pedido fecha antes da aprovação, o pedido é cancelado e a conta volta ao A pagar: peça de novo no turno seguinte."; no trecho de importar o extrato, a frase da D7 resumida ("Extrato de mês fechado entra sem gravar o saldo."); no trecho da idade da dívida, "Conta a receber de quem não tem cadastro aparece com o nome digitado."
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`.

---

### Task 10: roteiros do caixa e do extrato

**Agente:** `prova-viva` (sonnet). **Depende-de:** T9. **Usa o `tibe_dev` e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-turno.py` e o cenário dele
- Alterar: `scripts/navegador/emporio-conciliacao.py` e o cenário dele

- [ ] **`emporio-turno`.** O cenário ganha o teto ligado e um pedido de pagamento pendente pela gaveta do caixa aberto. Conferências: o painel de encerrar mostra a frase da D4 no singular; depois de fechar, em Aprovações (como dono) o pedido está "Vencido", com o motivo; em A pagar a conta voltou a ter o botão de pagar.
- [ ] **`emporio-conciliacao`.** O cenário ganha um mês fechado e um arquivo OFX com saldo nesse mês. Conferências: a frase da D7 aparece no painel; os lançamentos do arquivo estão na lista; a tabela de saldos não ganhou linha naquela data.
- [ ] **Prova nos dois sentidos (D11)**, por roteiro.
- [ ] Encerrar o Chrome de testes e o `next dev` ao terminar.

---

### Task 11: roteiros do resultado e da cobrança

**Agente:** `prova-viva` (sonnet). **Depende-de:** T10. **Usa o `tibe_dev` e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-f4a.py` ou `emporio-f4b.py` (o que já abre o quadro e os produtos) e o cenário dele
- Alterar: `scripts/navegador/emporio-relatorios-exportacao.py` e o cenário dele

- [ ] **Resultado.** O cenário ganha uma entrega de malote confirmada com diferença e uma venda comissionada. Conferências: a linha "Diferença de entrega" no quadro; o resultado do quadro igual ao da DRE do mesmo mês (abra as duas telas e compare o número); a margem do produto vendido já sem a comissão.
- [ ] **Cobrança.** O cenário ganha uma conta a receber avulsa vencida, sem cliente, com nome inventado. Conferências: o nome aparece na idade da dívida, sem link; o resumo do Financeiro conta o devedor; o Meu Dia do Financeiro mostra o item e leva ao A receber.
- [ ] **Prova nos dois sentidos (D11)**, por roteiro.
- [ ] `npm run textos-defasados`: corrigir o que ainda espere texto apagado por este plano, e relatar.
- [ ] Encerrar o Chrome de testes e o `next dev` ao terminar.

---

### Task 12: juiz

**Agente:** `prova-juiz` (sonnet). **Depende-de:** T11.

Recebe só a spec, este plano e o range (do commit de início do plano B até o `HEAD`). Não recebe relato de quem implementou, e não toma mensagem de commit como verdade.

Rubrica:

1. Cada item B1 a B7 está no código como a spec e as decisões D2 a D9 descrevem, com as frases exatas.
2. Os seis itens do Review Focus têm teste, e o teste discrimina (o juiz escolhe quatro, desfaz o conserto numa cópia de trabalho limpa e roda).
3. Nada em `prisma/`, nenhuma rota nova; nenhum `code`, `status` ou `field` de recusa existente trocado; mês fechado não é reescrito.
4. O dinheiro fecha: a DRE não mudou de resultado; a soma por produto fecha com o mês; o pedido gravado não mudou nos casos que já funcionavam.
5. Toda escrita nova tem Histórico e a marcação do período.
6. Os testes que mudaram de sentido (`m182:453` e os que a suíte inteira apontou) mudaram pelo que a spec decide.
7. A documentação e o Manual dizem o que o sistema faz agora.

- [ ] Despachar, conferir os números do veredito antes de aceitar ou contestar, e confirmar com `git status` que o juiz não escreveu nada.

---

### Task 13: fecho (sessão principal)

- [ ] `npm run textos-defasados`; `npx tsc --noEmit`, `npm run lint`, `npm run check`.
- [ ] A suíte inteira, nas quatro cópias do banco local. Apagar `tibe_b_1` a `tibe_b_5`.
- [ ] Todos os roteiros `emporio-*`, em pistas. Vermelho que não seja desta entrega entra no relatório com a causa medida.
- [ ] Baixa em `docs/agents/dividas.md`: saem as partes fechadas de 2.63, 2.66 (com o texto corrigido: o código já fazia), 5.36, 5.45, 5.47, 5.50 e 5.62; a 5.84 recebe o limite do recálculo e o que as tarefas relatarem.
- [ ] Handoff (`docs/agents/current-handoff.md`): estado, commits, o que foi provado e o olho humano que fica.
- [ ] Relatório ao usuário, com as decisões tomadas durante a execução, e pedido de autorização para o merge e o push na `main`. Sem migração.

---

## Adendo de 31/12, durante a execução: Task 14 (Q693)

O juiz (Task 12) achou que o pedido com juros automáticos, aprovado em outro dia, deixava centavos em aberto. O usuário decidiu em 31/12: quitar com os juros do dia da aprovação (Q693 da spec).

**D12, a regra.**

- **A marca.** Ao criar o pedido, cada item de `pay_input.valores` que QUITA a conta (o principal resolvido na data do pedido é o aberto inteiro) com juros e multa automáticos (`interest` e `fine` não informados) é gravado com a marca de quitação e com o aberto da conta naquele momento. O nome dos campos internos de `pay_input` é de quem implementa. Pedido sem a marca (antigo, parcial, ou com juros ou multa digitados) segue como hoje.
- **A aprovação.** O item marcado é pago com o dinheiro que a conta pede no dia da aprovação: aberto, mais juros e multa do dia, mais `other_charges`, menos `discount`. A conta fica quitada. Os itens sem a marca pagam o `amount` guardado.
- **O aberto mudou.** Se o aberto de uma conta marcada é diferente do guardado na marca, a aprovação recusa com `PEDIDO_DESATUALIZADO` (409, `request_id`), como já faz, e nada é gravado.
- **As origens.** Com uma origem só, ela leva o total do dia. Com várias, a diferença entre o total do dia e o `total` do pedido entra na PRIMEIRA origem; as outras ficam com o valor guardado. O saldo de cada origem é conferido de novo, como hoje. Se a diferença for negativa e deixar a primeira origem em zero ou menos, a aprovação recusa com `PEDIDO_DESATUALIZADO` (409, `request_id`), nada é gravado, e a leitura traz `total_today` nulo (achado do juiz no re-julgamento).
- **A leitura.** `PedidoDePagamentoView` ganha `total_today: number | null`: em pedido `pendente` com ao menos um item marcado, o dinheiro que a aprovação pagaria hoje; nulo nos demais. Pode ser igual a `total`.
- **O que não muda.** `total`, `origens` e o resto de `pay_input` continuam como o pedido gravou. A resposta de `approve` já traz `paid`. Nenhum `code`, `status` ou `field` de recusa muda. Sem migração.
- **A tela.** Em Aprovações, o pedido pendente com `total_today` diferente de `total` mostra, no cartão: "Hoje este pagamento sai por R$ X: os juros mudaram desde o pedido. Aprovar quita a conta com os juros de hoje." A confirmação "Aprovar e pagar" mostra o mesmo valor de hoje.
- **O Manual.** No passo das Aprovações, depois de "Aprovar paga exatamente esses valores; se o aberto da conta mudou desde o pedido, a aprovação recusa e nada é gravado.", entra: "O pedido que quita uma conta com juros e multa calculados pelo sistema, sem nenhum dos dois digitado, é pago com os juros do dia da aprovação, para a conta não ficar com resto: a tela mostra o valor de hoje."

### Task 14a: suíte (da regra, antes do código)

**Agente:** `prova-suite` (sonnet). **Arquivos:** `scripts/m172-emporio-juros-e-multa-pagar.test.ts`.

- [ ] Seção nova. Regra de encargos com multa de 4% e juros de 1,225% ao mês; teto de R$ 500,00; conta vencida de R$ 490,00. O dia seguinte é simulado recuando um dia o vencimento da conta, direto no banco, depois de criado o pedido.
- [ ] (a) Pedido que quita (o corpo leva `valores` com o dinheiro do dia, sem `interest` nem `fine`): envelhecido um dia, `total_today` é o aberto mais a multa mais os juros do novo atraso; aprovar quita a conta (nada em aberto), o dinheiro que sai é `total_today`, e `paid.cash_amount` também.
- [ ] (b) O mesmo pedido aprovado no mesmo dia paga o `total`, e `total_today` é igual a `total`.
- [ ] (c) Pedido parcial (dinheiro menor que o de quitar): `total_today` nulo; envelhecido, aprovar paga exatamente o valor guardado.
- [ ] (d) Pedido com juros e multa digitados: `total_today` nulo; paga os valores guardados.
- [ ] (e) O aberto mudou depois do pedido: `409 PEDIDO_DESATUALIZADO`, nada gravado.
- [ ] (f) Duas origens: a diferença do dia entra na primeira; a segunda fica com o valor guardado.
- [ ] (g) Pedido sem a marca (gravado direto no banco, com `valores` de quitar e sem a marca): comportamento de antes, paga o valor guardado.

### Task 14b: servidor e documentação da API

**Agente:** `servidor-acao` (sonnet). **Arquivos:** `ACT/emporio-despesas.ts` (a marca, na criação do pedido), `ACT/emporio-aprovacoes.ts` (a aprovação), `src/lib/emporio/pedido-pagamento.ts` (tipos e `total_today`), `src/app/(public)/docs/api/endpoints.ts`.

- [ ] Implementar a D12. Rodar `test:m172`, `test:m293`, `test:m142`, `test:m147`, `test:m272`, `test:m137`, `test:docs-api`.

### Task 14c: tela, Manual e os textos do juiz

**Agente:** `tela-pagina` (sonnet). **Depende-de:** 14b. **Arquivos:** `EMP/_components/financeiro-aprovacoes.tsx`, `MAN/partes-tarefa-4.tsx`, `EMP/_components/estatisticas-itens.tsx`, `EMP/_components/estatisticas-visao-geral.tsx`.

- [ ] A tela e o Manual da D12.
- [ ] Achados do juiz: `estatisticas-itens.tsx` (a frase da despesa variável passa a citar a comissão do vendedor e o crédito de franqueado das vendas antigas, e que o devolvido volta); `partes-tarefa-4.tsx` (a frase da Contribuição, do mesmo jeito, e a nota seguinte sobre os números não serem iguais); `estatisticas-visao-geral.tsx` ("(arquivada)" depois do nome da loja arquivada no cartão).
