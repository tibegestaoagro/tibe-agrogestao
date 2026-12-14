# Empório, Onda B1: notas recebidas (ler o XML com as travas, lista, descarte) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quem cuida do dinheiro envia o XML de uma NF-e, o Tibé confere que ela é verdadeira, inteira e desta conta, e a guarda como nota Pendente numa lista "Notas recebidas", onde ela pode ser vista, descartada com motivo e voltar para pendente. Nada de estoque nem de dinheiro acontece nesta onda.

**Architecture:** Um leitor puro em `src/lib/emporio/nfe/` (sem banco) recebe o texto do arquivo e devolve a nota lida ou a recusa da primeira trava que falhou: forma do arquivo, XML seguro, estrutura, protocolo, chave, assinatura XMLDSig e certificado ICP-Brasil, com o pacote público de certificados do ITI versionado no repositório. A action importa (empresa pelo CNPJ do destinatário, fornecedor pelo CNPJ do emitente, nota com itens e duplicatas numa transação). Três tabelas novas, todas escopadas por tenant. A tela mora em `/emporio/compras/notas`.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, `xml-crypto` 6 (com `@xmldom/xmldom`), `crypto.X509Certificate` do Node, OpenSSL só nos testes, suítes `tsx`, roteiro Python.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md` (§5.1 a §5.3, §6 inteira, §7; decisões Q482, Q484, Q485, Q487, Q488, Q489). O lançamento (§5.4), o vínculo de item e o bipar (§5.5) ficam para B2 e B3.

## Global Constraints

- Nunca usar travessão (U+2014) em código, texto, comentário ou commit.
- Nunca escrever conteúdo com escape por heredoc no shell: usar Edit/Write.
- Regra de negócio só em `src/lib/actions/*` e `src/lib/emporio/*`; rota fina (modelo: `src/app/api/v1/emporio/bank-accounts/[id]/statement-imports/route.ts`).
- Toda recusa de campo leva o 4º parâmetro `field` de `fail()`; o `<Field>` de todo nome do `ORDEM` renderiza `error=` (conferência 15).
- Dinheiro na tela e nas mensagens no formato brasileiro (`reaisBr`).
- Todo model novo com `tenant_id` entra em `TENANT_SCOPED_MODELS` (`npm run test:isolation`).
- Toda action de escrita do Empório chama `registrarNoHistorico` e declara `semEfeitoNoPeriodo("<motivo>")` (conferências 19 e 22): nesta onda nenhuma escrita cria dinheiro.
- Repositório público (§6.7): nenhuma nota real, CNPJ real ou dado da Agromax em teste, roteiro, fixture ou commit. Os testes montam XML inventado e assinam com certificados de teste gerados por OpenSSL em pasta temporária, na hora; nenhuma chave privada vai para o git.
- Nenhuma busca pela rede na hora da importação. O pacote ICP-Brasil é lido de arquivo.
- A rota nova entra em `src/app/(public)/docs/api/endpoints.ts` (`npm run test:docs-api`).
- Suítes rodam com as URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379" npm run test:mNNN`.
- Suíte nova entra no `package.json`. Números desta onda: m225, m226, m227.
- Migração local: `migrate diff` com a URL do Docker inline, SQL salvo à mão, `db:deploy` com a URL do Docker inline; remover do SQL qualquer `DROP INDEX` de `WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`.
- Subagente NÃO commita: deixa a mudança no working tree e lista os arquivos tocados.
- `npm run check`, `npx tsc --noEmit` e `npm run lint` limpos ao fim de cada tarefa.
- Textos fixos (recusas, todas 422 no campo `file`, salvo onde diz):
  - `NFE_NAO_XML`: "Envie um arquivo .xml." (campo `file_name`)
  - `FILE_TOO_LARGE`: "O arquivo passa de 1 MB. Uma NF-e tem bem menos que isso."
  - `NFE_DTD`: "Este arquivo tem uma declaração que o Tibé não aceita (DOCTYPE ou ENTITY). Envie o XML da nota como veio do fornecedor."
  - `NFE_ILEGIVEL`: "Não foi possível ler este arquivo como XML."
  - `NFE_SEM_PROTOCOLO`: "Este arquivo não é o XML de uma NF-e autorizada: falta o protocolo da Receita."
  - `NFE_MODELO`: "Este arquivo não é uma NF-e modelo 55."
  - `NFE_HOMOLOGACAO`: "Esta nota é de homologação (teste da Receita) e não vale."
  - `NFE_NAO_AUTORIZADA`: "Esta nota não tem a autorização da Receita."
  - `NFE_PROTOCOLO_OUTRA`: "O protocolo da Receita neste arquivo não é desta nota."
  - `NFE_CHAVE`: "A chave de acesso da nota não confere com os dados dela."
  - `NFE_ASSINATURA`: "A assinatura da nota não confere: o arquivo foi alterado depois de emitido."
  - `NFE_CERTIFICADO`: "Não foi possível confirmar o certificado de quem emitiu esta nota. Avise o suporte."
  - `NFE_CERTIFICADO_VENCIDO`: "O certificado que assinou esta nota não valia na data da emissão."
  - `NFE_CERTIFICADO_OUTRO`: "Esta nota foi assinada com o certificado de outra empresa, não do emitente."
  - `NFE_EMITENTE_CPF`: "Esta nota foi emitida por CPF. Por enquanto o Tibé só importa nota emitida por CNPJ."
  - `NFE_VALOR`: "A nota tem um valor que o Tibé não consegue ler (<tag>, item <n>)." (sem item: "(<tag>)")
  - `NFE_OUTRO_CNPJ`: "Esta nota é para o CNPJ <CNPJ formatado>, que não é de nenhuma empresa desta conta."
  - `NFE_EMPRESA_ARQUIVADA`: "Esta nota é para a empresa <nome>, que está arquivada."
  - `NFE_REPETIDA` (409, com `details: { id }`): "Esta nota já foi recebida em DD/MM, situação <Pendente|Lançada|Descartada>."
  - `RATE_LIMITED` (429): "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo."
  - descarte sem motivo: "Diga por que a nota não gera nada aqui." (campo `reason`)
  - aviso fixo da lista e do detalhe: "O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois. Na dúvida, consulte a chave no portal da NF-e."
  - aviso da nota pendente nesta onda: "Lançar a nota como compra ou despesa chega na próxima etapa. Por enquanto, lance pela tela de Compras ou de A pagar."
  - permissão: "Só o financeiro, o gerente geral e o dono podem cuidar das notas recebidas."

## Decisões do plano (chamadas; a spec deixa ao construtor)

- **Onde a lista mora:** página nova `/emporio/compras/notas`, no menu "Estoque" logo depois de "Compras", com o rótulo "Notas recebidas", e um link "Notas recebidas" no cabeçalho de Compras para quem tem a permissão.
- **`vUnCom` com até 10 casas** (o leiaute da NF-e permite): a §6.3 fala em 2 casas para dinheiro, e o valor unitário não é dinheiro que se move; os valores totais do item e da nota seguem com 2.
- **Emitente por CPF é recusado nesta onda** (`NFE_EMITENTE_CPF`): a trava 5 da §6.4 compara a raiz do CNPJ. Pergunta para a Agromax: se compram de produtor rural com NF-e própria, isso vira trabalho novo.
- **CNPJ alfanumérico (IN RFB 2.229/2024):** as posições do CNPJ na chave e nos campos aceitam `[0-9A-Z]`; o dígito da chave usa o valor `código do caractere - 48`, que é o próprio número para os dígitos. Reusar `normalizarCnpj` e `cnpjValido` de `src/lib/contatos/cadastro.ts`.
- **Nota em homologação (`tpAmb` 2) é recusada.**
- **Leitura só do que foi assinado:** depois de a assinatura conferir, os dados da nota são lidos do trecho que o `xml-crypto` devolve como assinado (`getSignedReferences()`), nunca do documento de fora. Isso fecha a troca de conteúdo por fora da assinatura (signature wrapping).
- **Porta do pacote ICP-Brasil:** `src/lib/emporio/nfe/icp-brasil.pem` (versionado) mais, só quando `process.env.NODE_ENV !== "production"`, o arquivo `.tibe-icp-teste.pem` na raiz do repositório (no `.gitignore`). Os testes e o cenário do roteiro escrevem a raiz e a intermediária de teste nesse arquivo.
- **Só a recusa da cadeia vai para o histórico** (§6.4 manda), com o emissor do certificado. As outras recusas não gravam nada.
- **Fornecedor arquivado com o mesmo CNPJ:** a nota se liga a ele, sem desarquivar.
- **Limite de envio:** toda tentativa conta (`registrarFalha("emporio-nfe", ator.id, 30, 600)`), antes de ler o arquivo; acima de 30 em 10 minutos, `RATE_LIMITED`.

## Review Focus

1. XML com a assinatura válida e um segundo `infNFe` falso colocado fora dela (signature wrapping): é recusado ou importado com os dados do assinado, nunca com os do falso (Task 3, teste 7).
2. XML com `<!DOCTYPE` em maiúsculas, minúsculas ou depois de comentário: recusado antes de chegar ao leitor (Task 2, teste 2).
3. Mesma nota enviada duas vezes ao mesmo tempo: uma entra, a outra recebe `NFE_REPETIDA`, nunca um 500 (Task 4, teste 9).
4. Nota assinada por certificado ICP-Brasil válido, mas de outra empresa (raiz do CNPJ diferente da do emitente): recusada com `NFE_CERTIFICADO_OUTRO` (Task 3, teste 5).
5. Gestor da loja e Vendedor abrindo a página e chamando a rota: 403 na rota e a página sem a lista, e a nota de outro tenant dá 404 (Task 4, testes 2 e 3).

---

### Task 1: as tabelas da nota recebida

**Agente:** `servidor-dados`. **Depende-de:** nada.

**Files:**
- Modify: `prisma/schema.prisma` (modelos novos perto de `EmporioPurchase`; relações inversas em `Tenant`, `EmporioCompany`, `EmporioSupplier`, `User`)
- Create: `prisma/migrations/20261214180000_notas_recebidas/migration.sql`
- Modify: `src/lib/prisma.ts` (`TENANT_SCOPED_MODELS`)
- Modify: o `wipeDemoData` do `seed:demo`, se ele apagar `EmporioSupplier` ou `EmporioCompany` (apagar as tabelas novas antes)

**Interfaces:**
- Produces:
  - `enum EmporioReceivedInvoiceStatus { pendente lancada descartada }`
  - `model EmporioReceivedInvoice`: `id`, `tenant_id`, `company_id` (→ `EmporioCompany`, Restrict), `supplier_id` (→ `EmporioSupplier`, Restrict), `access_key String` (44), `number Int`, `series Int`, `issued_at DateTime`, `authorized_at DateTime?`, `protocol String`, `emitter_document String`, `emitter_name String`, `recipient_document String`, `total_products`, `total_freight`, `total_insurance`, `total_discount`, `total_other`, `total_ipi`, `total_icms_st`, `total_invoice` (todos `Decimal @db.Decimal(14, 2)`), `status EmporioReceivedInvoiceStatus @default(pendente)`, `discard_reason String?`, `discarded_at DateTime?`, `discarded_by_id String?` (→ `User`, SetNull), `imported_by_id String` (→ `User`, Restrict), `file_name String`, `sha256 String`, `xml String` (texto, Q489), `created_at`, `updated_at`. `@@unique([tenant_id, access_key])`, `@@index([tenant_id, status, issued_at])`, `@@index([tenant_id, supplier_id])`.
  - `model EmporioReceivedInvoiceItem`: `id`, `tenant_id`, `invoice_id` (Cascade), `item_number Int`, `supplier_code String`, `description String`, `ean String?`, `ncm String?`, `cfop String`, `unit String`, `quantity Decimal @db.Decimal(15, 4)`, `unit_price Decimal @db.Decimal(21, 10)`, `amount`, `freight`, `insurance`, `discount`, `other`, `ipi`, `icms_st` (`Decimal @db.Decimal(14, 2)`, os seis últimos com `@default(0)`). `@@unique([invoice_id, item_number])`, `@@index([tenant_id])`.
  - `model EmporioReceivedInvoiceInstallment`: `id`, `tenant_id`, `invoice_id` (Cascade), `number String`, `due_date DateTime @db.Date`, `amount Decimal @db.Decimal(14, 2)`. `@@index([tenant_id])`, `@@index([invoice_id])`.

- [ ] **Step 1:** escrever os três modelos e o enum como acima, com as relações inversas.
- [ ] **Step 2:** gerar o SQL com `migrate diff` (URL do Docker inline), salvar em `prisma/migrations/20261214180000_notas_recebidas/migration.sql`, tirar os dois `DROP INDEX` conhecidos se aparecerem, e aplicar com `db:deploy` (URL do Docker inline).
- [ ] **Step 3:** pôr os três modelos em `TENANT_SCOPED_MODELS` e conferir o `wipeDemoData`.
- [ ] **Step 4:** rodar `npm run test:isolation` (verde) e o `migrate diff` de novo (sem nada além dos dois `DROP INDEX` conhecidos).
- [ ] **Step 5:** relatar os arquivos tocados (sem commit).

### Task 2: o leitor da nota (forma, XML seguro, estrutura, protocolo, chave, valores)

**Agente:** `servidor-acao`. **Depende-de:** nada (paralela à Task 1).

**Files:**
- Create: `src/lib/emporio/nfe/chave.ts`
- Create: `src/lib/emporio/nfe/ler-nfe.ts`
- Modify: `package.json` (dependências `xml-crypto@^6.4.0` (as versões anteriores a 6.0.1 têm falhas de troca de conteúdo fora da assinatura) e `@xmldom/xmldom`, versão que o `xml-crypto` pede; `test:m225`)
- Create: `scripts/_nfe-de-teste.ts` (ajudante de teste: monta o XML inventado; a assinatura entra na Task 3)
- Test: `scripts/m225-emporio-nfe-leitura.test.ts`

**Interfaces:**
- Produces, em `chave.ts` (puro):
  - `digitoDaChave(chave43: string): number` (módulo 11, pesos 2 a 9 da direita para a esquerda, valor do caractere = código - 48; resto 0 ou 1 dá 0).
  - `chaveValida(chave: string): boolean` (44 caracteres, posições 7 a 20 em `[0-9A-Z]`, as outras em `[0-9]`, e o dígito certo).
  - `partesDaChave(chave: string): { cUF: string; aamm: string; cnpj: string; modelo: string; serie: string; numero: string; tpEmis: string; cNF: string; cDV: string }`.
  - `formatarChave(chave: string): string` (grupos de 4 separados por espaço).
- Produces, em `ler-nfe.ts`:
  - `type NfeLida = { chave: string; numero: number; serie: number; emitida_em: Date; autorizada_em: Date | null; protocolo: string; digest: string; emitente: { cnpj: string; nome: string; ie: string | null; endereco: { logradouro: string | null; numero: string | null; complemento: string | null; bairro: string | null; cidade: string | null; uf: string | null; cep: string | null } }; destinatario_cnpj: string; totais: { produtos: number; frete: number; seguro: number; desconto: number; outras: number; ipi: number; icms_st: number; nota: number }; itens: ItemLido[]; duplicatas: { numero: string; vencimento: string; valor: number }[] }`, dinheiro em **centavos** (inteiro), `vencimento` em `AAAA-MM-DD`.
  - `type ItemLido = { numero: number; codigo: string; descricao: string; ean: string | null; ncm: string | null; cfop: string; unidade: string; quantidade: string; valor_unitario: string; valor: number; frete: number; seguro: number; desconto: number; outras: number; ipi: number; icms_st: number }` (`quantidade` e `valor_unitario` em texto decimal, como vieram).
  - `conferirForma(input: { file_name: string; content: string }): ActionResult<string>` (devolve o conteúdo sem BOM): nome termina em `.xml` (sem diferença de maiúscula), até 200 caracteres, conteúdo até 1.048.576 bytes, e recusa `NFE_DTD` se o texto tiver `<!DOCTYPE` ou `<!ENTITY` em qualquer caixa.
  - `lerEstrutura(xml: string): ActionResult<{ doc: Document; infNFe: Element; signature: Element; protNFe: Element }>`: `DOMParser` do `@xmldom/xmldom` com erro de parse virando `NFE_ILEGIVEL`; raiz `nfeProc` com exatamente um `NFe`, um `infNFe`, um `Signature` (filho de `NFe`) e um `protNFe`, senão `NFE_SEM_PROTOCOLO`.
  - `extrairNfe(infNFe: Element, protNFe: Element, digestDaAssinatura: string): ActionResult<NfeLida>`: lê os campos, confere `mod` 55 (`NFE_MODELO`), `tpAmb` 1 (`NFE_HOMOLOGACAO`), `emit/CNPJ` presente (`emit/CPF` dá `NFE_EMITENTE_CPF`), `infProt/cStat` 100 ou 150 (`NFE_NAO_AUTORIZADA`), `infProt/chNFe` igual à chave e `infProt/digVal` igual a `digestDaAssinatura` (`NFE_PROTOCOLO_OUTRA`), a chave de `infNFe/@Id` (prefixo `NFe`) válida e batendo com `cUF`, ano e mês de `dhEmi` (como escrito, antes do fuso), `emit/CNPJ`, `mod`, `serie`, `nNF`, `tpEmis`, `cNF`, `cDV` (`NFE_CHAVE`), e cada valor: dinheiro `^\d{1,13}(\.\d{1,2})?$`, quantidade `^\d{1,11}(\.\d{1,4})?$`, `vUnCom` `^\d{1,11}(\.\d{1,10})?$`, datas válidas (`NFE_VALOR` com a tag e o item). Textos cortados no tamanho do leiaute (`xNome` 60, `xProd` 120, `cProd` 60, `nDup` 60, `uCom` 6). `cEAN` "SEM GTIN" ou vazio vira nulo.
- Consumes: `fail`, `ok`, `ActionResult` de `src/lib/actions/types.ts`; `normalizarCnpj`, `cnpjValido` de `src/lib/contatos/cadastro.ts`.
- Produces, em `scripts/_nfe-de-teste.ts`: `cnpjDeTeste(base8: string): string` (completa com filial `0001` e dígitos válidos) e `montarNfeXml(op: OpcoesNfe): { xml: string; chave: string }`, onde `OpcoesNfe` tem emitente, destinatário, itens, duplicatas, `tpAmb`, `cStat`, `mod`, e um `assinar?: (xml: string) => string` (a Task 3 fornece). Sem `assinar`, o XML sai com um `Signature` de forma válida e `DigestValue` fixo, para as travas desta tarefa.

- [ ] **Step 1: escrever a suíte `m225` com estes casos, que falham sem o código:**
  1. chave: uma chave montada por `montarNfeXml` é válida; trocar um número a torna inválida; chave com CNPJ alfanumérico de teste e dígito calculado pela regra acima é válida.
  2. `conferirForma`: `nota.XML` passa; `nota.txt` dá `NFE_NAO_XML`; 1.048.577 bytes dá `FILE_TOO_LARGE`; `<!doctype`, `<!DOCTYPE` depois de um comentário e `<!ENTITY` dão `NFE_DTD`; BOM no início é tirado.
  3. `lerEstrutura`: texto que não é XML dá `NFE_ILEGIVEL`; `NFe` sem `nfeProc` dá `NFE_SEM_PROTOCOLO`; dois `infNFe` dão `NFE_SEM_PROTOCOLO`.
  4. `extrairNfe` de uma nota inventada com 3 itens (um com `cEAN` "SEM GTIN", um com `vFrete` e `vDesc`, um com IPI) e 2 duplicatas: os totais em centavos, os itens e as duplicatas batem com o que foi montado.
  5. `mod` 65 dá `NFE_MODELO`; `tpAmb` 2 dá `NFE_HOMOLOGACAO`; `cStat` 110 dá `NFE_NAO_AUTORIZADA`; `cStat` 150 passa; `digVal` diferente dá `NFE_PROTOCOLO_OUTRA`; `chNFe` diferente dá `NFE_PROTOCOLO_OUTRA`.
  6. `nNF` mudado sem mudar a chave dá `NFE_CHAVE`; `dhEmi` em outro mês dá `NFE_CHAVE`.
  7. `vProd` "12,50", `qCom` com 5 casas e `dVenc` "2026-02-30" dão `NFE_VALOR` com a tag e o item na frase.
  8. emitente com `CPF` dá `NFE_EMITENTE_CPF`.
  9. `xProd` com 200 caracteres sai com 120.
- [ ] **Step 2:** rodar `npm run test:m225` e ver falhar.
- [ ] **Step 3:** implementar `chave.ts`, `ler-nfe.ts` e o ajudante de teste.
- [ ] **Step 4:** `npm run test:m225` verde; `check`, `tsc`, `lint` limpos.
- [ ] **Step 5:** relatar os arquivos tocados (sem commit).

### Task 3: assinatura e certificado ICP-Brasil

**Agente:** `servidor-acao`. **Depende-de:** Task 2.

**Files:**
- Create: `src/lib/emporio/nfe/assinatura.ts`
- Create: `src/lib/emporio/nfe/certificado.ts`
- Create: `src/lib/emporio/nfe/icp-brasil.pem` (gerado pelo script abaixo, versionado: é público)
- Create: `scripts/atualizar-icp-brasil.ts` e o comando `npm run icp:atualizar`
- Create: `scripts/_conferir-nfe-real.ts` (prova com nota real, fora do git: imprime só qual trava passou e qual recusou, nunca CNPJ, nome nem valor)
- Modify: `src/lib/emporio/nfe/ler-nfe.ts` (`lerNfe`, a função de ponta)
- Modify: `scripts/_nfe-de-teste.ts` (PKI de teste e `assinar`)
- Modify: `.gitignore` (`/.tibe-icp-teste.pem`)
- Test: `scripts/m226-emporio-nfe-assinatura.test.ts`

**Interfaces:**
- Produces, em `certificado.ts`:
  - `carregarPacoteIcp(): X509Certificate[]`: lê `icp-brasil.pem` (ao lado do arquivo, por caminho a partir de `process.cwd()`) e, só se `process.env.NODE_ENV !== "production"`, também `.tibe-icp-teste.pem` na raiz, se existir. Sem cache entre chamadas quando o arquivo de teste existe (o roteiro o troca com o servidor de pé).
  - `cnpjDoCertificado(cert: X509Certificate): string | null`: o CNPJ do `otherName` OID `2.16.76.1.3.3` do SubjectAltName (lendo o DER de `cert.raw`), senão o fim do CN no formato `NOME:<14 caracteres>`.
  - `conferirCertificado(certPem: string, emitidaEm: Date, cnpjEmitente: string, pacote: X509Certificate[]): ActionResult<{ emissor: string }>`: monta a cadeia folha → intermediárias → raiz autoassinada, todas do pacote, com `checkIssued` e `verify(publicKey)`, até 6 níveis; cadeia que não fecha dá `NFE_CERTIFICADO` (com o `issuer` da folha em `details.emissor`, para o histórico); folha ou intermediária fora da validade em `emitidaEm` dá `NFE_CERTIFICADO_VENCIDO`; raiz de 8 caracteres do CNPJ do certificado diferente da do emitente dá `NFE_CERTIFICADO_OUTRO`.
- Produces, em `assinatura.ts`:
  - `conferirAssinatura(xml: string, signature: Element, idDoInfNFe: string): ActionResult<{ digest: string; certPem: string; assinado: string }>`: exatamente um `Reference`, com `URI` igual a `#` + `idDoInfNFe`; transformações só `enveloped-signature` e `xml-c14n-20010315`; algoritmos aceitos: assinatura `rsa-sha1` ou `rsa-sha256`, digest `sha1` ou `sha256`; certificado do `KeyInfo/X509Data/X509Certificate` (exatamente um) passado ao `SignedXml` como `publicCert` (nunca `getCertFromKeyInfo`); `checkSignature` falso ou exceção dá `NFE_ASSINATURA`; `assinado` é o único item de `getSignedReferences()`.
- Produces, em `ler-nfe.ts`:
  - `lerNfe(input: { file_name: string; content: string }): ActionResult<NfeLida & { certificado_emissor: string }>`: na ordem `conferirForma`, `lerEstrutura`, `conferirAssinatura`, reler o `infNFe` a partir de `assinado` (é dele que saem os dados), `extrairNfe` com o `digest` da assinatura, `conferirCertificado` com `carregarPacoteIcp()`. A primeira recusa volta.
- Produces, em `scripts/_nfe-de-teste.ts`: `criarPkiDeTeste(): Pki` (OpenSSL por `execFileSync` numa pasta de `os.tmpdir()`: raiz e intermediária de teste; folhas e-CNPJ com o `otherName` `2.16.76.1.3.3`; uma folha vencida; uma de outra raiz de CNPJ; uma emitida por uma autoridade fora do pacote), `instalarPkiDeTeste(pki)` (escreve raiz e intermediária em `.tibe-icp-teste.pem`) e `assinarCom(pki, folha)` para o `montarNfeXml`.
- O script `atualizar-icp-brasil.ts` baixa `https://acraiz.icpbrasil.gov.br/credenciadas/CertificadosAC-ICP-Brasil/ACcompactado.zip`, extrai com `tar -xf` (bsdtar, presente no Windows; no Linux, `unzip`), converte cada certificado para PEM, ordena pelo sujeito, escreve `icp-brasil.pem` e imprime quantos entraram, saíram e ficaram.

- [ ] **Step 1: escrever a suíte `m226`, que falha sem o código:**
  1. nota assinada pela folha de teste da empresa emitente, com a PKI instalada: `lerNfe` aceita, e `certificado_emissor` é o da intermediária de teste.
  2. um número de `vProd` trocado depois de assinar dá `NFE_ASSINATURA`.
  3. a mesma nota assinada por uma folha de autoridade fora do pacote dá `NFE_CERTIFICADO` com `details.emissor`.
  4. folha vencida na data da emissão dá `NFE_CERTIFICADO_VENCIDO`.
  5. folha válida de outra empresa (raiz do CNPJ diferente) dá `NFE_CERTIFICADO_OUTRO`.
  6. `Reference` apontando para outro `Id` dá `NFE_ASSINATURA`; `KeyInfo` com dois certificados dá `NFE_ASSINATURA`.
  7. signature wrapping: o `infNFe` assinado é movido para dentro de um elemento extra e um `infNFe` falso com outro `vNF` e o mesmo `Id` fica no lugar: recusado, ou aceito com o `vNF` do assinado; nunca com o do falso.
  8. sem o arquivo `.tibe-icp-teste.pem`, a nota do caso 1 dá `NFE_CERTIFICADO`; com `NODE_ENV=production` no processo, também.
  9. `carregarPacoteIcp()` com o arquivo real tem mais de 50 certificados, e cada um carrega em `X509Certificate`.
- [ ] **Step 2:** rodar `npm run test:m226` e ver falhar.
- [ ] **Step 3:** instalar as dependências, implementar, rodar `npm run icp:atualizar` para gerar `icp-brasil.pem`.
- [ ] **Step 4:** `npm run test:m226` e `npm run test:m225` verdes; `check`, `tsc`, `lint` limpos.
- [ ] **Step 5:** relatar os arquivos tocados (sem commit).

### Task 4: importar, listar, ler, descartar e voltar (actions e rotas)

**Agente:** `servidor-acao`. **Depende-de:** Tasks 1 e 3.

**Files:**
- Modify: `src/lib/emporio/papel.ts` (ação `"notas"`: passa para o mesmo conjunto de `"dinheiro"`; frase em `FRASES` e em `recusaDe` com `oQue`)
- Create: `src/lib/actions/emporio-notas.ts`
- Create: `src/app/api/v1/emporio/received-invoices/route.ts` (GET lista, POST importa)
- Create: `src/app/api/v1/emporio/received-invoices/[id]/route.ts` (GET detalhe)
- Create: `src/app/api/v1/emporio/received-invoices/[id]/discard/route.ts` (POST `{ reason }`)
- Create: `src/app/api/v1/emporio/received-invoices/[id]/reopen/route.ts` (POST)
- Modify: `src/app/(public)/docs/api/endpoints.ts`
- Modify: `src/lib/emporio/historico.ts` (caminho do alvo `nota`: `/emporio/compras/notas/<id>`)
- Test: `scripts/m227-emporio-notas-importar.test.ts`

**Interfaces:**
- Consumes: `lerNfe` (Task 3); os modelos da Task 1; `registrarFalha` de `src/lib/rate-limit.ts`; `registrarNoHistorico`; `semEfeitoNoPeriodo`; `runSerializableTenantTransaction` (como em `importarOfxAction`).
- Produces, em `emporio-notas.ts`:
  - `type NotaResumoView = { id: string; number: number; series: number; issued_at: string; supplier: { id: string; name: string }; emitter_document: string; company: { id: string; name: string }; total_invoice: number; status: "pendente" | "lancada" | "descartada"; discard_reason: string | null; created_at: string }`
  - `type NotaView = NotaResumoView & { access_key: string; protocol: string; authorized_at: string | null; totals: { products: number; freight: number; insurance: number; discount: number; other: number; ipi: number; icms_st: number; invoice: number }; items: { item_number: number; supplier_code: string; description: string; ean: string | null; ncm: string | null; cfop: string; unit: string; quantity: number; unit_price: number; amount: number; freight: number; insurance: number; discount: number; other: number; ipi: number; icms_st: number }[]; installments: { number: string; due_date: string; amount: number }[]; imported_by: { id: string; name: string }; discarded_by: { id: string; name: string } | null; discarded_at: string | null; file_name: string }` (dinheiro em reais, `number`, como as outras views do Empório).
  - `importarNotaAction(db, ator, input: { file_name?: string; content?: string }): Promise<ActionResult<NotaView>>`
  - `listarNotasAction(db, ator, filtros: { status?: string; company_id?: string; supplier_id?: string; issued_from?: string; issued_to?: string; page?: number; per_page?: number }): Promise<ActionResult<{ linhas: NotaResumoView[]; total: number }>>` (mais recente pela emissão primeiro; paginação como `listarComprasAction`)
  - `lerNotaAction(db, ator, id: string): Promise<ActionResult<NotaView>>`
  - `descartarNotaAction(db, ator, id: string, input: { reason?: string }): Promise<ActionResult<NotaView>>` (só de `pendente`; motivo de 3 a 500 caracteres)
  - `voltarNotaParaPendenteAction(db, ator, id: string): Promise<ActionResult<NotaView>>` (só de `descartada` nesta onda; de `lancada` fica para a B2)
- Ordem do `importarNotaAction`: `exigir(db, ator, "notas", "importar uma nota")`; contar a tentativa (`RATE_LIMITED` acima de 30 em 600 s); `lerNfe`; recusa `NFE_CERTIFICADO` grava no histórico `nota.recusada_certificado` com o emissor e o SHA-256; empresa ativa da conta pelo `recipient_document` (`NFE_OUTRO_CNPJ` ou `NFE_EMPRESA_ARQUIVADA`); numa transação serializável: nota repetida pela chave (`NFE_REPETIDA` com a data `created_at` em DD/MM e `details.id`), fornecedor pelo `document` (cria `externo`, `pj`, com nome, CNPJ, IE e endereço da nota, e histórico `fornecedor.cadastrar` "Cadastrou o fornecedor <nome> pela nota <número>"), nota com itens e duplicatas, histórico `nota.importar` "Importou a NF <número> de <fornecedor> (chave <chave>, arquivo <sha256 curto 12>)"; erro de chave única do Prisma vira `NFE_REPETIDA`.
- Histórico do descarte: `nota.descartar` "Descartou a NF <número> de <fornecedor> (chave <chave>, arquivo <sha256 curto 12>): <motivo>"; da volta: `nota.voltar_pendente` "Voltou a NF <número> de <fornecedor> para pendente (chave <chave>, arquivo <sha256 curto 12>)". Quem e quando já vêm do próprio histórico (§6.1).
- Rota POST de importação: recusa `Content-Length` acima de 2.000.000 com `FILE_TOO_LARGE` antes de `readJson`; Zod `{ file_name: z.string({ error: "Informe o nome do arquivo." }), content: z.string({ error: "Envie o conteúdo do arquivo XML." }) }`.

- [ ] **Step 1: escrever a suíte `m227` (chama as rotas com `Request` montado, dois tenants), que falha sem o código:**
  1. Dono importa uma nota de teste para a empresa da conta: 201, situação `pendente`, 3 itens, 2 duplicatas, fornecedor novo criado com o CNPJ do emitente, histórico `nota.importar` com a chave; nenhuma `EmporioPurchase`, `StockMovement` nem `FinancialEntry` nova.
  2. Gerente geral e Financeiro importam (201); Gestor da loja, Vendedor e Caixa recebem 403 com a frase da permissão, no importar, no listar, no ler, no descartar e no voltar.
  3. tenant B lê, descarta e volta a nota do tenant A: 404; a lista do tenant B não a mostra.
  4. a segunda nota do mesmo emitente usa o fornecedor existente (nenhum fornecedor novo); com o fornecedor arquivado, também.
  5. nota para um CNPJ que não é de empresa da conta dá `NFE_OUTRO_CNPJ` com o CNPJ formatado; para a empresa arquivada, `NFE_EMPRESA_ARQUIVADA`.
  6. a mesma nota de novo: 409 `NFE_REPETIDA` com "situação Pendente" e `details.id`; depois de descartada, "situação Descartada".
  7. nota com certificado fora do pacote: 422 `NFE_CERTIFICADO`, e uma linha `nota.recusada_certificado` no histórico com o emissor; nota alterada: 422 `NFE_ASSINATURA` e nada no histórico.
  8. descartar sem motivo: 422 no campo `reason`; com motivo: `descartada`, `discarded_by` e o histórico; descartar de novo: 422; voltar: `pendente`, motivo limpo, histórico.
  9. duas importações da mesma nota em paralelo (`Promise.all`): uma 201 e uma 409, nunca 500.
  10. a 31ª tentativa do mesmo usuário em 10 minutos dá 429 (zerar a chave do limite no início e no fim da suíte com `resetLoginRateLimit`).
  11. `Content-Length` de 2.000.001: `FILE_TOO_LARGE` sem ler o corpo.
  12. filtros da lista: `status`, `company_id`, `supplier_id`, `issued_from`/`issued_to`.
- [ ] **Step 2:** rodar `npm run test:m227` e ver falhar.
- [ ] **Step 3:** implementar a permissão, as actions, as rotas, `endpoints.ts` e o caminho no histórico.
- [ ] **Step 4:** `npm run test:m227`, `test:m225`, `test:m226`, `test:isolation`, `test:docs-api` verdes, e as suítes vizinhas de permissão e de fornecedor que `grep -l "papel\|emporioSupplier" scripts/m1*-emporio*.test.ts scripts/m2*-emporio*.test.ts` apontar; `check`, `tsc`, `lint` limpos.
- [ ] **Step 5:** relatar os arquivos tocados (sem commit).

### Task 5: as telas "Notas recebidas"

**Agente:** `tela-pagina`. **Depende-de:** Task 4.

**Files:**
- Create: `src/app/(dashboard)/emporio/compras/notas/page.tsx` (lista)
- Create: `src/app/(dashboard)/emporio/compras/notas/[id]/page.tsx` (detalhe)
- Create: `src/app/(dashboard)/emporio/compras/notas/_components/importar-nota-form.tsx` (modelo: `src/app/(dashboard)/emporio/_components/importar-ofx-form.tsx`)
- Create: `src/app/(dashboard)/emporio/compras/notas/_components/nota-acoes.tsx` (descartar, voltar para pendente)
- Modify: `src/lib/emporio/paginas.ts` (`{ href: "/emporio/compras/notas", rotulo: "Notas recebidas", exige: "notas" }`, logo depois de Compras)
- Modify: `src/lib/emporio/menu.ts` (grupo "Estoque", logo depois de "Compras")
- Modify: `src/app/(dashboard)/emporio/compras/page.tsx` (link "Notas recebidas" no cabeçalho, só com `pode(papel, "notas")`)

**Interfaces:**
- Consumes: `listarNotasAction`, `lerNotaAction` (páginas server); `POST /api/v1/emporio/received-invoices`, `.../[id]/discard`, `.../[id]/reopen` (painéis client, `apiPost` e `router.refresh()`).

O desenho:

```
Notas recebidas                                       [Importar XML]
(aviso fixo do cancelamento)
Situação [Todas v]  Empresa [Todas v]  Fornecedor [busca]  Emissão de [ ] até [ ]
Nº/série  Emissão  Fornecedor (CNPJ)          Empresa     Valor        Situação
4512/1    10/12    Agro Embalagens 11.222...  Da Mata     R$ 3.480,00  Pendente
```

Detalhe: cabeçalho "NF 4512, série 1", a situação (`Badge`: Pendente âmbar, Lançada verde, Descartada cinza, como em Compras), fornecedor, empresa, emissão, autorização e protocolo, a chave com `formatarChave`, os totais, a tabela de itens (código, descrição, CFOP, unidade, quantidade, valor unitário, valor), as duplicatas (número, vencimento, valor), quem importou e quando, o aviso fixo do cancelamento; na pendente, o aviso da próxima etapa e o botão "Descartar" (painel com o campo "Motivo"); na descartada, o motivo, quem descartou e o botão "Voltar para pendente".

- [ ] **Step 1:** painel "Importar XML": `<input type="file" accept=".xml,text/xml,application/xml">`, recusa no próprio painel o arquivo sem `.xml` e o maior que 1 MB antes de ler (mesmas frases do servidor), lê com `file.text()`, envia `{ file_name, content }`; na recusa `NFE_REPETIDA`, o aviso traz o link "Abrir a nota" para `details.id`; no sucesso, vai para o detalhe da nota.
- [ ] **Step 2:** lista com filtros pela URL (`status`, `empresa`, `fornecedor`, `de`, `ate`), paginação (`Paginacao`), estado vazio "Nenhuma nota recebida ainda. Use Importar XML para trazer a primeira." e cabeçalho `CabecalhoDaTela`.
- [ ] **Step 3:** detalhe e os dois painéis; quem não tem `"notas"` é levado para `/emporio` (lista e detalhe).
- [ ] **Step 4:** menu, `paginas.ts` e o link em Compras.
- [ ] **Step 5:** `check`, `tsc`, `lint` limpos; relatar os arquivos tocados (sem commit).

### Task 6: roteiro de navegador da onda

**Agente:** `prova-viva`. **Depende-de:** Task 5.

**Files:**
- Create: `scripts/_cenario-emporio-notas-b1.ts` (prefixo `nb1-`, `exigirBancoLocal()`: empresa com CNPJ de teste, usuários Financeiro e Vendedor; cria a PKI de teste, instala `.tibe-icp-teste.pem`, escreve três XML em `os.tmpdir()`: uma nota boa, a mesma nota alterada depois de assinada, e uma para outro CNPJ; imprime os caminhos)
- Create: `scripts/navegador/emporio-notas-b1.py` (envio do arquivo pelo CDP, como `enviar_arquivo` de `scripts/navegador/emporio-conciliacao.py`)

- [ ] **Step 1:** o roteiro, como Financeiro: abre Notas recebidas pelo menu; importa a nota boa e cai no detalhe com a situação Pendente, os itens e as duplicatas; importa de novo e lê "Esta nota já foi recebida" com o link; importa a alterada e lê a frase de `NFE_ASSINATURA` no painel; importa a de outro CNPJ e lê `NFE_OUTRO_CNPJ`; descarta sem motivo (recusa embaixo do campo), com motivo (Descartada), volta para pendente; filtra por situação. Como Vendedor: "Notas recebidas" não está no menu, a página manda para `/emporio`, e o link não aparece em Compras.
- [ ] **Step 2:** rodar `npm run navegador -- emporio-notas-b1` com o `next dev` de pé (subido pela sessão principal): 0 falhas.
- [ ] **Step 3:** prova nos dois sentidos: desfazer só a conferência da assinatura (`checkSignature` sempre verdadeiro) e ver o roteiro reprovar no passo da nota alterada; restaurar e ver passar.
- [ ] **Step 4:** `npm run navegador -- --limpar`; relatar os arquivos tocados, o número de `confere` e o resultado da prova (sem commit).

### Antes do merge (não é tarefa de subagente)

- Prova com nota real (§6.7): com 2 ou 3 XML reais que a Agromax mandar, guardados fora do git, rodar `npx tsx scripts/_conferir-nfe-real.ts <arquivo>` e ver todas as travas passarem, em especial a cadeia ICP-Brasil. Sem esses arquivos, a onda fica pronta na branch e o merge espera.
- Migração `20261214180000_notas_recebidas` no Neon com ensaio em ROLLBACK, com autorização na conversa.
