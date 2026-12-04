# Entrega 7e do Empório: correções do juiz final do Documento Mestre

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** fechar os três furos importantes e dois menores que o juiz final (Opus 5.5, 04/12/2026, nota 6/10, `bfa36a0a..213bf31d`) achou nas costuras entre as entregas.

**Architecture:** a guarda do resultado passa a valer para tudo o que a DRE de competência lê, receita incluída, por um predicado único compartilhado entre a leitura e a guarda. O estorno ganha a guarda do resultado quando desfaz encargos. A DRE separa a receita sem classificação numa linha própria, com lacuna. O retrato do fechamento passa a ser calculado depois de o mês estar fechado.

**Tech Stack:** Next.js 16, Prisma 7, Postgres, suítes `tsx` em `scripts/`.

**Spec:** `docs/superpowers/specs/2026-11-30-emporio-financeiro-mestre-design.md` (§4 "ausência de informação não equivale a zero", §6.8 DRE, §11) e os planos `2026-12-03-emporio-mestre-entrega-6a-fechamento-financeiro.md` (C107 a C109), `2026-12-03-emporio-mestre-entrega-6b-fechamento-economico.md` e `2026-12-03-emporio-mestre-entrega-7a-dre-e-configuracoes.md` (C123).

## Decisões

- **Q445 (usuário, 04/12/2026):** uma entrega de correção com os três importantes e os menores do juiz.
- **Q446 (usuário, 04/12/2026):** a safra no fluxo de caixa (§6.5) fica na dívida até haver safra real.
- **Fora da entrega (decisão do controller):** o teste E da 7c ("DRE inalterada") fica: ele fixa a propriedade de o complemento nunca ser gravado, e reprova se alguém passar a gravá-lo. Os testes de aceitação E1 ("conta com uma empresa não percebe diferença", "antigas em A classificar") e E2 ("relatório antigo não muda de número") vão para a dívida 5.51.
- **C146. Um predicado só para "entra na DRE pelo vencimento".** A condição que `fatosDaLoja` (`src/lib/actions/emporio-dre.ts`, a busca `pelaData`) usa para ler um `FinancialEntry` pelo `due_date` vira uma função exportada, usada pela leitura E pela guarda: `related_module: "emporio"`, `status` diferente de `cancelled`, com loja, fora de `FORA_DE_LANCAMENTO_DA_VENDA`. Receita e despesa. O título ligado a venda segue a C118 (mês do `sold_at`).
- **C147. A guarda do resultado vale para a receita.** Toda escrita que cria, cancela, estorna, reclassifica ou muda o valor ou o vencimento de um lançamento que a C146 lê passa pela guarda `economico` no mês do vencimento atual (e no novo, quando muda). Os pontos achados pelo juiz:
  - `criarContaAReceberAction` e `cancelarContaAReceberAction` (`emporio-receber.ts`), hoje com `semEfeitoNoPeriodo`;
  - a entrada de `lancarDiretoAction` e o estorno dela (`emporio-lancamento-direto.ts`, ~299 e ~434);
  - `efeitosEconomicosDosTitulos` (`emporio-despesas.ts` ~133, filtro `entry_type: "expense"`) e o ramo `kind === "pagar"` (~2295), que deixam de fora o recorrente a receber;
  - toda outra escrita que a auditoria da Task 1 achar.

  O `field` da recusa é o do campo da data, como nas despesas. Os motivos de `semEfeitoNoPeriodo` que ficarem falsos saem.
- **C148. Estorno que desfaz encargo passa pela guarda do resultado.** Em `emporio-estornos.ts` (~344), além da guarda `financeiro`, o estorno ganha a guarda `economico` no mês do `occurred_on` do estorno quando a baixa revertida carrega algum valor que `apurarLoja` (`emporio-resultado.ts`) soma pela data da baixa: juros, multa, desconto, juros e desconto de boleto. Estorno sem esses valores segue só com a guarda financeira.
- **C149. Receita sem classificação.** Em `linhaDoLancamento` (`src/lib/emporio/dre.ts`), a receita sem natureza ou no centro de sistema "a classificar" vai para a linha nova `receitas_sem_classificacao`, "(+) Receitas sem classificação", logo depois de "(-) Despesas sem classificação", somada no EBITDA. Só a receita de natureza `operacional` fica em "Outras receitas operacionais" (C123). Lacuna nova `receitas_sem_classificacao`: "Há receitas sem classificação (no Receitas a classificar ou sem natureza): confira antes de ler o EBITDA.", com `count` e `total`. A DRE passa de 21 para 22 linhas. A DRE de caixa não muda.
- **C150. Dois menores.**
  - `reclassificarLancamentoAction` (`emporio-centros-de-custo.ts:654`) passa pela guarda `financeiro` nos meses das baixas vivas do lançamento, porque a DRE de caixa classifica o pago pelo centro dele. `moverCentroAction` e a vigência ficam na dívida 5.51.
  - O retrato do fechamento (`emporio-fechamentos.ts` ~361) passa a ser calculado DEPOIS de o fechamento estar gravado: uma transação grava o fechamento (a partir daí a guarda recusa escritas novas no mês), o retrato é calculado e gravado em seguida. Enquanto o retrato for nulo, a leitura do mês fechado usa os dados vivos. Se o cálculo falhar, o fechamento é desfeito (reaberto com o motivo "retrato falhou") e a recusa volta para quem fechou.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado; regra em `src/lib`, nunca na rota; nada de travessão; nada de heredoc com escape.
- **Sem migração.** Se uma tarefa achar que precisa, para e relata.
- Recusas com `field`, em português; a `PERIODO_FECHADO` usa a frase que `guardaDoPeriodo` já monta.
- A conferência 22 do `npm run check` continua verde: toda escrita de dinheiro do Empório olha o período ou declara por quê.
- Nenhuma suíte existente muda de asserção, salvo a contagem de linhas da DRE (21 para 22) e asserções que dependiam da receita sem classificação em "outras receitas"; cada uma dessas mudanças é citada no relato com o motivo.
- Subagentes nunca usam `run_in_background`; URLs locais inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`. Ninguém toca o Neon nem a conta Da Mata.

## Review Focus

1. **Receita num mês de resultado fechado:** conta a receber vencendo no mês, entrada direta com data no mês, cancelamento da conta a receber e estorno da entrada: todos recusam com `PERIODO_FECHADO`. A mesma escrita num mês aberto passa (Task 1).
2. **Venda continua pela C118:** a conta a receber de uma venda (fora da C146) não é barrada pelo vencimento; a venda é barrada pelo `sold_at`, como hoje (Task 1).
3. **Estorno com encargo:** baixa com R$ 5 de juros no mês fechado; o estorno com `occurred_on` nesse mês recusa; o estorno da mesma baixa sem juros (outra baixa, sem encargo) passa pela guarda econômica (Task 2).
4. **Receita a classificar:** R$ 1.000 em "Receitas a classificar" saem em `receitas_sem_classificacao` com a lacuna, não em `outras_receitas`; o EBITDA é o mesmo número de antes (Task 3).
5. **Retrato:** uma escrita gravada antes do fechamento aparece no retrato; depois do fechamento, recusa (Task 4).

---

### Task 1: O predicado único e a guarda do resultado na receita (C146, C147)

**Files:** `src/lib/actions/emporio-dre.ts` (o predicado sai daqui ou de um módulo de `src/lib/emporio/`), `src/lib/actions/emporio-receber.ts`, `src/lib/actions/emporio-lancamento-direto.ts`, `src/lib/actions/emporio-despesas.ts`, e o que a auditoria achar. Suíte nova `scripts/m192-emporio-guarda-da-receita.test.ts` (`test:m192`).

**Agente:** `servidor-acao`.

- [ ] **Auditoria primeiro.** Liste toda action que grava ou muda `FinancialEntry` do Empório (Grep por `financialEntry.create`, `.update`, `.updateMany`, `status: "cancelled"` em `src/lib/actions/emporio-*` e `src/lib/emporio/`) e, para cada uma, se o lançamento cai na C146 e que guarda ela tem hoje. A tabela vai no relato.
- [ ] **Teste primeiro** (`m192`), com uma empresa que tem o resultado do mês passado fechado e o financeiro aberto:
  - os quatro casos da Review Focus 1 recusam com `PERIODO_FECHADO` no campo da data; os mesmos, num mês aberto, passam;
  - o recorrente a receber: mudar o valor de um recorrente cujo título vence no mês fechado recusa;
  - controle: a saída direta no mês fechado continua recusando;
  - a Review Focus 2.
- [ ] Rode, veja falhar pelo motivo certo, implemente, veja passar. `tsc`, `lint`, `check`; as suítes do fechamento (`m180` e vizinhas que o Grep achar), da DRE (`m182`, `m185`), de contas a receber e de lançamento direto. Relate.

### Task 2: Estorno com encargo (C148)

**Files:** `src/lib/actions/emporio-estornos.ts`; a `m192` ganha a seção do estorno.

**Agente:** `servidor-acao`. **Consome:** o que a Task 1 deixou em `guardaDoPeriodo` e no predicado.

- [ ] **Teste primeiro:** a Review Focus 3, e o estorno no mês aberto com juros passa. Leia `apurarLoja` para listar os campos que ele soma pela data da baixa e cite-os no relato.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `m192` e as suítes de estorno (Grep por `estornarBaixaAction` em `scripts/`). Relate.

### Task 3: Receita sem classificação na DRE (C149)

**Files:** `src/lib/emporio/dre.ts` (`linhaDoLancamento`, o tipo de linha, a montagem e a lacuna), a tela da DRE se ela listar linhas por nome, o manual da DRE (`partes-*.tsx`: uma frase sobre a linha nova), suíte nova `scripts/m193-emporio-receita-sem-classificacao.test.ts` (`test:m193`).

**Agente:** `servidor-acao`.

- [ ] **Teste primeiro** (`m193`): a Review Focus 4; receita de natureza `operacional` segue em "Outras receitas operacionais"; receita sem natureza também vai para a linha nova; a DRE tem 22 linhas na ordem da C149; sem receita sem classificação, a lacuna não aparece. Confira como o retrato do fechamento econômico guarda a DRE (fatos ou linhas) e diga no relato se um retrato antigo muda de leitura.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `m182`, `m185`, `m188` (a contagem de 21 vira 22; cite) e `m136` se o manual mudar. Relate.

### Task 4: Reclassificação e retrato (C150)

**Files:** `src/lib/actions/emporio-centros-de-custo.ts` (`reclassificarLancamentoAction`), `src/lib/actions/emporio-fechamentos.ts`, e a leitura do mês fechado que usa o retrato (Grep por `snapshot` em `src/lib/actions/emporio-dre.ts` e `emporio-equilibrio.ts`). A `m192` ganha as duas seções.

**Agente:** `servidor-acao`.

- [ ] **Teste primeiro:** reclassificar uma despesa paga num mês de financeiro fechado (vencendo num mês aberto) recusa; paga num mês aberto, passa. Retrato: a Review Focus 5; e, com o cálculo do retrato forçado a falhar (injete a falha pelo caminho que o código permitir sem mudar a assinatura pública; se não houver, diga), o fechamento não fica gravado.
- [ ] Rode, veja falhar, implemente, veja passar. `tsc`, `lint`, `check`, `m192`, as suítes de fechamento e de centros de custo. Relate.

### Fechamento (sessão principal)

- [ ] Juiz `prova-juiz` sonnet sobre o range da 7e, com a spec e este plano; onda única de correção.
- [ ] `test:all` destacado; dívida 5.51 (E1, E2, `moverCentroAction` e vigência, safra no fluxo); histórico; handoff.
- [ ] Sem migração: merge e push na `main` só com autorização na conversa.
