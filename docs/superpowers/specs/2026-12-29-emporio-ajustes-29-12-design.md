# Meu Empório: ajustes de 29/12 (desenho)

- Data: 2026-12-29. Decisões novas: Q615 a Q637.
- Origem: pedido 6 da reunião de 28/12 (desenho `2026-12-28-emporio-ajustes-28-12-design.md`), dívidas 5.76 e
  5.74, as respostas da Laiza de 29/12 e os áudios do usuário e da Laiza de 29/12 sobre o A pagar (fora do git).
- Estado: abordagens escolhidas pelo usuário em conversa. Falta aprovar este documento.

## 1. Por que existe

1. Na reunião de 28/12 a Agromax pediu que os campos de escolha aceitem digitação ("O campo tem que ser de
   busca"). O uso real começa em 04/01, e as listas de produto, fornecedor e subcentro crescem com ele.
2. Na tela Fiado, a 390 px de largura, o botão "Receber" sai 36 px da tela (dívida 5.76, desde 01/12).
3. No painel "Pagar contas", cada cheque da carteira aparece como uma caixinha, antes do campo "De onde sai o
   dinheiro". Com 50 cheques recebidos a tela fica tomada, e a Claudia quase nunca paga com cheque.
4. Troca com devolução de dinheiro: a Laiza respondeu que a troca segue mesmo sem dinheiro na gaveta.
5. A equipe administrativa está cadastrada como Gestor e vê o financeiro. A Laiza quer o financeiro (caixa,
   saldos, pagar) só com quem é do financeiro, que hoje são a Claudia e o Max. O resto da equipe é pequeno e
   faz de tudo: vende, fatura, faz orçamento, dá entrada em nota, lança conta a pagar e consulta o fiado.
6. Segmento do produto: a Laiza confirmou os segmentos iniciais (Sementes, Fazenda, Central do Milho,
   Tratores), que um produto pode estar em mais de um e que o relatório mostra quantidade e valor. O usuário
   decidiu que o segmento tem cadastro próprio: ninguém adivinha a lista no código.

## 2. O que entra e o que não entra

Entra, em três planos, nesta ordem (decisão do usuário):

| plano | parte | seção | muda o banco? |
|---|---|---|---|
| 1 | Escolha com busca | 5 | não |
| 1 | Fiado no celular | 6 | não |
| 1 | Cheques recolhidos no Pagar contas | 7 | não |
| 1 | Aviso da troca sem dinheiro na gaveta | 8 | não |
| 2 | Função Administrativo | 9 | um valor novo no enum da função |
| 3 | Segmento do produto | 10 | duas tabelas novas |

Não entra:

- Tirar o financeiro do Gestor. Era a terceira parte da primeira versão deste desenho. Depois dos áudios, o
  pedido passou a ser a função Administrativo, e o Gestor fica como está.
- Permissão personalizável por pessoa (ver, lançar e apagar por área, em tabela própria). É a ideia do
  usuário para depois. Ela troca o modo como todas as rotas do Empório decidem quem pode, e não dá para
  provar antes de 04/01. A própria Laiza propôs desenhar isso "em outro momento".
- "Descrição" da conta abrir a lista de produtos. Depende do tipo de produto, que é da Entrega B.
- Produto por loja e tipo de produto (Entrega B). O segmento não esconde produto de ninguém.
- Vendas por segmento nas Estatísticas. O pedido foi filtrar a lista de produtos e o estoque.
- Busca no servidor para produto. A lista continua vindo inteira com a página.
- A avaliação de compra de máquina: o Max ainda não respondeu as perguntas 1 a 5.
- A limpeza da conta antes do uso real. O usuário ainda fecha com a Agromax o que fica.

O que faria a entrega falhar mesmo funcionando:

- Enter no campo de busca enviar o formulário de trás, ou Escape fechar o painel inteiro.
- A recusa do servidor num campo trocado deixar de focar o campo.
- O Administrativo conseguir pagar uma conta, por qualquer caminho: A pagar, compra, nota ou API direta.
- O Administrativo ver saldo de banco, dinheiro da gerência ou relatório de resultado.
- Vendedor, Gestor, Financeiro ou Fiscal mudarem de alcance por causa da função nova.
- Um segmento de outra conta aparecer para a Agromax, ou o contrário.

## 3. Restrições que valem para tudo

- As do `CLAUDE.md`: regra de negócio em `src/lib/actions`, ordem action, rota, tela, sem travessão, teste verde
  não é validação, trava só vale depois de vista falhar, migração antes do push.
- O `id` do `<Field>` continua sendo o nome do campo na API. O componente novo recebe `id` e os atributos `aria`
  do `<Field>` e os põe no botão, porque é nele que o foco cai quando o servidor recusa.
- Tela nunca edita linha de base. Quem mexe em `scripts/check-repo.ts` é o `prova-suite`, em onda posterior.
- Primitivo do kit é do agente `tela-kit`; tela é do `tela-pagina`; schema e migração são do `servidor-dados`.
- Model novo com `tenant_id` entra em `TENANT_SCOPED_MODELS`.
- O repositório é público: nenhum dado da cliente em código, teste ou documento.
- Migração no Neon, merge e push na `main` pedem autorização do usuário, na conversa, a cada vez.

## 4. Abordagens consideradas

### Escolha com busca

| | abordagem | custo |
|---|---|---|
| A (escolhida) | Um componente do kit, no padrão que `SeletorDeCentro` já usa: botão, campo de busca e lista em linha | Trocar o campo em 12 arquivos de tela, migrar os dois seletores que já buscam e ajustar os roteiros que usam esses campos |
| B | Campo de digitação dentro do `Select` do Radix | Menos telas mexidas, mas o Radix captura o teclado para a própria navegação e falha no celular |
| C | Busca no servidor, como `JanelaDeEscolha` faz para cliente e fornecedor | Rota nova por lista; só compensa acima de alguns milhares de linhas |

A foi escolhida porque o padrão já está provado em uso (subcentro e produto da nota) e hoje existe em duas
cópias. O componente único acaba com a cópia.

### Fiado no celular

| | abordagem | custo |
|---|---|---|
| A (escolhida) | A data de vencimento desce para a célula "Deve" no celular | Nada some |
| B | Esconder a caixinha de marcar no celular | O recebimento em lote deixa de existir no celular |

### Quem não vê o financeiro

| | abordagem | custo |
|---|---|---|
| A (escolhida) | Função nova "Administrativo", com lista fechada do que pode, e as marcações que a tela Equipe já tem para o Vendedor | Um valor novo no enum; prova rota por rota, como a do Fiscal |
| B | Tabela de permissões por pessoa (ver, lançar, apagar por área) | Reescreve a decisão de permissão das 126 rotas, para todas as funções |
| C | Sem função nova: o Vendedor ganha duas marcações (dar entrada em nota, lançar conta a pagar) | Nada no banco, mas a pessoa aparece como Vendedor e fica presa às lojas dela |
| D | O Gestor perde o financeiro | Elas continuariam vendo o caixa da gerência, e o Gestor de loja perderia o A pagar |

A foi escolhida pelo usuário. O nome "Administrativo" também é dele. B fica para depois (seção 2).

### Segmento

| | abordagem | custo |
|---|---|---|
| A (escolhida) | Cadastro de segmentos; o produto marca um ou vários; serve para filtrar e relatar | Duas tabelas novas |
| B | Lista fixa no código | A Agromax disse "inicialmente é isso": a lista muda, e cada mudança seria uma publicação |
| C | Segmento também esconde produto no Vender, por loja | Toma o lugar do "produto por loja" da Entrega B, e é maior |

## 5. Parte 1: escolha com busca

### 5.1 A regra (Q615)

Lista que cresce com o cadastro usa o componente com busca: produto, fornecedor, cliente, subcentro,
categoria, marca, vendedor e franqueado. Lista fechada ou curta por natureza continua no `Select`: loja, empresa, conta
bancária, forma de pagamento, status, UF e apresentação do produto.

### 5.2 O componente (Q616)

Arquivo novo no kit: `escolha-com-busca.tsx`, em `src/components/ui/`. Ele não lê API: recebe as opções
prontas.

```ts
type OpcaoDeEscolha = { id: string; rotulo: string; detalhe?: string; busca?: string };
```

- `rotulo` é a linha principal; `detalhe` é a linha menor de baixo (o caminho do subcentro); `busca` é texto
  a mais que conta na pesquisa e não aparece (o código do subcentro).
- Propriedades: `id`, `ariaProps`, `opcoes`, `value`, `onChange(id)`, os textos (botão sem escolha, rótulo
  acessível da busca, dica do campo, nome da lista, frase de nenhum resultado), `opcaoVazia` opcional e
  `disabled`.
- `opcaoVazia` é a primeira linha da lista e chama `onChange("")`. Ela cobre "Todos os subcentros", "Todos",
  "Sem vendedor", "Nenhum" e "Sem subcentro".
- O botão aceita atributos a mais (`data-*`, `aria-label`) e um texto que substitui o rótulo. Os roteiros
  acham o produto de um item por `data-produto-do-item`, e o subcentro mostra "Carregando os subcentros...".
- O painel abre em linha, logo abaixo do botão, como hoje. Não é flutuante: em linha ele não é cortado pelo
  painel lateral nem pelo teclado do celular. Vale também nos filtros.
- Fecha ao escolher, ao clicar no botão, ao clicar fora e com Escape. Ao fechar, o foco volta ao botão.
- `AriaDoCampo` passa a morar no kit. `seletor-de-centro.tsx` continua exportando o tipo, para não mexer em
  quem já importa de lá.

### 5.3 Teclado e busca (Q617, Q618, Q619)

- Q617, teclado. Seta para baixo e seta para cima percorrem as opções com o foco ainda no campo de busca
  (`aria-activedescendant`). Enter escolhe a opção destacada. Com um resultado só, Enter escolhe mesmo sem
  destaque. Enter nunca envia o formulário de trás. Escape fecha só a lista: o painel lateral continua aberto.
- Q618, busca. Sem acento e sem diferença de maiúscula. Cada palavra digitada precisa aparecer em `rotulo`,
  `detalhe` ou `busca`, em qualquer ordem. "oleo 15w40" acha "ÓLEO MOTOR 15W40", que a busca por trecho de
  hoje não acha.
- Q619, teto. A lista mostra no máximo 50 opções. Se houver mais, a última linha diz
  "Mostrando 50 de N. Digite para achar." A opção escolhida aparece sempre, mesmo fora das 50. O motivo é o
  catálogo real: milhares de botões numa lista travam o celular.

### 5.4 Onde entra (Q620)

Caminhos a partir de `src/app/(dashboard)/emporio/`.

| campo | arquivo | opção vazia |
|---|---|---|
| Produto do item, na Nova compra | `_components/compra-form.tsx` | não |
| Produto, na Transferência de estoque | `_components/transferencia-form.tsx` | não |
| Produto, nos dois campos da despesa variável | `_components/regra-variavel-form.tsx` | não |
| Componente, na composição do produto | `_components/composicao-form.tsx` | não |
| Peça, no custo da máquina | `maquinas-usadas/_components/custo-peca-form.tsx` | não |
| Produto, em "Usar no Empório" (lista `candidatos`) | `_components/produto-novo-form.tsx` | não |
| Categoria, no produto novo | `_components/produto-novo-form.tsx` | como hoje |
| Categoria, no produto rápido da nota | `compras/notas/_components/produto-rapido-form.tsx` | como hoje |
| Filtro de subcentro, no A pagar | `_components/centro-filtro.tsx` | "Todos os subcentros" |
| Filtro de fornecedor, em Notas recebidas | `compras/notas/_components/notas-filtro.tsx` | "Todos" |
| Categoria, marca, fornecedor, vendedor e cliente, nos filtros da aba Itens das Estatísticas | `_components/itens-filtro.tsx` | "Todas as categorias" e as outras quatro, como hoje |
| Vendedor, no Vender | `_components/balcao.tsx` | "Sem vendedor" |
| Franqueado, no Vender | `_components/venda-campos.tsx` | "Nenhum" |
| "Onde fica" e "Novo lugar", nos centros de custo (lista `lugares`; achado do juiz final) | `centros-de-custo/_components/novo-centro-form.tsx` e `centro-form.tsx` | não |

Os dois que já buscam passam a usar o mesmo componente:

- `src/components/emporio/seletor-de-centro.tsx` continua lendo a árvore e montando as opções (só folha
  ativa, o estoque de máquinas fora da oferta, os estados de carregando e de erro com "Tentar de novo"). A
  lista e a busca saem dele e vêm do kit. Quem o usa não muda.
- `compras/notas/_components/seletor-de-produto.tsx` deixa de existir. `lancar-nota-form.tsx` usa o
  componente do kit direto, com o mesmo `data-produto-do-item` e o mesmo `aria-label`.

Composição, peça, "Usar no Empório" e os filtros da aba Itens não estavam na lista mostrada ao usuário na
conversa. Entram pela regra da Q615. Em `itens-filtro.tsx`, "Agrupar por" tem duas opções e continua no
`Select`.

Ficam como estão, de propósito: o vendedor que o Caixa escolhe por botões (`balcao-vendedor.tsx`) e a
propriedade no cadastro do fornecedor, que é lista curta.

No Vender, o comentário sobre o Radix disparar valor vazio quando a opção some da lista deixa de valer e sai
junto com o `Select`.

### 5.5 A catraca

Conferência nova no `npm run check` (hoje são 22): em `src/app/(dashboard)/emporio` e em
`src/components/emporio`, reprova `<SelectItem` alimentado por lista de nome `produtos`, `fornecedores`,
`categorias`, `centros`, `vendedores`, `franqueados`, `clientes`, `marcas`, `candidatos`, `lugares`, `pecas` ou
`componentes`. A linha de base nasce vazia, porque a entrega troca todos. A conferência é por nome de
variável: pega o caso comum, e é barata. Ela não pega um `Select` genérico que receba a lista por
propriedade, como o de `itens-filtro.tsx` era. O `CLAUDE.md` passa a dizer 23.

### 5.6 O que acompanha

- `scripts/navegador/_lib.py` ganha um passo para escolher num campo com busca. Os passos `escolher_produto`,
  `produto_do_item` e `opcoes_de_produto` continuam valendo para a nota.
- Roteiros que hoje abrem o `Select` desses campos mudam para o passo novo. Contagem por `grep` em
  `scripts/navegador`: "Produto do item" em 8 roteiros, "Sem vendedor" em 7, "Categoria" em 6, "Franqueado" em
  5, "Filtrar por subcentro" em 1. Parte deles só lê o texto; quem executa confere um a um.
- O Manual cita esses campos. O ajuste do Manual segue a regra da casa: achado no Manual não bloqueia.

## 6. Parte 2: Fiado no celular (Q621)

Arquivo: `src/app/(dashboard)/emporio/_components/fiado-por-cliente.tsx`.

Medido a 390 px: marcar 40, Cliente 77, Deve 101, Vence 100, Ações 104; o botão "Receber" vai de 346 a 426.

- Abaixo de `md`, a coluna do vencimento some (cabeçalho e célula).
- Na célula "Deve", abaixo de `md`, entra uma linha menor com "vence" e a data, no mesmo formato de hoje.
  Cliente sem data não ganha a linha.
- As linhas "Previsto ..." que hoje ficam na coluna do vencimento descem junto, abaixo de `md`.
- De `md` para cima nada muda.

```
Hoje:      [ ] | Cliente | Deve      | Vence | [Receb   (cortado)
Proposta:  [ ] | Cliente | R$ 500,00 | [Receber]
                           vence 12/01
```

A coluna que some tem 100 px e o botão passa 36 px, então sobra folga. A caixinha de marcar fica: o
recebimento em lote continua no celular.

Ao fechar, a dívida 5.76 sai de `docs/agents/dividas.md`.

## 7. Parte 3: cheques recolhidos no Pagar contas (Q622)

Arquivo: `src/app/(dashboard)/emporio/_components/pagar-contas-form.tsx`.

Hoje o campo "Pagar com cheques da carteira" lista todo cheque, um por caixinha, antes de "De onde sai o
dinheiro".

- O bloco desce: fica depois de "De onde sai o dinheiro" e de "Outras saídas do dinheiro", antes da data. O
  caminho comum (pagar com dinheiro) vem primeiro.
- O bloco nasce fechado: um botão "Pagar com cheque da carteira", com a quantidade de cheques disponíveis.
- Aberto, ele mostra um campo de busca (número, emitente, banco ou valor) e a lista com as caixinhas, com o
  mesmo teto de 50 linhas da Q619.
- Fechado e com cheque marcado, o botão mostra o resumo: quantos cheques e quanto somam.
- Recusa do servidor em `check_ids` abre o bloco e foca nele. Um erro nunca fica escondido.
- Com mais de uma conta marcada, o botão fica desligado e mantém a frase de hoje: o repasse vale para uma
  conta por vez.
- O contrato da API não muda: os cheques continuam indo em `check_ids`.

A Laiza sugeriu uma opção "Cheque" dentro de "De onde sai o dinheiro". Não foi por aí porque o cheque não é
origem de dinheiro: ele não passa por caixa nem por conta, e mistura as duas listas no servidor.

Se o mesmo bloco de cheques existir em outro painel de pagamento, recebe o mesmo tratamento. Quem executa
confere.

## 8. Parte 4: aviso da troca sem dinheiro na gaveta (Q623)

Hoje, quando o devolvido passa da venda nova, a diferença sai da gaveta do turno sem conferir o saldo
(`venda.trocar`, em `src/lib/actions/emporio-vendas.ts`). A Laiza respondeu: "pode deixar a troca seguir".

- O balcão não recusa a troca. Isso fecha o primeiro item da dívida 5.74.
- Depois de gravar, se a gaveta ficou sem cobrir a diferença, a resposta da troca traz o campo novo
  `cash_shortfall`: quanto faltou, em reais. Nulo quando a gaveta cobre. É extensão aditiva do contrato.
- A tela mostra um aviso que não bloqueia: "A gaveta não tem esse valor. A troca foi registrada: confira o
  caixa."
- O saldo usado é o mesmo que a sangria confere.
- Continua valendo o que a 5.74 já registra: gaveta com dia negativo recusa saída datada até aquele dia.
- `/docs/api` ganha o campo.

## 9. Parte 5: função Administrativo

### 9.1 O que a Agromax e o usuário disseram

- Laiza: o financeiro (olhar o caixa, os valores, pagar) é só de quem tem a função de financeiro. Hoje são a
  Claudia e o Max.
- Laiza: quem lança despesa sem nota precisa do A pagar, e a tela do A pagar deixa pagar direto. Quem lança
  não pode pagar.
- Laiza: a equipe é pequena. Quem está na administrativa lança nota, faz orçamento, fatura e consulta o
  fiado. "Só não mexe com os relatórios mais detalhados, e nem mexe com a parte do financeiro."
- Usuário: uma função "Administrativo", que não é Gestor nem Financeiro. Lança a conta e não paga. Só o
  Financeiro paga, e ele é avisado quando outra pessoa lança.
- Usuário (resposta em conversa): elas mesmas abrem, sangram e fecham a gaveta do caixa.

### 9.2 A função (Q624, Q625, Q626)

- Q624. Função nova `administrativo` no enum `EmporioRole`, rótulo "Administrativo". Vale em todas as lojas
  e é só do Empório, como o Fiscal. Texto na tela Equipe: "Vende, faz orçamento, dá entrada em notas e
  compras, lança contas a pagar, consulta o fiado e opera o caixa da loja. Não paga contas e não vê saldos de
  banco, o dinheiro da gerência nem relatórios."
- Q625. Em `pode()` (`src/lib/emporio/papel.ts`) o Administrativo é lista fechada. Passa em tudo o que o
  Fiscal passa (`ACOES_DO_FISCAL`), mais `vendedor_da_loja`, `fatura_na_loja` e `ve_caixa_e_fiado`, mais as
  chaves marcadas para a pessoa. Nega todo o resto: `gestor_da_loja`, `dinheiro`, `conta`, `acordo`,
  `entre_empresas`, `encontro_de_contas` e `encargos`. Em uma frase: é o Vendedor em todas as lojas, somado
  ao Fiscal.
- Q626. A personalização são as marcações que a tela Equipe já tem para o Vendedor (`EMPORIO_KEYS`: devolver
  e trocar, lançar compra, contagem, perda, estoque inicial, produção, depositar cheque, cadastrar produto).
  Elas passam a aparecer e a valer também para o Administrativo. `User.emporio_keys` já guarda a lista: não há
  tabela nova.

### 9.3 Não paga (Q627)

As regras "quem dá entrada não paga" do Fiscal valem iguais para o Administrativo (Q608, Q609, Q611 e Q612
do desenho de 28/12):

- a conta avulsa nasce pendente; conta que nasce paga é recusada;
- compra e nota recebida só a prazo; a tela não oferece o pagamento no ato, e o servidor recusa;
- no A pagar ele vê as abas Contas e Pagas e os cartões, para consulta. Não vê Pagar, Prever, Corrigir
  valor, Despesas fixas nem "Vendeu, Pagou";
- edita e arquiva só a conta avulsa que ele lançou e que não tem pagamento vivo;
- desfaz a nota e cancela a compra que ele lançou, enquanto nenhuma conta dela tem pagamento vivo.

A chave "lançar compra" não muda isso: para o Administrativo o pagamento no ato é recusado com ou sem a
chave.

Hoje 16 pontos do código perguntam se o papel é `fiscal` (em 8 arquivos de `src/lib`). Os que tratam de
"não paga" e de "só o que lançou" passam a valer para os dois papéis, por um predicado único em `papel.ts`.
A exceção é `recusarFiscal` (Q613), que fecha as leituras de caixa e fiado: continua só do Fiscal.

O que ele recebe em dinheiro não é pagamento de conta e continua liberado: venda à vista e recebimento de
fiado, no caixa que opera.

### 9.4 O que ele vê (Q628)

| abre | não abre |
|---|---|
| Início, Vender, Vendas, Orçamentos, Clientes, Fiado | Hoje, A receber |
| Produtos, Estoque, Transferências | Encontro de contas, Aprovações, Fechamentos |
| Compras, Notas recebidas, Fornecedores | Centros de custo, Estatísticas |
| Gestão de Máquinas, Franqueados, Vendedores, Lojas (leitura) | Equipe, Histórico, Configurações |
| Caixa, só o próprio turno | saldo das lojas, caixa de outra pessoa, conta bancária e dinheiro da gerência |
| A pagar, como o Fiscal vê hoje | |

- No Caixa ele vê e opera só o próprio turno: abre, vende, recebe, faz a sangria e fecha.
- Hoje `lerCaixaAction` devolve ao Vendedor o saldo em dinheiro de cada loja que ele alcança. O
  Administrativo alcança todas, então esse saldo não pode chegar a ele: nem na tela, nem na rota.
- O `/meu-dia` e o Início não mostram a ele saldo de banco nem número de resultado.
- Ele continua lendo a árvore de centros de custo dentro dos formulários, como o Fiscal.

### 9.5 Menu e atalho do A pagar (Q629)

A Laiza pediu um atalho do A pagar para quem é do Fiscal. O menu já faz isso: grupo com um item só vira item
solto (`menuDoEmporio`), e para o Fiscal o grupo Dinheiro só tem o A pagar. O roteiro de navegador confere
que o Fiscal e o Administrativo veem "A pagar" no menu e nos cartões do Início. Só se faltar em um dos dois é
que entra código.

A Claudia, como Financeiro, já abre Estatísticas e Relatórios para imprimir. Nada a fazer.

### 9.6 O Financeiro fica sabendo (Q630)

- Quando alguém sem a ação `dinheiro` lança uma conta a pagar pendente (conta avulsa, compra a prazo ou nota
  a prazo), cada pessoa ativa com a função Financeiro recebe um aviso, com o atalho para o A pagar.
- Um aviso por lançamento: nota em três parcelas gera um aviso.
- O canal é o `notify` (`src/lib/notify/index.ts`), o mesmo do pedido de aprovação (`avisarAprovadores`):
  push e WhatsApp, o que a pessoa tiver ligado. Sem email, porque um dia de entrada de notas mandaria
  dezenas.
- Falha no aviso não derruba o lançamento.
- A linha da conta no A pagar mostra quem lançou. O autor já é gravado (`created_by_user_id`, Q610).

Limite conhecido: o agente do WhatsApp está sem número desde 21/12, então hoje só o push chega.

### 9.7 Migração e prova (Q631)

- Migração: um valor novo no enum, no molde da `20261228120000`, que criou o `fiscal`.
- Matriz do Administrativo, no molde de `scripts/fiscal-matriz-http.ts` e `scripts/_fiscal-matriz.ts`: toda
  rota `GET` de `/api/v1/emporio` em uma de duas listas (liberada, recusada com 403), escritas a partir das
  seções 9.3 e 9.4 antes da implementação. Rota fora das duas listas reprova. As escritas, uma a uma.
- `npm run fiscal:matriz` continua com 0 divergências. Vendedor, Gestor, Caixa e Financeiro não mudam.
- Roteiro de navegador com o Administrativo: abre cada endereço da tabela 9.4, os proibidos pelo endereço
  digitado; lança conta e não acha o botão de pagar; lança compra só a prazo; vende e recebe fiado.
- `/docs/api` e a tela Equipe acompanham.

## 10. Parte 6: segmento do produto

### 10.1 O que a Agromax respondeu

- Segmentos iniciais: Sementes, Fazenda, Central do Milho e Tratores. "Inicialmente é isso."
- Um produto pode estar em mais de um segmento, tanto produto de venda quanto de uso e consumo.
- O relatório por segmento mostra quantidade e valor.

### 10.2 Decisões (Q632 a Q637)

- Q632, cadastro. Modelo novo de segmento, por conta: nome e arquivado. O nome não se repete na conta, sem
  diferença de maiúscula nem de acento. A lista nasce vazia: quem cadastra é a Agromax. Na tela Produtos, o
  botão "Segmentos" abre a lista, com criar, renomear e arquivar. Segmento em uso não se apaga, só se
  arquiva. Quem mexe no cadastro: Dono, Gerente geral e Gestor.
- Q633, ligação. Um produto do Empório tem zero, um ou vários segmentos (tabela de ligação). Produto sem
  segmento é válido e aparece como "Sem segmento". Segmento arquivado some das escolhas e continua nos
  produtos que já o tinham.
- Q634, no produto. O formulário de produto novo e o de editar ganham o campo "Segmentos", com caixinhas de
  marcar. A ficha do produto mostra os segmentos. Quem marca é quem já edita o produto.
- Q635, em lote. A lista de Produtos ganha caixinhas de marcar e a ação "Definir segmentos", que acrescenta
  ou tira segmentos de todos os marcados de uma vez. Sem isso, marcar centenas de produtos um a um não é
  viável.
- Q636, filtros. A lista de Produtos e a aba Tudo do Estoque ganham o filtro de segmento na URL, com "Todos
  os segmentos" e "Sem segmento". O filtro usa o componente de busca da seção 5.
- Q637, relatório. Com um segmento escolhido, a aba Tudo do Estoque mostra por produto a quantidade e o valor
  em estoque, a custo médio, e no pé o valor total do segmento. A quantidade não é somada entre produtos,
  porque as unidades diferem. A folha impressa do estoque respeita o filtro.

O segmento não é loja, não é categoria e não é centro de custo. Ele não esconde produto em tela nenhuma.

Fechado no plano e na execução (o plano `plans/2026-12-29-emporio-segmento-do-produto.md` tem D1 a D18):

- O valor, o pé e a folha "Estoque a custo" são de quem abre Estatísticas. Em "todas as lojas" somam só as lojas da
  pessoa, como Estatísticas: o Gestor vê o estoque das outras lojas (Q128), não o valor somado delas.
- Máquina usada fica fora do segmento.
- Em todas as lojas, a linha com loja negativa ou sem custo médio diz qual parte ficou fora do valor.
- Em Produtos, escolher o segmento aplica também a busca, a espécie e a loja que estão na tela, mesmo sem "Buscar".

### 10.3 Migração e prova

- Duas tabelas novas com `tenant_id`, as duas em `TENANT_SCOPED_MODELS`; `npm run test:isolation` e
  `npm run test:drift` cobrem.
- Ensaio da migração em produção com ROLLBACK antes de aplicar, como nas entregas anteriores.
- Suíte nova: dois tenants, e um não vê o segmento do outro; nome repetido recusado; arquivar; lote; filtros.
- Roteiro de navegador: cadastrar segmento, marcar no produto, marcar em lote, filtrar em Produtos e em
  Estoque, conferir o total.

## 11. Provas do plano 1

- Roteiro novo de navegador para o componente, com estes casos: busca sem acento; duas palavras fora de ordem;
  Enter com um resultado escolhe e o formulário não é enviado; seta e Enter; Escape fecha a lista e o painel
  continua aberto; opção vazia; lista com mais de 50 opções mostra o aviso; a 390 px a lista cabe na tela; a
  recusa do servidor foca o botão do campo.
- Fiado a 390 px: a borda direita do botão "Receber" fica dentro da janela, e o vencimento aparece na célula
  "Deve". O roteiro `emporio-ux-onda4` fecha os dois pontos vermelhos.
- Pagar contas: com cheques na carteira o bloco nasce fechado; abre, busca, marca e paga; a recusa de
  `check_ids` abre o bloco. O roteiro `emporio-cheques` continua verde.
- Troca: suíte com a gaveta sem saldo (a troca grava e `cash_shortfall` vem com o valor) e com saldo (vem
  nulo); a tela mostra o aviso.
- A conferência nova vista falhando (um `Select` de produto recolocado de propósito) e passando.
- `npm run textos-defasados`, todos os roteiros `emporio-*` um por vez, `npm run check`, `tsc`, a suíte
  inteira e o juiz, como nas entregas anteriores.
- Olho humano que fica para o usuário: aparelho real, tema escuro e produção.

## 12. Esperando a Agromax

- Max, perguntas 1 a 5 da avaliação de compra de máquina: "vamos ver depois".
- Nada deste desenho espera resposta da Agromax.

## 13. O que fica para quem executa

- Nomes das propriedades de texto do componente de busca e a forma de repassar os atributos a mais ao botão.
- Como destacar a opção ativa e rolar a lista para mantê-la à vista.
- O nome do passo novo em `_lib.py` e os nomes dos roteiros e das suítes novas (próximo número livre).
- Nomes dos models, das tabelas e das rotas do segmento, em inglês como os outros (`cost-centers`).
- O nome do predicado que junta Fiscal e Administrativo em `papel.ts`.
- A ordem das ondas de cada plano. O componente do kit vem antes das telas; catraca e encolhimento de linha
  de base vêm depois das telas; a matriz do Administrativo é escrita antes da implementação.
