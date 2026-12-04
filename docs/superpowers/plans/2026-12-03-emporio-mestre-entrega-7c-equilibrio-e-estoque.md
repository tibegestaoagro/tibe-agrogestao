# Empório, Documento Mestre, Entrega 7c: equilíbrio e lucro desejado, estoque a custo, cobertura e sem vendas. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** o equilíbrio e o lucro desejado com complemento, objetivo e necessidade por dia comercial (DC-41050, 055 a 059, teste E), o estoque a custo com os índices sobre o estoque (DC-41064), a cobertura (DC-41065) e o "sem vendas" (DC-41066).

**Architecture:** o equilíbrio lê a DRE de competência do mês (`lerDreAction`) e passa as três linhas dela (receita líquida, contribuição, despesas fixas) a uma função pura, junto com o que a pessoa digitou e os dias comerciais restantes. O estoque lê o saldo de hoje pelo mesmo miolo da página Estoque e cruza com as linhas apuradas da 7b (`apurarLinhasDoPeriodo`) do período escolhido. **Sem migração e sem escrita nova:** o calendário, os feriados e o regime já existem desde a 7a.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.8 (Equilíbrio e lucro desejado, Estoque atual, Cobertura, Sem vendas), §6.9, §11.4 (A16 a A19), Q406, Q407. Roteiro: [2026-11-30-emporio-mestre-roteiro.md](2026-11-30-emporio-mestre-roteiro.md), Entrega 7 (teste E). Base: Entrega 7b em produção (merge `3c918bcb`). Depois desta: 7d (A03) e o juiz final em Opus 5.5.

## Decisões

- **Q439 a Q441 (usuário, 03/12/2026).**
  - Q439: o equilíbrio fica numa aba nova **Equilíbrio** das Estatísticas, por mês, com o escopo da DRE (consolidada, empresa ou loja). Os números vêm da DRE do mês. O cartão "ponto de equilíbrio" da aba Resultado não muda de conta e ganha uma nota com a diferença.
  - Q440: o complemento e o objetivo são **digitados na tela** e ficam no endereço da página. Nada é gravado.
  - Q441: estoque a custo, cobertura e sem vendas ficam numa aba nova **Estoque** das Estatísticas, no período do filtro do topo. O bloco "Produtos parados" dos relatórios passa a usar a mesma regra do "sem vendas".
- **C135. Equilíbrio e lucro desejado (função pura).** `calcularEquilibrio` recebe, em centavos: `receitaCent` (linha `receita_liquida`), `contribuicaoCent` (linha `contribuicao`), `fixasCent` (valor absoluto da linha `despesas_fixas`), `complementoCent`, e o objetivo (`objetivoCent: number | null`, `objetivoPct: number | null`). As contas:
  - margem = `contribuicao` / `receita`. Com `receita` <= 0 ou `contribuicao` <= 0, `status: "sem_margem"` e todos os valores calculados ficam nulos, com a frase da situação;
  - `break_even` = (`fixas` + `complemento`) x `receita` / `contribuicao`, arredondado uma vez, no fim;
  - `remaining` = máximo entre 0 e `break_even` - `receita`;
  - objetivo em R$: `required_valor` = (`fixas` + `complemento` + `objetivo`) x `receita` / `contribuicao`;
  - objetivo em %: `required_pct` = (`fixas` + `complemento`) x `receita` / (`contribuicao` - pct/100 x `receita`). Com pct maior ou igual à margem, `target.status: "inalcancavel"`, com a frase "A margem de contribuição de X% não comporta um lucro de Y% da receita líquida.";
  - com os dois, vale o maior (`driver: "valor"` ou `"pct"`);
  - a meta do mês é o `required` do objetivo, ou o `break_even` sem objetivo; `target.remaining` = máximo entre 0 e meta - `receita`.

  O complemento não entra em nenhuma linha da DRE. O objetivo é sobre o **resultado antes dos tributos**, escrito assim na tela.
- **C136. Dias comerciais restantes (função pura).** `diasComerciais(mes, hoje, diasDaSemana, feriados)` conta os dias do mês cujo dia da semana está em `commercial_weekdays` e que não são feriado. Ele devolve `total` (o mês inteiro) e `remaining`, de `hoje` (inclusive) ao fim do mês. Para mês futuro, `remaining` é igual a `total`; para mês passado, é 0. Valem só os feriados **cadastrados** em Configurações (A19; os nacionais não entram sozinhos). No escopo loja, contam os gerais (`establishment_id` nulo) e os da loja. Nos escopos empresa e consolidada, só os gerais. As situações:
  - `daily_need` = `target.remaining` (ou `remaining` sem objetivo) / `remaining` dos dias, arredondado no centavo;
  - `daily.status` é `"mes_encerrado"` no mês passado, `"sem_dias"` com 0 dias restantes no mês corrente ou futuro, e `"atingido"` quando o que falta é 0. Em qualquer um deles, `daily_need` é nulo e a frase diz a situação.
- **C137. Leitura do equilíbrio.** `lerEquilibrioAction(db, ator, { scope, id?, month, complement?, target_amount?, target_pct? })`:
  - chama `lerDreAction` com `from = to = month` e `regime: "competencia"`, então recusas, permissão e mês fechado são os da DRE;
  - `complement` e `target_amount` são reais >= 0, com até 2 casas (422 no próprio field);
  - `target_pct` fica entre 0 (exclusive) e 100 (exclusive), com até 2 casas (422 no field `target_pct`).

  Os avisos (`avisos: { key, message }[]`):
  - `deducao_nao_informada` quando a DRE sai sem dedução;
  - `regime_nao_informado` ("O lucro líquido não é estimado: o regime de impostos não está informado.");
  - `sem_classificacao` quando essa linha da DRE não é zero, com o valor que ficou fora das fixas;
  - `mes_em_curso` ("A margem é a realizada até hoje.").

  Rota: `GET /api/v1/emporio/result/break-even`.
- **C138. Estoque a custo e cobertura.** `lerEstoqueDoPeriodoAction(db, ator, { from, to, establishment_id?, company_id? })` tem a permissão, o período (até 366 dias) e as lojas de `apurarLinhasDoPeriodo`. O saldo é o de **hoje**, pelo `montarLinhas` de `emporio-estoque.ts` (exportado como `montarLinhasDeEstoque`).
  - **Linhas:** uma por loja e produto com saldo diferente de zero ou com venda no período. Cada linha traz:
    - `quantity` e `unit_cost` = `average_cost` da loja (com `custo_estimado`);
    - `value` = `quantity` x `unit_cost`;
    - `situacao`: `"positivo"`, `"zerado"`, `"negativo"` ou `"custo_ausente"`. Saldo negativo e custo ausente deixam `value` nulo e ficam fora dos totais, contados nas lacunas. Zerado vale 0.
  - **Do período**, da apuração 7b na loja e no produto: `sold_qty` (líquida da devolução, unidade-base), `cmv`, `lucro_bruto` e `contribuicao`.
  - **Índices sobre o estoque** (nulos com `value` nulo ou <= 0, nomes sem "giro" nem "GMROI"):
    - `cmv_sobre_estoque` = `cmv` / `value`, em vezes, com 2 casas;
    - `lucro_bruto_sobre_estoque_pct` e `contribuicao_sobre_estoque_pct`, com 2 casas.
  - **Cobertura:** `daily_avg` = `sold_qty` / dias corridos do período, contados até hoje quando `to` passa de hoje. `coverage_days` = `quantity` / `daily_avg`, com 1 casa, nulo quando `daily_avg` <= 0 ou `quantity` <= 0. Sem previsão e sem sugestão de compra.
  - **Totais:** `por_loja`, `por_empresa` e `total`, cada um com `value`, `cmv`, `lucro_bruto`, `contribuicao`, os três índices recalculados depois de somar, e as contagens `zerados`, `negativos` e `custo_ausente`.
  - **Lacunas:** `custo_ausente`, `estoque_negativo`, `custo_estimado` (contagens), as da apuração (`deducao_nao_informada`) e `saldo_de_hoje` ("O estoque é o de hoje; vendas e CMV são do período.").

  Rota: `GET /api/v1/emporio/result/stock`.
- **C139. Sem vendas (DC-41066).** `produtosSemVendas` serve à aba Estoque e ao `relatorioDeVendasAction` (`parados`). Um produto entra quando tem preço na loja, saldo > 0 hoje e nenhuma venda concluída na loja no período. Cada item traz:
  - `quantity`;
  - `last_sale_at`: a venda concluída mais recente do produto na loja até o fim do período, ou nulo;
  - `days_without_sale`: de `last_sale_at` até o menor entre `to` e hoje, ou nulo ("nunca vendeu");
  - `last_purchase_at`: a compra não cancelada mais recente do produto na loja, ou nulo;
  - `unit_cost` (`average_cost`) e `capital` = `quantity` x `unit_cost`, nulo sem custo.

  Os campos novos de `parados` são aditivos. O CSV `relatorio=parados` passa a ter os títulos `Produto;Loja;Estoque;Última venda;Dias sem vender;Última compra;Custo unitário;Capital parado`. A `m134` muda só nisso: o produto parado do cenário ganha estoque, e os títulos, os da C139.
- **C140. Telas.**
  - **Estatísticas › Equilíbrio** (aba nova, depois da DRE, para quem vê a DRE). O filtro traz o escopo e o mês, com o padrão de `dre-filtro.tsx` e `dre-endereco.ts`, mais Complemento, Objetivo em R$ e Objetivo em % da receita líquida (`MoneyInput`, sem `type="number"`). O quadro mostra:
    - despesas fixas, complemento, receita líquida e margem de contribuição realizadas;
    - "Receita líquida de equilíbrio" e "Falta vender";
    - com objetivo: "Receita líquida para o objetivo (antes dos tributos)" e qual dos dois manda;
    - "Dias comerciais restantes: N de M" e "Precisa vender por dia".

    Situações e avisos vão escritos, nunca R$ 0,00 no lugar de um valor que não existe.
  - **Estatísticas › Estoque** (aba nova, depois de Itens, para quem vê a aba Itens). Os blocos:
    - "Estoque a custo": totais por empresa e por loja, e a tabela por produto com estoque, custo, valor, CMV, os três índices e a cobertura em dias. Zerado, negativo e custo ausente aparecem como selo, nunca como R$ 0,00 no valor;
    - "Sem vendas", com as colunas da C139.
  - **Aba Resultado:** no cartão do ponto de equilíbrio, a nota "Conta rápida: só as despesas fixas do quadro e a margem das vendas. A aba Equilíbrio usa a DRE do mês e aceita complemento e objetivo." e o link para a aba.
  - **Relatórios, Visão geral e o impresso `parados`:** o bloco "Produtos parados" com a regra e as colunas da C139.
  - **Manual:** as seções "Equilíbrio" e "Estoque".

## Global Constraints

- Invariantes do `CLAUDE.md`. Em especial: `tenant_id` só pelo client escopado; regra de negócio em `src/lib/actions`; nada de travessão; nada de heredoc com escape.
- Fórmulas do §6.8 como estão. **Informação ausente não é zero** (A17): sem margem, sem dias ou sem custo, a tela diz a situação em vez de dividir por zero ou mostrar R$ 0,00.
- **A DRE, o quadro e os itens não mudam de número.** `m178`, `m179` e `m182` a `m187` passam sem mudar asserção. A `m134` muda só no que a C139 diz.
- Tudo é leitura: nenhuma escrita nova, e a conferência 22 não muda.
- Recusas com `field`; telas no kit; dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.
- URLs locais sempre inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- O roteiro `manual-emporio` inteiro passa de 10 minutos: refaça só as figuras novas com `FIGURAS=<id1>,<id2>` e reverta os PNGs que a tarefa não pediu.

## Review Focus

1. **Teste E exato:** fixas 180.000, complemento 220.000, receita líquida 1.000.000 e contribuição 250.000 dão equilíbrio 1.600.000 e falta 600.000. A DRE lida antes e depois é idêntica (Task 1).
2. **Objetivo impossível:** objetivo de 25% com margem de 25% (e de 30%) dá `inalcancavel`, sem divisão por zero nem meta negativa, e o equilíbrio continua calculado (Task 1).
3. **Dias:** em 03/12/2026, segunda a sexta, com o feriado geral de 25/12, dezembro tem 22 dias comerciais e 20 restantes (hoje conta). O feriado de outra loja não conta no escopo loja. Novembro dá `mes_encerrado` (Task 1).
4. **Estoque negativo e sem custo:** ficam fora do valor total, contados nas lacunas, com `value` nulo, nunca 0 (Task 2).
5. **Devolução maior que a venda no período:** `sold_qty` <= 0 dá `coverage_days` nulo, nunca dias negativos (Task 2).

---

### Task 1: Equilíbrio e lucro desejado (C135 a C137)

**Files:** `src/lib/emporio/equilibrio.ts` (novo: `calcularEquilibrio` e `diasComerciais`, puras), `src/lib/actions/emporio-equilibrio.ts` (novo: `lerEquilibrioAction`), a rota `src/app/api/v1/emporio/result/break-even/route.ts`, `src/app/(public)/docs/api/endpoints.ts`, `package.json`.

**Test:** `scripts/m188-emporio-equilibrio.test.ts` (`test:m188`).

**Interfaces (produz):**
- `calcularEquilibrio(e: { receitaCent: number; contribuicaoCent: number; fixasCent: number; complementoCent: number; objetivoCent: number | null; objetivoPct: number | null }): CalculoDoEquilibrio`, com `status: "ok" | "sem_margem"`, `margin_pct`, `break_even`, `remaining` e `target: { amount; pct; required; remaining; driver: "valor" | "pct" | null; status: "ok" | "inalcancavel"; message? } | null`. Valores em reais, nulos fora do `ok`.
- `diasComerciais(mes: string, hoje: string, diasDaSemana: number[], feriados: string[]): { total: number; remaining: number; situacao: "passado" | "corrente" | "futuro" }`. As datas são `AAAA-MM-DD`; `feriados` já vem filtrado pelo escopo.
- `lerEquilibrioAction(db, ator, input: { scope: string; id?: string; month: string; complement?: number; target_amount?: number; target_pct?: number }): Promise<ActionResult<EquilibrioView>>`. O `EquilibrioView` traz:
  - `scope`, `id`, `month`;
  - `fixed_expenses`, `complement`, `net_revenue`, `contribution`, `sem_deducoes`;
  - os campos de `CalculoDoEquilibrio`;
  - `days: { total; remaining }`, `daily: { status: "ok" | "mes_encerrado" | "sem_dias" | "atingido"; need: number | null; message? }`;
  - `avisos`.

- [ ] **Teste primeiro.** A `m188`:
  - **puras, teste E:** os números da Review Focus 1, exatos. Objetivo R$ 100.000 dá `required` 2.000.000. Objetivo 10% dá 2.666.666,67. Com os dois, vale 2.666.666,67, com `driver: "pct"`;
  - **puras, situações:** a Review Focus 2; receita 0 e contribuição negativa dão `sem_margem`; um complemento enorme não mexe na margem;
  - **puras, dias:** a Review Focus 3; mês futuro dá `remaining` igual a `total`; um mês sem nenhum dia na semana comercial dá 0 e 0;
  - **com banco:** uma loja com venda, CMV e uma despesa fixa classificada no mês. A action devolve `fixed_expenses`, `net_revenue` e `contribution` iguais às linhas de `lerDreAction` do mesmo mês e escopo;
  - **DRE intacta:** a `lerDreAction` antes e depois de uma leitura com complemento de 220.000 sai com `lines` iguais, campo a campo;
  - **recusas:** complemento negativo dá 422 no field `complement`; `target_pct` 100 dá 422 no field `target_pct`; mês inválido dá 422 no field `month`;
  - **avisos:** sem regime, saem `deducao_nao_informada` e `regime_nao_informado`;
  - **escopo e permissão:** o gestor de uma loja recebe 403 na consolidada; o vendedor recebe 403; outra conta não vê a loja (404).
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `test:docs-api`, `m182`. Relate.

### Task 2: Estoque a custo, cobertura e sem vendas (C138, C139)

**Files:** `src/lib/emporio/estoque-a-custo.ts` (novo: as somas e os índices, puros), `src/lib/actions/emporio-estoque-resultado.ts` (novo: `lerEstoqueDoPeriodoAction` e `produtosSemVendas`), `src/lib/actions/emporio-estoque.ts` (exportar `montarLinhasDeEstoque`, sem mudar o comportamento), `src/lib/actions/emporio-relatorios.ts` (`parados` por `produtosSemVendas`), o CSV `relatorio=parados` (onde a `m134` o encontra), a rota `src/app/api/v1/emporio/result/stock/route.ts`, `endpoints.ts`, `package.json`, `scripts/m134-emporio-estatisticas.test.ts` (só o trecho `parados`).

**Test:** `scripts/m189-emporio-estoque-a-custo.test.ts` (`test:m189`).

**Interfaces:**
- Consome: `apurarLinhasDoPeriodo` e `somarLinhas` (7b), `montarLinhasDeEstoque`.
- Produz: `lerEstoqueDoPeriodoAction(db, ator, input: { from: string; to: string; establishment_id?: string; company_id?: string }): Promise<ActionResult<EstoqueDoPeriodoView>>`. O view traz `periodo`, `linhas`, `por_loja`, `por_empresa`, `total`, `sem_vendas` e `gaps`, com os campos da C138 e da C139 em reais.
- Produz: `produtosSemVendas(db, lojas: { id: string; name: string }[], periodo: { from: string; to: string }, hoje: string): Promise<SemVendasItem[]>`, usada pela tela e pelos relatórios.

- [ ] **Teste primeiro.** A `m189`:
  - **valor:** 10 unidades a custo médio 5 valem 50. A soma por loja e por empresa fecha com as linhas;
  - **índices:** CMV 100 no período sobre estoque de 50 dá 2,00 vezes. Lucro bruto 40 dá 80,00%. Com estoque zerado, os três são nulos;
  - **ausente não é zero:** a Review Focus 4, com as contagens nas lacunas;
  - **cobertura:** 30 vendidas em 30 dias e saldo 10 dão 10,0 dias; a Review Focus 5; período que termina depois de hoje conta os dias só até hoje;
  - **sem vendas:** entra o produto com preço e saldo que não vendeu no período, com `last_sale_at` da venda anterior, `days_without_sale` certo, `last_purchase_at` e `capital`. O produto sem saldo não entra, nem o sem preço;
  - **relatórios:** `relatorioDeVendasAction` devolve em `parados` a mesma lista, com os campos novos;
  - **escopo e permissão:** `company_id` tira a loja de outra empresa; o vendedor recebe 403; outra conta não vê nada.
- [ ] Na `m134`, dê estoque ao produto parado do cenário e troque os títulos esperados pelos da C139, com a citação da C139 no texto do `check`.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `test:docs-api`, e `m105`, `m134`, `m185` e as suítes do estoque que importam `emporio-estoque.ts` (o `explorador` acha quais). Relate.

### Task 3: Aba Equilíbrio e a nota do cartão (C140, primeira parte)

**Files:** `src/app/(dashboard)/emporio/estatisticas/page.tsx`, `src/lib/emporio/estatisticas.ts` (a aba `"equilibrio"`), os componentes novos `estatisticas-equilibrio.tsx`, `equilibrio-filtro.tsx` e `equilibrio-endereco.ts` em `src/app/(dashboard)/emporio/_components/`, `resultado-mes.tsx` (a nota e o link), `scripts/_cenario-emporio-7c.ts` e `scripts/navegador/emporio-equilibrio-estoque.py` (novos).

- [ ] A aba Equilíbrio e a nota da aba Resultado, com os textos da C140.
- [ ] O roteiro `emporio-equilibrio-estoque` prova estes pontos:
  - a aba mostra a receita de equilíbrio e o que falta, iguais aos do cenário;
  - com complemento e objetivo digitados, a meta muda, o endereço guarda os valores e a página recarregada mostra os mesmos números;
  - o objetivo em % acima da margem mostra a frase de "não comporta";
  - "Precisa vender por dia" aparece no mês corrente, e a frase de mês encerrado no mês passado;
  - a DRE do mesmo mês continua com os mesmos números;
  - a nota e o link do cartão da aba Resultado abrem a aba Equilíbrio.

  Prove nos dois sentidos: troque a frase de "não comporta" por um valor, veja reprovar, e desfaça.
- [ ] `check`, `tsc`, `lint`, o roteiro, `m134`. Relate.

### Task 4: Aba Estoque, Produtos parados, manual e roteiro final (C140, segunda parte)

**Files:** `estatisticas/page.tsx`, `estatisticas.ts` (a aba `"estoque"`), o componente novo `estatisticas-estoque.tsx`, `relatorios-blocos.tsx`, `estatisticas-visao-geral.tsx`, o impresso `parados` em `src/app/(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx`, o manual (`partes-*.tsx` e `figuras.ts`), `scripts/navegador/emporio-equilibrio-estoque.py` (estender), `scripts/_cenario-emporio-7c.ts` (estender).

- [ ] A aba Estoque, o bloco "Produtos parados" com as colunas novas (tela, Visão geral e impresso), com os textos da C140.
- [ ] O roteiro estendido prova estes pontos:
  - os totais por loja e o valor de um produto, iguais aos do cenário;
  - o produto com estoque negativo aparece com o selo e fora do total;
  - a cobertura em dias de um produto;
  - "Sem vendas" com a última venda e o capital parado;
  - "Produtos parados" dos relatórios com as mesmas linhas.

  Prove nos dois sentidos: mostre R$ 0,00 no lugar do selo de custo ausente, veja reprovar, e desfaça.
- [ ] Manual: as seções "Equilíbrio" e "Estoque", com figuras de computador e de celular, refeitas com `FIGURAS`. Atualize `m130`, `m133` e `m136` se contarem menu, partes ou figuras.
- [ ] `check`, `tsc`, `lint`, o roteiro, `m105`, `m134`, `m136`. Relate.
