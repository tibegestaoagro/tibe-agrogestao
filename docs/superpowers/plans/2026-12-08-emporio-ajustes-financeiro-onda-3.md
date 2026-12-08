# Ajustes do financeiro, Onda 3: arquivar conta e saldo com agendados

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a equipe arquiva a conta lançada errada (e traz de volta, se precisar) no A pagar e no A receber, e vê, ao lado do saldo de hoje, o saldo que a conta vai ter quando os agendados caírem.

**Architecture:**
- O "Cancelar" de hoje passa a gravar uma marca própria, `FinancialEntry.emporio_archived_at`. A conta arquivada continua `cancelled` por dentro, então nenhuma lista, total ou projeção muda. Só a marca separa o arquivado pela pessoa do cancelado pelo sistema.
- Duas actions novas trazem a conta de volta, e as listas ganham a visão "Arquivadas".
- O saldo com agendados soma ao saldo de hoje os movimentos de data futura e as parcelas futuras do cartão, sem gravar nada (invariante 2).

**Tech Stack:** Next.js 16, Prisma 7, Postgres, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (B1, B2; Q447, Q448, Q456 a Q459).

## Decisões do controlador (C167 a C175)

- **C167 (schema, Q447 e Q459).**
  - `FinancialEntry.emporio_archived_at DateTime?`, com `@@index([tenant_id, emporio_archived_at])`.
  - Uma migração, que também marca as antigas: `UPDATE "FinancialEntry" SET emporio_archived_at = COALESCE(updated_at, created_at) WHERE status = 'cancelled' AND notes LIKE '%Cancelada: %'`. O texto `Cancelada: ` é o que as duas actions de cancelar gravam hoje (`emporio-despesas.ts` ~4276, `emporio-receber.ts` ~308).
  - Os dois índices parciais NÃO entram no SQL.
- **C168 (arquivar = o cancelar de hoje, com a marca).**
  - `cancelarContaAction` (`emporio-despesas.ts` ~4245) e `cancelarContaAReceberAction` (`emporio-receber.ts` ~249) passam a gravar `emporio_archived_at = agora`, junto com o `status: "cancelled"` de hoje.
  - A nota muda de `Cancelada: <motivo>` para `Arquivada: <motivo>`.
  - Todas as recusas, permissões, guarda do período e o `whole_group` ficam como estão.
  - As rotas `payables/[id]/cancel` e `receivables/[id]/cancel` continuam com o mesmo caminho e o mesmo contrato. A resposta ganha `archived_at` (aditivo).
  - As actions mantêm o nome (há 6 suítes que as chamam). O Histórico passa a dizer "Conta arquivada".
- **C169 (voltar para a lista).** Actions novas `desarquivarContaAction(db, ator, entryId)` em `emporio-despesas.ts` e `desarquivarContaAReceberAction(db, ator, entryId)` em `emporio-receber.ts`, com as rotas `POST /api/v1/emporio/payables/[id]/unarchive` e `POST /api/v1/emporio/receivables/[id]/unarchive`.
  - Valem só para conta com `emporio_archived_at` preenchido. Sem a marca: "Esta conta não está arquivada." (422, `ENTRY_NOT_ARCHIVED`). Isso inclui a conta cancelada pelo sistema.
  - Gravam `status: "pending"` e `emporio_archived_at: null`, e acrescentam a nota `Voltou do arquivo.`. Não pedem motivo.
  - A permissão e a guarda do período são as mesmas do arquivar do mesmo lado. Registram no Histórico ("Conta voltou do arquivo").
  - Recusas (422, sem `field`):
    - conta de compra com a compra cancelada (`canceled_at`): "A compra desta conta foi cancelada: a conta não volta.";
    - frete ou Vendeu, Pagou com a venda cancelada: "A venda desta conta foi cancelada: a conta não volta.";
    - mês de despesa fixa que já tem outra conta viva (não cancelada) do mesmo modelo e do mesmo mês: "Este mês da despesa fixa já tem outra conta.".
  - A receber: volta só a parcela pedida. As irmãs do grupo continuam arquivadas.
- **C170 (listas de arquivadas).**
  - `listarContasAPagarAction` aceita `status: "archived"`, que traz `status = cancelled` com `emporio_archived_at` preenchido, da mais recente para a mais antiga. O `cancelled` e o `all` de hoje não mudam.
  - A view de cada conta ganha `archived_at: string | null` e `archive_reason: string | null`. O motivo é lido da última nota `Arquivada: ` ou `Cancelada: `.
  - No A receber: action nova `listarContasAReceberArquivadasAction(db, ator, filtro)` em `emporio-receber.ts`, com o mesmo recorte de loja e empresa do A receber e os mesmos dois campos. Rota: `GET /api/v1/emporio/receivables?view=archived` se a rota de lista aceitar a opção sem quebrar; senão `GET /api/v1/emporio/receivables/archived`. O relato diz qual.
- **C171 (saldo com agendados, servidor; Q448, Q457).**
  - Função nova `agendadosDasContas(db, agora): Promise<Map<string, number>>` em `emporio-caixa.ts`, ao lado de `saldosDasContas`. Em centavos, soma por conta:
    - os `CashMovement` com `occurred_at >= fimDeHojeEmBrasilia(agora)`, entrada positiva e saída negativa;
    - as `CardReceivable` com `canceled_at: null` e `effective_on > hojeEmBrasilia(agora)`, pelo `effective_net`.
  - Não há teto de data: tudo o que é futuro entra.
  - `PosicaoView` ganha `balance_with_scheduled: number | null`: o saldo mais os agendados nas contas bancárias, `null` na gaveta e na gerência. `lerPosicoes` preenche.
  - O extrato de uma conta bancária ganha `balance_with_scheduled` (saldo de hoje mais todos os agendados, independente do período) e `scheduled_card`: as parcelas futuras do cartão dentro do período, uma linha por dia, com `date`, `count` e `amount` (soma do `effective_net`).
  - Os agendados de movimento (`scheduled`) ficam como estão. O saldo de hoje não muda.
- **C172 (tela do arquivar).**
  - No A pagar (`conta-acoes.tsx`) e no A receber (`cancelar-conta-a-receber-form.tsx`), o botão diz "Arquivar".
  - O painel tem o título "Arquivar a conta", o texto "A conta sai da lista e fica em Arquivadas. Dá para trazer de volta." e o botão de envio "Arquivar". O motivo continua obrigatório, com a recusa no campo `reason`.
  - Cada tela ganha o link "Arquivadas", que abre a lista de arquivadas (parâmetro `ver=arquivadas` na URL do A pagar e do A receber). Colunas: Conta, Valor, Vencimento, Arquivada em, Motivo. Cada linha tem o botão "Voltar para a lista", que chama a C169 e mostra a recusa por `useAviso()`.
  - Sem arquivadas: "Nenhuma conta arquivada.".
- **C173 (tela do saldo com agendados, Q456).**
  - Na tabela de posições do Caixa, coluna "Com agendados" ao lado de "Saldo", só nas contas bancárias (traço na gaveta e na gerência). O valor fica em destaque discreto quando é diferente do saldo.
  - No topo do extrato da conta: "Saldo hoje: R$ X · Com agendados: R$ Y", com o (i) "Soma o que já está lançado com data futura e as parcelas do cartão que ainda vão cair."
  - A seção "Agendados" do extrato passa a listar também as linhas do cartão por dia ("Cartão: 3 parcelas").
- **C174 (Manual).**
  - O Manual do A pagar e do A receber troca "Cancelar" por "Arquivar" e explica as Arquivadas, com as palavras de busca "arquivar", "excluir", "apagar" e "lançamento errado".
  - O Manual do Caixa explica o "Com agendados", com as palavras "agendado" e "saldo futuro".
- **C175 (o que NÃO muda).**
  - O lançamento direto continua sem arquivar ("estorne a baixa dele").
  - Conta com pagamento continua exigindo estorno antes.
  - A tesouraria não ganha a coluna.
  - O cancelado pelo sistema não aparece nas Arquivadas.

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado;
  - saldo nunca gravado;
  - regra em `src/lib/actions`;
  - nada de travessão;
  - nada de heredoc com escape;
  - migração antes do push na `main`.
- **Uma migração** (C167), gerada pelo fluxo do `CLAUDE.md` (`migrate diff` com a URL do Docker inline, depois `db:deploy` local). Os dois índices parciais NÃO entram no SQL. O `npm run test:drift` passa. No Neon, só no merge, com ensaio em ROLLBACK e autorização do usuário.
- Recusas com `field` quando pertencem a um campo, e em português. As conferências 15, 16, 19 e 22 do `npm run check` continuam verdes. `npm run check` com 0 falhas.
- Nenhuma asserção existente muda, salvo as que leem a nota `Cancelada: ` ou o texto do botão. O relato cita cada arquivo.
- Subagentes nunca usam `run_in_background`. As URLs locais vão inline. Ninguém toca o Neon nem a conta Da Mata.
- Suítes novas: `test:m203` a `test:m205`, cada uma com a entrada no `package.json`.

## Review Focus

1. **Despesa fixa arquivada não renasce:**
   - arquivar o mês de uma despesa fixa e chamar a geração do mês de novo: nenhuma conta nova nasce;
   - desarquivar: a conta volta pendente;
   - "Recalcular este mês" depois de arquivar e então desarquivar: recusa com "Este mês da despesa fixa já tem outra conta." (Task 2).
2. **Cancelado pelo sistema fica de fora:** a conta cancelada por "Recalcular este mês" (ou por venda cancelada) não aparece em `status: "archived"`, e o desarquivar dela recusa com `ENTRY_NOT_ARCHIVED` (Task 2).
3. **Compra cancelada depois:** a conta de uma compra é arquivada, depois a compra é cancelada, e o desarquivar recusa (Task 2).
4. **O dia vira:**
   - saída agendada para amanhã de R$ 100 e parcela de cartão de R$ 50 para depois de amanhã: o saldo de hoje fica igual e o "com agendados" dá o saldo − 100 + 50;
   - com `agora` + 1 dia, os R$ 100 entram no saldo e o "com agendados" não muda;
   - parcela de cartão cancelada não entra (Task 3).
5. **A antiga vira arquivada:** uma conta com a nota `Cancelada: lançada em dobro`, criada antes da migração, aparece nas Arquivadas com o motivo "lançada em dobro" e volta para a lista (Task 1 e Task 2).

---

### Task 1: Marca de arquivada (C167)

**Agente:** `servidor-dados`.

**Files:**
- Modify: `prisma/schema.prisma` (`FinancialEntry`)
- Create: `prisma/migrations/<timestamp>_conta_arquivada/migration.sql`

- [ ] Mudar o schema e escrever a migração conforme a C167. O `UPDATE` vai depois do `ALTER`, no mesmo arquivo.
- [ ] Provar o `UPDATE` no Docker:
  - antes de aplicar, criar à mão no banco local uma conta `cancelled` com a nota `Cancelada: teste` e outra `cancelled` com a nota `Rateio passou a automático`;
  - aplicar com `db:deploy` (URL inline);
  - conferir por SQL que só a primeira ganhou `emporio_archived_at`;
  - apagar as duas.
- [ ] Rodar `npx prisma generate`, `npm run test:isolation` e `npm run test:drift` (URL inline). Esperado: verdes.
- [ ] Commit (pela sessão principal): `Empório: a conta ganha a marca de arquivada (schema)`.

### Task 2: Arquivar e voltar para a lista (C168 a C170)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-despesas.ts` (`cancelarContaAction`, `desarquivarContaAction`, `listarContasAPagarAction`, view da conta)
- Modify: `src/lib/actions/emporio-receber.ts` (`cancelarContaAReceberAction`, `desarquivarContaAReceberAction`, `listarContasAReceberArquivadasAction`)
- Create: `src/app/api/v1/emporio/payables/[id]/unarchive/route.ts`, `src/app/api/v1/emporio/receivables/[id]/unarchive/route.ts` e a rota de lista das arquivadas do A receber (C170)
- Modify: `src/lib/emporio/historico.ts` (rótulos), `src/app/(public)/docs/api/endpoints.ts`
- Test: `scripts/m203-emporio-arquivar-conta.test.ts` (`test:m203`)

**Interfaces:**
- Produces:
  - `POST .../payables/[id]/unarchive` e `POST .../receivables/[id]/unarchive`, que devolvem a view da conta;
  - `status: "archived"` no A pagar;
  - a lista de arquivadas do A receber;
  - `archived_at` e `archive_reason` nas views.

- [ ] **Teste primeiro (`m203`):**
  - os itens 1, 2, 3 e 5 da Review Focus (o 5 com a nota escrita direto no banco local, simulando a conta antiga);
  - arquivar conta avulsa a pagar: a conta some da lista padrão, aparece em `archived` com o motivo, e o desarquivar devolve `pending` e a tira de `archived`;
  - A receber: arquivar com `whole_group` e desarquivar uma parcela; só ela volta;
  - desarquivar conta não arquivada: 422 `ENTRY_NOT_ARCHIVED`;
  - permissão: o papel que não pode arquivar recebe 403 no desarquivar;
  - mês fechado: o desarquivar recusa como o arquivar recusa;
  - Histórico com os dois rótulos;
  - isolamento: a conta de outro tenant dá 404.
- [ ] Rodar o teste e ver falhar. Implementar. Rodar `m203`, as 6 suítes que chamam as actions de cancelar (`m107`, `m141`, `m144`, `m145`, `m168`, `m175`), `npm run test:docs-api` e `npm run check`.
- [ ] Commit: `Empório: arquivar a conta e trazer de volta, no A pagar e no A receber`.

### Task 3: Saldo com agendados no servidor (C171)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-caixa.ts` (`agendadosDasContas`)
- Modify: `src/lib/actions/emporio-financeiro.ts` (`PosicaoView`, `lerPosicoes`, a view e a montagem do extrato de uma conta)
- Modify: `src/app/(public)/docs/api/endpoints.ts`
- Test: `scripts/m204-emporio-saldo-com-agendados.test.ts` (`test:m204`)

**Interfaces:**
- Produces:
  - `PosicaoView.balance_with_scheduled`;
  - no extrato de conta, `balance_with_scheduled` e `scheduled_card: { date: string; count: number; amount: number }[]`.

- [ ] **Teste primeiro (`m204`):**
  - o item 4 da Review Focus (com `agora` passado às funções);
  - entrada agendada soma e saída agendada subtrai;
  - a gaveta e a gerência têm `balance_with_scheduled: null`;
  - o extrato da conta tem o mesmo `balance_with_scheduled` da posição, mesmo com o período terminando hoje;
  - `scheduled_card` agrupa por dia dentro do período;
  - o saldo de hoje é igual ao de antes da mudança, na mesma conta;
  - isolamento.
- [ ] Rodar o teste e ver falhar. Implementar. Rodar `m204`, as suítes do extrato e das posições (`grep -l "lerPosicoes\|lerExtratoDaConta\|saldosDasContas" scripts/m*.test.ts`), `npm run test:docs-api` e `npm run check`.
- [ ] Commit: `Empório: saldo com agendados, somando baixas futuras e parcelas do cartão`.

### Task 4: Arquivar na tela (C172)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/conta-acoes.tsx`, `src/app/(dashboard)/emporio/_components/cancelar-conta-a-receber-form.tsx`, `src/app/(dashboard)/emporio/_components/contas-a-pagar.tsx`, `src/app/(dashboard)/emporio/_components/financeiro-receber.tsx`
- Modify: `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`, `src/app/(dashboard)/emporio/financeiro/receber/page.tsx` (ler `ver=arquivadas`)
- Create: `src/app/(dashboard)/emporio/_components/contas-arquivadas.tsx` (uma lista que serve aos dois lados, por props) e `voltar-do-arquivo-botao.tsx`

**Interfaces:**
- Consumes: Task 2.

- [ ] Fazer conforme a C172. Os filtros de loja, empresa e período da página continuam valendo na visão Arquivadas.
- [ ] Rodar `npx tsc --noEmit` e `npm run check`.
- [ ] Commit: `Empório: botão Arquivar e lista de arquivadas no A pagar e no A receber`.

### Task 5: Saldo com agendados na tela (C173)

**Agente:** `tela-pagina`.

**Files:**
- Modify: a tabela de posições do Caixa (`PosicoesTabela`; `grep -rn "PosicoesTabela" src/app`) e `src/app/(dashboard)/emporio/_components/financeiro-extrato.tsx`

**Interfaces:**
- Consumes: Task 3.

- [ ] Fazer conforme a C173. A 390 px a coluna nova não pode estourar a página (a `Table` do kit rola na horizontal).
- [ ] Rodar `npx tsc --noEmit` e `npm run check`.
- [ ] Commit: `Empório: Com agendados no Caixa e no extrato da conta`.

### Task 6: Manual, prova viva e figuras

**Agente:** `prova-viva`.

**Files:**
- Modify: o Manual do A pagar, do A receber e do Caixa (`manual/_conteudo/*`), com as palavras da C174
- Create: `scripts/navegador/emporio-arquivar-e-agendados.py` e o cenário dele
- Test: `scripts/m205-emporio-busca-do-manual-onda3.test.ts` (`test:m205`): "excluir" e "arquivar" acham `a-pagar`; "agendado" acha `caixa`

- [ ] O roteiro prova pela tela:
  - arquivar uma conta a pagar com motivo, achá-la em Arquivadas e trazê-la de volta;
  - a mesma coisa no A receber;
  - a recusa do item 3 da Review Focus aparece em aviso;
  - o "Com agendados" no Caixa e no extrato, com um pagamento agendado e uma parcela de cartão futura no cenário;
  - a 390 px, as duas telas.

  Ele nasce provado nos dois sentidos.
- [ ] Rodar os roteiros que tocam essas telas: `emporio-ajustes-financeiro`, `emporio-consulta-pagos`, `emporio-conta-avulsa-smoke`, e os que clicam em "Cancelar" (`grep -l "Cancelar" scripts/navegador/*.py`). Ajustar o texto para "Arquivar" onde for o botão da conta. Esperado: verdes.
- [ ] Refazer as figuras do Manual que mostram o botão Cancelar da conta, as posições do Caixa e o extrato (`FIGURAS=<ids>`).
- [ ] Commit: `Roteiro e Manual: arquivar conta e saldo com agendados, Onda 3`.

## Encerramento

1. `npm run test:all` com as URLs locais. A `m155` (dívida 5.52) não conta.
2. O juiz (`prova-juiz`, sonnet) julga o range.
3. A dívida 5.54 recebe o que ficou de fora.
4. Atualizar o handoff ("em produção após o merge") antes do merge.
5. Pedir ao usuário o merge e a migração.
6. Antes do push na `main`, a migração vai ao Neon com ensaio em ROLLBACK e a autorização do usuário. O ensaio confere que só a conta avulsa da Da Mata com `Cancelada:` ganha a marca.
