# Empório, Documento Mestre, Entrega 2a: baixa parcial, liquidação, estorno e saldo negativo. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** dar às contas a pagar e a receber do Empório baixa parcial, liquidação agrupada e estorno com motivo que nunca apaga a baixa, e deixar a conta bancária ficar negativa com aviso.

**Architecture:** plano A da auditoria (C1): o estorno é uma `FinancialPayment` com `amount` NEGATIVO ligada à original, mais um `CashMovement` inverso na data do estorno; a soma das baixas continua sendo o pago do título, então os 29 leitores de soma não mudam. Os 10 pontos que a auditoria marcou (travas de "tem baixa", cancelar venda, cheque e boleto devolvidos, aba Pagos, rota de listagem) são ajustados nesta entrega. Toda operação de pagar e receber passa a gravar uma `EmporioSettlement` (liquidação) que agrupa as baixas.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL 17, Zod 4, suítes `tsx`, roteiros do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.3 (Q400, Q401, Q402, C1, C5). Auditoria que decide o plano A: [2026-12-01-emporio-mestre-entrega-2-auditoria-baixas.md](2026-12-01-emporio-mestre-entrega-2-auditoria-baixas.md) (a tabela §2.2 tem arquivo:linha de cada ponto). Roteiro: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md).

**Fica para a 2b:** desconto, juros, multa e acréscimos na baixa; vários meios e contas numa liquidação; lote de títulos de pessoas diferentes; conta a receber manual; lançamento direto; previsão de liquidação; e os cinco leitores que tratam `amount` como dinheiro (só erram quando houver desconto, que nasce na 2b).

## Decisões de construção desta entrega (do agente, 01/12/2026)

- **C8. O estorno tem teto:** a soma dos estornos de uma baixa nunca passa do valor dela. Estornar de novo uma baixa já estornada por inteiro é recusado (`PAYMENT_ALREADY_REVERSED`).
- **C9. Conta totalmente estornada volta a se comportar como não paga:** pode ser cancelada, corrigida e recalculada. As travas que hoje perguntam "tem alguma baixa?" passam a perguntar "o pago líquido é maior que zero?".
- **C10. Estorno parcial existe** (a spec pede): várias baixas negativas podem apontar para a mesma original, até o teto. A original ganha `reversed_at` só quando o estorno a zera.

## Global Constraints

- Invariantes do `CLAUDE.md`. Migração no Docker e no Neon antes do push; models novos em `TENANT_SCOPED_MODELS`; nada de travessão; nada de heredoc com escape.
- **`FinancialPayment.amount` continua sendo o principal liquidado.** Positiva é baixa; negativa é estorno. O comentário "Sempre > 0" do schema muda para dizer isso.
- **Nunca apagar `FinancialPayment` do Empório.** Todo caminho que hoje apaga (cheque que voltou, boleto que vira fiado) passa a estornar. Registros apagados no passado ficam como estão (C5).
- **Saldo nunca gravado.** Saldo da conta e da gaveta continua sendo soma de `CashMovement`.
- A fazenda não muda: a baixa negativa só nasce em lançamento do Empório; a rota genérica de pagamentos da fazenda continua recusando o Empório na escrita.
- Saldo negativo (Q402): só conta bancária; a gaveta continua com `INSUFFICIENT_CASH`.
- Permissão: estornar é `"dinheiro"` (Dono, Gerente geral, Financeiro). Pagar parcial segue a permissão de pagar de hoje.
- Data do estorno: hoje; data passada só para quem já pode escolher a data da baixa (`lerDataDaBaixaDoAtor`, Q370 a Q373).
- Histórico em toda escrita; recusas com `field` em português; idempotência por chave de operação nas escritas que um clique duplo repete.

## Review Focus

1. **Cancelar venda depois de estornar o recebimento** não devolve o dinheiro duas vezes. Teste na Tarefa 3.
2. **Cheque que voltou depois de a baixa dele já ter sido estornada** não deixa o título com pago negativo nem falha por chave estrangeira. Teste na Tarefa 3.
3. **Clique duplo em "Estornar"** não gera dois estornos (chave de operação e teto). Teste na Tarefa 2.
4. **Conta estornada por inteiro** pode ser cancelada e corrigida como uma conta sem pagamento (C9). Teste na Tarefa 3.
5. **Pagamento parcial seguido de estorno parcial** deixa saldo, estado e extrato coerentes. Teste na Tarefa 2.

---

### Task 1: Schema e migração

**Files:** `prisma/schema.prisma`, `src/lib/prisma.ts`, `prisma/migrations/<timestamp>_emporio_liquidacao_e_estorno/migration.sql`

**Produces:**
- `model EmporioSettlement { id, tenant_id, kind EmporioSettlementKind (receber|pagar), occurred_at DateTime, operation_key String?, created_by_user_id String?, notes String?, created_at; @@unique([tenant_id, operation_key]) }` em `TENANT_SCOPED_MODELS`.
- `FinancialPayment`: `settlement_id String?` (FK SetNull), `reverses_payment_id String?` (FK para a própria tabela, `onDelete: Restrict`, índice, NÃO único: C10), `reversal_reason String?`, `reversed_at DateTime?` (na original, quando zerada).
- `CashMovementOrigin` ganha `estorno_baixa`. `CashMovement` ganha `reverses_movement_id String?` (FK Restrict).
- Comentário de `FinancialPayment.amount`: "positiva é baixa, negativa é estorno (Entrega 2a, C1); a soma nunca passa do amount do lançamento".

- [ ] Step 1: schema e `TENANT_SCOPED_MODELS`; `npm run test:isolation` verde.
- [ ] Step 2: SQL pelo fluxo do `CLAUDE.md` (URL do Docker inline), sem os dois `DROP INDEX` dos índices parciais. Sem preenchimento: baixas antigas ficam com `settlement_id` nulo.
- [ ] Step 3: `db:deploy` no Docker, `prisma generate`, `tsc`.
- [ ] Step 4: commit `Empório: liquidação e estorno no schema`.

### Task 2: Liquidação, baixa parcial a pagar, estorno e saldo negativo (servidor)

**Files:**
- Create: `src/lib/emporio/baixas.ts` (funções puras e de leitura)
- Create: `src/lib/actions/emporio-estornos.ts`
- Modify: `src/lib/actions/emporio-despesas.ts` (`pagarDespesasAction`, `executarPagamentoDeContas`, `carregarContasDoPagamento`, `listarContasAPagar`), `src/lib/actions/emporio-caixa.ts` (`receberFiadoAction`, `transferirCaixaAction`), `src/lib/actions/emporio-aprovacoes.ts` (pedido de pagamento com valor parcial), `src/lib/emporio/historico.ts`
- Create: rotas `src/app/api/v1/emporio/payments/[id]/reverse/route.ts` e `src/app/api/v1/emporio/settlements/[id]/reverse/route.ts`; Modify as rotas de pagar (`payables` pay) e transferir para aceitar os campos novos; `src/app/(public)/docs/api/endpoints.ts`
- Test: `scripts/m140-emporio-baixa-e-estorno.test.ts`, `"test:m140"`

**Produces:**
- `pagoLiquido(payments: { amount: Decimal | number }[]): number` e `situacaoDoTitulo(valor: number, pago: number): "aberta" | "parcial" | "liquidada"` em `baixas.ts`.
- `temBaixaViva(tx, entryId): Promise<boolean>` (pago líquido maior que zero).
- `pagarDespesasAction` aceita `valores?: { entry_id: string; amount: number }[]` (sem ele, paga o aberto de cada uma, como hoje); `amount` maior que o aberto recusa `AMOUNT_EXCEEDS_OPEN` (field `valores`). Grava uma `EmporioSettlement` (`kind: pagar`) e liga as baixas a ela.
- `receberFiadoAction` grava `EmporioSettlement` (`kind: receber`).
- `listarContasAPagar` devolve `pago`, `saldo`, `situacao`.
- `estornarBaixaAction(db, ator, paymentId, { amount?: number; reason: string; occurred_on?: string; operation_key: string })`: sem `amount`, estorna o que falta da baixa; cria a baixa negativa, o `CashMovement` inverso (direção oposta, valor positivo, MESMO lugar da original: `establishment_id`, `bank_account_id`, `manager_establishment_id`, `cash_register_id`, `cash_session_id`, respeitando `CashMovement_exactly_one_place`), `reverses_movement_id`, e `reversed_at` na original quando zera. Recusas: `REASON_REQUIRED` (field `reason`), `PAYMENT_ALREADY_REVERSED`, `AMOUNT_EXCEEDS_REVERSIBLE` (field `amount`), `NOT_EMPORIO` (baixa da fazenda), `INSUFFICIENT_CASH` se o estorno tirar dinheiro de gaveta sem saldo (estorno de recebimento em dinheiro).
- `estornarLiquidacaoAction(db, ator, settlementId, { reason; occurred_on?; operation_key })`: estorna todas as baixas vivas da liquidação numa transação só.
- **Saldo negativo (Q402):** nas saídas de CONTA BANCÁRIA (`executarPagamentoDeContas`, `transferirCaixaAction`, e o estorno que tira de conta), sem saldo: recusa `SALDO_NEGATIVO_CONFIRMAR` (409) com `saldo_atual` e `saldo_resultante` na resposta (acrescente um campo de detalhes ao formato de erro de forma aditiva, se `fail`/`apiError` não tiver; documente em `api.md` se mudar o contrato) e aceita reenviar com `confirmar_saldo_negativo: true`. Gaveta: `INSUFFICIENT_CASH` como hoje.

- [ ] Step 1: escrever a `m140` (pelas ROTAS) com os valores: título a pagar de 1.000, pagar 400 (situação parcial, saldo 600), pagar 600 (liquidada); estornar 300 da segunda (saldo 300, parcial, extrato com a saída de 600 e a entrada de 300 na data do estorno); estornar de novo além do teto recusa; estornar a primeira inteira marca `reversed_at`; clique duplo (mesma `operation_key`) não cria dois; estorno sem motivo recusa com field `reason`; liquidação de duas contas estornada de uma vez; recebimento de fiado em dinheiro estornado devolve a dívida e tira da gaveta; conta bancária com saldo 100 pagando 300 recusa `SALDO_NEGATIVO_CONFIRMAR` com 100 e -200, e com a confirmação paga e o saldo fica -200; gaveta sem saldo continua `INSUFFICIENT_CASH`; Gestor e Vendedor não estornam (403); outro tenant 404; baixa da fazenda recusa.
- [ ] Step 2: ver falhar; implementar; ver passar. Rodar também `test:m107`, `test:m114`, `test:m137`, `test:m139`, `tsc`, `lint`, `check`, `test:docs-api`.
- [ ] Step 3: commit `Empório: baixa parcial, liquidação, estorno com motivo e saldo negativo na conta`.

### Task 3: Os pontos da auditoria (C9 e os caminhos que apagavam)

**Files:** os pontos da tabela §2.2 da auditoria: `emporio-compras.ts:815`, `emporio-despesas.ts:897-902, 1456, 2039, 2538`, `vendeu-pagou.ts:216`, `emporio-vendas.ts:2334-2370`, `emporio-caixa.ts:2290-2295` (`chequeVoltouAction`) e `2604-2609` (`boletoParaFiadoAction`), `financial-payments.ts:221` + `app/api/v1/financial-entries/[id]/payments/route.ts` + `serializers.ts:195`.
**Test:** `scripts/m141-emporio-estorno-nos-caminhos-antigos.test.ts`, `"test:m141"`.

- [ ] Step 1: escrever a `m141`: compra paga e estornada por inteiro pode ser cancelada; conta paga e estornada pode ser corrigida e cancelada, e entra no recálculo do mês; despesa "vendeu pagou" paga e estornada cancela com a venda; venda com recebimento estornado, cancelada, devolve o dinheiro UMA vez (o saldo da gaveta bate); venda com recebimento estornado pela metade, cancelada, devolve só a metade viva; cheque que voltou vira estorno (a baixa original fica, com `reversed_at`; a dívida volta; o Histórico registra) e cheque cuja baixa já foi estornada é recusado com mensagem clara; o mesmo para boleto que vira fiado; a rota GET de pagamentos de um lançamento do Empório devolve `reverses_payment_id` e `reversed_at` (aditivo).
- [ ] Step 2: ver falhar; ajustar cada ponto: travas por `temBaixaViva`; cancelar venda percorre só o líquido de cada baixa; cheque e boleto chamam o estorno da Tarefa 2 em vez de `delete`; serializer com os campos novos.
- [ ] Step 3: rodar `m141`, `m140`, `test:m104`, `test:m108` (boleto e cheque), `test:m122` (cheque em duas etapas), as suítes de venda e cancelamento do Empório, `tsc`, `lint`, `check`.
- [ ] Step 4: commit `Empório: estorno no lugar de apagar, e conta estornada volta a ser não paga`.

### Task 4: Telas

**Files:** lista A pagar e detalhe do lançamento (`src/app/(dashboard)/emporio/financeiro/pagar/`, `.../financeiro/lancamentos/[id]/`), painel de pagar contas, ficha do cliente no fiado (recebimentos), Caixa/extrato (rótulo de estorno), aba "Pagos" (`emporio-despesas.ts:1935-1970`, a negativa aparece rotulada "Estorno" e conta como uma linha dela, não duas).

- [ ] Step 1: pagar contas com campo "Valor a pagar" por conta (padrão: o aberto), estado Aberta/Parcial/Liquidada e o saldo na lista.
- [ ] Step 2: "Estornar" em cada baixa (detalhe do lançamento e ficha do cliente), com painel: valor (padrão: o que falta), motivo obrigatório, data (só para quem pode escolher a data da baixa); e "Estornar liquidação" quando a baixa pertence a uma liquidação com mais de uma.
- [ ] Step 3: aviso de saldo negativo da conta antes de confirmar: "Saldo atual R$ X. Depois deste pagamento: R$ Y." com "Confirmar mesmo assim".
- [ ] Step 4: extrato e Caixa mostram "Estorno de ..." com o motivo.
- [ ] Step 5: navegador de testes, Dono, Financeiro, Gestor e Caixa, computador e 390 px; `tsc`, `lint`, `check`.
- [ ] Step 6: commit `Empório: telas de pagar parcial, estornar e aviso de saldo negativo`.

### Task 5: Roteiro, manual e registro

- [ ] Roteiro `scripts/navegador/emporio-estorno.py` com cenário próprio: paga parcial, estorna parte, confere saldo e extrato, cancela uma venda com recebimento estornado e confere a gaveta; provado nos dois sentidos (sabote o teto do estorno e veja reprovar).
- [ ] Manual: pagar parcial, estornar (com motivo) e o aviso de saldo negativo; figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all`; juiz sobre o range; migração no Neon com autorização; handoff e dívidas.
