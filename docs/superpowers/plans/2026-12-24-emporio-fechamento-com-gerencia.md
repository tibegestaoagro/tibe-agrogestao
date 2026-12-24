# Empório: fechamento com a gerência e saldo no dia: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o resumo do fechamento do mês mostra o dinheiro com a gerência de cada loja, e nenhuma saída com data passada deixa a gaveta ou a gerência negativa no fim de um dia.

**Architecture:** o fechamento passa a chamar o extrato da gerência, que já existe. Uma função nova, `piorSaldoDesde`, devolve o pior saldo de fim de dia desde a data informada, e as cinco conferências de saldo que aceitam data passam a usá-la. Sem migração.

**Tech Stack:** Next.js 16, TypeScript, Prisma 7, suítes `tsx` contra o Postgres local, roteiros de navegador em Python.

**Spec:** [2026-12-24-emporio-fechamento-com-gerencia-design.md](../specs/2026-12-24-emporio-fechamento-com-gerencia-design.md) (Q587 a Q591). Em conflito, o desenho vence o plano.

## Global Constraints

- **Sem migração.** Se uma tarefa parecer pedir coluna nova, pare e relate.
- Invariantes do `CLAUDE.md`: `tenant_id` nunca vem do client; saldo nunca gravado; nunca travessão (U+2014); nunca conteúdo com escape por heredoc (use Write e Edit); regra de negócio em `src/lib/actions`.
- **Subagente não commita.** Deixa a mudança no working tree e relata os arquivos. A sessão principal commita, uma tarefa por vez.
- Banco sempre local, com a URL inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- O repositório é público: nenhum dado da cliente em código, teste ou documento.
- A recusa de saldo não muda de código, status nem campo: `INSUFFICIENT_CASH`, 409, o mesmo `field` de hoje em cada lugar.
- Com a data de hoje (ou sem data), toda frase e todo resultado ficam idênticos aos de hoje.
- Dia é dia de Brasília: `diaIsoEmBrasilia` de `src/lib/dia-calendario.ts`.
- Dinheiro em frase: `brl(centavos / 100)`, como as frases vizinhas já fazem. Dia em frase: `DD/MM`.
- Branch: `emporio-fechamento-com-gerencia` (da `main` `60dac3c7`). Merge, push na `main` e deploy só com autorização do usuário na conversa.

## Review Focus

1. **Pagamento "de hoje" mandado com hora anterior à entrada do dinheiro.** Quem paga hoje com dinheiro que entrou hoje tem de passar, mesmo que o `paid_at` seja de madrugada. Teste na T3, seção 2, caso e.
2. **O pior dia fica no meio do caminho.** O dia informado tinha saldo, mas um dia depois o dinheiro já tinha saído. Tem de recusar e dizer o dia do meio. T3, seção 2, caso c.
3. **Crédito do franqueado e comissão pagos pela gaveta com data passada.** Usam a mesma função, por outra action. T3, seção 4.
4. **Mês fechado antes desta entrega.** O retrato antigo não tem a gerência; listar e reabrir continuam funcionando. T3, seção 1, caso f.
5. **Gerência de loja de outra empresa.** Não pode aparecer no resumo da empresa que está fechando. T3, seção 1, caso d.

## Ondas

| onda | tarefas | por quê juntas |
|---|---|---|
| 1 | T1, T2, T3 | arquivos disjuntos; a suíte nasce do desenho, sem ler a implementação |
| 2 | T4 | a tela depende do tipo da T1 |
| 3 | T5 | os roteiros dependem da tela e das frases da T2 |
| 4 | T6 | fechamento da entrega, na sessão principal |

---

### Task 1: o fechamento chama o extrato da gerência

**Agente:** `servidor-acao` (sonnet). **Depende-de:** nenhuma.

**Files:**
- Modify: `src/lib/actions/emporio-fechamentos.ts` (tipo `LugarDoRetrato`, linha 27; `montarRetrato`, linhas 88 a 175)
- Modify: `src/app/(public)/docs/api/endpoints.ts` (a entrada de `GET /api/v1/emporio/finance/period-closes/preview`, perto da linha 1755)

**Interfaces:**
- Consumes: `lerExtratoAction(db, ator, { lugar: { kind: "gerencia", id: <loja> }, de, ate, company_id })`, de `emporio-financeiro.ts`. Já existe e já é usado ali para conta e gaveta.
- Produces: `LugarDoRetrato.kind` passa a ser `"conta" | "gaveta" | "gerencia"`. Para a gerência, `id` e `name` são os da loja.

- [ ] **Step 1:** em `LugarDoRetrato`, acrescentar `"gerencia"` ao `kind`.
- [ ] **Step 2:** em `montarRetrato`, depois do laço das gavetas, um laço igual para a gerência de cada loja da empresa: mesma chamada, com `kind: "gerencia"`; mesma regra de omissão (pula quando saldo inicial, saldo final e linhas são zero); `places.push({ kind: "gerencia", ... })`. As gerências entram **depois** de todas as gavetas (Q587). As pendências não mudam.
- [ ] **Step 3:** atualizar o comentário C110 da função para citar a gerência.
- [ ] **Step 4:** em `endpoints.ts`, na descrição da prévia, dizer que `summary.places` traz conta, gaveta e gerência (`kind: "gerencia"`, com `id` e `name` da loja), nessa ordem.
- [ ] **Step 5:** rodar `npx tsc --noEmit` e `npm run test:docs-api`. Esperado: o `tsc` pode acusar **só** `fechar-mes-form.tsx` se o tipo estreitar algo lá (é da T4); nenhum outro erro. `test:docs-api` verde.
- [ ] **Step 6:** relatar os arquivos tocados. Não commitar.

### Task 2: o pior saldo desde a data, e as cinco conferências

**Agente:** `servidor-acao` (**opus**: é regra de dinheiro). **Depende-de:** nenhuma.

**Files:**
- Modify: `src/lib/actions/emporio-caixa.ts` (função nova ao lado de `saldoDosMovimentos`, linha 1603; conferência da transferência saindo da gerência, linha 4130)
- Modify: `src/lib/actions/emporio-despesas.ts` (`executarPagamentoDeContas`, linhas 3528 a 3553)
- Modify: `src/lib/actions/emporio-compras.ts` (`gravarCompraNaTx`, linhas 705 a 716)
- Modify: `src/lib/actions/emporio-franqueados.ts` (linha 460)
- Modify: `src/lib/actions/emporio-vendedores.ts` (linha 543)

**Interfaces:**
- Produces, em `emporio-caixa.ts`:

```ts
export type PiorSaldo = { saldoCent: number; dia: string | null };

/** Q589: o pior saldo de fim de dia de um lugar, do dia de `desde` (Brasília) até hoje, comparado com o total. */
export async function piorSaldoDesde(
  db: TenantPrismaClient,
  where: { cash_register_id: string } | { manager_establishment_id: string },
  desde: Date,
): Promise<PiorSaldo>;
```

Contrato de `piorSaldoDesde`:
- `total` é o que `saldoDosMovimentos(db, where)` devolve hoje (todos os movimentos do lugar).
- Os candidatos são o saldo ao **fim** de cada dia de Brasília, do dia de `desde` até hoje, inclusive (o saldo ao fim de um dia soma tudo o que ocorreu até o último instante daquele dia), e o `total`.
- `saldoCent` é o menor candidato.
- `dia` é o dia ISO (`AAAA-MM-DD`) do **primeiro** dia cujo saldo de fim é esse menor valor, **só** quando esse valor é estritamente menor que o `total`. Senão `dia` é `null` e `saldoCent` é o `total`.
- Se o dia de `desde` é depois de hoje, devolve `{ saldoCent: total, dia: null }`.
- Não carregue o histórico inteiro do lugar: o saldo anterior ao dia de `desde` vem agregado; só os movimentos do dia de `desde` em diante vêm em linhas.

- [ ] **Step 1:** implementar `piorSaldoDesde` com esse contrato.
- [ ] **Step 2:** nas cinco conferências, trocar a leitura do saldo por `piorSaldoDesde(leitor, <lugar>, <instante>)`, onde `<instante>` é o mesmo que a action grava no `occurred_at` do movimento de saída: `pagoEm` no pagar contas (gaveta por `cash_register_id` do turno, gerência por `manager_establishment_id`); a data do pagamento à vista em `gravarCompraNaTx`; `quando` no franqueado e no vendedor; `p.instante ?? new Date()` na transferência. A comparação passa a ser `pior.saldoCent < valor`.
- [ ] **Step 3:** a frase (Q590). Com `pior.dia === null`, a frase de hoje, **sem mudar um caractere**. Com `pior.dia` preenchido, com `DD/MM` do dia:

| onde | frase |
|---|---|
| pagar contas, gaveta | `Em 20/12 havia R$ 150,00 na gaveta, e as contas somam R$ 200,00.` |
| pagar contas, gerência | `Em 20/12 havia R$ 150,00 com a <nomeDoLugar>, e as contas somam R$ 200,00.` (o mesmo `nomeDoLugar(tx, o)` da frase de hoje) |
| compra paga no lançamento | `Em 20/12 havia R$ 150,00 na gaveta, e a parte paga da compra é R$ 200,00.` |
| franqueado e vendedor | `Em 20/12 havia R$ 150,00 na gaveta, e o pagamento é R$ 200,00.` |
| transferência da gerência | `Em 20/12 havia R$ 150,00 na origem, e a transferência pede R$ 200,00.` |

- [ ] **Step 4:** não mexer nos estornos (`emporio-estornos.ts`, `emporio-caixa.ts` linha 4576) nem em `emporio-turno.ts`: a data ali é sempre agora.
- [ ] **Step 5:** rodar `npx tsc --noEmit`, `npm run lint` e as suítes vizinhas, juntas numa chamada só: `test:m272` (pagar pela gerência), `test:m261` (compra à vista) e a suíte de pagar contas pela gaveta que o `grep -l "INSUFFICIENT_CASH" scripts/m*.test.ts` apontar. Esperado: todas verdes, sem mudar nenhuma.
- [ ] **Step 6:** relatar os arquivos tocados. Não commitar.

### Task 3: as duas suítes, escritas do desenho

**Agente:** `prova-suite` (sonnet). **Depende-de:** nenhuma. **Não leia a implementação das T1 e T2:** escreva das seções 4 do desenho e deste texto.

**Files:**
- Create: `scripts/m273-emporio-fechamento-com-gerencia.test.ts`
- Create: `scripts/m274-emporio-saldo-no-dia.test.ts`
- Modify: `package.json` (`test:m273`, `test:m274`)

Siga o molde de `scripts/m173-emporio-fechamento-guarda.test.ts` (prévia e fechamento pela rota) e de `scripts/m272-emporio-pagar-pela-gerencia.test.ts` (pagar pela rota `POST /api/v1/emporio/payables/pay`). Movimento com data passada se planta direto no banco, pelo client escopado, como essas suítes já fazem para montar saldo.

**M273, pela rota `GET /api/v1/emporio/finance/period-closes/preview` do mês passado:**
- a. Loja L1 com a gerência recebendo R$ 500,00 no dia 10 e pagando R$ 200,00 no dia 15: `places` tem `{ kind: "gerencia", id: L1, name: <nome da L1>, opening_balance: 0, inflow: 500, outflow: 200, closing_balance: 300 }`.
- b. A gaveta da L1, com movimento próprio de R$ 80,00, segue em linha separada (`kind: "gaveta"`), e os R$ 500,00 da gerência não entram nela.
- c. Loja L2 sem nada com a gerência: não tem lugar `gerencia`. Loja L3 com R$ 100,00 na gerência desde dois meses atrás e sem movimento no mês: aparece com `opening_balance` 100, `inflow` 0, `outflow` 0, `closing_balance` 100.
- d. Loja de outra empresa da mesma conta, com dinheiro na gerência: não aparece na prévia da primeira empresa.
- e. Ordem: todo `conta` vem antes de todo `gaveta`, e todo `gaveta` antes de todo `gerencia`.
- f. Fechar o mês grava o `snapshot` com o lugar `gerencia`. Um fechamento plantado com `snapshot` antigo (só `conta` e `gaveta`) continua listado por `GET /api/v1/emporio/finance/period-closes` e reabre com 200.

**M274, seção 1, `piorSaldoDesde` chamada direto** (lugar: gerência de uma loja; D é hoje):
- a. Entradas de R$ 100,00 em D-5 e R$ 400,00 em D-2. `desde` em D-5: `{ saldoCent: 10000, dia: <D-5> }`. `desde` em D-2: `{ saldoCent: 50000, dia: null }`.
- b. Entrada de R$ 300,00 em D-5, saída de R$ 250,00 em D-3, entrada de R$ 400,00 em D-1. `desde` em D-5: `{ saldoCent: 5000, dia: <D-3> }`.
- c. `desde` amanhã: `{ saldoCent: <total>, dia: null }`.
- d. Lugar sem movimento: `{ saldoCent: 0, dia: null }`.

**Seção 2, pagar contas pela gerência, pela rota** (mesmo cenário da 1a: R$ 100,00 em D-5, R$ 400,00 em D-2):
- a. Pagar R$ 200,00 com `paid_at` em D-5 ao meio-dia de Brasília: 409, `INSUFFICIENT_CASH`, a mensagem contém `Em <DD/MM de D-5> havia R$ 100,00` e `as contas somam R$ 200,00`; a conta continua aberta e o saldo da gerência continua R$ 500,00.
- b. O mesmo pagamento com `paid_at` em D-2: 200, e o saldo da gerência vai a R$ 300,00.
- c. Cenário da 1b, pagar R$ 200,00 com `paid_at` em D-5: 409, e a mensagem contém `Em <DD/MM de D-3> havia R$ 50,00`.
- d. Sem `paid_at`, valor acima do total: 409 com a frase de hoje (começa com `Saldo insuficiente com a`), sem `Em `.
- e. Gerência zerada até hoje; entrada de R$ 300,00 plantada com `occurred_at` de agora; pagar R$ 200,00 com `paid_at` de hoje à 00:00:01 de Brasília: **200**. É o caso que separa "fim do dia" de "instante".

**Seção 3, pela gaveta, com o caixa aberto:** entrada de R$ 100,00 em D-5 e R$ 400,00 em D-2 no caixa.
- a. Pagar conta de R$ 200,00 com `paid_at` em D-5: 409, mensagem com `Em <DD/MM de D-5> havia R$ 100,00 na gaveta` e `as contas somam R$ 200,00`.
- b. Compra com R$ 200,00 pagos no lançamento pela gaveta, com a data que a compra grava no movimento da gaveta em D-5: 409, mensagem com `na gaveta` e `a parte paga da compra é R$ 200,00`.

**Seção 4, as outras actions:**
- a. Crédito de franqueado de R$ 200,00 pago pela gaveta com `paid_at` em D-5: 409, mensagem com `na gaveta` e `o pagamento é R$ 200,00`.
- b. Comissão de vendedor de R$ 200,00 paga pela gaveta com `paid_at` em D-5: 409, a mesma cauda.
- c. Transferência de R$ 200,00 da gerência para uma conta, com data em D-5: 409, mensagem com `na origem` e `a transferência pede R$ 200,00`. Se a rota da transferência não aceitar data, registre isso no relato e troque o caso por uma chamada direta à action.

- [ ] **Step 1:** escrever as duas suítes e as entradas do `package.json`.
- [ ] **Step 2:** rodar as duas, juntas. Esperado **antes** das T1 e T2 estarem no working tree: vermelhas nos casos novos (na mesma onda elas podem já estar; então rode e registre o que viu). Relatar o resultado caso a caso.
- [ ] **Step 3:** relatar os arquivos tocados. Não commitar.

### Task 4: a tela do fechamento

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1.

**Files:**
- Modify: `src/app/(dashboard)/emporio/financeiro/fechamentos/_components/fechar-mes-form.tsx` (linhas 125 a 133)

- [ ] **Step 1:** o rótulo de cada lugar: `Conta: <nome>`, `Gaveta: <nome>`, `Com a gerência: <nome>`.
- [ ] **Step 2:** a frase do resumo vazio vira `Nenhuma conta, gaveta ou gerência teve movimento nem saldo neste mês.`
- [ ] **Step 3:** rodar `npx tsc --noEmit`, `npm run lint` e `npm run check`. Esperado: limpos.
- [ ] **Step 4:** relatar. Não commitar.

### Task 5: os dois roteiros de navegador

**Agente:** `prova-viva` (sonnet). **Depende-de:** T2, T4. Um roteiro por vez, nunca dois juntos. `next dev` destacado, com `--disable-source-maps`.

**Files:**
- Modify: `scripts/_cenario-emporio-fechamento.ts`, `scripts/navegador/emporio-fechamento.py`
- Modify: `scripts/_cenario-emporio-pagar-gerencia.ts`, `scripts/navegador/emporio-pagar-gerencia.py`

- [ ] **Step 1:** no cenário do fechamento, a gerência da loja recebe R$ 300,00 no dia 12 do mês passado. No roteiro, no passo 2 (a prévia), conferir `Com a gerência: <loja>` e, nesse cartão, `Saldo no fim` com `R$ 300,00`.
- [ ] **Step 2:** no roteiro `emporio-pagar-gerencia`, um passo novo antes do estorno: o Gestor muda a **Data do pagamento** para ontem e paga R$ 200,00 pela gerência. O saldo do cenário nasce hoje, então a recusa aparece na tela com `Em <DD/MM de ontem> havia R$ 0,00` e a conta segue em aberto. Se o cenário plantar o saldo com data anterior a ontem, ajuste o cenário para plantar hoje.
- [ ] **Step 3:** provar nos dois sentidos: cada `confere` novo visto falhar com a regra desfeita (o rótulo de volta a `Gaveta`, e a conferência de volta ao saldo total), e depois passar. Desfazer a quebra.
- [ ] **Step 4:** rodar os dois roteiros inteiros, um por vez. Esperado: 0 falhas. Relatar a contagem de `confere`. Não commitar.

### Task 6: fechar a entrega (sessão principal)

**Depende-de:** T1 a T5.

**Files:**
- Modify: `src/app/(dashboard)/manual/_conteudo/` (a parte dos Fechamentos), imagens em `public/` do Manual
- Modify: `docs/agents/dividas.md` (seção 5.73), `docs/agents/current-handoff.md`

- [ ] **Step 1:** Manual (Q591): uma frase na parte dos Fechamentos, `O resumo traz cada conta, cada gaveta e o dinheiro com a gerência de cada loja.` Refazer as figuras em lotes, com `FIGURAS=<ids> npm run navegador -- manual-emporio`: `produto-novo,produto-apresentacoes,produto-preco-por-loja`; `compra-nova,compra-receber,fornecedores-lista`; `estoque-por-loja,estoque-precisa-repor`; `transferencia-nova,transferencia-receber,transferencia-aguardando-gestor`. Reverter todo PNG que não mostre o menu novo.
- [ ] **Step 2:** `npm run textos-defasados`; corrigir roteiro e suíte que esperem a frase antiga do resumo vazio.
- [ ] **Step 3:** dívida 5.73: tirar os três itens fechados (fechamento sem a gerência, saldo de hoje em data passada, imagens do Manual) e registrar o limite conhecido da Q589 (a linha dentro do dia).
- [ ] **Step 4:** a suíte inteira em quatro cópias do banco local, mais `m4`, `m19` e `m24` num banco vazio. Os roteiros vizinhos, um por vez: `emporio-a-vista`, `emporio-f2a`, `emporio-franqueado`, `emporio-comissao`, `emporio-caixa-abas`, `emporio-contas-por-loja`, `emporio-financeiro-acordo`, `emporio-maquinas-usadas`.
- [ ] **Step 5:** juiz independente (`prova-juiz`, em Fable por decisão do usuário nesta frente) sobre o range da branch, só com o desenho e o range. Uma onda de correção, se houver achado.
- [ ] **Step 6:** atualizar o handoff, commitar, enviar a branch, esperar o CI, e **parar**: relatar ao usuário e pedir a autorização de merge e push.
