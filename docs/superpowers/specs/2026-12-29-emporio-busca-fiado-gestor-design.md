# Meu Empório: escolha com busca, Fiado no celular e Gestor sem o financeiro (desenho)

- Data: 2026-12-29. Decisões novas: Q615 a Q626.
- Origem: pedido 6 da reunião de 28/12 (desenho `2026-12-28-emporio-ajustes-28-12-design.md`), dívida 5.76 e o
  pedido da Laiza de 29/12.
- Estado: aprovado pelo usuário em conversa (as três recomendações e a divisão em dois planos). Falta aprovar
  este documento.

## 1. Por que existe

1. Na reunião de 28/12 a Agromax pediu que os campos de escolha aceitem digitação ("O campo tem que ser de
   busca"). O uso real começa em 04/01, e as listas de produto, fornecedor e subcentro crescem com ele. Rolar uma
   lista de centenas de produtos no celular não serve.
2. Na tela Fiado, a 390 px de largura, o botão "Receber" sai 36 px da tela (dívida 5.76, desde 01/12).
3. Em 29/12 a Laiza avisou que a equipe administrativa está cadastrada como Gestor e vê o financeiro. Ela quer o
   financeiro só com o Dono, o Gerente geral e o Financeiro.

## 2. O que entra e o que não entra

Entra, em dois planos:

| plano | parte | depende de resposta da Agromax? |
|---|---|---|
| 1 | Escolha com busca (seção 5) | não |
| 1 | Fiado no celular (seção 6) | não |
| 2 | Gestor sem o financeiro (seção 7) | sim, nos pontos da seção 7.4 |

Não entra:

- "Descrição" da conta abrir a lista de produtos. Foi o pedido literal na tela "Adicionar conta", mas depende
  do tipo de produto, que é da Entrega B.
- Função nova na Equipe e migração de banco. Nenhuma das três partes muda o schema.
- Busca no servidor para produto. A lista continua vindo inteira com a página, como hoje.
- A limpeza da conta antes do uso real. O usuário ainda fecha com a Agromax o que fica.

O que faria a entrega falhar mesmo funcionando:

- Enter no campo de busca enviar o formulário de trás, ou Escape fechar o painel inteiro.
- A recusa do servidor num campo trocado deixar de focar o campo.
- O Gestor perder o caixa da loja, o Fiado, a venda ou o estoque junto com o financeiro.
- Uma rota de dinheiro continuar aberta ao Gestor pela API com o menu já escondido.

## 3. Restrições que valem para tudo

- As do `CLAUDE.md`: regra de negócio em `src/lib/actions`, ordem action, rota, tela, sem travessão, teste verde
  não é validação, trava só vale depois de vista falhar.
- O `id` do `<Field>` continua sendo o nome do campo na API. O componente novo recebe `id` e os atributos `aria`
  do `<Field>` e os põe no botão, porque é nele que o foco cai quando o servidor recusa.
- Tela nunca edita linha de base. Quem mexe em `scripts/check-repo.ts` é o `prova-suite`, em onda posterior.
- Primitivo do kit é do agente `tela-kit`; tela é do `tela-pagina`.
- O repositório é público: nenhum dado da cliente em código, teste ou documento.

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

### Gestor sem o financeiro

| | abordagem | custo |
|---|---|---|
| A (escolhida) | O Gestor perde o financeiro | Sem migração; quem precisa do financeiro vira Financeiro ou Gerente geral |
| B | Função nova "Administrativo", e o Gestor fica como está | Migração de enum, e a Laiza troca a função de cada pessoa |

A permissão do Gestor (`"gestor_da_loja"`) aparece em 113 pontos de `src/lib` e em 22 telas. Nos dois
caminhos é preciso separar esses pontos em operação da loja e dinheiro, então B custa o mesmo trabalho mais a
migração. A foi escolhida porque é o que o usuário respondeu à Laiza: "o gestor não olha o financeiro".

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
`categorias`, `centros`, `vendedores`, `franqueados`, `clientes`, `marcas`, `candidatos`, `pecas` ou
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

## 7. Parte 3: Gestor sem o financeiro

### 7.1 A regra (Q622)

O Gestor cuida do que está dentro da loja: balcão, estoque, cadastros e o dinheiro físico da loja (gaveta e
gerência). Conta a pagar, conta a receber, banco, cartão, centro de custo e resultado são de quem tem a ação
`dinheiro`: Dono, Gerente geral e Financeiro.

A função continua se chamando Gestor. Não há ação nova nem migração (Q623): em cada ponto da tabela 7.2, o
par `["gestor_da_loja", "dinheiro"]` vira `"dinheiro"`. A recusa passa a ser a frase que já existe: "Só o
financeiro, o gerente geral e o dono podem ...".

As tabelas 7.2 e 7.3 mandam, ponto a ponto. Não é troca em massa: o mesmo par protege coisas que ficam com o
Gestor, como confirmar e listar as entregas do caixa (`emporio-turno.ts`).

### 7.2 O que sai do Gestor

| área | onde (em `src/lib/actions/`, salvo dito) |
|---|---|
| A pagar inteiro: ver, lançar, pagar, corrigir, editar | `emporio-despesas.ts`, `emporio-conta-editar.ts` |
| Despesas fixas e despesas variáveis | `emporio-despesas.ts` |
| Contas a receber avulsas | `emporio-receber.ts` |
| Centros de custo e os lançamentos de um centro | `emporio-centros-de-custo.ts` |
| Resultado, DRE, Equilíbrio e o lucro dos relatórios | `emporio-resultado.ts`, `emporio-dre.ts`, `emporio-relatorios.ts` |
| Contas bancárias: lista, saldo, extrato, transferência entre contas, conta PIX da loja | `emporio-caixa.ts`, `emporio-financeiro.ts` |
| Cartão: regra, taxas, previsão de liquidação, antecipação | `emporio-caixa.ts`, `emporio-cartoes.ts`, `emporio-previsao.ts`, `emporio-antecipacao.ts` |
| Prévia de juros e multa | `emporio-encargos.ts` |
| Pagar compra pela conta bancária | `emporio-compras.ts` |

- Q624: a ação `lancar_conta` deixa de incluir o Gestor. Ficam Dono, Gerente geral, Financeiro e Fiscal.
- Q625: em Estatísticas o Gestor fica com Visão geral, Vendas, Itens, Estoque e Relatórios para imprimir.
  Somem as abas Resultado, DRE e Equilíbrio. A aba Dinheiro já é só de `dinheiro`.
- Em `src/lib/emporio/paginas.ts`: A pagar passa a exigir `["dinheiro", "lancar_conta"]`; Centros de custo,
  `"dinheiro"`; Estatísticas e Configurações continuam abertas ao Gestor.
- Início e Meu dia não mostram ao Gestor número de conta a pagar, de conta a receber nem saldo de banco.
- Em Configurações o Gestor continua criando caixa; as partes de conta bancária e de cartão somem para ele.

### 7.3 O que fica com o Gestor

| área | exemplos |
|---|---|
| Venda | cancelar e editar venda, desconto acima do limite, liberar fiado, senha de autorização |
| Fiado | ver, receber, dar desconto no recebimento |
| Estoque e cadastros | preço, limites, Lista de Compra, transferência de estoque, cancelar compra e produção, arquivar cadastro, preço de máquina, dados da loja |
| Caixa da loja | criar caixa, saldo inicial, sangria, passar entre gavetas, encerrar turno, confirmar e listar entregas, levar dinheiro à gerência e de volta, extrato da gaveta e da gerência, lista das transferências do caixa |

- Levar o dinheiro da loja ao banco é operação da loja. Na sangria e no depósito o Gestor continua escolhendo
  a conta bancária de destino e vê só o nome dela, sem saldo nem extrato.
- O lançamento direto já é só de `dinheiro` hoje (`lancarDiretoAction`). Continua assim, fora do Gestor.

### 7.4 Pontos em aberto: fecham antes do plano 2

Cada um tem um padrão. Se a resposta da Agromax confirmar o padrão, nada muda.

1. Quem paga conta com o dinheiro da gaveta e da gerência. Hoje só o gestor da loja paga por essas duas
   origens (Q586), e o Financeiro paga pela conta bancária. Sem o A pagar, o Gestor deixa de pagar por elas.
   Padrão: o Financeiro passa a pagar também pela gaveta e pela gerência. A alternativa é só Dono e Gerente
   geral. Depende da função da Claudia, que pediu o pagamento pela gerência em 24/12.
2. Cheque e boleto recebidos de venda (completar, compensar, devolver, marcar boleto pago, mandar para o
   fiado). Padrão: ficam com o Gestor, porque nascem no balcão e depositar cheque já é chave do Vendedor.
3. Histórico. Ele lista toda gravação do Empório, pagamento de conta inclusive. Padrão: o Gestor perde a
   página.
4. O que cada aba que fica em Estatísticas mostra de custo e de lucro. O plano 2 lê as quatro abas antes de
   decidir se alguma coluna some para o Gestor.

### 7.5 Prova (Q626)

- Matriz por rota, no molde de `scripts/fiscal-matriz-http.ts` e `scripts/_fiscal-matriz.ts`: para cada rota
  do Empório, o Gestor recebe 403 nas da seção 7.2 e não recebe 403 nas da 7.3. A matriz é escrita a partir
  das tabelas deste desenho, antes da implementação.
- Os outros papéis não mudam: `npm run fiscal:matriz` continua com 0 divergências, e a matriz nova confere
  Financeiro, Vendedor e Caixa nas rotas tocadas.
- Roteiro de navegador com o Gestor: o menu não tem A pagar nem Centros de custo; a URL direta redireciona;
  Caixa, Fiado e Vender abrem; Estatísticas não mostra as três abas.
- `/docs/api` e a descrição da função na tela Equipe acompanham a mudança.

## 8. Provas do plano 1

- Roteiro novo de navegador para o componente, com estes casos: busca sem acento; duas palavras fora de ordem;
  Enter com um resultado escolhe e o formulário não é enviado; seta e Enter; Escape fecha a lista e o painel
  continua aberto; opção vazia; lista com mais de 50 opções mostra o aviso; a 390 px a lista cabe na tela; a
  recusa do servidor foca o botão do campo.
- Fiado a 390 px: a borda direita do botão "Receber" fica dentro da janela, e o vencimento aparece na célula
  "Deve". O roteiro `emporio-ux-onda4` fecha os dois pontos vermelhos.
- A conferência nova vista falhando (um `Select` de produto recolocado de propósito) e passando.
- `npm run textos-defasados`, todos os roteiros `emporio-*` um por vez, `npm run check`, `tsc`, a suíte
  inteira e o juiz, como nas entregas anteriores.
- Olho humano que fica para o usuário: aparelho real, tema escuro e produção.

## 9. O que fica para quem executa

- Nomes das propriedades de texto do componente e a forma de repassar os atributos a mais ao botão.
- Como destacar a opção ativa e rolar a lista para mantê-la à vista.
- O nome do passo novo em `_lib.py` e o nome do roteiro novo.
- A ordem das ondas. O componente do kit vem antes das telas; a catraca e o encolhimento de linha de base vêm
  depois das telas.
