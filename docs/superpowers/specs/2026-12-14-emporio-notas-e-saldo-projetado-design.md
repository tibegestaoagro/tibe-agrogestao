# Empório: saldo projetado, insumo e entrada de nota pelo XML (14/12/2026)

Origem: a reunião gravada de 10/12/2026 com a Agromax (entrada de nota,
caixa de etiquetas que vira unidade) e os pedidos de 14/12 (saldo com os
agendados, notas de despesa). A Agromax mandou o POP de entrada de nota do
sistema que usa hoje (Linx e-Millennium) e a tabela de códigos fiscais
(CFOP) dele. A gravação, o POP e a planilha ficam fora do git, porque o
repositório é público: as pastas `docs/reuniao-10-12-26/` e
`docs/financeiro-emporio-14122026/` estão no `.gitignore`, junto com
XML, PDF, XLSX, DOCX e OFX soltos em `docs/`.

Decisões do usuário: Q480 a Q489. As decisões que tomei sozinho estão
marcadas como **(chamada)** e o usuário pode corrigi-las.

## 1. Por que

- **Saldo projetado.** A equipe financeira quer ver quanto vai sobrar na conta
  nos próximos dias. Hoje o extrato mostra as baixas e as parcelas de cartão
  agendadas numa tabela separada e sem saldo (Q448 deixou o saldo seguir o
  banco). Ela precisa de uma lista só, com o saldo linha a linha.
- **Insumo.** A etiqueta 6181 é comprada em caixa de 600 e vai para a
  composição da saca. Já funciona hoje (embalagem "Caixa com 600", Composição
  e "Produzir aqui"), mas a etiqueta e a caixa aparecem no Vender, onde não
  devem.
- **Nota pelo XML.** Hoje cada compra é digitada item por item. No sistema
  atual, a Agromax importa o XML e escritura também notas de despesa
  (combustível, material de uso). A importação tira a digitação e lembra como
  cada item do fornecedor vira produto e embalagem aqui.

## 2. Objetivos, fora do escopo, o que seria fracasso

**Objetivos**

1. Extrato da conta e extrato consolidado: uma lista só, em ordem de data,
   com o saldo depois de cada linha, inclusive nas agendadas.
2. Produto marcado como insumo e embalagem marcada como só para compra
   ficam fora do Vender, do orçamento e da tabela de preços.
3. Enviar o XML de uma NF-e, conferir, ligar os itens e lançar como compra
   de mercadoria, despesa ou bonificação. O vínculo de cada item fica
   guardado para a próxima nota do mesmo fornecedor.
4. Bipar ou digitar a chave de acesso do DANFE para achar a nota já
   enviada, e confirmar a chegada da mercadoria.
5. As travas de segurança da §6 na entrada do arquivo.

**Fora do escopo (Q481, Q482)**

- Comissão por meta, por equipe (o gestor sobre a equipe) e por produto.
  A comissão simples por vendedor entrou na Onda C (§11, Q490).
- Receber a nota por e-mail e buscar a nota na Receita pelo certificado
  digital (inclui a manifestação do destinatário e a consulta de nota
  cancelada).
- Tudo o que é fiscal: crédito de ICMS, IPI, PIS e COFINS, escrituração,
  SPED. O CFOP é guardado só como referência e para sugerir o destino.
- **(chamada)** Outros documentos além da NF-e modelo 55: CT-e (frete),
  NF3e (energia), NFCom e NFS-e (comunicação e serviço). Cada um tem outro
  formato de XML. Essas contas continuam lançadas à mão como hoje. O CT-e é
  o próximo candidato, porque ele traz a chave da NF-e que transportou e
  pode virar o frete daquela compra.
- **(chamada)** Bipar pela câmera do celular. Esta frente aceita o leitor de
  código de barras (que digita e manda Enter, como no Vender) e a digitação.

**Seria fracasso, mesmo funcionando**

- Uma nota lançar estoque ou conta a pagar sem uma pessoa conferir.
- Uma nota adulterada ou de outro CNPJ entrar.
- O saldo projetado mudar o saldo de hoje ou a conferência com o banco.
- A mesma nota entrar duas vezes.
- Qualquer nota real, CNPJ real ou dado da Agromax ir para o git.

## 3. Decisões do usuário (14/12/2026)

**Q480 (saldo projetado).** "Integrado ao saldo" quer dizer ver o saldo
projetado numa lista só. O saldo de hoje continua seguindo o banco (Q448).

**Q481 (comissão).** Fica fora até o planejamento delas chegar. O
planejamento chegou em 14/12, à tarde: ver a Onda C (§11, Q490 a Q495).

**Q482 (canais).** E-mail e certificado digital ficam fora por agora. A nota
entra por envio do arquivo XML.

**Q483 (despesa).** As notas de despesa (combustível, material de uso e
afins) entram nesta frente, como conta a pagar com centro de custo e sem
estoque.

**Q484 (onde a nota mora).** Forma A: a nota vira um registro próprio, numa
lista "Notas recebidas", com situação Pendente, Lançada ou Descartada. A
forma B (o XML só preenche o formulário de compra) foi recusada: sem lista,
quem envia precisa lançar na hora, a nota mista entra duas vezes, e o bipar
não acha nada antes do lançamento.

**Q485 (segurança).** O usuário pediu uma etapa de segurança no envio do
arquivo, preocupado com ataque de quem tem interesse no faturamento do CNPJ.
As camadas estão na §6.

**Q486 (Etapa 1).** Aprovada na conversa de 14/12: marca de insumo no produto
e marca de só para compra na embalagem.

**Q487 (ordem).** Pacote curto primeiro (saldo projetado e Etapa 1), depois
as notas. Cada onda entra em produção sozinha.

**Q488 (permissão das notas).** Ver §6.1. **(chamada)** baseada no pedido de
restringir a visão: Dono, Gerente geral e Financeiro.

**Q489 (arquivo no banco).** O XML original fica guardado no banco, numa
coluna de texto. Uma nota tem dezenas de KB; o banco de produção inteiro tem
26 MB.

## 4. Onda A: saldo projetado e insumo

### 4.1 Saldo projetado (Q480)

Telas: o extrato da conta (`financeiro-extrato.tsx`) e o extrato consolidado
(`financeiro-extrato-consolidado.tsx`). Dados: `lerExtratoAction` e
`lerExtratoConsolidadoAction` em `src/lib/actions/emporio-financeiro.ts`.

- A seção separada "Agendados" deixa de existir. As linhas agendadas (as
  baixas com data depois de hoje e as parcelas de cartão a cair, agrupadas
  por dia como hoje) entram na mesma tabela, depois das linhas até hoje.
- Uma faixa "Daqui para frente" separa as linhas até hoje das agendadas. Cada
  linha agendada leva a etiqueta **Agendado**.
- Coluna nova **Saldo**: o saldo depois de cada linha, a partir do saldo de
  abertura do período. Nas agendadas, o mesmo valor em tom secundário.
- O último saldo da lista é igual ao número "Com agendados" do topo. Os dois
  números do topo ("Saldo hoje" e "Com agendados") ficam.
- O saldo de cada linha é calculado sobre o extrato inteiro, antes do filtro
  da conferência, como o extrato consolidado já faz desde a Entrega 5. Por
  isso a coluna continua com o filtro ligado: cada número é o saldo real
  depois daquela linha. O aviso "Filtro ligado" que já existe explica isso.
  **(chamada, revista em 14/12 ao ler o código: a primeira versão escondia a
  coluna)**
- O período padrão do extrato termina hoje, e as agendadas de hoje só entram
  na lista quando o período passa de hoje. Para o último saldo sempre bater
  com "Com agendados", a lista termina com uma linha de resumo quando há
  agendadas depois do fim do período: "Mais N agendados depois de DD/MM",
  com o valor e o saldo final. **(chamada)**
- Linha agendada não tem o botão de conferir com o banco nem entra no lote.
  O "Corrigir data" da venda, que existe hoje na seção Agendados, continua.
- Ordem dentro do mesmo dia: a mesma que o extrato já usa. O saldo segue
  essa ordem.
- O texto do (i) "Sobre o saldo com agendados" e a página do Manual que
  fala da seção Agendados mudam para descrever a lista única.

Hoje o período escolhido pode terminar antes de hoje. Nesse caso não há linha
agendada e a lista fica como é.

**No extrato consolidado (chamada).** Ele já tem um saldo de abertura e um de
fechamento do conjunto dos lugares escolhidos. A coluna Saldo é o saldo do
conjunto, linha a linha, a partir desse saldo de abertura. O último saldo da
lista é o de fechamento mais as agendadas, e o topo ganha o mesmo número
"Com agendados" do extrato da conta. A gaveta não tem agendada: ela só soma o
que já aconteceu.

### 4.2 Insumo e embalagem só para compra (Q486)

- `EmporioProduct`: marca "Insumo: não se vende". Na tela do produto, um
  interruptor com o (i): "Usado na produção ou no uso da loja. Não aparece no
  Vender, no orçamento nem na tabela de preços."
- `ProductPresentation`: marca "Só para compra". Na tela da embalagem, um
  interruptor com o (i): "Aparece em Compras e na entrada de nota. Não aparece
  no Vender, no orçamento nem na tabela de preços."
- Onde some: o catálogo do Vender (`catalogo-venda.ts`), a busca e o leitor
  de código de barras do Vender (`apresentacaoDoCodigo`), o orçamento, as
  etiquetas de preço e o relatório "Sem vendas" (`produtosSemVendas`). Não
  existe uma tela de tabela de preços: o preço por loja fica na ficha do
  produto, que continua mostrando tudo. **(revisto em 14/12 ao ler o código)**
- O servidor também recusa: vender, trocar ou orçar um insumo ou uma
  embalagem só para compra devolve 422 no campo dos itens. A exceção é editar
  uma venda ou um orçamento que já tinha o item.
- Onde fica: Compras, a entrada de nota, Composição, Produzir aqui, Estoque,
  contagem, perda, transferência, custo médio.
- Uma venda antiga que já tem o item continua aberta e editável como hoje. A
  marca vale para a venda nova. **(chamada)**
- O código de barras de uma embalagem só para compra continua único na conta
  (Q359), e serve para a entrada de nota achar o item (§5.4).
- Produto marcado como insumo com embalagem que tem preço: o preço fica
  guardado e não aparece. Desmarcar traz tudo de volta.

## 5. Ondas B: notas recebidas

### 5.1 O que é uma nota recebida

Um registro novo por NF-e enviada, com os itens, as duplicatas, o emitente,
o destinatário, os totais, a chave de acesso e o XML original. A situação:

| situação | quando |
|---|---|
| Pendente | logo depois do envio |
| Lançada | depois de gerar a compra, a despesa ou a bonificação |
| Descartada | quando a pessoa diz que a nota não gera nada aqui, com motivo |

Exemplos de descarte: a transferência entre as próprias empresas (código
1.152), que já foi feita no Tibé como transferência de estoque; a devolução
de venda; a remessa para conserto. **(chamada)** O descarte pode ser desfeito
("Voltar para pendente").

A chave de acesso é única na conta. Enviar de novo uma nota que já existe,
em qualquer situação, é recusado com a mensagem "Esta nota já foi recebida em
DD/MM, situação X" e o caminho para ela.

### 5.2 A tela "Notas recebidas"

Fica em Compras, numa aba ou seção própria (lugar exato do construtor), e é
vista só por quem tem a permissão da §6.1.

```
Notas recebidas                              [Importar XML] [Bipar]
Nº 4512  Agro Embalagens  CNPJ ..01-90  R$ 3.480,00  Pendente
Nº  889  Posto Central    CNPJ ..02-11  R$   612,40  Lançada: Despesa
Nº 4498  Agro Embalagens  CNPJ ..01-90  R$ 1.120,00  Lançada: Compra
```

Filtros: situação, empresa, fornecedor, período de emissão. Cada linha abre
a nota.

### 5.3 Importar

1. "Importar XML" abre um painel para escolher um arquivo `.xml`. Um arquivo
   por vez. **(chamada)**
2. O arquivo passa pelas travas da §6. Qualquer recusa diz o motivo em
   português.
3. A empresa vem do CNPJ do destinatário, que precisa ser de uma empresa
   ativa da conta (§6.5).
4. O fornecedor vem do CNPJ do emitente (`EmporioSupplier.document`, único na
   conta). Se ainda não existir, ele é criado com nome, CNPJ, inscrição
   estadual e endereço da nota.
5. A nota fica Pendente. Nada de estoque nem de dinheiro acontece.

### 5.4 Lançar

Na nota pendente, a pessoa escolhe a **loja** (se a empresa tiver mais de
uma) e confere cada item. Para cada item, o destino:

| destino | o que gera | sugerido quando o CFOP é |
|---|---|---|
| Mercadoria | item da compra, com estoque e custo | x.101, x.102, x.403 e afins |
| Despesa | parte de uma conta a pagar, com centro de custo | x.653 (combustível), x.407 e x.556 (material de uso), x.252 e x.253 (energia), x.303 (comunicação) |
| Bonificação | entrada de estoque com custo zero, sem conta a pagar | x.910 |

A sugestão vem do CFOP (x = 1 ou 2; o CFOP de saída que vem na nota, x = 5
ou 6, segue a Q502, logo depois da Q501). Sem sugestão, a pessoa escolhe. A
tabela exata de CFOP para destino fica num arquivo de código, fácil de
estender.

**Ligar o item (mercadoria e bonificação).** O Tibé procura, nesta ordem:

1. o vínculo guardado (fornecedor + código do item na nota, `cProd`);
2. o código de barras da embalagem (`cEAN`, quando não for "SEM GTIN").

Se não achar, a pessoa escolhe o produto e a embalagem, ou cria os dois ali
mesmo. **(chamada)** Quando o item é achado pelo `cEAN` e a pessoa lança, o
vínculo por `cProd` também é gravado. Vínculo que aponta para produto ou
embalagem arquivados é ignorado: o item vem sem ligação, com o aviso "O
produto ligado antes foi arquivado". Produto marcado como insumo e embalagem
só para compra continuam valendo no vínculo e na busca pelo `cEAN`: é para
isso que as marcas existem. A quantidade da nota (`qCom`, na unidade do fornecedor `uCom`) vira
quantidade na unidade-base pela embalagem (`base_qty`). Exemplo: 2 "CX" da
embalagem "Caixa com 600" viram 1.200 etiquetas.

**Ligar o item (despesa).** A pessoa escolhe o centro de custo (a folha). A
despesa da nota usa uma folha para todos os itens de despesa. **(chamada)**

**O vínculo fica guardado** por fornecedor e código do item: destino,
produto e embalagem (ou a folha, na despesa). Na próxima nota do mesmo
fornecedor, o item já vem ligado, e a pessoa só confere. Ela pode trocar, e a
troca atualiza o vínculo.

**Custo de cada item (chamada):** o que se paga por ele. Na NF-e, o frete,
o seguro, o desconto e as outras despesas já vêm divididos por item (`prod/
vFrete`, `vSeg`, `vDesc`, `vOutro`), e os totais da nota são a soma deles.
Por isso cada item carrega a própria parte, sem rateio novo:

```
valor do item = vProd + vFrete + vSeg + vOutro + vIPI + vICMSST - vDesc
```

Na compra, o frete gravado é a soma do `vFrete` dos itens de mercadoria, e a
parte de cada item (`freight_share`) é a do XML, não a divisão que
`criarCompraAction` faz quando o frete é digitado. Na despesa, o valor de
cada item de despesa já inclui a parte dele. Assim a nota mista não precisa
de regra de rateio.

**Bonificação (chamada).** O item bonificado entra no estoque com custo zero
e fica fora do dinheiro. O valor que a nota gera em dinheiro é:

```
total a pagar = vNF - (valor dos itens de bonificação)
```

**Pagamento (chamada).**

- Com duplicatas (`cobr/dup`): cada duplicata vira uma parcela com o seu
  vencimento. Se a soma das duplicatas não for igual ao total a pagar (a
  nota pode trazer a bonificação dentro do `vNF` ou não), as parcelas vêm
  preenchidas pelas duplicatas, a tela mostra a diferença, e a pessoa ajusta
  antes de lançar. O lançamento recusa enquanto as parcelas não fecharem o
  total, como a compra de hoje já faz.
- Sem duplicatas: a pessoa escolhe à vista ou a prazo, como na compra de
  hoje. À vista, ela escolhe **uma** origem do dinheiro (conta ou gaveta)
  para a nota inteira; na nota mista, a compra e a despesa saem dessa mesma
  origem.
- Nota mista (mercadoria e despesa): cada duplicata é dividida entre a compra
  e a despesa na proporção do valor de cada parte. Os centavos que sobram vão
  para a última parcela. **(chamada)**
- A despesa usa o mesmo caminho da conta avulsa (`gravarContaAvulsaNaTx`, com
  centro de custo, guarda do período e histórico): uma conta por duplicata,
  com a descrição "NF 889, parcela 1 de 3". **(chamada)**

**Chegou ou não.** Como na compra de hoje: a pessoa marca se a mercadoria já
chegou. Se não chegou, o estoque entra quando alguém receber a compra (§5.5).

**Lançar** grava tudo numa transação: a compra, as contas, o vínculo dos
itens, e a nota passa a Lançada, com o caminho para o que gerou. As regras
de hoje continuam valendo: período fechado (`guardaDoPeriodo`), saldo
negativo, histórico (`registrarNoHistorico`).

**Desfazer.** Para lançar de novo, a pessoa cancela a compra e arquiva ou
estorna as contas pelos caminhos de hoje, e depois usa "Voltar para
pendente" na nota. O botão só aparece quando nada do que a nota gerou está
ativo. **(chamada)**

### 5.5 Bipar

O código de barras do DANFE é a chave de acesso (44 números).

- **Em Notas recebidas** (quem tem a permissão §6.1): bipar ou digitar a
  chave abre a nota.
- **Em Compras** (quem já pode receber compra hoje, `vendedor_da_loja`):
  bipar acha a compra que veio daquela nota. Se ela ainda não chegou, abre o
  painel de receber. Se a nota ainda está pendente, a mensagem diz "Esta nota
  ainda não foi lançada pelo escritório", sem mostrar valor nem itens.
  **(chamada)**
- A chave é conferida pelo dígito antes da busca. Chave inválida: "Este
  código não é uma chave de NF-e."

## 6. Segurança (Q485)

### 6.1 Quem pode

- Ver a lista, importar, lançar, descartar: **Dono, Gerente geral e
  Financeiro** (Q488). Uma ação nova em `pode()` (`src/lib/emporio/papel.ts`),
  por exemplo `"notas"`, que passa para o mesmo conjunto de `"dinheiro"`.
  Lançar pela nota não exige a chave `lancar_compra`: a permissão da nota
  cobre a compra que ela gera. **(chamada)**
- O Gestor da loja e o Vendedor não veem a lista. Eles recebem a compra pelo
  bipar (§5.5), como já recebem hoje.
- O bipar em Compras continua com a regra de hoje para receber
  (`vendedor_da_loja`). O Financeiro, que não passa nessa regra, não recebe
  mercadoria pelo bipar: ele trabalha na lista. **(chamada)**
- Cada importação, lançamento, descarte e volta para pendente vai para o
  histórico com quem, quando, a chave de acesso e o SHA-256 do arquivo.

### 6.2 O arquivo

- Só `.xml`, até 1 MB. Recusa acima disso antes de ler.
- O envio segue o padrão do OFX (`statement-imports`): JSON com o nome e o
  conteúdo em texto, conferido por Zod. Nome do arquivo até 200 caracteres.
- Limite de envios por pessoa: 30 por 10 minutos, com
  `tentativasEsgotadas` e `registrarFalha` de `src/lib/rate-limit.ts` (ou o
  equivalente que o construtor achar melhor no mesmo arquivo).

### 6.3 A leitura

- Recusa qualquer arquivo com `<!DOCTYPE` ou `<!ENTITY`, antes de entregar
  ao leitor. Isso fecha a leitura de arquivo externo, o acesso a endereço
  externo e a multiplicação de entidades na memória.
- O leitor de XML não resolve entidade externa nem expande entidade.
- Nenhum texto da nota vira HTML. O React já escapa. O XML original nunca é
  servido para o navegador abrir: se um dia houver download, ele sai como
  anexo.
- Todo valor lido é conferido: números como decimal com até 2 casas no
  dinheiro e até 4 na quantidade, datas válidas, textos cortados no tamanho
  da coluna.

### 6.4 É uma NF-e verdadeira e inteira

1. A raiz é `nfeProc`, com `NFe` e `protNFe`. Modelo 55.
2. **Protocolo:** `protNFe/infProt/cStat` é 100 ou 150 (autorizada), e o
   `digVal` do protocolo é igual ao `DigestValue` da assinatura da nota.
3. **Chave de acesso:** os 44 números de `infNFe/@Id` têm o dígito certo e
   batem com a nota: estado (`cUF`), ano e mês da emissão, CNPJ do emitente,
   modelo, série e número.
4. **Assinatura:** a assinatura XMLDSig de `infNFe` confere (canonicalização
   e digest SHA-1, como manda o leiaute da NF-e). Se alguém mudar um valor
   depois de assinada, ela quebra e a nota é recusada.
5. **Quem assinou:** o certificado da assinatura é ICP-Brasil, estava
   valendo na data de emissão, e o CNPJ dele tem a mesma raiz (8 primeiros
   números) do CNPJ do emitente. Sem isso, qualquer pessoa poderia alterar a
   nota e assinar com um certificado próprio.

   **A cadeia (chamada).** O XML traz só o certificado do emitente, sem as
   autoridades do meio. Por isso o código guarda o pacote público de
   certificados da ICP-Brasil publicado pelo ITI, com as raízes **e** as
   autoridades intermediárias, num arquivo versionado. Um script do
   `package.json` baixa o pacote de novo e mostra o que mudou, para
   atualizar quando surgir autoridade nova. Nenhuma busca pela rede na hora
   da importação (seria uma porta para o servidor acessar endereço que vem
   de fora).

   Se a cadeia não fechar, a nota é **recusada**: "Não foi possível confirmar
   o certificado de quem emitiu esta nota. Avise o suporte." A recusa vai
   para o histórico com o emissor do certificado, para o suporte saber qual
   autoridade falta no pacote. Recusar uma nota legítima por um tempo custa
   menos que aceitar uma assinada por qualquer um.

Mensagens: "A assinatura da nota não confere: o arquivo foi alterado depois
de emitido.", "Esta nota não tem a autorização da Receita.", e afins, uma por
trava.

O que fica de fora, e a tela diz: sem o certificado, o Tibé não sabe se a
nota foi cancelada depois de autorizada.

### 6.5 É desta conta

- O CNPJ do destinatário (`dest/CNPJ`) é o de uma empresa ativa da conta
  (`EmporioCompany.document`). Senão: "Esta nota é para o CNPJ X, que não é
  de nenhuma empresa desta conta."
- A chave de acesso é única por conta (§5.1).
- Todo modelo novo tem `tenant_id` e entra em `TENANT_SCOPED_MODELS`.

### 6.6 Ninguém lança sozinho

Importar só cria a nota pendente. Estoque e dinheiro só nascem no lançamento,
por uma pessoa com a permissão, e passam pelas regras de hoje.

### 6.7 Repositório público

Nenhuma nota real nos testes nem nos roteiros. Os testes montam XML
inventado, com CNPJ de teste, e assinam com um certificado de teste gerado no
próprio teste. Para a trava 5 (ICP-Brasil) o teste injeta a raiz e a
intermediária de teste pela mesma porta que o código usa para o pacote real.
O pacote do ITI é público e pode ir para o git.

A prova com nota real (a cadeia do pacote fecha com os certificados que os
fornecedores usam de verdade) é feita com os XML que a Agromax mandar (§10),
na máquina, fora do git, antes do merge da onda B1.

## 7. Dados (resumo, os nomes ficam com o construtor)

- `EmporioProduct`: marca de insumo (booleano, falso por padrão).
- `ProductPresentation`: marca de só para compra (booleano, falso por
  padrão).
- Nota recebida: empresa, fornecedor, chave de acesso (única na conta),
  número, série, data de emissão, totais (`vProd`, `vFrete`, `vDesc`, `vNF`
  e os impostos que entram no custo), situação, motivo do descarte, quem
  importou, SHA-256 do arquivo, o XML original em texto, o caminho para a
  compra e para as contas geradas.
- Item da nota: número do item, código e descrição do fornecedor, `cEAN`,
  CFOP, `uCom`, `qCom`, `vUnCom`, valores do item, e o destino, produto,
  embalagem e folha escolhidos no lançamento.
- Duplicata da nota: número, vencimento, valor.
- Vínculo do item do fornecedor: fornecedor, código do item, destino,
  produto, embalagem, folha. Único por fornecedor e código.
- Tabelas novas que apontem para `Property` entram no `wipeDemoData`.

## 8. Ordem de entrega (Q487)

| onda | conteúdo |
|---|---|
| A | saldo projetado (§4.1) e insumo e embalagem só para compra (§4.2) |
| B1 | modelo da nota, leitura e travas (§6), importar, lista, descartar (§5.1 a §5.3) |
| C | vendedor, comissão, crédito do franqueado fora do total, inscrição estadual no impresso (§11, Q495: antes da B2) |
| B2 | lançar: destinos, vínculo, custo, pagamento, nota mista (§5.4) |
| B3 | bipar em Notas recebidas e em Compras (§5.5), Manual |

Cada onda tem plano, revisão, roteiro de navegador provado nos dois sentidos,
juiz e aprovação do usuário antes do merge. Migração no Neon com ensaio em
ROLLBACK antes do push.

## 9. O que fica com o construtor

- Nomes de modelo, campo, rota e action.
- A biblioteca de XML e de assinatura. Precisa: não resolver entidade
  externa, canonicalização C14N para conferir a assinatura, e conferir a
  cadeia do certificado (o `crypto.X509Certificate` do Node serve para a
  cadeia).
- Onde exatamente a lista fica dentro de Compras, e o desenho do painel de
  lançar.
- A tabela de CFOP para destino, dentro do que a §5.4 diz.
- Como a nota guarda o caminho para o que gerou.

## 10. Para a Agromax (não bloqueia)

- Mandar 2 ou 3 XML reais de fornecedores diferentes, fora do git, para o
  teste de olho humano (nunca para a suíte).
- Dizer quais insumos marcar além da etiqueta.
- Dizer se compram de produtor rural com NF-e emitida por CPF (a B1 recusa).
  Respondido em 14/12: **sim** (Q497).
- ~~Mandar 1 XML real de compra de produtor rural emitida por CPF~~: não é
  mais preciso (Q500).

**Prova com XML real (14/12/2026).** Dois XML da Agromax, fora do git, em
`docs/financeiro-emporio-14122026/xmls/`. O primeiro passou em todas as
travas. O segundo passou em tudo até o certificado e foi recusado nele: quem
assinou foi "www.fsist.com.br (SEM VALIDADE JURÍDICA)", com certificado
vencido em 2023. É uma cópia baixada de um site que troca a assinatura do
fornecedor pela dele; não é o XML original.

**Q496 (XML baixado de site).** Continua recusado, mas com aviso claro, e
não com "Avise o suporte": quando a folha do certificado não fecha cadeia na
ICP-Brasil, a recusa diz que o XML não traz a assinatura original do
fornecedor e pede o XML ao fornecedor. **(chamada)** o código da recusa e o
texto exato ficam com o construtor; o "Avise o suporte" fica só para o
certificado ilegível.

**Q497 (produtor rural por CPF).** A nota de emitente CPF passa a ser aceita.
A regra da §6.4 para esse caso (certificado e-CPF do próprio produtor, com o
mesmo CPF, ou o certificado da Secretaria da Fazenda na nota avulsa) espera
um XML real de produtor rural. Entra na B1 antes do merge dela, junto com a
Q496. A chave de acesso de emitente CPF traz o CPF nas posições do CNPJ,
completado com zeros à esquerda.

**Q499 (revê a Q496, decisão do usuário em 14/12, noite).** O XML cuja
assinatura não fecha cadeia na ICP-Brasil (o do FSist) pode ser **aceito**
por Dono, Gerente geral e Financeiro. São os mesmos papéis que já abrem as
Notas recebidas (`pode(papel, "notas")`), então quem importa nota pode
aceitar. Primeiro vem a recusa com o aviso claro da Q496, com um sinal de
que pode ser aceita; a tela mostra "Aceitar mesmo assim", pede confirmação e
reenvia com a marca de aceite. Só caem as travas do certificado (cadeia,
validade na data e CNPJ do certificado). Continuam valendo: a assinatura tem
de conferir com o certificado que veio no XML (o arquivo não pode ter sido
mexido depois de assinado), o protocolo, a chave, os valores, o destinatário
ser uma empresa da conta e a nota repetida. A nota aceita assim fica marcada
("assinatura não oficial", com quem aceitou e o emissor do certificado), a
marca aparece na lista e no detalhe, e o Histórico registra o aceite.
Certificado ilegível continua recusado sem aceite ("Avise o suporte").

**Q500 (revê a Q497, decisão do usuário em 14/12, noite).** A Agromax
explicou que a nota de produtor rural costuma vir impressa junto com a
mercadoria, às vezes por e-mail, e muitas vezes nem é nota fiscal, mas gera
estoque. Esse caso já é coberto por Compras, Lançar compra. A B1 só aceita o
XML emitido por CPF quando ele vier, sem esperar um XML real: a regra é a da
Q497 (certificado e-CPF do próprio produtor, com o mesmo CPF, ou certificado
da Secretaria da Fazenda na nota avulsa, os dois fechando cadeia na
ICP-Brasil), provada com XML inventado na suíte. O fornecedor nasce com o
CPF no documento. Quando a assinatura não fechar, vale a Q499. **(chamada,
do juiz)** o certificado da Secretaria da Fazenda é reconhecido só pelo CN
do titular ("SECRETARIA" e "FAZENDA", ou "SEFAZ") e só sendo de pessoa
jurídica; conferir com um certificado real quando aparecer (dívida 5.64).

**Q501 (B2, decisão do usuário em 14/12, noite).** Quem pode lançar nota
(Dono, Gerente geral e Financeiro, `pode(papel, "notas")`) cria o produto e a
embalagem de dentro do painel de lançar, mesmo sem a chave `cadastrar_produto`
(o Financeiro nunca a tem, e é quem mais lança nota). Fora da nota, a regra da
chave continua como é hoje.

**Q502 (decisão do usuário em 15/12, depois do juiz final).** O XML que o
fornecedor manda traz o CFOP de SAÍDA dele (5.xxx no estado, 6.xxx de fora);
o 1.xxx e o 2.xxx da §5.4 são a escrituração do destinatário e não vêm na
nota. Com a regra "x = 1 ou 2", nenhuma nota real recebia sugestão (as duas
notas reais da Agromax trazem 5.403 e 5.101). A sugestão passa a ler também o
CFOP de saída, pelos mesmos três últimos números da tabela da §5.4:

| CFOP de saída do fornecedor | sugere |
|---|---|
| x.101, x.102, x.401, x.403, x.405 (x = 5 ou 6) | Mercadoria |
| x.910 | Bonificação |
| x.653, x.656, x.667 (combustível para consumidor final) | Despesa |
| o resto | nada |

O material de uso não se distingue pelo CFOP do fornecedor (sai como venda
comum): a sugestão diz Mercadoria e o vínculo guardado aprende a Despesa na
primeira nota. Os CFOP de entrada (1.xxx e 2.xxx) continuam valendo. Continua
sendo só sugestão: a pessoa confere cada item.

**Q503 (decisão do usuário em 15/12).** Os outros achados do juiz final entram
na mesma onda de correção: a nota de fornecedor arquivado diz o que fazer
antes de lançar; a recusa da cadeia do certificado vai para o Histórico com
o emissor (§6.4.5); o Histórico guarda o SHA-256 inteiro (§6.1); a data
recusada na despesa à vista aparece embaixo de Data da compra.

## 11. Onda C: vendedor, comissão e crédito do franqueado

Origem: a reunião gravada de 14/12/2026 com a Agromax, os prints e nove
áudios da Laiza no mesmo dia (fora do git, em
`docs/financeiro-emporio-14122026/novas-demandas+comissao-vendedor/`).

### 11.1 Por que

Hoje o vendedor da venda e do orçamento é sempre um usuário do sistema
(`src/lib/emporio/vendedores.ts`), vem marcado com quem lança e é
obrigatório. A Agromax precisa de vendedor que não é usuário (inclusive o
"Site", para os pedidos de lá), de um percentual de comissão por vendedor, e
de saber quanto cada um tem a receber, sem encher o A pagar da Cláudia.

E o crédito do franqueado, que hoje é cobrado a mais do cliente (Q302, de
11/11), deve deixar de ser: o cliente paga só o que comprou.

### 11.2 Decisões do usuário (14/12/2026, à tarde)

**Q490 (crédito do franqueado).** O cliente paga só os itens menos o
desconto, mais o frete. O crédito do franqueado sai do total a pagar e passa
a ser **custo da loja**: despesa de comissão no Resultado e na DRE, e
crédito no extrato do franqueado. Substitui a Q302 e a parte da Q303 que
deixava o crédito fora do Resultado. Em produção, nenhuma venda tem crédito
(conferido em 14/12); 61 orçamentos da Da Mata têm, e passam a mostrar o
total sem ele. As regras da devolução (Q379) e da ficha do cliente (Q386)
que dependem do crédito cobrado do cliente deixam de valer para as vendas
novas: na devolução, o cliente recebe só os itens, e o crédito do
franqueado diminui na mesma proporção.

**Q491 (cadastro de vendedor).** Cadastro próprio, como o do franqueado:
nome, telefone e documento opcionais, percentual de comissão **opcional**,
arquivar. Pode ser ligado a um usuário do sistema (no máximo um vendedor
por usuário) ou não ser de ninguém.

**Q492 (vendedor ou franqueado).** Numa venda ou num orçamento, o Vendedor
é **opcional**, e o vendedor e o franqueado **não vão juntos**: escolher um
apaga o outro na tela, e a action recusa os dois juntos. O usuário que
lançou continua gravado à parte, como hoje, para auditoria.

**Q493 (base e momento).** A comissão é o percentual do vendedor sobre o
valor dos itens já com o desconto, **sem o frete**, gerada ao fechar a
venda, mesmo fiado. O percentual e o valor ficam gravados na venda (mudar o
cadastro depois não mexe na venda antiga). A devolução tira a comissão na
proporção do que voltou; a venda cancelada tira tudo. Sem percentual, a
comissão é zero, mas o vendedor fica na venda e no relatório.

**Q494 (pagar a comissão).** Igual ao "Pagar crédito" do franqueado (Q304):
extrato com as comissões (venda, data, valor) e os pagamentos; o saldo é
calculado, **nunca gravado**; pagar registra valor (até o saldo), data,
forma e de onde sai (gaveta do turno ou conta bancária), entra no Histórico
e pode ser cancelado. **Não gera conta a pagar.**

**Q495 (ordem).** A Onda C vem antes da B2.

### 11.3 Chamadas minhas (o usuário pode corrigir)

- **Vendedor que vem marcado:** o ligado a quem está lançando, se houver;
  dá para trocar ou deixar sem vendedor. O Caixa continua escolhendo.
- **Quem aparece na lista:** os vendedores ativos da conta, em todas as
  lojas. A regra de hoje, que limita o vendedor-usuário às lojas dele, não
  vale para o cadastro novo.
- **Cadastro inicial:** a migração cria um vendedor, sem percentual, para
  cada usuário que já aparece como vendedor numa venda ou num orçamento, e
  liga as vendas e os orçamentos a ele. Nada se perde no relatório.
- **Onde fica:** ao lado de Franqueados. Quem edita e quem paga são os
  mesmos de lá.
- **A despesa conta uma vez:** a comissão do vendedor e o crédito do
  franqueado entram no Resultado e na DRE como despesa de comissão na data
  da venda (competência); o pagamento só quita o extrato e aparece no fluxo
  de caixa como saída, sem virar despesa de novo.
- **Relatório de vendas:** a vista por vendedor passa a ser pelo cadastro
  novo, com "Sem vendedor" e, à parte, as vendas de franqueado, e mostra a
  comissão gerada no período.
- **Inscrição estadual:** o impresso do orçamento e da venda (A4 e cupom)
  mostra a inscrição estadual do cliente quando ele tem (o cadastro já tem o
  campo; o impresso não mostra).
- **Branch:** a Onda C sai da `main`, independente da B1, para entrar em
  produção sem esperar os XML reais.

### 11.4 Fora da Onda C (a própria Agromax adiou)

- Comissão por meta, por equipe e por produto (o produto com percentual
  próprio, por cima do vendedor). O cadastro da Onda C não impede nenhuma
  delas.
- O orçamento em duas ou três colunas ("não vão gastar energia nem tempo
  com isso agora").
- Emitir NF-e de saída: depois que a venda estiver redonda.
- Pedido da WBuy cair como orçamento no Tibé: na migração do servidor.

### 11.5 Seria fracasso, mesmo funcionando

- A comissão ou o crédito entrarem duas vezes no Resultado (na venda e no
  pagamento).
- Uma venda gerar comissão de vendedor e crédito de franqueado juntos.
- Uma comissão virar conta a pagar.
- Mudar o percentual do vendedor alterar venda já fechada.

## 12. Onda D: o crédito do franqueado volta a ser cobrado do cliente

Origem: três áudios da Laiza de 15/12/2026 (fora do git, em
`docs/financeiro-emporio-15122026/audios/`). Ela explica que, ao pedir a
Q490, "bugou": o crédito do franqueado tinha mesmo de somar. O caso real: o
representante vende a semente ao cliente por R$ 180, a tabela dele é
R$ 150; o cliente paga R$ 180, o pedido impresso mostra R$ 180, e por dentro
a loja fica com R$ 150 e os R$ 30 são crédito do representante. A parte do
vendedor e da comissão da Onda C está certa e fica.

**Q504 (decisão do usuário em 15/12).** O crédito do franqueado volta a ser
como antes da Onda C. O cliente paga os itens, menos o desconto, mais o
frete, **mais o crédito**. O impresso do orçamento e da venda (A4 e cupom)
reparte o crédito no preço dos itens e mostra só o total completo, sem linha
de crédito (como a Q308). O crédito vai para o extrato do franqueado e fica
fora do Resultado e da DRE, nem receita nem despesa (como a Q303). A
devolução e a ficha do cliente voltam às regras da Q379 e da Q386. Revoga a
Q490. O vendedor, a comissão, "vendedor ou franqueado" e a inscrição
estadual do cliente no impresso (Q491 a Q494 e as chamadas da §11.3) ficam.

**Q505 (decisão do usuário em 15/12).** As vendas já feitas na regra da
Q490 ficam como foram feitas: em produção, duas (números 4 e 5, R$ 10 de
crédito cada, conferido só lendo em 15/12). A regra antiga vale para as
vendas novas; nada é regravado em produção.

*Correção de 15/12, pelo ensaio da migração em produção:* é **uma** venda,
não duas. A venda 4 foi criada em 14/12 às 18:48 UTC, antes da migração da
Onda C (21:06 UTC), e o cliente pagou R$ 95 (itens mais o crédito): ela foi
feita na regra antiga e fica cobrada. Só a venda 5 (15/12, paga R$ 85) fica
na regra da Q490. A leitura de antes estava 3 horas deslocada: o driver `pg`
desta máquina lê `timestamp without time zone` como hora local. A decisão
não muda (cada venda fica como foi feita), e a migração, com corte em
2026-12-14 21:00 UTC, já faz isso.

**Q506 (decisão do usuário em 15/12).** A Laiza pediu a inscrição estadual
no impresso. A do cliente já sai desde 14/12; o pedido é a **da empresa**,
no cabeçalho, ao lado do CNPJ, quando existir. O cadastro da empresa ganha
o campo.

**Q507 (decisão do usuário em 15/12).** A Onda D vem antes da frente da nota
impressa (lançar a nota pela chave, sem o XML).

## 13. A nota que chega só no papel (contexto da próxima frente, 15/12)

Este trecho guarda o contexto. A frente própria terá spec própria.

**O que existe hoje para a nota impressa:**

- Pedir o XML ao fornecedor (quem emite tem de entregá-lo a quem compra).
- Baixar o XML pelo FSist com a chave do DANFE e enviar ao Tibé: funciona, com
  o aviso de assinatura não oficial e o aceite (Q499).
- Lançar à mão em Compras: gera estoque e contas a pagar, mas não guarda a
  chave nem a nota.
- A chave sozinha não traz a nota: a Receita só entrega o XML completo a quem
  se identifica com o certificado digital (A1) do CNPJ comprador.

**Os três caminhos apresentados ao usuário:**

| caminho | o que resolve | custo e risco |
|---|---|---|
| A. Buscar na Receita com o certificado A1 | As notas emitidas contra o CNPJ chegam sozinhas, antes da mercadoria. | Grande: guardar o certificado com segurança, consultar a Receita, manifestar o recebimento. Cada empresa cadastra o seu. |
| B. Lançar a nota impressa pela chave | Bipa ou digita a chave e preenche fornecedor, itens e duplicatas; a chave fica guardada, a duplicidade é barrada e o bipar em Compras funciona igual. | Médio. Não prova que a nota é verdadeira: vale o que foi digitado, como no Lançar compra. |
| C. Receber o XML por e-mail | O fornecedor manda para um endereço do Tibé e a nota entra pendente. | Médio. Depende de o fornecedor mandar ao endereço certo. |

O usuário escolheu o **B** ("vamos seguir com a frente para o caminho B").

**O que o desenho do B precisa decidir.** Em 15/12 o usuário mandou à Laiza
seis perguntas, e o desenho espera as respostas:

1. Quem pega o papel primeiro: a loja que recebe a mercadoria ou o escritório?
2. O que fazem hoje com ele (lançam à mão, pedem o arquivo, baixam por site,
   guardam para depois)?
3. Quantas notas assim por semana, e se são sempre dos mesmos fornecedores.
4. O que dá trabalho ou dá errado hoje.
5. Se o XML dessa nota às vezes chega depois, por e-mail.
6. Se precisam dos itens um a um ou basta fornecedor, total e parcelas.

**O que cada resposta muda:**

- **Perguntas 1 e 2:** a tela. É Notas recebidas, com a permissão da §6.1, ou o
  receber da loja, em Compras.
- **Perguntas 4 e 6:** o tamanho. Há duas formas:
  - uma nota digitada completa, no mesmo lugar das notas pelo XML. Ela exige
    tornar opcionais `xml`, `sha256`, `file_name` e `protocol` em
    `EmporioReceivedInvoice` e marcar a origem;
  - só a chave presa ao Lançar compra, única na conta e achada pelo bipar.
- **Pergunta 5:** se a nota digitada pode receber o XML depois e virar
  conferida, com a assinatura checada contra o que foi digitado.
