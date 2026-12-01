# Empório, Documento Mestre, Entrega 3: cheques. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** o cheque do Empório completo: dados obrigatórios do emitente antes de sair da carteira (A12, Q413), cheque no recebimento do fiado (RF-FIN-007), devolução temporária com reapresentação e definitiva (RF-FIN-025, 026), repasse a fornecedor (RF-FIN-027) e devolução do repassado (RF-FIN-028).

**Architecture:** o `EmporioCheck` deixa de nascer só da venda: o recebimento do fiado também o cria, ligado à baixa (`financial_payment_id`) e à liquidação. O dinheiro do cheque nunca anda antes da compensação (como hoje): receber com cheque quita a dívida sem `CashMovement`; repassar a fornecedor quita a despesa sem `CashMovement`. Toda volta de cheque que desfaz uma obrigação usa o estorno da 2a (baixa negativa sem dinheiro, `estornarBaixaSemDinheiroNaTransacao`). Os estados novos são `reapresentado` (voltou e vai ser depositado de novo; a dívida continua quitada) e `repassado` (entregue a fornecedor).

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.4 (Q409), §11.3 (A12) e Q413. Roteiro: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md), Entrega 3. Base: Entrega 2 em produção (merge `503ccee3`).

## Decisões de construção (do agente, 01/12/2026)

- **C22. Obrigatórios (A12):** banco, agência, conta, número, nome do emitente, CPF/CNPJ do emitente, valor, previsão de depósito (`good_for`) e o cliente que entregou (`customer_id`, que já é obrigatório). Data de recebimento = `created_at`. Observação opcional. **Imagem fica de fora** (o Tibé não tem armazenamento de arquivo; dívida). O emitente é distinto do cliente: os campos do emitente nunca são copiados do cadastro do cliente sem o usuário confirmar.
- **C23. CPF/CNPJ do emitente:** só dígitos, 11 ou 14, com dígito verificador conferido localmente (sem consulta externa, A01). Máscara aceita na entrada.
- **C24. "A completar" (Q413):** o cheque `recebido` ou `reapresentado` com qualquer obrigatório faltando é "A completar" (calculado, nunca gravado). Depositar, repassar e reapresentar recusam cheque incompleto com `field` no primeiro campo faltante.
- **C25. Estornar a liquidação que recebeu cheque** (fiado): o cheque ainda na carteira vai para `devolvido_ao_cliente`; cheque que já saiu da carteira (depositado, repassado, compensado) recusa o estorno da liquidação com `CHECK_LEFT_WALLET` (o caminho é a devolução do cheque).
- **C26. Repasse sem troco:** a soma dos cheques repassados não passa do que se paga; cheque maior que a conta recusa (`CHECK_EXCEEDS_PAYMENT`, field `check_ids`). Cheque e outros meios podem se somar no mesmo pagamento.
- **C27. Devolução do repassado (RF-FIN-028):** uma ação só: estorna, sem dinheiro, a baixa da despesa (a conta do fornecedor volta a aberta) e trata o cheque como devolução definitiva do cliente (estorna a baixa do cliente, como `chequeVoltouAction`). Tudo numa transação.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado; migração no Docker e no Neon antes do push (com autorização); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- `FinancialPayment.amount` é o principal; nunca apagar `FinancialPayment` do Empório; volta de obrigação é estorno (2a).
- Cheque não gera `CashMovement` antes da compensação, nem no repasse.
- Empresa (Entrega 1): repasse respeita a empresa da loja do cheque e da despesa (`EMPRESAS_DIFERENTES`).
- Idempotência por `operation_key` nas escritas de dinheiro; Histórico em toda escrita, dentro da transação; recusas com `field` em português; telas no kit.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Teste D do documento:** cheque recebido no fiado e entregue ao fornecedor sem crédito bancário inventado; devolução definitiva restaura as obrigações (cliente deve de novo, fornecedor a receber de novo) sem duplicar movimento.
2. **Cheque "A completar" na carteira:** salvo no balcão sem CPF/CNPJ, aparece como A completar e não deposita nem repassa; completo, segue.
3. **Temporária e reapresentação:** a dívida do cliente continua quitada; o cheque ganha nova previsão e volta a depositar; uma definitiva depois disso estorna uma vez só.
4. **Fiado com cheque mais dinheiro na mesma liquidação:** a dívida quita; só o dinheiro entra na gaveta; o banco só recebe na compensação; estornar a liquidação com o cheque ainda na carteira devolve o cheque ao cliente.
5. **Fluxo projetado:** cheque repassado sai da projeção de entradas; reapresentado entra pela nova previsão.

---

### Task 1: Schema

**Files:** `prisma/schema.prisma`; migração `prisma/migrations/20261202150000_emporio_cheques/migration.sql`.

- `EmporioCheck`: `sale_id` e `sale_payment_id` passam a anuláveis (o cheque do fiado não tem venda; a unique de `sale_payment_id` continua); novos `agency String?`, `account String?`, `holder_document String?`, `notes String?`, `supplier_id String?` (relação com `EmporioSupplier`, `Restrict`), `passed_at DateTime?`, `passed_payment_id String?` (a baixa da despesa paga com o cheque; relação com `FinancialPayment`, `SetNull`), `settlement_id String?` (a liquidação do recebimento no fiado), `represented_at DateTime?`, `represent_count Int @default(0)`.
- `EmporioCheckStatus`: valores novos `reapresentado` e `repassado`.
- CHECK no SQL: `sale_payment_id IS NOT NULL OR financial_payment_id IS NOT NULL OR status IN ('devolvido','devolvido_ao_cliente')` (o cheque sempre nasce de uma venda ou de uma baixa).
- Índices: `@@index([tenant_id, supplier_id])`.

- [ ] Schema só nessas linhas; SQL pelo fluxo do `CLAUDE.md` (URL do Docker inline, tirar os dois `DROP INDEX` parciais), mais o CHECK escrito à mão; `db:deploy` no Docker; `generate`, `tsc`, `test:isolation`, `check`. Commit.

### Task 2: Dados obrigatórios e "A completar" (C22 a C24, Q413)

**Files:** `src/lib/emporio/cheque.ts` (`chequeIncompleto` e `grupoNaCarteira` com os campos novos e o estado `reapresentado`; `campoFaltante(c): string | null`), `src/lib/emporio/documento.ts` ou o helper de CPF/CNPJ existente (procure antes de criar), `src/lib/actions/emporio-caixa.ts` (`completarChequeAction` aceita `agency`, `account`, `holder_document`, `notes`; `depositarChequeAction` recusa incompleto com `field`), rotas de completar e depositar, `endpoints.ts`.
**Test:** `scripts/m148-emporio-cheques-dados.test.ts` (`test:m148`).

- [ ] Testes (RED): `incompleto_sem_cpf_cnpj_aparece_a_completar`; `deposito_recusa_incompleto_com_field_do_primeiro_faltante`; `completar_aceita_agencia_conta_documento_e_observacao`; `cpf_com_digito_errado_recusa` e `cnpj_valido_com_mascara_aceita` (C23); `cheque_antigo_sem_os_campos_novos_continua_a_completar`; `venda_com_cheque_incompleto_continua_gravando` (Q413); `historico_registra_completar_com_antes_e_depois`.
- [ ] Implementar; GREEN; vizinhas das suítes de cheque (`grep -l "emporioCheck\|depositarCheque" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 3: Cheque no recebimento do fiado (RF-FIN-007, C25)

**Files:** `src/lib/actions/emporio-caixa.ts` (`receberPorLinhas`: a linha `method: "cheque"` deixa de recusar e leva `check: { number, bank, agency, account, holder_name, holder_document, good_for, notes }`, podendo vir incompleta, Q413; cria o `EmporioCheck` sem venda, com `financial_payment_id`, `settlement_id`, `customer_id`; baixa quita sem `CashMovement`), `src/lib/actions/emporio-estornos.ts` (C25), rota `receivables/receive` e `settlements` (Zod da linha), `endpoints.ts`.
**Test:** `scripts/m149-emporio-cheque-no-fiado.test.ts` (`test:m149`).

- [ ] Testes (RED): `fiado_com_um_cheque_quita_sem_movimento`; `fiado_com_cheque_e_dinheiro_so_o_dinheiro_entra_na_gaveta` (Review Focus 4); `dois_cheques_na_mesma_liquidacao`; `cheque_incompleto_no_fiado_grava_a_completar`; `estornar_liquidacao_com_cheque_na_carteira_devolve_ao_cliente`; `estornar_liquidacao_com_cheque_depositado_recusa_CHECK_LEFT_WALLET`; `compensar_cheque_do_fiado_credita_o_banco_uma_vez`; `cheque_do_fiado_voltou_definitivo_devolve_a_divida`; `repeticao_da_chave_nao_cria_outro_cheque`.
- [ ] Implementar; GREEN; vizinhas `m140`, `m142`, `m143`, `m144`, `m147`; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 4: Devolução temporária e reapresentação (RF-FIN-025, 026)

**Files:** `src/lib/actions/emporio-caixa.ts` (nova `chequeDevolvidoTemporarioAction(db, ator, id, { reason, good_for })`: de `depositado` para `reapresentado`, limpa `deposited_at` e `bank_account_id`, grava `represented_at`, soma `represent_count`, nova previsão; a dívida continua quitada, nenhum movimento; `depositarChequeAction` aceita `reapresentado`; `chequeVoltouAction` aceita `reapresentado`), `src/lib/actions/emporio-projecao.ts` (cheque `reapresentado` entra pela nova previsão), rota nova `checks/[id]/temporary-return` (POST, siga o padrão das rotas de cheque existentes), `endpoints.ts`.
**Test:** acrescentar à `m148` a seção `temporaria_e_reapresentacao`.

- [ ] Testes (RED): `temporaria_mantem_a_divida_quitada_e_nao_move_dinheiro`; `reapresentado_deposita_de_novo_e_compensa_uma_vez`; `definitiva_depois_da_temporaria_estorna_uma_vez` (Review Focus 3); `temporaria_de_cheque_recebido_recusa_CHECK_STATUS`; `temporaria_sem_nova_previsao_recusa_field_good_for`; `projecao_usa_a_nova_previsao`.
- [ ] Implementar; GREEN; vizinhas; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 5: Repasse a fornecedor e devolução do repassado (RF-FIN-027, 028, C26, C27)

**Files:** `src/lib/actions/emporio-despesas.ts` (`pagarDespesas` aceita `check_ids?: string[]`: cheques da carteira, `recebido` ou `reapresentado`, completos (C24), de loja da mesma empresa da despesa; o valor deles entra como dinheiro do pagamento sem `CashMovement`; cada cheque vai para `repassado` com `supplier_id`, `passed_at`, `passed_payment_id`; vale também no pedido de aprovação, guardado em `pay_input`), `src/lib/actions/emporio-caixa.ts` (nova `chequeRepassadoVoltouAction(db, ator, id, { reason, operation_key })`, C27), `src/lib/actions/emporio-projecao.ts` (repassado sai das entradas), rotas (`payables/pay` Zod com `check_ids`; nova `checks/[id]/supplier-return`), `endpoints.ts`.
**Test:** `scripts/m150-emporio-cheque-repassado.test.ts` (`test:m150`).

- [ ] Testes (RED): `teste_D_cheque_do_fiado_repassado_sem_credito_bancario` (Review Focus 1); `repasse_mais_dinheiro_na_mesma_conta`; `cheque_maior_que_a_conta_recusa_CHECK_EXCEEDS_PAYMENT`; `cheque_incompleto_nao_repassa`; `cheque_de_outra_empresa_recusa_EMPRESAS_DIFERENTES`; `repassado_sai_da_carteira_e_da_projecao` (Review Focus 5); `devolucao_do_repassado_reabre_a_conta_e_a_divida_sem_movimento`; `devolucao_do_repassado_duas_vezes_recusa`; `pedido_de_aprovacao_guarda_os_cheques_e_aprova`; `estorno_generico_da_baixa_do_fornecedor_com_cheque_recusa` (o caminho é a devolução do repassado).
- [ ] Implementar; GREEN; vizinhas `m147`, `m145`, `m140`, `m101`; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 6: Telas, roteiro e manual

- [ ] Cheque no balcão e no recebimento do fiado: os campos novos (agência, conta, CPF/CNPJ do emitente com máscara, observação), sem exigir no balcão (Q413); "Outros meios" do receber fiado ganha Cheque.
- [ ] Carteira de cheques: "A completar" pelo novo critério; completar com os campos novos; ações "Devolução temporária" (nova previsão e motivo), "Voltou de vez" (definitiva), "Repassado voltou" no cheque repassado; filtro por situação com `reapresentado` e `repassado`, mostrando o fornecedor.
- [ ] Pagar contas: escolher cheques da carteira como meio (lista com valor, emitente e previsão), somando com dinheiro ou conta; aviso quando o cheque passa do valor.
- [ ] Roteiro `scripts/navegador/emporio-cheques.py` provado nos dois sentidos (inclui o teste D); manual e figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all` (sem agente editando em paralelo). Commit.

### Fechamento

- [ ] Juiz (`prova-juiz`, Sonnet) sobre o range; achados corrigidos numa onda só, ou triados como dívida 5.37.
- [ ] Ensaio da migração em produção numa transação com ROLLBACK (cheques por estado, soma, baixas do Empório antes e depois; o CHECK novo passa nos cheques existentes).
- [ ] Migração no Neon, merge e push só com autorização do usuário na conversa.
