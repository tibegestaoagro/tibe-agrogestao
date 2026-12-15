# Empório, Onda D: o crédito do franqueado volta a ser cobrado do cliente, e a inscrição estadual da loja no impresso. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Desfazer a Q490 no que é do crédito do franqueado, mantendo o vendedor e a comissão da Onda C. O cliente volta a pagar os itens mais o crédito, e o impresso reparte o crédito no preço dos itens. As duas vendas feitas na regra da Q490 continuam como foram feitas. O cabeçalho do impresso ganha a inscrição estadual da loja.

**Architecture:**
- Uma coluna nova na venda diz em que regra ela foi feita.
- Toda leitura do crédito (o que o cliente paga, o impresso, a devolução, a troca, a ficha do cliente, o Resultado e a DRE) passa a consultar essa coluna.
- O orçamento não precisa de coluna: ele não grava total, e os abertos voltam sozinhos à regra antiga.
- O código de antes da Onda C é a referência de cada trecho: `git show e2ce634c^:<arquivo>`, `git show 13fe1f98^:<arquivo>` e `git show 064bc987^:<arquivo>`.
- **Não use `git revert`:** os commits da Onda C misturam crédito, vendedor e comissão, e o revert levaria a comissão junto.

**Tech Stack:** Next.js 16, Prisma 7 (client escopado), suítes `tsx`, roteiros `npm run navegador`.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md`, §12 (Q504 a Q507). Para a regra antiga: §11.2 cita a Q302, a Q303, a Q379 e a Q386, e o código de antes da Onda C é a fonte.

Branch: `emporio-onda-d-franqueado`, a partir da `main` `06d8f360`.

## Global Constraints

- Regra antiga (Q504), para toda venda com `franchisee_credit_charged = true`:
  - o cliente paga itens menos desconto, mais frete, mais crédito;
  - o impresso (A4 e cupom, venda e orçamento) reparte o crédito no preço dos itens (`ratearCreditoNosItens`) e não tem linha de crédito;
  - o crédito fica fora do Resultado e da DRE;
  - na devolução, o cliente recebe os itens mais a parte do crédito;
  - a ficha do cliente conta o crédito (Q386).
- Regra da Q490, só para as vendas com `franchisee_credit_charged = false`: tudo como hoje. O cliente pagou só os itens, e o crédito é despesa de comissão.
- Ficam como estão: o vendedor, a comissão, "vendedor ou franqueado", a inscrição estadual do cliente no impresso e o extrato do franqueado (que lê `franchisee_credit` nas duas regras).
- `tenant_id` nunca vem do client. O saldo do franqueado nunca é gravado.
- Migração no Docker local primeiro. No Neon, só com ensaio em ROLLBACK e autorização do usuário na conversa, ANTES do push.
- Nunca travessão (U+2014). Subagente não commita e não roda `git stash`, `reset`, `checkout` nem `restore`.
- Suítes com `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"` inline. Suítes de NF-e não rodam em paralelo (dívida 5.67).

## Chamadas minhas (o usuário pode corrigir ao revisar o plano)

- **C1. A coluna.** `EmporioSale.franchisee_credit_charged Boolean @default(true)`. A migração marca `false` nas vendas com `franchisee_credit > 0` criadas desde o deploy da Onda C (`created_at >= '2026-12-14 21:00:00+00'`). Em produção, o ensaio tem de dar exatamente as vendas 4 e 5, e nas duas a soma dos pagamentos tem de dar `net + frete`. (Corrigido pelo ensaio de 15/12: só a venda 5 fica `false`; a 4 é anterior à Onda C e foi paga com o crédito. Ver a correção na Q505 da spec.) A devolução herda a regra da venda.
- **C2. O orçamento.** Sem coluna. Os 58 orçamentos abertos voltam a mostrar e cobrar o total com o crédito, e a venda que nasce deles é da regra antiga.
- **C3. O Resultado e a DRE.** O crédito das vendas da regra antiga volta a ser só informativo (repasse), como antes da Onda C. O das duas vendas da Q490 continua como despesa de comissão. O campo `commissions.franchisees` fica, somando só essas.
- **C4. O pagamento ao franqueado na DRE** volta para `outras`, como antes da Onda C. Os R$ 20 das duas vendas da Q490 ficam como despesa de competência sem a saída correspondente em "pagas".
- **C5. A inscrição estadual vai no cadastro da LOJA** (`Establishment.state_registration`), não no da empresa: o CNPJ do cabeçalho do impresso é o da loja, e a inscrição estadual é de cada estabelecimento. No papel fica `CNPJ ... · IE ...`, só quando preenchida.
- **C6.** A view da venda ganha `franchisee_credit_charged` (aditivo). A tela da venda e a da devolução o usam para mostrar a regra certa.
- **C7.** As figuras e animações do Manual que mostram "crédito pago pela loja" são refeitas.

## Review Focus

1. Venda nova com crédito de R$ 30 sobre R$ 150 de itens: os pagamentos fecham em R$ 180, e o impresso mostra R$ 180 sem linha de crédito, com os itens somando R$ 180.
2. A venda 4 (regra da Q490), aberta depois do deploy: mostra o total sem o crédito, devolve só os itens, e o Resultado continua com a despesa de comissão dela.
3. Devolução parcial de venda da regra antiga: o cliente recebe os itens mais a parte proporcional do crédito, e o crédito do franqueado diminui na mesma proporção.
4. Orçamento aberto com crédito, faturado depois do deploy: a venda nasce com `franchisee_credit_charged = true` e cobra o crédito.
5. Venda com vendedor (sem franqueado): a comissão, o Resultado e o impresso iguais a antes desta onda.

---

### Task 1: a migração

**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/20261215150000_onda_d_credito_e_ie/migration.sql`.
**Depende-de:** nada. Agente: `servidor-dados`.

- [ ] **Step 1: Schema.**
  - `EmporioSale.franchisee_credit_charged Boolean @default(true)`, com o comentário "Q504/Q505: falso só nas vendas feitas na regra da Q490 (14/12 e 15/12); o cliente pagou só os itens".
  - `Establishment.state_registration String?`, com o comentário "Q506: inscrição estadual da loja, no cabeçalho do impresso".
  - Corrija o comentário de `franchisee_credit`, que hoje fala da Q490.
- [ ] **Step 2: Gere o SQL** com o `migrate diff` e a URL do Docker inline, como no `CLAUDE.md`. Tire as linhas dos dois índices parciais, se aparecerem. Acrescente ao fim:

```sql
UPDATE "EmporioSale" SET "franchisee_credit_charged" = false
WHERE "franchisee_credit" > 0 AND "created_at" >= '2026-12-14 21:00:00+00';
```

- [ ] **Step 3: Aplique no Docker local** (`npm run db:deploy`, com a URL inline). Rode `npm run test:isolation` e `npm run test:drift`, se existir no `package.json`.
- [ ] **Step 4: Relate.** Não toque no Neon. Commit pela sessão principal: `Empório: coluna da regra do crédito do franqueado na venda e inscrição estadual da loja (Onda D, migração)`.

---

### Task 2: o que o cliente paga (venda, troca, devolução, orçamento, impresso)

**Arquivos:**
- `src/lib/actions/emporio-vendas.ts`
- `src/lib/actions/emporio-orcamentos.ts`
- `src/lib/actions/emporio-impressao.ts`
- `src/lib/emporio/rateio-impresso.ts`
- `src/lib/emporio/venda-schema.ts`, se a view mudar de tipo ali
- `scripts/m113-emporio-franqueado.test.ts`, `scripts/m147-emporio-pedido-por-conta-e-chaves.test.ts`, `scripts/m229-emporio-comissao-na-venda.test.ts`
- suíte nova `scripts/m237-emporio-credito-duas-regras.test.ts`, com a entrada no `package.json`

**Depende-de:** Task 1. Pode correr junto com a Task 3: os arquivos não se tocam. Agente: `servidor-acao`.

**Interfaces:**
- Produz: a venda nova grava `franchisee_credit_charged: true`.
- Produz: a view da venda traz `franchisee_credit_charged: boolean`, e o `total_amount` é `net + frete + (charged ? crédito : 0)`.
- Produz: `ratearCreditoNosItens(totaisCent: number[], creditoCent: number): number[]` e `precoUnitarioDoRateio(totalCent: number, quantidade: number): number` de volta em `rateio-impresso.ts`. `rateioPorItemCent` fica, porque a comissão usa.

- [ ] **Step 1: Testes.**
  - Restaure os trechos do crédito em `m113` e `m147` como eram antes da Onda C (`git show e2ce634c -- <arquivo>`): pagamentos com o crédito, impresso rateado 60 e 40 com crédito 10 saindo 66 e 44, brinde.
  - Em `m229`, o bloco "crédito fora do total" passa a valer só para venda com `franchisee_credit_charged = false`. Mantenha os checks do vendedor.
  - Na `m237`, cubra os itens 1 a 4 do Review Focus:
    - venda antiga e venda da Q490 lado a lado, a segunda gravada direto no banco com a coluna em `false`;
    - total, impresso, devolução parcial e total, troca;
    - orçamento com crédito faturado.
- [ ] **Step 2: Veja os testes falharem.**
- [ ] **Step 3: Implemente** pelos trechos de antes da Onda C, cada um condicionado à coluna:
  - `emporio-vendas.ts`:
    - `total_amount`, `totalCent` dos pagamentos e a frase da recusa;
    - receita das Vendas e `frete` das regras Vendeu e Pagou (Q303);
    - resumo do Histórico da edição;
    - `reembolsadoCent` e `reembolsoCent` da devolução;
    - valor e sobra da troca;
    - os resumos com a frase do crédito devolvido.
  - `emporio-orcamentos.ts`: `total_amount` com o crédito.
  - `emporio-impressao.ts`: `comCreditoRateado`, o total da venda e o do orçamento.
  - A venda nova e a que nasce de orçamento gravam `true`. Venda editada, cancelada ou trocada mantém a coluna que tinha.
- [ ] **Step 4: Rode** `m113`, `m147`, `m229`, `m237`, `m91`, `m93`, `m94`, `m97`, `m132`, `test:isolation`, `npx tsc --noEmit` e `npm run check`. Prove por mutação: desligar a condição da coluna derruba um check da `m237` nos dois sentidos.
- [ ] **Step 5: Relate.** Commit pela sessão principal: `Empório: o cliente volta a pagar o crédito do franqueado e o impresso o reparte nos itens (Q504), as vendas da Q490 ficam como foram (Q505)`.

---

### Task 3: o crédito no Resultado, na DRE e na ficha do cliente

**Arquivos:**
- `src/lib/actions/emporio-resultado.ts`, `src/lib/emporio/dre.ts`, `src/lib/actions/emporio-dre.ts`
- `src/lib/actions/emporio-clientes.ts`, `src/lib/actions/emporio-franqueados.ts` (só comentários)
- `scripts/m129-emporio-decisoes-pendentes.test.ts`, `scripts/m230-emporio-comissao-no-resultado.test.ts`, `scripts/m178-emporio-fechamento-economico.test.ts` (só se o tipo mudar)

**Depende-de:** Task 1. Agente: `servidor-acao`.

**Interfaces:**
- Produz: `ResultadoDaLoja.commissions.franchisees` soma só o crédito das vendas com `franchisee_credit_charged = false`, menos as devoluções delas. `franchisee_credit {received, returned, paid}` volta a ser o informativo das vendas da regra antiga.
- Produz: a ficha do cliente volta a ter `resumo.credito_franqueado` (Q386), só das vendas com `true`.

- [ ] **Step 1: Testes.** Restaure a seção d2 da `m129` (ficha Q386) como antes da Onda C. Em `m230`, a linha `commissions.franchisees === 10` passa a usar uma venda com a coluna em `false`. Acrescente um check: venda com a coluna em `true` não muda a margem nem a DRE. Acrescente outro: o pagamento ao franqueado cai em `outras` na DRE (C4).
- [ ] **Step 2: Veja os testes falharem.**
- [ ] **Step 3: Implemente.**
  - `margemDaJanela` (`emporio-resultado.ts` ~276) filtra o crédito pela coluna, com um join na venda para as devoluções.
  - `dre.ts`: `pagamento_franqueado` vai para `outras`, como em `13fe1f98^`. A comissão do vendedor não muda.
  - `emporio-clientes.ts`: os hunks da ficha de `e2ce634c^` (`vendasEmAberto`, `credito_franqueado`, devolução no Recebido com o crédito), filtrados por `true`.
- [ ] **Step 4: Rode** `m129`, `m230`, `m178`, `m134`, `m184`, `m174`, `test:isolation`, `npx tsc --noEmit` e `npm run check`.
- [ ] **Step 5: Relate.** Commit: `Empório: o crédito do franqueado volta a ficar fora do Resultado e da DRE (Q504), salvo nas duas vendas da Q490`.

---

### Task 4: a inscrição estadual da loja

**Arquivos:**
- `src/lib/actions/emporio-catalogo.ts` (criar e editar loja)
- as rotas `src/app/api/v1/emporio/establishments/route.ts` e `[id]/route.ts`, só se o schema de entrada morar lá
- `src/app/(dashboard)/emporio/_components/estabelecimento-form.tsx`
- `src/lib/actions/emporio-impressao.ts` (só `loja.inscricao_estadual`)
- `src/components/emporio/impresso/papel-a4.tsx`, `papel-cupom.tsx`
- `src/app/(public)/docs/api/endpoints.ts` (só as linhas da loja)
- `scripts/m91-emporio-impressao.test.ts` e a suíte de cadastro da loja (ache-a com `grep -ln "criarEstabelecimentoAction" scripts/*.test.ts`)

**Depende-de:** Tasks 1 e 2 (a Task 2 mexe em `emporio-impressao.ts`). Agente: `servidor-acao`, mais a tela.

- [ ] **Step 1: Testes.**
  - A loja grava e edita `state_registration`: aparado, até 30 caracteres, vazio vira nulo.
  - A edição vai ao Histórico (`registrarNoHistorico`, como o `document`).
  - O papel traz `loja.inscricao_estadual`: nulo quando vazia, e o A4 e o cupom não escrevem "IE" sem valor.
- [ ] **Step 2: Implemente.**
  - Campo "Inscrição estadual" no formulário da loja, logo depois do CNPJ, com `error=` no `<Field>` (conferência 15).
  - No papel: `CNPJ {documento} · IE {inscricao_estadual}`.
  - Na `/docs/api`, a linha da loja cita o campo.
- [ ] **Step 3: Rode** as suítes tocadas, `test:docs-api`, `npx tsc --noEmit` e `npm run check`.
- [ ] **Step 4: Relate.** Commit: `Empório: inscrição estadual da loja no cadastro e no cabeçalho do impresso (Q506)`.

---

### Task 5: as telas

**Arquivos (os de `064bc987` que são do crédito):**
- `src/app/(dashboard)/emporio/_components/`: `balcao.tsx`, `venda-estado.ts`, `venda-campos.tsx`, `venda-campos-pagamento.tsx`, `balcao-orcamento.tsx`, `devolucao-itens.tsx`, `devolver-form.tsx`, `trocar-form.tsx`, `resultado-mes.tsx`
- `src/app/(dashboard)/emporio/vendas/[id]/page.tsx`, `vendas/page.tsx`, `orcamentos/[id]/page.tsx`
- `src/app/(dashboard)/emporio/franqueados/_components/pagar-credito-form.tsx`

**Depende-de:** Tasks 2 e 3. Agente: `tela-pagina`.

- [ ] **Step 1: Volte os trechos do crédito** pelo `064bc987^`:
  - o "Total a pagar" com o crédito e a dica do campo ("Cobrado do cliente a mais e repassado ao franqueado: não entra no faturamento da loja.");
  - o resumo do orçamento com "+ crédito do franqueado R$ X";
  - a devolução com "Itens X mais Y do crédito do franqueado";
  - no Resultado, o "(repasse)" e a nota "não entra no resultado".

  A venda da regra da Q490 (`franchisee_credit_charged = false`) continua com a tela de hoje. O vendedor (escolha, "Sem vendedor", limpar ao escolher franqueado) não muda.
- [ ] **Step 2: Rode** `npx tsc --noEmit`, `npm run lint` e `npm run check`.
- [ ] **Step 3: Relate.** Commit: `Empório: telas do balcão, da venda, da devolução e do Resultado com o crédito cobrado do cliente (Q504)`.

---

### Task 6: Manual, `/docs/api` e a prova no navegador

**Arquivos:**
- `src/app/(dashboard)/manual/_conteudo/`: `animacoes.ts`, `partes-consulta.tsx`, `partes-tarefa-2.tsx`, `partes-tarefa-3.tsx`, `partes-tarefa-4.tsx`, `partes-funcao.tsx`, `figuras.ts`
- `src/app/(dashboard)/manual/emporio/vendedor-imprimir/page.tsx`
- `src/app/(public)/docs/api/endpoints.ts` (venda, devolução, orçamento, ficha, pagar crédito, Resultado)
- `scripts/_cenario-emporio-franqueado.ts`, `scripts/navegador/emporio-franqueado.py`, o passo 4 de `scripts/navegador/emporio-comissao.py`
- as figuras e animações do franqueado em `public/manual/emporio/`

**Depende-de:** Tasks 2 a 5. Agente: `prova-viva` (roteiro) e `tela-pagina` (texto).

- [ ] **Step 1: Textos.**
  - Os trechos do Manual listados voltam à regra antiga, pelo `064bc987^` e pelo `4332d290^`.
  - A `/docs/api` descreve as duas regras: a coluna, as vendas novas e as duas da Q490.
  - Rode `m136`, `m236` e `test:docs-api`.
- [ ] **Step 2: Roteiros.**
  - `emporio-franqueado.py` volta à regra antiga: total R$ 110,00, impresso sem linha de crédito e com os itens somando o total.
  - Acrescente a inscrição estadual da loja no cabeçalho do impresso.
  - No `emporio-comissao.py`, o passo 4 volta a "crédito somado ao total".
  - Prove nos dois sentidos: com a condição da coluna desfeita, o roteiro reprova.
- [ ] **Step 3: Rode** `emporio-franqueado`, `emporio-comissao`, `emporio-vendedor`, `emporio-orcamento` e `emporio-balcao-rapido`.
- [ ] **Step 4: Figuras.** Refaça só as do franqueado (`FIGURAS=<id>`) e as animações do crédito. Reverta os PNGs alterados sem querer.
- [ ] **Step 5: Relate.** Commit: `Empório: Manual, /docs/api e roteiros do franqueado com o crédito cobrado do cliente (Onda D)`.

---

## Depois das tarefas (sessão principal)

1. Revisão final da onda inteira e uma onda única de correção, se precisar.
2. `npm run test:all`. Antes desta onda, só `m70` e `m155` falhavam.
3. Juiz Sonnet sobre o range da onda.
4. Dívida 5.68 e handoff.
5. Ensaio da migração no Neon em ROLLBACK: só as vendas 4 e 5 em `false`, nas duas a soma dos pagamentos igual a `net + frete`, e a coluna nova da loja nula.
6. Pedir ao usuário, em português, autorização para aplicar a migração no Neon, fazer o merge e o push, nesta ordem.
