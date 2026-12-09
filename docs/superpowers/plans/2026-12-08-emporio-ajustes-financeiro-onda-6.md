# Ajustes do financeiro, Onda 6: o Caixa em abas

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o Caixa deixa de ser uma tela comprida: as 13 seções empilhadas passam para cinco abas, e cada papel abre na aba que usa.

**Architecture:**
- Mesmo padrão do A pagar e do A receber: `AbasDaTela` (`_components/abas-da-tela.tsx`) com `?aba=` na URL, e funções puras em `src/lib/emporio/dinheiro-telas.ts` que decidem as abas visíveis e a aba aberta.
- A página do Caixa (`src/app/(dashboard)/emporio/caixa/page.tsx`) só monta a aba aberta. Nenhuma action, rota ou regra muda.
- Os links de outras telas para o Caixa passam a dizer a aba. O Manual, as figuras e os roteiros que abrem o Caixa acompanham.
- Sem migração.

**Tech Stack:** Next.js 16, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (B5; Q474 a Q477).

## Decisões do controlador (C200 a C206)

- **C200 (as abas e quem vê cada uma).** Cinco abas, nesta ordem fixa. Os nomes das variáveis são os de hoje na página.

  | valor | rótulo | o que mostra | aparece para |
  |---|---|---|---|
  | `gavetas` | Gavetas | "Caixas de cada loja" e a seção das entregas ("Aguardando o gerente" ou "Aguardando confirmação") | todos |
  | `contas` | Contas | "Saldo de cada lugar" (`CaixaPosicoes`), "Disponibilidades", "Contas bancárias" e "Limites bancários", cada uma com a condição de hoje | `veContas` |
  | `receber` | A receber | "A receber do cartão" (com a condição de hoje, `veContas`), "Cheques" e "Boletos" | todos |
  | `transferencias` | Transferências | "Transferir dinheiro" e "Transferências do período", cada uma com a condição de hoje | `(podeEscrever && origens.length > 0) \|\| ehGestor \|\| ehDinheiro` |
  | `movimentos` | Movimentos | "Movimentos" | todos |

- **C201 (a aba aberta).** A aba da URL vale se for uma das visíveis. Senão: quem tem `pode(papel, "dinheiro")` e vê a aba Contas abre em `contas`; os outros abrem em `gavetas` (Q476). Aba inválida ou escondida nunca dá erro: cai na aba inicial.
- **C202 (rótulo e endereço).**
  - Quando há entregas aguardando (`entregasRes.data.total > 0`), o rótulo da aba Gavetas é `Gavetas (N aguardando)`. O Financeiro, que abre em Contas, vê assim que há sangria ou malote para confirmar.
  - Todo link de aba leva `aba=` explícito, porque a aba inicial depende do papel. Ele preserva `empresa`, `loja`, `de` e `ate`, e larga as páginas (`pagina_ent`, `pagina_mov`).
  - A paginação das entregas e dos movimentos, o filtro de período das transferências, o filtro de empresa e o filtro de loja de `CaixaPosicoes` preservam a aba.
  - O `nav` das abas tem `aria-label="Abas do Caixa"`.
- **C203 (links de outras telas).** Cada link diz a aba:
  - `balcao.tsx` ("Ir para o Caixa"), `caixa-da-operacao.tsx` ("Abrir o caixa"), o aviso "caixa de ontem" do Início (`emporio-inicio.ts`), os dois itens do Meu Dia (`emporio-meu-dia.ts`: caixa aberto desde outro dia, dinheiro aguardando o gerente) e os passos `saldo_caixa` e `conta_pix` dos primeiros passos (`emporio-primeiros-passos.ts`) levam a `gavetas`;
  - o cartão "Posição de caixa" do Hoje (`financeiro-hoje.tsx`, o `enderecoDoCaixa()` sem `lugar`), o link sem conta do Início (`emporio-inicio.ts`, o `"/emporio/caixa"` do ramo sem conta) e o endereço antigo `/emporio/financeiro/caixa` sem conta (`enderecoDaTelaNova`) levam a `contas`;
  - links com `lugar=` não mudam: a página os manda ao extrato antes de ler a aba;
  - o menu e o mapa de páginas (`menu.ts`, `paginas.ts`) continuam com `/emporio/caixa` puro.
- **C204 (a página).**
  - Ficam acima das abas, em todas: o cabeçalho (com o botão "Entre empresas") e o filtro de empresa com a frase dele.
  - Sai o aviso "As taxas de cartão agora ficam em Configurações": as taxas viraram formas de pagamento na Onda 5a, e o aviso é só mais uma linha na tela.
  - As leituras que só servem a uma aba só rodam nela: `listarBoletosAction` (A receber), `listarLimitesAction` (Contas) e `listarTransferenciasAction` (Transferências). `lerCaixaAction`, as contas e as entregas continuam sempre: a aba Gavetas, a lista de origens e o rótulo da C202 dependem delas.
  - O conteúdo de cada seção não muda: mesmos títulos, tabelas, botões e condições.
- **C205 (Manual).**
  - A parte "Caixa" do Manual ganha um parágrafo sobre as abas: o nome de cada uma, o que tem, e que quem cuida do dinheiro abre em Contas e quem trabalha na loja abre em Gavetas.
  - Os textos que dizem "na seção X" do Caixa passam a dizer a aba, e "desça até" sai: `partes-consulta.tsx:41`, `partes-tarefa-2.tsx:402-405, 575, 657` e `partes-tarefa-4.tsx:414, 520, 564, 566` (linhas de 08/12; confira com `grep -n "seção" src/app/(dashboard)/manual/_conteudo/*.tsx`).
  - Palavras de busca da parte "caixa" no `indice.ts`: "abas do caixa", "aba contas", "aba gavetas".
- **C206 (figuras e roteiros).**
  - Cada figura e animação do Caixa (`figuras.ts`, `animacoes.ts`, `manual-emporio.py`, `manual-animacoes.py` e `manual-gifs.py`) abre com a aba explícita.
  - `caixa-gaveta` troca a marca 3 ("a seção Movimentos") por "a barra de abas do Caixa". Alvo: `document.querySelector('nav[aria-label="Abas do Caixa"]')`. Texto: "Gavetas, Contas, A receber, Transferências e Movimentos. Quem trabalha na loja abre em Gavetas."
  - `caixa-cartao-cheques` abre em `?aba=receber` e troca a marca 3 (o botão Transferir dinheiro, que foi para outra aba) pela seção Boletos. Texto: "Boletos em aberto, com o que falta receber."
  - `caixa-entregas` abre em `?aba=gavetas`, e a função `so_caixas_e_entregas` só esconde o que ainda existe na aba.
  - Nenhum roteiro existente tem `confere` afrouxado: quem procura uma seção que mudou de aba passa a abrir a aba certa.

- **O que NÃO muda:** actions, rotas, permissões, o extrato (`/emporio/caixa/extrato`), a conciliação, o Entre empresas, o A receber e as outras telas (Q477).

## Global Constraints

- Invariantes do `CLAUDE.md`: nada de travessão; nada de heredoc com escape; sem migração; nenhuma regra de negócio sai de `src/lib/actions`.
- `npm run check` com 0 falhas. Tela só com tokens e o kit. Textos de tela e de Manual em português simples.
- Nenhuma asserção existente muda, com uma exceção: a `m85` (linha 340 em 08/12), que confere o href do item do Meu Dia, passa a esperar `/emporio/caixa?aba=gavetas`. O relato cita qualquer arquivo de suíte tocado.
- Subagentes nunca usam `run_in_background`. As URLs locais vão inline (`DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`). Ninguém toca o Neon nem a conta Da Mata. Roteiros só no Chrome de testes (`npm run navegador`), com a aba fechada ao terminar.
- Suítes novas: `test:m215` e `test:m216`, cada uma com a entrada no `package.json`.

## Review Focus

1. **O Financeiro sem papel de gestor:** abre em Contas. Com uma sangria pendente, a aba diz `Gavetas (1 aguardando)`, e nela ele confirma (Tasks 2 e 3).
2. **Aba escondida na URL:** o Vendedor abre `/emporio/caixa?aba=contas` e cai em Gavetas, sem ver saldo de conta (Tasks 1 e 3).
3. **Filtros que atravessam:** trocar de página nos Movimentos, trocar o período das transferências e trocar a empresa mantêm a aba. Trocar de aba mantém a empresa (Task 3).
4. **Endereços antigos:** `/emporio/caixa?lugar=conta:X` continua indo ao extrato. `/emporio/financeiro/caixa` abre na aba Contas (Tasks 1 e 3).
5. **Celular, 390 px:** as cinco abas quebram em linhas, sem rolagem horizontal da página (Task 3).

---

### Task 1: As abas, puras, e os links de outras telas (C200, C201, C203)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/emporio/dinheiro-telas.ts`, `src/app/(dashboard)/emporio/_components/balcao.tsx`, `src/app/(dashboard)/emporio/_components/caixa-da-operacao.tsx`, `src/app/(dashboard)/emporio/_components/financeiro-hoje.tsx`, `src/lib/actions/emporio-inicio.ts`, `src/lib/actions/emporio-meu-dia.ts`, `src/lib/actions/emporio-primeiros-passos.ts`, `scripts/m85-emporio-f5.test.ts` (só a asserção da exceção)
- Test: `scripts/m215-emporio-caixa-abas.test.ts` (`test:m215`)

**Interfaces (produz, em `dinheiro-telas.ts`):**
```ts
export type AbaDoCaixa = "gavetas" | "contas" | "receber" | "transferencias" | "movimentos";
export const ROTULO_DA_ABA_DO_CAIXA: Record<AbaDoCaixa, string>; // "Gavetas", "Contas", "A receber", "Transferências", "Movimentos"
export function abasDoCaixa(p: { veContas: boolean; transfere: boolean }): AbaDoCaixa[]; // na ordem da C200
export function abaDoCaixa(aba: string | undefined, visiveis: readonly AbaDoCaixa[], cuidaDoDinheiro: boolean): AbaDoCaixa; // C201
export function enderecoDoCaixa(aba: AbaDoCaixa, extras?: Record<string, string | undefined>): string;
// "/emporio/caixa?aba=<aba>" seguido dos extras não vazios, na ordem em que vêm
```

- [ ] Escrever a `m215` antes, rodar e ver falhar:
  - `abasDoCaixa({ veContas: false, transfere: false })` é `["gavetas", "receber", "movimentos"]`; com os dois `true`, as cinco na ordem da C200;
  - `abaDoCaixa(undefined, cinco, true)` é `"contas"`; `abaDoCaixa(undefined, cinco, false)` é `"gavetas"`;
  - `abaDoCaixa("contas", ["gavetas", "receber", "movimentos"], true)` é `"gavetas"` (Review Focus 2);
  - `abaDoCaixa("xyz", cinco, false)` é `"gavetas"`; `abaDoCaixa("movimentos", cinco, true)` é `"movimentos"`;
  - `enderecoDoCaixa("gavetas")` é `"/emporio/caixa?aba=gavetas"`; `enderecoDoCaixa("contas", { empresa: "e1", loja: "", de: "2026-12-01" })` é `"/emporio/caixa?aba=contas&empresa=e1&de=2026-12-01"`;
  - `enderecoDaTelaNova("/emporio/financeiro/caixa", {})` é `"/emporio/caixa?aba=contas"`. Com `conta: "c1"`, o resultado tem `lugar=conta%3Ac1` (Review Focus 4);
  - no banco local: o item "aguardando o gerente" do Meu Dia e o aviso "caixa de ontem" do Início têm href `/emporio/caixa?aba=gavetas`; os passos `saldo_caixa` e `conta_pix` também.
- [ ] Implementar as funções e trocar os links da C203. Os dois componentes de cliente (`balcao.tsx`, `caixa-da-operacao.tsx`) podem importar `enderecoDoCaixa` só se `dinheiro-telas.ts` não arrastar código de servidor (confira os imports). Senão, usam o texto `"/emporio/caixa?aba=gavetas"`.
- [ ] Rodar `test:m215`, `test:m85`, `test:m133` e `test:m92` (URL inline). Esperado: verdes. Rodar `npx tsc --noEmit` e `npm run check`.
- [ ] Commit (pela sessão principal): `Empório: abas do Caixa, puras, e os links que dizem a aba`.

### Task 2: O Caixa em abas (C202, C204)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/caixa/page.tsx`. Se precisar, o tipo de `searchParams` e `FiltrosDaPosicao` (`_components/caixa-posicoes.tsx`) ganham `aba`.

**Interfaces:**
- Consome: `abasDoCaixa`, `abaDoCaixa`, `enderecoDoCaixa` e `ROTULO_DA_ABA_DO_CAIXA` da Task 1, e `AbasDaTela`.

- [ ] Implementar a C202 e a C204 na página, com as seções da C200 em cada aba. As seções continuam no `page.tsx`, sem mudar de arquivo: o diff fica legível como "o mesmo JSX, dentro da aba".
- [ ] Rodar `npx tsc --noEmit`, `npm run check` e `npm run lint` na pasta do Caixa.
- [ ] Abrir no navegador (`next dev`, Chrome de testes) com o dono do seed e conferir que as cinco abas aparecem, que abre em Contas e que cada aba mostra o seu grupo. A prova completa é a Task 3.
- [ ] Commit: `Empório: o Caixa em abas (Gavetas, Contas, A receber, Transferências, Movimentos)`.

### Task 3: Roteiro novo das abas do Caixa

**Agente:** `prova-viva`.

**Files:**
- Create: `scripts/navegador/emporio-caixa-abas.py` e, se precisar, o cenário dele (`scripts/_cenario-emporio-caixa-abas.ts`)

- [ ] O roteiro prova pela tela, com uma sessão por papel (dono, gestor, vendedor e um usuário só Financeiro, se o seed tiver; senão o cenário cria um):
  - o dono e o Financeiro abrem em Contas, e o gestor e o vendedor abrem em Gavetas;
  - o vendedor não vê a aba Contas, e `?aba=contas` o deixa em Gavetas (Review Focus 2);
  - com uma sangria pendente, o Financeiro vê `Gavetas (1 aguardando)` e confirma por ela (Review Focus 1);
  - cada aba mostra os títulos da C200, e só eles; o aviso das taxas de cartão não existe mais;
  - Review Focus 3: a página 2 dos Movimentos, o período das transferências e a troca de empresa mantêm a aba;
  - Review Focus 4: `?lugar=conta:<id>` cai no extrato, e `/emporio/financeiro/caixa` abre na aba Contas;
  - Review Focus 5: a 390 px, as abas quebram em linhas e `document.documentElement.scrollWidth` não passa da largura da janela.
- [ ] Provar nos dois sentidos: com a C201 desfeita de propósito (sempre `gavetas`), o roteiro reprova; com ela de volta, passa. O relato traz as duas saídas.
- [ ] Commit: `Roteiro: as abas do Caixa, Onda 6`.

### Task 4: Manual e figuras do Caixa (C205, C206)

**Agente:** `prova-viva`.

**Files:**
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-*.tsx` (as linhas da C205), `indice.ts`, `figuras.ts`, `animacoes.ts`, `scripts/navegador/manual-emporio.py`, `scripts/navegador/manual-animacoes.py`, `scripts/navegador/manual-gifs.py`
- Test: `scripts/m216-emporio-busca-do-manual-onda6.test.ts` (`test:m216`): "abas do caixa" e "aba contas" acham a parte "caixa", como fazem a `m212` e a `m214`

- [ ] Escrever a `m216`, rodar e ver falhar. Implementar a C205 e a parte das figuras da C206. Rodar a `m216`, `test:m214` e `npm run check`.
- [ ] Refazer as figuras do Caixa, uma de cada vez (`FIGURAS=<id>` no `manual-emporio`): `caixa-gaveta`, `caixa-conferir`, `caixa-abrir`, `caixa-sangria`, `caixa-encerrar`, `caixa-entregas` e `caixa-cartao-cheques`. Reverter os PNGs que mudarem sem pertencer a essa lista. Refazer a animação `conta-pix-cadastrar` só se o roteiro dela aceitar uma por vez. Senão, o relato diz que ela ficou com a imagem antiga.
- [ ] Commit: `Manual: o Caixa em abas, textos e figuras`.

### Task 5: Roteiros existentes que abrem o Caixa, de A a E

**Agente:** `prova-viva`.

**Files:** os roteiros de `scripts/navegador/` cujo nome vai de `emporio-a` a `emporio-e`, achados com `grep -l "emporio/caixa" scripts/navegador/emporio-*.py`. Em 08/12 eram: `emporio-ajustes-financeiro`, `emporio-antecipacao`, `emporio-arquivar-e-agendados`, `emporio-boleto`, `emporio-caixa-vendas`, `emporio-cartoes`, `emporio-cheque-duas-etapas`, `emporio-cheques`, `emporio-cliente-menu`, `emporio-conciliacao`, `emporio-conferir-cartao`, `emporio-contas-pix`, `emporio-data-da-baixa`, `emporio-desconto-e-lote`, `emporio-encontro-de-contas`, `emporio-entre-empresas` e `emporio-estorno`.

- [ ] Rodar cada roteiro da lista. No que reprovar porque a seção mudou de aba, o `ir(...)` passa a abrir a aba certa (`/emporio/caixa?aba=<aba>`). Nenhum `confere` é removido nem afrouxado (C206). Reprovação por outro motivo vai para o relato, sem conserto.
- [ ] Ao fim, todos os da lista verdes. O relato traz a lista com o resultado de cada um.
- [ ] Commit: `Roteiros: o Caixa em abas (A a E)`.

### Task 6: Roteiros existentes que abrem o Caixa, de F a Z

**Agente:** `prova-viva`.

**Files:** os roteiros de `emporio-f` em diante, pelo mesmo `grep`. Em 08/12 eram: `emporio-f3a`, `emporio-f3b`, `emporio-financeiro-casa`, `emporio-juros-e-multa`, `emporio-paginacao-listas`, `emporio-sangria-e-gaveta`, `emporio-tesouraria`, `emporio-titulos-e-previsao`, `emporio-turno`, `emporio-ux-onda1` e `emporio-ux-onda2`.

- [ ] Os mesmos passos da Task 5.
- [ ] Commit: `Roteiros: o Caixa em abas (F a Z)`.

## Encerramento

1. `npm run test:all` com as URLs locais, sem roteiro rodando ao mesmo tempo. A `m155` (dívida 5.52) não conta.
2. O juiz (`prova-juiz`, sonnet) julga o range.
3. A dívida 5.58 recebe o que ficou de fora.
4. Atualizar o handoff antes do merge.
5. Pedir ao usuário o merge e o push. Sem migração.
