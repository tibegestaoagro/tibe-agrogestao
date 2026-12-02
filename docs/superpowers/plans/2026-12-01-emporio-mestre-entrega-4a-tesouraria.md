# Empório, Documento Mestre, Entrega 4a: tesouraria. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** a tesouraria do Empório por empresa: filtro "Empresa" calculado no servidor nas telas de dinheiro (dívida 5.33), extrato de vários lugares com contraparte, transferência interna fora dos totais, CSV e A4 (RF-FIN-004, 006), transferência com tarifa e estorno (RF-FIN-010, 021), limite bancário informativo (RF-FIN-022) e central de disponibilidades com empresa, limite e negativo separados (RF-FIN-023).

**Architecture:** tudo continua sendo soma de `CashMovement` (invariante 2). A empresa de um lugar é a da loja (`Establishment.company_id`) ou a da conta (`BankAccount.company_id`), ambas obrigatórias desde a Entrega 1b. A tarifa é uma despesa do Empório já paga, no nó de sistema `tarifas_bancarias`, ligada à transferência. O estorno da transferência cria os movimentos inversos na data do estorno e estorna a tarifa pela baixa negativa da 2a. O limite bancário é cadastro com vigência e nunca bloqueia nada.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.3 (saldo negativo, limite), §6.5 e §11.1 (A02, A07). Roteiro: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md), Entrega 4. Base: Entregas 1, 1b, 2 e 3 em produção (merge `4a7a1237`).

## Decisões de construção (do agente, 01/12/2026)

- **C28. Fatias da Entrega 4:** 4a (este plano), 4b (fluxo de caixa por dia e agrupamentos, recorrentes com antecedência e vigência de valor, recorrente a receber), 4c (transferência e encontro de contas entre empresas do grupo, A04 a A06; parâmetros de juros e multa desligados, A11). A 4c depende da resposta 2.98.
- **C29. Filtro "Empresa" no servidor:** `company_id` opcional nas leituras de dinheiro (Hoje, posições do Caixa, extrato, posição por lugar). Com empresa, entram só as lojas e as contas dela; sem empresa, o resultado é idêntico ao de hoje. Empresa de outro tenant ou inexistente: 404. A tela mostra o seletor só quando o tenant tem mais de uma empresa.
- **C30. Extrato de vários lugares:** até 10 lugares (conta, gaveta, gerência). Saldo inicial é a soma; as linhas vêm mescladas por data e hora com o lugar de cada uma e um saldo corrido consolidado. Uma transferência entre dois lugares do mesmo extrato aparece nas duas pontas marcada como interna e fica fora dos totais de entradas e saídas (o saldo de cada lugar continua certo e o consolidado não muda). Totais: entradas externas, saídas externas, internas. A contraparte é o cliente ou o fornecedor da baixa. Saldo corrido negativo marcado.
- **C31. Exportação:** CSV pela rota (`format=csv`) e A4 pela página de impressão, no padrão da projeção. "PDF" é imprimir em PDF pelo navegador; arquivo gerado no servidor fica de fora (dívida).
- **C32. Tarifa:** `fee_amount` opcional, só quando a origem é conta bancária (outra origem recusa, field `fee_amount`). Gera, na mesma transação, uma despesa do Empório paga pela conta de origem, no nó `tarifas_bancarias`, na empresa da conta, com Histórico, ligada por `CashTransfer.fee_entry_id`. A checagem de saldo negativo (Q402) olha valor mais tarifa.
- **C33. Estorno da transferência:** `estornarTransferenciaAction(db, ator, id, { reason, operation_key, confirmar_saldo_negativo? })`. Motivo obrigatório. Cria os dois movimentos inversos (origem `transferencia`, `cash_transfer_id` da mesma transferência, notas "Estorno da transferência: motivo") na data do estorno; estorna a tarifa pela baixa negativa (`estornarBaixaNaTransacao`, que devolve o dinheiro à conta). O destino perde o valor: conta bancária sem saldo pede `SALDO_NEGATIVO_CONFIRMAR`; gaveta ou gerência sem saldo recusa `INSUFFICIENT_CASH`. A transferência ganha `reversed_at`, `reversed_reason`, `reversed_by_user_id`. Segunda vez: 409 `TRANSFER_ALREADY_REVERSED`. Repetição da chave devolve o mesmo resultado.
- **C34. Limite bancário:** model `EmporioBankLimit` (conta, valor, início, fim opcional, taxa mensal opcional, observação). Vigências da mesma conta não se sobrepõem (`LIMIT_OVERLAP`, field `starts_on`). Só informa.
- **C35. Disponibilidades:** por empresa e lugar: próprio (saldo), limite vigente, usado (`max(0, -próprio)`), disponível (`próprio + limite`), situação (`ok`, `usando_limite`, `excedido`, `limite_vencido`: negativo sem limite vigente que já teve limite). Subtotais por empresa; positivos e negativos em somas separadas; o consolidado leva a frase "Soma de empresas diferentes: o dinheiro de uma não está livre para a outra."
- **C36. Comprovante da transferência:** texto opcional `receipt_ref` (número do comprovante). Arquivo fica de fora: o Tibé não guarda arquivo.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado; migração no Docker e no Neon antes do push (com autorização); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- Model novo com `tenant_id` entra em `TENANT_SCOPED_MODELS`; `npm run test:isolation` verde.
- `FinancialPayment.amount` é o principal; nunca apagar baixa do Empório; volta de dinheiro é estorno.
- Gaveta nunca fica negativa (`INSUFFICIENT_CASH`); conta bancária pede confirmação (`SALDO_NEGATIVO_CONFIRMAR`, Q402).
- Idempotência por `operation_key` nas escritas de dinheiro; Histórico em toda escrita, dentro da transação; recusas com `field` em português; telas no kit; dinheiro no formato brasileiro.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Transferência interna no extrato consolidado:** entre duas contas escolhidas no mesmo extrato, os totais de entradas e saídas não mudam e o saldo final consolidado é o mesmo de antes dela.
2. **Estorno com tarifa:** os saldos das duas pontas e da conta da tarifa voltam ao exato de antes; a tarifa é estornada uma vez, na data do estorno, e a despesa volta a não paga como a 2a define (C9).
3. **Filtro por empresa:** o número com empresa é igual à soma, feita à parte, das lojas e contas dela; sem empresa, igual ao de hoje (comparar com a leitura antiga na suíte).
4. **Limite:** nunca bloqueia pagamento nem transferência; excedido e vencido aparecem nas disponibilidades.
5. **Estorno sem saldo no destino:** gaveta recusa e nada é gravado; conta pede confirmação e, confirmada, segue.

---

### Task 1: Schema

**Files:** `prisma/schema.prisma`; migração `prisma/migrations/20261202170000_emporio_tesouraria/migration.sql`; `src/lib/prisma.ts` (`TENANT_SCOPED_MODELS`).

- `CashTransfer`: `fee_entry_id String?` (relação com `FinancialEntry`, `SetNull`), `receipt_ref String?`, `reversed_at DateTime?`, `reversed_reason String?`, `reversed_by_user_id String?`.
- Model novo `EmporioBankLimit`: `id`, `tenant_id`, `bank_account_id` (relação, `Cascade`), `amount Decimal(14,2)`, `starts_on Date`, `ends_on Date?`, `monthly_rate Decimal(7,4)?`, `notes String?`, `created_by_user_id String?`, `created_at`, `updated_at`; `@@index([tenant_id, bank_account_id])`.
- CHECK no SQL: `amount > 0` e `ends_on IS NULL OR ends_on >= starts_on`.

- [ ] Schema só nessas linhas; SQL pelo fluxo do `CLAUDE.md` (URL do Docker inline, tirar os dois `DROP INDEX` parciais) mais os CHECKs à mão; `db:deploy` no Docker; `generate`, `tsc`, `test:isolation`, `check`. Commit.

### Task 2: Filtro "Empresa" no servidor (C29)

**Files:** `src/lib/actions/emporio-financeiro.ts` (`lerResumoHojeAction`, `lerPosicoes`, `lerExtratoAction`), `src/lib/actions/emporio-relatorios-financeiro.ts` (`lerPosicaoPorLugarAction`), as rotas `finance/today`, `finance/statement`, `finance/reports/cash-by-place` (Zod com `company_id` opcional), `endpoints.ts`.
**Test:** `scripts/m151-emporio-dinheiro-por-empresa.test.ts` (`test:m151`).

- [ ] Testes (RED): `hoje_com_empresa_soma_so_as_lojas_e_contas_dela`; `hoje_sem_empresa_igual_ao_de_antes`; `posicoes_com_empresa`; `extrato_de_conta_de_outra_empresa_some_com_filtro`; `cash_by_place_com_empresa_e_csv`; `empresa_de_outro_tenant_404`; `empresa_arquivada_ainda_filtra` (leitura).
- [ ] Implementar; GREEN; vizinhas das leituras de dinheiro (`grep -l "finance/today\|cash-by-place\|finance/statement" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 3: Extrato de vários lugares e CSV (C30, C31)

**Files:** `src/lib/actions/emporio-financeiro.ts` (nova `lerExtratoConsolidadoAction(db, ator, { lugares, de, ate, company_id? })` reaproveitando o miolo de `lerExtratoAction`; `lerExtratoAction` continua igual para um lugar), `src/lib/emporio/csv-financeiro.ts` (`csvDoExtrato`), rota `finance/statement` (aceita `places` repetido ou lista; `format=csv`), `endpoints.ts`.
**Test:** `scripts/m152-emporio-extrato-consolidado.test.ts` (`test:m152`).

- [ ] Testes (RED): `dois_lugares_somam_saldo_inicial_e_final`; `transferencia_entre_lugares_do_extrato_fica_fora_dos_totais` (Review Focus 1); `transferencia_para_lugar_fora_do_extrato_conta_como_saida`; `linha_de_conta_paga_mostra_o_fornecedor`; `linha_de_fiado_mostra_o_cliente`; `saldo_corrido_negativo_marcado`; `mais_de_10_lugares_recusa_field_places`; `csv_tem_as_colunas_e_os_totais`; `um_lugar_so_igual_ao_extrato_antigo`.
- [ ] Implementar; GREEN; vizinhas do extrato e do carimbo; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 4: Transferência com tarifa e estorno (C32, C33, C36)

**Files:** `src/lib/actions/emporio-caixa.ts` (`transferirCaixaAction` aceita `fee_amount` e `receipt_ref`; nova `estornarTransferenciaAction`), `src/lib/emporio/estrutura.ts` (o nó `tarifas_bancarias` já existe: use o helper que acha nó de sistema), rotas `cash/transfers` (Zod) e nova `cash/transfers/[id]/reverse` (POST), `endpoints.ts`.
**Test:** `scripts/m153-emporio-transferencia-tarifa-e-estorno.test.ts` (`test:m153`).

- [ ] Testes (RED): `tarifa_vira_despesa_paga_no_no_de_tarifas`; `tarifa_de_origem_gaveta_recusa_field_fee_amount`; `saldo_negativo_olha_valor_mais_tarifa`; `estorno_volta_os_saldos_exatos` (Review Focus 2); `estorno_estorna_a_tarifa_uma_vez`; `estorno_sem_motivo_recusa`; `estorno_com_gaveta_destino_sem_dinheiro_recusa_e_nao_grava` (Review Focus 5); `estorno_com_conta_destino_sem_saldo_pede_confirmacao`; `segundo_estorno_recusa_TRANSFER_ALREADY_REVERSED`; `repeticao_da_chave_do_estorno_devolve_o_mesmo`; `comprovante_aparece_na_transferencia`; `historico_da_transferencia_e_do_estorno`.
- [ ] Implementar; GREEN; vizinhas das transferências e da 2a (`m140`, `m141`, `grep -l "cash/transfers" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 5: Limite bancário e disponibilidades (C34, C35)

**Files:** nova `src/lib/actions/emporio-limites.ts` (listar, criar, editar, encerrar limite; Histórico), `src/lib/actions/emporio-relatorios-financeiro.ts` (nova `lerDisponibilidadesAction(db, ator, { company_id? })`), rotas novas `bank-accounts/[id]/limits` (GET, POST) e `bank-accounts/[id]/limits/[limitId]` (PATCH), rota nova `finance/availability` (GET, `format=csv`), `endpoints.ts`.
**Test:** `scripts/m154-emporio-limite-e-disponibilidades.test.ts` (`test:m154`).

- [ ] Testes (RED): `limite_sobreposto_recusa_LIMIT_OVERLAP`; `limite_nunca_bloqueia_pagamento_nem_transferencia` (Review Focus 4); `disponivel_e_proprio_mais_limite`; `situacao_excedido`; `situacao_limite_vencido`; `subtotais_por_empresa_e_negativos_separados`; `filtro_de_empresa_nas_disponibilidades`; `limite_de_conta_de_outro_tenant_404`; `historico_do_limite`.
- [ ] Implementar; GREEN; vizinhas; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 6: Telas, roteiro e manual

- [ ] Seletor "Empresa" (só com mais de uma empresa) no Hoje, no Caixa, no extrato e nas disponibilidades, mandando `company_id` ao servidor.
- [ ] Extrato: escolher vários lugares, coluna do lugar, contraparte, marca de interna, totais externos e internos, negativo destacado; botões CSV e Imprimir (A4).
- [ ] Transferência: campo de tarifa (só com origem conta) e comprovante; na lista de transferências, "Estornar" com motivo e o aviso de saldo negativo.
- [ ] Conta bancária: limites (lista, novo, encerrar). Disponibilidades: tabela por empresa com próprio, limite, usado, disponível e situação.
- [ ] Roteiro `scripts/navegador/emporio-tesouraria.py` provado nos dois sentidos (Review Focus 1, 2 e 5 pela tela); manual e figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all` (sem agente editando em paralelo). Commit.

### Fechamento

- [ ] Juiz (`prova-juiz`, Sonnet) sobre o range; achados corrigidos numa onda só, ou triados como dívida 5.38.
- [ ] Ensaio da migração em produção numa transação com ROLLBACK (transferências, movimentos e baixas do Empório antes e depois).
- [ ] Migração no Neon, merge e push só com autorização do usuário na conversa.
