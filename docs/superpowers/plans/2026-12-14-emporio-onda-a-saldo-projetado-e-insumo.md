# Empório, Onda A: saldo projetado e insumo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O extrato mostra as linhas de hoje e as agendadas numa lista só, com o saldo linha a linha, e o produto insumo e a embalagem só para compra deixam de aparecer e de ser aceitos na venda e no orçamento.

**Architecture:** O saldo projetado é calculado na action (`calcularExtratoDoLugar` e `lerExtratoConsolidadoAction`), em campos aditivos (`running_balance` nas linhas, `projected` e, no consolidado, `balance_with_scheduled`), com uma função pura nova para o saldo corrido; as telas só desenham. O insumo são duas colunas booleanas novas (uma migração), aceitas pelas actions e rotas de produto e de embalagem, e lidas pelo catálogo do Vender, pelo preparo da venda e do orçamento, pelo "Sem vendas" e pelas etiquetas.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, suítes `tsx` em `scripts/`, roteiro Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md` (§4.1, §4.2; decisões Q480, Q486, Q487).

## Global Constraints

- Nunca usar travessão (U+2014) em código, texto, comentário ou commit.
- Nunca escrever conteúdo com escape por heredoc no shell: usar Edit/Write.
- Regra de negócio só em `src/lib/actions/*` e `src/lib/emporio/*`; rota fina.
- Toda recusa de campo leva o 4º parâmetro `field` de `fail()`; o `<Field>` de todo nome do `ORDEM` renderiza `error=` (conferência 15).
- Dinheiro na tela e nas mensagens no formato brasileiro (`reaisBr`).
- O saldo nunca é gravado (invariante 2): o saldo corrido e o projetado são calculados na leitura.
- Mudança de contrato da API só aditiva; a descrição da rota em `src/app/(public)/docs/api/endpoints.ts` acompanha (`npm run test:docs-api`).
- Suítes rodam com as URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379" npm run test:mNNN`.
- Suíte nova entra no `package.json`. Próximos números livres: m222 a m225.
- Migração local: `migrate diff` com a URL do Docker inline, SQL salvo à mão, `db:deploy` com a URL do Docker inline; remover do SQL qualquer `DROP INDEX` de `WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`.
- Subagente NÃO commita: deixa a mudança no working tree e lista os arquivos tocados.
- `npm run check`, `npx tsc --noEmit` e `npm run lint` limpos ao fim de cada tarefa.
- Textos fixos:
  - faixa: "Daqui para frente"
  - etiqueta da linha agendada: "Agendado"
  - resumo do fim: "Mais N agendados depois de DD/MM" (singular: "Mais 1 agendado depois de DD/MM")
  - (i) do produto: "Usado na produção ou no uso da loja. Não aparece no Vender, no orçamento nem nas etiquetas de preço."
  - (i) da embalagem: "Aparece em Compras e na entrada de nota. Não aparece no Vender, no orçamento nem nas etiquetas de preço."
  - recusa do insumo: "<nome do produto> é insumo e não se vende."
  - recusa da embalagem: "A embalagem <nome> de <produto> é só para compra e não se vende."

## Review Focus

1. Período que termina hoje (o padrão) com agendados no futuro: a lista termina com o resumo "Mais N agendados depois de DD/MM", e o saldo dele é igual ao "Com agendados" (Task 1, teste 3).
2. Filtro "Não conferidas" ligado: o saldo de cada linha que sobra é o do extrato inteiro, não o da soma das linhas visíveis (Task 1, teste 5).
3. Período que termina antes de hoje: nenhuma linha projetada e nenhum resumo, mesmo havendo agendados (Task 1, teste 4).
4. Editar uma venda antiga que tem um item que virou insumo depois: salva; uma venda nova com o mesmo item é recusada (Task 4, testes 3 e 4).
5. Faturar um orçamento antigo que tem um item que virou insumo: é venda nova, então é recusado no campo dos itens (Task 4, teste 6).

---

### Task 1: saldo projetado na action

**Files:**
- Create: `src/lib/emporio/saldo-projetado.ts`
- Modify: `src/lib/actions/emporio-financeiro.ts` (tipos nas linhas 240-301; `calcularExtratoDoLugar`, linhas ~1262-1480; `lerExtratoConsolidadoAction`, linhas 1133-1260)
- Modify: `src/app/(public)/docs/api/endpoints.ts` (descrição do extrato, linha ~1545, e o exemplo da linha seguinte)
- Test: `scripts/m222-emporio-saldo-projetado.test.ts` (modelo: `scripts/m204-emporio-saldo-com-agendados.test.ts`)

**Interfaces:**
- Produces, em `saldo-projetado.ts` (puro, sem banco):
  - `comSaldoCorrido<T extends { direction: "entrada" | "saida"; amount: number }>(abertura: number, linhas: T[]): { linhas: (T & { running_balance: number })[]; fechamento: number }` (reais na entrada e na saída, conta em centavos).
- Produces, em `emporio-financeiro.ts`:
  - `ExtratoLinhaView` ganha `running_balance?: number` (preenchido em `lines`).
  - `type LinhaProjetadaView = { kind: "movimento"; line: ExtratoLinhaView; running_balance: number } | { kind: "cartao"; date: string; count: number; amount: number; running_balance: number } | { kind: "depois"; after: string; count: number; amount: number; running_balance: number }`. `amount` do `depois` é líquido com sinal (entradas menos saídas); `after` é o último dia do período (AAAA-MM-DD).
  - `ExtratoView` ganha `projected: LinhaProjetadaView[]`.
  - `LinhaProjetadaConsolidadaView` = a mesma união, com `place: LugarNomeado` no `movimento` (vindo da linha) e no `cartao`; o `depois` soma todas as contas.
  - `ExtratoConsolidadoView` ganha `projected: LinhaProjetadaConsolidadaView[]` e `balance_with_scheduled: number | null`.
  - `scheduled` e `scheduled_card` continuam como hoje (contrato).

Regras:
- `running_balance` das `lines` do extrato de um lugar: saldo corrido a partir de `opening_balance` sobre `todas` (depois da reordenação dos ajustes de cartão), ANTES do filtro `apenasSemCarimbo` e do filtro de origem.
- `projected` só existe para conta e só quando `ateDia >= hojeDia`; senão `[]`. Começa do `closing_balance`. Ordem: por data; no mesmo dia, movimento antes de cartão, e os movimentos na ordem de `occurred_at` (a mesma de `agendadosJuntos` em `financeiro-extrato.tsx:182-185`).
- O `depois` entra por último quando há movimento da conta com `occurred_at >= ate` (o fim do último dia do período) ou parcela de cartão (não cancelada) com `effective_on > ateDia`. Com período que termina hoje, isso é tudo o que está agendado.
- Invariante: com `ateDia >= hojeDia`, o `running_balance` da última linha de `projected` é igual a `balance_with_scheduled`. Sem agendados, `projected` é `[]`.
- Consolidado: `projected` junta as projeções das contas, ordenadas pela função `ordem` que o consolidado já usa (cartão sem hora vem depois dos movimentos do dia), e continua o saldo a partir do `closing_balance` do conjunto. `balance_with_scheduled` = o último `running_balance` de `projected`, ou o `closing_balance` se `projected` for vazio, quando `ateDia >= hojeDia` e há ao menos uma conta; senão `null`.

- [ ] **Step 1: Escrever a suíte `m222`** (conta de teste com saldo inicial de R$ 1.000,00; agendar por `pagarContasAction` ou pela baixa com data futura, como a `m204` faz). Casos:
  1. `comSaldoCorrido(100, [{direction:"entrada",amount:50},{direction:"saida",amount:30}])` devolve `running_balance` 150 e 120 e `fechamento` 120;
  2. período de hoje-5 a hoje+15, com uma saída de R$ 200 em hoje+3 e uma parcela de cartão de R$ 80 em hoje+3: `projected` tem o movimento (saldo 800) e depois o cartão (saldo 880), nessa ordem;
  3. período que termina hoje com os mesmos agendados: `projected` tem só o `depois`, `count === 2`, `amount === -120`, `after` = hoje, `running_balance === balance_with_scheduled === 880`;
  4. período que termina ontem: `projected` vazio;
  5. com `apenas_sem_carimbo` (ou `origem_carimbo: "sem"`) ligado e uma linha carimbada no meio: o `running_balance` das linhas que sobram é igual ao da mesma linha sem o filtro;
  6. gaveta: `projected` vazio e `lines[].running_balance` presente;
  7. consolidado com a conta e a gaveta, período que termina hoje: `balance_with_scheduled` igual ao `closing_balance` do conjunto mais (-120), e a última linha de `projected` com esse saldo; com período que termina ontem, `balance_with_scheduled === null`;
  8. isolamento: o extrato da conta do tenant A pedido pelo tenant B devolve 404 (como a `m204` já confere para o extrato).

- [ ] **Step 2: Rodar e ver falhar**

Run: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379" npx tsx scripts/m222-emporio-saldo-projetado.test.ts`
Expected: FAIL (`comSaldoCorrido` não existe).

- [ ] **Step 3: Implementar `comSaldoCorrido` e os campos novos nas duas actions**, pelas regras acima. Atualizar a descrição do extrato em `endpoints.ts` (aditivo, "Desde 14/12/2026 (Q480, aditivo)": `running_balance` nas linhas, `projected`, e no consolidado `projected` e `balance_with_scheduled`) e o exemplo.

- [ ] **Step 4: Rodar a `m222`, a `m204`, a `m127`, a `m128` e `npm run test:docs-api`**

Expected: todas PASS (as três antigas provam que `scheduled` e `scheduled_card` não mudaram).

- [ ] **Step 5: Entrada `test:m222` no `package.json`; `npm run check`, `npx tsc --noEmit`, `npm run lint` limpos.**

---

### Task 2: saldo projetado nas telas

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/financeiro-extrato.tsx:176-379` (`ExtratoDoLugar`)
- Modify: `src/app/(dashboard)/emporio/_components/financeiro-extrato-consolidado.tsx:100-210`
- Modify: o Manual onde fala da seção Agendados (`grep -rn "Agendados" "src/app/(dashboard)/manual"`; hoje `partes-tarefa-2.tsx:413`, `:724`, `:727` e afins)

**Interfaces:**
- Consumes: `ExtratoLinhaView.running_balance`, `ExtratoView.projected`, `ExtratoConsolidadoView.projected` e `balance_with_scheduled` (Task 1).

O que a tela faz:
- `ExtratoDoLugar`: coluna nova **Saldo** depois de Valor, com `running_balance` (vermelho, `text-perigo-tinta`, quando negativo). Depois das linhas, se `projected` não for vazio: uma linha de faixa ocupando a largura toda com "Daqui para frente"; depois uma linha por item de `projected`:
  - `movimento`: data, descrição e contraparte (como hoje), loja, valor, saldo em `text-texto-secundario`, `<Badge variant="gray">Agendado</Badge>` ao lado da descrição; na coluna Conferência, só o `CorrigirDataBotao` nas condições de hoje (linhas 365-367); a coluna Lote vazia;
  - `cartao`: data, `textoDoCartao(count)`, valor de entrada, saldo, etiqueta Agendado;
  - `depois`: "Mais N agendados depois de DD/MM" (texto das Global Constraints, `dataBr(after)`), valor com sinal, saldo.
- A seção separada "Agendados" (linhas 321-376) sai.
- O `EmptyState` só aparece quando `lines` e `projected` estão os dois vazios.
- `TEXTO_COM_AGENDADOS` passa a ser: "Soma o que já está lançado com data futura e as parcelas do cartão que ainda vão cair. As linhas aparecem no fim do extrato, depois de Daqui para frente."
- `ExtratoConsolidado`: a coluna "Saldo corrido" já existe. A seção "Agendados" (linhas 178 em diante) sai e as linhas de `projected` entram no fim da tabela, com a mesma faixa, etiqueta e resumo, e a coluna Lugar preenchida (`place.name`; no `depois`, "Todas as contas"). Quando `balance_with_scheduled !== null`, o topo mostra "Com agendados: R$ X" ao lado do saldo de fechamento.
- Manual: trocar a menção à seção Agendados por "as baixas com data futura aparecem no fim do extrato, depois de Daqui para frente, com o saldo projetado linha a linha".

- [ ] **Step 1: Implementar as duas telas e o texto do Manual.**
- [ ] **Step 2: `npm run check`, `npx tsc --noEmit`, `npm run lint` limpos.** (A prova no navegador é a Task 6.)

---

### Task 3: as marcas de insumo e de só para compra

**Files:**
- Modify: `prisma/schema.prisma` (`EmporioProduct`, linha 954; `ProductPresentation`, linha 1014)
- Create: `prisma/migrations/20261214120000_insumo_e_so_para_compra/migration.sql`
- Modify: `src/lib/actions/emporio-catalogo.ts` (`CriarProdutoEmporioInput` 1012, `EditarProdutoEmporioInput` 1193, `ApresentacaoInput` 1451, as actions de criar e editar produto e embalagem, `lerProdutoEmporioAction`, `listarProdutosEmporioAction` e os tipos de view)
- Modify: `src/app/api/v1/emporio/products/route.ts`, `src/app/api/v1/emporio/products/[id]/route.ts`, `src/app/api/v1/emporio/products/[id]/presentations/route.ts`, `src/app/api/v1/emporio/presentations/[id]/route.ts` (schemas Zod)
- Modify: `src/app/(public)/docs/api/endpoints.ts` (as quatro rotas)
- Test: `scripts/m223-emporio-insumo-cadastro.test.ts`

**Interfaces:**
- Produces:
  - `EmporioProduct.is_supply Boolean @default(false)`, com o comentário `/// Q486: insumo, não se vende (Vender, orçamento, etiquetas, Sem vendas).`
  - `ProductPresentation.purchase_only Boolean @default(false)`, com `/// Q486: só para compra, não se vende.`
  - `is_supply?: boolean` nos inputs de criar e editar produto; `purchase_only?: boolean` no `ApresentacaoInput`.
  - As views de produto (lista e detalhe) trazem `is_supply`; a view de embalagem (`PresentationView`) traz `purchase_only`.
- Permissão: a de hoje (`chave:cadastrar_produto`). Valor que não é booleano: 422 no campo (`is_supply` ou `purchase_only`), "Informe sim ou não."

- [ ] **Step 1: Escrever a `m223`:** criar produto com `is_supply: true` pela rota `POST /api/v1/emporio/products` e ler de volta `is_supply === true`; `PATCH` com `is_supply: false` volta a falso; `is_supply: "sim"` devolve 422 com `field === "is_supply"`; criar embalagem com `purchase_only: true` e ler `purchase_only === true` no detalhe do produto; `PATCH /presentations/:id` com `purchase_only: false`; produto antigo sem o campo lê `is_supply === false`; isolamento: o tenant B não edita o produto do tenant A (404).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Schema, migração (aplicar no Docker), actions, rotas e `endpoints.ts`.**
- [ ] **Step 4: Rodar `m223`, `npm run test:isolation`, `npm run test:docs-api` e a suíte do catálogo que já existe para produto e embalagem (`grep -ln "criarApresentacaoAction\|presentations" scripts/m*.test.ts`, as duas mais recentes): PASS.**
- [ ] **Step 5: `test:m223` no `package.json`; `check`, `tsc`, `lint` limpos.**

---

### Task 4: o insumo some da venda e o servidor recusa

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/catalogo-venda.ts` (`carregarCatalogoDeVenda`)
- Modify: `src/app/(dashboard)/emporio/vender/page.tsx` (modo `editar` e `editar_orcamento`) e `src/app/(dashboard)/emporio/vendas/[id]/page.tsx:80`
- Modify: `src/lib/actions/emporio-vendas.ts` (`prepararVenda`, 1186; chamadores em 2205, 2639 `editarVendaAction`, 3472 `trocarAction`)
- Modify: `src/lib/actions/emporio-orcamentos.ts` (`prepararCorpo`, 557; chamadores 693 e 809 `editarOrcamentoAction`)
- Modify: `src/lib/actions/emporio-estoque-resultado.ts` (`produtosSemVendas`, 65)
- Modify: `src/app/(dashboard)/emporio/produtos/etiquetas/_dados.ts`
- Test: `scripts/m224-emporio-insumo-fora-da-venda.test.ts`

**Interfaces:**
- Consumes: `is_supply`, `purchase_only` (Task 3).
- Produces:
  - `carregarCatalogoDeVenda(db, lojaIds, opts?: { manter?: Set<string> })`: deixa de fora produto `is_supply` e embalagem `purchase_only`, exceto as embalagens cujo id está em `manter` (as da venda ou do orçamento em edição; com o produto delas junto).
  - `prepararVenda` e `prepararCorpo` ganham a opção `manter?: Set<string>` (ids de embalagem; item sem embalagem usa o id do produto) e recusam qualquer item novo de insumo ou de embalagem só para compra com 422 `VALIDATION_ERROR`, campo `items`, textos das Global Constraints. `editarVendaAction` e `editarOrcamentoAction` passam os itens que já estavam na venda ou no orçamento; `venderAction`, `trocarAction`, `salvarOrcamentoAction` e o faturamento de orçamento não passam nada.

- [ ] **Step 1: Escrever a `m224`** (produto P com embalagem "Unidade" com preço e "Caixa com 600" só para compra; produto I com `is_supply`). Casos:
  1. `carregarCatalogoDeVenda` traz P só com "Unidade" e não traz I;
  2. vender a "Caixa com 600": 422, `field === "items"`, mensagem da embalagem;
  3. vender I: 422, `field === "items"`, mensagem do insumo;
  4. vender P "Unidade", marcar P como insumo, editar essa venda mudando só a quantidade: 200;
  5. na mesma situação, uma venda nova de P "Unidade": 422;
  6. orçamento salvo com P "Unidade" antes da marca, faturado depois da marca: 422 no campo `items`;
  7. `carregarCatalogoDeVenda(db, lojas, { manter: new Set([idDaUnidade]) })` traz P de volta;
  8. `produtosSemVendas` não lista I nem a "Caixa com 600";
  9. os dados das etiquetas não trazem I nem a "Caixa com 600".
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.** Nas duas páginas do balcão em edição, montar `manter` com as embalagens da venda ou do orçamento carregados.
- [ ] **Step 4: Rodar `m224` e as suítes da venda, da edição de venda, da troca e do orçamento que já existem (`grep -ln "editarVendaAction\|trocarAction\|salvarOrcamentoAction" scripts/m*.test.ts`): PASS.**
- [ ] **Step 5: `test:m224` no `package.json`; `check`, `tsc`, `lint` limpos.**

---

### Task 5: as marcas nas telas do produto

**Files:**
- Modify: o formulário de produto (`grep -rln "track_expiry" "src/app/(dashboard)/emporio/_components" "src/app/(dashboard)/emporio/produtos"`) e `src/app/(dashboard)/emporio/_components/apresentacao-form.tsx`
- Modify: `src/app/(dashboard)/emporio/produtos/page.tsx` e `src/app/(dashboard)/emporio/produtos/[id]/page.tsx`
- Modify: o Manual da página de produtos (`grep -rln "Composição" "src/app/(dashboard)/manual/_conteudo"`)

O que a tela faz:
- Produto: interruptor "Insumo: não se vende" com o (i) do texto fixo, no criar e no editar, ligado a `is_supply` (entra no `ORDEM` com `<Field error=>`).
- Embalagem: interruptor "Só para compra" com o (i) do texto fixo, ligado a `purchase_only`.
- Lista de produtos e ficha: `<Badge variant="gray">Insumo</Badge>` ao lado do nome; na ficha, `<Badge variant="gray">Só para compra</Badge>` na linha da embalagem.
- Manual: um parágrafo curto na parte de produtos com o exemplo da etiqueta 6181 comprada em "Caixa com 600" (só para compra), usada na Composição da saca.

- [ ] **Step 1: Implementar.**
- [ ] **Step 2: `check`, `tsc`, `lint` limpos.**

---

### Task 6: roteiro de navegador da onda

**Files:**
- Create: `scripts/_cenario-emporio-onda-a.ts` (modelo: `scripts/_cenario-emporio-onda7.ts`; prefixo de tenant `oa-`)
- Create: `scripts/navegador/emporio-onda-a.py` (modelo: `scripts/navegador/emporio-onda7.py`)

O cenário monta: uma conta com saldo, uma baixa agendada para hoje+3 e uma parcela de cartão para hoje+3, um produto com a embalagem "Caixa com 600" só para compra e um produto insumo.

O roteiro confere:
1. extrato da conta com período padrão: a faixa "Daqui para frente" e a linha "Mais 2 agendados depois de <hoje>", e o saldo dela igual ao "Com agendados" do topo;
2. período até hoje+10: as duas linhas com a etiqueta "Agendado" e a seção "Agendados" separada não existe;
3. coluna Saldo presente com o filtro "Não conferidas" ligado;
4. extrato consolidado com a conta: as mesmas linhas no fim da tabela e o "Com agendados" no topo;
5. Vender: a busca pelo nome do insumo não acha nada; bipar o código da "Caixa com 600" não acha nada; a "Unidade" do mesmo produto acha;
6. ficha do produto: o interruptor de insumo e a etiqueta "Só para compra".

- [ ] **Step 1: Escrever o cenário e o roteiro.**
- [ ] **Step 2: Com `npm run dev` de pé, `npm run navegador -- emporio-onda-a`: 0 falhas.**
- [ ] **Step 3: Prova nos dois sentidos:** desfazer temporariamente o filtro do insumo em `carregarCatalogoDeVenda` e a linha `depois` em `projected`; o roteiro reprova (anotar quantos `confere`); restaurar e ver passar de novo.
- [ ] **Step 4: Rodar também `emporio-arquivar-e-agendados` e `emporio-caixa-abas`, que olham o extrato: 0 falhas (ajustar só o que conferia a seção "Agendados" separada).**
