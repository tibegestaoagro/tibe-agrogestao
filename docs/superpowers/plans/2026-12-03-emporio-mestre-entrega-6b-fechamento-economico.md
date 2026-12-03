# Empório, Documento Mestre, Entrega 6b: fechamento econômico e o retrato no Resultado. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** fechar o resultado (econômico) de um mês por empresa (DC-41067, Q404): mês fechado recusa o que muda o Resultado daquele mês, e a aba Resultado lê o retrato gravado no fechamento. Reabrir volta a calcular. A despesa fixa automática nunca nasce em mês com o resultado fechado (C7). Fecha o teste F do documento (Q431).

**Architecture:** a 6a já tem o modelo, a guarda com os dois tipos, as quatro permissões e a tela. A 6b acrescenta: (1) a apuração de cada loja num formato que vira JSON, gravada no retrato do fechamento econômico; (2) o Resultado monta o quadro a partir dessa apuração, viva ou congelada, pelo mesmo código; (3) a guarda econômica nas escritas que ainda não a têm. Sem mudança de schema: o enum já tem `economico`.

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.7, §6.10 (C7), §11.4 (A15), Q404, Q431 e Q432. Base: Entrega 6a em produção (merge `6a94612b`; plano `2026-12-03-emporio-mestre-entrega-6a-fechamento-financeiro.md`, C104 a C113). Depois desta: Entrega 7 e o juiz final em Opus 5.5.

## Decisões

- **Q432 (usuário, 03/12/2026). Só o quadro congela.** O retrato econômico guarda os números do Resultado de cada loja da empresa. Os produtos do mês e as vendas com margem negativa continuam calculados na hora, com um aviso. A Entrega 7 (DRE) lê o mesmo retrato.
- **C114. Apuração congelável.** `apurarLoja` (em `src/lib/actions/emporio-resultado.ts`) passa a devolver `ApuracaoDaLoja`, só com números, textos e listas (sem `Date`, `Decimal` nem `Map`):
  - todos os campos em centavos de hoje (`vendasCent`, `custoCent`, `margemCent`, `perdasCent`, `fixasCent`, `antecipacaoCent`, `ajusteCartaoCent`, `cartaoCent`, os de boleto, de desconto e de encargos, os de frete e de crédito de franqueado, `itensEstimados`, `embalagensProvisorias`, `perdaSemCusto`, `fixasNaoPagas`);
  - `regras: { name: string; cent: number }[]`;
  - `n_vendas: number` e `por_dia: Record<string, number>` (dia `AAAA-MM-DD` em Brasília, vendas menos devoluções, em centavos);
  - `fixas: { name; establishment_id; amount; due_date; status }[]`, já no formato de `fixed_expenses_items`;
  - `ultimos30: { vendasCent; margemCent; n } | null`: preenchido só no retrato (a janela de 30 dias que termina no fim do mês). Na leitura viva continua calculado como hoje, só quando faz falta.

  `resultadoDaLojaAction` monta o quadro a partir de `ApuracaoDaLoja[]`. Viva ou congelada, a conta é a mesma função: o retrato lido logo depois de fechar é igual à leitura viva.
- **C115. Retrato econômico.** Fechar o econômico grava `snapshot`:
  - `month`, `company`, `formato: 1`;
  - `lojas: { establishment_id; name; apuracao: ApuracaoDaLoja }[]`: as lojas da empresa não arquivadas no momento do fechamento;
  - `resumo`: por loja e no total da empresa, `sales`, `margin`, `fixed_expenses`, `losses` e `result` (para a prévia e a tela Fechamentos);
  - `pendencias`: `a_classificar` (despesas da empresa com vencimento no mês no centro de sistema `a_classificar`: contagem e soma), `fixas_nao_pagas`, `itens_estimados`, `perdas_sem_custo`. Elas não impedem fechar;
  - `generated_at` e, se houver, `operation_key`.
- **C116. Ações e rotas.**
  - `fecharMesEconomicoAction(db, ator, { company_id, month, operation_key? })`: as mesmas regras de `fecharMesFinanceiroAction` (mês já terminado, `JA_FECHADO`, chave repetida, transação serializável, Histórico `fechamento.fechar` com tipo `economico`), com a permissão `fechar_economico`. A frase de `JA_FECHADO` diz "O resultado desse mês já está fechado para essa empresa."
  - `lerPreviaDoFechamentoEconomicoAction(db, ator, { company_id, month })`: o retrato sem gravar.
  - Reabrir: `reabrirMesFinanceiroAction` já serve aos dois tipos. Não renomeie; ajuste o comentário.
  - O fechamento econômico não depende do financeiro, nem o contrário (Q404, teste F).
  - `POST /api/v1/emporio/finance/period-closes` aceita `kind: "economico"`. `GET .../preview` ganha `kind` (padrão `financeiro`). Atualize `endpoints.ts`.
- **C117. Leitura no Resultado.** Para cada loja pedida, se a empresa dela tem fechamento econômico vigente no mês e o retrato traz a loja, usa a apuração do retrato; senão, calcula. Vale para a loja, para "Todas as lojas" (mistura lojas congeladas e vivas) e, por consequência, para `resultadoPorLojaAction`. O quadro ganha o campo aditivo `frozen: { establishment_id: string; close_id: string; closed_at: string; closed_by: string | null }[]`, vazio quando nada está congelado. Os dados de acompanhamento que dependem de hoje (`days_elapsed`) continuam calculados pelo relógio, que num mês passado já dá o mês inteiro.
- **C118. Guarda econômica nas escritas.** Efeito econômico é a data que o Resultado usa para pôr o valor no mês, na empresa da LOJA (o Resultado é por loja, mesmo quando o dinheiro é da conta). Só entra quando a escrita muda um número do quadro. A lista a cobrir:
  - **vendas:** criar (`sold_at`, também em fiado puro), editar (o `sold_at` da antiga e o da nova), cancelar (`sold_at`), troca (a venda nova);
  - **títulos ligados à venda** (frete e taxa de cartão, `related_id` da venda): cancelar ou mudar valor leva o `sold_at` da venda, não o vencimento;
  - **conferência do cartão:** o ajuste leva o `effective_on` da parcela, na empresa da loja do recebível;
  - **antecipação:** criar e desfazer levam o dia da operação;
  - **boleto pago:** `paid_on`, só quando `paid_amount` difere do valor;
  - **baixas de título com juros, multa, acréscimo ou desconto:** o `paid_at` da baixa;
  - **resolver a diferença de transferência:** o `received_at`, na empresa da loja de origem;
  - **despesa variável da venda** (`SaleVariableExpense`) cancelada ou mudada: o `sold_at` da venda;
  - **classificar subcentro** (`emporio-centros-de-custo.ts`, hoje com `semEfeitoNoPeriodo`): um efeito por fechamento econômico vigente cujo mês esteja entre o mês do `valid_from` e o mês anterior à vigência seguinte (ou sem fim). Vale para criar, mudar e remover vigência.

  Ficam com marcador, com o motivo reescrito:
  - **mover centro:** não muda lançamento, valor nem data, e o mês fechado lê o retrato. A Entrega 7 grava a árvore no retrato da DRE;
  - **cancelar compra:** o Resultado não lê a compra (o custo é o congelado na venda).

  O que grava com a data de hoje (devolução, perda, contagem, conferência de gaveta) segue com `escritaComDataDeHoje()`. Escrita fora desta lista que mude o quadro de um mês passado: aplique a mesma regra e liste no relatório.
- **C119. C7, despesa fixa automática.** `garantirUmMes` pula o mês que tiver fechamento econômico vigente na empresa da loja: a ocorrência daquela loja não nasce e as outras seguem. Pula, não recusa: um mês fechado não pode derrubar a geração dos outros modelos. Hoje o gatilho só olha o mês corrente e os seguintes, que não fecham, então isto é defesa para quando a antecedência ou a criação com início no passado chegar lá.
- **C120. Tela.** Em Financeiro › Fechamentos, a coluna Resultado ganha "Fechar o resultado" (prévia com o resumo por loja e as pendências, e confirmação) e "Reabrir" (o formulário de motivo que já existe), pelas permissões `fechar_economico` e `reabrir_economico`. Some a frase de que o fechamento do resultado não está disponível. Na aba Resultado, com `frozen` não vazio, um aviso no topo: "O resultado de novembro de 2026 está fechado (retrato de 03/12 por FULANO). Estes números não mudam até alguém reabrir o mês." Em "Todas as lojas" com só parte congelada: "N de M lojas com o resultado fechado." Embaixo das listas de produtos e de margem negativa: "Estas listas são calculadas agora; o quadro acima é o retrato do fechamento." O manual ganha o fechamento do resultado na parte "Fechamento do mês".

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado (o retrato é relatório congelado, §6.7); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- **Sem fechamento econômico, nada muda:** o quadro do Resultado sai idêntico ao de hoje (só ganha `frozen: []`), e as suítes existentes do Resultado passam sem mudar uma asserção.
- A guarda roda dentro da transação da escrita, antes de gravar. Recusa `PERIODO_FECHADO` (409) no `field` da data.
- Conferências 19 e 22 do `npm run check` seguem verdes.
- Recusas com `field`, telas no kit, dinheiro no formato brasileiro.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.
- A conta Da Mata é dado real: nada de escrever nela pelo agente.

## Review Focus

1. **Retrato igual ao vivo:** fechar e ler na mesma hora dá o mesmo quadro, campo a campo, na loja e em "Todas as lojas", inclusive o ponto de equilíbrio com menos de 10 vendas (Task 2).
2. **Mudança que escapa da guarda:** depois de fechar, mude direto no banco um dado do mês (o custo de um item vendido); o Resultado continua com o número do retrato; reabrir mostra o número novo (Task 2).
3. **Empresas misturadas:** em "Todas as lojas", a loja da empresa A (fechada) vem do retrato e a da empresa B (aberta) vem viva; `frozen` lista só a de A (Task 2).
4. **Financeiro e econômico independentes (teste F):** financeiro fechado e econômico aberto aceita cancelar uma venda de novembro em fiado puro (só efeito econômico) e recusa uma baixa com data em novembro; o inverso recusa o cancelamento e aceita a baixa (Task 3).
5. **Liquidar título antigo:** com o econômico de novembro fechado, pagar hoje, sem juros nem desconto, uma conta vencida em novembro passa; com juros, também passa, porque o juro cai no mês da baixa (Task 3).

---

### Task 1: Apuração congelável, retrato econômico, fechar e prévia (C114 a C116)

**Files:**
- `src/lib/actions/emporio-resultado.ts` (`ApuracaoDaLoja`, `apurarLoja`, a montagem do quadro);
- `src/lib/actions/emporio-fechamentos.ts`;
- `src/app/api/v1/emporio/finance/period-closes/route.ts` e `preview/route.ts`;
- `src/lib/emporio/endpoints.ts` (ou onde o projeto lista os endpoints).

**Test:** `scripts/m178-emporio-fechamento-economico.test.ts` (`test:m178`).

**Interfaces (produz):**
- `export type ApuracaoDaLoja` (C114) e `apurarLoja(db, lojaId, mes, janela): Promise<ApuracaoDaLoja>`, exportada;
- `montarQuadro(apuradas: { loja: { id: string; name: string }; apuracao: ApuracaoDaLoja }[], ctx: { todas: boolean; mes: MesCivil; janela: Janela }, db): Promise<ResultadoDaLojaView>`, ou nome equivalente, usada pela Task 2;
- `fecharMesEconomicoAction`, `lerPreviaDoFechamentoEconomicoAction`, `type RetratoEconomico` (C115).

- [ ] **Teste primeiro.** A `m178` cobre:
  - a refatoração não muda nada: para um cenário com venda, devolução, perda, fixa, frete, antecipação e baixa com juros, o quadro de `resultadoDaLojaAction` é igual ao gravado antes da refatoração (guarde o esperado como valores fixos na suíte);
  - `JSON.parse(JSON.stringify(apuracao))` dá o mesmo objeto (sem `Date`, `Decimal` nem `Map`);
  - fechar o econômico de novembro grava a linha com `kind: "economico"`, o retrato com as lojas da empresa, o resumo e as pendências (uma despesa no "A classificar" vencida em novembro aparece);
  - a prévia devolve o mesmo retrato sem gravar;
  - mês corrente recusa `MES_NAO_TERMINOU`; fechar duas vezes recusa `JA_FECHADO` com a frase do resultado; a mesma `operation_key` grava uma linha;
  - Financeiro com `fechar_economico` negado recebe 403; com só `fechar_financeiro` negado, fecha o econômico;
  - financeiro e econômico do mesmo mês fecham em qualquer ordem, um sem o outro;
  - reabrir o econômico com motivo funciona e o Histórico diz "Reabriu o resultado";
  - rota: `POST` com `kind: "economico"` fecha (201) e `GET preview?kind=economico` devolve o retrato.
- [ ] Rode, veja falhar, implemente, veja passar. Inclua `test:m178` no `package.json`. Rode `tsc`, `lint` nos tocados, `check`, `test:docs-api`, `test:m173` e as suítes do Resultado que existem (procure por `resultadoDaLojaAction` em `scripts/`). Relate.

### Task 2: O Resultado lê o retrato (C117)

**Files:** `src/lib/actions/emporio-resultado.ts`.

**Test:** `scripts/m179-emporio-resultado-retrato.test.ts` (`test:m179`).

**Interfaces:** consome `ApuracaoDaLoja`, `montarQuadro` e o retrato da Task 1. Produz `frozen` no `ResultadoDaLojaView`.

- [ ] **Teste primeiro.** A `m179` cobre:
  - sem fechamento, `frozen` é `[]` e o quadro é o de antes;
  - fechar e ler logo depois dá o mesmo quadro (tirando `frozen`), na loja e em "Todas as lojas", também com menos de 10 vendas no mês (ponto de equilíbrio pelos últimos 30 dias);
  - depois de fechar, mudar direto no banco o `unit_cost` de um item vendido em novembro: o quadro de novembro não muda; reabrir e ler mostra o custo novo;
  - duas empresas, A fechada e B aberta: em "Todas as lojas", a loja de A vem do retrato e a de B, viva; `frozen` traz só a loja de A, com `close_id`, `closed_at` e `closed_by`;
  - `resultadoPorLojaAction` devolve, para a loja de A, o número do retrato;
  - uma loja criada depois do fechamento aparece viva.
- [ ] Rode, veja falhar, implemente, veja passar. Rode `tsc`, `check` e as suítes do Resultado. Relate.

### Task 3: Guarda econômica nas escritas, C7 e o teste F (C118, C119)

**Files:** `src/lib/actions/emporio-vendas.ts`, `emporio-despesas.ts`, `emporio-conferencia-cartao.ts`, `emporio-antecipacao.ts`, `emporio-caixa.ts`, `emporio-receber.ts`, `emporio-transferencias.ts`, `emporio-centros-de-custo.ts`, `emporio-compras.ts`, e todo outro arquivo que a regra da C118 alcançar.

**Test:** `scripts/m180-emporio-fechamento-economico-escritas.test.ts` (`test:m180`).

- [ ] Aplique a C118, escrita por escrita, e liste no relatório o que cada uma recebeu (data, empresa de qual loja, field).
- [ ] A C119 em `garantirUmMes`.
- [ ] **Teste primeiro.** A `m180`, com o econômico de novembro fechado (linha direto no banco ou pela action), prova:
  - recusam `PERIODO_FECHADO` sem gravar: cancelar venda de novembro (também em fiado puro); editar venda de novembro; cancelar o frete a pagar de uma venda de novembro com vencimento em dezembro; ajuste de conferência de cartão com `effective_on` em novembro; desfazer antecipação de novembro; boleto pago com `paid_on` em novembro e valor diferente; baixa com juros e `paid_at` em novembro; resolver a diferença de uma transferência recebida em novembro; classificar subcentro com `valid_from` em outubro;
  - passam: boleto pago em novembro pelo valor exato (se o financeiro de novembro estiver aberto); classificar com `valid_from` em dezembro; mover centro; devolução de venda de novembro (grava hoje); pagar hoje, com e sem juros, uma conta vencida em novembro;
  - C7: com o econômico de um mês fechado direto no banco para a empresa de uma loja, `garantirUmMes` desse mês não cria a ocorrência daquela loja e cria a das outras lojas, sem lançar erro;
  - **teste F do documento:** financeiro de novembro fechado e econômico aberto: cancelar venda de novembro em fiado puro passa e receber com data em novembro recusa; econômico fechado e financeiro aberto: o cancelamento recusa e o recebimento passa; reabrir o econômico com motivo libera o cancelamento e o Histórico tem a reabertura;
  - sem fechamento, as suítes antigas de vendas, despesas, cartão, antecipação, transferências e centros seguem verdes (rode as que existem, e as `m173` a `m177`).
- [ ] Rode, veja falhar, implemente, veja passar. Rode `tsc` e `check`. Relate.

### Task 4: Telas, manual e roteiro (C120)

**Files:**
- `src/app/(dashboard)/emporio/financeiro/fechamentos/page.tsx` e `_components/` (prévia do resultado);
- os componentes da aba Resultado (a partir de `src/app/(dashboard)/emporio/resultado/page.tsx`);
- o manual;
- `scripts/_cenario-emporio-fechamento.ts` e `scripts/navegador/emporio-fechamento.py`.

- [ ] Tela da C120. Os textos são os da C120.
- [ ] O roteiro `emporio-fechamento` ganha:
  - o Dono fecha o resultado de novembro pela prévia (resumo por loja e pendências à vista);
  - a aba Resultado de novembro mostra o aviso do retrato; a de dezembro, não;
  - cancelar uma venda de novembro mostra a recusa;
  - reabrir o resultado pede o motivo e o aviso some;
  - o Financeiro com "Fechar o resultado" desmarcado não vê o botão.

  Prove nos dois sentidos: tire o aviso, veja reprovar, e desfaça.
- [ ] O manual: fechar e reabrir o resultado, com uma figura de computador e uma de celular. Atualize a `m136` (e a `m130`/`m133`) se contarem partes ou figuras.
- [ ] Rode `check`, `tsc`, `lint` e o roteiro. Relate.
