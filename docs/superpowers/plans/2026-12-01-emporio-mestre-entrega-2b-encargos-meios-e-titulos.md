# Empório, Documento Mestre, Entrega 2b: desconto e encargos, vários meios, lote, títulos manuais e previsão. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** completar a Entrega 2 do Documento Mestre sobre a base da 2a: desconto, juros, multa e acréscimos na baixa; vários meios e contas numa liquidação; lote de títulos de pessoas diferentes; conta a receber manual com parcelas; entrada e saída direta; previsão de liquidação; e o que a 2a deixou para cá (dívida 5.34).

**Architecture:** `FinancialPayment.amount` segue sendo o PRINCIPAL (o que abate o título). Quatro colunas novas guardam juros, multa, acréscimos e desconto; o dinheiro que anda é `principal + juros + multa + acréscimos - desconto` e é ele que vai no `CashMovement.amount`. Os cinco leitores que a auditoria marcou como "tratam amount como dinheiro" passam a ler o dinheiro. A liquidação (`EmporioSettlement`, da 2a) passa a aceitar várias linhas (título x meio x conta). O resultado ganha as linhas financeiras (desconto concedido e obtido, juros e multa recebidos e pagos).

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.3 (RF-FIN-008, 009, 011, 013, 014, 015, 031, 042; teste B do documento). Auditoria: [2026-12-01-emporio-mestre-entrega-2-auditoria-baixas.md](2026-12-01-emporio-mestre-entrega-2-auditoria-baixas.md) itens 3 a 6 da §6. Base: Entrega 2a em produção (merge `23305691`). Dívida herdada: 5.34.

**Fatias (C4):** **2b-1** = Tarefas 1 a 5 (encargos, meios, lote, leitores, resultado, telas). **2b-2** = Tarefas 6 a 9 (títulos manuais, lançamento direto, previsão, herança da 2a). Cada fatia vai à produção sozinha.

## Decisões de construção (do agente, 01/12/2026)

- **C11. O recibo e a API de recebimento mostram os três:** principal abatido, encargos e desconto, e o dinheiro (auditoria item 6).
- **C12. Desconto e encargos nunca passam do principal disponível** (regra comum do documento): desconto não pode exceder o aberto; um desconto que zera o título sem dinheiro é aceito (dinheiro 0) só se houver motivo.
- **C13. Classificação no resultado:** desconto concedido em recebimento é despesa financeira; desconto obtido em pagamento é receita financeira; juros e multa recebidos são receita financeira; pagos, despesa financeira. Entram no Resultado da Loja e no bloco "financeiro" que a Entrega 7 vai separar.
- **C14. Lote de pessoas diferentes** é uma liquidação só (uma transação, um `settlement_id`), com as linhas por título; estornar a liquidação estorna todas (já existe na 2a).

## Global Constraints

- Invariantes do `CLAUDE.md`; migração no Docker e no Neon antes do push (com autorização); models novos em `TENANT_SCOPED_MODELS`; nada de travessão; nada de heredoc com escape.
- Nunca apagar `FinancialPayment` do Empório; saldo nunca gravado; a fazenda não muda.
- Leitores de soma de `amount` (29 da auditoria) continuam certos: `amount` é principal. Só os cinco leitores de "dinheiro" mudam.
- Saldo negativo só em conta bancária (Q402), gaveta recusa; idempotência por chave; Histórico em toda escrita; recusas com `field` em português; telas no kit.

## Review Focus

1. **Teste B do documento:** título a receber de 10.000, recebe 4.000 com desconto de 500: principal 4.500, dinheiro 4.000, saldo 5.500; estorno restaura 10.000 e inverte os 4.000 do caixa, com histórico.
2. **Devolução em dinheiro depois de recebimento com desconto:** o teto é o dinheiro que entrou (4.000), não o principal (4.500).
3. **Liquidação com dois meios (dinheiro e PIX) e duas contas de clientes diferentes:** uma transação; se uma linha falha, nada grava.
4. **Estorno de baixa com desconto e juros:** inverte o dinheiro exato (não o principal) e restaura o principal.
5. **Resultado do mês** com desconto concedido, desconto obtido, juros recebidos e pagos: cada um na linha certa, sem mudar lançamentos antigos.

---

## Fatia 2b-1

### Task 1: Schema

**Files:** `prisma/schema.prisma`, migração `<timestamp>_emporio_encargos_e_desconto`.
- `FinancialPayment`: `interest_amount Decimal(14,2)?`, `fine_amount Decimal(14,2)?`, `other_charges_amount Decimal(14,2)?`, `discount_amount Decimal(14,2)?`, `discount_reason String?` (nulos = 0; sem preenchimento).
- Nada mais: a liquidação já existe.
- [ ] schema, SQL pelo fluxo do `CLAUDE.md`, Docker, `generate`, `tsc`, `test:isolation`, `check`. Commit.

### Task 2: Encargos e desconto na baixa, e os leitores de dinheiro (servidor)

**Files:** `src/lib/emporio/baixas.ts` (`dinheiroDaBaixa(p): number` = principal + juros + multa + acréscimos - desconto), `emporio-caixa.ts` (`receberFiadoAction` aceita por título `discount`, `discount_reason`, `interest`, `fine`, `other_charges`), `emporio-despesas.ts` (`pagarDespesasAction` idem por item de `valores`), `emporio-estornos.ts` (estorno inverte o dinheiro exato da baixa e devolve o principal; estorno parcial proporcional NÃO: estorno de baixa com encargos ou desconto é sempre do restante inteiro, recusa `PARTIAL_REVERSAL_WITH_CHARGES` com valor parcial), e os leitores de dinheiro da auditoria: `emporio-caixa.ts:544,553`, `emporio-despesas.ts:2216, 1967-1970`, `emporio-vendas.ts:2925,2932`.
**Test:** `scripts/m142-emporio-encargos-e-desconto.test.ts`.
- [ ] Teste: o teste B do documento inteiro (Review Focus 1); desconto maior que o aberto recusa (field `discount`); desconto que zera sem dinheiro exige motivo; juros e multa aumentam o dinheiro e não o principal; pagar com desconto obtido; estorno de baixa com desconto inverte 4.000 e restaura 4.500 de principal; devolução em dinheiro com teto no dinheiro (Review Focus 2); a API de recebimento devolve principal, encargos, desconto e dinheiro (C11).
- [ ] RED, implementar, GREEN; `m140`, `m141`, `m107`, `m104`, `m106`, `m83`, `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 3: Vários meios e contas, e lote (servidor)

**Files:** `emporio-caixa.ts` (`receberFiadoAction` aceita `linhas: { entry_id?, method: "dinheiro"|"pix"|"cheque", amount, bank_account_id?, ... }[]` além do formato atual, que continua valendo), `emporio-despesas.ts` (`pagarDespesasAction` aceita várias origens: `origens: { from, amount }[]`), uma action nova `liquidarEmLoteAction` para receber de vários clientes ou pagar a vários fornecedores numa liquidação (C14). Cheque como meio entra só com os campos que a Entrega 3 já não exige (a Entrega 3 completa o cheque).
**Test:** `scripts/m143-emporio-meios-e-lote.test.ts`.
- [ ] Teste: Review Focus 3 (dois meios, duas pessoas, uma transação; falha de uma linha não grava nada); a soma das linhas tem de bater com o total (recusa `TOTAL_MISMATCH`, field `linhas`); cada linha respeita empresa (Entrega 1) e saldo (gaveta recusa, conta pede confirmação); estornar a liquidação desfaz todas as linhas.
- [ ] RED, GREEN, suítes vizinhas. Commit.

### Task 4: Resultado (C13)

**Files:** `src/lib/actions/emporio-resultado.ts` (linhas novas `discount_given`, `discount_obtained`, `charges_received`, `charges_paid`, no padrão de `boleto_interest`/`boleto_discount`), a aba Resultado das Estatísticas.
**Test:** acrescentar à `m142` uma seção de resultado (Review Focus 5) e conferir que `m134` (Estatísticas) e as suítes do resultado seguem verdes.
- [ ] RED, GREEN. Commit.

### Task 5: Telas, roteiro e manual da 2b-1

- [ ] Receber fiado e pagar contas: campos de desconto (com motivo), juros, multa e acréscimos por título, mostrando "Dinheiro: R$ X"; várias linhas de meio e conta com o total conferido; recibo com principal, encargos, desconto e dinheiro; lote na tela de A receber e A pagar (selecionar títulos de pessoas diferentes).
- [ ] Roteiro `scripts/navegador/emporio-desconto-e-lote.py` provado nos dois sentidos; manual e figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all`; juiz; migração no Neon e merge com autorização.

## Fatia 2b-2 (plano detalhado ao fim da 2b-1, como manda o roteiro)

Plano detalhado: [2026-12-01-emporio-mestre-entrega-2b2-titulos-lancamento-previsao.md](2026-12-01-emporio-mestre-entrega-2b2-titulos-lancamento-previsao.md) (C15 a C21, Tarefas 6 a 12). O resumo abaixo é o de origem.

- **Task 6, conta a receber manual (RF-FIN-008):** devedor (cliente do Empório ou outro), subcentro de RECEITA (Entrega 1), valor, emissão, vencimento, parcelas que somam o total, documentos, observação; não gera venda nem receita de mercadoria; recebe pelos caminhos da 2a e 2b-1.
- **Task 7, entrada e saída direta (RF-FIN-042):** empresa, loja, conta, data, valor, descrição, subcentro, contraparte; atualiza extrato e resultado conforme a natureza; estornável.
- **Task 8, previsão de liquidação (RF-FIN-031, Q408):** `FinancialEntry.expected_on` com motivo no Histórico; o fluxo projetado usa a previsão; vencidos sem previsão numa faixa própria.
- **Task 9, herança da 2a (dívida 5.34):** pedido de pagamento com valor por conta (schema: valores por conta no `EmporioPaymentRequest`), e o fim de `PARCIAL_PEDE_CONTA`; aviso de saldo negativo (Q402) em compra paga por conta e repasse a franqueado; prefixo `pagar:` e `receber:` nas chaves da liquidação.
