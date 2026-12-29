# Empório, produto por loja: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o produto do Meu Empório passa a ter "Lojas deste produto" (todas, ou só as marcadas), e a ficha, a tela Estoque, o Vender, o orçamento, as etiquetas e a lista de Produtos mostram o produto só nessas lojas. A lista de Produtos ganha seleção em lote e filtro de loja.

**Architecture:** uma tabela de ligação nova (`EmporioProductStore`): produto sem linha vale em todas as lojas, com linhas vale só nelas. A regra "vale na loja" mora num arquivo só (`src/lib/emporio/lojas-do-produto.ts`), e as leituras passam por ele. Nenhuma ação de escrita existente muda: a lista só esconde. Uma action nova grava a lista (ficha e lote) e recusa tirar loja que ainda tem saldo.

**Tech Stack:** Next.js 16, TypeScript, Prisma 7, PostgreSQL. Suítes em `scripts/mNNN-*.test.ts` (tsx, banco local). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-29-emporio-produto-por-loja-design.md` (Q638 a Q648). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write). Regra de negócio em `src/lib/actions/*`. Ordem action, rota, tela.
- **Migração no Neon, merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` lido na hora.
- **Este plano tem uma migração** (`20261230090000_emporio_produto_por_loja`), só aditiva e sem dado. Ela vai ao Neon antes do push da `main` (invariante 3).
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento (nome de loja, de pessoa, número da conta). Cenário e roteiro usam lojas de teste. `docs/ajustes-2*122026/` fica fora do git.
- Branch de trabalho: `emporio-produto-por-loja` (já existe, com a spec).
- **A lista só esconde (Q640).** Nenhuma action de venda, orçamento, compra, nota, transferência, produção, conversão, estoque inicial, contagem, perda ou limite ganha recusa nova. Quem se pegar escrevendo uma, parou no lugar errado.
- **Estoque nunca fica escondido (Q641).** Par loja e produto com saldo diferente de zero aparece sempre.
- Suíte nova: `m287`, com `process.exit` no fim e o texto impresso dizendo "Módulo 39". **O `package.json` é da sessão principal** (T9). O subagente roda a suíte com `npx tsx scripts/m287-emporio-produto-por-loja.test.ts` e as duas URLs inline.
- Textos exatos entre aspas neste plano e na seção 7 da spec são para usar como estão.
- Tela é do `tela-pagina`; action e rota, do `servidor-acao`; schema, do `servidor-dados`; suíte, do `prova-suite`. Token semântico de cor, nunca cor crua.
- Modelos: implementação e revisão em Sonnet, exploração em Haiku, juiz final em Opus sobre o range inteiro.
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, só o que o código não mostra, com o código da decisão).
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar, encerrar o Chrome de testes.
- Contenção (pedido do usuário em 29/12): toda tela que deixa de mostrar um produto diz por quê, para ninguém cadastrar outro igual.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano. Cada uma segue da spec, mas a escolha fina é minha.

- **D1, nomes.** Tabela `EmporioProductStore`. Regra em `src/lib/emporio/lojas-do-produto.ts`. A action de gravar fica em arquivo novo, `src/lib/actions/emporio-produto-lojas.ts`, porque `emporio-catalogo.ts` já é grande demais.
- **D2, `refused`.** Uma entrada por par bloqueado: um produto com saldo em duas lojas que saem aparece duas vezes. Ordem: nome do produto, depois nome da loja. Na ficha, a frase usa a primeira entrada.
- **D3, frases que a spec não fixou.** Lista de produtos vazia: "Escolha pelo menos um produto." Acima do limite: "Escolha até 500 produtos por vez." Loja e produto não achados usam as frases de hoje ("Loja não encontrada.", "Produto não encontrado.").
- **D4, `stores` na resposta.** Só loja ativa, em ordem de nome. Produto restrito cujas lojas estão todas arquivadas responde `all_stores: false` e `stores: []`, e a coluna da lista mostra "Nenhuma".
- **D5, leitura do saldo.** A action lê o saldo de todos os pares uma vez, antes de gravar. Se entrar mercadoria entre a leitura e a gravação, vale a Q641: a loja aparece marcada.
- **D6, nome do filtro.** Na tela, `?loja=`, como a tela Estoque. Na API, `establishment_id`.
- **D7, Vender sem loja escolhida.** A busca oferece tudo, como hoje.
- **D8, marcar todos do filtro.** A página de Produtos já tem a lista inteira do filtro em memória: ela entrega os ids ao componente de cliente.
- **D9, a suíte vem da spec.** `prova-suite` escreve o `m287` na onda 2, sem ler a implementação. Implementador não edita a suíte: se ela e a spec discordarem, ele relata.
- **D10, etiquetas.** Na loja em que o produto não vale, o item some da escolha. Ele não aparece como "sem preço".
- **D11, par fora da lista.** `needs_restock: false` e `suggested_qty: null`, mesmo com limite gravado.
- **D12, nada mudou.** Salvar sem mudança (`changed` e `refused` vazios) fecha o painel sem aviso.

## Review Focus

Entradas que a spec implica e que mais provavelmente mordem. Cada uma tem a prova na tarefa dona.

1. **Lançar estoque numa loja fora da lista.** Estoque inicial e contagem de um produto restrito, numa loja que não é dele e com saldo zero, continuam funcionando (o `saldoAtual` não pode ser filtrado). Prova: `m287` seção 5 (T3).
2. **Quem enxerga parte das lojas.** Gestor de uma loja abre a ficha de um produto restrito a outra: lê "Este produto não é das lojas que você acessa.", e não "Nenhuma loja cadastrada". Ele não vê caixinha nem editar. Prova: roteiro, passo 7 (T8); `m287` seção 7.
3. **Lote sujo.** Ids repetidos, id de máquina no meio, 501 ids, produto arquivado, e um produto bloqueado entre vários livres. Prova: `m287` seções 2 e 3 (T2).
4. **Saldo negativo e loja arquivada.** Saldo negativo também bloqueia tirar a loja. Loja arquivada com saldo não bloqueia, e a linha dela sai ao salvar. Prova: `m287` seções 3 e 8 (T2).
5. **Item que já está na venda.** Orçamento ou venda em edição com item de produto que deixou de valer na loja abre com o item, o nome e o preço. Prova: `m287` seção 6 (T4); roteiro, passo 5.

---

## Ondas

Tarefas com arquivo em comum nunca correm juntas. A ordem abaixo já respeita isso.

| onda | tarefas | por quê |
|---|---|---|
| 1 | T1 | o modelo novo precisa existir no client do Prisma |
| 2 | T2, T2b em paralelo | T2 é o núcleo; T2b escreve a suíte da spec, em arquivo próprio |
| 3 | T3, T4, T5 em paralelo | arquivos disjuntos (T3: estoque; T4: Vender e etiquetas; T5: cadastro e lista). Se a máquina pesar, a T5 vai sozinha para a onda seguinte |
| 4 | T6, T7 em paralelo | T6 usa o painel da T5 e o campo da T3; T7 só toca `endpoints.ts` |
| 5 | T8 | a prova viva quebra regra de propósito: nunca junto de outra tarefa |
| 6 | T9 | fecho, na sessão principal |

### Task 1: a tabela `EmporioProductStore`

**Agente:** `servidor-dados`
**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/20261230090000_emporio_produto_por_loja/migration.sql` (novo), `src/lib/prisma.ts`
**Depende-de:** nenhuma
**Spec:** Q638

**Interfaces:**
- Produces: model `EmporioProductStore { id, tenant_id, emporio_product_id, establishment_id, created_at }`; relações `EmporioProduct.stores` e `Establishment.product_stores`; o nome em `TENANT_SCOPED_MODELS`. Client do Prisma regenerado.

- [ ] **Step 1:** em `schema.prisma`, o model com `///` de uma linha ("Q638: sem linha, o produto vale em todas as lojas; com linhas, só nelas."), `@@unique([emporio_product_id, establishment_id])`, `@@index([tenant_id])`, `@@index([establishment_id])`, e as três relações com `onDelete: Cascade` (tenant, produto, loja). Acrescentar o lado inverso em `Tenant`, `EmporioProduct` e `Establishment`.
- [ ] **Step 2:** `EmporioProductStore` em `TENANT_SCOPED_MODELS` (`src/lib/prisma.ts`).
- [ ] **Step 3:** gerar o SQL com `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` e a URL local inline. Tirar do SQL os dois `DROP INDEX` conhecidos (`WhatsAppProviderConfig_one_active`, `AnimalBatch_tenant_ear_tag_key`). Salvar em `migration.sql`. Não rodar `migrate dev`. A migração não grava linha nenhuma.
- [ ] **Step 4:** aplicar no Docker local com a URL inline (`npm run db:deploy`) e rodar `npx prisma generate`.
- [ ] **Step 5:** `npm run test:isolation`, `npm run test:drift` e `npx tsc --noEmit`, os três com as URLs locais inline. Esperado: verdes.

### Task 2: a regra única, a action de gravar e o produto com as lojas

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/lojas-do-produto.ts` (novo), `src/lib/actions/emporio-produto-lojas.ts` (novo), `src/lib/actions/emporio-catalogo.ts`, `src/lib/emporio/historico.ts`, `src/app/api/v1/emporio/products/stores/route.ts` (novo), `src/app/api/v1/emporio/products/route.ts`
**Depende-de:** T1
**Spec:** Q639, Q642, Q643, Q645, Q647, Q648 e a seção 6

**Interfaces:**
- Consumes: `EmporioProductStore` (T1); `lojasDoAtor`, `lojaVisivel`, `INCLUDE_PRODUTO`, `viewProduto` (`emporio-catalogo.ts`); `exigirUma` (`papel.ts`); `montarLinhasDeEstoque` (`emporio-estoque.ts`, sem mexer nele); `recusaSeMaquina` (`maquina.ts`); `registrarNoHistorico` (`historico.ts`).
- Produces, em `src/lib/emporio/lojas-do-produto.ts` (aceitam o `db` escopado e a transação, como o `ClientHistorico` de `historico.ts`):
  - `valeNaLojaWhere(lojaId: string)`: fragmento de `where` de `EmporioProduct`, "sem linha, ou com a linha desta loja";
  - `lerLojasDosProdutos(c, emporioProductIds?: string[]): Promise<Map<string, Set<string>>>`: só os produtos restritos, com as lojas marcadas. Produto ausente do mapa vale em todas;
  - `valeNaLoja(restritos: Map<string, Set<string>>, emporioProductId: string, lojaId: string): boolean`;
  - `gravarLojasDoProduto(tx, emporioProductId: string, storeIds: string[] | null): Promise<void>`: substitui as linhas; nulo apaga todas.
- Produces, em `emporio-catalogo.ts`:
  - `EmporioProductView` ganha `all_stores: boolean` e `stores: { id: string; name: string }[]` (D4);
  - `podeMudarLojasDoProduto(db, ator): Promise<boolean>`: passa na exigência de editar produto de hoje (`exigirUma` com `"chave:cadastrar_produto"` e `"entrada_fiscal"`) e enxerga todas as lojas ativas (`lojasDoAtor` nulo, ou contendo o id de cada loja ativa);
  - `listarProdutosEmporioAction` aceita `opts.establishment_id`;
  - `CriarProdutoEmporioInput` ganha `store_ids?: string[] | null`;
  - `lerProdutoEmporioAction` devolve em `prices` só as lojas em que o produto vale.
- Produces, em `emporio-produto-lojas.ts`:
  - `type LojaRecusada = { emporio_product_id: string; product_name: string; establishment_id: string; establishment_name: string; balance: number; base_unit: string }`;
  - `definirLojasDosProdutosAction(db, ator, input: { product_ids: string[]; store_ids: string[] | null }): Promise<ActionResult<{ changed: string[]; refused: LojaRecusada[] }>>`.
- Produces: `PUT /api/v1/emporio/products/stores`; `GET /api/v1/emporio/products?establishment_id=`; `POST /api/v1/emporio/products` com `store_ids`.

- [ ] **Step 1:** escrever `lojas-do-produto.ts` com as quatro funções acima. Loja arquivada não ganha tratamento especial aqui: produto com linha só de loja arquivada já não vale em loja ativa nenhuma, pela própria regra.
- [ ] **Step 2:** `emporio-catalogo.ts`: a view com `all_stores` e `stores`; `podeMudarLojasDoProduto`; o filtro `establishment_id` na lista (loja inexistente ou fora do alcance de quem pede: 404 no campo `establishment_id`, "Loja não encontrada."); `prices` filtrado no detalhe.
- [ ] **Step 3:** `criarProdutoEmporioAction` aceita `store_ids` nos dois modos (produto novo e produto da fazenda). Ausente ou nulo: nada a gravar. Lista: exige `podeMudarLojasDoProduto` (senão 403 no campo `store_ids`, "Só quem enxerga todas as lojas muda as lojas de um produto."), valida como o Step 4 e grava as linhas na mesma transação do produto. Nada mais muda na criação: `criarProdutoPelaNotaAction` e os demais chamadores não passam o campo.
- [ ] **Step 4:** `definirLojasDosProdutosAction`, nesta ordem:
  1. a exigência de editar produto de hoje (a frase dela), depois "enxerga todas as lojas" (403, "Só quem enxerga todas as lojas muda as lojas de um produto.");
  2. tirar repetidos de `product_ids` e de `store_ids`; `product_ids` vazio: 422 "Escolha pelo menos um produto."; mais de 500: 422 "Escolha até 500 produtos por vez."; `store_ids` lista vazia: 422 "Marque pelo menos uma loja, ou escolha Todas as lojas.";
  3. loja de `store_ids` que não existe no tenant ou está arquivada: 404 no campo `store_ids`; produto que não existe no tenant: 404 no campo `product_ids`; algum produto é máquina (`recusaSeMaquina`): 422 no campo `product_ids`. Produto arquivado é aceito;
  4. ler uma vez o saldo de todos os pares das lojas ativas (D5);
  5. para cada produto, em transação própria: lojas que saem = lojas ativas em que ele valia e deixa de valer. Se alguma tem saldo diferente de zero (positivo ou negativo), nada é gravado para esse produto e cada par bloqueado vira uma entrada de `refused` (D2). Senão, `gravarLojasDoProduto` e `registrarNoHistorico` (ação nova `"produto.lojas"`, `target_type: "produto"`, resumo "Mudou as lojas de {produto}", e a mudança com o antes e o depois escritos como "Todas as lojas" ou os nomes das lojas). Produto que já está com a lista pedida não é gravado nem entra em lista nenhuma;
  6. responder 200 com `changed` e `refused`.
- [ ] **Step 5:** a ação nova em `AcaoDoHistorico` (`historico.ts`), e em todo mapa que o tipo exigir (o `tsc` aponta).
- [ ] **Step 6:** as rotas. `PUT products/stores`: `guardEmporio("write")`, Zod (`product_ids` lista de texto, `store_ids` lista de texto ou nulo), `apiErroDeZod`, `respostaDaAction`. `GET products` repassa `establishment_id`. `POST products` aceita `store_ids` (lista de texto, nula ou ausente).
- [ ] **Step 7:** rodar `npx tsx scripts/m287-emporio-produto-por-loja.test.ts` (da T2b). Esperado: seções 1, 2, 3, 4 e 7 verdes, e a parte da 8 que não fala de estoque. As seções 5 e 6 ainda falham: são da T3 e da T4. Se a suíte ainda não estiver em disco (a T2b corre junto), relate isso: a sessão principal roda depois de commitar as duas.
- [ ] **Step 8:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Relatar os arquivos tocados.

### Task 2b: a suíte `m287`, escrita da spec

**Agente:** `prova-suite`
**Arquivos:** `scripts/m287-emporio-produto-por-loja.test.ts` (novo)
**Depende-de:** T1
**Spec:** o documento inteiro; seção 8 para a lista de provas

**Interfaces:**
- Consumes: os nomes do bloco "Produces" das T2, T3 e T4, e nada da implementação delas. `_maquina-de-teste.ts` para montar e limpar o mundo; molde de arquivo: `scripts/m286-emporio-aviso-de-conta-lancada.test.ts`.

O mundo: tenant A com três lojas ativas (L1, L2, L3) e o Dono; um Gestor só da L1 que edita produto; um Gestor ligado às três lojas; um Vendedor sem chave. Tenant B com uma loja e o Dono. Chame as rotas pelo handler, com `Request` construído. Importe handler e função das tarefas seguintes com `await import()` dentro da seção, para a seção cair sozinha enquanto a tarefa não chegou.

- [ ] **Step 1, seção 1 (modelo e isolamento):** produto recém-criado responde `all_stores: true` e `stores: []`. `PUT` com `store_ids: [L1]` responde 200, `changed: [P]`, `refused: []`, e o detalhe passa a `all_stores: false`, `stores` com a L1. A mesma chamada de novo: `changed: []`. `store_ids: null` volta a `all_stores: true`. Dono do B com produto do A: 404 em `product_ids`. Dono do A com loja do B: 404 em `store_ids`. Nos dois, nenhuma linha gravada.
- [ ] **Step 2, seção 2 (recusas):** cada linha da tabela da seção 6 da spec, com status e campo; as duas frases da D3; 501 ids; máquina misturada com produto comum recusa a chamada inteira; ids repetidos contam uma vez.
- [ ] **Step 3, seção 3 (Q642):** produto em todas as lojas, com saldo 12 na L2: `store_ids: [L1]` responde 200, `changed: []`, e `refused` com um item (`establishment_id` L2, `balance` 12, `base_unit`, os dois nomes); o produto continua em todas. Lote com um produto livre e esse: o livre em `changed`, o outro em `refused`. Saldo negativo bloqueia. Compra não recebida para a L2 não bloqueia. Produto com saldo em duas lojas que saem: duas entradas, na ordem da D2.
- [ ] **Step 4, seção 4 (produto e lista):** `GET products?establishment_id=L1` traz o produto em todas e o restrito à L1, e não traz o restrito à L2. Gestor da L1 pedindo `establishment_id=L2`: 404. `prices` do restrito à L1 só tem a L1. `POST products` com `store_ids: [L1]` cria já restrito; sem o campo, em todas; pelo Gestor da L1 com `store_ids`: 403 no campo `store_ids`.
- [ ] **Step 5, seção 5 (estoque, T3):** produto restrito à L1 e sem saldo: `GET stock?establishment_id=L2` não o traz, e o da L1 traz com `outside_product_stores: false`; `GET products/[id]/stock` traz só a L1. Estoque inicial de 5 na L2 para esse produto é aceito (Review Focus 1), e a contagem na L3, com saldo zero, também. Depois disso a L2 traz o produto com `outside_product_stores: true` e, mesmo com limite mínimo 10 gravado para o par, `needs_restock: false`; `GET stock/restock` não o lista na L2. Controle: par que vale, abaixo do mínimo, continua pedindo reposição. O total do consolidado é igual antes e depois de restringir.
- [ ] **Step 6, seção 6 (venda e etiquetas, T4):** `carregarCatalogoDeVenda(db, [L1, L2])` traz o produto em todas com `lojas: null` e o restrito com `lojas: [L1]`, e nenhum produto some do catálogo (Review Focus 5). `valeNaLojaDaVenda(restrito, L2)` é falso; com a L1 e com `""`, verdadeiro. `itensDeEtiqueta(db, [L2])` não traz apresentação do restrito à L1; com `[L1, L2]` traz, com `lojas: [L1]`.
- [ ] **Step 7, seção 7 (Q647 e histórico):** Gestor só da L1: `PUT` responde 403 com "Só quem enxerga todas as lojas muda as lojas de um produto." Vendedor sem chave: 403. Gestor ligado às três lojas: 200. O histórico guarda `action: "produto.lojas"`, `target_type: "produto"`, o id do produto e a mudança com "Todas as lojas" antes e o nome da loja depois.
- [ ] **Step 8, seção 8 (loja nova e arquivada):** loja nova criada pela rota: o estoque dela traz o produto em todas e não traz o restrito. Produto restrito a uma loja que é arquivada: `all_stores: false`, `stores: []`, fora de `GET products?establishment_id=` de qualquer loja ativa. `PUT` marcando a loja arquivada: 404. `PUT` com outra loja: no banco fica só a linha nova. Loja arquivada com saldo não bloqueia.
- [ ] **Step 9:** `process.exit(falhas === 0 ? 0 : 1)` e o texto impresso com "Módulo 39". Rodar: enquanto as T2, T3 e T4 não chegarem, as seções delas falham, e isso é o esperado. Relatar quais falharam e por quê.

### Task 3: o estoque só das lojas do produto

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-estoque.ts`
**Depende-de:** T2
**Spec:** Q640 (itens 1 e 2), Q641, seção 9

**Interfaces:**
- Consumes: `lerLojasDosProdutos`, `valeNaLoja` (T2).
- Produces: `StockLine` ganha `outside_product_stores: boolean`. `montarLinhasDeEstoque(c, lojas, opts: { emporio_product_id?: string; todosOsPares?: boolean })`.

- [ ] **Step 1:** em `montarLinhasDeEstoque`, ler os produtos restritos uma vez. Para cada par: se o produto não vale na loja e o saldo físico da loja é zero, o par é pulado, salvo com `todosOsPares`. Par que não vale e tem saldo diferente de zero sai com `outside_product_stores: true`, `needs_restock: false` e `suggested_qty: null` (D11). Nos demais, `outside_product_stores: false`. No modo de custo por empresa, o que decide é o saldo físico da loja, e não o saldo da empresa.
- [ ] **Step 2:** `saldoAtual` passa `todosOsPares: true`. É a única chamada que o usa: ela serve ao estoque inicial e à contagem e devolve "Produto não encontrado" sem a linha.
- [ ] **Step 3:** conferir os chamadores, sem mudar contrato: `saldoDaLojaAction`, `saldoDoProdutoAction`, `estoqueConsolidadoAction`, `precisaReporAction`, e `emporio-estoque-resultado.ts` (soma por saldo; não muda). Conferir que `lerPecas` da ficha da máquina (`maquinas-usadas/[id]/page.tsx`) trata produto sem linha como saldo zero; se não tratar, relatar em vez de mexer na tela.
- [ ] **Step 4:** rodar o `m287`: seção 5 e o resto da 8 verdes. Rodar também as suítes de estoque que já existem e leem essas actions (ache com `grep -l "saldoDaLojaAction\|stock/route\|precisaRepor" scripts/*.test.ts`) e relatar o resultado de cada uma.
- [ ] **Step 5:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.

### Task 4: Vender, orçamento e etiquetas

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/catalogo-venda.ts`, `src/app/(dashboard)/emporio/_components/venda-estado.ts`, `src/app/(dashboard)/emporio/_components/venda-campos-itens.tsx`, `src/app/(dashboard)/emporio/produtos/etiquetas/_dados.ts`, `src/app/(dashboard)/emporio/produtos/etiquetas/_components/etiquetas-escolha.tsx`
**Depende-de:** T2
**Spec:** Q640 (itens 3 e 4), Q646, seção 7

**Interfaces:**
- Consumes: `lerLojasDosProdutos` (T2).
- Produces: `ProdutoVenda.lojas: string[] | null` (nulo: todas); `valeNaLojaDaVenda(p: ProdutoVenda, lojaId: string): boolean` em `venda-estado.ts` (verdadeiro com loja `""`, D7); `ItemDeEtiqueta.lojas: string[] | null`.

- [ ] **Step 1:** `carregarCatalogoDeVenda` preenche `lojas` em cada produto. Ele não tira produto do catálogo: o navegador precisa do produto de outra loja para os dois avisos, e a regra `manter` continua como está.
- [ ] **Step 2:** `valeNaLojaDaVenda` em `venda-estado.ts`. O arquivo é de cliente: não importar nada de `src/lib/actions` nem de `lojas-do-produto.ts`.
- [ ] **Step 3:** `venda-campos-itens.tsx`: a busca e o leitor de código trabalham sobre os produtos que valem na loja escolhida.
  - Busca por texto: embaixo dos resultados (ou no lugar de "Nenhum produto com esse nome.", quando só sobrou produto de outra loja), "1 produto com esse nome é de outra loja." ou "{n} produtos com esse nome são de outras lojas."
  - Leitor de código: se o código é de um produto que existe e não vale na loja, não adiciona e mostra "{produto} não é vendido na loja {loja}. Para vender aqui, inclua a loja no cadastro do produto." O "Nenhum produto com o código ..." fica só para código que não existe.
  - Item que já está na tela não muda ao trocar de loja (Q646).
- [ ] **Step 4:** `itensDeEtiqueta` preenche `lojas` e deixa de fora o item que não vale em nenhuma das lojas pedidas. `etiquetas-escolha.tsx` lista, para a loja escolhida, só o item que vale nela (D10).
- [ ] **Step 5:** rodar o `m287`: seção 6 verde. `npx tsc --noEmit`, `npm run lint`, `npm run check`.
- [ ] **Step 6:** abrir o Vender e as etiquetas no `next dev` com um produto restrito e relatar o que viu (a prova completa é da T8).

### Task 5: o campo, o painel e a lista de Produtos

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/lojas-do-produto-campo.tsx` (novo), `src/app/(dashboard)/emporio/_components/lojas-do-produto-form.tsx` (novo), `src/app/(dashboard)/emporio/_components/produto-novo-form.tsx`, `src/app/(dashboard)/emporio/produtos/page.tsx`, `src/app/(dashboard)/emporio/produtos/_components/produtos-tabela.tsx` (novo)
**Depende-de:** T2
**Spec:** Q643, Q644, Q645, seção 7

**Interfaces:**
- Consumes: `PUT /api/v1/emporio/products/stores`, `POST products` com `store_ids`, `all_stores` e `stores` na view, `podeMudarLojasDoProduto` (T2); `apiPut` (`client-api.ts`); a receita de painel de escrita de `.claude/rules/ui.md`.
- Produces:
  - `LojasDoProdutoCampo({ id, lojas, value, onChange, disabled })`, com `value: string[] | null` (nulo: "Todas as lojas") e `lojas: { id: string; name: string }[]`;
  - `LojasDoProdutoForm({ produtoIds, nomeDoProduto?, inicial, lojas, trigger })`: um id é o modo ficha, vários é o modo lote. A T6 usa o modo ficha.

- [ ] **Step 1:** `LojasDoProdutoCampo`: as duas opções ("Todas as lojas", "Só estas") e uma caixinha por loja, no molde das caixinhas de Espécie de `dados-comerciais-form.tsx`. Dica "Em Todas as lojas, uma loja nova entra sozinha." Escolher "Só estas" com nada marcado não envia: recusa "Marque pelo menos uma loja, ou escolha Todas as lojas." embaixo do campo.
- [ ] **Step 2:** `LojasDoProdutoForm`, um `FormSheet` com o campo `store_ids` no `ORDEM`. Título "Lojas deste produto" na ficha e "Definir lojas" no lote. Depois do `PUT`:
  - ficha, com `refused`: a recusa vai embaixo do campo, "A loja {loja} ainda tem {quantidade} de {produto}. Transfira ou ajuste o estoque antes de tirar a loja.", com a primeira entrada;
  - lote, com `refused`: o painel fica aberto e mostra "{n} produtos atualizados." (quando n maior que zero), "Ficaram como estavam, porque ainda têm estoque na loja que saiu:" e uma linha por entrada, "{produto}: {quantidade} em {loja}";
  - sem `refused`: fecha, `router.refresh()` e avisa "1 produto atualizado." ou "{n} produtos atualizados." (D12 quando nada mudou).
  `{quantidade}` com o formato de quantidade e unidade da tela Estoque (`numeroBr` e `UNIDADE_BASE_SUFIXO` de `_components/formato`).
- [ ] **Step 3:** `produto-novo-form.tsx` (só o formulário de produto novo, não o de produto da fazenda): o campo `store_ids` entra no `ORDEM_NOVO`, aparece só para quem pode (`podeMudarLojas`, calculado na página) e vai no `POST`.
- [ ] **Step 4:** `produtos/page.tsx`: filtro "Loja" (`?loja=`, com "Todas as lojas" e as lojas ativas que a pessoa enxerga), preservado na paginação, no "Limpar busca" e no "mostrar arquivados". Coluna "Lojas": "Todas", os nomes quando são até duas, "{n} lojas", ou "Nenhuma" (D4). Se a conferência 23 reprovar o filtro, usar `EscolhaComBusca`.
- [ ] **Step 5:** `produtos-tabela.tsx` (cliente) recebe as linhas da página e os ids do filtro (D8). Para quem pode: caixinha por linha, caixinha do cabeçalho (marca a página), "Marcar os {total} do filtro" quando o filtro tem mais de uma página, e a barra "{n} marcados" com "Definir lojas", que abre o `LojasDoProdutoForm` em modo lote (campo começando em "Todas as lojas"). Quem não pode vê a tabela como hoje, mais a coluna "Lojas". A barra é um componente que aceita outras ações: o plano do segmento acrescenta a dele.
- [ ] **Step 6:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Abrir a lista a 390 px no `next dev`: a barra quebra de linha e a página não ganha rolagem horizontal. Relatar o que viu.

### Task 6: a ficha do produto e a tela Estoque

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/produtos/[id]/page.tsx`, `src/app/(dashboard)/emporio/estoque/page.tsx`
**Depende-de:** T3, T5
**Spec:** Q640 (itens 1 e 2), Q641, Q643, seção 7

**Interfaces:**
- Consumes: `LojasDoProdutoForm` em modo ficha (T5); `outside_product_stores` (T3); `all_stores`, `stores`, `podeMudarLojasDoProduto` (T2).

- [ ] **Step 1:** ficha, em Dados comerciais: a linha "Lojas deste produto" com "Todas as lojas" ou os nomes, e o editar (`LojasDoProdutoForm`) só para quem pode. Máquina usada não ganha a linha.
- [ ] **Step 2:** ficha, "Estoque por loja": o cartão com `outside_product_stores` leva a marca "Fora das lojas do produto". Em produto restrito, embaixo dos cartões: "Para lançar estoque em outra loja, inclua a loja em Lojas deste produto."
- [ ] **Step 3:** ficha sem loja para mostrar, em "Estoque por loja" e em "Preço por loja": produto restrito com `stores` vazio diz "As lojas marcadas estão arquivadas. Este produto não aparece em nenhuma loja."; produto restrito com lojas que a pessoa não enxerga diz "Este produto não é das lojas que você acessa.". "Nenhuma loja cadastrada" fica só para a conta sem loja, e "Sem apresentação ativa" continua vindo antes.
- [ ] **Step 4:** tela Estoque, aba Tudo: a linha com `outside_product_stores` leva a marca "Fora das lojas do produto".
- [ ] **Step 5:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Abrir a ficha de um produto restrito e a de um com saldo fora da lista no `next dev`, e relatar o que viu.

### Task 7: `/docs/api`

**Agente:** `servidor-acao`
**Arquivos:** `src/app/(public)/docs/api/endpoints.ts`
**Depende-de:** T2, T3

- [ ] **Step 1:** entrada nova de `PUT /api/v1/emporio/products/stores`, com o corpo, a resposta (`changed`, `refused`), as recusas e quem pode. `products` (GET e POST) documenta `establishment_id`, `store_ids`, `all_stores` e `stores`. `products/[id]` diz que `prices` só traz as lojas do produto. `stock`, `products/[id]/stock`, `stock/consolidated` e `stock/restock` documentam `outside_product_stores` e que o par fora da lista com saldo zero não vem.
- [ ] **Step 2:** `npm run test:docs-api` e `npm run check`.

### Task 8: o cenário e o roteiro de navegador

**Agente:** `prova-viva`
**Arquivos:** `scripts/_cenario-emporio-produto-por-loja.ts` (novo), `scripts/navegador/emporio-produto-por-loja.py` (novo)
**Depende-de:** T4, T6, T7
**Spec:** seção 8

- [ ] **Step 1:** o cenário (molde: `scripts/_cenario-emporio-fiscal.ts`, com `exigirBancoLocal()`): três lojas de teste (Matriz, Filial e Depósito), o Dono e um Gestor só da Matriz com a chave de cadastrar produto; um produto em todas as lojas; um restrito à Matriz, com preço e código de barras; um com saldo na Filial; um restrito à Filial; e 25 produtos com o mesmo começo de nome, para o filtro ter duas páginas. Grava os ids no arquivo de dados que o roteiro lê.
- [ ] **Step 2:** o roteiro, com a sessão do Dono e, no passo 7, a do Gestor:
  1. produto novo com "Só estas" e a Matriz: a ficha mostra só a Matriz em "Estoque por loja" e em "Preço por loja";
  2. na ficha, voltar para "Todas as lojas": as três lojas aparecem. No produto com saldo na Filial, tirar a Filial: a frase da recusa com a quantidade, embaixo do campo, e a lista não muda;
  3. lista de Produtos: filtrar pela Filial; conferir a coluna "Lojas"; filtrar pelos 25, marcar a página, "Marcar os 25 do filtro", "Definir lojas" com a Matriz: "25 produtos atualizados.". Repetir com um lote que inclui o produto com saldo na Filial: o painel lista o recusado e atualiza os outros;
  4. tela Estoque da Filial: o produto restrito à Matriz não aparece. Dar estoque inicial a ele na Filial pela API e recarregar: aparece com "Fora das lojas do produto";
  5. Vender na Filial: buscar o produto da Matriz pelo nome mostra "1 produto com esse nome é de outra loja."; ler o código dele mostra a frase do leitor e não adiciona. Na Matriz, o mesmo produto entra. Um orçamento salvo com esse item, aberto depois de restringir o produto, mantém o item;
  6. etiquetas: com a Filial escolhida, o produto da Matriz não está na lista;
  7. Gestor da Matriz: na lista não há caixinha nem barra; na ficha a linha "Lojas deste produto" não tem editar; a ficha do produto restrito à Filial diz "Este produto não é das lojas que você acessa.";
  8. a 390 px: a lista com a barra do lote e o painel "Definir lojas" sem rolagem horizontal da página.
- [ ] **Step 3:** provar nos dois sentidos, um de cada vez, restaurando e conferindo com `git status`: `valeNaLojaDaVenda` sempre verdadeiro (o passo 5 tem de reprovar); a recusa da Q642 desfeita (o `m287` seção 3 tem de reprovar); o filtro de `montarLinhasDeEstoque` desfeito (o `m287` seção 5 e o passo 4 têm de reprovar).
- [ ] **Step 4:** ver as fotos do roteiro (ficha, lista com a barra, painel com recusado, Vender com os avisos) e relatar o que o olho achou. Encerrar o Chrome de testes.

### Task 9: fecho

**Agente:** sessão principal
**Depende-de:** todas

- [ ] **Step 1:** `package.json`: `test:m287`. `npm run check` (reprova suíte em disco sem entrada).
- [ ] **Step 2:** `npm run textos-defasados` e corrigir roteiro e suíte que esperem frase antiga ("Nenhuma loja cadastrada", "Nenhum produto com esse nome." e a coluna nova da lista de Produtos são os candidatos).
- [ ] **Step 3:** suíte inteira em quatro cópias do banco local (regra do handoff: `test:all -- --so=`, um índice do Redis por grupo).
- [ ] **Step 4:** todos os roteiros `emporio-*` com o cenário limpo antes de cada um, em duas pistas isoladas, janela visível. Vermelho repete sozinho antes de contar; o que persistir entra no relatório com a causa. Rodar `fiscal:matriz` e `administrativo:matriz`: 0 divergências, com as contagens de antes (não há rota GET nova).
- [ ] **Step 5:** juiz final em Opus sobre o range inteiro da branch, só com a spec e o range. Achado Crítico ou Importante volta para a tarefa dona.
- [ ] **Step 6:** dívidas do que ficou para depois em `docs/agents/dividas.md` (próximo número livre), handoff atualizado dentro do teto, commit, push da branch, CI verde.
- [ ] **Step 7:** com autorização do usuário: ensaio da migração em produção numa transação com `ROLLBACK` (roteiro da memória "Ensaio de migração sem Neon CLI").
- [ ] **Step 8:** relatório ao usuário: o que passou, o que faltou, o que fica para o olho humano (aparelho real, tema escuro, produção) e a mensagem pronta para a cliente, explicando como marcar as lojas em lote. Só então pedir a autorização, nesta ordem: migração no Neon (URL Direct), merge e push na `main`.
- [ ] **Step 9:** depois de publicado: quem marca as lojas dos produtos é a cliente, pelas telas. O agente não escreve na conta da Da Mata.

## Ruling esperado de quem executa

- Se aparecer outra tela de consulta ou de venda que mostre o produto fora das lojas dele, ela se fecha na tarefa dona e ganha asserção no `m287` ou no roteiro. Lista de escolha de entrada de mercadoria (compra, nota, transferência, lista de compra) não se fecha: fica com todos os produtos.
- Se incluir as lojas em `INCLUDE_PRODUTO` quebrar quem monta `ProdutoRow` à mão, as lojas podem ser lidas à parte com `lerLojasDosProdutos`. O contrato da view não muda.
- Se a suíte e a spec discordarem, a spec vence. O implementador não edita a suíte: relata, e a sessão principal devolve ao `prova-suite`.
- Se alguma suíte antiga de estoque cair porque esperava o par com saldo zero numa loja, o esperado dela não muda: nenhum produto de suíte antiga é restrito, então a queda é defeito do filtro.
