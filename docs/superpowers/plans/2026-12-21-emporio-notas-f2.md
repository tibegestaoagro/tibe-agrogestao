# Empório: notas recebidas, ajustes da Agromax de 21/12 (plano de implementação, F2a e F2b)

> **Para quem executa:** use a skill `orquestrar-ondas` (campos `Arquivos:` e `Depende-de:`, ondas, a sessão principal commita) com `superpowers:subagent-driven-development`. Passos com caixa de seleção (`- [ ]`) para acompanhar.

**Spec que manda:** [docs/superpowers/specs/2026-12-21-emporio-ajustes-21-12-design.md](../specs/2026-12-21-emporio-ajustes-21-12-design.md) (N-1 a N-6, Q512, Q515, Q516, Q517, frentes F2a e F2b, seção 4). Desenho de base: [2026-12-14-emporio-notas-e-saldo-projetado-design.md](../specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md) (§5, §6, §13).

**Branch:** `emporio-notas-21-12`, a partir da `main` atual (confira o hash com `git log -1 main` e anote no handoff), de preferência num worktree próprio (a F1 corre em `emporio-centros-21-12` mexendo em outros arquivos).

**Duas partes, em sequência:**

| parte | migração | pode ir sozinha à produção? | tarefas | ondas |
|---|---|---|---|---|
| **F2a** (rápida) | não | **sim**, é a primeira a subir | A1 a A7 (7) | 3 |
| **F2b** (nota não conferida e nota digitada) | **sim** | depois da F2a e da migração no Neon | B1 a B14 (14) | 10 |

Total: 21 tarefas, 13 ondas. Merge na `main`, push na `main` e deploy são do usuário, a cada vez (invariante 7). Nenhum subagente recebe essa autorização.

## Restrições globais

- Texto de tela, mensagem, comentário, Manual e commit em português. **Nunca o travessão (U+2014)**; use dois pontos, vírgula, parênteses ou ponto final.
- **XML só inventado.** O repositório é público. O XML real da Valdomi e o do FSist ficam fora do git (`docs/ajustes-21122026/`): servem para uma conferência local descartável (script em pasta temporária da sessão, nada commitado). Nas suítes e roteiros, monte XML sintético com CNPJs fictícios válidos (`cnpjDeTeste` de `scripts/_nfe-de-teste.ts`).
- Ordem de entrega: **action, depois rota, só então tela** (CLAUDE.md, item 3). Tela sem rota atrás não conta.
- Regra de negócio em `src/lib/actions/*`. Rota fina: `guardEmporio` + Zod (`apiErroDeZod`) + `respostaDaAction`. A recusa de campo leva o 4º parâmetro de `fail()` (`field`); `details` é o 5º.
- Nenhum model novo: `TENANT_SCOPED_MODELS` não muda. Todo `create` usa `scoped(...)`; `tenant_id` nunca vem do client.
- Action de escrita do Empório chama `registrarNoHistorico`; action de escrita de dinheiro chama `semEfeitoNoPeriodo("motivo")` (conferências 17 e 22 do `npm run check`). Importar e digitar não criam dinheiro: motivo "a nota fica pendente, não cria compra, estoque nem lançamento".
- Painel de escrita na receita do `ui.md`: `ORDEM` com os nomes de campo da API, `useErrosDeFormulario`, `<Field id={err.idDe("campo")} error={err.erros.campo}>` em **todo** campo do `ORDEM` (conferência 15), `FormSheet`, `MoneyInput` para dinheiro (nada de `<input type="number">`), cor só por token semântico.
- Subagente **não commita**, não roda `git stash`, `reset`, `checkout` nem `restore`. A sessão principal commita uma tarefa por vez, capturando o `HEAD` fresco antes de cada commit. Commit de branch de trabalho é livre.
- Comandos de teste de banco levam a URL do Docker inline (`DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public"`), nunca `$env:` no Bash. Nada roda contra produção. Suíte nova: pergunte ao `explorador` o próximo número livre em `package.json` (o plano usa m240, m241, m242; hoje o último é o `test:m238`).
- `npm run check`, `npx tsc --noEmit` e `npm run lint` limpos ao fim de cada tarefa que mexe em `src/`.

## Costura 1: nomes e contratos (decididos aqui, ninguém inventa na execução)

### Importar o XML: `POST /api/v1/emporio/received-invoices`

| campo do corpo | tipo | parte | observação |
|---|---|---|---|
| `file_name` | string | existe | |
| `content` | string | existe | |
| `aceitar_assinatura_nao_oficial` | boolean opcional | existe | só vale com `true` de verdade |
| `aceitar_sem_assinatura` | boolean opcional | **F2b** | só vale com `true` de verdade (o agente do WhatsApp não passa pelo Zod) |

### Recusas novas ou alteradas (status 422 salvo dito)

| code | field | details | parte | texto |
|---|---|---|---|---|
| `NFE_SEM_ASSINATURA` | `file` | F2a: nenhum. F2b: `{ pode_aceitar: true }` | F2a | "Este arquivo não é o XML original do fornecedor: falta a assinatura da nota, o que acontece quando o XML é remontado por um site de consulta. Peça ao fornecedor o arquivo XML que ele enviou." |
| `NFE_SEM_PROTOCOLO` | `file` | nenhum | existe | fica só para a falta real de `protNFe` (e para forma que não é `nfeProc`/`NFe`/`infNFe`); texto igual ao de hoje |
| `NFE_OUTRO_CNPJ` | `file` | `{ empresas: [{ nome: string, documento: string \| null }] }` | F2a | ver abaixo |
| `NFE_REPETIDA` (409) | `file` no XML; `access_key` na digitada | `{ id }` | existe | a digitada reaproveita a mesma recusa, com o campo `access_key` |

`details.empresas`: só empresas **não arquivadas** da conta, em ordem alfabética de nome; `documento` é o CNPJ sem máscara (14 caracteres) ou `null` quando a empresa não tem CNPJ cadastrado.

Texto de `NFE_OUTRO_CNPJ` (a mensagem carrega a lista, para o painel de um arquivo e para a linha do lote lerem sem montar nada):

- Com empresas: `Esta nota é para o CNPJ 11.222.333/0001-81, que não é de nenhuma empresa desta conta. Empresas da conta: Da Mata Sementes (11.222.333/0001-81), Outra Empresa (sem CNPJ). Se o CNPJ de alguma estiver errado, corrija em Configurações > Empresas.` (até 8 nomes no texto, depois ` e mais N`; `details.empresas` leva todas.)
- Sem empresa nenhuma: `Esta nota é para o CNPJ ..., que não é de nenhuma empresa desta conta. A conta ainda não tem empresa cadastrada: cadastre em Configurações > Empresas.`

### Leitor (F2b)

| símbolo | assinatura |
|---|---|
| `lerNfe(input, opcoes)` | `opcoes: { aceitarAssinaturaNaoOficial?: boolean; aceitarSemAssinatura?: boolean }` |
| retorno `NfeAssinada` | ganha `origem: "xml_assinado" \| "xml_sem_assinatura"` e `natureza_operacao: string \| null` (de `ide/natOp`, até 60 caracteres); `certificado_emissor` passa a `string \| null` (nulo sem assinatura); `assinatura_oficial` é `false` quando `origem` é `xml_sem_assinatura` |
| `NfeLida` | ganha `natureza_operacao: string \| null` |

### Banco (F2b), em `EmporioReceivedInvoice`

| campo | tipo | observação |
|---|---|---|
| `origin` | enum `EmporioReceivedInvoiceOrigin` (`xml_assinado`, `xml_sem_assinatura`, `digitada`), `@default(xml_assinado)`, obrigatório | todas as notas de hoje ficam `xml_assinado` |
| `protocol`, `file_name`, `sha256`, `xml` | `String?` | os quatro exigidos pelo servidor quando `origin` é XML; nulos na `digitada` |
| `operation_nature` | `String?` | `natOp`; nulo nas notas antigas |
| `signature_official` | Boolean (existe) | `false` nas duas origens novas (decisão do plano: o consumidor que lê só esse campo continua do lado seguro) |
| `signature_accepted_by_id` | existe | na `xml_sem_assinatura`, quem aceitou |
| `signature_issuer` | existe | nulo nas duas origens novas |

### Views (F2b)

`NotaResumoView` ganha `origin`. `NotaView` ganha `operation_nature: string | null` e passa `protocol` e `file_name` para `string | null`. Nenhuma view leva `xml` nem `sha256` (como hoje).

### Transportadora e observação (Q519, F2b): todos opcionais

Banco, em `EmporioReceivedInvoice`, todos nuláveis e sem padrão (as notas de hoje ficam nulas):

| campo | tipo | origem do valor |
|---|---|---|
| `carrier_name` | `String?`, até 60 | XML: `transp/transporta/xNome`. Digitada: o corpo |
| `carrier_document` | `String?`, 14 (CNPJ) ou 11 (CPF), só dígitos | XML: `transp/transporta/CNPJ` ou `CPF`. Digitada: o corpo, conferido com `cnpjValido`/`cpfValido` |
| `freight_payer` | enum `EmporioFreightPayer?` | XML: `transp/modFrete`. Digitada: o corpo |
| `additional_info` | `String?`, até 5000 | **só XML**: `infAdic/infAdFisco` e `infAdic/infCpl`, nessa ordem, separados por quebra de linha (como o DANFE imprime). Nula na digitada. Só leitura |
| `notes` | `String?`, até 2000 | anotação livre da Agromax. Digitada: o corpo. Toda nota: editável pela rota abaixo, em qualquer situação |

`enum EmporioFreightPayer { emitente destinatario terceiros proprio_emitente proprio_destinatario sem_frete }`, com `modFrete` 0, 1, 2, 3, 4 e 9. Código fora da tabela ou ausente: `null`, **nunca recusa** (o XML continua lido). Rótulos na tela (`notas-textos.ts`): "Por conta do emitente (CIF)", "Por conta do destinatário (FOB)", "Por conta de terceiros", "Transporte próprio do emitente", "Transporte próprio do destinatário", "Sem frete".

Leitor: `NfeAssinada` e `NfeLida` ganham `transportadora: { nome: string | null; documento: string | null; frete: EmporioFreightPayer | null }` e `informacoes_complementares: string | null`, nos dois modos (assinado e sem assinatura). Documento da transportadora inválido no XML: vira `null`, sem recusa. Texto vazio vira `null`.

Corpo da digitada (`POST .../manual`) ganha, **todos opcionais**: `carrier_name` (string até 60), `carrier_document` (CNPJ ou CPF; com ou sem máscara; inválido recusa 422 no campo `carrier_document`, "Este CNPJ ou CPF não é válido."), `freight_payer` (um dos seis valores do enum), `notes` (string até 2000). Vazio ou só espaço vira `null`.

**Rota nova: `PATCH /api/v1/emporio/received-invoices/[id]`**, corpo `{ notes: string | null }` (até 2000; vazio vira `null`). Action `anotarNotaAction(db, ator, id, input)` em `emporio-notas.ts`. Quem pode: a permissão `notas`. Vale em toda situação (pendente, lançada, descartada). `NOT_FOUND` 404 para nota de outra conta. Histórico `nota.anotar`, resumo `Anotou na NF 123 de Fulano` (ou `Apagou a anotação da NF 123 de Fulano`). Sem guarda do período (não é dinheiro): `semEfeitoNoPeriodo("a anotação não muda compra, estoque nem lançamento")`. Devolve `NotaView`.

Views: `NotaView` ganha `carrier_name`, `carrier_document`, `freight_payer`, `additional_info` e `notes`, todos nuláveis. `NotaResumoView` não muda.

### Nota digitada: `POST /api/v1/emporio/received-invoices/manual` (F2b)

Resposta `201` com `NotaView` (situação `pendente`, `origin: "digitada"`). Quem pode: a permissão `notas` (Dono, Gerente geral, Financeiro), como importar.

| campo do corpo | tipo | obrigatório | regra |
|---|---|---|---|
| `access_key` | string | sim | o servidor normaliza (`normalizarChave`), confere o dígito (`chaveValida`); modelo da chave tem de ser `55` |
| `company_id` | string | sim | empresa da conta, não arquivada, com CNPJ cadastrado (vira `recipient_document`) |
| `supplier_name` | string | só se o CNPJ da chave não é de fornecedor da conta | ignorado quando o fornecedor já existe |
| `emitter_document` | string (CNPJ ou CPF, com ou sem máscara) | **só na nota avulsa** (série da chave de 890 a 899), e lá obrigatório | a chave da nota avulsa leva o CNPJ da Fazenda que emitiu, não o de quem vendeu: o fornecedor sai deste campo. Fora da avulsa, ignorado. Recusa 422 no campo `emitter_document` |
| `issued_on` | `AAAA-MM-DD` | sim | não futura; o mês e o ano têm de bater com o AAMM da chave |
| `operation_nature` | string, até 60 | não | `natOp` impresso na nota |
| `items` | lista, de 1 a 200 | sim | cada item abaixo |
| `freight`, `discount`, `other_expenses` | número em reais, `>= 0` | não (padrão 0) | do cabeçalho; o servidor rateia entre os itens (ver regra de rateio) |
| `total_invoice` | número em reais | não | total impresso na nota, só para **conferir**: se vier e não bater com o calculado, `NFE_TOTAL_DIVERGENTE` |
| `installments` | lista | não | cada parcela abaixo; vazio quer dizer "sem duplicatas" (o Lançar pede à vista ou parcelas, como numa nota sem `cobr`) |

Item de `items`: `code?` (código do produto no fornecedor), `description`, `cfop` (4 dígitos), `unit` (até 6), `quantity` (> 0, até 4 casas), `unit_price` (>= 0, até 10 casas), `amount` (valor do item, >= 0, em reais), `ncm?` (8 dígitos), `ean?`. Parcela: `number?` (padrão "001", "002"...), `due_date` (`AAAA-MM-DD`), `amount` (> 0).

Regras do servidor que o plano fixa:

- **Rateio**: `freight`, `discount` e `other_expenses` do cabeçalho viram `freight`, `discount` e `other` **de cada item**, proporcionais ao `amount` do item, em centavos inteiros, com o resto no último item. Assim o "Lançar" da B2 (`calcularLancamento`, frete da compra, `partes_do_frete`) trata a nota digitada exatamente como a nota por XML, sem regra nova. `total_invoice` gravado = soma dos `amount` + frete + outras - desconto (o servidor calcula; o do cabeçalho do corpo só confere).
- **Código do item** (`supplier_code`, obrigatório no banco e usado no vínculo por fornecedor): o `code` informado, ou, se vazio, `D:` + a descrição em maiúscula, sem espaços repetidos, cortada em 57 caracteres. Nunca o número do item (dois produtos diferentes viram o "item 1" em notas diferentes e o vínculo sugeriria o destino errado).
- **Nota avulsa (achado em 21/12 no XML real do SIARE)**: nas séries 890 a 899 a chave leva o CNPJ do órgão (`avulsa/CNPJ` no XML), e não o do emitente. O leitor (B2, `82fff47d`) compara a chave com `avulsa/CNPJ` quando há o grupo `<avulsa>` e a série é dessa faixa, nos dois modos; o fornecedor continua sendo o `emit`. Na digitada, `montarNotaDigitada` devolve `emitente` (o da chave, ou o `emitter_document` na avulsa) e a B5 usa **esse** campo, nunca `chave.emitente`, para achar ou criar o fornecedor.
- **Emitente** (fora da avulsa): o CNPJ da chave (posições 7 a 20). Se as 14 posições forem `000` + CPF válido e não formarem CNPJ válido, o emitente é CPF (11 dígitos), como o leitor trata a chave de produtor rural.
- **Gravar**: `number` e `series` da chave, `issued_at` = `issued_on` às 12:00 de Brasília (`T12:00:00-03:00`, para a data não mudar no formatador UTC da lista), `authorized_at` e `protocol` nulos, `emitter_name` = nome do fornecedor, `imported_by_id` = quem digitou.
- Campo nomeado nas recusas: `access_key`, `company_id`, `supplier_name`, `issued_on`, `operation_nature`, `items`, `freight`, `discount`, `other_expenses`, `total_invoice`, `installments`. Erro dentro de um item ou parcela sai no campo da lista (`items`, `installments`) com a mensagem começando por `Item 2: ` ou `Parcela 1: ` (o mesmo padrão do `RECUSA_ITENS` da B2).
- Códigos novos: `NFE_TOTAL_DIVERGENTE` (422, `total_invoice`), `NFE_PARCELAS_DIVERGENTES` (422, `installments`: as parcelas não somam o total da nota). Reaproveitados: `CHAVE_INVALIDA` (campo `access_key`), `NFE_MODELO`, `NFE_REPETIDA`, `VALIDATION_ERROR`, `NOT_FOUND`.
- Histórico: ação `nota.digitar`, resumo `Digitou a NF 123 de Fulano (chave ..., a partir da nota impressa)`. Na importação sem assinatura: ação `nota.importar_sem_assinatura`, resumo `Importou a NF 123 de Fulano aceitando o XML sem a assinatura do emitente (chave ..., arquivo <sha256>)`.

### Telas (F2b): textos fixos

- Etiqueta e aviso: `xml_sem_assinatura` mostra o selo **"Não conferida"** (variante `amber`); `digitada` mostra **"Digitada"** (variante `amber`); `xml_assinado` com `signature_official: false` segue **"Assinatura não oficial"**.
- Botão novo em Notas recebidas: **"Lançar nota impressa"** (painel "Lançar nota impressa", envio "Guardar a nota", "Guardando...").
- Aceite no painel de um arquivo e no lote: botão **"Aceitar sem a assinatura"** (um arquivo) e **"Aceitar as N não conferidas"** (lote), com `ConfirmDialog` próprio, separado do aceite das não oficiais.
- Parâmetro de URL que abre o painel da nota impressa já com a chave: `/emporio/compras/notas?digitar=<chave>`.

---

# PARTE A: F2a (sem migração, vai primeiro à produção)

## Review Focus (F2a)

1. **O arquivo remontado por site cai em `NFE_SEM_ASSINATURA`, nunca em `NFE_SEM_PROTOCOLO`**, com e sem o aceite das não oficiais. Nota sem `protNFe` continua em `NFE_SEM_PROTOCOLO`. `NFE_SEM_PROTOCOLO` não pode ficar mais alcançável por falta de `Signature`.
2. **O lote (`m238`, painel de vários arquivos) mostra a recusa nova como linha "Recusada" com a mensagem certa** e não como "Assinatura não oficial": o `linhaDaResposta` só trata `NFE_ASSINATURA_NAO_OFICIAL` como aceitável.
3. **A recusa de CNPJ é legível no painel de um arquivo e no lote.** No lote, 50 arquivos do mesmo CNPJ não podem repetir a lista de empresas 50 vezes.
4. O texto de Compras "Nenhuma nota com esta chave chegou ao escritório." **não muda** (a `m235` e o roteiro `emporio-notas-b3` o travam); a orientação nova é um parágrafo do cliente, abaixo do campo.
5. Nada de `src/lib/actions/` além do `NFE_OUTRO_CNPJ`, nada de rota nova, nada de `prisma/`.

## Ondas da F2a

| onda | tarefas | por quê |
|---|---|---|
| 1 | A1, A2, A3, A4, A5 | arquivos todos disjuntos; A3 e A5 são suíte escrita da spec |
| 2 | A6 | prova viva e textos defasados, depende de tudo |
| 3 | A7 | julgamento independente |

### A1: o leitor distingue "sem assinatura" de "sem protocolo"

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/nfe/ler-nfe.ts`
**Depende-de:** nenhuma
**Spec:** seção 4 (F2a) e N-2

- [ ] Em `lerEstrutura`, separe a contagem de assinaturas das demais conferências. Hoje a linha 149 faz `if (sigs.length !== 1) return semProtocolo();`. Troque por: com `sigs.length === 0`, **e só se** a raiz é `nfeProc` com um `NFe`, um `infNFe` e um `protNFe` válidos e bem posicionados (as conferências das linhas 139 a 144 e 153 já passaram), devolva `NFE_SEM_ASSINATURA`; com `sigs.length > 1`, continue em `NFE_SEM_PROTOCOLO` (a suíte `m225` já trava "dois Signature").
- [ ] Ordem das conferências: forma e raiz primeiro (`NFE_SEM_PROTOCOLO`), depois `protNFe` (um só, filho da raiz), depois a `Signature`. Um XML sem `protNFe` **e** sem `Signature` dá `NFE_SEM_PROTOCOLO` (a falta de protocolo é o defeito mais grave e o texto é o certo).
- [ ] Refatore sem mudar o contrato público: extraia a parte comum para `lerEstruturaBase(xml)` (retorna `{ doc, infNFe, protNFe, signatures: Element[] }` ou a recusa de forma) e deixe `lerEstrutura(xml)` chamando-a e aplicando as regras acima. `lerEstrutura` continua devolvendo `Estrutura` com `signature: Element` (a F2b usa `lerEstruturaBase` direto). Exporte `lerEstruturaBase`. `scripts/_conferir-nfe-real.ts` e as suítes `m225` e `m226` continuam compilando.
- [ ] Nova recusa `semAssinatura()`: `fail("NFE_SEM_ASSINATURA", <texto da tabela da costura 1>, 422, "file")`, sem `details` nesta parte.
- [ ] `lerNfe`: nenhuma mudança (a recusa de `lerEstrutura` já volta pela primeira linha de erro). Confirme que o aceite `aceitarAssinaturaNaoOficial` **não** muda o resultado desta recusa.

**Pronto quando:** `npx tsc --noEmit` limpo; as suítes `m225` e `m226` continuam verdes depois da A3; um XML com `protNFe` e sem `Signature` dá `NFE_SEM_ASSINATURA` com e sem `aceitarAssinaturaNaoOficial`.

### A2: `NFE_OUTRO_CNPJ` lista as empresas da conta

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-notas.ts`
**Depende-de:** nenhuma
**Spec:** Q517

- [ ] No ramo `if (!empresa)` de `importarNotaAction` (perto da linha 463), busque `db.emporioCompany.findMany({ where: { archived_at: null }, select: { name: true, document: true }, orderBy: { name: "asc" } })` (client escopado: o tenant vem dele, nunca de filtro manual).
- [ ] Monte o texto da costura 1 (formate com `formatarDocumento`, já importado; empresa sem CNPJ vira `(sem CNPJ)`; passe de 8 nomes, `e mais N`) e devolva `fail("NFE_OUTRO_CNPJ", texto, 422, "file", { empresas: [{ nome, documento }] })`. `RECUSA_FILE` não leva `details`: use `fail` direto ou estenda `RECUSA_FILE` com o 3º parâmetro opcional, sem mexer nos outros usos.
- [ ] Não mude `NFE_EMPRESA_ARQUIVADA`.

**Pronto quando:** a suíte `m227` (ajustada na A3) vê `details.empresas` com o nome e o CNPJ da empresa do cenário e o texto novo; `tsc` e `check` limpos.

### A3: suítes do leitor e da recusa de CNPJ, escritas da spec

**Agente:** `prova-suite`
**Arquivos:** `scripts/_nfe-de-teste.ts`, `scripts/m225-emporio-nfe-leitura.test.ts`, `scripts/m227-emporio-notas-importar.test.ts`, `scripts/m240-emporio-nfe-sem-assinatura.test.ts` (novo), `package.json` (entrada `test:m240`)
**Depende-de:** nenhuma (escreve da spec; roda verde ao fim da onda)
**Spec:** N-2, Q517, seção 4

- [ ] `scripts/_nfe-de-teste.ts`: acrescente `montarNfeRemontadaXml(op)`: um XML **sintético com a mesma forma do arquivo remontado por site de consulta**, sem `Signature`: `protNFe` **antes** de `NFe` dentro de `nfeProc`; `infNFe` sem atributos `Id` e `versao`, com `<Id>NFe...</Id>` e `<versao>4.00</versao>` como **elementos filhos**; `<avulsa>` e `<infAdic>` antes dos `<det>`; `det` sem atributo `nItem` e com `<nItem>` como elemento; `emit` com CNPJ fictício válido e `<CRT>4</CRT>`; `protNFe` com `nProt`, `chNFe`, `cStat` 100, `dhRecbto` (sem `digVal`, opcional). CNPJs, nomes e números inventados; nenhum valor copiado do arquivo real. Reaproveite `digitoDaChave`/`montarNfeXml` para a chave.
- [ ] `m225`: a linha "sem Signature dá NFE_SEM_PROTOCOLO" passa a esperar `NFE_SEM_ASSINATURA`; acrescente "sem Signature e sem protNFe dá NFE_SEM_PROTOCOLO" e "dois Signature continua NFE_SEM_PROTOCOLO". Prove o sentido contrário: **a suíte tem de reprovar** com a A1 desfeita (anote no relato).
- [ ] `m240` (leitor, sem banco, `process.exit(1)` se falhar): `lerNfe` do XML remontado sintético dá `NFE_SEM_ASSINATURA`, 422, `field: "file"`, **com e sem** `aceitarAssinaturaNaoOficial`; o mesmo XML sem `protNFe` dá `NFE_SEM_PROTOCOLO`; a nota assinada de verdade (`assinarCom`) continua lida; a nota com assinatura fora da ICP continua dando `NFE_ASSINATURA_NAO_OFICIAL` com `pode_aceitar: true`; `details` de `NFE_SEM_ASSINATURA` é `undefined`.
- [ ] `m227` (linha 251 compara o texto exato da recusa de CNPJ): troque para o texto novo e acrescente `details.empresas` (nome e CNPJ sem máscara da empresa do cenário, arquivadas fora da lista), o caso "conta sem empresa" e o caso "empresa sem CNPJ cadastrado".
- [ ] `package.json`: `"test:m240": "tsx scripts/m240-emporio-nfe-sem-assinatura.test.ts"` (o texto impresso cita "Notas recebidas, F2a").

**Pronto quando:** `m225`, `m226`, `m227` e `m240` verdes (as de banco com a URL do Docker inline) depois de A1 e A2; `npm run check` limpo (suíte em disco tem entrada no `package.json`).

### A4: tela: o lote e o painel leem a recusa nova; o Bipar em Compras mostra o caminho

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/compras/notas/_components/lote.ts`, `src/app/(dashboard)/emporio/compras/notas/_components/importar-nota-form.tsx`, `src/app/(dashboard)/emporio/_components/bipar-compra-form.tsx`, `src/app/(dashboard)/emporio/compras/page.tsx`
**Depende-de:** nenhuma (consome o contrato da costura 1)
**Spec:** N-1, N-2, N-5

- [ ] `lote.ts`: `LinhaDoLote` ganha `empresas?: { nome: string; documento: string | null }[]`. `linhaDaResposta`: para `NFE_OUTRO_CNPJ`, devolva `recusada` com a `mensagem` **curta** `Nota para o CNPJ <formatado>, que não é de nenhuma empresa desta conta.` (extraia o trecho até o primeiro ponto final da mensagem do servidor, ou monte do que o servidor devolve; não invente CNPJ) e `empresas` vindas de `details.empresas` (valide o formato: lista de objetos com `nome` string; senão ignore). `NFE_SEM_ASSINATURA` cai no `recusada` padrão com a mensagem do servidor (não crie situação nova nesta parte). Exporte `empresasDoLote(linhas): { nome; documento }[]` (união sem repetir por `documento`+`nome`, na ordem em que aparecem).
- [ ] `importar-nota-form.tsx`, um arquivo: a recusa aparece embaixo do campo `file` (o `err.doServidor(res)` de hoje já faz isso; a mensagem agora carrega a lista). Acrescente, quando o código foi `NFE_OUTRO_CNPJ`, um link "Abrir as empresas" para `/emporio/configuracoes` (a seção Empresas fica nessa página; confirme o âncora lendo `configuracoes/page.tsx`, não invente).
- [ ] `importar-nota-form.tsx`, lote: acima da lista de arquivos, **uma só vez**, um aviso (`bg-atencao-suave text-atencao-tinta`, como os outros) quando `empresasDoLote(linhas).length > 0`: "Estas são as empresas desta conta: <nome (CNPJ)>, ... Se o CNPJ de alguma estiver errado, corrija em Configurações > Empresas." com o mesmo link. `aria-live` não muda.
- [ ] `bipar-compra-form.tsx`: nova prop `podeCuidarDasNotas: boolean`. Quando a busca devolve `code === "NOTA_NAO_ENCONTRADA"`, o `err.doServidor(res)` continua mostrando a frase de Compras no campo (texto **intacto**) e um parágrafo extra (`text-sm text-texto-secundario`), fora do `Field`, diz: com `podeCuidarDasNotas`: `Se a nota ainda não chegou ao Tibé, importe o XML em Compras > Notas recebidas, ou lance a compra à mão em Nova compra.`; sem: `Peça ao escritório para importar o XML desta nota em Notas recebidas.` O parágrafo some ao digitar, ao fechar o painel e em qualquer outra busca (`limpar()` e o `onChange`).
- [ ] `compras/page.tsx`: passe `podeCuidarDasNotas={pode(papel, "notas")}` ao `<BiparCompraForm />`.
- [ ] Não crie rota nem action. Não edite baseline nem `scripts/`.

**Pronto quando:** `tsc`, `lint` e `npm run check` limpos; abrindo o painel de importação no `next dev` com sessão de teste, um XML sem assinatura aparece como "Recusada" com a frase nova, e um XML do CNPJ errado mostra a lista de empresas (a prova viva completa é a A6).

### A5: suíte do lote, escrita do contrato

**Agente:** `prova-suite`
**Arquivos:** `scripts/m238-emporio-notas-em-lote.test.ts`
**Depende-de:** nenhuma (escreve do contrato de `lote.ts`; roda verde depois da A4)
**Spec:** Review Focus 2 e 3

- [ ] Acrescente: `linhaDaResposta("a.xml", { ok: false, code: "NFE_SEM_ASSINATURA", message: ..., field: "file" })` dá `recusada` com a mensagem do servidor, sem `podeAceitar`; **não** entra em `aceitaveis` (prova do lado ausente: some a linha `nao_oficial` e o resultado não muda).
- [ ] `NFE_OUTRO_CNPJ` com `details.empresas` válida dá `recusada` com `empresas` preenchida; com `details` malformado (lista de números, `empresas` ausente) dá `recusada` sem `empresas` e sem exceção; `empresasDoLote` de duas linhas com a mesma empresa devolve uma só, e de lista vazia devolve `[]`.
- [ ] A linha 59 já cobre `NFE_OUTRO_CNPJ` como recusada: mantenha, só complete.

**Pronto quando:** `m238` verde depois da A4; sem banco.

### A6: prova viva, textos defasados e os roteiros da área

**Agente:** `prova-viva`
**Arquivos:** `scripts/navegador/emporio-notas-b1.py`, `scripts/navegador/emporio-notas-b3.py`, `scripts/navegador/emporio-notas-lote.py`, `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx` (só se `textos-defasados` apontar), `scripts/m235-emporio-nota-bipar.test.ts` (só se apontar)
**Depende-de:** A1, A2, A3, A4, A5
**Spec:** Review Focus 1 a 4

- [ ] **Conferência local, sem commitar:** num script temporário fora do repositório (pasta temporária da sessão), rode `lerNfe` sobre o XML real da Valdomi e sobre o do FSist (em `docs/ajustes-21122026/`, fora do git; passe o caminho como argumento) e imprima **só o código de recusa**. Esperado: Valdomi dá `NFE_SEM_ASSINATURA` com e sem o aceite; FSist dá `NFE_ASSINATURA_NAO_OFICIAL` sem aceite e passa com aceite. Se a Valdomi cair em `NFE_SEM_PROTOCOLO`, **pare e relate qual conferência da `lerEstrutura` disparou** (a forma fora do leiaute pode ter outra falha antes da assinatura): isso muda a A1. Não cole conteúdo do XML real em arquivo versionado nem no relato.
- [ ] `npm run textos-defasados`: corrija roteiros e suítes para a tela atual (confirme na spec que a mudança foi intencional). O texto do Manual em `partes-tarefa-1.tsx` linha 439 cita "um XML baixado de site": só ajuste se o achado apontar.
- [ ] Roteiro `emporio-notas-b3.py`: acrescente o passo do Bipar em Compras sem nota: a frase de Compras continua e o parágrafo do caminho aparece (para quem tem `notas`) e a variante para quem não tem (Vendedor da loja). **Prove nos dois sentidos**: com a prop desfeita o passo reprova.
- [ ] Roteiro `emporio-notas-lote.py`: um arquivo sem assinatura no lote vira "Recusada" com a frase nova; um arquivo de CNPJ de outra empresa mostra o aviso das empresas uma vez só. `emporio-notas-b1.py`: o passo de `NFE_OUTRO_CNPJ` espera a lista.
- [ ] Rode **todos** os roteiros `emporio-notas-*` com o cenário limpo antes de cada um (um por vez, num Chrome só de testes: `npm run navegador -- <roteiro>`; `next dev` com `--disable-source-maps`). Quem estiver vermelho por motivo anterior à entrega entra no relato com a causa.
- [ ] Feche toda aba aberta para prova.

**Pronto quando:** `textos-defasados` sem achado em roteiro ou suíte; os quatro roteiros verdes; a conferência local registrada em uma linha (códigos, sem conteúdo).

### A7: juiz da F2a

**Agente:** `prova-juiz` (opus)
**Arquivos:** nenhum (só leitura)
**Depende-de:** A6
**Spec:** os cinco itens do Review Focus da F2a

- [ ] Despache sobre o range de commits da F2a, sem o relato dos implementadores, com a rubrica: (1) `NFE_SEM_ASSINATURA` vs `NFE_SEM_PROTOCOLO` nos quatro casos; (2) lote e painel; (3) `details.empresas` sem arquivadas e sem vazar dado de outra conta (a consulta usa o client escopado); (4) a frase de Compras intacta; (5) nenhuma regra de negócio na rota nem na tela; (6) nenhum XML real nem CNPJ real no diff (grep dos CNPJs das lojas e dos nomes das notas reais, que estão no material fora do git, em `docs/ajustes-21122026/`).
- [ ] Achado crítico ou alto volta como tarefa corretiva antes de pedir o merge.

> **Mudança de 21/12/2026:** o usuário decidiu fazer a F2b na mesma branch, sem esperar a F2a ir à produção; as duas sobem juntas. Por isso a **A6 entra na B13** (os passos da A6 sobre os roteiros `b1`, `b3` e `lote` e a orientação do Bipar viram itens da B13) e a **A7 entra na B14** (a rubrica da A7 vira parte da do juiz, sobre o range inteiro da branch). Nenhuma das duas roda sozinha.

**Pronto quando:** veredito sem pendência crítica. **Depois: handoff atualizado, e o usuário autoriza merge e deploy da F2a** (sem migração, nada a aplicar no Neon). A F2b só começa depois do deploy confirmado (ou, se o usuário preferir, continua na mesma branch sem esperar; decisão dele).

---

# PARTE B: F2b (com migração)

⚠️ **Invariante 3:** a migração entra no Neon (URL Direct, sem `-pooler`) **antes** do push que sobe o código, com autorização do usuário na conversa, a cada vez. Confira com `npx prisma migrate status` apontando para o Neon (leitura é livre; escrever é autorizado).

## Review Focus (F2b)

1. **Quem lê `xml`, `sha256`, `protocol` ou `file_name` assumindo que não são nulos.** Hoje: a `NotaView` (`protocol`, `file_name`), a ficha `[id]/page.tsx` (linhas "Autorização" e "Arquivo"), o `sha()` do Histórico (`?? ""`, que deixaria "arquivo )" em notas digitadas), os resumos de descartar, voltar e lançar, e os cenários e suítes que criam nota direto no banco. Conferido: `acharCompleta` já omite `xml`, nenhum consumidor de `received_invoice` existe fora de `emporio-notas.ts`.
2. **O caminho sem assinatura não pode enfraquecer o assinado.** Os atalhos (`Id` e `nItem` como elemento, `digVal` ausente) valem só quando a origem é `xml_sem_assinatura`; o XML assinado continua exigindo atributo, `digVal` igual ao digest e certificado.
3. **O aceite só vale com `true` de verdade**, e só entra `xml_sem_assinatura` se `protNFe` tem chave igual à do `infNFe` e `cStat` 100 ou 150. Sem `protNFe`, nem com o aceite.
4. **Nota digitada = mesma regra de lançar.** Nenhuma regra de cálculo, vínculo ou destino duplicada: a digitada entra pendente e o `lancarNotaAction` não muda de comportamento (só os campos nulos).
5. **Chave única na conta** vale entre as três origens (a digitada trava o XML do mesmo documento depois: ver "Ambiguidades").
6. **Isolamento**: a rota nova com duas contas, a empresa e o fornecedor de outra conta nunca aparecem, `tenant_id` nunca no corpo.
7. **A frase "não conferida" aparece na lista, na ficha e no lote**, e a digitada tem o aviso próprio.
8. O Bipar em Compras: quem **não** tem a permissão `notas` não vê o botão, só a orientação de pedir.

## Ondas da F2b

| onda | tarefas |
|---|---|
| 1 | B1, B2, B4, B7 |
| 2 | B3 |
| 3 | B5 |
| 4 | B6 |
| 5 | B8 |
| 6 | B9, B12 |
| 7 | B10 |
| 8 | B11 |
| 9 | B13 |
| 10 | B14 |

### B1: schema e migração

**Agente:** `servidor-dados`
**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/<timestamp>_notas_origem_e_digitada/migration.sql`
**Depende-de:** nenhuma
**Spec:** seção 4 (F2b), tabela "Banco" da costura 1

- [ ] No `schema.prisma` (model `EmporioReceivedInvoice`, perto da linha 1166): `enum EmporioReceivedInvoiceOrigin { xml_assinado xml_sem_assinatura digitada }`; `origin EmporioReceivedInvoiceOrigin @default(xml_assinado)`; `protocol`, `file_name`, `sha256`, `xml` viram `String?`; `operation_nature String?`; os cinco campos da Q519 (`carrier_name`, `carrier_document`, `additional_info`, `notes` como `String?`, e `freight_payer EmporioFreightPayer?` com o enum novo), todos nuláveis e sem padrão. Atualize os comentários (`/// O XML como veio do fornecedor (Q489), nulo na nota digitada.`). Sem índice novo: a lista não filtra por origem.
- [ ] Gere o SQL com a URL do Docker **inline**: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`. **Apague do SQL os dois `DROP INDEX` dos índices parciais** (`WhatsAppProviderConfig_one_active`, `AnimalBatch_tenant_ear_tag_key`). O esperado é só: dois `CREATE TYPE`, `ALTER COLUMN ... DROP NOT NULL` nos quatro campos, `ADD COLUMN "origin" ... NOT NULL DEFAULT 'xml_assinado'`, e `ADD COLUMN` nulável para `operation_nature` e os cinco da Q519.
- [ ] Salve em `prisma/migrations/<timestamp>_notas_origem_e_digitada/migration.sql` (timestamp maior que o da última pasta) e aplique no Docker: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" npm run db:deploy`. Rode `npx prisma generate` (confira se `src/generated/prisma` é versionado; se for, ele entra no mesmo commit).
- [ ] Sem `CHECK` no banco para "origem XML exige os quatro campos": o servidor garante (B3 e B5) e a suíte B7 trava. (Ver "Ambiguidades": o `CHECK` não é representável no `schema.prisma` e o `test:drift` pode reclamar.)
- [ ] **Não** rode nada contra o Neon.

**Pronto quando:** `npm run test:drift` verde, `npm run check` limpo, `npx prisma migrate status` (local) sem pendência, `npm run test:isolation` verde, e as notas que já existem no banco local continuam com `origin = 'xml_assinado'`.

### B2: o leitor aceita o XML sem assinatura, quando mandado

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/nfe/ler-nfe.ts`
**Depende-de:** A1 (da F2a, já na branch)
**Spec:** Q512

- [ ] **Antes de codificar, confira a forma real, sem commitar:** num script temporário fora do repositório, carregue o XML da Valdomi (`docs/ajustes-21122026/`, caminho por argumento) com `lerEstruturaBase` e imprima só a **forma** (nomes de elemento e profundidade de `nfeProc`, `protNFe`, `NFe`, `infNFe`, `ide`, `emit`, `dest`, `det`, `total`; nunca valores). Ajuste os atalhos abaixo ao que a forma real exigir, e relate qualquer desvio além dos listados na spec (por exemplo `dest` sem `CNPJ`, `ide` sem `tpEmis`, `dhEmi` fora do formato).
- [ ] `lerNfe(input, { aceitarAssinaturaNaoOficial, aceitarSemAssinatura })`: se `lerEstrutura` recusa por `NFE_SEM_ASSINATURA` **e** `aceitarSemAssinatura === true`, siga o caminho novo; sem o aceite, devolva a recusa agora **com** `details: { pode_aceitar: true }` (altere o `semAssinatura()` da A1; a `m240` muda junto, ver B7).
- [ ] Caminho sem assinatura: use `lerEstruturaBase` (exatamente um `infNFe`, um `protNFe`, zero `Signature` filha de `NFe`). Os dados saem do próprio documento (não há trecho assinado), por `extrairNfe(infNFe, protNFe, null)`.
- [ ] `extrair`/`extrairNfe`: o 3º parâmetro vira `digestDaAssinatura: string | null`. Com `null` (modo sem assinatura): (a) o `Id` vem do atributo `Id` **ou**, se faltar, do elemento filho `<Id>` do `infNFe`; (b) o `nItem` do `det` vem do atributo **ou**, se faltar, do elemento `<nItem>`; (c) **não** compare `digVal`; (d) continuam exigidos: `chNFe` do protocolo **igual** à chave do `infNFe`, `cStat` 100 ou 150, `nProt`, `tpAmb` 1, modelo 55, chave com dígito válido e **conferida contra os campos** (a conferência `confere` das linhas 305 a 315, intacta). Com digest informado (modo assinado) nada disso muda: `Id` e `nItem` só como atributo, `digVal` obrigatório e igual.
- [ ] Leia `ide/natOp` (opcional, `ou(texto(ide, "natOp"), 60)`) em **os dois modos** e devolva em `natureza_operacao` (a F2b grava o `natOp` das notas assinadas daqui em diante).
- [ ] Q519, nos dois modos: leia `transp/modFrete`, `transp/transporta/xNome` e `CNPJ` ou `CPF` em `transportadora`, e `infAdic/infAdFisco` mais `infAdic/infCpl` em `informacoes_complementares` (regras da costura 1). **Nada disso recusa**: ausente, vazio, código desconhecido ou documento inválido viram `null`.
- [ ] Resultado: `origem: "xml_sem_assinatura"`, `assinatura_oficial: false`, `certificado_emissor: null`. No modo assinado: `origem: "xml_assinado"`.
- [ ] Atualize o tipo `NfeAssinada` e quem o consome compila (B3 trata o `null`).

**Pronto quando:** `tsc` limpo nos arquivos do leitor; `m225`/`m226`/`m227`/`m231` ainda verdes; a suíte B7 `m240` (extensão) verde.

### B3: importar com o aceite, gravar origem e natureza, nulos tratados

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-notas.ts`
**Depende-de:** B1, B2
**Spec:** Q512, Review Focus 1 e 3

- [ ] `importarNotaAction`: `input.aceitar_sem_assinatura` (só `=== true`) vai a `lerNfe` como `aceitarSemAssinatura`. Grave `origin: nfe.origem`, `operation_nature: nfe.natureza_operacao`, os campos da transportadora e `additional_info` (Q519; `notes` fica nulo na importação), e na origem sem assinatura: `signature_official: false`, `signature_issuer: null`, `signature_accepted_by_id: ator.id`. Os campos `protocol`, `file_name`, `sha256`, `xml` continuam sempre preenchidos nas duas origens XML.
- [ ] Histórico: ação `nota.importar_sem_assinatura` com o resumo da costura 1; as outras duas ações não mudam. Recusa por `NFE_SEM_ASSINATURA` não vai ao Histórico (como as demais recusas de forma).
- [ ] **Extraia o que a nota digitada reaproveita**, sem mudar comportamento (a `m227` e a `m231` provam): `acharOuCriarFornecedor(tx, ator, dados)` (o bloco das linhas 475 a 502: acha por CNPJ, inclusive arquivado, ou cria `kind: "externo"` e grava `fornecedor.cadastrar` no Histórico) e `gravarNotaNaTx(tx, ator, dados)` (a criação da nota, dos itens, das parcelas e do registro no Histórico). Exporte também `viewDe`, `acharCompleta`, `RecusaDaNota`, `ehUnico`, `reais`. `recusaDeRepetida(db, chave, campo = "file")` ganha o parâmetro de campo.
- [ ] Views: `NotaResumoView.origin`; `SELECT_DA_LISTA` e `NotaDaLista` ganham `origin: true`; `NotaView.protocol: string | null`, `file_name: string | null`, `operation_nature: string | null`; `viewResumo` e `viewCompleta` preenchem (`x.protocol`, `x.file_name` podem ser nulos agora).
- [ ] `sha()` devolve `string | null` e um helper `trechoDoArquivo(hash)` devolve `, arquivo ${hash}` ou `""`. Troque nos resumos de `descartarNotaAction`, `voltarNotaParaPendenteAction` e `lancarNotaAction` (o texto de hoje para nota por XML **não muda um caractere**; a suíte `m233` e a `m227` provam). `buscarNotaPelaChaveAction` e `buscarCompraPelaChaveAction`: sem mudança.
- [ ] `lancarNotaAction`: nenhuma regra muda. Confirme, lendo, que ela não usa `xml`, `sha256` nem `protocol` (só o `sha()` do Histórico).
- [ ] **`anotarNotaAction` (Q519)**, conforme a costura 1: permissão `notas`, qualquer situação, `notes` normalizado (aparado; vazio vira `null`; mais de 2000 caracteres recusa 422 no campo `notes`, "A anotação passa de 2000 caracteres."), Histórico `nota.anotar`, `semEfeitoNoPeriodo` com o motivo. A `NotaView` ganha os cinco campos da Q519.

**Pronto quando:** `tsc`, `lint`, `check` limpos; `m227`, `m231`, `m233`, `m235` verdes (com a URL do Docker inline); import por XML assinado idêntico ao de antes (a única diferença visível é `origin` e `operation_nature` nas views).

### B4: a lógica pura da nota digitada

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/nfe/digitada.ts` (novo)
**Depende-de:** nenhuma
**Spec:** Q515, regras do servidor da costura 1

Módulo sem banco e **sem import de servidor** (a tela o usa no navegador: só `chave.ts` e `@/lib/contatos/cadastro`, confirme que este último é puro; se não for, copie as três funções de CNPJ/CPF para cá em vez de importar).

- [ ] `lerChaveDigitada(entrada: string): ActionResult<{ chave: string; uf_codigo: string; aamm: string; emitente: { documento: string; tipo: "cnpj" | "cpf" }; modelo: string; serie: number; numero: number }>`: `normalizarChave`, `chaveValida` (`CHAVE_INVALIDA`, campo `access_key`, "Este código não é uma chave de NF-e."), modelo `55` (`NFE_MODELO`, campo `access_key`), emitente CNPJ (14, `cnpjValido`) ou CPF (as 14 posições = `000` + CPF válido que não forma CNPJ válido), `serie`/`numero` numéricos.
- [ ] `ufDaChave(codigo: string): string | null`: tabela dos códigos de UF do IBGE (11 RO ... 53 DF) para a tela mostrar "Minas Gerais" ao lado da chave; desconhecido devolve `null`.
- [ ] `ratear(totalCent: number, pesosCent: number[]): number[]`: proporcional, em centavos inteiros, resto no último, soma exata; pesos todos zero rateia por igual.
- [ ] `montarNotaDigitada(entrada, hojeIso: string): ActionResult<NotaDigitadaPronta>`: valida e normaliza `items`, `freight`, `discount`, `other_expenses`, `total_invoice`, `installments`, `issued_on` (data de calendário, não futura, AAMM igual ao da chave) e os quatro opcionais da Q519 (`carrier_name`, `carrier_document`, `freight_payer`, `notes`: ausentes ou vazios viram `null`, nunca recusa por falta) conforme a costura 1, com os campos e textos de recusa dela. Devolve centavos, itens já com `freight`/`discount`/`other` rateados e `supplier_code` resolvido (`D:` + descrição normalizada), `total_invoice_cent` calculado, e as parcelas. Confere `NFE_TOTAL_DIVERGENTE` (se `total_invoice` veio) e `NFE_PARCELAS_DIVERGENTES` (a soma das parcelas, se houver, é igual ao total).
- [ ] Sem `any`; retornos públicos tipados.

**Pronto quando:** `m241` (B7) verde, sem banco.

### B5: a action da nota digitada

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-notas-digitada.ts` (novo)
**Depende-de:** B3, B4
**Spec:** Q515

- [ ] `digitarNotaAction(db, ator, input)`: `exigir(db, ator, "notas", "cuidar das notas recebidas")`; `semEfeitoNoPeriodo("digitar guarda a nota como pendente: não cria compra, estoque nem lançamento")`; `lerChaveDigitada` + `montarNotaDigitada`; empresa por `company_id` (`NOT_FOUND` 404 campo `company_id`; arquivada: 422 `company_id`; sem CNPJ cadastrado: 422 `company_id` "Cadastre o CNPJ da empresa em Configurações > Empresas para lançar notas dela.").
- [ ] Transação serializável (`runSerializableTenantTransaction`, como `importarNotaAction`): `recusaDeRepetida(tx, chave, "access_key")`; fornecedor por `acharOuCriarFornecedor` com o CNPJ/CPF da chave e `supplier_name` (se o fornecedor não existe e o nome veio vazio: 422 `supplier_name` "Informe o nome do fornecedor: este CNPJ ainda não está em Fornecedores."); `gravarNotaNaTx` com `origin: "digitada"`, `signature_official: false`, `protocol/file_name/sha256/xml/authorized_at` nulos, `emitter_name` = nome do fornecedor, `recipient_document` = CNPJ da empresa, totais calculados, itens e parcelas da B4, a transportadora e `notes` da B4, `additional_info` nulo. Histórico `nota.digitar`.
- [ ] Trate o conflito como o `importarNotaAction` (`isSerializableConflict`/`ehUnico`, segunda volta quando o fornecedor novo bate na unique do CNPJ): sem inventar tratamento a mais.
- [ ] Devolve `NotaView` pela `acharCompleta` + `viewDe` exportadas na B3.
- [ ] **Sem rate limit de certificado** (não há leitura de assinatura): não use `registrarFalha("emporio-nfe", ...)`.

**Pronto quando:** `tsc`, `check` limpos; `m242` (B7) verde na parte da action.

### B6: as rotas e o `/docs/api`

**Agente:** `servidor-acao`
**Arquivos:** `src/app/api/v1/emporio/received-invoices/route.ts`, `src/app/api/v1/emporio/received-invoices/manual/route.ts` (novo), `src/app/api/v1/emporio/received-invoices/[id]/route.ts` (ganha o `PATCH`), `src/app/(public)/docs/api/endpoints.ts`
**Depende-de:** B3, B5
**Spec:** costura 1

- [ ] `route.ts`: o `schema` ganha `aceitar_sem_assinatura: z.boolean({ error: "Use verdadeiro ou falso." }).optional()`; atualize o comentário do cabeçalho. Nada mais muda (o teto de 2 MB e a leitura do corpo ficam).
- [ ] `manual/route.ts`: `POST`, `withApi`, `guardEmporio("write")`, `readJson`/corpo pequeno (teto de 200 KB, a nota digitada é pequena), Zod com **mensagem escrita no schema** para cada campo (português, o campo no `path`), `apiErroDeZod` na recusa, `respostaDaAction(await digitarNotaAction(g.db, g.user, parsed.data), 201)`. `tenant_id` nunca no schema. Cabeçalho comentando o contrato e "Quem pode: Dono, Gerente geral e Financeiro".
- [ ] `endpoints.ts`: entrada nova de `POST /api/v1/emporio/received-invoices/manual` (todos os campos da costura 1, os códigos de erro e o exemplo) e a entrada do `POST /received-invoices` com `aceitar_sem_assinatura`, o `NFE_SEM_ASSINATURA` (com `details.pode_aceitar`) e o `details.empresas` do `NFE_OUTRO_CNPJ`; as views ganham `origin`, `operation_nature`, `protocol` e `file_name` nuláveis. Atualize também a entrada do `by-key` se ela citar campos da view.
- [ ] `manual/route.ts` aceita os quatro opcionais da Q519 (`.optional()` e `.nullable()`, mensagem em português no schema; `freight_payer` como `z.enum` dos seis valores).
- [ ] `[id]/route.ts`: `PATCH` com `guardEmporio("write")`, corpo `{ notes: string | null }` com mensagem no schema, `apiErroDeZod`, `respostaDaAction(await anotarNotaAction(...))`. O `GET` não muda.
- [ ] `endpoints.ts`: também o `PATCH /received-invoices/{id}`, e os cinco campos da Q519 na `NotaView`.
- [ ] A ordem das rotas estáticas (`manual`, `by-key`) e do `[id]` não conflita: confira abrindo `POST .../manual` pelo handler na suíte B7.

**Pronto quando:** `npm run test:docs-api` verde; `tsc`/`lint`/`check` limpos; `m242` verde na parte da rota.

### B7: suítes escritas da spec (leitor, digitada, banco e isolamento)

**Agente:** `prova-suite`
**Arquivos:** `scripts/m240-emporio-nfe-sem-assinatura.test.ts`, `scripts/m241-emporio-nota-digitada-pura.test.ts` (novo), `scripts/m242-emporio-nota-digitada-e-origem.test.ts` (novo), `package.json` (entradas `test:m241` e `test:m242`)
**Depende-de:** nenhuma (escreve da spec e do contrato; roda verde ao fim da onda de cada tarefa que ela cobre)
**Spec:** Q512, Q515, Review Focus 1 a 6

- [ ] **`m240` (extensão, sem banco), nos dois sentidos:** XML remontado sintético (da A3) **com** `aceitarSemAssinatura: true` é lido: `origem` `xml_sem_assinatura`, `assinatura_oficial` `false`, `certificado_emissor` `null`, os itens (com `nItem` elemento), os totais e o `natOp` batem com o que foi montado. **Sem** o aceite: `NFE_SEM_ASSINATURA` com `details.pode_aceitar === true`. Recusas **mesmo com o aceite**: sem `protNFe` (`NFE_SEM_PROTOCOLO`); `chNFe` do protocolo diferente da chave (`NFE_PROTOCOLO_OUTRA`); `cStat` 110 (`NFE_NAO_AUTORIZADA`); chave que não confere com os campos (`NFE_CHAVE`); homologação; modelo 65. **Prove o lado ausente:** a mesma deformação de forma (`Id` como elemento, `nItem` como elemento) **num XML com `Signature`** continua recusada (o atalho não vale no modo assinado). O aceite das não oficiais **não** libera o XML sem assinatura, e o inverso também.
- [ ] **`m241` (sem banco):** `lerChaveDigitada` (chave boa; dígito errado; modelo 65; CNPJ alfanumérico; chave de CPF), `ufDaChave`, `ratear` (soma exata, resto no último, pesos zero), `montarNotaDigitada` (rateio de frete, desconto e outras entre 3 itens, total calculado, `NFE_TOTAL_DIVERGENTE`, `NFE_PARCELAS_DIVERGENTES`, data futura, AAMM diferente, `supplier_code` derivado igual para a mesma descrição em caixa diferente e diferente para descrições diferentes).
- [ ] **`m242` (banco, duas contas, rota chamada direto com `Request` construído):** (1) importar o remontado **sem** aceite: 422 `NFE_SEM_ASSINATURA` e nada gravado; **com** `aceitar_sem_assinatura: true`: 201, `origin: "xml_sem_assinatura"`, `signature_official: false`, `signature_accepted_by` é o ator, Histórico `nota.importar_sem_assinatura` com o `sha256`, `xml` guardado; o mesmo arquivo de novo: 409 `NFE_REPETIDA`; com `aceitar_sem_assinatura: "true"` (string): continua recusado. (2) `natOp` gravado também na nota assinada. (3) **digitada**: criação completa (fornecedor existente por CNPJ, fornecedor novo com `supplier_name`, fornecedor novo sem nome recusa `supplier_name`), `origin: "digitada"`, `protocol`/`file_name` nulos nas views, itens com rateio, parcelas gravadas, chave repetida 409 no campo `access_key` (inclusive contra uma nota importada por XML), empresa arquivada, empresa sem CNPJ, empresa de **outra conta** (404, nunca vaza), fornecedor de outra conta com o mesmo CNPJ não é reaproveitado. (4) **Seguir pelo Lançar**: a nota digitada lançada por `lancarNotaAction` gera a compra e a conta como a nota por XML equivalente (mesmos valores: monte as duas com os mesmos itens e compare compra e contas) e o Histórico do lançar não traz "arquivo )". (5) **Papéis**: Vendedor da loja e Caixa recebem 403 na rota nova; Financeiro, Gerente geral e Dono passam. (6) **Isolamento**: a conta B não lê, não descarta e não lança a nota digitada da conta A. (7) O corpo com `tenant_id` extra é ignorado (não aparece na nota). (8) Notas antigas (`origin` padrão) continuam `xml_assinado` com `xml`, `sha256`, `protocol` e `file_name` preenchidos. (9) **Q519**: a nota digitada **sem** nenhum dos quatro opcionais é guardada (prova de que não são obrigatórios); com eles, gravados; `carrier_document` inválido recusa no campo; `freight_payer` fora do enum recusa. O XML sintético com `transp` e `infAdic` grava transportadora, frete e `additional_info`; sem esses blocos, grava nulos e não recusa. `PATCH` grava, troca e apaga a anotação em nota pendente, lançada e descartada, grava `nota.anotar` no Histórico; Vendedor da loja recebe 403; a conta B recebe 404 na nota da conta A; mais de 2000 caracteres recusa no campo `notes`.
- [ ] `m240` também: o leitor devolve `transportadora` e `informacoes_complementares` nos dois modos, e `modFrete` desconhecido ou CNPJ inválido da transportadora viram `null` sem recusa. `m241`: os quatro opcionais ausentes não recusam.
- [ ] `package.json`: `test:m241` e `test:m242` com texto impresso citando "Notas recebidas, F2b".
- [ ] Quebre a trava de propósito e **veja falhar** antes de dar por feita: troque `origin` por `xml_assinado` na gravação do remontado (a `m242` reprova) e remova a conferência de `chNFe` no caminho sem assinatura (a `m240` reprova). Registre no relato.

**Pronto quando:** as três suítes existem, estão em `package.json`, e ficam verdes ao fim da onda 4 (B6). `npm run check` limpo.

### B8: tela do aceite e do lote (não conferida)

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/compras/notas/_components/lote.ts`, `src/app/(dashboard)/emporio/compras/notas/_components/importar-nota-form.tsx`, `src/app/(dashboard)/emporio/compras/notas/_components/notas-textos.ts`
**Depende-de:** B6
**Spec:** Q512, Review Focus 7

- [ ] `notas-textos.ts`: exporte os textos fixos da costura 1: o rótulo "Não conferida", o "Digitada", o texto do aviso da ficha para cada origem (ver B9), os textos do aceite e os seis rótulos de `freight_payer` da Q519 (`ROTULO_DO_FRETE`).
- [ ] `lote.ts`: `SituacaoDoArquivo` ganha `nao_conferida`; `linhaDaResposta` mapeia `NFE_SEM_ASSINATURA` com `details.pode_aceitar === true` para `nao_conferida` com `podeAceitar: true` (sem `pode_aceitar`, continua `recusada`, o comportamento da F2a); `aceitaveis` continua só das `nao_oficial`; nova `aceitaveisSemAssinatura(linhas)`; `resumoDoLote` ganha "N não conferida(s)" na ordem depois de "com assinatura não oficial".
- [ ] `importar-nota-form.tsx`: um arquivo: `podeAceitarSemAssinatura` (de `NFE_SEM_ASSINATURA` + `pode_aceitar`) abre o bloco `bg-atencao-suave` com o texto "Este XML foi remontado por um site de consulta e não traz a assinatura do fornecedor. O Tibé confere a chave e o protocolo da Receita, mas não consegue provar que o arquivo não foi alterado. Se você confia nele, pode aceitar mesmo assim." e o `ConfirmDialog` do aceite (título "Aceitar nota sem a assinatura do fornecedor?", descrição da costura 1) que reenvia com `aceitar_sem_assinatura: true`. `enviar(modo)` e `enviarArquivo(i, modo, texto)` trocam o booleano `aceitar` por `modo: "nao_oficial" | "sem_assinatura" | null`; o corpo leva o campo certo. Lote: `ETIQUETAS` ganha `nao_conferida` ("Não conferida", classes de aviso), botão **"Aceitar as N não conferidas"** com `ConfirmDialog` que lista os nomes dos arquivos, e `aceitarSemAssinatura()` irmão do `aceitarAsNaoOficiais()`, com a fase `"aceitando"` e o mesmo `Parar`.
- [ ] Limpe os dois estados `podeAceitar*` nos mesmos pontos em que o atual é limpo (fechar, trocar arquivos, novo lote).
- [ ] O rótulo do campo continua "Arquivo XML da nota" e a dica do campo ganha "XML remontado por site de consulta entra como nota não conferida."

**Pronto quando:** `tsc`, `lint`, `check` limpos; `m238` (ajustada na B12) verde; no `next dev`, o XML remontado mostra o bloco do aceite e o aceite abre a nota.

### B9: tela da lista, da ficha e do painel "Lançar nota impressa"

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/compras/notas/page.tsx`, `src/app/(dashboard)/emporio/compras/notas/[id]/page.tsx`, `src/app/(dashboard)/emporio/compras/notas/_components/nota-digitada-form.tsx` (novo), `src/app/(dashboard)/emporio/compras/notas/_components/anotacao-da-nota-form.tsx` (novo)
**Depende-de:** B8
**Spec:** Q512, Q515

- [ ] **Lista** (`notas/page.tsx`): ao lado de `Bipar` e `Importar XML`, o `NotaDigitadaForm` ("Lançar nota impressa"). Selos: `origin === "xml_sem_assinatura"` mostra "Não conferida" (`Badge variant="amber"`), `digitada` mostra "Digitada", e o selo "Assinatura não oficial" só quando `origin === "xml_assinado" && !signature_official`. Leia o parâmetro `digitar` da URL, normalize (`normalizarChave`) e passe ao formulário só se for chave válida (`chaveValida`); o formulário abre sozinho com ela (padrão `abrirAoEntrar` do `CompraForm`). Carregue `empresas` (`db.emporioCompany.findMany`, não arquivadas, com CNPJ) para o select. Atualize `ajuda` e o texto do estado vazio para citar "Lançar nota impressa". O `AVISO_DO_CANCELAMENTO` não muda.
- [ ] **Ficha** (`[id]/page.tsx`): selo da origem, no lugar do atual; aviso por origem: `xml_sem_assinatura`: "Esta nota entrou sem a assinatura do fornecedor: o XML foi remontado por um site de consulta. O Tibé conferiu a chave e o protocolo da Receita, mas não consegue provar que o arquivo não foi alterado. Quem aceitou a nota assim foi <nome>."; `digitada`: "Esta nota foi digitada a partir da nota impressa. O Tibé não a conferiu com o XML da Receita: confira os valores com o DANFE antes de lançar."; o aviso de `xml_assinado` não oficial continua. Na `dl`: a linha **Autorização** só quando `protocol` existe; a linha **Arquivo** só quando `file_name` existe; "Importada por" vira "Digitada por" na digitada; nova linha **Natureza da operação** quando `operation_nature` existe.
- [ ] **Painel `NotaDigitadaForm`** (client, `FormSheet`, `ORDEM` na ordem visual: `access_key`, `company_id`, `supplier_name`, `issued_on`, `operation_nature`, `items`, `freight`, `discount`, `other_expenses`, `total_invoice`, `installments`; todos com `<Field error=...>`): chave (bipar ou digitar; ao ter 44 caracteres válidos mostra, só leitura, o CNPJ do emitente formatado, "Nota nº X, série Y", a UF e o mês, calculados no navegador por `lerChaveDigitada`/`ufDaChave`, nunca confiados ao servidor); empresa (Select do kit); nome do fornecedor (dica: "Se o CNPJ já está em Fornecedores, o nome cadastrado é usado."); data de emissão; natureza da operação; **itens** em lista de linhas (descrição, CFOP, unidade, quantidade, valor unitário, valor; código opcional numa linha recolhida; `MoneyInput` para dinheiro, `Input` texto com `lerNumeroBr` para a quantidade; valor do item sugerido por quantidade vezes unitário enquanto o usuário não o editou; botão "Adicionar item" e remover com confirmação quando há mais de um); frete, desconto e outras despesas (`MoneyInput`); total conferido ("Total impresso na nota (para conferir)", opcional) e o **total calculado** ao vivo; **parcelas** em lista (número opcional, vencimento, valor). Sem `<input type="number">`, sem cor crua, ids com `prefixoDeId`. Envia para `POST /api/v1/emporio/received-invoices/manual`; sucesso: `aviso.sucesso("Nota guardada.")` e `router.push` para a ficha; `NFE_REPETIDA` mostra "Abrir a nota" (como o painel de importar).
- [ ] **Q519 no painel da digitada**: depois das parcelas, um bloco "Transporte e anotação" com nome da transportadora, CNPJ ou CPF, "Frete por conta de" (Select com os seis rótulos e a opção vazia) e "Anotação" (textarea do kit). **Nenhum obrigatório**: sem asterisco, sem "(obrigatório)", e o envio passa com os quatro vazios. Entram no `ORDEM` depois de `installments`: `carrier_name`, `carrier_document`, `freight_payer`, `notes`, cada um com `<Field error=...>`.
- [ ] **Q519 na ficha**: na `dl`, as linhas **Transportadora** (nome e documento formatado) e **Frete** (rótulo) só quando há valor. Bloco **"Informações da nota"** (texto da `additional_info`, `whitespace-pre-line`, só leitura) só quando existe. Bloco **"Anotação"** em toda nota, com o texto ou "Sem anotação.", e, para quem tem a permissão `notas`, o `AnotacaoDaNotaForm` (botão "Editar anotação", painel com a textarea, envio "Guardar a anotação", `PATCH`; o campo `notes` no `ORDEM`; `router.refresh()` no sucesso). Vale em pendente, lançada e descartada.
- [ ] Recusa de item ou parcela aparece embaixo da lista (campo `items` ou `installments`) com o foco nela.
- [ ] Mobile: o painel rola, as linhas de item quebram em duas colunas abaixo de `sm`.

**Pronto quando:** `tsc`, `lint`, `check` (incluindo as conferências 10, 14, 15, 19 e 20) limpos; no `next dev`, abrir com `?digitar=<chave>` abre o painel com a chave preenchida; guardar uma nota e vê-la na ficha com o aviso.

### B10: Bipar em Compras oferece "Lançar esta nota à mão"

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/_components/bipar-compra-form.tsx`, `src/app/(dashboard)/emporio/compras/page.tsx`
**Depende-de:** B9
**Spec:** Q516, N-5

- [ ] Na `NOTA_NAO_ENCONTRADA` (a F2a já mostra o caminho): com `podeCuidarDasNotas`, o parágrafo passa a dizer `Esta nota ainda não chegou ao Tibé. Você pode importar o XML em Notas recebidas ou lançar a nota à mão a partir da nota impressa.` e aparece o botão (`Button asChild` com `Link`) **"Lançar esta nota à mão"** para `/emporio/compras/notas?digitar=<chave normalizada>`; só aparece se a chave é válida (`chaveValida(normalizarChave(chave))`), senão fica o parágrafo. Sem `podeCuidarDasNotas` (Vendedor da loja, Gestor da loja): nenhum botão, e o texto `Peça ao escritório (Financeiro, Gerente geral ou Dono) para lançar esta nota à mão ou importar o XML dela.`
- [ ] A frase do servidor ("Nenhuma nota com esta chave chegou ao escritório.") **não muda**.
- [ ] `compras/page.tsx`: a prop já existe desde a F2a; só confirme que sai de `pode(papel, "notas")` e não de `pode(papel, "vendedor_da_loja")`.

**Pronto quando:** `tsc`, `lint`, `check` limpos; Gerente geral vê o botão, Vendedor da loja não (a prova viva é a B13).

### B11: Manual

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx`, `src/app/(dashboard)/manual/_conteudo/indice.ts`, `src/app/(dashboard)/manual/_conteudo/figuras.ts`
**Depende-de:** B9, B10
**Spec:** item 8 do pedido (parte "Notas recebidas")

- [ ] Na parte `notas-recebidas` (função `ParteDeNotasRecebidas`), duas seções novas no padrão das vizinhas (passos numerados, "o que fazer se"): **"Lançar a nota impressa"** (abrir Notas recebidas, `Lançar nota impressa`, bipar ou digitar a chave, o que a chave preenche sozinha, empresa, fornecedor novo, itens com CFOP, frete, desconto, outras despesas, parcelas, o total para conferir; depois **Lançar** como qualquer nota; o aviso "Digitada"; e o que **não** fazer: não digitar uma nota que já tem XML) e **"XML sem a assinatura do fornecedor (nota não conferida)"** (o que é, por que o site de consulta remonta, o que o Tibé confere e o que não consegue provar, o botão de aceitar, a marca "Não conferida" e quem aceitou no Histórico). Acrescente a seção "Quando a recusa é de CNPJ": a lista de empresas e Configurações > Empresas. Atualize a frase da linha 439 ("o que fazer quando o Tibé recusa um XML baixado de site") para apontar para as seções novas.
- [ ] Q519: na seção da nota impressa, os campos opcionais de transporte e anotação; e uma linha sobre "Editar anotação" na ficha (vale para toda nota) e o bloco "Informações da nota" das notas importadas.
- [ ] Na seção "Bipar na loja e receber", a variante "a nota não chegou ao escritório": o caminho novo e o botão "Lançar esta nota à mão" para quem tem a permissão.
- [ ] `indice.ts`: acrescente às `palavras` da parte `notas-recebidas`: "nota impressa", "digitar nota", "lançar nota impressa", "não conferida", "sem assinatura", "site de consulta", "remontado". Ajuste `resumo`.
- [ ] `figuras.ts`: a figura `notas-recebidas` mostra a lista com Bipar e Importar XML; a legenda e o `alt` passam a citar "Lançar nota impressa". Regerar o PNG fica para a B13 (uma figura só, `FIGURAS=notas-recebidas`; reverta os PNGs que sobrarem: o manual inteiro passa de 10 minutos).
- [ ] Sem figura nova nesta rodada.

**Pronto quando:** `m236` (busca do manual) verde, `npm run check` limpo (links do manual conferidos), `tsc` limpo.

### B12: fechar as suítes antigas na tela e no contrato novos

**Agente:** `prova-suite`
**Arquivos:** `scripts/m238-emporio-notas-em-lote.test.ts`, `scripts/m227-emporio-notas-importar.test.ts`, `scripts/m231-emporio-nota-fsist-e-cpf.test.ts`, `scripts/m233-emporio-nota-lancar.test.ts`, `scripts/m235-emporio-nota-bipar.test.ts`, `scripts/m236-emporio-busca-do-manual-notas.test.ts`, `scripts/_cenario-emporio-notas-b1.ts`, `scripts/_cenario-emporio-notas-b2.ts`, `scripts/_cenario-emporio-notas-b3.ts`, `scripts/_cenario-emporio-notas-lote.ts` (só o que o contrato novo exigir)
**Depende-de:** B6, B7, B8
**Spec:** Review Focus 1 e 7

- [ ] `m238`: casos novos do lote: `NFE_SEM_ASSINATURA` com `pode_aceitar` vira `nao_conferida` com `podeAceitar`; sem `pode_aceitar` continua `recusada`; `aceitaveisSemAssinatura` devolve só as `nao_conferida`; `aceitaveis` **não** as inclui; `resumoDoLote` com as duas situações e singular/plural.
- [ ] Rode **todas** as suítes da área (`m225`, `m226`, `m227`, `m231` a `m242`) com a URL do Docker inline. Falha por mudança intencional: ajuste a suíte depois de confirmar na spec; falha que não for intencional: o defeito é do `src/`, **relate à sessão principal, não conserte `src/`**.
- [ ] `m235` e `m227` acrescentam a asserção de que as views carregam `origin: "xml_assinado"` nas notas por XML assinado.
- [ ] Cenários (`_cenario-*`) que criam nota direto no banco: confirme que continuam válidos com `xml`, `sha256`, `protocol`, `file_name` opcionais (não precisam mudar; só ajuste se algum depender do tipo).

**Pronto quando:** todas verdes; `npm run test:isolation` e `npm run test:docs-api` verdes; `npm run check` limpo.

### B13: prova viva: o roteiro novo e os antigos

**Agente:** `prova-viva`
**Arquivos:** `scripts/navegador/emporio-notas-digitada.py` (novo), `scripts/_cenario-emporio-notas-digitada.ts` (novo), `scripts/navegador/emporio-notas-b1.py`, `scripts/navegador/emporio-notas-b2.py`, `scripts/navegador/emporio-notas-b3.py`, `scripts/navegador/emporio-notas-lote.py`, `src/app/(dashboard)/manual/_conteudo/figuras/notas-recebidas.png` (só a regeração da figura, conferindo o caminho real em `figuras.ts`)
**Depende-de:** B11, B12
**Spec:** item 9 do pedido

- [ ] **Roteiro novo `emporio-notas-digitada`** (cabeçalho com o cenário e as sessões, como os vizinhos; XML só sintético escrito em pasta temporária): (1) como Financeiro, **Lançar nota impressa** com chave bipada (campo recebe a chave sem espaços) e com chave digitada com espaços: os campos derivados aparecem; (2) recusa de campo embaixo do campo (dígito da chave errado, data futura, total diferente do calculado, parcelas que não somam) com o foco no campo; (3) guardar a nota com fornecedor novo: ficha com "Digitada", sem linhas de Autorização e Arquivo; (4) **Lançar** essa nota pelo painel da B2 e conferir a compra e a conta a pagar; (5) importar o XML remontado: o bloco do aceite aparece, aceitar abre a ficha com "Não conferida" e quem aceitou; (6) o mesmo no **lote** (um remontado, um assinado, um de outro CNPJ): "Não conferida" na linha, botão "Aceitar as N não conferidas", e o aviso das empresas uma vez só; (6b) **Q519**: a nota digitada guardada com os quatro campos de transporte e anotação vazios; outra com eles preenchidos aparece na ficha com Transportadora e Frete; a nota importada de XML sintético com `transp` e `infAdic` mostra a transportadora e o bloco "Informações da nota"; editar a anotação numa nota lançada e vê-la depois do recarregar; Vendedor da loja não vê o "Editar anotação"; (7) Bipar em Compras como Gerente geral com chave sem nota: o botão "Lançar esta nota à mão" leva à lista com o painel aberto e a chave preenchida; como Vendedor da loja: sem botão, com a orientação.
- [ ] **Prove nos dois sentidos:** com a correção do selo (ou do botão) desfeita, o roteiro reprova; com ela, passa. Anote no relato.
- [ ] Rode `npm run textos-defasados` e corrija roteiros e suítes para a tela atual. Rode **todos** os roteiros `emporio-*` da área de notas (`b1`, `b2`, `b3`, `lote`, `digitada`) e o do manual se existir, um por vez, cenário limpo antes de cada (`next dev --disable-source-maps`, `max-old-space 4096`, passada em blocos de primeiro plano, Chrome de testes, uma aba no fim).
- [ ] Regere **só** a figura `notas-recebidas` (`FIGURAS=notas-recebidas`) e reverta os PNGs que sobrarem.
- [ ] **Conferência local com o XML real da Valdomi** (sem commitar, só o código): importar o arquivo remontado real pelo `lerNfe` com `aceitarSemAssinatura: true` deve ler; relate só códigos e totais conferidos (não cole conteúdo).

**Pronto quando:** todos os roteiros da área verdes; `textos-defasados` sem achado; relato dos dois sentidos.

### B14: juiz da F2b

**Agente:** `prova-juiz` (opus)
**Arquivos:** nenhum (só leitura)
**Depende-de:** B13
**Spec:** Review Focus (F2b), 1 a 8

- [ ] Rubrica independente, sem o relato de quem implementou: os oito itens do Review Focus da F2b, mais (9) a migração é só aditiva (nenhum `DROP` de índice parcial, nenhum dado antigo perde campo) e `origin` das notas existentes é `xml_assinado`; (10) as recusas da rota nova têm `field` e mensagem em português (nenhuma recusa crua do Zod); (11) a digitada passa pela conferência 22 (`semEfeitoNoPeriodo` com motivo) e pelo Histórico; (12) nenhum XML, CNPJ ou nome real no diff; (13) Q519: nenhum campo de transporte ou anotação obrigatório em lugar nenhum (schema, Zod, action, tela), a anotação editável em toda situação só por quem tem `notas`, e o leitor nunca recusa um XML por causa do `transp` ou do `infAdic`.
- [ ] Achado crítico ou alto volta como tarefa corretiva antes de pedir o merge.

**Pronto quando:** veredito sem pendência crítica.

## Passos que são do usuário (depois do juiz da F2b)

1. Autorizar, na conversa, a **migração no Neon** (URL Direct) e conferir com `npx prisma migrate status` apontando para o Neon. Antes da migração, leitura de produção é livre (contar notas: hoje, zero).
2. Autorizar merge, push na `main` e deploy (`AUTORIZADO_PELO_USUARIO=1` na frente de cada comando, em comandos separados).
3. Confirmar o deploy no navegador (a impressão digital é a rota nova: `/docs/api` lista `received-invoices/manual`).
4. Depois do deploy, mensagem para a Laiza: corrigir o CNPJ da empresa de exemplo (11.222.333/0001-81) e cadastrar as duas empresas reais em Configurações > Empresas (N-1); sem isso nenhuma nota entra.
5. Handoff atualizado (`docs/agents/current-handoff.md`) ao fim de cada parte, com a decisão de cada ambiguidade abaixo.

## Ambiguidades que a spec não resolve (o plano tomou um padrão; confirmar)

**Resolvidas pela sessão principal em 21/12 (detalhe dentro de Q512, Q515 e Q516):** vale o padrão do plano em 1, 2, 3, 5, 6, 7, 8, 9, 11, 12, 13, 14 e 15. Na **4**, a Q515 manda "achar pelo CNPJ da chave": a tela mostra o fornecedor achado pelo CNPJ quando ele existe (reusar a listagem de fornecedores se ela já filtra por documento; senão, consulta fina nova sobre a mesma action) e só pede `supplier_name` quando não existe. Na **10**, vale o padrão, e a recusa `NFE_REPETIDA` diante de uma nota digitada diz que a nota já foi digitada à mão. Os campos extras que a Agromax pedir (pergunta 3 à Laiza, 21/12) entram depois como extensão aditiva. Suítes renumeradas para `m240`, `m241` e `m242` (a `m239` é da F1).

1. **Dois botões ou um** para aceitar o XML sem assinatura no lote (Q509 fala de um botão). Padrão do plano: botão separado, com confirmação própria, porque o risco é outro (não conferida, não "não oficial").
2. **Selo da nota digitada**: "Digitada" ou também "Não conferida". Padrão: "Digitada" (amber), e "Não conferida" só para o XML sem assinatura.
3. **`signature_official` nas duas origens novas**: o plano grava `false` nas duas e a tela decide pelo `origin`. Alternativa: manter `true` na digitada.
4. **Fornecedor novo na digitada**: a spec diz "o mesmo cadastro que a B2 já oferece", mas a B2 cria fornecedor a partir dos dados do XML (nome, endereço). O plano pede só o **nome** (campo `supplier_name`), sem endereço, e a tela mostra o campo sempre (não há consulta prévia do fornecedor). Alternativa: rota de consulta `GET .../manual/supplier?cnpj=` para esconder o campo quando o fornecedor existe.
5. **Empresas arquivadas na lista de `NFE_OUTRO_CNPJ`**: o plano as exclui.
6. **`total_invoice` opcional no corpo da digitada**: não está na lista da Q515, é extensão aditiva do plano (conferir o total impresso). Alternativa: não ter o campo.
7. **Rateio do frete, desconto e outras despesas do cabeçalho entre os itens** (proporcional ao valor): a spec lista os três como campos da nota, não diz se vão por item. O rateio reproduz o `vFrete` por item do XML e mantém o Lançar sem regra nova; o efeito é no custo de cada item e no frete da compra.
8. **Código do produto na nota digitada** (`D:` + descrição normalizada quando não informado) para o vínculo por fornecedor: a spec não fala de código.
9. **Quantidade e valor unitário vs valor do item**: o plano **não** confere `quantidade x unitário = valor` (o DANFE arredonda); o valor do item manda. A spec não fixa tolerância.
10. **Nota digitada trava o XML do mesmo documento depois** (chave única na conta, §5 deixa "recebe o XML depois e vira conferida" fora da rodada): a pessoa que digitou e depois recebe o XML recebe `NFE_REPETIDA`, e se a nota já foi lançada a saída é voltar a nota (só se nada ativo) e descartar. Aceito pela spec? Mensagem para o usuário.
11. **Data de emissão não futura e AAMM igual ao da chave** na digitada: validação do plano, não da spec.
12. **Papéis do Bipar em Compras**: "quem pode lançar nota" foi lido como a permissão `notas` (Dono, Gerente geral, Financeiro), não a chave `lancar_compra`.
13. **O CPF no lugar do CNPJ na chave** (produtor rural) na digitada: o plano trata como o leitor trata.
14. **Âncora da seção Empresas** em Configurações (o link vai para `/emporio/configuracoes`, sem âncora até a A4 ler a página).
15. **Modelo 55 apenas** na digitada (NFC-e 65 recusada). A spec fala de "nota impressa" sem dizer modelo.

## Riscos achados lendo o código

- **Nulos novos em `protocol`, `file_name`, `sha256` e `xml`**: a `NotaView` (`protocol: string`, `file_name: string`), a ficha `[id]/page.tsx` (linhas "Autorização" e "Arquivo" imprimem `protocolo ${n.protocol}`), e `sha()` (`?? ""` esconde o nulo, mas os resumos do Histórico em `descartarNotaAction`, `voltarNotaParaPendenteAction` e `lancarNotaAction` imprimiriam `arquivo )`). Tratado na B3 (`trechoDoArquivo`) e na B9. `acharCompleta` já omite `xml`. Fora do arquivo da action, só scripts e a tela leem esses campos.
- **`lerEstrutura` e o `Estrutura.signature: Element` obrigatório** são usados por `m225`, `m226` e `scripts/_conferir-nfe-real.ts`: por isso a A1 mantém a assinatura pública e cria `lerEstruturaBase` à parte.
- **A forma fora do leiaute do XML real** pode ter outra divergência além das listadas (o fato conferido só garante que a falta de `Signature` é a primeira recusa). A B2 e a A6 exigem a conferência local sobre o arquivo real antes de fechar os atalhos de `Id` e `nItem`.
- **Segurança do caminho sem assinatura**: sem a assinatura, `chNFe` igual ao `Id` só garante coerência de identificadores, não integridade de valores. É o que a Q512 aceita (nota "não conferida", com aceite e Histórico); o risco real é quem aceita sem ler. Por isso o aceite exige `true` literal, o papel `notas` e fica no Histórico.
- **O `signature_official` falso nas origens novas** aparece também nos filtros e selos existentes: o selo "Assinatura não oficial" da lista e da ficha precisa passar a exigir `origin === "xml_assinado"`, senão a nota digitada ganha dois selos (tratado na B9; a `m242` trava).
- **Lote: a mesma mensagem de `NFE_OUTRO_CNPJ` repetida por arquivo** ficaria enorme (a lista de empresas vai na mensagem); a A4 usa a mensagem curta na linha e o aviso único acima da lista.
- **Rate limit**: a digitada não conta no limite de 30 envios por 10 minutos (não lê certificado); alguém pode criar muitas notas. Sem limite porque exige a permissão `notas` e cada nota é um registro pendente.
- **Chave única entre origens**: ver ambiguidade 10.
- **`CHECK` no banco** (origem XML exige os quatro campos) não é representável no `schema.prisma`; o `migrate diff` pode tentar derrubá-lo nas próximas migrações (já acontece com dois índices parciais). Por isso a garantia fica no servidor e na `m242`.
- **Fuso**: a lista formata `issued_at` em UTC; a digitada grava meio-dia de Brasília para a data não mudar. Notas por XML emitidas depois das 21h locais já aparecem no dia seguinte hoje (problema existente, fora do escopo).
- **`Nova compra` não guarda chave** (N-4): a nota digitada resolve a entrada da nota impressa, mas a compra lançada à mão por Nova compra continua sem chave, e o Bipar em Compras continua sem achá-la. O caminho recomendado pela orientação é a nota digitada.
- **Ambiente**: `next dev` cai com `npm run build` em paralelo; o Docker Desktop cai sozinho; o roteiro novo precisa de `openssl` (PKI de teste) como os vizinhos. Sem `.env.local` no notebook, qualquer suíte vai ao banco errado: use sempre a URL do Docker inline.
