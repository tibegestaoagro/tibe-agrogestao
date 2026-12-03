# Empório, Documento Mestre, Entrega 6a: fechamento financeiro e a guarda do período. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** fechar o financeiro de um mês por empresa (RF-FIN-044 e 045, Q404, C6): mês fechado recusa toda escrita de dinheiro com data efetiva nele. Reabrir exige motivo. As quatro permissões são por usuário (A15, Q429). Uma guarda única entra em toda escrita de dinheiro e de resultado, e uma trava nova do `npm run check` reprova action nova sem ela.

**Architecture:** um registro por fechamento (`EmporioPeriodClose`), com retrato do mês em JSON; a reabertura preenche os campos de reabertura daquela linha, e fechar de novo cria outra linha. A guarda (`guardaDoPeriodo`) recebe as datas de efeito de uma escrita, financeiras e econômicas, e recusa `PERIODO_FECHADO` quando alguma cai num mês fechado daquela empresa. Ela já entende os dois tipos: o econômico só ganha tela e ação de fechar na 6b. A escrita que só usa a data de hoje declara isso com `escritaComDataDeHoje()`, porque mês corrente nunca fecha (Q430).

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.7, §6.10 (C2, C6, C7), §11.4 (A15), Q404 e Q429 a Q431. Base: Entrega 4c-3 em produção (merge `f41b23dc`). Depois desta: 6b (fechamento econômico, retrato lido no Resultado, C7).

## Decisões de construção (do agente, 03/12/2026)

- **C104. Modelo `EmporioPeriodClose`.** Campos:
  - `company_id`;
  - `month String` (`AAAA-MM`);
  - `kind EmporioPeriodKind` (`financeiro`, `economico`);
  - `closed_at DateTime`, `closed_by_user_id String?`;
  - `reopened_at DateTime?`, `reopened_by_user_id String?`, `reopen_reason String?`;
  - `snapshot Json`, `created_at`.

  Relações: `Restrict` com a empresa e `SetNull` com o usuário. Índice `(tenant_id, company_id, month, kind)`. CHECK `EmporioPeriodClose_mes`: `month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`. Entra em `TENANT_SCOPED_MODELS`.

  O fechamento vigente é a linha de `(company_id, month, kind)` com `reopened_at` nulo. No máximo uma vigente: quem fecha confere numa transação serializável. Não vale índice parcial, porque o `schema.prisma` não o representa e o `migrate diff` o derrubaria.
- **C105. Permissões (A15, Q429).** O campo novo `User.emporio_close_denied String[] @default([])` guarda as permissões NEGADAS, entre `fechar_financeiro`, `reabrir_financeiro`, `fechar_economico` e `reabrir_economico`.
  - Quem tem: `podeFechamento(papel, negadas, qual)` vale para o Dono sempre, e para o Financeiro quando `qual` não está nas negadas. Para os outros papéis, nunca.
  - Assim, todo Financeiro, inclusive o que vier depois, nasce com as quatro, sem migração de dados.
  - Só o Dono muda o campo, na tela Equipe, e o campo só aparece para quem é Financeiro.
  - Histórico: `equipe.permissoes_fechamento`.
- **C106. Mês e empresa.** O mês de uma data é o do fuso de Brasília (use o helper de dia em Brasília que o projeto já tem). Fechar exige um mês anterior ao mês corrente (Q430; senão `MES_NAO_TERMINOU`, 422, field `month`). Meses fecham em qualquer ordem: um não depende do outro. A empresa da escrita sai:
  - da loja: `establishment.company_id`;
  - da conta bancária: `bank_account.company_id`;
  - do título: `establishment.company_id`, ou `emporio_company_id` quando não há loja.

  Os helpers `empresaDaLoja`, `empresaDaConta` e `empresaDoTitulo` ficam no módulo da guarda.
- **C107. A guarda.** `guardaDoPeriodo(tx, efeitos: { companyId: string; data: Date | string; tipo: "financeiro" | "economico"; field: string }[])` lê os fechamentos vigentes daquelas empresas e meses, na transação de quem chama.
  - Se algum efeito cai num mês fechado do mesmo tipo, recusa `PERIODO_FECHADO` (409) no `field` do efeito, com a frase: "O financeiro de novembro de 2026 da empresa AGROMAX está fechado. Use uma data de um mês aberto ou peça para reabrir o mês." No econômico, troque "O financeiro" por "O resultado".
  - Lista vazia passa.
  - **Regra de cada escrita:** a guarda recebe TODA data de efeito que a escrita cria ou muda, a antiga e a nova.
  - Efeito **financeiro**: a data de um movimento de dinheiro (`paid_at` da baixa, `occurred_at` do `CashMovement` e da transferência, o dia do saldo informado), o dia da linha carimbada e as duas datas de uma correção de data.
  - Efeito **econômico**: o `sold_at` da venda criada, editada ou cancelada, e o `due_date` da despesa criada, corrigida, adiada, cancelada ou reclassificada. É a mesma data que o Resultado usa hoje (`emporio-resultado.ts`: venda por `sold_at`, despesa por `due_date`).
  - O estorno grava na data do estorno; a baixa original, de mês fechado, não é tocada (§6.7). Liquidar título antigo no mês aberto passa: o efeito é a data da baixa, não o vencimento.
- **C108. Escrita com a data de hoje.** `escritaComDataDeHoje()` é uma função vazia, de documentação: a escrita que só grava com a data de hoje a chama no lugar da guarda (por exemplo: venda no balcão, sangria, abrir e encerrar turno, transferência, conferência de gaveta, cancelamento com data de hoje). Se um dia o mês corrente puder fechar, basta procurar as chamadas. Uma escrita que aceita data informada (`received_on`, `paid_on`, `occurred_on`, `day` e afins) chama a guarda, nunca a função vazia.
- **C109. Trava do `npm run check` (conferência nova, a 22).** Num arquivo `src/lib/actions/emporio-*.ts` que escreve dinheiro ou resultado, toda action de escrita precisa chamar `guardaDoPeriodo(`, `escritaComDataDeHoje(` ou `semEfeitoNoPeriodo(`.
  - **Arquivo que escreve dinheiro ou resultado:** contém `.create`, `.createMany`, `.update`, `.updateMany`, `.upsert` ou `.delete` em `financialEntry`, `financialPayment`, `cashMovement`, `cashTransfer`, `emporioSettlement`, `emporioOffset`, `emporioCheck`, `emporioSale`, `emporioSaleReturn`, `emporioPurchase`, `emporioBankStatementLine` ou `emporioBankBalanceCheck`.
  - **Action de escrita:** o mesmo critério da conferência 19, inclusive a chamada transitiva dentro do arquivo e `PREFIXOS_DE_LEITURA`.
  - **`semEfeitoNoPeriodo(motivo: string)`:** função vazia para a escrita desses arquivos que não toca dinheiro nem resultado (por exemplo, um cadastro). O motivo não pode ser vazio.
  - A trava nasce provada nos dois sentidos: tire a guarda de uma action e veja reprovar.
- **C110. Retrato financeiro (§6.7).** Fechar grava `snapshot` com:
  - **resumo:** por conta bancária e por gaveta da empresa, o saldo no início do mês, as entradas, as saídas e o saldo no fim, reaproveitando a leitura do extrato e das disponibilidades da 4a;
  - **pendências:** movimentos do mês não conciliados (contagem e soma), diferença do último saldo informado no mês, cheques recebidos não compensados e cartão a creditar com previsão no mês (C6).

  As pendências não impedem fechar: a tela mostra e a pessoa confirma.
- **C111. Ações e Histórico.** Ações:
  - `fecharMesFinanceiroAction(db, ator, { company_id, month, operation_key? })`;
  - `reabrirMesFinanceiroAction(db, ator, { close_id, reason, operation_key? })`, que exige motivo (até 300 caracteres) e recusa `JA_REABERTO` (409);
  - `listarFechamentosAction(db, ator, { company_id?, year? })`;
  - `lerPreviaDoFechamentoAction(db, ator, { company_id, month })`, que calcula o retrato sem gravar.

  Fechar um mês com financeiro vigente recusa `JA_FECHADO` (409). Histórico `fechamento.fechar` e `fechamento.reabrir`, com a empresa, o mês e o tipo. Ler é de Dono e Financeiro.
- **C112. Rotas:**
  - `GET /api/v1/emporio/finance/period-closes` (`company_id?`, `year?`);
  - `GET /api/v1/emporio/finance/period-closes/preview` (`company_id`, `month`);
  - `POST /api/v1/emporio/finance/period-closes` (fechar; `kind` aceita só `financeiro` nesta fatia, e `economico` recusa `VALIDATION_ERROR` até a 6b);
  - `POST /api/v1/emporio/finance/period-closes/[id]/reopen`;
  - `PATCH /api/v1/emporio/team/[id]/close-permissions` (ou a rota da Equipe que já existir, como extensão), com as negadas.

  Zod na rota, `chaveDeOperacao`, `endpoints.ts`.
- **C113. Tela.** Financeiro › Fechamentos (`/emporio/financeiro/fechamentos`), no grupo Dinheiro do menu, só para Dono e Financeiro (`PAGINAS_DO_EMPORIO`, `menu.ts`).
  - Por empresa, uma lista dos meses com o estado do financeiro (Aberto, Fechado em DD/MM por FULANO) e o do econômico (só leitura nesta fatia).
  - "Fechar o financeiro" abre a prévia (resumo e pendências) e confirma. "Reabrir" pede o motivo.
  - O histórico de cada mês lista as linhas.
  - Os botões somem para quem não tem a permissão.
  - Na Equipe, o Dono vê, para cada Financeiro, as quatro caixas de marcar.
  - Manual: uma parte "Fechamento do mês".

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado;
  - saldo nunca gravado (o retrato é relatório congelado, não saldo: §6.7);
  - migração no Docker e, com autorização, no Neon, antes do push;
  - nada de travessão;
  - nada de heredoc com escape;
  - regra de negócio em `src/lib/actions`.
- Conferência 19: toda action de escrita do Empório chama `registrarNoHistorico`. A conferência 22 desta entrega soma a guarda.
- **Sem fechamento, nada muda:** sem nenhuma linha de `EmporioPeriodClose`, toda escrita grava exatamente o que grava hoje, e as suítes existentes passam sem mudar uma asserção.
- A guarda roda DENTRO da transação da escrita, antes de gravar.
- Recusas com `field` em português. Telas no kit. Dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Baixa retroativa em mês fechado:** receber, pagar, encontro, lançamento direto, compra e franqueado com data de novembro, com novembro fechado, recusam `PERIODO_FECHADO` no field da data, sem nada gravado. A mesma baixa com a data de hoje passa, mesmo para título vencido em novembro (Task 3 a Task 5).
2. **Estorno de baixa de mês fechado:** passa e grava na data de hoje. A baixa original não muda (Task 4).
3. **Correção de data e carimbo:** corrigir um movimento de dezembro para novembro, ou de novembro para dezembro, recusa. Carimbar ou descarimbar linha de novembro recusa (Task 5).
4. **Empresas diferentes:** novembro fechado na empresa A não trava nenhuma escrita da empresa B (Task 2 e Task 3).
5. **Reabrir e fechar de novo:** reabrir com motivo libera a escrita; fechar de novo grava um retrato novo; o histórico mostra as duas linhas; clique duplo no fechar grava uma linha só (Task 2).

---

### Task 1: Schema e permissões

**Files:**
- `prisma/schema.prisma`;
- a migração `prisma/migrations/20261203160000_emporio_fechamento/migration.sql`;
- `src/lib/prisma.ts`;
- `src/lib/emporio/papel.ts` (`podeFechamento`, C105).

- [ ] Schema da C104 e o campo da C105. SQL pelo fluxo do `CLAUDE.md`, com o CHECK à mão e sem os dois `DROP INDEX` de sempre. `db:deploy` no Docker.
- [ ] `podeFechamento(papel: PapelEmporio, negadas: string[], qual: "fechar_financeiro" | "reabrir_financeiro" | "fechar_economico" | "reabrir_economico"): boolean`.
- [ ] Depois: `generate`, `tsc`, `test:isolation`, `test:drift` e `check`. Commit.

### Task 2: Guarda, fechar, reabrir, retrato e rotas (C106, C107, C108, C110 a C112)

**Files:**
- `src/lib/emporio/fechamento.ts` (novo): `mesDe`, `guardaDoPeriodo`, `escritaComDataDeHoje`, `semEfeitoNoPeriodo` e os helpers de empresa;
- `src/lib/actions/emporio-fechamentos.ts` (novo);
- `src/lib/emporio/historico.ts`;
- as rotas da C112, exceto a da Equipe;
- `endpoints.ts`.

**Test:** `scripts/m173-emporio-fechamento-guarda.test.ts` (`test:m173`).

**Interfaces (produz):**
- `mesDe(data: Date | string): string` (`AAAA-MM`, em Brasília)
- `guardaDoPeriodo(tx: TenantTx, efeitos: EfeitoNoPeriodo[]): Promise<ActionResult<null>>`, com `type EfeitoNoPeriodo = { companyId: string; data: Date | string; tipo: "financeiro" | "economico"; field: string }`
- `escritaComDataDeHoje(): void` e `semEfeitoNoPeriodo(motivo: string): void`
- `empresaDaLoja(tx, establishmentId): Promise<string>`, `empresaDaConta(tx, bankAccountId): Promise<string>`, `empresaDoTitulo(tx, entryId): Promise<string | null>`
- `fecharMesFinanceiroAction`, `reabrirMesFinanceiroAction`, `listarFechamentosAction`, `lerPreviaDoFechamentoAction` (C111)

- [ ] **Teste primeiro.** A `m173` cobre:
  - **mês:** `mesDe("2026-11-30T23:30:00-03:00") === "2026-11"` e `mesDe("2026-12-01T02:30:00Z") === "2026-11"` (Brasília);
  - **guarda:**
    - financeiro de novembro fechado na empresa A recusa um efeito financeiro de A em 15/11, com o `field` dado e a frase da C107;
    - passa o efeito econômico de A em 15/11, o financeiro de A em 01/12 e o financeiro de B em 15/11;
    - um econômico fechado (linha criada direto no banco) recusa o efeito econômico com "O resultado de novembro...";
    - uma linha reaberta não recusa;
  - **fechar:**
    - fechar o mês corrente recusa `MES_NAO_TERMINOU`;
    - fechar duas vezes recusa `JA_FECHADO`;
    - a mesma `operation_key` duas vezes grava uma linha;
    - quem não tem `fechar_financeiro` (Financeiro com a permissão negada, ou Gerente geral) recebe 403;
  - **retrato:** traz o resumo por conta com o saldo inicial e o final batendo com o extrato do mês, e as pendências com um movimento não conciliado e um cheque não compensado;
  - **reabrir:**
    - sem motivo recusa no field `reason`;
    - reabrir duas vezes recusa `JA_REABERTO`;
    - depois de reabrir, fechar de novo cria a segunda linha;
    - o Histórico tem `fechamento.fechar`, `fechamento.reabrir` e `fechamento.fechar`;
  - **rota:** `POST` com `kind: "economico"` recusa nesta fatia.
- [ ] Rode, veja falhar, implemente, veja passar. Inclua `test:m173`. Rode `tsc`, `lint` nos tocados, `check` e `test:docs-api`. Commit.

### Task 3: Guarda no receber, no caixa e nas vendas (C107, C108)

**Files:** `src/lib/actions/emporio-caixa.ts`, `emporio-turno.ts`, `emporio-vendas.ts`, `emporio-compras.ts`, `emporio-franqueados.ts`, `emporio-antecipacao.ts`, `emporio-acordos.ts`, `emporio-receber.ts`.

**Test:** `scripts/m174-emporio-fechamento-escritas-caixa.test.ts` (`test:m174`).

- [ ] Para cada action de escrita desses arquivos, aplique a regra da C107: guarda com toda data de efeito, ou `escritaComDataDeHoje()`, ou `semEfeitoNoPeriodo("motivo")`. Liste no relatório, action por action, o que cada uma recebeu e com qual data e field.
- [ ] A `m174` fecha o financeiro de novembro (o mês passado em relação ao relógio da suíte) e prova:
  - recusam `PERIODO_FECHADO` sem gravar: receber fiado com `received_on` em novembro, receber por linhas e liquidar em lote com data em novembro, pagar boleto com data em novembro, compra paga com data em novembro, pagamento de franqueado em novembro, antecipação com dia em novembro, saldo inicial do caixa em novembro;
  - os mesmos com a data de hoje passam;
  - empresa B com novembro aberto passa;
  - **sem fechamento nenhum**, as suítes antigas desses arquivos seguem verdes (rode no mínimo as do receber, caixa, vendas, compras e cheques que já existem).
- [ ] Rode, veja falhar, implemente, veja passar. Rode `tsc` e `check`. Commit.

### Task 4: Guarda no pagar, estornos, encontro, entre empresas e lançamento direto (C107)

**Files:** `src/lib/actions/emporio-despesas.ts`, `emporio-estornos.ts`, `emporio-encontro.ts`, `emporio-entre-empresas.ts`, `emporio-lancamento-direto.ts`, `emporio-lote.ts`, `emporio-previsao.ts`, `emporio-aprovacoes.ts`.

**Test:** `scripts/m175-emporio-fechamento-escritas-pagar.test.ts` (`test:m175`).

- [ ] A mesma regra da Task 3, action por action, listada no relatório. Os efeitos econômicos das despesas (`due_date` antigo e novo em criar avulsa, corrigir, adiar, cancelar e nas despesas fixas) já entram aqui, como `tipo: "economico"`.
- [ ] A `m175` prova:
  - recusam `PERIODO_FECHADO`: pagar contas com data em novembro, lançamento direto em novembro, encontro de contas com `occurred_on` em novembro, devolução entre empresas com data em novembro;
  - estornar uma baixa de novembro passa, e o estorno fica em dezembro;
  - pedido aprovado executa na data de hoje e passa;
  - com o ECONÔMICO de novembro fechado (linha direto no banco): adiar uma conta vencida em novembro, ou adiar uma conta de dezembro para novembro, recusa; adiar dentro de dezembro passa;
  - sem fechamento, as suítes antigas do pagar, estornos, encontro e entre empresas seguem verdes.
- [ ] Rode, veja falhar, implemente, veja passar. Rode `tsc` e `check`. Commit.

### Task 5: Guarda na conciliação, carimbos e centros, e a trava 22 (C107, C109)

**Files:**
- `src/lib/actions/emporio-conciliacao.ts`, `emporio-financeiro.ts`, `emporio-conferencia-cartao.ts`, `emporio-centros-de-custo.ts`, `emporio-cheques.ts` (se existir);
- todo outro `emporio-*.ts` que a trava apontar;
- `scripts/check-repo.ts` (conferência 22).

**Test:** `scripts/m176-emporio-fechamento-escritas-conciliacao.test.ts` (`test:m176`).

- [ ] A mesma regra, action por action. Reclassificar lançamento leva o efeito econômico (a data de competência do lançamento).
- [ ] A conferência 22 da C109. Prove nos dois sentidos: tire a guarda de uma action, veja reprovar, e desfaça.
- [ ] A `m176` prova:
  - recusam `PERIODO_FECHADO`: confirmar par de conciliação de uma linha de novembro, desfazer par de novembro, carimbar e descarimbar linha de novembro (um a um e em lote), corrigir a data de um movimento de dezembro para novembro e de novembro para dezembro, informar saldo com dia em novembro, ajuste de conferência de cartão com `effective_on` em novembro;
  - importar um OFX com linhas de novembro passa, porque importar não muda dinheiro; só carimbar muda;
  - reclassificar lançamento com o econômico de novembro fechado recusa.
- [ ] Rode, veja falhar, implemente, veja passar. Rode `tsc`, `check` e a suíte inteira do Empório que toca conciliação. Commit.

### Task 6: Telas, Equipe, manual e roteiro (C105, C113)

**Files:**
- `src/app/(dashboard)/emporio/financeiro/fechamentos/page.tsx` e os componentes;
- `src/lib/emporio/menu.ts` e `paginas.ts`;
- a tela Equipe e a rota de permissões da C112;
- o manual;
- `scripts/_cenario-emporio-fechamento.ts` e `scripts/navegador/emporio-fechamento.py`.

- [ ] Tela da C113 e as caixas da Equipe, com a action de gravar as negadas, que exige ser o Dono e grava o Histórico `equipe.permissoes_fechamento`. A action entra nesta tarefa, com uma seção na `m173` ou uma suíte própria.
- [ ] O roteiro prova:
  - o Dono fecha novembro pela prévia (resumo e pendências à vista);
  - um recebimento com data em novembro mostra a recusa embaixo do campo da data;
  - reabrir pede o motivo;
  - o Financeiro com "fechar o financeiro" desmarcado não vê o botão;
  - o Dono marca e desmarca na Equipe.

  O roteiro nasce provado nos dois sentidos.
- [ ] O manual ganha a parte "Fechamento do mês", com as figuras de computador e de celular. Atualize a `m136` se ela conta partes.
- [ ] Rode `check`, `tsc`, `lint` e o roteiro. Commit.
