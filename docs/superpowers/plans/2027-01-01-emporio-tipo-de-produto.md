# Empório: tipo de produto (venda, matéria-prima, uso e consumo). Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o cadastro do produto passa a dizer o tipo (Venda, Matéria-prima, Uso e consumo); o material de uso e consumo ganha estoque só em quantidade, que entra pela linha "Uso e consumo" da nota, sai por "Registrar uso" e pela contagem, e fica fora de todo total em dinheiro.

**Architecture:** uma migração aditiva (um enum, uma coluna no produto, uma coluna nula no movimento de estoque). O código passa a ler só `EmporioProduct.kind`; `is_supply` continua no banco e é gravado junto, para um rollback. O uso e consumo reaproveita o `StockMovement`: entra como `compra` sem custo, ligado ao item da nota, e sai como `utilizacao` sem custo. Cada lugar que não aceita o tipo filtra a lista e recusa na action, com um ajudante só.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, PostgreSQL 17. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2027-01-01-emporio-tipo-de-produto-design.md` (Q704 a Q727). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write).
- **Merge, push na `main`, deploy, ensaio e migração em produção só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` fresco.
- **Migração antes do push (invariante 3).** Só a Task 1 toca `prisma/`. Ela aplica a migração no Docker local, com a URL inline. O Neon é do fecho (Task 15), pela sessão principal, com autorização.
- **O saldo nunca é gravado (invariante 2, Q722).** Nenhum campo de quantidade. O saldo do uso e consumo é a soma dos movimentos, como o dos outros.
- **O dinheiro não muda (Q707).** A conta a pagar, o centro de custo e a classe da linha de despesa ficam como hoje, com ou sem produto. Nenhum movimento do uso e consumo leva `unit_cost`. Quem se pegar mexendo em `ACT/emporio-resultado.ts`, `ACT/emporio-dre.ts`, `src/lib/emporio/custo-medio.ts` ou no cálculo das contas da nota saiu do plano: pare e relate.
- **Nada muda para o que já existe.** Produto de venda e matéria-prima (o insumo de hoje) se comportam como antes, salvo a palavra "Insumo", que vira "Matéria-prima". O valor do estoque, o quadro do Resultado e a DRE dão o mesmo número antes e depois.
- **`kind` é a única leitura; `is_supply` só é gravado.** Toda escrita que cria ou muda o tipo grava os dois (`is_supply` verdadeiro quando `kind` não é `venda`). Nenhum `where`, `select` para decidir, nem tela lê `is_supply`. Num rollback, o código antigo funciona com as colunas novas: não apague nada.
- **Contrato:** campo só entra. `is_supply` continua na resposta do produto (derivado) e aceito na entrada quando `kind` não vem. `code`, `status` e `field` das recusas que já existem ficam como estão, salvo a frase "é insumo e não se vende" (D4).
- **Rotas novas, e só elas:** `POST /api/v1/emporio/stock/usage`; `GET /api/v1/emporio/products/[id]/material-purchases`. Nenhum primitivo de `src/components/ui/`.
- **Textos entre aspas neste plano e na spec são para usar como estão.** As suítes e os roteiros procuram por eles.
- `EMP` é `src/app/(dashboard)/emporio`; `CMP` é `EMP/_components`; `ACT` é `src/lib/actions`; `API` é `src/app/api/v1/emporio`; `MAN` é `src/app/(dashboard)/manual/_conteudo`; `TIPO` é `src/lib/emporio/tipo-do-produto.ts`.
- Banco sempre local, com as duas URLs inline. A tarefa que usa banco recebe o nome do banco dela (D1); `tibe_dev` fica com a sessão principal e com os roteiros.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. Fixture nova usa nomes inventados.
- Branch de trabalho: `emporio-tipo-de-produto`.
- Comentário de código: até três linhas, só o que o código não mostra, com o código da decisão (Q704 a Q727).
- Modelos: implementação, suíte, roteiro, revisão e juiz em Sonnet; exploração em Haiku.
- Toda action de escrita do Empório tem `registrarNoHistorico`; a de dinheiro tem a guarda do período ou `escritaComDataDeHoje` (o `npm run check` reprova sem isso). `registrarUsoAction` não mexe em dinheiro: `semEfeitoNoPeriodo`, com o motivo.
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar a tarefa, encerrar o Chrome de testes e o `next dev`. Nunca usar o Chrome do usuário.
- **Dias 01 a 03 do mês:** suíte ou roteiro que reprove por data tem a causa medida antes de qualquer conserto (o `emporio-informacao-amarrada` reprova nesses dias sem defeito).

## Decisões deste plano, onde a spec não desceu ao detalhe

- **D1, um banco por tarefa de servidor.** Depois da Task 1, a sessão principal cria `tibe_t_1` a `tibe_t_4` por dump e restore do `tibe_dev` já migrado, com Redis nos índices 11 a 14. Suítes: `tibe_t_1`. Catálogo e, na onda seguinte, nota: `tibe_t_2`. Estoque: `tibe_t_3`. Outras áreas: `tibe_t_4`. As cópias são apagadas no fecho.
- **D2, a migração.** Pasta `prisma/migrations/<timestamp>_emporio_tipo_de_produto/`. Gerada por `migrate diff` com a URL do Docker inline. As duas linhas de `DROP INDEX` dos índices parciais (`WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`) saem do SQL. O que entra:
  - `enum EmporioProductKind { venda materia_prima uso_consumo }`;
  - `EmporioProduct.kind EmporioProductKind @default(venda)`; a coluna `is_supply` fica;
  - `StockMovement.received_invoice_item_id String?`, com relação `received_invoice_item` para `EmporioReceivedInvoiceItem` (`onDelete: SetNull`), a relação inversa `stock_movements` e `@@index([received_invoice_item_id])`;
  - à mão, no fim do SQL, uma linha só de preenchimento: `UPDATE "EmporioProduct" SET "kind" = 'materia_prima' WHERE "is_supply" = true;`.

  Nenhum model novo (nada entra em `TENANT_SCOPED_MODELS`). Nenhum `DROP`.
- **D3, o ajudante do tipo (`TIPO`, arquivo novo).**
  - `type TipoDoProduto = "venda" | "materia_prima" | "uso_consumo"`; `TIPOS_DO_PRODUTO: readonly TipoDoProduto[]`;
  - `NOME_DO_TIPO`: "Venda", "Matéria-prima", "Uso e consumo";
  - filtros Prisma, no molde de `NAO_E_MAQUINA`: `SO_DE_VENDA = { kind: "venda" }`, `NAO_E_USO_E_CONSUMO = { kind: { not: "uso_consumo" } }`, `SO_USO_E_CONSUMO = { kind: "uso_consumo" }`;
  - `ehInsumo(kind: TipoDoProduto): boolean` (verdadeiro fora de `venda`): é o valor gravado em `is_supply`;
  - `recusaSeUsoEConsumo(c: unknown, emporioProductIds: string[], recusa: (nome: string) => ActionFail): Promise<ActionFail | null>`, no molde de `recusaSeMaquina` (`src/lib/emporio/maquina.ts`): devolve a recusa do primeiro produto de uso e consumo achado, com o nome dele.

  As recusas "uso e consumo não pode X" usam `code` `PRODUTO_DE_USO_E_CONSUMO`, 422. As inversas ("só uso e consumo pode X") usam `NAO_E_USO_E_CONSUMO`, 422.
- **D4, o cadastro (Q710 a Q712).** Em `ACT/emporio-catalogo.ts`:
  - `CriarProdutoEmporioInput` e o input de editar ganham `kind?: TipoDoProduto`. Com `kind`, ele vale e `is_supply` é ignorado. Sem `kind` e com `is_supply`, verdadeiro vira `materia_prima` e falso vira `venda`. `kind` fora da lista: 422, campo `kind`, "Escolha o tipo: Venda, Matéria-prima ou Uso e consumo."
  - A leitura devolve `kind` e `is_supply` (derivado por `ehInsumo`). `listarProdutosEmporioAction` aceita `kind?: TipoDoProduto`.
  - No Histórico, o campo passa a "Tipo", com o nome do tipo antes e depois.
  - **Trocar o tipo (Q711).** Entre `venda` e `materia_prima`: livre. Para `uso_consumo`: aceito só quando o produto não tem item de venda nem de orçamento, item de compra, item de nota, preço em nenhuma embalagem, composição de produção (como produto ou componente), item de transferência, regra de "vendeu, pagou", e quando todo movimento de estoque dele em loja é `implantacao` ou `ajuste` e sem `package_state`. Aceita, a troca põe `purchase_only` em todas as embalagens dele. Recusa: 409 `TIPO_NAO_MUDA`, campo `kind`, "Este produto já teve venda, compra ou nota e não pode virar Uso e consumo. Renomeie este produto, arquive e cadastre o material como produto novo." De `uso_consumo` para outro: só sem nenhum movimento de estoque e sem item de nota; senão 409 `TIPO_NAO_MUDA`, campo `kind`, "Este material já tem estoque ou nota e não muda de tipo."
  - **Sem preço e sem embalagem de venda (Q712).** Embalagem de produto de uso e consumo nasce e fica `purchase_only`, e nunca é embalagem fechada: pedir o contrário é 422 `PRODUTO_DE_USO_E_CONSUMO` no campo pedido, "Embalagem de material de uso e consumo é só para compra." `definirPrecoAction` recusa: 422 `PRODUTO_DE_USO_E_CONSUMO`, "Material de uso e consumo não tem preço de venda."
  - Em `src/lib/emporio/precificar.ts`, a recusa de quem não se vende passa a dizer o tipo: "{nome} é matéria-prima e não se vende." e "{nome} é material de uso e consumo e não se vende." (`code`, `status` e `field` como hoje).
- **D5, os lugares que só leem o tipo.** `CMP/catalogo-venda.ts` e `EMP/produtos/etiquetas/_dados.ts` passam a `kind: "venda"` onde liam `is_supply: false`. `produtosSemVendas` (`ACT/emporio-estoque-resultado.ts`) idem. `lerEscopoDoCustoAction` (`ACT/emporio-custo-escopo.ts`) e o valor de `lerEstoqueDoPeriodoAction` deixam o uso e consumo de fora (`NAO_E_USO_E_CONSUMO`).
- **D6, a nota (Q714 a Q716).** Em `ACT/emporio-notas.ts`:
  - `LancarNotaInput.items[]` de destino `despesa` aceita `emporio_product_id` e `presentation_id`. Vale só em NF-e e com `consumption_class` `tributado` ou `st`; fora disso, com produto: 422 `NAO_E_USO_E_CONSUMO`, campo `items.{indice}.emporio_product_id`, "O item {n}: só a linha de Uso e consumo aceita produto."
  - Produto que não é de uso e consumo numa linha de despesa: 422 `NAO_E_USO_E_CONSUMO`, mesmo campo, "O item {n}: só material de uso e consumo pode ser ligado a uma despesa." Produto de uso e consumo numa linha que entra na compra: 422 `PRODUTO_DE_USO_E_CONSUMO`, mesmo campo, "O item {n} aponta para {nome}, que é material de uso e consumo. Escolha o destino Uso e consumo." Produto arquivado ou de outra conta: a recusa que a linha de mercadoria já dá. Embalagem que não é do produto: idem.
  - A quantidade que entra é `quantity` do item vezes `base_qty` da embalagem (ou vezes 1), arredondada a 3 casas, com a recusa de quantidade inteira que a mercadoria já tem.
  - Na mesma transação do lançamento, para cada linha de despesa com produto: um `StockMovement` com `movement_type: "compra"`, `establishment_id` da loja escolhida, `quantity` da conta acima, `occurred_at` igual a `purchased_at`, `unit_cost`, `package_state` e `presentation_id` nulos, `received_invoice_item_id` do item e `recorded_by_user_id`. Entra qualquer que seja `received`. O resumo do Histórico do lançamento diz quantos materiais entraram no estoque.
  - O item e o vínculo do fornecedor gravam `emporio_product_id` e `presentation_id` também na despesa, quando vierem (deixam de ser nulos à força).
  - Os dois caminhos que tiram uma nota de "lançada" cancelam, na mesma transação, os movimentos ativos ligados aos itens dela: `voltarNotaParaPendenteAction` (`ACT/emporio-notas.ts`) e `desfazerLancamentoDaNotaAction`, o "Corrigir lançamento" (`ACT/emporio-notas-desfazer.ts`). Gravam `canceled_at` agora e `canceled_reason` "A nota voltou para pendente". Cancelam mesmo que o saldo fique negativo. O resumo do Histórico diz quantas entradas saíram, e `lerPreviaDaCorrecaoAction` passa a dizer quantas entradas de material vão sair (campo novo `material_entries: number`).
  - `sugerirItens`: o vínculo de despesa com produto de uso e consumo ativo devolve `emporio_product_id` e `presentation_id` na sugestão. Produto arquivado, ou que deixou de ser de uso e consumo, não é sugerido (a linha vem como hoje). EAN de embalagem de produto de uso e consumo sugere `despesa` com o produto e a embalagem; a classe segue o CFOP, como hoje.
  - `criarProdutoPelaNotaAction` aceita `kind?: TipoDoProduto` (mesma regra de `is_supply` da D4); com `uso_consumo`, a embalagem criada junto nasce `purchase_only`. A rota `API/received-invoices/[id]/products/route.ts` aceita `kind`.
  - A leitura da nota devolve, no item de despesa, o produto e a embalagem ligados, com os nomes, como já faz no item de mercadoria.
- **D7, registrar uso (Q717, Q721).**
  - `EMPORIO_KEYS` (`src/lib/emporio/papel.ts`) ganha `{ id: "registrar_uso", label: "Registrar uso de material" }`.
  - `registrarUsoAction(db: TenantPrismaClient, ator: Ator, input: { establishment_id: string; emporio_product_id: string; base_unit: string; quantity: number; notes?: string | null }): Promise<ActionResult<StockLine>>`, em `ACT/emporio-estoque.ts`, no molde de `registrarPerdaAction` (loja para escrita, unidade da tela, transação serializável, saldo). Porta: `chave:registrar_uso`. Produto que não é de uso e consumo: 422 `NAO_E_USO_E_CONSUMO`, campo `emporio_product_id`, "Registrar uso é só para material de uso e consumo. Para este produto, use Registrar perda." Quantidade: maior que zero, inteira quando a unidade-base é `unidade`; recusa no campo `quantity`. Saldo insuficiente: 409 `INSUFFICIENT_STOCK`, campo `quantity`, "Saldo insuficiente para esse uso: há {saldo} e o uso é de {quantidade}.", salvo loja com estoque negativo permitido. `notes` com até 200 caracteres.
  - Grava `movement_type: "utilizacao"`, `unit_cost`, `package_state` e `presentation_id` nulos. Histórico `estoque.uso`: "Registrou uso de {quantidade} de {nome} na {loja}" e, com observação, dois pontos e ela.
  - Rota fina `API/stock/usage/route.ts`, `POST`, no molde de `API/stock/loss/route.ts`.
- **D8, contagem, perda, estoque inicial e Lista (Q718, Q719, Q726, Q727).** Em `ACT/emporio-estoque.ts`:
  - `registrarContagemAction`, produto de uso e consumo: diferença negativa grava `utilizacao` (quantidade em módulo, `notes` "Contagem: {motivo}", sem `previous_balance` nem `corrected_balance`); diferença positiva grava `ajuste`, como hoje. Os outros tipos não mudam.
  - `registrarPerdaAction`: produto de uso e consumo é 422 `PRODUTO_DE_USO_E_CONSUMO`, campo `emporio_product_id`, "{nome} é material de uso e consumo: use Registrar uso."
  - `implantarEstoqueAction`: para uso e consumo, `unit_cost` é gravado nulo, venha o que vier.
  - `encaminharParaListaAction`: 422 `PRODUTO_DE_USO_E_CONSUMO`, "{nome} é material de uso e consumo e não vai para a Lista de compra."
- **D9, o estoque que cada leitura devolve (Q720).** `montarLinhasDeEstoque` ganha `opts.tipo?: "com_valor" | "uso_consumo"`. Sem `emporio_product_id`, o padrão é `com_valor` (`NAO_E_USO_E_CONSUMO`): toda chamada de hoje continua com os números de hoje. `saldoDaLojaAction` e `estoqueConsolidadoAction` repassam `tipo`. A linha devolvida (`StockLine`) ganha `kind`. A linha de uso e consumo vem sem custo e sem valor, e com zero nos contadores de "sem custo". `precisaReporAction` fica no padrão.
- **D10, as outras áreas (Q713, Q725).** Cada action recusa com `recusaSeUsoEConsumo`, 422 `PRODUTO_DE_USO_E_CONSUMO`, no campo em que ela já recusa a máquina usada:
  - `ACT/emporio-compras.ts` (`planejarCompra`, e `lerSaldosParaCompraAction` filtra): "{nome} é material de uso e consumo e não entra por compra. Lance a nota com o destino Uso e consumo, ou acerte o estoque pela contagem."
  - `ACT/emporio-transferencias.ts` (`enviarTransferenciaAction`): "{nome} é material de uso e consumo e não é transferido entre lojas."
  - `ACT/emporio-producao.ts` (`definirComposicaoAction`, `criarComposicaoDaReceitaAction`, `produzirAction`, produto e componentes): "{nome} é material de uso e consumo e não entra na produção."
  - `ACT/emporio-maquinas-custos.ts` (`lancarPeca`): campo `product_id`, "{nome} é material de uso e consumo e não é peça de máquina."
  - `ACT/emporio-despesas.ts` (regra de embalagem do "vendeu, pagou"): campo `packaging_emporio_product_id`, "{nome} é material de uso e consumo e não serve de embalagem de venda. Cadastre a embalagem como Matéria-prima."
- **D11, "Compras deste material" (Q723).** Arquivo novo `ACT/emporio-material.ts`: `lerComprasDoMaterialAction(db: TenantPrismaClient, ator: Ator, emporioProductId: string): Promise<ActionResult<{ total_12m: number; lines: { invoice_id: string; date: string; supplier_name: string; quantity: number; unit: string; amount: number }[] }>>`. Porta: `lancar_conta` (Dono, Gerente geral, Financeiro, Fiscal, Administrativo e Gestor); para quem tem lojas, só as notas das lojas dele. Produto que não é de uso e consumo: 404. Fonte: itens de nota lançada com `destination` `despesa` e este produto. `date` é o `occurred_at` do movimento ativo ligado ao item (sem movimento, `issued_at` da nota); `amount` é o `amount` do item. Traz os últimos 12 meses, mais novo primeiro, até 50 linhas; `total_12m` soma todos os 12 meses, em reais. Rota fina `GET API/products/[id]/material-purchases/route.ts`.
- **D12, as telas do cadastro (seção 3 da spec).** Em `CMP/produto-novo-form.tsx` e `CMP/dados-comerciais-form.tsx`, a caixa "Insumo" dá lugar ao campo "Tipo" (`id` `kind`, no `ORDEM` no lugar de `is_supply`, com `error=` no `<Field>`), três opções com a linha de apoio da spec. Com Uso e consumo, os campos que só servem à venda não aparecem. Em `EMP/produtos/page.tsx` e `produtos-tabela.tsx`: filtro "Tipo" no endereço (`tipo=venda`, `materia_prima` ou `uso_consumo`; ausente é Todos), mantido na paginação e na ordenação, e o selo "Matéria-prima" ou "Uso e consumo" no lugar do selo "Insumo". As listas de escolha de produto em `EMP/compras/page.tsx`, `EMP/transferencias/page.tsx`, `EMP/financeiro/pagar/page.tsx` e `src/app/(dashboard)/lista-de-compra/page.tsx` somam `NAO_E_USO_E_CONSUMO` ao filtro que já têm.
- **D13, a tela da nota (seção 4 da spec).** Em `EMP/compras/notas/[id]/page.tsx`, a página carrega também a lista de produtos de uso e consumo (`SO_USO_E_CONSUMO`, ativos), e a lista das linhas de mercadoria soma `NAO_E_USO_E_CONSUMO`. Em `lancar-nota-form.tsx` e `nota-lancamento.ts`: na linha com destino "Uso e consumo", os campos opcionais "Produto" (busca, só uso e consumo) e "Embalagem" (as do produto escolhido), com a sugestão já preenchida e a linha de apoio "Opcional. Com produto, a quantidade entra no estoque ao lançar." Sem produto, o corpo enviado é o de hoje. O "produto rápido" aberto dessa linha manda `kind: "uso_consumo"` e, aberto de Matéria-prima, `kind: "materia_prima"` (`produto-rapido-form.tsx`). A recusa do servidor aparece no campo do item.
- **D14, a ficha, o Estoque e a Equipe (seções 5 a 8 da spec).**
  - `EMP/produtos/[id]/page.tsx`: o selo do tipo; para uso e consumo, "Registrar uso" no lugar de "Registrar perda" (com `pode(papel, "chave:registrar_uso", loja)`), sem preço, sem produção e sem "Encaminhar"; e o quadro "Compras deste material" (data, fornecedor, quantidade, valor, e a linha "Total dos últimos 12 meses"), só para quem passa na porta da D11. Vazio: "Nenhuma nota ligada a este material ainda."
  - `CMP/estoque-forms.tsx`: `UsoForm` (título "Registrar uso", campos "Quantidade" e "Observação", `ORDEM` com `quantity` e `notes`, aviso "Uso registrado."), no kit de painel de escrita; o formulário de estoque inicial sem o campo de custo para uso e consumo; na contagem de uso e consumo, a linha de apoio "O que faltar na contagem entra como uso."
  - `EMP/estoque/page.tsx`: aba "Uso e consumo" (`aba=uso-e-consumo`), com produto, loja, saldo, mínimo e máximo e o selo "Abaixo do mínimo"; sem custo, sem valor, sem total e sem "Encaminhar". Vazio: "Nenhum material de uso e consumo cadastrado." As abas "Tudo" e "Precisa repor" não mudam.
  - A chave nova aparece na Equipe pela lista `EMPORIO_KEYS`; conferir `EMP/equipe/_components/equipe-form.tsx` e `ACT/emporio-equipe.ts`.
- **D15, fora do escopo, para a dívida 5.88.** Tirar a coluna `is_supply`; transferência, produção e compra pela tela de Compras para uso e consumo; botão "Registrar entrada"; relatório de consumo por período; a Lista de compra para uso e consumo; converter produto que já teve compra.

## Review Focus

O que a spec implica e nenhuma tarefa prova sozinha. Cada linha tem dono.

1. **As duas colunas nunca discordam.** Depois de cada escrita (criar, editar, trocar o tipo, produto rápido, entrada só com `is_supply`), `is_supply` é verdadeiro se e só se `kind` não é `venda` (T2 na `m301`).
2. **Nota relançada.** Lançar com produto, voltar para pendente e lançar de novo com outro produto: uma entrada ativa só, o saldo do primeiro volta, e o vínculo do fornecedor fica com o segundo. O mesmo produto em duas linhas da nota soma as duas (T2 na `m303`).
3. **Sugestão velha.** O vínculo aponta para um material arquivado, ou que mudou de tipo: a nota seguinte abre, não sugere o produto e lança sem ele (T2 na `m303`).
4. **Corrida.** Dois "Registrar uso" ao mesmo tempo com saldo para um só: um entra e o outro é recusado. Contagem e uso ao mesmo tempo: o saldo final é o contado (T2 na `m304`).
5. **Nada mudou no dinheiro.** Com material de uso e consumo com saldo na mesma loja, o valor do estoque, o "Estoque e resultado", o quadro do Resultado e a DRE dão o mesmo número de antes; e a nota com produto gera as mesmas contas da nota sem produto (T2 na `m304` e na `m303`).
6. **Papel.** Vendedor sem a chave: 403 no uso. Administrativo com a chave: passa. Caixa, Financeiro e Fiscal: 403. Vendedor e Caixa: 403 em "Compras deste material"; o Gestor vê só as notas das lojas dele (T2 na `m304`).
7. **Quantidade.** Quantidade fracionada da nota vezes a embalagem, em produto de unidade-base `unidade`: recusa no item, e nada entra. Uso de zero, negativo ou fracionado em `unidade`: recusa no campo (T2 na `m303` e na `m304`).

## Ondas

| onda | tarefa | agente | banco |
|---|---|---|---|
| 1 | T1 schema e migração | servidor-dados | `tibe_dev` |
| 2 | T2 suítes da spec | prova-suite | `tibe_t_1` |
| 2 | T3 tipo no catálogo e nas leituras | servidor-acao | `tibe_t_2` |
| 3 | T4 nota (servidor) | servidor-acao | `tibe_t_2` |
| 3 | T5 estoque, uso e compras do material (servidor) | servidor-acao | `tibe_t_3` |
| 3 | T6 outras áreas (servidor) | servidor-acao | `tibe_t_4` |
| 3 | T7 telas do cadastro e da lista | tela-pagina | não |
| 4 | T8 tela da nota; T9 ficha, Estoque e Equipe | tela-pagina | não |
| 4 | T10 documentação da API | servidor-acao | não |
| 5 | T11 Manual; T12 catracas e textos | tela-pagina; prova-suite | não |
| 6 | T13 roteiros e figuras | prova-viva | `tibe_dev` |
| 7 | T14 juiz | prova-juiz | não |
| 8 | T15 fecho | sessão principal | todos |

T7 e T9 mexem em `EMP/produtos/[id]/page.tsx`, e T3 e T5 em leituras de estoque: por isso estão em ondas diferentes. Depois de cada onda de produto (2 a 5): `npx tsc --noEmit` (com `NODE_OPTIONS=--max-old-space-size=8192`), `npm run lint`, `npm run check`, as suítes tocadas, e um commit por tarefa com o `HEAD` fresco.

---

### Task 1: schema e migração

**Agente:** `servidor-dados` (sonnet). **Depende-de:** nenhuma. **Banco:** `tibe_dev`. **Itens:** Q710, Q714, Q722.

**Arquivos:**
- Alterar: `prisma/schema.prisma`
- Criar: `prisma/migrations/<timestamp>_emporio_tipo_de_produto/migration.sql`

**Interfaces (o que as outras tarefas consomem):** o enum, `EmporioProduct.kind` e `StockMovement.received_invoice_item_id`, com os nomes da D2.

- [ ] **Passo 1.** O enum, a coluna e a relação no schema (D2).
- [ ] **Passo 2.** Gerar o SQL com `migrate diff` e a URL do Docker inline, como o `CLAUDE.md` manda. Tirar as duas linhas de `DROP INDEX`. Acrescentar a linha de `UPDATE` da D2. Conferir que o SQL tem só: um `CREATE TYPE`, dois `ADD COLUMN`, um índice, uma chave estrangeira e o `UPDATE`. Nenhum `DROP`.
- [ ] **Passo 3.** Antes de aplicar, marcar dois produtos do `tibe_dev` com `is_supply` verdadeiro e anotar os ids; `npm run db:deploy` com a URL do Docker inline; conferir que os dois ficaram `materia_prima` e os demais `venda`. `npx prisma generate`.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`, `npm run test:drift` e `npm run test:isolation` (as duas últimas com as URLs inline). Todas verdes.

Depois do commit, a sessão principal cria as cópias da D1.

---

### Task 2: suítes escritas da spec

**Agente:** `prova-suite` (sonnet). **Depende-de:** T1. **Banco:** `tibe_t_1`. Escreve a partir da spec e deste plano, sem ler implementação nova. Segue o molde das suítes vizinhas (`m223`, `m224`, `m258`, `m296`) para fixture, sessão e limpeza.

**Arquivos:**
- Criar: `scripts/m301-emporio-tipo-de-produto.test.ts`, `scripts/m302-emporio-tipo-onde-aparece.test.ts`, `scripts/m303-emporio-nota-com-material.test.ts`, `scripts/m304-emporio-uso-e-estoque-do-material.test.ts`
- Alterar: `package.json` (quatro entradas); `scripts/m224-emporio-insumo-fora-da-venda.test.ts` e `scripts/m258-emporio-nota-uso-e-consumo.test.ts`, só onde a fixture grava `is_supply` direto no banco (passa a gravar `kind` junto)

**Interfaces:** as assinaturas, rotas, códigos e textos das D3 a D11.

- [ ] **`m301`, o tipo no cadastro.** Casos: (a) criar com cada `kind`, e a leitura (detalhe e lista) devolve `kind` e `is_supply` derivado. (b) Criar só com `is_supply: true` nasce `materia_prima`; com os dois, `kind` vence. (c) `kind` inválido: 422 no campo `kind`, com a frase. (d) `?kind=` filtra a lista. (e) Trocar entre venda e matéria-prima, livre. (f) Cada impedimento da troca para `uso_consumo` da D4, um por caso, com `code`, `status`, `field` e a frase; e a troca aceita com saldo só de estoque inicial, que deixa as embalagens `purchase_only`. (g) Sair de `uso_consumo` com e sem movimento. (h) Embalagem e preço do uso e consumo (Q712). (i) O Review Focus 1, lendo as duas colunas no banco depois de cada escrita. (j) A migração: produto com `is_supply` verdadeiro e `kind` `venda` gravados direto, rodar a linha de `UPDATE` da D2 numa transação desfeita e ver `materia_prima`.
- [ ] **`m302`, onde cada tipo aparece.** Uma seção por linha da tabela da Q713, com os três tipos e os dois lados (a lista não traz, a action recusa com `code` e frase da D4, D8 e D10): Vender e orçamento, etiquetas, "Sem vendas", compra, transferência, produção, peça de máquina, embalagem do "vendeu, pagou", perda, Lista. E o lado do "sim": venda e matéria-prima continuam passando em cada um.
- [ ] **`m303`, a nota.** Casos: (a) linha de uso e consumo sem produto: tudo como hoje (item, vínculo e contas iguais aos de uma nota gêmea de controle). (b) Com produto e embalagem: o saldo da loja sobe a quantidade vezes a embalagem; o movimento é `compra`, sem custo, na data da compra, ligado ao item; as contas são as mesmas do caso (a). (c) `received: false` entra do mesmo jeito. (d) As três recusas de produto da D6, no campo do item, sem gravar nada. (e) CT-e, NFS-e e "Outra despesa" com produto: recusa. (f) Voltar para pendente e "Corrigir lançamento" cancelam a entrada, inclusive com o saldo já usado (fica negativo); a prévia da correção diz quantas entradas saem. (g) Vínculo e sugestão na nota seguinte; sugestão pelo EAN. (h) Produto rápido com `kind: "uso_consumo"`. (i) Os Review Focus 2, 3, 5 (parte da nota) e 7 (parte da nota).
- [ ] **`m304`, uso, contagem e estoque.** Casos: (a) registrar uso baixa o saldo, grava `utilizacao` sem custo e o Histórico. (b) As recusas da D7 (produto de outro tipo, quantidade, saldo, loja com estoque negativo permitido). (c) Contagem de uso e consumo: para menos grava `utilizacao` com "Contagem: {motivo}"; para mais grava `ajuste`; a contagem de um produto de venda continua gravando `ajuste` nos dois sentidos. (d) Estoque inicial de uso e consumo grava custo nulo mesmo com custo enviado. (e) `saldoDaLojaAction` e `estoqueConsolidadoAction` sem `tipo` não trazem o material; com `tipo: "uso_consumo"` trazem só ele, sem valor. (f) "Compras deste material": linhas, total de 12 meses, nota de 13 meses atrás fora, e a porta. (g) Os Review Focus 4, 5, 6 e 7.
- [ ] **Rodar:** as quatro novas, vistas vermelhas pelo motivo certo (campo, rota ou função que ainda não existe); `m223`, `m224` e `m258` continuam verdes. `npm run check` verde.

---

### Task 3: tipo no catálogo e nas leituras

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Banco:** `tibe_t_2`. **Itens:** Q710 a Q712, parte da Q713.

**Arquivos:**
- Criar: `TIPO`
- Alterar: `ACT/emporio-catalogo.ts`, `src/lib/emporio/precificar.ts`, `ACT/emporio-estoque-resultado.ts`, `ACT/emporio-custo-escopo.ts`, `CMP/catalogo-venda.ts`, `EMP/produtos/etiquetas/_dados.ts`
- Alterar: `API/products/route.ts`, `API/products/[id]/route.ts` (o schema de entrada e o filtro `kind`)

**Interfaces (o que T4 a T10 consomem):** tudo da D3; `kind` na leitura do produto e na lista; `TIPO_NAO_MUDA`.

- [ ] **Passo 1.** `TIPO` (D3), com `recusaSeUsoEConsumo`.
- [ ] **Passo 2.** Criar, editar, ler e listar com `kind` (D4), gravando as duas colunas. O rótulo "Tipo" no Histórico.
- [ ] **Passo 3.** A troca de tipo e as regras de embalagem e preço (D4).
- [ ] **Passo 4.** As leituras da D5 e a frase de `precificar.ts`. Depois disto, `grep -rn "is_supply" src` fora de `src/generated` só acha escrita, derivação na resposta e o schema de entrada das rotas.
- [ ] **Rodar, uma por vez:** `test:m301` (verde inteira), `test:m223`, `test:m224`, e as seções de Vender, etiquetas e "Sem vendas" da `test:m302`.

---

### Task 4: nota (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T2, T3. **Banco:** `tibe_t_2`. **Itens:** Q714 a Q716.

**Arquivos:**
- Alterar: `ACT/emporio-notas.ts`, `ACT/emporio-notas-desfazer.ts`, `API/received-invoices/[id]/products/route.ts`, `API/received-invoices/[id]/launch/route.ts` (só o schema de entrada do item)

**Interfaces (o que T8 e T10 consomem):** o item de despesa com `emporio_product_id` e `presentation_id` na entrada e na leitura; a sugestão com os dois; `kind` no produto rápido.

- [ ] **Passo 1.** A validação do item de despesa com produto (D6), antes de qualquer gravação.
- [ ] **Passo 2.** A entrada no estoque, o item e o vínculo, na transação do lançamento.
- [ ] **Passo 3.** O cancelamento das entradas nos dois caminhos que tiram a nota de "lançada", e `material_entries` na prévia da correção.
- [ ] **Passo 4.** `sugerirItens` (vínculo e EAN), a leitura da nota e o produto rápido.
- [ ] **Rodar, uma por vez:** `test:m303` (verde inteira), `test:m258`, `test:m295`, `test:m296`.

---

### Task 5: estoque, uso e compras do material (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T2, T3. **Banco:** `tibe_t_3`. **Itens:** Q717 a Q721, Q723, Q726, Q727.

**Arquivos:**
- Alterar: `ACT/emporio-estoque.ts`, `src/lib/emporio/papel.ts`, `src/lib/emporio/historico.ts`
- Criar: `API/stock/usage/route.ts`, `ACT/emporio-material.ts`, `API/products/[id]/material-purchases/route.ts`

**Interfaces (o que T9 e T10 consomem):** `registrarUsoAction` e `lerComprasDoMaterialAction` com as assinaturas da D7 e da D11; `StockLine.kind`; `opts.tipo`; a chave `registrar_uso`.

- [ ] **Passo 1.** A chave e `registrarUsoAction`, com a rota (D7). A chave `estoque.uso` no catálogo do Histórico.
- [ ] **Passo 2.** Contagem, perda, estoque inicial e Lista (D8).
- [ ] **Passo 3.** `opts.tipo` e `StockLine.kind` (D9).
- [ ] **Passo 4.** `lerComprasDoMaterialAction` e a rota (D11). A ligação entre item e movimento já existe no banco; esta tarefa só lê.
- [ ] **Rodar, uma por vez:** `test:m304` (verde, salvo as seções que dependem da nota, que fecham com a T4), as seções de perda e Lista da `test:m302`, e as suítes de estoque vizinhas que o arquivo já tem.

---

### Task 6: outras áreas (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T2, T3. **Banco:** `tibe_t_4`. **Itens:** Q713, Q725.

**Arquivos:**
- Alterar: `ACT/emporio-compras.ts`, `ACT/emporio-transferencias.ts`, `ACT/emporio-producao.ts`, `ACT/emporio-maquinas-custos.ts`, `ACT/emporio-despesas.ts`

- [ ] **Passo 1.** As cinco recusas da D10, cada uma ao lado da recusa de máquina usada que a action já tem, e o filtro em `lerSaldosParaCompraAction`.
- [ ] **Rodar, uma por vez:** as seções de compra, transferência, produção, peça e "vendeu, pagou" da `test:m302`, e uma suíte vizinha de cada arquivo tocado.

---

### Task 7: telas do cadastro e da lista

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T3. **Itens:** seção 3 da spec, Q713.

**Arquivos:**
- Alterar: `CMP/produto-novo-form.tsx`, `CMP/dados-comerciais-form.tsx`, `EMP/produtos/page.tsx`, `EMP/produtos/_components/produtos-tabela.tsx`, `EMP/compras/page.tsx`, `EMP/transferencias/page.tsx`, `EMP/financeiro/pagar/page.tsx`, `src/app/(dashboard)/lista-de-compra/page.tsx`

- [ ] **Passo 1.** O campo "Tipo" nos dois formulários (D12), com a recusa `TIPO_NAO_MUDA` aparecendo no campo.
- [ ] **Passo 2.** O filtro "Tipo" e o selo na lista de Produtos.
- [ ] **Passo 3.** As quatro listas de escolha de produto sem o uso e consumo.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.

---

### Task 8: tela da nota

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T4, T7. **Itens:** seção 4 da spec.

**Arquivos:**
- Alterar: `EMP/compras/notas/[id]/page.tsx`, `EMP/compras/notas/_components/lancar-nota-form.tsx`, `nota-lancamento.ts`, `produto-rapido-form.tsx`, `corrigir-lancamento-form.tsx` (a frase das entradas de material na prévia: "{n} entradas de material de uso e consumo saem do estoque.")

- [ ] **Passo 1.** As duas listas de produto na página (D13).
- [ ] **Passo 2.** "Produto" e "Embalagem" na linha de uso e consumo, com a sugestão, e o corpo enviado.
- [ ] **Passo 3.** O produto rápido com `kind`.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.

---

### Task 9: ficha, Estoque e Equipe

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T5, T7. **Itens:** seções 5 a 8 da spec.

**Arquivos:**
- Alterar: `EMP/produtos/[id]/page.tsx`, `CMP/estoque-forms.tsx`, `EMP/estoque/page.tsx`, e `EMP/equipe/_components/equipe-form.tsx` só se a chave nova não aparecer sozinha

- [ ] **Passo 1.** A ficha do material: selo, "Registrar uso", o que some, e "Compras deste material" (D14).
- [ ] **Passo 2.** `UsoForm`, o estoque inicial sem custo e a linha de apoio da contagem.
- [ ] **Passo 3.** A aba "Uso e consumo" do Estoque.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.

---

### Task 10: documentação da API

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T4, T5, T6.

**Arquivos:**
- Alterar: `src/app/(public)/docs/api/endpoints.ts`

- [ ] **Passo 1.** `kind` no produto (entrada, saída e filtro), as duas rotas novas, o item de despesa com produto no lançar nota, `kind` no produto rápido, e as recusas `PRODUTO_DE_USO_E_CONSUMO`, `NAO_E_USO_E_CONSUMO` e `TIPO_NAO_MUDA`.
- [ ] **Rodar:** `npm run test:docs-api`, `npm run check`.

---

### Task 11: Manual

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T8, T9.

**Arquivos:**
- Alterar: `MAN/partes-tarefa-1.tsx` (os trechos de "insumo" e da nota), `MAN/indice.ts`, `MAN/conteudos.tsx`, `MAN/figuras.ts`, e o arquivo de partes em que a parte nova couber

- [ ] **Passo 1.** A parte "Tipo de produto e material de uso e consumo" (slug `tipo-de-produto`): os três tipos, como cadastrar o material, como ele entra pela nota, "Registrar uso", a contagem, onde ver o saldo e quanto se gastou, e o que fazer com o material sem nota ou que já estava na loja.
- [ ] **Passo 2.** "Insumo" vira "Matéria-prima" nos trechos que existem. Listar, no relato, as figuras novas e as que precisam ser refeitas (a T13 captura).
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.

---

### Task 12: catracas e textos

**Agente:** `prova-suite` (sonnet). **Depende-de:** T7, T8, T9, T10.

**Arquivos:**
- Alterar: os `scripts/baseline-*.json` que encolherem; suítes que esperam a palavra "Insumo" ou a frase "é insumo e não se vende"

- [ ] **Passo 1.** `npm run textos-defasados`: corrigir suítes e roteiros para a tela de hoje, conferindo na spec que cada mudança foi intencional.
- [ ] **Passo 2.** `npm run check`: nenhuma linha de base cresce. Provar nos dois sentidos a conferência 15 no campo `kind` (tirar o `error=` do `<Field>` reprova).
- [ ] **Rodar:** `npm run check` e as suítes tocadas.

---

### Task 13: roteiros e figuras

**Agente:** `prova-viva` (sonnet). **Depende-de:** T11, T12. **Banco:** `tibe_dev`. Um roteiro por vez.

**Arquivos:**
- Criar: `scripts/navegador/emporio-uso-e-consumo.py`, `scripts/_cenario-emporio-uso-e-consumo.ts`
- Alterar: `scripts/navegador/emporio-onda-a.py` e `emporio-notas-destinos.py` (a caixa "Insumo" virou o campo "Tipo"); as figuras de `public/manual/emporio/` que a T11 listou

- [ ] **Passo 1.** `emporio-uso-e-consumo`, o caminho inteiro pela tela: cadastrar um material com o tipo Uso e consumo; lançar uma nota com a linha de uso e consumo ligada a ele e à embalagem; ver o saldo na aba "Uso e consumo" do Estoque, sem valor; "Registrar uso" e o saldo novo; contar para menos e ver o saldo; "Compras deste material" com a nota e o total; o material não aparece no Vender, no orçamento, nas etiquetas nem em Compras; o total em dinheiro da aba "Tudo" é o mesmo de antes de cadastrar o material; um Vendedor sem a chave não vê "Registrar uso" nem "Compras deste material".
- [ ] **Passo 2.** A nota seguinte do mesmo fornecedor já vem com o produto sugerido; voltar a nota para pendente tira a entrada.
- [ ] **Passo 3.** Os dois roteiros que existem, ajustados à tela de hoje.
- [ ] **Passo 4.** As figuras do Manual, uma por vez (`FIGURAS=<id>`), revertendo os PNGs que sobrarem.
- [ ] **Passo 5.** Prova nos dois sentidos: com o filtro da D9 desfeito (o material entrando em "Tudo"), o passo do total reprova; com o filtro de `catalogo-venda.ts` desfeito, o passo do Vender reprova.
- [ ] **Rodar:** cada roteiro verde, com o número de conferências. Encerrar o Chrome de testes e o `next dev`.

---

### Task 14: juiz

**Agente:** `prova-juiz` (sonnet). **Depende-de:** todas as anteriores. Recebe só a spec (Q704 a Q727) e o range de commits deste plano. Não recebe relato de quem implementou, e não toma mensagem de commit como verdade.

Rubrica:
1. A migração tem só o que a D2 lista; nenhum `DROP`; o `UPDATE` só preenche `kind`.
2. Nenhuma leitura decide por `is_supply`; toda escrita do tipo grava as duas colunas.
3. Dinheiro intacto: nenhum movimento do uso e consumo tem custo; a nota com produto gera as mesmas contas; resultado, DRE e valor do estoque não leem o material.
4. O saldo do material é sempre soma de movimentos; nada é apagado (a entrada da nota é cancelada, não removida).
5. Cada "não" da tabela da Q713 vale nos dois lados, lista e action.
6. Para venda e matéria-prima, o comportamento é o de antes, salvo a palavra.
7. Toda action de escrita nova ou alterada registra no Histórico. `tenant_id` nunca vem do client; as rotas novas são finas; a porta de "Compras deste material" segura Vendedor e Caixa também na API.
8. Os sete itens do Review Focus têm prova.
9. Nada fora do escopo entrou (D15).

---

### Task 15: fecho (sessão principal)

- [ ] `npm run textos-defasados`; `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run test:drift`.
- [ ] A suíte inteira, nas quatro cópias do banco local (recriadas do `tibe_dev` migrado). Apagar `tibe_t_1` a `tibe_t_4`.
- [ ] Todos os roteiros `emporio-*`, em pistas. Vermelho que não seja desta entrega entra no relatório com a causa medida.
- [ ] Dívida 5.88 em `docs/agents/dividas.md`: o que a D15 lista e o que as tarefas relatarem.
- [ ] Handoff (`docs/agents/current-handoff.md`): estado, commits, o que foi provado e o olho humano que fica (celular, tema escuro, a equipe da loja entrando com cada função).
- [ ] **Produção, cada passo com autorização do usuário na conversa, nesta ordem:** (1) ensaio da migração em produção, numa transação com `ROLLBACK`, por script no scratchpad; (2) aplicar a migração no Neon com a URL Direct inline e conferir com `npx prisma migrate status`; (3) merge na `main`; (4) push na `main`. Depois do deploy de Production, conferir uma rota nova em `/docs/api`, no navegador.
- [ ] Relatório ao usuário, com as decisões tomadas durante a execução, e o aviso: a chave "Registrar uso de material" nasce desmarcada para Vendedor e Administrativo; quem precisar, o Dono marca na Equipe.
