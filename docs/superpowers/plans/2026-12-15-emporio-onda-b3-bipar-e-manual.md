# Empório, Onda B3: bipar a nota e o Manual das notas recebidas. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quem trabalha nas Notas recebidas bipa ou digita a chave do DANFE e cai na nota. Quem recebe compra na loja bipa a mesma chave em Compras e recebe a mercadoria. O Manual ganha a parte das notas recebidas.

**Architecture:**
- Duas actions de leitura em `src/lib/actions/emporio-notas.ts`, cada uma atrás de uma rota GET fina:
  - uma acha a nota pela chave, para a permissão `"notas"`;
  - a outra acha a compra que a nota gerou, para `vendedor_da_loja`.
- A chave é normalizada e conferida pelo dígito (`chave.ts`, que já existe) antes de ir ao banco.
- A tela ganha o painel "Bipar" nas Notas recebidas e o painel "Bipar nota" em Compras, que mostra a compra achada e o botão de receber.
- O Manual ganha a parte `notas-recebidas` com três figuras novas.
- Sem migração.

**Tech Stack:** Next.js 16, Prisma 7 (client escopado), Zod 4, suítes `tsx`, roteiros `npm run navegador`.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md`. Seções: §5.5 (bipar), §6.1 (quem pode), §2 (o bipar pela câmera fica fora), §8 (linha B3).

Branch: `emporio-notas-onda-b3`, a partir da `main` `b7a72c11`.

## Global Constraints

- O código de barras do DANFE é a chave de acesso (44 caracteres). O leitor digita a chave e manda Enter, como no Vender. Bipar pela câmera fica fora (§2).
- A chave é conferida pelo dígito antes da busca. Chave inválida: `"Este código não é uma chave de NF-e."` (§5.5, texto exato).
- Nota pendente bipada em Compras: `"Esta nota ainda não foi lançada pelo escritório."`, sem valor nem itens (§5.5, texto exato).
- Bipar em Notas recebidas: Dono, Gerente geral e Financeiro (`pode(papel, "notas")`).
- Bipar em Compras: a regra de hoje para receber (`vendedor_da_loja`). O Caixa não entra (`recusarCaixa`). O Financeiro não recebe pelo bipar (§6.1).
- O bipar só lê: não grava nada nem chama `registrarNoHistorico`. Quem grava é o receber, que já existe (`receberCompraAction`, com Histórico `compra.receber`).
- `tenant_id` nunca vem do client. A busca usa o `db` escopado.
- Toda recusa de campo leva `field: "chave"` (4º parâmetro do `fail`) e aparece embaixo do campo, pelo `<Field id="chave" error=...>`.
- Nunca travessão (U+2014). Nunca nota real, CNPJ real ou dado da Agromax no git: os testes usam o XML inventado de `scripts/_nfe-de-teste.ts`.
- Rota nova tem linha em `src/app/(public)/docs/api/endpoints.ts` (o `test:docs-api` confere).
- Suítes novas: `m235` (servidor) e `m236` (busca do Manual), cada uma com entrada no `package.json`.

## Chamadas minhas (o usuário pode corrigir ao revisar o plano)

- **C1.** Em Compras, nota lançada sem compra de mercadoria (só despesa):
  `"Esta nota foi lançada sem compra de mercadoria: não há o que receber."` (409, `NOTA_SEM_COMPRA`).
- **C2.** Nota descartada, em Compras:
  `"Esta nota foi descartada pelo escritório: ela não gera compra."` (409, `NOTA_DESCARTADA`).
- **C3.** Chave válida que ninguém importou:
  - nas Notas recebidas: `"Nenhuma nota com esta chave foi importada. Use Importar XML."`
  - em Compras: `"Nenhuma nota com esta chave chegou ao escritório."`
  - As duas são 404 `NOTA_NAO_ENCONTRADA`.
- **C4.** Compra de uma loja que quem bipou não vê:
  `"A compra desta nota é de outra loja."` (404, `NOTA_DE_OUTRA_LOJA`), sem valor nem itens.
- **C5.** O receber continua de um clique, como na lista: não há "painel de receber" com data hoje. O painel do bipar mostra a compra achada e o botão "Receber agora", que chama a rota de hoje (`POST /purchases/:id/receive`).
- **C6.** O Manual ganha três figuras:
  - a lista das Notas recebidas;
  - o painel de lançar;
  - o "Bipar nota" em Compras.
  As duas primeiras são tiradas pelo Dono. As figuras ainda não aceitam o papel Financeiro.

## Review Focus

1. **Chave digitada da nota impressa, em grupos de 4 com espaço.** Deve ser aceita igual à bipada. É testada na Task 1.
2. **CNPJ alfanumérico digitado em minúscula.** A chave é passada para maiúscula antes de conferir. É testada na Task 1.
3. **Chave de uma nota que existe em OUTRA conta.** Deve dar 404 nas duas buscas, sem vazar nada. É testada na Task 1.
4. **Nota pendente bipada em Compras.** O corpo da resposta não traz total, itens nem fornecedor. É testada na Task 1, olhando o JSON cru.
5. **Leitor que bipa duas vezes seguidas e "Receber agora" clicado de novo.** O segundo receber cai em `ALREADY_RECEIVED`, e o painel mostra a frase sem quebrar. É testado na Task 3, no roteiro.

---

### Task 1: as duas buscas pela chave, no servidor

Agente: `servidor-acao`.

**Files:**
- Modify: `src/lib/emporio/nfe/chave.ts` (acrescentar `normalizarChave`)
- Modify: `src/lib/actions/emporio-notas.ts` (duas actions novas)
- Create: `src/app/api/v1/emporio/received-invoices/by-key/[chave]/route.ts`
- Create: `src/app/api/v1/emporio/purchases/by-invoice-key/[chave]/route.ts`
- Modify: `src/app/(public)/docs/api/endpoints.ts` (duas linhas)
- Create: `scripts/m235-emporio-nota-bipar.test.ts`; Modify: `package.json` (`test:m235`)

**Interfaces:**
- Consumes:
  - `chaveValida(chave)` (`chave.ts`);
  - `lerCompraAction(db, ator, id)` e o tipo `CompraView` (`emporio-compras.ts`);
  - `lojasDoAtor`, `exigir`, `recusarCaixa`, `fail`, `NAO_ACHADO`, os mesmos que `receberCompraAction` usa;
  - `EmporioReceivedInvoice.purchase_id` e `status` (B2).
- Produces:
  - `normalizarChave(entrada: string): string`. Tira espaços e pontos e passa para maiúscula. Não confere nada.
  - `acharNotaPelaChaveAction(db, ator, chave: string): Promise<ActionResult<{ id: string; status: "pendente" | "lancada" | "descartada" }>>`. Exige `"notas"`. Devolve a nota em qualquer situação.
  - `acharCompraPelaChaveAction(db, ator, chave: string): Promise<ActionResult<{ nota: { id: string; numero: number; serie: number; emitida_em: string }; compra: CompraView }>>`. Exige `vendedor_da_loja` e recusa o Caixa. Devolve a compra em qualquer situação (pendente, recebida ou cancelada).
  - `GET /api/v1/emporio/received-invoices/by-key/:chave` devolve `{ data: { id, status } }`.
  - `GET /api/v1/emporio/purchases/by-invoice-key/:chave` devolve `{ data: { nota, compra } }`.
  - Recusas, todas com `field: "chave"`:

    | código | status | quando |
    |---|---|---|
    | `CHAVE_INVALIDA` | 422 | a chave não passa no dígito |
    | `NOTA_NAO_ENCONTRADA` | 404 | ninguém importou a chave (texto C3 de cada tela) |
    | `NOTA_PENDENTE` | 409 | a nota ainda não foi lançada |
    | `NOTA_DESCARTADA` | 409 | a nota foi descartada |
    | `NOTA_SEM_COMPRA` | 409 | a nota foi lançada sem compra de mercadoria |
    | `NOTA_DE_OUTRA_LOJA` | 404 | a compra é de uma loja que quem bipou não vê |

- [ ] **Step 1: Escrever a `m235` falhando.** Monte as notas com o XML inventado e as actions da B1 e da B2 (copie o arranjo da `m233`). Crie dois tenants. Tenant A:
  - uma nota pendente;
  - uma lançada como mercadoria, com compra pendente;
  - uma lançada só como despesa;
  - uma descartada.

  Tenant B: uma nota com a MESMA chave de uma do A.

  Papéis do A: Dono, Financeiro, um Vendedor da loja da compra, um Vendedor de outra loja e um Caixa. Afirmações, com os textos exatos da seção Chamadas:
  - `normalizarChave("3525 1212 ...")` com espaços dá a chave colada, e uma chave com `ab` minúsculo no CNPJ alfanumérico sai em maiúscula.
  - Chave com o último dígito trocado: 422 `CHAVE_INVALIDA`, campo `chave`, nas duas actions.
  - Notas, Financeiro: a chave da pendente devolve o `id` dela e `status: "pendente"`. A descartada também acha.
  - Notas, Vendedor: 403.
  - Compras, Vendedor da loja:
    - a lançada devolve a compra com `status` pendente e `nota.numero`;
    - a pendente dá 409 `NOTA_PENDENTE`, e `JSON.stringify` do corpo não contém o total da nota (`"1234,56"` nem `123456`) nem o nome do fornecedor;
    - a descartada dá `NOTA_DESCARTADA`;
    - a de despesa dá `NOTA_SEM_COMPRA`;
    - a chave válida de ninguém dá 404 com o texto de Compras.
  - Compras, Vendedor de outra loja: 404 `NOTA_DE_OUTRA_LOJA`, sem o total no corpo.
  - Compras, Caixa: a recusa de hoje do `recusarCaixa`.
  - Compras, Financeiro: 403, porque não é `vendedor_da_loja`.
  - Isolamento: a chave do B, bipada pelo Dono do A, acha a nota do A e nunca a do B (compare o `id`). Um tenant C sem a chave recebe 404.
  - Depois de `receberCompraAction`, a busca devolve a compra com `received_at` preenchido.
  - As duas rotas, chamadas pelo handler com um `Request` construído, devolvem o mesmo que a action, e a chave com espaço chega codificada na URL.
  - Nenhuma `EmporioHistoryEntry` nova depois das buscas (conte antes e depois).

- [ ] **Step 2: Rodar e ver falhar.**
  ```
  DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" npm run test:m235
  ```
  Esperado: falha de import (`normalizarChave` e as actions não existem).

- [ ] **Step 3: Implementar.**
  - As duas actions normalizam a chave e conferem o dígito. Só depois buscam `emporioReceivedInvoice.findFirst({ where: { access_key } })` no `db` escopado (o nome do campo é o da B1).
  - A de Compras confere a loja com `lojasDoAtor` antes de chamar `lerCompraAction`.
  - As rotas usam `guardEmporio` e `respostaDaAction`, como as rotas irmãs de `received-invoices`, e passam o `params.chave` decodificado.

- [ ] **Step 4: Rodar a `m235`, `npm run test:isolation`, `npm run test:docs-api` e `npm run check`.** Todos verdes, sempre com a URL local inline.
- [ ] **Step 5: Quebrar de propósito e ver falhar.** Uma por vez, e desfazer depois:
  - tire o `normalizarChave` de uma action;
  - tire a checagem de loja;
  - faça a nota pendente devolver o total no `details`.

  Cada uma tem que reprovar o bloco certo da `m235`.
- [ ] **Step 6: Commit** (a sessão principal commita): `Empório: bipar a chave da nota acha a nota no escritório e a compra na loja (B3)`.

### Task 2: os painéis de bipar, na tela

Agente: `tela-pagina`.

**Files:**
- Create: `src/app/(dashboard)/emporio/compras/notas/_components/bipar-nota-form.tsx` (Notas recebidas)
- Create: `src/app/(dashboard)/emporio/_components/bipar-compra-form.tsx` (Compras)
- Modify: `src/app/(dashboard)/emporio/compras/notas/page.tsx` (o botão Bipar ao lado do Importar XML)
- Modify: `src/app/(dashboard)/emporio/compras/page.tsx` (o botão "Bipar nota" para `podeEscrever`)
- Modify: `src/app/(dashboard)/emporio/compras/notas/_components/notas-textos.ts` (textos do painel)

**Interfaces:**
- Consumes: as duas rotas GET da Task 1 e `POST /api/v1/emporio/purchases/:id/receive` (já existe).
- Produces, os ids de campo e os textos que o roteiro da Task 3 procura:
  - os dois painéis usam `<Field id="chave">`, com `prefixoDeId` `bipar-nota` e `bipar-compra`;
  - Notas recebidas: botão `Bipar`, título `Bipar a nota`, envio `Abrir a nota`;
  - Compras: botão `Bipar nota`, título `Bipar a nota que chegou`, envio `Procurar`, botão de receber `Receber agora`.

- [ ] **Step 1: Painel das Notas recebidas.**
  - `FormSheet` com um campo, Chave de acesso: `autoFocus`, `autoComplete="off"`. Nunca `type="number"`: a trava pega, e o CNPJ pode ter letra.
  - O Enter do leitor envia o formulário.
  - No sucesso: `router.push("/emporio/compras/notas/" + id)` e o painel fecha.
  - Na recusa: `err.doServidor(res)`, e a frase aparece embaixo do campo.
  - Campo vazio: `"Bipe ou digite a chave de acesso."`, cobrado no cliente.
- [ ] **Step 2: Painel de Compras.** Mesma receita. No sucesso, o painel continua aberto e mostra, abaixo do campo:
  - fornecedor, `Nota nº <numero> série <serie>`, a loja e a situação da compra;
  - se pendente: o botão `Receber agora`. No ok, mostra o aviso `"Compra recebida: o estoque foi atualizado."` (o mesmo de `ReceberCompraBotao`), fecha o painel e chama `router.refresh()`. Na recusa, a frase do servidor vai para o rodapé (`err.setGlobal`), porque não pertence ao campo;
  - se recebida: `"Recebida em DD/MM/AAAA."`;
  - se cancelada: `"Esta compra foi cancelada."`.

  O campo segue editável. Bipar outra chave troca o resultado, e fechar o painel limpa tudo.
- [ ] **Step 3: Visibilidade.**
  - O botão `Bipar` das Notas recebidas aparece para quem abre a página (já filtrada por `"notas"`).
  - O botão `Bipar nota` aparece em Compras só se `podeEscrever`.
  - O Financeiro não vê `Bipar nota`.
- [ ] **Step 4: Conferir.** `npx tsc --noEmit`, `npm run lint` e `npm run check` limpos. As conferências 10, 11 e 15 cobrem a recusa e o kit.
- [ ] **Step 5: Commit**: `Empório: os painéis de bipar a nota nas Notas recebidas e em Compras (B3)`.

### Task 3: roteiro de navegador da B3

Agente: `prova-viva`.

**Files:**
- Create: `scripts/_cenario-emporio-notas-b3.ts` (pode reaproveitar o arranjo de `scripts/_cenario-emporio-notas-b2.ts`)
- Create: `scripts/navegador/emporio-notas-b3.py`

**Interfaces:**
- Consumes: os ids e os textos da Task 2, e as recusas da Task 1.
- Produces: o roteiro `emporio-notas-b3`, listado por `npm run navegador`.

- [ ] **Step 1: Cenário.** Notas inventadas na conta do seed:
  - uma pendente;
  - uma lançada com compra pendente;
  - uma lançada só como despesa;
  - uma descartada.

  Mais um Vendedor da loja da compra e um de outra loja, com sessão por email.
- [ ] **Step 2: Roteiro.** Confere, no navegador:
  - Financeiro, nas Notas recebidas: bipa a chave da pendente, com espaços, e cai na página da nota.
  - Financeiro, chave com um dígito trocado: a frase de chave inválida embaixo do campo, e o foco no campo.
  - Financeiro: não vê `Bipar nota` em Compras.
  - Vendedor da loja, em Compras:
    - a pendente mostra a frase da §5.5, e a página não contém o total da nota;
    - a lançada mostra a compra e `Receber agora`. Ao clicar, o aviso aparece e a linha da lista vira Recebida;
    - bipar a mesma chave de novo mostra `Recebida em`;
    - a descartada e a de despesa mostram as frases C2 e C1.
  - Vendedor de outra loja: a frase C4.
  - O Vendedor não vê o link Notas recebidas.
  - Celular (390 px): o painel de Compras cabe sem rolagem lateral.
- [ ] **Step 3: Provar nos dois sentidos.** Rodar verde. Depois, uma por vez:
  - tire o `field: "chave"` de uma recusa no servidor;
  - esconda o `Receber agora`.

  Cada uma reprova o `confere` certo. Desfaça as duas e rode verde de novo.
  ```
  npm run navegador -- emporio-notas-b3
  ```
- [ ] **Step 4: Rodar `emporio-notas-b1` e `emporio-notas-b2`.** Os dois seguem verdes.
- [ ] **Step 5: Commit**: `Roteiro: bipar a nota no escritório e na loja (B3)`.

### Task 4: o Manual das notas recebidas

Agente: `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/manual/_conteudo/indice.ts` (parte nova logo depois de `compras`)
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx` (parte nova `ParteDeNotasRecebidas`; um passo de bipar em `compras`)
- Modify: `src/app/(dashboard)/manual/_conteudo/conteudos.tsx` (ligar o slug)
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-funcao.tsx` (uma linha em Sou Vendedor e uma em Sou Gestor sobre o Bipar nota)
- Modify: `src/app/(dashboard)/manual/_conteudo/figuras.ts` (três figuras: `notas-recebidas`, `nota-lancar` e `compra-bipar`)
- Create: `scripts/m236-emporio-busca-do-manual-notas.test.ts`; Modify: `package.json` (`test:m236`)

**Interfaces:**
- Consumes: os textos e os botões das Tasks 1 e 2 e os da B1 e da B2, lidos na tela atual.
- Produces:
  - a parte `{ slug: "notas-recebidas", titulo: "Notas recebidas (XML)", grupo: "Por tarefa", resumo: "Importar o XML da nota, conferir, lançar como compra ou despesa, e bipar a nota que chegou." }`;
  - `palavras`: `["XML", "NF-e", "DANFE", "chave de acesso", "bipar", "leitor de código de barras", "FSist", "lançar nota", "descartar nota", "bonificação", "CFOP"]`.

- [ ] **Step 1: Escrever a `m236` falhando.** Os termos `"bipar"`, `"XML"`, `"chave de acesso"`, `"DANFE"` e `"bonificação"` trazem `notas-recebidas`, cada um sem trazer todas as partes. As palavras antigas continuam: `"sangria"` acha `caixa`, e `"recebido com taxa"` acha `dinheiro`.
- [ ] **Step 2: Rodar e ver falhar** (`npm run test:m236`, sem banco).
- [ ] **Step 3: Escrever a parte.** Seções em passos curtos, no estilo das partes vizinhas, com cada botão em `<strong>` e o nome exato da tela:
  1. Importar o XML. Incluir o aceite da cópia do FSist, que sai do "quando" de `compras` e vira um link para cá.
  2. Lançar: loja, destino de cada item, o vínculo lembrado na próxima nota do fornecedor, Criar produto, à vista ou parcelado, nota mista.
  3. Descartar e Voltar para pendente.
  4. Bipar no escritório.
  5. Bipar na loja e receber.

  Um "quando" para cada recusa das Chamadas C1 a C4. Diga que o leitor de código de barras funciona como no Vender e que a câmera do celular ainda não bipa.
- [ ] **Step 4: Figuras.** As três entradas em `figuras.ts`:
  - `notas-recebidas`: Dono, `/emporio/compras/notas`;
  - `nota-lancar`: Dono, `/emporio/compras/notas`. O roteiro abre a primeira pendente;
  - `compra-bipar`: Vendedor, `/emporio/compras`, com o painel aberto.

  Marcas em palavras, como as vizinhas. A página mostra "Imagem em preparação" até a Task 5.
- [ ] **Step 5: Rodar a `m236` e a `m136`, e `npm run check`** (a conferência 13 olha os links). Tudo verde.
- [ ] **Step 6: Commit**: `Manual: notas recebidas, do XML ao bipar na loja (B3)`.

### Task 5: as figuras do Manual

Agente: `prova-viva`.

**Files:**
- Modify: `scripts/_cenario-manual-emporio.ts` (notas inventadas: uma pendente, uma lançada com compra pendente)
- Modify: `scripts/navegador/manual-emporio.py` (as três figuras)
- Create: `public/manual/emporio/notas-recebidas.png`, `nota-lancar.png`, `compra-bipar.png` e as versões `-celular.png`

**Interfaces:**
- Consumes: as figuras da Task 4 e os painéis da Task 2.
- Produces: os seis PNG.

- [ ] **Step 1: Cenário e passos.** O cenário do Manual ganha as notas, feitas com o XML inventado (nunca nota real). O roteiro abre cada página, posiciona o painel e tira as fotos pelas marcas.
- [ ] **Step 2: Rodar só as figuras novas.**
  ```
  FIGURAS=notas-recebidas,nota-lancar,compra-bipar npm run navegador -- manual-emporio
  ```
  Reverta com `git checkout` os PNG de outras figuras que o comando regravar.
- [ ] **Step 3: Abrir a parte do Manual no navegador de testes.** As três imagens aparecem no lugar do "Imagem em preparação".
- [ ] **Step 4: Commit**: `Manual: figuras das notas recebidas e do bipar (B3)`.

---

## Ordem e ondas

- Task 1 vem antes das Tasks 2 e 3.
- A Task 4 pode correr em paralelo à Task 2: os arquivos não se cruzam.
- A Task 3 depende das Tasks 1 e 2.
- A Task 5 depende das Tasks 2 e 4.
- Depois: juiz Sonnet sobre `b7a72c11..` o último commit, uma onda única de correção e `npm run test:all`.
- Por fim, o juiz final Opus 5.5 da frente de 14/12, sobre o range inteiro da frente: a B3 é a última onda planejada.
- Sem migração: o merge e o push pedem a autorização de sempre, sem ensaio no Neon.
