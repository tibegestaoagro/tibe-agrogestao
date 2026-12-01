# Empório, Documento Mestre, Entrega 2b, fatia 2b-2: conta a receber manual, lançamento direto, previsão e a herança da 2a. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** fechar a Entrega 2 do Documento Mestre: conta a receber sem venda, com parcelas (RF-FIN-008); entrada e saída direta (RF-FIN-042); previsão de liquidação no fluxo projetado (RF-FIN-031, Q408); e o que a 2a e a 2b-1 deixaram (dívidas 5.34 e 5.35: pedido de pagamento por conta, prefixo das chaves, repetição comparada por inteiro, aviso de saldo negativo em compra e repasse).

**Architecture:** tudo reaproveita a liquidação da 2a e da 2b-1. A conta a receber manual é um `FinancialEntry` de receita com categoria nova, que entra na fila de recebimento (`entradasAbertas`) e é recebida pelo mesmo `receberPorLinhas`. O lançamento direto é um título que nasce liquidado (a saída usa a conta avulsa paga; a entrada usa a conta a receber recebida na hora), e o estorno dele estorna a baixa e cancela o título. A previsão é uma coluna em `FinancialEntry` que o fluxo projetado lê antes do vencimento. O pedido de pagamento guarda a entrada do pagar inteira e a reexecuta na aprovação.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.3 (RF-FIN-008, RF-FIN-042, Q402) e §6.5 (fluxo de caixa, Q408). Plano-mãe: [2026-12-01-emporio-mestre-entrega-2b-encargos-meios-e-titulos.md](2026-12-01-emporio-mestre-entrega-2b-encargos-meios-e-titulos.md) (C11 a C14). Base: 2b-1 em produção (merge `cbdd19ad`). Dívidas herdadas: 5.34 e 5.35 em `docs/agents/dividas.md`.

## Decisões de construção (do agente, 01/12/2026)

- **C15. Devedor "outro".** A conta a receber manual aceita cliente do Empório OU um nome livre (`emporio_other_name`, como a conta avulsa). A de nome livre aparece em A receber e é recebida de lá; não entra em ficha de cliente nem em limite de crédito. `receberPorLinhas` passa a aceitar linha sem cliente quando o título dela não tem cliente.
- **C16. O que mede dívida inclui, o que mede venda não.** A conta a receber manual com cliente entra em tudo que mede o que o cliente deve (Devendo, fila de recebimento, limite de crédito, cobrança, projeção) e fica fora de tudo que mede venda ou receita de mercadoria (vendas, comissão, giro, Resultado da Loja).
- **C17. Resultado.** Conta a receber manual e lançamento direto ficam FORA do Resultado da Loja nesta fatia, como a conta avulsa de hoje. O subcentro fica gravado; a Entrega 7 (resultado por centro de custo) lê os dois pelo subcentro. Os encargos e o desconto da baixa deles entram nas linhas financeiras da 2b-1 (C13), como em qualquer baixa.
- **C18. Lançamento direto é título liquidado na hora.** Coluna `emporio_direct = true`. Não aparece em A pagar nem em A receber abertos, não aceita adiar, prever nem cancelar; o estorno dele (`estornarLancamentoDiretoAction`) estorna a baixa e cancela o título na mesma transação, para não sobrar conta pendente (a C9 não vale para ele). Só quem tem o papel `dinheiro` (Financeiro, Gerente geral, Dono) lança.
- **C19. Faixa dos atrasados.** No fluxo projetado, a data de um título é `expected_on` quando houver e o vencimento quando não. Título cuja data já passou (vencido sem previsão, ou com previsão vencida) sai das semanas e do saldo projetado e vai para a faixa "Atrasados sem previsão", com o total a receber e a pagar. Cheque e boleto atrasados continuam na primeira semana (Entregas 3 e 4).
- **C20. Previsão não vai ao passado.** `expected_on` é hoje ou depois no momento de gravar; o motivo é obrigatório e vai só para o Histórico (sem coluna). Limpar a previsão também pede motivo.
- **C21. "Documentos" é o número do documento** (contrato, nota, recibo), texto até 60 caracteres. Anexo de arquivo fica como dívida.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado; migração no Docker e no Neon antes do push (com autorização); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- `FinancialPayment.amount` segue sendo o PRINCIPAL; o dinheiro é `dinheiroDaBaixa` (`src/lib/emporio/baixas.ts`). Nunca apagar `FinancialPayment` do Empório.
- Saldo negativo só em conta bancária: `recusaDeSaldoNegativo(saldoCent, valorCent, confirmar, campo)` com `confirmar_saldo_negativo`; a gaveta recusa com `INSUFFICIENT_CASH`.
- Empresa (Entrega 1): dinheiro nunca passa entre empresas (`EMPRESAS_DIFERENTES`). Centro de custo por `exigirFolhaAtiva(tx, id, "receita" | "despesa")`.
- Q412: desconto só para a gestão, motivo sempre obrigatório (`recusaDeDescontoSemPapel`).
- Idempotência por `operation_key`; repetição com conteúdo diferente é 409 `CONFLICT`. Histórico (`registrarNoHistorico`) em toda escrita, dentro da transação. Recusas com `field` em português. Telas no kit. A fazenda não muda.

## Review Focus

1. **Parcelas:** conta a receber de 3.000,00 em 3 parcelas de 1.000,00; a 2ª recebida com 50,00 de desconto: só ela muda, as outras seguem abertas na ficha e em A receber, o Resultado da Loja não muda.
2. **Devedor "outro":** recebe por PIX a partir de A receber; estorno devolve o título; nunca aparece em ficha de cliente, limite de crédito nem na lista de quem deve.
3. **Lançamento direto:** saída de conta bancária sem saldo pede confirmação; gaveta sem saldo recusa; estornar inverte o movimento exato e cancela o título (nada fica em A pagar).
4. **Previsão no fluxo:** vencido sem previsão sai da semana 1 para a faixa; previsto para daqui a 10 dias volta para a semana certa; vencimento fora da janela com previsão dentro entra; vencimento dentro com previsão fora sai.
5. **Pedido de pagamento por conta:** pedido com parcial e desconto, aprovado, paga exatamente os valores guardados; se outra baixa entrou na conta no meio, a aprovação recusa sem gravar nada.

---

### Task 6: Schema da 2b-2

**Files:** `prisma/schema.prisma`; migração `prisma/migrations/<timestamp>_emporio_titulos_e_previsao/migration.sql`.

- `FinancialEntry`: `expected_on DateTime? @db.Date` (C19, C20), `emporio_direct Boolean @default(false)` (C18), `emporio_title_group_id String?` e `emporio_installment_no Int?` (parcelas da conta a receber manual), `emporio_document String?` (C21), `emporio_issued_on DateTime? @db.Date` (emissão). Índice `@@index([tenant_id, emporio_title_group_id])`.
- `EmporioPaymentRequest`: `pay_input Json?` (a entrada do pagar: `valores` e `origens`; nulo nos pedidos antigos).
- Sem preenchimento retroativo. Nenhum model novo.

- [ ] Editar o schema só nessas linhas (não rodar `prisma format` no arquivo inteiro).
- [ ] SQL pelo fluxo do `CLAUDE.md` (`migrate diff` com a URL do Docker inline), tirando os dois `DROP INDEX` parciais; aplicar no Docker com `db:deploy`.
- [ ] `npx prisma generate`, `npx tsc --noEmit`, `npm run test:isolation`, `npm run check`: tudo verde.
- [ ] Commit.

### Task 7: Conta a receber manual (RF-FIN-008, C15, C16, C21)

**Files:** `src/lib/actions/emporio-receber.ts` (novo), `src/lib/actions/emporio-caixa.ts` (`entradasAbertas` e `receberPorLinhas`), rotas `src/app/api/v1/emporio/contas-a-receber/route.ts` (POST) e `.../contas-a-receber/[id]/cancelar/route.ts` (POST), `src/app/(public)/docs/api/endpoints.ts`.
**Test:** `scripts/m144-emporio-conta-a-receber.test.ts`, entrada `test:m144` no `package.json`.

**Interfaces (Produces):**
- `export const CATEGORIA_RECEBER_AVULSA = "Conta a receber avulsa"`.
- `criarContaAReceberAction(db, ator, input: CriarContaAReceberInput): Promise<ActionResult<ContaAReceberCriadaView>>` com `input = { establishment_id, customer_id?: string | null, other_name?: string | null, cost_center_id, description, amount, issued_on, document?: string | null, notes?: string | null, parcelas: { amount: number; due_date: Date }[] }`. Devolve `{ group_id, entries: { id, installment_no, amount, due_date }[] }`.
- `cancelarContaAReceberAction(db, ator, { entry_id, reason, whole_group?: boolean })`: só sem baixa viva (`temBaixaViva`); `whole_group` cancela as parcelas abertas do grupo.
- Núcleo transacional reaproveitável pela Task 8: `criarContaAReceberNaTx(tx, ator, input, loja)`.

Regras: papel `["gestor_da_loja", "dinheiro"]` com loja visível (como `criarContaAvulsaAction`); exatamente um entre `customer_id` e `other_name` (field `customer_id`); centro de RECEITA folha ativa (`exigirFolhaAtiva(tx, id, "receita")`); 1 a 60 parcelas; soma das parcelas = `amount` ao centavo (`TOTAL_MISMATCH`, field `parcelas`); vencimento de cada parcela >= `issued_on` (field `parcelas`); `document` até 60. Cada parcela é um `FinancialEntry` `income`, `related_module: "emporio"`, `related_id` = loja, `emporio_manual: true`, `emporio_manual_description` = descrição, mesmo `emporio_title_group_id`, `emporio_installment_no` de 1 a N. Histórico `receber.avulsa.criar` e `receber.avulsa.cancelar`.

`entradasAbertas` passa a incluir `CATEGORIA_RECEBER_AVULSA`. O implementador lista no relatório cada leitor de `entradasAbertas` e cada consulta que filtra por `CATEGORIA_VENDAS` para fiado, e aplica a C16 a cada um. `receberPorLinhas`: linha cujo `entry_id` é um título sem cliente dispensa `customer_id`; linha sem `entry_id` continua exigindo cliente.

- [ ] Testes (RED): `cria_tres_parcelas_que_somam_o_total` (3.000 = 3 x 1.000, `installment_no` 1, 2, 3, mesmo grupo); `soma_diferente_recusa_TOTAL_MISMATCH`; `centro_de_despesa_recusa_TYPE_MISMATCH`; `cliente_e_outro_juntos_recusa`; `segunda_parcela_recebida_com_desconto_so_ela_muda` (Review Focus 1: principal 1.000, dinheiro 950, as outras duas abertas); `outro_recebe_por_pix_sem_cliente_e_estorna` (Review Focus 2); `outro_fora_da_ficha_e_do_limite`; `com_cliente_entra_no_devendo_e_no_limite`; `resultado_da_loja_nao_muda` (C17); `cancelar_com_baixa_viva_recusa_ENTRY_HAS_PAYMENTS`; `cancelar_grupo_cancela_so_as_abertas`; `vendedor_nao_cria` (403); `rota_POST_201_e_recusa_com_field`.
- [ ] Implementar; GREEN.
- [ ] Vizinhas: `m142`, `m143`, `m140`, `m107`, `m83`; `tsc`, `lint`, `check`, `test:docs-api`.
- [ ] Commit.

### Task 8: Entrada e saída direta (RF-FIN-042, C18)

**Files:** `src/lib/actions/emporio-lancamento-direto.ts` (novo), `src/lib/actions/emporio-despesas.ts` (`criarContaAvulsaAction` grava `emporio_direct` quando chamada pelo lançamento direto; A pagar abertos filtram `emporio_direct = false`), `src/lib/actions/emporio-caixa.ts` (núcleo de `receberPorLinhas` que aceita `tx`, se ainda não aceitar), rotas `src/app/api/v1/emporio/lancamentos-diretos/route.ts` (POST) e `.../lancamentos-diretos/[id]/estornar/route.ts` (POST), `endpoints.ts`.
**Test:** `scripts/m145-emporio-lancamento-direto.test.ts`, `test:m145`.

**Interfaces:**
- Consumes: `criarContaAReceberNaTx` (Task 7); `criarContaAvulsaAction` e `pagarDespesas`; `estornarBaixa` da 2a (`emporio-estornos.ts`).
- Produces: `lancarDiretoAction(db, ator, input: LancamentoDiretoInput)` com `input = { operation_key, nature: "entrada" | "saida", establishment_id, occurred_on, amount, description, cost_center_id, customer_id?, supplier_id?, other_name?, place: { cash_register_id } | { bank_account_id }, confirmar_saldo_negativo?: boolean }`; `estornarLancamentoDiretoAction(db, ator, { entry_id, reason, operation_key })`.

Regras: papel `dinheiro`; `occurred_on` não futura; centro de receita na entrada e de despesa na saída; a conta bancária respeita a empresa da loja (`EMPRESAS_DIFERENTES`); saída da gaveta sem saldo recusa `INSUFFICIENT_CASH`, da conta pede `SALDO_NEGATIVO_CONFIRMAR`; tudo numa transação, título com `emporio_direct = true`, vencimento = `occurred_on`; repetição da chave devolve o mesmo lançamento, com conteúdo diferente é 409. O estorno é sempre do valor inteiro e deixa o título `cancelled`. Histórico `lancamento.direto.criar` e `lancamento.direto.estornar`.

- [ ] Testes (RED): `saida_da_conta_sem_saldo_pede_confirmacao_e_segue_com_ela` (Review Focus 3); `saida_da_gaveta_sem_saldo_recusa`; `entrada_na_gaveta_aparece_no_caixa_do_turno`; `entrada_em_conta_de_outra_empresa_recusa_EMPRESAS_DIFERENTES`; `nao_aparece_em_a_pagar_nem_em_a_receber`; `estorno_inverte_o_movimento_e_cancela_o_titulo`; `estorno_duas_vezes_recusa`; `adiar_prever_e_cancelar_recusam_lancamento_direto`; `gestor_da_loja_nao_lanca` (403); `repeticao_da_chave_nao_grava_de_novo_e_conteudo_diferente_409`.
- [ ] Implementar; GREEN.
- [ ] Vizinhas: `m144`, `m140`, `m142`, `m143`; `tsc`, `lint`, `check`, `test:docs-api`.
- [ ] Commit.

### Task 9: Previsão de liquidação e faixa dos atrasados (RF-FIN-031, Q408, C19, C20)

**Files:** `src/lib/actions/emporio-previsao.ts` (novo), `src/lib/actions/emporio-projecao.ts`, rota `src/app/api/v1/emporio/lancamentos/[id]/previsao/route.ts` (PUT), `endpoints.ts`.
**Test:** `scripts/m146-emporio-previsao.test.ts`, `test:m146`.

**Interfaces (Produces):**
- `preverLiquidacaoAction(db, ator, { entry_id, expected_on: Date | null, reason }): Promise<ActionResult<{ entry_id: string; expected_on: string | null }>>`. Papel `["gestor_da_loja", "dinheiro"]`, loja visível. Vale para títulos abertos do Empório (fiado, parcela de acordo, conta a receber avulsa, conta a pagar). Recusa: título pago, cancelado ou `emporio_direct` (`NOT_PENDING`, field `entry_id`); `expected_on` antes de hoje (field `expected_on`); motivo vazio (field `reason`). Histórico `titulo.prever` com `changes` (antes e depois).
- `FluxoProjetadoView` ganha `overdue: { receivables: number; payables: number; count: number }`.

Regras do fluxo (`lerFluxoProjetadoAction`): a data do título é `expected_on ?? vencimento` (no fiado, `expected_on ?? effective_due_date`); data antes de hoje vai para `overdue` e fica fora das semanas e do saldo; a busca de contas a pagar inclui as que têm previsão dentro da janela mesmo com vencimento fora, e tira as que têm previsão fora; cheques e boletos não mudam (C19). Nota nova na tela explicando a faixa.

- [ ] Testes (RED): `vencido_sem_previsao_vai_para_a_faixa` (Review Focus 4); `previsto_para_daqui_a_10_dias_entra_na_semana_certa`; `vencimento_fora_previsao_dentro_entra`; `vencimento_dentro_previsao_fora_sai`; `previsao_vencida_vai_para_a_faixa`; `faixa_fora_do_saldo_projetado`; `previsao_no_passado_recusa`; `sem_motivo_recusa`; `limpar_previsao_com_motivo`; `titulo_pago_recusa_NOT_PENDING`; `historico_com_antes_e_depois`; `vendedor_nao_preve` (403).
- [ ] Implementar; GREEN.
- [ ] Vizinhas: suítes da projeção (`grep -l lerFluxoProjetadoAction scripts/m*.test.ts`), `m144`, `m145`; `tsc`, `lint`, `check`, `test:docs-api`.
- [ ] Commit.

### Task 10: Pedido de pagamento por conta e chaves da liquidação (dívidas 5.34 e 5.35)

**Files:** `src/lib/actions/emporio-despesas.ts` (`pagarDespesas`, criação do pedido), `src/lib/actions/emporio-aprovacoes.ts` (aprovação), `src/lib/actions/emporio-caixa.ts` (chave do receber), migração de dados `prisma/migrations/<timestamp>_emporio_prefixo_das_liquidacoes/migration.sql`.
**Test:** `scripts/m147-emporio-pedido-por-conta-e-chaves.test.ts`, `test:m147`.

Regras:
- Pagar acima do teto por quem não é Dono nem Gerente geral, com `valores` (parcial, desconto, encargos) ou `origens`, cria o pedido com `pay_input = { valores, origens }`; `PARCIAL_PEDE_CONTA` deixa de existir. Aprovar reexecuta `pagarDespesas` com `pay_input` (todas as validações de novo, dentro da transação); recusa sem gravar se o aberto mudou e o valor guardado passou a exceder o aberto. Pedido antigo (`pay_input` nulo) aprova como hoje.
- A liquidação grava `operation_key` com prefixo `pagar:` ou `receber:` (o estorno já usa `estorno:`); a migração de dados prefixa as linhas antigas pelo `kind`, sem tocar as que já têm prefixo. A mesma chave em pagar e receber deixa de dar 500.
- Repetição comparada por inteiro: pagar sem `valores` ou com outra origem que a gravada é 409 `CONFLICT`; receber compara o valor por título; pagar compara as origens mesmo quando não houve movimento (desconto que quita).

- [ ] Testes (RED): `pedido_parcial_com_desconto_aprovado_paga_os_valores_guardados` (Review Focus 5); `aprovacao_recusa_se_o_aberto_mudou`; `pedido_antigo_sem_pay_input_aprova_como_antes`; `nao_existe_mais_PARCIAL_PEDE_CONTA`; `mesma_chave_em_pagar_e_receber_nao_da_500`; `replay_pagar_sem_valores_409`; `replay_pagar_outra_origem_409`; `replay_receber_outro_valor_por_titulo_409`; `replay_identico_devolve_o_gravado`.
- [ ] Implementar; SQL da migração de dados escrito à mão (`UPDATE "EmporioSettlement" ... WHERE operation_key NOT LIKE 'estorno:%' AND ...`), conferido no Docker com uma liquidação antiga de cada `kind`; GREEN.
- [ ] Vizinhas: `m140`, `m141`, `m142`, `m143`, `m107`, `m104`; `tsc`, `lint`, `check`.
- [ ] Commit.

### Task 11: Aviso de saldo negativo em compra e repasse (Q402, dívida 5.34)

**Files:** `src/lib/actions/emporio-compras.ts` (hoje `INSUFFICIENT_CASH` na linha ~573), `src/lib/actions/emporio-franqueados.ts` (~444), as rotas das duas, e as telas que pagam compra por conta e repassam a franqueado.
**Test:** acrescentar à `m147` a seção `q402_compra_e_repasse`.

Regras: saída de conta bancária usa `recusaDeSaldoNegativo(..., input.confirmar_saldo_negativo, campo)` com `details.saldo_atual` e `details.saldo_resultante`; gaveta continua `INSUFFICIENT_CASH`. A tela mostra o aviso e reenvia com a confirmação, no mesmo padrão da transferência e da conta avulsa paga.

- [ ] Testes (RED): `compra_por_conta_sem_saldo_pede_confirmacao`; `compra_por_conta_com_confirmacao_segue_e_saldo_fica_negativo`; `compra_pela_gaveta_sem_saldo_recusa`; `repasse_por_conta_sem_saldo_pede_confirmacao`; `repasse_pela_gaveta_sem_saldo_recusa`.
- [ ] Implementar servidor e as duas telas; GREEN.
- [ ] Vizinhas: suítes de compras e franqueado (`grep -l "emporio-compras\|emporio-franqueados" scripts/m*.test.ts`); `tsc`, `lint`, `check`.
- [ ] Commit.

### Task 12: Telas, roteiro e manual da 2b-2

**Files:** `src/app/(dashboard)/emporio/_components/financeiro-receber.tsx`, `fiado-por-cliente.tsx`, `financeiro-projecao.tsx`, a tela de A pagar, `src/app/(dashboard)/emporio/financeiro/page.tsx`, a tela de aprovações; roteiro `scripts/navegador/emporio-titulos-e-previsao.py`; manual em `src/app/(dashboard)/manual/_conteudo/` e figuras.

- [ ] A receber: botão "Nova conta a receber" (cliente ou outro, subcentro de receita, valor, emissão, documento, observação, "Dividir em N parcelas" que gera as linhas e deixa editar valor e vencimento, com o total conferido); linhas com "Parcela 2/3" e o devedor; receber o título de "outro" dali; cancelar com motivo.
- [ ] Financeiro: botão "Lançamento direto" (Entrada ou Saída, lugar, data, valor, descrição, subcentro, contraparte), com o aviso de saldo negativo; na lista de pagas e recebidas, o selo "Lançamento direto" e o botão "Estornar" com motivo.
- [ ] Previsão: "Prever" nas linhas de A receber, A pagar e na ficha do cliente (data e motivo; "Limpar previsão"); a previsão aparece ao lado do vencimento. Fluxo projetado: faixa "Atrasados sem previsão" com total a receber, a pagar e quantidade, fora do saldo, com a nota.
- [ ] Aprovações: o pedido mostra o valor por conta, desconto e encargos guardados.
- [ ] Roteiro provado nos dois sentidos (reprova com uma correção desfeita, passa com ela); manual e figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all` (sem agente editando em paralelo).
- [ ] Commit.

### Fechamento

- [ ] Juiz (`prova-juiz`, Sonnet) sobre o range da 2b-2; achados corrigidos ou triados como dívida 5.36.
- [ ] Ensaio das duas migrações em produção numa transação com ROLLBACK (contagem e soma das baixas do Empório e das liquidações antes e depois; liquidações com prefixo depois).
- [ ] Migração no Neon, merge e push só com autorização do usuário na conversa.
