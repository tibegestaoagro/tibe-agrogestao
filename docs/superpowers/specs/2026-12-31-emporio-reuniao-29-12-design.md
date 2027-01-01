# Empório: Caixa e Vender depois da reunião de 29/12 (Q694 a Q703)

Desenho escrito em 31/12/2026. Nasce da reunião de 29/12 com a cliente (gravação e transcrição fora do git) e das
respostas do usuário em 31/12. Cada item foi conferido no código, só lendo, em 31/12: os arquivos e linhas citados são
os daquele dia.

Abreviações: `EMP` = `src/app/(dashboard)/emporio`; `ACT` = `src/lib/actions`.

## 1. O problema

Na reunião, a cliente abriu o Caixa e não entendeu o que via. Fez uma sangria de teste, o dinheiro saiu da gaveta e
não apareceu em "Com a gerência". Parecia defeito. Não era: a sangria espera a confirmação do gerente, e a lista
"Aguardando o gerente" fica no fim de uma tela longa (`EMP/caixa/page.tsx:714`).

O Caixa foi pensado para a loja com balcão e caixa separados, que faz sangria durante o dia e entrega o dinheiro a
outra pessoa. Na cliente que vai usar em 04/01, a mesma pessoa transfere, recebe e administra. Para ela a confirmação é
um passo a mais, "Passar para outra gaveta" repete a sangria, e a tela abre mostrando todas as lojas de uma vez.

Medido em produção em 31/12, só lendo: uma empresa, com as 8 lojas e as 10 contas bancárias; 9 usuários ativos, todos
com loja vinculada.

## 2. O que se quer, e o que não

- **Objetivo:** o Caixa abre numa loja, com menos coisa na tela; a sangria entra na hora; um formulário só para tirar
  dinheiro da gaveta; categorias de produto com cadastro; o cliente editado sem perder o orçamento.
- **Não é objetivo:**
  - acesso por pessoa além do padrão da função (o usuário decidiu em 31/12: desenho próprio);
  - uma tela simplificada para quem opera o caixa da loja (citada na reunião, fica para quando a segunda rede entrar);
  - mudar quem paga conta com o dinheiro da gaveta. Hoje o Financeiro paga pela conta bancária ou pela gerência, e a
    gaveta é da loja (`ACT/emporio-despesas.ts:3788`); foi por isso que a cliente fez a sangria;
  - o tipo de produto (desenho seguinte) e a avaliação de compra de máquina.
- **Seria um fracasso:** dinheiro que some entre a gaveta e a gerência; uma sangria antiga, ainda aguardando, que
  ninguém mais consegue confirmar; a loja que precisa da confirmação perder a regra; categoria renomeada que volta
  sozinha com o nome antigo; o orçamento perdido ao editar o cliente; publicar código antes da migração.

## 3. Caminhos considerados

**Confirmação da sangria.**

1. **Chave por loja, desligada por padrão (escolhido pelo usuário em 31/12).** A regra de hoje fica inteira atrás da
   chave. A loja que precisar liga.
2. Tirar a confirmação do sistema. Menos código, mas a segunda rede da cliente vai precisar dela, e o que existe está
   provado por suíte e roteiro.
3. Chave por empresa. Foi a primeira ideia na reunião. A confirmação é um costume da loja (quem recebe o dinheiro), e
   uma empresa pode ter loja com e loja sem gerente no balcão.

**Loja em que o Caixa abre.**

1. **Loja principal da conta, marcada em Configurações (escolhido pelo usuário em 31/12).**
2. Lembrar a última loja que cada pessoa escolheu. Não pede cadastro, mas cada pessoa abre num lugar, e o que saiu da
   reunião foi "a principal aparece, as outras são escolha".

**Tirar dinheiro para outra gaveta.**

1. **Um formulário só, "Sangria", com o destino como escolha; por baixo, as duas operações de hoje (escolhido).** O
   registro de cada uma não muda, então extrato, relatório do turno e Histórico continuam certos.
2. Transformar a passagem entre gavetas numa entrega (`CashHandover`). Unifica o registro, mas mexe em dado gravado e
   nos relatórios do turno, sem ganho para quem usa.

## 4. Decisões

As Q695 (chave por loja), Q696 (destino aberto), Q697 (loja principal) e a exclusão do acesso por pessoa foram
respondidas pelo usuário em 31/12 ("siga as recomendações"). A Q694, a Q696 (juntar no formulário), a Q700 e a Q701
vêm do que ele decidiu na reunião. A Q698 (lojas da conta) e a Q703 (desfazer a sangria) foram respondidas por ele em
31/12, por pergunta própria. O resto é escolha de quem desenhou, a conferir na aprovação.

- **Q694, o grupo "Dinheiro" vira "Financeiro".** Muda o rótulo do grupo do menu (`src/lib/emporio/menu.ts:44`), as
  migalhas das telas do grupo, os dois cartões das Estatísticas que citam o grupo e os textos do Manual. O endereço das
  telas e o slug do Manual não mudam, para nenhum link guardado quebrar. Fica sabido: a fazenda tem um item
  "Financeiro" no menu dela, e "Financeiro" também é o nome de uma função.
- **Q695, a sangria e o malote entram na hora, salvo na loja que pedir confirmação.**
  - A loja ganha a chave "Pedir confirmação de quem recebe o dinheiro", desligada por padrão, no cadastro da loja.
    Liga e desliga quem edita a loja hoje.
  - Desligada: a sangria para a gerência ou para a conta e o malote do fechamento já nascem confirmados. O valor
    recebido é o enviado, sem diferença, e quem confirma é quem fez. O dinheiro aparece no destino no mesmo instante.
  - Ligada: tudo como hoje.
  - A entrega que já estava aguardando continua aguardando e pode ser confirmada, com a chave ligada ou não. A seção
    "Aguardando o gerente" só aparece quando há entrega aguardando.
  - Nada do que já foi gravado muda. As 8 lojas de produção passam a entrar na hora no dia do deploy.
- **Q696, "Passar para outra gaveta" vira um destino da sangria.** O formulário "Sangria" oferece três destinos: com a
  gerência (padrão), uma conta bancária da empresa, ou outra gaveta. O botão separado sai. Para outra gaveta valem as
  regras de hoje (`ACT/emporio-turno.ts:657`): a gaveta de destino precisa estar com o turno aberto, numa loja ativa da
  mesma empresa, e o dinheiro entra na hora, sem confirmação, com a chave ligada ou não. Sem gaveta aberta para
  receber, a opção aparece desligada, com a frase que diz por quê. As rotas da API continuam as duas.
- **Q697, o Caixa abre numa loja.**
  - Configurações ganha "Loja principal", escolhida pelo Dono entre as lojas ativas. Pode ficar vazia.
  - Ao abrir o Caixa sem loja na URL: quem enxerga uma loja só abre nela; quem enxerga várias abre na principal, se
    ela existir e a pessoa a enxergar; senão, em "Todas as lojas".
  - "Todas as lojas" continua sendo uma opção do seletor, e a escolha feita vale enquanto a pessoa navega pelo Caixa.
  - A loja escolhida vale para a página inteira: posições, caixas, contas (Q698), a receber do cartão, cheques,
    transferências, entregas aguardando e movimentos. Hoje ela só filtra as posições
    (`EMP/_components/caixa-posicoes.tsx:89`).
  - O que não é de uma loja só (escolha de quem desenhou):
    - o formulário "Transferir dinheiro" não é filtrado, para continuar dando para transferir de uma loja para outra;
    - a lista de transferências mostra as que têm uma das pontas na loja escolhida, ou numa conta que a Q698 mostra;
    - disponibilidades e limites bancários acompanham as contas que a Q698 mostra.
  - Entrega aguardando em outra loja não fica escondida: com uma loja escolhida, se houver entrega aguardando em
    outra loja que a pessoa pode confirmar, a tela mostra uma linha com a quantidade e o atalho para "Todas as lojas".
  - A loja principal arquivada deixa de valer, e a tela de Configurações avisa.
- **Q698, a conta bancária diz em quais lojas aparece.** O cadastro da conta ganha "Lojas desta conta", no molde de
  "Lojas deste produto" (Q638): sem marcar nada, a conta aparece em todas as lojas; marcando, só nelas. Só dá para
  marcar loja da empresa da conta. Com uma loja escolhida no Caixa, aparecem as contas que valem para ela. Em "Todas
  as lojas" aparecem todas. O vínculo é só de visão: não muda para onde o dinheiro de uma venda vai, nem quais formas
  de pagamento a loja aceita, nem o destino que a sangria oferece. Os caminhos pesados estão na seção 6.
- **Q699, a projeção e a posição do dinheiro por loja seguem a Q698** (é a dívida 2.47, que o usuário mandou resolver
  junto, em 31/12). A conta entra na projeção de uma loja quando está marcada só para ela. A conta sem loja marcada, ou
  marcada para mais de uma, continua entrando só em "Todas as lojas", com o aviso de hoje
  (`ACT/emporio-projecao.ts:76`), para o mesmo saldo não ser contado em duas lojas.
- **Q700, categorias de produto ganham cadastro.**
  - Tela nova em Produtos, "Categorias": criar, renomear, arquivar e reativar. Quem pode é quem cadastra produto hoje.
  - As categorias são as mesmas do Estoque da fazenda e da Lista de compra (`ProductCategory`, por conta). A tela diz
    isso em uma frase.
  - "Tirar" arquiva. A categoria some das escolhas, e os produtos que a usam continuam com ela. Não se apaga
    categoria.
  - Nome repetido é recusado, contando as arquivadas, com a frase que oferece reativar.
  - A categoria renomeada não volta. Hoje as categorias iniciais são recriadas pelo nome sempre que o nome não existe
    (`ACT/products.ts:48`), e a de máquinas é achada pelo nome (`ACT/emporio-maquinas-usadas.ts:410`). A categoria
    passa a guardar o nome com que nasceu, e as duas leituras passam a olhar também esse nome.
  - A categoria de máquinas pode ser renomeada, mas não arquivada: o módulo de máquinas grava nela.
  - Toda escrita entra no Histórico do Empório.
- **Q701, o cliente é editado de dentro do Vender e do orçamento.** Ao lado de "Trocar" entra "Editar". Abre o mesmo
  painel de cadastro de cliente que já existe (`EMP/_components/cliente-form.tsx:61`), com os dados preenchidos, por
  cima da venda. Ao guardar, a venda continua como estava, com o cliente atualizado. Vale a regra de hoje: edita quem
  já pode editar cliente, o consumidor final e o cliente arquivado não têm o botão. Quando o cliente está travado pelo
  orçamento (não há "Trocar"), o "Editar" aparece do mesmo jeito.
- **Q702, o endereço de entrega depois de editar o cliente: nada a perguntar.** A venda em andamento não guarda cópia
  do endereço do cadastro: a tela manda só a escolha ("endereço principal" ou "de entrega"), e o servidor copia o
  cadastro na hora de gravar (`src/lib/emporio/pedido-para-entrega.ts:126`). Depois da edição, a tela mostra o endereço
  novo na escolha, e é ele que vai. Orçamento já guardado e venda já fechada ficam com a cópia que têm. Ao faturar um
  orçamento que usa o endereço do cadastro, vale o cadastro daquele momento, como hoje.

- **Q703, a sangria errada se desfaz.** Sem a confirmação, ninguém corrige o valor na chegada, e não existe caminho da
  gerência ou da conta de volta para a gaveta. Entra o botão "Desfazer" na sangria.
  - Desfaz quem fez a sangria, ou o Gestor da loja.
  - Só enquanto o turno de onde ela saiu estiver aberto, e só se o destino ainda tiver o dinheiro (a gerência ou a
    conta não podem ficar negativas por causa disso).
  - Vale para a sangria que entrou na hora e para a que ainda aguarda confirmação. Não vale para a que alguém
    confirmou com valor diferente (a diferença já virou lançamento), nem para o malote do fechamento, nem para a
    passagem para outra gaveta (quem recebeu devolve pelo mesmo formulário).
  - Acrescentado na execução, em 31/12 (apontado pelo juiz, decidido pela sessão e levado ao usuário): a sangria que
    alguém já confirmou, mesmo com o valor igual, também não se desfaz. O dinheiro já está com quem recebeu, e é a
    loja que pediu a conferência. O servidor recusa com `SANGRIA_CONFIRMADA`, e o botão não aparece.
  - O dinheiro volta para a gaveta, a sangria fica marcada como desfeita no extrato da gaveta e do destino, e a escrita
    entra no Histórico. Nada é apagado.

## 5. Os itens, e o que cada um toca

| item | banco | servidor | tela |
|---|---|---|---|
| Q694 | nada | nada | menu, migalhas, Estatísticas, Manual e figuras |
| Q695 | `Establishment`: uma coluna booleana, falsa por padrão | `sangriaAction`, `encerrarTurnoAction` e a confirmação (`ACT/emporio-turno.ts`) | cadastro da loja, Caixa |
| Q696 | nada | nada (as duas actions de hoje) | formulário da sangria; sai `passar-gaveta-form.tsx` |
| Q697 | `EmporioSettings`: a loja principal, nula | leitura do Caixa com a loja (`lerCaixaAction` e as listas da página) | Configurações, Caixa |
| Q698 e Q699 | tabela nova: a conta e as lojas dela | action e rota das lojas da conta; contas do Caixa, projeção e posição | cadastro da conta, Caixa, projeção |
| Q703 | `CashHandover`: quando e por quem foi desfeita, nulos | action e rota de desfazer; extrato e relatório do turno | Caixa, extrato da gaveta |
| Q700 | `ProductCategory`: o nome de origem, nulo | actions e rotas novas de categoria; `ensureProductCategories`; a categoria de máquinas | tela nova, link em Produtos |
| Q701 e Q702 | nada | nada (`editarClienteAction` e a rota de hoje) | Vender, orçamento, escolha do cliente, endereço de entrega |

Uma migração só, com uma tabela nova e colunas nulas ou com padrão. O código antigo funciona com elas. A tabela nova
tem `tenant_id` e entra em `TENANT_SCOPED_MODELS`.

## 6. A conta bancária na visão por loja (Q698): o que foi pesado

Na reunião o pedido foi: escolhida uma loja, aparecem a gaveta, a gerência e "a conta daquela loja, daquele CNPJ".
O sistema já liga a conta bancária a uma empresa, e a loja a uma empresa. Mas em produção existe uma empresa só, com
as 8 lojas e as 10 contas. Filtrar por empresa hoje não esconderia nenhuma conta.

- **A. Por empresa.** Não cria conceito novo, mas só faz diferença depois que a cliente cadastrar os outros CNPJs e
  passar lojas e contas para eles. Mover loja com histórico de uma empresa para outra não foi provado, e o fechamento
  do mês é por empresa.
- **B. A conta diz em quais lojas aparece (escolhido pelo usuário em 31/12).** Funciona no primeiro dia, sem cadastrar
  empresa. É um segundo vínculo ao lado da empresa, e os dois valem juntos.

## 7. Como se prova

- Cada regra nasce com suíte escrita deste desenho, vista falhar antes do código.
- A sangria: com a chave desligada, o saldo da gerência sobe no mesmo passo e nada fica aguardando; com a chave
  ligada, as suítes de hoje (`m92`, `m206`, `m273`) continuam verdes sem mudança de expectativa; uma entrega antiga
  aguardando é confirmada depois do deploy.
- Desfazer: o saldo da gaveta e o do destino voltam ao que eram; é recusado com o turno fechado, com o destino sem
  saldo e para quem não fez nem é Gestor; o relatório do turno fecha com a sangria desfeita.
- A conta marcada para uma loja some das outras lojas no Caixa e entra na projeção só daquela loja; a venda no cartão
  e o Pix de outra loja continuam caindo nela se a forma de pagamento apontar para ela.
- Roteiros de navegador: `emporio-sangria-e-gaveta`, `emporio-turno` e `emporio-caixa-abas` atualizados, mais um para
  categorias e um para o cliente editado no meio da venda (a venda continua com os itens e o cliente novo).
- Categoria renomeada: abrir Produtos, Estoque e Lista de compra depois de renomear e ver que o nome antigo não volta.
- Juiz independente, suíte inteira, rodada dos roteiros do Empório e `npm run textos-defasados` antes do merge.
- Olho humano: celular, tema escuro e a equipe da loja entrando com cada função.

## 8. O que fica para quem executa

- O nome das colunas e das rotas novas, e a ordem das tarefas.
- Os textos de tela, dentro do vocabulário de hoje ("Sangria", "Com a gerência", "Todas as lojas").
- Como a escolha da loja acompanha a navegação dentro do Caixa (parâmetro de URL, como o seletor de empresa faz).
- Se a tela de categorias é página própria ou painel, seguindo o molde de Segmentos (`EMP/produtos/segmentos`).
- A lista exata de roteiros e suítes que citam "Dinheiro" como nome do grupo.
