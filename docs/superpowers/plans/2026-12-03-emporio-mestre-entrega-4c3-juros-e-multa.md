# Empório, Documento Mestre, Entrega 4c-3: juros e multa automáticos (desligados). Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** dar à Agromax o mecanismo de juros e multa automáticos (Q405, RF-FIN-016, A11): parâmetros por empresa, com exceção por cliente, fornecedor e título, tudo desligado. Ligado, a baixa de um título vencido calcula multa e juros, guarda o calculado e o aplicado, e só a gestão cobra menos, com motivo.

**Architecture:** uma tabela nova de regras (`EmporioChargeRule`) guarda os parâmetros: um registro por alvo (empresa e lado, cliente, fornecedor ou título). Sem registro, nada muda. Uma função pura calcula o encargo sobre o PRINCIPAL que cada baixa quita, do vencimento à data da baixa. Assim, pagamento parcial nunca paga de novo encargo já liquidado. Os três caminhos que gravam baixa com encargos (receber fiado, receber por linhas e liquidação em lote, pagar contas) passam por um único conferente, que aplica o calculado quando o pedido não traz juros e multa e exige motivo e papel da gestão quando o aplicado é menor.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.3 ("Juros e multa automáticos"), §6.9, §11.3 (A11), Q405 e Q425 a Q428. Base: Entrega 4c-2 em produção (merge `102daaa6`). Depois desta: Entrega 6 e Entrega 7.

## Decisões de construção (do agente, 03/12/2026)

- **C92. Modelo `EmporioChargeRule`.** Campos: `side EmporioChargeSide` (`receber`, `pagar`), `company_id String?`, `customer_id String?`, `supplier_id String?`, `entry_id String?`, `active Boolean @default(false)`, `fine_pct Decimal(5,2) @default(0)`, `interest_month_pct Decimal(6,3) @default(0)`, `grace_days Int @default(0)`, `updated_by_user_id String?`, `created_at`, `updated_at`. CHECK `EmporioChargeRule_um_alvo`: exatamente um entre os quatro alvos. CHECK `EmporioChargeRule_lado`: `customer_id` só com `receber`, `supplier_id` só com `pagar`. CHECK `EmporioChargeRule_faixas`: `fine_pct` de 0 a 100, `interest_month_pct` de 0 a 100, `grace_days` de 0 a 365. Únicos `(tenant_id, company_id, side)`, `(tenant_id, customer_id)`, `(tenant_id, supplier_id)` e `(tenant_id, entry_id)`. Relações com empresa, cliente, fornecedor e título com `Cascade` (a regra não tem vida sem o alvo); com usuário, `SetNull`. Entra em `TENANT_SCOPED_MODELS`.
- **C93. Campos novos em `FinancialPayment`:** `interest_calculated_amount Decimal(14,2)?`, `fine_calculated_amount Decimal(14,2)?`, `charges_rule_source String?` (`titulo`, `cliente`, `fornecedor`, `empresa`), `charges_days_late Int?`, `charges_waiver_reason String?`. Ficam nulos quando nenhuma regra ativa vale, ou seja, em toda baixa de hoje. Os campos aplicados continuam os de sempre (`interest_amount`, `fine_amount`).
- **C94. Resolução da regra (Q405, Q425).** A regra mais específica vence: título, depois cliente (ao receber) ou fornecedor (ao pagar), depois a empresa no lado do título. A empresa do título é `establishment.company_id` e, sem loja, `emporio_company_id`. A regra encontrada com `active = false` é "isento": nenhum encargo, mesmo com a empresa ligada. Uma regra ativa vale com os três valores dela; não há herança campo a campo. Sem nenhum registro, não há regra.
- **C95. Títulos elegíveis (Q428).** Ao receber, os títulos que `entradasAbertas` lista (fiado de venda, parcela de acordo, conta a receber avulsa). Ao pagar, as contas com origem `avulsa`, `compra` ou `frete` em `viewDaConta`, sem `emporio_direct` e sem `emporio_counterparty_company_id`. É o mesmo critério da C80. Fora disso, a resolução devolve "sem regra". Também ficam de fora as baixas do encontro de contas (C79): elas nunca carregam encargo.
- **C96. Cálculo (Q426).** Função pura. Os dias de atraso são os dias corridos entre o vencimento (`due_date`) e a data da baixa, as duas como data local (`YYYY-MM-DD`). Sem vencimento, ou com atraso de até `grace_days` dias, não há encargo. Depois da carência: multa = `principal × fine_pct / 100`; juros = `principal × interest_month_pct / 100 / 30 × dias de atraso`, contados desde o vencimento. Juros simples, mês comercial de 30 dias. Cada componente é arredondado para o centavo mais próximo (meio centavo sobe).
- **C97. Encargo sobre o principal da baixa.** O encargo de uma baixa incide só sobre o principal que ela quita. Pagar 400 de 1.000 com atraso cobra sobre 400; pagar os 600 restantes depois cobra sobre 600, na data dessa baixa. É o "saldo evolutivo" da spec e garante "nunca cobra de novo encargo já liquidado". O estorno reabre o principal, e a baixa seguinte calcula de novo, na data dela.
- **C98. O conferente.** `conferirEncargosDaBaixa` recebe o título, a data, o dinheiro disponível para ele, o ajuste pedido e se o ator é da gestão.
  - Sem regra ativa, devolve o ajuste como veio e os campos da C93 nulos: a baixa fica idêntica à de hoje.
  - Com regra ativa e atraso depois da carência, se o pedido NÃO traz `interest` (ausente ou nulo), os juros são os calculados; o mesmo vale para `fine` e a multa.
  - Quando o principal sai do dinheiro (`resolverBaixa`), os encargos calculados entram na conta: o dinheiro cobre primeiro os encargos. O principal é o maior valor em centavos tal que `principal + juros(principal) + multa(principal) + outros - desconto ≤ dinheiro` e `principal ≤ aberto` (função pura `resolverBaixaComRegra`).
  - Se o pedido traz juros ou multa MENOR que o calculado sobre o principal resultante, exige `charges_waiver_reason` (até 300 caracteres; falta: `CHARGES_WAIVER_REASON_REQUIRED`, 422, field `charges_waiver_reason`) e papel da gestão (falta: `CHARGES_WAIVER_NOT_ALLOWED`, 403, field `interest` ou `fine`, frase "Só a gestão (gestor da loja, financeiro, gerente geral ou dono) pode cobrar menos juros ou multa que o calculado."). Gestão é a mesma do desconto: `pode(papel, "gestor_da_loja", loja) || pode(papel, "dinheiro")` (Q427).
  - Maior que o calculado é aceito, como o encargo manual de hoje.
- **C99. Onde o conferente entra.** `gravarBaixaDeRecebimentoNaTx` e o caminho de `receberFiadoAction` (o `receberPorLinhas` e o `liquidarEmLoteAction` passam por eles), e `executarPagamentoDeContas` (que `pagarDespesasAction`, o lote e a execução do pedido aprovado usam). A regra é lida DENTRO da transação. Na distribuição sem `entry_id` (o dinheiro vai do título mais antigo ao mais novo), cada título usa `resolverBaixaComRegra` com o dinheiro que sobrou para ele. O pedido de pagamento aprovado calcula na data da execução.
- **C100. Permissões.** Nova `AcaoEmporio` `encargos`: dono e financeiro, com a frase "Só o financeiro e o dono podem mudar juros e multa.". Vale para gravar e remover regras. Ler a prévia do cálculo é de quem pode dar baixa no título.
- **C101. Rotas.**
  - `GET /api/v1/emporio/finance/charge-rules` (`company_id?`): as regras das empresas e as exceções.
  - `PUT /api/v1/emporio/finance/charge-rules`: grava. Corpo: um alvo (`{ company_id, side }`, `{ customer_id }`, `{ supplier_id }` ou `{ entry_id }`), mais `active`, `fine_pct`, `interest_month_pct` e `grace_days`.
  - `DELETE /api/v1/emporio/finance/charge-rules` (mesmo alvo na query): remove a exceção. A regra da empresa não se remove, só se desliga (`CHARGE_RULE_COMPANY_KEEP`, 422).
  - `GET /api/v1/emporio/finance/charges` (`entry_ids` separados por vírgula, até 100, e `date`): a prévia. Para cada título: `entry_id`, `ativo`, `origem`, `fine_pct`, `interest_month_pct`, `grace_days`, `dias_atraso`, `multa_sobre_aberto` e `juros_sobre_aberto`.
  - Zod na rota, recusas com `field` em português, `endpoints.ts` atualizado.
- **C102. Histórico.** Entram em `ACOES_DO_HISTORICO`, dentro da transação:
  - `encargos.regra` (gravar), com o alvo, o lado e os valores antes e depois;
  - `encargos.regra_removida`;
  - `encargos.dispensa`, gravado na mesma transação da baixa quando o aplicado é menor que o calculado, com o título, o calculado, o aplicado e o motivo.
- **C103. Telas.**
  - **Configurações:** seção "Juros e multa", para dono e financeiro. Por empresa, dois blocos ("Ao receber" e "Ao pagar"), cada um com: Ligado, Multa (%), Juros (% ao mês) e Carência (dias). Desligado, mostra "Desligado. A definir com a Agromax." (§6.9).
  - **Exceções:** na ficha do cliente e na do fornecedor, "Juros e multa" com três escolhas: "Segue a empresa", "Isento" e "Regra própria" (esta com os três campos). No detalhe do lançamento (`financeiro/lancamentos/[id]`), as mesmas três escolhas, para um título elegível.
  - **Baixa** (`receber-titulos-form`, `receber-fiado-form`, `pagar-contas-form`): com a prévia ativa e atraso depois da carência, os campos Juros e Multa já vêm com o calculado sobre o principal. Abaixo deles: "Calculado: R$ X (N dias de atraso, regra da empresa)". Se a pessoa baixa um valor, aparece "Motivo para cobrar menos". Fora da gestão, os dois campos ficam travados no calculado. Sem regra, a tela fica como hoje.
  - A tela recalcula o parcial com a mesma função pura da C96, importada do módulo puro.

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado;
  - saldo nunca gravado (o aberto é sempre `amount - Σ payments`);
  - migração no Docker e, com autorização, no Neon, antes do push;
  - nada de travessão;
  - nada de heredoc com escape;
  - regra de negócio em `src/lib/actions`.
- Conferência 19 do `check`: toda action de escrita do Empório chama `registrarNoHistorico`.
- **Desligado não muda nada** (roteiro, "Pronto quando"): sem regra, toda baixa grava exatamente o que grava hoje, e todas as suítes existentes passam sem mudar uma linha de asserção.
- "Nenhuma taxa é presumida" (Q405): nenhum valor de juros, multa ou carência nasce gravado. A migração não cria regra.
- Recusas com `field` em português. Telas no kit. Dinheiro no formato brasileiro. Percentual com vírgula na tela ("2,00%").
- Gravação em `runSerializableTenantTransaction` onde a baixa já grava. A regra é lida na mesma transação.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Desligado é idêntico ao de hoje:** título vencido há 40 dias, sem regra nenhuma (ou com a regra da empresa `active = false`), recebido e pago pelos três caminhos, grava os mesmos campos de antes e os da C93 nulos (Task 3 e Task 4).
2. **Parcial seguido de parcial:** título de 1.000 vencido, multa 2% e juros 1% ao mês. Uma baixa de principal 400 com 10 dias de atraso (dinheiro 409,33) e outra de principal 600 com 40 dias (dinheiro 620,00). A multa total é 20,00 (8,00 + 12,00); os juros são 1,33 e 8,00. Nada se cobra duas vezes (Task 3).
3. **Dinheiro que não fecha no centavo:** o principal resolvido a partir do dinheiro nunca faz o dinheiro movido passar do informado, nem deixa um centavo à toa quando cabe mais principal. Inclui o caso em que o dinheiro não cobre nem os encargos (principal 0: a recusa de hoje) (Task 2).
4. **Pedido sem juros nem multa, de quem não é gestão** (o caixa, o agente do WhatsApp, o pedido aprovado depois): os calculados entram sozinhos. O mesmo ator mandando `interest: 0` recebe `CHARGES_WAIVER_NOT_ALLOWED`, sem nada gravado (Task 3 e Task 4).
5. **Estorno e nova baixa:** estornar a baixa com encargo automático inverte os encargos (caminho de hoje). Receber de novo, dias depois, calcula sobre a data nova (Task 3).

---

### Task 1: Schema

**Files:**
- `prisma/schema.prisma`;
- a migração `prisma/migrations/20261203150000_emporio_juros_e_multa/migration.sql`;
- `src/lib/prisma.ts` (`TENANT_SCOPED_MODELS`).

- [ ] Schema da C92 e da C93: `EmporioChargeSide`, `EmporioChargeRule`, os campos novos de `FinancialPayment` e as relações inversas em `EmporioCompany`, `EmporioCustomer`, `EmporioSupplier`, `FinancialEntry`, `User` e `Tenant`.
- [ ] SQL pelo fluxo do `CLAUDE.md`, com os três CHECK à mão e sem os dois `DROP INDEX` de sempre. `db:deploy` no Docker.
- [ ] Depois: `generate`, `tsc`, `test:isolation`, `test:drift` e `check`. Commit.

### Task 2: Cálculo, resolução, regras e prévia (C94 a C98 puros, C100 a C102 das regras)

**Files:**
- `src/lib/emporio/encargos.ts` (novo, puro);
- `src/lib/actions/emporio-encargos.ts` (novo);
- `src/lib/emporio/papel.ts` (C100);
- `src/lib/emporio/historico.ts` (`encargos.regra`, `encargos.regra_removida`, `encargos.dispensa`);
- as rotas `finance/charge-rules` (GET, PUT e DELETE) e `finance/charges` (GET);
- `src/app/(public)/docs/api/endpoints.ts`.

**Test:** `scripts/m170-emporio-juros-e-multa-calculo.test.ts` (`test:m170`).

**Interfaces (produz):**
- `type RegraDeEncargo = { finePct: number; interestMonthPct: number; graceDays: number }`
- `diasDeAtraso(vencimento: string | null, dataBaixa: string): number` (dias corridos; 0 sem vencimento ou antes dele)
- `calcularEncargos(principalCent: number, regra: RegraDeEncargo | null, dias: number): { multaCent: number; jurosCent: number }` (zero com regra nula ou com `dias <= graceDays`)
- `resolverBaixaComRegra(abertoCent: number, disponivelCent: number, ajuste: AjusteDaBaixa | null, informados: { juros: boolean; multa: boolean }, regra: RegraDeEncargo | null, dias: number): ActionResult<{ principalCent: number; dinheiroCent: number; ajuste: AjusteDaBaixa | null; calculado: { multaCent: number; jurosCent: number } | null }>`. Sem regra, o resultado é igual ao de `resolverBaixa`. Os encargos não informados viram os calculados sobre o principal achado.
- `encargosInformados(raw: Record<string, unknown> | null | undefined): { juros: boolean; multa: boolean }` (em `src/lib/emporio/baixas.ts`; ausente ou nulo é "não informado")
- `regraDoTitulo(tx: TenantTx, entryId: string): Promise<{ regra: RegraDeEncargo; origem: "titulo" | "cliente" | "fornecedor" | "empresa" } | null>` (C94 e C95; nulo também para regra `active = false` e para título não elegível)
- `conferirEncargosDaBaixa(tx: TenantTx, args: { entryId: string; dataBaixa: string; abertoCent: number; disponivelCent: number; ajuste: AjusteDaBaixa | null; informados: { juros: boolean; multa: boolean }; motivoDispensa: string | null; gestao: boolean }): Promise<ActionResult<{ principalCent: number; dinheiroCent: number; ajuste: AjusteDaBaixa | null; camposCalculados: Record<string, unknown>; dispensa: { calculado: { multaCent: number; jurosCent: number }; aplicado: { multaCent: number; jurosCent: number } } | null }>>` (C98; `camposCalculados` traz os campos da C93 para o `create`; vazio sem regra)
- `listarRegrasDeEncargoAction`, `gravarRegraDeEncargoAction`, `removerRegraDeEncargoAction`, `lerPreviaDeEncargosAction(db, ator, { entry_ids: string[]; date: string })`

- [ ] **Teste primeiro.** A `m170` cobre:
  - `diasDeAtraso("2026-11-01", "2026-11-11") === 10`; o mesmo dia dá 0; vencimento nulo dá 0.
  - `calcularEncargos(100000, { finePct: 2, interestMonthPct: 1, graceDays: 0 }, 30)` dá multa 2000 e juros 1000.
  - `calcularEncargos(40000, mesma, 10)` dá multa 800 e juros 133.
  - Carência de 5: com 5 dias dá 0 e 0; com 6 dias, juros sobre 6 dias (Q426).
  - `resolverBaixaComRegra(100000, 51000, null, { juros: false, multa: false }, { finePct: 2, interestMonthPct: 1, graceDays: 0 }, 30)` dá principal 49515, multa 990, juros 495 e dinheiro 51000. Com 49516, o dinheiro seria 51001: não cabe.
  - O mesmo com dinheiro 1000 e encargo manual `other_charges` de 1500 dá principal 0, a recusa de hoje.
  - Com regra nula, o resultado é igual a `resolverBaixa` com os mesmos argumentos, numa tabela de 6 casos.
  - `regraDoTitulo`: título sem regra dá nulo; a regra da empresa vale; a do cliente vence a da empresa; a do título vence a do cliente; a do cliente `active = false` dá nulo com a empresa ligada; cheque, boleto e entre empresas dão nulo; a regra do lado `pagar` da empresa não vale num título a receber.
  - Rotas:
    - `PUT` de quem não é dono nem financeiro dá 403;
    - `PUT` com `fine_pct: 101` dá 422 no field `fine_pct`;
    - `customer_id` com `side: "pagar"` é recusado;
    - `DELETE` da regra da empresa dá `CHARGE_RULE_COMPANY_KEEP`;
    - o Histórico recebe `encargos.regra` com o antes e o depois;
    - a prévia devolve `dias_atraso` e `multa_sobre_aberto` certos e recusa mais de 100 ids.
- [ ] Rode, veja falhar, implemente, veja passar. Inclua `test:m170` no `package.json`. Rode `tsc`, `lint` (arquivos tocados), `check` e `test:docs-api`. Commit.

### Task 3: Receber com encargos automáticos (C97 a C99 ao receber)

**Files:**
- `src/lib/actions/emporio-caixa.ts` (`receberFiadoAction`, `gravarBaixaDeRecebimentoNaTx` e a distribuição sem `entry_id`);
- as rotas `receivables/receive` e `settlements`, só para aceitar `charges_waiver_reason` por título no Zod;
- `src/lib/emporio/baixas.ts` (`encargosInformados`, se a Task 2 não o pôs).

**Test:** `scripts/m171-emporio-juros-e-multa-receber.test.ts` (`test:m171`).

- [ ] **Teste primeiro.** A `m171` cobre:
  - **Desligado:** fiado vencido há 40 dias, sem regra, recebido pelo `receberFiadoAction`, pelo `receberPorLinhas` e pelo `liquidarEmLoteAction`, grava os campos da C93 nulos e `interest_amount` e `fine_amount` como hoje. De novo com a regra da empresa `active = false`.
  - **Ligado:** empresa com multa 2%, juros 1% e carência 0.
    - Um caixa recebe 409,33 em dinheiro de um fiado de 1.000 com 10 dias de atraso, sem mandar juros nem multa. A baixa grava principal 400,00, multa 8,00, juros 1,33 e os campos da C93 (origem `empresa`, 10 dias). O dinheiro movido é 409,33.
    - Depois, o restante com 40 dias (dinheiro 620,00): principal 600,00, multa 12,00, juros 8,00. A multa total das duas baixas é 2% do principal total.
  - **Dispensa:** o caixa manda `interest: 0` e recebe 403 `CHARGES_WAIVER_NOT_ALLOWED`, sem nada gravado. O financeiro manda `interest: 0` sem motivo e recebe 422 `CHARGES_WAIVER_REASON_REQUIRED`. Com motivo, passa e grava `charges_waiver_reason` e o Histórico `encargos.dispensa`.
  - **Distribuição sem `entry_id`:** dois fiados vencidos e um a vencer. O dinheiro cobre os encargos de cada título antes do principal, e o título a vencer não leva encargo.
  - **Carência:** dentro dela, nenhum encargo e campos da C93 nulos. Com origem e dias zerados, nada de "calculado 0".
  - **Estorno:** estornar a baixa com encargo automático e receber de novo, numa data posterior, calcula sobre a data nova.
  - **Encontro de contas** com título vencido e regra ligada: as baixas do encontro seguem sem encargo (C79).
- [ ] Rode, veja falhar, implemente, veja passar. Rode também `m130` a `m169` do Empório que tocam receber (no mínimo `test:m133`, `m150` a `m169`) para provar "desligado não muda nada". Rode `tsc` e `check`. Commit.

### Task 4: Pagar com encargos automáticos (C97 a C99 ao pagar)

**Files:**
- `src/lib/actions/emporio-despesas.ts` (`executarPagamentoDeContas` e a leitura de `valores`);
- a rota `payables/pay`, para aceitar `charges_waiver_reason` por conta;
- a execução do pedido aprovado, que já chama `executarPagamentoDeContas`.

**Test:** `scripts/m172-emporio-juros-e-multa-pagar.test.ts` (`test:m172`).

- [ ] **Teste primeiro.** A `m172` cobre:
  - **Desligado:** conta avulsa vencida, sem regra, paga igual a hoje, com os campos da C93 nulos.
  - **Ligado, pela empresa** (lado `pagar`, multa 2%, juros 1%), conta de compra com 15 dias de atraso, paga pelo financeiro sem mandar encargos: grava os calculados.
  - A regra do fornecedor vence a da empresa.
  - A regra do lado `receber` da empresa não vale ao pagar.
  - **Pedido de aprovação:** um gestor de loja pede pagamento acima do teto sem encargos; o dono aprova 5 dias depois. Os encargos são calculados na data da execução.
  - **Dispensa:** o financeiro manda `fine: 0` com motivo e passa, com o Histórico `encargos.dispensa`.
  - **Fora da regra:** conta entre empresas e conta de cartão (`emporio_direct`) seguem sem encargo, mesmo com a empresa ligada.
- [ ] Rode, veja falhar, implemente, veja passar. Rode as suítes do pagar já existentes (no mínimo as que `grep -l executarPagamentoDeContas scripts/m*.test.ts` acha) e `check`. Commit.

### Task 5: Telas, manual e roteiro (C103)

**Files:**
- `src/app/(dashboard)/emporio/configuracoes/page.tsx` e o novo `configuracoes/_components/juros-e-multa-secao.tsx`;
- `src/app/(dashboard)/emporio/_components/excecao-de-encargo-form.tsx` (novo, usado nas fichas do cliente e do fornecedor e no detalhe do lançamento);
- `clientes/[id]/page.tsx`, `fornecedores/[id]/page.tsx` e `financeiro/lancamentos/[id]/page.tsx`;
- `receber-titulos-form.tsx`, `receber-fiado-form.tsx` e `pagar-contas-form.tsx`;
- o manual (`src/app/(dashboard)/manual/_conteudo/`), com uma parte sobre juros e multa e as figuras;
- `scripts/_cenario-emporio-juros-e-multa.ts` e `scripts/navegador/emporio-juros-e-multa.py`.

- [ ] Telas da C103, no kit: `<Field>` com `error=` em todo campo do `ORDEM`, percentual sem `<input type="number">` (conferência do `check`), dinheiro no formato brasileiro, `aplicarErroDoServidor`.
- [ ] O roteiro prova, na tela:
  - a seção desligada mostra "Desligado. A definir com a Agromax.";
  - ligar a regra da empresa ao receber faz o A receber por título preencher juros e multa de um título vencido, com a linha "Calculado";
  - baixar o valor faz aparecer o motivo;
  - para o caixa, os campos ficam travados;
  - a exceção "Isento" na ficha do cliente zera a sugestão;
  - ao pagar, o mesmo pelo lado `pagar`.
  
  O roteiro nasce provado nos dois sentidos: sabote a prévia (sempre `ativo: false`) e veja reprovar.
- [ ] O manual ganha a parte "Juros e multa" (o que é cada campo, a carência como tolerância, quem pode cobrar menos), com figura de computador e de celular. Atualize `m136` se ela conta as partes.
- [ ] Rode `check`, `tsc`, `lint` e o roteiro. Commit.
