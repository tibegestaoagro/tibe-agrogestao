# Empório, Documento Mestre, Entrega 1: Empresa e centros de custo. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. No Tibé, o despacho em paralelo segue a skill `orquestrar-ondas`: subagente não commita, a sessão principal commita uma tarefa por vez.

**Goal:** dar ao Empório a entidade Empresa (CNPJ) e uma árvore de centros de custo própria, com classificação econômica por vigência, e fazer todo lançamento novo do Empório nascer com subcentro.

**Architecture:** três models novos (`EmporioCompany`, `EmporioCostCenter`, `EmporioCostCenterClassification`) e colunas novas, anuláveis, em `Establishment`, `BankAccount`, `FinancialEntry`, `FixedExpenseTemplate` e `VariableExpenseRule`. A migração preenche uma empresa por conta, os nós de sistema e o subcentro dos lançamentos antigos. Uma função de estrutura (`garantirEstruturaDoEmporio`) cobre as contas novas. A regra mora em duas actions novas (`emporio-empresas.ts`, `emporio-centros-de-custo.ts`); as rotas são finas; a tela da árvore usa o kit, sem dependência nova.

**Tech Stack:** Next.js 16, React 19, Prisma 7, PostgreSQL 17, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md), §6.1, §6.2, §6.10 (C2, C3, C4). Roteiro geral: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md).

## Global Constraints

- Invariantes do `CLAUDE.md`, sem exceção. Em especial: models novos em `TENANT_SCOPED_MODELS` (`src/lib/prisma.ts:27`); migração no Docker e no Neon antes do push; nada de travessão; nada de conteúdo com escape por heredoc.
- A fazenda e o agente do WhatsApp não mudam (Q399, Q400). `FinancialCategory` não é tocada. `FinancialEntry.category` (texto) continua sendo gravado como hoje, para os leitores atuais (resultado agrupa por essas strings).
- Código do centro: inteiro sequencial por conta, gerado pelo sistema, imutável (spec §6.2). Usa `proximoNumero(tx, chave)` de `src/lib/emporio/numeracao.ts` com a chave nova `"centro_de_custo"`.
- Uma empresa na conta = nenhuma diferença no uso de hoje (C3). O campo "Empresa" só aparece em loja e conta bancária quando a conta tem mais de uma empresa ativa.
- Permissão: escrever em empresas e centros é `"dinheiro"` (Dono, Gerente geral, Financeiro, `src/lib/emporio/papel.ts:116`); ler a árvore é `"fora_do_caixa"`. Empresa: criar, editar e arquivar é `"conta"`.
- Recusas com o 4º parâmetro `field` quando pertencem a um campo, em português.
- Telas: cabeçalho padrão do Empório (conferência 20), painel de escrita no kit (`FormSheet`, `Field`, `useErrosDeFormulario`), recusa campo a campo (conferências 10, 11, 15), Histórico em toda escrita (conferência 19).
- A Entrega 1b (`company_id` obrigatório) é um deploy separado, depois desta em produção.

## Review Focus

1. **Lançamento antigo sem subcentro depois da migração.** Toda `FinancialEntry` com `related_module = emporio` termina com `emporio_cost_center_id` preenchido. Teste na Tarefa 1 (consulta pós-migração) e na Tarefa 5 (lançamento novo de cada origem).
2. **Duas abas salvando a ordem dos mesmos irmãos.** A segunda gravação, com lista de irmãos desatualizada, é recusada (`ORDER_STALE`) e a tela recarrega; nada é duplicado nem perdido. Teste na Tarefa 4.
3. **Mover um nó para dentro de um descendente dele.** Recusa `CYCLE`, árvore intacta. Teste na Tarefa 4.
4. **Criar filho sob um subcentro que já tem lançamentos.** Recusa `HAS_ENTRIES`, citando quantos lançamentos e pedindo para movê-los antes. Teste na Tarefa 4.
5. **Conta nova do Empório (tenant criado depois da migração).** Ao primeiro uso, a estrutura (empresa, nós de sistema) nasce sozinha e uma vez só, mesmo com duas requisições simultâneas. Teste na Tarefa 2.

---

### Task 1: Schema e migração com preenchimento

**Files:**
- Modify: `prisma/schema.prisma` (models novos perto de `BankAccount`, ~linha 1226; colunas em `Establishment` ~795, `BankAccount` ~1226, `FinancialEntry` ~3018, `FixedExpenseTemplate`, `VariableExpenseRule`)
- Modify: `src/lib/prisma.ts:27` (`TENANT_SCOPED_MODELS`)
- Create: `prisma/migrations/<timestamp>_emporio_empresa_e_centros/migration.sql`

**Interfaces:**
- Produces:
  - `enum EmporioCostCenterType { despesa receita }`
  - `enum EmporioCostBehavior { fixo variavel }`
  - `enum EmporioCostNature { operacional financeira }`
  - `enum EmporioCostCenterSystemKey { mercadorias frete taxas_cartao antecipacao diferenca_caixa_falta devolucoes tarifas_bancarias a_classificar vendas acordo diferenca_caixa_sobra receitas_a_classificar }` (se `CATEGORIA_FRETE` for gravada como receita em algum ponto, acrescente `frete_cobrado`; confira com `grep -rn "CATEGORIA_FRETE" src/lib`).
  - `model EmporioCompany { id, tenant_id, name, document String? (CNPJ sem máscara), archived_at DateTime?, created_at, updated_at; @@unique([tenant_id, document]) }`
  - `model EmporioCostCenter { id, tenant_id, code Int, name, description String?, parent_id String?, sort_order Int, type EmporioCostCenterType, system_key EmporioCostCenterSystemKey?, active Boolean @default(true), created_at, updated_at; @@unique([tenant_id, code]); @@unique([tenant_id, system_key]); @@index([tenant_id, parent_id, sort_order]) }` com `onDelete: Restrict` no pai.
  - `model EmporioCostCenterClassification { id, tenant_id, cost_center_id, valid_from DateTime @db.Date, behavior EmporioCostBehavior?, nature EmporioCostNature?, recurring Boolean?, cash Boolean?, created_by_user_id, created_at; @@unique([cost_center_id, valid_from]) }`
  - `Establishment.company_id String?`, `BankAccount.company_id String?`
  - `FinancialEntry.emporio_cost_center_id String?` mais a exceção individual: `emporio_override_behavior EmporioCostBehavior?`, `emporio_override_nature EmporioCostNature?`, `emporio_override_recurring Boolean?`, `emporio_override_cash Boolean?`, `emporio_override_reason String?`, `emporio_override_by_user_id String?`, `emporio_override_at DateTime?`
  - `FixedExpenseTemplate.cost_center_id String?`, `VariableExpenseRule.cost_center_id String?`

- [ ] **Step 1: Escrever o schema** com os itens acima. Comentário `///` em cada model citando a spec e a Q (Q398, Q399).
- [ ] **Step 2: Acrescentar `EmporioCompany`, `EmporioCostCenter` e `EmporioCostCenterClassification` em `TENANT_SCOPED_MODELS`.**
- [ ] **Step 3: Rodar `npm run test:isolation`.** Esperado: verde (o guardrail reprova se faltar um dos três).
- [ ] **Step 4: Gerar o SQL** com o fluxo do `CLAUDE.md` (`migrate diff` com a URL do Docker inline), salvar em `migration.sql` e **remover** os `DROP INDEX` de `WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`.
- [ ] **Step 5: Acrescentar o preenchimento ao fim do SQL**, para todo tenant que tem ao menos um `Establishment`:
  1. uma `EmporioCompany` com `name = Tenant.name` e `document = Tenant.document` só se tiver 14 caracteres (CNPJ); id por `gen_random_uuid()::text`;
  2. `Establishment.company_id` e `BankAccount.company_id` apontando para ela (C3, mesmo quando o CNPJ da conta bancária difere);
  3. as duas raízes ("Despesas", tipo despesa, e "Receitas", tipo receita) e, embaixo delas, um nó por chave de sistema, tipo conforme a chave, `code` sequencial por tenant a partir de 1 (`row_number()`), `sort_order` na ordem do enum;
  4. o contador `EmporioCounter` da chave `centro_de_custo` com o maior código;
  5. `FinancialEntry.emporio_cost_center_id` de toda linha `related_module = 'emporio'`, pelo mapa (categoria, tipo do lançamento) abaixo; o que não casar vai para `a_classificar` (despesa) ou `receitas_a_classificar` (receita);
  6. `FixedExpenseTemplate.cost_center_id` e `VariableExpenseRule.cost_center_id` para `a_classificar`.

  | `category` gravada hoje | `entry_type` | chave |
  |---|---|---|
  | `Mercadorias para revenda` | expense | `mercadorias` |
  | `Frete de entrega` | o gravado hoje | `frete` (ou `frete_cobrado` se receita) |
  | `Taxas de cartão` | expense | `taxas_cartao` |
  | `Antecipação de recebíveis` | expense | `antecipacao` |
  | `Diferença de caixa` | expense / income | `diferenca_caixa_falta` / `diferenca_caixa_sobra` |
  | `Devoluções de vendas do Empório` | o gravado hoje | `devolucoes` |
  | `Vendas do Empório` | income | `vendas` |
  | `Acordo de fiado` | income | `acordo` |

- [ ] **Step 6: Aplicar no Docker** (`DATABASE_URL` do Docker inline, `npm run db:deploy`) e conferir por SQL: zero `FinancialEntry` do Empório sem subcentro; uma empresa por tenant com loja; zero loja e conta sem `company_id`. Esperado: as três contagens em 0 onde devem ser 0.
- [ ] **Step 7: `npx prisma generate` e `npx tsc --noEmit`.** Esperado: limpo.
- [ ] **Step 8: Commit** `Empório: empresa e centros de custo no schema, com preenchimento`.

### Task 2: Estrutura do Empório para contas novas

**Files:**
- Create: `src/lib/emporio/estrutura.ts`
- Modify: `src/lib/emporio/numeracao.ts` (chave `"centro_de_custo"` em `ChaveDoContador`)
- Test: `scripts/m137-emporio-empresas.test.ts` (seção 1), entrada `test:m137` no `package.json`

**Interfaces:**
- Produces:
  - `type ChaveDeSistema = EmporioCostCenterSystemKey`
  - `garantirEstruturaDoEmporio(tx: Tx): Promise<{ companyId: string; centros: Record<ChaveDeSistema, string> }>`: idempotente; cria o que falta com os mesmos nomes e ordem da migração.
  - `idDoCentroDeSistema(tx: Tx, chave: ChaveDeSistema): Promise<string>`: chama a anterior se faltar.
  - `chaveDeSistemaPara(categoria: string | null, tipo: EntryType): ChaveDeSistema`: o mapa da Tarefa 1, puro.
  - `empresaUnica(tx: Tx): Promise<string | null>`: id da empresa quando há uma só ativa; `null` com mais de uma.

- [ ] **Step 1: Escrever a seção 1 da `m137`** (tenant novo, sem nada do Empório além de uma loja):
  - `check("estrutura nasce no primeiro uso", empresas === 1 && centrosDeSistema === 14)` (14 = 2 raízes + 12 chaves; ajuste se a Tarefa 1 acrescentou `frete_cobrado`);
  - `check("duas chamadas simultâneas não duplicam", ...)` com `Promise.all` de duas transações;
  - `check("chaveDeSistemaPara", chaveDeSistemaPara("Taxas de cartão","expense")==="taxas_cartao" && chaveDeSistemaPara("Diferença de caixa","income")==="diferenca_caixa_sobra" && chaveDeSistemaPara("Conta avulsa","expense")==="a_classificar" && chaveDeSistemaPara(null,"income")==="receitas_a_classificar")`.
- [ ] **Step 2: Rodar e ver falhar** (`npm run test:m137` com as URLs do Docker inline). Esperado: falha por import inexistente.
- [ ] **Step 3: Implementar `estrutura.ts`.** A concorrência é resolvida pelas `@@unique` da Tarefa 1: em conflito, reler em vez de criar (fora da transação que abortou, como `numeracao.ts` faz).
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Commit** `Empório: estrutura de empresa e centros para contas novas`.

### Task 3: Empresas: action, rotas, campo na loja e na conta, regra da mesma empresa

**Files:**
- Create: `src/lib/actions/emporio-empresas.ts`
- Create: `src/app/api/v1/emporio/companies/route.ts`, `.../companies/[id]/route.ts`, `.../companies/[id]/archive/route.ts`
- Modify: `src/lib/actions/emporio-catalogo.ts` (`criarEstabelecimentoAction` :342, `editarEstabelecimentoAction` :394), `src/lib/actions/emporio-caixa.ts` (`criarContaAction` :751, `editarContaAction` :832, `transferirCaixaAction` ~2705, `receberFiadoAction` ~384), `src/lib/actions/emporio-despesas.ts` (`pagarDespesasAction` ~2065)
- Modify: `src/app/(public)/docs/api/endpoints.ts`
- Modify: `src/app/(dashboard)/emporio/configuracoes/` (seção "Empresas"), formulários de loja e de conta bancária
- Test: `scripts/m137-emporio-empresas.test.ts` (seções 2 a 6)

**Interfaces:**
- Consumes: `garantirEstruturaDoEmporio`, `empresaUnica` (Tarefa 2).
- Produces:
  - `listarEmpresasAction(db, ator, { incluir_arquivadas?: boolean }): Promise<ActionResult<EmpresaView[]>>`, `EmpresaView = { id; name; document: string | null; archived_at: string | null; establishments_count: number; bank_accounts_count: number }`
  - `criarEmpresaAction(db, ator, { name; document?: string | null })`, `editarEmpresaAction(db, ator, id, { name?; document? })`, `arquivarEmpresaAction(db, ator, id)`
  - `exigirMesmaEmpresa(tx, establishmentId: string, bankAccountId: string): Promise<ActionFail | null>`: recusa `EMPRESAS_DIFERENTES` (409, field `bank_account_id`), texto "Esta conta é de outra empresa. Transferir entre empresas ainda não está disponível."
  - Rotas: `GET/POST /api/v1/emporio/companies`, `PATCH /api/v1/emporio/companies/[id]`, `POST /api/v1/emporio/companies/[id]/archive`.
  - Loja e conta bancária aceitam `company_id` opcional; sem ele, `empresaUnica`; com mais de uma empresa e sem ele, `COMPANY_REQUIRED` (422, field `company_id`), "Escolha a empresa.".

- [ ] **Step 1: Escrever as seções 2 a 6 da `m137`**, pelas ROTAS:
  - 2, cadastro: cria a segunda empresa; CNPJ com máscara é guardado sem máscara; CNPJ repetido na conta recusa `DUPLICATE_DOCUMENT` com field `document`; CNPJ inválido recusa com field `document`.
  - 3, loja e conta: com uma empresa, criar loja sem `company_id` grava a única; com duas, recusa `COMPANY_REQUIRED` field `company_id`; mover a loja para a empresa B grava.
  - 4, arquivar: empresa com loja ativa recusa `COMPANY_HAS_ESTABLISHMENTS`; sem loja, arquiva.
  - 5, mesma empresa: pagar despesa da loja da empresa A com conta da empresa B recusa `EMPRESAS_DIFERENTES`; transferência entre contas de empresas diferentes recusa; receber fiado por PIX em conta de outra empresa recusa; tudo na mesma empresa passa.
  - 6, permissão e isolamento: Gestor não cria empresa (403); Financeiro não cria (é `"conta"`); outro tenant não vê nem edita (404).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar a action**, com `registrarNoHistorico` em criar, editar e arquivar, e `exigir(db, ator, "conta")`.
- [ ] **Step 4: Ligar `company_id` em loja e conta, e `exigirMesmaEmpresa` nas três escritas de dinheiro.**
- [ ] **Step 5: Rotas finas** no padrão de `src/app/api/v1/emporio/bank-accounts/route.ts` (`guardEmporio`, `apiErroDeZod`, `respostaDaAction`), e os quatro endpoints em `endpoints.ts`.
- [ ] **Step 6: Rodar `test:m137`, `test:m114` (contas PIX) e `test:docs-api`.** Esperado: verdes.
- [ ] **Step 7: Tela.** Seção "Empresas" em Configurações (lista, Nova empresa, Editar, Arquivar). Campo "Empresa" (select) no formulário da loja e da conta bancária, só com mais de uma empresa ativa. Filtro "Empresa" ao lado do filtro de loja em `/emporio/financeiro` e na aba Resultado das Estatísticas, só com mais de uma empresa.
- [ ] **Step 8: Commit** `Empório: empresas, empresa da loja e da conta, mesma empresa no dinheiro`.

### Task 4: Centros de custo: action e rotas

**Files:**
- Create: `src/lib/actions/emporio-centros-de-custo.ts`
- Create: `src/app/api/v1/emporio/cost-centers/route.ts`, `.../cost-centers/[id]/route.ts`, `.../cost-centers/[id]/move/route.ts`, `.../cost-centers/[id]/active/route.ts`, `.../cost-centers/[id]/classification/route.ts`, `.../cost-centers/[id]/entries/route.ts`, `.../cost-centers/order/route.ts`
- Modify: `src/app/(public)/docs/api/endpoints.ts`
- Test: `scripts/m138-emporio-centros-de-custo.test.ts`, entrada `test:m138`

**Interfaces:**
- Consumes: `garantirEstruturaDoEmporio`, `proximoNumero(tx, "centro_de_custo")`.
- Produces:
  - `CentroView = { id; code: number; name; description: string | null; parent_id: string | null; sort_order: number; type: "despesa" | "receita"; system_key: string | null; active: boolean; children_count: number; entries_count: number; is_leaf: boolean; classification: ClassificacaoView | null }`, `ClassificacaoView = { valid_from: string; behavior: "fixo" | "variavel" | null; nature: "operacional" | "financeira" | null; recurring: boolean | null; cash: boolean | null }` (a vigente hoje)
  - `listarArvoreAction(db, ator, { incluir_inativos?: boolean }): Promise<ActionResult<CentroView[]>>` (lista plana em ordem de árvore)
  - `criarCentroAction(db, ator, { name; description?; parent_id: string })`: o novo vai ao fim dos irmãos e herda o `type`.
  - `editarCentroAction(db, ator, id, { name?; description? })`: `code` nunca muda.
  - `moverCentroAction(db, ator, id, { parent_id: string })`: leva os descendentes, vai ao fim dos irmãos.
  - `ordenarIrmaosAction(db, ator, { parent_id: string; ids: string[]; operation_key: string })`
  - `definirAtivoAction(db, ator, id, { active: boolean })`: inativar inativa os descendentes; reativar exige pai ativo.
  - `classificarCentroAction(db, ator, id, { valid_from: string; behavior?; nature?; recurring?; cash? })`: só folha de despesa.
  - `lancamentosDoCentroAction(db, ator, id, { cursor?: string }): Promise<ActionResult<{ items: LancamentoDoCentroView[]; next_cursor: string | null }>>`: inclui cancelados, data decrescente, 50 por página.
  - `exigirFolhaAtiva(tx, id: string, tipo: "despesa" | "receita"): Promise<ActionFail | null>`: usada pela Tarefa 5.
  - Recusas: `NOT_A_LEAF` (field `cost_center_id`), `HAS_ENTRIES` ("Este subcentro tem N lançamentos. Mova-os antes de criar um subcentro dentro dele."), `CYCLE`, `PARENT_INACTIVE`, `SYSTEM_NODE` (mover nó de sistema para fora da raiz do tipo dele, inativar ou mudar `type`), `TYPE_MISMATCH` (mover para raiz de outro tipo), `ORDER_STALE` (os `ids` não são exatamente os irmãos ativos atuais: "A ordem mudou em outra tela. Recarregue.").
  - As duas raízes ("Despesas" e "Receitas", `parent_id` nulo) contam como nó de sistema: não se movem, não se inativam e o usuário não cria raiz nova (`criarCentroAction` exige `parent_id`).

- [ ] **Step 1: Escrever a `m138`**, pelas ROTAS, com os valores da spec:
  - criar sob "Despesas" dá `code` = maior + 1, `sort_order` no fim, `type` despesa;
  - editar nome muda nome, `code` igual; PATCH com `code` no corpo é ignorado (ou recusado pelo Zod: escolha um e confira);
  - mover A para dentro de B leva os filhos de A; mover A para dentro de um neto de A recusa `CYCLE`; mover para pai inativo recusa `PARENT_INACTIVE`; mover para a raiz "Receitas" recusa `TYPE_MISMATCH`;
  - criar filho sob folha com lançamento recusa `HAS_ENTRIES` com o número certo na mensagem;
  - ordenar com a lista atual grava; repetir com a mesma `operation_key` não muda nada; ordenar com lista desatualizada (um irmão a menos) recusa `ORDER_STALE` e a ordem gravada não muda (Review Focus 2);
  - inativar pai inativa os filhos; reativar filho com pai inativo recusa `PARENT_INACTIVE`;
  - nó de sistema: inativar recusa `SYSTEM_NODE`; renomear passa;
  - classificar com vigência 01/12 e de novo com 01/01: a view mostra a vigente hoje; classificar nó com filhos recusa `NOT_A_LEAF`;
  - lançamentos do centro: 60 lançamentos (2 cancelados) devolvem 50 + cursor, depois 10, data decrescente, cancelados presentes;
  - permissão: Gestor lê e não escreve (403); Caixa não lê (403); outro tenant 404.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar a action**, em `runSerializableTenantTransaction` nas escritas, `registrarNoHistorico` em todas, `exigir(db, ator, "dinheiro")` para escrever e `"fora_do_caixa"` para ler. A detecção de ciclo sobe pelos pais do destino até a raiz.
- [ ] **Step 4: Rotas finas** e os endpoints em `endpoints.ts`.
- [ ] **Step 5: Rodar `test:m138`, `test:isolation` e `test:docs-api`.** Esperado: verdes.
- [ ] **Step 6: Commit** `Empório: árvore de centros de custo, action e rotas`.

### Task 5: Todo lançamento do Empório com subcentro, reclassificação e exceção

**Files:**
- Modify: `src/lib/actions/emporio-despesas.ts` (`criarContaAvulsaAction` ~2297; criação e edição de `FixedExpenseTemplate` ~678; ocorrências `garantirOcorrenciasDoMes` ~1469; despesa variável da venda), `src/lib/actions/emporio-compras.ts`, `emporio-antecipacao.ts`, `emporio-caixa.ts`, `emporio-turno.ts`, `emporio-vendas.ts`, `emporio-acordos.ts`, `src/lib/emporio/vendeu-pagou.ts` (toda criação de `FinancialEntry` do Empório)
- Modify: as regras de despesa variável (action e rota de `variable-expense-rules`) e de despesa fixa (`fixed-expenses`) para aceitar `cost_center_id`
- Create: rotas `src/app/api/v1/emporio/payables/[id]/cost-center/route.ts` e `.../payables/[id]/classification-override/route.ts`
- Modify: `scripts/check-repo.ts` (conferência 21)
- Test: `scripts/m139-emporio-lancamento-com-centro.test.ts`, entrada `test:m139`

**Interfaces:**
- Consumes: `idDoCentroDeSistema`, `chaveDeSistemaPara` (Tarefa 2), `exigirFolhaAtiva` (Tarefa 4).
- Produces:
  - `criarContaAvulsaAction` exige `cost_center_id` (folha ativa de despesa); sem ele, `422` field `cost_center_id`, "Escolha o centro de custo.". A `category` continua "Conta avulsa".
  - Despesa fixa e regra variável aceitam `cost_center_id` (folha ativa de despesa); sem ele, `a_classificar`. A ocorrência herda o do modelo.
  - Lançamentos automáticos: `emporio_cost_center_id = await idDoCentroDeSistema(tx, chaveDeSistemaPara(category, entry_type))`.
  - `reclassificarLancamentoAction(db, ator, entryId, { cost_center_id })`: folha ativa do mesmo tipo; `PATCH /api/v1/emporio/payables/[id]/cost-center`.
  - `sobrescreverClassificacaoAction(db, ator, entryId, { behavior?; nature?; recurring?; cash?; reason: string })`: `reason` obrigatório (field `reason`); `limpar: true` volta ao padrão; `PUT /api/v1/emporio/payables/[id]/classification-override`.
  - `listarContasAPagar` passa a devolver `cost_center: { id; code; name } | null` e aceita filtro `cost_center_id`.
  - Conferência 21 do `npm run check`: em `src/lib/actions/emporio-*.ts` e `src/lib/emporio/*.ts`, todo `financialEntry.create`/`createMany`/`upsert` cujo bloco tem `related_module: "emporio"` também tem `emporio_cost_center_id`. Linha de base que só encolhe, no padrão das conferências 8 a 12.

- [ ] **Step 1: Escrever a `m139`**:
  - conta avulsa sem `cost_center_id` recusa com field `cost_center_id`; com nó que tem filho recusa `NOT_A_LEAF`; com nó inativo recusa; com folha de receita recusa `TYPE_MISMATCH`; com folha certa grava e o Histórico registra;
  - venda com fiado, compra, taxa de cartão, antecipação, diferença de caixa (sobra e falta), acordo e frete geram lançamentos todos com subcentro, cada um na chave certa;
  - despesa fixa com subcentro gera ocorrências com o mesmo subcentro; sem subcentro, `a_classificar`;
  - reclassificar uma despesa de `a_classificar` para uma folha grava e registra no Histórico; para folha de receita recusa;
  - exceção sem `reason` recusa com field `reason`; com `reason` grava os quatro campos, quem e quando; `limpar` volta ao padrão e o Histórico guarda as duas;
  - lançamento da fazenda (`related_module` diferente de emporio) continua sem subcentro e sem mudança.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Escrever a conferência 21 e vê-la FALHAR** contra o código de hoje (deve listar as criações sem o campo). Grave a linha de base vazia como meta: a trava só passa quando todas forem corrigidas.
- [ ] **Step 4: Ligar o subcentro em cada criação** até a conferência 21 passar.
- [ ] **Step 5: Reclassificação, exceção e as duas rotas**, com endpoints em `endpoints.ts`.
- [ ] **Step 6: Rodar `test:m139`, `npm run check`, e as suítes do Empório que criam lançamento** (`npm run test:all -- --sem-redis` cobre todas). Esperado: verdes; nenhuma suíte antiga muda de número.
- [ ] **Step 7: Commit** `Empório: todo lançamento com centro de custo, reclassificação e exceção`.

### Task 6: Tela da árvore e escolha do subcentro nos formulários

**Files:**
- Create: `src/app/(dashboard)/emporio/centros-de-custo/page.tsx`, `.../centros-de-custo/[id]/page.tsx`, `.../centros-de-custo/_components/arvore.tsx`, `.../_components/centro-form.tsx`, `.../_components/classificacao-form.tsx`
- Create: `src/components/emporio/seletor-de-centro.tsx`
- Modify: `src/lib/emporio/menu.ts` (grupo "Dinheiro": `{ href: "/emporio/centros-de-custo", rotulo: "Centros de custo" }`), `src/lib/emporio/paginas.ts` (`PAGINAS_DO_EMPORIO`: a página abre para quem tem `"fora_do_caixa"`)
- Modify: formulários de conta avulsa, despesa fixa e regra variável (usar `SeletorDeCentro`); lista "A pagar" (coluna e filtro de centro; ação "Reclassificar")

**Interfaces:**
- Consumes: as rotas da Tarefa 4 e da Tarefa 5.
- Produces: `SeletorDeCentro({ tipo: "despesa" | "receita"; value: string | null; onChange(id: string): void; id: string; ariaProps })`: lista só folhas ativas do tipo, com pesquisa por código e nome, mostra o caminho ("Despesas > Pessoal > Salários").

- [ ] **Step 1: Página da árvore.** Primeiro nível recolhido; "Expandir tudo" e "Recolher tudo" (texto, sem ícone); pesquisa por código, nome e situação (ativos, inativos, todos) que mantém foco e filtro ao recarregar; contagem de filhos; breadcrumb do selecionado com ancestrais destacados; expansão guardada em `sessionStorage` (vale na sessão e no F5, não entre sessões). Se a árvore passar de uma tela: controles fixos no topo e "Voltar ao topo" no canto inferior direito, sem animação.
- [ ] **Step 2: Ordenar irmãos** por arrastar (HTML5 nativo, sem dependência nova) e por teclado (Alt + seta acima ou abaixo no item focado), com "Desfazer" e "Refazer" até salvar e "Salvar ordem". Durante a gravação, arrastar e teclado ficam travados. `ORDER_STALE` ou falha de rede: aviso "A ordem não foi salva" e recarga do estado oficial. Sair com ordem não salva descarta (RN-CC-125).
- [ ] **Step 3: Painéis** (`FormSheet`): Novo subcentro, Editar (código mostrado e não editável), Mover (seletor de pai que esconde o próprio nó e os descendentes), Inativar e Reativar, Classificação (vigência, comportamento, natureza, recorrente, com desembolso). Recusa de cada campo embaixo dele. Fechar um painel com edição não salva pede confirmação (INV-CC-05).
- [ ] **Step 4: Detalhe do subcentro** (`/emporio/centros-de-custo/[id]`): lançamentos, inclusive cancelados, paginados, data decrescente, cada um abrindo o lançamento na mesma aba com volta direta.
- [ ] **Step 5: `SeletorDeCentro` nos formulários** de conta avulsa, despesa fixa e regra variável; coluna, filtro e "Reclassificar" na lista A pagar; o painel de exceção individual no detalhe do lançamento.
- [ ] **Step 6: Abrir no navegador** (`npm run dev`, cookie do `_sessao-local`), com Dono, Financeiro, Gestor e Caixa, no computador e no celular. Esperado: Caixa não vê o menu; Gestor vê a árvore sem botões de escrita.
- [ ] **Step 7: Commit** `Empório: tela dos centros de custo e escolha do subcentro`.

### Task 7: Roteiro de navegador, manual e registro

**Files:**
- Create: `scripts/navegador/emporio-centros-de-custo.py`
- Modify: `src/app/(dashboard)/manual/_conteudo/` (parte nova "Centros de custo" e o passo da conta avulsa), figuras e `scripts/m136-manual-emporio.test.ts` (partes e figuras novas)
- Modify: `docs/agents/current-handoff.md`, `docs/agents/dividas.md` (o que a revisão deixar para depois)

- [ ] **Step 1: Roteiro** com cenário próprio: cria subcentro, ordena por teclado, salva, recarrega e confere a ordem; tenta mover para um descendente e confere a recusa; lança conta avulsa no subcentro novo e a vê no detalhe do subcentro; reclassifica uma despesa de "A classificar".
- [ ] **Step 2: Provar o roteiro nos dois sentidos:** desfaça de propósito a gravação da ordem e veja o roteiro reprovar; volte e veja passar.
- [ ] **Step 3: Manual e figuras** da parte nova; `test:m136` verde.
- [ ] **Step 4: `tsc`, `lint`, `npm run check`, `test:docs-api`, `test:all`.** Esperado: tudo verde.
- [ ] **Step 5: Juiz** (`prova-juiz`) sobre o range da entrega, contra a spec; tratar os achados.
- [ ] **Step 6: Migração no Neon** (URL Direct inline, com autorização do usuário na conversa), `migrate status` conferido, e só então pedir o merge.
- [ ] **Step 7: Commit** `Empório: roteiro e manual dos centros de custo`, handoff atualizado.

### Task 8 (Entrega 1b, deploy separado): empresa obrigatória

**Files:**
- Modify: `prisma/schema.prisma` (`Establishment.company_id` e `BankAccount.company_id` sem `?`)
- Create: `prisma/migrations/<timestamp>_emporio_empresa_obrigatoria/migration.sql`

- [ ] **Step 1: Confirmar em produção** (leitura, livre) que nenhuma loja ou conta tem `company_id` nulo.
- [ ] **Step 2: Schema, SQL (`SET NOT NULL`), Docker, suítes `m137` a `m139`.**
- [ ] **Step 3: Neon com autorização, `migrate status`, merge autorizado.**
- [ ] **Step 4: Commit** `Empório: empresa obrigatória na loja e na conta`.
