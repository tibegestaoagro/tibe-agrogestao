# Empório, ajustes do financeiro, Onda 7 (correções do juiz final) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar a frente dos ajustes do financeiro corrigindo o que o juiz final achou (dívida 5.59): Q478, Q479, a adquirente que não arquiva, o nome da forma no relatório do turno, a recusa do cheque no campo certo, a ajuda do subcentro e o texto do Manual.

**Architecture:** Sem migração. A regra da Q478 mora numa função pura em `src/lib/emporio/baixas.ts`, alimentada por um leitor novo em `emporio-caixa.ts`, e TODO chamador de `recusaDeSaldoNegativo` passa a usá-la (a assinatura muda, então o `tsc` aponta quem faltar). A Q479 é uma recusa em `editarVendaAction` mais uma linha de aviso no balcão. O resto é ajuste pontual de action, de formulário e de texto.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, suítes `tsx` em `scripts/`, roteiro Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (Q402 citada, Q448, Q451, Q454, Q478, Q479; seção 3, item 7). Dívida de origem: `docs/agents/dividas.md`, item 5.59.

## Global Constraints

- Nunca usar travessão (U+2014) em código, texto, comentário ou commit.
- Nunca escrever conteúdo com escape por heredoc no shell: usar Edit/Write.
- Regra de negócio só em `src/lib/actions/*` e `src/lib/emporio/*`; rota fina.
- Toda recusa de campo leva o 4º parâmetro `field` de `fail()`; o `<Field>` de todo nome do `ORDEM` renderiza `error=` (conferência 15).
- Dinheiro na tela e nas mensagens no formato brasileiro (`brl`, `reaisBr`).
- Suítes rodam com as URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379" npm run test:mNNN`.
- Suíte nova entra no `package.json` (o `npm run check` reprova suíte sem entrada). Próximos números livres: m217 a m221.
- Subagente NÃO commita: deixa a mudança no working tree e lista os arquivos tocados.
- `npm run check`, `npx tsc --noEmit` e `npm run lint` limpos ao fim de cada tarefa.
- Texto da Q478 (agendados): "A conta tem R$ X com os agendados e a saída é de R$ Y: o saldo com agendados ficaria em R$ Z. Confirme para seguir."
- Texto da Q479: "Esta venda foi feita no crédito em Nx. Escolha uma forma que parcele em Nx, ou ligue o parcelado da forma em Configurações."
- Ajuda do subcentro (A9, o texto que já existe em `conta-avulsa-form.tsx`): "Diz em que linha do resultado (DRE) este valor cai. Os subcentros ficam em Centros de custo."

## Review Focus

1. Pagamento agendado com recebíveis de cartão futuros que cobrem a saída: o "Com agendados" fica positivo e NÃO pede confirmação (Task 1, teste 3).
2. Pagamento de hoje com saldo de hoje suficiente, mas outro pagamento já agendado deixa o "Com agendados" negativo: pede confirmação pela base `agendados` (Task 1, teste 4).
3. A Q478 vale para todo chamador, não só o A pagar: uma transferência agendada entre contas também pede (Task 1, teste 6).
4. Editar a venda parcelada trocando o crédito por PIX segue permitido: a Q479 só recusa quando há crédito na venda nova sem o mesmo número de parcelas (Task 4, teste 3).
5. Arquivar a adquirente com forma ligada continua recusado: só a guarda das taxas antigas sai (Task 2, teste 2).

---

### Task 1: Q478, saldo negativo olhando também os agendados

**Files:**
- Modify: `src/lib/emporio/baixas.ts:24-34` (`recusaDeSaldoNegativo`)
- Modify: `src/lib/actions/emporio-caixa.ts` (leitor novo ao lado de `saldosDasContas`/`agendadosDasContas`, linhas 1532-1590; chamadores nas linhas 4135 e 4571)
- Modify: `src/lib/actions/emporio-despesas.ts:3473-3476`, `src/lib/actions/emporio-compras.ts:579-586`, `src/lib/actions/emporio-estornos.ts:328-332`, `src/lib/actions/emporio-franqueados.ts:456-462`
- Modify: `src/app/(dashboard)/emporio/_components/saldo-negativo.tsx`
- Test: `scripts/m217-emporio-saldo-negativo-com-agendados.test.ts` (modelo: `scripts/m204-emporio-saldo-com-agendados.test.ts`)

**Interfaces:**
- Produces:
  - `type SaldoParaConferir = { hoje: number; com_agendados: number }` (centavos), exportado de `baixas.ts`.
  - `recusaDeSaldoNegativo(saldo: SaldoParaConferir, valorCent: number, futuro: boolean, confirmar: boolean | undefined, campo: string): ActionResult<never> | null`.
  - `saldosParaConferir(db: TenantPrismaClient, agora?: Date): Promise<Map<string, SaldoParaConferir>>` em `emporio-caixa.ts`: `hoje` de `saldosDasContas`, `com_agendados` = `hoje` + `agendadosDasContas`. Conta ausente do mapa vale `{ hoje: 0, com_agendados: 0 }`.
  - `details` da recusa ganha `base: "hoje" | "agendados"` (aditivo; `saldo_atual` e `saldo_resultante` seguem, em reais, na base que disparou).

Regra de `recusaDeSaldoNegativo`: `confirmar === true` devolve nulo. Se `!futuro` e `hoje - valor < 0`, recusa com a mensagem que já existe e `base: "hoje"`. Senão, se `com_agendados - valor < 0`, recusa com o texto da Q478 (Global Constraints) e `base: "agendados"`, `saldo_atual = com_agendados`. Senão nulo. `futuro` = o instante gravado no movimento é `>= fimDeHojeEmBrasilia(agora)`.

Nos chamadores de compras e franqueados, a chamada hoje fica dentro de `if (saldo < pagoC)`: com a regra nova a conta bancária precisa ser conferida mesmo com o saldo de hoje suficiente. A gaveta não muda (nunca fica negativa, sem agendados).

- [ ] **Step 1: Escrever a suíte `m217` com estes casos** (conta de um tenant de teste com R$ 1.000,00 hoje; pagamento por `pagarContasAction` ou a rota `payables/pay` do A pagar):
  1. agendar R$ 800 para hoje+10 passa sem confirmação; agendar em seguida R$ 700 para hoje+12 volta 409 `SALDO_NEGATIVO_CONFIRMAR`, `field` igual ao do valor, `details.base === "agendados"`, `details.saldo_atual === 200`, `details.saldo_resultante === -500`, e a mensagem contém "com os agendados";
  2. o mesmo R$ 700 com `confirmar_saldo_negativo: true` grava;
  3. com uma parcela de cartão futura de R$ 1.000 na conta (`CardReceivable` com `effective_on` hoje+5), agendar R$ 1.500 para hoje+10 passa sem confirmação;
  4. com R$ 900 já agendados para hoje+10, pagar R$ 500 hoje volta 409 com `details.base === "agendados"`;
  5. pagar R$ 1.200 hoje sem nada agendado volta 409 com `details.base === "hoje"` e a mensagem antiga ("A conta tem R$ 1.000,00 e a saída é de R$ 1.200,00");
  6. uma transferência entre contas (`/api/v1/emporio/cash/transfers`) de R$ 1.100 com `occurred_on` hoje+3 volta 409 com `details.base === "agendados"`.
  Adicionar `"test:m217": "tsx scripts/m217-emporio-saldo-negativo-com-agendados.test.ts"` ao `package.json`.

- [ ] **Step 2: Rodar e ver falhar** os casos 1, 4 e 6 (hoje passam sem recusa). Run: `DATABASE_URL=... REDIS_URL=... npm run test:m217`.

- [ ] **Step 3: Implementar** `SaldoParaConferir`, a nova `recusaDeSaldoNegativo`, `saldosParaConferir`, e trocar os seis chamadores. Cada chamador já tem o instante da baixa à mão (`data.instante(...)`, `pagoEm`, `occurred_at`): é dele que sai `futuro`.

- [ ] **Step 4: `saldo-negativo.tsx`:** `SaldoNegativo` ganha `base: "hoje" | "agendados"` (ausente vale `"hoje"`). Com `"agendados"`, o aviso diz "Saldo com agendados X. Depois deste {pagamento}: Y. O saldo com agendados vai ficar negativo." Com `"hoje"`, o texto de hoje não muda.

- [ ] **Step 5: Rodar `m217` verde, e as suítes que já cobrem a Q402:** m82, m83, m98, m100, m107, m113, m127, m140, m143, m145, m147, m153, m154, m161, m204. Uma suíte antiga que passe a receber 409 só porque tinha agendado no mesmo tenant é efeito esperado da Q478: ajustar o caso e dizer qual no relato.

---

### Task 2: arquivar a adquirente com taxa antiga vigente

**Files:**
- Modify: `src/lib/actions/emporio-cartoes.ts:302,367-375,405` (remover `exigirSemTaxaVigente` e as duas chamadas; `exigirSemFormaLigada` fica)
- Delete: `src/app/(dashboard)/emporio/configuracoes/_components/taxa-cartao-form.tsx` (ninguém importa)
- Modify: `src/app/(public)/docs/api/endpoints.ts` e o Manual, onde disserem que arquivar exige encerrar as taxas (procurar "encerr" perto de adquirente; se não houver, nada a mudar)
- Test: `scripts/m218-emporio-adquirente-arquiva.test.ts`

**Interfaces:** nenhuma nova. O comentário em cima de `exigirSemFormaLigada` continua verdadeiro.

- [ ] **Step 1: Suíte `m218`:**
  1. adquirente com uma `CardFeeRate` vigente (`valid_to` nulo) e nenhuma forma ligada: arquivar pela rota de adquirentes devolve 200 e `archived_at` preenchido; a taxa continua no banco, sem mudança;
  2. adquirente com forma ligada (`EmporioPaymentMethod` `enabled: true`) continua recusada como hoje;
  3. a venda pelo caminho antigo (sem `payment_method_id`) com essa adquirente arquivada recusa com "A adquirente X está arquivada: escolha outra." (a mensagem que já existe em `emporio-vendas.ts`).
  Entrada `test:m218` no `package.json`.
- [ ] **Step 2: Ver o caso 1 falhar** (hoje: 409 "Encerre as taxas desta adquirente antes de arquivar.").
- [ ] **Step 3: Remover a guarda e o arquivo morto.** Conferir com `grep -rn "taxa-cartao-form\|exigirSemTaxaVigente" src` que não sobra nada.
- [ ] **Step 4: `m218` verde, mais `test:m209` e `test:m211`.**

---

### Task 3: o relatório do turno com o nome da forma

**Files:**
- Modify: `src/lib/actions/emporio-relatorio-turno.ts:79-90`
- Test: `scripts/m219-emporio-relatorio-turno-formas.test.ts`

Agrupar por `["kind", "payment_method_id"]`. Linha com `payment_method_id` usa o `name` da `EmporioPaymentMethod` (uma leitura só, por `id in`), e soma as linhas da mesma forma mesmo que o `kind` varie (crédito à vista e parcelado da mesma forma viram uma linha). Linha sem forma segue o rótulo de hoje (`FORMA_ROTULO`, a troca com o texto próprio). Ordem: primeiro as formas sem `payment_method_id` na ordem de hoje, depois as formas pelo nome.

- [ ] **Step 1: Suíte `m219`:** num turno com uma venda em dinheiro de R$ 10, uma pela forma "Mercado Livre" (tipo outro) de R$ 20 e duas pela forma "Maquininha crédito" (uma 1x de R$ 30, uma 3x de R$ 60), `vendas_por_forma` é exatamente `[{forma:"Dinheiro",valor:10},{forma:"Maquininha crédito",valor:90},{forma:"Mercado Livre",valor:20}]`, e nenhuma linha se chama "Crédito" nem "Parcelado". Entrada no `package.json`.
- [ ] **Step 2: Ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: `m219` verde, mais a suíte que já cobre o relatório do turno** (`grep -ln "lerRelatorioDoTurno\|relatorio" scripts/m*.test.ts`).

---

### Task 4: Q479, editar a venda parcelada antiga

**Files:**
- Modify: `src/lib/actions/emporio-vendas.ts` (`editarVendaAction`, linhas 2576-2670, depois do `prep.ok`)
- Modify: o balcão em modo edição (`src/app/(dashboard)/emporio/_components/balcao.tsx`, onde usa `inicialDaVenda`) e, se precisar, `venda-estado.ts`
- Test: `scripts/m220-emporio-editar-venda-parcelada.test.ts` (modelo: `scripts/m210-emporio-venda-com-forma.test.ts`)

Regra no servidor: leia os pagamentos da venda antiga com `kind: "credito_parcelado"` (cada um com `installments`). Se houver algum, e se a venda nova tiver ao menos um pagamento de crédito (`credito_vista` ou `credito_parcelado`, como sai do preparo), e nenhum desses pagamentos tiver o mesmo número de parcelas de um parcelado da antiga, recuse 422 `VALIDATION_ERROR` com o texto da Q479 (Global Constraints, N = parcelas do primeiro parcelado da antiga) e `field: "payments"`. Venda nova sem crédito (PIX, dinheiro, fiado) passa.

Na tela: em modo edição, se a venda original tem pagamento `credito_parcelado`, a seção de pagamento mostra, acima das linhas, o texto "Venda original: crédito em Nx." (um por parcelado, separados por vírgula). Sem parcelado na original, nada aparece.

- [ ] **Step 1: Suíte `m220`:** venda original em crédito parcelado 3x por uma forma com parcelado ligado; depois a forma tem o parcelado desligado.
  1. editar com a mesma forma em 1x volta 422, `field === "payments"`, mensagem igual ao texto da Q479 com N = 3, e a venda original continua ativa (nada cancelado);
  2. editar com uma forma que parcela, em 3x, grava e a nova venda tem `installments === 3`;
  3. editar trocando o crédito por PIX grava;
  4. editar uma venda original sem parcelado, em crédito 1x, grava como hoje.
  Entrada no `package.json`.
- [ ] **Step 2: Ver o caso 1 falhar** (hoje grava em 1x).
- [ ] **Step 3: Implementar a recusa e a linha de aviso.**
- [ ] **Step 4: `m220` verde, mais `test:m210` e a suíte de edição de venda** (`grep -ln "editarVendaAction\|/edit" scripts/m*.test.ts`).

---

### Task 5: a recusa do cheque no campo do cheque

**Files:**
- Modify: `src/lib/actions/emporio-caixa.ts:1018` (`lerChequeDaLinha`: o `field` passa de `"linhas"` para `"check"`; a recusa "O cheque precisa do cliente que o entregou" segue em `"linhas"`)
- Modify: `src/app/(dashboard)/emporio/_components/cheque-campos.tsx` (`CamposDoCheque` aceita o `id` e o `aria` do primeiro campo, vindos de um `<Field>` que o envolve)
- Modify: `src/app/(dashboard)/emporio/_components/receber-titulos-form.tsx` (`"check"` no `ORDEM`, logo depois de `"method"`; o bloco do cheque dentro de `<Field label="Cheque" id={err.idDe("check")} error={err.erros.check}>`; o `aoMudar` limpa `"check"`)
- Modify: `src/app/(dashboard)/emporio/_components/receber-fiado-form.tsx` (o mesmo, no bloco do cheque principal; as linhas extras seguem limpando `"linhas"`)
- Test: `scripts/m221-emporio-cheque-no-campo.test.ts`

- [ ] **Step 1: Suíte `m221`:** receber por título com `method: "cheque"` e `holder_document` com dígito errado volta 422 com `field === "check"`; com o devedor sem cliente segue `field === "linhas"`. Entrada no `package.json`.
- [ ] **Step 2: Ver falhar.**
- [ ] **Step 3: Implementar servidor e os dois formulários.** Conferir que nenhuma suíte espera `"linhas"` para recusa de cheque: `grep -rn "linhas" scripts/m*.test.ts | grep -i cheque`, e ajustar as que esperarem.
- [ ] **Step 4: `m221` verde, as suítes ajustadas verdes, `npm run check` (conferência 15) limpo.**

---

### Task 6: a ajuda do subcentro e o texto do Manual

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/lancamento-direto-form.tsx:305-310` e `conta-a-receber-form.tsx:288` (o `hint` da A9, texto nas Global Constraints)
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-4.tsx:89` ("cancelar conta" vira "arquivar conta", Q458) e `partes-tarefa-2.tsx:719` (tirar "com a bandeira": venda nova não tem bandeira, Q465)
- Modify: o Manual onde descreve a confirmação de saldo negativo (procurar "negativ" em `src/app/(dashboard)/manual/_conteudo/`): acrescentar que o sistema também pede quando o saldo com agendados ficaria negativo (Q478)
- Modify: o Manual onde descreve editar venda (procurar "Editar venda"): uma frase sobre a Q479

- [ ] **Step 1: Fazer as trocas.**
- [ ] **Step 2: Conferir** que `grep -rn "cancelar conta\|com a bandeira" "src/app/(dashboard)/manual/_conteudo/"` não devolve nada, que os dois formulários têm o `hint`, e que `npm run check` e as suítes de busca do Manual (`test:m216`, `test:m214`) seguem verdes.

---

### Task 7: o roteiro de navegador da onda

**Files:**
- Create: `scripts/navegador/emporio-onda7.py` e `scripts/_cenario-emporio-onda7.ts` (tenant próprio, prefixo `o7-`; modelo: `scripts/navegador/emporio-arquivar-e-agendados.py` e o cenário dele)

Confere, com textos e valores exatos:
1. A pagar: agendar um pagamento que deixa o "Com agendados" negativo mostra "Saldo com agendados" e "O saldo com agendados vai ficar negativo", e o botão "Confirmar mesmo assim" grava;
2. Configurações: arquivar a adquirente com taxa antiga vigente e sem forma ligada some da lista de ativas;
3. Lançamento direto: o campo do subcentro mostra a ajuda da A9;
4. A receber por título, cheque com CPF errado: a mensagem aparece dentro do bloco "Cheque" e o foco vai para o primeiro campo do cheque;
5. Editar a venda parcelada: aparece "Venda original: crédito em 3x." e, com a forma sem parcelado, a recusa da Q479 aparece no pagamento.

- [ ] **Step 1: Escrever cenário e roteiro.**
- [ ] **Step 2: Rodar** `npm run navegador -- emporio-onda7` com o `next dev` de pé (no Chrome de testes, porta 9333): saída 0.
- [ ] **Step 3: Provar nos dois sentidos:** desfazer a Q478 em `baixas.ts` (voltar a só comparar `hoje`), ver o confere 1 reprovar, restaurar.
- [ ] **Step 4: Rodar de novo** os roteiros vizinhos: `emporio-arquivar-e-agendados`, `emporio-formas-de-pagamento`, `emporio-caixa-abas`.
