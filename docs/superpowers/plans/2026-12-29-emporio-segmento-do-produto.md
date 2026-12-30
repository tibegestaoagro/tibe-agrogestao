# Empório, segmento do produto: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a conta cadastra segmentos de produto, cada produto do Meu Empório pode ter zero, um ou vários, e o segmento filtra a lista de Produtos e a aba Tudo do Estoque. Com um segmento escolhido, o Estoque mostra o valor em estoque por produto e o total, na tela e numa folha A4.

**Architecture:** duas tabelas novas (`EmporioSegment` e a ligação `EmporioProductSegment`). A regra "que segmentos o produto tem" mora num arquivo só (`src/lib/emporio/segmentos-do-produto.ts`), e as leituras passam por ele, como já é com as lojas do produto. O segmento só filtra e relata: nenhuma leitura de venda, orçamento, etiqueta, compra ou nota muda. O valor em estoque reusa a regra de `src/lib/emporio/estoque-a-custo.ts`, a mesma de Estatísticas.

**Tech Stack:** Next.js 16, TypeScript, Prisma 7, PostgreSQL. Suítes em `scripts/mNNN-*.test.ts` (tsx, banco local). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-29-emporio-ajustes-29-12-design.md`, seção 10 (Q632 a Q637), com as restrições da seção 3 e o que a seção 13 deixa para quem executa. O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write). Regra de negócio em `src/lib/actions/*`. Ordem action, rota, tela.
- **Migração no Neon, merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` lido na hora.
- **Este plano tem uma migração** (`20261230120000_emporio_segmento_do_produto`), só aditiva e sem dado. Ela vai ao Neon antes do push da `main` (invariante 3). Num rollback, o código antigo funciona com as duas tabelas novas, e elas não devem ser apagadas.
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento (nome de loja, de pessoa, de segmento dela). Cenário, suíte e roteiro usam nomes de teste (Grãos, Ferramentas, Peças; lojas Matriz e Filial). `docs/ajustes-2*122026/` fica fora do git.
- Branch de trabalho: `emporio-segmento-do-produto` (já existe, com este plano).
- **O segmento não esconde produto em tela nenhuma (seção 10.2).** Nenhuma leitura de Vender, orçamento, etiquetas, compra, nota, transferência ou produção ganha filtro. Quem se pegar escrevendo um, parou no lugar errado.
- **Conta sem segmento cadastrado não vê nada novo** (D5): as telas ficam como hoje. O Tibé tem outras contas.
- Suíte nova: `m288`, com `process.exit` no fim e o texto impresso dizendo "Módulo 39". **O `package.json` é da sessão principal** (T9). O subagente roda a suíte com `npx tsx scripts/m288-emporio-segmento-do-produto.test.ts` e as duas URLs inline.
- Textos exatos entre aspas neste plano são para usar como estão. O `id` do `<Field>` é o nome do campo na API (tabela da seção "Contrato").
- Tela é do `tela-pagina`; action e rota, do `servidor-acao`; schema, do `servidor-dados`; suíte e matriz, do `prova-suite`. Token semântico de cor, nunca cor crua. Tela nunca edita linha de base.
- Modelos: implementação e revisão em Sonnet, exploração em Haiku, juiz final em Opus sobre o range inteiro.
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, só o que o código não mostra, com o código da decisão).
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar, encerrar o Chrome de testes.
- Contenção (pedido do usuário em 29/12): onde a pessoa da loja pode repetir um engano pela tela, a tela diz o caminho certo. Aqui: nome repetido, nome de arquivado, o total que é do filtro e não da página, e o segmento que não esconde.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano. Cada uma segue da spec, mas a escolha fina é minha. **As três primeiras mudam o que a Agromax vê, e merecem um sim ou um não explícito.**

- **D1, quem vê o valor.** A coluna "Valor", o pé com o total e o botão "Imprimir" só aparecem para quem abre Estatísticas (Dono, Gerente geral, Gestor e Financeiro). É a regra que o relatório de estoque de Estatísticas já usa. O filtro de segmento, sem valor, é de todos que abrem Produtos e Estoque. A API devolve o valor da linha a quem já lê quantidade e custo: não é dado novo.
- **D2, a folha impressa é nova.** A Q637 diz que a folha impressa do estoque respeita o filtro, mas hoje a tela Estoque não imprime. Este plano cria a folha A4 "Estoque a custo" (`/emporio/imprimir/estoque`), com todas as linhas do filtro, sem paginação, e o mesmo acesso da D1.
- **D3, máquina usada fica de fora.** Ela não aparece em Produtos nem no Estoque, então não recebe segmento nesta entrega. Um segmento de tratores cobre peças e implementos; a máquina em si continua em Gestão de Máquinas.
- **D4, nomes.** Models `EmporioSegment` e `EmporioProductSegment`. Regra em `src/lib/emporio/segmentos-do-produto.ts`. Actions em arquivo novo, `src/lib/actions/emporio-segmentos.ts`. Rotas `segments`, `segments/[id]` e `products/segments`.
- **D5, conta sem segmento.** Sem nenhum segmento cadastrado (ativo ou arquivado), a coluna, o filtro, o campo do produto e a ação do lote não aparecem. Só o botão "Segmentos", para quem cadastra.
- **D6, o nome.** Guardado sem espaço nas pontas e com um espaço só entre palavras, até 40 caracteres. A unicidade usa uma coluna-chave (`name_key`: minúsculas e sem acento), com índice único por conta. O arquivado continua ocupando o nome: criar outro igual é recusado com a frase que manda reativar.
- **D7, apagar não existe.** A tela tem criar, renomear, arquivar e reativar. Com isso "segmento em uso não se apaga" vale por construção. Segmento criado por engano se renomeia ou se arquiva.
- **D8, cadastro em página própria.** `/emporio/produtos/segmentos`, aberta pelo botão "Segmentos" da tela Produtos. Botão e página só para quem mexe no cadastro (`gestor_da_loja`: Dono, Gerente geral e Gestor). Para os outros, `notFound()`.
- **D9, quem marca.** Produto novo, editar e lote usam a exigência de editar produto de hoje (`chave:cadastrar_produto` ou `entrada_fiscal`). Não há a condição de enxergar todas as lojas, porque segmento não é loja.
- **D10, `segment_ids` no produto.** É a lista inteira dos segmentos ativos do produto. A ligação com segmento arquivado fica como está (Q633). Id de arquivado que o produto já tem é aceito e continua; id de arquivado que ele não tem, ou id que não existe: 404.
- **D11, lote.** Corpo com `product_ids`, `add_segment_ids` e `remove_segment_ids`. Limite de 500, como o das lojas. `changed` só traz produto cujo conjunto mudou de fato. Uma transação por produto, com uma linha de histórico cada. Tirar segmento arquivado é aceito pela API; a tela só oferece os ativos.
- **D12, "Sem segmento".** É o produto sem ligação nenhuma, nem com arquivado. Na tela, `?segmento=sem`; na API, `segment_id=none`.
- **D13, filtro com id estranho.** Id que não existe não é erro: a lista vem vazia, e o botão do filtro diz "Segmento fora da lista". Segmento arquivado não aparece na escolha, mas filtra pela URL, e o botão mostra o nome com "(arquivado)".
- **D14, a conta do valor.** Por par loja e produto: quantidade vezes custo médio (`average_cost`), por `situacaoDoEstoque` e `valorDoEstoqueCent`. Saldo negativo e saldo sem custo ficam fora do total e são contados, com as frases de Estatísticas. Em "todas as lojas", o valor do produto é a soma das lojas: uma loja negativa não abate a outra.
- **D15, o pé.** Soma o filtro inteiro, não a página, e diz quantos produtos somou. Quantidade nunca é somada. A coluna e o pé aparecem com qualquer filtro de segmento ligado, inclusive "Sem segmento"; sem filtro, a aba fica como hoje.
- **D16, navegação do filtro.** Trocar o segmento volta para a página 1. "Buscar" mantém o segmento; "Limpar busca" tira. No Estoque o filtro só existe na aba Tudo, e ir para "Precisa repor" tira o segmento da URL.
- **D17, histórico.** Ações novas: `segmento.criar`, `segmento.editar`, `segmento.arquivar`, `segmento.reativar` e `produto.segmentos` (o lote). Editar o produto pelo formulário grava em `produto.editar`, com a mudança "Segmentos". O alvo `segmento` aponta para `/emporio/produtos/segmentos`.
- **D18, a suíte vem da spec.** `prova-suite` escreve o `m288` na onda 2, sem ler a implementação. Implementador não edita a suíte: se ela e a spec discordarem, ele relata.

## Contrato: campos, rotas e recusas

`SegmentView = { id: string; name: string; archived: boolean; product_count: number }`. `product_count` conta produto não arquivado e que não é máquina.

| rota | corpo ou consulta | resposta |
|---|---|---|
| `GET /api/v1/emporio/segments` | arquivados pelo mesmo parâmetro de `GET products` (`incluirArquivados`) | `SegmentView[]`, por nome |
| `POST /api/v1/emporio/segments` | `{ name }` | 201, `SegmentView` |
| `PATCH /api/v1/emporio/segments/[id]` | `{ name?, archived? }` | 200, `SegmentView` |
| `PUT /api/v1/emporio/products/segments` | `{ product_ids, add_segment_ids, remove_segment_ids }` | 200, `{ changed: string[] }` |
| `GET /api/v1/emporio/products` | `segment_id=<id>` ou `none` | cada produto com `segments: { id, name, archived }[]` |
| `POST /api/v1/emporio/products`, `PATCH .../products/[id]` | `segment_ids?: string[]` | o produto, com `segments` |
| `GET /api/v1/emporio/stock`, `GET .../stock/consolidated` | `segment_id=<id>` ou `none` | cada linha com `stock_value`, `no_cost_stores`, `negative_stores` |

| caso | status | campo | frase |
|---|---|---|---|
| nome vazio | 422 | `name` | "Informe o nome do segmento." |
| nome com mais de 40 caracteres | 422 | `name` | "O nome do segmento tem até 40 caracteres." |
| nome de outro segmento ativo | 409 | `name` | "Já existe um segmento com esse nome." |
| nome de um segmento arquivado | 409 | `name` | "Já existe um segmento arquivado com esse nome. Reative em vez de criar outro." |
| `PATCH` sem `name` nem `archived` | 422 | `name` | "Informe o que mudar." |
| segmento do `PATCH` não achado (ou de outra conta) | 404 | | "Segmento não encontrado." |
| quem não é Dono, Gerente geral nem Gestor cria, renomeia ou arquiva | 403 | | a frase do `exigir`, com "mexer nos segmentos" |
| Caixa lê a lista | 403 | | a frase do `recusarCaixa`, com "ver os segmentos" |
| produto: `segment_ids` com id inexistente, ou arquivado que o produto não tem | 404 | `segment_ids` | "Segmento não encontrado." |
| lote: `product_ids` vazio | 422 | `product_ids` | "Escolha pelo menos um produto." |
| lote: mais de 500 produtos | 422 | `product_ids` | "Escolha até 500 produtos por vez." |
| lote: as duas listas de segmento vazias | 422 | `add_segment_ids` | "Marque o que acrescentar ou o que tirar." |
| lote: o mesmo segmento nas duas listas | 422 | `add_segment_ids` | "O mesmo segmento não pode ser acrescentado e tirado." |
| lote: segmento a acrescentar inexistente ou arquivado | 404 | `add_segment_ids` | "Segmento não encontrado." |
| lote: segmento a tirar inexistente | 404 | `remove_segment_ids` | "Segmento não encontrado." |
| lote: produto inexistente | 404 | `product_ids` | "Produto não encontrado." |
| lote: máquina entre os produtos | 422 | `product_ids` | a frase de `recusaSeMaquina`; nada é gravado |
| lote ou produto: quem não edita produto | 403 | | a frase da exigência de hoje |

Textos de tela, para usar como estão:

- Página Segmentos: título "Segmentos"; descrição "O segmento agrupa produtos para filtrar a lista e o estoque. Ele não esconde produto de ninguém."; botão "Novo segmento"; painéis "Novo segmento" e "Renomear segmento", campo "Nome"; colunas "Segmento", "Produtos" e "Ações"; selo "Arquivado"; vazio "Nenhum segmento cadastrado ainda."; avisos "Segmento criado.", "Segmento renomeado.", "Segmento arquivado.", "Segmento reativado.". Arquivar pede confirmação: "Arquivar o segmento?" e "Ele some das escolhas e continua nos produtos que já o têm. Dá para reativar depois.". Reativar não pede.
- Produto: campo "Segmentos", dica "Opcional. Serve para filtrar a lista de Produtos e o Estoque.". Na ficha, o item "Segmentos" traz os nomes separados por vírgula, o arquivado com " (arquivado)", e "Sem segmento" quando não há nenhum.
- Filtro: vazio "Todos os segmentos"; opção "Sem segmento"; busca "Pesquisar segmento", dica "Nome", lista "Segmentos", sem resultado "Nada com esse nome.", id estranho "Segmento fora da lista".
- Lote: botão "Definir segmentos"; painel "Definir segmentos"; por segmento, as opções "Não mexer", "Acrescentar" e "Tirar"; avisos "1 produto atualizado.", "N produtos atualizados." e "Nada mudou: os produtos já estavam assim.".
- Estoque: coluna "Valor"; pé "Valor em estoque do segmento, em N produtos: R$ X" (com "Sem segmento": "Valor em estoque dos produtos sem segmento, em N produtos: R$ X"; sem linha com valor, "sem valor a somar" no lugar do número); as frases de Estatísticas para o que fica fora ("N linhas com saldo e sem custo: o valor fica fora do total." e "N linhas com saldo negativo: o valor fica fora do total."); vazio com filtro "Nenhum produto com esse segmento." (com "Sem segmento": "Nenhum produto sem segmento."); botão "Imprimir".
- Folha: título "Estoque a custo"; linha "Segmento: <nome>", "Segmento: sem segmento" ou "Todos os segmentos"; a loja, ou "Todas as minhas lojas"; colunas "Produto", "Quantidade", "Custo médio" e "Valor"; pé "Valor total: R$ X" e as mesmas frases do que fica fora.

## Review Focus

Entradas que a spec implica e que mais provavelmente mordem. Cada uma tem a prova na tarefa dona.

1. **Nome que só difere por acento, maiúscula ou espaço, e o gêmeo arquivado.** "Grãos", "graos " e "GRÃOS" são o mesmo segmento. Criar o nome de um arquivado recebe a frase que manda reativar, e não a genérica. Prova: `m288` seção 2 (T2).
2. **Segmento arquivado no meio do caminho.** Produto com segmento arquivado, editado pelo formulário, não perde o arquivado. O filtro pela URL com o id arquivado continua trazendo os produtos. Prova: `m288` seções 4 e 6 (T2); roteiro, passo 6.
3. **Lote sujo.** Ids repetidos, máquina no meio, 501 ids, produto arquivado, o mesmo segmento para acrescentar e tirar, e acrescentar o que o produto já tem (não entra em `changed`). Prova: `m288` seção 5 (T2).
4. **O total é do filtro, não da página.** 25 produtos no segmento com 20 por página: o pé soma os 25 e é igual nas duas páginas. Linha negativa e linha sem custo ficam fora e são contadas. Em todas as lojas, a loja negativa não abate a positiva. Prova: `m288` seção 7 (T3); roteiro, passo 5 (T8).
5. **Quem não pediu não percebe.** Conta sem segmento tem as telas de hoje. E Vender, orçamento e etiquetas trazem os mesmos produtos antes e depois de marcar segmentos. Prova: `m288` seção 8 (T2b); roteiro, passos 1 e 8.

---

## Ondas

Tarefas com arquivo em comum nunca correm juntas. A ordem abaixo já respeita isso.

| onda | tarefas | por quê |
|---|---|---|
| 1 | T1 | os models novos precisam existir no client do Prisma |
| 2 | T2, T2b em paralelo | T2 é o núcleo; T2b escreve a suíte da spec e as matrizes, em arquivos próprios |
| 3 | T3, T4 em paralelo | arquivos disjuntos (T3: actions e rotas do estoque; T4: telas do cadastro, o campo e o filtro) |
| 4 | T5, T6, T7 em paralelo | T5: lista de Produtos; T6: Estoque e a folha; T7: só `endpoints.ts`. Se a máquina pesar, a T6 vai sozinha para a onda seguinte |
| 5 | T8 | a prova viva quebra regra de propósito: nunca junto de outra tarefa |
| 6 | T9 | fecho, na sessão principal |

### Task 1: as tabelas `EmporioSegment` e `EmporioProductSegment`

**Agente:** `servidor-dados`
**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/20261230120000_emporio_segmento_do_produto/migration.sql` (novo), `src/lib/prisma.ts`
**Depende-de:** nenhuma
**Spec:** Q632, Q633, seção 10.3

**Interfaces:**
- Produces: model `EmporioSegment { id, tenant_id, name, name_key, archived_at, created_at, updated_at }` e model `EmporioProductSegment { id, tenant_id, emporio_product_id, segment_id, created_at }`; relações `EmporioProduct.segments` e `EmporioSegment.products`; os dois nomes em `TENANT_SCOPED_MODELS`. Client do Prisma regenerado.

- [ ] **Step 1:** em `schema.prisma`, os dois models, cada um com `///` de uma linha ("Q632: segmento de produto, por conta; o nome não se repete nem com outra caixa ou acento." e "Q633: o produto tem zero, um ou vários segmentos."). `EmporioSegment`: `@@unique([tenant_id, name_key])` e `@@index([tenant_id])`. `EmporioProductSegment`: molde `EmporioProductStore`, com `@@unique([emporio_product_id, segment_id])`, `@@index([tenant_id])` e `@@index([segment_id])`. Todas as relações com `onDelete: Cascade` (tenant, produto, segmento): o tenant de teste é apagado em cascata, e nada apaga segmento pela aplicação (D7).
- [ ] **Step 2:** `EmporioSegment` e `EmporioProductSegment` em `TENANT_SCOPED_MODELS` (`src/lib/prisma.ts`).
- [ ] **Step 3:** gerar o SQL com `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` e a URL local inline. Tirar do SQL os dois `DROP INDEX` conhecidos (`WhatsAppProviderConfig_one_active`, `AnimalBatch_tenant_ear_tag_key`). Salvar em `migration.sql`. Não rodar `migrate dev`. A migração só cria: nenhum `ALTER` em tabela que já tem dado, nenhum `DROP`.
- [ ] **Step 4:** aplicar no Docker local com a URL inline (`npm run db:deploy`) e rodar `npx prisma generate`.
- [ ] **Step 5:** `npm run test:isolation`, `npm run test:drift` e `npx tsc --noEmit`, os três com as URLs locais inline. Esperado: verdes.

### Task 2: a regra única, o cadastro, o produto com segmentos e o lote

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/segmentos-do-produto.ts` (novo), `src/lib/actions/emporio-segmentos.ts` (novo), `src/lib/actions/emporio-catalogo.ts`, `src/lib/emporio/historico.ts`, `src/app/api/v1/emporio/segments/route.ts` (novo), `src/app/api/v1/emporio/segments/[id]/route.ts` (novo), `src/app/api/v1/emporio/products/segments/route.ts` (novo), `src/app/api/v1/emporio/products/route.ts`, `src/app/api/v1/emporio/products/[id]/route.ts`
**Depende-de:** T1
**Spec:** Q632 a Q636; a seção "Contrato" deste plano

**Interfaces:**
- Consumes: os dois models (T1); `semAcento`, `ehErroUnico`, `viewProduto`, `criarProdutoEmporioAction`, `editarProdutoEmporioAction`, `listarProdutosEmporioAction` (`emporio-catalogo.ts`); `exigir`, `exigirUma`, `recusarCaixa` (`papel.ts`); `recusaSeMaquina`; `registrarNoHistorico` (`historico.ts`). Molde de arquivo: `src/lib/emporio/lojas-do-produto.ts` e `src/lib/actions/emporio-produto-lojas.ts`.
- Produces, em `src/lib/emporio/segmentos-do-produto.ts` (aceitam o `db` escopado e a transação):
  - `type SegmentoDoProduto = { id: string; name: string; archived: boolean }`;
  - `prepararNome(nome: string): { name: string; name_key: string }` (D6);
  - `segmentoDaUrl(segmento: string | undefined): string | undefined`: `"sem"` vira `"none"`, vazio vira indefinido, o resto passa;
  - `temSegmentoWhere(filtro: string)`: fragmento de `where` de `EmporioProduct`. `"none"`: sem ligação nenhuma. Outro valor: com ligação para esse id;
  - `lerSegmentosDosProdutos(c, emporioProductIds?: string[]): Promise<Map<string, SegmentoDoProduto[]>>`: por nome. Produto ausente do mapa não tem segmento;
  - `gravarSegmentosAtivosDoProduto(tx, emporioProductId: string, segmentIds: string[]): Promise<void>`: substitui as ligações com segmento ativo e não toca nas de arquivado (D10).
- Produces, em `src/lib/actions/emporio-segmentos.ts`:
  - `type SegmentView` (seção "Contrato");
  - `listarSegmentosAction(db, ator, opts?: { incluir_arquivados?: boolean }): Promise<ActionResult<SegmentView[]>>`;
  - `criarSegmentoAction(db, ator, input: { name: unknown }): Promise<ActionResult<SegmentView>>`;
  - `editarSegmentoAction(db, ator, id: string, input: { name?: unknown; archived?: unknown }): Promise<ActionResult<SegmentView>>`;
  - `podeMarcarSegmentos(db, ator): Promise<boolean>`: passa na exigência de editar produto (D9);
  - `definirSegmentosDosProdutosAction(db, ator, input: { product_ids: string[]; add_segment_ids: string[]; remove_segment_ids: string[] }): Promise<ActionResult<{ changed: string[] }>>`.
- Produces, em `emporio-catalogo.ts`: `EmporioProductView` ganha `segments: SegmentoDoProduto[]`; `listarProdutosEmporioAction` aceita `opts.segment_id`; `CriarProdutoEmporioInput` e `EditarProdutoEmporioInput` ganham `segment_ids?: string[]`.
- Produces: as rotas da seção "Contrato", menos as duas de `stock` (T3).

- [ ] **Step 1:** escrever `segmentos-do-produto.ts` com o tipo e as cinco funções. `name_key` é `semAcento` do nome já limpo.
- [ ] **Step 2:** o cadastro em `emporio-segmentos.ts`. Ler: `recusarCaixa` com "ver os segmentos"; por nome; arquivado só com a opção. Criar e editar: `exigir` com `gestor_da_loja` e "mexer nos segmentos"; as recusas da tabela, nessa ordem; a corrida de dois nomes iguais cai no índice único e responde 409 (`ehErroUnico`). Antes de recusar por nome repetido, ler o dono do nome para escolher entre as duas frases. Renomear para o próprio nome com outra caixa é aceito. `archived: true` grava `archived_at`; `false` limpa. Cada escrita grava uma linha no histórico, na mesma transação (D17), com o nome antes e depois quando renomeia.
- [ ] **Step 3:** `emporio-catalogo.ts`: a view com `segments` (leitura à parte, por `lerSegmentosDosProdutos`, como as lojas: `INCLUDE_PRODUTO` e `ProdutoRow` não mudam); o filtro `segment_id` na lista, por `temSegmentoWhere`, junto dos filtros de hoje; criar e editar aceitam `segment_ids`, validam pela D10 e gravam na mesma transação do produto. No editar, a mudança entra no histórico como "Segmentos", com os nomes antes e depois, e `segment_ids` igual ao que já está não conta como mudança. `planejarProdutoEmporio` (produto criado pela nota) não lê `segment_ids`: ele nasce sem segmento.
- [ ] **Step 4:** `definirSegmentosDosProdutosAction`, nesta ordem:
  1. a exigência de editar produto de hoje (a frase dela);
  2. tirar repetidos das três listas; as quatro recusas 422 da tabela;
  3. as recusas 404 de segmento e de produto; máquina no meio (`recusaSeMaquina`): 422, nada gravado. Produto arquivado é aceito;
  4. ler uma vez os segmentos de todos os produtos; para cada produto cujo conjunto muda, em transação própria: tirar, acrescentar e `registrarNoHistorico` (ação `produto.segmentos`, alvo `produto`, mudança "Segmentos" com os nomes antes e depois);
  5. responder 200 com `changed`.
- [ ] **Step 5:** as cinco ações novas em `ACOES_DO_HISTORICO`, com rótulos no padrão dos vizinhos ("Criou um segmento", "Renomeou um segmento", "Arquivou um segmento", "Reativou um segmento", "Mudou os segmentos de um produto"), o caso `segmento` em `linkDoAlvo`, e todo mapa que o tipo exigir (o `tsc` aponta).
- [ ] **Step 6:** as rotas: `guardEmporio("read")` no `GET` e `"write"` nas escritas, `readJson`, Zod, `apiErroDeZod`, `respostaDaAction`, `withApi`. `POST segments` responde 201. `GET products` repassa `segment_id`; `POST products` e `PATCH products/[id]` aceitam `segment_ids` (lista de texto, ausente quando não muda).
- [ ] **Step 7:** medir o lote de 500 produtos no banco local (um script de uma chamada basta) e relatar o tempo. Acima de 5 segundos, relatar antes de seguir: a sessão principal decide.
- [ ] **Step 8:** rodar `npx tsx scripts/m288-emporio-segmento-do-produto.test.ts` (da T2b). Esperado: seções 1 a 6 e 8 verdes; a 7 ainda falha, é da T3. Se a suíte ainda não estiver em disco (a T2b corre junto), relate isso: a sessão principal roda depois.
- [ ] **Step 9:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Relatar os arquivos tocados.

### Task 2b: a suíte `m288` e as matrizes, escritas da spec

**Agente:** `prova-suite`
**Arquivos:** `scripts/m288-emporio-segmento-do-produto.test.ts` (novo), `scripts/_fiscal-matriz.ts`, `scripts/_administrativo-matriz.ts`
**Depende-de:** T1
**Spec:** a seção 10 inteira; a seção "Contrato" e as decisões deste plano

**Interfaces:**
- Consumes: os nomes dos blocos "Produces" das T2 e T3, e nada da implementação delas. `_maquina-de-teste.ts` para montar e limpar o mundo; molde de arquivo e de mundo: `scripts/m287-emporio-produto-por-loja.test.ts` (inclusive como dar saldo, saldo negativo e saldo sem custo).

O mundo: tenant A com duas lojas ativas (L1 e L2), o Dono, um Gestor, um Vendedor com a chave de cadastrar produto, um Vendedor sem chave, um Fiscal e um Caixa. Tenant B com uma loja e o Dono. Chame as rotas pelo handler, com `Request` construído. Importe handler e função das tarefas seguintes com `await import()` dentro da seção, para uma seção que ainda não tem código falhar sozinha.

- [ ] **Step 1, seção 1 (cadastro e isolamento):** a lista nasce vazia. `POST` responde 201 com `archived: false` e `product_count: 0`. O tenant B não vê o segmento do A, recebe 404 no `PATCH` com o id do A, e pode criar um segmento com o mesmo nome.
- [ ] **Step 2, seção 2 (nome, Review Focus 1):** " Grãos   e  Cereais " é guardado como "Grãos e Cereais". "graos e cereais" e "GRÃOS E CEREAIS" recebem 409 com "Já existe um segmento com esse nome.", no campo `name`. Vazio e só espaços: 422. Com 41 caracteres: 422; com 40: 201. Renomear para o próprio nome com outra caixa: 200. Renomear para o nome de outro: 409. Arquivar: some do `GET` sem a opção e vem com `archived: true` com ela. Criar o nome do arquivado: 409 com a frase que manda reativar. Reativar: volta ao `GET`. `PATCH` sem campo: 422.
- [ ] **Step 3, seção 3 (Q632, quem mexe):** Gestor cria (201). Vendedor com chave, Vendedor sem chave e Fiscal recebem 403 no `POST` e no `PATCH`. Os três leem o `GET` (200). O Caixa recebe 403 no `GET`. Cada escrita deixa uma linha no histórico com a ação certa (D17) e `target_type: "segmento"`.
- [ ] **Step 4, seção 4 (Q633 e Q634, Review Focus 2):** `POST products` com `segment_ids: [S1, S2]` devolve `segments` com os dois, por nome; sem o campo, `segments: []`. `PATCH` com `[S1]` deixa só o S1 e grava `produto.editar` com a mudança "Segmentos". Arquivar o S1: o produto continua com ele, `archived: true`. `PATCH` com `[S2]`: o produto tem o S1 arquivado e o S2. `PATCH` com `[S1, S2]`: 200, igual. `PATCH` com um arquivado que o produto não tem, ou com id inventado: 404 no campo `segment_ids`. Vendedor sem chave: 403. Vendedor com chave: 200.
- [ ] **Step 5, seção 5 (Q635, Review Focus 3):** acrescentar o S1 a três produtos: `changed` com os três. De novo: `changed: []`. Acrescentar o S2 e tirar o S1 em dois deles: `changed` com os dois, e o terceiro intacto. Ids repetidos contam uma vez. As quatro recusas 422 e as três 404 da tabela, com status e campo. Máquina no meio: 422, e nenhum dos outros produtos muda. Produto arquivado: aceito. Tirar um segmento arquivado: 200. Uma linha de histórico `produto.segmentos` por produto que mudou, com antes e depois. Vendedor sem chave: 403. Gestor ligado só à L1: 200 (D9).
- [ ] **Step 6, seção 6 (Q636, produtos):** `GET products?segment_id=S1` traz só os do S1; `segment_id=none`, só os sem ligação; junto de `establishment_id` e de `q`, os três filtros valem ao mesmo tempo. Id inventado: 200 e lista vazia (D13). Id de segmento arquivado: traz os produtos dele.
- [ ] **Step 7, seção 7 (Q637, T3, Review Focus 4):** na L1, P1 do S1 com 10 unidades a custo médio 2,50: `stock_value` 25, `no_cost_stores` 0, `negative_stores` 0. P2 do S1 com saldo negativo: `stock_value` nulo, `negative_stores` 1. P3 do S1 com saldo e sem custo: nulo, `no_cost_stores` 1. P4 do S1 sem movimento nenhum (a aba Tudo traz o par zerado): `stock_value` 0. P5 sem segmento, com saldo. `GET stock?establishment_id=L1&segment_id=S1` traz P1 a P4 e não o P5; `segment_id=none` traz o P5 e nenhum dos outros. Sem `segment_id`, vêm as linhas de hoje com os três campos novos. `GET stock/consolidated?segment_id=S1`, com o P1 também negativo na L2: `stock_value` 25 (e não menos), `negative_stores` 1. `resumirValorEmEstoque` sobre as linhas da L1 no S1: `value` 25, `products` 4, `no_cost` 1, `negative` 1. Lista vazia: `value` nulo. Só linha sem valor: `value` nulo.
- [ ] **Step 8, seção 8 (o que não muda, Review Focus 5):** `carregarCatalogoDeVenda` e `itensDeEtiqueta` devolvem os mesmos produtos antes e depois de marcar segmentos. No tenant B, sem segmento nenhum, `GET products` traz `segments: []` em todos.
- [ ] **Step 9:** `"segments": "libera"` em `scripts/_fiscal-matriz.ts` e em `scripts/_administrativo-matriz.ts` (os dois abrem Produtos e usam o filtro). `npm run fiscal:matriz` e `npm run administrativo:matriz` ficam vermelhos até a T2 chegar: é o esperado, e prova que a linha é lida.
- [ ] **Step 10:** `process.exit(falhas === 0 ? 0 : 1)` e o texto impresso com "Módulo 39". Rodar: enquanto as T2 e T3 não chegarem, as seções delas falham, e isso é o esperado. Relatar quais falharam e por quê.

### Task 3: o estoque com filtro de segmento e valor

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-estoque.ts`, `src/lib/emporio/estoque-a-custo.ts`, `src/app/api/v1/emporio/stock/route.ts`, `src/app/api/v1/emporio/stock/consolidated/route.ts`
**Depende-de:** T2
**Spec:** Q636, Q637; D12 a D15

**Interfaces:**
- Consumes: `temSegmentoWhere` (T2); `situacaoDoEstoque`, `valorDoEstoqueCent` (`estoque-a-custo.ts`).
- Produces, em `emporio-estoque.ts`:
  - `StockLine` e `ConsolidatedLine` ganham `stock_value: number | null` (reais), `no_cost_stores: number` e `negative_stores: number`. Na `StockLine` os contadores valem 0 ou 1; na `ConsolidatedLine` somam as lojas;
  - `montarLinhasDeEstoque` aceita `opts.segment_id`; `saldoDaLojaAction(db, ator, establishment_id, opts?: { segment_id?: string })`; `estoqueConsolidadoAction(db, ator, opts?: { segment_id?: string })`.
- Produces, em `estoque-a-custo.ts`:
  - `type ResumoDoValorEmEstoque = { value: number | null; products: number; no_cost: number; negative: number }`;
  - `resumirValorEmEstoque(linhas: { stock_value: number | null; no_cost_stores: number; negative_stores: number }[]): ResumoDoValorEmEstoque`: soma em centavos; `products` é o número de linhas; `value` é nulo quando nenhuma linha tem valor.
- Produces: `GET stock` e `GET stock/consolidated` aceitam `segment_id`.

- [ ] **Step 1:** em `montarLinhasDeEstoque`, o filtro do produto ganha `temSegmentoWhere` quando `segment_id` vem, junto do `NAO_E_MAQUINA` de hoje. Com `emporio_product_id` a opção não se aplica. Nenhuma outra leitura de `montarLinhasDeEstoque` passa a opção: Estatísticas, produtos sem vendas e o saldo do produto ficam como estão.
- [ ] **Step 2:** os três campos em cada `StockLine`, por `situacaoDoEstoque(total_qty, average_cost)` e `valorDoEstoqueCent` (D14). Em `consolidar`, `stock_value` é a soma, em centavos, das lojas que têm valor (nulo quando nenhuma tem), e os contadores somam. Todo lugar que monta `StockLine` ou `ConsolidatedLine` à mão ganha os campos (o `tsc` aponta).
- [ ] **Step 3:** `resumirValorEmEstoque` em `estoque-a-custo.ts`, pura, sem banco.
- [ ] **Step 4:** as duas actions repassam `segment_id`; as duas rotas leem o parâmetro da URL.
- [ ] **Step 5:** rodar o `m288`: a seção 7 fica verde. Rodar as suítes de estoque que já existem e que leem `StockLine` (o `m287` entre elas): nenhuma muda de resultado. `npx tsc --noEmit`, `npm run lint`, `npm run check`. Relatar os arquivos tocados.

### Task 4: as telas do cadastro, o campo do produto e o filtro

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/produtos/segmentos/page.tsx` (novo), `src/app/(dashboard)/emporio/_components/segmentos-lista.tsx` (novo), `src/app/(dashboard)/emporio/_components/segmento-form.tsx` (novo), `src/app/(dashboard)/emporio/_components/segmentos-do-produto-campo.tsx` (novo), `src/app/(dashboard)/emporio/_components/segmento-filtro.tsx` (novo), `src/app/(dashboard)/emporio/_components/dados-comerciais-form.tsx`, `src/app/(dashboard)/emporio/produtos/[id]/page.tsx`
**Depende-de:** T2
**Spec:** Q632, Q634, Q636; D5, D8, D10, D13

**Interfaces:**
- Consumes: as rotas `segments` e `PATCH products/[id]` (T2); `listarSegmentosAction`, `podeMarcarSegmentos`; `EscolhaComBusca`; `FormSheet`; `ConfirmDialog`. Moldes: `centro-filtro.tsx` para o filtro; `SeletorEspecies` (em `produto-novo-form.tsx`) para as caixinhas; `lojas-do-produto-form.tsx` para o painel.
- Produces:
  - `SegmentosDoProdutoCampo({ id, ariaProps, segmentos, valor, onChange, disabled })`: `segmentos` é `{ id: string; name: string }[]` (só os ativos), `valor` e `onChange` trabalham com a lista de ids;
  - `SegmentoFiltro({ segmentos, segmento })`: `segmentos` é `SegmentoDoProduto[]`, `segmento` é o valor de `?segmento=`. Vive na URL, como o `CentroFiltro`, e ao trocar tira `pagina` (D16);
  - a página `/emporio/produtos/segmentos`.

- [ ] **Step 1:** a página Segmentos: `CabecalhoDaTela` com o título, a descrição e o botão "Novo segmento"; `notFound()` para quem não passa em `gestor_da_loja` (D8); a lista em tabela, com a coluna "Produtos" apontando para `/emporio/produtos?segmento=<id>`, o selo "Arquivado", e "Mostrar arquivados" na URL, como a lista de Produtos faz. Ações por linha: "Renomear" e "Arquivar", ou "Reativar" no arquivado.
- [ ] **Step 2:** `segmento-form.tsx`: um `FormSheet` para criar e renomear, com o campo `name` num `<Field id="name">` que mostra a recusa do servidor embaixo do campo (as duas frases de nome repetido aparecem ali, por inteiro). Arquivar passa pelo `ConfirmDialog`, com os textos da seção "Contrato".
- [ ] **Step 3:** `segmentos-do-produto-campo.tsx` e `segmento-filtro.tsx`, com os textos da seção "Contrato". O filtro com um id arquivado na URL mostra o nome com "(arquivado)"; com id estranho, "Segmento fora da lista" (D13).
- [ ] **Step 4:** `dados-comerciais-form.tsx`: o campo "Segmentos" (`<Field id="segment_ids">`, em `ORDEM`, com `error=`), marcado com os segmentos ativos do produto, enviando `segment_ids` só quando muda. Os arquivados que o produto tem aparecem embaixo, em texto ("Também em: <nome> (arquivado)"), e não são enviados (D10). Conta sem segmento: o campo não aparece (D5).
- [ ] **Step 5:** a ficha (`produtos/[id]/page.tsx`): o item "Segmentos" no bloco "Dados comerciais", e os segmentos ativos da conta passados ao formulário. Conta sem segmento: o item não aparece.
- [ ] **Step 6:** `npx tsc --noEmit`, `npm run lint`, `npm run check` (as conferências 10, 11, 12, 15 e 20 pegam painel fora do kit, recusa engolida e título fora do cabeçalho). Abrir no `next dev` a página Segmentos e a ficha, a 390 px e no desktop, e relatar o que viu. Relatar os arquivos tocados.

### Task 5: a lista de Produtos e o produto novo

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/produtos/page.tsx`, `src/app/(dashboard)/emporio/produtos/_components/produtos-tabela.tsx`, `src/app/(dashboard)/emporio/_components/segmentos-do-produto-form.tsx` (novo), `src/app/(dashboard)/emporio/_components/produto-novo-form.tsx`
**Depende-de:** T4
**Spec:** Q632, Q634, Q635, Q636; D5, D9, D16

**Interfaces:**
- Consumes: `SegmentosDoProdutoCampo`, `SegmentoFiltro` (T4); `segmentoDaUrl`, `listarSegmentosAction`, `podeMarcarSegmentos` (T2); `PUT products/segments`; `BarraDeSelecao` (já em `produtos-tabela.tsx`).
- Produces: `SegmentosDoProdutoForm({ produtoIds, segmentos, aberto, aoFechar })`, o painel do lote.

- [ ] **Step 1:** `page.tsx`: ler `?segmento=`, passar `segment_id` à lista (`segmentoDaUrl`), e o segmento entrar em `endereco()`, no formulário de busca (campo escondido, para "Buscar" não perder o filtro) e sair em "Limpar busca" (D16). O `SegmentoFiltro` fica junto dos filtros de hoje. O botão "Segmentos" no cabeçalho, para quem passa em `gestor_da_loja`. Conta sem segmento: sem filtro e sem coluna (D5).
- [ ] **Step 2:** `produtos-tabela.tsx`: a coluna "Segmentos", depois de "Lojas" ("Sem segmento" em texto apagado). As caixinhas aparecem para quem marca segmentos ou muda lojas; na barra, "Definir segmentos" só para quem marca segmentos e "Definir lojas" só para quem muda lojas, como hoje.
- [ ] **Step 3:** `segmentos-do-produto-form.tsx`: `FormSheet` com uma linha por segmento ativo e as três opções; "Salvar" fica desligado enquanto tudo está em "Não mexer"; envia `add_segment_ids` e `remove_segment_ids`; mostra a recusa do servidor; ao salvar, o aviso certo dos três e a lista relida.
- [ ] **Step 4:** `produto-novo-form.tsx`: o campo "Segmentos" (`<Field id="segment_ids">`, em `ORDEM_NOVO`, com `error=`), enviando `segment_ids` só quando há algum marcado. Conta sem segmento: o campo não aparece.
- [ ] **Step 5:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Abrir a lista no `next dev`: filtrar, marcar a página, abrir o painel, salvar; a 390 px a barra e o painel não criam rolagem horizontal da página. Relatar o que viu e os arquivos tocados.

### Task 6: a aba Tudo do Estoque e a folha "Estoque a custo"

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/estoque/page.tsx`, `src/app/(impressao)/emporio/imprimir/estoque/page.tsx` (novo), `src/components/emporio/impresso/estoque-a4.tsx` (novo)
**Depende-de:** T3, T4
**Spec:** Q636, Q637; D1, D2, D13 a D16

**Interfaces:**
- Consumes: `SegmentoFiltro` (T4); `segmentoDaUrl`, `listarSegmentosAction` (T2); `saldoDaLojaAction` e `estoqueConsolidadoAction` com `segment_id`, os três campos novos e `resumirValorEmEstoque` (T3); `veAPagina` (`paginas.ts`); `reaisBr`; `BotaoImprimir`. Molde da folha: `src/components/emporio/impresso/relatorio-estatisticas-a4.tsx` e a página `imprimir/relatorio/[tipo]`.
- Produces: a rota de impressão `/emporio/imprimir/estoque?loja=&segmento=`.

- [ ] **Step 1:** `estoque/page.tsx`: ler `?segmento=`; o `SegmentoFiltro` só na aba Tudo; `hrefDe` mantém o segmento e `hrefAba("repor")` tira (D16). As duas leituras da aba Tudo recebem `segment_id`. Conta sem segmento: nada muda na tela (D5).
- [ ] **Step 2:** com filtro ligado e `veAPagina(papel, "/emporio/estatisticas")` (D1): a coluna "Valor" nas duas tabelas da aba Tudo ("-" quando `stock_value` é nulo), e o pé, calculado com `resumirValorEmEstoque` sobre a lista inteira do filtro, antes de fatiar a página (D15). As frases do que fica fora só aparecem com contador maior que zero. Lista vazia com filtro: a frase da seção "Contrato", sem pé.
- [ ] **Step 3:** o botão "Imprimir" na aba Tudo, para quem vê o valor: abre `/emporio/imprimir/estoque` em outra aba, com a loja e o segmento da tela.
- [ ] **Step 4:** a folha: mesma leitura da tela, sem paginação; `notFound()` para quem não abre Estatísticas ou não tem o Empório; os textos da seção "Contrato"; sem `?segmento=`, a folha traz tudo, com "Todos os segmentos". Nunca imprime sozinha: usa o `BotaoImprimir`, como as outras folhas.
- [ ] **Step 5:** `npx tsc --noEmit`, `npm run lint`, `npm run check` (dinheiro no formato brasileiro é conferência). Abrir no `next dev` a aba Tudo com e sem filtro, com a sessão do Dono e a de um Vendedor (sem coluna, sem pé, sem botão), e a folha. Relatar o que viu e os arquivos tocados.

### Task 7: `/docs/api`

**Agente:** `servidor-acao`
**Arquivos:** `src/app/(public)/docs/api/endpoints.ts`
**Depende-de:** T2, T3

- [ ] **Step 1:** entradas novas de `segments` (GET e POST), `segments/[id]` (PATCH) e `products/segments` (PUT), com corpo, resposta, as recusas da seção "Contrato" e quem pode. `products` (GET, POST) e `products/[id]` (PATCH) documentam `segment_id`, `segment_ids` e `segments`. `stock` e `stock/consolidated` documentam `segment_id` e os três campos novos, com a regra do que fica fora do valor.
- [ ] **Step 2:** `npm run test:docs-api` e `npm run check`.

### Task 8: o cenário e o roteiro de navegador

**Agente:** `prova-viva`
**Arquivos:** `scripts/_cenario-emporio-segmentos.ts` (novo), `scripts/navegador/emporio-segmentos.py` (novo)
**Depende-de:** T5, T6, T7
**Spec:** seção 10.3

- [ ] **Step 1:** o cenário (molde: `scripts/_cenario-emporio-produto-por-loja.ts`, com `exigirBancoLocal()`): lojas Matriz e Filial; o Dono e um Vendedor sem chave; 25 produtos com saldo e custo na Matriz, para o segmento passar de uma página; um produto com saldo negativo, um com saldo e sem custo, e um com saldo nas duas lojas. Nenhum segmento criado: quem cria é o roteiro. Uma segunda conta de teste, sem segmento, se o molde já tiver como.
- [ ] **Step 2:** o roteiro, com a sessão do Dono e, no passo 7, a do Vendedor:
  1. antes de cadastrar: a lista de Produtos e o Estoque não têm coluna, filtro nem campo de segmento; o botão "Segmentos" existe (Review Focus 5);
  2. página Segmentos: criar "Grãos" e "Ferramentas"; criar "graos" mostra "Já existe um segmento com esse nome." embaixo do campo; renomear; arquivar "Ferramentas", criar "ferramentas" e ler a frase que manda reativar; reativar;
  3. produto novo com "Grãos" marcado: a ficha mostra o segmento. Editar e marcar também "Ferramentas": a ficha mostra os dois;
  4. lista de Produtos: filtrar por "Sem segmento", marcar os 25 do filtro, "Definir segmentos", "Acrescentar" em "Grãos": "25 produtos atualizados.". Filtrar por "Grãos" e conferir a coluna. Apertar "Buscar" com texto: o filtro de segmento continua. Trocar o segmento na página 2: volta para a página 1;
  5. Estoque, aba Tudo, na Matriz, com "Grãos": a coluna "Valor", e o pé igual na página 1 e na página 2, batendo com a soma que o roteiro faz pelas linhas da API. As duas frases do que fica fora, com a contagem certa. Em todas as lojas: o produto das duas lojas com a soma das duas (Review Focus 4);
  6. arquivar "Grãos": a escolha do filtro não o oferece, a URL com o id dele continua filtrando, e o botão mostra "(arquivado)"; a ficha do produto mostra "Grãos (arquivado)", e editar e salvar outro campo não tira o segmento (Review Focus 2);
  7. Vendedor sem chave: filtra por segmento em Produtos e no Estoque, e não vê caixinha, "Segmentos", coluna "Valor", pé nem "Imprimir"; a URL da folha responde como página não encontrada;
  8. Vender, com um produto de "Grãos" e um sem segmento: os dois entram na venda, como antes;
  9. a folha "Estoque a custo" com "Grãos" na Matriz: as linhas das duas páginas numa folha só, e o mesmo total da tela;
  10. a 390 px: a página Segmentos, a lista com a barra do lote e o painel "Definir segmentos", e a aba Tudo com a coluna "Valor", sem rolagem horizontal da página.
- [ ] **Step 3:** provar nos dois sentidos, um de cada vez, restaurando e conferindo com `git status`: o pé somando só a página (o passo 5 tem de reprovar); `name_key` trocado pelo nome cru (o `m288` seção 2 e o passo 2 têm de reprovar); `gravarSegmentosAtivosDoProduto` apagando também o arquivado (o `m288` seção 4 e o passo 6 têm de reprovar).
- [ ] **Step 4:** ver as fotos do roteiro (página Segmentos, painel do lote, aba Tudo com o pé, a folha) e relatar o que o olho achou. Encerrar o Chrome de testes.

### Task 9: fecho

**Agente:** sessão principal
**Depende-de:** todas

- [ ] **Step 1:** `package.json`: `test:m288`. `npm run check` (reprova suíte em disco sem entrada).
- [ ] **Step 2:** `npm run textos-defasados` e corrigir roteiro e suíte que esperem a tela antiga (a coluna nova da lista de Produtos e a barra de seleção, que agora aparece para mais gente, são os candidatos).
- [ ] **Step 3:** suíte inteira em quatro cópias do banco local (regra do handoff: `test:all -- --so=`, um índice do Redis por grupo).
- [ ] **Step 4:** todos os roteiros `emporio-*`, com o cenário limpo antes de cada um e janela visível, pela ferramenta das pistas (branch `roteiros-em-pistas`, ainda local): numa branch local temporária com esta entrega mais os commits da ferramenta, nunca empurrada. Vermelho ou instável tem causa achada antes de contar; o que persistir entra no relatório com a causa. Rodar `npm run fiscal:matriz` e `npm run administrativo:matriz`: 0 divergências, com uma rota liberada a mais em cada (`segments`).
- [ ] **Step 5:** juiz final em Opus sobre o range inteiro da branch, só com a spec, este plano como contrato de nomes e o range. Achado Crítico ou Importante volta para a tarefa dona.
- [ ] **Step 6:** dívidas do que ficou para depois em `docs/agents/dividas.md` (próximo número livre), handoff atualizado dentro do teto, commit, push da branch, CI verde.
- [ ] **Step 7:** com autorização do usuário: ensaio da migração em produção numa transação com `ROLLBACK` (roteiro da memória "Ensaio de migração sem Neon CLI").
- [ ] **Step 8:** relatório ao usuário: o que passou, o que faltou, o que fica para o olho humano (aparelho real, tema escuro, a folha no papel, produção) e a mensagem pronta para a cliente: como cadastrar os segmentos, como marcar em lote pelo filtro "Sem segmento", e que produto criado pela nota nasce sem segmento. Só então pedir a autorização, nesta ordem: migração no Neon (URL Direct), merge e push na `main`.
- [ ] **Step 9:** depois de publicado: quem cadastra os segmentos e marca os produtos é a cliente, pelas telas. O agente não escreve na conta da Da Mata.

## Ruling esperado de quem executa

- Se aparecer um lugar que passe a esconder produto por causa do segmento, é defeito: a regra é só filtrar onde a pessoa pediu o filtro.
- Se incluir os segmentos em `INCLUDE_PRODUTO` parecer mais simples, não inclua: quem monta `ProdutoRow` à mão quebra. A leitura é à parte, por `lerSegmentosDosProdutos`.
- Se a suíte e a spec discordarem, a spec vence. O implementador não edita a suíte: relata, e a sessão principal devolve ao `prova-suite`.
- Se alguma suíte antiga de estoque cair por causa dos três campos novos, o esperado dela não muda: os campos são só de acréscimo, então a queda é defeito.
- Se o lote de 500 passar de 5 segundos no banco local, a saída é gravar em blocos dentro da mesma regra (mesmo `changed`, mesma linha de histórico por produto), e não baixar o limite sem perguntar.
- Se o valor de um produto na aba Tudo não bater com o de Estatísticas para o mesmo par loja e produto, o defeito está aqui: as duas telas usam a mesma conta (D14).
