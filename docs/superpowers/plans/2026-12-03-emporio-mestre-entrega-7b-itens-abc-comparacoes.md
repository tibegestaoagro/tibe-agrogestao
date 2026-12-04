# Empório, Documento Mestre, Entrega 7b: itens, reposição, participação, ABC e comparações. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** o resultado por item com a lista inteira e filtros (DC-41048), o custo de reposição ao lado do custo congelado (DC-41049), a participação por produto e por categoria (DC-41061), a curva ABC com a medida "contribuição", os limites configuráveis e os negativos separados (DC-41062, A21), e as comparações na DRE (DC-41060).

**Architecture:** uma leitura nova apura as linhas de item do período (venda e devolução, com a despesa da venda já repartida e a dedução da empresa). Uma função pura soma essas linhas por produto, categoria ou cliente e calcula os índices depois de somar. A aba Itens e a curva ABC leem a mesma apuração. As comparações chamam a `lerDreAction` duas vezes e uma função pura calcula as variações. **Sem migração:** os limites da ABC e as safras já existem desde a 7a.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.8 (fórmulas, Resultado por item, Custo histórico x reposição, Comparações, Participação, Curva ABC), §11.4 (A20, A21, A22), Q406, Q407. Base: Entrega 7a em produção (merge `192e57ae`). Depois desta: 7c (equilíbrio, estoque, cobertura, sem vendas), 7d (A03) e o juiz final em Opus 5.5.

## Decisões

- **Q436 a Q438 (usuário, 03/12/2026).**
  - Q436: o resultado por item fica numa aba nova **Itens** das Estatísticas, no período livre do filtro do topo (até 366 dias). O top 10 da aba Resultado não muda e ganha o link "Ver todos os itens".
  - Q437: a despesa variável do item é **só a da venda**: o "Vendeu, Pagou", a taxa do cartão e o frete pago ligado à venda, repartidos pelo valor dos itens daquela venda. O que não está ligado a uma venda aparece como "não rateado", com o valor.
  - Q438: as comparações ficam **na DRE, por mês**. A safra conta os meses inteiros que toca, com aviso. Mês ainda em curso é "período incompleto".
- **C128. Linhas apuradas.** `apurarLinhasDoPeriodo` usa o miolo de `carregarVendasDoPeriodo` (`emporio-relatorios.ts`): mesma permissão (`gestor_da_loja` ou `dinheiro`), mesmo período de Brasília (até 366 dias) e mesmas lojas visíveis. `company_id` opcional restringe às lojas daquela empresa (404 se a empresa não é da conta).
  - **Venda concluída:** uma linha por item, com estes valores:
    - `bruto` = quantidade x `suggested_price`, ou `total` quando `suggested_price` é nulo;
    - `desconto` = `bruto` - `total`;
    - `cmv` = `unit_cost` x `base_qty`;
    - a despesa da venda (Q437) repartida pelo `total` entre todos os itens da venda **antes de qualquer filtro**, com o `ratear` do Resultado. O "Vendeu, Pagou" segue o `rule_snapshot` (produto e apresentação), como em `produtosDoMesAction`.
  - **Devolução no período:** uma linha negativa no item ORIGINAL, com o produto, o cliente, o vendedor e a loja da venda original. `devolvido` vem de `valorDevolvidoDoItemCent`, e o `cmv` sai com o custo devolvido. A despesa da venda não volta.
  - **Dedução:** a fração `sales_deduction_pct` vigente da empresa da loja no mês da linha (`regimeDaEmpresaNoMes`). Sem fração, a dedução é `null` e a linha leva `sem_deducoes: true`.
  - **Lacunas (`gaps`):**
    - `deducao_nao_informada`;
    - `custo_estimado` e `custo_ausente`, com a contagem;
    - `variaveis_nao_rateadas`: os lançamentos do Empório não cancelados, das lojas do escopo, com vencimento no período, fora do que é ligado à venda, cuja linha na DRE (`linhaDoLancamento` com o classificador da 7a) é `despesas_variaveis`, com o total;
    - `mes_fechado`: "itens calculados agora; o mês fechado congela só o quadro e a DRE".
- **C129. Soma e índices (função pura).** `somarLinhas(linhas, por: "produto" | "categoria" | "cliente")` soma em centavos e só então calcula:
  - `vendido` = `bruto` - `desconto` - `devolvido`;
  - `receita_liquida` = `vendido` - `deducoes` (sem dedução: igual a `vendido`, com a marca);
  - `lucro_bruto` = `receita_liquida` - `cmv`;
  - `contribuicao` = `lucro_bruto` - `variavel`;
  - `markup_fator` = `vendido` / `cmv` e `markup_pct` = (fator - 1) x 100 (nulos se `cmv` <= 0);
  - `margem_bruta_pct` e `margem_contribuicao_pct` sobre `vendido` (nulas se `vendido` <= 0);
  - `preco_medio` = `vendido` / quantidade (nulo se quantidade <= 0);
  - participação em `vendido`, `lucro_bruto` e `contribuicao`, sobre o total do grupo, com 2 casas, só quando o total é > 0 (senão `null`, "sem base").

  Média de percentuais nunca entra: o total recalcula do mesmo jeito.
- **C130. Filtros do resultado por item.**
  - `emporio_product_id`, `category_id` e `brand` (igual, sem caixa) filtram a linha pelo produto;
  - `supplier_id` fica com os produtos que têm ao menos uma compra não cancelada daquele fornecedor;
  - `customer_id` e `seller_user_id` filtram pela venda (na devolução, pela venda original);
  - `establishment_id` e `company_id` filtram o escopo.
- **C131. Reposição (DC-41049, fonte provisória da §9).** Para cada produto, a última compra não cancelada em alguma loja do escopo (`purchased_at` mais recente, desempate por `id`), em qualquer data:
  - `replacement: { unit_cost, date, purchase_id, supplier_name, establishment_name, source: "ultima_compra" } | null`, com `unit_cost` = `EmporioPurchaseItem.unit_cost` (já inclui o frete rateado);
  - ao lado, `unit_cost_frozen` = `cmv` / quantidade (nulo se a quantidade for <= 0).

  As duas visões nunca são somadas e nada mexe no estoque.
- **C132. Curva ABC (A21).** `curvaAbcAction` passa a ler as linhas da C128:
  - medidas: `revenue` = `vendido`, `profit` = `lucro_bruto`, `contribution` (nova) = `contribuicao`; `profit` e `contribution` pedem a permissão do lucro de hoje;
  - limites lidos de `EmporioSettings.abc_limit_a` e `abc_limit_b` (80 e 95 sem configuração);
  - o item com valor zero ou negativo sai das classes A, B e C e vai para a classe nova `"N"` ("Zero ou negativo"), fora do acumulado;
  - o resumo `classes` traz A, B, C e N; com total ou base positiva zero, `classes` continua `[]`;
  - campos aditivos: `limits: { a, b }` e `sem_deducoes: boolean`;
  - o resto do contrato fica igual, inclusive o `fora_da_curva` dos clientes. A única asserção da `m124` que muda é a do caso (d), item devolvido por inteiro: de `"C"` para `"N"`, com a citação da A21.
- **C133. Comparações na DRE (Q438).** `compararDreAction(db, ator, input: DreInput & { compare: string; compare_from?: string; compare_to?: string; harvest_id?: string; compare_scope?: string; compare_id?: string })`. `compare` aceita:
  - `periodo_anterior`: o mesmo número de meses, logo antes;
  - `ano_anterior`: os mesmos meses, 12 antes;
  - `periodo`: `compare_from` e `compare_to` livres, de 1 a 12 meses;
  - `safra`: os meses do `starts_on` ao `ends_on` da safra; mais de 12 meses recusa 422 no field `harvest_id`;
  - `escopo`: os mesmos meses, com outro `compare_scope` e `compare_id`. Cada lado passa pela permissão da `lerDreAction`.

  Devolve `{ base: DreView, comparado: DreView, comparado_rotulo: string, linhas: { key, label, base: number | null, comparado: number | null, var_valor: number | null, var_pct: number | null, var_pp: number | null }[], markup_var_pp: number | null, avisos: { key, message }[] }`, com estas contas:
  - `var_valor` = base - comparado (nulo se um dos dois for nulo);
  - `var_pct` = `var_valor` / |comparado| x 100, nulo com comparado zero ou nulo ("base zero");
  - `var_pp` = pct da base - pct do comparado.

  Os avisos possíveis:
  - `periodo_incompleto_base` e `periodo_incompleto_comparado`, quando há mês igual ou depois do mês de hoje em Brasília;
  - `safra_arredondada`, quando a safra não começa no dia 1 ou não termina no último dia;
  - `base_zero`.

  Rota `GET /api/v1/emporio/result/dre/comparison`.
- **C134. Telas.**
  - **Estatísticas › Itens** (aba nova, entre Resultado e DRE, para quem vê a aba Vendas): os filtros da C130 (selects de categoria, marca, fornecedor, vendedor e cliente montados com o que existe, busca por nome de produto), "Agrupar por" Produto ou Categoria, a tabela inteira com quantidade, preço médio, desconto, vendido, CMV, despesa variável, markup, lucro bruto, contribuição, margens e as três participações, a linha de total, e por produto a reposição ("Última compra em DD/MM/AAAA, R$ X, fornecedor") ao lado do custo congelado. Lacunas no topo, "não informado" escrito, nunca R$ 0,00. "Exportar planilha" (CSV `;`, decimal com vírgula).
  - Aba Resultado: o link "Ver todos os itens" no top 10, para a aba Itens no mês do quadro.
  - **Curva ABC** (aba Vendas e o impresso `curva-abc`): a medida "Contribuição", os limites lidos ("A até 80%, B até 95%"), e a classe N num bloco à parte, "Zero ou negativo"; o CSV de exportação inclui a classe N.
  - **DRE:** "Comparar com" (Nada, Período anterior, Mesmo período do ano anterior, Período livre, Safra, Outra empresa ou loja) e, com comparação, as colunas Comparado, Variação R$, Variação % e p.p. nas linhas de percentual; os avisos no topo. O filtro da DRE ganha o atalho "Safra", que preenche os meses de uma safra cadastrada.
  - Manual: a parte "Itens" e as seções novas da ABC e das comparações na DRE.

## Global Constraints

- Invariantes do `CLAUDE.md`. Em especial: `tenant_id` só pelo client escopado; regra de negócio em `src/lib/actions`; nada de travessão; nada de heredoc com escape.
- Fórmulas do §6.8 como estão. **Informação ausente não é zero** (A17).
- O quadro da aba Resultado e a DRE não mudam de número: `m178`, `m179` e `m182` a `m184` passam sem mudar asserção. A `m124` e a `m105` só mudam no que a C132 diz.
- Tudo é leitura: nenhuma escrita nova, e a conferência 22 não muda.
- Recusas com `field`; telas no kit; dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.
- URLs locais sempre inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.

## Review Focus

1. **Teste A no item:** um produto com venda 10.000, dedução de 5%, CMV 6.000 e despesa da venda de 500 dá receita líquida 9.500, lucro bruto 3.500, contribuição 3.000, markup 66,67% e margem de contribuição 30% (Task 1).
2. **Rateio antes do filtro:** com o filtro de categoria, o item filtrado guarda a parte dele na taxa do cartão da venda e não ganha a parte dos itens que o filtro tirou (Task 1).
3. **Índices depois de somar:** dois itens com margens de 10% e 50% e vendas diferentes dão a margem do total pela soma, não 30% (Task 1).
4. **Negativo na ABC:** um produto vendido abaixo do custo vai para a classe N e fica fora do acumulado; os limites 70/90 gravados mudam as classes (Task 2).
5. **Comparação com base zero e mês em curso:** comparar com um mês sem venda dá `var_pct` nulo e o aviso `base_zero`; o mês de hoje no período dá `periodo_incompleto_base` (Task 3).

---

### Task 1: Linhas apuradas e o resultado por item (C128 a C131)

**Files:** `src/lib/emporio/itens.ts` (novo: tipos e `somarLinhas`), `src/lib/actions/emporio-itens.ts` (novo: `apurarLinhasDoPeriodo`, `lerResultadoPorItemAction`), `src/lib/actions/emporio-relatorios.ts` (exportar `carregarVendasDoPeriodo` ou a parte de permissão e lojas), `src/lib/actions/emporio-dre.ts` (exportar `carregarClassificador` e o que classifica um lançamento), `src/lib/actions/emporio-resultado.ts` (exportar o `ratear` e o custo do item, se ainda não estiverem), a rota `src/app/api/v1/emporio/result/items/route.ts`, `endpoints.ts`.

**Test:** `scripts/m185-emporio-resultado-por-item.test.ts` (`test:m185`).

**Interfaces (produz):**
- `type LinhaApurada = { emporio_product_id; category_id; brand: string | null; customer_id: string | null; seller_user_id: string | null; establishment_id; company_id; mes: string; qty: number; brutoCent; descontoCent; devolvidoCent; deducaoCent: number | null; cmvCent; variavelCent; custo_estimado: boolean; custo_ausente: boolean }`.
- `somarLinhas(linhas: LinhaApurada[], por: "produto" | "categoria" | "cliente"): { grupos: GrupoDeItens[]; total: GrupoDeItens; sem_deducoes: boolean }`, com `GrupoDeItens` tendo os campos da C129 em reais.
- `apurarLinhasDoPeriodo(db, ator, input: { from; to; establishment_id?; company_id? }): Promise<ActionResult<{ periodo; lojas; linhas: LinhaApurada[]; gaps: DreGap[] }>>`, usada pela Task 2.
- `lerResultadoPorItemAction(db, ator, input: { from; to; establishment_id?; company_id?; group_by?: "produto" | "categoria"; emporio_product_id?; category_id?; brand?; supplier_id?; customer_id?; seller_user_id? }): Promise<ActionResult<ResultadoPorItemView>>`. O `ResultadoPorItemView` traz:
  - `periodo`, `group_by`, `itens: (GrupoDeItens & { id; name; base_unit?; replacement?; unit_cost_frozen? })[]`, `total`, `sem_deducoes`, `gaps`;
  - `opcoes: { categorias; marcas; fornecedores; vendedores; clientes }`, com o que existe no escopo, para os selects da tela.

- [ ] **Teste primeiro.** A `m185`:
  - **teste A no item**, com a dedução de 5% gravada pela action da 7a: os números da Review Focus 1, exatos;
  - **ausente não é zero:** sem regime, `deducoes` é `null`, `receita_liquida` é igual ao `vendido`, `sem_deducoes` vem `true` e as lacunas citam a dedução;
  - **rateio antes do filtro**, como na Review Focus 2;
  - **índices depois de somar**, como na Review Focus 3, e o total por categoria igual à soma dos produtos dela;
  - **devolução:** o produto devolvido em dezembro de uma venda de novembro sai de dezembro, com o cliente e o vendedor da venda original;
  - **desconto:** desconto na linha e desconto no total aparecem em `desconto`, e a soma de `bruto` - `desconto` fecha com o líquido das vendas;
  - **reposição:** duas compras do produto, a mais recente vence; uma compra cancelada é ignorada; sem compra, `replacement` é `null`;
  - **filtros:** fornecedor, marca, cliente e vendedor, um caso cada;
  - **lacunas:** `variaveis_nao_rateadas` com o total de uma despesa variável do mês sem venda; `custo_ausente` com um item sem custo;
  - **escopo e permissão:** a loja de outra empresa não entra com `company_id`; o vendedor recebe 403; outra conta não vê nada.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `test:docs-api`, e `m105`, `m124` e `m134` (a refatoração do relatório não pode mudar nada). Relate.

### Task 2: Curva ABC na apuração (C132)

**Files:** `src/lib/actions/emporio-relatorios.ts` (`curvaAbcAction`), a rota `src/app/api/v1/emporio/reports/abc/route.ts`, o CSV da curva (onde a `m105` o encontra), `scripts/m124-emporio-curva-abc.test.ts` (só o caso d).

**Test:** `scripts/m186-emporio-curva-abc-contribuicao.test.ts` (`test:m186`).

**Interfaces:** consome `apurarLinhasDoPeriodo` e `somarLinhas` (Task 1). Produz `CurvaAbcClasse = "A" | "B" | "C" | "N"`, `measure: "revenue" | "profit" | "contribution"` e os campos `limits` e `sem_deducoes`.

- [ ] **Teste primeiro.** A `m186`:
  - a medida `contribution` dá a contribuição de cada produto igual à da `lerResultadoPorItemAction` no mesmo período;
  - um produto abaixo do custo vai para N, fora do acumulado, e o resumo traz N com a contagem;
  - limites 70/90 gravados pela action da 7a mudam as classes de um caso fixo;
  - clientes com a medida contribuição: o consumidor final segue em `fora_da_curva`;
  - quem não vê o lucro recebe 403 no field `measure` também em `contribution`.
- [ ] Mude o caso (d) da `m124` para `"N"`, com a citação da A21 no texto do `check`.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `check`, `test:docs-api`, `m105`, `m124` e `m134`. Relate.

### Task 3: Comparações na DRE (C133)

**Files:** `src/lib/emporio/dre-comparacao.ts` (novo: `periodoComparado` e `compararDres`, puras), `src/lib/actions/emporio-dre.ts` (`compararDreAction`), a rota `src/app/api/v1/emporio/result/dre/comparison/route.ts`, `endpoints.ts`.

**Test:** `scripts/m187-emporio-dre-comparacao.test.ts` (`test:m187`).

**Interfaces (produz):**
- `periodoComparado(kind, base: { from; to }, extra: { compare_from?; compare_to?; safra?: { starts_on: string; ends_on: string } }): { from; to; arredondada: boolean } | { erro: string; field: string }`;
- `compararDres(base: DreView, comparado: DreView, hoje: string): ComparacaoDaDre`;
- `compararDreAction`, com o contrato da C133.

- [ ] **Teste primeiro.** A `m187`:
  - puras: `periodo_anterior` de 2026-03..2026-04 é 2026-01..2026-02; `ano_anterior` de 2026-01 é 2025-01; safra de 15/09/2025 a 20/03/2026 é 2025-09..2026-03 com `arredondada`; safra de 14 meses recusa;
  - variações: base 1.200 contra 1.000 dá `var_valor` 200 e `var_pct` 20; margem 30% contra 25% dá `var_pp` 5; comparado 0 dá `var_pct` nulo e o aviso `base_zero`; linha "não informado" dá variação nula;
  - com banco: novembro contra outubro de uma loja com vendas nos dois; empresa A contra empresa B no mesmo mês; quem vê só uma loja recebe 403 ao comparar com a consolidada; o mês de hoje dá `periodo_incompleto_base`.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `check`, `test:docs-api`, `m182`. Relate.

### Task 4: Aba Itens (C134, primeira parte)

**Files:** `src/app/(dashboard)/emporio/estatisticas/page.tsx`, `src/lib/emporio/estatisticas.ts` (a aba `"itens"`), os componentes novos `estatisticas-itens.tsx`, `itens-filtro.tsx` e `itens-csv.ts` em `src/app/(dashboard)/emporio/_components/`, `resultado-produtos.tsx` (o link), `scripts/_cenario-emporio-itens.ts` e `scripts/navegador/emporio-itens.py` (novos).

- [ ] A aba Itens e o link da aba Resultado, com os textos da C134.
- [ ] O roteiro `emporio-itens` prova estes pontos:
  - a tabela do cenário mostra os números esperados de dois produtos e o total;
  - "Agrupar por Categoria" soma os dois;
  - o filtro de fornecedor tira um;
  - a reposição mostra a data da última compra;
  - "não informado" aparece na receita líquida;
  - "Exportar planilha" baixa o CSV;
  - o link do top 10 abre a aba Itens.

  Prove nos dois sentidos: tire o texto "não informado", veja reprovar, e desfaça.
- [ ] `check`, `tsc`, `lint`, o roteiro, `m134`. Relate.

### Task 5: ABC, comparações, manual e roteiro final (C134, segunda parte)

**Files:** `src/app/(dashboard)/emporio/relatorios/_components/curva-abc.tsx`, `estatisticas-vendas.tsx`, o impresso da curva em `src/app/(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx` e `src/components/emporio/impresso/`, `estatisticas-dre.tsx`, `dre-filtro.tsx`, `dre-endereco.ts`, `dre-csv.ts` (as colunas da comparação), o manual, `scripts/navegador/emporio-itens.py` (estender).

- [ ] A medida "Contribuição", os limites e o bloco N na curva (tela, impresso e CSV); o "Comparar com" e o atalho "Safra" na DRE, com as colunas e os avisos.
- [ ] O roteiro estendido prova estes pontos:
  - a curva por contribuição mostra o produto abaixo do custo no bloco "Zero ou negativo";
  - a DRE comparada com o período anterior mostra a variação esperada de uma linha;
  - "Safra" preenche os meses.

  Prove nos dois sentidos: esconda o bloco N, veja reprovar, e desfaça.
- [ ] Manual: a parte "Itens" e as seções da ABC e da comparação, com figuras de computador e de celular. Atualize `m130`, `m133` e `m136` se contarem menu, partes ou figuras.
- [ ] `check`, `tsc`, `lint`, o roteiro, `m105`, `m124`, `m134`, `m136`. Relate.
