# Empório, Documento Mestre, Entrega 4c-1: transferência entre empresas e posição. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** transferir dinheiro entre empresas do mesmo grupo, com ou sem obrigação de devolver (RF-FIN-017, Q414), devolver o que foi emprestado, e mostrar a posição por par de empresas (RF-FIN-018).

**Architecture:** o grupo é a conta do Tibé (2.98): toda empresa de um tenant é do mesmo grupo, e o bloqueio entre grupos (A04) já é o isolamento. A transferência entre empresas é um `CashTransfer` de conta bancária para conta bancária, gravado pelo mesmo núcleo da transferência de hoje. Com obrigação, nascem na mesma transação um título a receber na empresa de origem e um a pagar na de destino, espelhados, sem loja e com a empresa gravada (Q415). A devolução é outro `CashTransfer`, no sentido inverso, cujos dois movimentos levam as baixas dos dois títulos espelhados: os saldos andam juntos. Nada disso é receita ou despesa; o consolidado elimina as reciprocidades.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.1, §11.1 (A04 a A07), Q414 a Q416. Requisitos RF-FIN-017 e 018 do Documento Mestre v2 (fora do git). Roteiro: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md), Entrega 4 (fatia 4c). Base: Entrega 5 em produção (merge `afb50fc2`).

## Decisões de construção (do agente, 02/12/2026)

- **C51. Fatias da 4c:** 4c-1 (este plano: transferência, devolução, posição; RF-FIN-017, 018), 4c-2 (encontro de contas entre empresas e com cliente/fornecedor, que dividem o mecanismo; RF-FIN-019, 020), 4c-3 (juros e multa desligados; RF-FIN-016).
- **C52. Só conta bancária para conta bancária.** Gaveta e gerência entre empresas seguem recusadas (`EMPRESAS_DIFERENTES`). A transferência de hoje (`transferirCaixaAction`) continua recusando entre empresas, com a frase nova "Entre empresas, use Transferir entre empresas, no Caixa."
- **C53. Permissão nova `entre_empresas`** em `AcaoEmporio` (`src/lib/emporio/papel.ts`): dono e financeiro (Q416), com frase própria em `FRASES` ("Só o financeiro e o dono podem transferir entre empresas."). Vale para transferir, devolver e estornar.
- **C54. Títulos espelhados.** Em `FinancialEntry`, campos novos: `emporio_company_id` (a empresa do título, Q415), `emporio_counterparty_company_id` (a outra empresa), `emporio_cash_transfer_id` (a transferência que criou a obrigação), `emporio_mirror_entry_id` (o título espelho, `@unique`). Categorias novas `CATEGORIA_ENTRE_EMPRESAS_RECEBER = "Entre empresas: a receber"` e `CATEGORIA_ENTRE_EMPRESAS_PAGAR = "Entre empresas: a pagar"`, `related_module "emporio"`, `establishment_id` nulo, `emporio_manual` falso. Nós de sistema novos `entre_empresas_receber` (receita) e `entre_empresas_pagar` (despesa), natureza financeira, sem efeito no resultado. Parcelas: `emporio_title_group_id` e `emporio_installment_no` em cada lado, como na 2b-2.
- **C55. Fora das listas comuns.** Pelos filtros atuais, as categorias novas não entram no A receber nem no A pagar (que pedem `emporio_manual` ou as categorias de venda e avulsa), e é de propósito: título entre empresas só anda pela devolução. As actions de baixa comuns (`executarPagamentoDeContas`, `gravarBaixaDeRecebimentoNaTx`, lote, lançamento direto) recusam título com `emporio_counterparty_company_id` (`TITULO_ENTRE_EMPRESAS`, 409, "Este título é entre empresas: devolva pela tela Entre empresas."). O Financeiro da fazenda (`filtroDeArea`, `src/lib/financial-area.ts`) passa a excluir `emporio_company_id` não nulo.
- **C56. Devolução sincronizada.** `devolverEntreEmpresasAction` recebe o título a pagar (lado devedor), o valor (até o aberto), a conta de saída (da empresa devedora) e a de entrada (da credora). Grava um `CashTransfer` no sentido inverso; o movimento de saída leva `financial_payment_id` da baixa do título a pagar, e o de entrada, a do espelho a receber. As duas baixas na mesma data e valor, em duas liquidações (`pagar` e `receber`) com chaves `devolucao:${k}:pagar` e `devolucao:${k}:receber`. Parcial vale; status `paid` quando quita.
- **C57. Estornos.** Estornar a transferência com obrigação: recusa se algum dos títulos tem baixa viva (`TEM_DEVOLUCAO`, 409, "Estorne as devoluções antes."); senão estorna a transferência pelo núcleo de hoje e cancela os dois títulos (`status cancelled`). Estornar a devolução: estorna o `CashTransfer` pelo núcleo e as duas baixas por `estornarBaixaSemDinheiroNaTransacao` (o dinheiro já volta pelos movimentos inversos da transferência), reabrindo os títulos. O estorno genérico de baixa (`executarEstornos`) já recusa essas baixas (`NOT_REVERSIBLE`, origem `transferencia`); fica assim.
- **C58. Fluxo e consolidado.** Em `lerFontesDoFluxo`, sem filtro de empresa os títulos entre empresas ficam de fora (as duas pontas se anulam); com `company_id`, entram os da empresa (`emporio_company_id`), na data de previsão ou vencimento. Filtro de loja exclui (o título não tem loja). As disponibilidades e o extrato consolidado não mudam: a transferência entre contas do escopo já é interna.
- **C59. Posição (RF-FIN-018):** `lerPosicaoEntreEmpresasAction(db, ator, { company_id?, ate? })` devolve um par por (empresa, contraparte) com direitos e obrigações, cada um com `original`, `liquidado`, `aberto` e `vencido` (aberto com vencimento antes de `ate`, padrão hoje em Brasília), e `liquida = direitos.aberto - obrigacoes.aberto`; mais a lista de títulos do par com as baixas e os estornos. Nunca compensa. CSV.
- **C60. Rotas:** `finance/intercompany/transfers` (POST), `finance/intercompany/transfers/[id]/reverse` (POST), `finance/intercompany/repayments` (POST), `finance/intercompany/repayments/[id]/reverse` (POST), `finance/intercompany/position` (GET, `format=csv`). Zod na rota, `chaveDeOperacao`, recusas com `field`.
- **C61. Histórico:** `entre_empresas.transferir`, `entre_empresas.estornar_transferencia`, `entre_empresas.devolver`, `entre_empresas.estornar_devolucao` em `ACOES_DO_HISTORICO`, dentro da transação, com as duas empresas no resumo.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado (o aberto é sempre `amount - Σ payments`); migração no Docker e no Neon antes do push (com autorização); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- Conferência 21 do `check`: todo lançamento do Empório nasce com `emporio_cost_center_id` (os nós de sistema da C54).
- Idempotência por `operation_key` em transferir, devolver e estornar; Histórico em toda escrita, dentro da transação; recusas com `field` em português; telas no kit; dinheiro no formato brasileiro.
- Conta com uma empresa só: nada muda na tela nem nos números (a entrada "Entre empresas" só aparece com mais de uma empresa).
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Os espelhos nunca descolam:** depois de transferir, devolver em parte, estornar a devolução e devolver de novo, o aberto do a receber é sempre igual ao do a pagar, e as baixas de um lado têm o mesmo valor e data das do outro.
2. **Clique duplo e corrida:** a mesma `operation_key` em transferir ou devolver, duas vezes ou ao mesmo tempo, grava uma vez só (títulos inclusive).
3. **Título entre empresas não vaza:** não aparece no A receber, no A pagar, nem no Financeiro da fazenda; pagar ou receber pela rota comum recusa `TITULO_ENTRE_EMPRESAS`.
4. **Consolidado sem reciprocidade:** fluxo sem empresa ignora os títulos entre empresas; com a empresa A, mostra só os de A; a transferência entre duas contas do escopo não infla os totais do extrato consolidado.
5. **Devolução acima do aberto, conta da empresa errada, mesma empresa nos dois lados:** recusam com `field` (`amount`, `from_bank_account_id`, `to_bank_account_id`), sem gravar nada.

---

### Task 1: Schema

**Files:** `prisma/schema.prisma`; migração `prisma/migrations/20261203120000_emporio_entre_empresas/migration.sql`; `src/lib/emporio/estrutura.ts` (`NOS_DE_SISTEMA`).

- `FinancialEntry`: `emporio_company_id String?` e `emporio_counterparty_company_id String?` (relações com `EmporioCompany`, `Restrict`), `emporio_cash_transfer_id String?` (relação com `CashTransfer`, `Restrict`), `emporio_mirror_entry_id String? @unique` (auto-relação, `Restrict`); índices `(tenant_id, emporio_company_id)` e `(tenant_id, emporio_cash_transfer_id)`.
- `EmporioCostCenterSystemKey`: `entre_empresas_receber`, `entre_empresas_pagar`; entradas em `NOS_DE_SISTEMA` (natureza financeira, sem efeito no resultado) e preenchimento na migração para as contas existentes, como a `20261130120000_emporio_empresa_e_centros` fez.
- CHECK `FinancialEntry_entre_empresas`: `emporio_counterparty_company_id IS NULL OR (emporio_company_id IS NOT NULL AND emporio_company_id <> emporio_counterparty_company_id AND establishment_id IS NULL)`.

- [ ] Schema só nessas linhas; SQL pelo fluxo do `CLAUDE.md` mais o CHECK e o preenchimento dos nós à mão (sem os dois `DROP INDEX` de sempre); `db:deploy` no Docker; `generate`, `tsc`, `test:isolation`, `test:drift`, `check`. Commit.

### Task 2: Transferir entre empresas (C52 a C55, C57 primeira parte, C61)

**Files:** `src/lib/actions/emporio-caixa.ts` (extrair `gravarTransferenciaNaTx` e `gravarEstornoDeTransferenciaNaTx` do que `transferirCaixaAction` e `estornarTransferenciaAction` fazem hoje, sem mudar a resposta delas; frase nova da C52), `src/lib/actions/emporio-entre-empresas.ts` (novo: `transferirEntreEmpresasAction`, `estornarTransferenciaEntreEmpresasAction`), `src/lib/emporio/papel.ts` (C53), `src/lib/emporio/historico.ts`, `src/lib/financial-area.ts` (C55), as baixas comuns (C55: `emporio-despesas.ts`, `emporio-caixa.ts`, `emporio-lote.ts`, `emporio-lancamento-direto.ts`), rotas `finance/intercompany/transfers` e `.../[id]/reverse`, `endpoints.ts`.
**Test:** `scripts/m161-emporio-transferencia-entre-empresas.test.ts` (`test:m161`).

**Interfaces (produz):**
- `transferirEntreEmpresasAction(db, ator, { operation_key: string; from_bank_account_id: string; to_bank_account_id: string; amount: number; obrigacao_de_devolver: boolean; parcelas?: { due_date: string; amount: number }[]; notes?: string; receipt_ref?: string; fee_amount?: number; fee_establishment_id?: string; confirmar_saldo_negativo?: boolean }) => ActionResult<{ transfer_id: string; receivable_ids: string[]; payable_ids: string[]; replayed: boolean }>`. Com obrigação, `parcelas` é obrigatório (1 a 24, soma igual a `amount`, field `parcelas`); sem obrigação, proibido.
- `estornarTransferenciaEntreEmpresasAction(db, ator, transferId, { operation_key: string; reason: string; confirmar_saldo_negativo?: boolean }) => ActionResult<{ transfer_id: string; replayed: boolean }>`.
- Constantes `CATEGORIA_ENTRE_EMPRESAS_RECEBER`, `CATEGORIA_ENTRE_EMPRESAS_PAGAR` exportadas de `emporio-entre-empresas.ts`.

- [ ] Testes (RED): `sem_obrigacao_move_o_dinheiro_e_nao_cria_titulo`; `com_obrigacao_cria_a_receber_na_origem_e_a_pagar_no_destino_espelhados` (empresa, contraparte, transferência, espelho, nós de sistema, sem loja); `parcelas_somam_o_valor_ou_recusam_field_parcelas`; `mesma_empresa_recusa_field_to_bank_account_id`; `gaveta_e_gerencia_entre_empresas_seguem_recusadas`; `transferencia_de_hoje_entre_empresas_recusa_com_a_frase_nova`; `gerente_geral_e_gestor_recusam_403_dono_e_financeiro_passam`; `mesma_chave_duas_vezes_e_concorrente_grava_uma_vez` (Review Focus 2); `saldo_negativo_pede_confirmacao`; `tarifa_na_empresa_de_origem`; `titulo_fora_do_a_receber_do_a_pagar_e_do_financeiro_da_fazenda` (Review Focus 3); `baixa_comum_recusa_TITULO_ENTRE_EMPRESAS` (pagar, receber, lote); `estornar_sem_devolucao_cancela_os_dois_titulos`; `conta_de_outro_tenant_404`; `historico_das_duas_empresas`; `transferir_e_estornar_de_hoje_respondem_igual` (núcleo extraído).
- [ ] Implementar; GREEN; vizinhas da transferência e das baixas (`grep -l "cash/transfers\|transferirCaixa\|payables/pay\|receivables/receive\|liquidarEmLote" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 3: Devolver e estornar a devolução (C56, C57 segunda parte)

**Files:** `src/lib/actions/emporio-entre-empresas.ts` (`devolverEntreEmpresasAction`, `estornarDevolucaoEntreEmpresasAction`; `estornarTransferenciaEntreEmpresasAction` passa a recusar `TEM_DEVOLUCAO`), rotas `finance/intercompany/repayments` e `.../[id]/reverse`, `endpoints.ts`.
**Test:** `scripts/m162-emporio-devolucao-entre-empresas.test.ts` (`test:m162`).

**Interfaces:**
- Consome: `gravarTransferenciaNaTx`, `gravarEstornoDeTransferenciaNaTx` (Task 2); `estornarBaixaSemDinheiroNaTransacao` (`emporio-estornos.ts`); `pagoLiquido`, `situacaoDoTitulo` (`src/lib/emporio/baixas.ts`).
- Produz: `devolverEntreEmpresasAction(db, ator, { operation_key: string; payable_entry_id: string; amount: number; from_bank_account_id: string; to_bank_account_id: string; occurred_on?: string; confirmar_saldo_negativo?: boolean }) => ActionResult<{ transfer_id: string; payable_payment_id: string; receivable_payment_id: string; replayed: boolean }>`; `estornarDevolucaoEntreEmpresasAction(db, ator, transferId, { operation_key: string; reason: string; confirmar_saldo_negativo?: boolean }) => ActionResult<{ transfer_id: string; replayed: boolean }>`.

- [ ] Testes (RED): `devolucao_baixa_os_dois_espelhos_com_o_mesmo_valor_e_data`; `os_movimentos_levam_as_baixas`; `parcial_deixa_os_dois_parciais_e_quitar_deixa_paid`; `acima_do_aberto_recusa_field_amount` (Review Focus 5); `conta_de_saida_de_outra_empresa_recusa_field_from_bank_account_id`; `conta_de_entrada_de_outra_empresa_recusa_field_to_bank_account_id`; `titulo_comum_recusa_field_payable_entry_id`; `estornar_devolucao_reabre_os_dois_e_volta_o_dinheiro`; `devolver_estornar_devolver_os_espelhos_nunca_descolam` (Review Focus 1); `estorno_generico_da_baixa_segue_recusando`; `estornar_transferencia_com_devolucao_viva_recusa_TEM_DEVOLUCAO`; `mesma_chave_grava_uma_vez`; `gerente_geral_recusa_403`; `historico`.
- [ ] Implementar; GREEN; `test:m161`, vizinhas dos estornos (`grep -l "estornarBaixa\|settlements/.*/reverse" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 4: Posição e fluxo (C58, C59)

**Files:** `src/lib/actions/emporio-entre-empresas.ts` (`lerPosicaoEntreEmpresasAction`), `src/lib/emporio/csv-financeiro.ts` (`csvDaPosicaoEntreEmpresas`), `src/lib/actions/emporio-projecao.ts` (`lerFontesDoFluxo`, C58), rota `finance/intercompany/position`, `endpoints.ts`.
**Test:** `scripts/m163-emporio-posicao-entre-empresas.test.ts` (`test:m163`).

**Interfaces (produz):** `lerPosicaoEntreEmpresasAction(db, ator, { company_id?: string; ate?: string }) => ActionResult<{ pairs: { company: { id: string; name: string }; counterparty: { id: string; name: string }; rights: Totais; obligations: Totais; net: number; titles: TituloDaPosicao[] }[] }>`, com `Totais = { original: number; settled: number; open: number; overdue: number }` e `TituloDaPosicao = { entry_id: string; direction: "receber" | "pagar"; installment_no: number | null; due_date: string | null; amount: number; open: number; payments: { id: string; amount: number; paid_at: string; reversed: boolean }[] }`. Permissão `entre_empresas` ou `dinheiro` para ler.

- [ ] Testes (RED): `posicao_por_par_com_original_liquidado_aberto_vencido_e_liquida` (empréstimos nos dois sentidos entre A e B, uma devolução parcial, uma parcela vencida); `posicao_nunca_compensa`; `filtro_por_empresa`; `ate_muda_o_vencido`; `csv_da_posicao`; `fluxo_sem_empresa_ignora_os_titulos_entre_empresas` (Review Focus 4); `fluxo_com_empresa_mostra_so_os_dela_na_data_certa`; `extrato_consolidado_das_duas_contas_nao_infla` (Review Focus 4); `conta_com_uma_empresa_responde_igual`; `vendedor_recusa_403`.
- [ ] Implementar; GREEN; vizinhas do fluxo (`m155`, `m157`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 5: Telas, roteiro e manual

- [ ] Caixa › nova tela "Entre empresas" (`/emporio/caixa/entre-empresas`), com o link no Caixa só quando a conta tem mais de uma empresa e o papel é dono ou financeiro: posição por par (direitos, obrigações, aberto, vencido, líquida, CSV); "Transferir entre empresas" (conta de saída, conta de entrada, valor, "Tem obrigação de devolver?", parcelas com vencimento, tarifa opcional, confirmação de saldo negativo); lista dos títulos do par com "Devolver" e as devoluções com "Estornar"; estorno da transferência com motivo.
- [ ] Extrato: a linha da transferência entre empresas diz "Transferência entre empresas" (com a outra empresa) em vez de "Transferência".
- [ ] Roteiro `scripts/navegador/emporio-entre-empresas.py`, com cenário próprio que cria a segunda empresa no banco local, provado nos dois sentidos (Review Focus 1, 3 e 5 pela tela); manual e figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all` (sem agente editando em paralelo). Commit.

### Fechamento

- [ ] Juiz (`prova-juiz`, Sonnet) sobre o range; achados corrigidos numa onda só, ou triados como dívida 5.41.
- [ ] Ensaio da migração em produção numa transação com ROLLBACK (nós de sistema criados nas contas, nenhum lançamento alterado).
- [ ] Migração no Neon, merge e push só com autorização do usuário na conversa.
