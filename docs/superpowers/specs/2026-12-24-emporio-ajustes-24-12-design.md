# Meu Empório: ajustes de 24/12 (desenho)

Data: 2026-12-24. Branch: `emporio-ajustes-24-12`. Decisões novas: Q571 a Q586.

Este desenho foi escrito para quem **não viu a conversa** que o gerou. Quem
executa é outro modelo, em outra sessão. Leia antes o `CLAUDE.md` e o
`docs/agents/current-handoff.md`.

## 1. Por que existe

A Agromax (conta Da Mata) usa o Meu Empório desde 01/11. Em 24/12 a Laiza
mandou seis pedidos, em áudio, print e vídeo. O material bruto fica fora do
git, em `docs/ajustes-24122026/` (repositório público: nada de lá entra em
commit, teste ou documento).

| # | Pedido, nas palavras deles | Onde dói |
|---|---|---|
| 1 | A nota de prestação de serviço não importa. Vem só com QR Code, o XML foi baixado por uma extensão, e o Tibé respondeu "falta o protocolo da Receita" | Não conseguem lançar serviço pela nota |
| 2 | No CT-e, "aqui você acrescenta prestação de serviço de transporte" | O frete só cabe em "Outra despesa", junto de opções de mercadoria que não fazem sentido |
| 3 | "Quando ela tira o dinheiro do caixa e coloca no caixa gerência, o caixa gerência não habilita para pagar os fornecedores" | O dinheiro que está com a gerência não paga conta |
| 4 | "Gestão de máquina tinha que ser um negócio principal", como Vendas e Estoque | Está escondida dentro de Estoque |
| 5 | Uma "calculadora de reforma": preço pedido do trator mais as peças a trocar, para ver se compensa comprar | Fazem a conta fora do sistema |
| 6 | "Um grupo ou um segmento dentro do cadastro produto", que "não é centro de custo" | Não conseguem filtrar produto e estoque por segmento |

Um sétimo ponto (como a Central do Milho entra no sistema) já foi respondido
pelo Dilton à Laiza e não vira código agora.

## 2. O que entra e o que não entra

**Duas entregas**, por decisão do usuário:

- **Entrega 1 (este desenho detalha):** pedidos 1 a 4. Não dependem de resposta
  da Agromax. **Não tem migração de banco.**
- **Entrega 2 (a seção 8 só registra o que já está decidido):** pedidos 5 e 6.
  Depende de respostas do Marc e da Laiza. Ganha desenho e plano próprios.

**Fora da Entrega 1, de propósito:**

- NFS-e gerada pelo sistema da prefeitura (`ambGer` 1). Só a do sistema
  nacional entra. Ver Q575.
- NFS-e pelo Bipar e pela Nota digitada. Entra só pelo Importar XML.
- Lançar o imposto retido da NFS-e. O Tibé lança o líquido e avisa.
- Pagar pela gerência em compra, nota e custo de máquina à vista, e no
  pagamento em lote. Decisão do usuário: "Só no A pagar".
- Serviço dentro de uma NF-e comum (nota conjugada).

**O que faria a entrega falhar mesmo "funcionando":**

- Uma nota de serviço falsa ou alterada passar como oficial.
- Uma nota já importada mudar de tipo na tela (uma NFS-e aparecer como CT-e).
- O pagamento pela gerência deixar o saldo da gerência negativo, ou sair da
  gaveta por engano.
- Qualquer dado real da cliente (CNPJ, nome, número, chave, XML) no repositório.

## 3. Restrições que valem para tudo

- As 8 invariantes do `CLAUDE.md`. As que mais pegam aqui: regra de negócio em
  `src/lib/actions/*`; ordem action, rota, tela; nunca travessão; nunca escrever
  conteúdo com escape por heredoc; merge, push na `main` e deploy só com
  autorização do usuário na conversa.
- Banco sempre o local, com a URL inline do `CLAUDE.md`. Nenhuma migração.
- Suíte nova usa o próximo número livre (`m268` em diante).
- Texto de tela e de recusa em português simples, dinheiro no formato
  brasileiro, recusa do servidor ligada ao campo (`fail(code, msg, status, field)`).
- Toda escrita nova do Empório registra no histórico (`registrarNoHistorico`).
- O XML de teste é **fabricado** (emitente, tomador e valores inventados),
  assinado por um certificado de teste. O XML real nunca entra no repositório.

## 4. Pedido 1: nota de serviço (NFS-e do padrão nacional)

### 4.1 Como é hoje

`POST /api/v1/emporio/received-invoices` recebe `{ file_name, content }`. A raiz
do XML decide o leitor: `pareceCte(xml)` manda para `importarCteAction`
(`src/lib/actions/emporio-notas-cte.ts`), o resto vai para `importarNotaAction`
(`src/lib/actions/emporio-notas.ts`), que usa `lerNfe`. A NFS-e cai no leitor da
NF-e, que procura `protNFe` e recusa com `NFE_SEM_PROTOCOLO`.

O CT-e (Q549) é o precedente a seguir: um leitor irmão
(`src/lib/emporio/nfe/ler-cte.ts`), uma action irmã, e a nota gravada pelo
mesmo `gravarNotaNaTx`, com **um item só**, que se lança pelo mesmo painel.

O tipo do documento **não é gravado**. Hoje ele sai das posições 21 e 22 da
chave (`ehCte` em `emporio-notas.ts`, e `partesDaChave(...).modelo` em outros
três arquivos).

### 4.2 O que foi conferido numa NFS-e real da cliente

Conferido por script, só lendo, em 24/12:

- Raiz `NFSe`, namespace `http://www.sped.fazenda.gov.br/nfse`, `versao` 1.01.
  Filhos da raiz: `infNFSe` e `Signature`.
- `infNFSe` tem `Id` = `NFS` + chave de **50** caracteres. Não existe protocolo
  (`protNFe`): quem prova a nota é a assinatura do sistema nacional.
- A chave de 50: município (7), `ambGer` (1), tipo de inscrição (1; veio `2`
  para CNPJ), inscrição do emitente (14), `nNFSe` com zeros à esquerda (13), ano
  e mês (4), um código (9), dígito (1). **O dígito confere com o mesmo módulo 11
  da NF-e** (`digitoDaChave` sobre os 49 primeiros).
- Campos de `infNFSe`: `nNFSe`, `nDFSe`, `cStat` (100), `dhProc`, `ambGer` (2),
  `xTribNac`, `emit` (`CNPJ`, `xNome`, `enderNac`), `valores` (`vBC`,
  `pAliqAplic`, `vISSQN`, `vLiq`), um grupo `IBSCBS` (reforma tributária) e a
  `DPS`.
- `DPS/infDPS`: `tpAmb` (1), `dhEmi`, `serie`, `nDPS`, `dCompet`, `prest`,
  `toma` (`CNPJ`, `xNome`), `serv/cServ` (`cTribNac`, `xDescServ`),
  `serv/infoCompl/xInfComp`, `valores/vServPrest/vServ`, `valores/trib`.
- **Duas assinaturas.** A de fora assina o `infNFSe` inteiro (que contém a DPS):
  certificado de aplicação com `CN` terminado em `.NFSE.GOV.BR`, canonicalização
  `http://www.w3.org/2001/10/xml-exc-c14n#WithComments`, `rsa-sha256`. A de
  dentro assina o `infDPS`: e-CNPJ do prestador, c14n 1.0, `rsa-sha1`.
- **As duas validam com a `xml-crypto` que o projeto já usa** (`^6.4.0`), e as
  duas cadeias fecham no pacote ICP-Brasil que o Tibé já traz
  (`src/lib/emporio/nfe/icp-brasil.ts`).
- `src/lib/emporio/nfe/assinatura.ts` hoje só aceita a canonicalização c14n 1.0:
  é ele que precisa aprender a de fora.

Não conferido (não havia amostra): NFS-e de prestador pessoa física, NFS-e com
imposto retido, NFS-e gerada por prefeitura, NFS-e de substituição.

### 4.3 Caminhos considerados

| Caminho | Como seria | Por que sim ou não |
|---|---|---|
| **A. Leitor irmão, como o CT-e (escolhido)** | `ler-nfse.ts` e `emporio-notas-nfse.ts` novos; a nota grava pelo `gravarNotaNaTx`, com um item de serviço; tipo do documento pelo tamanho da chave | Sem migração, reusa painel de lançar, corrigir, cancelar, histórico e A pagar. É o padrão que já deu certo em 23/12 |
| B. Aceitar a NFS-e dentro de `lerNfe` | Ramos novos no leitor da NF-e | O leitor da NF-e já tem 587 linhas e regras de protocolo que a NFS-e não tem. Mistura dois documentos e arrisca a NF-e, que está em uso |
| C. Documento novo, com tabela própria | `EmporioServiceInvoice` | Migração, telas novas, e duplicaria lançar, pagar e cancelar. Nada no pedido justifica |
| D. Só "Nota digitada" para serviço | Digitar a NFS-e à mão | Não resolve o pedido (eles têm o XML) e a chave de 50 nem cabe na digitada |

### 4.4 Decisões

**Q571. O tipo do documento sai de uma função única, pelo tamanho da chave.**
`tipoDoDocumento(chave): "nfe" | "cte" | "nfse"` em
`src/lib/emporio/nfe/chave.ts`: 50 caracteres é `nfse`; 44 com modelo `57` é
`cte`; o resto é `nfe`. Ela substitui `ehCte` e **todo** uso de
`partesDaChave(...).modelo` para decidir tipo (`emporio-notas.ts`,
`emporio-notas-cte.ts`, `bipar-nota-form.tsx`, `digitada.ts`). Motivo: numa
chave de 50, as posições 21 e 22 caem dentro do CNPJ do prestador e podem dar
`57` por acaso, e a NFS-e viraria CT-e na tela. `document_kind` das views ganha
`"nfse"`.

**Q572. A chave da NFS-e tem conferência própria.** `chaveNfseValida(chave)`:
50 caracteres no formato `^\d{9}[0-9A-Z]{14}\d{27}$` e dígito pelo
`digitoDaChave` dos 49 primeiros. O leitor ainda confere que os 14 da inscrição
são o documento do emitente (CPF com zeros à esquerda) e que os 13 seguintes são
o `nNFSe`. Ano e mês não são conferidos.

**Q573. Quem prova a NFS-e é a assinatura de fora, e só ela.** O leitor exige
exatamente uma `Signature` filha da raiz, que assine o `infNFSe` pelo `Id`.
`conferirAssinatura` passa a aceitar um conjunto de canonicalizações por
chamada; a NFS-e passa c14n 1.0, `xml-exc-c14n#` e
`xml-exc-c14n#WithComments`. A NF-e e o CT-e continuam só com c14n 1.0. A
assinatura de dentro (a do prestador) **não é conferida**: o sistema nacional
já a conferiu ao aceitar a DPS, a assinatura de fora cobre os bytes da DPS, e
conferir de novo só criaria recusa falsa (prestador que emite pelo site do
governo não assina; autoridade nova fora do pacote).

**Q574. O certificado da assinatura de fora tem de ser do sistema nacional.**
Cadeia que fecha no pacote ICP-Brasil, válido na data de `dhProc`, e `CN` do
titular terminado em `.NFSE.GOV.BR` (sem diferenciar maiúscula). Cadeia oficial
com outro `CN` recusa (`NFE_CERTIFICADO_OUTRO`, "Esta nota de serviço não foi
assinada pelo sistema nacional da NFS-e."). Cadeia que não fecha segue o fluxo
que já existe: recusa `NFE_ASSINATURA_NAO_OFICIAL` com `pode_aceitar`, e com
`aceitar_assinatura_nao_oficial: true` a nota entra marcada como não oficial.
O `aceitar_sem_assinatura` não vale para a NFS-e (como no CT-e).

**Q575. Só entra NFS-e de produção, gerada pelo sistema nacional, na situação
100.** `tpAmb` diferente de 1 recusa ("nota de teste"). `ambGer` diferente de 2
recusa com orientação ("Esta nota foi gerada pelo sistema da prefeitura. O Tibé
ainda lê só a nota do sistema nacional: lance como despesa avulsa em A pagar.").
`cStat` diferente de 100 recusa dizendo o código. Motivo: não há amostra dos
outros casos, e adivinhar regra de assinatura é o tipo de erro que deixa passar
nota falsa. Vira dívida registrada, com o que falta para abrir cada caso.

**Q576. Todo dado sai do trecho assinado, nunca do documento de fora.** O
leitor extrai os campos do XML que a biblioteca devolve como assinado
(`getSignedReferences`), como a NF-e e o CT-e já fazem, e exige que o `Id` do
`infNFSe` apareça uma vez só no documento. Grupo que o leitor não conhece
(`IBSCBS` e os que vierem) é ignorado, não recusado.

**Q577. Como a NFS-e vira nota recebida** (colunas que já existem):

| Coluna | De onde vem |
|---|---|
| `access_key` | a chave de 50 |
| `number` | `nNFSe`. Acima de 2.147.483.647 recusa (`NFSE_NUMERO`): a coluna é inteira e mudar o tipo é outra entrega |
| `series` | `serie` da DPS (só dígitos; outra coisa recusa) |
| `issued_at` | `dhEmi` da DPS |
| `authorized_at` | `dhProc` |
| `protocol` | `nDFSe`, quando vier |
| `emitter_document`, `emitter_name` | `emit` (CNPJ ou CPF, e `xNome`) |
| `recipient_document` | `toma` (CNPJ ou CPF). Sem tomador identificado recusa |
| `origin` | `xml_assinado` |
| `operation_nature` | `xTribNac`, cortado |
| `additional_info` | texto montado, na ordem: descrição do serviço inteira, competência, valor do serviço, descontos, retenções (se houver), valor líquido, `xInfComp`. Teto de 5.000 caracteres |
| transportadora, frete | nulos |
| parcelas | nenhuma (a NFS-e não traz vencimento) |

A empresa da nota é a do **tomador** (`empresaDaNota`, com a frase "Quem tomou
este serviço é"). O fornecedor é o **emitente** (`acharOuCriarFornecedor`).

**Q578. A nota tem um item só, o serviço.** Código `SERVICO-<cTribNac>` (é por
ele que o vínculo do fornecedor lembra o centro de custo na próxima), descrição
= `xDescServ` em uma linha, cortada em 120 caracteres, unidade `UN`, quantidade
1, `cfop` vazio, sem NCM nem EAN, `in_total` verdadeiro.

**Q579. O a pagar é o valor líquido.** `total_products` = `vServ`;
`total_discount` = `vServ - vLiq` (descontos e retenções juntos);
`total_invoice` = `vLiq`; o item leva `valor` = `vServ` e `desconto` =
`vServ - vLiq`. `vLiq` maior que `vServ`, ou menor ou igual a zero, recusa.
Quando os dois valores diferem, o `additional_info` diz: "Descontos e retenções:
R$ X. O Tibé lança o valor líquido a pagar ao prestador. Se houver imposto
retido, a guia dele se lança à parte, em A pagar." Motivo: o que a empresa deve
ao prestador é o líquido; o imposto retido é outra conta, com outro credor. (A
frase original dizia "Retenções de imposto: R$ X" e foi corrigida na execução:
a diferença pode ser só desconto.)

**Q580. A rota escolhe o leitor pela raiz.** `pareceNfse(xml)` (raiz `NFSe` no
namespace da NFS-e) manda para `importarNfseAction`, antes do teste do CT-e. O
limite de envios, o histórico de recusa por certificado e a recusa de nota
repetida são os mesmos da NF-e e do CT-e.

**Q581. Bipar e Nota digitada dizem o que fazer com uma chave de 50.** Em vez
de "chave inválida", a mensagem é: "Esta é a chave de uma nota de serviço
(NFS-e). Importe o XML dela em Importar XML." Nenhum dos dois passa a aceitar
NFS-e.

### 4.5 Telas

Em Notas recebidas, a NFS-e aparece como as outras, com a marca `NFS-e` onde o
CT-e mostra `CT-e`. Os textos que dizem "a NF 10" ou "o CT-e 10"
(`documentoDaNota`) ganham "a NFS-e 10". O aviso de cancelamento
(`avisoDoCancelamentoDa`) fala do "portal nacional da NFS-e". A coluna de CFOP
não aparece na NFS-e. O texto do Importar diz que aceita NF-e, CT-e e NFS-e.

```
Notas recebidas
  Nº 1.234   NFS-e      Prestador Exemplo LTDA     R$ 480,00   Pendente   [Lançar]

Lançar a NFS-e 1234
  Item 1  Manutenção de sistema                R$ 480,00
          Destino: Prestação de serviço                     (fixo, sem lista)
  Centro de custo da despesa  [ escolha ]
  Pagamento                   ( ) À vista  ( ) A prazo
```

## 5. Pedido 2: o destino do CT-e e da NFS-e

### 5.1 Como é hoje

O painel de lançar oferece cinco destinos por item
(`ESCOLHAS` em `nota-lancamento.ts`): Uso e consumo, Matéria-prima, Mercadoria
para revenda, Bonificação, Outra despesa. No banco são quatro
(`EmporioInvoiceItemDestination`), e "Outra despesa" é `despesa` com classe
`nao_se_aplica`. O CT-e cai em "Outra despesa" por sugestão, mas a lista
inteira continua aberta, e o servidor aceitaria um frete como mercadoria.

### 5.2 Caminhos considerados

| Caminho | Como seria | Por que sim ou não |
|---|---|---|
| **A. Destino fixo pelo tipo do documento (escolhido)** | No CT-e e na NFS-e a tela mostra um rótulo fixo; o banco grava o que já grava (`despesa`, `nao_se_aplica`); o servidor recusa outro destino | Sem migração. Tira da tela as opções que não fazem sentido. O rótulo é derivado do tipo, que é confiável (Q571) |
| B. Valor novo no enum de destino ou de classe | `servico_transporte` e `servico` gravados | Migração e mexida em todo lugar que lê destino, para guardar algo que o tipo do documento já diz |
| C. Só acrescentar a opção na lista | Sexta opção, ao lado das outras | Mantém "Mercadoria para revenda" num frete, que é o erro que a tela devia impedir |

### 5.3 Decisões

**Q582. No CT-e e na NFS-e o destino não é escolha.** A tela mostra o destino
como texto: "Prestação de serviço de transporte" (CT-e) e "Prestação de
serviço" (NFS-e). Não há lista, classe (Tributado ou ST), produto nem "Aplicar a
todos os itens". O centro de custo da despesa e o pagamento continuam como hoje.

**Q583. O servidor garante o mesmo.** Em `lancarNotaAction` (e no Corrigir
lançamento, que passa pela mesma regra): nota de tipo `cte` ou `nfse` só aceita
`destination: "despesa"` sem `consumption_class`. Outro valor recusa com 422 no
campo `items.<n>.destination`: "No CT-e o destino é sempre Prestação de serviço
de transporte." (ou "Na NFS-e o destino é sempre Prestação de serviço."). A
sugestão (`sugestoesDosItens`) devolve sempre `despesa` para esses dois tipos,
venha o que vier do CFOP ou do vínculo do fornecedor.

**Q584. O rótulo sai de um lugar só.** Uma função pura, ao lado de
`escolhaDoDestino` em `nota-lancamento.ts`, recebe o tipo do documento, o
destino e a classe e devolve o texto. A tela de lançar, a página da nota
lançada e o resumo antes de confirmar usam a mesma. Um CT-e já lançado antes
desta entrega (como "Outra despesa" ou "Uso e consumo") passa a mostrar
"Prestação de serviço de transporte", sem tocar no dado.

## 6. Pedido 3: pagar conta com o dinheiro que está com a gerência

### 6.1 Como é hoje

O dinheiro de uma loja tem três lugares em `CashMovement`: a gaveta
(`establishment_id`, com caixa e turno), a gerência
(`manager_establishment_id`) e a conta bancária (`bank_account_id`). Um CHECK
do banco (`CashMovement_exactly_one_place`) garante um lugar por movimento. A
gerência já recebe a entrega do turno, dá reforço e transfere para o banco
(`emporio-turno.ts`, `emporio-caixa.ts`), e o saldo dela é
`saldoDaGerencia(db, lojaId)`.

Pagar conta (`pagarDespesas` em `src/lib/actions/emporio-despesas.ts`, rota
`POST /api/v1/emporio/payables/pay`, tela `pagar-contas-form.tsx`) só conhece
dois lugares: `from: { establishment_id }` (gaveta) ou `{ bank_account_id }`,
ou a lista `origens` com os mesmos dois. A gerência não é origem.

### 6.2 Caminhos considerados

| Caminho | Como seria | Por que sim ou não |
|---|---|---|
| **A. A gerência como terceira origem do pagar (escolhido)** | `from` e `origens` aceitam `manager_establishment_id`; o movimento sai com esse campo | É o que a Claudia pediu. O banco já aceita o lugar, o estorno já o copia, os relatórios já o leem |
| B. Transferir da gerência para a gaveta e pagar pela gaveta | Nada de código, só orientação | A gaveta não transfere mais desde a entrega do turno, e o reforço exige turno aberto. É o contorno que eles já não conseguem fazer |
| C. Gerência como origem em todo pagamento à vista | Compra, nota, custo de máquina e lote também | O usuário decidiu "Só no A pagar": mexe em cancelar e corrigir de três fluxos e leva mais tempo para provar |

### 6.3 Decisões

**Q585. A origem do pagar passa a ser um de três lugares.**
`OrigemDoPagamento` ganha `manager_establishment_id`. Cada origem (o `from`
único ou cada item de `origens`) é **exatamente um** de: gaveta
(`establishment_id`), gerência (`manager_establishment_id`) ou conta
(`bank_account_id`). Dois ou nenhum recusa: "Diga de onde sai o dinheiro: a
gaveta, a gerência OU uma conta." A mesma origem não repete (gaveta e gerência
da mesma loja são origens diferentes).

**Q586. As regras da gerência como origem:**

1. **Quem pode:** quem é gestor **daquela** loja (`pode(papel,
   "gestor_da_loja", lojaId)`, a mesma regra que já mostra o saldo da gerência).
   Quem não é gestor dela (o Financeiro, que só tem `dinheiro`, ou o gestor de
   outra loja) recebe: "Só o gestor da loja paga com o dinheiro que está com a
   gerência dela. O Financeiro paga pela conta bancária." Loja que o ator não
   vê: 404.
2. **Sem caixa e sem turno.** `cash_register_id` é ignorado para essa origem. O
   pagamento vale com o caixa fechado.
3. **O saldo da gerência nunca fica negativo.** Conferido dentro da transação
   do pagamento. Falta de saldo recusa com `INSUFFICIENT_CASH` (409), sem
   confirmação possível: "Saldo insuficiente com a gerência da <loja>: há R$ X
   e as contas somam R$ Y."
4. **O dinheiro não atravessa empresas:** a gerência é da empresa da loja de
   cada conta paga (a regra que já vale para a gaveta).
5. **Data futura continua só de conta bancária** (a regra atual já cobre).
6. **Aprovação:** acima do teto, vira pedido como na gaveta. O pedido guarda a
   loja da gerência em `establishment_id` (para o recorte por loja continuar
   valendo) e a origem verdadeira em `pay_input`, **sempre**, mesmo com origem
   única (hoje a origem única não grava `pay_input`, e a aprovação refaria o
   pagamento pela gaveta). Ao aprovar, vale o `pay_input`, e o saldo é
   conferido na aprovação. A chave de repetição (`operation_key`) compara os
   três lugares. A frase do pedido diz "com a
   gerência da <loja>", nunca "pela gaveta".
7. **O que grava:** `FinancialPayment` com `method: "dinheiro"`; `CashMovement`
   de saída com `manager_establishment_id`, sem `establishment_id`, sem caixa e
   sem turno, `origin: "pagamento_despesa"`. Histórico: "pela gerência da
   <loja>".
8. **Estornar** devolve o dinheiro à gerência, sem pedir turno.
9. **O que mostra:** a view do pagamento (`from` e `origens`) leva
   `manager_establishment_id`; a aba Pagas, o detalhe da conta e Aprovações
   dizem "Com a gerência: <loja>". O relatório do turno não muda (a gerência
   não é gaveta).
10. **Só a rota `payables/pay` aceita o campo.** Compra, nota, custo de máquina
    e lote continuam com gaveta ou conta; o Zod dessas rotas não conhece o
    campo, então ele nem chega à action.

### 6.4 Tela

Em "De onde sai o dinheiro" (e nas outras saídas, quando o pagamento tem mais de
uma origem), a lista ganha uma opção por loja de que a pessoa é gestora:

```
De onde sai o dinheiro
  Gaveta: Loja Matriz
  Com a gerência: Loja Matriz (R$ 1.250,00)
  Conta: Banco do Brasil
```

Com a gerência escolhida, o campo de caixa não aparece. Se o valor passa do
saldo, a tela avisa antes de enviar, e o servidor recusa de qualquer jeito.

## 7. Pedido 4: Gestão de Máquinas no menu principal

Em `src/lib/emporio/menu.ts`, o item `/emporio/maquinas-usadas` ("Gestão de
Máquinas") sai do grupo Estoque e vira **entrada de topo**, logo depois do
grupo Estoque e antes de Dinheiro. A rota, as permissões e a página não mudam.
Na Entrega 2 a entrada vira grupo (Máquinas e Avaliações).

Só há um caminho sensato: o menu é uma lista declarada, e o pedido é mover um
item.

## 8. Entrega 2: o que já está decidido

Não é para executar agora. Fica registrado para o desenho próprio.

- **Avaliação de compra de máquina** (pedido 5). Decisão do usuário: a
  avaliação fica **guardada**, com o resultado (comprou ou desistiu), e ao
  comprar um botão abre o cadastro da máquina já preenchido. Falta a Agromax
  dizer: se o custo das peças entra como abatimento do preço pedido; a lista de
  peças e valores; se há preço de venda esperado na conta.
- **Segmento do produto** (pedido 6). Decisão do usuário: o segmento é um
  campo **em cada produto**, com a lista de segmentos criada por eles, e dá para
  marcar vários produtos de uma vez na lista. Falta a Agromax dizer: a lista de
  segmentos; se um produto pode ter mais de um; como querem o relatório de
  estoque por segmento.

## 9. Como provar

Suíte verde não é validação (invariante 8). A entrega fecha com as quatro:

1. **Suítes novas, escritas do desenho:** tipo do documento e chave de 50;
   leitor da NFS-e (aceite e cada recusa); importar, lançar, corrigir e cancelar
   NFS-e; destino fixo no CT-e e na NFS-e; pagar pela gerência (saldo,
   permissão, empresa, aprovação, estorno).
2. **Cada trava vista falhar:** a suíte tem de reprovar com a regra desfeita
   (por exemplo, com `tipoDoDocumento` de volta às posições 21 e 22, e com o
   pagamento gravando `establishment_id` no lugar de `manager_establishment_id`).
3. **Navegador**, um roteiro por vez: importar e lançar a NFS-e fabricada;
   lançar um CT-e com o destino fixo; pagar uma conta pela gerência e estornar;
   o menu com Gestão de Máquinas no topo.
4. **O XML real, fora do repositório:** importado no `next dev` local, o
   esperado é a recusa da **empresa** ("Quem tomou este serviço é ..., que não é
   empresa desta conta"), porque o banco local tem dados de exemplo. Essa recusa
   prova que forma, chave, assinatura e certificado passaram. Qualquer outra
   recusa é defeito.

Só dá para provar em produção, depois de publicar: a NFS-e real importada e
lançada pela Agromax, e um pagamento real pela gerência.

## 10. O que fica para quem executa

- Os nomes internos das funções auxiliares e a divisão em arquivos, dentro do
  que o plano fixar.
- O texto exato das recusas que este desenho não cita, seguindo o tom das que
  cita.
- Como montar o XML fabricado e o certificado de teste, seguindo o que as
  suítes do CT-e já fazem.

## 11. Dívidas que esta entrega deixa registradas

- NFS-e gerada por prefeitura (`ambGer` 1): precisa de amostra para definir
  quem assina.
- NFS-e com `cStat` diferente de 100 (substituição, decisão judicial): conferir
  a tabela oficial e uma amostra.
- `nNFSe` acima do que a coluna inteira guarda.
- Imposto retido da NFS-e não é lançado.
- Gerência como origem em compra, nota, custo de máquina e lote.
- NFS-e pelo Bipar (o QR Code traz a chave) e pela Nota digitada.
