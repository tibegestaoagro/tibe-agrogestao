# Empório, ajustes de 29/12, plano 1: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** entregar as quatro partes do plano 1 do desenho de 29/12: campo de escolha com busca, Fiado que cabe no celular, cheques recolhidos no painel "Pagar contas" e o aviso da troca sem dinheiro na gaveta.

**Architecture:** um primitivo novo no kit (`EscolhaComBusca`) com a lógica de busca numa função pura, testável sem navegador. As telas trocam o `Select` por ele, e os dois seletores que já buscavam passam a usá-lo por dentro. A troca ganha um campo aditivo na resposta, calculado dentro da mesma transação. Nada muda no banco.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind, kit feito à mão em `src/components/ui`. Suítes em `scripts/mNNN-*.test.ts` (tsx, banco local). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-29-emporio-ajustes-29-12-design.md`, seções 5, 6, 7, 8 e 11 (Q615 a Q623). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence. As seções 9 e 10 (Administrativo e segmento) são dos planos 2 e 3: não toque nelas.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write). Regra de negócio em `src/lib/actions/*`. Ordem action, rota, tela.
- **Merge, push na `main` e deploy só com autorização do usuário na conversa.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` lido na hora.
- Este plano não tem migração. Se uma tarefa pedir mudança de schema, pare: o plano está errado.
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. `docs/ajustes-29122026/` fica fora do git.
- A limpeza da conta não faz parte deste plano.
- Branch de trabalho: `emporio-busca-e-fiado`.
- Suítes novas: `m280` e `m281`, cada uma com `process.exit` no fim. **O `package.json` é da sessão principal** (T11). O subagente roda a suíte com `npx tsx scripts/<arquivo>` e as duas URLs inline.
- Primitivo do kit é do agente `tela-kit`; tela é do `tela-pagina`; `scripts/check-repo.ts` é do `prova-suite`. Tela nunca edita linha de base.
- Textos exatos entre aspas neste plano são para usar como estão.
- Token semântico de cor, nunca cor crua do Tailwind nem o alias `tibe-*`.
- Modelos: implementação e revisão em Sonnet, exploração em Haiku, juiz final em Opus sobre o range inteiro.
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, só o que o código não mostra, com o código da decisão).
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar, encerrar o Chrome de testes.

## Review Focus

Entradas que a spec implica e que mais provavelmente mordem. Cada uma tem a prova na tarefa dona.

1. **Enter e Escape dentro de um painel lateral.** Enter no campo de busca nunca envia o formulário de trás; Escape fecha só a lista e o painel continua aberto (T9, roteiro novo).
2. **Catálogo grande.** Com 5.000 opções a função devolve no máximo 50 e o total certo, e a opção já escolhida não é cortada pelo teto (T1, `m280`).
3. **Valor que saiu da lista.** Vendedor ou produto que deixou de vir na lista: o componente mostra o texto de vazio e nunca chama `onChange` sozinho (T1, comportamento; a T4c tira a guarda do Radix de `balcao.tsx` confiando nisso, e os roteiros `emporio-turno` e `emporio-ux-onda3` da T9 passam pelo Vendedor).
4. **Recusa com o bloco de cheques fechado.** A recusa de `check_ids` abre o bloco e o foco cai nele (T6; T9 com o roteiro `emporio-cheques`).
5. **Troca repetida ou sem sobra.** A mesma `operation_key` reenviada e a troca em que a venda nova é maior devolvem `cash_shortfall` nulo. A troca nunca é recusada por falta de dinheiro (T7, `m281`).

---

## Ondas

Tarefas com arquivo em comum nunca correm juntas. A ordem abaixo já respeita isso.

| onda | tarefas | por quê |
|---|---|---|
| 1 | T1, T2, T5, T7 em paralelo | arquivos disjuntos; nenhuma depende de outra |
| 2 | T3, T4a, T4b, T4c, T6, T8 em paralelo | todas consomem a onda 1; arquivos disjuntos |
| 3 | T10 | a catraca quebra uma tela de propósito para se ver falhar |
| 4 | T9 | os roteiros também quebram uma tela de propósito: nunca junto da T10 |
| 5 | T11 | fecho, na sessão principal |

### Task 1: o primitivo `EscolhaComBusca` e a função de busca

**Agente:** `tela-kit`
**Arquivos:** `src/components/ui/filtrar-opcoes.ts` (novo), `src/components/ui/escolha-com-busca.tsx` (novo), `scripts/m280-escolha-com-busca.test.ts` (novo)
**Depende-de:** nenhuma
**Spec:** 5.2 e 5.3 (Q616 a Q619)

**Interfaces:**
- Produces, em `filtrar-opcoes.ts`:
  - `export type OpcaoDeEscolha = { id: string; rotulo: string; detalhe?: string; busca?: string }`
  - `export const TETO_DE_OPCOES = 50`
  - `export function semAcento(s: string): string` (sem acento e em minúscula)
  - `export function filtrarOpcoes(opcoes: readonly OpcaoDeEscolha[], termo: string, fixas?: readonly string[], teto?: number): { visiveis: OpcaoDeEscolha[]; total: number }`. Cada palavra do termo precisa aparecer em `rotulo`, `detalhe` ou `busca`, em qualquer ordem. `total` é quantas casam antes do teto. `visiveis` tem no máximo `teto` itens, na ordem de entrada; um id de `fixas` que casa nunca é cortado (entra no lugar da última).
- Produces, em `escolha-com-busca.tsx`:
  - `export type AriaDoCampo = { "aria-invalid"?: boolean; "aria-describedby"?: string; "aria-required"?: boolean }`
  - `export type TextosDaEscolha = { vazio: string; busca: string; dica: string; lista: string; semResultado: string }`
  - `export function EscolhaComBusca(props: { id: string; ariaProps?: AriaDoCampo; opcoes: readonly OpcaoDeEscolha[]; value: string | null; onChange: (id: string) => void; textos: TextosDaEscolha; opcaoVazia?: { rotulo: string; detalhe?: string }; rotuloDoBotao?: string; disabled?: boolean; botaoProps?: Record<string, string | number | undefined> })`
- Contrato de DOM, que os roteiros e a T9 usam:
  - o botão tem `id`, `data-escolha-com-busca`, `aria-haspopup="listbox"`, `aria-expanded`, e o texto dentro do primeiro `<span>`;
  - `botaoProps` é espalhado no botão (`data-*`, `aria-label`);
  - o campo de busca é `input type="search"` com `aria-label` igual a `textos.busca` e dica `textos.dica`;
  - a lista é `ul role="listbox"` com `aria-label` igual a `textos.lista`;
  - cada opção é `button role="option"` com `data-opcao-id`, e o rótulo dentro de `<span data-rotulo>`; a opção vazia tem `data-opcao-id=""`.

- [ ] **Step 1: escrever `m280` (falha primeiro).** Sem banco. Asserções sobre `filtrarOpcoes`:
  - termo vazio devolve as primeiras 50 de 60 e `total` 60;
  - `"oleo 15w40"` acha `{ rotulo: "ÓLEO MOTOR 15W40" }`; `"15w40 oleo"` também; `"oleo 20w"` não;
  - termo que só existe em `detalhe` acha; termo que só existe em `busca` acha;
  - com 5.000 opções e termo vazio: 50 visíveis, `total` 5000, e a chamada volta em menos de 200 ms;
  - `fixas: ["id-4999"]` com termo vazio: a opção 4999 está entre as 50 visíveis;
  - `fixas` com id que não casa com o termo: não entra;
  - `semAcento("Ração Çã")` é `"racao ca"`.
- [ ] **Step 2:** rodar `npx tsx scripts/m280-escolha-com-busca.test.ts`. Esperado: FALHA (módulo inexistente).
- [ ] **Step 3:** implementar `filtrar-opcoes.ts`.
- [ ] **Step 4:** rodar `m280`. Esperado: 0 falhas.
- [ ] **Step 5:** implementar `escolha-com-busca.tsx`, com o visual de `src/components/emporio/seletor-de-centro.tsx` (botão, painel em linha, lista com `max-h-60`). Comportamento:
  - o botão mostra `rotuloDoBotao` se vier; senão o `rotulo` da opção escolhida; senão `opcaoVazia.rotulo` quando `value` é vazio e há opção vazia; senão `textos.vazio`. Valor que não está em `opcoes` mostra `textos.vazio` e não dispara `onChange`;
  - abre e fecha no clique do botão; ao abrir, o foco vai para o campo de busca;
  - fecha ao escolher, com Escape e ao clicar fora; ao fechar, limpa o termo e devolve o foco ao botão;
  - Escape chama `preventDefault` e `stopPropagation`: não pode fechar o `Sheet` de trás;
  - seta para baixo e para cima movem o destaque com o foco no campo (`aria-activedescendant`), e a opção destacada rola para dentro da vista;
  - Enter sempre chama `preventDefault`. Escolhe a destacada; sem destaque e com um resultado só, escolhe esse;
  - passa `[value]` como `fixas`;
  - quando `total` passa do teto, a última linha da lista (não é opção) diz `Mostrando 50 de N. Digite para achar.`, com o N real;
  - sem resultado, mostra `textos.semResultado`;
  - a opção vazia é a primeira linha e chama `onChange("")`. Ela some quando o termo não é vazio;
  - alvo de toque de 44 px no celular (`min-h-11`, `sm:min-h-0`), como o seletor de hoje.
- [ ] **Step 6:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Esperado: limpos.
- [ ] **Step 7:** relatar os arquivos tocados. Não commitar.

### Task 2: aviso de atenção no toast

**Agente:** `tela-kit`
**Arquivos:** `src/components/ui/toast.tsx`
**Depende-de:** nenhuma
**Spec:** 8 (Q623)

**Interfaces:**
- Produces: `ContextoDeAviso` ganha `atencao: (texto: string) => void`. O aviso de atenção espera ser lido, como o `erro`, e usa o par de tokens de aviso (o mesmo do `Badge variant="amber"`), nunca o de perigo.

- [ ] **Step 1:** acrescentar a variante, com `role="status"` e o mesmo botão de fechar do `erro`.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint`, `npm run check` (a conferência 6 confere o contraste do par). Esperado: limpos.
- [ ] **Step 3:** relatar. Não commitar.

### Task 3: os dois seletores que já buscavam

**Agente:** `tela-pagina`
**Arquivos:** `src/components/emporio/seletor-de-centro.tsx`, `src/app/(dashboard)/emporio/compras/notas/_components/seletor-de-produto.tsx` (apagar), `src/app/(dashboard)/emporio/compras/notas/_components/lancar-nota-form.tsx`
**Depende-de:** T1
**Spec:** 5.4

**Interfaces:**
- Consumes: `EscolhaComBusca`, `OpcaoDeEscolha`, `AriaDoCampo` (T1).
- Produces: `SeletorDeCentro` com as mesmas propriedades de hoje. `seletor-de-centro.tsx` continua exportando `AriaDoCampo` (reexporta o do kit).

- [ ] **Step 1:** `SeletorDeCentro` continua lendo `/api/v1/emporio/cost-centers`, montando as folhas ativas do tipo e tirando da oferta o estoque de máquinas. A lista e a busca passam para `EscolhaComBusca`:
  - opção: `rotulo` = código (ou `code_label`) e nome; `detalhe` = os pais; `busca` = código, `code_label` e o caminho inteiro;
  - `rotuloDoBotao` = o mesmo texto de hoje em cada estado ("Carregando os subcentros...", "Não foi possível ler os subcentros", código e caminho da escolhida, "Subcentro que não aceita mais lançamento: escolha outro", "Sem subcentro (A classificar)", "Escolha o subcentro");
  - `textos`: busca "Pesquisar subcentro por código ou nome", dica "Código ou nome", lista "Subcentros", `semResultado` com as duas frases de hoje, pela mesma condição;
  - `opcional` vira `opcaoVazia` com rótulo "Sem subcentro" e detalhe "O servidor usa o subcentro A classificar.";
  - `disabled` enquanto carrega; o bloco de erro com "Tentar de novo" fica no `SeletorDeCentro`.
- [ ] **Step 2:** em `lancar-nota-form.tsx`, trocar `SeletorDeProduto` por `EscolhaComBusca` com `botaoProps` levando `data-produto-do-item` (o número do item) e `aria-label` "Produto do item N: nome" (ou "não escolhido"). `textos`: vazio "Escolha o produto", busca "Pesquisar produto pelo nome", dica "Nome do produto", lista "Produtos", `semResultado` "Nenhum produto com esse nome.". Apagar `seletor-de-produto.tsx`.
- [ ] **Step 3:** `grep -rn "SeletorDeProduto" src scripts`. Esperado: nenhuma ocorrência.
- [ ] **Step 4:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Esperado: limpos.
- [ ] **Step 5:** relatar. Não commitar.

### Tasks 4a, 4b e 4c: trocar o `Select` pelo componente nas telas

**Agente:** `tela-pagina` (três despachos, um por task)
**Depende-de:** T1
**Spec:** 5.1 e 5.4 (Q615, Q620)

Caminhos a partir de `src/app/(dashboard)/emporio/`.

| task | arquivo | campo | `lista` | opção vazia |
|---|---|---|---|---|
| 4a | `_components/compra-form.tsx` | Produto do item | Produtos | não |
| 4a | `_components/transferencia-form.tsx` | Produto do item | Produtos | não |
| 4a | `_components/composicao-form.tsx` | Componente | Produtos | não |
| 4a | `maquinas-usadas/_components/custo-peca-form.tsx` | Peça (`pecas`) | Peças | não |
| 4b | `_components/produto-novo-form.tsx` | Categoria | Categorias | não |
| 4b | `_components/produto-novo-form.tsx` | Produto (`candidatos`) | Produtos | não |
| 4b | `compras/notas/_components/produto-rapido-form.tsx` | Categoria | Categorias | não |
| 4b | `_components/regra-variavel-form.tsx` | Produto da embalagem | Produtos | não |
| 4b | `_components/regra-variavel-form.tsx` | Produto da regra | Produtos | "Qualquer produto" |
| 4c | `_components/centro-filtro.tsx` | Filtro de subcentro | Subcentros | "Todos os subcentros" |
| 4c | `compras/notas/_components/notas-filtro.tsx` | Filtro de fornecedor | Fornecedores | "Todos" |
| 4c | `_components/itens-filtro.tsx` | Categoria, Marca, Fornecedor, Vendedor, Cliente | o nome do filtro, no plural | o texto de `todos` de hoje |
| 4c | `_components/balcao.tsx` | Vendedor | Vendedores | "Sem vendedor" |
| 4c | `_components/venda-campos.tsx` | Franqueado | Franqueados | "Nenhum" |

Regras que valem para as três:

- `textos.vazio` é o texto que o campo mostra hoje sem escolha (o `placeholder` do `SelectValue`). `textos.busca` é "Pesquisar" mais a coisa, `textos.dica` é "Nome", e `textos.semResultado` é "Nada com esse nome.".
- Campo dentro de `<Field>`: o `id` e os atributos `aria` do `<Field>` vão para o componente, e o `onChange` mantém todo `err.limparCampo` e todo efeito colateral de hoje.
- Campo sem `<Field>`, com `aria-label` no gatilho (os de item de lista e os filtros): o `aria-label` de hoje vai em `botaoProps`, e o `id` é um id estável por linha.
- Onde hoje existe um valor sentinela para "nenhum" (`TODOS`, `TODAS`, `QUALQUER`, `SEM_VENDEDOR`, `SEM_FRANQUEADO`), o componente recebe `value` vazio e devolve `""`; a tradução para o sentinela, se o resto do arquivo ainda precisar dele, fica no `onChange`.
- Em `balcao.tsx`, sai o comentário e a guarda do Radix disparando valor vazio: o componente novo nunca chama `onChange` sozinho.
- Em `itens-filtro.tsx`, "Agrupar por" continua no `Select`.
- Nenhum outro `Select` desses arquivos muda (loja, apresentação, forma de pagamento, conta).

- [ ] **Step 1:** trocar os campos da task, conforme a tabela.
- [ ] **Step 2:** `grep -n "SelectItem" <arquivos da task>` e conferir que não sobrou `SelectItem` alimentado por `produtos`, `pecas`, `componentes`, `candidatos`, `categorias`, `centros`, `fornecedores`, `vendedores`, `franqueados`, `clientes` ou `marcas`.
- [ ] **Step 3:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Esperado: limpos.
- [ ] **Step 4:** relatar os arquivos tocados e todo texto de tela que mudou. Não commitar.

### Task 5: Fiado no celular

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/fiado-por-cliente.tsx`
**Depende-de:** nenhuma
**Spec:** 6 (Q621)

- [ ] **Step 1:** a coluna do vencimento (cabeçalho e célula) passa a `hidden md:table-cell`. O cabeçalho fica só "Vencimento".
- [ ] **Step 2:** na célula "Deve", abaixo do valor e dos selos, entra um bloco `md:hidden` em texto pequeno e secundário: `vence` mais a data, no mesmo formatador de hoje, e as linhas "Previsto ..." que hoje ficam na coluna do vencimento. Cliente sem data não ganha a linha `vence`.
- [ ] **Step 3:** de `md` para cima a tabela fica igual à de hoje.
- [ ] **Step 4:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Esperado: limpos.
- [ ] **Step 5:** relatar. Não commitar. A medida a 390 px é da T9.

### Task 6: cheques recolhidos no Pagar contas

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/pagar-contas-form.tsx`
**Depende-de:** T1
**Spec:** 7 (Q622)

**Interfaces:**
- Consumes: `filtrarOpcoes`, `TETO_DE_OPCOES` (T1).
- O corpo enviado à API não muda: `check_ids` continua igual.

- [ ] **Step 1:** mover o `<Field label="Pagar com cheques da carteira">` para depois de "Outras saídas do dinheiro" e de "Caixa de onde sai o dinheiro", antes de "Data do pagamento". Em `ORDEM`, `check_ids` vai para logo antes de `paid_at`.
- [ ] **Step 2:** dentro do campo, um botão que abre e fecha o bloco, fechado por padrão:
  - texto fechado, sem cheque marcado: `Pagar com cheque da carteira (N)`, com N = cheques disponíveis;
  - texto fechado, com cheque marcado: `N cheques marcados, R$ X` (no singular: `1 cheque marcado, R$ X`);
  - com mais de uma conta marcada (`podeComCheque` falso): botão desligado, e a frase de hoje sobre uma conta por vez continua visível;
  - `aria-expanded` no botão.
- [ ] **Step 3:** aberto: campo de busca (`aria-label` "Pesquisar cheque", dica "Número, emitente, banco ou valor") e a lista de caixinhas de hoje, filtrada por `filtrarOpcoes` (os marcados vão em `fixas`), com a linha `Mostrando 50 de N. Digite para achar.` acima do teto. Sem cheque na carteira, a frase de hoje ("Nenhum cheque completo na carteira...") aparece no lugar da lista. A dica do campo só aparece com o bloco aberto.
- [ ] **Step 4:** o bloco abre sozinho quando `err.erros.check_ids` existe, e o foco da recusa continua caindo no `id` do campo.
- [ ] **Step 5:** conferir `financeiro-receber.tsx`: ele cita "cheques da carteira". Se for outra lista de caixinhas igual a esta, relatar e não mexer (vira decisão da sessão principal).
- [ ] **Step 6:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Esperado: limpos.
- [ ] **Step 7:** relatar. Não commitar.

### Task 7: a troca avisa quando a gaveta não cobre

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-vendas.ts`, `src/lib/actions/emporio-caixa.ts` (só se o Step 3 precisar), `src/app/(public)/docs/api/endpoints.ts`, `scripts/m281-emporio-troca-sem-saldo.test.ts` (novo)
**Depende-de:** nenhuma
**Spec:** 8 (Q623)

**Interfaces:**
- Produces: `TrocaView = { devolucao: DevolucaoView; venda: VendaView; replayed: boolean; cash_shortfall: number | null }`. `cash_shortfall` em reais: quanto da diferença devolvida a gaveta não cobria. Nulo quando cobre, quando não há diferença a devolver e na resposta repetida (`replayed`).
- A rota `POST /api/v1/emporio/sales/:id/exchange` já repassa o objeto inteiro: `cash_shortfall` sai no `data` sem mexer na rota.

- [ ] **Step 1: escrever `m281` (falha primeiro)**, no molde das trocas de `scripts/m129-emporio-decisoes-pendentes.test.ts`. Casos, todos pela `trocarAction`:
  - gaveta com R$ 100, diferença a devolver de R$ 50: `ok`, `cash_shortfall` nulo;
  - gaveta com R$ 30, diferença de R$ 50: `ok`, `cash_shortfall` 20, e a saída de R$ 50 existe no caixa;
  - gaveta com R$ 0, diferença de R$ 50: `ok`, `cash_shortfall` 50;
  - venda nova maior que o devolvido (sem diferença a devolver): `cash_shortfall` nulo;
  - a mesma `operation_key` de novo no caso de R$ 30: `replayed` verdadeiro, `cash_shortfall` nulo, e uma saída só no caixa;
  - um segundo tenant não enxerga a troca do primeiro (a venda dele devolve "não encontrada").
- [ ] **Step 2:** rodar `m281`. Esperado: FALHA (campo inexistente).
- [ ] **Step 3:** em `trocarAction`, dentro da transação e depois de criar a saída "Diferença da troca devolvida em dinheiro", ler `saldoDoCaixa` do caixa do turno. Se o saldo ficou negativo, o que faltou é o menor entre a diferença e o negativo. A transação devolve o id e o que faltou; `resposta` recebe o valor. `emporio-caixa.ts` já importa de `emporio-vendas.ts`: se importar `saldoDoCaixa` de volta fechar um ciclo que o `tsc` ou a suíte acusem, mover as funções de saldo (`saldoDosMovimentos`, `saldoDaGaveta`, `saldoDoCaixa`, `saldoDaGerencia`) para um arquivo neutro em `src/lib/emporio/` e reexportá-las de `emporio-caixa.ts`, sem mudar quem as usa.
- [ ] **Step 4:** a troca continua sem recusar por saldo. Nada muda no Histórico nem na guarda do período.
- [ ] **Step 5:** em `endpoints.ts`, na entrada de `/api/v1/emporio/sales/:id/exchange`: acrescentar `cash_shortfall` ao exemplo e uma frase dizendo o que é.
- [ ] **Step 6:** `m281` verde; `npx tsx scripts/m129-emporio-decisoes-pendentes.test.ts` verde; `npm run test:docs-api`; `npx tsc --noEmit`; `npm run lint`; `npm run check`.
- [ ] **Step 7:** relatar. Não commitar.

### Task 8: a tela da troca mostra o aviso

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/trocar-form.tsx`
**Depende-de:** T2, T7
**Spec:** 8 (Q623)

**Interfaces:**
- Consumes: `aviso.atencao` (T2); `cash_shortfall` na resposta (T7).

- [ ] **Step 1:** no sucesso, se `cash_shortfall` vier maior que zero, chamar `aviso.atencao("A gaveta não tem esse valor. A troca foi registrada: confira o caixa.")` no lugar de `aviso.sucesso("Troca registrada.")`. O resto do sucesso (fechar, limpar, `router.refresh()`) fica igual.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. Esperado: limpos.
- [ ] **Step 3:** relatar. Não commitar.

### Task 9: roteiros de navegador

**Agente:** `prova-viva`
**Arquivos:** `scripts/navegador/_lib.py`, `scripts/navegador/emporio-escolha-com-busca.py` (novo), `scripts/_cenario-escolha-com-busca.ts` (novo), e os roteiros `scripts/navegador/emporio-*.py` que o Step 5 apontar
**Depende-de:** T3, T4a, T4b, T4c, T5, T6, T8, T10
**Spec:** 5.6 e 11

**Interfaces:**
- Consumes: o contrato de DOM da T1.
- Produces, em `_lib.py`: `escolher(rotulo, opcao)` ganha um terceiro ramo. Quando o gatilho tem `data-escolha-com-busca`, clica no botão, espera `aria-expanded="true"` e clica na opção cujo `[data-rotulo]` tem o texto exato `opcao`. Devolve `True`, "SEM CAMPO" ou "SEM OPCAO", como hoje. Os ramos do Radix e do `radiogroup` não mudam.
- Produces, em `_lib.py`: `buscar_na_escolha(rotulo, termo)`, que abre o campo, digita o termo e devolve a lista dos rótulos visíveis.

- [ ] **Step 1:** `_cenario-escolha-com-busca.ts`, travado por `exigirBancoLocal()`: uma loja, um fornecedor, uma categoria e 60 produtos de nome inventado, entre eles "ÓLEO MOTOR 15W40" e "RAÇÃO CÃO 15 KG".
- [ ] **Step 2:** o ramo novo de `escolher` e `buscar_na_escolha` em `_lib.py`.
- [ ] **Step 3:** `emporio-escolha-com-busca.py`, na Nova compra e no filtro de subcentro do A pagar. Um `confere` por caso:
  - "oleo" acha "ÓLEO MOTOR 15W40"; "15w40 oleo" também;
  - sem termo, a lista mostra 50 opções e a linha "Mostrando 50 de 60. Digite para achar.";
  - termo com um resultado só e Enter: o produto é escolhido e o painel continua aberto, sem enviar;
  - seta para baixo duas vezes e Enter escolhem a segunda opção;
  - Escape fecha a lista, o painel continua aberto e o foco está no botão;
  - salvar a compra sem produto: a recusa aparece e o foco cai no botão do produto;
  - no filtro, "Todos os subcentros" limpa `?centro=` da URL;
  - a 390 px de largura, a lista aberta não passa da borda direita da janela.
- [ ] **Step 4:** rodar o roteiro novo. Esperado: todos os `confere` verdes. Antes disso, desfazer de propósito a troca em `compra-form.tsx` no working tree, ver o roteiro FALHAR, e desfazer a quebra.
- [ ] **Step 5:** `npm run textos-defasados`. Corrigir cada roteiro apontado para a tela atual. Depois rodar, um por vez, os que usam os campos trocados: `emporio-comissao`, `emporio-f6a`, `emporio-financeiro-acordo`, `emporio-financeiro-credito`, `emporio-fiscal`, `emporio-fiscal-compras`, `emporio-franqueado`, `emporio-itens`, `emporio-maquinas-usadas`, `emporio-notas-destinos`, `emporio-notas-nfse`, `emporio-orcamento`, `emporio-romaneio`, `emporio-turno`, `emporio-ux-onda3` e `emporio-cheques`.
- [ ] **Step 6:** `emporio-ux-onda4`: os dois pontos do botão "Receber" a 390 px ficam verdes. Acrescentar um `confere` de que a célula "Deve" mostra "vence" a 390 px e outro de que a coluna "Vencimento" aparece a 1280 px.
- [ ] **Step 7:** no `emporio-cheques`, acrescentar: o bloco nasce fechado; abre; a busca pelo número acha o cheque; marcar e fechar mostra o resumo no botão.
- [ ] **Step 8:** relatar roteiro por roteiro (verde, ou vermelho com a causa). Encerrar o Chrome de testes. Não commitar.

### Task 10: a catraca

**Agente:** `prova-suite`
**Arquivos:** `scripts/check-repo.ts`, `CLAUDE.md`
**Depende-de:** T3, T4a, T4b, T4c
**Spec:** 5.5

- [ ] **Step 1:** conferência 23 em `scripts/check-repo.ts`, com o título `23. Lista que cresce usa a escolha com busca`. Em `src/app/(dashboard)/emporio` e `src/components/emporio`, reprova todo `<SelectItem` que tenha, nas seis linhas acima, um `.map(` sobre variável de nome `produtos`, `fornecedores`, `categorias`, `centros`, `vendedores`, `franqueados`, `clientes`, `marcas`, `candidatos`, `pecas` ou `componentes`. Sem linha de base: a contagem esperada é zero. A mensagem de falha diz o arquivo, a linha e "use EscolhaComBusca".
- [ ] **Step 2: ver falhar.** Recolocar de propósito um `SelectItem` sobre `produtos.map(` num arquivo de tela, rodar `npm run check` e ver a 23 reprovar com o arquivo certo. Desfazer.
- [ ] **Step 3:** `npm run check`. Esperado: 0 falhas, com a 23 listada.
- [ ] **Step 4:** em `CLAUDE.md`, "22 conferências" vira "23 conferências", e a lista ganha "campo de escolha de lista que cresce fora do componente com busca".
- [ ] **Step 5:** relatar. Não commitar.

### Task 11: fecho

**Agente:** sessão principal
**Arquivos:** `package.json`, `docs/agents/dividas.md`, `docs/agents/current-handoff.md`
**Depende-de:** todas

- [ ] **Step 1:** `package.json`: `test:m280` e `test:m281`, no padrão das outras.
- [ ] **Step 2:** `docs/agents/dividas.md`: sai a 5.76; na 5.74 sai o item da diferença da troca; entra a 5.77 com o que as tarefas relataram como pendente.
- [ ] **Step 3:** `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run textos-defasados`.
- [ ] **Step 4:** a suíte inteira, em quatro cópias do banco local, mais `m4`, `m19` e `m24` num banco vazio (o jeito está no handoff, em "Regras que ainda pegam").
- [ ] **Step 5:** todos os roteiros `emporio-*`, um por vez, com as sobras de cenário limpas antes de cada um. Vermelho de causa anterior entra no relatório com a causa.
- [ ] **Step 6:** juiz final (`prova-juiz`, Opus), com a spec e o range desde a `main`. Só a spec e o range: nenhum relato de quem implementou.
- [ ] **Step 7:** handoff atualizado (teto de 200 linhas), commit e push da branch de trabalho. CI verde.
- [ ] **Step 8:** relatório ao usuário, com o que passou, o que faltou e o que fica para o olho humano (aparelho real, tema escuro, produção). Só então pedir a autorização de merge e push na `main`.

## Ruling esperado de quem executa

- Se um campo da tabela das Tasks 4 tiver comportamento que o componente não cobre, não invente propriedade nova: registre o caso e deixe aquele campo no `Select`. Ele vira dívida, e a conferência 23 ganha a exceção com o motivo.
- Se um roteiro antigo ficar vermelho por texto de tela que mudou, confira na spec se a mudança foi pedida. Se não foi, o defeito é da tela.
- Qualquer coisa que peça schema, função nova na Equipe ou segmento é dos planos 2 e 3: pare e registre.
