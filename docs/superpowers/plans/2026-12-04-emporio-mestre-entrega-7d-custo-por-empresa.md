# Empório, Documento Mestre, Entrega 7d: custo médio por pessoa jurídica (A03). Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** o custo médio ponderado móvel por pessoa jurídica (A03): as lojas da mesma empresa compartilham o custo, o estoque físico continua por loja, a transferência interna não cria custo, o custo congelado nas vendas passadas nunca muda, e a troca do modelo por loja para o modelo por empresa é feita pelo Dono, com prévia.

**Architecture:** o custo nunca é gravado (só o da venda, congelado). Ele é recalculado das movimentações a cada leitura. Uma função pura nova calcula o custo da empresa a partir das movimentações de todas as lojas dela, pulando as pernas das transferências internas. Uma leitura única decide, pela chave da conta, se o custo vem da loja ou da empresa, e todos os pontos que leem custo passam por ela. **Migração pequena:** uma coluna em `EmporioSettings`, que nasce `"loja"`, então nada muda no deploy.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §11.1 (leitura de construção: a empresa é a pessoa jurídica pela raiz do CNPJ), §11.4 (A03), §11.5 (homologação: "MOC e BLOCO B com custo compartilhado e CMV histórico preservado"), Q407 (revista pela A03). Base: Entrega 7c em produção (merge `d773cd9a`). Depois desta: o juiz final em Opus 5.5 sobre a frente inteira.

## Decisões

- **Q442 a Q444 (usuário, 04/12/2026).**
  - Q442: o custo por empresa liga por uma **chave da conta**, que nasce "por loja". O Dono liga depois de cadastrar as empresas, vendo antes uma prévia. Motivo: hoje cada conta tem uma empresa só com todas as lojas, e ligar direto misturaria o custo de pessoas jurídicas diferentes.
  - Q443: na transferência entre lojas de empresas **diferentes**, o destino recebe pelo custo médio da empresa de origem, como uma compra (é o `unit_cost` que a transferência já grava). Dentro da mesma empresa, a transferência só move a quantidade.
  - Q444: o Dono **pode voltar** para "por loja". A troca vale só para o que acontecer depois; o custo congelado nas vendas passadas nunca muda. Cada troca vai ao Histórico.
- **Medição em produção (só leitura, 04/12/2026).**
  - Contas: Central do Milho (1 empresa, 3 lojas, movimentação em 1 loja), Da Mata (1 empresa, 2 lojas, 1 movimentação) e Max Dias Agromax (1 empresa, 3 lojas, 3 produtos em mais de uma loja e 8 movimentações de transferência).
  - A troca, quando o Dono a fizer, muda pouco hoje.
- **C141. A chave.** `EmporioSettings.cost_scope String @default("loja")`, com valores `"loja"` ou `"empresa"`. A migração `20261204120000_emporio_custo_por_empresa` cria a coluna e a CHECK `EmporioSettings_cost_scope` (`cost_scope IN ('loja','empresa')`), como a CHECK dos limites da ABC. Sem linha de `EmporioSettings`, vale `"loja"`.
- **C142. O custo da empresa (função pura).** `custoMedioDaEmpresa(movs, transferencias)` em `src/lib/emporio/custo-medio.ts`. As entradas:
  - `movs`: as movimentações não canceladas do produto em **todas** as lojas da empresa, inclusive as arquivadas, cada uma com `establishment_id` e `transfer_id`;
  - `transferencias`: um mapa `transfer_id` -> `{ interna: boolean; final: boolean; received_at: Date | null }`. É interna quando a origem e o destino são lojas da mesma empresa; é final quando o status não é `em_transito` nem `aguardando_gestor`.

  As regras, na ordem do tempo, como `custoMedio`:
  - **perna de transferência interna** (saída, entrada e o estorno `nao_enviada`): não mexe no saldo nem no custo. A mercadoria em trânsito continua no saldo da empresa;
  - **transferência interna final:** no `received_at`, uma saída de `perdido` = soma das saídas da transferência menos a soma das entradas dela, quando maior que zero. É a perda no caminho (Q74), que sai do saldo e não mexe no custo;
  - **perna de transferência com outra empresa:** conta como hoje. A saída reduz o saldo; a entrada soma ao custo pelo `unit_cost` dela, que é o custo da empresa de origem (Q443);
  - **o resto:** igual a `custoMedio`.

  Devolve `{ saldo, custo_medio, estimado, ultima_compra_custo }`, com `saldo` da empresa e `ultima_compra_custo` da compra mais recente em qualquer loja dela. **Propriedade:** numa empresa de uma loja só, sem transferências, o resultado é igual ao de `custoMedio`.
- **C143. Uma leitura só para o custo.** `lerCustosDasLojas(c, lojaIds, productIds)` (`src/lib/emporio/custos-da-loja.ts`) passa a respeitar a chave:
  - com `"loja"`, o comportamento é idêntico ao de hoje;
  - com `"empresa"`, devolve para cada loja o `custo_medio`, `estimado` e `ultima_compra_custo` da empresa dela. O campo novo `saldo_empresa` traz o saldo da empresa, e `saldo` continua o da loja.

  Os pontos que leem custo passam por essa leitura, ou por uma função dela para um produto e uma loja (`custoVigente(c, lojaId, productId)`):
  - a venda: o `unit_cost` congelado do item, em `emporio-vendas.ts` (~1564);
  - o "Vendeu, Pagou": o custo da embalagem, em `vendeu-pagou.ts` (~114);
  - o envio da transferência: o `unit_cost` do item, que vira o custo da empresa de origem (`emporio-transferencias.ts`, ~473);
  - o consumo da produção (`emporio-producao.ts`, ~598);
  - a perda (`emporio-estoque.ts`, ~1034);
  - o `average_cost`, o `estimated` e o custo sugerido da página Estoque (`montarLinhasDeEstoque`, ~323 e ~368), o que leva junto a aba Estoque da 7c;
  - o catálogo e as compras, que já usam `lerCustosDasLojas`.

  **O saldo físico continua por loja** em toda recusa, tela e conferência (`INSUFFICIENT_STOCK`, saldo por estado, disponível da produção, provisório do "Vendeu, Pagou"). O teste "o médio vale" do custo sugerido (Q297) usa o saldo da **empresa** no modo `"empresa"`. A conversão de unidade (`emporio-conversao.ts`) não muda: o fator escala qualquer média do mesmo jeito.
- **C144. Prévia e troca.**
  - `lerEscopoDoCustoAction(db, ator)` devolve `{ cost_scope, empresas: { company_id, name, produtos: { emporio_product_id, name, base_unit, lojas: { establishment_id, name, saldo, custo_medio }[], custo_empresa, diferenca_max_pct }[] }[] }`. Entram só os produtos com saldo diferente de zero em alguma loja. `diferenca_max_pct` é a maior diferença entre o custo de uma loja e o da empresa, em % do custo da empresa, com 2 casas (nula sem custo).
  - `definirEscopoDoCustoAction(db, ator, { cost_scope })`:
    - só o Dono (403 para os outros), 422 no field `cost_scope` fora da lista, e sem efeito quando o valor já é o atual (200, sem Histórico);
    - grava a chave e registra no Histórico: "Ligou o custo médio por empresa" ou "Voltou ao custo médio por loja";
    - não escreve dinheiro nem movimentação. Se a conferência 22 pedir, a action se declara com `semEfeitoNoPeriodo` e o motivo "vale só para o que acontecer depois".
  - Rotas: `GET` e `PUT /api/v1/emporio/settings/cost-scope`.
- **C145. Telas.**
  - **Configurações › Resultados**, seção nova "Custo médio". Ela mostra o modo atual ("Por loja" ou "Por empresa"), com a frase "O custo das vendas passadas não muda; a troca vale para o que acontecer depois."; a prévia por empresa (produto, custo de cada loja, custo da empresa, diferença); e o botão "Ligar custo por empresa" ou "Voltar para custo por loja", com confirmação.
  - Com uma empresa só, a seção avisa: "Todas as lojas estão na mesma empresa: cadastre as empresas antes de ligar." O aviso não bloqueia.
  - **Página Estoque e aba Estoque:** no modo empresa, a coluna de custo se chama "Custo médio da empresa".
  - **Manual:** a seção "Custo médio por empresa".

## Global Constraints

- Invariantes do `CLAUDE.md`. Em especial: **migração antes do push** (invariante 3); `tenant_id` só pelo client escopado; saldo nunca gravado (invariante 2); nada de travessão; nada de heredoc com escape.
- **Com a chave em `"loja"`, nada muda:** todas as suítes existentes passam sem mudar asserção.
- O custo congelado em `EmporioSaleItem.unit_cost` das vendas já feitas nunca é reescrito.
- Recusas com `field`; telas no kit; dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente. **A chave em produção quem liga é o usuário, pela tela.**
- URLs locais sempre inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- **Neon:** o ensaio num branch de banco e a migração em produção pedem autorização na conversa, cada um na hora. Nenhum subagente toca o Neon.
- O roteiro `manual-emporio` inteiro passa de 10 minutos: refaça só as figuras novas com `FIGURAS=<id>` e reverta os PNGs que a tarefa não pediu.

## Review Focus

1. **Teste A03 (homologação):** MOC compra 10 a R$ 10 e BLOCO B compra 10 a R$ 20, na mesma empresa, com a chave em empresa. A venda na MOC congela R$ 15. A venda feita antes de ligar continua com R$ 10 (Task 2).
2. **Trânsito conta na empresa:** MOC com 10 a R$ 10 envia 5 ao BLOCO B, e, com a transferência em trânsito, o BLOCO B compra 5 a R$ 40. O custo da empresa é R$ 20, não R$ 25 (Task 1).
3. **Perda no caminho:** enviados 5, recebidos 3. O saldo da empresa cai 2 no `received_at`, não no envio, e o custo não muda (Task 1).
4. **Estoque físico por loja:** com estoque só na MOC, a venda no BLOCO B (loja sem saldo negativo) continua recusada com `INSUFFICIENT_STOCK`, mesmo com a chave em empresa (Task 2).
5. **Ida e volta:** liga, vende, volta, vende. Cada venda congela o custo do modo em que foi feita, e as anteriores não mudam (Task 2).

---

### Task 1: Chave, migração e o custo da empresa (C141, C142)

**Files:** `prisma/schema.prisma`, `prisma/migrations/20261204120000_emporio_custo_por_empresa/migration.sql` (nova), `src/lib/emporio/custo-medio.ts` (`custoMedioDaEmpresa`), `package.json`.

**Agente:** `servidor-dados` para o schema e a migração. O fluxo de migração do `CLAUDE.md` (`migrate diff` com a URL local inline, sem os dois `DROP INDEX` dos índices parciais, `db:deploy` local) vale à risca.

**Test:** `scripts/m190-emporio-custo-por-empresa.test.ts` (`test:m190`), parte pura.

**Interfaces (produz):**
- `custoMedioDaEmpresa(movs: (MovimentoDeCusto & { establishment_id: string | null; transfer_id: string | null })[], transferencias: Map<string, { interna: boolean; final: boolean; received_at: Date | string | null }>): ResultadoCusto`.
- `EmporioSettings.cost_scope` no client gerado.

- [ ] **Teste primeiro.** A parte pura da `m190`:
  - **propriedade:** para três sequências de `custoMedio` já usadas em suítes (compra, venda, ajuste, perda), uma loja só dá o mesmo resultado;
  - a Review Focus 1 só no cálculo: duas lojas, compras a 10 e 20, custo 15;
  - as Review Focus 2 e 3;
  - **transferência com outra empresa:** a entrada pelo `unit_cost` da perna mexe no custo; a saída reduz o saldo;
  - o estorno `nao_enviada` de uma transferência interna não mexe em nada, e o `perdido` dela é 0;
  - `ultima_compra_custo` é a compra mais recente de qualquer loja.
- [ ] A migração, aplicada no Docker local. `npx prisma migrate status` com a URL local mostra tudo aplicado. Uma linha de `EmporioSettings` existente fica com `"loja"`. `test:drift` não acusa nada.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `test:isolation`. Relate.

### Task 2: A leitura única e os pontos que leem custo (C143)

**Files:** `src/lib/emporio/custos-da-loja.ts` (`lerCustosDasLojas` com a chave, `custoVigente`), `src/lib/actions/emporio-vendas.ts`, `src/lib/emporio/vendeu-pagou.ts`, `src/lib/actions/emporio-transferencias.ts`, `src/lib/actions/emporio-producao.ts`, `src/lib/actions/emporio-estoque.ts`, o comentário de `EmporioSaleItem.unit_cost` em `schema.prisma` (só o texto: "o custo médio da loja ou da empresa, conforme a chave, antes da baixa").

**Test:** a `m190`, parte com banco.

**Interfaces:**
- Consome: `custoMedioDaEmpresa`, `cost_scope` (Task 1).
- Produz: `custoVigente(c: Tx, lojaId: string, productId: string): Promise<ResultadoCusto & { saldo_empresa: number | null }>`. `lerCustosDasLojas` ganha `saldo_empresa` (nulo no modo loja).

- [ ] **Teste primeiro.** A parte com banco da `m190`, numa conta com duas empresas (MOC e BLOCO B na empresa 1, DA MATTA na empresa 2). A chave é gravada direto no banco de dev pelo teste; a action é da Task 3.
  - **chave em loja:** a venda na MOC congela o custo da MOC, como hoje;
  - **chave em empresa:** a Review Focus 1, pelo `venderAction`, lendo `EmporioSaleItem.unit_cost`;
  - a Review Focus 4;
  - a Review Focus 5;
  - **transferência interna:** enviar da MOC ao BLOCO B e receber não muda o custo da empresa 1. O `unit_cost` gravado no item da transferência é o da empresa;
  - **transferência entre empresas (Q443):** MOC para DA MATTA, recebida. A DA MATTA, que tinha 10 a R$ 30, passa a ter o custo misturado com o da empresa 1, e o custo da empresa 1 não muda;
  - **perda e produção:** no modo empresa, o `unit_cost` da perda e o do consumo da produção são o da empresa;
  - **página Estoque:** `average_cost` igual nas duas lojas da empresa 1; `total_qty` de cada loja continua o dela;
  - **sugerido:** loja sem saldo numa empresa com saldo usa o médio da empresa (origem `"medio"`).
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`. Depois, com as URLs inline, as suítes de venda, transferência, produção, estoque, "Vendeu, Pagou", catálogo e compras do Empório. O `explorador` lista quais suítes importam os arquivos tocados. Nenhuma pode mudar de asserção. Relate.

### Task 3: Prévia, troca e rotas (C144)

**Files:** `src/lib/actions/emporio-custo-escopo.ts` (novo: `lerEscopoDoCustoAction`, `definirEscopoDoCustoAction`), a rota `src/app/api/v1/emporio/settings/cost-scope/route.ts`, `endpoints.ts`, `package.json`.

**Test:** `scripts/m191-emporio-custo-escopo.test.ts` (`test:m191`).

**Interfaces:** consome `lerCustosDasLojas` e `custoMedioDaEmpresa`. Produz as duas actions com o contrato da C144.

- [ ] **Teste primeiro.** A `m191`:
  - a prévia de uma empresa com duas lojas (10 a 10 e 10 a 20) traz os dois custos de loja, 15 na empresa e `diferenca_max_pct` 33,33;
  - produto sem saldo não entra;
  - ligar e voltar gravam a chave e uma linha no Histórico cada; repetir o valor atual não grava Histórico;
  - Gerente geral, Financeiro e vendedor recebem 403; `cost_scope: "rede"` dá 422 no field;
  - `GET` e `PUT` pela rota; outra conta não vê nem troca a chave desta.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `check` (conferências 19 e 22), `test:docs-api`, `m190`. Relate.

### Task 4: Tela, manual e roteiro (C145)

**Files:** a seção "Custo médio" em `src/app/(dashboard)/emporio/configuracoes/_components/` (com `resultados-secao.tsx` e a página que a monta), o rótulo da coluna de custo na página Estoque e em `estatisticas-estoque.tsx`, o manual (`partes-*.tsx`, `figuras.ts`), `scripts/_cenario-emporio-custo-empresa.ts` e `scripts/navegador/emporio-custo-empresa.py` (novos).

- [ ] A seção, o aviso de empresa única e o rótulo da coluna, com os textos da C145.
- [ ] O roteiro `emporio-custo-empresa` prova estes pontos:
  - a prévia mostra os custos das duas lojas e o da empresa;
  - "Ligar custo por empresa", confirmado, muda o modo, e a página Estoque passa a mostrar "Custo médio da empresa" com o mesmo custo nas duas lojas;
  - "Voltar para custo por loja" volta os custos;
  - o Histórico mostra as duas trocas;
  - com uma empresa só, o aviso aparece.

  Prove nos dois sentidos: esconda o aviso de empresa única, veja reprovar, e desfaça.
- [ ] Manual: a seção "Custo médio por empresa", com figura de computador e de celular (`FIGURAS`). Atualize `m130`, `m133` e `m136` se contarem partes ou figuras.
- [ ] `check`, `tsc`, `lint`, o roteiro, `m136`. Relate.

### Fechamento (sessão principal, com autorização na hora)

- [ ] Ensaio no Neon: um branch de banco a partir de produção, com a migração aplicada nele. Conferir que as 3 linhas de `EmporioSettings` ficam com `"loja"` e que a CHECK recusa outro valor. Depois, apagar o branch.
- [ ] Migração em produção com a URL Direct, `migrate status` limpo, e só então o push na `main`.
