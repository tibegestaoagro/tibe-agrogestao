# Ajustes do financeiro, Onda 1: o que não dependia de decisão

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** atender os itens A1 a A6, A8 e A9 da spec, que a equipe financeira da Agromax pediu em 07/12: receber em qualquer conta e em cheque pela tela por título, pagar com data futura, extrato focado e com o nome de quem pagou ou recebeu, estorno fácil de achar, filtro de empresa e ajuda no subcentro.

**Architecture:** o recebimento por linhas ganha o meio `transferencia`, para qualquer conta ativa da empresa da loja, e linhas que dividem um cheque só. O pagamento aceita data até 31 dias à frente, desde que saia de conta bancária. O extrato de um lugar passa a levar a contraparte e ganha uma página própria. O restante é tela e Manual.

**Tech Stack:** Next.js 16, Prisma 7, Postgres, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (§1, itens A1 a A9; §3, Onda 1).

## Decisões do controller (C151 a C158)

- **C151 (A1).** Meio novo `transferencia` em `receberPorLinhas` (`src/lib/actions/emporio-caixa.ts`, validação perto da linha 1072):
  - a linha exige `bank_account_id`, e a conta precisa estar ativa (`archived_at` nulo);
  - qualquer tipo de conta serve, sem a exigência de `receives_pix` nem de `contaPixDisponivelParaLoja`;
  - a mesma empresa continua obrigatória, pelo `exigirMesmaEmpresa` que já existe;
  - grava `FinancialPayment.method = "transferencia"`, que já existe em `PaymentMethod`;
  - não passa por gaveta nem turno, como o PIX;
  - aceita a data da baixa nas mesmas condições do PIX (papel `dinheiro`, janela de `lerDataDaBaixa`);
  - recusa sem conta: "Escolha a conta onde o dinheiro entrou." (422, `linhas`);
  - rótulo na tela, no Histórico e no extrato: "Transferência ou depósito".
- **C152 (A2).** Hoje a tela por título manda uma linha por título, e uma linha `cheque` cria um `EmporioCheck`: marcar três títulos e pagar com um cheque criaria três cheques. Campo novo e aditivo por linha, `check_key` (texto):
  - linhas `cheque` com o mesmo `check_key` dividem um cheque só, criado uma vez, com `amount` igual à soma das linhas;
  - todas precisam do mesmo cliente (R1) e dos mesmos dados de cheque;
  - se o cliente for diferente: "Um cheque é de um cliente só: marque títulos do mesmo cliente para receber em cheque." (422, `linhas`);
  - sem `check_key`, o comportamento de hoje continua igual.
- **C153 (A1, A2, telas).** "Como pagaram", na tela por título (`receber-titulos-form.tsx`), fica com as opções abaixo:
  - **Dinheiro**, só quem tem `vendedor_da_loja`, como hoje;
  - **PIX**, como hoje;
  - **Transferência ou depósito**, com o seletor "Conta onde entrou" listando todas as contas ativas da empresa da loja;
  - **Cheque**, com `CamposDoCheque` (`cheque-campos.tsx`), uma vez para o recebimento, e todas as linhas com o mesmo `check_key`.

  A vista "Por cliente" (`receber-fiado-form.tsx`) também ganha "Transferência ou depósito". O em lote fica de fora e vai para a dívida 5.52.
- **C154 (A3).** `pagarDespesasAction` (`emporio-despesas.ts`, ~3609) e a conta avulsa já paga (~3973) aceitam data até `JANELA_DA_BAIXA_DIAS` (31) à frente, por `lerDataDaBaixa`. O passado continua sem limite, como hoje.
  - A data futura só vale quando todas as origens são conta bancária. Com gaveta, gerência ou só cheque: "Pagamento com data futura sai só de conta bancária." (422, `paid_at`).
  - Passa de 31 dias: a frase de `lerDataDaBaixa` (422, `paid_at`).
  - A conta fica paga na hora e o movimento entra como agendado. O saldo e a projeção já tratam movimento futuro: a projeção soma os `agendados` em `emporio-projecao.ts:139`.
  - Tela (`pagar-contas-form.tsx:774` e o form da avulsa): `max` = hoje + 31.
  - "Pago no período" marca com o selo "Agendado" a linha com `paid_on` depois de hoje, como a ficha do cliente já faz.
- **C155 (A5).** `ExtratoLinhaView` (`emporio-financeiro.ts:202`) ganha `counterparty: string | null`, aditivo, pelo `contraparteDoMovimento` que o consolidado já usa. A tela simples, o CSV (`/api/v1/emporio/finance/statement?format=csv`) e a folha A4 (`/emporio/imprimir/relatorio/extrato`) mostram a contraparte. Na tela: "Conta paga · Fornecedor X".
- **C156 (A4).** Página nova `/emporio/caixa/extrato` (`src/app/(dashboard)/emporio/caixa/extrato/page.tsx`):
  - recebe os mesmos parâmetros (`lugar`, `de`, `ate`) e as mesmas permissões que o extrato tem hoje dentro do Caixa;
  - mostra só o extrato daquele lugar: cabeçalho com o nome da conta, o período, as ações de imprimir e planilha, e "Voltar ao Caixa";
  - o "Ver extrato" de `financeiro-extrato.tsx:121` aponta para ela;
  - `/emporio/caixa?lugar=...` redireciona para ela com os mesmos parâmetros, para links antigos e favoritos;
  - o "juntar lugares" (consolidado) também passa a abrir nela.
- **C157 (A6).**
  - `ParteDoManual`, em `manual/_conteudo/indice.ts`, ganha `palavras?: string[]`.
  - A busca vira a função pura `partesQueBatem(termo, partes)`, exportada do próprio `indice.ts`, que olha título, resumo e palavras. `busca-de-partes.tsx` passa a usá-la.
  - Palavras mínimas:
    - `a-pagar`: "estorno", "estornar", "desfazer pagamento", "pagamento errado";
    - `fiado`: "estorno", "estornar recebimento", "desfazer recebimento";
    - `caixa`: "extrato", "estornar transferência";
    - `centros-de-custo`: "subcentro".
  - Em "Pago no período" (`pagos-lista.tsx`), o nome da conta vira link para `/emporio/financeiro/lancamentos/<entry_id>`, onde está o "Estornar". Em "Recebido no período" (`recebidos-lista.tsx`), o cliente vira link para a ficha, onde está o "Estornar" do recebimento.
- **C158 (A8, A9).**
  - O A pagar e o A receber ganham o `EmpresaFiltro` (parâmetro `empresa`), como o Caixa (`caixa/page.tsx:235`).
  - O recorte é a lista de lojas da empresa, cruzada com as lojas visíveis. Ele vai em `FiltroDeContasAPagar.lojas` (`emporio-despesas.ts:2514`), que já existe. As listas do A receber ganham o mesmo `lojas`, aditivo, se ainda não tiverem.
  - O seletor de loja do topo continua; empresa e loja juntas valem como interseção.
  - Todo `<Field label="Subcentro">` (3 hoje) ganha o `hint`: "Diz em que linha do resultado (DRE) este valor cai. Os subcentros ficam em Centros de custo."

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado;
  - saldo nunca gravado;
  - regra em `src/lib/actions`, nunca na rota;
  - nada de travessão;
  - nada de heredoc com escape.
- **Sem migração.** `transferencia` já existe em `PaymentMethod`, e `check_key` não se grava. Se uma tarefa achar que precisa de migração, para e relata.
- Toda recusa nova tem `field` e é em português. Toda escrita de dinheiro passa pela guarda do período, como hoje: a conferência 22 do `npm run check` continua verde.
- `npm run check` com 0 falhas. Isso inclui:
  - a conferência 15: todo campo do `ORDEM` com `error=` no `<Field>`;
  - a 16: dinheiro no formato brasileiro;
  - a 19: `registrarNoHistorico` nas escritas.
- Nenhuma asserção de suíte existente muda. A única exceção esperada é a mensagem "Escolha o meio de cada linha: dinheiro, PIX ou cheque.", que passa a citar a transferência; o relato cita a suíte que mudou.
- Subagentes nunca usam `run_in_background`. As URLs locais vão inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`. Ninguém toca o Neon nem a conta Da Mata.
- Suítes novas: `test:m194` a `test:m198`, cada uma com a entrada no `package.json`.

## Review Focus

1. **Um cheque para vários títulos:** três títulos do mesmo cliente, um cheque de R$ 300 que os cobre. Nasce UM `EmporioCheck` de R$ 300, e os três títulos ficam quitados. Com títulos de dois clientes, a tela não oferece cheque, e o servidor recusa (Task 1, Task 2).
2. **Transferência para conta de outra empresa:** a conta é de outra empresa do grupo, e o servidor recusa pelo `exigirMesmaEmpresa`. Conta arquivada também recusa (Task 1).
3. **Pagamento futuro saindo da gaveta:** recusa com "Pagamento com data futura sai só de conta bancária.". O mesmo pagamento saindo da conta, com data de amanhã, fica fora do saldo de hoje e entra no de amanhã (Task 3).
4. **Extrato sem contraparte:** transferência, sangria e ajuste não têm cliente nem fornecedor. Nesse caso a linha mostra só a descrição, sem "·" sobrando, e o CSV deixa a coluna vazia (Task 4).
5. **Link antigo do extrato:** `/emporio/caixa?lugar=conta:<id>&de=...&ate=...` abre a página nova com o mesmo recorte (Task 5).

---

### Task 1: Recebimento por transferência e cheque dividido entre linhas (C151, C152)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-caixa.ts` (`receberPorLinhas` e o tipo `Lida`)
- Modify: `src/app/api/v1/emporio/settlements/route.ts` (`check_key` no Zod da linha)
- Modify: `src/lib/emporio/titulos-a-receber.ts` (`montarLinhasDeRecebimento`)
- Test: `scripts/m194-emporio-receber-transferencia-e-cheque.test.ts` (`test:m194`)

**Interfaces:**
- Produces:
  - `method: "transferencia"` aceito na linha;
  - `check_key?: string` na linha;
  - `montarLinhasDeRecebimento(titulos, { method: "dinheiro" | "pix" | "transferencia" | "cheque"; bank_account_id?: string | null; check?: ChequeDaApi; discount_reason?: string })`. Com `method === "transferencia"` manda `bank_account_id`. Com `"cheque"` manda `check` e o mesmo `check_key` em todas as linhas.

- [ ] **Teste primeiro (`m194`)**, chamando a rota `POST /api/v1/emporio/settlements` com `kind: "receber"`:
  - transferência para uma conta com `receives_pix = false` da mesma empresa: 200, a baixa tem `method = "transferencia"`, e o movimento entra nessa conta, sem gaveta;
  - transferência sem `bank_account_id`: 422 com "Escolha a conta onde o dinheiro entrou." em `linhas`;
  - transferência para conta de outra empresa: recusa, com o código que `exigirMesmaEmpresa` devolve hoje;
  - transferência para conta arquivada: 422;
  - três títulos do mesmo cliente, três linhas `cheque` com o mesmo `check_key`, de 100, 100 e 100: um `EmporioCheck` só, de 300, e os três títulos quitados;
  - duas linhas `cheque` com o mesmo `check_key` e clientes diferentes: 422 com a frase da C152;
  - duas linhas `cheque` sem `check_key`: dois cheques, como hoje;
  - `montarLinhasDeRecebimento` com transferência traz `bank_account_id` em toda linha; com cheque, traz o mesmo `check_key` e o mesmo `check` em toda linha;
  - isolamento: a conta de outro tenant devolve 404 ou 422 sem vazar o nome dela.
- [ ] Rodar `npm run test:m194` com as URLs locais inline. Esperado: falha.
- [ ] Implementar a C151 e a C152. O resumo do Histórico (~1385) passa a dizer "transferência" para o meio novo.
- [ ] Rodar `test:m194` e as suítes do recebimento que já existem: `grep -l "receberPorLinhas\|settlements" scripts/m*.test.ts`. Esperado: tudo verde. A única asserção que pode mudar é a da mensagem do meio.
- [ ] Commit (pela sessão principal): `Empório: receber por transferência em qualquer conta da empresa e um cheque para vários títulos`.

### Task 2: A tela por título e a vista por cliente com os meios novos (C153)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/receber-titulos-form.tsx`
- Modify: `src/app/(dashboard)/emporio/_components/receber-fiado-form.tsx`
- Modify: `src/app/(dashboard)/emporio/_components/fiado-por-titulo.tsx`: o aviso da linha 158, que manda usar "Por cliente" para vários meios, passa a falar só de mais de um meio no mesmo recebimento.

**Interfaces:**
- Consumes: Task 1 (`montarLinhasDeRecebimento` com transferência e cheque).
- Lista de contas: a rota que já lista as contas bancárias, filtrando pela empresa da loja escolhida. Se a rota não aceitar o filtro, ela ganha `establishment_id`, aditivo, e isso volta para a Task 1 como pedido.

- [ ] Opções de "Como pagaram" conforme a C153. Cheque só aparece quando todos os títulos marcados são do mesmo cliente; com clientes diferentes, a opção fica desabilitada e o texto diz por quê.
- [ ] Seletor "Conta onde entrou" com todas as contas ativas da empresa da loja, com a data da baixa nas mesmas condições do PIX. `CamposDoCheque` uma vez, com o valor do cheque igual ao total marcado.
- [ ] Na vista por cliente, a opção "Transferência ou depósito" entra no tipo `Extra.forma`, com a mesma conta.
- [ ] `npx tsc --noEmit` e `npm run check`, com 0 falhas.
- [ ] Commit: `Empório: receber por título em qualquer conta e em cheque`.

### Task 3: Pagamento com data futura (C154)

**Agente:** `servidor-acao`, que também ajusta o `max` das duas telas e o selo.

**Files:**
- Modify: `src/lib/actions/emporio-despesas.ts` (~3609 e ~3973)
- Modify: `src/app/(dashboard)/emporio/_components/pagar-contas-form.tsx:774`
- Modify: `src/app/(dashboard)/emporio/_components/conta-avulsa-form.tsx` (o campo da data do pagamento)
- Modify: `src/app/(dashboard)/emporio/_components/pagos-lista.tsx` (o selo "Agendado")
- Test: `scripts/m195-emporio-pagar-data-futura.test.ts` (`test:m195`)

- [ ] **Teste primeiro (`m195`):**
  - pagar uma conta saindo de conta bancária com `paid_at` igual a amanhã: 200;
  - a conta sai do A pagar em aberto, e o saldo de hoje dessa conta não muda;
  - o mesmo pagamento com data de hoje + 32: 422 em `paid_at`;
  - saindo da gaveta, com data de amanhã: 422 com "Pagamento com data futura sai só de conta bancária." em `paid_at`;
  - conta avulsa já paga, com data de amanhã e saindo da conta: 200; com hoje + 32: 422;
  - data passada continua aceita, sem limite novo.
- [ ] Rodar o teste e ver falhar. Implementar. Rodar `m195` e as suítes do pagar: `grep -l "pagarDespesas\|kind: \"pagar\"" scripts/m*.test.ts`.
- [ ] Commit: `Empório: pagar com data até 31 dias à frente, saindo da conta bancária`.

### Task 4: Contraparte no extrato de um lugar (C155)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-financeiro.ts` (`ExtratoLinhaView` e quem a monta)
- Modify: o CSV de `src/app/api/v1/emporio/finance/statement/` e a folha `src/app/(dashboard)/emporio/imprimir/relatorio/extrato/`
- Test: `scripts/m196-emporio-extrato-contraparte.test.ts` (`test:m196`)

**Interfaces:**
- Produces: `ExtratoLinhaView.counterparty: string | null`.

- [ ] **Teste primeiro (`m196`):**
  - pagar uma conta de um fornecedor "Fornecedor Teste": a linha do extrato da conta traz `counterparty = "Fornecedor Teste"`, e a coluna existe no CSV;
  - receber o fiado de um cliente: o nome do cliente aparece;
  - uma transferência entre contas: `counterparty = null`, e a célula do CSV fica vazia;
  - isolamento: o extrato de outro tenant não lista nada.
- [ ] Implementar com `contraparteDoMovimento` (`emporio-financeiro.ts:305`), sem consulta nova por linha.
- [ ] Commit: `Empório: extrato de uma conta com o nome do fornecedor ou do cliente`.

### Task 5: Extrato em página própria (C156)

**Agente:** `tela-pagina`.

**Files:**
- Create: `src/app/(dashboard)/emporio/caixa/extrato/page.tsx`
- Modify: `src/app/(dashboard)/emporio/_components/financeiro-extrato.tsx` (o link e a contraparte da Task 4)
- Modify: `src/app/(dashboard)/emporio/_components/caixa-posicoes.tsx` e `src/app/(dashboard)/emporio/caixa/page.tsx` (o redirecionamento do `?lugar=`)
- Modify: os roteiros que abrem o extrato pelo `?lugar=`: `grep -l "lugar=" scripts/navegador/*.py`

**Interfaces:**
- Consumes: Task 4 (`counterparty`).

- [ ] Página conforme a C156, com o título no cabeçalho padrão do Empório. Isso é a conferência 20 do `npm run check`.
- [ ] A linha mostra "Descrição · Contraparte" quando há contraparte, e só a descrição quando não há.
- [ ] Os roteiros que abriam o extrato continuam verdes: `npm run navegador -- <roteiro>`, com o `npm run dev` de pé, para cada um que o grep achar.
- [ ] Commit: `Empório: extrato abre em página própria, focada na conta`.

### Task 6: Filtro de empresa no A pagar e no A receber (C158, A8)

**Agente:** `servidor-acao` para o `lojas` do A receber, se faltar; `tela-pagina` para as páginas.

**Files:**
- Modify: `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`, `src/app/(dashboard)/emporio/financeiro/receber/page.tsx`
- Modify, se faltar o recorte: as actions de lista do A receber (`src/lib/actions/emporio-receber.ts` e afins)
- Test: `scripts/m197-emporio-pagar-receber-por-empresa.test.ts` (`test:m197`)

- [ ] **Teste primeiro (`m197`):** duas empresas, cada uma com uma loja e uma conta a pagar e uma a receber. Com o recorte de lojas da empresa A, a lista do A pagar e as do A receber (em aberto e pago ou recebido) só trazem as da empresa A.
- [ ] Ligar o `EmpresaFiltro` nas duas páginas, com interseção com a loja do topo.
- [ ] Commit: `Empório: A pagar e A receber filtram por empresa`.

### Task 7: Estorno achável, ajuda do subcentro e Manual (C157, C158 A9)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/manual/_conteudo/indice.ts` (`palavras` e `partesQueBatem`)
- Modify: `src/app/(dashboard)/manual/_components/busca-de-partes.tsx`
- Modify: `src/app/(dashboard)/emporio/_components/pagos-lista.tsx` e `recebidos-lista.tsx` (os links)
- Modify: os 3 `<Field label="Subcentro">` (`grep -rn 'label="Subcentro"' src`)
- Modify: as partes do Manual de receber por título, pagar e extrato (`manual/_conteudo/partes-tarefa-2.tsx` e `partes-tarefa-4.tsx`): transferência e cheque no receber por título, data futura no pagar, extrato em página própria com o nome
- Test: `scripts/m198-emporio-busca-do-manual.test.ts` (`test:m198`)

**Interfaces:**
- Produces: `partesQueBatem(termo: string, partes: ParteDoManual[]): ParteDoManual[]`.

- [ ] **Teste primeiro (`m198`):**
  - `partesQueBatem("estorno", PARTES_DO_EMPORIO)` traz `a-pagar` e `fiado`;
  - "ESTORNAR", com acento ou sem acento, traz as mesmas;
  - "subcentro" traz `centros-de-custo`;
  - termo vazio traz todas;
  - "xyzw" não traz nenhuma.
- [ ] Implementar. Os links das listas abrem o detalhe e a ficha.
- [ ] `npm run check`. A conferência 3 cobre os caminhos citados no texto do Manual.
- [ ] Commit: `Manual e A pagar: estorno fácil de achar e o subcentro explicado no campo`.

### Task 8: Prova viva e figuras

**Agente:** `prova-viva`.

**Files:**
- Create: `scripts/navegador/emporio-ajustes-financeiro.py`
- Refazer as figuras do Manual que mostram as telas mudadas, com `FIGURAS=<ids>` no `manual-emporio`.

- [ ] O roteiro abre, com a sessão do dono no seed local:
  - o receber por título com transferência para uma conta sem PIX e com cheque de dois títulos do mesmo cliente;
  - o pagar com data de amanhã saindo da conta;
  - o extrato pela página nova, com o nome do fornecedor na linha;
  - o link antigo `?lugar=`;
  - a busca "estorno" no Manual;
  - o filtro de empresa no A pagar.

  Cada passo tem um `confere`. Ele nasce provado nos dois sentidos: reprova com a opção "Transferência ou depósito" escondida.
- [ ] Rodar `emporio-titulos-e-previsao`, `emporio-centros-e-titulos` e `emporio-caixa-vendas`, que já existem. Esperado: verdes.
- [ ] Commit: `Roteiro: ajustes do financeiro, Onda 1`.

## Encerramento

`npm run test:all` com as URLs locais. A dívida 5.52 recebe o que ficou de fora: o em lote sem transferência e qualquer achado parqueado. O juiz (`prova-juiz`, sonnet) julga o range da onda. Depois vêm o handoff e o pedido de merge ao usuário.
