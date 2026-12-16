# Empório: importar vários XMLs de uma vez (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o painel "Importar XML" de Notas recebidas aceita vários `.xml` de uma vez, envia um por vez para a rota que já existe, mostra o resultado de cada arquivo e aceita de uma vez as notas com assinatura não oficial.

**Architecture:** só tela. A lógica pura do lote (conferência local do arquivo, leitura da resposta do servidor, resumo, envio em sequência) fica num módulo sem React, testado por suíte sem banco. O `ImportarNotaForm` ganha o modo lote quando a pessoa escolhe 2 ou mais arquivos; com 1 arquivo, nada muda. Nenhuma rota, action ou schema muda.

**Tech Stack:** Next.js 16 (client component), kit `src/components/ui/` (`FormSheet`, `Field`, `ConfirmDialog`), suíte `tsx` sem banco, roteiro de navegador em Python (`npm run navegador`).

**Spec:** [docs/superpowers/specs/2026-12-16-emporio-notas-em-lote-design.md](../specs/2026-12-16-emporio-notas-em-lote-design.md) (Q508, Q509)

Branch: `emporio-notas-em-lote`, a partir da `main` `f6e26da4`. Sem migração.

## Global Constraints

- Texto de tela, comentário, Manual e commit em português; **nunca o travessão** (U+2014).
- Nenhuma mudança em `src/lib/actions/`, `src/app/api/` ou `prisma/`: a tela usa `POST /api/v1/emporio/received-invoices` com `{ file_name, content, aceitar_assinatura_nao_oficial? }`, como hoje.
- Limites: **até 100 arquivos por vez**, **1 MB cada** (`1024 * 1024` bytes), só `.xml`.
- Um arquivo por vez, em sequência; nunca em paralelo.
- Com **um** arquivo só, o painel se comporta exatamente como hoje (recusa embaixo do campo, "Abrir a nota", "Aceitar mesmo assim", vai para a nota ao importar). O roteiro `emporio-notas-b1` continua verde sem mudança.
- O rótulo do campo continua "Arquivo XML da nota" (o roteiro b1 e o Manual o citam).
- Q509: o botão é "Aceitar as N não oficiais" (N é o número), com confirmação que lista os nomes dos arquivos; aparece só se alguma linha tem `pode_aceitar === true` nos `details` da recusa `NFE_ASSINATURA_NAO_OFICIAL`. O reenvio leva `aceitar_assinatura_nao_oficial: true`, um por vez, só dessas linhas.
- Padrão do kit para o painel (`.claude/rules/ui.md`): `ORDEM`, `useErrosDeFormulario`, `<Field error=...>`; o `npm run check` (22 conferências) fica limpo.
- XML só inventado (`scripts/_nfe-de-teste.ts`); nenhum XML, CNPJ ou nome real da Agromax entra no repositório (o repositório é público).
- Subagente não commita nem roda `git stash`, `reset`, `checkout` ou `restore`; a sessão principal commita.

## Review Focus

1. **A mesma nota duas vezes no mesmo lote** (o arquivo e uma cópia com outro nome): a primeira entra, a segunda vira "Já estava no Tibé" com o link da mesma nota. Coberto no roteiro (Task 3, `nota-1-copia.xml`).
2. **Falha de rede ou erro 500 no meio do lote:** a linha vira recusada com a mensagem e o envio segue para o próximo arquivo. Coberto na suíte (Task 1, código desconhecido vira `recusada`; `enviarEmSequencia` segue quando `enviarUm` lança).
3. **Fechar o painel ou sair da página no meio do envio:** o painel não fecha enquanto envia, mostra o aviso, e o botão "Parar" para depois do arquivo da vez (o que já foi enviado fica; o resto vira "Não enviada"). Coberto no roteiro (Task 3, passo com o `fetch` atrasado).
4. **Mais de 100 arquivos escolhidos:** recusa embaixo do campo e nada é enviado. Coberto na suíte (Task 1) e no roteiro (Task 3, pasta `muitos/` com 101 arquivos).
5. **O PDF do DANFE ou um arquivo grande no meio do lote:** só aquela linha é recusada na tela, sem ir ao servidor; os outros seguem. Coberto na suíte (Task 1) e no roteiro (Task 3, `danfe.pdf`).

---

### Task 1: A lógica pura do lote, com suíte sem banco

**Files:**
- Create: `src/app/(dashboard)/emporio/compras/notas/_components/lote.ts`
- Create: `scripts/m238-emporio-notas-em-lote.test.ts`
- Modify: `package.json` (entrada `"test:m238": "tsx scripts/m238-emporio-notas-em-lote.test.ts"`, logo depois da `test:m237`)

**Interfaces:**
- Produces (Task 2 usa exatamente estes nomes):

```ts
export const MAXIMO_EM_BYTES = 1024 * 1024;
export const MAXIMO_DE_ARQUIVOS = 100;

export type SituacaoDoArquivo = "esperando" | "importada" | "repetida" | "nao_oficial" | "recusada" | "nao_enviada";
export type LinhaDoLote = {
  nome: string;
  situacao: SituacaoDoArquivo;
  mensagem?: string;     // a do servidor ou a da conferência local
  notaId?: string;       // importada: data.id; repetida: details.id
  podeAceitar?: boolean; // só em nao_oficial
};
/** O mesmo formato que `apiPost` devolve (src/lib/client-api.ts). */
export type RespostaDaImportacao =
  | { ok: true; data: { id: string } }
  | { ok: false; code: string; message: string; field?: string; details?: Record<string, unknown> };

/** A recusa feita na tela, sem ir ao servidor; null se o arquivo pode seguir. */
export function recusaLocal(arquivo: { name: string; size: number }): string | null;
/** A recusa do lote inteiro (embaixo do campo), ou null. */
export function recusaDoLote(quantidade: number): string | null;
export function linhaDaResposta(nome: string, res: RespostaDaImportacao): LinhaDoLote;
/** Os índices das linhas nao_oficial com podeAceitar. */
export function aceitaveis(linhas: LinhaDoLote[]): number[];
/** "3 importadas, 2 já estavam no Tibé, 2 com assinatura não oficial, 3 recusadas" (só as situações presentes). */
export function resumoDoLote(linhas: LinhaDoLote[]): string;
/** Chama enviarUm(i) para i = 0..total-1, um de cada vez; para antes do próximo se deveParar(); devolve quantos chamou. Uma exceção de enviarUm não interrompe os seguintes. */
export function enviarEmSequencia(total: number, enviarUm: (i: number) => Promise<void>, deveParar: () => boolean): Promise<number>;
```

Textos fixos (copiar literalmente):
- `recusaLocal`: nome sem `.xml` (sem diferenciar maiúscula) → `"Não é um arquivo .xml."`; tamanho acima de `MAXIMO_EM_BYTES` → `"O arquivo passa de 1 MB. Uma NF-e tem bem menos que isso."`.
- `recusaDoLote`: `0` → `"Escolha o arquivo XML da nota."`; acima de 100 → `` `Escolha até 100 arquivos por vez. Você escolheu ${n}.` ``.
- `resumoDoLote` usa singular e plural: "1 importada" / "2 importadas", "1 já estava no Tibé" / "2 já estavam no Tibé", "1 com assinatura não oficial" / "2 com assinatura não oficial", "1 recusada" / "2 recusadas", "1 não enviada" / "2 não enviadas"; separadas por vírgula, nesta ordem; linhas `esperando` não entram.

- [ ] **Step 1: Escrever a suíte `m238`** no estilo da `m236` (função `check`, contador de falhas, `process.exit(1)` se houver falha, sem banco, sem `exigirBancoLocal`). Casos, com estes valores:
  - `recusaLocal({ name: "nota.XML", size: 10 })` é `null`; `{ name: "danfe.pdf", size: 10 }` dá `"Não é um arquivo .xml."`; `{ name: "a.xml", size: 1024 * 1024 }` é `null`; `{ name: "a.xml", size: 1024 * 1024 + 1 }` dá a frase do 1 MB.
  - `recusaDoLote(0)` e `recusaDoLote(101)` dão as frases; `recusaDoLote(1)` e `recusaDoLote(100)` são `null`.
  - `linhaDaResposta("a.xml", { ok: true, data: { id: "n1" } })` → `{ nome: "a.xml", situacao: "importada", notaId: "n1" }`.
  - `NFE_REPETIDA` com `details.id = "n9"` → `repetida`, `notaId: "n9"`, `mensagem` = a do servidor.
  - `NFE_ASSINATURA_NAO_OFICIAL` com `details.pode_aceitar = true` → `nao_oficial`, `podeAceitar: true`; sem `pode_aceitar` → `nao_oficial`, `podeAceitar: false`.
  - `NFE_OUTRO_CNPJ`, `NFE_ASSINATURA` e um código inventado `"NETWORK_ERROR"` → `recusada` com a `mensagem` do servidor.
  - `aceitaveis` numa lista com [importada, nao_oficial pode, recusada, nao_oficial não pode, nao_oficial pode] → `[1, 4]`.
  - `resumoDoLote` de [importada×3, repetida×2, nao_oficial×2, recusada×3] → `"3 importadas, 2 já estavam no Tibé, 2 com assinatura não oficial, 3 recusadas"`; de [importada×1, nao_enviada×1, esperando×1] → `"1 importada, 1 não enviada"`.
  - `enviarEmSequencia(3, ...)` chama 0, 1, 2 nessa ordem e **nunca dois ao mesmo tempo** (o fake marca "em andamento" e reprova se entrar com outro em curso); com `deveParar` virando `true` depois do índice 0, devolve `1`; com `enviarUm(1)` lançando, ainda chama o 2 e devolve `3`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm run test:m238`
Expected: falha de import (o módulo `lote.ts` ainda não existe).

- [ ] **Step 3: Implementar `lote.ts`** com as assinaturas acima, sem React e sem import de `@/lib/permissions` ou de módulo de servidor.

- [ ] **Step 4: Rodar e ver passar; provar nos dois sentidos**

Run: `npm run test:m238`
Expected: todos ✅. Depois troque `> MAXIMO_EM_BYTES` por `>= MAXIMO_EM_BYTES` e confirme que exatamente o caso do 1 MB reprova; desfaça. Rode `npx tsc --noEmit` e `npm run check` (a check reprova suíte sem entrada no `package.json`).

- [ ] **Step 5: Commit** (sessão principal)

```bash
git add "src/app/(dashboard)/emporio/compras/notas/_components/lote.ts" scripts/m238-emporio-notas-em-lote.test.ts package.json
git commit -m "Empório: a lógica do envio de vários XMLs de uma vez, com suíte sem banco"
```

---

### Task 2: O painel em lote e o Manual

**Files:**
- Modify: `src/app/(dashboard)/emporio/compras/notas/_components/importar-nota-form.tsx`
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx` (`ParteDeNotasRecebidas`, linhas 471 a 500)
- Modify: `src/app/(dashboard)/manual/_conteudo/indice.ts:27` (palavras da parte `notas-recebidas`)
- Modify: `scripts/m238-emporio-notas-em-lote.test.ts` (dois casos da busca do Manual)

**Interfaces:**
- Consumes (Task 1): `MAXIMO_EM_BYTES`, `MAXIMO_DE_ARQUIVOS`, `LinhaDoLote`, `recusaLocal`, `recusaDoLote`, `linhaDaResposta`, `aceitaveis`, `resumoDoLote`, `enviarEmSequencia`. A constante `MAXIMO_EM_BYTES` sai do formulário e passa a vir de `lote.ts`.
- Produces (Task 3, o roteiro procura estes textos e atributos):
  - o `<Input type="file">` com `multiple`;
  - andamento num elemento com `aria-live="polite"`: `"Importando 7 de 25"` no envio e `"Aceitando 1 de 2"` no aceite;
  - a lista de resultado com `data-lote="resultado"`, uma linha por arquivo com `data-situacao="<SituacaoDoArquivo>"`, o nome do arquivo, a etiqueta da situação e, em `importada` e `repetida`, o link "Abrir a nota" para `/emporio/compras/notas/<id>`;
  - etiquetas: `Importada`, `Já estava no Tibé`, `Assinatura não oficial`, `Recusada`, `Não enviada`, `Esperando`;
  - o resumo (`resumoDoLote`) acima da lista;
  - o botão `Aceitar as N não oficiais` (N = `aceitaveis(linhas).length`), dentro de `ConfirmDialog` com título `"Aceitar as notas com assinatura não oficial?"`, descrição que lista os nomes dos arquivos e `rotuloConfirmar` igual ao rótulo do botão;
  - o botão `Parar`, visível só durante o envio ou o aceite;
  - o aviso, visível só durante o envio: `"Não feche este painel até terminar. As notas já enviadas ficam no Tibé."`.

- [ ] **Step 1: Os dois casos novos na `m238`**: `partesQueBatem("lote", PARTES_DO_EMPORIO)` e `partesQueBatem("vários XML", PARTES_DO_EMPORIO)` trazem `notas-recebidas` (importe como a `m236`). Rode `npm run test:m238`: os dois reprovam.

- [ ] **Step 2: O modo lote no `ImportarNotaForm`.** Com 0 ou 1 arquivo, o fluxo de hoje fica intacto. Com 2 ou mais:
  - `recusaDoLote(n)` não nulo → `err.setGlobal(null); err.reprovar({ file: ... })` e nada é enviado. O mesmo vale para 101 arquivos (o modo de um arquivo continua cobrando "Escolha o arquivo XML da nota." com 0).
  - Monta as linhas: `recusaLocal` não nulo → `recusada` com a mensagem, sem ir ao servidor; o resto → `esperando`.
  - `enviarEmSequencia` sobre as linhas `esperando`: lê `arquivo.text()` (falha de leitura → `recusada` com `"Não foi possível ler este arquivo como XML."`), chama `apiPost` sem o aceite, troca a linha por `linhaDaResposta`. `deveParar` lê um `useRef` ligado pelo botão `Parar`; ao parar, as `esperando` que sobraram viram `nao_enviada`.
  - Ao terminar (ou parar), `router.refresh()` para a lista atrás do painel; o painel fica aberto com o resultado, o campo de arquivo volta a vazio (troque a `key` do `Input`), e `Importar` de novo começa um lote novo.
  - Aceite (Q509): ao confirmar, reenvia só os índices de `aceitaveis(linhas)`, um por vez, com `aceitar_assinatura_nao_oficial: true`, trocando cada linha por `linhaDaResposta`; `Parar` vale aqui também; `router.refresh()` no fim.
  - Enquanto envia ou aceita: `onOpenChange(false)` não fecha; `pending` do `FormSheet` ligado; um `beforeunload` avisa ao sair da página (removido ao terminar).
  - Fechar o painel depois do lote limpa linhas, erros e arquivo, como o fechamento de hoje.
  - Hint do campo: `"Um ou vários arquivos .xml (até 100 por vez), de até 1 MB cada, com a autorização da Receita."`.

- [ ] **Step 3: O Manual.** Em `ParteDeNotasRecebidas`:
  - o passo do "Importar XML" diz que dá para escolher vários arquivos de uma vez (até 100), e que com vários o painel mostra o andamento e uma lista com o que aconteceu com cada um, sem abrir nota nenhuma; lançar continua nota por nota;
  - o problema da assinatura não oficial ganha a frase do lote: com vários arquivos, o botão "Aceitar as N não oficiais" aceita todos de uma vez, depois de confirmar a lista; cada nota fica marcada e o Histórico guarda quem aceitou;
  - um problema novo: quando: `"Parei a importação no meio, ou fechei a página"`; fazer: as notas que já entraram ficam em Notas recebidas; escolha de novo os arquivos que faltaram (os que já entraram voltam como "Já estava no Tibé").
  - Em `indice.ts:27`, acrescente `"lote"` e `"vários XML"` às `palavras`.

- [ ] **Step 4: Verificar**

Run: `npm run test:m238` (todos ✅), `npm run test:m236` (verde, a busca antiga intacta), `npx tsc --noEmit`, `npm run lint`, `npm run check` (22 conferências limpas).

- [ ] **Step 5: Commit** (sessão principal)

```bash
git add "src/app/(dashboard)/emporio/compras/notas/_components/importar-nota-form.tsx" "src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx" "src/app/(dashboard)/manual/_conteudo/indice.ts" scripts/m238-emporio-notas-em-lote.test.ts
git commit -m "Empório: Notas recebidas importa vários XMLs de uma vez e aceita as não oficiais juntas (Q508, Q509)"
```

---

### Task 3: Cenário e roteiro de navegador, provados nos dois sentidos

**Files:**
- Create: `scripts/_cenario-emporio-notas-lote.ts` (modelo: `scripts/_cenario-emporio-notas-b1.ts`)
- Create: `scripts/navegador/emporio-notas-lote.py` (modelo: `scripts/navegador/emporio-notas-b1.py`, inclusive `escolher_arquivo` por `DOM.setFileInputFiles`, que aqui recebe uma lista de caminhos)

**Interfaces:**
- Consumes (Task 2): os textos e atributos do bloco Produces da Task 2.
- Cenário: conta nova `NL Grupo <stamp>` (prefixo `nl-`), uma empresa ativa com o CNPJ de teste destinatário, uma loja, um Financeiro `nl-fin@teste.local` (nome `NL Financeiro`); `--limpar` como o b1. PKI de teste instalada como no b1. Escreve em `<tmp>/tibe-nlote/`:
  - `lote/`: `nota-sozinha.xml`, `nota-1.xml`, `nota-2.xml`, `nota-3.xml` (oficiais, números diferentes), `nota-1-copia.xml` (conteúdo igual ao `nota-1.xml`), `nota-outro-cnpj.xml`, `nao-oficial-1.xml`, `nao-oficial-2.xml` (assinadas por `pki.foraDoPacote`), `nao-oficial-alterada.xml` (a 1 com o valor trocado depois de assinada), `danfe.pdf` (texto qualquer);
  - `muitos/`: 101 arquivos `x-001.xml` a `x-101.xml` com `<a/>`.
- Cabeçalho do roteiro: `# cenario: scripts/_cenario-emporio-notas-lote.ts` e `# sessao: fin nl-fin@teste.local`.

- [ ] **Step 1: Escrever cenário e roteiro.** Passos e `confere` do roteiro:
  1. Um arquivo só (`nota-sozinha.xml`): vai para o detalhe da nota, como hoje; guarde o id da URL.
  2. 101 arquivos de `muitos/`: recusa embaixo do campo `"Escolha até 100 arquivos por vez. Você escolheu 101."`, foco no campo, nenhum `POST` (conte as chamadas com um `fetch` envolvido pelo roteiro).
  3. Os 10 arquivos de `lote/`, nesta ordem: `nota-1`, `nota-2`, `nota-3`, `nota-1-copia`, `nota-sozinha`, `nota-outro-cnpj`, `nao-oficial-1`, `nao-oficial-2`, `nao-oficial-alterada`, `danfe.pdf`. Confere: o resumo é `"3 importadas, 2 já estavam no Tibé, 2 com assinatura não oficial, 3 recusadas"`; `nota-1-copia` e `nota-1` apontam para o mesmo id; `nota-sozinha` aponta para o id do passo 1; `danfe.pdf` diz `"Não é um arquivo .xml."` e não gerou `POST` (9 chamadas, não 10); `nao-oficial-alterada` é `recusada` com a frase da assinatura alterada; o painel não navegou; a lista atrás do painel (depois de fechar) tem as notas novas.
  4. Aceite: o botão diz `"Aceitar as 2 não oficiais"`; a confirmação lista `nao-oficial-1.xml` e `nao-oficial-2.xml` e não lista `nao-oficial-alterada.xml`; ao confirmar, as duas viram `importada`; o botão some; na lista, as duas têm o selo "Assinatura não oficial"; o detalhe de uma mostra a faixa com `NL Financeiro` como quem aceitou.
  5. Parar no meio: com o `fetch` de `/api/v1/emporio/received-invoices` atrasado 1500 ms pelo roteiro, um lote novo com `nota-1`, `nota-2` e `nota-3` (já importadas: cada uma volta como repetida, o que basta para provar a parada); com "Importando 1 de 3" na tela, `Escape` não fecha o painel e o aviso "Não feche este painel até terminar" aparece; clique em `Parar`: termina com 1 ou 2 linhas tratadas e o resto `Não enviada`, e o resumo cita "não enviada".
  Feche toda aba aberta no fim (memória "fechar abas do navegador").

- [ ] **Step 2: Rodar e ver passar**

Com `next dev` de pé (memória "next dev sem source maps"): `npm run navegador -- emporio-notas-lote`
Expected: saída 0, nenhum `confere` reprovado.

- [ ] **Step 3: Provar nos dois sentidos.** Duas quebras, uma de cada vez, desfeitas depois:
  - no formulário, reenviar o aceite sem `aceitar_assinatura_nao_oficial: true` → o passo 4 reprova;
  - em `lote.ts`, `linhaDaResposta` trata `NFE_REPETIDA` como `recusada` → o passo 3 reprova (e a `m238` também).
  Registre no relato quantos `confere` reprovaram em cada quebra.

- [ ] **Step 4: Regressão do arquivo único.** `npm run navegador -- emporio-notas-b1` e `npm run navegador -- emporio-notas-b3` verdes sem mudança nos roteiros.

- [ ] **Step 5: Commit** (sessão principal)

```bash
git add scripts/_cenario-emporio-notas-lote.ts scripts/navegador/emporio-notas-lote.py
git commit -m "Empório: roteiro do envio de vários XMLs, com repetida, outro CNPJ, não oficiais e parada no meio"
```

---

### Task 4: A fila do limite de 30 envios em 10 minutos (Q510, depois do juiz)

O servidor recusa com `RATE_LIMITED` (429) a 31ª importação da pessoa numa janela fixa de 10 minutos que nasce no primeiro envio; recusas não estendem a janela. O servidor não muda.

**Files:**
- Modify: `src/app/(dashboard)/emporio/compras/notas/_components/lote.ts`, `importar-nota-form.tsx` (mesma pasta)
- Modify: `scripts/m238-emporio-notas-em-lote.test.ts`, `scripts/navegador/emporio-notas-lote.py`
- Modify: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx` (`ParteDeNotasRecebidas`)

**Interfaces (Produces):**

```ts
export const LIMITE_ATINGIDO = "RATE_LIMITED";
/** Entre uma tentativa e outra enquanto o limite não libera. */
export const ESPERA_DA_FILA_MS = 60_000;
/**
 * Envia um arquivo; se o servidor responder RATE_LIMITED, chama aoEsperar(ateQuando) e tenta de novo
 * depois de ESPERA_DA_FILA_MS, quantas vezes precisar. Devolve a primeira resposta que não for
 * RATE_LIMITED, ou null se deveParar() estiver verdadeiro depois de uma espera. Cada espera é UMA chamada
 * dormir(ESPERA_DA_FILA_MS); o painel faz o seu dormir terminar na hora quando a pessoa clica em Parar
 * (setTimeout mais uma função de acordar num ref), para o Parar não esperar o minuto.
 */
export function enviarComFila(
  enviar: () => Promise<RespostaDaImportacao>,
  aoEsperar: (ateQuando: Date) => void,
  deveParar: () => boolean,
  dormir: (ms: number) => Promise<void>,
  agora: () => number,
): Promise<RespostaDaImportacao | null>;
```

- [ ] **Step 1: Casos na `m238`** (com `dormir` e `agora` falsos, sem esperar de verdade): duas respostas `RATE_LIMITED` e depois `ok` → devolve o `ok`, `enviar` chamado 3 vezes, `aoEsperar` chamado 2 vezes com `agora() + 60_000`; `deveParar` virando `true` durante a primeira espera (o `dormir` falso o liga) → devolve `null` sem nova chamada a `enviar`; cada espera é uma chamada `dormir(60_000)`; resposta `NFE_REPETIDA` → devolvida na hora, sem espera. Rode e veja falhar.
- [ ] **Step 2: Implementar `enviarComFila`** em `lote.ts`.
- [ ] **Step 3: O painel usa `enviarComFila`** no envio do lote e no aceite. Durante a espera: a região de andamento visível diz `` `Limite de 30 envios a cada 10 minutos. A fila continua às ${HH:MM}.` `` (hora local, `toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })`), o arquivo da vez e os seguintes ficam `esperando`, o aviso "Não feche este painel..." e o Parar seguem na tela, e o Parar interrompe a espera na hora (o resto vira `nao_enviada`). `RATE_LIMITED` nunca vira linha `recusada` no lote. O caminho de um arquivo só não muda.
- [ ] **Step 4: Manual.** Na `ParteDeNotasRecebidas`: o Tibé importa até 30 notas por pessoa a cada 10 minutos; num lote maior, o painel mostra quando continua e segue sozinho, desde que fique aberto. Corrija o problema "Parei a importação no meio": escolha só os arquivos que ficaram como Não enviada (reenviar os que já entraram gasta o limite).
- [ ] **Step 5: Roteiro, passo 7.** Com o `fetch` envolvido devolvendo `429` `{"error":{"code":"RATE_LIMITED","message":"Muitos envios em pouco tempo. Espere alguns minutos e tente de novo."}}` no 2º e no 3º POST de um lote de 3 (`nota-1`, `nota-2`, `nota-3`), e o `window.setTimeout` envolvido pelo roteiro para encurtar esperas de 60000 ms para 300 ms: confere o texto "A fila continua às", que a segunda linha nunca fica `recusada`, que no fim as três estão tratadas (`repetida`) e que houve 5 POST. Prove nos dois sentidos: tratar `RATE_LIMITED` como resposta final (sem fila) reprova o passo 7 e a `m238`; desfaça.
- [ ] **Step 6: Verificar.** `npm run test:m238`, `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run navegador -- emporio-notas-lote`, `npm run navegador -- emporio-notas-b1`.
- [ ] **Step 7: Commit** (sessão principal).
