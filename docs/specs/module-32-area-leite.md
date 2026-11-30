# Módulo 32: Área Leite

**Origem:** `docs/area-funcional-confinamento/` (no histórico do git) (o arquivo da Área Leite, versão
0.2, 40 seções e 30 critérios de aceite). O nome do arquivo tem travessão, por
isso não é citado literalmente aqui; leia com:

```
unzip -p "<caminho>" word/document.xml | sed -e 's/<[^>]*>/ /g'
```

**Decisões tomadas com o usuário em 2026-09-01** (as três fases) **e em
2026-09-02** (as quatro da Fase 1), por entrevista, antes de qualquer código.
Este documento registra o motivo de cada uma: é o motivo que permite revisitar
a decisão sem repetir a discussão.

> O documento do cliente se declara "em construção, sujeito a análise e
> alterações". Se a equipe TIBÉ alterá-lo, confira esta spec contra a versão
> nova antes de continuar.

---

## 1. O que a área é, e o que ela não é

O §1 é explícito: **não é um sistema zootécnico**. É o básico da atividade
leiteira para o pequeno produtor. O §38 lista vinte controles que ficam
deliberadamente de fora (produção por vaca, brinco, CCS, CBT, gordura,
reprodução, curva de lactação, integração com ordenhadeira).

O §3 dá o princípio: **o controle é coletivo**. O produtor diz "tenho 25 vacas
em lactação e produzi 420 litros hoje", e o sistema calcula a média. Não existe
animal identificado nesta área.

O que o produtor precisa responder (§2): quantas vacas estão produzindo, quantos
litros saíram, onde o leite está, de quem ele é, quanto foi vendido e quanto
falta receber.

---

## 2. As três fases

Decisão do usuário em 2026-09-01: a área entra em **três fases, com aprovação
entre elas**. O documento é grande demais para uma rodada, e as três partes têm
riscos diferentes.

| fase | seções | o que fecha |
|---|---|---|
| **1** | §4 a §11 | lactação, produção, média por vaca, histórico |
| **2** | §12 a §22 | tanque, ponto de coleta, leite de terceiros |
| **3** | §23 a §30 | venda, comprador, fechamento por período, Financeiro |

**Esta spec detalha a Fase 1.** A seção 12 guarda a análise estrutural das
fases 2 e 3, para que ela não seja refeita do zero.

A Fase 2 é o coração da área, e é onde está a única exigência sem paralelo no
sistema (saldo por proprietário dentro do mesmo tanque). A Fase 1 existe antes
dela porque é a que o produtor usa todo dia, e porque a média por vaca do §10
depende só dela.

---

## 3. A Fase 1 são dois números derivados

Não há volume armazenado ainda: o tanque é Fase 2. O que a Fase 1 entrega são
**dois contadores, e nenhum dos dois é gravado** (invariante 2):

1. **Vacas em lactação:** o dobramento dos registros de lactação até uma data.
2. **Litros produzidos num período:** a soma dos registros de produção.

A média por vaca (§10) é a divisão de um pelo outro, e por isso também não é
gravada em lugar nenhum.

O §37.1 e o §37.4 fecham a fronteira com o Rebanho: registrar leite não muda a
quantidade de animais, e entrar ou sair da lactação também não. O §37.2 diz por
quê: **"em lactação" é uma condição, não uma categoria**. Uma vaca em lactação
continua contada uma única vez, no `AnimalBatch` da categoria dela.

Consequência prática: a Área Leite **não escreve no livro-razão do rebanho**.
Nenhuma `HerdMovement`, nenhum `AnimalBatch` tocado. Se você se pegar
importando `herd-ledger`, parou no lugar errado.

---

## 4. As quatro decisões da Fase 1

### 4.1. O lote leiteiro é uma entidade nova e leve

O §6 fala em "Lote 1, vacas em maior produção", "lote recém-paridas". O sistema
já tem `AnimalBatch`, e a tentação é reusar.

**Não é a mesma coisa.** O `AnimalBatch` é definido por categoria e quantidade,
e o §37.3 diz que os animais de um lote leiteiro **continuam pertencendo às
categorias já definidas no Rebanho**. Reusar obrigaria o produtor a fatiar o
rebanho por critério de produção, que é exatamente o controle complexo que o §1
recusa.

Fica um model próprio, `MilkGroup`: nome, fazenda, observação, arquivável. Ele
**não conta cabeça**, não duplica animal e não aparece em nenhuma soma do
Rebanho. O §6 é literal sobre a ambição dele: "nesta primeira versão, o lote
servirá apenas como uma forma simples de organização".

Texto livre foi descartado porque erro de digitação vira lote novo, e o
histórico por lote deixa de ser confiável no primeiro mês.

### 4.2. A contagem de vacas é por fazenda, e o lote é um rótulo

O §34 e o §35 mostram **um número só**: "Vacas em lactação: 32". O §4 pede a
quantidade atual da fazenda.

Saldo por lote foi descartado para a Fase 1 por dois motivos. Ele obrigaria todo
registro a escolher um lote (ou a inventar um balde "sem lote", que é a mesma
complexidade com nome pior), e quebraria a frase mais natural do WhatsApp:
"estou com 32 vacas dando leite" não diz lote nenhum.

O lote continua sendo gravado no registro, quando informado, e serve para
filtrar o histórico. **O que ele não faz é ter saldo próprio.**

Se o uso real pedir média por vaca de cada lote, o lugar de mexer é o
dobramento da seção 6.1, e a mudança é aditiva: passar a chave de `property_id`
para `(property_id, group_id)`.

### 4.3. Cada registro de produção é uma linha, com turno

O §9 aceita as duas formas: "produzi 500 litros hoje" e "300 de manhã e 180 à
tarde". O §9.2 manda o TIBÉ somar.

Cada registro é **uma linha**: data, litros, turno (`dia`, `manha`, `tarde`,
`noite`). A produção do dia é a soma das linhas daquela data, **nunca um campo
gravado**. O formulário continua sendo um só, com os três campos de ordenha, e
grava até três linhas de uma vez.

Uma linha por dia com três colunas foi descartada porque o caminho do WhatsApp
chega em pedaços: "tirei 300 de manhã" às nove, "mais 180 à tarde" às cinco.
Com linha por dia, o segundo registro vira uma edição, e o handler passa a
depender de achar a linha certa antes de gravar. Com linha por registro, é
sempre um `insert`.

O turno `dia` existe para o caso do §9.1, e não é o mesmo que ordenha não
informada: ele diz "este número é o dia inteiro".

### 4.4. Nada é editado nem apagado: cancela e registra de novo

O §37.11 exige histórico de tudo. Registro errado recebe `cancelled_at`, sai
das somas e **fica na lista**, marcado. É o mesmo padrão do cancelamento de
estadia, e evita que a média por vaca de um mês fechado mude sem rastro.

---

## 5. Modelo de dados

Três models e dois enums, todos novos. Nenhum model existente é alterado, e
nada entra em `RelatedModule` nesta fase: a Fase 1 não gera dinheiro.

Os três entram em `TENANT_SCOPED_MODELS` (invariante 1), e
`npm run test:isolation` reprova se esquecer.

```prisma
enum LactationEntryType {
  /// "Estou com 32 vacas dando leite": define o valor absoluto.
  definir
  /// "Entraram 4 vacas no leite": soma.
  entrada
  /// "Sequei 3 vacas": subtrai.
  saida
}

enum MilkShift {
  /// §9.1: o número é o dia inteiro, sem detalhar ordenha.
  dia
  manha
  tarde
  noite
}

/// §6: agrupamento leiteiro, puramente organizacional. NÃO conta cabeça e não
/// aparece em soma nenhuma do Rebanho (§37.3).
model MilkGroup {
  id          String    @id @default(cuid())
  tenant_id   String
  property_id String
  name        String
  notes       String?
  /// Desativar, nunca apagar: mesmo padrão de Property, Pasture e Contact.
  archived_at DateTime?
  created_at  DateTime  @default(now())
}

/// §4 e §7. A contagem vigente NUNCA é gravada: é o dobramento destas linhas
/// (invariante 2, e seção 6.1 da spec).
model LactationEntry {
  id          String             @id @default(cuid())
  tenant_id   String
  property_id String
  type        LactationEntryType
  /// Sempre positivo. O sinal quem dá é o `type`.
  quantity    Int
  recorded_at DateTime
  notes       String?
  /// §4: pasto é informação opcional do registro, não eixo de saldo.
  pasture_id  String?
  group_id    String?
  cancelled_at DateTime?
  recorded_by_user_id String?
  created_at  DateTime           @default(now())
}

/// §8 e §9. Uma linha por registro. O total do dia é a soma, nunca um campo.
model MilkProduction {
  id          String    @id @default(cuid())
  tenant_id   String
  property_id String
  /// Litros. Decimal porque o produtor mede em litros com fração.
  liters      Decimal   @db.Decimal(12, 2)
  shift       MilkShift
  recorded_at DateTime
  group_id    String?
  notes       String?
  cancelled_at DateTime?
  recorded_by_user_id String?
  created_at  DateTime  @default(now())
}
```

⚠️ **O §8 lista "quantidade de vacas em lactação" como campo opcional do
registro de produção, e ele NÃO existe no model.** Isso é deliberado: gravá-lo
ali criaria uma segunda fonte para o mesmo número, e as duas divergiriam no
primeiro mês. O campo existe **no formulário**, e quando preenchido grava um
`LactationEntry` do tipo `definir` na mesma data, dentro da mesma transação. O
produtor vê o que o §8 pede, e o sistema continua com uma fonte só.

---

## 6. Regras de cálculo

### 6.1. Contagem vigente numa data

```
vacasEmLactacao(fazenda, data) =
  a partir do último `definir` com recorded_at <= data,
  somar as `entrada` e subtrair as `saida` posteriores a ele
  (ordenado por recorded_at, desempate por created_at),
  ignorando tudo que tem cancelled_at
```

Antes do primeiro `definir` a contagem é **indefinida**, e não zero. Zero é uma
afirmação ("não tenho vaca em lactação"); indefinido é a ausência de resposta, e
a tela precisa dizer coisas diferentes nos dois casos.

Um `entrada` anterior ao primeiro `definir` não inventa contagem: ele fica no
histórico e entra na conta assim que existir um `definir` antes dele. É o preço
de deixar o produtor registrar na ordem que quiser.

### 6.2. A contagem nunca fica negativa

"Sequei 3 vacas" com 2 em lactação é **recusado**, com
`field: "quantity"` e a frase dizendo quantas existem. Mesmo tratamento da saída
parcial do confinamento.

A conferência vale para a data do registro **e para todas as datas seguintes**:
lançar uma saída retroativa que zera o passado e deixa o presente negativo é o
mesmo erro, só que mais difícil de ver.

### 6.3. Média por vaca (§10)

```
mediaPorVaca(periodo) =
  litros do periodo / soma, dia a dia, das vacas em lactacao naqueles dias
```

É litros por vaca/dia, e degrada corretamente para o caso de um dia só, que é o
exemplo do §10 (450 litros, 30 vacas, 15 litros por vaca).

**Dias sem contagem conhecida saem dos dois lados da divisão**, numerador e
denominador, e a tela informa quantos dias entraram na conta. A alternativa
(dividir pelo número de hoje) daria média errada em qualquer mês em que o
rebanho leiteiro mudou de tamanho, que é todo mês.

Quando nenhum dia do período tem contagem conhecida, a média **não aparece**:
mostra traço, que é o campo vazio da convenção de UI, e não zero.

### 6.4. As seis janelas do §11

Hoje, ontem, semana, mês, mês anterior e acumulado no ano. Cada uma devolve
**total produzido, média diária e média por vaca**.

**A média diária divide pelos dias COM REGISTRO de produção**, e não pelos dias
corridos da janela (decisão do usuário, 14/09/2026): uma fazenda com um só
registro de 120 L lia "média diária 0,49 L" no ano. A tela mostra "N de M dias
com registro" quando faltam dias, como a média por vaca já fazia.

Os limites de dia são calculados em `America/Sao_Paulo`, como já fazem
`src/lib/actions/confinement.ts` e `src/lib/actions/financial-reports.ts`. O
servidor da Vercel roda em UTC, e "produção de hoje" calculada em UTC muda de
dia às 21h para o produtor.

"Semana" é os últimos sete dias, incluindo hoje, e não a semana do calendário: o
§11 não define, e sete dias corridos é o que responde "minha produção caiu?".
Registrado aqui porque é uma escolha, não uma leitura.

---

## 7. Contrato de API

Guard: **`guard("leite", ...)` não existe.** Reusa `"rebanho"`, com
`{ profile: "fazenda" }`, pelo mesmo motivo que o Confinamento reusa: a matriz
do PRD §5.2 não tem linha para Leite, e inventar uma seria decidir permissão sem
o cliente. `OPERADOR` escreve, `VISUALIZADOR` lê, que é o comportamento certo.

| método | rota | o que faz |
|---|---|---|
| GET | `/api/v1/milk/groups` | lista lotes leiteiros (exclui arquivados por padrão) |
| POST | `/api/v1/milk/groups` | cadastra lote (§6) |
| PATCH | `/api/v1/milk/groups/[id]/archive` | arquiva ou desarquiva |
| GET | `/api/v1/milk/lactation` | histórico de registros de lactação, com a contagem vigente |
| POST | `/api/v1/milk/lactation` | registra `definir`, `entrada` ou `saida` (§4, §7) |
| POST | `/api/v1/milk/lactation/[id]/cancel` | cancela um registro (§37.11) |
| GET | `/api/v1/milk/production` | lista registros, com filtro por período e lote |
| POST | `/api/v1/milk/production` | registra produção, até três turnos de uma vez (§8, §9) |
| POST | `/api/v1/milk/production/[id]/cancel` | cancela um registro |
| GET | `/api/v1/milk/summary` | o painel: hoje e as seis janelas do §11 |

Regra de negócio em `src/lib/actions/`, rota fina (invariante 6). A ordem de
entrega é action, rota, tela.

Recusas usam o vocabulário já em uso no projeto, com `field` apontando o campo:
`SALDO_INSUFICIENTE` (§6.2), `QUANTIDADE_INVALIDA`, `FAZENDA_OBRIGATORIA`,
`LOTE_DE_OUTRA_FAZENDA`.

---

## 8. A tela `/leite`

Entra no menu **já na Fase 1**, dentro do grupo "Operação", ao lado de Rebanho.
Mostra só o que existe: os blocos de armazenamento e de dinheiro do §34 chegam
com as fases 2 e 3.

⚠️ **O grupo "Operação" nasce fechado.** Foi assim que o Confinamento subiu em
01/09 e gerou a pergunta "cadê o Confinamento?" no mesmo dia. Vale conferir na
validação ao vivo que o item aparece depois de expandir, e considerar se o
grupo deveria abrir sozinho quando a rota atual está dentro dele.

Blocos da Fase 1:

- **Hoje:** vacas em lactação, litros produzidos, média por vaca. Os três com
  traço quando o dado não existe, nunca zero inventado.
- **Registrar produção:** data, litros do dia **ou** manhã/tarde/noite, lote
  opcional, vacas em lactação opcional (que grava o `definir` da seção 5),
  observação.
- **Lactação:** a contagem atual, com os três botões do §7 (definir, entraram,
  secaram).
- **Histórico:** as seis janelas do §11, e a lista de registros com o cancelado
  visível e marcado.
- **Lotes:** cadastro e arquivamento, discreto. É §6, não é o assunto da tela.

Convenções que a tela precisa respeitar, e que o `npm run check` cobra:
`<input type="number">` é proibido (usar o campo do kit, que passa por
`src/lib/numero-br.ts`), cor crua do Tailwind é proibida, todo campo do `ORDEM`
renderiza o próprio `error=`, e painel de escrita sai do kit.

---

## 9. WhatsApp (§36)

Os handlers nascem e são testados; **as intenções não são emitidas**. O
classificador do n8n está congelado por decisão do usuário até o sistema estar
revisado, e essa decisão continua valendo. O mesmo já aconteceu com as missões
3 e 4 do Módulo 31.

Intenções da Fase 1, com os parâmetros que o handler lê:

| intenção | parâmetros | §36 |
|---|---|---|
| `registrar_producao_leite` | `litros` ou `manha`/`tarde`/`noite`, `data`, `lote`, `fazenda` | "tirei 480 litros hoje" |
| `definir_vacas_em_lactacao` | `quantidade`, `data`, `lote`, `fazenda` | "estou com 32 vacas dando leite" |
| `registrar_entrada_lactacao` | `quantidade`, `data`, `lote`, `fazenda` | "entraram mais 4 vacas" |
| `registrar_saida_lactacao` | `quantidade`, `data`, `lote`, `fazenda` | "sequei 3 vacas" |

⚠️ **São QUATRO, e não as três que esta seção previa.** A versão anterior tinha
um `ajustar_vacas_em_lactacao` com o sentido em `parameters`, e implementar
mostrou que o sentido seria justo a parte que o classificador erra: "entraram 4
vacas" e "sequei 4 vacas" carregam o mesmo número e diferem só no verbo, e
confundir os dois erra a contagem em oito cabeças, no sentido errado. Mesmo
argumento que separou as quatro do confinamento.

O §36 mostra o TIBÉ confirmando antes de gravar em todos os casos, e a lição do
estoque vale aqui: **"não, deixa pra lá" não pode gravar**. O contrato vai para
`docs/n8n-whatsapp-workflow.md` junto com o handler, mesmo sem o classificador
emitir, porque foi a ausência do parâmetro no contrato que fez o pasto chegar
por acaso no Módulo 31.

Uma frase que soma ordenhas ("tirei 300 de manhã e 180 à tarde") pode chegar
como uma intenção com dois turnos ou como duas mensagens. O handler aceita as
duas, porque cada registro é uma linha (decisão 4.3).

---

## 10. O que a Fase 1 não faz

Explicitamente fora, para não ser cobrado como defeito:

- Tanque, saldo armazenado, retirada, ponto de coleta, leite de terceiros
  (§12 a §22, Fase 2).
- Venda, comprador, preço por litro, conta a receber, fechamento por período
  (§23 a §30, Fase 3).
- Destino do leite (§12 e §30). O destino só faz sentido quando existe um lugar
  de onde tirar, que é a Fase 2.
- Integração com Estoque (§31) e com Financeiro (§32). A Fase 1 não movimenta
  produto nem dinheiro.
- Tudo o que o §38 já exclui da primeira versão inteira.

---

## 11. Critérios de aceite da Fase 1

Do §39, os que esta fase precisa fechar:

1. Informar vacas em lactação.
2. Trabalhar com lotes de animais.
3. Registrar entrada e saída da lactação.
4. Registrar produção.
5. Registrar produção por ordenha, opcionalmente.
6. Consultar produção diária e mensal.
7. Visualizar média por vaca.
8. Integrar com Rebanho, no sentido que o §5 e o §37 definem: **a Área Leite não
   altera o total do rebanho**, e a tela deixa isso visível.

Além do documento, e por serem os erros que este projeto já cometeu:

9. Nenhuma quantidade de leite ou de vaca é gravada como saldo (invariante 2).
10. `npm run test:isolation` verde com os três models novos.
11. Saída maior que a contagem é recusada, com `field` apontando o campo, e a
    recusa **aparece embaixo do campo** no navegador, não só na resposta.
12. Validação ao vivo antes de reportar concluído: a suíte verde não basta.

---

## 12. A Fase 2: o leite ganha lugar e dono (§12 a §22)

**Decisões tomadas com o usuário em 2026-09-02**, por entrevista, antes de
qualquer código. Aqui o leite deixa de ser um número por dia e vira o
**terceiro livro-razão** do sistema.

### 12.1. A posição é `local x dono`

Volume nunca gravado, sempre soma das movimentações (invariante 2). A posição
tem dois eixos, e não cinco como o rebanho, porque o leite não tem categoria,
nem pasto, nem situação:

```
local (MilkSite) x dono (Contact, ou nulo para o próprio)
```

E o §20 cai de graça. O tanque com próprio 400, João 300 e Carlos 250 são
**três posições no mesmo local**, e o volume físico do tanque é a soma delas:

| local | dono | litros |
|---|---|---|
| Tanque Principal | (próprio) | 400 |
| Tanque Principal | João | 300 |
| Tanque Principal | Carlos | 250 |
| **físico no tanque** | | **950** |

⚠️ **`dono` nulo significa "meu", e não "desconhecido".** É a mesma escolha que
o rebanho fez com `HerdOwner.proprio`, com a diferença de que aqui o outro lado
tem nome. Nulo é o caso comum e não gasta uma linha de `Contact` para dizer o
óbvio.

### 12.2. Um `MilkSite` com tipo, espelhando o `ConfinementSite`

O §13 cadastra o tanque próprio; o §16 fala do ponto de coleta de terceiros,
que não é nosso. São dois tipos do mesmo conceito ("onde meu leite pode
estar"), e é exatamente a forma de `ConfinementSite`, que está em produção com
`proprio | boitel`.

Fica `MilkSite` com `type: proprio | terceiro`. Reusar o próprio
`ConfinementSite` foi descartado: tanque de leite passaria a aparecer nas
consultas de confinamento, e as duas áreas ficariam presas uma na outra por
uma coincidência de campos, não por um conceito comum.

### 12.3. A saída informa a composição, nunca rateia

O §21 retira 950 de um tanque com 400 próprio, 300 do João e 250 do Carlos, e
manda "dar baixa separadamente em cada volume". Quando a coleta é parcial, o
documento não diz o que fazer.

**O produtor informa quanto sai de cada dono.** A tela lista os donos com saldo
e já vem preenchida com o saldo total de cada um, que é o exemplo do §21 na
íntegra; coleta parcial é ajustar os campos.

Rateio proporcional foi descartado porque transformaria o número de cada
produtor numa conta que ninguém fez. Numa retirada de 500 em 950, o João
"receberia" 157,9 litros de baixa, e nenhum documento autoriza isso.

### 12.4. A receita do §22 é digitada, nunca calculada

O §22 lista seis formas de cobrança (por litro, por produtor, por coleta,
mensal, fixo, outro) e dá o exemplo de R$ 0,05 por litro sobre 5.000 litros.

**A forma de cobrança é informação do acordo, e o valor lançado é o que o
produtor digitou.** É a decisão 3 da spec do confinamento, que está em
produção, e o motivo aqui é mais forte: o §22 não diz **sobre qual período**
somar aqueles 5.000 litros. O documento só trata de fechamento por período no
§28, que é Fase 3. Calcular exigiria inventar o período.

A cobrança é um gesto **próprio**, e não um campo de cada recebimento: o §22
começa com "Caso a fazenda cobre", e formas como "mensal" e "por produtor" não
pertencem a um recebimento isolado.

### 12.5. O dono terceiro é escolhido de uma lista

O §19 pede o "nome do produtor", e aqui esse nome vira a **chave de um saldo**.
O campo é uma busca nos `Contact` existentes, com cadastro no mesmo painel.

Digitar o nome livre, como o Módulo 31 faz na negociação, foi descartado: lá o
nome é rótulo de um evento passado, e um erro de digitação gera um contato
duplicado feio mas inofensivo. Aqui "João" e "Joao" viram **dois donos com
saldos separados**, e o leite de um produtor fica partido em dois sem que nada
reclame.

### 12.6. Modelo de dados

```prisma
enum MilkSiteType {
  proprio
  terceiro
}

enum MilkMovementType {
  /// §14: a produção do dia entra no tanque.
  entrada_producao
  /// §19: recebemos leite de um terceiro.
  entrada_terceiro
  /// §16: leite nosso sai do tanque para um ponto de coleta de terceiros.
  transferencia
  /// §15 e §21: o leite sai, com destino declarado.
  saida
  /// Correção de contagem, para o saldo poder ser consertado sem apagar nada.
  ajuste
}

/// §15: para onde o leite foi quando saiu.
enum MilkDestination {
  venda
  laticinio
  cooperativa
  ponto_coleta
  fabricacao_propria
  alimentacao_bezerros
  consumo
  descarte
  outro
}

/// §22: as seis formas de cobrar pelo serviço de ponto de coleta.
enum MilkChargeType {
  por_litro
  por_produtor
  por_coleta
  mensal
  fixo
  outro
}
```

`MilkSite` espelha `ConfinementSite`. `MilkMovement` espelha `HerdMovement`:
`from_site_id`/`from_owner_id` e `to_site_id`/`to_owner_id`, com o lado nulo
quando o leite nasce (produção) ou some (saída).

### 12.7. O que a Fase 2 NÃO faz

- Venda, comprador, preço por litro, conta a receber e fechamento por período
  (§23 a §30): Fase 3.
- A saída com destino `venda` **não gera dinheiro** nesta fase. Ela registra
  que o leite saiu, e o §37.8 ("venda gera receita") é cumprido na Fase 3,
  quando a venda existir como negócio. Registrado aqui para não ser lido como
  esquecimento.
- Integração com Estoque (§31).

---

## 13. A Fase 3: a venda e o dinheiro (§23 a §30)

**Decisões tomadas com o usuário em 2026-09-02**, por entrevista, antes de
qualquer código. Aqui o leite vira dinheiro, e o §32 ("a Área Leite deverá
alimentar o Financeiro") se cumpre.

### 13.1. A venda é uma `Negotiation`, e herda tudo

Tipo novo no enum, `venda_leite`, de forma aditiva, sem tocar nos cinco
existentes. Ela herda a maquinaria inteira: parcelas, custos adicionais e
cancelamento com estorno.

Não é reuso por economia, é porque o documento pede exatamente isso: o §26
(recebimento imediato) e o §27 (recebimento futuro com conta a receber) são
`pago` e `parcelas`, que já existem e já foram validados; o desconto de frete
que o laticínio faz é um custo adicional do §15 do Módulo 31; e o §33 manda a
venda de leite aparecer no histórico de Negociações, então ela vai viver lá de
qualquer forma.

### 13.2. Vender JÁ retira o leite

"Vendi 500 litros por R$ 2,40" tira os 500 do local **e** cria a venda, na
mesma transação. É como o produtor fala, e o §23 lista a quantidade vendida
como informação obrigatória.

A retirada com `destination: venda` da fase 2 **continua existindo**, e agora
tem um significado preciso: o leite saiu para ser vendido e o dinheiro ainda
não foi acertado. Quem usa esse caminho fecha depois, pelo §28.

### 13.3. O fechamento por período soma as RETIRADAS daquele comprador

O §28 quer entregas diárias sem exigir uma venda por dia, e um fechamento no
fim. A entrega diária **já é uma retirada** do livro-razão: o que faltava era
dizer para quem.

A retirada da fase 2 ganha um `buyer_id` opcional. O fechamento pega as
retiradas daquele comprador no período que ainda não foram liquidadas, soma os
litros, aplica o preço e cria a venda:

```
Dia 1  retirada 450 L -> Laticínio Boa Vida
Dia 2  retirada 470 L -> Laticínio Boa Vida
Dia 3  retirada 460 L -> Laticínio Boa Vida

Fechamento: 1.380 L x R$ 2,35 = R$ 3.243,00
```

Nenhum model de "entrega" nasce. O leite continua com **um** lugar onde é
contado, que é o invariante 2 aplicado à pergunta "quanto eu entreguei?".

⚠️ **Uma entrega só pode ser liquidada uma vez.** Ao fechar, cada movimentação
recebe o `negotiation_id` do fechamento, e o fechamento seguinte só enxerga as
que ainda estão sem ele. Sem essa marca, fechar duas vezes o mesmo período
cobraria o laticínio duas vezes pelo mesmo leite.

### 13.4. Cancelar a venda desfaz as duas pontas

Cancelar uma venda **cancela o dinheiro e devolve o leite**, na mesma
transação. Foi deixar uma ponta viva que gerou o defeito do confinamento em
31/08, com a conta a pagar sobrevivendo ao cancelamento da estadia.

E as duas pontas se desfazem de formas diferentes, porque não aconteceram da
mesma forma:

| origem da movimentação | o que o cancelamento faz |
|---|---|
| nasceu da venda (§23) | a movimentação é **cancelada**: aquele leite nunca saiu |
| entrega liquidada por um fechamento (§28) | a marca de liquidação **é removida**, e a movimentação FICA: o leite saiu de verdade, só não foi pago |

É por isso que a movimentação carrega `created_by_sale`. Sem essa distinção, o
cancelamento de um fechamento apagaria entregas que aconteceram.

⚠️ **A regra vive dentro de `cancelNegotiation`**, e não numa função própria de
leite. A tela de Negociações já tem um botão de cancelar que chama aquela
função direto: uma segunda porta deixaria o leite para trás justamente por onde
o produtor mais cancela.

### 13.5. O §25 calcula, e o §22 não calculava

O §25 é explícito: o produtor informa o valor total **ou** o valor por litro, e
o TIBÉ calcula o outro. O exemplo não deixa dúvida (1.000 litros a R$ 2,40 dá
R$ 2.400,00).

Isso **contradiz em aparência** a decisão 12.4, que recusou calcular a receita
do §22. Não contradiz: lá faltava o período (o §22 não diz sobre quais litros
somar os R$ 0,05), e aqui os dois operandos estão na mesma tela, informados
pelo produtor no mesmo gesto. Calcular o que está à vista é ajuda; calcular o
que depende de um período que ninguém definiu é invenção.

O valor gravado é sempre o **total**, e o preço por litro é derivado na leitura.
Gravar os dois criaria duas fontes que divergem quando uma é editada.

### 13.6. O §30 já estava quase pronto

"Leite produzido e não vendido" (consumo, bezerros, queijo, derivados,
descarte, doação) é a retirada da fase 2 com o destino certo. Dos sete que o
§30 lista, seis já existem em `MilkDestination`. Falta **`doacao`**, que entra
de forma aditiva.

### 13.7. Modelo de dados

```prisma
enum NegotiationType {
  // ... os cinco existentes
  /// §23 a §29: a venda de leite. Herda parcelas, custos e estorno.
  venda_leite
}

enum MilkDestination {
  // ... os nove existentes
  doacao
}

enum ContactType {
  // ... os dez existentes, §24
  laticinio
  queijaria
  mercado
}

model MilkMovement {
  // ... o que a fase 2 já tem
  /// §28: para quem a entrega foi, quando ela ainda não virou venda.
  buyer_id String?
  /// A venda ou o fechamento a que esta movimentação pertence.
  negotiation_id String?
  /// TRUE quando a movimentação NASCEU da venda (§23), e por isso o
  /// cancelamento dela deve cancelar esta linha. FALSE quando ela é uma
  /// entrega que existia antes e só foi liquidada por um fechamento (§28):
  /// aí o cancelamento remove a marca e a linha fica, porque o leite saiu.
  created_by_sale Boolean @default(false)
}
```

### 13.8. Contrato de API

| método | rota | o que faz |
|---|---|---|
| POST | `/api/v1/milk/sales` | venda avulsa (§23 a §27): retira e cobra, numa transação |
| POST | `/api/v1/milk/sales/close` | fechamento por período (§28, §29) |
| GET | `/api/v1/milk/sales/pending` | entregas por comprador ainda não liquidadas |

O cancelamento **não ganha rota**: ele é
`POST /api/v1/negotiations/:id/cancel`, que já existe e passou a desfazer o
leite junto (decisão 13.4).

### 13.9. O que a Fase 3 não faz

- Não calcula preço sugerido, nem tabela de preço por comprador. O §25 calcula
  o total a partir do que o produtor digitou, e nada mais.
- Não concilia recebimento parcial fora do que as parcelas já fazem.
- O classificador do n8n continua congelado: os handlers do §36 para venda
  nascem e são testados, e as intenções não são emitidas.
