# Empório, Onda B2: lançar a nota recebida (destinos, vínculo, custo, pagamento, nota mista) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Na nota pendente, quem cuida das notas escolhe a loja, confere o destino de cada item (mercadoria, despesa ou bonificação), liga o item ao produto e à embalagem (ou à folha, na despesa), acerta o pagamento e lança: numa transação só nascem a compra (com estoque e custo), as contas a pagar da despesa e o vínculo de cada item, e a nota passa a Lançada. Na próxima nota do mesmo fornecedor, os itens já vêm ligados.

**Architecture:** O núcleo de `criarCompraAction` é separado em planejar (validar e montar itens e lançamentos) e gravar dentro de uma transação, sem mudar o comportamento de hoje; a nota usa os dois com as partes de frete do XML e os lançamentos já montados. A conta da despesa usa `validarContaAvulsa` e `gravarContaAvulsaNaTx`, uma por parcela. Um módulo puro calcula o valor de cada item, o total a pagar e a divisão das parcelas entre compra e despesa. A nota guarda a compra (`purchase_id`) e as contas (tabela de ligação). O vínculo do item do fornecedor é uma tabela nova, única por fornecedor e código.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, Zod 4, suítes `tsx`, roteiro Python.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md` (§5.4 inteira, §5.1 "Desfazer", §6.1, §6.6, §7; decisões Q483, Q484, Q488). O bipar (§5.5) e o Manual ficam para a B3.

## Global Constraints

- Nunca usar travessão (U+2014) em código, texto, comentário ou commit.
- Nunca escrever conteúdo com escape por heredoc no shell: usar Edit/Write.
- Regra de negócio só em `src/lib/actions/*` e `src/lib/emporio/*`; rota fina (modelo: `src/app/api/v1/emporio/received-invoices/[id]/discard/route.ts`).
- Toda recusa de campo leva o 4º parâmetro `field` de `fail()`; o `<Field>` de todo nome do `ORDEM` renderiza `error=` (conferência 15).
- Dinheiro na tela e nas mensagens no formato brasileiro (`reaisBr`, `dinheiro`).
- Todo model novo com `tenant_id` entra em `TENANT_SCOPED_MODELS` (`npm run test:isolation`).
- Toda action de escrita do Empório chama `registrarNoHistorico` e passa pela guarda do período, ou declara `semEfeitoNoPeriodo("<motivo>")` (conferências 19 e 22). Toda conta a pagar nova tem centro de custo (conferência 21).
- Permissão: lançar, ler as sugestões e voltar a nota lançada exigem `pode(papel, "notas")` (Dono, Gerente geral, Financeiro). Lançar pela nota NÃO exige a chave `lancar_compra` (§6.1). O pagamento da conta bancária e da gaveta continua com as regras de hoje (`exigirUma(["gestor_da_loja","dinheiro"])`, turno aberto para a gaveta).
- Regras de hoje que continuam valendo dentro do lançamento: período fechado, saldo negativo da conta com confirmação (`SALDO_NEGATIVO_CONFIRMAR` e `confirmar_saldo_negativo`), gaveta nunca negativa, alçada de aprovação do pagamento (avisar aprovadores depois do commit, como `criarContaAvulsaAction`), histórico.
- Repositório público (§6.7): nenhuma nota real, CNPJ real ou dado da Agromax em teste, roteiro, fixture ou commit. Os testes usam `scripts/_nfe-de-teste.ts`.
- A rota nova entra em `src/app/(public)/docs/api/endpoints.ts` (`npm run test:docs-api`).
- Suítes rodam com as URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379" npm run test:mNNN`.
- Suíte nova entra no `package.json`. Números desta onda: m232 (cálculo e sugestões), m233 (lançar e voltar).
- Migração local: `migrate diff` com a URL do Docker inline, SQL salvo à mão, `db:deploy` com a URL do Docker inline; remover do SQL qualquer `DROP INDEX` de `WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`.
- Subagente NÃO commita: deixa a mudança no working tree e lista os arquivos tocados.
- `npm run check`, `npx tsc --noEmit` e `npm run lint` limpos ao fim de cada tarefa.
- Textos fixos:
  - situação errada para lançar (422): "Só uma nota pendente pode ser lançada."
  - voltar com algo ativo (422, `NFE_GEROU_ATIVO`): "Para voltar esta nota, cancele antes a compra e arquive as contas que ela gerou."
  - parcelas que não fecham (422, campo `installments`): "As parcelas somam <R$ X> e a nota tem <R$ Y> a pagar."
  - item sem produto (422, campo `items`): "Ligue o item <n> (<descrição>) a um produto."
  - despesa sem folha (422, campo `cost_center_id`): "Escolha o centro de custo da despesa."
  - loja de outra empresa (422, campo `establishment_id`): "Esta loja não é da empresa da nota."
  - quantidade que não fecha na unidade (422, campo `items`): "O item <n> dá <q> na unidade-base, e o produto só aceita quantidade inteira. Escolha outra embalagem."
  - aviso do vínculo arquivado (sugestão): "O produto ligado antes foi arquivado."
  - aviso de código de barras repetido (sugestão): "Mais de uma embalagem tem este código de barras. Escolha o produto."
  - descrição da conta da despesa: "NF <número>" com uma parcela, "NF <número>, parcela <i> de <n>" com mais de uma.
  - histórico: ação `nota.lancar`, rótulo "Lançou uma nota recebida"; o resumo leva o número, o fornecedor, a chave formatada e os 12 primeiros do SHA-256, como as ações da B1.

## Decisões do plano (chamadas; a spec deixa ao construtor)

- **Data da compra:** o painel traz a data de emissão da nota, editável. Ela é a `purchased_at` da compra, a data do pagamento à vista e o vencimento da conta à vista da despesa. Assim uma nota de um mês já fechado pode entrar com a data de hoje.
- **Pagamento:** dois jeitos. "À vista" (uma origem só, conta ou gaveta, para a nota inteira) ou "Parcelas" (lista de vencimento e valor, que nasce das duplicatas; sem duplicata, nasce com uma parcela do total para daqui a 30 dias). Parcelas com uma linha viram compra `a_prazo`; com mais, `parcelada`. Não há entrada (sinal) na nota.
- **Diferença entre os itens e o total da nota:** quando a soma do valor de todos os itens (fórmula da §5.4) não bate com o `vNF` (imposto que o Tibé não lê, como o ICMS desonerado do insumo agropecuário), a diferença é rateada entre os itens que não são bonificação, pelo valor de cada um, com os centavos no último. Assim o total a pagar é sempre `vNF - bonificação` (§5.4) e o custo de cada item é o que se paga por ele.
- **Quantidade:** vem da nota (`qCom`) e não se edita; a pessoa escolhe a embalagem, e a quantidade na unidade-base é `qCom x base_qty` (sem embalagem, `qCom` já é a unidade-base). Arredondada em 3 casas, como a compra de hoje.
- **Criar o produto ali mesmo:** um painel curto dentro do lançamento (nome, categoria, unidade-base e, opcional, a embalagem com nome, quantidade e o código de barras da nota) que chama as rotas de hoje de produto e de embalagem. Quem não tem a chave `cadastrar_produto` recebe a recusa de hoje.
- **Idempotência:** a chave da operação da compra nasce no servidor (`nota-<id da nota>-<uuid>`); o que impede o lançamento duplo é a troca de situação de pendente para lançada dentro da transação (dois lançamentos ao mesmo tempo, um só passa).
- **Voltar a nota lançada:** só quando a compra está cancelada (ou não existe) e toda conta ligada está cancelada. Voltar apaga a ligação com a compra e as contas, limpa o destino escolhido nos itens e o "lançada por"; o vínculo do fornecedor fica. O histórico guarda o caminho.
- **O que a nota lançada mostra:** a loja, quem lançou e quando, a compra (total, chegou ou não, cancelada ou não) e cada conta (descrição, vencimento, valor, situação), com links para Compras e A pagar. Sem página nova de compra.
- **Lista:** "Lançada: Compra", "Lançada: Despesa" ou "Lançada: Compra e despesa" (bonificação conta como compra).

## Review Focus

1. **Nota mista com parcelas:** a divisão de cada duplicata entre compra e despesa precisa somar exatamente o total de cada lado e de cada parcela, com os centavos no último; parcela pequena não pode dar parte negativa. Teste na m232 com 3 duplicatas de valores quebrados e uma parcela de R$ 0,01.
2. **Dois lançamentos ao mesmo tempo:** só um cria compra e contas. Teste na m233 com `Promise.all` de dois lançamentos.
3. **Código de barras em mais de uma embalagem:** sem sugestão e com o aviso, nunca a primeira que aparecer. Teste na m232.
4. **Vínculo para produto ou embalagem arquivados:** o item vem sem ligação, com o aviso; o lançamento com o produto arquivado é recusado pela regra de hoje. Teste na m232.
5. **À vista da gaveta sem turno aberto, e conta bancária sem saldo:** as recusas de hoje chegam à tela no campo `paid_from`, e o reenvio com `confirmar_saldo_negativo` grava a compra e a despesa da mesma origem. Teste na m233.

---

### Task 1: Dados: ligação da nota com o que gerou, destino do item, vínculo do fornecedor

Agente: `servidor-dados`.

**Files:**
- Modify: `prisma/schema.prisma` (`EmporioReceivedInvoice`, `EmporioReceivedInvoiceItem`, e as relações inversas em `EmporioPurchase`, `Establishment`, `User`, `EmporioProduct`, `ProductPresentation`, `EmporioCostCenter`, `EmporioSupplier`, `FinancialEntry`, `Tenant`)
- Create: `prisma/migrations/20261215120000_nota_lancamento/migration.sql`
- Modify: `src/lib/prisma.ts` (`TENANT_SCOPED_MODELS`)

**Interfaces:**
- Produces:
  - enum `EmporioInvoiceItemDestination { mercadoria despesa bonificacao }`
  - `EmporioReceivedInvoice`: `establishment_id String?`, `purchase_id String? @unique`, `launched_at DateTime?`, `launched_by_id String?` (FK `User`, SetNull, relação `EmporioReceivedInvoiceLaunchedBy`), `entries EmporioReceivedInvoiceEntry[]`
  - `EmporioReceivedInvoiceItem`: `destination EmporioInvoiceItemDestination?`, `emporio_product_id String?`, `presentation_id String?`, `cost_center_id String?`
  - model `EmporioReceivedInvoiceEntry { id, tenant_id, invoice_id (Cascade), financial_entry_id String @unique, created_at }`
  - model `EmporioSupplierItemLink { id, tenant_id, supplier_id, supplier_code String, destination EmporioInvoiceItemDestination, emporio_product_id String?, presentation_id String?, cost_center_id String?, updated_by_user_id String?, created_at, updated_at; @@unique([tenant_id, supplier_id, supplier_code]) }`
  - As FKs novas para `Establishment`, `EmporioPurchase`, `EmporioProduct`, `ProductPresentation`, `EmporioCostCenter`, `EmporioSupplier` e `FinancialEntry` são `onDelete: NoAction`, pelo mesmo motivo da migração `20261214190000_notas_recebidas_fk_no_action` (a limpeza por tenant em cascata não pode tropeçar na ordem). `tenant_id` é `Cascade`.

- [ ] **Step 1:** Ler `prisma/migrations/20261214190000_notas_recebidas_fk_no_action/migration.sql` e o model `EmporioReceivedInvoice` para seguir o mesmo padrão.
- [ ] **Step 2:** Editar o schema com os campos e models acima; índices `@@index([tenant_id])` nas tabelas novas e `@@index([invoice_id])` na ligação.
- [ ] **Step 3:** Gerar o SQL com `migrate diff` (URL do Docker inline), salvar em `prisma/migrations/20261215120000_nota_lancamento/migration.sql`, tirar os `DROP INDEX` dos dois índices parciais, aplicar com `db:deploy` (URL do Docker inline) e rodar `npx prisma generate`.
- [ ] **Step 4:** Pôr `EmporioReceivedInvoiceEntry` e `EmporioSupplierItemLink` em `TENANT_SCOPED_MODELS`; rodar `npm run test:isolation` (passa) e conferir que `migrate diff` contra o Docker volta vazio.
- [ ] **Step 5:** Conferir com `grep` que nenhuma limpeza de teste ou do `seed:demo` apaga `FinancialEntry`, `EmporioPurchase`, `EmporioProduct` ou `ProductPresentation` de um tenant que pode ter nota lançada antes de apagar as notas; onde apagar, apagar antes as linhas das tabelas novas. Rodar `npm run test:m225` e `npm run test:m231` (passam).

### Task 2: Compra: separar planejar e gravar, sem mudar o comportamento

Agente: `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-compras.ts`

**Interfaces:**
- Produces (exportados):
  - `type PlanoDeCompra` (loja, fornecedor, itens planejados com `freight_share` e `unit_cost`, lançamentos `{ amount; due_date; paid }[]`, lugar do pagamento, `payment_kind`, `purchased_at`, `received`, `notes`, `operation_key`, `total_cent`, `pago_cent`, produtos por id)
  - `planejarCompra(db: TenantPrismaClient, ator: Ator, input: CompraInput, opcoes?: { partes_do_frete?: number[]; lancamentos?: { amount: number; due_date: Date; paid: boolean }[] }): Promise<ActionResult<PlanoDeCompra>>`: as validações e contas de hoje. Com `partes_do_frete` (em reais, uma por item, na ordem de `input.items`), o frete de cada item é esse e `freight` passa a ser a soma deles, sem `ratearFrete`. Com `lancamentos`, eles substituem os montados a partir de `input.payment` (a validação de `payment.kind` e das parcelas não roda; a de `paid_from` roda quando algum lançamento é pago). Sem permissão: quem chama confere.
  - `gravarCompraNaTx(tx: Prisma.TransactionClient, ator: Ator, plano: PlanoDeCompra): Promise<string>` (o id da compra): guarda do período da parte paga, turno, saldo da gaveta ou da conta, a compra, os itens, os lançamentos com o pagamento e o movimento de caixa, o estoque se chegou e o histórico `compra.criar`. Recusas saem como `AbortarCompra` (exportar a classe).
  - `criarCompraAction` continua com a mesma assinatura e o mesmo comportamento: `exigir(chave:lancar_compra)`, repetição pela `operation_key`, `planejarCompra`, `runSerializableTenantTransaction` com `gravarCompraNaTx`, a recuperação do erro único.

- [ ] **Step 1:** Rodar antes as suítes de compra para ter a linha de base: `test:m79`, `test:m112`, `test:m139`, `test:m141`, `test:m174`, `test:m217` (anotar as que já falham).
- [ ] **Step 2:** Mover o corpo de `criarCompraAction` para `planejarCompra` e `gravarCompraNaTx`, com as duas opções novas.
- [ ] **Step 3:** Rodar as mesmas suítes: o resultado precisa ser igual ao da linha de base. Rodar também `test:m80`, `test:m85`, `test:m89`, `test:m95`.

### Task 3: Cálculo do lançamento e sugestões de cada item

Agente: `servidor-acao`.

**Files:**
- Create: `src/lib/emporio/nfe/destino.ts`
- Create: `src/lib/emporio/nfe/lancamento.ts`
- Modify: `src/lib/actions/emporio-notas.ts` (`NotaView`, `lerNotaAction`)
- Create: `scripts/m232-emporio-nota-calculo-e-sugestoes.test.ts`; Modify: `package.json`

**Interfaces:**
- Produces:
  - `destinoPeloCfop(cfop: string): "mercadoria" | "despesa" | "bonificacao" | null`. Primeiro número 1 ou 2; os três últimos: `101`, `102`, `403`, `401`, `118`, `120`, `122` mercadoria; `653`, `407`, `556`, `252`, `253`, `303` despesa; `910` bonificação; o resto `null`. A tabela fica num objeto exportado (`CFOP_PARA_DESTINO`), fácil de estender.
  - `valorDoItemCent(i: { amount; freight; insurance; other; ipi; icms_st; discount }): number` = `vProd + vFrete + vSeg + vOutro + vIPI + vICMSST - vDesc`, em centavos.
  - `calcularLancamento(nota: { total_invoice: number; items: ItemDaNota[] }, destinos: Map<number, Destino>): { itens: { item_number; destino; valor_cent; frete_cent }[]; compra_cent: number; despesa_cent: number; bonificacao_cent: number; a_pagar_cent: number; ajuste_cent: number }`. `ajuste_cent = vNF - soma do valor de todos os itens`, rateado entre os itens não bonificados pelo valor (centavos no último). `compra_cent` = soma dos itens mercadoria; `a_pagar_cent = compra_cent + despesa_cent = vNF - bonificacao_cent`.
  - `dividirParcelas(parcelasCent: number[], compraCent: number): { compra: number[]; despesa: number[] } | null`: a parte da compra de cada parcela é proporcional, com o resto na última; `null` se alguma parte der negativa ou passar da parcela.
  - `NotaView.items[]` ganha `suggestion: { destination; emporio_product_id; presentation_id; cost_center_id; source: "vinculo" | "ean" | "cfop" | null; warning: string | null } | null` (só na nota pendente) e `chosen: { destination; product: {id,name} | null; presentation: {id,name} | null; cost_center: {id,name} | null } | null` (na lançada).
  - Ordem da sugestão (§5.4): o vínculo (fornecedor + `supplier_code`), ignorado com o aviso do arquivado quando o produto ou a embalagem estão arquivados; depois a embalagem pelo `ean` (não "SEM GTIN"), só se for exatamente uma embalagem ativa de produto ativo, senão o aviso do código repetido; o destino, quando não vem do vínculo, vem de `destinoPeloCfop`. Insumo e embalagem só para compra valem normalmente.

- [ ] **Step 1:** Escrever a m232 com: os CFOP da tabela (1.102 e 2.102 mercadoria, 1.653 despesa, 2.910 bonificação, 5.102 `null`); `valorDoItemCent` com frete, seguro, outras, IPI, ST e desconto; `calcularLancamento` numa nota mista com bonificação e com `ajuste_cent` de -R$ 0,07 (os centavos no último não bonificado, total a pagar igual a `vNF - bonificação`); `dividirParcelas` com R$ 333,33 + R$ 333,33 + R$ 333,34 e compra de R$ 600,00 (cada lado fecha, a soma de cada parcela fecha) e o caso de uma parcela de R$ 0,01 que daria parte negativa (`null`); as sugestões, montando no banco local um fornecedor, uma nota pendente pela `importarNotaAction` com `_nfe-de-teste.ts`, um vínculo para produto ativo (fonte `vinculo`), um vínculo para embalagem arquivada (sem ligação, aviso do arquivado), um `ean` em uma embalagem (fonte `ean`), um `ean` em duas embalagens (sem ligação, aviso do repetido), e item sem nada (fonte `cfop`).
- [ ] **Step 2:** Rodar `npm run test:m232` e ver falhar.
- [ ] **Step 3:** Implementar `destino.ts`, `lancamento.ts` e as sugestões em `lerNotaAction`.
- [ ] **Step 4:** Rodar `test:m232`, `test:m225`, `test:m227`, `test:m231` (passam).

### Task 4: Lançar e voltar a nota lançada (action, rota, docs)

Agente: `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-notas.ts` (`lancarNotaAction`, `voltarNotaParaPendenteAction`, `NotaResumoView`, `NotaView`)
- Create: `src/app/api/v1/emporio/received-invoices/[id]/launch/route.ts`
- Modify: `src/lib/emporio/historico.ts` (`nota.lancar`)
- Modify: `src/app/(public)/docs/api/endpoints.ts`
- Create: `scripts/m233-emporio-nota-lancar.test.ts`; Modify: `package.json`

**Interfaces:**
- Consumes: `planejarCompra`, `gravarCompraNaTx`, `AbortarCompra` (Task 2); `calcularLancamento`, `dividirParcelas` (Task 3); `validarContaAvulsa`, `gravarContaAvulsaNaTx`, `RecusaDespesa`, `avisarAprovadores` (`emporio-despesas.ts`).
- Produces:
  - `type LancarNotaInput = { establishment_id: string; purchased_at: Date; received: boolean; items: { item_number: number; destination: "mercadoria" | "despesa" | "bonificacao"; emporio_product_id?: string | null; presentation_id?: string | null }[]; cost_center_id?: string | null; payment?: { kind: "a_vista"; paid_from: { establishment_id?: string | null; bank_account_id?: string | null; cash_register_id?: string | null } } | { kind: "parcelas"; installments: { due_date: Date; amount: number }[] }; confirmar_saldo_negativo?: boolean }`. Todo item da nota aparece uma vez; `payment` é obrigatório quando há algo a pagar e proibido quando não há.
  - `lancarNotaAction(db, ator, id, input: LancarNotaInput): Promise<ActionResult<NotaView>>`.
  - `POST /api/v1/emporio/received-invoices/:id/launch` com o corpo acima (datas `YYYY-MM-DD`), Zod com as mensagens em português, `guardEmporio("write")`, `respostaDaAction`.
  - `NotaResumoView` ganha `launched_as: "compra" | "despesa" | "compra_e_despesa" | null`. `NotaView` ganha `launch: { establishment: {id,name}; launched_at; launched_by: {id,name}; purchase: { id; total; received_at; canceled_at } | null; entries: { id; description; amount; due_date; status }[]; can_reopen: boolean } | null`.
  - `voltarNotaParaPendenteAction` aceita também a lançada, com a regra da seção "Decisões" e a recusa `NFE_GEROU_ATIVO`; a rota `reopen` não muda.
- Ordem do lançamento: permissão `notas`; nota pendente; loja ativa da empresa da nota e visível; itens; `calcularLancamento`; as parcelas fecham `a_pagar_cent`; `dividirParcelas`; `planejarCompra` (itens mercadoria e bonificação, bonificação com `item_total` 0 e frete 0, `partes_do_frete` do XML, `lancamentos` da compra) quando há item de mercadoria ou bonificação; `validarContaAvulsa` de cada conta de despesa (fornecedor da nota, folha, descrição da seção de textos; à vista: `status: "paid"`, `paid_at` = data da compra, `from` = a mesma origem); depois `runSerializableTenantTransaction`: trocar a situação de pendente para lançada (`updateMany` com `status: "pendente"`; zero linhas aborta com a recusa da situação), `gravarCompraNaTx`, `gravarContaAvulsaNaTx` de cada conta, as linhas de `EmporioReceivedInvoiceEntry` (as contas da compra e as da despesa), o destino e a ligação gravados em cada item, o upsert do vínculo de cada item, `registrarNoHistorico` com `nota.lancar`. Depois do commit, `avisarAprovadores` para cada pagamento em aprovação.

- [ ] **Step 1:** Escrever a m233 com: nota só de mercadoria a prazo pelas duplicatas (compra com os itens, frete por item igual ao do XML, custo unitário, contas da compra com os vencimentos, estoque entra se chegou, nota Lançada com `launched_as` "compra"); nota só de despesa à vista de uma conta bancária (uma conta paga, com a folha, a descrição "NF <n>", sem compra); nota mista com 3 duplicatas (a soma da compra e da despesa por parcela fecha cada duplicata); bonificação (estoque com custo zero, fora do total); a segunda nota do mesmo fornecedor vem com o vínculo; recusas da seção de textos (parcelas que não fecham, item sem produto, despesa sem folha, loja de outra empresa, nota já lançada); dois lançamentos em `Promise.all` (uma compra só); conta sem saldo devolve `SALDO_NEGATIVO_CONFIRMAR` e o reenvio grava; Gestor da loja e Vendedor recebem 403; isolamento (outro tenant não lança nem lê); voltar a nota lançada com a compra viva (`NFE_GEROU_ATIVO`), e depois de cancelar a compra e arquivar as contas (volta pendente, sem ligação, vínculo mantido, lança de novo).
- [ ] **Step 2:** Rodar `npm run test:m233` e ver falhar.
- [ ] **Step 3:** Implementar a action, a rota, o histórico e a linha do `/docs/api`.
- [ ] **Step 4:** Rodar `test:m233`, `test:m232`, `test:m225` a `test:m227`, `test:m231`, `test:isolation`, `test:docs-api` (passam), e as suítes de compra da Task 2.

### Task 5: Tela: o painel de lançar, a nota lançada e a lista

Agente: `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/compras/notas/[id]/page.tsx`
- Create: `src/app/(dashboard)/emporio/compras/notas/_components/lancar-nota-form.tsx`
- Create: `src/app/(dashboard)/emporio/compras/notas/_components/produto-rapido-form.tsx`
- Modify: `src/app/(dashboard)/emporio/compras/notas/page.tsx`, `src/app/(dashboard)/emporio/compras/notas/_components/notas-textos.ts`, `src/app/(dashboard)/emporio/compras/notas/_components/nota-acoes.tsx`

**Interfaces:**
- Consumes: `NotaView.items[].suggestion`, `NotaView.launch`, `NotaResumoView.launched_as` (Tasks 3 e 4); `POST /received-invoices/:id/launch`; `lerSaldosParaCompraAction` para as origens do dinheiro; as rotas de hoje de produto e de embalagem; a lista de folhas de despesa que a conta avulsa de A pagar já usa.

- [ ] **Step 1:** Na nota pendente, trocar o aviso `AVISO_DA_PROXIMA_ETAPA` pelo botão "Lançar" que abre o painel: loja (escondida com uma loja só), data da compra, "A mercadoria já chegou?", uma linha por item (descrição, código, quantidade e unidade da nota, destino, produto e embalagem com a quantidade na unidade-base calculada, ou nada na despesa; o aviso da sugestão quando houver; "Criar produto" abre o `produto-rapido-form`), a folha quando houver despesa, os totais (compra, despesa, bonificação, a pagar, e a diferença rateada quando houver), o pagamento ("À vista" com a origem, ou "Parcelas" que nascem das duplicatas, com a diferença para o total enquanto não fechar). Seguir o padrão de `compra-form.tsx` para a origem do dinheiro, o turno da gaveta e a confirmação do saldo negativo. `ORDEM` com `establishment_id`, `purchased_at`, `items`, `cost_center_id`, `payment`, `installments`, `paid_from`, `cash_register_id`; cada `<Field>` com `error=`.
- [ ] **Step 2:** Na nota lançada, a seção do que ela gerou (Decisões do plano) e o botão "Voltar para pendente" só com `launch.can_reopen`, e cada item com o destino e a ligação escolhidos.
- [ ] **Step 3:** Na lista, "Lançada: Compra", "Lançada: Despesa", "Lançada: Compra e despesa".
- [ ] **Step 4:** `npm run check`, `tsc`, `lint` limpos; abrir a tela no `next dev` (Chrome de testes) numa nota do cenário da B1 e lançar uma vez à mão, fechando a aba no fim.

### Task 6: Prova viva: roteiro de navegador

Agente: `prova-viva`.

**Files:**
- Create: `scripts/navegador/emporio-notas-b2.py`
- Create: `scripts/_cenario-emporio-notas-b2.ts`

- [ ] **Step 1:** Cenário (travado por `exigirBancoLocal()`): uma empresa com duas lojas, um fornecedor com uma nota mista pendente (mercadoria com embalagem "Caixa com 600", um item de combustível 1.653, um bonificado 1.910, 2 duplicatas) e uma segunda nota do mesmo fornecedor, mais uma conta bancária com saldo e uma folha de despesa.
- [ ] **Step 2:** Roteiro: lançar a primeira nota (sugestões pelo CFOP, ligar o produto, escolher a folha, conferir os totais e as parcelas, lançar), ver a nota Lançada com a compra e as contas, ver "Lançada: Compra e despesa" na lista, abrir a segunda nota e conferir o item já ligado, recusa das parcelas que não fecham no campo, voltar a nota recusado com a compra viva.
- [ ] **Step 3:** Provar nos dois sentidos: desfazer de propósito a gravação do vínculo (ou o rateio das parcelas), ver o roteiro reprovar, restaurar, ver passar.
