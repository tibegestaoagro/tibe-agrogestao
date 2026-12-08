# Ajustes do financeiro, Onda 2: contas pagas e recebidas por quem recebeu

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a equipe financeira acha o que já pagou (ou recebeu) de um fornecedor, cliente ou pessoa, com o valor da conta ao lado do valor pago; e toda conta a pagar nova diz para quem é, inclusive a despesa fixa (a folha).

**Architecture:** "Pago no período" e "Recebido no período" ganham filtro por quem, a coluna "Valor da conta" e o total do filtro, lidos das actions que já montam essas listas. O destinatário passa a ser obrigatório nas contas a pagar novas. A despesa fixa ganha `supplier_id` (campo novo) e reaproveita `other_name`. Uma action nova muda o destinatário de uma conta que já existe. A ficha do fornecedor mostra as contas pagas.

**Tech Stack:** Next.js 16, Prisma 7, Postgres, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (A7; Q452 a Q455).

## Decisões do controller (C159 a C166)

- **C159 (Q455, schema).** `FixedExpenseTemplate.supplier_id String?`, relação `EmporioSupplier` com `onDelete: Restrict` (o mesmo de `customer_id`) e `@@index([supplier_id])`. `other_name` passa a valer também na despesa a pagar. Uma migração só, sem dado novo.
- **C160 (Q454, obrigatório).** Recusa nova, sempre com o mesmo texto: "Escolha para quem é a conta: um fornecedor ou o nome de quem recebe." (422):
  - `criarContaAvulsaAction`: sem `emporio_supplier_id` e sem `emporio_other_name`, recusa com field `emporio_supplier_id`;
  - `lancarDiretoAction`, só na SAÍDA: recusa com field `supplier_id`, que é o campo da rota. A entrada continua aceitando "Sem identificação";
  - `criarDespesaFixaAction` e a edição da despesa fixa, só em `kind: "pagar"`: recusa com field `supplier_id`. A edição também exige: quem edita um modelo antigo sem destinatário preenche uma vez.
  
  O "Só o recorrente a receber tem devedor." (`emporio-despesas.ts` ~912) sai para o `pagar`, porque agora a despesa a pagar tem destinatário.
- **C161 (Q455, cada mês).** A ocorrência a pagar gerada e atualizada pela despesa fixa grava `emporio_supplier_id` e `emporio_other_name` do modelo no lançamento, como o `receber` já faz com o devedor (~1546). Mudar o destinatário do modelo atualiza as ocorrências ainda pendentes, sem baixa. As pagas ficam como estão.
- **C162 (mudar o destinatário).** Action nova `mudarDestinatarioAction(db, ator, entryId, { supplier_id?: string | null; other_name?: string | null })` em `emporio-despesas.ts` e rota `PATCH /api/v1/emporio/payables/[id]/payee`, no padrão de `payables/[id]/carrier`.
  - Vale para lançamento a pagar de conta avulsa, de despesa fixa ou de lançamento direto (saída), em qualquer situação: aberta, parcial ou paga.
  - Compra e frete recusam com "O fornecedor desta conta vem da compra." (422, `supplier_id`).
  - Exige um dos dois e recusa os dois juntos.
  - Mesma permissão do "Informar transportadora".
  - Registra no Histórico.
  - Não mexe em valor nem em data: declara `semEfeitoNoPeriodo` com o motivo "o destinatário não muda valor, data nem classificação".
- **C163 (consulta, servidor).** Aditivo nas actions que já existem:
  - `PagamentoView.entry_amount: number`: valor da conta, o `amount` da `ContaAPagarView`;
  - `PagamentoView.payee_name: string | null`: fornecedor ou Outros, de compra, frete, avulsa, despesa fixa e direto. Nulo só quando não há destinatário;
  - em `resumoDoAPagarAction` (~2650), as opções `quem?: string` e `supplier_id?: string`:
    - `quem` casa com `payee_name` por "contém", sem acento nem caixa;
    - `supplier_id` casa exato;
    - os dois filtram `paid_items` e devolvem `paid_filtered_total` (a soma de `amount` das linhas filtradas);
    - `summary` não muda.
  - No A receber, a mesma coisa na action que monta `received_items` (`emporio-financeiro.ts` ~547):
    - `RecebimentoView.entry_amount`;
    - `quem` (cliente ou nome de Outros) e `customer_id`;
    - `received_filtered_total`.
  - As rotas `payables/summary` e a do recebido aceitam `quem`, `supplier_id` e `customer_id` pela query.
- **C164 (consulta, tela).**
  - "Pago no período" ganha o campo de busca "Fornecedor ou pessoa" (parâmetro `quem` na URL) e a coluna "Valor da conta" antes de "Valor", que passa a se chamar "Pago".
  - A linha sem destinatário mostra "Sem destinatário".
  - Com filtro, aparece "Total pago no filtro: R$ X".
  - "Recebido no período" ganha o mesmo, com "Cliente ou pessoa", "Valor da conta" e "Recebido".
  - O período continua o da página: qualquer intervalo, sem limite de dias.
- **C165 (formulários).**
  - Na conta avulsa e no lançamento direto de saída, o "Destinatário" perde a opção "Nenhum" e abre em "Fornecedor".
  - A despesa fixa a pagar ganha o mesmo "Destinatário": Fornecedor (`EscolherFornecedor`) ou Outros (nome).
  - O detalhe do lançamento (`/emporio/financeiro/lancamentos/[id]`) ganha "Mudar destinatário", com a C162, e mostra o destinatário atual ou "Sem destinatário".
- **C166 (Q453, ficha do fornecedor).**
  - `/emporio/fornecedores/[id]` ganha a seção "Contas pagas", lida pela `resumoDoAPagarAction` com `supplier_id`.
  - Tem os atalhos de período da casa e abre nos últimos 90 dias.
  - Mostra as mesmas colunas e o total.
  - Tem um link "Ver no A pagar", que leva o mesmo filtro (`?ver=pago&quem=<nome>&de&ate`).
  - Só aparece para quem tem o papel que vê o A pagar.

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado;
  - saldo nunca gravado;
  - regra em `src/lib/actions`;
  - nada de travessão;
  - nada de heredoc com escape;
  - migração antes do push na `main`.
- **Uma migração** (C159), gerada pelo fluxo do `CLAUDE.md` (`migrate diff` com a URL do Docker inline, depois `db:deploy` local). Os dois índices parciais NÃO entram no SQL. O `npm run test:drift` passa. No Neon, só no merge, com ensaio em ROLLBACK e autorização do usuário.
- Recusas com `field` e em português. A conferência 22 do `npm run check` continua verde (toda escrita de dinheiro olha o período ou declara por quê).
- `npm run check` com 0 falhas: as conferências 15, 16 e 19 valem.
- Nenhuma asserção existente muda, salvo suíte que crie conta avulsa, lançamento direto de saída ou despesa fixa a pagar sem destinatário. Essa suíte passa a mandar um destinatário, e o relato cita cada arquivo.
- Subagentes nunca usam `run_in_background`. As URLs locais vão inline. Ninguém toca o Neon nem a conta Da Mata.
- Suítes novas: `test:m199` a `test:m202`, cada uma com a entrada no `package.json`.

## Review Focus

1. **Folha pela despesa fixa:**
   - a despesa fixa a pagar "Folha Maria", com Outros = "Maria Souza", gera o mês, que é pago;
   - "Pago no período" com `quem=maria` mostra a linha "Maria Souza", com "Valor da conta" e "Pago";
   - mudar o destinatário do modelo não altera o mês já pago (Task 2, Task 4).
2. **Pagamento parcial:** conta de R$ 1.000 paga em duas vezes de R$ 500. Aparecem duas linhas, cada uma com "Valor da conta" R$ 1.000 e "Pago" R$ 500, e o total do filtro dá R$ 1.000 (Task 4).
3. **Conta antiga sem destinatário:**
   - aparece "Sem destinatário" e não some do filtro vazio;
   - depois de "Mudar destinatário" para um fornecedor, entra no filtro dele e na ficha (Task 3, Task 4).
4. **Estorno no filtro:** o estorno de um pagamento do fornecedor aparece como linha negativa, e o total do filtro desconta (Task 4).
5. **Busca sem acento:** `quem=joao` acha "João Silva" (Task 4).

---

### Task 1: Campo do destinatário na despesa fixa (C159)

**Agente:** `servidor-dados`.

**Files:**
- Modify: `prisma/schema.prisma` (`FixedExpenseTemplate`, `EmporioSupplier`)
- Create: `prisma/migrations/<timestamp>_despesa_fixa_destinatario/migration.sql`

- [ ] Mudar o schema conforme a C159.
- [ ] Gerar o SQL com `migrate diff` (URL do Docker inline), tirar os `DROP INDEX` dos dois índices parciais e salvar.
- [ ] Aplicar no Docker com `db:deploy` (URL inline) e rodar `npx prisma generate`.
- [ ] Rodar `npm run test:isolation` e `npm run test:drift` (URL inline). Esperado: verdes.
- [ ] Commit (pela sessão principal): `Empório: despesa fixa ganha o fornecedor do destinatário (schema)`.

### Task 2: Destinatário obrigatório e despesa fixa com destinatário (C160, C161)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-despesas.ts` (`criarContaAvulsaAction`, validação e gravação da despesa fixa, geração e atualização das ocorrências, `ContaAPagarView.supplier_name` da ocorrência)
- Modify: `src/lib/actions/emporio-lancamento-direto.ts` (saída)
- Modify: as rotas de `fixed-expenses` e de `direct-entries`, se o Zod precisar aceitar `supplier_id` e `other_name`
- Test: `scripts/m199-emporio-destinatario-obrigatorio.test.ts` (`test:m199`)

**Interfaces:**
- Produces:
  - despesa fixa a pagar com `supplier_id` ou `other_name` (entrada da rota e da view do modelo);
  - lançamento da ocorrência com `emporio_supplier_id` ou `emporio_other_name`.

- [ ] **Teste primeiro (`m199`):**
  - conta avulsa sem destinatário: 422 com a frase da C160, em `emporio_supplier_id`; com fornecedor: 200; com Outros: 200;
  - lançamento direto de saída sem destinatário: 422 em `supplier_id`; a entrada sem identificação continua 200;
  - despesa fixa a pagar sem destinatário: 422 em `supplier_id`. Com `other_name` "Maria Souza": 200, e o mês gerado tem `emporio_other_name = "Maria Souza"`;
  - trocar o modelo para um fornecedor: a ocorrência pendente passa a ter `emporio_supplier_id`, e a já paga não muda;
  - despesa fixa a receber continua com o devedor de antes;
  - isolamento: o fornecedor de outro tenant recusa.
- [ ] Rodar o teste e ver falhar. Implementar. Rodar `m199` e as suítes da despesa fixa, da conta avulsa e do direto: `grep -l "criarDespesaFixa\|fixed-expenses\|criarContaAvulsa\|direct-entries" scripts/m*.test.ts`. Ajustar as que criavam sem destinatário.
- [ ] Commit: `Empório: toda conta a pagar nova diz para quem é, e a despesa fixa leva o destinatário`.

### Task 3: Mudar o destinatário de uma conta (C162)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-despesas.ts` (`mudarDestinatarioAction`)
- Create: `src/app/api/v1/emporio/payables/[id]/payee/route.ts`
- Test: `scripts/m200-emporio-mudar-destinatario.test.ts` (`test:m200`)

**Interfaces:**
- Produces: `PATCH /api/v1/emporio/payables/[id]/payee` com o corpo `{ supplier_id?: string | null, other_name?: string | null }`. A resposta é a `ContaAPagarView` atualizada.

- [ ] **Teste primeiro (`m200`):**
  - conta avulsa paga sem destinatário: PATCH com fornecedor dá 200, e o Histórico registra;
  - conta de compra: 422 com "O fornecedor desta conta vem da compra.";
  - os dois campos juntos: 422; nenhum dos dois: 422 com a frase da C160;
  - com o mês fechado, o PATCH passa (não tem efeito no período);
  - quem não tem a permissão do "Informar transportadora": 403;
  - isolamento: a conta de outro tenant dá 404.
- [ ] Rodar o teste e ver falhar. Implementar. Rodar `m200` e `npm run test:docs-api`, já que a rota é nova e precisa estar em `/docs/api`.
- [ ] Commit: `Empório: mudar o destinatário de uma conta, mesmo já paga`.

### Task 4: A consulta no servidor (C163)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-despesas.ts` (`PagamentoView`, `resumoDoAPagarAction`)
- Modify: `src/lib/actions/emporio-financeiro.ts` (`RecebimentoView` e a action de `received_items`)
- Modify: `src/app/api/v1/emporio/payables/summary/route.ts` e a rota do recebido
- Test: `scripts/m201-emporio-consulta-pagos-recebidos.test.ts` (`test:m201`)

**Interfaces:**
- Produces:
  - `PagamentoView.entry_amount`, `PagamentoView.payee_name` e `paid_filtered_total`;
  - `RecebimentoView.entry_amount` e `received_filtered_total`;
  - as opções `quem`, `supplier_id` e `customer_id`.

- [ ] **Teste primeiro (`m201`):**
  - os itens 1, 2, 4 e 5 da Review Focus;
  - `supplier_id` exato não traz outro fornecedor de nome parecido;
  - no A receber, `quem` acha o cliente e o nome de Outros do título, e `entry_amount` é o valor do título;
  - sem filtro, `paid_items` e `summary` iguais aos de antes (mesma contagem e mesmo total);
  - isolamento.
- [ ] Rodar o teste e ver falhar. Implementar. Rodar `m201`, `m197` e `m195`.
- [ ] Commit: `Empório: pagos e recebidos filtram por quem recebeu, com o valor da conta`.

### Task 5: A consulta na tela (C164)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/pagos-lista.tsx`, `src/app/(dashboard)/emporio/_components/recebidos-lista.tsx`
- Modify: `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`, `src/app/(dashboard)/emporio/financeiro/receber/page.tsx` (ler e repassar `quem`)

**Interfaces:**
- Consumes: Task 4.

- [ ] Fazer conforme a C164. O campo de busca é um formulário GET que mantém os demais parâmetros (empresa, loja, período, `ver`). O selo "Agendado" e o link da conta (Onda 1) continuam.
- [ ] Rodar `npx tsc --noEmit` e `npm run check`.
- [ ] Commit: `Empório: buscar o que foi pago ou recebido por fornecedor, cliente ou pessoa`.

### Task 6: Formulários e "Mudar destinatário" (C165)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/conta-avulsa-form.tsx`, `lancamento-direto-form.tsx`, `despesa-fixa-form.tsx`
- Create: `src/app/(dashboard)/emporio/_components/mudar-destinatario-form.tsx`
- Modify: `src/app/(dashboard)/emporio/financeiro/lancamentos/[id]/page.tsx`

**Interfaces:**
- Consumes: Task 2 (entrada da despesa fixa) e Task 3 (`PATCH .../payee`).

- [ ] Fazer conforme a C165. Toda recusa da C160 e da C162 aparece no campo: é a conferência 15, `error=` no `<Field>`.
- [ ] Rodar `npx tsc --noEmit` e `npm run check`.
- [ ] Commit: `Empório: destinatário nos formulários e mudar o destinatário no detalhe da conta`.

### Task 7: Contas pagas na ficha do fornecedor (C166)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/fornecedores/[id]/page.tsx`
- Create: `src/app/(dashboard)/emporio/fornecedores/_components/contas-pagas-do-fornecedor.tsx` (pode reaproveitar `pagos-lista.tsx`)

**Interfaces:**
- Consumes: Task 4 (`supplier_id`).

- [ ] Fazer conforme a C166, reaproveitando a lista da Task 5 em vez de duplicá-la.
- [ ] Rodar `npx tsc --noEmit` e `npm run check`.
- [ ] Commit: `Empório: a ficha do fornecedor mostra as contas pagas`.

### Task 8: Manual, prova viva e figuras

**Agente:** `prova-viva`.

**Files:**
- Modify: o Manual do A pagar, do A receber e de Fornecedores (`manual/_conteudo/partes-tarefa-*.tsx`). Entram palavras de busca: "contas pagas", "pesquisar fornecedor" e "folha".
- Create: `scripts/navegador/emporio-consulta-pagos.py` e o cenário dele.
- Test: `scripts/m202-emporio-busca-do-manual-onda2.test.ts` (`test:m202`): "contas pagas" acha `a-pagar`, e "folha" acha `a-pagar`.

- [ ] O roteiro prova:
  - o item 1 da Review Focus, de ponta a ponta pela tela;
  - a busca sem acento;
  - "Sem destinatário" e o "Mudar destinatário";
  - a seção da ficha do fornecedor;
  - o "Nenhum" sumido da conta avulsa.

  Ele nasce provado nos dois sentidos.
- [ ] Rodar os roteiros que já existem e tocam essas telas: `emporio-ajustes-financeiro`, `emporio-titulos-e-previsao` e `emporio-centros-e-titulos`, mais qualquer outro que crie conta avulsa ou despesa fixa (`grep -l "avulsa\|fixa" scripts/navegador/*.py`). Esperado: verdes.
- [ ] Refazer as figuras do Manual que mostram as telas mudadas (`FIGURAS=<ids>`).
- [ ] Commit: `Roteiro e Manual: consulta de pagos e recebidos, Onda 2`.

## Encerramento

1. `npm run test:all` com as URLs locais. As que falham IGUAL antes da onda (`m155` e `m164`, dívida 5.52) não contam.
2. O juiz (`prova-juiz`, sonnet) julga o range.
3. A dívida recebe o que ficou de fora.
4. Atualizar o handoff.
5. Pedir o merge ao usuário.
6. Antes do push na `main`, a migração vai ao Neon com ensaio em ROLLBACK e a autorização do usuário.
