# Empório, Documento Mestre, Entrega 4b: fluxo de caixa por dia e recorrentes. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** o fluxo de caixa calculado por dia, realizado e projetado, com agrupamentos e saldo mínimo e máximo (RF-FIN-029 a 032, 037), e os recorrentes com antecedência, mudança de valor com vigência e recorrente a receber (RF-FIN-033 a 036).

**Architecture:** o fluxo é uma série diária: até ontem, a soma dos `CashMovement` (realizado); de hoje em diante, as mesmas fontes da projeção atual (`lerFluxoProjetadoAction`), cada uma na data de previsão quando houver e no vencimento quando não. Os agrupamentos somam dias; nada é gravado. O recorrente continua sendo o `FixedExpenseTemplate`, gerado ao acessar o Empório (dívida 2.49) e sem duplicar pela unique de `FixedExpenseOccurrence`; ele ganha antecedência, um histórico de valor por vigência e o tipo "a receber", cujas ocorrências são contas a receber avulsas (2b-2, C15).

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.5 (fluxo de caixa, recorrentes) e §11.3 (A13). Roteiro: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md), Entrega 4 (fatia 4b, C28). Base: Entrega 4a em produção (merge `f2ad020b`).

## Decisões de construção (do agente, 02/12/2026)

- **C37. Fluxo por dia:** `lerFluxoDeCaixaAction(db, ator, { de, ate, agrupar, company_id? })`, com `agrupar` em `dia | semana | mes | trimestre | semestre | ano` e período livre de até 400 dias. O escopo são os lugares das disponibilidades (contas, gerências, gavetas) visíveis ao ator, recortados por empresa (`recorteDaEmpresa`). Saldo inicial: a soma dos movimentos antes de `de`. Dias antes de hoje: realizado (movimentos, sem as transferências entre lugares do escopo, que não mudam o saldo do conjunto). Hoje em diante: projetado, com as fontes da projeção atual. Cada dia traz entradas, saídas e saldo final; cada grupo traz a soma, o saldo inicial e final e o menor e o maior saldo de fim de dia com as datas. "Datas críticas" são os dias com saldo final negativo. Safra fica para a Entrega 7 (precisa da configuração de safra).
- **C38. Faixa de vencidos e "sem vencimento":** como hoje (C19): fora dos dias e do saldo, em blocos próprios.
- **C39. A tela de projeção vira "Fluxo de caixa"** com o novo agrupamento e período; a rota e a action antigas (`finance/projection`, `lerFluxoProjetadoAction`) continuam funcionando para quem as usa (Hoje, CSV, A4), extraindo as fontes num helper comum em vez de duplicar.
- **C40. Antecedência:** `FixedExpenseTemplate.advance_months Int @default(0)` (0 a 12). A geração ao acessar cria as ocorrências do mês atual e dos próximos `advance_months` meses. Com 0, igual a hoje. Os modelos de rateio manual (12 meses de uma vez) não mudam.
- **C41. Mudança de valor com vigência:** model `FixedExpenseAmountChange` (modelo, valor, `effective_from` = primeiro dia do mês, motivo, quem). A geração usa o valor vigente no mês. Registrar a mudança devolve a lista das ocorrências **abertas** a partir daquele mês (sem baixa nenhuma) com valor antigo e novo; o usuário confirma uma a uma (reaproveita `recalcularMesDaDespesaFixaAction` ou o núcleo dela). Ocorrência com baixa (parcial ou total) nunca muda e aparece como "não alterada: já tem pagamento".
- **C42. Recorrente a receber:** `FixedExpenseTemplate.kind` (`pagar` padrão, `receber`), mais o devedor (`customer_id` do Empório ou `other_name`, um dos dois, como a conta a receber avulsa da 2b-2). As ocorrências de `receber` são contas a receber avulsas (`CATEGORIA_RECEBER_AVULSA`, `entry_type` income, subcentro de receita), uma por loja e mês pelo rateio. Não gera venda. Sem cadastro obrigatório (A13).

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado; migração no Docker e no Neon antes do push (com autorização); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- Model novo com `tenant_id` em `TENANT_SCOPED_MODELS`; `npm run test:isolation` verde.
- A geração de recorrentes não duplica (unique de `FixedExpenseOccurrence`) e roda ao acessar, como hoje.
- Nunca mudar valor de ocorrência com baixa; nunca apagar baixa do Empório.
- Idempotência por `operation_key` nas escritas que criam dinheiro; Histórico em toda escrita, dentro da transação; recusas com `field` em português; telas no kit; dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte (os logs encheram o disco C: em 01/12).
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **O fluxo fecha com as disponibilidades:** o saldo final de ontem no fluxo é igual ao saldo de hoje antes dos movimentos de hoje, somando os lugares do escopo; transferência entre lugares do escopo não aparece.
2. **Agrupamento:** a soma dos dias é a do grupo; dia sem movimento carrega o saldo; o menor e o maior saldo e as datas batem com a série diária; virada de mês, trimestre e ano no fuso de Brasília.
3. **Antecedência não duplica:** acessar duas vezes, ou ao mesmo tempo, cria cada ocorrência uma vez só; voltar a antecedência para 0 não apaga nada.
4. **Mudança de valor:** ocorrência com baixa não muda; a confirmação muda só a escolhida; o mês seguinte nasce com o valor novo.
5. **Recorrente a receber:** aparece no A receber e no fluxo projetado, nunca como venda; o devedor "outro" funciona como na conta avulsa.

---

### Task 1: Schema

**Files:** `prisma/schema.prisma`; migração `prisma/migrations/20261202180000_emporio_fluxo_e_recorrentes/migration.sql`; `src/lib/prisma.ts`.

- `FixedExpenseTemplate`: `advance_months Int @default(0)`, `kind FixedExpenseKind @default(pagar)` (enum novo `pagar`, `receber`), `customer_id String?` (relação com `EmporioCustomer`, `Restrict`), `other_name String?`.
- Model novo `FixedExpenseAmountChange`: `id`, `tenant_id`, `template_id` (relação, `Cascade`), `amount Decimal(14,2)`, `effective_from Date`, `reason String`, `created_by_user_id String?`, `created_at`; `@@unique([template_id, effective_from])`; `@@index([tenant_id])`.
- CHECKs no SQL: `advance_months BETWEEN 0 AND 12`; `kind = 'pagar' OR customer_id IS NOT NULL OR other_name IS NOT NULL`; `amount > 0` na mudança.

- [ ] Schema só nessas linhas; SQL pelo fluxo do `CLAUDE.md` mais os CHECKs à mão; `db:deploy` no Docker; `generate`, `tsc`, `test:isolation`, `test:drift`, `check`. Commit.

### Task 2: Fluxo de caixa por dia (C37 a C39)

**Files:** `src/lib/actions/emporio-projecao.ts` (fontes extraídas num helper comum; nova `lerFluxoDeCaixaAction`; `lerFluxoProjetadoAction` passa a usar o helper sem mudar a resposta), `src/lib/emporio/projecao.ts` (agrupamentos e calendário no fuso de Brasília), `src/lib/emporio/csv-financeiro.ts` (`csvDoFluxoDeCaixa`), rota nova `finance/cash-flow` (GET, `format=csv`), `endpoints.ts`.
**Test:** `scripts/m155-emporio-fluxo-de-caixa.test.ts` (`test:m155`).

- [ ] Testes (RED): `realizado_de_ontem_fecha_com_os_saldos` (Review Focus 1); `transferencia_entre_lugares_do_escopo_nao_aparece`; `projetado_usa_previsao_e_depois_vencimento`; `cheque_cartao_e_recorrente_entram_no_dia_certo`; `vencidos_e_sem_vencimento_fora_dos_dias`; `agrupar_por_semana_mes_trimestre_semestre_ano_soma_os_dias` (Review Focus 2); `minimo_maximo_e_datas_criticas`; `dia_sem_movimento_carrega_o_saldo`; `periodo_acima_de_400_dias_recusa_field_ate`; `filtro_de_empresa`; `projecao_antiga_responde_igual`; `csv_do_fluxo`.
- [ ] Implementar; GREEN; vizinhas da projeção (`grep -l "finance/projection\|lerFluxoProjetado" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 3: Antecedência e mudança de valor (C40, C41)

**Files:** `src/lib/actions/emporio-despesas.ts` (`garantirOcorrenciasDoMes` gera até `advance_months` adiante e usa o valor vigente; criar e editar modelo aceitam `advance_months`; nova `mudarValorDaDespesaFixaAction(db, ator, id, { amount, effective_from, reason })` que devolve as ocorrências afetadas; confirmação por ocorrência), rotas `finance/fixed-expenses` (Zod) e nova `finance/fixed-expenses/[id]/amount-changes` (POST, GET), `endpoints.ts`.
**Test:** `scripts/m156-emporio-recorrentes-antecedencia-e-valor.test.ts` (`test:m156`).

- [ ] Testes (RED): `antecedencia_2_gera_tres_meses`; `acessar_duas_vezes_nao_duplica` (Review Focus 3); `acessos_concorrentes_nao_duplicam`; `voltar_antecedencia_para_zero_nao_apaga`; `mudanca_lista_as_abertas_a_partir_do_mes`; `ocorrencia_com_baixa_nao_muda` (Review Focus 4); `confirmar_muda_so_a_escolhida`; `mes_seguinte_nasce_com_o_valor_novo`; `duas_mudancas_no_mesmo_mes_recusa`; `historico_da_mudanca_e_da_confirmacao`.
- [ ] Implementar; GREEN; vizinhas das despesas fixas (`grep -l "fixed-expenses\|garantirOcorrencias" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 4: Recorrente a receber (C42)

**Files:** `src/lib/actions/emporio-despesas.ts` (modelo com `kind: "receber"` e devedor; a geração cria a conta a receber avulsa pelo núcleo de `emporio-receber.ts`, extraído sem copiar), `src/lib/actions/emporio-receber.ts`, `src/lib/actions/emporio-projecao.ts` (o recorrente a receber ainda não gerado entra como estimativa, como as fixas a pagar), rotas e `endpoints.ts`.
**Test:** `scripts/m157-emporio-recorrente-a-receber.test.ts` (`test:m157`).

- [ ] Testes (RED): `recorrente_a_receber_gera_conta_a_receber_avulsa`; `aparece_no_a_receber_e_no_fluxo` (Review Focus 5); `nao_gera_venda`; `devedor_outro_funciona`; `sem_devedor_recusa`; `subcentro_de_receita_obrigatorio`; `receber_com_antecedencia_e_mudanca_de_valor`; `historico`.
- [ ] Implementar; GREEN; vizinhas (`m144`, `m146`, as das despesas fixas); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 5: Telas, roteiro e manual

- [ ] Fluxo de caixa (a aba da projeção): período livre, agrupamento, tabela por grupo com entradas, saídas, saldo inicial e final, menor e maior saldo com datas, dias críticos destacados, faixa de vencidos e sem vencimento, seletor Empresa, CSV e Imprimir (A4).
- [ ] Despesas fixas: antecedência no modelo; "Mudar valor" com vigência e motivo, a lista das abertas afetadas e "Aplicar" uma a uma (com as pagas marcadas como não alteradas); tipo "A receber" com devedor (cliente ou outro) e subcentro de receita.
- [ ] Roteiro `scripts/navegador/emporio-fluxo-e-recorrentes.py` provado nos dois sentidos (Review Focus 1, 2, 4 e 5 pela tela); manual e figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all` (sem agente editando em paralelo). Commit.

### Fechamento

- [ ] Juiz (`prova-juiz`, Sonnet) sobre o range; achados corrigidos numa onda só, ou triados como dívida 5.39.
- [ ] Ensaio da migração em produção numa transação com ROLLBACK (modelos fixos, ocorrências, lançamentos do Empório antes e depois).
- [ ] Migração no Neon, merge e push só com autorização do usuário na conversa.
