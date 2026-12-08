# Ajustes do financeiro, Onda 4: sangria para o banco, Financeiro confirma, gaveta para gaveta

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a sangria pode ir para a gerência ou para uma conta bancária, o Financeiro também confirma a sangria e o malote, e o dinheiro passa de uma gaveta para outra gaveta da mesma empresa sem passar pela gerência.

**Architecture:**
- A sangria continua sendo uma `CashHandover`: sai da gaveta na hora e fica pendente. A entrega ganha um destino opcional, `bank_account_id`. Na confirmação, a entrada vai para a conta bancária em vez da gerência.
- A confirmação (`confirmarEntregaAction`) passa a aceitar quem tem a permissão `dinheiro` (o Financeiro e quem cuida das contas), além do gestor da loja. Vale para a sangria e para o malote.
- A transferência entre gavetas é uma `CashTransfer` cujas duas pontas são gavetas: `from_establishment_id` e `to_establishment_id`, mais o caixa numerado de cada lado em colunas novas. Ela grava na hora, com os dois turnos abertos. O saldo continua sendo a soma dos movimentos (invariante 2).

**Tech Stack:** Next.js 16, Prisma 7, Postgres, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (B4; Q450, Q460 a Q463).

## Decisões do controlador (C176 a C184)

- **C176 (schema).** Uma migração:
  - `CashHandover.bank_account_id String?`, com relação para `BankAccount` (`onDelete: Restrict`) e `@@index([tenant_id, bank_account_id])`;
  - `CashTransfer.from_cash_register_id String?` e `CashTransfer.to_cash_register_id String?`, com relação para `CashRegister` (`onDelete: Restrict`). Os CHECKs `CashTransfer_exactly_one_from/to` não mudam: a gaveta já é um dos três lugares (`from_establishment_id`, `to_establishment_id`);
  - os dois índices parciais NÃO entram no SQL.
- **C177 (sangria com destino, Q450 item 2).** `sangriaAction` (`emporio-turno.ts` ~475) aceita `bank_account_id?: string | null`.
  - Sem ele, nada muda (vai para a gerência).
  - Com ele, a conta precisa existir, estar ativa (`archived_at` nulo) e ser da mesma empresa da loja do turno. Recusas:
    - conta não achada: 404, `field: "bank_account_id"`;
    - conta arquivada: "Esta conta está arquivada: escolha outra." (422, `bank_account_id`);
    - outra empresa: "A conta é de outra empresa: escolha uma conta da empresa desta loja." (409, `EMPRESAS_DIFERENTES`, `bank_account_id`).
  - A repetição pela mesma chave devolve a mesma entrega, com o mesmo destino.
  - O Histórico diz o destino: "... do Caixa N da <loja> para a conta <nome>". Sem conta, a frase de hoje.
  - `EntregaView` ganha `bank_account_id: string | null` e `bank_account_name: string | null`.
  - Rota: `POST /api/v1/emporio/cash/sessions/[id]/withdrawals` aceita `bank_account_id` (aditivo).
- **C178 (confirmar no banco, Q460).** `confirmarEntregaAction` (`emporio-turno.ts` ~694): na entrega com `bank_account_id`, a entrada (`direction: "entrada"`, `origin: "sangria"`) vai para `bank_account_id`, e não para `manager_establishment_id`.
  - A diferença (falta ou sobra) vira a mesma conta `CATEGORIA_DIFERENCA_CAIXA` de hoje.
  - O resto da confirmação não muda: valor recebido, motivo obrigatório quando há diferença, a corrida de duas confirmações (só uma grava) e o Histórico. O Histórico diz "na conta <nome>" quando há conta.
- **C179 (Financeiro confirma, Q450 item 1 e Q463).**
  - `confirmarEntregaAction` troca `exigir(db, ator, "gestor_da_loja", ...)` por `exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "confirmar o dinheiro recebido", loja)`. Vale para a sangria e para o malote.
  - `listarEntregasAction` (~815) também passa a aceitar `dinheiro`. Quem tem `dinheiro` vê as entregas de todas as lojas visíveis, e o gestor continua vendo só as lojas dele.
  - O papel `caixa` continua sem confirmar nada.
  - Se a tela de Início avisa as entregas pendentes só na coluna do gestor, o aviso passa a aparecer também na coluna `dinheiro` (`src/lib/emporio/inicio.ts`). O relato diz o que achou.
- **C180 (gaveta para gaveta, servidor, Q461 e Q462).**
  - Action nova `transferirEntreGavetasAction(db, ator, sessionId, input: { operation_key: string; to_session_id: string; amount: number; notes?: string | null })` em `emporio-turno.ts`, que devolve a `TransferenciaView` de hoje.
  - Origem: o turno `sessionId`, aberto. Destino: o turno `to_session_id`, aberto, de outro caixa, numa loja ativa da mesma empresa da loja de origem (pode ser a mesma loja).
  - Permissão: a mesma da sangria na origem (quem abriu o turno de origem, ou o gestor da loja de origem; na loja sem papel `caixa`, qualquer vendedor da loja). Não é preciso ver a loja de destino.
  - Grava, numa transação serializável:
    - uma `CashTransfer` com `from_establishment_id`, `from_cash_register_id`, `to_establishment_id` e `to_cash_register_id`;
    - a saída e a entrada (`origin: "transferencia"`), cada uma com `establishment_id`, `cash_register_id` e `cash_session_id` do seu lado.
  - Recusas:
    - valor zero ou negativo: "O valor da transferência deve ser maior que zero." (422, `amount`);
    - mais do que a gaveta de origem tem: a recusa `SEM_DINHEIRO("amount")` de hoje;
    - turno de origem encerrado: `TURNO_ENCERRADO()`;
    - o mesmo caixa: "Escolha outra gaveta." (422, `to_session_id`);
    - turno de destino não achado ou encerrado: "A gaveta de destino não está com o turno aberto." (422, `to_session_id`);
    - outra empresa: "A gaveta de destino é de outra empresa." (409, `EMPRESAS_DIFERENTES`, `to_session_id`).
  - A repetição pela mesma chave devolve a mesma transferência.
  - Histórico novo: `caixa.transferir_gaveta`, na loja de origem: "Passou R$ X do Caixa N da <loja> para o Caixa M da <loja>".
  - Leitura nova: `listarGavetasDeDestinoAction(db, ator, sessionId)` devolve os turnos abertos dos outros caixas das lojas da mesma empresa. Cada item tem `session_id`, `establishment_id`, `establishment_name` e `register_number`.
  - Rotas: `POST /api/v1/emporio/cash/sessions/[id]/drawer-transfers` e `GET /api/v1/emporio/cash/sessions/[id]/drawer-targets`, finas.
  - `resolverPonta` e a rota `cash/transfers` de hoje continuam recusando a gaveta (`GAVETA_NAO_TRANSFERE`).
  - `estornarTransferenciaAction` recusa a transferência entre gavetas: "A transferência entre gavetas não tem estorno: transfira de volta." (422).
  - `listarTransferenciasAction` mostra as duas gavetas pelo nome ("Caixa N da <loja>").
- **C181 (relatório do turno).** `emporio-relatorio-turno.ts` mostra as transferências entre gavetas do turno, enviadas e recebidas, com o valor e a outra gaveta. Assim a conta do encerramento fecha para o operador. O "esperado na gaveta" já vem da soma dos movimentos e não muda.
- **C182 (tela da sangria e das entregas).**
  - No painel da sangria, campo "Para onde vai", com "Gerência da loja" (padrão) e as contas bancárias ativas da empresa da loja. As contas vêm de `listarContasDaLojaAction`. A recusa aparece no campo `bank_account_id`.
  - Na lista de entregas a confirmar, a coluna "Destino": "Gerência" ou o nome da conta. O painel de confirmar diz "Confirme quanto caiu na conta <nome>" quando há conta.
  - O Financeiro vê a lista e o botão Confirmar.
- **C183 (tela da gaveta para gaveta).**
  - No turno aberto, ao lado da Sangria, o botão "Passar para outra gaveta". O painel tem "Para qual gaveta" (lista de `drawer-targets`: "Caixa N da <loja>"), "Valor" e "Observação".
  - As recusas aparecem nos campos `to_session_id` e `amount`.
  - Sem destino aberto: "Nenhuma outra gaveta com o turno aberto nesta empresa." e o envio desligado.
- **C184 (Manual).** O Manual do Caixa e do turno explica:
  - a sangria para a conta bancária;
  - quem confirma (gestor da loja ou Financeiro);
  - a passagem entre gavetas.

  Palavras de busca: "sangria", "depósito", "confirmar sangria", "malote", "passar troco", "outra gaveta", "transferir gaveta".
- **O que NÃO muda:**
  - o malote continua indo para a gerência;
  - a gaveta continua sem transferir pela rota `cash/transfers`;
  - o papel `caixa` não confirma entrega;
  - nenhuma sangria antiga muda de destino.

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado;
  - saldo nunca gravado;
  - regra em `src/lib/actions`;
  - nada de travessão;
  - nada de heredoc com escape;
  - migração antes do push na `main`.
- **Uma migração** (C176), gerada pelo fluxo do `CLAUDE.md` (`migrate diff` com a URL do Docker inline, depois `db:deploy` local). O `npm run test:drift` passa. No Neon, só no merge, com ensaio em ROLLBACK e autorização do usuário.
- Toda action de escrita nova registra no Histórico e declara a guarda do período (`escritaComDataDeHoje()`, como a sangria e a confirmação já fazem). As conferências 15, 16, 19, 20 e 22 do `npm run check` continuam verdes. `npm run check` com 0 falhas.
- Recusas com `field` quando pertencem a um campo, e em português.
- Nenhuma asserção existente muda, salvo a que espera 403 do Financeiro ao confirmar entrega (se existir). O relato cita cada arquivo.
- Subagentes nunca usam `run_in_background`. As URLs locais vão inline. Ninguém toca o Neon nem a conta Da Mata.
- Suítes novas: `test:m206` a `test:m208`, cada uma com a entrada no `package.json`.

## Review Focus

1. **Duas confirmações ao mesmo tempo:** o gestor e o Financeiro confirmam a mesma sangria para o banco ao mesmo tempo, com chaves diferentes. Só uma grava, a outra recebe `JA_CONFIRMADA`, e a conta recebe uma entrada só (Task 2).
2. **Conta errada no destino:** sangria para conta de outra empresa, para conta arquivada ou para id inexistente: recusa no campo `bank_account_id`, e a gaveta não perde nada (Task 2).
3. **Gaveta para gaveta fecha a conta:** depois de passar R$ 50 do Caixa 1 para o Caixa 2, o "esperado na gaveta" do encerramento é 50 a menos no Caixa 1 e 50 a mais no Caixa 2, e o relatório de cada turno mostra a transferência (Task 3).
4. **Destino que fecha no meio:** o turno de destino é encerrado entre a lista e o envio. A recusa diz que a gaveta de destino não está aberta, e nada é gravado (Task 3).
5. **Financeiro sem vínculo de loja:** um usuário Financeiro vê as entregas pendentes de todas as lojas e confirma. Um usuário `caixa` recebe 403 ao confirmar (Task 2).

---

### Task 1: Destino da sangria e caixas da transferência (C176)

**Agente:** `servidor-dados`.

**Files:**
- Modify: `prisma/schema.prisma` (`CashHandover`, `CashTransfer`, e as relações inversas em `BankAccount` e `CashRegister`)
- Create: `prisma/migrations/<timestamp>_sangria_destino_e_gaveta/migration.sql`

- [ ] Mudar o schema e gerar a migração conforme a C176. Tirar do SQL os `DROP INDEX` dos dois índices parciais.
- [ ] Aplicar no Docker com `db:deploy` (URL inline). Rodar `npx prisma generate`, `npm run test:isolation` e `npm run test:drift` (URL inline). Esperado: verdes.
- [ ] Commit (pela sessão principal): `Empório: sangria com destino e transferência entre gavetas (schema)`.

### Task 2: Sangria para o banco e o Financeiro confirma (C177 a C179)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-turno.ts` (`sangriaAction`, `confirmarEntregaAction`, `listarEntregasAction`, `EntregaView`)
- Modify: `src/app/api/v1/emporio/cash/sessions/[id]/withdrawals/route.ts`, `src/lib/emporio/inicio.ts` (se a C179 pedir), `src/app/(public)/docs/api/endpoints.ts`
- Test: `scripts/m206-emporio-sangria-banco-e-financeiro.test.ts` (`test:m206`)

**Interfaces:**
- Produces: `sangriaAction(..., input: { operation_key; amount; notes?; bank_account_id? })`; `EntregaView.bank_account_id` e `bank_account_name`; o Financeiro confirmando e listando.

- [ ] Escrever a `m206` antes, rodar e ver falhar:
  - sangria sem conta: igual a hoje, a entrada da confirmação vai para a gerência;
  - sangria com conta da empresa: a gaveta cai na hora, e a conta não muda antes da confirmação. Ao confirmar R$ 100 de R$ 100, `saldosDasContas` da conta sobe 100, e a gerência não muda;
  - confirmar R$ 95 de R$ 100 sem motivo: recusa no `notes`; com motivo: a conta sobe 95 e nasce a diferença de R$ 5;
  - Review Focus 2: as três recusas de conta, cada uma com o seu `field`, e a gaveta intacta depois de cada uma;
  - Review Focus 1: duas confirmações em paralelo (`Promise.all`), com chaves diferentes. Uma grava, a outra recebe `JA_CONFIRMADA`, e há uma só entrada na conta;
  - Review Focus 5: um usuário Financeiro sem vínculo de loja lista as pendentes de duas lojas e confirma um malote. Um usuário `caixa` recebe 403;
  - a repetição da sangria pela mesma chave devolve a mesma entrega, com o mesmo destino;
  - a rota `withdrawals` aceita `bank_account_id` e devolve o destino.
- [ ] Implementar a C177, a C178 e a C179.
- [ ] Rodar `test:m206`, `test:m92` e `test:m151` (URL inline). Esperado: verdes. Rodar `npm run check` e `npx tsc --noEmit`.
- [ ] Commit: `Empório: sangria para a conta bancária e o Financeiro confirma a entrega`.

### Task 3: Gaveta para gaveta (C180 e C181)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-turno.ts` (`transferirEntreGavetasAction`, `listarGavetasDeDestinoAction`)
- Modify: `src/lib/actions/emporio-caixa.ts` (`estornarTransferenciaAction`, `listarTransferenciasAction`)
- Modify: `src/lib/actions/emporio-relatorio-turno.ts`, `src/lib/emporio/historico.ts`, `src/app/(public)/docs/api/endpoints.ts`
- Create: `src/app/api/v1/emporio/cash/sessions/[id]/drawer-transfers/route.ts`, `src/app/api/v1/emporio/cash/sessions/[id]/drawer-targets/route.ts`
- Test: `scripts/m207-emporio-gaveta-para-gaveta.test.ts` (`test:m207`)

**Interfaces:**
- Consumes: as colunas da Task 1.
- Produces: `transferirEntreGavetasAction`, `listarGavetasDeDestinoAction` e as duas rotas, com a forma da C180.

- [ ] Escrever a `m207` antes, rodar e ver falhar:
  - Review Focus 3: com R$ 200 no Caixa 1 e R$ 0 no Caixa 2, as duas da mesma loja, passar R$ 50. `saldoDoCaixa` dá 150 e 50. O relatório de cada turno mostra a transferência, com a outra gaveta;
  - entre lojas da mesma empresa: passa;
  - entre empresas: `EMPRESAS_DIFERENTES` no `to_session_id`;
  - Review Focus 4: o destino encerrado depois da lista: recusa no `to_session_id`, e nenhum movimento nem `CashTransfer` gravado;
  - o mesmo caixa, o valor maior que a gaveta e o valor zero: cada recusa com o seu `field`;
  - outro operador, sem ser o gestor, na loja com papel `caixa`: recusa como a sangria;
  - `listarGavetasDeDestinoAction` não traz o próprio caixa, turno fechado nem loja de outra empresa;
  - o estorno da transferência entre gavetas recusa com o texto da C180;
  - a repetição pela mesma chave devolve a mesma transferência;
  - as duas rotas respondem e recusam como a action.
- [ ] Implementar a C180 e a C181.
- [ ] Rodar `test:m207`, `test:m92` e a suíte das transferências entre contas (achar pelo nome de `transferirCaixaAction` em `scripts/`). Esperado: verdes. Rodar `npm run check` e `npx tsc --noEmit`.
- [ ] Commit: `Empório: passar dinheiro de uma gaveta para outra, na mesma empresa`.

### Task 4: Telas da sangria, das entregas e da gaveta (C182 e C183)

**Agente:** `tela-pagina`.

**Files:**
- Modify: o painel da sangria do turno, a lista de entregas a confirmar e o painel de confirmar (achar pelos usos de `withdrawals` e `handovers` em `src/app/(dashboard)/emporio/`)
- Create: o painel "Passar para outra gaveta", no mesmo lugar do painel da sangria

- [ ] Implementar a C182 e a C183, com os componentes do kit (painel de escrita, `<Field>` com `error=`, `useAviso()`), dinheiro pelo formatador brasileiro e só tokens. Os textos da C182 e da C183 são literais.
- [ ] Rodar `npx tsc --noEmit`, `npm run check` e `npm run lint` nas pastas tocadas. Se o `next dev` estiver de pé, conferir no Chrome de testes, a 1280 e a 390 px.
- [ ] Commit: `Empório: telas da sangria com destino, do Financeiro confirmando e da passagem entre gavetas`.

### Task 5: Manual, prova viva e figuras

**Agente:** `prova-viva`.

**Files:**
- Modify: o Manual do Caixa e do turno (`manual/_conteudo/*` e `indice.ts`), com as palavras da C184
- Create: `scripts/navegador/emporio-sangria-e-gaveta.py` e o cenário dele
- Test: `scripts/m208-emporio-busca-do-manual-onda4.test.ts` (`test:m208`): "depósito" e "confirmar sangria" acham a parte da sangria, e "outra gaveta" acha a da passagem entre gavetas

- [ ] O roteiro prova pela tela:
  - uma sangria para a conta bancária, confirmada por um usuário Financeiro, com o saldo da conta subindo no Caixa;
  - a recusa de conta de outra empresa aparecendo no campo;
  - a passagem de R$ 50 entre dois caixas abertos, com os dois saldos;
  - a 390 px, o painel da sangria e o da passagem.

  Ele nasce provado nos dois sentidos.
- [ ] Rodar os roteiros que tocam o turno e a sangria: `emporio-turno`, `emporio-f3b`, `emporio-paginacao-listas`. Esperado: verdes.
- [ ] Refazer as figuras do Manual que mostram o painel da sangria e a lista de entregas (`FIGURAS=<ids>`, uma de cada vez).
- [ ] Commit: `Roteiro e Manual: sangria com destino, Financeiro confirma e passagem entre gavetas, Onda 4`.

## Encerramento

1. `npm run test:all` com as URLs locais, sem roteiro rodando ao mesmo tempo. A `m155` (dívida 5.52) não conta.
2. O juiz (`prova-juiz`, sonnet) julga o range.
3. A dívida 5.55 recebe o que ficou de fora.
4. Atualizar o handoff ("em produção após o merge") antes do merge.
5. Pedir ao usuário o ensaio, a migração, o merge e o push.
6. Antes do push na `main`, a migração vai ao Neon com ensaio em ROLLBACK. O ensaio confere que nenhuma linha existente muda (só colunas novas nulas).
