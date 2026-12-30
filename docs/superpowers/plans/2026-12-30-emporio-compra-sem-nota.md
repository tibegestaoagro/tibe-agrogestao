# Empório, Compras: a nota impressa na tela Compras, e quatro dívidas junto. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** quem tem a nota fiscal na mão acha "Lançar nota impressa" na tela Compras e digita o NCM por item; "Nova compra" vira "Compra sem nota"; e quatro dívidas pequenas fecham junto (o Gestor imprime o A pagar, quatro consertos de tela, o Manual em dia e o selo cinza com contorno).

**Architecture:** nenhuma rota, schema ou contrato de API muda. A tela Compras passa a montar o painel que já existe em Notas recebidas (`NotaDigitadaForm`). A regra de quem abre cada folha impressa vira função pura em `src/lib/emporio/paginas.ts`. A única action tocada é `pagarBoletoAction`, numa condição. O selo muda no primitivo `Badge`.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-30-emporio-nota-manual-design.md` (Q653 a Q660). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write).
- **Merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` fresco.
- **Sem migração e sem mudança de dado.** Quem se pegar editando `prisma/` ou `src/app/api/` saiu do plano: pare e relate. Em `src/lib/actions/` só a T4 mexe, e só em `pagarBoletoAction`.
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. O cenário novo usa nomes com prefixo `SN`.
- Branch de trabalho: `emporio-nota-impressa-em-compras` (já existe, com a spec e este plano).
- **Textos entre aspas neste plano e na spec são para usar como estão.** Os trechos marcados "literal" também: a suíte `m289` procura por eles no fonte.
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, só o que o código não mostra, com o código da decisão).
- Modelos: implementação, revisão e juiz em Sonnet; exploração em Haiku.
- **Na onda 2, cinco agentes trabalham ao mesmo tempo.** Cada um toca só os arquivos da sua tarefa, roda a `m289` e olha só a sua seção. Só a T4 usa o banco nessa onda. `tsc`, `lint` e `check` são da sessão principal, depois da onda.
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar, encerrar o Chrome de testes e o `next dev`. Nunca encerrar o Chrome pelo nome do perfil.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano.

- **D1, as suítes.** Uma suíte nova, `m289`, sem banco: a função de acesso da folha e os textos lidos do fonte, em seções por tarefa. O NCM pela rota entra na `m242` e a frase do boleto na `m127`, onde as fixtures já existem.
- **D2, a função da folha.** `veAFolha(c, tipo, ehEstatistica)`, em `src/lib/emporio/paginas.ts`, ao lado de `veAPagina`.
- **D3, o corte na folha.** `ListaImpressa` ganha `limiteDoCorte` e `unidadeDoCorte`. O campo `cortada` fica como está, para a `m244` e a `m252` continuarem valendo.
- **D4, o NCM na grade.** No computador, o item fica em três linhas: Descrição; CFOP, NCM e Unidade; Quantidade, Valor unitário e Valor do item (três colunas iguais). Em 390 px a foto decide.
- **D5, as provas de navegador.** Um roteiro novo com cenário próprio, `emporio-compra-sem-nota`, para o Gestor, a folha, o foco e o selo. O botão de quem tem `notas` e o NCM entram no `emporio-notas-digitada`. O PIN entra no `emporio-desconto-pin`.
- **D6, a linha do `segmentos-lista.tsx`** (o contorno avulso) sai na tarefa do kit, junto com o selo.
- **D7, o texto do "Bipar nota" para quem não tem `notas`** ("Peça ao escritório (Financeiro, Gerente geral ou Dono)...") não muda nesta entrega.
- **D8, juiz em Sonnet.** O fecho roda a suíte inteira e todos os roteiros do Empório, porque o nome novo e o selo tocam muitas telas.

## Review Focus

1. NCM digitado com pontos ("1005.90.10"), com 7 números ou com letra: guarda sem os pontos, ou recusa no quadro Itens com o número do item (T1 na `m242`, T2, T7).
2. Gestor que troca o endereço da folha para a loja de outro (`?loja=`) ou marca conta de outro (`?ids=`): a folha nunca traz conta fora das lojas dele (T8, passo 3).
3. Quem não tem `notas` (Gestor, Vendedor com a chave de compra): não vê "Lançar nota impressa" e a linha de apoio não cita esse botão (T2, T8 passo 1).
4. A leitura dos gestores do PIN falha e depois volta: "Tentar de novo" traz a lista sem fechar o painel (T8, passo 6b do `emporio-desconto-pin`), e trocar de loja não deixa a falha da loja anterior na tela (T3; sem teste automático, o juiz confere no código).
5. O contorno do selo não muda o tamanho: o selo cinza tem a mesma altura do selo de outra cor na mesma tabela (T5, T8 passo 6).

## Ondas

| onda | tarefa | agente | depende de |
|---|---|---|---|
| 1 | T1, suítes escritas da spec | `prova-suite` | nenhuma |
| 2 | T2, a nota impressa na tela Compras | `tela-pagina` | T1 |
| 2 | T3, a folha do A pagar e o PIN | `tela-pagina` | T1 |
| 2 | T4, a frase do boleto | `servidor-acao` | T1 |
| 2 | T5, o selo com contorno | `tela-kit` | T1 |
| 2 | T6, o texto do Manual | `tela-pagina` | T1 |
| 3 | T7, roteiros: nome novo, botão em Compras e NCM | `prova-viva` | T2 |
| 4 | T8, roteiro novo das dívidas e o PIN | `prova-viva` | T2, T3, T5, T7 |
| 5 | T9, as três figuras do Manual | `prova-viva` | T6, T8 |
| 6 | T10, juiz | `prova-juiz` | T9 |
| 7 | T11, fecho | sessão principal | T10 |

As tarefas da onda 2 têm arquivos totalmente disjuntos. As ondas 3 a 5 são em série porque dividem o navegador e o banco.

---

### Task 1: suítes escritas da spec

**Agente:** `prova-suite` (sonnet). **Depende-de:** nenhuma.

**Arquivos:**
- Create: `scripts/m289-emporio-compra-sem-nota.test.ts`
- Modify: `package.json` (entrada `"test:m289": "tsx scripts/m289-emporio-compra-sem-nota.test.ts"`, depois da `test:m288`)
- Modify: `scripts/m242-emporio-nota-digitada-e-origem.test.ts` (casos de NCM pela rota manual)
- Modify: `scripts/m127-emporio-data-da-baixa.test.ts` (seção 5, letra d: a frase de cada recusa)

**Interfaces:**
- Consumes: `PapelContexto` de `@/lib/emporio/papel`; o cabeçalho e o `check()` das suítes vizinhas (copie da `m288`); a leitura de fonte da `m252` (`readFileSync(new URL(...))`).
- Produces: os casos que as tarefas da onda 2 deixam verdes. Função esperada: `veAFolha(c: PapelContexto, tipo: string, ehEstatistica: boolean): boolean`, exportada de `@/lib/emporio/paginas`.

- [ ] **Step 1: `m289`, seção 1 (T3): quem abre cada folha.** Sem ler a implementação. Importe o módulo inteiro (`import * as Paginas from "@/lib/emporio/paginas"`) e leia `Paginas.veAFolha`: enquanto a função não existe, a seção 1 reprova num `check` ("veAFolha existe") e as outras seções rodam. Na onda 2, cinco agentes rodam esta suíte antes de a função existir. Monte o contexto à mão:

```ts
const ctx = (papel: PapelContexto["papel"], lojas: string[] | null = null): PapelContexto => ({ papel, lojas: lojas ? new Set(lojas) : null, chaves: new Set(), soDaLoja: papel !== "dono" });
const abre = (c: PapelContexto) => ({ pagar: veAFolha(c, "contas-a-pagar", false), receber: veAFolha(c, "contas-a-receber", false), fluxo: veAFolha(c, "fluxo", false), curva: veAFolha(c, "curva-abc", true) });
```

Esperado, um `check` por papel, comparando o objeto inteiro:

| papel | pagar | receber | fluxo | curva |
|---|---|---|---|---|
| `dono`, `gerente_geral`, `financeiro` | sim | sim | sim | sim |
| `gestor` (com a loja `L1`) | **sim** | não | não | sim |
| `fiscal`, `administrativo` | sim | não | não | não |
| `vendedor` (com `L1`), `caixa` (com `L1`) | não | não | não | não |
| sem papel (`null`) | não | não | não | não |

- [ ] **Step 2: `m289`, seções 2 a 6: os textos e as ligações, lidos do fonte.** Um `check` por linha da tabela; "tem" é `includes`, "não tem" é `!includes`.

| seção | arquivo (a partir de `src/`) | tem | não tem |
|---|---|---|---|
| 2 (T2) | `app/(dashboard)/emporio/_components/compra-form.tsx` | `trigger={<Button>Compra sem nota</Button>}`; `title="Compra sem nota"`; `description="Para a compra que não tem nota fiscal. A mercadoria entra no estoque quando a compra é recebida."`; `Tem a nota fiscal? Feche este painel e use Bipar nota ou Lançar nota impressa: a nota entra com a chave, o CFOP e o NCM.`; `Tem a nota fiscal? Feche este painel e use Bipar nota. Se a nota ainda não chegou ao Tibé, peça ao escritório para lançá-la.`; `focarCampoId={focoDoPainel}` | `Nova compra` |
| 2 (T2) | `app/(dashboard)/emporio/page.tsx` | `rotulo: "Compra sem nota"`; `href: "/emporio/compras?nova=1"` | `Nova compra` |
| 2 (T2) | `app/(dashboard)/emporio/compras/page.tsx` | `{pode(papel, "notas") && <NotaDigitadaForm empresas={empresasComCnpj} />}`; `podeCuidarDasNotas={pode(papel, "notas")}` duas vezes (no Bipar e na compra); a ordem no arquivo: `<BiparCompraForm` antes de `<NotaDigitadaForm`, e este antes de `<CompraForm` | |
| 2 (T2) | `app/(dashboard)/emporio/compras/notas/_components/nota-digitada-form.tsx` | `<Rotulo texto="NCM"`; `o NCM tem 8 números.`; `ncm:` | |
| 3 (T3) | `app/(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx` | `if (!veAFolha(papel, tipo, ehEstatistica)) notFound();`; `const todasAsLojas = papel.lojas === null ? "Todas as lojas" : "Todas as minhas lojas";`; `limiteDoCorte: corte?.cortada ? LIMITE_PADRAO_DE_CONTAS_A_PAGAR : limite,`; `unidadeDoCorte: corte?.cortada ? "linhas" : "contas",` | `listaDoFiscal` |
| 3 (T3) | `components/emporio/impresso/relatorio-financeiro-a4.tsx` | `no limite de {r.limiteDoCorte} {r.unidadeDoCorte} e pode haver mais, então o total não é o devido. Filtre por loja ou por subcentro para ver o resto.` | `no limite de {r.quantidade} contas` |
| 3 (T3) | `app/(dashboard)/emporio/_components/autorizacao-gestor.tsx` | `Não foi possível ler os gestores desta loja.`; `Tentar de novo`; `gestores === null && !falhaDeLeitura ? "Carregando..." : "Escolha o gestor"` | |
| 4 (T4) | `lib/actions/emporio-caixa.ts` | `O valor pago é maior que o sistema aceita.` | `Math.round(digitado * 100) >= 1e14` |
| 5 (T5) | `components/ui/badge.tsx` | `default: "bg-superficie-afundada text-texto-marca ring-1 ring-inset ring-borda-forte"`; `gray: "bg-superficie-afundada text-texto-secundario ring-1 ring-inset ring-borda-forte"` | |
| 5 (T5) | `app/(dashboard)/emporio/_components/segmentos-lista.tsx` | `<Badge variant="gray">Arquivado</Badge>` | `border border-borda">Arquivado` |
| 6 (T6) | `app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx` | `<><strong>Estoque</strong>: Produtos, Estoque e Transferências.</>`; `<><strong>Compras</strong>: Compras, Notas recebidas e Fornecedores.</>`; `logo depois de Compras`; `<strong>Compra sem nota</strong>`; `com o CFOP e, se quiser, o NCM` | `Estoque, Compras, Transferências e Fornecedores`; `Clique em nova compra`; `no grupo <strong>Estoque</strong>, clique em <strong>Notas recebidas</strong>` |
| 6 (T6) | `app/(dashboard)/manual/_conteudo/partes-tarefa-6.tsx` | `logo depois do grupo Compras` | `logo depois do grupo Estoque` |
| 6 (T6) | `app/(dashboard)/manual/_conteudo/figuras.ts` | `Painel Compra sem nota` | `Nova compra` |

Mais um `check`, na seção 3, com `montarListaImpressa` de `@/lib/emporio/contas-por-loja`: sem as opções novas, `limiteDoCorte` é a quantidade de linhas e `unidadeDoCorte` é `"contas"`; com `{ cortada: true, limiteDoCorte: 200, unidadeDoCorte: "linhas" }`, devolve os três como vieram.

- [ ] **Step 3: `m242`: o NCM pela rota manual.** Reuse a fixture e o jeito de chamar a rota que a suíte já tem. Quatro casos novos, cada um com uma chave própria:
  1. item com `ncm: "10059010"`: 201, e o item guardado tem `ncm === "10059010"`;
  2. item com `ncm: "1005.90.10"`: 201, e o item guardado tem `ncm === "10059010"`;
  3. item sem `ncm`: 201, e o item guardado tem `ncm === null`;
  4. item com `ncm: "1234567"`: 422 no campo `items`, com a mensagem terminando em "o NCM tem 8 números."

Estes quatro passam já agora: o servidor aceita o NCM desde antes. Eles guardam o contrato que a tela passa a usar, e não provam a T2.

- [ ] **Step 4: `m127`, seção 5, letra d: a frase de cada recusa.** No laço da action, a recusa passa a conferir também `r.message`: `NaN` e `Infinity` com "Informe o valor pago, maior que zero."; `1e12` com "O valor pago é maior que o sistema aceita.". No laço da rota (zero e negativo), confira `corpo.error.message === "Informe o valor pago, maior que zero."`.

- [ ] **Step 5: rodar e ver falhar pelo motivo certo.**

Run: `npm run test:m289`, `npm run test:m242` e `npm run test:m127`, um por vez, com as duas URLs inline.
Expected: `m289` FALHA em todas as seções: a 1 em "veAFolha existe", e as de 2 a 6 nos "tem" novos e nos "não tem" (menos os dois "tem" que já existem hoje: a frase do teto do boleto e `href: "/emporio/compras?nova=1"`). `m242` PASSA inteira. `m127` FALHA só em "acima do limite da coluna", que hoje responde "Informe o valor pago, maior que zero.".

- [ ] **Step 6: relatar os arquivos tocados** (a sessão principal commita).

---

### Task 2: a nota impressa na tela Compras

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1.

**Arquivos:**
- Modify: `src/app/(dashboard)/emporio/compras/page.tsx`
- Modify: `src/app/(dashboard)/emporio/_components/compra-form.tsx`
- Modify: `src/app/(dashboard)/emporio/compras/notas/_components/nota-digitada-form.tsx`
- Modify: `src/app/(dashboard)/emporio/page.tsx` (o atalho e o comentário dele)
- Modify: `src/app/(dashboard)/emporio/_components/compra-pagamento.tsx` (só o comentário que cita o nome antigo)

**Interfaces:**
- Consumes: `NotaDigitadaForm({ empresas, chaveInicial?, abreSozinho?, rotulo? })`, que já tem o gatilho `size="sm" variant="outline"`; `pode(papel, "notas")`.
- Produces: `CompraForm` ganha a prop `podeCuidarDasNotas: boolean`.

- [ ] **Step 1: o nome (Q653).** Em `compra-form.tsx`: gatilho, título e os comentários. Em `page.tsx` do Início: `rotulo: "Compra sem nota"`; o `href` não muda. Depois disto, "Nova compra" não aparece em nenhum arquivo desta tarefa, nem em comentário (o `figuras.ts` é da T6).

- [ ] **Step 2: a descrição e a linha de apoio (Q654).** A `description` do painel é a da spec. Logo abaixo do topo do painel, antes do primeiro campo, um parágrafo `text-sm text-texto-secundario` com `data-apoio-da-nota`, com o texto de quem tem `notas` ou o de quem não tem, conforme `podeCuidarDasNotas`. Os dois textos estão na Q654 e na T1.

- [ ] **Step 3: o foco da recusa de `items` (Q658).** Literal:

```tsx
  // Q658: a recusa de `items` leva o foco ao produto do primeiro item sem produto.
  const semProduto = itens.find((i) => !i.produto);
  const focoDoPainel = err.focarCampoId === err.idDe("items") && semProduto ? `compra-item-${semProduto.key}-produto` : err.focarCampoId;
```

e `focarCampoId={focoDoPainel}` no `FormSheet`. Confira que o `id` `compra-item-<key>-produto` chega ao botão da `EscolhaComBusca` (é ele que recebe o foco). A mensagem continua no `<Field label="Itens">`.

- [ ] **Step 4: o botão em Compras (Q655).** A página lê as empresas como a de Notas recebidas faz, só quando a pessoa tem `notas`:

```ts
db.emporioCompany.findMany({ where: { archived_at: null, document: { not: null } }, select: { id: true, name: true, document: true }, orderBy: { name: "asc" } })
```

No cabeçalho, nesta ordem: o link "Notas recebidas", `<BiparCompraForm>`, `{pode(papel, "notas") && <NotaDigitadaForm empresas={empresasComCnpj} />}` e `<CompraForm ... podeCuidarDasNotas={pode(papel, "notas")} />`. Não passe `chaveInicial`. O botão novo não depende de `podeEscrever`: quem tem `notas` e não lança compra (o Financeiro) também o vê.

- [ ] **Step 5: o NCM (Q656, D4).** `ItemLinha` ganha `ncm: string` (vazio no item novo). Na grade: CFOP, NCM e Unidade com `sm:col-span-2` cada; Quantidade, Valor unitário e Valor do item com `sm:col-span-2` cada. O campo: `<Rotulo texto="NCM" ...>` com `inputMode="numeric"`, `maxLength={10}` e `autoComplete="off"`. Na validação, depois do CFOP: tire espaços e pontos do NCM; se sobrar texto e ele não for de exatamente 8 dígitos, `novos.items = Item N: o NCM tem 8 números.` (com o mesmo `rotulo` das outras recusas). No envio, `ncm:` vai sem espaços nem pontos, ou `null` quando vazio.

- [ ] **Step 6: conferir.**

Run: `npm run test:m289`
Expected: a seção 2 inteira verde. As outras seções são das outras tarefas.

- [ ] **Step 7: relatar os arquivos tocados.**

---

### Task 3: a folha do A pagar e o PIN

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1.

**Arquivos:**
- Modify: `src/lib/emporio/paginas.ts`
- Modify: `src/app/(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx`
- Modify: `src/lib/emporio/contas-por-loja.ts`
- Modify: `src/components/emporio/impresso/relatorio-financeiro-a4.tsx`
- Modify: `src/app/(dashboard)/emporio/_components/autorizacao-gestor.tsx`

**Interfaces:**
- Consumes: `veAPagina(c, href)`; `passar-gaveta-form.tsx` como modelo da leitura com falha (não edite esse arquivo).
- Produces: `veAFolha(c: PapelContexto, tipo: string, ehEstatistica: boolean): boolean`; em `ListaImpressa`, `limiteDoCorte: number` e `unidadeDoCorte: "linhas" | "contas"`.

- [ ] **Step 1: `veAFolha` (Q657, D2).** Em `paginas.ts`, depois de `veAPagina`. A folha `contas-a-pagar` segue `/emporio/financeiro/pagar`; as estatísticas seguem `/emporio/estatisticas`; as demais seguem `/emporio/financeiro`. Uma linha de JSDoc com `Q657`.

- [ ] **Step 2: a página da folha.** Troque as duas linhas de `listaDoFiscal` por `if (!veAFolha(papel, tipo, ehEstatistica)) notFound();` (literal) e tire o comentário da Q609 dali. No ramo das contas, declare o literal `const todasAsLojas = papel.lojas === null ? "Todas as lojas" : "Todas as minhas lojas";` e use-o nos dois lugares de `lojaDaFolha` que hoje dizem `"Todas as lojas"`. O cabeçalho dos outros relatórios (mais abaixo no arquivo) não muda. Nenhuma leitura muda: as contas já vêm de `filtroDeContasAPagar`, que recorta pelas lojas de quem pede.

- [ ] **Step 3: o corte na folha (Q658, D3).** Em `contas-por-loja.ts`, `ListaImpressa` e as opções de `montarListaImpressa` ganham os dois campos; sem eles, `limiteDoCorte` é `linhas.length` e `unidadeDoCorte` é `"contas"`. Na página, logo depois da linha `cortada:` que já existe (não a mude), as duas linhas literais da T1. Em `relatorio-financeiro-a4.tsx`, a frase da Q658, com `{r.limiteDoCorte}` e `{r.unidadeDoCorte}`.

- [ ] **Step 4: o PIN (Q658).** Em `autorizacao-gestor.tsx`: estado `falhaDeLeitura`; a leitura trata `res.ok` falso e exceção, como o `passar-gaveta-form.tsx`; a falha some quando a loja muda ou o painel reabre. Com falha, no lugar do campo Gestor entra `<p role="alert" className="text-sm text-perigo-tinta">Não foi possível ler os gestores desta loja.</p>` e um `<Button type="button" size="sm" variant="outline">Tentar de novo</Button>`, que refaz a leitura sem fechar o painel. O `placeholder` é o literal da T1. O botão de autorizar fica parado enquanto não há lista.

- [ ] **Step 5: conferir.**

Run: `npm run test:m289`, e `npm run test:m244` e `npm run test:m252` com as duas URLs inline.
Expected: seções 1 e 3 da `m289` verdes; `m244` e `m252` verdes como antes.

- [ ] **Step 6: relatar os arquivos tocados.**

---

### Task 4: a frase do boleto acima do teto

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1.

**Arquivos:**
- Modify: `src/lib/actions/emporio-caixa.ts` (só `pagarBoletoAction`)

- [ ] **Step 1:** na primeira conferência de `paid_amount`, tire a parte `|| Math.round(digitado * 100) >= 1e14`. A conferência seguinte, que já existe, passa a responder "O valor pago é maior que o sistema aceita." (Q658). Nada mais muda: mesmo código, mesmo status, mesmo campo.

- [ ] **Step 2: conferir.**

Run: `npm run test:m127` com as duas URLs inline, e `npm run test:m289`.
Expected: `m127` verde inteira; seção 4 da `m289` verde.

- [ ] **Step 3: relatar os arquivos tocados.**

---

### Task 5: o selo com contorno

**Agente:** `tela-kit` (sonnet). **Depende-de:** T1.

**Arquivos:**
- Modify: `src/components/ui/badge.tsx`
- Modify: `src/app/(dashboard)/emporio/_components/segmentos-lista.tsx` (D6: só tirar `className="border border-borda"` do selo "Arquivado")

- [ ] **Step 1:** as variantes `default` e `gray` ganham `ring-1 ring-inset ring-borda-forte` (Q660), com as classes na ordem dos literais da T1. As outras variantes não mudam. Nenhum token muda.

- [ ] **Step 2: conferir.**

Run: `npm run test:m289`
Expected: seção 5 verde. (O `npm run check`, com o gate de contraste, é da sessão principal depois da onda.)

- [ ] **Step 3: relatar os arquivos tocados.**

---

### Task 6: o texto do Manual

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1.

**Arquivos:**
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx`
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-6.tsx`
- Modify: `src/app/(dashboard)/manual/_conteudo/figuras.ts` (só a figura `compra-nova`: `alt` e, se citar o nome antigo, a legenda)

- [ ] **Step 1: o menu como ele é (Q659).** Na lista de grupos da parte 1: `<><strong>Estoque</strong>: Produtos, Estoque e Transferências.</>`, uma linha nova `<><strong>Compras</strong>: Compras, Notas recebidas e Fornecedores.</>` e `<><strong>Gestão de Máquinas</strong>, solta no menu, logo depois de Compras.</>`. Na parte 6: "logo depois do grupo Compras". A fonte da verdade é `MENU_DO_EMPORIO` (`src/lib/emporio/menu.ts`).

- [ ] **Step 2: a tarefa da compra.** O primeiro passo vira: `<>Abra <strong>Meu Empório</strong> e, no grupo <strong>Compras</strong>, clique em <strong>Compras</strong>. Clique em <strong>Compra sem nota</strong>.</>`. Logo depois dele, um passo novo: `<>Tem a nota fiscal na mão? Então não é aqui: use <strong>Bipar nota</strong> ou <strong>Lançar nota impressa</strong>, que guardam a chave, o CFOP e o NCM. Veja <Link className="underline" href={`${B}/notas-recebidas#lancar-nota-impressa`}>Lançar a nota impressa</Link>.</>` (confira que `Link` e `B` já estão importados na parte 1).

- [ ] **Step 3: a tarefa das notas.** Onde diz "no grupo Estoque, clique em Notas recebidas", passa a dizer "no grupo <strong>Compras</strong>". Em "Lançar a nota impressa", o primeiro passo vira `<>Em <strong>Compras</strong> ou em <strong>Notas recebidas</strong>, clique em <strong>Lançar nota impressa</strong>.</>`, e o passo dos itens passa a dizer "com o CFOP e, se quiser, o NCM".

- [ ] **Step 4: a figura.** Em `figuras.ts`, o `alt` da `compra-nova` começa com "Painel Compra sem nota".

- [ ] **Step 5: conferir.**

Run: `npm run test:m289`
Expected: seção 6 verde.

- [ ] **Step 6: relatar os arquivos tocados.**

---

### Depois da onda 2 (sessão principal)

- [ ] Commitar as cinco tarefas, uma por vez. Rodar `npx tsc --noEmit`, `npm run lint`, `npm run check` e a `m289` inteira (esperado: tudo verde). Vermelho volta para o agente dono do arquivo.

---

### Task 7: roteiros com o nome novo, o botão em Compras e o NCM

**Agente:** `prova-viva` (sonnet). **Depende-de:** T2.

Antes de despachar, a sessão principal liga o `next dev` destacado (`NODE_OPTIONS="--max-old-space-size=8192" npx next dev --disable-source-maps`).

**Arquivos:**
- Modify: os 12 roteiros de `scripts/navegador/` que citam "Nova compra", menos o `manual-emporio.py` (é da T9): `emporio-administrativo.py`, `emporio-clientes.py`, `emporio-custo.py`, `emporio-escolha-com-busca.py`, `emporio-escolha.py`, `emporio-financeiro-casa.py`, `emporio-fiscal-compras.py`, `emporio-fiscal.py`, `emporio-notas-b3.py`, `emporio-notas-digitada.py`, `emporio-ux-onda2.py`, `emporio-ux-onda6.py`
- Modify: `scripts/_cenario-emporio-notas-digitada.ts` (uma chave inventada a mais, para o passo novo)

- [ ] **Step 1: o nome.** Em cada roteiro, o que clica, abre ou espera "Nova compra" passa a "Compra sem nota". No `emporio-notas-digitada`, a conferência "a frase velha ... nao aparece mais" continua como está.

- [ ] **Step 2: passo novo no `emporio-notas-digitada`**, antes do passo do celular: `passo("11. Pela tela Compras: Lancar nota impressa, com NCM (Q655, Q656)")`, na sessão do Financeiro, em `/emporio/compras`. Conferências, com estes nomes:
  1. "a tela Compras tem o botao Lancar nota impressa"
  2. "o painel abre com Chave de acesso"
  3. "NCM com 7 numeros: a recusa aparece no quadro Itens" (texto "Item 1: o NCM tem 8 números.")
  4. "NCM com pontos (1005.90.10): a nota e guardada"
  5. "a ficha da nota mostra NCM 10059010"

Depois de clicar ou navegar, use `confere_quando`. Foto: `compras-nota-impressa` (o item com o campo NCM).

- [ ] **Step 3: rodar, um por vez.**

Run: `npm run navegador -- emporio-notas-digitada`, depois `emporio-fiscal-compras`, depois `emporio-ux-onda6`
Expected: saída 0 nos três. Os outros nove rodam no fecho.

- [ ] **Step 4: provar nos dois sentidos.** Tire `ncm` do envio em `nota-digitada-form.tsx` e rode o `emporio-notas-digitada`.

Expected: reprova na conferência 5 do passo 11. Desfaça com `git checkout --` no arquivo, rode de novo e veja verde.

- [ ] **Step 5: olhar a foto**, relatar o que mostra e os arquivos tocados.

---

### Task 8: roteiro novo das dívidas, e o PIN

**Agente:** `prova-viva` (sonnet). **Depende-de:** T2, T3, T5, T7.

**Arquivos:**
- Create: `scripts/_cenario-emporio-compra-sem-nota.ts`
- Create: `scripts/navegador/emporio-compra-sem-nota.py`
- Modify: `scripts/navegador/emporio-desconto-pin.py` (passo novo do PIN)

**Interfaces:**
- Consumes: `montarMundo` de `scripts/_maquina-de-teste.ts`; `criarContaAvulsaAction`; as actions de compra (registrar e cancelar), como os cenários vizinhos usam.
- Produces: o JSON do cenário, com `{ loja1, loja2, conta1, conta2 }` (ids).

- [ ] **Step 1: o cenário.** Uma conta nova a cada rodada, `montarMundo("SN")`, com o dono em `sn-dono@teste.local` e o Gestor, só da loja 1, em `sn-gestor@teste.local` (o email antigo é renomeado, como nos outros cenários). Lojas "SN Loja 1" e "SN Loja 2". Uma empresa com CNPJ inventado (`cnpjDeTeste`, de `scripts/_nfe-de-teste.ts`), que o mundo não traz. Na conta:
  - conta avulsa "SN Conta da Loja 1", R$ 100,00, na loja 1; conta avulsa "SN Conta da Loja 2", R$ 250,00, na loja 2; as duas pendentes, a vencer;
  - na loja 1, uma compra pendente e uma compra cancelada (os selos "Pendente" e "Cancelada").

- [ ] **Step 2: o roteiro.** Cabeçalho com `# cenario:`, `# sessao: gestor sn-gestor@teste.local` e `# sessao: dono sn-dono@teste.local`. Passos e conferências:
  1. **Gestor em Compras.** "tem Bipar nota e Compra sem nota"; "nao tem Lancar nota impressa"; "nao tem Nova compra"; o painel abre com o título "Compra sem nota", a descrição da Q654 e a linha de apoio de quem não tem `notas`.
  2. **Compra sem produto.** Enviar o painel sem produto: "a recusa aparece embaixo de Itens"; "o foco esta no botao Produto do item 1" (o `aria-label` do elemento com foco).
  3. **Gestor imprime o A pagar.** Em A pagar, "Imprimir": "a folha abre" (não é "não encontrado"); "traz SN Conta da Loja 1"; "nao traz SN Conta da Loja 2"; "o cabecalho diz Todas as minhas lojas". Com `?loja=<loja2>` e depois com `?ids=<conta2>` no endereço da folha: "continua sem a conta da loja 2".
  4. **As outras folhas não abriram.** Como Gestor, `/emporio/imprimir/relatorio/contas-a-receber`: "nao encontrado".
  5. **Dono em Compras.** "os quatro botoes, na ordem: Notas recebidas, Bipar nota, Lancar nota impressa, Compra sem nota"; a linha de apoio cita "Lançar nota impressa"; o painel "Lançar nota impressa" abre com "Chave de acesso"; no Início, o atalho "Compra sem nota" abre o painel; a folha do dono diz "Todas as lojas" e traz as duas contas.
  6. **O selo.** Na lista de Compras, o selo "Cancelada" tem contorno (o `box-shadow` calculado contém `inset`) e a mesma altura do selo "Pendente".
  7. Fotos, sem conferência: `compras-botoes` (1300 e 390 px de largura), `painel-compra-sem-nota`, `folha-do-gestor`, `selo-compras`, e o selo cinza em Produtos, Segmentos e Fornecedores. Duas telas de fora do Empório com selo cinza na conta de demonstração (candidatas: Serviços e Rebanho); se a conta de demonstração não tiver, relate.

- [ ] **Step 3: o PIN, no `emporio-desconto-pin`.** Passo novo depois do passo 6: `passo("6b. A leitura dos gestores falha e volta (Q658)")`. Antes de abrir o painel da autorização, troque o `fetch` da página para responder 500 só nos endereços com `/authorizers`. Conferências: "o painel diz Nao foi possivel ler os gestores desta loja" e "o campo nao fica em Carregando"; restaure o `fetch`, clique em "Tentar de novo": "a lista de gestores chega sem fechar o painel".

- [ ] **Step 4: rodar, um por vez.**

Run: `npm run navegador -- emporio-compra-sem-nota`, depois `npm run navegador -- emporio-desconto-pin`
Expected: saída 0 nos dois.

- [ ] **Step 5: provar nos dois sentidos**, uma quebra por vez, desfazendo com `git checkout --` e rodando de novo até o verde:
  - em `paginas.ts`, `veAFolha` responde como antes para o Gestor (só `/emporio/financeiro`): o passo 3 reprova em "a folha abre";
  - em `badge.tsx`, tire o `ring` da variante `gray`: o passo 6 reprova;
  - em `autorizacao-gestor.tsx`, volte a ignorar `res.ok` falso: o passo 6b reprova.

- [ ] **Step 6: olhar todas as fotos** e relatar o que mostram, com atenção a: os quatro botões em 390 px (quebram de linha sem cortar), o contorno do selo (nem grita nem some) e a folha do Gestor. Encerrar o Chrome de testes. Relatar os arquivos tocados.

---

### Task 9: as três figuras do Manual

**Agente:** `prova-viva` (sonnet). **Depende-de:** T6, T8.

**Arquivos:**
- Modify: `scripts/navegador/manual-emporio.py` (onde clica "Nova compra")
- Modify: `public/manual/emporio/` (só os PNGs das figuras `compra-nova`, `compra-receber` e `compra-bipar`)

- [ ] **Step 1:** no roteiro, `clicar("Compra sem nota")`.

- [ ] **Step 2: refazer só as três figuras.**

Run: `FIGURAS=compra-nova,compra-receber,compra-bipar npm run navegador -- manual-emporio`, com as duas URLs inline.
Expected: saída 0. Nunca rode o roteiro inteiro: passa de 10 minutos e regrava dezenas de PNGs.

- [ ] **Step 3:** `git status`: reverta com `git checkout --` todo PNG que não seja das três figuras. Olhe as três e relate: o botão "Compra sem nota", o título do painel e as marcas numeradas no lugar.

- [ ] **Step 4:** encerrar o Chrome de testes e relatar os arquivos tocados. A sessão principal roda `npm run dev:parar`.

---

### Task 10: juiz

**Agente:** `prova-juiz` (sonnet, D8). **Depende-de:** T9.

Recebe só a spec e o range `main..HEAD` da branch. Não recebe relato de quem implementou, e mensagem de commit é afirmação a conferir. Rubrica:

1. "Nova compra" não existe mais em `src/` nem nos roteiros; o endereço `?nova=1`, a rota, a action e a chave `lancar_compra` não mudaram (Q653).
2. O botão "Lançar nota impressa" em Compras só aparece com `notas`, usa o mesmo painel e a mesma rota, e a linha de apoio muda conforme a permissão (Q654, Q655).
3. O NCM é opcional, recusa o que não tem 8 números na tela, e vai ao servidor sem pontos (Q656).
4. A folha do A pagar abre para quem abre a tela, e só o Gestor ganhou acesso; nenhuma outra folha abriu para ninguém; a folha do Gestor não traz conta de outra loja por nenhum parâmetro do endereço (Q657).
5. Os quatro consertos da Q658, cada um com o seu teste que reprovaria sem o conserto.
6. O Manual bate com `MENU_DO_EMPORIO` e com os nomes das telas (Q659).
7. O selo: contorno para dentro, sem mudar tamanho nem token; o contorno avulso da Segmentos saiu (Q660).
8. Nenhuma rota, schema ou texto de `/docs/api` mudou; em `src/lib/actions` só `pagarBoletoAction`, numa condição.
9. Comentários até três linhas, nenhum travessão, textos como na spec.

Achado crítico ou importante volta para o agente da tarefa dona do arquivo; a sessão principal confere os números do veredito antes de aceitar.

---

### Task 11: fecho (sessão principal)

**Depende-de:** T10.

- [ ] `npm run textos-defasados`: corrigir roteiro ou suíte que ainda espere "Nova compra" ou a frase antiga da folha.
- [ ] `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run test:isolation`, `npm run test:docs-api`.
- [ ] A suíte inteira, em quatro cópias do banco local (regra do handoff, "Suíte inteira em 10 minutos").
- [ ] Todos os roteiros `emporio-*`, em banco limpo, pela ferramenta das pistas (branch local `roteiros-em-pistas`, numa branch temporária que não sobe). Vermelho ou instável ganha causa medida antes de contar.
- [ ] `docs/agents/dividas.md`: tirar o que fechou das 5.75, 5.76, 5.77, 5.80 e 5.81, e registrar o que a seção 8 da spec deixou, mais o que o juiz e as fotos apontarem.
- [ ] `docs/agents/current-handoff.md` (até 200 linhas) e `docs/agents/historico/2026-12.md`.
- [ ] Push da branch, CI verde.
- [ ] Relatório ao usuário: o que passou, o que o juiz mudou, as fotos que vale ele olhar (os botões em Compras, o selo) e o que fica para o olho humano. Pedido de autorização, em pergunta própria: merge e push na `main`. Não há migração.
