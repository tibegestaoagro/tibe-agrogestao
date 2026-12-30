# Empório, A pagar: o corte da lista conta linhas. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** na aba Contas do A pagar, sem busca, o limite de 200 passa a contar linhas, e o grupo de comissões do "Vendeu, Pagou" vale uma linha; a folha impressa sem filtro sai com as mesmas contas da tela.

**Architecture:** uma função pura nova, ao lado de `agruparContas`, devolve as contas das primeiras N linhas. A página e a folha leem as pendentes até o teto que a busca já usa e aplicam a função. Nenhuma action, rota, schema ou contrato de API muda.

**Tech Stack:** Next.js 16, TypeScript. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiro de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-30-emporio-a-pagar-por-linha-design.md` (Q649 a Q651). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write).
- **Merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez.
- **Sem migração e sem mudança de dado.** Quem se pegar editando `prisma/`, `src/lib/actions/` ou `src/app/api/` saiu do plano: pare e relate.
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. O cenário usa nomes com prefixo `CL`.
- Branch de trabalho: `emporio-a-pagar-por-linha` (já existe, com a spec e este plano).
- Textos entre aspas neste plano e na Q651 da spec são para usar como estão. Os trechos de código marcados como "literal" também: a suíte `m252` procura por eles no fonte.
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, só o que o código não mostra, com o código da decisão).
- Modelos: implementação, revisão e juiz em Sonnet; exploração em Haiku.
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar, encerrar o Chrome de testes e o `next dev`.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano.

- **D1, a função.** `contasDasPrimeirasLinhas`, em `src/lib/emporio/dinheiro-telas.ts`, logo depois de `agruparContas`.
- **D2, `recortando` sai da página.** A leitura ao teto passa a valer para toda lista de pendentes da aba Contas (`lendoPendentes`). A visão Arquivadas com `ver` na URL, que a tela não oferece, volta a ler 200.
- **D3, prova viva no roteiro que já existe.** O `emporio-a-pagar-cartoes` e o cenário dele ganham uma terceira conta própria (`ct-linhas@teste.local`), em vez de um roteiro novo.
- **D4, as comissões do cenário.** Uma nasce de venda real, pela action. As outras 204 são cópias dela gravadas direto no banco, como o cenário já faz com as contas vencidas.
- **D5, sem suíte nova.** Os casos entram na `m133` (função pura) e na `m252` (a tela e a folha chamam a função).
- **D6, juiz em Sonnet.** Entrega única e diff pequeno. O fecho roda a suíte inteira e todos os roteiros do Empório.

## Review Focus

1. Grupo com contas espalhadas além da linha 200: entra inteiro, na ordem da lista (T1, caso "entremeado").
2. Com busca não há corte por linha, e o aviso do teto continua em "contas" (T1, `m252`; o passo 2 do roteiro segue verde).
3. Arquivadas e as outras abas não passam a ler 5.000 contas (T1, `m252`, literal de `lendoPendentes`).
4. A folha só das marcadas imprime uma conta que só aparece por causa do corte novo (T3, passo 9).
5. Conta grande: a leitura ao teto custa 0,27 s em 5.000 contas (medido na spec, seção 5). Sem teste automático: o juiz confere que só `lendoPendentes` lê até o teto.

## Ondas

| onda | tarefa | agente | depende de |
|---|---|---|---|
| 1 | T1, suíte escrita da spec | `prova-suite` | nenhuma |
| 2 | T2, função, tela, folha e aviso | `tela-pagina` | T1 |
| 3 | T3, cenário e roteiro | `prova-viva` | T2 |
| 4 | T4, juiz | `prova-juiz` | T3 |
| 5 | T5, fecho | sessão principal | T4 |

---

### Task 1: suíte escrita da spec

**Agente:** `prova-suite` (sonnet). **Depende-de:** nenhuma.

**Arquivos:**
- Modify: `scripts/m133-emporio-dinheiro.test.ts` (seção 8 nova, depois da seção 7 e antes do resumo final; o cabeçalho ganha "Seção 8: corte por linha (Q649).")
- Modify: `scripts/m252-emporio-a-pagar-periodo.test.ts` (linha 194 e a seção "7. sem corte antes da busca")

**Interfaces:**
- Consumes: `agruparContas`, `conta()` e `check()` que a `m133` já tem.
- Produces: os casos que a T2 precisa deixar verdes. Função esperada: `contasDasPrimeirasLinhas(contas: ContaAPagarView[], limite: number): { contas: ContaAPagarView[]; cortada: boolean }`, exportada de `@/lib/emporio/dinheiro-telas`.

- [ ] **Step 1: escrever a seção 8 da `m133`**, sem ler a implementação. Importe `contasDasPrimeirasLinhas` junto de `agruparContas`. As contas `c1`, `fr`, `c2` e `c3` são as da seção 5.

```ts
const av = (id: string, parte: Partial<ContaAPagarView> = {}) => conta({ entry_id: id, origin: "avulsa", name: `Avulsa ${id}`, open_amount: 10, ...parte });
const idsDe = (r: { contas: ContaAPagarView[] }) => r.contas.map((c) => c.entry_id);

const cabe = contasDasPrimeirasLinhas([c1, fr, c2, c3], 2);
check("2 linhas cabem em 2: as 4 contas, sem corte", j(idsDe(cabe)) === j(["c1", "fr", "c2", "c3"]) && cabe.cortada === false, j(cabe));
const umaLinha = contasDasPrimeirasLinhas([c1, fr, c2, c3], 1);
check("limite 1: o grupo entra inteiro e o frete fica fora", j(idsDe(umaLinha)) === j(["c1", "c2", "c3"]) && umaLinha.cortada === true, j(idsDe(umaLinha)));
const entremeado = contasDasPrimeirasLinhas([c1, av("a1"), av("a2"), c2, c3], 2);
check("grupo com contas depois do limite entra inteiro, na ordem da lista", j(idsDe(entremeado)) === j(["c1", "a1", "c2", "c3"]) && entremeado.cortada === true, j(idsDe(entremeado)));
const grupoDepois = contasDasPrimeirasLinhas([av("a1"), av("a2"), c1, c2], 2);
check("grupo que começa depois do limite fica fora inteiro", j(idsDe(grupoDepois)) === j(["a1", "a2"]) && grupoDepois.cortada === true, j(idsDe(grupoDepois)));
const comissoes = Array.from({ length: 205 }, (_, i) => conta({ entry_id: `m${i}` }));
const comAvulsa = contasDasPrimeirasLinhas([...comissoes, av("depois", { due_date: "2026-12-10" })], 200);
check("205 comissões do mesmo grupo e 1 avulsa depois: as 206 contas, sem corte", comAvulsa.contas.length === 206 && idsDe(comAvulsa).includes("depois") && comAvulsa.cortada === false, String(comAvulsa.contas.length));
const cortadas = contasDasPrimeirasLinhas(Array.from({ length: 201 }, (_, i) => av(`v${i}`)), 200);
check("201 avulsas: as 200 primeiras, com corte", cortadas.contas.length === 200 && !idsDe(cortadas).includes("v200") && cortadas.cortada === true, String(cortadas.contas.length));
const duasLojas = contasDasPrimeirasLinhas([c1, c2, conta({ entry_id: "d1", establishment_id: "L2" }), conta({ entry_id: "d2", establishment_id: "L2" })], 1);
check("grupos de lojas diferentes são linhas diferentes", j(idsDe(duasLojas)) === j(["c1", "c2"]) && duasLojas.cortada === true, j(idsDe(duasLojas)));
const sozinhaNoCorte = contasDasPrimeirasLinhas([c1, av("a1")], 1);
check("comissão sozinha vale uma linha", j(idsDe(sozinhaNoCorte)) === j(["c1"]) && sozinhaNoCorte.cortada === true, j(idsDe(sozinhaNoCorte)));
const vazia = contasDasPrimeirasLinhas([], 200);
check("lista vazia: nada, sem corte", vazia.contas.length === 0 && vazia.cortada === false);
const zero = contasDasPrimeirasLinhas([c1], 0);
check("limite 0 com contas: nada, com corte", zero.contas.length === 0 && zero.cortada === true);
const entrada = [c1, fr, c2, c3];
contasDasPrimeirasLinhas(entrada, 1);
check("não muda a lista recebida", j(entrada.map((c) => c.entry_id)) === j(["c1", "fr", "c2", "c3"]));
```

- [ ] **Step 2: trocar a checagem da linha 194 da `m252`** ("com busca ou recorte, tela e folha leem até o teto") por estas duas. As strings são os literais que a T2 vai escrever.

```ts
    check(
      "pendentes sem busca: tela e folha leem até o teto e cortam por linha (Q649, Q650)",
      tela.includes("const limite = lendoPendentes ? TETO_DE_CONTAS_A_PAGAR : LIMITE_PADRAO_DE_CONTAS_A_PAGAR;") &&
        tela.includes("contasDasPrimeirasLinhas(doRecorte, LIMITE_PADRAO_DE_CONTAS_A_PAGAR)") &&
        folha.includes("const limite = TETO_DE_CONTAS_A_PAGAR;") &&
        folha.includes("contasDasPrimeirasLinhas(daTela, LIMITE_PADRAO_DE_CONTAS_A_PAGAR)") &&
        [tela, folha].every((s) => s.includes("limit: limite")),
    );
    check("o aviso de corte recebe a unidade (Q651)", tela.includes("unidadeDoCorte=") && componente.includes("{limite} {unidadeDoCorte}"));
```

- [ ] **Step 3: na seção "7. sem corte antes da busca" da `m252`**, depois da conta "A ultima a vencer", acrescentar o caso com as contas de verdade (importe a função no estilo da suíte):

```ts
    const corte = contasDasPrimeirasLinhas(await listaC({ limit: D.TETO_DE_CONTAS_A_PAGAR }), L.LIMITE_PADRAO_DE_CONTAS_A_PAGAR);
    check("mais de 200 linhas: o corte fica com 200 contas, avisa, e a última a vencer fica fora", corte.contas.length === 200 && corte.cortada && !ids(corte.contas).includes(depois));
```

- [ ] **Step 4: rodar e ver falhar pelo motivo certo**

Run: `npm run test:m133` e `npm run test:m252`, com as duas URLs inline.
Expected: FALHA nas duas, porque `contasDasPrimeirasLinhas` ainda não existe (erro de importação ou "is not a function"). As checagens antigas da `m133`, seções 1 a 7, não mudam.

- [ ] **Step 5: relatar os arquivos tocados** (a sessão principal commita).

---

### Task 2: função, tela, folha e aviso

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1.

**Arquivos:**
- Modify: `src/lib/emporio/dinheiro-telas.ts` (função nova depois de `agruparContas`)
- Modify: `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx` (linhas 225 a 228, 268, 497 e 498)
- Modify: `src/app/(dashboard)/emporio/_components/contas-a-pagar.tsx` (props e a frase do aviso, linhas 58 a 60, 76 a 78 e 362 a 365)
- Modify: `src/app/(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx` (linhas 186 a 213, o ramo das contas em aberto)

**Interfaces:**
- Consumes: `agruparContas` e `LinhaDoPagar` (mesmo arquivo); `TETO_DE_CONTAS_A_PAGAR`, `LIMITE_PADRAO_DE_CONTAS_A_PAGAR`, `doFornecedorOuPessoa`, `soAsMarcadas`, que as duas páginas já importam.
- Produces: `contasDasPrimeirasLinhas(contas: ContaAPagarView[], limite: number): { contas: ContaAPagarView[]; cortada: boolean }`; prop nova `unidadeDoCorte?: "linhas" | "contas"` em `ContasAPagar`, com padrão `"contas"`.

- [ ] **Step 1: implementar `contasDasPrimeirasLinhas`** em `src/lib/emporio/dinheiro-telas.ts`.

Agrupe com `agruparContas`. Se as linhas cabem no limite, devolva a própria lista, com `cortada: false`. Senão, fique com as contas das primeiras `limite` linhas, filtrando a lista recebida pelos `entry_id` (a ordem de entrada se mantém, e a lista recebida não muda), com `cortada: true`. Limite menor que 1 conta como 0.

- [ ] **Step 2: rodar a `m133`**

Run: `npm run test:m133`, com as URLs inline.
Expected: todas as checagens passam, inclusive a seção 8.

- [ ] **Step 3: a página `pagar/page.tsx`.** Três trechos, todos literais:

```ts
  // Q649: sem busca, o corte conta linhas, então as pendentes são lidas até o teto. Arquivadas e outras abas leem 200.
  const buscando = aba === "contas" && !arquivadas && quem !== "";
  const lendoPendentes = aba === "contas" && !arquivadas;
  const limite = lendoPendentes ? TETO_DE_CONTAS_A_PAGAR : LIMITE_PADRAO_DE_CONTAS_A_PAGAR;
```

```ts
  const corte = buscando ? null : contasDasPrimeirasLinhas(doRecorte, LIMITE_PADRAO_DE_CONTAS_A_PAGAR);
  const contas = corte ? corte.contas : doFornecedorOuPessoa(doRecorte, quem);
```

```tsx
          cortada={todasAsContas.length >= limite || !!corte?.cortada}
          limite={corte?.cortada ? LIMITE_PADRAO_DE_CONTAS_A_PAGAR : limite}
          unidadeDoCorte={corte?.cortada ? "linhas" : "contas"}
```

A variável `recortando` sai (D2). O comentário antigo da linha 225 sai junto.

- [ ] **Step 4: o componente `contas-a-pagar.tsx`.** Prop `unidadeDoCorte?: "linhas" | "contas"`, padrão `"contas"`. A frase do aviso, literal:

```tsx
          Atenção: a lista foi cortada no limite de {limite} {unidadeDoCorte} e pode haver mais, então o total não é o devido. Filtre por loja ou por subcentro para ver o resto.
```

O comentário de `cortada` passa a dizer que o corte pode ser por linha (Q649) ou pelo teto da leitura.

- [ ] **Step 5: a folha `imprimir/relatorio/[tipo]/page.tsx`**, só o ramo das contas em aberto. Literais:

```ts
        const limite = TETO_DE_CONTAS_A_PAGAR;
```

```ts
        // Q650: sem busca, sem cartão e sem marcadas, a folha sai com as contas das mesmas linhas da tela.
        const corte = !quem && !ver && q.ids === undefined ? contasDasPrimeirasLinhas(daTela, LIMITE_PADRAO_DE_CONTAS_A_PAGAR) : null;
        const contas = corte ? corte.contas : soAsMarcadas(doFornecedorOuPessoa(daTela, quem), q.ids);
```

```ts
            cortada: q.ids === undefined && (res.data.length >= limite || !!corte?.cortada),
```

O comentário de duas linhas acima de `cortada` passa a dizer que a folha avisa no teto da leitura ou no corte por linha. O resto do ramo (`partes`, `linhasDasContasAPagar`, `montarListaImpressa`) não muda. O componente da folha não muda.

- [ ] **Step 6: verificar**

Run: `npx tsc --noEmit`, `npx eslint` nos quatro arquivos, `npm run test:m133`, `npm run test:m252` (URLs inline) e `npm run check`.
Expected: 0 erros no `tsc` e no `eslint`; as duas suítes verdes; "Repositorio consistente: 0 falhas."

- [ ] **Step 7: relatar os arquivos tocados** (a sessão principal commita).

---

### Task 3: cenário e roteiro, com prova nos dois sentidos

**Agente:** `prova-viva` (sonnet). **Depende-de:** T2.

Antes de despachar, a sessão principal liga o `next dev` destacado (`NODE_OPTIONS="--max-old-space-size=8192" npx next dev --disable-source-maps`). Depois da tarefa, `npm run dev:parar`.

**Arquivos:**
- Modify: `scripts/_cenario-emporio-a-pagar-cartoes.ts` (terceira conta, depois da `CM`; o JSON ganha a chave `linhas`; cabeçalho atualizado)
- Modify: `scripts/navegador/emporio-a-pagar-cartoes.py` (sessão nova, passo 8 e passo 9; cabeçalho atualizado)

**Interfaces:**
- Consumes: `montarMundo` de `scripts/_maquina-de-teste.ts`; `criarRegraVariavelAction` e `criarContaAvulsaAction`; a venda pela action como em `scripts/_cenario-emporio-ux-onda4.ts` (preço, turno e `venderAction`).
- Produces: no JSON, `linhas: { comissoes: 205, valor_da_comissao: 3, avulsa: "CL Fornecedor", valor_da_avulsa: 100 }`.

- [ ] **Step 1: o cenário.** Uma conta nova a cada rodada, `montarMundo("CL")`, com o dono em `ct-linhas@teste.local` (o email antigo é renomeado, como nas outras duas) e a loja 1 chamada "CL Loja". Nela:
  - a regra "CL Comissão", `fixo_por_venda`, valor 3, na "CL Loja";
  - uma venda em dinheiro pela action, que gera a primeira comissão (R$ 3,00, vencimento no último dia do mês);
  - 204 cópias dessa comissão: a linha de `FinancialEntry` e a de `SaleVariableExpense`, com ids próprios, a mesma venda, a mesma regra e o mesmo vencimento. Total: 205;
  - a conta avulsa "CL Fornecedor", R$ 100,00, do fornecedor do mundo, com vencimento 10 dias depois do vencimento das comissões.

- [ ] **Step 2: o roteiro.** Cabeçalho: `# sessao: linhas ct-linhas@teste.local` e o item 9 na lista. No passo 8, a frase esperada passa a ser "a lista foi cortada no limite de 200 linhas". Passo novo:

`passo("9. Mais de 200 comissoes do Vendeu, Pagou contam como uma linha (Q649, Q650)")`, na sessão `linhas`, em `/emporio/financeiro/pagar` sem filtro. Conferências, com estes nomes:
  1. "a conta CL Fornecedor aparece na lista sem filtro"
  2. "sem aviso de lista cortada"
  3. "o grupo mostra CL Comissão · 205 contas · R$ 615,00"
  4. "aberto, o grupo lista as 205 comissoes"
  5. "o total geral soma as 206 contas: R$ 715,00"
  6. "a folha sem filtro traz a CL Fornecedor e nao avisa corte"
  7. "a folha so das marcadas traz a CL Fornecedor"

Os números esperados saem da chave `linhas` do JSON, nunca do que a tela mostra. Depois de clicar ou navegar, use `confere_quando`, e não espera fixa. Fotos: `linhas-lista` e `linhas-folha`.

- [ ] **Step 3: rodar**

Run: `npm run navegador -- emporio-a-pagar-cartoes`
Expected: saída 0, todas as conferências `[ok]`, inclusive as dos passos 1 a 8.

- [ ] **Step 4: provar nos dois sentidos.** Troque o corpo de `contasDasPrimeirasLinhas` por `return { contas: contas.slice(0, limite), cortada: contas.length > limite };` e rode de novo a `m133` e o roteiro.

Expected: a `m133` reprova na seção 8; o roteiro reprova no passo 9, pelo menos nas conferências 1, 2 e 6. Desfaça com `git checkout -- src/lib/emporio/dinheiro-telas.ts`, rode os dois de novo e veja verde.

- [ ] **Step 5: olhar as duas fotos** e relatar o que mostram. Encerrar o Chrome de testes. Relatar os arquivos tocados (a sessão principal commita).

---

### Task 4: juiz

**Agente:** `prova-juiz` (sonnet, D6). **Depende-de:** T3.

Recebe só a spec e o range `main..HEAD` da branch. Não recebe relato de quem implementou, e mensagem de commit é afirmação a conferir. Rubrica:

1. O corte conta linhas, o grupo entra inteiro e a ordem da lista se mantém (Q649).
2. A leitura ao teto só acontece na lista de pendentes da aba Contas; com busca não há corte por linha; Arquivadas e as outras abas leem 200.
3. A folha sem filtro sai com as contas da tela; com cartão, busca ou marcadas, nada mudou (Q650).
4. O aviso diz "linhas" no corte por linha e "contas" no teto (Q651).
5. Nenhuma action, rota, schema ou texto de `/docs/api` mudou; o escopo por conta não foi tocado.
6. Os casos novos reprovariam sem o conserto (cortar por conta), e o passo 9 do roteiro depende do conserto.
7. Comentários até três linhas, nenhum travessão, textos como na spec.

Achado crítico ou importante volta para o agente da tarefa dona do arquivo; a sessão principal confere os números do veredito antes de aceitar.

---

### Task 5: fecho (sessão principal)

**Depende-de:** T4.

- [ ] `npm run textos-defasados`: corrigir roteiro ou suíte que ainda espere "200 contas" no aviso da tela.
- [ ] `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run test:isolation`, `npm run test:docs-api`.
- [ ] A suíte inteira, em quatro cópias do banco local (regra do handoff, "Suíte inteira em 10 minutos").
- [ ] Todos os roteiros `emporio-*`, em banco limpo, pela ferramenta das pistas (branch local `roteiros-em-pistas`, numa branch temporária que não sobe). Vermelho ou instável ganha causa medida antes de contar.
- [ ] `docs/agents/dividas.md`, item 5.81: o que fechou e o que a seção 7 da spec deixou.
- [ ] `docs/agents/current-handoff.md` (até 200 linhas) e `docs/agents/historico/2026-12.md`.
- [ ] Push da branch, CI verde.
- [ ] Relatório ao usuário: o que passou, o que o juiz mudou, o que fica para o olho humano (a folha no papel). Pedido de autorização, em pergunta própria: merge e push na `main`. Não há migração.
