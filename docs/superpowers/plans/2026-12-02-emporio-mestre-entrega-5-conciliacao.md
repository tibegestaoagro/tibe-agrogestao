# Empório, Documento Mestre, Entrega 5: conciliação bancária. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** importar o extrato do banco em OFX 1.x e 2.x, sugerir e confirmar os pares com os movimentos do Tibé, desfazer, carimbar à mão em lote com a origem do carimbo, e comparar o saldo informado pelo banco com o do sistema (RF-FIN-039 a 041). Nada disso cria lançamento nem liquida título.

**Architecture:** o OFX vira linhas próprias (`EmporioBankStatementLine`), presas a uma importação (`EmporioBankStatementImport`) e únicas por conta e identificador da transação (`FITID`). Conciliar é ligar uma linha do banco a um movimento da conta (`CashMovement`) ou a uma parcela de cartão creditada na conta (`CardReceivable`), e carimbar esse movimento com a origem `ofx`. O carimbo manual de hoje continua, ganha lote e passa a gravar a origem `manual`. O saldo informado é um registro por conta e data, comparado com a soma dos movimentos até aquele dia; o OFX traz o seu (`LEDGERBAL`).

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.6 e §11.3 (A14: Bradesco e Banco do Brasil por OFX, sem lançamento automático). Roteiro: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md), Entrega 5. Base: Entrega 4b em produção (merge `0b78a87a`).

**OFX de exemplo:** a Agromax ainda não mandou os arquivos reais (A14). Por decisão do usuário (02/12), a entrega usa OFX fictícios montados no formato padrão, um no estilo SGML (1.x) e outro no estilo XML (2.x), em `scripts/fixtures/ofx/`, com dados inventados. Quando os reais chegarem, compara-se e ajusta-se o leitor.

## Decisões de construção (do agente, 02/12/2026)

- **C43. Modelos:** `EmporioBankStatementImport` (conta, nome do arquivo, `sha256` do conteúdo, formato `ofx1` ou `ofx2`, período do arquivo, saldo final do banco e a data dele, quem, quando, contagem de linhas novas e repetidas) e `EmporioBankStatementLine` (importação, conta, `fitid`, data, valor com sinal, tipo, descrição, situação `aberta`, `casada` ou `ignorada`, o par: `cash_movement_id` ou `card_receivable_id`, quem e quando casou ou ignorou). Unique `(bank_account_id, fitid)`.
- **C44. Mesma importação duas vezes (teste G):** o mesmo arquivo (mesmo `sha256` na mesma conta) recusa 409 `IMPORT_REPEATED`. Um arquivo diferente que repete transações já importadas importa só as novas e informa quantas eram repetidas.
- **C45. É desta conta?** O OFX traz o identificador da conta (`ACCTID`, com `BANKID` quando houver). A primeira importação grava esse identificador na conta (`BankAccount.ofx_account_ref`). As seguintes precisam bater, senão 422 `OFX_OTHER_ACCOUNT` (field `file`). Trocar o identificador gravado é uma ação explícita na conta, com Histórico.
- **C46. Leitor:** função pura em `src/lib/emporio/ofx.ts` que aceita 1.x (SGML: cabeçalho `OFXHEADER`, tags sem fechamento) e 2.x (XML), devolve conta, período, saldo e transações (`FITID`, `DTPOSTED`, `TRNAMT`, `TRNTYPE`, `NAME` ou `MEMO`), com datas no fuso de Brasília e valores com ponto ou vírgula. Arquivo até 2 MB, recebido como texto no corpo JSON (`{ file_name, content }`): o Tibé não guarda arquivo.
- **C47. Sugestão de par:** para cada linha aberta, candidatos entre os movimentos da conta sem carimbo e as parcelas de cartão creditadas na conta sem par, com o mesmo sinal e o MESMO valor em centavos, data em até 3 dias de distância. Ordem: data mais próxima. "Sugestão forte" = um candidato só, e ele não é candidato de outra linha. Uma parcela de cartão que o banco paga somada a outras (um crédito para várias parcelas) não casa nesta entrega (dívida).
- **C48. Confirmar e desfazer:** confirmar um par (ou em lote, só as fortes, ou uma lista escolhida) liga a linha ao movimento, carimba o movimento com a origem `ofx` e marca a linha `casada`; um movimento casa com uma linha só. Desfazer limpa o par e o carimbo que veio do OFX; um carimbo manual nunca é tirado por desfazer. Ignorar uma linha (tarifa que o Tibé não tem, por exemplo) marca `ignorada` com motivo; volta a aberta com "desfazer". Nada cria lançamento.
- **C49. Carimbo manual:** `CashMovement.reconciled_source` (`manual`, `ofx`) e o mesmo na parcela de cartão; o carimbo de hoje grava `manual`. Carimbar e descarimbar em lote (lista de ids, até 200); filtro do extrato por origem do carimbo. O carimbo antigo (sem origem) aparece como manual.
- **C50. Saldo informado:** `EmporioBankBalanceCheck` (conta, data, saldo informado, origem `manual` ou `ofx`, observação, quem). A tela mostra o saldo do sistema no fim daquele dia (movimentos mais parcelas de cartão creditadas até a data, como as disponibilidades), a diferença destacada e o histórico. A importação do OFX grava o do `LEDGERBAL`. Nada é ajustado sozinho.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado (o saldo informado é o do banco, não o do Tibé); migração no Docker e no Neon antes do push (com autorização); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- Model novo com `tenant_id` em `TENANT_SCOPED_MODELS`; `npm run test:isolation` verde.
- A conciliação nunca cria lançamento, baixa nem movimento.
- O repositório é público: os OFX de exemplo são inventados, sem dado de cliente.
- Histórico em toda escrita, dentro da transação; recusas com `field` em português; telas no kit; dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Teste G:** importar o mesmo OFX duas vezes recusa; outro arquivo com transações repetidas importa só as novas; nada duplica.
2. **Saldo divergente:** o saldo do OFX diferente do saldo do sistema na mesma data aparece com a diferença, sem ajustar nada.
3. **Par errado não acontece sozinho:** valor diferente nunca é sugerido; dois candidatos iguais nunca são "forte"; o lote só confirma as fortes; um movimento nunca casa com duas linhas.
4. **Desfazer não apaga carimbo manual** e devolve a linha para aberta.
5. **OFX de outra conta recusa**, e um arquivo malformado recusa com mensagem clara, sem importar metade.

---

### Task 1: Schema

**Files:** `prisma/schema.prisma`; migração `prisma/migrations/20261202190000_emporio_conciliacao/migration.sql`; `src/lib/prisma.ts`.

- Os três models de C43 e C50, com as relações (`BankAccount` `Restrict`; `CashMovement` e `CardReceivable` `SetNull` no par), índices `(tenant_id, bank_account_id, status)` na linha e `(tenant_id, bank_account_id, sha256)` único na importação.
- Enums `EmporioStatementLineStatus` (`aberta`, `casada`, `ignorada`), `EmporioOfxFormat` (`ofx1`, `ofx2`), `EmporioReconcileSource` (`manual`, `ofx`).
- `BankAccount.ofx_account_ref String?`; `CashMovement.reconciled_source` e `CardReceivable.reconciled_source` (`EmporioReconcileSource?`).
- CHECK no SQL: a linha `casada` tem exatamente um par; a linha não `casada` não tem par.

- [ ] Schema só nessas linhas; SQL pelo fluxo do `CLAUDE.md` mais o CHECK à mão; `db:deploy` no Docker; `generate`, `tsc`, `test:isolation`, `test:drift`, `check`. Commit.

### Task 2: Leitor OFX e importação (C44 a C46)

**Files:** novo `src/lib/emporio/ofx.ts` (`lerOfx(conteudo): ActionResult<OfxLido>`), novo `src/lib/actions/emporio-conciliacao.ts` (`importarOfxAction(db, ator, contaId, { file_name, content })`, `listarImportacoesAction`), rota nova `bank-accounts/[id]/statement-imports` (POST, GET), `endpoints.ts`, OFX fictícios em `scripts/fixtures/ofx/` (um SGML estilo Bradesco, um XML estilo Banco do Brasil, um de outra conta, um malformado).
**Test:** `scripts/m158-emporio-ofx-importacao.test.ts` (`test:m158`).

- [ ] Testes (RED): `le_ofx_1x_sgml`; `le_ofx_2x_xml`; `valor_com_virgula_e_data_em_brasilia`; `malformado_recusa_sem_importar_nada` (Review Focus 5); `mesmo_arquivo_duas_vezes_recusa_IMPORT_REPEATED` (Review Focus 1); `outro_arquivo_com_repetidas_importa_so_as_novas`; `primeira_importacao_grava_a_conta_e_outra_conta_recusa` (Review Focus 5); `acima_de_2mb_recusa`; `saldo_do_ofx_vira_saldo_informado`; `nao_cria_lancamento_nem_movimento`; `conta_de_outro_tenant_404`.
- [ ] Implementar; GREEN; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 3: Sugestão, confirmação, desfazer e ignorar (C47, C48)

**Files:** `src/lib/actions/emporio-conciliacao.ts` (`sugerirParesAction`, `confirmarParesAction`, `desfazerParAction`, `ignorarLinhaAction`), rotas `bank-accounts/[id]/statement-lines` (GET com as sugestões), `.../statement-lines/confirm` (POST: lista de pares ou `fortes: true`), `.../statement-lines/[lineId]/undo` e `/ignore` (POST), `endpoints.ts`.
**Test:** `scripts/m159-emporio-conciliacao-pares.test.ts` (`test:m159`).

- [ ] Testes (RED): `sugere_mesmo_valor_ate_3_dias`; `valor_diferente_nunca_sugerido` (Review Focus 3); `dois_candidatos_nao_sao_fortes`; `lote_confirma_so_as_fortes`; `movimento_nao_casa_com_duas_linhas`; `confirmar_carimba_com_origem_ofx`; `parcela_de_cartao_casa`; `desfazer_limpa_o_par_e_o_carimbo_do_ofx`; `desfazer_nao_tira_carimbo_manual` (Review Focus 4); `ignorar_e_voltar`; `historico_de_cada_acao`; `confirmar_concorrente_casa_uma_vez`.
- [ ] Implementar; GREEN; vizinhas do extrato e do carimbo (`grep -l "reconcile\|carimb" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 4: Carimbo manual em lote e saldo informado (C49, C50)

**Files:** `src/lib/actions/emporio-financeiro.ts` (`carimbarLinhaAction` grava a origem `manual`; carimbar e descarimbar em lote; filtro por origem no extrato), rota `finance/statement/reconcile` (lote), `src/lib/actions/emporio-conciliacao.ts` (`informarSaldoAction`, `listarSaldosInformadosAction` com o saldo do sistema e a diferença), rota nova `bank-accounts/[id]/balance-checks` (GET, POST), `endpoints.ts`.
**Test:** `scripts/m160-emporio-carimbo-e-saldo-informado.test.ts` (`test:m160`).

- [ ] Testes (RED): `carimbo_manual_grava_origem`; `carimbo_antigo_aparece_como_manual`; `lote_de_200_carimba`; `lote_acima_de_200_recusa`; `filtro_por_origem`; `saldo_informado_compara_com_o_do_sistema_na_data` (Review Focus 2); `diferenca_destacada_e_nada_ajustado`; `parcela_de_cartao_conta_no_saldo_do_sistema`; `historico_dos_saldos`.
- [ ] Implementar; GREEN; vizinhas; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 5: Telas, roteiro e manual

- [ ] Conciliação da conta: importar OFX (escolher arquivo, ler no navegador e mandar o texto), lista de importações, linhas do banco com a sugestão ao lado, "Confirmar" por linha e "Confirmar as fortes", "Desfazer", "Ignorar" com motivo, o que não casou dos dois lados (linhas do banco abertas e movimentos do Tibé sem carimbo), filtro de período.
- [ ] Extrato: carimbar em lote, filtro por origem do carimbo. Saldo informado: lançar, histórico com a diferença destacada.
- [ ] Roteiro `scripts/navegador/emporio-conciliacao.py` provado nos dois sentidos (Review Focus 1 a 5 pela tela, com os OFX fictícios); manual e figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all` (sem agente editando em paralelo). Commit.

### Fechamento

- [ ] Juiz (`prova-juiz`, Sonnet) sobre o range; achados corrigidos numa onda só, ou triados como dívida 5.40.
- [ ] Ensaio da migração em produção numa transação com ROLLBACK (movimentos, parcelas de cartão e carimbos antes e depois).
- [ ] Migração no Neon, merge e push só com autorização do usuário na conversa.
- [ ] Quando a Agromax mandar os OFX reais do Bradesco e do Banco do Brasil: rodar o leitor contra eles e ajustar (dívida).
