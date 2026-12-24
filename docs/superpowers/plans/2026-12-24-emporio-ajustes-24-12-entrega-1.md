# Empório, ajustes de 24/12, Entrega 1: plano de implementação

> **Para quem executa (agente):** SUB-SKILL OBRIGATÓRIA: use
> `superpowers:subagent-driven-development` (recomendado) ou
> `superpowers:executing-plans`, tarefa por tarefa. Os passos usam caixas
> (`- [ ]`) para acompanhar. Use também a skill `orquestrar-ondas` do projeto.

**Objetivo:** importar e lançar a nota de serviço (NFS-e nacional), fixar o
destino do CT-e e da NFS-e, pagar conta com o dinheiro da gerência e levar
Gestão de Máquinas ao menu principal.

**Arquitetura:** a NFS-e segue o precedente do CT-e (Q549): leitor irmão puro,
action irmã, gravação pelo `gravarNotaNaTx` com um item só, lançamento pelo
painel que já existe. O tipo do documento passa a sair de uma função única,
pelo tamanho da chave. A gerência entra como terceiro lugar de origem no
`pagarDespesas`, usando a coluna `CashMovement.manager_establishment_id`, que
já existe.

**Stack:** Next.js 16, TypeScript, Prisma 7, PostgreSQL 17, Zod 4,
`xml-crypto` ^6.4.0, `@xmldom/xmldom` ^0.8.15. Suítes em `tsx`, roteiros de
navegador em Python (`npm run navegador`).

**Desenho (a autoridade):**
[2026-12-24-emporio-ajustes-24-12-design.md](../specs/2026-12-24-emporio-ajustes-24-12-design.md),
decisões Q571 a Q586. Em conflito entre este plano e o desenho, vale o desenho.

## Antes de começar

1. Leia `CLAUDE.md`, `docs/agents/current-handoff.md`, o desenho inteiro e este
   plano inteiro.
2. Branch: `emporio-ajustes-24-12` (já existe, a partir da `main`). Não crie
   outra.
3. Suba o Docker e os dois containers (`tibe-pg`, `tibe-redis`). Toda suíte
   roda com as duas URLs inline do `CLAUDE.md`.
4. **Quem commita é a sessão principal**, uma tarefa por vez, com o `HEAD`
   capturado na hora. Subagente não commita.
5. **Este plano termina na branch.** Merge, push na `main` e deploy não fazem
   parte dele: pare, relate e espere o usuário. A revisão final é de outra
   sessão (juiz independente).

## Restrições globais

- As 8 invariantes do `CLAUDE.md`. Nunca travessão (U+2014). Nunca conteúdo com
  escape por heredoc: use Write e Edit.
- **Nenhuma migração.** `prisma/schema.prisma` não muda. Se uma tarefa parecer
  pedir coluna ou valor de enum, pare e relate: é defeito do plano.
- **Repositório público.** Nada de `docs/ajustes-24122026/` entra em commit,
  teste, fixture, comentário ou mensagem de commit: nem CNPJ, nome, número,
  chave, valor ou trecho do XML real. Todo XML de teste é fabricado.
- Regra de negócio em `src/lib/actions/*`; rota é wrapper fino; ordem action,
  rota, tela.
- Recusa do servidor: `fail(code, mensagem, status, field)`, em português
  simples, com o campo. Dinheiro em tela no formato brasileiro.
- Toda action de escrita do Empório registra no histórico. Action de escrita de
  dinheiro olha o período fechado (a conferência 22 do `npm run check` reprova).
- Suíte nova: `m268` em diante, com entrada no `package.json` e o texto
  impresso dizendo o que prova. Toda trava nova é vista **falhar** antes de
  valer (desfaça a regra, rode, veja reprovar, refaça).
- Valores dentro dos leitores e de `DadosDaNotaParaGravar` são **centavos
  inteiros**, como em `CteLido`.
- Ao fim de cada tarefa: `npx tsc --noEmit`, `npm run lint`, `npm run check` e
  a suíte da tarefa, todos limpos.

## Mapa de arquivos

| Arquivo | Papel | Tarefa |
|---|---|---|
| `src/lib/emporio/nfe/chave.ts` | `tipoDoDocumento`, chave de 50 | T1 |
| `src/lib/emporio/nfe/assinatura.ts` | canonicalizações por chamada | T2 |
| `src/lib/emporio/nfe/certificado.ts` | certificado do sistema nacional | T2 |
| `src/lib/emporio/nfe/ler-nfse.ts` (novo) | leitor puro da NFS-e | T2 |
| `scripts/_nfse-de-teste.ts` (novo), `scripts/_nfe-de-teste.ts` | XML fabricado e folha de teste | T2 |
| `scripts/_conferir-nfse-real.ts` (novo) | prova com arquivo real, fora do git | T2 |
| `src/lib/actions/emporio-notas.ts`, `emporio-notas-cte.ts`, `emporio-notas-digitada.ts`, `src/lib/emporio/nfe/digitada.ts` | tipo aplicado, destino fixo no servidor | T3 |
| `src/lib/actions/emporio-notas-nfse.ts` (novo), `src/app/api/v1/emporio/received-invoices/route.ts` | importar a NFS-e | T4 |
| `src/app/(dashboard)/emporio/compras/notas/**` | telas das notas | T5 |
| `src/lib/actions/emporio-despesas.ts`, `emporio-aprovacoes.ts`, `emporio-estornos.ts`, `src/app/api/v1/emporio/payables/pay/route.ts` | gerência como origem | T6 |
| `src/app/(dashboard)/emporio/_components/pagar-contas-form.tsx`, `contas-a-pagar.tsx`, `financeiro-aprovacoes.tsx`, `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx` | tela do pagar | T7 |
| `src/lib/emporio/menu.ts`, `scripts/m130-emporio-menu-agrupado.test.ts`, `scripts/nav-build.test.ts` | menu | T8 |
| `src/app/(public)/docs/api/endpoints.ts`, Manual do Empório, `docs/agents/dividas.md`, roteiros em `scripts/navegador/` | documentação e prova viva | T9, T10 |

## Ondas

| Onda | Tarefas (em paralelo) | Por quê |
|---|---|---|
| 1 | T1, T6, T8 | arquivos disjuntos, nenhuma depende da outra |
| 2 | T2, T3, T7 | T2 e T3 dependem de T1; T7 depende de T6 |
| 3 | T4, T5 | T4 depende de T2 e T3; T5 depende de T3 |
| 4 | T9 | depende de tudo |
| 5 | T10 | prova viva, um roteiro por vez |

## Foco de revisão

O que o desenho implica e que mais pode morder quem usa. Cada linha tem o teste
na tarefa dona do código.

1. **Chave de 50 com "57" nas posições 21 e 22** (cai dentro do CNPJ): a nota
   tem de continuar NFS-e em toda tela. Teste em T1 e T3.
2. **Pedido de aprovação antigo, sem `pay_input`**, continua pagando pela
   gaveta ou pela conta como antes. Teste em T6.
3. **Duas pessoas pagando pela gerência ao mesmo tempo:** o saldo nunca fica
   negativo; uma das duas recusa. Teste em T6.
4. **A gerência não aparece nos outros formulários** que usam a mesma lista de
   origens (conta avulsa, lançamento direto, comissão, crédito do franqueado).
   Conferência em T7 e T10.
5. **CT-e lançado antes desta entrega** (com "Uso e consumo" ou "Outra
   despesa"): a página abre, mostra o rótulo novo, e Corrigir lançamento seguido
   de Lançar funciona. Teste em T3 e conferência em T10.
6. **NFS-e de prestador pessoa física, com BOM no começo do arquivo, e com
   descrição de 2.000 caracteres com quebra de linha:** importa, e a descrição
   do item fica em uma linha de até 120. Teste em T2 e T4.

---

## T1: tipo do documento e chave de 50

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/nfe/chave.ts`, `scripts/m268-emporio-tipo-do-documento.test.ts`, `package.json`
**Depende-de:** nenhuma
**Desenho:** Q571, Q572

**Interfaces que produz** (em `chave.ts`, puro, sem banco):

```ts
export type TipoDoDocumento = "nfe" | "cte" | "nfse";
/** 50 caracteres é NFS-e; 44 com modelo 57 é CT-e; o resto é NF-e. Nunca lança. */
export function tipoDoDocumento(chave: string): TipoDoDocumento;
/** `^\d{9}[0-9A-Z]{14}\d{27}$` e o dígito de `digitoDaChave` sobre os 49 primeiros. */
export function chaveNfseValida(chave: string): boolean;
export type PartesDaChaveNfse = {
  municipio: string; // 7
  ambGer: string; // 1
  tipoInscricao: string; // 1
  inscricao: string; // 14
  numero: string; // 13, o nNFSe com zeros à esquerda
  aamm: string; // 4
  codigo: string; // 9
  dv: string; // 1
};
export function partesDaChaveNfse(chave: string): PartesDaChaveNfse;
```

`formatarChave` e `normalizarChave` não mudam (já servem a 50).

- [ ] **Passo 1: escreva a suíte `m268`, que falha.** Casos, com chaves
  montadas na própria suíte (dígito calculado por `digitoDaChave`):
  - chave de 44, modelo 55: `tipoDoDocumento` devolve `"nfe"`;
  - chave de 44, modelo 57: `"cte"`;
  - chave de 50 válida: `"nfse"`;
  - **chave de 50 cuja inscrição tem `57` nas posições 21 e 22** (índices 20 e
    21): `"nfse"`. Este é o caso que discrimina;
  - `""`, `"abc"` e chave de 43: `"nfe"`, sem lançar;
  - `chaveNfseValida`: a válida dá `true`; dígito trocado, tamanho 44, letra no
    município e minúscula na inscrição dão `false`; inscrição alfanumérica em
    maiúscula com o dígito certo dá `true`;
  - `partesDaChaveNfse` devolve os oito trechos nos tamanhos acima.
- [ ] **Passo 2:** rode `npm run test:m268` e veja falhar por função
  inexistente.
- [ ] **Passo 3:** implemente as três funções.
- [ ] **Passo 4:** rode `npm run test:m268` e veja passar. Prove a trava:
  troque `tipoDoDocumento` para olhar só as posições 21 e 22, veja o caso
  discriminante reprovar, e volte.
- [ ] **Passo 5:** commit `Empório: tipo do documento pelo tamanho da chave (Q571, Q572)`.

---

## T2: leitor da NFS-e

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/nfe/assinatura.ts`, `src/lib/emporio/nfe/certificado.ts`, `src/lib/emporio/nfe/ler-nfse.ts` (novo), `scripts/_nfe-de-teste.ts`, `scripts/_nfse-de-teste.ts` (novo), `scripts/_conferir-nfse-real.ts` (novo), `scripts/m269-emporio-nfse-leitura.test.ts`, `package.json`
**Depende-de:** T1
**Desenho:** seção 4.2, Q573 a Q579

Leia antes `src/lib/emporio/nfe/ler-cte.ts` inteiro: o leitor novo é irmão
dele (mesma ordem de travas, mesmo `traduzir`, dados só do trecho assinado).

**Interfaces que consome:** `chaveNfseValida`, `partesDaChaveNfse` (T1);
`conferirForma`, `NS_DSIG`, `NfeLida` (`ler-nfe.ts`); `carregarPacoteIcp`.

**Interfaces que produz:**

```ts
// assinatura.ts
export const C14N_10 = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
export const C14N_EXC = "http://www.w3.org/2001/10/xml-exc-c14n#";
export const C14N_EXC_COMENTARIOS = "http://www.w3.org/2001/10/xml-exc-c14n#WithComments";
/** O 4o argumento é novo. Sem ele, o comportamento é o de hoje (só C14N_10). */
export function conferirAssinatura(
  xml: string,
  signature: Element,
  idDoElementoAssinado: string,
  canonicalizacoes?: ReadonlySet<string>,
): ActionResult<{ digest: string; certPem: string; assinado: string }>;

// certificado.ts
/** O CN do titular termina em `.NFSE.GOV.BR`, sem diferenciar maiúscula. */
export function certificadoDoSistemaNacionalDaNfse(cert: X509Certificate): boolean;
/** Cadeia no pacote, validade em `processadaEm`, e titular do sistema nacional (Q574). */
export function conferirCertificadoDaNfse(
  certPem: string,
  processadaEm: Date,
  pacote: X509Certificate[],
  aceitarNaoOficial?: boolean,
): ActionResult<ConferenciaDoCertificado>;

// ler-nfse.ts
export const NS_NFSE = "http://www.sped.fazenda.gov.br/nfse";
/** true quando a raiz é `NFSe` nesse namespace. Nunca lança. */
export function pareceNfse(xml: string): boolean;
export type NfseLida = {
  chave: string; // 50
  numero: number; // nNFSe
  serie: number; // serie da DPS
  documento_nacional: string | null; // nDFSe
  emitida_em: Date; // dhEmi da DPS
  autorizada_em: Date; // dhProc
  competencia: string | null; // dCompet, AAAA-MM-DD
  emitente: NfeLida["emitente"]; // `ie` nulo; cidade de `xLocEmi`
  tomador: { documento: string; tipo: "cnpj" | "cpf"; nome: string | null };
  codigo_do_servico: string; // cTribNac
  natureza: string | null; // xTribNac, até 60
  descricao: string; // xDescServ inteira
  valor_servico: number; // centavos, vServ
  valor_liquido: number; // centavos, vLiq
  informacoes: string | null; // xInfComp
};
export type NfseAssinada = NfseLida & {
  certificado_emissor: string;
  assinatura_oficial: boolean;
  origem: "xml_assinado";
};
export function lerNfse(
  input: { file_name: string; content: string },
  opcoes?: { aceitarAssinaturaNaoOficial?: boolean },
): ActionResult<NfseAssinada>;
```

**Regras de `conferirAssinatura` com o conjunto:** o `CanonicalizationMethod`
tem de estar no conjunto; a `Reference` continua com exatamente dois
`Transform`, um `enveloped-signature` e o outro no conjunto. O resto não muda.

**Regra de `conferirCertificadoDaNfse`:** reuse a montagem de cadeia e a
validade na data de `conferirCertificado` (extraia o trecho comum se precisar,
sem mudar o que `conferirCertificado` devolve). Sem cadeia no pacote: a mesma
recusa `NFE_ASSINATURA_NAO_OFICIAL` com `details.pode_aceitar`, ou
`{ oficial: false }` com o aceite. Com cadeia e fora da validade:
`NFE_CERTIFICADO_VENCIDO`. Com cadeia, válido e titular que não é do sistema
nacional: `NFE_CERTIFICADO_OUTRO`.

**Ordem das travas de `lerNfse`** (todas com `field: "file"`, status 422):

| # | Trava | Código |
|---|---|---|
| 1 | `conferirForma` (nome `.xml`, 1 MB, DOCTYPE), com as frases trocadas para "nota de serviço" | os de hoje |
| 2 | XML ilegível | `NFSE_ILEGIVEL` |
| 3 | raiz `NFSe` no `NS_NFSE`; exatamente um `infNFSe`, filho da raiz; `Id` = `NFS` + 50; esse `Id` aparece uma vez só no documento inteiro | `NFSE_ESTRUTURA` |
| 4 | exatamente uma `Signature` filha da raiz (nenhuma: frase de XML remontado) | `NFSE_SEM_ASSINATURA`, `NFSE_ESTRUTURA` |
| 5 | `conferirAssinatura` com `{C14N_10, C14N_EXC, C14N_EXC_COMENTARIOS}` | `NFE_ASSINATURA` |
| 6 | o trecho assinado é um `infNFSe` do `NS_NFSE`; **todo dado sai dele** | `NFE_ASSINATURA` |
| 7 | chave: `chaveNfseValida`; inscrição = documento do emitente (CPF com zeros à esquerda); `numero` = `nNFSe` com 13 | `NFSE_CHAVE` |
| 8 | `tpAmb` = 1 | `NFSE_TESTE` |
| 9 | `ambGer` = 2 | `NFSE_PREFEITURA` |
| 10 | `cStat` = 100 (a frase diz o código que veio) | `NFSE_SITUACAO` |
| 11 | `nNFSe` até 2.147.483.647; `serie` só dígitos | `NFSE_NUMERO` |
| 12 | emitente com CNPJ ou CPF válido e `xNome` | `NFSE_EMITENTE` |
| 13 | tomador com CNPJ ou CPF válido | `NFSE_SEM_TOMADOR` |
| 14 | `vServ` e `vLiq` legíveis; `0 < vLiq <= vServ` | `NFSE_VALOR` |
| 15 | `conferirCertificadoDaNfse` com `dhProc` | os do certificado |

Frases fixadas pelo desenho: Q574 (`NFE_CERTIFICADO_OUTRO`) e Q575
(`NFSE_PREFEITURA`). As outras seguem o tom do `ler-cte.ts`. Grupo
desconhecido dentro do `infNFSe` é ignorado.

- [ ] **Passo 1: a folha de teste e o XML fabricado.** Em
  `scripts/_nfe-de-teste.ts`, a PKI de teste ganha uma folha do pacote com
  `CN=APP00000.PRODUCAO.NFSE.GOV.BR` (campo `nfse` em `Pki`) e uma igual de
  autoridade fora do pacote (`nfseFora`). Em `scripts/_nfse-de-teste.ts`:

  ```ts
  export type OpcoesNfse = {
    emitente?: { cnpj?: string; cpf?: string; nome?: string };
    tomador?: { cnpj?: string; cpf?: string; nome?: string } | null;
    numero?: number | string; // nNFSe
    serie?: string;
    servico?: string; // vServ, "480.00"
    liquido?: string; // vLiq
    codigo?: string; // cTribNac, "140101"
    descricao?: string; // xDescServ
    tpAmb?: string; ambGer?: string; cStat?: string;
    chave?: string; // força a chave do Id
    extra?: string; // XML cru a mais dentro de infNFSe
  };
  export function montarNfseXml(op?: OpcoesNfse): { xml: string; chave: string };
  /** Assina o infNFSe como o sistema nacional: rsa-sha256 e C14N_EXC_COMENTARIOS por padrão. */
  export function assinarNfse(folha: Folha, opcoes?: { canonicalizacao?: string }): (xml: string) => string;
  ```

  O XML fabricado tem a mesma árvore da seção 4.2 do desenho, com uma `DPS`
  **sem** assinatura de dentro. Emitente e tomador saem de `cnpjDeTeste`.
- [ ] **Passo 2: escreva a suíte `m269`, que falha.** Casos:
  - nota fabricada assinada por `pki.nfse`: aceita; `chave` com 50,
    `numero`, `serie`, `valor_servico: 48000`, `valor_liquido: 48000`,
    `assinatura_oficial: true`, emitente e tomador iguais aos do XML;
  - `servico: "1000.00"`, `liquido: "938.50"`: `valor_liquido: 93850`;
  - um caractere trocado depois de assinar: `NFE_ASSINATURA`;
  - assinada pela folha e-CNPJ válida do pacote: `NFE_CERTIFICADO_OUTRO`, com a
    frase de Q574;
  - assinada por `pki.nfseFora`: `NFE_ASSINATURA_NAO_OFICIAL` com
    `details.pode_aceitar === true`; com `aceitarAssinaturaNaoOficial`, aceita
    com `assinatura_oficial: false`;
  - sem `Signature`: `NFSE_SEM_ASSINATURA`;
  - `tpAmb: "2"`: `NFSE_TESTE`; `ambGer: "1"`: `NFSE_PREFEITURA` com a frase de
    Q575; `cStat: "101"`: `NFSE_SITUACAO` e a frase contém `101`;
  - `chave` com dígito errado, com outra inscrição e com outro número:
    `NFSE_CHAVE` nos três;
  - `tomador: null`: `NFSE_SEM_TOMADOR`;
  - `numero: "2147483648"`: `NFSE_NUMERO`;
  - `liquido` maior que `servico`, e `liquido: "0.00"`: `NFSE_VALOR`;
  - `extra: "<IBSCBS><x>1</x></IBSCBS>"`: aceita;
  - um segundo `infNFSe` com o mesmo `Id` fora do trecho assinado:
    `NFSE_ESTRUTURA` (nenhum dado sai do trecho não assinado);
  - `<!DOCTYPE` no começo: `NFE_DTD`;
  - **Foco 6:** emitente com CPF: aceita, `emitente.tipo === "cpf"`; BOM no
    começo do arquivo: aceita; `descricao` de 2.000 caracteres com quebra de
    linha: aceita e `descricao` volta inteira;
  - `pareceNfse`: `true` para o fabricado; `false` para um `nfeProc`, um
    `cteProc`, texto solto e uma raiz `NFSe` de outro namespace;
  - **NF-e e CT-e não afrouxam:** um CT-e de teste assinado com
    `C14N_EXC_COMENTARIOS` continua dando `NFE_ASSINATURA` em `lerCte`.
- [ ] **Passo 3:** rode `npm run test:m269` e veja falhar.
- [ ] **Passo 4:** implemente `assinatura.ts`, `certificado.ts` e
  `ler-nfse.ts`.
- [ ] **Passo 5:** rode `npm run test:m269`, `test:m225`, `test:m226`,
  `test:m240` e `test:m256`: todas verdes. Prove duas travas: tire a checagem
  do titular (o caso do e-CNPJ tem de passar a aceitar, e a suíte reprovar) e
  leia um campo do documento de fora em vez do trecho assinado (o caso do
  segundo `infNFSe` tem de reprovar). Volte as duas.
- [ ] **Passo 6: `scripts/_conferir-nfse-real.ts`**, irmão de
  `scripts/_conferir-nfe-real.ts`: recebe o caminho de um XML, roda trava por
  trava e imprime só "passou" ou o código da recusa. Nunca imprime CNPJ, nome,
  chave, valor nem titular de certificado. Rode com o XML de
  `docs/ajustes-24122026/Material/` e anote no relato: todas as travas passam.
- [ ] **Passo 7:** commit `Empório: leitor da NFS-e nacional (Q573 a Q579)`.

---

## T3: o tipo aplicado e o destino fixo no servidor

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-notas.ts`, `src/lib/actions/emporio-notas-cte.ts`, `src/lib/actions/emporio-notas-digitada.ts`, `src/lib/emporio/nfe/digitada.ts`, `scripts/m270-emporio-nota-tipo-e-destino.test.ts`, `package.json`
**Depende-de:** T1
**Desenho:** Q571, Q581, Q582, Q583

**Interfaces que consome:** `tipoDoDocumento`, `chaveNfseValida` (T1).

**Interfaces que produz:**

- `NotaResumoView.document_kind: "nfe" | "cte" | "nfse"`.
- `documentoDaNota(nota)` devolve, para a NFS-e,
  `{ nome: "NFS-e <n>", o: "a", do: "da", pelo: "pela", no: "na", lancado: "lançada", ele: "ela" }`.
- `ehCte` deixa de existir. Em `emporio-notas.ts`, `emporio-notas-cte.ts` e
  `digitada.ts`, nenhum código decide o tipo por `partesDaChave(...).modelo`
  nem por `slice(20, 22)`: confira com
  `grep -rnE "slice\(20, ?22\)|\.modelo" src/lib src/app`.
- `sugestoesDosItens`: nota `cte` ou `nfse` devolve sempre
  `destination: "despesa"`, `consumption_class: null`,
  `asks_consumption_class: false`, sem produto, venha o que vier do CFOP, do
  EAN ou do vínculo do fornecedor.
- `lancarNotaAction`: nota `cte` ou `nfse` só aceita item com
  `destination: "despesa"` e `consumption_class` nulo ou ausente. Senão, 422
  `VALIDATION_ERROR`, campo `items.<índice>.destination`, frase de Q583.
- Bipar (`buscarNotaPelaChaveAction`, `buscarCompraPelaChaveAction`) e Nota
  digitada (`lerChaveDigitada`): entrada que, normalizada, tem 50 caracteres e
  passa em `chaveNfseValida` recusa com código `CHAVE_DE_NFSE`, 422, no campo
  que a chave inválida já usa em cada um, com a frase de Q581.

- [ ] **Passo 1: escreva a suíte `m270`, que falha.** Notas criadas direto por
  `gravarNotaNaTx` (a action de importar NFS-e é da T4). Casos:
  - nota com chave de 50: `listarNotasAction` e `lerNotaAction` devolvem
    `document_kind: "nfse"`;
  - **Foco 1:** nota com chave de 50 e `57` nas posições 21 e 22:
    `document_kind: "nfse"`, e `documentoDaNota` diz `NFS-e`;
  - CT-e de teste importado (`importarCteAction`): `document_kind: "cte"`;
  - CT-e cujo vínculo do fornecedor para `FRETE-CTE` foi gravado à mão como
    `mercadoria` com produto: a sugestão vem `despesa`, sem produto;
  - lançar o CT-e com `destination: "mercadoria"`: 422, campo
    `items.0.destination`, frase "No CT-e o destino é sempre Prestação de
    serviço de transporte.";
  - lançar o CT-e com `despesa` e `consumption_class: "tributado"`: 422, mesmo
    campo;
  - lançar o CT-e com `despesa` sem classe: 200, e o item fica com
    `consumption_class: "nao_se_aplica"`;
  - a nota de 50 com `destination: "bonificacao"`: 422 com a frase da NFS-e;
  - uma NF-e de teste continua aceitando os quatro destinos e as classes;
  - **Foco 5:** um CT-e com o item gravado direto no banco como lançado com
    `consumption_class: "tributado"`: `lerNotaAction` devolve a nota sem erro;
    `desfazerLancamentoDaNotaAction` seguido de `lancarNotaAction` com
    `despesa` sem classe funciona;
  - `lerChaveDigitada` e as duas buscas do Bipar com uma chave de 50 válida:
    `CHAVE_DE_NFSE` com a frase de Q581; com 50 caracteres de dígito errado, a
    recusa de chave inválida de hoje.
- [ ] **Passo 2:** rode `npm run test:m270` e veja falhar.
- [ ] **Passo 3:** implemente.
- [ ] **Passo 4:** rode `test:m270`, `test:m256`, `test:m257`, `test:m258`,
  `test:m259`, `test:m260`, `test:m261`, `test:m262` e `test:isolation`: todas
  verdes. Prove a trava do Foco 1 voltando `document_kind` para o `ehCte`
  antigo.
- [ ] **Passo 5:** commit `Empório: tipo do documento nas notas e destino fixo no CT-e e na NFS-e (Q571, Q581 a Q583)`.

---

## T4: importar a NFS-e

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-notas-nfse.ts` (novo), `src/app/api/v1/emporio/received-invoices/route.ts`, `scripts/m271-emporio-nfse-importar.test.ts`, `package.json`
**Depende-de:** T2, T3
**Desenho:** Q577 a Q580

Leia antes `src/lib/actions/emporio-notas-cte.ts` inteiro: a action nova é
irmã de `importarCteAction`, linha a linha (permissão `notas`, limite de
envios `emporio-nfe`, `semEfeitoNoPeriodo`, histórico da recusa por
certificado, transação serializável, segunda volta no `P2002`).

**Interfaces que consome:** `lerNfse`, `pareceNfse`, `NfseAssinada` (T2);
`gravarNotaNaTx`, `acharOuCriarFornecedor`, `recusaDeRepetida`, `viewDe`,
`acharCompleta`, `RecusaDaNota`, `ehUnico`, `reais` (`emporio-notas.ts`);
`empresaDaNota`.

**Interface que produz:**

```ts
export async function importarNfseAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { file_name?: string; content?: string; aceitar_assinatura_nao_oficial?: boolean },
): Promise<ActionResult<NotaView>>;
```

**O que grava** (Q577 a Q579), em `DadosDaNotaParaGravar`:

- `company_id` e `establishment_id`: de
  `empresaDaNota(db, tomador.documento, { frase: "Quem tomou este serviço é", tipo: tomador.tipo })`;
- `supplier_id`: `acharOuCriarFornecedor(tx, ator, { emitente, numero_da_nota })`;
- `protocol`: `documento_nacional`; `operation_nature`: `natureza`;
- `totals`: `{ produtos: valor_servico, desconto: valor_servico - valor_liquido, nota: valor_liquido }`, o resto zero;
- um item: `numero: 1`, `codigo: "SERVICO-" + codigo_do_servico`, `descricao`
  = `descricao` em uma linha (espaços colapsados), cortada em 120,
  `cfop: ""`, `unidade: "UN"`, `quantidade: "1"`,
  `valor_unitario: reais(valor_servico)`, `valor: valor_servico`,
  `desconto: valor_servico - valor_liquido`, `em_total: true`, o resto zero ou
  nulo;
- `installments: []`; transportadora e frete nulos;
- `additional_info`, uma informação por linha, teto de 5.000: a descrição
  inteira; `Competência: dd/mm/aaaa`; `Valor do serviço: R$ ...`; quando
  `valor_servico > valor_liquido`, `Descontos e retenções: R$ ...` e a frase
  de Q579; `Valor líquido: R$ ...`; `informacoes`;
- histórico: `nota.importar` com "Importou a NFS-e <n> de <fornecedor> (chave
  ..., arquivo <sha256>)", ou `nota.importar_assinatura_nao_oficial` com o
  aceite, como no CT-e.

**Rota:** `pareceNfse(content)` é testado **antes** de `pareceCte`. A NFS-e não
recebe `aceitar_sem_assinatura`. Atualize o comentário do cabeçalho da rota e a
frase de `FILE_TOO_LARGE` para não falar só em NF-e.

- [ ] **Passo 1: escreva a suíte `m271`, que falha.** Com a PKI de teste
  instalada (`instalarPkiDeTeste`) e uma empresa do tenant com o CNPJ do
  tomador fabricado. Casos:
  - importa: nota `pendente`, `document_kind: "nfse"`, `access_key` de 50,
    `totals.invoice` 480, um item `SERVICO-140101`, fornecedor criado com o
    documento do emitente, `company` a do tomador, `protocol` = o `nDFSe`;
  - a mesma de novo: a recusa de repetida que a NF-e já dá;
  - tomador que não é empresa da conta: recusa de `empresaDaNota`, e a frase
    começa com "Quem tomou este serviço é";
  - com retenção (`servico: "1000.00"`, `liquido: "938.50"`):
    `totals.invoice` 938,50, `totals.discount` 61,50, e `additional_info`
    contém "Descontos e retenções";
  - **Foco 6:** descrição de 2.000 caracteres com quebra de linha: o item tem
    `description` sem quebra e com até 120; `additional_info` com até 5.000;
  - assinatura não oficial: sem o aceite recusa e registra
    `nota.recusada_certificado`; com o aceite entra com
    `signature_official: false` e histórico `nota.importar_assinatura_nao_oficial`;
  - lançar a prazo, uma parcela de 480, com centro de custo: uma conta a pagar
    de 480 no fornecedor, `launched_as: "despesa"`, item com
    `consumption_class: "nao_se_aplica"`;
  - lançar à vista por conta bancária: conta paga, movimento de saída de 480;
  - desfazer o lançamento volta a `pendente`; descartar funciona;
  - pela rota (`POST` com o XML fabricado): 201 e `document_kind: "nfse"`; o
    XML de um CT-e de teste na mesma rota continua virando `cte`;
  - ator sem a permissão das notas: a mesma recusa da NF-e.
- [ ] **Passo 2:** rode `npm run test:m271` e veja falhar.
- [ ] **Passo 3:** implemente a action e a rota.
- [ ] **Passo 4:** rode `test:m271`, `test:m260`, `test:isolation`,
  `test:docs-api` (vai reprovar só se a rota mudou de forma; a descrição é da
  T9) e `npm run check`.
- [ ] **Passo 5:** commit `Empório: importar a NFS-e pelo XML (Q577 a Q580)`.

---

## T5: telas das notas

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/compras/notas/page.tsx`, `[id]/page.tsx`, `_components/nota-lancamento.ts`, `_components/lancar-nota-form.tsx`, `_components/corrigir-lancamento-form.tsx`, `_components/importar-nota-form.tsx`, `_components/lote.ts`, `_components/bipar-nota-form.tsx`, `_components/notas-textos.ts`, `scripts/m259-emporio-nota-painel.test.ts`
**Depende-de:** T3
**Desenho:** seção 4.5, Q581, Q582, Q584

**Interface que produz** (em `nota-lancamento.ts`, pura):

```ts
/** Q584: o destino como texto, para os documentos em que ele não é escolha. Nulo na NF-e. */
export function destinoFixoDoDocumento(tipo: "nfe" | "cte" | "nfse"): string | null;
// "cte"  -> "Prestação de serviço de transporte"
// "nfse" -> "Prestação de serviço"
// "nfe"  -> null
```

O que muda na tela:

- **Lançar** (`lancar-nota-form.tsx`): com `destinoFixoDoDocumento` não nulo,
  cada item mostra o texto no lugar da lista de destinos; somem a classe
  (Tributado ou ST), o seletor de produto, "Aplicar a todos os itens" e a
  coluna de CFOP; o corpo enviado leva `destination: "despesa"` sem
  `consumption_class`. O título vira "Lançar a NFS-e <n>" na NFS-e. O resumo
  antes de confirmar usa o texto fixo ("1 item: 1 de prestação de serviço").
- **Página da nota** (`[id]/page.tsx`): o destino do item lançado usa o mesmo
  texto; a marca `NFS-e`; CFOP não aparece na NFS-e; o bloco "Frete já
  lançado" continua só do CT-e.
- **Lista** (`page.tsx`): a marca `NFS-e` onde o CT-e mostra `CT-e`.
- **Textos** (`notas-textos.ts`): `avisoDoCancelamentoDa` aceita `"nfse"` e
  fala do "portal nacional da NFS-e".
- **Importar** (`importar-nota-form.tsx`, `lote.ts`): a descrição diz que
  aceita NF-e, CT-e e NFS-e (nota de serviço); a frase de 1 MB não fala só em
  NF-e. A opção de aceitar XML sem assinatura não é oferecida para NFS-e.
- **Bipar** (`bipar-nota-form.tsx`): não decide tipo por `modelo`; mostra a
  recusa `CHAVE_DE_NFSE` do servidor no campo da chave.

- [ ] **Passo 1:** acrescente à suíte `m259` os casos de
  `destinoFixoDoDocumento` (os três tipos) e do resumo com destino fixo. Rode e
  veja falhar.
- [ ] **Passo 2:** implemente a função e as telas.
- [ ] **Passo 3:** rode `test:m259`, `npx tsc --noEmit`, `npm run lint`,
  `npm run check`. A conferência 15 (campo do `ORDEM` com `<Field>` sem
  `error=`) vale para qualquer campo novo.
- [ ] **Passo 4:** abra no `next dev` uma NF-e, um CT-e e uma NFS-e pendentes
  (cenário de teste) e confira a olho: a NF-e tem a lista de cinco destinos, o
  CT-e e a NFS-e têm o texto fixo. A prova por roteiro é da T10.
- [ ] **Passo 5:** commit `Empório: telas das notas com NFS-e e destino fixo (Q582, Q584)`.

---

## T6: gerência como origem do pagar (action e rota)

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-despesas.ts`, `src/lib/actions/emporio-aprovacoes.ts`, `src/lib/actions/emporio-estornos.ts`, `src/app/api/v1/emporio/payables/pay/route.ts`, `scripts/m272-emporio-pagar-pela-gerencia.test.ts`, `package.json`
**Depende-de:** nenhuma
**Desenho:** seção 6, Q585, Q586

Leia antes, em `emporio-despesas.ts`: `PagarDespesasInput`, `lerOrigens`,
`pagarDespesas` e a função que grava a liquidação (a que cria
`financialPayment` e `cashMovement` com `origin: "pagamento_despesa"`). Em
`emporio-caixa.ts`: `saldoDaGerencia` e a transferência com
`from_manager_establishment_id`, que é o precedente.

**Interfaces que produz:**

```ts
export type OrigemDoPagamento = {
  establishment_id?: string | null; // a gaveta da loja
  manager_establishment_id?: string | null; // a gerência da loja
  bank_account_id?: string | null; // a conta bancária
};
```

- A view do pagamento feito (`from` e cada item de `origens`) e a origem
  gravada (`OrigemGravada`) levam `manager_establishment_id: string | null`.
- A rota `payables/pay` aceita `manager_establishment_id: z.string().nullish()`
  em `from` e em `origens[].from`. **Nenhuma outra rota muda.**

**Regras** (Q586; os números são os do desenho):

1. Origem com exatamente um dos três campos. Dois ou nenhum: 422 no campo
   `from` (ou `origens`), "Diga de onde sai o dinheiro: a gaveta, a gerência OU
   uma conta." A chave de repetição distingue gaveta e gerência da mesma loja.
2. Permissão da gerência: loja que o ator não vê, 404 "Loja não encontrada.";
   ator que não é gestor **daquela** loja (`pode(papel, "gestor_da_loja",
   lojaId)`), 422 "Só o gestor da loja paga com o dinheiro que está com a
   gerência dela. O Financeiro paga pela conta bancária."
3. Gerência não resolve turno nem caixa; `cash_register_id` é ignorado nela.
4. Saldo: `saldoDaGerencia` lido **dentro** da transação; menor que o valor da
   origem, `INSUFFICIENT_CASH` 409 com a frase de Q586.3.
   `confirmar_saldo_negativo` não vale para a gerência.
5. Empresa: `exigirMesmaEmpresaDeLojas` entre a loja de cada conta e a loja da
   gerência.
6. Data futura: a regra atual (só conta bancária) já recusa; confirme com teste.
7. Aprovação: o pedido grava `establishment_id` = a loja da gerência,
   `cash_register_id` nulo, e **sempre** `pay_input` com as origens (inclusive
   quando a origem é única). `emporio-aprovacoes.ts` paga pelo `pay_input`
   quando ele existe; a frase do pedido e da tela diz "com a gerência da
   <loja>".
8. Gravação: `FinancialPayment.method: "dinheiro"`; `CashMovement` com
   `manager_establishment_id`, e `establishment_id`, `cash_register_id`,
   `cash_session_id` e `bank_account_id` nulos. Histórico e `notaDasOrigens`:
   "gerência da <loja>".
9. Estorno (`emporio-estornos.ts`): o movimento de volta copia
   `manager_establishment_id` (já copia) e **não** resolve turno quando o
   movimento original é da gerência.

**Três armadilhas que a revisão do desenho achou no código de hoje:**

- **A aprovação paga pela gaveta se ninguém mexer.** Com `from` único, o
  `pay_input` hoje fica nulo ou sem `origens`, e `emporio-aprovacoes.ts`
  (`lerPayInput` e a remontagem por volta das linhas 89 a 156) refaz
  `from: { establishment_id, bank_account_id }` a partir das colunas do pedido.
  Como o pedido guarda a loja da gerência em `establishment_id`, o dinheiro
  sairia da gaveta. Por isso a regra 7 manda gravar `pay_input` **sempre** que
  houver gerência, e a aprovação tem de ler o terceiro lugar.
- **A chave repetida agrupa as origens só por loja ou conta**
  (`liquidacaoGravada` e `repeticaoDaChave`). Sem o lugar gerência, reenviar
  um pagamento pela gerência pode dar `CONFLICT` falso, ou casar com um
  pagamento pela gaveta da mesma loja. A comparação e a nota das origens da
  liquidação precisam dos três lugares.
- **`conferirCertificado` não serve à NFS-e** (ele exige o CNPJ do emitente no
  certificado). Isso é da T2: o caminho próprio é `conferirCertificadoDaNfse`,
  sem afrouxar a regra da NF-e e do CT-e.

- [ ] **Passo 1: escreva a suíte `m272`, que falha.** Fixture: uma empresa,
  duas lojas, um gestor da loja A, um Financeiro, saldo inicial de R$ 500,00
  com a gerência da loja A (pela action de saldo inicial), contas a pagar na
  loja A. Casos:
  - paga R$ 200,00 pela gerência: `CashMovement` de saída com
    `manager_establishment_id` = loja A e os outros quatro lugares nulos;
    `FinancialPayment.method` `dinheiro`; `saldoDaGerencia` vai a 300;
    **`saldoDaGaveta` da loja A não muda** (o caso que discrimina);
    a view devolve `from.manager_establishment_id`;
  - com o caixa fechado e sem turno: paga;
  - conta de R$ 600,00: 409 `INSUFFICIENT_CASH`, a frase contém "com a
    gerência", nada gravado; com `confirmar_saldo_negativo: true`, igual;
  - o Financeiro: 422 com a frase da regra 2; gestor só da loja B pagando pela
    gerência da loja A: 422 ou 404 conforme a regra 2;
  - `from` com `establishment_id` e `manager_establishment_id` juntos: 422 no
    campo `from`;
  - `origens` com a gaveta e a gerência da mesma loja, somando o total: paga,
    com um movimento em cada lugar;
  - gerência de loja de outra empresa: a recusa de empresas diferentes que a
    gaveta já dá;
  - `paid_at` no futuro: 422 no campo `paid_at`;
  - com teto de aprovação, ator que pede e **origem única** (`from`, sem
    `origens`): cria o pedido com `establishment_id` = loja A e um `pay_input`
    que guarda `manager_establishment_id` = loja A; aprovar grava o movimento
    na gerência e **o saldo da gaveta não muda**; aprovar com saldo
    insuficiente falha como os pedidos de gaveta falham hoje;
  - o mesmo com `origens` (gaveta e gerência): aprovar grava um movimento em
    cada lugar;
  - **Foco 2:** um pedido criado direto no banco **sem** `pay_input`, com
    `establishment_id` e `cash_register_id`: aprovar paga pela gaveta;
  - **Foco 3:** dois pagamentos de R$ 300,00 pela mesma gerência de R$ 500,00,
    em `Promise.all`: um passa e o outro recusa; o saldo final é 200, nunca
    negativo;
  - estornar o pagamento: entrada com `manager_establishment_id`, sem turno; o
    saldo volta a 500;
  - `operation_key` repetida com a mesma origem (gerência): devolve a mesma
    liquidação, sem pagar de novo e sem `CONFLICT`; a mesma chave com a
    **gaveta** da mesma loja no lugar da gerência: o `CONFLICT` que uma origem
    diferente já dá hoje;
  - com o mês fechado na empresa: a recusa de período que a gaveta já dá.
- [ ] **Passo 2:** rode `npm run test:m272` e veja falhar.
- [ ] **Passo 3:** implemente.
- [ ] **Passo 4:** rode `test:m272` e as suítes vizinhas do pagar:
  `test:m92`, `test:m140`, `test:m141`, `test:m142`, `test:m143`, `test:m147`,
  `test:m150`, `test:m172`, `test:m175`, `test:m195`, `test:m217`,
  `test:m261`, `test:isolation`. Prove a trava: grave `establishment_id` no
  lugar de `manager_establishment_id` no movimento e veja o primeiro caso
  reprovar. Volte.
- [ ] **Passo 5:** commit `Empório: pagar conta com o dinheiro da gerência (Q585, Q586)`.

---

## T7: tela do pagar com a gerência

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/pagar-contas-form.tsx`, `src/app/(dashboard)/emporio/_components/contas-a-pagar.tsx`, `src/app/(dashboard)/emporio/_components/financeiro-aprovacoes.tsx`, `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`, `src/app/(dashboard)/emporio/financeiro/aprovacoes/page.tsx`
**Depende-de:** T6
**Desenho:** seção 6.4, Q586.9

**Decisão já tomada:** a lista `OrigemDoDinheiro[]` é compartilhada com outros
quatro formulários (conta avulsa, lançamento direto, comissão, crédito do
franqueado), que **não** aceitam gerência. Por isso a gerência **não entra
nessa lista**. `PagarContasForm` ganha uma prop própria:

```ts
/** As lojas de que a pessoa é gestora, com o saldo que está com a gerência. Só o pagar usa. */
gerencias?: { lojaId: string; nome: string; saldo: number }[];
```

- A página (`financeiro/pagar/page.tsx`) monta `gerencias` no servidor: as
  lojas em que o ator é gestor, com `saldoDaGerencia`. Para quem não é gestor
  de nenhuma, a lista vem vazia e a tela fica como hoje.
- No formulário, "De onde sai o dinheiro" e as outras saídas ganham a opção
  `gerencia:<lojaId>`, com o rótulo "Com a gerência: <loja> (R$ <saldo>)".
- Com a gerência escolhida: o campo de caixa não aparece; o corpo leva
  `from: { manager_establishment_id }` (ou o item de `origens`), sem
  `cash_register_id`; se o valor passa do saldo, a tela recusa antes de enviar
  no campo da origem, com a mesma frase do servidor.
- A recusa do servidor em `from` e em `origens` aparece no campo (conferência
  15 do `npm run check`).
- Aba Pagas, detalhe da conta e Aprovações: onde hoje sai "gaveta da <loja>"
  ou o nome da conta, o pagamento pela gerência diz "Com a gerência: <loja>".

- [ ] **Passo 1:** implemente a prop, a opção e os rótulos.
- [ ] **Passo 2:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.
- [ ] **Passo 3:** no `next dev`, com o cenário da T10, confira a olho: a
  opção aparece no pagar; **não aparece** em Nova conta, Lançamento direto,
  Pagar comissão e Pagar crédito (Foco 4).
- [ ] **Passo 4:** commit `Empório: a gerência como origem na tela do pagar (Q586)`.

---

## T8: Gestão de Máquinas no menu principal

**Agente:** `tela-pagina`
**Arquivos:** `src/lib/emporio/menu.ts`, `scripts/m130-emporio-menu-agrupado.test.ts`, `scripts/nav-build.test.ts`
**Depende-de:** nenhuma
**Desenho:** seção 7

- [ ] **Passo 1:** nas duas suítes, mude o esperado: para o Dono, a ordem das
  entradas é Início, Vender, grupo Vendas, grupo Estoque (sem Gestão de
  Máquinas), **item Gestão de Máquinas**, grupo Dinheiro, Estatísticas, grupo
  Ajustes. Um papel que não abre `/emporio/maquinas-usadas` não vê o item.
  Rode `npm run test:m130` e `npm run test:nav` e veja falhar.
- [ ] **Passo 2:** em `ESTRUTURA`, tire o item do grupo Estoque e ponha
  `{ tipo: "item", href: "/emporio/maquinas-usadas", rotulo: "Gestão de Máquinas" }`
  logo depois do grupo Estoque.
- [ ] **Passo 3:** rode `test:m130`, `test:nav`, `test:m133` e `npm run check`.
- [ ] **Passo 4:** commit `Empório: Gestão de Máquinas como entrada do menu principal`.

---

## T9: documentação, Manual e dívidas

**Agente:** `tela-pagina` (API e Manual) e a sessão principal (dívidas e handoff)
**Arquivos:** `src/app/(public)/docs/api/endpoints.ts`, as páginas do Manual do Empório que falam de Notas recebidas, A pagar e do menu, `docs/agents/dividas.md`, `docs/agents/current-handoff.md`
**Depende-de:** T1 a T8

- [ ] **Passo 1: `/docs/api`.** `POST /api/v1/emporio/received-invoices`:
  aceita NF-e, CT-e e NFS-e nacional; `document_kind` com `"nfse"`; os códigos
  novos (`NFSE_*`, `CHAVE_DE_NFSE`). `POST /api/v1/emporio/payables/pay`:
  `manager_establishment_id` em `from` e em `origens[].from`, com as regras e
  um exemplo. Rode `npm run test:docs-api`.
- [ ] **Passo 2: Manual.** Notas recebidas: como importar a nota de serviço e
  que o destino dela e do CT-e é fixo. A pagar: pagar com o dinheiro da
  gerência. Menu: onde fica Gestão de Máquinas. Rode `npm run textos-defasados`
  e corrija roteiro ou suíte que espere texto antigo (confirme no desenho que a
  mudança foi intencional antes de trocar o esperado).
- [ ] **Passo 3: `dividas.md`.** Uma entrada nova com as seis dívidas da seção
  11 do desenho, cada uma com o que falta para fechar.
- [ ] **Passo 4:** `npm run check` e commit `Empório: /docs/api, Manual e dívidas dos ajustes de 24/12`.
- [ ] **Passo 5: handoff.** Atualize "Estado atual" com o que está na branch, o
  que foi provado e o que não foi. Commit próprio.

---

## T10: prova viva

**Agente:** `prova-viva`
**Arquivos:** `scripts/_cenario-emporio-nfse.ts` (novo), `scripts/_cenario-emporio-pagar-gerencia.ts` (novo), `scripts/navegador/emporio-notas-nfse.py` (novo), `scripts/navegador/emporio-pagar-gerencia.py` (novo), e os roteiros que mudarem de texto
**Depende-de:** T1 a T9

Regras da casa: `next dev` com `--disable-source-maps` e
`NODE_OPTIONS=--max-old-space-size=4096`, religado destacado; **um roteiro por
vez**, nunca dois juntos; Chrome de testes, nunca o do usuário; feche as abas.
Os cenários são travados por `exigirBancoLocal()`. Para o servidor de
desenvolvimento aceitar a assinatura de teste, siga o que o cenário das notas
já faz (`instalarPkiDoServidor`), e desinstale ao fim.

- [ ] **Passo 1: `emporio-notas-nfse`.** Cenário: empresa com o CNPJ do
  tomador fabricado, centro de custo de despesa, conta bancária. Roteiro:
  importar o XML fabricado; a lista mostra a marca `NFS-e`; abrir Lançar; o
  item mostra "Prestação de serviço" e não há lista de destinos, classe,
  produto nem "Aplicar a todos os itens"; lançar a prazo; a página mostra o
  lançamento e a conta aparece em A pagar no fornecedor; Corrigir lançamento
  volta a pendente. Veja o roteiro reprovar com a T5 desfeita num ponto (a
  lista de destinos de volta) antes de valer.
- [ ] **Passo 2: CT-e.** No roteiro que já importa CT-e (ou em
  `emporio-notas-destinos`), confira "Prestação de serviço de transporte" como
  texto fixo, e que uma NF-e continua com os cinco destinos.
- [ ] **Passo 3: `emporio-pagar-gerencia`.** Cenário: loja com R$ 500,00 com a
  gerência, caixa fechado, duas contas a pagar (R$ 200,00 e R$ 600,00), sessão
  do gestor. Roteiro: em A pagar, pagar a de R$ 200,00 escolhendo "Com a
  gerência"; o campo de caixa não aparece; a conta vai para Pagas com "Com a
  gerência: <loja>"; em Caixa, o saldo com a gerência é R$ 300,00; pagar a de
  R$ 600,00 recusa pela falta de saldo, com a frase no campo; estornar a
  primeira devolve o saldo a R$ 500,00. **Foco 4:** abrir Nova conta e
  Lançamento direto e conferir que a opção da gerência não existe.
- [ ] **Passo 4: menu.** Nos roteiros `emporio-cliente-menu` e `emporio-f0`,
  ajuste o esperado e confira Gestão de Máquinas como entrada própria, fora de
  Estoque.
- [ ] **Passo 5: o XML real**, fora do repositório. Com o `next dev` de pé,
  importe à mão (ou por um script no scratchpad, nunca commitado) o arquivo de
  `docs/ajustes-24122026/Material/`. O esperado é a recusa da **empresa**
  ("Quem tomou este serviço é ..."). Qualquer outra recusa é defeito: pare e
  relate.
- [ ] **Passo 6:** rode, um por vez, todos os roteiros `emporio-notas-*`,
  `emporio-contas-por-loja`, `emporio-abas-pagas`, `emporio-caixa-abas`,
  `emporio-maquinas-usadas`, `emporio-cliente-menu` e `emporio-f0`. Quem ficar
  vermelho por motivo anterior entra no relato com a causa.
- [ ] **Passo 7:** `npm run test:all` (a suíte inteira; ver no handoff como
  rodar em 10 minutos com quatro cópias do banco). Commit dos cenários e
  roteiros: `Empório: provas de navegador dos ajustes de 24/12`.

---

## Como fechar

1. Relate ao usuário, em português simples: o que passou, o que faltou, e o que
   só se prova em produção (a NFS-e real importada pela Agromax e um pagamento
   real pela gerência).
2. **Não faça merge nem push na `main`.** A revisão independente vem antes: o
   juiz recebe o desenho e o range `3eff5372..HEAD`, sem o relato de quem
   implementou.
3. Entrega sem migração: quando o usuário autorizar, é fast-forward da `main` e
   push, em comandos separados, com `AUTORIZADO_PELO_USUARIO=1`.
