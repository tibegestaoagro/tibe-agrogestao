# Empório, ajustes de 29/12, plano 2 (função Administrativo): plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** criar a função "Administrativo" do Meu Empório: vende, faz orçamento, dá entrada em notas e compras, lança contas a pagar, consulta o fiado e opera o próprio turno de caixa, em todas as lojas; não paga conta e não vê saldo de loja, de banco nem da gerência.

**Architecture:** um valor novo no enum `EmporioRole` e uma lista fechada em `pode()` (`src/lib/emporio/papel.ts`): as ações do Fiscal, mais vender, faturar e ver caixa e fiado, mais as chaves marcadas para a pessoa. Dois predicados novos carregam as duas regras que não cabem em `pode()`: `lancaSemPagar` (Fiscal e Administrativo: quem dá entrada não paga e só mexe no que lançou) e `soOProprioTurno` (só o Administrativo: as leituras do caixa devolvem número só do turno que ele abriu). A prova segue o molde do Fiscal: matriz de toda rota `GET` conferida contra o disco e por HTTP, e as escritas uma a uma em suíte.

**Tech Stack:** Next.js 16, TypeScript, Prisma 7, PostgreSQL. Suítes em `scripts/mNNN-*.test.ts` (tsx, banco local). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-29-emporio-ajustes-29-12-design.md`, seção 9 (Q624 a Q631), com as seções 3 e 13. O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence. A seção 10 (segmento) é do plano 3.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write). Regra de negócio em `src/lib/actions/*`. Ordem action, rota, tela.
- **Migração no Neon, merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` lido na hora.
- **Este plano tem uma migração** (`20261229120000_emporio_administrativo`), só aditiva. Ela vai ao Neon antes do push da `main` (invariante 3).
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. `docs/ajustes-29122026/` fica fora do git.
- Branch de trabalho: `emporio-administrativo`.
- Suítes novas: `m283`, `m284`, `m285` e `m286`, cada uma com `process.exit` no fim e o texto impresso dizendo "Módulo 39". **O `package.json` é da sessão principal** (T9). O subagente roda a suíte com `npx tsx scripts/<arquivo>` e as duas URLs inline.
- **Regra de ouro (a mesma do Fiscal):** a exigência de hoje nunca é trocada, só ganha alternativa ou predicado. Dono, Gerente geral, Financeiro, Gestor, Vendedor, Caixa e Fiscal respondem como respondiam antes em toda action e em toda rota. `m275`, `m279` e `npm run fiscal:matriz` seguem verdes.
- Textos exatos entre aspas neste plano são para usar como estão.
- Tela é do `tela-pagina`; action e rota, do `servidor-acao`; schema, do `servidor-dados`. Token semântico de cor, nunca cor crua.
- Modelos: implementação e revisão em Sonnet, exploração em Haiku, juiz final em Opus sobre o range inteiro.
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, só o que o código não mostra, com o código da decisão).
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar, encerrar o Chrome de testes.
- Contenção (pedido do usuário em 29/12): ao achar a causa de um erro, levar junto o que impede a pessoa da loja de repeti-lo pela tela.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano. Cada uma segue da spec, mas a escolha fina é minha.

- **D1, saldo de gaveta (Q628).** O Administrativo recebe o saldo de um caixa só enquanto o turno aberto nele é dele. Caixa fechado e caixa de outra pessoa chegam com `saldo: null`, na tela e na rota. Sem isso, a soma das gavetas fechadas de todas as lojas seria o saldo das lojas.
- **D2, abertura às cegas (decorre da D1).** Ao abrir um caixa, o Administrativo não vê "O sistema espera R$ X": conta o troco, digita, e o servidor aponta a diferença sem dizer o valor esperado. Depois de aberto, o turno é dele e o saldo aparece.
- **D3, cheques e boletos.** A aba "A receber" do Caixa (carteira de cheques e boletos) fica como a do Vendedor. A spec fecha saldo de loja, conta bancária, dinheiro da gerência e caixa de outra pessoa; cheque e boleto são títulos do fiado, que ele consulta. A chave "Depositar cheque" continua valendo.
- **D4, abas do Caixa.** Ele vê Gavetas, A receber e Movimentos (só os do turno dele). Não vê Contas nem Transferências: tirar dinheiro da gaveta é pela sangria e pela passagem entre gavetas, no próprio turno.
- **D5, Início e Meu Dia.** Vendas de hoje e do mês como o Vendedor e o Fiscal já veem (ele abre a lista de Vendas de todas as lojas). Nenhum item "Pagar fulano" no Meu Dia, porque ele não paga.
- **D6, contatos da fazenda.** As rotas `/api/v1/contacts` ficam fechadas a ele, como ao Fiscal. As telas do Empório usam `emporio/customers` e não dependem delas (conferido: nenhuma action do Empório importa `contacts.ts`).
- **D7, as oito chaves (Q626).** Todas aparecem e valem. Compra, nota e cadastro de produto já vêm com a função (pela ação `entrada_fiscal`); as chaves "Lançar compra" e "Cadastrar e editar produto" continuam úteis porque liberam o cadastro de máquinas e a conversão de unidade. A tela Equipe diz isso.
- **D8, canal do aviso (Q630).** `notify` com urgência `digest`: push primeiro, WhatsApp se não houver push, sem email. O aviso de aprovação usa `conversa` (só WhatsApp) mais email, e a spec pede push e nada de email.

## Review Focus

Entradas que a spec implica e que mais provavelmente mordem. Cada uma tem a prova na tarefa dona.

1. **Saldo que vaza por outro caminho.** Página de servidor que entrega `saldo` a componente de cliente (Fiado, ficha da venda, balcão), e frase de recusa que cita valor (reforço maior que o da gerência, contagem que não bate). A resposta inteira do Administrativo, serializada, não contém nenhum saldo do cenário (T4, `m285`; T7, roteiro).
2. **Turno de outra pessoa pelo endereço.** `GET cash/sessions/<id>`, o relatório `cash/sessions/<id>/report` e `/emporio/imprimir/turno/<id>` de um turno que ele não abriu respondem "não encontrado" (T4, `m285`; T7).
3. **Pagar no ato com a chave "Lançar compra".** Com e sem a chave, compra com entrada, nota à vista e conta avulsa já paga são recusadas, e nada é gravado (T3, `m284`).
4. **Troca de função.** Administrativo com chaves que vira Fiscal ou Caixa perde as chaves; Vendedor com chaves que vira Administrativo as mantém se a edição as reenviar e perde os vínculos de loja (T2, `m283`).
5. **Os outros papéis.** Uma tabela congelada de `pode()` para os sete papéis antigos, tirada do código antes da mudança, e o Vendedor e o Gestor recebendo números (nunca `null`) nas leituras do caixa (T2, `m283`; T4, `m285`).

---

## Ondas

Tarefas com arquivo em comum nunca correm juntas. A ordem abaixo já respeita isso.

| onda | tarefas | por quê |
|---|---|---|
| 1 | T1 | o enum novo precisa existir no client do Prisma |
| 2 | T2 | o núcleo: tudo depende de `pode()`, dos predicados e da matriz |
| 3 | T3, T4 em paralelo | arquivos disjuntos (T3: compras, notas, despesas, conta, meu dia, contatos; T4: caixa e turno) |
| 4 | T5, T6b em paralelo | T5 volta a `emporio-despesas.ts`, `emporio-compras.ts` e `emporio-notas.ts` (por isso depois da T3); T6b só toca telas do caixa |
| 5 | T6a, T8 em paralelo | T6a usa o campo novo da T5; T8 só toca `endpoints.ts` |
| 6 | T7 | a prova viva quebra uma regra de propósito: nunca junto de outra tarefa |
| 7 | T9 | fecho, na sessão principal |

### Task 1: migração do valor `administrativo`

**Agente:** `servidor-dados`
**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/20261229120000_emporio_administrativo/migration.sql` (novo)
**Depende-de:** nenhuma
**Spec:** 9.7 (Q631)

**Interfaces:**
- Produces: `EmporioRole` com `administrativo`. Client do Prisma regenerado.

- [ ] **Step 1:** em `schema.prisma`, acrescentar `administrativo` ao fim de `enum EmporioRole`, com `///` de uma linha: "Q624: vende, dá entrada e lança contas a pagar em todas as lojas; não paga nem vê saldos."
- [ ] **Step 2:** escrever `migration.sql` à mão, no molde de `prisma/migrations/20261228120000_emporio_fiscal_e_servico/migration.sql`: um `ALTER TYPE "EmporioRole" ADD VALUE 'administrativo';` e o comentário de que o valor não é usado na mesma transação. Não rodar `migrate dev`.
- [ ] **Step 3:** aplicar no Docker local com a URL inline (`npm run db:deploy`) e rodar `npx prisma generate`.
- [ ] **Step 4:** `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` com a URL local inline. Esperado: só os dois `DROP INDEX` conhecidos (`WhatsAppProviderConfig_one_active`, `AnimalBatch_tenant_ear_tag_key`), que **não** se aplicam.
- [ ] **Step 5:** `npm run test:drift` e `npx tsc --noEmit`. O `tsc` aponta todo `Record<PapelEmporio>` e todo `switch` que não conhece o valor novo: anotar a lista no relatório, sem consertar (é da T2).

### Task 2: o papel Administrativo no núcleo

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/papel.ts`, `src/lib/actions/emporio-equipe.ts`, `src/app/api/v1/emporio/team/route.ts`, `src/app/api/v1/emporio/team/[userId]/route.ts`, `src/app/(dashboard)/emporio/equipe/_components/funcao.ts`, `scripts/_emporio-papel.ts`, `scripts/_administrativo-matriz.ts` (novo), `scripts/m283-emporio-papel-administrativo.test.ts` (novo), `scripts/m275-emporio-papel-fiscal.test.ts` (só a frase da função inválida), mais os arquivos que o `tsc` apontou na T1
**Depende-de:** T1
**Spec:** 9.2 (Q624, Q625, Q626), 9.4, 9.7

**Interfaces:**
- Produces, em `papel.ts`:
  - `PapelEmporio` ganha `"administrativo"`. Em `carregarPapel`: `{ papel: "administrativo", lojas: null, chaves: new Set(u.emporio_keys), soDaLoja: true }`.
  - `export const ACOES_DO_ADMINISTRATIVO: ReadonlySet<AcaoEmporio>`: as cinco de `ACOES_DO_FISCAL` mais `vendedor_da_loja`, `fatura_na_loja` e `ve_caixa_e_fiado`.
  - Em `pode()`, logo depois da linha do Fiscal: o Administrativo devolve `ACOES_DO_ADMINISTRATIVO.has(acao)`, ou, quando a ação é `chave:<id>`, `c.chaves.has(<id>)`. Nada mais.
  - `export const lancaSemPagar = (c: PapelContexto): boolean` verdadeiro para `fiscal` e `administrativo` (Q627).
  - `export const soOProprioTurno = (c: PapelContexto): boolean` verdadeiro só para `administrativo` (Q628).
  - `recusarPagamentoDoFiscal` passa a se chamar `recusarPagamentoDeQuemLanca`, com a mesma assinatura e as mesmas duas frases, e recusa quem tem `lancaSemPagar`. Os quatro pontos de chamada acompanham o nome (em `emporio-compras.ts`, `emporio-notas.ts` e `emporio-despesas.ts`): só a troca do nome, sem mexer na lógica em volta.
  - `export async function recusarListaFechada(db, ator, oQue: string)`: 403 `FORBIDDEN` com "O acesso fiscal não inclui <oQue>." para o Fiscal e "O acesso administrativo não inclui <oQue>." para o Administrativo; `null` para os demais.
  - `recusarFiscal` não muda.
- Produces, em `scripts/_emporio-papel.ts`: `export function papelAdministrativo(chaves: string[] = [])` devolvendo `{ emporio_role: "administrativo" as const, emporio_only: true, emporio_keys: chaves }`.
- Produces, em `scripts/_administrativo-matriz.ts`: `export const ROTAS_GET_DO_ADMINISTRATIVO: Record<string, "libera" | "recusa">`. É a cópia de `ROTAS_GET_DO_FISCAL` com exatamente estas 30 chaves trocadas para `libera`: `boletos`, `card-acquirers`, `card-fee-rates`, `cash`, `cash/counts`, `cash/registers`, `cash/sessions`, `cash/sessions/[id]`, `cash/sessions/[id]/drawer-targets`, `cash/sessions/[id]/report`, `checks`, `customers`, `customers/[id]`, `customers/[id]/agreements`, `customers/[id]/credit`, `customers/[id]/delivery-options`, `customers/[id]/receipts`, `customers/search`, `establishments/[id]/authorizers`, `establishments/[id]/pix-accounts`, `establishments/[id]/sellers`, `finance/charges`, `products/[id]/convert-unit`, `receivables`, `settings`, `settings/calendar`, `settings/harvests`, `settings/holidays`, `settings/tax-regimes`, `used-machines/[id]/linkable-entries`. Total: 76 liberadas e 50 recusadas. A lista foi medida em 29/12 com o cookie do Vendedor (`npm run fiscal:matriz -- fc-vendedor@teste.local`): são as 30 rotas que o Vendedor recebe e o Fiscal não.

- [ ] **Step 1: escrever `m283` (falha primeiro).** Asserções:
  - `pode()` do Administrativo sem chaves: verdadeiro exatamente nas oito ações de `ACOES_DO_ADMINISTRATIVO`, com e sem `lojaId`; falso em todas as outras de `AcaoEmporio`, incluídas `gestor_da_loja`, `dinheiro`, `conta`, `acordo`, `entre_empresas`, `encontro_de_contas`, `encargos` e as oito `chave:*`.
  - Com `papelAdministrativo(["contagem"])`: `chave:contagem` verdadeiro e as outras sete falsas.
  - `lancaSemPagar` e `soOProprioTurno` para os oito papéis (verdadeiro só onde as Interfaces dizem).
  - Tabela congelada: para Dono, Gerente geral, Financeiro, Gestor, Vendedor (com e sem chave), Caixa e Fiscal, o resultado de `pode()` em cada ação é o de antes da mudança. A tabela é gerada rodando `pode()` no `HEAD` de antes desta tarefa e colada no teste.
  - `veAPagina` do Administrativo: verdadeiro em `/emporio`, `/emporio/vender`, `/emporio/vendas`, `/emporio/orcamentos`, `/emporio/fiado`, `/emporio/clientes`, `/emporio/caixa`, `/emporio/produtos`, `/emporio/estoque`, `/emporio/maquinas-usadas`, `/emporio/compras`, `/emporio/compras/notas`, `/emporio/fornecedores`, `/emporio/franqueados`, `/emporio/vendedores`, `/emporio/transferencias`, `/emporio/financeiro/pagar` e `/emporio/estabelecimentos`; falso em `/emporio/financeiro`, `/emporio/financeiro/encontro-de-contas`, `/emporio/financeiro/fechamentos`, `/emporio/centros-de-custo`, `/emporio/estatisticas`, `/emporio/equipe`, `/emporio/historico` e `/emporio/configuracoes`. `paginas.ts` não deve precisar de mudança: se precisar, o relatório diz por quê.
  - O conjunto de chaves de `ROTAS_GET_DO_ADMINISTRATIVO` é igual ao conjunto de pastas com `route.ts` que exporta `GET` em `src/app/api/v1/emporio` (ler o disco, como o `m275`). Toda rota `libera` do Fiscal é `libera` nele. As chaves que diferem do Fiscal são exatamente as 30 das Interfaces.
  - Equipe, pela action: cadastrar alguém como `administrativo` com duas chaves e sem loja passa, e a leitura devolve as duas chaves; `caixa` com chave segue recusado; a edição que muda `administrativo` para `fiscal` sem reenviar chaves grava `emporio_keys` vazio; a que muda `vendedor` para `administrativo` grava sem vínculo de loja.
- [ ] **Step 2:** rodar `m283`. Esperado: FALHA.
- [ ] **Step 3:** implementar `papel.ts` conforme Interfaces.
- [ ] **Step 4:** equipe. Em `emporio-equipe.ts`: `FUNCOES` e `deTodasAsLojas` ganham `administrativo`; `NOME_DA_FUNCAO.administrativo = "administrativo"`; as chaves valem para `vendedor` e `administrativo` (nos três pontos que hoje comparam com `"vendedor"`); a recusa de chave fora deles passa a "Só o vendedor e o administrativo recebem chaves. O caixa não tem chaves."; a de função inválida passa a "Escolha a função: gerente geral, financeiro, fiscal, administrativo, gestor, vendedor ou caixa." (o `m275` confere a frase antiga: atualizar só essa asserção). Os dois `z.enum` das rotas de `team` ganham o valor. Em `funcao.ts`: `FUNCAO_ROTULO.administrativo = "Administrativo"`, entra em `FUNCAO_DE_TODAS_AS_LOJAS`, e `FUNCAO_DESCRICAO.administrativo` = "Vende, faz orçamento, dá entrada em notas e compras, lança contas a pagar, consulta o fiado e opera o caixa da loja. Não paga contas e não vê saldos de banco, o dinheiro da gerência nem relatórios."
- [ ] **Step 5:** consertar cada ponto que o `tsc` apontou na T1. Em cada um o Administrativo segue o ramo do Vendedor, salvo onde este plano diz outra coisa.
- [ ] **Step 6:** escrever `scripts/_administrativo-matriz.ts`.
- [ ] **Step 7:** `m283` verde; `m275` verde; `npx tsc --noEmit`, `npm run lint`, `npm run check`.

### Task 3: quem lança não paga, e só mexe no que lançou

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-compras.ts`, `emporio-notas.ts`, `emporio-notas-desfazer.ts`, `emporio-despesas.ts`, `emporio-conta-editar.ts`, `emporio-meu-dia.ts`, `contacts.ts`, `scripts/m284-emporio-administrativo.test.ts` (novo)
**Depende-de:** T2
**Spec:** 9.3 (Q627), 9.4 (o Meu Dia)

**Interfaces:**
- Consumes: `lancaSemPagar`, `recusarPagamentoDeQuemLanca`, `recusarListaFechada`, `papelAdministrativo()`.
- Troca mecânica: todo ponto de `src/lib/actions` que hoje pergunta `papel === "fiscal"` para decidir "não paga" ou "só o que lançou" passa a perguntar `lancaSemPagar(<contexto>)`. São nove: `emporio-compras.ts` (2), `emporio-conta-editar.ts` (1), `emporio-despesas.ts` (2), `emporio-notas.ts` (1) e `emporio-notas-desfazer.ts` (2), mais `emporio-meu-dia.ts` em `itensDoEmporioNoDia` e em `lerItensDoDiaCompleto`. As frases de recusa não mudam.
- Ficam só do Fiscal: toda chamada de `recusarFiscal`, e o `return null` de `resumoDoEmporio` (o Administrativo recebe `sales_today` e `fiado_open`, com `payables_open: null`, como o Vendedor).
- `contacts.ts`: os dois pontos que chamam `recusarFiscal` passam a chamar `recusarListaFechada`, com os mesmos textos (`"os contatos"` e `"a ficha do contato"`).

- [ ] **Step 1: escrever `m284` (falha primeiro).** Um mundo com Dono, Financeiro, Gestor, Vendedor com todas as chaves, Fiscal e dois Administrativos (um sem chave, um com todas); duas lojas; o Administrativo com um turno aberto por ele. Asserções, chamando a action com o ator Administrativo sem chave, salvo onde dito:
  - passam: venda à vista em dinheiro; orçamento; cadastrar cliente; receber fiado; importar e lançar nota em parcelas; compra a prazo; receber a compra; cadastrar e editar fornecedor; criar e editar produto; listar o A pagar; criar conta avulsa pendente; editar e arquivar a conta que ele criou; desfazer a nota e cancelar a compra que ele lançou, sem pagamento;
  - recusam com 403 e nada é gravado, para os dois Administrativos (com e sem a chave `lancar_compra`): conta avulsa `paid` (campo `status`), nota `a_vista` (campo `payment`), compra com entrada (campo `payment`);
  - recusam com 403: pagar conta; editar e arquivar conta do Dono; editar a própria depois de o Financeiro pagar parte; desfazer a nota do Dono; cancelar a compra do Dono; desfazer a própria nota depois de paga uma parcela, e **a baixa continua viva** (contar `FinancialPayment` antes e depois);
  - recusam por papel: criar despesa fixa; regra do Vendeu, Pagou; acordo de fiado; mudar juros e multa; transferência entre empresas; cadastrar pessoa na equipe; definir preço de máquina; saldo inicial de caixa; marcar boleto como pago;
  - chaves: sem chave recusam, e com a chave certa passam: devolver, contagem, perda, estoque inicial, produção, depositar cheque, cadastrar máquina (`lancar_compra`) e converter unidade (`cadastrar_produto`);
  - contatos: `listContacts` e `getContactDetail` com o ator recusam com "O acesso administrativo não inclui os contatos." e "O acesso administrativo não inclui a ficha do contato."; ao Fiscal as frases de antes;
  - Meu Dia: `itensDoEmporioNoDia` devolve lista vazia; `resumoDoEmporio` devolve `sales_today` e `fiado_open` numéricos e `payables_open` nulo;
  - regressão: Fiscal, Financeiro, Gestor e Vendedor respondem às mesmas chamadas como respondiam antes.
- [ ] **Step 2:** rodar: FALHA. **Step 3:** implementar. **Step 4:** `m284` verde; `m275`, `m279`, `m283` e as suítes das áreas tocadas (as que `grep -l` achar pelos nomes das actions). Nenhuma pode mudar de resultado.

### Task 4: o caixa só do próprio turno

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-caixa.ts`, `emporio-turno.ts`, `emporio-relatorio-turno.ts`, `scripts/m285-emporio-administrativo-caixa.test.ts` (novo)
**Depende-de:** T2
**Spec:** 9.4 (Q628); decisões D1, D2, D3 e D4

**Interfaces:**
- Consumes: `soOProprioTurno`, `papelAdministrativo()`.
- "Meu turno" é a `CashSession` aberta (`open_register_id` não nulo) com `opened_by_user_id === ator.id`. "Meus turnos" são todas as sessões que ele abriu.
- Tipos que mudam: `CaixaRegistradoView.saldo: number | null`; `CaixaRegistradoView.turno_aberto.vendas_total: number | null`; `CaixaView.drawers[].balance: number | null`.
- Produces, em `emporio-caixa.ts`: `export async function caixasDoAtor(db, ator, lojaIds: string[]): Promise<CaixaRegistradoView[]>`. Para quem não tem `soOProprioTurno`, devolve `viewsDosCaixas` sem mudança. Para quem tem: todo caixa com nome e situação; `saldo` numérico só no caixa do meu turno e `null` nos demais; em turno de outra pessoa, `turno_aberto` traz `id`, `aberto_por` e `aberto_em`, com `vendas: []` e `vendas_total: null`.
- O que cada leitura devolve a quem tem `soOProprioTurno`:

| action | resposta |
|---|---|
| `lerCaixaAction` | `drawers[].balance`, `manager_balance` e `last_count` nulos; `registers` por `caixasDoAtor`; `accounts` e `card_receivables` vazios; `checks` como o Vendedor; `movements` só os do meu turno (`cash_session_id`), e sem turno aberto lista vazia com `movimentos_total: 0` |
| `listarCaixasAction` | por `caixasDoAtor` |
| `listarTurnosAction` | só os meus turnos |
| `lerTurnoAction` e o relatório do turno | turno de outra pessoa: 404 "Turno não encontrado." |
| `listarConferenciasAction` | só as conferências de sessão que ele abriu |
| `listarGavetasDeDestinoAction` | sem mudança (só nomes) |

- Escritas, para quem tem `soOProprioTurno`:
  - `conferirGavetaAction` em caixa que não é o do meu turno: 403 `FORBIDDEN` "Você só confere a gaveta do caixa que abriu.", campo `cash_register_id`.
  - A action que a rota `POST /api/v1/emporio/cash/transfers` chama, quando a origem é um caixa que não é o do meu turno: 403 "Você só movimenta a gaveta do caixa que abriu.", no campo da origem.
  - Sangria, passagem entre gavetas e encerramento já exigem quem abriu o turno (ou o gestor da loja): só conferir na suíte.
  - `abrirTurnoAction`: se a contagem não bate e falta a justificativa, a recusa vai no campo `justification` com "O troco contado não bate com o esperado. Explique a diferença." e nunca cita o valor esperado. A recusa do reforço maior que o saldo da gerência, para ele, é "A gerência não tem esse valor para o reforço.", sem o saldo.
- As páginas que hoje chamam `viewsDosCaixas` direto são da T6b, que as troca por `caixasDoAtor`.

- [ ] **Step 1: escrever `m285` (falha primeiro).** Mundo: Dono, Gestor da loja 1, Vendedor da loja 1, Administrativo; loja 1 com caixas 1 e 2, loja 2 com caixa 1; saldos escolhidos para não se repetirem em mais nada: R$ 1.234,56 no caixa 1 da loja 1, R$ 765,43 no caixa 2, R$ 2.468,13 no caixa da loja 2, R$ 987,65 com a gerência da loja 1 e R$ 4.321,09 numa conta bancária. O Vendedor abre o caixa 1 e vende R$ 50,00 em dinheiro. Asserções:
  - Administrativo, sem turno: em `lerCaixaAction`, todo `balance`, `manager_balance`, `last_count` e `saldo` nulos; o turno do Vendedor com `vendas` vazio e `vendas_total` nulo; `movements` vazio e `movimentos_total` 0; `accounts` e `card_receivables` vazios. `JSON.stringify` da resposta não contém `1234.56`, `1284.56`, `765.43`, `2468.13`, `987.65` nem `4321.09`. O mesmo para `listarCaixasAction` das duas lojas.
  - Ele abre o caixa 2 informando R$ 765,43: passa. Agora só o caixa 2 tem `saldo` numérico, e `movements` traz só os movimentos do turno dele.
  - Abertura com contagem errada e sem justificativa (num caixa novo do mundo): 422 no campo `justification`, com a frase das Interfaces, e a mensagem não contém o valor esperado.
  - `listarTurnosAction` devolve só o turno dele; `lerTurnoAction` e o relatório do turno do Vendedor: 404; `listarConferenciasAction`: só as dele.
  - Escritas: sangria e encerramento no turno do Vendedor recusam; `conferirGavetaAction` no caixa 1 recusa com a frase das Interfaces e no caixa 2 passa; a transferência a partir do caixa 1 recusa.
  - Regressão: para o Vendedor e o Gestor, as mesmas leituras trazem números (nenhum `null` em `saldo`, `balance` e `vendas_total`), e o Gestor continua lendo o turno do Vendedor.
- [ ] **Step 2:** rodar: FALHA. **Step 3:** implementar. **Step 4:** `m285` verde; as suítes de caixa e de turno que `grep -l` achar pelos nomes das actions, sem mudança de resultado.
- [ ] **Step 5:** `npx tsc --noEmit`. Os erros que sobrarem estão em telas que leem `saldo`, `balance` ou `vendas_total`: listar arquivo e linha no relatório, sem consertar (é da T6b).

### Task 5: o Financeiro fica sabendo, e a conta diz quem lançou

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/aviso-de-conta-lancada.ts` (novo), `src/lib/actions/emporio-despesas.ts`, `emporio-compras.ts`, `emporio-notas.ts`, `scripts/m286-emporio-aviso-de-conta-lancada.test.ts` (novo)
**Depende-de:** T3
**Spec:** 9.6 (Q630); decisão D8

**Interfaces:**
- Produces, em `aviso-de-conta-lancada.ts`: `export async function avisarFinanceiroDeContaLancada(db: TenantPrismaClient, ator: { id: string }, conta: { descricao: string; total: number; parcelas: number }, enviar: typeof notify = notify): Promise<void>`.
  - Não faz nada se o ator passa em `dinheiro`.
  - Destinatários: usuários ativos com `emporio_role: "financeiro"`.
  - Conteúdo: `pushTitle` "Conta a pagar lançada"; `pushBody` "<nome> lançou <valor> a pagar: <descricao>", com " em N parcelas" no fim quando `parcelas > 1`; `pushUrl` "/emporio/financeiro/pagar"; `whatsappText` com a mesma frase e o endereço completo do A pagar; urgência `digest`; sem `email`.
  - Um `try` por destinatário e um em volta de tudo: nunca lança. Molde: `avisarAprovadores` em `src/lib/emporio/pedido-pagamento.ts`.
- Chamado depois da transação gravar, uma vez por lançamento, em `criarContaAvulsaAction` (conta pendente), em `criarCompraAction` (quando sobra conta a pagar pendente) e em `lancarNotaAction` (idem). Nota em três parcelas gera um aviso, com o total da nota. A repetição da mesma `operation_key` não avisa de novo.
- Produces, na view da lista do A pagar (a que `GET /api/v1/emporio/payables` devolve): `created_by_name: string | null`, o nome de `created_by_user_id`.

- [ ] **Step 1: escrever `m286` (falha primeiro).** Com um `enviar` de teste que guarda as chamadas: conta avulsa do Administrativo gera uma chamada por Financeiro ativo, com `digest` e sem `email`; Financeiro desativado não recebe; conta lançada pelo Financeiro ou pelo Dono não gera chamada; `enviar` que lança erro não derruba a função; nota em três parcelas pede um aviso com o total; `created_by_name` vem na lista. Pelas actions de verdade: conta avulsa pendente, compra a prazo e nota a prazo lançadas pelo Administrativo passam mesmo com o push sem configuração, e a repetição da `operation_key` devolve a mesma resposta.
- [ ] **Step 2:** FALHA. **Step 3:** implementar. **Step 4:** `m286`, `m284`, `m279` verdes; `tsc`, `lint`, `check` (a conferência 19 pede `registrarNoHistorico` nas actions de escrita: nenhuma action nova nasce aqui).

### Task 6a: Equipe, Vender e a linha do A pagar

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/equipe/page.tsx`, `equipe/_components/equipe-form.tsx`, `src/app/(dashboard)/emporio/vender/page.tsx`, `src/app/(dashboard)/emporio/_components/contas-a-pagar.tsx`
**Depende-de:** T2, T5
**Spec:** 9.2 (Q624, Q626), 9.6; decisão D7

- [ ] **Step 1:** Equipe. A função "Administrativo" entra no seletor, com a descrição da T2. As caixas de marcar das chaves aparecem para Vendedor e Administrativo, e o envio manda `emporio_keys` nos dois casos. Com Administrativo escolhido, abaixo das chaves: "Compra, nota e cadastro de produto já fazem parte da função. As chaves "Lançar compra" e "Cadastrar e editar produto" liberam também o cadastro de máquinas e a conversão de unidade." A lista de pessoas mostra as chaves do Administrativo como mostra as do Vendedor. A frase de abertura da página ganha, depois do Fiscal: "**Administrativo** vende, dá entrada em notas e lança contas a pagar em todas as lojas, sem pagar nem ver saldos."
- [ ] **Step 2:** `vender/page.tsx`: o redirecionamento de quem tem `entrada_fiscal` passa a valer só para quem não passa em `vendedor_da_loja` (o Fiscal). O Administrativo abre o balcão.
- [ ] **Step 3:** A pagar: a linha da conta mostra "Lançada por <nome>" quando `created_by_name` existe, em texto secundário, sem coluna nova. Vale para todo papel que abre a tela.
- [ ] **Step 4:** `tsc`, `lint`, `check`.

### Task 6b: o Caixa do Administrativo nas telas

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/caixa/page.tsx`, `src/app/(dashboard)/emporio/_components/abrir-turno-form.tsx`, `_components/balcao.tsx`, `_components/caixas-da-loja.ts`, `src/app/(dashboard)/emporio/fiado/page.tsx`, `vendas/[id]/page.tsx`, `financeiro/receber/page.tsx`, mais os arquivos que o `tsc` apontou na T4
**Depende-de:** T4
**Spec:** 9.4 (Q628); decisões D1, D2 e D4

- [ ] **Step 1:** as três páginas que chamam `viewsDosCaixas` direto passam a chamar `caixasDoAtor(db, user, ids)`. `CaixaDaLoja.saldo` vira `number | null`.
- [ ] **Step 2:** `caixa/page.tsx`. Onde `balance` é nulo, o cartão da loja não mostra o valor nem a linha "Dinheiro nas gavetas (só espécie)". Onde `saldo` é nulo, some o "(na gaveta: R$ X)". Em turno de outra pessoa com `vendas_total` nulo, fica só "Aberto por <nome> desde <data>". Sangria, Passar para outra gaveta, Conferir e Encerrar aparecem só quando `saldo` não é nulo, e para os outros papéis ele nunca é. Para quem tem `soOProprioTurno`, as abas são Gavetas, A receber e Movimentos (`abasDoCaixa({ veContas: false, transfere: false })`), e o título da seção de Movimentos ganha a linha "Só os movimentos do seu turno."
- [ ] **Step 3:** `abrir-turno-form.tsx`: `saldoCent` vira `number | null`. Com `null`: some a frase "O sistema espera ..." e o retorno imediato de bate ou não bate; a dica da justificativa passa a "Se o sistema apontar diferença, explique aqui."; a recusa do servidor em `justification` aparece no campo, pelo caminho que o formulário já usa. O balcão (`balcao.tsx`) passa o valor que recebeu, nulo inclusive.
- [ ] **Step 4:** cada ponto que o `tsc` apontou: valor nulo nunca vira "R$ 0,00" na tela. Ou o número não aparece, ou o controle que depende dele não aparece.
- [ ] **Step 5:** `tsc`, `lint`, `check`. A conferência 10 e a 15 valem para o campo `justification`.

### Task 7: a matriz por HTTP e o roteiro de navegador

**Agente:** `prova-viva`
**Arquivos:** `scripts/fiscal-matriz-http.ts`, `scripts/_cenario-emporio-fiscal.ts`, `scripts/navegador/emporio-administrativo.py` (novo)
**Depende-de:** T6a, T6b, T8
**Spec:** 9.5 (Q629), 9.7 (Q631)

- [ ] **Step 1:** `_cenario-emporio-fiscal.ts` ganha o Administrativo `fc-adm@teste.local` com todas as chaves, um caixa a mais na loja 1, um turno aberto pelo Vendedor com uma venda em dinheiro, um cliente com fiado em aberto, e os cinco saldos do `m285` (gavetas, gerência e conta). O que o roteiro `emporio-fiscal` usa não muda.
- [ ] **Step 2:** `fiscal-matriz-http.ts` aceita `--papel=administrativo` antes do email: escolhe `ROTAS_GET_DO_ADMINISTRATIVO`, o email padrão `fc-adm@teste.local` e o título da tabela. Sem o argumento, tudo como hoje. A sessão principal cria o comando `administrativo:matriz` (`tsx scripts/fiscal-matriz-http.ts --papel=administrativo`).
- [ ] **Step 3:** rodar as duas matrizes com o `next dev` de pé (porta 3005, `--disable-source-maps`). Esperado: 0 divergências em cada. Divergência é defeito das T3 ou T4: volta para lá, não se ajusta a tabela para passar.
- [ ] **Step 4:** `emporio-administrativo.py`, sessão do Administrativo e, no passo 7, a do Dono:
  1. o menu tem Vender, Vendas, Orçamentos, Clientes, Fiado, Produtos, Estoque, Transferências, Compras, Notas recebidas, Fornecedores, Gestão de Máquinas, Caixa e A pagar; não tem Hoje, A receber, Encontro de contas, Fechamentos, Centros de custo, Estatísticas, Equipe, Histórico nem Configurações. Os cartões do Início oferecem A pagar. O mesmo par de conferências (A pagar no menu e no Início) para a sessão do Fiscal (Q629);
  2. pelo endereço digitado, voltam a `/emporio`: `/emporio/financeiro`, `/emporio/financeiro/receber`, `/emporio/financeiro/aprovacoes`, `/emporio/financeiro/encontro-de-contas`, `/emporio/financeiro/fechamentos`, `/emporio/centros-de-custo`, `/emporio/estatisticas`, `/emporio/equipe`, `/emporio/historico`, `/emporio/configuracoes`, `/emporio/caixa/extrato`, `/emporio/caixa/conciliacao` e `/emporio/caixa/entre-empresas`;
  3. Caixa, antes de abrir: o texto da página não contém nenhum dos cinco saldos do cenário; o turno do Vendedor mostra "Aberto por" e não mostra "Vendas do turno"; não há aba Contas nem Transferências;
  4. abre o próprio caixa sem ver "O sistema espera"; depois de aberto, "na gaveta" aparece só no caixa dele; faz uma sangria; a aba Movimentos traz só os dele; o relatório do turno do Vendedor, pelo endereço, dá não encontrado;
  5. vende em dinheiro no balcão e recebe um fiado;
  6. A pagar: só as abas Contas e Pagas; adiciona uma conta sem o campo Status; a linha mostra "Lançada por"; não há Pagar. Em Compras, a nova compra não oferece "À vista";
  7. como Dono, na Equipe: cadastra uma pessoa como Administrativo com duas chaves, e a descrição e a frase das chaves aparecem;
  8. a 390 px: o Caixa dele e o painel de abrir o turno sem rolagem horizontal.
- [ ] **Step 5:** provar nos dois sentidos: tirar a restrição de `lerCaixaAction` (o passo 3 tem de reprovar), restaurar; tirar o `lancaSemPagar` da compra com entrada (a matriz não vê, o `m284` tem de reprovar), restaurar.
- [ ] **Step 6:** `emporio-fiscal` continua verde, sem mudança no roteiro.

### Task 8: `/docs/api`

**Agente:** `servidor-acao`
**Arquivos:** `src/app/(public)/docs/api/endpoints.ts`
**Depende-de:** T3, T4, T5

- [ ] **Step 1:** toda entrada que diz "e Fiscal" na autorização ganha o Administrativo, com a mesma ressalva (por exemplo "Fiscal e Administrativo (só a prazo)"). As rotas de `team` listam a função nova e a regra das chaves. As leituras do caixa (`cash`, `cash/registers`, `cash/sessions`, `cash/sessions/[id]`, `cash/counts`) dizem que os saldos vêm `null` para o Administrativo fora do próprio turno. `payables` documenta `created_by_name`.
- [ ] **Step 2:** `npm run test:docs-api` e `npm run check`.

### Task 9: fecho

**Agente:** sessão principal
**Depende-de:** todas

- [ ] **Step 1:** `package.json`: `test:m283` a `test:m286` e `administrativo:matriz`. `npm run check` (reprova suíte em disco sem entrada).
- [ ] **Step 2:** `npm run textos-defasados` e corrigir roteiro e suíte que esperem frase antiga (a da função inválida e a das chaves mudaram).
- [ ] **Step 3:** suíte inteira em quatro cópias do banco local (regra do handoff: `test:all -- --so=`, um índice do Redis por grupo).
- [ ] **Step 4:** todos os roteiros `emporio-*` com o cenário limpo antes de cada um, em duas pistas isoladas, janela visível. Vermelho repete sozinho antes de contar; o que persistir entra no relatório com a causa.
- [ ] **Step 5:** juiz final em Opus sobre o range inteiro da branch, só com a spec e o range. Achado Crítico ou Importante volta para a tarefa dona.
- [ ] **Step 6:** dívidas do que ficou para depois em `docs/agents/dividas.md` (entrada 5.78), handoff atualizado dentro do teto, commit, push da branch, CI verde.
- [ ] **Step 7:** com autorização do usuário: ensaio da migração em produção numa transação com `ROLLBACK` (roteiro da memória "Ensaio de migração sem Neon CLI").
- [ ] **Step 8:** relatório ao usuário: o que passou, o que faltou, o que fica para o olho humano (aparelho real, tema escuro, produção, push no celular do Financeiro) e a mensagem pronta para a cliente. Só então pedir a autorização, nesta ordem: migração no Neon (URL Direct), merge e push na `main`.
- [ ] **Step 9:** depois de publicado: quem troca as pessoas para a função nova é o usuário ou a cliente, pela tela Equipe. O agente não escreve na conta da Da Mata.

## Ruling esperado de quem executa

- Se um ponto que o `tsc` apontar não se encaixar em "segue o ramo do Vendedor", decide pela leitura mais fechada (não mostrar), registra no ledger e segue.
- Se a matriz por HTTP divergir numa rota das 30, o defeito é da action (falta a alternativa ou sobra uma recusa). A tabela não se ajusta para passar: ela veio da medição de 29/12 e da spec.
- Se aparecer outro caminho por onde um saldo chega ao Administrativo (uma página, uma rota, uma frase de recusa), ele se fecha na tarefa dona e ganha asserção no `m285` ou no roteiro, mesmo que este plano não o cite.
