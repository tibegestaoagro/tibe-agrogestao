# Ajustes do financeiro, Onda 5b: recebido no cartão com a taxa da antecipação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a pessoa marca as parcelas de cartão de uma venda como recebidas de uma vez, informa a taxa da antecipação em reais, e a taxa vira uma despesa paga separada da taxa do cartão.

**Architecture:**
- Atalho sobre a antecipação pontual que já existe (`anteciparAction`, `emporio-antecipacao.ts`): ela grava a `CardAnticipation`, muda as parcelas, carimba a conferência e lança a despesa paga em "Antecipação de recebíveis" por loja. O "desfazer" continua o mesmo.
- O núcleo da antecipação aceita, só por este atalho, a parcela que já caiu e não foi conferida: ela entra na operação sem mudar de data. É o caso comum da forma com prazo de 1 dia: a parcela cai no dia em que a pessoa a recebe.
- Sem migração.

**Tech Stack:** Next.js 16, Prisma 7, Postgres, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (B3; Q469, Q471 a Q473).

## Decisões do controlador (C195 a C199)

- **C195 (o núcleo da antecipação).** Em `emporio-antecipacao.ts`, o corpo de `anteciparAction` passa para uma função interna que recebe uma opção `aceitaJaCaidas: boolean`. `anteciparAction` chama com `false` e não muda em nada: a recusa "Só se antecipa parcela que cai depois da data da operação." continua.
  - Com `true`, a parcela com `effective_on` até a data da operação entra. O `effective_on` dela não muda (a de data futura passa para a data da operação, como hoje). O `effective_net`, o `anticipation_id`, o carimbo e o `confirmed_net` seguem a regra de hoje.
  - A guarda do período continua olhando a data antiga e a nova de cada parcela.
  - `desfazerAntecipacaoAction` não muda. Ele já volta cada parcela ao `expected_on` e ao `net_amount`.
- **C196 (o recebimento da venda, servidor).** Action nova `receberCartaoDaVendaAction(db, ator, saleId, input: { received_on: string; fee_amount: number; notes?: string | null })`, em `emporio-antecipacao.ts`, que devolve a `AntecipacaoView` de hoje.
  - As parcelas: as da venda com `canceled_at` nulo, `reconciled_at` nulo e `anticipation_id` nulo. Venda cancelada não entra.
  - `received_on`: AAAA-MM-DD. Não pode ser no futuro nem antes do dia da venda.
  - `fee_amount`: zero ou mais, e menor que a soma dos `effective_net` das parcelas. O recebido é essa soma menos a taxa.
  - Chama o núcleo da C195 com `aceitaJaCaidas: true`. A observação da operação começa por "Taxa de antecipação", seguida da observação da pessoa quando houver. A despesa leva a descrição "Taxa de antecipação" no campo que as listas do financeiro mostram para o lançamento (o relato diz qual campo é).
  - Com taxa zero: as parcelas ficam recebidas e conferidas, e nenhuma despesa nasce.
  - Permissão: a mesma da antecipação (`gestor_da_loja` da loja da venda ou `dinheiro`).
  - Histórico: `cartao.receber_venda`, na loja da venda: "Recebeu a venda nº N no cartão (K parcelas, líquido R$ X) com taxa de antecipação de R$ Y". Com taxa zero: "... sem taxa".
  - Recusas, literais:
    - venda não achada ou fora das lojas do ator: 404, `field` ausente;
    - sem parcela aberta: "Esta venda não tem parcela de cartão a receber." (409, `SEM_PARCELA`);
    - taxa negativa ou não numérica: "Informe a taxa da antecipação, zero ou mais." (422, `fee_amount`);
    - taxa igual ou maior que o líquido: "A taxa não pode ser igual ou maior que o líquido das parcelas (R$ X)." (422, `fee_amount`);
    - data inválida: "Informe a data do recebimento (AAAA-MM-DD)." (422, `received_on`);
    - data no futuro: "A data do recebimento não pode estar no futuro." (422, `received_on`);
    - data antes da venda: "A data do recebimento não pode ser antes da venda." (422, `received_on`);
    - parcelas em contas diferentes: "As parcelas desta venda caem em contas diferentes: antecipe pela lista do A receber." (422, `received_on`).
  - As recusas do núcleo e da guarda do período passam como vêm. O `field` `receivable_ids` vira `received_on`, porque a tela não tem esse campo.
  - Rota fina: `POST /api/v1/emporio/sales/[id]/card-receipt`. Entra no `endpoints.ts`.
- **C197 (a leitura para a tela).** `CartaoAReceberView` (`emporio-conferencia-cartao.ts`) já traz `sale_id` e `sale_number`. A tela agrupa por venda sem leitura nova.
- **C198 (a tela).** Em "A receber do cartão" (`src/app/(dashboard)/emporio/_components/cartoes-a-receber.tsx`):
  - cada parcela aberta (não conferida, não antecipada) ganha o botão "Recebido com taxa", visível para quem pode antecipar naquela loja. Ele abre um painel de escrita para a venda inteira;
  - o painel mostra "Venda nº N", as parcelas abertas da venda (N/T e o líquido de cada uma) e o total líquido;
  - os campos: "Data do recebimento" (padrão: hoje) e "Taxa da antecipação (R$)" (padrão: vazio). Abaixo, a prévia "Fica recebido: R$ X" (líquido menos a taxa);
  - as recusas aparecem nos campos `received_on` e `fee_amount`, e o resto no rodapé;
  - depois de gravar, as parcelas aparecem como conferidas pela antecipação, com o "Desfazer" de hoje.
- **C199 (Manual).** O Manual do A receber do cartão explica o "Recebido com taxa": quando usar (a maquininha antecipou e pagou as parcelas juntas), o que acontece (a despesa "Taxa de antecipação", as parcelas conferidas) e como desfazer. Palavras de busca: "taxa da antecipação", "recebido com taxa", "antecipação", "cartão recebido".
- **O que NÃO muda:**
  - `anteciparAction` e a tela "Antecipar";
  - a conferência da parcela e do dia;
  - o DRE: a despesa cai na linha da antecipação de hoje;
  - a antecipação automática da maquininha.

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado;
  - saldo nunca gravado;
  - regra em `src/lib/actions`;
  - nada de travessão;
  - nada de heredoc com escape;
  - sem migração.
- Toda action de escrita nova registra no Histórico e declara a guarda do período. `npm run check` com 0 falhas.
- Recusas com `field` quando pertencem a um campo, e em português. Dinheiro pelo formatador brasileiro. Tela só com tokens e o kit.
- Nenhuma asserção existente muda. O relato cita qualquer arquivo de suíte tocado.
- Subagentes nunca usam `run_in_background`. As URLs locais vão inline. Ninguém toca o Neon nem a conta Da Mata.
- Suítes novas: `test:m213` e `test:m214`, cada uma com a entrada no `package.json`.

## Review Focus

1. **Venda em 3x com prazo de 1 dia:** a parcela 1 já caiu, e as 2 e 3 caem daqui a 30 e 60 dias. Receber hoje com taxa de R$ 10 carimba as três, deixa a 1 no dia dela, traz a 2 e a 3 para hoje, e lança uma despesa de R$ 10. O saldo da conta sobe o líquido menos R$ 10 (Task 1).
2. **Desfazer:** depois do recebimento, o "desfazer" volta as três parcelas ao previsto, cancela a despesa, e o saldo volta ao de antes (Task 1).
3. **Duas pessoas ao mesmo tempo:** dois recebimentos da mesma venda em paralelo. Um grava, o outro recusa com "Esta venda não tem parcela de cartão a receber." (ou o conflito da transação, com a mesma tradução), e há uma operação só (Task 1).
4. **Mês fechado:** com o mês da parcela 1 fechado no financeiro, o recebimento recusa com a recusa do período, e nada é gravado (Task 1).
5. **O atalho não afrouxa a antecipação comum:** `anteciparAction` com uma parcela que já caiu continua recusando (Task 1).

---

### Task 1: Recebido com a taxa da antecipação, servidor (C195 a C197)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-antecipacao.ts`, `src/lib/emporio/historico.ts`, `src/app/(public)/docs/api/endpoints.ts`
- Create: `src/app/api/v1/emporio/sales/[id]/card-receipt/route.ts`
- Test: `scripts/m213-emporio-recebido-com-taxa.test.ts` (`test:m213`)

**Interfaces:**
- Produces: `receberCartaoDaVendaAction(db, ator, saleId, { received_on, fee_amount, notes? })`, que devolve `AntecipacaoView`, e a rota `POST /api/v1/emporio/sales/[id]/card-receipt`.

- [ ] Escrever a `m213` antes, rodar e ver falhar:
  - Review Focus 1, com os números do item;
  - Review Focus 2;
  - Review Focus 3, com `Promise.all`;
  - Review Focus 4;
  - Review Focus 5;
  - taxa zero: parcelas conferidas, nenhuma despesa;
  - cada recusa da C196, com o seu texto e o seu `field`;
  - a despesa nasce em "Antecipação de recebíveis", paga, com a descrição "Taxa de antecipação", e o DRE do mês mostra o valor na linha da antecipação, não na da taxa do cartão;
  - um usuário `caixa` recebe 403; o gestor de outra loja recebe 404;
  - a rota responde e recusa como a action, e um tenant não recebe a venda do outro.
- [ ] Implementar a C195, a C196 e a C197.
- [ ] Rodar `test:m213`, `test:m104` e `test:m121` (URL inline). Esperado: verdes. Rodar `npm run check` e `npx tsc --noEmit`.
- [ ] Commit (pela sessão principal): `Empório: recebido no cartão com a taxa da antecipação, pela venda`.

### Task 2: Tela do recebido com taxa (C198)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/cartoes-a-receber.tsx`
- Create: o painel do recebimento, ao lado de `AnteciparForm` (no mesmo arquivo ou em `_components/receber-cartao-form.tsx`)

- [ ] Implementar a C198 com o kit (painel de escrita, `<Field>` com `error=`, `useAviso()`), dinheiro pelo formatador brasileiro e só tokens. Os textos da C198 são literais.
- [ ] Rodar `npx tsc --noEmit`, `npm run check` e `npm run lint` nas pastas tocadas.
- [ ] Commit: `Empório: tela do recebido com a taxa da antecipação`.

### Task 3: Manual, prova viva e figuras

**Agente:** `prova-viva`.

**Files:**
- Modify: o Manual do A receber do cartão (`manual/_conteudo/*` e `indice.ts`), com as palavras da C199
- Create: `scripts/navegador/emporio-recebido-com-taxa.py` e o cenário dele
- Test: `scripts/m214-emporio-busca-do-manual-onda5b.test.ts` (`test:m214`): "taxa da antecipação" e "recebido com taxa" acham a parte nova

- [ ] O roteiro prova pela tela:
  - uma venda em 3x pela forma de crédito, recebida com taxa de R$ 10: a prévia, as três parcelas conferidas, a despesa no financeiro e o saldo da conta;
  - a recusa da taxa maior que o líquido aparecendo no campo;
  - o "Desfazer" voltando as parcelas;
  - a 390 px, o painel.

  Ele nasce provado nos dois sentidos.
- [ ] Rodar os roteiros que tocam o A receber do cartão: `emporio-antecipacao`, `emporio-cartoes`, `emporio-f3b`. Esperado: verdes.
- [ ] Refazer as figuras do Manual que mostram a lista do A receber do cartão (`FIGURAS=<ids>`, uma de cada vez), se existirem.
- [ ] Commit: `Roteiro e Manual: recebido com a taxa da antecipação, Onda 5b`.

## Encerramento

1. `npm run test:all` com as URLs locais, sem roteiro rodando ao mesmo tempo. A `m155` (dívida 5.52) não conta.
2. O juiz (`prova-juiz`, sonnet) julga o range.
3. A dívida 5.57 recebe o que ficou de fora.
4. Atualizar o handoff antes do merge.
5. Pedir ao usuário o merge e o push. Sem migração.
