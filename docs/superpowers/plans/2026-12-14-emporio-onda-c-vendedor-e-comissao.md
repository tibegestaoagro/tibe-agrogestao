# Onda C: vendedor, comissão e crédito do franqueado: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cadastro de vendedor com comissão opcional, comissão gravada na venda e paga por extrato como o crédito do franqueado, e o crédito do franqueado fora do total que o cliente paga, como despesa de comissão.

**Architecture:** Dois modelos novos (`EmporioSeller`, `EmporioSellerPayment`) espelham `EmporioFranchisee` e `EmporioFranchiseePayment`. A venda grava o vendedor, o percentual e o valor da comissão (retrato); a devolução grava a parte devolvida; o saldo do vendedor é sempre calculado. A comissão e o crédito do franqueado entram no Resultado e na DRE como número próprio vindo das vendas (competência), nunca como lançamento financeiro, e o pagamento só quita.

**Tech Stack:** Next.js 16, Prisma 7 (client escopado), Zod 4, suítes `tsx` em `scripts/`, roteiro Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md` §11 (Q490 a Q495). Ler a §11 inteira antes de cada tarefa.

## Global Constraints

- Branch `emporio-onda-c-comissao`, a partir da `main` `00cbb16d`. Independente da B1: não use nada de `src/lib/emporio/nfe/` nem das notas recebidas.
- Suítes novas: `m228`, `m229`, `m230` (a B1 ocupa `m225` a `m227` na branch dela). Migração: `20261214170000_vendedor_e_comissao` (antes das da B1, `20261214180000` e `20261214190000`, para a ordem ficar certa em qualquer ordem de merge).
- Comissão = `round2(net_amount × pct / 100)`; `net_amount` é o valor dos itens já com todos os descontos, sem frete (Q493). Percentual de 0 a 100, até 2 casas, opcional.
- Vendedor e franqueado nunca juntos na mesma venda ou orçamento (Q492). Vendedor opcional em todos os papéis, inclusive o Caixa.
- Total que o cliente paga = `net_amount + freight_amount` (Q490). O crédito do franqueado não entra em pagamento, recebimento, fiado, lançamento de receita, recibo nem reembolso.
- O saldo do vendedor e o do franqueado nunca são gravados (invariante 2): somas de venda, devolução e pagamento.
- Pagar comissão não gera `FinancialEntry` (Q494). Só `CashMovement` de saída, origem nova `pagamento_comissao`.
- FKs novas: `tenant` com `Cascade`; `user` com `SetNull`; todas as outras com `NoAction` (a B1 provou que `Restrict` trava a exclusão do tenant).
- Toda action de escrita registra no Histórico (`registrarNoHistorico`); pagar e cancelar pagamento passam pela guarda do período (`guardaDoPeriodo`), como `pagarFranqueadoAction`. `npm run check` reprova o que faltar.
- Recusa do Zod por `apiErroDeZod`; `fail()` com o 4º parâmetro `field` em toda recusa de campo. Mensagens em português.
- Banco local só com a URL inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Fora da onda: cancelar pagamento de franqueado (não existe hoje, apesar do comentário do schema; vai para a dívida) e tudo o que a §11.4 adia.
- Nunca travessão (U+2014). Nunca heredoc com escape. Subagente não commita.

## Review Focus

1. Venda de franqueado cujo orçamento tinha vendedor (ou o inverso) ao faturar: a recusa `SELLER_AND_FRANCHISEE` não pode travar o faturamento de um orçamento antigo; o franqueado vence e o vendedor sai (Task 3, teste 7).
2. Devoluções parciais repetidas: a soma da comissão devolvida nunca passa da comissão da venda, e a última devolução fecha o resto em centavos (Task 3, teste 5).
3. Mês fechado (retrato do fechamento econômico e da DRE) gravado antes da onda, sem o campo da comissão: abre igual, comissão zero (Task 4, teste 4).
4. Vendedor arquivado num orçamento que vai ser faturado: fatura com ele (já está no documento), mas não aparece na lista para venda nova (Task 3, teste 8).
5. Pagamento cancelado: o dinheiro volta para a gaveta ou conta de onde saiu, o saldo do vendedor volta, e cancelar duas vezes é recusado (Task 2, teste 6).

---

### Task 1: Dados (servidor-dados)

**Files:**
- Modify: `prisma/schema.prisma` (`EmporioSale` ~1349, `EmporioQuote` ~1447, `EmporioSaleReturn` ~2465, `CashMovement` e o enum de origem ~290, `User`, `Tenant`, `Establishment`, `BankAccount`)
- Create: `prisma/migrations/20261214170000_vendedor_e_comissao/migration.sql`
- Modify: `src/lib/prisma.ts` (`TENANT_SCOPED_MODELS`, ~84)
- Modify: `scripts/cenario-demonstracao-emporio.ts` (`apagarCenario`, ~1698), `scripts/zerar-financeiro-conta.ts` (~92)

**Interfaces:**
- Produces:
  - `model EmporioSeller { id, tenant_id, name String, phone String?, document String?, notes String?, commission_pct Decimal(5,2)?, user_id String?, archived_at DateTime?, created_at, updated_at }`, `@@unique([tenant_id, user_id])`, `@@index([tenant_id])`.
  - `model EmporioSellerPayment` com os mesmos campos de `EmporioFranchiseePayment` trocando `franchisee_id` por `seller_id`, mais `canceled_by_user_id String?` e `cancel_reason String?`; `@@unique([tenant_id, operation_key])`.
  - `EmporioSale`: `seller_id String?`, `seller_commission_pct Decimal(5,2)?`, `seller_commission Decimal(14,2) @default(0)`, `@@index([tenant_id, seller_id, sold_at])`.
  - `EmporioQuote`: `seller_id String?`.
  - `EmporioSaleReturn`: `seller_commission Decimal(14,2) @default(0)`.
  - `CashMovement`: `seller_payment_id String?` com índice; origem nova `pagamento_comissao`.
  - `seller_user_id` continua nas duas tabelas (histórico); daqui em diante recebe o `user_id` do vendedor, ou nulo.

- [ ] **Step 1: Schema.** Modelos e campos acima; FKs pela regra das Global Constraints; os dois modelos em `TENANT_SCOPED_MODELS`.
- [ ] **Step 2: Migração.** Gerar pelo `migrate diff` com a URL do Docker inline (CLAUDE.md), tirar os dois `DROP INDEX` dos índices parciais, e acrescentar no fim o passo de dados:
  1. um `EmporioSeller` (nome do usuário, `user_id`, sem percentual) para cada usuário que aparece em `EmporioSale.seller_user_id` ou `EmporioQuote.seller_user_id`, e para cada usuário ativo que hoje pode vender (dono, `emporio_role` em `gerente_geral`, `gestor` ou `vendedor`) nas contas com Empório;
  2. `seller_id` preenchido em vendas e orçamentos pelo `seller_user_id`.
  O id é texto único gerado no SQL (por exemplo `'sel_' || md5(tenant_id || user_id)`).
- [ ] **Step 3: Aplicar no Docker** (`npm run db:deploy` com a URL inline) e provar o passo de dados: um SQL que conte vendas e orçamentos com `seller_user_id` e sem `seller_id` (esperado: 0) e vendedores duplicados por `(tenant_id, user_id)` (esperado: 0). Colar as duas saídas no relatório.
- [ ] **Step 4: Limpezas.** `apagarCenario` e `zerar-financeiro-conta.ts` apagam `EmporioSellerPayment` (e os movimentos dela) antes de vendas, orçamentos e usuários, e `EmporioSeller` depois das vendas.
- [ ] **Step 5: Verificar.** `npm run test:isolation`, `npm run test:drift` se rodar local, `npx prisma validate`, `npx tsc --noEmit`, `npm run check`.

### Task 2: Cadastro, extrato, pagar e cancelar (servidor-acao)

**Files:**
- Create: `src/lib/actions/emporio-vendedores.ts`
- Create: `src/app/api/v1/emporio/sellers/route.ts`, `sellers/[id]/route.ts`, `sellers/[id]/archive/route.ts`, `sellers/[id]/payments/route.ts`, `sellers/[id]/payments/[paymentId]/cancel/route.ts`
- Modify: `src/lib/emporio/historico.ts` (rótulos, ~181), `src/app/(public)/docs/api/endpoints.ts` (junto dos franqueados, ~978), `src/app/(dashboard)/emporio/_components/venda-rotulos.ts` (~59, rótulo da origem)
- Test: `scripts/m228-emporio-vendedor-cadastro.test.ts`, entrada `test:m228` no `package.json`

**Interfaces:**
- Consumes: Task 1.
- Produces (espelhar `emporio-franqueados.ts` linha a linha, com as mesmas permissões):
  - `cadastrarVendedorAction(db, ator, input: SellerInput)`, `editarVendedorAction(db, ator, id, input)`: `chave:lancar_compra`. `SellerInput = { name: string; phone?: string|null; document?: string|null; notes?: string|null; commission_pct?: number|null; user_id?: string|null }`.
  - `arquivarVendedorAction(db, ator, id, archived: boolean)`: `gestor_da_loja`.
  - `listarVendedoresAction(db, ator, { q?, arquivados? })`: `fora_do_caixa`; cada item com `balance`.
  - `listarVendedoresParaVendaAction(db, ator): { id: string; name: string; user_id: string|null }[]`: `vendedor_da_loja`; só ativos, por nome.
  - `lerVendedorAction(db, ator, id)`: view + `statement: StatementLine[]` com `kind: "comissao" | "devolucao" | "pagamento" | "pagamento_cancelado"`, cada um com venda (número), data e valor.
  - `pagarVendedorAction(db, ator, id, input: SellerPaymentInput)` e `cancelarPagamentoDoVendedorAction(db, ator, id, paymentId, { reason?: string })`: `dinheiro`. Input do pagar igual ao `FranchiseePaymentInput`.
  - `saldoDoVendedorCent(db, sellerIds: string[]): Map<string, number>` = Σ `seller_commission` das vendas não canceladas − Σ `seller_commission` das devoluções − Σ pagamentos não cancelados.
  - Recusas: `SELLER_USER_TAKEN` 409 (`user_id`), `INVALID_USER` 422 (`user_id`, usuário de outra conta ou inativo), `VALIDATION_ERROR` 422 (`commission_pct` fora de 0 a 100 ou com mais de 2 casas), `AMOUNT_ABOVE_BALANCE`, `INSUFFICIENT_CASH`, `PAYMENT_ALREADY_CANCELED` 409, `NOT_FOUND` 404.
  - Histórico: alvo `vendedor`; ações `vendedor.cadastrar`, `vendedor.editar`, `vendedor.arquivar`, `vendedor.desarquivar`, `vendedor.pagar`, `vendedor.cancelar_pagamento`.

- [ ] **Step 1: Suíte primeiro** (`m228`, dois tenants, rotas chamadas direto):
  1. cadastrar sem percentual e com 2,5; 100,01 e 2,555 dão 422 em `commission_pct`;
  2. dois vendedores com o mesmo `user_id` dão 409 `SELLER_USER_TAKEN`; `user_id` do outro tenant dá 422;
  3. Caixa não cadastra (403); Financeiro paga; Vendedor não paga (403);
  4. com uma venda de R$ 200,00 a 2,5% gravada direto no banco (`seller_commission` 5,00), saldo 5,00; pagar 5,01 dá `AMOUNT_ABOVE_BALANCE`; pagar 3,00 pela gaveta deixa saldo 2,00 e cria um `CashMovement` de saída `pagamento_comissao` de 3,00 e nenhum `FinancialEntry`;
  5. pagar pela conta bancária funciona igual (movimento com `bank_account_id`);
  6. cancelar o pagamento devolve o saldo para 5,00 e cria o movimento de entrada que desfaz o de saída; cancelar de novo dá 409 `PAYMENT_ALREADY_CANCELED`;
  7. pagar num mês fechado é recusado pela guarda do período;
  8. isolamento: o tenant B não lê, não edita, não paga e não lista o vendedor do A (404 ou lista vazia);
  9. o tenant com vendedor e pagamento se apaga sem `deleteMany` manual (prova da FK).
- [ ] **Step 2:** rodar e ver falhar (módulo inexistente).
- [ ] **Step 3:** implementar as actions e as rotas finas (`guard`, `readJson`, `apiErroDeZod`); o cancelamento cria o `CashMovement` de entrada na mesma gaveta, turno ou conta do original (se o turno original fechou, no turno aberto da mesma gaveta; sem turno aberto, recusa `CASH_SESSION_CLOSED` 409).
- [ ] **Step 4:** `npm run test:m228`, `test:isolation`, `test:docs-api`, `tsc`, `lint`, `check` verdes.
- [ ] **Step 5:** relatório (sem commit).

### Task 3: A venda e o orçamento (servidor-acao)

**Files:**
- Modify: `src/lib/emporio/precificar.ts` (`resolverVendedor`, 143), `src/lib/emporio/venda-schema.ts` (123, 142), `src/lib/actions/emporio-vendas.ts`, `src/lib/actions/emporio-orcamentos.ts`, `src/lib/emporio/rateio-impresso.ts`, `src/lib/actions/emporio-impressao.ts`, `src/lib/actions/emporio-clientes.ts` (838-877, 690)
- Modify: as rotas de venda e orçamento que declaram os campos do franqueado (`sales/route.ts`, `sales/[id]/replace/route.ts`, `quotes/route.ts`, `quotes/[id]/route.ts`), `endpoints.ts`
- Test: `scripts/m229-emporio-comissao-na-venda.test.ts`, `test:m229`; ajustar as suítes existentes que fixam o total com crédito (`m113`, `m111`, `m124`, `m127`, `m129`, `m147`, `m174`, `m184` e as que quebrarem)

**Interfaces:**
- Consumes: Task 1; `listarVendedoresParaVendaAction` (Task 2).
- Produces:
  - Corpo de venda e orçamento: `seller_id?: string | null` no lugar de `seller_user_id`. `null` ou ausente = sem vendedor, exceto o padrão abaixo.
  - `resolverVendedor(db, ator, sellerId?: unknown, herdado?: string | null, comFranqueado?: boolean): Promise<ActionResult<{ seller_id: string | null; user_id: string | null; pct: number | null }>>`. Padrão quando o corpo não traz o campo e não há franqueado: o vendedor ativo ligado a `ator.id`, ou nenhum. Vendedor arquivado só passa se for o herdado.
  - Respostas de venda e orçamento ganham `seller_id`, `seller_name`, e a venda `seller_commission_pct` e `seller_commission`; o `total` passa a ser `net_amount + freight_amount`.
  - `rateioPorItemCent(totalCent: number, pesos: number[]): number[]` em `rateio-impresso.ts` (generaliza `parteDoCreditoPorItemCent`, que passa a chamá-la).
  - Recusa `SELLER_AND_FRANCHISEE` 422, `field: "seller_id"`, mensagem "Escolha o vendedor ou o franqueado, não os dois.".

- [ ] **Step 1: Suíte primeiro** (`m229`):
  1. venda de itens R$ 200,00 com desconto de R$ 20,00 e frete de R$ 15,00, vendedor a 2,5%: `net_amount` 180,00, `seller_commission` 4,50, `seller_commission_pct` 2,5, total 195,00; o pagamento soma 195,00;
  2. vendedor sem percentual: comissão 0,00, `seller_id` gravado;
  3. sem `seller_id` no corpo, quem lança tem vendedor ligado: ele vem; `seller_id: null`: sem vendedor; Caixa sem vendedor fecha a venda (sem `SELLER_REQUIRED`);
  4. franqueado com crédito R$ 100,00 e itens R$ 85,00: o cliente paga 85,00 (pagar 185,00 é recusado), a receita lançada é 85,00, `seller_id` nulo e comissão 0;
  5. devolução de 1 de 3 itens iguais numa venda com comissão 4,50: devolução grava 1,50; devolver os outros dois em duas vezes grava 1,50 e 1,50, total igual a 4,50; o reembolso ao cliente é só o valor dos itens, inclusive com crédito de franqueado;
  6. venda cancelada sai do saldo do vendedor (`saldoDoVendedorCent`);
  7. orçamento com vendedor faturado com `franchisee_id` no corpo: o franqueado vence, o vendedor sai, sem recusa; corpo novo com os dois: 422 `SELLER_AND_FRANCHISEE`;
  8. orçamento com vendedor depois arquivado fatura com ele; venda nova com ele dá 422 `INVALID_SELLER`;
  9. mudar o percentual do vendedor depois não muda `seller_commission` da venda antiga; editar a venda (replace) com o mesmo vendedor mantém o percentual gravado; trocar de vendedor usa o percentual atual do novo;
  10. o papel impresso da venda com crédito de franqueado mostra os preços dos itens sem rateio de crédito, e o total é itens mais frete;
  11. isolamento: `seller_id` de outro tenant dá 422 `INVALID_SELLER`.
- [ ] **Step 2:** rodar e ver falhar.
- [ ] **Step 3:** implementar. Pontos que somam o crédito ao que o cliente paga e deixam de somar: `emporio-vendas.ts` 484, 1570-1580, 1889, 2174 (o `frete` do "Vendeu, Pagou" volta a ser só o frete), 3024, 3053, 3477, 3497-3508; `emporio-orcamentos.ts` 302; `emporio-impressao.ts` 207-266 e 424-437 (sai o rateio do crédito no papel); `emporio-clientes.ts` 690-691 e o `credito_franqueado` da ficha (838-877) sai da resposta e da documentação. O crédito continua gravado na venda e saindo do saldo do franqueado na devolução (Q379) como hoje. `seller_user_id` passa a receber o `user_id` do vendedor.
- [ ] **Step 4:** `test:m229`, `test:m113` e as demais suítes do Empório que tocam venda, devolução, ficha e impresso, `test:isolation`, `test:docs-api`, `tsc`, `lint`, `check`. Listar no relatório cada suíte existente alterada e por quê.
- [ ] **Step 5:** relatório (sem commit).

### Task 4: Resultado, DRE, relatório e inscrição estadual no papel (servidor-acao)

**Files:**
- Modify: `src/lib/actions/emporio-resultado.ts` (225-290, tipos 60-140), `src/lib/emporio/dre.ts` (`FatosDaDre` 34, `linhaDeCaixaDaOrigem` 247, `montarLinhasDaDre` 374), `src/lib/actions/emporio-dre.ts` (`fatosDaLoja` 153)
- Modify: `src/lib/actions/emporio-relatorios.ts` (51, 125-330), `src/lib/emporio/csv-estatisticas.ts`, `src/components/emporio/impresso/relatorio-estatisticas-a4.tsx`
- Modify: `src/lib/actions/emporio-impressao.ts` (`lerLojaEClienteDoPapel` 114-165), `src/components/emporio/impresso/papel-a4.tsx` (40), `papel-cupom.tsx` (112)
- Test: `scripts/m230-emporio-comissao-no-resultado.test.ts`, `test:m230`

**Interfaces:**
- Consumes: Tasks 1 a 3.
- Produces:
  - Na apuração da loja: `comissaoVendedorCent` e `comissaoFranqueadoCent` do mês (vendas pela data da venda menos devoluções pela data da devolução); `margemCent` passa a subtrair os dois. `ResultadoDaLojaView` e `LojaDoResultadoView` ganham `commissions: { sellers: number; franchisees: number }`, já dentro de `variable_expenses`, `margin` e `result`. `franchisee_credit` continua, só com `paid`.
  - `FatosDaDre.comissaoCent?: number` (opcional: retrato antigo vale 0); somado às despesas variáveis com o subcentro `{ id: "comissoes", name: "Comissões" }`.
  - Caixa da DRE: `pagamento_franqueado` e `pagamento_comissao` vão para `despesas_variaveis_pagas`.
  - Relatório: `por_vendedor: { seller_id: string | null; name: string; sales_count; total; average_ticket; commission: number }[]`, com "Sem vendedor" para nulo e sem contar as vendas de franqueado; `por_franqueado: { franchisee_id; name; sales_count; total; credit }[]` novo. CSV e impresso com a coluna Comissão.
  - Papel: `cliente.inscricao_estadual: string | null`; A4 junta "IE <número>" aos dados do cliente; cupom mostra uma linha "IE <número>".

- [ ] **Step 1: Suíte primeiro** (`m230`), num mês com: venda A de R$ 180,00 líquidos com vendedor a 2,5% (4,50), venda B de franqueado com crédito R$ 10,00, devolução de 1/3 da A no mesmo mês:
  1. Resultado da loja: `commissions.sellers` 3,00, `commissions.franchisees` 10,00, e `variable_expenses` e `margin` diminuem 13,00 em relação ao mesmo mês sem as comissões;
  2. DRE por competência: a linha "(-) Despesas variáveis" tem o subcentro "Comissões" de 13,00;
  3. DRE por caixa: pagar 3,00 ao vendedor e 10,00 ao franqueado no mês aparece em "despesas variáveis pagas", e não em "outras saídas";
  4. um retrato de fechamento sem `comissaoCent` abre sem erro e com comissão 0;
  5. relatório: `por_vendedor` do vendedor com comissão 3,00 e a venda de franqueado fora dele, em `por_franqueado` com crédito 10,00; uma venda sem vendedor cai em "Sem vendedor";
  6. papel A4 e cupom de um cliente com `state_registration` "123.456.789" mostram "IE 123.456.789"; sem inscrição, nada.
- [ ] **Step 2:** rodar e ver falhar.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `test:m230`, as suítes de resultado, DRE, fechamento e relatórios do Empório (`m147`, `m174`, `m184` e as que tocarem), `tsc`, `lint`, `check`.
- [ ] **Step 5:** relatório (sem commit).

### Task 5: Telas (tela-pagina)

**Files:**
- Create: `src/app/(dashboard)/emporio/vendedores/page.tsx`, `vendedores/[id]/page.tsx`, `vendedores/_components/` (formulário, pagar comissão, cancelar pagamento, arquivar, filtro), espelhando `emporio/franqueados/`
- Modify: `src/lib/emporio/menu.ts` (19: "Vendedores" depois de "Franqueados"), `src/lib/emporio/paginas.ts`, `scripts/m130-emporio-menu-agrupado.test.ts` (70)
- Modify: `src/app/(dashboard)/emporio/vender/page.tsx` (69-78), `_components/balcao.tsx` (318-344, 439, 460-468, 514, 566, 955-1105), `_components/balcao-vendedor.tsx`, `_components/venda-campos.tsx` (41-110), `_components/venda-campos-pagamento.tsx` (609), `_components/venda-estado.ts` (346, 629-632, 849-857), `_components/balcao-orcamento.tsx` (43-45, 380), `src/lib/emporio/balcao-tela.ts` (48-63)
- Modify: `vendas/page.tsx` (127-131), `vendas/[id]/page.tsx` (102-104, 336-370, 524), `orcamentos/[id]/page.tsx` (226-237), `_components/resultado-mes.tsx` (103, 169-178), `_components/relatorios-blocos.tsx` (124-141), `_components/estatisticas-visao-geral.tsx` (135-154), a ficha do cliente (a linha da Q386 sai)
- Modify: o Manual (`src/app/(dashboard)/manual/_conteudo/`): as passagens que dizem que o crédito é cobrado do cliente, e uma passagem nova de vendedor e comissão

**Interfaces:**
- Consumes: rotas e respostas das Tasks 2 a 4.

- [ ] **Step 1: Vendedores.** Lista (nome, comissão "2,5%" ou "Sem comissão", saldo, arquivados), detalhe com extrato e "Pagar comissão" (mesmo painel do "Pagar crédito"), cancelar um pagamento (com motivo opcional), formulário com percentual opcional (campo de texto com vírgula, nunca `type="number"`) e "Usuário do sistema (opcional)". Permissões de mostrar os botões iguais às do franqueado.
- [ ] **Step 2: Vender e orçamento.** O Vendedor aparece para todos os papéis, com a opção "Sem vendedor", a lista de `listarVendedoresParaVendaAction` e o padrão do vendedor ligado a quem lança. Escolher franqueado limpa o vendedor e vice-versa. O total a pagar é itens mais frete; o rodapé passa a dizer "Crédito do franqueado R$ X (pago pela loja, não cobrado do cliente)", e a ajuda do campo, "Crédito que a loja paga ao franqueado. Não é cobrado do cliente.". A tecla F8 continua abrindo o Vendedor.
- [ ] **Step 3: Venda, orçamento, Resultado, relatórios.** O crédito deixa de aparecer somado ao total do cliente; Resultado mostra "Comissões" (vendedores e franqueados) dentro das despesas variáveis; o relatório mostra a coluna Comissão e o bloco "Vendas de franqueados".
- [ ] **Step 4: Manual e m130.**
- [ ] **Step 5:** `test:m130`, `tsc`, `lint`, `check` verdes, e a tela aberta no `next dev` (lista, detalhe, Vender com franqueado), com o que foi visto no relatório.

### Task 6: Prova viva (prova-viva)

**Files:**
- Create: `scripts/_cenario-emporio-comissao.ts` (prefixo `cm-`), `scripts/navegador/emporio-comissao.py`

- [ ] **Step 1: Roteiro** (`npm run navegador -- emporio-comissao`): cadastrar vendedor "cm-Joana" com 2,5%; no Vender, vender R$ 200,00 com ela; no extrato dela, comissão 5,00; pagar 5,00 pela gaveta, saldo 0,00; cancelar, saldo 5,00; no Vender, escolher franqueado limpa o vendedor, crédito 100,00 com itens 85,00 mostra total 85,00 e fecha com 85,00; orçamento impresso de cliente com inscrição estadual mostra "IE"; o Caixa fecha venda sem vendedor.
- [ ] **Step 2: Prova nos dois sentidos:** desfazer a troca do total (voltar a somar o crédito) faz o roteiro reprovar no passo do total; desfeita, volta a passar.
- [ ] **Step 3:** rodar também `emporio-franqueado` e os roteiros do balcão que fecham venda (`npm run navegador` lista), e `npm run navegador -- --limpar`.
- [ ] **Step 4:** relatório com os confere, as falhas e o que foi visto.
