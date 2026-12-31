# Empório, decisões de 31/12, plano C: as duas migrações e as construções novas. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** quatro construções decididas em 31/12 entram antes de 04/01/2027: o acordo desfeito mostra as parcelas e as dívidas de origem, a maquininha guarda uma conta de recebimento, o XML original troca a cópia sem assinatura da mesma nota, e a nota de serviço bipada abre um formulário digitado.

**Architecture:** uma migração só, com duas colunas nulas (`EmporioCreditAgreement.undone_origins` e `CardAcquirer.bank_account_id`), sem preencher linha existente. Uma rota nova (`POST received-invoices/manual-service`). O resto muda dentro de actions que já existem. Nada muda em para onde o dinheiro vai: a conta que vale na venda continua sendo a da forma de pagamento. As tarefas de servidor rodam em paralelo, cada uma na sua cópia do banco, criada depois da migração.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, PostgreSQL 17. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-31-emporio-decisoes-31-12-design.md` (Q686 a Q690; itens C1 a C4, seção 5.3). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write).
- **Merge, push na `main`, deploy, ensaio e migração em produção só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` fresco.
- **Migração antes do push (invariante 3).** Só a Task 1 toca `prisma/`. Ela aplica a migração no Docker local, com a URL inline. O Neon é do fecho (Task 16), pela sessão principal, com autorização.
- **As duas colunas são nulas e nada é preenchido.** Código antigo funciona com elas (num rollback, não apague as colunas).
- **Não muda para onde o dinheiro vai (Q687).** Venda, parcela do cartão, conferência e antecipação continuam lendo a conta da forma e da parcela. Quem se pegar mexendo em `ACT/emporio-vendas.ts`, `emporio-conferencia-cartao.ts` ou `emporio-antecipacao.ts` saiu do plano: pare e relate.
- **A troca do XML não muda nada econômico (Q688).** Itens, parcelas, compra, estoque, conta a pagar e estado da nota ficam como estão.
- **Uma rota nova, e só ela:** `POST /api/v1/emporio/received-invoices/manual-service`. Nenhum primitivo de `src/components/ui/`.
- **Contrato:** campo só entra. Nenhum campo sai nem troca de nome. `code`, `status` e `field` das recusas que já existem ficam como estão, salvo os dois testes que mudam de sentido (D9).
- **Textos entre aspas neste plano e na spec são para usar como estão.** As suítes procuram por eles.
- `EMP` é `src/app/(dashboard)/emporio`; `ACT` é `src/lib/actions`; `MAN` é `src/app/(dashboard)/manual/_conteudo`; `NOTAS` é `EMP/compras/notas`; `NFE` é `src/lib/emporio/nfe`.
- Banco sempre local, com as duas URLs inline. A tarefa que usa banco recebe o nome do banco dela (D1); `tibe_dev` fica com a sessão principal e com os roteiros.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. Fixture nova usa nomes inventados e XML de teste gerado por `scripts/_nfe-de-teste.ts` e `scripts/_nfse-de-teste.ts`.
- Branch de trabalho: `emporio-decisoes-31-12`, depois de os planos A e B estarem publicados (ou sobre eles, se o usuário mandar seguir).
- Comentário de código: até três linhas, só o que o código não mostra, com o código da decisão (Q686 a Q689).
- Modelos: implementação, suíte, roteiro, revisão e juiz em Sonnet; exploração em Haiku.
- Toda action de escrita do Empório tem `registrarNoHistorico` e a guarda do período, ou `semEfeitoNoPeriodo` com motivo (`npm run check` reprova sem isso).
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar a tarefa, encerrar o Chrome de testes e o `next dev`. Nunca usar o Chrome do usuário.
- **Dias 01 a 03 do mês:** suíte ou roteiro que reprove por data tem a causa medida antes de qualquer conserto (Q692).
- As fichas de pesquisa ficam só no desktop, em `.superpowers/triagem-2026-12-31/` (`fichas-C.md`, e a B8 de `fichas-B.md`). São apoio; o que decide é a spec e este plano.

## Decisões deste plano, onde a spec não desceu ao detalhe

- **D1, um banco por tarefa de servidor.** Depois da Task 1, a sessão principal cria `tibe_c_1` a `tibe_c_4` por dump e restore do `tibe_dev` já migrado, com Redis nos índices 31 a 34. Suítes: `tibe_c_1`. Acordo: `tibe_c_2`. Maquininha: `tibe_c_3`. Notas (troca e depois NFS-e): `tibe_c_4`. As cópias são apagadas no fecho.
- **D2, uma migração só.** Pasta `prisma/migrations/<timestamp>_emporio_decisoes_31_12/`, com dois `ALTER TABLE ... ADD COLUMN` e a chave estrangeira de `CardAcquirer.bank_account_id` para `BankAccount` (`ON DELETE RESTRICT`). Gerada por `migrate diff` com a URL do Docker inline. As duas linhas de `DROP INDEX` dos índices parciais (`WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`) saem do SQL. Nenhum `UPDATE`.
- **D3, o acordo desfeito (Q686).** `undone_origins` guarda uma lista de `{ entry_id, sale_id, sold_at, amount }`, gravada no mesmo `update` que desfaz. Em `montarAcordos`, no acordo desfeito: `origins` vem dessa coluna (coluna nula: lista vazia), e cada parcela vem com `status: "desfeita"`. Campo novo `origins_kept: boolean` (falso só no desfeito com coluna nula). Na tela, as parcelas e as origens do desfeito levam o selo "Desfeita"; com `origins_kept` falso, a frase "As dívidas de origem deste acordo não foram guardadas."
- **D4, a maquininha (Q687).** `POST` e `PATCH card-acquirers` aceitam `bank_account_id` (texto ou nulo). A view ganha `bank_account_id`, `bank_account_name`, `company_id`, `company_name`; o nome da conta vem nulo para quem não vê conta, como já se faz na taxa. Recusas, todas em `bank_account_id`: 404 `NOT_FOUND` (conta de outro tenant ou inexistente), 422 `VALIDATION_ERROR` com "Esta conta está arquivada." e 409 `EMPRESAS_DIFERENTES` com "Estas formas usam conta de outra empresa: {nomes}. Para mudar de empresa, deixe esta maquininha sem conta, troque a conta das formas e depois escolha a conta aqui." (nomes separados por vírgula). Na forma de pagamento, 409 `EMPRESAS_DIFERENTES` em `acquirer_id`, com "A maquininha {nome} recebe em outra empresa. Escolha uma conta da mesma empresa ou outra maquininha. Para mudar a maquininha de empresa, tire antes a conta dela." (As duas frases mudaram em 31/12, depois da revisão da Task 4: as primeiras mandavam a pessoa de uma recusa para a outra, sem dizer a saída.) Maquininha com conta nula não recusa nada. A adquirente criada sozinha ao ligar uma forma (`adquirenteDaForma`) nasce com a conta da forma. Histórico: `cartao.adquirente.editar` ganha a conta nas diferenças.
- **D5, a tela da maquininha.** No formulário da maquininha, campo "Conta de recebimento" (o componente de escolha com busca, opcional, com a empresa ao lado do nome da conta) e a frase da spec logo abaixo: "A conta que vale em cada venda é a da forma de pagamento. Esta é a conta sugerida ao criar uma forma." No formulário da forma, escolher a maquininha preenche a conta só se o campo da conta estiver vazio; nunca troca uma conta já escolhida.
- **D6, a troca pelo XML (Q688).** Em `importarNotaAction`, dentro da mesma transação e da mesma trava que hoje decide a repetida. Comparação: documentos só com dígitos; totais e valores em centavos; quantidade com quatro casas; emissão pelo mesmo instante; número e série como inteiros. Tudo igual: `update` de `origin`, `xml`, `sha256`, `file_name`, `signature_official`, `signature_issuer`, `signature_accepted_by_id`, e Histórico `nota.trocar_xml` com `{ sha256_antes, sha256_depois }`. A resposta é 200 (não 201), com a nota e `replaced_original: true`. Diferente: 409 `NFE_ORIGINAL_DIFERENTE` em `file`, mensagem "O XML original não bate com a cópia guardada. A nota não foi trocada.", `details: { id, differences: string[] }` com o nome de cada campo que difere (itens como `items[3].amount`). Continuam `NFE_REPETIDA`: a cópia sobre a original, a original sobre a original, e qualquer XML sobre nota digitada. No lote, a linha diz "Trocada pela original".
- **D7, a NFS-e bipada (Q689).** Função pura `chaveDeNfseNoTexto(texto: string): string | null` em `NFE/chave.ts`: devolve a única sequência de exatamente 50 dígitos seguidos (nem 49 nem 51) com dígito verificador válido; zero ou mais de uma candidata válida: `null`. O "Bipar nota" das Notas recebidas passa o que leu por ela antes de recusar. Action nova `digitarNfseAction` em `ACT/emporio-notas-nfse.ts`, permissão `notas`, corpo: `access_key`, `company_id`, `supplier_name?`, `issued_on`, `description`, `service_amount`, `deductions?`, `due_on?`, `notes?`. Grava `origin: "digitada"`, pendente, série 0, um item de código `SERVICO`, `produtos` = valor do serviço, `desconto` = `deductions`, `nota` = líquido, uma parcela se vier `due_on`. Histórico `nota.digitar`. Recusas como na spec (C4), mais 422 `VALIDATION_ERROR` em `issued_on` com "A data de emissão não pode ser futura." e em `service_amount` com "O valor líquido precisa ser maior que zero." O mês da data não é comparado com o da chave.
- **D8, frases que mudam com a NFS-e.** "Lançar nota impressa" com chave de 50: "Nota de serviço não se lança aqui. Use Bipar nota, em Notas recebidas." No painel "Compra sem nota" (com a chave `notas`), o fim da frase do A6 passa a "Nota de serviço entra em Notas recebidas, por Importar XML ou Bipar nota." A ficha da nota de serviço digitada não mostra "série 0".
- **D9, dois testes mudam de sentido.** `m242`, linha 252 ("a MESMA nota, agora com assinatura: 409") passa a esperar a troca (200 com `replaced_original`). `m270`, linhas 265 a 278 (recusa da chave de 50 no Bipar) passam a esperar 404 `NOTA_NAO_ENCONTRADA` para chave nova e 200 para nota existente. Cada mudança é conferida contra esta spec, não contra o código novo.
- **D10, `endpoints.ts` numa tarefa só** (Task 11). `npm run test:docs-api` só fica verde depois dela.
- **D11, prova nos dois sentidos.** Toda suíte nova é vista vermelha antes do conserto. Suítes novas: `m294` (maquininha), `m295` (troca pelo XML), `m296` (NFS-e bipada), todas com banco. O acordo ganha uma seção nova na `m106`. Se o plano B ainda não tiver tomado a `m293`, os números não mudam: a `m293` fica reservada.
- **D12, o que fica de fora vai para a dívida 5.84:** XML original sobre nota digitada (inclusive a NFS-e digitada), a nota com "Assinatura não oficial", chave de 50 em "Lançar nota impressa" e no Bipar da compra, uma maquininha para várias empresas, e o preenchimento da conta das maquininhas que já existem (é cadastro, pela tela).

## Review Focus

O que a spec implica e nenhuma tarefa prova sozinha. Cada linha tem dono.

1. **Acordo desfeito antes desta entrega.** Coluna nula: a ficha do cliente abre, mostra as parcelas com "Desfeita" e a frase da D3, sem erro (T2 na `m106`, T13 no roteiro).
2. **Maquininha sem conta não muda nada.** Com `bank_account_id` nulo, criar, editar e ligar forma se comportam como hoje, e uma venda no cartão grava a mesma conta de antes na parcela (T2 na `m294`, com a venda como controle).
3. **Dois envios do original ao mesmo tempo.** Um troca e o outro recebe `NFE_REPETIDA`; uma linha só no Histórico (T2 na `m295`).
4. **A troca em nota lançada num mês fechado passa.** Nada econômico muda; a guarda do período não pode barrar (T2 na `m295`).
5. **Entrada torta no Bipar.** Texto com duas sequências de 50 dígitos, sequência de 51, dígito verificador errado, número da nota acima de 2.147.483.647, prestador pessoa física: cada um com a recusa certa e nada gravado (T2 na `m296`).
6. **Papel.** Quem não tem `notas` recebe 403 na rota nova; `card-acquirers` continua fechado a quem não é da gerência (plano A, Q673) depois do campo novo (T2 na `m294` e na `m296`).

## Ondas

| onda | tarefa | agente | banco |
|---|---|---|---|
| 1 | T1 schema e migração | servidor-dados | `tibe_dev` |
| 2 | T2 suítes da spec | prova-suite | `tibe_c_1` |
| 3 | T3 acordo desfeito (servidor) | servidor-acao | `tibe_c_2` |
| 3 | T4 maquininha (servidor) | servidor-acao | `tibe_c_3` |
| 3 | T5 troca pelo XML (servidor) | servidor-acao | `tibe_c_4` |
| 4 | T6 NFS-e bipada (servidor) | servidor-acao | `tibe_c_4` |
| 4 | T7 tela do acordo; T8 telas da maquininha; T9 tela da troca | tela-pagina | não |
| 5 | T10 telas da NFS-e; T11 documentação da API | tela-pagina; servidor-acao | não |
| 6 | T12 Manual | tela-pagina | não |
| 7 | T13 roteiros do acordo e da maquininha | prova-viva | `tibe_dev` |
| 8 | T14 roteiros das notas e figuras | prova-viva | `tibe_dev` |
| 9 | T15 juiz | prova-juiz | não |
| 10 | T16 fecho | sessão principal | todos |

T5 e T6 mexem em `ACT/emporio-notas.ts`: por isso estão em ondas diferentes. Depois de cada onda de produto (3, 4, 5, 6): `npx tsc --noEmit`, `npm run lint`, `npm run check`, as suítes tocadas, e um commit por tarefa com o `HEAD` fresco.

---

### Task 1: schema e migração

**Agente:** `servidor-dados` (sonnet). **Depende-de:** nenhuma. **Banco:** `tibe_dev`. **Itens:** Q686, Q687, Q690.

**Arquivos:**
- Alterar: `prisma/schema.prisma`
- Criar: `prisma/migrations/<timestamp>_emporio_decisoes_31_12/migration.sql`

**Interfaces (o que T3 e T4 consomem):**
- `EmporioCreditAgreement.undone_origins Json?`
- `CardAcquirer.bank_account_id String?`, com a relação para `BankAccount` (`onDelete: Restrict`) e a relação inversa em `BankAccount`.

- [ ] **Passo 1.** As duas colunas no schema, com a relação.
- [ ] **Passo 2.** Gerar o SQL com `migrate diff` e a URL do Docker inline, como o `CLAUDE.md` manda. Tirar as duas linhas de `DROP INDEX` (D2). Conferir que o SQL tem só os dois `ADD COLUMN` e a chave estrangeira.
- [ ] **Passo 3.** `npm run db:deploy` com a URL do Docker inline; `npx prisma generate`.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`, `npm run test:drift` e `npm run test:isolation` (as duas últimas com as URLs inline). Todas verdes. Nenhum model novo: `TENANT_SCOPED_MODELS` não muda.

Depois do commit, a sessão principal cria as cópias da D1.

---

### Task 2: suítes escritas da spec

**Agente:** `prova-suite` (sonnet). **Depende-de:** T1. **Banco:** `tibe_c_1`. Escreve a partir da spec e deste plano, sem ler implementação nova (ela ainda não existe).

**Arquivos:**
- Criar: `scripts/m294-emporio-maquininha-conta.test.ts`, `scripts/m295-emporio-troca-xml-original.test.ts`, `scripts/m296-emporio-nfse-bipada.test.ts`
- Alterar: `scripts/m106-emporio-acordo-aviso-rateio.test.ts` (seção nova), `scripts/m242-emporio-nota-digitada-e-origem.test.ts` (linha 252), `scripts/m270-emporio-nota-tipo-e-destino.test.ts` (265 a 278), `package.json` (três entradas)

- [ ] **`m106`, seção nova (C1).** Acordo com duas dívidas de origem e três parcelas, desfeito: `origins.length === 2`, cada uma com `entry_id`, `sale_id`, `sold_at` e `amount` iguais aos de antes de desfazer; `installments` com as três, todas `status === "desfeita"`; `origins_kept === true`. Um acordo desfeito com a coluna posta em nulo pelo banco: `origins.length === 0`, `origins_kept === false`, parcelas `"desfeita"`. Acordo ativo: nada muda (controle).
- [ ] **`m294` (C2).** Fixture com duas empresas (A e B), uma conta em cada, uma loja em cada. Conferências:

| quem ou o quê | chamada | espera |
|---|---|---|
| Dono | `POST card-acquirers` com `bank_account_id` de A | 201; a view traz `bank_account_id`, `bank_account_name`, `company_id` e `company_name` de A |
| Dono | `POST card-acquirers` sem o campo | 201; os quatro campos nulos |
| Dono | `PATCH` com conta arquivada | 422 em `bank_account_id`, com a frase da D4 |
| Dono | `PATCH` com conta de outro tenant | 404 em `bank_account_id` |
| Dono | forma com maquininha de A e conta de B | 409 `EMPRESAS_DIFERENTES` em `acquirer_id`, com a frase da D4; nada gravado |
| Dono | forma com maquininha de A e conta de A | 201 |
| Dono | `PATCH` da maquininha de A para conta de B, com forma ligada em A | 409 `EMPRESAS_DIFERENTES` em `bank_account_id`, com o nome da forma na mensagem; a conta da maquininha não muda |
| Dono | `PATCH` para `bank_account_id: null` | 200; maquininha sem conta |
| Dono | forma nova ligada sem `acquirer_id` | a adquirente criada sozinha tem a conta da forma |
| controle | venda no cartão, 3x, com a forma de A | as três parcelas com a conta de A, igual ao que a mesma venda gravava antes (Review Focus 2) |
| Vendedor | `GET card-acquirers` | 403 (Q673, plano A) |
| Histórico | depois do `PATCH` da conta | uma linha `cartao.adquirente.editar` com a conta nas diferenças |

- [ ] **`m295` (C3).** XMLs de `scripts/_nfe-de-teste.ts` (`assinada` e `remontada` da mesma chave). Conferências:

| situação | espera |
|---|---|
| cópia importada e aceita (pendente), depois a original | 200, `replaced_original === true`; no banco `origin === "xml_assinado"`, `signature_official === true`, `sha256` novo; itens e parcelas com os mesmos ids |
| cópia lançada (com compra, estoque e conta a pagar), depois a original | 200; `status` continua `lancada`; compra, movimentos de estoque e conta a pagar idênticos (mesmos ids e valores) |
| cópia descartada, depois a original | 200; continua `descartada` |
| original com o valor de um item diferente | 409 `NFE_ORIGINAL_DIFERENTE` em `file`; `details.id` é o da nota; `details.differences` cita o item; nada mudou no banco |
| a cópia de novo, sobre a original já trocada | 409 `NFE_REPETIDA` |
| a original de novo | 409 `NFE_REPETIDA` |
| XML assinado sobre nota digitada da mesma chave | 409 `NFE_REPETIDA` |
| dois envios da original ao mesmo tempo | um 200 e um 409 `NFE_REPETIDA`; uma linha `nota.trocar_xml` no Histórico |
| nota lançada em mês que foi fechado depois | a troca passa (200) |
| Histórico | `nota.trocar_xml` com `sha256_antes` e `sha256_depois` diferentes |
| papel sem `notas` | 403, como hoje |

- [ ] **`m296` (C4).** Chaves de `scripts/_nfse-de-teste.ts` (`chaveNfseDeTeste`). Conferências:

| situação | espera |
|---|---|
| `chaveDeNfseNoTexto` com a chave pura | a chave |
| com a chave dentro de um endereço (`https://exemplo.invalid/consulta?chave=<50 dígitos>`) | a chave |
| com 51 dígitos seguidos, com 49, com dígito verificador errado, com duas chaves válidas, com texto sem dígitos | `null` |
| `GET received-invoices/by-key/<chave de 50>` sem nota | 404 `NOTA_NAO_ENCONTRADA` |
| `POST manual-service` completo | 201; nota `digitada`, pendente, série 0, um item `SERVICO`; totais: produtos = serviço, desconto = `deductions`, nota = líquido; uma parcela com `due_on` |
| `GET by-key` da mesma chave, depois | 200 com `id` e `status` |
| `POST manual-service` de novo | 409 `NFE_REPETIDA` em `access_key`, com `details.id` |
| Lançar a nota digitada | vira despesa, classe `servico`, conta a pagar pelo líquido; nada no estoque |
| XML da mesma NFS-e, depois | 409 `NFE_REPETIDA` (D12) |
| chave com dígito errado | 422 `CHAVE_INVALIDA` |
| número acima de 2.147.483.647 | 422 `NFSE_NUMERO` |
| data futura; líquido zero; empresa arquivada; empresa sem CNPJ | 422 no campo certo, com as frases da D7; nada gravado |
| prestador pessoa física, novo, sem `supplier_name` | 422 em `supplier_name` |
| prestador pessoa física, com nome | 201; fornecedor criado com o CPF |
| chave de prefeitura (`ambGer` 1) | 201 |
| `POST received-invoices/manual` com chave de 50 | a recusa `CHAVE_DE_NFSE` de hoje, com a frase da D8 |
| papel sem `notas` | 403 na rota nova |
| Histórico | uma linha `nota.digitar` |

- [ ] **`m242:252` e `m270:265-278`** como a D9 manda.
- [ ] **Rodar, uma por vez, em `tibe_c_1`:** as três novas, `m106`, `m242`, `m270`. As conferências novas e invertidas ficam vermelhas; as antigas, verdes. Relatar o placar e a frase de cada vermelha. `npx tsc --noEmit` e `npm run check` limpos.

---

### Task 3: acordo desfeito com detalhe (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1, T2. **Banco:** `tibe_c_2`. **Item:** C1.

**Arquivos:**
- Alterar: `ACT/emporio-acordos.ts`

**Interfaces (o que T7 e T11 consomem):** na view do acordo, `origins` preenchido no desfeito, `installments[].status` com o valor `"desfeita"`, e `origins_kept: boolean`.

- [ ] **Passo 1.** `desfazerAcordoAction` (perto da linha 321): gravar `undone_origins` com a lista da D3 no mesmo `update`, a partir das origens lidas antes de soltá-las.
- [ ] **Passo 2.** `montarAcordos` (perto da linha 88): o ramo do desfeito, como a D3.
- [ ] **Rodar, uma por vez:** `test:m106` (verde inteira), `test:m100`.

---

### Task 4: maquininha com conta de recebimento (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1, T2. **Banco:** `tibe_c_3`. **Item:** C2.

**Arquivos:**
- Alterar: `ACT/emporio-cartoes.ts`, `ACT/emporio-formas-pagamento.ts`
- Alterar: `src/app/api/v1/emporio/card-acquirers/route.ts`, `src/app/api/v1/emporio/card-acquirers/[id]/route.ts` (só o schema de entrada)

**Interfaces (o que T8 e T11 consomem):** a view da adquirente com os quatro campos da D4; as duas recusas `EMPRESAS_DIFERENTES` com `field` `bank_account_id` e `acquirer_id`.

- [ ] **Passo 1.** Criar e editar a adquirente com `bank_account_id`, com as recusas e o recorte do nome da conta (D4). A troca que deixaria forma ligada em outra empresa segue o padrão de `exigirSemFormaLigada` (`emporio-cartoes.ts`, perto da linha 369).
- [ ] **Passo 2.** Na forma de pagamento (criar e editar): se a maquininha tem conta e a conta da forma é de outra empresa, a recusa da D4. `adquirenteDaForma` (perto da linha 250) cria a adquirente já com a conta da forma.
- [ ] **Passo 3.** Histórico: a conta entra nas diferenças de `cartao.adquirente.editar`.
- [ ] **Rodar, uma por vez:** `test:m294` (verde inteira), `test:m103`, `test:m209`, `test:m210`, `test:m218`, `test:m291`.

---

### Task 5: troca da cópia pelo XML original (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T2. **Banco:** `tibe_c_4`. **Item:** C3.

**Arquivos:**
- Alterar: `ACT/emporio-notas.ts`, `src/lib/emporio/historico.ts`
- Alterar: `src/app/api/v1/emporio/received-invoices/route.ts` (só o status 200 da troca)

**Interfaces (o que T9 e T11 consomem):** resposta 200 com `replaced_original: true`; recusa 409 `NFE_ORIGINAL_DIFERENTE` com `details.id` e `details.differences`.

- [ ] **Passo 1.** Uma função pura `diferencasDaOriginal(guardada, lida): string[]`, com a comparação da D6. Lista vazia quer dizer igual.
- [ ] **Passo 2.** Em `importarNotaAction` (perto da linha 695), no ponto em que hoje nasce a `NFE_REPETIDA` (`recusaDeRepetida`, perto da 509, dentro da transação e no tratamento de corrida): se a guardada é `xml_sem_assinatura` e o XML que chega é assinado e aceito, comparar; igual, trocar e registrar (D6); diferente, a recusa nova. `semEfeitoNoPeriodo` com o motivo "a troca do arquivo não muda valor, estoque nem conta".
- [ ] **Passo 3.** `nota.trocar_xml` em `historico.ts`, com o rótulo "Trocou a cópia da nota pelo XML original".
- [ ] **Rodar, uma por vez:** `test:m295` (verde inteira), `test:m242`, `test:m227`, `test:m238`, `test:m240`.

---

### Task 6: NFS-e bipada (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T5 (mesmo arquivo). **Banco:** `tibe_c_4`. **Item:** C4.

**Arquivos:**
- Alterar: `NFE/chave.ts`, `NFE/digitada.ts`, `ACT/emporio-notas-nfse.ts`, `ACT/emporio-notas.ts` (só `buscarNotaPelaChaveAction`)
- Criar: `src/app/api/v1/emporio/received-invoices/manual-service/route.ts`

**Interfaces (o que T10 e T11 consomem):**
- `chaveDeNfseNoTexto(texto: string): string | null` em `NFE/chave.ts`.
- `digitarNfseAction(db, user, input)` com o corpo da D7; a rota devolve 201 com a nota.
- `GET received-invoices/by-key/:chave` aceita 50 dígitos: 200 com `id` e `status`, ou 404 `NOTA_NAO_ENCONTRADA`.

- [ ] **Passo 1.** `chaveDeNfseNoTexto` (D7).
- [ ] **Passo 2.** Uma função pura `montarNfseDigitada` em `NFE/digitada.ts`, que devolve a nota no formato que `gravarNotaNaTx` recebe, igual ao que o leitor de XML de NFS-e monta (um item `SERVICO`, totais da D7). A frase de `lerChaveDigitada` para chave de 50 passa à da D8.
- [ ] **Passo 3.** `digitarNfseAction`: permissão `notas`, `empresaDaNota` com a empresa escolhida como tomador, `recusaDeRepetida`, `acharOuCriarFornecedor`, `gravarNotaNaTx`, Histórico `nota.digitar`, e a guarda do período como a nota digitada de produto faz.
- [ ] **Passo 4.** A rota nova, fina. `buscarNotaPelaChaveAction` aceita 50 dígitos. `buscarCompraPelaChaveAction` (o Bipar da compra) não muda.
- [ ] **Rodar, uma por vez:** `test:m296` (verde inteira, menos `test:docs-api`, que é da T11), `test:m270`, `test:m269`, `test:m271`, `test:m278`, `test:m235`, `test:m241`, `test:m242`, `test:m295`.

---

### Task 7: tela do acordo desfeito

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T3. **Item:** C1.

**Arquivos:**
- Alterar: `EMP/clientes/_components/acordos-do-cliente.tsx`

- [ ] No cartão do acordo desfeito, abaixo da data, do total e do motivo: a lista das parcelas (valor e vencimento) e a das dívidas de origem (data da venda e valor), cada linha com o selo "Desfeita". Com `origins_kept` falso, a frase da D3 no lugar da lista de origens.
- [ ] O cartão do acordo ativo fica idêntico.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`.

---

### Task 8: telas da maquininha

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T4. **Item:** C2.

**Arquivos:**
- Alterar: `EMP/configuracoes/_components/adquirente-form.tsx`, `EMP/configuracoes/_components/cartoes-secao.tsx`, `EMP/configuracoes/_components/forma-pagamento-form.tsx`, `EMP/configuracoes/page.tsx`

- [ ] **Formulário da maquininha:** o campo e a frase da D5. A recusa em `bank_account_id` aparece no campo (o `<Field>` renderiza a própria recusa).
- [ ] **Lista:** cada maquininha mostra a conta e a empresa, ou "Sem conta de recebimento".
- [ ] **Formulário da forma:** o preenchimento da D5. A recusa em `acquirer_id` aparece no campo da maquininha.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`.

---

### Task 9: tela da troca pelo XML

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T5. **Item:** C3.

**Arquivos:**
- Alterar: `NOTAS/_components/lote.ts`, `NOTAS/_components/importar-nota-form.tsx`

- [ ] **Lote:** resposta com `replaced_original` vira a linha "Trocada pela original"; `NFE_ORIGINAL_DIFERENTE` vira uma linha de erro com a mensagem do servidor e o atalho para a nota (`details.id`), como a linha de "Já estava no Tibé" faz.
- [ ] **Importar um arquivo só:** depois da troca, o aviso "A cópia foi trocada pelo XML original. O lançamento não mudou." e a ida para a ficha da nota.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`, `npm run test:m238` se ela ler `lote.ts` sem banco (se usar banco, relate e não rode).

---

### Task 10: telas da NFS-e bipada

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T6, T9. **Item:** C4.

**Arquivos:**
- Alterar: `NOTAS/_components/bipar-nota-form.tsx`, `NOTAS/_components/notas-textos.ts`, `NOTAS/page.tsx`, `NOTAS/[id]/page.tsx`
- Criar: `NOTAS/_components/nfse-digitada-form.tsx`
- Alterar: `EMP/_components/compra-form.tsx` (só o fim da frase, D8)

- [ ] **Bipar das Notas recebidas:** o texto lido passa por `chaveDeNfseNoTexto`. Chave de 50: nota existente, abre a ficha; nota nova, abre o formulário novo com a chave. Chave de 44 segue como hoje.
- [ ] **Formulário novo**, no kit de painel de escrita, com o cabeçalho mostrando o que a chave traz (documento do prestador, número, UF e mês) e os campos da spec (C4), na ordem: empresa, nome do prestador (só se o documento ainda não é fornecedor), data de emissão, descrição, valor do serviço, descontos e retenções, vencimento, anotação. Dinheiro no formato brasileiro, sem `<input type="number">`. Cada recusa do servidor no campo dela.
- [ ] **Ficha:** a nota de serviço digitada sem "série 0" (D8). **Textos:** a dica "São 44 caracteres" passa a aceitar a de 50 no Bipar das Notas recebidas.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`, `npm run test:m292`, `npm run test:m289` (as duas conferem a frase do A6: se reprovarem pelo fim novo da frase, relate; a T2 já deve tê-las ajustado, senão é ajuste de suíte para a sessão principal despachar).

---

### Task 11: documentação da API

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T3, T4, T5, T6. **Itens:** C1 a C4.

**Arquivos:**
- Alterar: `src/app/(public)/docs/api/endpoints.ts`

- [ ] Acordos: `origins` e `installments[].status` no desfeito, `origins_kept` (o texto de hoje, perto da linha 953, diz "origins vazio, parcelas abatida").
- [ ] `card-acquirers`: o campo de entrada e os quatro de saída; as recusas da D4. Formas de pagamento: a recusa em `acquirer_id`.
- [ ] `POST received-invoices`: a troca (200, `replaced_original`) e `NFE_ORIGINAL_DIFERENTE`.
- [ ] `POST received-invoices/manual-service`: rota nova, corpo, recusas. `GET by-key`: aceita 50.
- [ ] **Rodar:** `npm run test:docs-api`, `npx tsc --noEmit`, `npm run check`.

---

### Task 12: Manual

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T7 a T10. **Itens:** C1 a C4.

**Arquivos:**
- Alterar: `MAN/partes-tarefa-1.tsx` (notas: linhas perto de 423, 558, 573, 736 a 742, 807, 837), e os arquivos do Manual que tratam de acordo de fiado e de maquininha (localizar por busca; listar no relato)

- [ ] Notas: a troca pelo XML original (o que acontece, e que o lançamento não muda); a nota de serviço bipada (passo a passo do formulário); a frase do passo 2 de Compras ganha "ou Bipar nota".
- [ ] Acordo: o desfeito continua mostrando parcelas e dívidas de origem, marcadas "Desfeita".
- [ ] Maquininha: a conta de recebimento, com a frase da D5, e que a mesma operadora em duas empresas são dois cadastros.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`, `npm run test:m292`.

---

### Task 13: roteiros do acordo e da maquininha

**Agente:** `prova-viva` (sonnet). **Depende-de:** T7, T8. **Banco:** `tibe_dev`.

**Arquivos:**
- Alterar: `scripts/navegador/emporio-acordo-rateio.py`, `scripts/navegador/emporio-formas-de-pagamento.py`, e os cenários deles se precisarem de uma segunda empresa

- [ ] **Acordo:** desfazer e conferir, na ficha do cliente, as parcelas e as origens com "Desfeita". Review Focus 1: um acordo desfeito com a coluna nula (posto pelo cenário) mostra a frase da D3.
- [ ] **Maquininha:** escolher a conta, ver a frase da D5, criar uma forma e ver a conta preenchida; tentar conta de outra empresa e ler a recusa no campo.
- [ ] Cada roteiro é visto reprovar com o conserto desfeito à mão (e refeito), e passar com ele. Um por vez. Encerrar o Chrome de testes e o `next dev` no fim.

---

### Task 14: roteiros das notas e figuras

**Agente:** `prova-viva` (sonnet). **Depende-de:** T9, T10, T12, T13 (navegador em série). **Banco:** `tibe_dev`.

**Arquivos:**
- Alterar: `scripts/navegador/emporio-notas-b1.py` ou `emporio-notas-lote.py` (a troca), `scripts/navegador/emporio-notas-nfse.py` (passo 6, linhas 222 a 231, muda de sentido), os cenários deles
- Refazer: as figuras do Manual que mostram o painel "Compra sem nota", o "Bipar nota" e o formulário da maquininha (uma por vez, com `FIGURAS=<id>`; reverter os PNGs que sobrarem)

- [ ] **Troca:** importar a cópia, aceitar, lançar, importar a original: o selo "Não conferida" some, o lote diz "Trocada pela original", a compra e a conta a pagar continuam as mesmas.
- [ ] **NFS-e:** bipar a chave de 50 (pura, e dentro de um endereço), preencher o formulário, ver a nota pendente, lançar, ver a conta a pagar pelo líquido; bipar de novo abre a nota.
- [ ] Prova nos dois sentidos, como na T13. Encerrar o Chrome de testes e o `next dev` no fim.

---

### Task 15: juiz

**Agente:** `prova-juiz` (sonnet). **Depende-de:** todas as anteriores. Recebe só a spec (Q686 a Q690, C1 a C4) e o range de commits do plano C. Não recebe relato de quem implementou, e não toma mensagem de commit como verdade.

Rubrica:
1. A migração tem só duas colunas nulas e uma chave estrangeira; nenhum `UPDATE`, nenhum `DROP`.
2. Nada mudou em para onde o dinheiro vai: venda, parcela, conferência e antecipação intocadas.
3. A troca do XML não altera item, parcela, compra, estoque, conta nem estado; a comparação cobre todos os campos da spec.
4. As recusas novas têm `code`, `status` e `field` como a spec e a D4, D6 e D7 dizem, e nada é gravado quando recusam.
5. Toda action de escrita nova ou alterada registra no Histórico e tem a guarda do período ou `semEfeitoNoPeriodo` com motivo.
6. `tenant_id` nunca vem do client; a rota nova é fina.
7. Os seis itens do Review Focus têm prova.
8. Nada fora do escopo entrou (D12).

---

### Task 16: fecho (sessão principal)

- [ ] `npm run textos-defasados`; `npx tsc --noEmit`, `npm run lint`, `npm run check`.
- [ ] A suíte inteira, nas quatro cópias do banco local (recriadas do `tibe_dev` migrado). Apagar `tibe_c_1` a `tibe_c_4`.
- [ ] Todos os roteiros `emporio-*`, em pistas. Vermelho que não seja desta entrega entra no relatório com a causa medida.
- [ ] Baixa em `docs/agents/dividas.md`: 2.44, 5.42, 5.64 e 5.73 saem; a 5.84 recebe o que a D12 lista e o que as tarefas relatarem.
- [ ] Handoff (`docs/agents/current-handoff.md`): estado, commits, o que foi provado e o olho humano que fica (a leitura do QR Code real da nota de serviço, que depende de uma amostra da Agromax).
- [ ] **Produção, cada passo com autorização do usuário na conversa, nesta ordem:** (1) ensaio da migração em produção, numa transação com `ROLLBACK`, por script no scratchpad; (2) aplicar a migração no Neon com a URL Direct inline e conferir com `npx prisma migrate status`; (3) merge na `main`; (4) push na `main`. Depois do deploy de Production, conferir a rota nova em `/docs/api`, no navegador.
- [ ] Relatório ao usuário, com as decisões tomadas durante a execução.
