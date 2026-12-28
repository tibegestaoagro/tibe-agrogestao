# Empório, ajustes de 28/12, Entrega A: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** entregar os pedidos 1 a 6 da reunião de 28/12 com a Agromax: cartões do A pagar que seguem o filtro, Editar a conta avulsa, destino "Prestação de serviço" na nota, grupo "Compras" no menu, aviso de Compras e a função Fiscal.

**Architecture:** tudo é extensão do que existe. A permissão continua num lugar só (`src/lib/emporio/papel.ts`), e o Fiscal entra como lista fechada dentro de `pode()`. A regra nova de cada pedido vive em `src/lib/actions/*`; rota e tela vêm depois. Uma migração, só de enum.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, PostgreSQL 17, Zod 4. Suítes em `scripts/mNNN-*.test.ts` (tsx, banco local). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-28-emporio-ajustes-28-12-design.md` (Q592 a Q614). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write). Regra de negócio em `src/lib/actions/*`. Ordem action, rota, tela.
- **Merge, push na `main`, deploy e migração no Neon só com autorização do usuário na conversa.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez.
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente (nome de empresa, CNPJ, número de nota, chave, XML) em código, teste ou documento. O material da reunião fica fora do git.
- **A limpeza da conta não faz parte deste plano.** Não escreva script, não meça e não ensaie nada dela.
- Toda recusa do servidor em português, com o campo: `fail(code, msg, status, field)`.
- Toda action de escrita registra no Histórico (`registrarNoHistorico`) e passa pela guarda do período, ou declara `semEfeitoNoPeriodo("motivo")`.
- Rota ou campo novo entra em `src/app/(public)/docs/api/endpoints.ts` (`npm run test:docs-api`).
- Suítes novas: `m275` a `m279`, cada uma com `process.exit` no fim. **O `package.json` é da sessão principal:** nenhum subagente o edita (três tarefas da mesma onda brigariam por ele). O subagente roda a suíte com `npx tsx scripts/<arquivo>`, e a sessão principal acrescenta a entrada `test:mNNN` ao commitar a tarefa. Suíte é escrita **da spec**, sem ler a implementação, e é vista **falhando** com a regra desfeita antes de valer.
- Textos exatos entre aspas neste plano são para usar como estão.
- Modelos: implementação e revisão em Sonnet, exploração em Haiku, juiz de onda em Sonnet e juiz final em Opus sobre o range inteiro.
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, escrito para quem vai editar depois).

## Review Focus

Entradas que a spec implica e que mais provavelmente mordem. Cada uma tem o teste na tarefa dona.

1. **Fiscal chamando a rota direto, sem a tela.** Nota à vista, compra paga pela gaveta e conta avulsa "paga" têm de ser recusadas no servidor, sem nada gravado (T9, `m279`).
2. **Rota nova de leitura nascendo aberta ao Fiscal.** A tabela da matriz tem de conter exatamente as rotas `GET` que existem em disco (T2, `m275`).
3. **Conta de nota e de máquina passando por "avulsa".** As duas são `emporio_manual`; o Editar e o Arquivar do Fiscal não valem para elas (T5, `m277`).
4. **Cartão somando só a página.** Com busca por fornecedor, o cartão soma todas as contas do filtro, não só as que a lista mostra (T3, `m276`).
5. **Desfazer que estorna antes de recusar.** O Fiscal desfazendo nota com conta paga: recusa, e o pagamento continua vivo (T9, `m279`).

---

## Ondas

Tarefas com arquivo em comum nunca correm juntas. A ordem abaixo já respeita isso.

| onda | tarefas | por quê |
|---|---|---|
| 1 | T1 | a migração destrava os tipos |
| 2 | T2, T3, T7 em paralelo | arquivos disjuntos |
| 3 | T4, T5, T8 em paralelo | T4 e T5 dependem de T3; T8 depende de T2 |
| 4 | T6 | depende de T4, T5 e T8 (mesma tela) |
| 5 | T9 | mexe em guardas de quase todos os arquivos de action |
| 6 | T10 | telas do Fiscal |
| 7 | T11, depois T12 | provas e fecho |

### Task 1: migração dos dois valores de enum

**Agente:** `servidor-dados`
**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/20261228120000_emporio_fiscal_e_servico/migration.sql`
**Depende-de:** nenhuma

**Interfaces:**
- Produces: `EmporioRole` com `fiscal`; `EmporioConsumptionClass` com `servico`. Client do Prisma regenerado.

- [ ] **Step 1:** em `schema.prisma`, acrescentar `fiscal` ao fim de `enum EmporioRole` (com `///` de uma linha: "Q606: dá entrada em notas e compras e lança contas a pagar; não paga nem vê caixa.") e `servico` ao fim de `enum EmporioConsumptionClass` ("Q601: prestação de serviço; a NF-e escolhe, o CT-e e a NFS-e gravam sozinhos.").
- [ ] **Step 2:** escrever `migration.sql` à mão, no molde de `prisma/migrations/20261223120000_emporio_uso_e_consumo/migration.sql`: dois `ALTER TYPE ... ADD VALUE`, nada mais. Não rodar `migrate dev`.
- [ ] **Step 3:** aplicar no Docker local com a URL inline (`npm run db:deploy`) e rodar `npx prisma generate`.
- [ ] **Step 4:** `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` com a URL local inline. Esperado: só os dois `DROP INDEX` conhecidos (`WhatsAppProviderConfig_one_active`, `AnimalBatch_tenant_ear_tag_key`), que **não** se aplicam.
- [ ] **Step 5:** `npm run test:drift` e `npx tsc --noEmit`. O `tsc` vai apontar todo `Record<PapelEmporio>` e todo `switch` que não conhece `fiscal`: anotar a lista no relatório, sem consertar (é da T2).

### Task 2: o papel Fiscal no núcleo

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/papel.ts`, `src/lib/emporio/paginas.ts`, `src/lib/actions/emporio-equipe.ts`, `src/app/api/v1/emporio/team/route.ts`, `src/app/api/v1/emporio/team/[userId]/route.ts`, `src/app/(dashboard)/emporio/equipe/_components/funcao.ts`, `scripts/_emporio-papel.ts`, `scripts/_fiscal-matriz.ts` (novo), `scripts/m275-emporio-papel-fiscal.test.ts` (novo), mais os arquivos que o `tsc` apontou na T1 (se algum for de outra tarefa da mesma onda, a sessão principal põe as duas em sequência)
**Depende-de:** T1

**Interfaces:**
- Produces, em `papel.ts`:
  - `PapelEmporio` ganha `"fiscal"`. Em `carregarPapel`, `fiscal` devolve `{ papel: "fiscal", lojas: null, chaves: new Set(), soDaLoja: true }`.
  - `AcaoEmporio` ganha `"lancar_conta" | "entrada_fiscal" | "consulta_fiscal" | "ve_caixa_e_fiado"`.
  - `export const ACOES_DO_FISCAL: ReadonlySet<AcaoEmporio>` com exatamente `notas`, `fora_do_caixa`, `lancar_conta`, `entrada_fiscal`, `consulta_fiscal`.
  - Em `pode()`, logo depois de `if (!c.papel) return false;`: o Fiscal devolve `ACOES_DO_FISCAL.has(acao)`. Para os outros papéis: `ve_caixa_e_fiado` é verdadeiro; `entrada_fiscal` e `consulta_fiscal` são falsos; `lancar_conta` é verdadeiro para Dono, Gerente geral, Financeiro e Gestor no alcance da loja.
  - `export async function recusarFiscal(db, ator, oQue: string)`: irmã de `recusarCaixa`; devolve `fail("FORBIDDEN", "O acesso fiscal não inclui " + oQue + ".", 403)` para o Fiscal e `null` para os demais.
  - `export async function recusarPagamentoDoFiscal(db, ator, como: "a_prazo" | "pendente", field: string)`: para o Fiscal devolve 403 `FORBIDDEN` com o campo e a frase "Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar." (`a_prazo`) ou "Quem dá entrada não paga. Lance a conta como pendente." (`pendente`); `null` para os demais.
  - `FRASES` e `recusaDe` cobrem as quatro ações novas (frase de `lancar_conta`: "Seu acesso não permite lançar contas a pagar.").
- Produces, em `paginas.ts`: `/emporio/fiado` e `/emporio/caixa` passam a `exige: "ve_caixa_e_fiado"`; `/emporio/financeiro/pagar` passa a `exige: ["gestor_da_loja", "dinheiro", "lancar_conta"]`.
- Produces, em `scripts/_emporio-papel.ts`: `export function papelFiscal()` devolvendo `{ emporio_role: "fiscal" as const, emporio_only: true }`.
- Produces, em `scripts/_fiscal-matriz.ts`: `export const ROTAS_GET_DO_FISCAL: Record<string, "libera" | "recusa">`, uma entrada por rota `GET` de `src/app/api/v1/emporio` (a chave é o caminho da pasta, por exemplo `payables/[id]`). Classificação por pasta: **recusa** em `bank-accounts`, `boletos`, `card-acquirers`, `card-anticipations`, `card-fee-rates`, `cash`, `checks`, `customers`, `direct-entries`, `discount-authorizations`, `entries`, `finance`, `fixed-expenses`, `history`, `payments`, `receivables`, `reports`, `result`, `settings`, `settlements`, `team`, `variable-expense-rules`, e na rota de transferência de **dinheiro**; **libera** nas demais (`companies`, `cost-centers`, `establishments`, `first-steps`, `franchisees`, `inicio`, `loja-do-topo`, `payables`, `payment-methods`, `presentations`, `prices`, `production`, `products`, `purchases`, `quotes`, `received-invoices`, `sales`, `sellers`, `stock`, `suppliers`, `transfers` de estoque, `used-machines`). Exceção dentro de uma pasta liberada se justifica com comentário na linha.

- [ ] **Step 1: escrever `m275` (falha primeiro).** Asserções:
  - `pode()` do Fiscal é verdadeiro exatamente nas cinco ações de `ACOES_DO_FISCAL` e falso em **todas** as outras de `AcaoEmporio`, incluídas as oito `chave:*` (percorrer `EMPORIO_KEYS`).
  - Para Dono, Gerente geral, Financeiro, Gestor, Vendedor e Caixa: `entrada_fiscal` e `consulta_fiscal` falsos; `ve_caixa_e_fiado` verdadeiro; `lancar_conta` verdadeiro nos quatro primeiros e falso em Vendedor e Caixa.
  - Nenhuma ação que existia antes mudou de resposta para os seis papéis antigos (tabela congelada no teste, tirada da spec e do `papel.ts` de antes da mudança).
  - `veAPagina` do Fiscal: verdadeiro em `/emporio`, `/emporio/vendas`, `/emporio/orcamentos`, `/emporio/produtos`, `/emporio/estoque`, `/emporio/maquinas-usadas`, `/emporio/compras`, `/emporio/compras/notas`, `/emporio/fornecedores`, `/emporio/franqueados`, `/emporio/vendedores`, `/emporio/transferencias`, `/emporio/estabelecimentos`, `/emporio/financeiro/pagar`; falso em todos os outros de `PAGINAS_DO_EMPORIO`.
  - O conjunto de chaves de `ROTAS_GET_DO_FISCAL` é **igual** ao conjunto de pastas com `route.ts` que exporta `GET` em `src/app/api/v1/emporio` (ler o disco no teste). Sobra ou falta reprova, dizendo qual.
  - Criar um usuário com a função `fiscal` pela action da equipe passa, sem loja; a mensagem de função inválida passa a ser "Escolha a função: gerente geral, financeiro, fiscal, gestor, vendedor ou caixa."
- [ ] **Step 2:** rodar `m275`. Esperado: FALHA.
- [ ] **Step 3:** implementar `papel.ts` e `paginas.ts` conforme Interfaces.
- [ ] **Step 4:** equipe: `FUNCOES` e os dois `z.enum` das rotas de `team` ganham `fiscal`; `fiscal` não escolhe loja (mesmo ramo de `gerente_geral` e `financeiro`); `roleDaFuncao` devolve `OPERADOR`; `NOME_DA_FUNCAO.fiscal = "fiscal"`. Em `funcao.ts`: `FUNCAO_ROTULO.fiscal = "Fiscal"`, entra em `FUNCAO_DE_TODAS_AS_LOJAS`, e `FUNCAO_DESCRICAO.fiscal` = "Dá entrada nas notas recebidas e nas compras, lança contas a pagar e cadastra fornecedores e produtos. Consulta vendas e orçamentos. Não paga, não recebe e não vê o caixa."
- [ ] **Step 5:** consertar cada ponto que o `tsc` apontou na T1 (o Fiscal segue, em cada um, o ramo de quem **não** tem `dinheiro`).
- [ ] **Step 6:** escrever `scripts/_fiscal-matriz.ts`.
- [ ] **Step 7:** `m275` verde; `npx tsc --noEmit`, `npm run lint`, `npm run check`.

### Task 3: cartões do A pagar, servidor

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-despesas.ts` (só `resumoDoAPagarAction`), `src/lib/emporio/rota.ts` (`filtroDeResumo`), `src/app/api/v1/emporio/payables/summary/route.ts` (comentário), `scripts/m201-emporio-consulta-pagos-recebidos.test.ts`, `scripts/m276-emporio-a-pagar-cartoes.test.ts` (novo)
**Depende-de:** nenhuma

**Interfaces:**
- Produces: `resumoDoAPagarAction(db, ator, opts)` aceita a mais `cost_center_id?: string`, `due_from?: string`, `due_to?: string` (AAAA-MM-DD). `filtroDeResumo` aceita os três. O retorno não muda de forma.
- Regras (Q592, Q594, Q595):
  - as pendentes que formam `overdue`, `due_today` e `upcoming` passam por loja, empresa, `cost_center_id`, vencimento entre `due_from` e `due_to`, e por `quem` com a mesma função da lista (`doFornecedorOuPessoa`);
  - com `due_from` ou `due_to`, a conta sem vencimento sai, e `upcoming.undated_count` é 0;
  - `summary.paid` (total, contagem, `direct` e `expected_pct`) passa a ser calculado sobre as baixas que passam por `quem` e por `cost_center_id`; `supplier_id` continua filtrando só `paid_items`;
  - `due_from` depois de `due_to`: 422 `VALIDATION_ERROR`, campo `due_from`, "O início do período não pode ser depois do fim."

- [ ] **Step 1: escrever `m276` (falha primeiro).** Cenário, datas relativas a hoje em Brasília: loja L; fornecedores "Alfa" e "Beta"; subcentros S1 e S2. Pendentes: (1) Alfa, S1, venceu ontem, 100; (2) Alfa, S2, vence hoje, 200; (3) Beta, S1, vence em 10 dias, 400; (4) Alfa, S1, venceu há 40 dias, 800. Pagas hoje: (5) Alfa, S1, 50; (6) Beta, S2, 70. Asserções:
  - sem filtro: `overdue` 900 e 2; `due_today` 200 e 1; `upcoming` 400 e 1; `paid.total` 120 e 2;
  - `quem: "alfa"`: `overdue` 900; `due_today` 200; `upcoming` 0; `paid.total` 50;
  - `cost_center_id: S1`: `overdue` 900; `due_today` 0; `upcoming` 400; `paid.total` 50;
  - `due_from` = hoje menos 45 dias, `due_to` = hoje menos 35: `overdue` 800 e 1; `due_today` 0; `upcoming` 0; `undated_count` 0;
  - `due_from` = amanhã, `due_to` = hoje mais 5: os três zerados;
  - `supplier_id` de Alfa: `summary` idêntico ao sem filtro, `paid_items` só com a conta 5;
  - a soma não depende do limite da lista: `listarContasAPagarAction` com `limit: 1` devolve 1 conta, e o resumo do mesmo filtro continua 900, 200, 400;
  - `due_from` depois de `due_to`: 422 no campo `due_from`.
- [ ] **Step 2:** rodar `m276`: FALHA.
- [ ] **Step 3:** implementar em `resumoDoAPagarAction` e em `filtroDeResumo`.
- [ ] **Step 4:** em `m201`, a asserção "o summary não muda com o filtro" vira duas: com `quem`, `summary.paid.total` é a soma das baixas daquele nome; com `supplier_id`, o `summary` não muda.
- [ ] **Step 5:** `m276` e `m201` verdes; mais `m107`, `m121`, `m159`, `m176` (vizinhas do A pagar). Anotar no relatório o texto novo para `/docs/api` (a T12 aplica).

### Task 4: cartões do A pagar, tela e folha impressa

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`, `src/app/(dashboard)/emporio/_components/contas-a-pagar.tsx`, `src/app/(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx`
**Depende-de:** T3

- [ ] **Step 1 (Q592, Q593):** na página, `periodoDaLista` deixa de depender de `!ver` (vale em `aba === "contas" && !arquivadas`). `resumoDoAPagarAction` recebe `cost_center_id: centroDaUrl`, `quem` sempre, e `due_from` e `due_to` de `periodoDaLista`. `ResumoFaixa` recebe `centro` em `params`; `PeriodoFiltro` recebe `ver` em `extras`. O comentário "Período e recorte não se combinam" sai.
- [ ] **Step 2 (Q594):** a nota "N sem vencimento" do cartão "A vencer" só aparece sem período.
- [ ] **Step 3 (Q596):** em `contas-a-pagar.tsx`, com uma ou mais contas marcadas, a barra mostra "N marcada(s), R$ X" (soma de `open_amount` das marcadas, `reaisBr`), antes de "Imprimir marcadas".
- [ ] **Step 4:** a folha impressa segue a tela: período e recorte combinam, e o subcentro vale também nas Pagas.
- [ ] **Step 5:** `tsc`, `lint`, `check`. Prova no navegador fica na T11.

### Task 5: editar a conta avulsa, servidor

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-conta-editar.ts` (novo), `src/lib/actions/emporio-despesas.ts` (`gravarContaAvulsaNaTx`, `ContaAPagarView`, `viewsDasContas`), `src/lib/financial.ts` (`createLinkedEntry`), `src/app/api/v1/emporio/payables/[id]/route.ts`, `scripts/m277-emporio-conta-editar.test.ts` (novo)
**Depende-de:** T3

**Interfaces:**
- Produces:
  - `createLinkedEntry` aceita `created_by_user_id?: string | null`; `gravarContaAvulsaNaTx` passa `ator.id` (Q610).
  - `ContaAPagarView` ganha `pure_manual: boolean` e `created_by_user_id: string | null`. `pure_manual` é verdadeiro só na conta `emporio_manual` que não tem `EmporioReceivedInvoiceEntry`, não é custo de máquina (a mesma leitura que `reclassificarLancamentoAction` usa para `ENTRY_IN_MACHINE`) e não é `emporio_direct`. Calcular em lote em `viewsDasContas`, sem uma consulta por conta.
  - `export type EditarContaAvulsaInput = { description?: string; supplier_id?: string | null; other_name?: string | null; cost_center_id?: string; due_date?: Date; amount?: number }`
  - `export async function editarContaAvulsaAction(db, ator, entryId: string, input: EditarContaAvulsaInput): Promise<ActionResult<ContaAPagarView>>`
  - Rota `PATCH /api/v1/emporio/payables/:id`: o corpo ganha os campos acima, todos opcionais. **Só `amount` no corpo: comportamento idêntico ao de hoje** (`corrigirDespesaAction`). Qualquer outro campo presente: `editarContaAvulsaAction`.
- Regras (Q597 a Q600):
  - conta que não é `pure_manual`: 422 `NOT_EDITABLE`, "Esta conta se corrige na origem: a nota, a compra, a máquina ou a despesa fixa.";
  - só entram os campos que mudaram; nada mudou: devolve a conta, sem Histórico;
  - permissão por campo (403 `FORBIDDEN` com o campo): descrição e valor pedem `gestor_da_loja` ou `dinheiro`; vencimento, subcentro e destinatário pedem `dinheiro`. O ramo do Fiscal entra na T9;
  - cada campo reaproveita a regra de hoje. Extraia de `corrigirDespesaAction`, `adiarVencimentoContaAction`, `reclassificarLancamentoAction` e `mudarDestinatarioAction` a parte que roda dentro da transação, para a action nova e a antiga chamarem a mesma função; não copie a regra;
  - uma transação só, e uma linha no Histórico: `action: "conta.editada"`, `changes` com Campo, antes e depois de cada campo mudado.

- [ ] **Step 1: escrever `m277` (falha primeiro).** Asserções:
  - conta avulsa criada pela action grava `created_by_user_id` igual ao ator;
  - editar descrição, destinatário (fornecedor para Outros), subcentro, vencimento e valor de uma vez: os cinco mudam, e há **uma** linha `conta.editada` com cinco mudanças;
  - corpo igual ao estado atual: nenhuma linha nova no Histórico;
  - conta com baixa viva: descrição e destinatário mudam; valor, vencimento e subcentro recusam, cada um no seu campo, e nada do pedido é gravado (transação inteira desfeita);
  - mês do vencimento fechado: só a descrição passa; vencimento, valor e subcentro recusam pela guarda do período;
  - conta de despesa de nota (criar pelo lançamento de uma nota de teste) e conta de máquina: `pure_manual` falso e `NOT_EDITABLE`;
  - Gestor: muda descrição e valor; recusa em vencimento, subcentro e destinatário. Financeiro: muda os cinco. Vendedor: recusa em tudo;
  - `PATCH` só com `amount` numa conta de despesa fixa segue funcionando como antes.
- [ ] **Step 2:** rodar: FALHA. **Step 3:** implementar. **Step 4:** `m277` verde, mais `m107`, `m159`, `m176`, `m201` e as suítes de centros de custo e de máquinas que tocam as quatro actions refatoradas (achar com `grep -l` pelos nomes delas em `scripts/`). Anotar o texto para `/docs/api`.

### Task 6: editar a conta avulsa, tela

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/editar-conta-form.tsx` (novo), `src/app/(dashboard)/emporio/_components/contas-a-pagar.tsx`, `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`
**Depende-de:** T4, T5, T8

- [ ] **Step 1:** `EditarContaForm` no padrão dos painéis de escrita do kit (`FormSheet`, `Field` com `error=`, `aplicarErroDoServidor` com os cinco campos no `ORDEM`). Campos: Descrição, Destinatário (o mesmo par Fornecedor ou Outros de `conta-avulsa-form.tsx`), Subcentro, Vencimento, Valor (`MoneyInput`). Props `podeMudar: { descricao: boolean; valor: boolean; vencimento: boolean; subcentro: boolean; destinatario: boolean }`: campo sem permissão fica desabilitado, com a dica "Só o financeiro muda este campo."
- [ ] **Step 2:** o botão **Editar** aparece na linha só quando `pure_manual`, antes de Reclassificar. A página calcula `podeMudar` com `pode()` e passa. Os botões de hoje ficam. A página também liga, no painel de adicionar conta, a prop `podeLancarCompra` criada na T8: `pode(papel, "chave:lancar_compra") || pode(papel, "entrada_fiscal")`.
- [ ] **Step 3:** `tsc`, `lint`, `check` (conferências 10, 11 e 15 pegam painel fora do padrão).

### Task 7: Prestação de serviço e Bonificação na nota

**Agente:** `servidor-acao` (servidor e funções puras), depois `tela-pagina` (o painel)
**Arquivos:** `src/lib/emporio/nfe/destino.ts`, `src/lib/actions/emporio-notas.ts`, `src/app/api/v1/emporio/received-invoices/[id]/launch/route.ts`, `src/app/(dashboard)/emporio/compras/notas/_components/nota-lancamento.ts`, `src/app/(dashboard)/emporio/compras/notas/_components/lancar-nota-form.tsx`, `src/app/(dashboard)/emporio/compras/notas/[id]/page.tsx`, `scripts/m259-emporio-nota-painel.test.ts`, `scripts/m278-emporio-nota-servico.test.ts` (novo)
**Depende-de:** T1

**Interfaces:**
- Produces, em `destino.ts`:
  - `ClasseDeConsumo = "tributado" | "st" | "servico"`; `export const CLASSES_DE_USO_E_CONSUMO = ["tributado", "st"] as const`; `NOME_DO_CONSUMO.servico = "PRESTAÇÃO DE SERVIÇO"`.
  - `cfopDeEntradaSugerido(cfop, "servico")` devolve `null`.
  - `export function cabeBonificacao(i: { cfop: string; in_total: boolean; sugerido: Destino | null; gravado: Destino | null }): boolean`: verdadeiro se o CFOP termina em 910, ou `in_total` é falso, ou `sugerido` ou `gravado` é `bonificacao`.
- Produces, em `nota-lancamento.ts`:
  - `Escolha` ganha `"servico"`. `ESCOLHAS` na ordem: `uso_consumo`, `materia_prima`, `mercadoria`, `servico`, `outra_despesa`, `bonificacao`. Rótulo "Prestação de serviço"; no resumo, "de prestação de serviço".
  - `escolhaDoDestino("despesa", "servico")` devolve `"servico"`; `destinoDaEscolha("servico", "")` devolve `{ destination: "despesa", consumption_class: "servico" }`.
  - `export function escolhasDoItem(cabeBonificacao: boolean): Escolha[]`: `ESCOLHAS` sem `bonificacao` quando falso.
  - `aplicarATodos` ganha o parâmetro `comBonificacao: ReadonlySet<number>`: quando a origem é `bonificacao`, só os itens do conjunto a recebem; os outros ficam como estavam.
- Servidor (`emporio-notas.ts` e a rota):
  - `CLASSES` e o `z.enum` de `consumption_class` aceitam `servico` (mensagem do enum: "Escolha Tributado, ST ou Prestação de serviço."). `servico` só vale com `destination: "despesa"`.
  - CT-e e NFS-e: a recusa de classe vinda do corpo continua; quem grava `servico` é o servidor, no ponto em que hoje grava `nao_se_aplica` para a despesa (Q602).
  - `bonificacao` em item em que `cabeBonificacao` é falso: 422, campo `items.N.destination`, "O item N não é bonificação: escolha outro destino."

- [ ] **Step 1: escrever `m278` e atualizar `m259` (falham primeiro).** Asserções de `m278`:
  - NF-e com item escolhido como serviço: grava despesa com classe `servico`; nenhuma linha de compra, nenhum estoque; a conta a pagar nasce no centro de custo da despesa; o vínculo com o fornecedor lembra `servico` e a próxima nota do mesmo item o sugere;
  - `servico` com `destination: "mercadoria"`: 422;
  - CT-e lançado agora: o item grava `servico`; mandar `consumption_class` no corpo segue recusado;
  - item de CT-e lançado **antes** (gravar à mão com `nao_se_aplica`): a leitura da nota devolve o mesmo que devolvia;
  - `cabeBonificacao`: verdadeiro para CFOP 5910 e 6910, para `in_total` falso, para `gravado` bonificação; falso para CFOP 5102 com `in_total` verdadeiro;
  - lançar item 5102 dentro do total como bonificação: 422 no item;
  - `cfopDeEntradaSugerido("5102", "servico")` é `null`.
  Em `m259`: a ordem nova de `ESCOLHAS`, `escolhasDoItem`, e `aplicarATodos` com bonificação não se espalhando.
- [ ] **Step 2:** rodar: FALHA. **Step 3:** implementar servidor e funções puras. **Step 4:** verdes, mais as suítes de notas (`grep -l "emporio-notas" scripts/*.test.ts`).
- [ ] **Step 5 (tela):** o seletor de destino usa `escolhasDoItem`; o seletor de classe do Uso e consumo percorre `CLASSES_DE_USO_E_CONSUMO` (hoje percorre o tipo inteiro); "Aplicar a todos" passa `comBonificacao`; a página da nota lançada mostra "PRESTAÇÃO DE SERVIÇO" no item de serviço da NF-e. `tsc`, `lint`, `check`.

### Task 8: grupo "Compras" no menu e o aviso de Compras

**Agente:** `tela-pagina`
**Arquivos:** `src/lib/emporio/menu.ts`, `src/lib/emporio/paginas.ts` (só a ordem), `src/app/(dashboard)/emporio/_components/conta-avulsa-form.tsx`, `scripts/m130-emporio-menu-agrupado.test.ts`, roteiros de `scripts/navegador/` que abrem o grupo "Estoque" para chegar a Compras, Notas recebidas ou Fornecedores
**Depende-de:** T2

- [ ] **Step 1:** atualizar `m130` para a estrutura nova e vê-la falhar: grupo "Estoque" com Produtos, Estoque e Transferências; grupo novo "Compras", logo depois, com Compras, Notas recebidas e Fornecedores, nesta ordem; o Vendedor sem chave e o Caixa seguem com o menu que tinham (grupo de um item vira item).
- [ ] **Step 2:** implementar em `menu.ts` (o comentário passa a "cinco grupos"). Em `paginas.ts`, Fornecedores sobe para logo depois de Notas recebidas.
- [ ] **Step 3 (Q605):** em `conta-avulsa-form.tsx`, prop `podeLancarCompra: boolean`; quando verdadeira, acima da Descrição: "Comprou um produto que entra no estoque, mesmo sem nota? Lance em Compras: lá a compra gera o estoque e a conta a pagar.", com "Compras" como link para `/emporio/compras`. O padrão da prop é falso; quem a liga na página é a T6 (a página é dela).
- [ ] **Step 4:** `grep -ln "Estoque" scripts/navegador/*.py`, abrir cada um e trocar só os passos que entram por "Estoque" para chegar às três telas movidas. `m130` verde, `tsc`, `lint`, `check`.

### Task 9: o Fiscal no servidor

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-compras.ts`, `emporio-notas.ts`, `emporio-notas-desfazer.ts`, `emporio-fornecedores.ts`, `emporio-catalogo.ts`, `emporio-orcamentos.ts`, `emporio-vendas.ts`, `emporio-despesas.ts`, `emporio-conta-editar.ts`, `emporio-caixa.ts`, `emporio-turno.ts`, `emporio-cartoes.ts`, `emporio-clientes.ts`, `emporio-configuracoes.ts`, `emporio-configuracoes-resultado.ts`, `emporio-receber.ts`, `emporio-transferencias.ts`, `emporio-meu-dia.ts`, `scripts/m279-emporio-fiscal.test.ts` (novo)
**Depende-de:** T2, T5, T7

**Interfaces:**
- Consumes: `recusarFiscal`, `recusarPagamentoDoFiscal`, `ACOES_DO_FISCAL`, `papelFiscal()`, `editarContaAvulsaAction`, `pure_manual`, `created_by_user_id`.
- Regra de ouro: **a exigência de hoje nunca é trocada, só ganha uma alternativa** (`exigirUma([<a de hoje>, "entrada_fiscal"])`). Nenhum outro papel muda de resposta.

Escritas liberadas (Q607, Q608), por `exigirUma` com a ação do Fiscal ao lado da de hoje:

| arquivo | função | ação do Fiscal |
|---|---|---|
| `emporio-compras.ts` | `criarCompraAction`, `receberCompraAction` | `entrada_fiscal` |
| `emporio-notas.ts` | `buscarCompraPelaChaveAction` (a que hoje exige `vendedor_da_loja`) | `entrada_fiscal` |
| `emporio-fornecedores.ts` | `cadastrarFornecedorAction`, `editarFornecedorAction` | `entrada_fiscal` |
| `emporio-catalogo.ts` | `criarProdutoEmporioAction`, `editarProdutoEmporioAction`, `gerarCodigoDeBarrasAction`, `criarApresentacaoAction`, `editarApresentacaoAction` | `entrada_fiscal` |
| `emporio-orcamentos.ts` | `lerOrcamentoAction`, `buscarOrcamentoPorNumeroAction` | `consulta_fiscal` |
| `emporio-vendas.ts` | só as leituras de lista e de ficha da venda, se hoje recusarem o Fiscal | `consulta_fiscal` |
| `emporio-despesas.ts` | `filtroDeContasAPagar`, `criarContaAvulsaAction` | `lancar_conta` |

Ficam **sem** alternativa, de propósito: arquivar produto e apresentação, converter unidade, preço, franqueado, vendedor, máquina e seus custos, despesa fixa, regra do Vendeu, Pagou, e toda escrita de orçamento e venda.

Recusas novas (Q608, Q611), antes de qualquer gravação:

- `criarContaAvulsaAction` com `status: "paid"`: `recusarPagamentoDoFiscal(db, ator, "pendente", "status")`.
- `lancarNotaAction` com `payment.kind === "a_vista"`: `recusarPagamentoDoFiscal(db, ator, "a_prazo", "payment")`.
- `planejarCompra`, quando algum lançamento nasce pago (à vista ou entrada): `recusarPagamentoDoFiscal(db, ator, "a_prazo", "payment")`.

O que é dele (Q609, Q612):

- `editarContaAvulsaAction`: o Fiscal muda os cinco campos quando `created_by_user_id === ator.id` e não há baixa viva; fora disso, 403 "Você só edita a conta que lançou e que ainda não tem pagamento."
- Arquivar (a action por trás do botão Arquivar da linha do A pagar): mesma condição, mesma frase com "arquiva".
- `desfazerLancamentoDaNotaAction` e a prévia: nos dois passos internos que hoje exigem `gestor_da_loja` e `dinheiro`, o Fiscal passa quando `launched_by_id === ator.id` e `baixasDoLancamento` das contas vivas vem vazio. A conferência acontece **antes** de qualquer estorno. Fora disso: 403 "Você só desfaz o lançamento que fez e que ainda não tem pagamento."
- `cancelarCompraAction` e a prévia: o mesmo, com `created_by_user_id` da compra e a frase "Você só cancela a compra que lançou e que ainda não tem pagamento."

Leituras fechadas (Q613): `recusarFiscal` na primeira linha de toda action de leitura que serve uma rota marcada `recusa` em `ROTAS_GET_DO_FISCAL` e que hoje não confere papel. Ponto de partida: `lerCaixaAction`, `listarBoletosAction`, `listarChequesAction`, `listarConferenciasAction`, `listarCaixasAction` (`emporio-caixa.ts`); `listarTurnosAction`, `lerTurnoAction` e o relatório do turno (`emporio-turno.ts`); `listarFiadoAction`; `listarTaxasAction`, `listarAdquirentesAction` (`emporio-cartoes.ts`); `lerConfiguracoesAction` e as leituras de `emporio-configuracoes-resultado.ts`; a ficha e os recebimentos do cliente (`emporio-clientes.ts`). Há duas `listarTransferenciasAction`: a de `emporio-transferencias.ts` (estoque) o Fiscal lê; a de `emporio-caixa.ts` (dinheiro) recusa. O `/meu-dia` do Fiscal não devolve número de dinheiro.

- [ ] **Step 1: escrever `m279` (falha primeiro).** Um mundo com Dono, Financeiro, Gestor, Vendedor com todas as chaves e Fiscal (`papelFiscal()`); duas lojas. Asserções, todas chamando a action com o ator Fiscal:
  - passam: importar e lançar nota em parcelas; lançar compra a prazo; receber a compra; cadastrar e editar fornecedor; criar e editar produto e apresentação; abrir orçamento e buscá-lo por número; listar vendas e abrir uma; listar o A pagar e o resumo; criar conta avulsa pendente; editar e arquivar a conta que ele criou;
  - recusam com 403: arquivar produto; converter unidade; mudar preço; criar e editar franqueado, vendedor e máquina; criar despesa fixa; pagar conta; conta avulsa `paid` (campo `status`, e **nenhuma** conta criada); nota `a_vista` (campo `payment`, e a nota segue pendente); compra com entrada (campo `payment`, e nenhuma compra criada); editar e arquivar conta avulsa criada pelo Dono; editar a própria conta depois de o Financeiro pagar parte;
  - desfazer: a nota que ele lançou, sem pagamento, desfaz; depois de o Financeiro pagar uma parcela, recusa, e **a baixa continua viva** (contar `FinancialPayment` antes e depois); a nota lançada pelo Dono, recusa; o mesmo trio para cancelar compra;
  - leituras recusadas: cada action do ponto de partida acima devolve 403;
  - regressão: para Financeiro, Gestor e Vendedor, as mesmas escritas liberadas ao Fiscal respondem **como respondiam antes** (o Financeiro segue recusado em receber compra; o Vendedor com chave segue lançando compra).
- [ ] **Step 2:** rodar: FALHA. **Step 3:** implementar. **Step 4:** `m279` verde; `m275`, `m277`, `m278`; e as suítes de papel e de cada área tocada (`m87`, `m107`, `m177` e as que `grep -l` achar pelos nomes das actions). Nenhuma pode mudar de resultado.

### Task 10: o Fiscal nas telas

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`, `src/app/(dashboard)/emporio/_components/contas-a-pagar.tsx`, `conta-avulsa-form.tsx`, `src/app/(dashboard)/emporio/compras/notas/_components/lancar-nota-form.tsx`, `src/app/(dashboard)/emporio/compras/notas/[id]/page.tsx`, `src/app/(dashboard)/emporio/compras/page.tsx` e o formulário de nova compra, `src/app/(dashboard)/emporio/equipe/page.tsx` e o formulário de função
**Depende-de:** T6, T8, T9

- [ ] **Step 1 (Q609):** no A pagar, para quem só passa em `lancar_conta` (o Fiscal): abas Contas e Pagas apenas (as outras duas somem, e `?aba=fixas` volta para Contas); a página **não** chama `lerCaixaAction`; sem caixas de marcar para pagar (marcar para imprimir continua), sem Pagar, Prever, Corrigir valor, Reclassificar e Adiar; Editar e Arquivar só na conta `pure_manual` com `created_by_user_id` igual ao dele e sem pagamento. No painel de adicionar, o campo Status some e a conta nasce pendente.
- [ ] **Step 2 (Q611):** no painel de lançar a nota e no de nova compra, quem não pode pagar no ato não vê "À vista" nem a origem do dinheiro: só parcelas. A página decide com `pode()` e passa por prop.
- [ ] **Step 3 (Q612):** "Corrigir lançamento" na nota e "Cancelar" na compra aparecem ao Fiscal só nas que ele lançou.
- [ ] **Step 4:** Equipe: a função "Fiscal" no seletor, com a descrição da T2, e a frase de abertura da página ganha "**Fiscal** dá entrada nas notas e nas compras e lança contas a pagar, sem pagar nem ver o caixa."
- [ ] **Step 5:** `tsc`, `lint`, `check`.

### Task 11: a matriz por HTTP e os roteiros de navegador

**Agente:** `prova-viva`
**Arquivos:** `scripts/fiscal-matriz-http.ts` (novo), `scripts/_cenario-emporio-fiscal.ts` (novo), `scripts/navegador/emporio-fiscal.py` (novo), `scripts/navegador/emporio-a-pagar-cartoes.py` (novo), `scripts/navegador/emporio-notas-destinos.py` (a sessão principal cria o comando `fiscal:matriz` no `package.json`, apontando para `tsx scripts/fiscal-matriz-http.ts`)
**Depende-de:** T10

- [ ] **Step 1:** `_cenario-emporio-fiscal.ts` (travado por `exigirBancoLocal()`): um usuário Fiscal no seed, uma nota pendente, contas a pagar de dois fornecedores em dois subcentros, uma conta lançada por ele e uma pelo Dono.
- [ ] **Step 2:** `fiscal-matriz-http.ts`: emite o cookie do Fiscal (`scripts/_sessao-cookie.ts`), percorre `ROTAS_GET_DO_FISCAL`, troca cada `[param]` por `nao-existe` e faz `GET` em `TIBE_BASE`. Rota `recusa` tem de responder **403**; rota `libera` tem de responder qualquer coisa **menos** 403 e 500. Imprime a tabela e sai com 1 se houver divergência. Uma chamada por vez, sem laço de repetição.
- [ ] **Step 3:** rodar com o `next dev` de pé (porta 3005, `--disable-source-maps`, como na memória do projeto). Divergência é defeito da T9 (falta um `recusarFiscal`, ou uma rota confere o papel depois de buscar o registro): volta para lá, não se ajusta a tabela para passar.
- [ ] **Step 4:** `emporio-fiscal.py`, sessão do Fiscal: confere o menu (tem o grupo Compras e A pagar; não tem Vender, Clientes, Fiado, Caixa nem o grupo Dinheiro além de A pagar); abre pelo endereço `/emporio/caixa`, `/emporio/fiado`, `/emporio/financeiro`, `/emporio/financeiro/receber`, `/emporio/estatisticas`, `/emporio/equipe`, `/emporio/historico`, `/emporio/configuracoes` e confere que todos voltam a `/emporio`; lança a nota em parcelas (sem a opção À vista na tela); adiciona uma conta (sem Status); edita a própria; confere que a do Dono não tem botão; abre a folha impressa do A pagar; abre `/meu-dia` e confere que não há valor de caixa.
- [ ] **Step 5:** `emporio-a-pagar-cartoes.py`, sessão do Dono: escolhe "Mês passado" e confere que os três cartões mudaram e batem com a lista; busca um fornecedor e confere de novo; escolhe um subcentro, clica em "Vencida" e confere que o subcentro continua na URL; marca um grupo de loja e confere "N marcadas, R$ X"; abre Editar numa conta avulsa, muda a descrição e confere a linha.
- [ ] **Step 6:** `emporio-notas-destinos.py`: o destino "Prestação de serviço" aparece na NF-e; Bonificação não aparece em item comum e aparece no item fora do total.
- [ ] **Step 7:** cada roteiro novo provado nos dois sentidos: desfazer uma regra (por exemplo tirar o `recusarFiscal` de `lerCaixaAction`, ou o `centro` dos links dos cartões), ver reprovar, restaurar, ver passar.

### Task 12: fecho

**Agente:** sessão principal (o juiz é `prova-juiz`)
**Arquivos:** `src/app/(public)/docs/api/endpoints.ts`, `docs/agents/current-handoff.md`, `docs/agents/dividas.md`
**Depende-de:** T11

- [ ] **Step 1:** aplicar em `/docs/api` os textos anotados nas T3, T5, T7 e T9 (parâmetros do resumo, corpo novo do `PATCH /payables/:id`, a classe `servico`, a função `fiscal` e "quem pode" das rotas que mudaram). `npm run test:docs-api`.
- [ ] **Step 2:** `npm run textos-defasados`; corrigir roteiros e suítes apontados.
- [ ] **Step 3:** suíte inteira (quatro cópias do banco, mais `m4`, `m19`, `m24` em banco vazio), `tsc`, `lint`, `check`, a matriz por HTTP (`fiscal:matriz`), e os roteiros `emporio-*` da área (A pagar, notas, compras, menu, equipe), um por vez.
- [ ] **Step 4:** ensaio da migração em produção com ROLLBACK (script no scratchpad). **Pede autorização do usuário antes.**
- [ ] **Step 5:** `/juiz` sobre o range inteiro da branch, com a spec e a rubrica: as cinco linhas do Review Focus, mais "nenhum papel antigo mudou de resposta" e "nenhum dado da cliente no diff".
- [ ] **Step 6:** handoff atualizado e commitado. Relatório ao usuário com o que passou, o que faltou e o que só se prova com login na conta real. **Merge, migração no Neon e push só com autorização.**

## Ruling esperado de quem executa

Se o `tsc` da T1 apontar um `Record<PapelEmporio>` em área que este plano não cita (por exemplo autorizadores de desconto ou pedido de pagamento), o Fiscal entra como quem **não** autoriza e **não** é avisado. Registrar no ledger.
