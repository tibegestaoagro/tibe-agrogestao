# Empório, frente de 14/12: correções do juiz final. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os cinco achados do juiz final Opus (15/12, 7/10) sobre a frente das notas recebidas: a nota real passa a receber sugestão de destino pelo CFOP de saída, a nota de fornecedor arquivado diz o que fazer, a recusa da cadeia do certificado vai para o Histórico, o Histórico guarda o SHA-256 inteiro, e a data recusada da despesa à vista aparece no campo certo.

**Architecture:**
- `destinoPeloCfop` (`src/lib/emporio/nfe/destino.ts`) ganha uma segunda tabela, a do CFOP de saída (5.xxx e 6.xxx), com a regra da Q502.
- As correções de servidor ficam em `src/lib/actions/emporio-notas.ts`, mais uma recusa em `emporio-despesas.ts` e um dado a mais na recusa de `certificado.ts`.
- A tela ganha o aviso do fornecedor arquivado e a regra certa para mostrar "Achado pelo código de barras".
- Sem migração: o fornecedor arquivado sai de `archived_at`, que já existe.

**Tech Stack:** Next.js 16, Prisma 7 (client escopado), suítes `tsx`, roteiros `npm run navegador`.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md`. Seções: §5.4 (destino e sugestão), §6.1 (histórico com o SHA-256), §6.4 item 5 (a cadeia), e as decisões Q502 e Q503 (logo depois da Q501).

Branch: `emporio-frente-14-12-juiz-final` (a partir da `main` `4ec7a577`).

## Global Constraints

- CFOP de saída, Q502, tabela exata (pelos três últimos números, primeiro número 5 ou 6):
  - `101`, `102`, `401`, `403`, `405`: `mercadoria`;
  - `910`: `bonificacao`;
  - `653`, `656`, `667`: `despesa`;
  - qualquer outro: `null`.
- O CFOP de entrada (1.xxx e 2.xxx) continua com a tabela de hoje, sem mudança.
- Continua sendo só sugestão. O vínculo guardado vence o CFOP, como hoje.
- Recusa que pertence a um campo leva o `field` (4º parâmetro do `fail`). A recusa sem campo cai no rodapé do painel, e só é aceitável quando a frase diz o que fazer.
- Frase da casa para cadastro arquivado: "Ele está arquivado: desarquive em Fornecedores." (o mesmo padrão da `m95`).
- `tenant_id` nunca vem do client. Toda busca usa o `db` escopado.
- Nunca travessão (U+2014). Nunca nota real, CNPJ real ou dado da Agromax no git: os testes usam o XML inventado de `scripts/_nfe-de-teste.ts`.
- Subagente não commita e não roda `git stash`, `git checkout --` nem `git reset` na árvore compartilhada.
- Suítes e cenários sempre com `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"` inline.

## Chamadas minhas (o usuário pode corrigir ao revisar o plano)

- **C1. Material de uso.** O fornecedor emite material de uso como venda comum (5.102). Com a Q502, a sugestão diz Mercadoria. A pessoa troca para Despesa uma vez, e o vínculo guardado aprende para as próximas notas desse fornecedor.
- **C2. Recusa do fornecedor arquivado.** Código `FORNECEDOR_ARQUIVADO`, 422, sem campo (nenhum campo do painel é o fornecedor). A frase: "O fornecedor {nome} está arquivado: desarquive em Fornecedores para lançar esta nota." A recusa vem antes de qualquer outra conferência do lançamento.
- **C3. Aviso na nota.** Na página da nota pendente de fornecedor arquivado, um aviso com a mesma frase, mais o link para a ficha do fornecedor, aparece acima do botão de lançar. O botão continua lá: a recusa do servidor é a trava.
- **C4. Despesa avulsa com fornecedor arquivado.** Deixa de responder 404 "Fornecedor não encontrado." e passa a responder 422 `VALIDATION_ERROR` em `emporio_supplier_id`: "Esse fornecedor está arquivado: desarquive em Fornecedores." Fornecedor que não existe continua 404.
- **C5. O Histórico da cadeia.** Registra os dois nomes: o titular do certificado (o `emissor` que a recusa já devolve) e a autoridade que o emitiu (o CN do `issuer`). É a autoridade que diz ao suporte o que falta no pacote. A recusa ganha `details.autoridade` (extensão aditiva).
- **C6. "Achado pelo código de barras".** A linha aparece quando o destino é Mercadoria ou Bonificação e o produto escolhido ainda é o que o código de barras achou. Hoje ela depende do destino, e o código de barras não sugere destino.

## Review Focus

1. Nota real com CFOP 5.403 e 6.102: o destino vem Mercadoria, e a linha diz de onde veio.
2. Nota com item de código de barras conhecido e CFOP fora da tabela (5.949): o produto vem escolhido. A linha "Achado pelo código de barras" aparece assim que a pessoa escolhe Mercadoria.
3. Fornecedor arquivado DEPOIS de a nota ser importada: o aviso aparece na nota, e o lançamento recusa com a frase da C2, sem criar compra nem conta.
4. XML com cadeia fora da ICP-Brasil, enviado duas vezes sem o aceite: duas linhas no Histórico, cada uma com o titular e a autoridade. Com o aceite, a nota entra sem a linha da recusa.
5. Despesa à vista com a data da compra antes do fechamento financeiro (`PERIODO_FECHADO` em `paid_at`): a recusa aparece embaixo de Data da compra.

---

### Task 1: a sugestão pelo CFOP de saída

**Arquivos:** `src/lib/emporio/nfe/destino.ts`, `scripts/m232-emporio-nota-calculo-e-sugestoes.test.ts`.
**Depende-de:** nada. Pode correr junto com a Task 2: os arquivos não se tocam.

**Interfaces:**
- Produz: `destinoPeloCfop(cfop: string): Destino | null`, com a mesma assinatura. Ela aceita 1, 2, 5 e 6 como primeiro número. Exporta também `CFOP_DE_SAIDA_PARA_DESTINO: Record<string, Destino>`.

- [ ] **Step 1: Mude os testes da `m232` (o check da linha 47 diz hoje que 5.102 não sugere nada).**

```ts
check("5.102, 6.102, 5.403, 5.405 e 6.401 são mercadoria", ["5102", "6.102", "5403", "5405", "6401", "5101"].every((c) => destinoPeloCfop(c) === "mercadoria"));
check("5.910 e 6.910 são bonificação", destinoPeloCfop("5910") === "bonificacao" && destinoPeloCfop("6.910") === "bonificacao");
check("5.656, 6.667 e 5.653 são despesa", destinoPeloCfop("5656") === "despesa" && destinoPeloCfop("6667") === "despesa" && destinoPeloCfop("5653") === "despesa");
check("5.949, 5.118, 5.252, 3.102, 7.102 e lixo não sugerem nada", ["5949", "5118", "5252", "3102", "7102", "1999", "", "12"].every((c) => destinoPeloCfop(c) === null));
check("a entrada continua: 1.102, 2.403, 1.653, 2.910", destinoPeloCfop("1102") === "mercadoria" && destinoPeloCfop("2403") === "mercadoria" && destinoPeloCfop("1653") === "despesa" && destinoPeloCfop("2910") === "bonificacao");
```

O 5.118 e o 5.252 provam que a saída NÃO reaproveita a tabela de entrada.

Confira também os checks da `m232` que montam nota com o CFOP padrão do XML de teste (5102, em `_nfe-de-teste.ts`). Onde um check dizia "sem sugestão" ou `source === null` por causa do 5.102, o certo agora é `destination === "mercadoria"` e `source === "cfop"`, ou `"ean"` quando o código de barras achou. Inclua um check do caso 2 do Review Focus: código de barras conhecido e CFOP 5.949 dão `source === "ean"`, `destination === null` e o produto preenchido.

- [ ] **Step 2: Rode a `m232` e veja os checks novos falharem.**

Run: `DATABASE_URL=... REDIS_URL=... npm run test:m232`
Expected: FAIL nos checks do CFOP de saída.

- [ ] **Step 3: Implemente em `destino.ts`.** Crie a tabela `CFOP_DE_SAIDA_PARA_DESTINO` com os valores dos Global Constraints. O primeiro número escolhe a tabela: 1 ou 2, a de hoje; 5 ou 6, a de saída; o resto devolve `null`. Atualize o comentário do topo, que hoje diz "Só vale para entrada", citando a Q502.

- [ ] **Step 4: Rode `m232`, `m233` e `m234`.**
Expected: tudo verde. A `m233` monta notas com 5102 e escolhe o destino na entrada, então deve continuar verde. Se algum check dela mudar, relate qual e por quê antes de mexer.

- [ ] **Step 5: Relate os arquivos tocados.** A sessão principal commita: `Empório: a sugestão de destino lê o CFOP de saída da nota (Q502)`.

---

### Task 2: as correções do servidor (fornecedor arquivado, cadeia no Histórico, SHA-256 inteiro, data da despesa)

**Arquivos:** `src/lib/actions/emporio-notas.ts`, `src/lib/actions/emporio-despesas.ts`, `src/lib/emporio/nfe/certificado.ts`, `src/app/(public)/docs/api/endpoints.ts` (só se a linha das notas descreve os campos do `supplier`), `scripts/m227-emporio-notas-importar.test.ts`, `scripts/m231-emporio-nota-fsist-e-cpf.test.ts`, `scripts/m233-emporio-nota-lancar.test.ts`, e a suíte de despesas que cobre `emporio_supplier_id` (ache-a com `grep -ln "emporio_supplier_id" scripts/*.test.ts`).
**Depende-de:** nada.

**Interfaces:**
- Produz: `NotaView.supplier` passa a ser `{ id: string; name: string; archived: boolean }` (aditivo; `archived` vem de `archived_at !== null`).
- Produz: a recusa `NFE_ASSINATURA_NAO_OFICIAL` ganha `details.autoridade: string` (o CN do `issuer` da folha, cortado pelo mesmo `cortar`; sem CN, o issuer inteiro em uma linha, como já se faz com o `emissor`).

- [ ] **Step 1: Escreva os checks que falham.**
  - `m233`: arquive o fornecedor de uma nota pendente e lance. Espere 422 `FORNECEDOR_ARQUIVADO`, sem `field`, com a mensagem exata da C2. Confira que nenhuma compra, conta, movimento de estoque ou vínculo nasceu (conte antes e depois). Confira também que a view da nota traz `supplier.archived === true`.
  - `m233`: despesa à vista (só item de despesa, `payment` pago) com `purchased_at` dentro de um período fechado. Espere `PERIODO_FECHADO` com `field === "purchased_at"`. Se a suíte já tem um período fechado montado, use-o; se não, siga o padrão de fechamento das suítes da Entrega 6a.
  - `m227` linha 205: o check do arquivo curto passa a exigir `/arquivo [0-9a-f]{64}\)/`.
  - `m231`: depois das duas recusas sem aceite (`r1` e `rFalso`), o Histórico tem duas linhas `nota.recusada_certificado`. Cada uma traz "EMPRESA DE TESTE fora" (o titular), o nome da autoridade de teste que assinou o certificado e o SHA-256 inteiro. O `details.autoridade` da recusa não vem vazio. Com o aceite, nenhuma linha nova `nota.recusada_certificado`.
  - Suíte de despesas: despesa avulsa com fornecedor arquivado dá 422 `VALIDATION_ERROR` em `emporio_supplier_id`, com a frase exata da C4. Fornecedor de id inexistente continua 404.

- [ ] **Step 2: Rode as suítes tocadas e veja os checks novos falharem.**

- [ ] **Step 3: Implemente.**
  - Lançar: logo depois da conferência `NFE_SITUACAO`, leia o fornecedor da nota (`archived_at`, `name`, `kind`) e recuse com a C2. Reaproveite essa leitura onde hoje se lê o `kind` (linha ~891), em vez de ler duas vezes.
  - `recusaDoCampo`: além de `from` para `paid_from`, mapeie `paid_at` para `purchased_at`. O `paid_at` da despesa paga é a própria data da compra (linha ~1016).
  - SHA-256 inteiro: troque o `curto(sha256)` por o hash inteiro em todas as frases do Histórico (importar, recusar, descartar, voltar, lançar) e apague o `curto`.
  - Cadeia: na importação, a recusa `NFE_ASSINATURA_NAO_OFICIAL` também grava `nota.recusada_certificado`, com a frase `Recusou uma NF assinada fora da ICP-Brasil (titular {emissor}, autoridade {autoridade}, arquivo {sha256})`. A recusa `NFE_CERTIFICADO` (certificado ilegível) continua gravando, mas troca "emissor desconhecido" por "certificado ilegível". O aceite (`aceitar_assinatura_nao_oficial: true`) não grava a recusa.
  - `certificado.ts`: acrescente `autoridade` ao `details` da `NFE_ASSINATURA_NAO_OFICIAL`. Não mude a mensagem nem o `emissor`.
  - `NotaView.supplier.archived`: nos `select` do fornecedor da nota, inclua `archived_at` e serialize como `archived`.
  - `emporio-despesas.ts` (~4120): separe a busca do fornecedor. Se não existe, 404 como hoje. Se existe e está arquivado, aplique a C4.

- [ ] **Step 4: Rode `m227`, `m231`, `m233`, `m234`, `m235`, a suíte de despesas tocada, `test:isolation`, `test:docs-api`, `npx tsc --noEmit` e `npm run check`.**
Expected: tudo verde, check com 0 falhas.

- [ ] **Step 5: Relate os arquivos tocados.** A sessão principal commita: `Empório: nota de fornecedor arquivado diz o que fazer, a cadeia recusada vai ao Histórico, SHA-256 inteiro, data da despesa no campo certo`.

---

### Task 3: a tela, o Manual e a prova no navegador

**Arquivos:** `src/app/(dashboard)/emporio/compras/notas/_components/lancar-nota-form.tsx`, `src/app/(dashboard)/emporio/compras/notas/[id]/page.tsx`, `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx` (só se o texto da linha ~512 deixar de valer), `scripts/_cenario-emporio-notas-b2.ts`, `scripts/navegador/emporio-notas-b2.py`, e as figuras `nota-lancar` em `public/manual/emporio/`.
**Depende-de:** Tasks 1 e 2.

**Interfaces:**
- Consome: `NotaView.supplier.archived` (Task 2), a sugestão pelo CFOP de saída (Task 1).

- [ ] **Step 1: Cenário.**
  - Mude a nota 5001 do cenário B2 para CFOP de saída: 5102 no lugar de 1102, 5656 no lugar de 1653, 5910 no lugar de 1910. A nota inventada fica igual à real.
  - Acrescente um item com o código de barras de um produto do cenário e CFOP 5949, para o Review Focus 2.
  - Acrescente uma nota pendente de um fornecedor que o cenário arquiva depois de importar.
  - O cenário imprime os ids, como hoje.

- [ ] **Step 2: Roteiro.** Em `emporio-notas-b2.py`, mude os confere da linha ~205 (os CFOP agora são 5.102, 5.656 e 5.910; os destinos esperados não mudam). Acrescente:
  - o item de código de barras com 5.949: sem destino, a linha "Achado pelo código de barras." não aparece; depois de escolher Mercadoria, ela aparece e o produto é o do cenário;
  - a nota do fornecedor arquivado: o aviso da C3 aparece na página, com o link para a ficha do fornecedor. Lançar recusa com a frase da C2 no rodapé do painel.

- [ ] **Step 3: Rode o roteiro e veja os confere novos falharem.**
Run: `npm run navegador -- emporio-notas-b2` (com o `npm run dev` de pé).

- [ ] **Step 4: Implemente a tela.**
  - Em `lancar-nota-form.tsx` (linha ~484), a linha da origem segue a C6. Para `vinculo` e `cfop`, a regra de hoje: o destino da linha é o sugerido. Para `ean`, o destino é `mercadoria` ou `bonificacao` e `l.produto === s.emporio_product_id`.
  - Em `[id]/page.tsx`, quando `nota.status === "pendente"` e `nota.supplier.archived`, mostre o aviso da C3, acima do botão de lançar. Use o componente de aviso que a página já usa para avisos, sem cor crua: o `npm run check` reprova.

- [ ] **Step 5: Rode o roteiro até ficar verde, e prove nos dois sentidos.** Desfaça a regra da C6 e veja o confere do código de barras falhar. Volte a regra e veja passar. Rode também `emporio-notas-b1` e `emporio-notas-b3`, que usam o mesmo XML de teste.

- [ ] **Step 6: Manual.** Releia o texto da linha ~512 de `partes-tarefa-1.tsx` contra a tela nova. Mude só o que deixou de valer. Refaça as figuras `nota-lancar` e `nota-lancar-celular` com `FIGURAS=<id>`, se o painel mudou com a sugestão nova. Reverta os PNGs que sobrarem alterados sem querer. Rode `m136` e `m236`.

- [ ] **Step 7: Rode `npx tsc --noEmit`, `npm run lint` e `npm run check`.** Relate os arquivos tocados. A sessão principal commita: `Empório: a nota diz quando o fornecedor está arquivado e a linha do código de barras aparece (roteiro B2)`.

---

## Depois das tarefas (sessão principal)

1. Revisão final da onda inteira (Sonnet), e uma onda única de correção, se houver achado.
2. `npm run test:all` com as URLs locais inline. Antes desta onda, só `m70` e `m155` falhavam. `m164` e `m207` falham entre 21h e 24h de Brasília (dívida 5.65).
3. Juiz Sonnet sobre o range da onda (`/juiz`), com a spec e o range, sem relato.
4. Dívida 5.67 em `docs/agents/dividas.md` e o handoff atualizado.
5. Pedir ao usuário, em português, NOVA autorização para o merge e o push na `main`. Sem migração: confira com `git diff main --stat -- prisma/` vazio.
