# Empório: centros de custo, a finalidade dos nós de sistema e o "Novo centro" (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. O protocolo de ondas é o da skill `orquestrar-ondas`: subagente não commita, a sessão principal commita uma tarefa por vez, com o `HEAD` fresco.

**Goal:** a Laiza (Da Mata) acha onde criar um centro de custo novo, vê para que serve cada nó de sistema, e consegue desfazer sozinha pela tela o que o renome dos nós 1.1 a 1.9 causou: voltar os nomes, criar os grupos dela e mover cada nó de sistema para dentro do grupo certo.

**Architecture:** só tela mais um módulo puro. Um mapa único `system_key -> { nome_original, tipo, finalidade }` (módulo sem React e sem banco, em `src/lib/emporio/`) alimenta a árvore, o painel de editar, o novo painel "Novo centro" e o Manual; a `estrutura.ts` passa a ler os nomes originais dele, para o nome de fábrica existir em um lugar só. A criação usa `POST /api/v1/emporio/cost-centers` como está (`name`, `description`, `parent_id`): nenhuma rota, action de negócio ou schema muda.

**Tech Stack:** Next.js 16 (client components), kit `src/components/ui/` (`FormSheet`, `Field`, `Select`, `Badge`, `Button`), suíte `tsx` sem banco, roteiro de navegador em Python (`npm run navegador`).

**Spec:** [docs/superpowers/specs/2026-12-21-emporio-ajustes-21-12-design.md](../specs/2026-12-21-emporio-ajustes-21-12-design.md), itens C-1 e C-2, decisão Q511, frente F1.

Branch de trabalho: a spec chama a frente de `emporio-centros-21-12`. A branch atual é `emporio-ajustes-21-12`; confirme com o usuário se a F1 sai de uma branch própria (a spec manda) antes do primeiro commit. Sem migração (o schema não muda: ver "Conferência sem migração" abaixo).

## Conferência sem migração (lida no código em 21/12)

- `POST /api/v1/emporio/cost-centers` já aceita `parent_id` de qualquer centro que `exigirPaiQueAceita` aprove, **inclusive a raiz** (a raiz tem `system_key` nulo, está ativa e não tem lançamentos). Então "Novo centro" na raiz do tipo é a rota de hoje, sem mudança. O tipo do centro novo vem do pai (`type: pai.type`), então o painel não manda `type`.
- `moverCentroAction` **já move nó de sistema** para dentro de grupo (comentário C64 no código; suíte `test:m164`). As únicas recusas são: raiz não se move, ciclo, tipo diferente, destino que não aceita filho. O destino NÃO precisa ficar vazio de lançamentos no nó movido: o `a_classificar` com 12 lançamentos se move normalmente (as checagens de lançamento valem para o DESTINO).
- `editarCentroAction` **edita nome de nó de sistema** (nenhuma recusa). "Voltar ao nome original" é um `PATCH { name }`: a rota `[id]` já serve.
- O lançamento automático acha o nó por `system_key` (`idDoCentroDeSistema`), nunca por nome nem por posição. Mover ou renomear não muda para onde o sistema lança.
- Nada de "action de escrita nova": a conferência de `registrarNoHistorico` e a de guarda do período do `npm run check` não se aplicam a esta frente (`criarCentroAction`, `editarCentroAction` e `moverCentroAction` já cumprem).

## Global Constraints

- Texto de tela, comentário, Manual e commit em português; **nunca o travessão** (U+2014).
- Ordem de entrega: o módulo puro (T1) antes da tela; não há action nem rota nova.
- Nenhuma mudança em `src/lib/actions/`, `src/app/api/` ou `prisma/`.
- O nome de campo é o da API (`name`, `description`, `parent_id`), conforme a costura 1. O tipo (Despesa ou Receita) é só de tela: não vai no corpo e não entra no `ORDEM` do painel.
- Painel de escrita é a receita do `.claude/rules/ui.md`: `FormSheet`, `ORDEM`, `useErrosDeFormulario`, `<Field id={err.idDe(...)} error={err.erros.campo}>` para TODO campo do `ORDEM`, `err.doServidor(res)` na recusa, `err.limparCampo` em todo `onChange`, `ConfirmarDescarte` ao fechar sujo. Só token semântico (`text-texto-secundario`, `bg-primaria-suave` etc.), nada de cor crua do Tailwind; nenhum `<input type="number">`.
- O título da tela continua no `CabecalhoDaTela` (conferência de título padrão).
- XML, CNPJ ou nome real da Agromax/Da Mata não entram em teste nem em roteiro (repositório público): o roteiro usa nomes inventados e o prefixo `CC `.
- **O agente não escreve dado da Da Mata** (Q511): nenhum script, migração ou chamada contra produção. A correção dos dados é da Laiza, pela tela, depois do deploy.
- Subagente não commita nem roda `git stash`, `reset`, `checkout` ou `restore`; a sessão principal commita. Ninguém recebe a autorização de merge, push na `main` ou deploy (invariante 7).

## O contrato (costura 1: fixado aqui, ninguém inventa nome na execução)

Arquivo novo `src/lib/emporio/nos-de-sistema.ts` (puro: sem React, sem `@/lib/prisma`, só `import type` do enum):

```ts
import type { EmporioCostCenterSystemKey } from "@/generated/prisma/enums";

export type DadosDoNoDeSistema = {
  /** O nome de fábrica, o mesmo da migração e de `garantirEstruturaDoEmporio`. */
  nome_original: string;
  tipo: "despesa" | "receita";
  /** A frase que completa "O sistema lança aqui: ", em minúscula e SEM ponto final. */
  finalidade: string;
};

/** Os 14 valores do enum, na mesma ordem de `NOS_DE_SISTEMA` em `estrutura.ts`. O `Record` faz o `tsc` reprovar chave esquecida. */
export const NOS_DE_SISTEMA_DO_EMPORIO: Record<EmporioCostCenterSystemKey, DadosDoNoDeSistema>;

/** null para chave nula ou desconhecida (a raiz, ou um valor que o enum ainda não tem). */
export function dadosDoNoDeSistema(chave: string | null): DadosDoNoDeSistema | null;

/** O nó tem `system_key`, e o nome atual difere do original (comparação exata depois de `trim`). */
export function foiRenomeado(c: { system_key: string | null; name: string }): boolean;

type CentroDaLista = {
  id: string; name: string; code_label: string | null; parent_id: string | null;
  type: "despesa" | "receita"; system_key: string | null; active: boolean; entries_count: number;
};

/**
 * Onde um centro novo pode ficar: a raiz do tipo (parent_id nulo) e todo centro do tipo que está
 * ativo, não é de sistema e não tem lançamentos. Cada item traz o caminho "Despesas > Grupo > Sub"
 * (com `rotuloDoCentro` de `centros.ts`). A raiz vem primeiro; o resto na ordem recebida.
 * O servidor continua sendo a palavra final (padrão de despesa fixa ou regra só ele conhece).
 */
export function lugaresParaCentroNovo(centros: CentroDaLista[], tipo: "despesa" | "receita"): { id: string; caminho: string }[];

/** Por que NÃO há "Novo subcentro" neste nó de sistema, ou null. Só para nó com `system_key`. */
export function motivoSemSubcentroDoSistema(c: { system_key: string | null; name: string }): string | null;
```

**Os 14 nomes originais** (literais; são os de `NOS_DE_SISTEMA` hoje): `mercadorias` Mercadorias para revenda (despesa); `frete` Frete de entrega (despesa); `taxas_cartao` Taxas de cartão (despesa); `antecipacao` Antecipação de recebíveis (despesa); `diferenca_caixa_falta` Diferença de caixa (falta) (despesa); `devolucoes` Devoluções de vendas (despesa); `tarifas_bancarias` Tarifas bancárias (despesa); `a_classificar` A classificar (despesa); `vendas` Vendas (receita); `acordo` Acordo de fiado (receita); `diferenca_caixa_sobra` Diferença de caixa (sobra) (receita); `receitas_a_classificar` Receitas a classificar (receita); `entre_empresas_receber` Entre empresas (a receber) (receita); `entre_empresas_pagar` Entre empresas (a pagar) (despesa).

**As finalidades, rascunho a CONFIRMAR no código antes de gravar** (o executor confere cada uma nos pontos de uso: `grep -rn "idDoCentroDeSistema" src` e os arquivos citados; onde o rascunho divergir do que o código faz, vale o código, e a divergência vai no relato):

| `system_key` | finalidade (depois de "O sistema lança aqui: ") |
|---|---|
| `mercadorias` | a compra de mercadorias para revenda |
| `frete` | o frete das entregas |
| `taxas_cartao` | as taxas que o cartão cobra |
| `antecipacao` | o custo das antecipações de recebíveis do cartão |
| `diferenca_caixa_falta` | a falta apurada no fechamento do caixa |
| `devolucoes` | as devoluções de vendas |
| `tarifas_bancarias` | as tarifas cobradas pelo banco |
| `a_classificar` | a despesa lançada sem centro escolhido, até alguém reclassificar |
| `vendas` | o valor das vendas |
| `acordo` | o que se recebe nos acordos de fiado |
| `diferenca_caixa_sobra` | a sobra apurada no fechamento do caixa |
| `receitas_a_classificar` | a receita sem centro definido, até alguém classificar |
| `entre_empresas_receber` | o que uma empresa do grupo tem a receber de outra |
| `entre_empresas_pagar` | o que uma empresa do grupo tem a pagar a outra |

**Textos de tela fixos (copiar literalmente):**

- Linha da árvore, nó de sistema: `O sistema lança aqui: ${finalidade}.` e, quando `foiRenomeado`, `Nome original: ${nome_original}.` (extensão aditiva: sem ela, quem renomeou não sabe qual nó é qual).
- `motivoSemSubcentroDoSistema`: `Este centro é do sistema (o sistema lança aqui: ${finalidade}) e não recebe subcentros. Para criar um centro novo, use Novo centro, no topo da tela. Para agrupar, crie o grupo e mova este centro para dentro dele.`
- Aviso no painel de editar, só nó de sistema: `Este centro é do sistema: ele recebe ${finalidade}. Trocar o nome não muda o que o sistema lança aqui. Para organizar em grupos, crie o grupo e mova este centro para dentro dele.`
- Botão no painel de editar, só quando `foiRenomeado`: `Voltar ao nome original (${nome_original})`. Comportamento padrão a CONFIRMAR (ver "Ambiguidades"): preenche o campo Nome com o original; a pessoa confirma com Salvar.
- Painel "Novo centro": título `Novo centro`; descrição `Escolha o tipo e onde ele fica. Ele entra no fim da lista. O código é gerado pelo sistema e não muda.`; campos nesta ordem visual: `Tipo` (Despesa ou Receita, padrão Despesa), `Onde fica` (id `parent_id`), `Nome` (id `name`, obrigatório, erro local `Dê um nome ao centro.`), `Descrição` (id `description`); botão de envio `Criar centro`; sucesso `Centro ${nome} criado.`; erro local de `Onde fica` vazio: `Escolha onde o centro fica.`.

## Review Focus

1. **O ciclo da Laiza do começo ao fim** (voltar nomes, criar grupo, mover nó de sistema com lançamentos para dentro dele, ver os lançamentos seguindo no nó): é o que o roteiro T7 prova. Se esse caminho quebrar, a frente não serve.
2. **O nome original em um lugar só.** `estrutura.ts` e o mapa não podem divergir: a suíte T2 confere os 14 nomes literais, e T1 faz `estrutura.ts` ler do mapa.
3. **A finalidade escrita errada engana a cliente** mais do que a falta dela. Cada frase é conferida no ponto de uso do `system_key` (T1) e relida pelo juiz (T9).
4. **Lista de "Onde fica" mais larga que a do servidor** (padrão de despesa fixa ou regra): a recusa `HAS_DEFAULTS` volta embaixo do campo `Onde fica` (campo `parent_id`), sem engolir. Coberto no roteiro.
5. **A limpeza do cenário de navegador** (risco real, achado na leitura): `scripts/_cenario-emporio-centros-de-custo.ts` apaga todo centro com nome `CC *` e aborta com "A limpeza deixou centros CC para tras" se um `CC *` ainda tiver filho. Um roteiro que mova nó de sistema para dentro de um grupo `CC *` e seja interrompido trava o cenário seguinte. T7 acrescenta ao cenário o retorno dos nós de sistema (nome de fábrica e raiz) ANTES da limpeza, e o roteiro nunca renomeia nó de sistema para um nome com o prefixo `CC ` (o cenário o apagaria).

## Ondas

| onda | tarefas | por quê juntas |
|---|---|---|
| 1 | T1, T2 | `Arquivos:` disjuntos; a suíte nasce da spec, em paralelo a quem implementa |
| 2 | T3, T4, T6 | só dependem de T1; `Arquivos:` disjuntos entre si |
| 3 | T5 | a árvore importa o `NovoCentroForm` (T3) e o mapa (T1) |
| 4 | T7 | roteiro e cenário: precisam da tela inteira e do Manual commitados |
| 5 | T8 | rodada final da área, textos defasados, figuras do Manual |
| 6 | T9 | juiz independente (opus), nunca vê o relato de quem implementou |

Commits (sessão principal, `HEAD` fresco antes de cada um): um por tarefa, na ordem da onda. Um registro de progresso por onda.

---

### Task T1: O mapa dos nós de sistema (módulo puro) e a `estrutura.ts` lendo dele

**Agente:** `servidor-acao`
**Arquivos:**
- Create: `src/lib/emporio/nos-de-sistema.ts`
- Modify: `src/lib/emporio/estrutura.ts` (só a constante `NOS_DE_SISTEMA`: `nome` e `tipo` passam a vir de `NOS_DE_SISTEMA_DO_EMPORIO`; a ordem e a lógica de criação ficam)
**Depende-de:** nenhuma
**Spec:** seção 2 (Q511) e seção 4 (F1) da spec.

**Objetivo:** o módulo do contrato acima, sem mudar o que `garantirEstruturaDoEmporio` cria (mesmos nomes, ordem e tipos).

**Decisões já tomadas (execute, não redecida):**
- O mapa vive em módulo puro para a tela client poder importá-lo; ele NÃO importa `@/lib/prisma` nem nada de servidor (só `import type` do enum e `rotuloDoCentro` de `./centros`).
- `Record<EmporioCostCenterSystemKey, ...>` é obrigatório: chave nova no enum quebra o `tsc` até alguém escrever a finalidade.
- A lista `NOS_DE_SISTEMA` de `estrutura.ts` conserva a ORDEM atual (a `sort_order` da conta nova depende dela). Reescreva-a como `(Object.keys(NOS_DE_SISTEMA_DO_EMPORIO) as ChaveDeSistema[]).map(...)` só se a ordem de inserção das chaves do objeto for garantida igual; senão, deixe a lista de chaves explícita e leia só `nome` e `tipo` do mapa.
- Sem travessão em nenhum texto.

- [ ] **Step 1:** Para cada `system_key`, ache os pontos de uso (`grep -rn "idDoCentroDeSistema\|system_key" src --include=*.ts`, `entra-na-dre.ts`, `emporio-dre-caixa.ts`, `emporio-caixa.ts`, `emporio-entre-empresas.ts`, `centros-planilha.ts`) e confira a frase da tabela. Corrija o rascunho onde o código diga outra coisa.
- [ ] **Step 2:** Escreva `nos-de-sistema.ts` com as cinco exportações do contrato e o JSDoc de cada uma.
- [ ] **Step 3:** Em `estrutura.ts`, troque os literais de `nome` e `tipo` pela leitura do mapa. `npx tsc --noEmit` limpo.
- [ ] **Step 4:** Rode a suíte de T2 (`npm run test:m239`, sem banco) e `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" npm run test:m164` (o `m164` cobre o nó de sistema dentro de grupo e a estrutura criada) e a `test:m138`. Tudo verde, com a URL do Docker inline.

**Contrato:** o bloco "O contrato" acima.
**Proibido tocar:** `src/lib/actions/`, `src/app/api/`, `prisma/`, qualquer `.tsx`.
**Pronto quando:** `tsc` limpo, `m239` (parte do mapa) verde, `m164` e `m138` verdes, diff de `estrutura.ts` só nas duas propriedades.

---

### Task T2: A suíte sem banco do mapa, escrita da spec

**Agente:** `prova-suite`
**Arquivos:**
- Create: `scripts/m239-emporio-nos-de-sistema.test.ts`
- Modify: `package.json` (entrada `"test:m239": "tsx scripts/m239-emporio-nos-de-sistema.test.ts"`, logo depois da `test:m238`)
**Depende-de:** nenhuma (escreve do contrato, sem ler a implementação de T1)
**Spec:** seção 4 (F1) da spec e o bloco "O contrato" deste plano.

**Objetivo:** travar o mapa e os dois ajudantes puros. Confira antes que `m239` é o próximo número livre (`grep -o '"test:m[0-9]*"' package.json | sort -t m -k2 -n | tail -1`); o texto impresso aponta o Módulo 39 (Empório), frente F1 de 21/12.

**Decisões já tomadas:** estilo da `m236` (função `check`, contador de falhas, `process.exit(1)` se houver, sem banco, sem `exigirBancoLocal`). Imports com `await import` ou estáticos de `../src/lib/emporio/nos-de-sistema`, de `../src/lib/emporio/centros` e do enum `@/generated/prisma/enums`.

- [ ] **Step 1: Casos**, com estes valores:
  - o enum `EmporioCostCenterSystemKey` tem exatamente 14 valores e `Object.keys(NOS_DE_SISTEMA_DO_EMPORIO)` os cobre, sem sobra nem falta;
  - os 14 `nome_original` e `tipo` batem LITERALMENTE com a lista "Os 14 nomes originais" do plano (copie a lista na suíte); 9 de despesa e 5 de receita: despesa = mercadorias, frete, taxas_cartao, antecipacao, diferenca_caixa_falta, devolucoes, tarifas_bancarias, a_classificar, entre_empresas_pagar (9); receita = vendas, acordo, diferenca_caixa_sobra, receitas_a_classificar, entre_empresas_receber (5);
  - toda `finalidade` não é vazia, não começa com maiúscula, não termina com ponto, e nenhum texto do mapa tem U+2014;
  - `dadosDoNoDeSistema(null)` e `dadosDoNoDeSistema("inventado")` dão `null`; `dadosDoNoDeSistema("frete")?.nome_original` é `"Frete de entrega"`;
  - `foiRenomeado({ system_key: "frete", name: "Custos de produção" })` é `true`; com `name: "Frete de entrega"` ou `"  Frete de entrega "` é `false`; com `system_key: null` é `false`;
  - `lugaresParaCentroNovo`, numa lista de: raiz Despesas, raiz Receitas, grupo `G` (despesa, ativo, 0 lançamentos, filho da raiz), folha `F` com 2 lançamentos, nó de sistema `S` (`system_key: "frete"`), centro inativo `I`, centro de receita `R`: para `despesa` devolve Despesas (primeiro), `G`, e NÃO devolve `F`, `S`, `I`, `R`, nem a raiz Receitas; para `receita` devolve só Receitas e `R`; o `caminho` de `G` é `"Despesas > G"` e usa o `code_label` quando há (`"Despesas > 01.02 G"`);
  - `motivoSemSubcentroDoSistema({ system_key: "taxas_cartao", name: "x" })` contém `"o sistema lança aqui: "`, a finalidade e `"Novo centro"`; com `system_key: null` dá `null`.
  - a busca do Manual: `partesQueBatem("novo centro", PARTES_DO_EMPORIO)` e `partesQueBatem("voltar ao nome original", ...)` trazem `centros-de-custo` e não trazem todas as partes. **Estes dois casos ficam vermelhos até T6, de propósito.**
- [ ] **Step 2: Provar nos dois sentidos.** Com T1 pronto, rode `npm run test:m239` (tudo verde exceto os dois do Manual). Quebre de propósito (por exemplo, troque `a_classificar` para `"A Classificar"` no literal da suíte, ou tire uma chave do mapa) e veja o caso certo reprovar; desfaça com a mesma edição. Rode `npm run check` (reprova suíte sem entrada no `package.json`).

**Proibido tocar:** `src/`.
**Pronto quando:** a suíte existe, está no `package.json`, reprovou ao ser quebrada e passou ao ser desfeita.

---

### Task T3: O painel "Novo centro"

**Agente:** `tela-pagina`
**Arquivos:**
- Create: `src/app/(dashboard)/emporio/centros-de-custo/_components/novo-centro-form.tsx`
**Depende-de:** T1
**Spec:** seção 2 (Q511) e seção 4 (F1) da spec; item 1 do pedido.

**Objetivo:** `export function NovoCentroForm({ centros }: { centros: CentroView[] })`, um painel `FormSheet` com o gatilho `Novo centro` (botão `outline`, `sm`), que cria um centro em qualquer lugar que aceite filho.

**Decisões já tomadas (execute, não redecida):**
- Reusa `POST /api/v1/emporio/cost-centers` com `{ name, description, parent_id }`. Nada de rota nova.
- `Tipo` é um `Select` de dois itens; mudar o tipo recoloca `Onde fica` na raiz do tipo novo. `Onde fica` é um `Select` com `lugaresParaCentroNovo(centros, tipo)` (de T1); padrão: a raiz do tipo.
- `ORDEM = ["parent_id", "name", "description"] as const`, com `useErrosDeFormulario(ORDEM, "novo-centro")`. `Tipo` não é campo da API: um `<Field label="Tipo" id="tipo-do-centro">` sem `error`, fora do `ORDEM`.
- Erro local e do servidor chegam embaixo do campo: `HAS_DEFAULTS`, `HAS_ENTRIES`, `PARENT_INACTIVE` e `SYSTEM_NODE` (campo `parent_id`) aparecem sob `Onde fica`.
- `ConfirmarDescarte` ao fechar sujo (nome ou descrição digitados), como o `NovoSubcentroForm`. Sucesso: `aviso.sucesso(...)`, fecha, zera, `router.refresh()`.
- Só aparece para `podeEscrever` (quem monta é a árvore, T5).

**Contrato:** textos fixos "Painel Novo centro" do bloco de textos acima; nomes de campo `parent_id`, `name`, `description`.
**Proibido tocar:** `arvore.tsx`, `centro-form.tsx`, `page.tsx` (são de T4 e T5), `src/lib/`.

- [ ] **Step 1:** Escreva o componente seguindo o `NovoSubcentroForm` de `centro-form.tsx` como modelo (leia-o; não o edite) e o `MoverCentroForm` para o `Select`.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint` e `npm run check` (as conferências do painel no kit, do `<Field error=>` por campo do `ORDEM`, da recusa do servidor não engolida e da cor crua ficam limpas).
- [ ] **Step 3:** Sem commit; relate os arquivos tocados.

**Pronto quando:** o componente compila e o `check` fica limpo. (A tela só o monta em T5; a prova é do roteiro T7.)

---

### Task T4: Editar nó de sistema: finalidade, aviso e "Voltar ao nome original"; texto do cabeçalho

**Agente:** `tela-pagina`
**Arquivos:**
- Modify: `src/app/(dashboard)/emporio/centros-de-custo/_components/centro-form.tsx` (só `EditarCentroForm`)
- Modify: `src/app/(dashboard)/emporio/centros-de-custo/page.tsx` (só o texto do `CabecalhoDaTela`)
**Depende-de:** T1
**Spec:** seção 2 (Q511); itens 2 (painel), 3 e 4 do pedido.

**Objetivo:** no painel de editar de um centro com `system_key`: a finalidade e o aviso de renome visíveis; quando `foiRenomeado`, o botão `Voltar ao nome original (...)`.

**Decisões já tomadas:**
- O aviso e o botão usam `dadosDoNoDeSistema(centro.system_key)` e `foiRenomeado(centro)` de T1; nenhum texto de finalidade é digitado de novo na tela.
- O botão é `type="button"` (não envia o formulário), `variant="outline"`, `size="sm"`, e só preenche o campo `Nome` com o original (o `sujo` do painel passa a valer; quem confirma é o `Salvar`). Ele limpa o erro do campo (`err.limparCampo("name")`).
- O aviso fica no topo do corpo do painel, antes do campo `Código`, em `<p className="rounded-md bg-primaria-suave px-3 py-2 text-sm text-primaria-tinta">` (par de token já existente no kit; confira com `npm run check`, conferências de contraste e de fundo repetido).
- Texto do cabeçalho em `page.tsx` (a ajuda e o filho): `Escolha um centro para criar subcentros, editar, mover, inativar ou classificar, ou use Novo centro para criar em qualquer lugar.` Não mexa no resto do arquivo.
- A edição de código e de descrição do nó de sistema continua como hoje.

**Contrato:** textos fixos "Aviso no painel de editar" e "Botão no painel de editar".
**Proibido tocar:** `arvore.tsx`, `novo-centro-form.tsx`, `src/lib/actions/`, `src/lib/emporio/`.

- [ ] **Step 1:** Edite `EditarCentroForm` (e só ele) e o texto do cabeçalho.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.

**Pronto quando:** `tsc`, `lint` e `check` limpos; o painel de um centro SEM `system_key` fica idêntico ao de hoje (nenhum aviso, nenhum botão).

---

### Task T5: A árvore: a finalidade na linha, o motivo sem "Novo subcentro" e o "Novo centro" no topo

**Agente:** `tela-pagina`
**Arquivos:**
- Modify: `src/app/(dashboard)/emporio/centros-de-custo/_components/arvore.tsx`
**Depende-de:** T1, T3
**Spec:** seção 2 (Q511); itens 1, 2 (árvore) e 5 do pedido.

**Objetivo:** três mudanças na árvore, sem tocar na ordenação, no arrastar nem no filtro.

**Decisões já tomadas:**
- **Novo centro no topo:** dentro dos `children` do `<ArvoreFiltros>` (a barra do Expandir/Recolher), só com `podeEscrever`, antes de Desfazer: `<NovoCentroForm centros={centros} />`. A lista `centros` que a tela recebe já inclui inativos (`incluir_inativos: true`), e `lugaresParaCentroNovo` os exclui.
- **Finalidade na linha:** abaixo da linha do nome, para todo centro com `system_key`, um `<p className="px-1 pb-1 text-xs text-texto-secundario">` com `O sistema lança aqui: ${finalidade}.` e, se `foiRenomeado`, `Nome original: ${nome_original}.` na frente da mesma linha de texto. Fica dentro do mesmo cartão da linha (não cria elemento com o fundo do container), visível sem selecionar a linha. O `Badge` `Do sistema` fica como está. A figura `centros-arvore` do Manual acha o selo por `span` com texto `Do sistema`: não mude esse elemento.
- **Motivo sem "Novo subcentro":** em `acoesDe`, quando `c.system_key !== null`, mostre `<span className="text-xs text-texto-secundario">{motivoSemSubcentroDoSistema(c)}</span>` no lugar do botão (o caso "tem lançamentos" continua como está). A raiz (sem `system_key`) segue com o botão `Novo subcentro`.
- Para nó de sistema, o botão `Mover` já aparece (`parent_id !== null && active && destinos.length > 0`) e `destinosDe` já oferece grupos seus (não de sistema, sem lançamentos, mesmo tipo). **Não mude `destinosDe`.** O ciclo da Laiza depende desse botão: o roteiro T7 o prova.

**Contrato:** textos fixos "Linha da árvore" e `motivoSemSubcentroDoSistema` de T1.
**Proibido tocar:** `centro-form.tsx`, `novo-centro-form.tsx`, `arvore-filtros.tsx`, `classificacao-form.tsx`, `src/lib/`.

- [ ] **Step 1:** Edite `arvore.tsx` (três pontos), importando de `@/lib/emporio/nos-de-sistema` e de `./novo-centro-form`.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.
- [ ] **Step 3:** Abra a tela no `next dev` (`npm run dev:parar` antes; religar destacado) como `owner@example.com` pela `scripts/_sessao-local.ts`, num Chrome de testes: confira a olho a linha de um nó de sistema, o "Novo centro" no topo e o motivo no clique. Feche as abas ao terminar.

**Pronto quando:** `tsc`, `lint` e `check` limpos e a tela mostra as três coisas.

---

### Task T6: O Manual: Novo centro e os nós de sistema

**Agente:** `tela-pagina`
**Arquivos:**
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-5.tsx` (só `ParteDeCentrosDeCusto`: o passo dos centros "Do sistema", a seção `subcentro` e os `problemas`)
- Modify: `src/app/(dashboard)/manual/_conteudo/indice.ts` (palavras da parte `centros-de-custo`, linha 42)
**Depende-de:** T1
**Spec:** item 6 do pedido; Q511.

**Objetivo:** o Manual explica o `Novo centro` e para que serve cada nó de sistema, com o mesmo texto do mapa.

**Decisões já tomadas:**
- Em `ParteDeCentrosDeCusto`, na tarefa "A árvore", troque a lista de nomes de fábrica digitada à mão pelo que sai do mapa: renderize os 14 (nome original + `O sistema lança aqui: finalidade`) a partir de `NOS_DE_SISTEMA_DO_EMPORIO`, separando "nas despesas" e "nas receitas" pelo `tipo`. Mantenha a frase: não se inativam, não ganham subcentros, podem ir para dentro de um grupo seu com `Mover`, as duas raízes não se movem. Acrescente que o nome pode ser mudado, que isso não muda o que o sistema lança, e que `Voltar ao nome original` desfaz.
- Na tarefa "Criar, editar e inativar um subcentro": o primeiro passo passa a oferecer os dois caminhos (`Novo centro` no topo, escolhendo Tipo e Onde fica; ou o centro escolhido e `Novo subcentro`). Acrescente a tarefa curta "Organizar os centros do sistema em grupos" com os passos do ciclo: (1) `Novo centro` para criar o grupo; (2) clicar no centro do sistema e `Mover`; (3) escolher o grupo em `Novo lugar`; (4) os lançamentos continuam no centro e o sistema continua lançando nele.
- Troque o `problemas` "Não aparece Novo subcentro num centro" para citar que centro do sistema mostra o motivo ao ser clicado e que `Novo centro` cria em qualquer lugar que aceite filho; ajuste o texto de `“Este centro é do sistema e não recebe subcentros.”` para apontar `Novo centro`.
- `indice.ts`: acrescente às `palavras` da parte `centros-de-custo` `"novo centro"`, `"voltar ao nome original"`, `"nó de sistema"` e `"finalidade"` (a busca do Manual é por palavra; a suíte T2 cobre as duas primeiras).
- Não mexa em `figuras.ts` nem nos PNGs (T8 decide as figuras).

**Proibido tocar:** `figuras.ts`, `public/manual/`, `partes-consulta.tsx`, qualquer arquivo fora dos dois acima.

- [ ] **Step 1:** Edite os dois arquivos. Sem travessão.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint`, `npm run check` (a conferência 13 do cofre e a de link do Manual), `npm run test:m239` (os dois casos do Manual passam a verdes) e `npm run test:m198` e `npm run test:m136` (busca e Manual do Empório).

**Pronto quando:** as três suítes do Manual verdes e a parte descreve o `Novo centro`, os nós de sistema e o ciclo de agrupar.

---

### Task T7: O roteiro de navegador `emporio-centros-f1` e o cenário que desfaz

**Agente:** `prova-viva`
**Arquivos:**
- Create: `scripts/navegador/emporio-centros-f1.py`
- Modify: `scripts/_cenario-emporio-centros-de-custo.ts` (um bloco de retorno dos nós de sistema, antes da limpeza)
**Depende-de:** T4, T5, T6 (tudo commitado)
**Spec:** itens 1 a 5 e 7 do pedido; a situação da conta Da Mata em C-2.

**Objetivo:** provar no navegador real o `Novo centro` do topo, a finalidade de um nó de sistema renomeado, o `Voltar ao nome original` e o ciclo inteiro da Laiza (criar grupo, mover nó de sistema com lançamento para dentro dele, ver o lançamento seguindo).

**Decisões já tomadas:**
- O roteiro usa o cenário `scripts/_cenario-emporio-centros-de-custo.ts` (cabeçalho `# cenario:`) e as sessões `dono` (`owner@example.com`); passos comuns de `scripts/navegador/_lib.py`; Chrome de testes (`npm run navegador -- emporio-centros-f1`), nunca o do usuário. Modelo de formato: `scripts/navegador/emporio-centros-de-custo.py` (hidratação da árvore antes do clique, `selecionar`, `id_do_centro`).
- **Cenário, bloco novo (antes da limpeza das `CC `):** para cada nó com `system_key`, volte o `name` ao `nome_original` do mapa e o `parent_id` à raiz do tipo (com `sort_order` livre). Sem isso, um roteiro interrompido deixa um nó de sistema dentro de um `CC *` e a limpeza aborta (Review Focus 5).
- O roteiro NUNCA renomeia nó de sistema para nome com o prefixo `CC ` (o cenário apagaria o nó de sistema). O renome de teste é `Despesas financeiras F1` (sem prefixo), feito pela API (`PATCH`), como a Laiza fez.
- O roteiro termina com o estado limpo: nó de sistema de volta à raiz com o nome original, para o roteiro seguinte do Empório não herdar nada.

**Passos do roteiro (cada um com `confere`):**
1. Dono abre `/emporio/centros-de-custo`, espera a hidratação. `Novo centro` está no topo, ao lado de `Expandir tudo`. `Novo centro` sem nome: a recusa aparece embaixo do campo `Nome`, não no rodapé.
2. **Criar pelo botão do topo, na raiz:** Tipo Despesa, Onde fica `Despesas` (a raiz, o padrão), Nome `CC F1 Grupo`. O painel fecha, a árvore mostra o centro novo no fim da raiz de despesas (e a API o vê).
3. **Criar dentro de outro centro:** `Novo centro` outra vez, Onde fica `Despesas > CC Grupo` (a lista oferece o grupo do cenário), Nome `CC F1 Dentro`. Confere que a lista de `Onde fica` NÃO oferece `A classificar` (nó de sistema), e que, ao trocar o Tipo para Receita, a lista só tem `Receitas` e centros de receita (nenhum `Despesas`).
4. **Finalidade de nó renomeado:** por `PATCH` na API, renomeie o nó `a_classificar` (id achado por `GET cost-centers`, `system_key === "a_classificar"`) para `Despesas financeiras F1`. Recarregue. A linha desse nó mostra `O sistema lança aqui:` com a finalidade de `a_classificar` e `Nome original: A classificar.`. Um nó de sistema que não foi renomeado mostra a finalidade e NÃO mostra `Nome original`.
5. **Por que não há Novo subcentro:** selecione o nó renomeado. Em vez do botão `Novo subcentro`, aparece a frase `Este centro é do sistema` com `Novo centro`. Confere que NÃO existe botão `Novo subcentro` ali, e que na raiz `Despesas` ele existe.
6. **Aviso e "Voltar ao nome original":** `Editar` no nó renomeado. O painel mostra o aviso `Trocar o nome não muda o que o sistema lança aqui` e o botão `Voltar ao nome original (A classificar)`. Clique nele: o campo Nome vira `A classificar`. `Salvar`. A árvore mostra `A classificar` e a linha deixa de mostrar `Nome original`. Abra `Editar` de novo: o botão não existe mais. Abra `Editar` de um centro comum (`CC Filho B`): nenhum aviso, nenhum botão.
7. **O ciclo da Laiza:** renomeie `a_classificar` de novo por `PATCH` (`Despesas financeiras F1`) e conte o que a linha mostra de lançamentos (o cenário põe `CC Despesa Solta` ali; o seed pode ter mais: guarde o número `N`). Selecione o nó, `Mover`, escolha `Despesas > CC F1 Grupo` em `Novo lugar` e confirme. Expanda tudo: o nó aparece DENTRO de `CC F1 Grupo`, com `N lançamentos`. Abra `Ver lançamentos` do nó: a conta `CC Despesa Solta` continua listada. Em `/emporio/financeiro/pagar` a conta `CC Despesa Solta` mostra o subcentro com o nome do nó (o sistema seguiu lançando no nó pela chave). Confere também pela API: `GET cost-centers` traz o nó com `parent_id` do grupo e `system_key: "a_classificar"`.
8. **Recusa do servidor não engolida:** pelo painel `Novo centro`, escolha `Onde fica` = um centro que o cenário deixe com padrão de despesa fixa ou regra (se o cenário não tiver, crie um por `criarCentroAction`/regra no cenário; se for caro, troque este passo por um `POST` direto com `parent_id` do nó de sistema e confira o `409 SYSTEM_NODE`), e confira que a recusa aparece embaixo de `Onde fica`.
9. **Fechar limpo:** mova o nó de volta para `Despesas` pelo `Mover`, volte o nome pelo botão (ou `PATCH`), e confira pela API o nome original e `parent_id` da raiz.

- [ ] **Step 1:** Escreva o bloco de retorno no cenário e rode `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" npx tsx scripts/_cenario-emporio-centros-de-custo.ts` duas vezes seguidas (idempotente), com um nó de sistema deixado dentro de um `CC *` de propósito entre as duas (a segunda não pode abortar).
- [ ] **Step 2:** Escreva o roteiro. Suba `npm run dev:parar` e o `next dev` destacado com `--disable-source-maps` e `max-old-space 4096` (memória "Next dev sem source maps"); rode `npm run navegador -- emporio-centros-f1`.
- [ ] **Step 3: Provar nos dois sentidos.** Quebre de propósito, uma de cada vez, e veja o roteiro reprovar no passo certo: (a) tire a linha `O sistema lança aqui` da árvore (reprova no 4); (b) esconda o botão `Voltar ao nome original` (reprova no 6); (c) tire o `Novo centro` do topo (reprova no 1); (d) deixe `destinosDe` sem os grupos (reprova no 7). Desfaça cada quebra com a mesma edição em sentido inverso, confira `git diff --stat` igual ao de antes da quebra, e rode de novo até passar. Subagente não usa `git checkout`/`restore`.
- [ ] **Step 4:** Feche toda aba aberta para a prova (no Chrome de testes fica uma).

**Proibido tocar:** `src/`.
**Pronto quando:** o roteiro passa (saída 0) com o cenário limpo, reprovou em cada uma das quatro quebras, e o cenário roda duas vezes seguidas.

---

### Task T8: A rodada final da área, textos defasados e figuras do Manual

**Agente:** `prova-viva`
**Arquivos:**
- Modify (só se a tela mudou o que as figuras mostram): `public/manual/emporio/centros-arvore.png`, `public/manual/emporio/centros-arvore-celular.png`, `public/manual/emporio/centros-acoes.png`, `public/manual/emporio/centros-acoes-celular.png`
- Modify (só se alguma frase mudou): `scripts/navegador/emporio-centros-de-custo.py`, `scripts/navegador/emporio-centros-e-titulos.py`, `scripts/navegador/emporio-cliente-menu.py`, `scripts/navegador/emporio-notas-b2.py`, `src/app/(dashboard)/manual/_conteudo/figuras.ts`
**Depende-de:** T7 (commitado)
**Spec:** a rotina "textos defasados" da skill `orquestrar-ondas`.

**Objetivo:** fechar a entrega sem roteiro vermelho escondido.

**Decisões já tomadas:**
- A `centros-arvore` ganha a linha `O sistema lança aqui` abaixo de cada nó de sistema e o botão `Novo centro`: o alt e a marca 4 (`figuras.ts`) podem pedir ajuste de texto; regenere só estas duas figuras com `FIGURAS=centros-arvore,centros-acoes` (memória "Manual por figura": o manual inteiro passa de 10 min) e reverta os PNGs que sobrarem alterados sem querer. Se a figura não mudou de forma que importe, deixe como está e diga isso no relato.
- Antes de trocar texto esperado em roteiro ou suíte, confirme na spec ou neste plano que a mudança foi intencional; se não foi, o defeito é da tela.

- [ ] **Step 1:** `npm run textos-defasados` (base `main`). Corrija roteiro e suíte para a tela atual.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint`, `npm run check` (as 22 conferências), `npm run test:isolation` e as suítes `test:m138`, `test:m164`, `test:m165`, `test:m198`, `test:m136`, `test:m239`, com a URL do Docker inline.
- [ ] **Step 3:** Rode todos os roteiros que tocam centros de custo (`emporio-centros-de-custo`, `emporio-centros-e-titulos`, `emporio-centros-f1`, `emporio-cliente-menu`, `emporio-notas-b2`), com o cenário limpo antes de cada um. Quem estiver vermelho por motivo anterior à entrega entra no relato com a causa.
- [ ] **Step 4:** Regenere as duas figuras se for o caso (acima).

**Proibido tocar:** `src/` fora de `figuras.ts`; baselines de `scripts/baseline-*.json`.
**Pronto quando:** `textos-defasados` sem achado em roteiro ou suíte, tudo verde ou com causa nomeada, figuras conferidas.

---

### Task T9: O juiz

**Agente:** `prova-juiz` (opus; julgamento independente, só leitura)
**Arquivos:** nenhum (só lê o range de commits da F1)
**Depende-de:** T8 (tudo commitado)

**Objetivo:** julgar o range por rubrica, sem ver o relato de quem implementou.

**Rubrica (a spec e este plano, não a implementação):**
1. O ciclo da Laiza funciona do começo ao fim e o roteiro T7 o prova (mover nó de sistema com lançamentos para dentro de grupo; os lançamentos seguem).
2. Cada `finalidade` é verdadeira no código (confira cada `system_key` contra seu ponto de uso). Finalidade errada é falha grave.
3. Os 14 nomes originais estão num lugar só (`estrutura.ts` lê do mapa) e a suíte `m239` trava os 14.
4. Nenhuma rota, action de negócio ou schema mudou; nenhum dado de produção foi tocado.
5. Painel novo na receita do kit: cada campo do `ORDEM` tem `<Field error=>`; a recusa do servidor aparece embaixo do campo; sem cor crua, sem travessão, sem `type=number`.
6. O painel de editar de centro comum não mudou; o botão `Novo subcentro` continua onde estava.
7. Manual e roteiros coerentes com a tela (nomes de botão iguais).

---

## Execução: o que fica com o usuário

Merge na `main`, push na `main` e deploy esperam autorização explícita, dada na conversa. Depois do deploy, a mensagem à Laiza com o passo a passo (voltar os 9 nomes com `Voltar ao nome original`, criar os grupos dela com `Novo centro`, e mover cada nó de sistema para o grupo certo com `Mover`) é entregue pela sessão principal; ela corrige os dados pela tela, e o agente não escreve dado da Da Mata (Q511). Antes de a Laiza começar, convém avisá-la de uma armadilha da tela atual: um grupo novo com o mesmo nome de um nó de sistema ainda não revertido (por exemplo "Custos de produção", hoje o nome do `frete`) é aceito sem aviso, então ela deve voltar os nomes primeiro.

## Ambiguidades da spec, resolvidas pela sessão principal em 21/12 (detalhe de tela, dentro da Q511)

1. **"Voltar ao nome original" só preenche o campo Nome**; a pessoa clica Salvar. É reversível e usa a edição que existe.
2. **O botão fica só no painel de editar.**
3. **O selo "Do sistema" fica, e a linha "O sistema lança aqui: ..." entra embaixo**, mais "Nome original: X" quando o nó foi renomeado.
4. **As raízes Despesas e Receitas não ganham finalidade.**
5. **Branch:** a F1 roda em `emporio-centros-21-12`, criada a partir de `emporio-ajustes-21-12` (que guarda a spec e os planos).
