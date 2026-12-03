# Empório, Documento Mestre, Entrega 7a: configurações neutras e a DRE. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** a DRE do Empório por empresa, por loja e consolidada, nos regimes de competência e de caixa, com os subcentros embaixo das despesas pela classificação econômica, detalhe até a origem, percentuais, lacunas sinalizadas, impressão e exportação (DC-41051, 052; §6.8). Junto, as configurações neutras (§6.9): regime de impostos e deduções por empresa, calendário comercial, safra e limites da curva ABC, todas nascendo "a definir com a Agromax". E o filtro Empresa na aba Resultado, no servidor (dívida 5.33). Passa o teste A do documento.

**Architecture:** uma função pura monta as linhas da DRE a partir de "fatos" do período (vendas, devoluções, custo, lançamentos classificados, perdas, encargos), e duas leituras produzem os fatos: competência (pelas datas do Resultado) e caixa (pelas linhas do extrato da 4a). O mês com o resultado fechado lê os fatos de competência gravados no retrato (formato 2). As configurações são modelos pequenos, por conta ou por empresa.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.8 (fórmulas e DRE), §6.9, §11.4 (A16 a A21), Q406, Q407, Q432 a Q435. Base: Entrega 6b em produção (merge `9528f5ac`). Depois desta: 7b (itens, reposição, participação, ABC, comparações), 7c (equilíbrio, estoque, cobertura, sem vendas), 7d (A03) e o juiz final em Opus 5.5.

## Decisões

- **Q433 a Q435 (usuário, 03/12/2026).** Três fatias e a A03 como 7d, no fim. DRE de caixa = dinheiro que entrou e saiu. O quadro da aba Resultado fica como está, e a DRE é uma aba nova; as duas telas dizem a diferença.
- **C121. Configurações (schema novo, uma migração).**
  - `EmporioTaxRegime`: `company_id`, `valid_from Date`, `regime` (enum `EmporioTaxRegimeKind`: `nao_informado`, `simples_nacional`, `lucro_presumido`, `lucro_real`), `sales_deduction_pct Decimal(5,2)?` (nulo = não informado), `updated_by_user_id`, `created_at`. Única por `(company_id, valid_from)`. Vale a vigência de maior `valid_from` até a data. Sem linha = `nao_informado`, dedução não informada.
  - `EmporioSettings` ganha `commercial_weekdays Int[] @default([1,2,3,4,5])` (A18: segunda a sexta; 0 = domingo) e `abc_limit_a Int @default(80)`, `abc_limit_b Int @default(95)` (A21; recusa se `0 < a < b < 100` não vale).
  - `EmporioHoliday`: `date Date`, `name`, `establishment_id String?` (nulo = todas as lojas; preenchido = só aquela loja, a "exceção por loja" da A19). Única por `(tenant_id, date, establishment_id)`.
  - `EmporioHarvest`: `name`, `starts_on Date`, `ends_on Date` (A20; recusa `ends_on < starts_on`; pode cruzar o ano).
  - Os três modelos novos entram em `TENANT_SCOPED_MODELS`. Escrita: Dono e Financeiro (`exigir(db, ator, "acordo", ...)`, como os fechamentos). Histórico em cada escrita. Ninguém lê calendário, safra e ABC nesta fatia, fora a tela: eles servem à 7b e à 7c.
- **C122. Fatos do período.** `type FatosDaDre` (só números, textos e listas, como a `ApuracaoDaLoja` da 6b), por loja e mais um bloco "sem loja" por empresa (lançamentos com `emporio_company_id` e sem loja). Na competência:
  - **vendas** concluídas por `sold_at`: `bruto` = `net_amount + discount_amount`; `descontos` = `discount_amount`; **devoluções** por `returned_at` (valor e custo), como o quadro;
  - **CMV** = custo congelado das vendas menos o custo das devoluções (o `custoCent` do quadro);
  - **lançamentos** do Empório não cancelados, com o valor, o subcentro e a classificação efetiva: a exceção do lançamento (`emporio_override_*`) vence; senão, a vigência do subcentro na data de competência. Data de competência: o `sold_at` da venda para título ligado à venda (frete, taxa de cartão, Vendeu Pagou), o `due_date` para os demais (C118 da 6b);
  - **perdas e quebras**, **ajuste do cartão**, **juros e desconto de boleto**, **desconto dado e obtido**, **encargos recebidos e pagos** e **frete cobrado do cliente**: os mesmos números e datas do quadro (`apurarLoja`), reaproveitados, não reescritos.

  Ficam fora das linhas de lançamento, porque já entram por outro caminho ou não são resultado: chaves `mercadorias` (o custo vem do CMV), `vendas` e `acordo` (a receita já é a venda), `entre_empresas_receber` e `entre_empresas_pagar`, `devolucoes` (já é a devolução) e `diferenca_caixa_falta` e `diferenca_caixa_sobra` (já são as perdas da conferência). A tarefa confere quem grava cada uma dessas chaves e lista no relatório; se alguma não estiver coberta pelo outro caminho, pare e relate.
- **C123. As linhas (competência), na ordem.** Percentuais sobre o valor vendido.
  1. Valor bruto; 2. (-) Descontos comerciais; 3. (-) Devoluções; 4. **Valor vendido**;
  5. (-) Deduções sobre a venda = valor vendido x `sales_deduction_pct` da empresa vigente no mês; 6. **Receita líquida**;
  7. (-) CMV; 8. **Lucro bruto**; markup fator = valor vendido / CMV e markup % = (fator - 1) x 100;
  9. (-) Despesas variáveis (comportamento `variavel`, natureza `operacional`, com desembolso não falso), mais o ajuste do cartão; 10. **Contribuição** e margem de contribuição %;
  11. (+) Outras receitas operacionais (lançamentos de receita de natureza `operacional`, mais o frete cobrado do cliente); 12. (-) Perdas e quebras; 13. (-) Despesas fixas (`fixo`, `operacional`, com desembolso não falso); 14. (-) Despesas sem classificação (sem comportamento ou sem natureza, ou no "A classificar"); 15. **EBITDA**;
  16. (-) Depreciação e afins (com desembolso = falso); 17. **Resultado operacional**;
  18. (+/-) Resultado financeiro (natureza `financeira` nos dois lados, mais juros e desconto de boleto, descontos dado e obtido, encargos); 19. **Resultado antes dos tributos**;
  20. (-) Tributos sobre o lucro (natureza `tributaria_resultado`); 21. **Lucro líquido**.

  **Ausente não é zero (A17):** com a dedução não informada, a linha 5 sai `null` com o rótulo "não informado", e as linhas de 6 em diante saem calculadas sem a dedução, cada uma com a marca `sem_deducoes: true`. Lucro líquido sai `null` ("não informado") enquanto o regime da empresa for `nao_informado`; os tributos já lançados aparecem na linha 20 mesmo assim. Na loja vale a empresa da loja; no consolidado, a dedução é a soma por empresa, e uma empresa sem dedução deixa a linha 5 "não informado" e marca as seguintes.
  Cada linha de despesa traz os subcentros embaixo, agrupados pela árvore (o pai, depois as folhas). **Lacunas** (`gaps`): lançamentos sem classificação (contagem e soma), itens com custo estimado ou provisório, dedução não informada, regime não informado.
- **C124. Caixa (Q434).** Fatos lidos das linhas do extrato da 4a (`lerExtratoConsolidadoAction` ou a leitura que ele usa) das contas e gavetas da empresa no período, fora as linhas `internal` (transferência entre lugares da própria empresa), sangria e suprimento.
  - **Entradas:** venda à vista (dinheiro, PIX, débito) na data da venda; cartão de crédito na data do crédito; recebimento de fiado e de conta a receber na data da baixa (pela chave `vendas` ou `acordo`: "Recebimento de vendas a prazo"; pelo centro de receita: outras receitas). Estornos entram com o sinal trocado.
  - **Saídas:** cada pagamento de título pelo subcentro do título, classificado como na competência, inclusive `mercadorias` (linha "Pagamento de mercadorias"); tarifa bancária pela chave `tarifas_bancarias`.
  - Entre empresas aparece numa linha "Entre empresas", fora do resultado. Sem CMV e sem dedução.
  - As linhas: Entradas de vendas, Recebimentos de vendas a prazo, Outras entradas, (-) Pagamento de mercadorias, (-) Despesas variáveis pagas, (-) Despesas fixas pagas, (-) Sem classificação, (-) Financeiras (líquidas), (-) Tributos, **Resultado de caixa**.

  A tarefa mapeia cada `origin` do extrato para uma dessas linhas, numa tabela no relatório. Origem que não couber em nenhuma vai para "Outras entradas" ou "Outras saídas", com a lacuna "origem não mapeada: X", nunca some.
- **C125. Leitura, escopo e mês fechado.**
  - `lerDreAction(db, ator, { scope: "consolidada" | "empresa" | "loja", id?: string, from: "AAAA-MM", to: "AAAA-MM", regime: "competencia" | "caixa" })`. Período de 1 a 12 meses.
  - Consolidada e empresa: só quem alcança todas as lojas (como a visão "Todas as lojas" do Resultado). Loja: quem vê a loja, com a mesma permissão da aba Resultado.
  - Competência, mês a mês: o mês com fechamento econômico vigente da empresa lê os fatos gravados no retrato. O retrato segue `formato: 1` (o formato do quadro) e ganha o campo aditivo `dre: { versao: 2, ... }`, com os `FatosDaDre` por loja e o bloco "sem loja" da empresa. Retrato `formato: 1` (ou sem `dre`) cai na leitura viva daquele mês, com a lacuna "mês fechado antes da DRE: números calculados agora". O quadro da 6b continua lendo `lojas[].apuracao` como hoje.
  - `lerOrigemDaLinhaDaDreAction(db, ator, { mesmos filtros, line: string, cost_center_id?: string })`: as vendas, devoluções ou lançamentos que formam a linha, até 500, com link para cada um.
  - Rotas: `GET /api/v1/emporio/result/dre` e `GET /api/v1/emporio/result/dre/origin`. As das configurações: `GET/PUT /api/v1/emporio/settings/tax-regimes` (lista e cria vigência por empresa), `GET/PUT /api/v1/emporio/settings/calendar` (dias e limites ABC), `GET/POST/DELETE` de feriados e de safras. Zod na rota, `endpoints.ts`.
- **C126. Filtro Empresa na aba Resultado (5.33).** `resultadoDaLojaAction` e `resultadoPorLojaAction` aceitam `company_id` opcional junto com `establishment_id = "all"`: o quadro soma só as lojas daquela empresa, no servidor. Mesma permissão da visão "Todas as lojas".
- **C127. Telas.**
  - **Estatísticas › DRE** (aba nova, ao lado de Resultado): escopo (Consolidada, empresa, loja), período (de, até), regime (Competência, Caixa). Tabela com as linhas da C123 (ou da C124), valor e %, linhas de despesa que expandem nos subcentros, e cada valor abre a lista da origem. As lacunas aparecem num bloco no topo; "não informado" aparece escrito, nunca como R$ 0,00.
  - Nota na DRE: "A DRE conta todas as despesas pelo subcentro. O quadro da aba Resultado conta só as despesas fixas, por isso os resultados diferem." Na aba Resultado: "Este quadro conta só as despesas fixas. A DRE, na aba ao lado, conta todas."
  - Botões "Imprimir" (página com estilo de impressão) e "Exportar planilha" (CSV com as linhas, valores e percentuais, separador `;`, decimal com vírgula).
  - Aba Resultado: o seletor Empresa ao lado de Loja, para quem vê todas as lojas.
  - **Configurações › Resultados** (seção nova, Dono e Financeiro): regime e dedução por empresa (com a lista de vigências), dias comerciais, feriados, safras e limites da ABC. Valor neutro mostra "a definir com a Agromax".
  - Manual: uma parte "DRE" e a seção de configurações.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado e modelo novo em `TENANT_SCOPED_MODELS`; saldo nunca gravado (a DRE é leitura; o retrato é relatório congelado); migração no Docker e, com autorização, no Neon, antes do push; nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- Fórmulas do §6.8 como estão. **Informação ausente não é zero** (A17).
- O quadro da aba Resultado não muda de número: as suítes do Resultado e as `m178` e `m179` passam sem mudar asserção.
- Conferências 19 e 22 do `check`: as escritas novas de configuração gravam Histórico e, como não mexem em dinheiro, não entram na 22.
- Recusas com `field`, telas no kit, dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Teste A do documento:** venda 10.000, deduções 500 (5%), CMV 6.000, variáveis 500: receita líquida 9.500, lucro bruto 3.500, contribuição 3.000, markup 66,67%, margem de contribuição 30% (Task 2).
2. **Dedução e regime não informados:** a linha sai "não informado", as seguintes saem marcadas, e nada aparece como zero; lucro líquido "não informado" (Task 2).
3. **Nada contado duas vezes:** a compra de mercadoria não vira despesa na competência, o recebimento de fiado não vira receita de novo, a diferença de caixa não entra duas vezes, e o frete e a taxa de uma venda caem no mês da venda (Task 2 e Task 3).
4. **Mês fechado:** a DRE de um mês com o resultado fechado não muda quando um dado do mês muda direto no banco; reabrir mostra o número novo; um retrato sem `dre` cai no vivo com a lacuna (Task 2).
5. **Escopo e permissão:** a loja de outra empresa não entra na DRE da empresa; quem vê só uma loja não lê a consolidada nem a da empresa (403); o bloco "sem loja" só aparece na empresa e na consolidada (Task 2).

---

### Task 1: Configurações (C121)

**Files:** `prisma/schema.prisma`, a migração `prisma/migrations/<timestamp>_emporio_configuracoes_resultado/migration.sql`, `src/lib/prisma.ts`, `src/lib/actions/emporio-configuracoes-resultado.ts` (novo), as rotas da C125 de configuração, `endpoints.ts`.

**Test:** `scripts/m181-emporio-configuracoes-resultado.test.ts` (`test:m181`).

**Interfaces (produz):** `regimeDaEmpresaNoMes(db, companyId, mes: MesCivil): Promise<{ regime: EmporioTaxRegimeKind; sales_deduction_pct: number | null }>`, usada pela Task 2; as actions de ler e gravar cada configuração.

- [ ] Schema e migração pelo fluxo do `CLAUDE.md` (URL do Docker inline; sem os dois `DROP INDEX` de sempre). `db:deploy` no Docker. `test:isolation` e `test:drift`.
- [ ] **Teste primeiro.** A `m181`:
  - sem nada gravado, o regime é `nao_informado` e a dedução `null`; os dias comerciais são `[1,2,3,4,5]`; os limites da ABC são 80 e 95;
  - duas vigências (janeiro: presumido sem dedução; junho: presumido com 9,25%): maio lê a de janeiro, junho e julho leem a de junho;
  - recusam no field: limites `95/80`, `0/50`, `80/100`; safra com fim antes do início; feriado repetido na mesma data e loja; dedução negativa ou acima de 100;
  - Gerente geral e vendedor recebem 403 ao gravar; o Histórico tem cada escrita;
  - isolamento: outra conta não vê nada.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `test:docs-api`. Relate.

### Task 2: DRE de competência, a DRE no retrato e o teste A (C122, C123, C125)

**Files:** `src/lib/emporio/dre.ts` (novo: a função pura das linhas), `src/lib/actions/emporio-dre.ts` (novo: fatos de competência, leitura, origem), `src/lib/actions/emporio-resultado.ts` (exportar o que a DRE reaproveita), `src/lib/actions/emporio-fechamentos.ts` (retrato `formato: 2`), as rotas `result/dre` e `result/dre/origin` (ao lado da rota `result` existente).

**Test:** `scripts/m182-emporio-dre-competencia.test.ts` (`test:m182`).

**Interfaces (produz):** `type FatosDaDre`; `montarLinhasDaDre(fatos: FatosDaDre[], ctx: { regime: "competencia" | "caixa"; deducoes: ... }): DreView` em `dre.ts`; `lerDreAction` e `lerOrigemDaLinhaDaDreAction`. `DreView = { scope; from; to; regime; lines: { key: string; label: string; amount: number | null; pct: number | null; sem_deducoes?: boolean; cost_centers?: { id; name; parent_name: string | null; amount }[] }[]; markup: { factor: number | null; pct: number | null }; gaps: { key: string; message: string; count?: number; total?: number }[] }`.

- [ ] **Teste primeiro.** A `m182`:
  - **teste A**, montado com vendas, uma regra de dedução de 5%, custo e uma despesa variável: os números da Review Focus 1, exatos;
  - **ausente não é zero:** sem regime, a linha 5 é `null`, as linhas 6 a 19 têm `sem_deducoes: true`, o lucro líquido é `null` e as lacunas citam os dois;
  - **classificação:** uma despesa no subcentro fixo cai na linha 13; a mesma com exceção `variavel` cai na 9; uma vigência nova de junho muda maio só a partir de junho; "A classificar" cai na 14; desembolso falso cai na 16; natureza financeira na 18; `tributaria_resultado` na 20;
  - **sem dupla contagem:** compra de mercadoria paga no mês não aparece nas despesas; recebimento de fiado não muda a receita; o frete pago de uma venda de novembro com vencimento em dezembro cai em novembro;
  - **subcentros:** a linha 13 traz os subcentros com o nome do pai, e a soma deles fecha com a linha;
  - **escopo:** a empresa B não entra na DRE da A; o bloco "sem loja" entra na empresa e na consolidada e não na loja; quem vê só uma loja recebe 403 na consolidada;
  - **mês fechado:** fechar o resultado de novembro grava `dre.versao === 2` (o `formato` segue 1); mudar no banco o `unit_cost` de um item de novembro não muda a DRE de novembro; reabrir muda; um retrato sem `dre` dá o número vivo com a lacuna;
  - **origem:** a origem da linha 13 lista os lançamentos dela;
  - o quadro da aba Resultado não muda (rode as `m178`, `m179` e as suítes do Resultado).
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `test:docs-api`. Relate.

### Task 3: DRE de caixa (C124)

**Files:** `src/lib/actions/emporio-dre.ts` (fatos de caixa), `src/lib/emporio/dre.ts` (as linhas de caixa).

**Test:** `scripts/m183-emporio-dre-caixa.test.ts` (`test:m183`).

- [ ] **Teste primeiro.** A `m183`, num mês com: venda em dinheiro, venda no crédito com crédito no mês seguinte, recebimento de fiado, pagamento de uma compra, pagamento de uma despesa fixa, tarifa, transferência entre duas contas da empresa e um estorno:
  - cada valor cai na linha da C124 e no mês certo (o crédito do cartão no mês do crédito);
  - a transferência interna não aparece; a de outra empresa vai para "Entre empresas" e fica fora do resultado;
  - o estorno abate a linha da baixa estornada;
  - o resultado de caixa = entradas menos saídas, e bate com a soma das entradas menos as saídas externas do extrato da empresa no mês;
  - uma origem sem mapa aparece em "Outras" com a lacuna.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `check`. Relate, com a tabela de origem por linha.

### Task 4: Filtro Empresa no Resultado (C126)

**Files:** `src/lib/actions/emporio-resultado.ts`, a rota do Resultado.

**Test:** uma seção nova na `m179` ou `scripts/m184-emporio-resultado-empresa.test.ts` (`test:m184`).

- [ ] **Teste primeiro:** com duas empresas, "Todas as lojas" com `company_id` da A soma só as lojas da A; sem `company_id`, o de sempre; `company_id` de outra conta dá 404; quem vê só uma loja recebe a mesma recusa de hoje.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `check`, suítes do Resultado. Relate.

### Task 5: Telas, manual e roteiro (C127)

**Files:** `src/app/(dashboard)/emporio/estatisticas/page.tsx` e os componentes novos da aba DRE; `src/lib/emporio/estatisticas.ts`; a aba Resultado (seletor de empresa e nota); `src/app/(dashboard)/emporio/configuracoes/` (seção Resultados); o manual; `scripts/_cenario-emporio-dre.ts` e `scripts/navegador/emporio-dre.py` (novos).

- [ ] Telas da C127, com os textos dela.
- [ ] O roteiro `emporio-dre` prova: a DRE de competência do cenário mostra os números esperados e "não informado" na dedução; expandir as despesas fixas mostra os subcentros; clicar num valor abre a origem; trocar para Caixa muda as linhas; "Exportar planilha" baixa um CSV com as linhas; o seletor Empresa da aba Resultado muda o quadro; o Dono grava uma dedução de 5% em Configurações e a DRE passa a mostrar a receita líquida sem a marca. Prove nos dois sentidos: tire a palavra "não informado", veja reprovar, e desfaça.
- [ ] Manual: a parte "DRE" e a seção de configurações, com figuras de computador e de celular. Atualize `m130`, `m133` e `m136` se contarem menu, partes ou figuras.
- [ ] `check`, `tsc`, `lint`, o roteiro. Relate.
