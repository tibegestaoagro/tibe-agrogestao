# Meu Empório: ajustes da reunião de 28/12 (desenho)

Data: 2026-12-28. Branch: `emporio-ajustes-28-12`. Decisões novas: Q592 a Q614.

Este desenho foi escrito para quem **não viu a conversa** que o gerou. Quem
executa é outro modelo, em outra sessão. Leia antes o `CLAUDE.md` e o
`docs/agents/current-handoff.md`.

## 1. Por que existe

A Agromax (conta Da Mata) passa a usar o Meu Empório de verdade em 04/01/2027.
Em 28/12 houve uma reunião de tela compartilhada com quem cuida do sistema lá.
O material bruto (vídeo e transcrição) fica fora do git, em
`docs/ajustes-28122026/` e no scratchpad da máquina: nada de lá entra em commit,
teste ou documento, porque o repositório é público.

| # | Pedido | Onde dói |
|---|---|---|
| 1 | No A pagar, os cartões de cima "não mudam" quando se escolhe período, se busca fornecedor ou se marca uma loja | Terceira vez que reclamam: leem o cartão como total do que estão vendo, e ele é o total de tudo |
| 2 | "Eu edito o fornecedor, eu não consigo editar o contas" | A conta lançada errada só se conserta no valor |
| 3 | Uma função "Fiscal": quem dá entrada nas notas não é do financeiro, não paga e não olha caixa | Hoje essa pessoa é Gerente geral, com acesso a tudo |
| 4 | Nota de serviço e frete deveriam ter o destino "Prestação de serviço"; bonificação "isso não acontece" | O serviço numa NF-e só cabe em "Outra despesa" |
| 5 | "Compras" e "Notas recebidas" dentro do grupo "Estoque" confundem quem é do fiscal | Compras no grupo errado do menu |
| 6 | Comprar sem nota algo que precisa entrar no estoque, a partir do "Adicionar conta" | A função existe em Compras, e ninguém a achou |
| 7 | O produto aparece em todas as lojas; deveria dizer em quais ele existe | Nove lojas na ficha de um produto que só uma vende |
| 8 | Produto de venda, de matéria-prima e de uso e consumo deveriam ser tipos diferentes | Listas longas, e preço de venda em produto que não se vende |
| 9 | Campos de escolha onde dá para digitar e filtrar | Rolar a lista de subcentros e de fornecedores |
| 10 | Os orçamentos feitos até 31/12 foram vendas reais, e precisam aparecer como venda no histórico do cliente, sem dinheiro nem estoque | O histórico do cliente ficaria só com "orçamentos" |
| 11 | Limpar os testes da conta antes da virada, mantendo clientes, orçamentos e produtos | Dado de treino misturado com dado real |

A Agromax pediu também para **parar a frente de Máquinas** (a avaliação de
compra, Entrega 2 do desenho de 24/12) até quem a pediu voltar de viagem.

## 2. O que entra e o que não entra

**Entrega A (este desenho detalha, é a que vai a plano agora):** pedidos 1 a 6.
Não dependem de resposta da Agromax. Tem **uma migração**, só de enum (§6).

**Entrega B (a §8 registra o que já está decidido):** pedidos 7 a 10. Dependem
de respostas da Agromax e não travam a virada. Ganha desenho e plano próprios.

**Fora, de propósito:**

- **A limpeza (pedido 11).** Decisão do usuário em 28/12: ela só acontece
  depois do levantamento completo do que deve ficar, que ele ainda vai fechar
  com a Agromax. Não escreva script, não meça e não ensaie nada dela nesta
  frente. Quando chegar a hora, o caminho é o das limpezas de 19/11 e 03/12
  (medir só lendo, plano, ensaio com ROLLBACK, execução autorizada).
- **Amarrar todo item de despesa a um produto cadastrado.** Fica na Entrega B,
  junto do tipo de produto (pedido 8). Ver Q601 e a §8.
- A frente de Máquinas e o segmento do produto (desenho de 24/12, §8).
- O Manual (`/manual`). Texto de tela que mudar entra na lista do
  `npm run textos-defasados`; o manual se ajusta depois.

**O que faria a entrega falhar mesmo "funcionando":**

- O Fiscal ver saldo de caixa, pagar, receber ou abrir o Caixa e o Fiado, por
  tela ou por rota.
- Um cartão do A pagar mostrar um total que não é o das contas do filtro da tela.
- Editar uma conta mudar o resultado de um mês já fechado.
- Uma nota já lançada mudar de destino na tela depois desta entrega.
- Qualquer dado real da cliente no repositório.

## 3. Restrições que valem para tudo

- As 8 invariantes do `CLAUDE.md`. As que mais pegam aqui: regra de negócio em
  `src/lib/actions/*`; ordem action, rota, tela; nunca travessão; nunca escrever
  conteúdo com escape por heredoc; migração antes do push; merge, push na
  `main` e deploy só com autorização do usuário na conversa.
- Toda recusa do servidor sai em português, com o campo (`fail(code, msg,
  status, field)`), e a tela a mostra no campo.
- Toda action de escrita do Empório registra no Histórico
  (`registrarNoHistorico`) e passa pela guarda do período fechado, ou declara
  `semEfeitoNoPeriodo` com o motivo (conferências 19 e 22 do `npm run check`).
- `/docs/api` acompanha toda rota e todo campo novo (`npm run test:docs-api`).
- Suíte nova usa o próximo número livre (o último em uso é `test:m274`).

## 4. Abordagens consideradas

**Cartões do A pagar.** (a) Deixar como está e explicar no texto que o cartão é
a posição inteira: já foi tentado duas vezes e a leitura deles não mudou. (b)
Os cartões somam o mesmo conjunto que a lista mostra. (c) Duas fileiras, uma da
posição inteira e uma do filtro: mais números na tela que já é cheia.
**Escolhida: (b)**, recomendada no levantamento de 28/12 e aceita pelo usuário ao pedir este desenho.

**Função Fiscal.** (a) Usar o Vendedor com chaves novas: ele continuaria vendo
Vender, Caixa e Fiado, e só nas lojas dele. (b) Usar o Financeiro com
restrições: o Financeiro existe para pagar, e tirar isso dele por exceção
inverte o sentido do papel. (c) Um papel novo, com lista fechada do que pode.
**Escolhida: (c)**: é o que a Agromax descreveu, e a lista fechada é o que
permite provar que nada de dinheiro vazou.

**Prestação de serviço.** (a) Um produto "Prestação de serviço" no cadastro, e
todo item de despesa amarrado a um produto: muda o modelo (produto sem estoque
nem preço) e depende do tipo de produto, que é da Entrega B. (b) Uma terceira
classificação ao lado das duas de Uso e consumo, como a Q542 já fez com os nomes
combinados com a contabilidade ("classificações, e não produtos com saldo").
**Escolhida: (b)** agora; (a) é reavaliada na Entrega B.

## 5. Entrega A, pedido a pedido

### 5.1 Cartões do A pagar (pedido 1)

Hoje (`resumoDoAPagarAction`, `src/lib/actions/emporio-despesas.ts`, e
`src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`): Vencida, Vence hoje e
A vencer somam **todas** as contas pendentes da loja e da empresa; só "Pago no
período" olha o período. A busca por fornecedor e o filtro de subcentro são
aplicados só na lista. E período não se combina com o recorte (`?ver=`): clicar
num cartão desliga o período da lista.

- **Q592.** Vencida, Vence hoje e A vencer passam a somar as contas pendentes
  que passam nos **mesmos filtros da lista**: loja do topo, empresa, período de
  vencimento (`de`, `ate`), subcentro (`centro`) e fornecedor ou pessoa
  (`quem`). O recorte `ver` não entra na conta dos cartões: ele é o clique num
  deles, e se entrasse os outros três zerariam.
- **Q593.** Período e recorte passam a se combinar. Com período escolhido,
  clicar em "Vencida" lista as vencidas daquele período. Escolher um período
  não apaga mais o `ver`, e clicar num cartão não apaga o subcentro: os links
  dos cartões (`ResumoFaixa`) passam a levar `centro`, e os do período
  (`PeriodoFiltro`) passam a levar `ver`.
- **Q594.** Com período escolhido, a conta sem vencimento fica fora da lista
  (já é assim) e fora dos cartões, e a nota "N sem vencimento" do "A vencer"
  some. O parágrafo que já avisa "N contas sem vencimento ficaram fora deste
  período" fica como está. Sem período ("Todas"), tudo segue como hoje.
- **Q595.** "Pago no período" passa a seguir também o subcentro e o fornecedor
  ou pessoa, na aba Contas e na aba Pagas (hoje a busca só vale na Pagas). O
  período dele não muda de regra: sem `de` e `ate` na URL, é Este mês. O
  filtro `supplier_id`, usado pela ficha do fornecedor, continua sem mexer no
  resumo.
- **Q596.** Ao marcar contas, a barra de ações mostra a soma: "3 marcadas,
  R$ 1.700,00", ao lado de "Pagar selecionadas" e "Imprimir marcadas". Marcar
  não mexe nos cartões (marcar é escolha para pagar e imprimir, não filtro).

Como: `resumoDoAPagarAction` ganha `cost_center_id`, `due_from`, `due_to` e
passa a aplicar `quem` também nas pendentes, com a mesma função da lista
(`doFornecedorOuPessoa`, `src/lib/emporio/contas-por-loja.ts`), para os dois
nunca divergirem. A página passa os mesmos valores que passa à lista, e a rota
que serve o resumo ganha os mesmos parâmetros, opcionais.

Três coisas que esta mudança arrasta, e que entram na entrega:

- **A lista corta, o cartão não.** Sem busca, a lista mostra até o limite
  padrão e avisa que cortou; o cartão soma todas as contas do filtro, até o
  teto. É a única diferença permitida entre os dois, e o aviso de corte fica.
- **Um contrato provado muda.** `scripts/m201-emporio-consulta-pagos-recebidos.test.ts`
  afirma que o resumo não muda com o filtro, e `/docs/api` diz o mesmo. Os dois
  são reescritos para a regra nova.
- **A folha impressa** (`/emporio/imprimir/relatorio/[tipo]`) repete a regra
  antiga do período com o recorte e não leva o subcentro nas Pagas. Ela passa a
  seguir a tela.

### 5.2 Editar a conta (pedido 2)

Hoje a linha da conta tem Reclassificar, Corrigir valor, Prever, Adiar e
Arquivar. Mudar o destinatário existe (`mudarDestinatarioAction`), mas só para
Dono e Gerente geral, e a descrição não muda.

- **Q597.** A conta **avulsa pura** ganha o botão **Editar**, que abre um
  painel com Descrição, Destinatário (Fornecedor ou Outros), Subcentro,
  Vencimento e Valor, já preenchidos. A loja não muda: para isso, arquiva-se a
  conta e lança-se outra. **Avulsa pura** é a conta `emporio_manual` que não
  nasceu de uma nota (não tem `EmporioReceivedInvoiceEntry`), não é custo de
  máquina e não é lançamento direto. Atenção: a conta de despesa de uma nota e
  a da ficha de máquina também são `emporio_manual` por dentro, e a tela as
  chama de "avulsa"; o Editar **não** vale para elas.
- **Q598.** Uma action nova, `editarContaAvulsaAction`, grava numa transação só
  os campos que mudaram, e registra uma linha no Histórico (`conta.editada`)
  com antes e depois de cada um. Cada campo leva as regras que já tem hoje, e
  a action as **reaproveita** em vez de reescrever:
  - descrição e destinatário mudam sempre (não têm efeito no período);
  - valor: as de `corrigirDespesaAction` (sem pagamento vivo, fora de
    aprovação, guarda do período);
  - vencimento: as de `adiarVencimentoContaAction` (pendente, guarda do período
    com a data antiga e a nova);
  - subcentro: as de `reclassificarLancamentoAction`
    (`src/lib/actions/emporio-centros-de-custo.ts`), inclusive a guarda
    econômica no mês do vencimento e a financeira no mês de cada baixa, e a
    recusa de título entre empresas.
- **Q599.** Quem muda o quê é o que cada campo exige hoje, com uma mudança:

  | campo | quem pode |
  |---|---|
  | Descrição | Gestor da loja, Financeiro, Gerente geral, Dono |
  | Valor | os mesmos (é o Corrigir valor de hoje) |
  | Vencimento e Subcentro | Financeiro, Gerente geral, Dono (como hoje) |
  | Destinatário | Financeiro, Gerente geral, Dono (**hoje o Financeiro não pode**) |

  O Fiscal muda os cinco, mas só na conta que ele lançou (Q609). A tela
  desabilita o campo que a pessoa não pode mudar, e o servidor recusa por campo.
- **Q600.** As contas de compra, nota, frete, despesa fixa, Vendeu, Pagou e
  máquina **não** ganham Editar: cada uma se corrige na origem, e os botões de
  hoje seguem como estão. Na avulsa pura os botões de hoje também ficam.

### 5.3 Prestação de serviço na nota (pedido 4)

Hoje (`src/lib/emporio/nfe/destino.ts` e
`src/app/(dashboard)/emporio/compras/notas/_components/nota-lancamento.ts`): a
NF-e oferece Uso e consumo, Matéria-prima, Mercadoria para revenda, Bonificação
e Outra despesa. No CT-e e na NFS-e o destino é texto fixo (Q584). A classe do
item (`EmporioConsumptionClass`: `tributado`, `st`, `nao_se_aplica`) só aparece
nas telas de nota.

- **Q601.** `EmporioConsumptionClass` ganha `servico`, com o nome
  "PRESTAÇÃO DE SERVIÇO". Na NF-e, a lista de destinos ganha **Prestação de
  serviço**: é despesa com a classe `servico`, sem produto e sem estoque, e
  entra na conta a pagar no centro de custo da despesa. O vínculo com o
  fornecedor lembra a escolha, como lembra as outras. Quatro pontos da NF-e
  hoje só conhecem as duas classes e quebram com a terceira; os quatro entram:
  o esquema da rota de lançar (`received-invoices/[id]/launch/route.ts`), a
  lista `CLASSES` de `emporio-notas.ts`, `escolhaDoDestino` (que leria qualquer
  classe como Uso e consumo) e `cfopDeEntradaSugerido` (que não sugere CFOP
  para serviço: devolve nulo).
- **Q602.** CT-e e NFS-e lançados a partir desta entrega gravam a classe
  `servico`. Quem a escreve é o servidor, no mesmo ponto em que hoje fixa o
  destino desses documentos; a classe que vier do corpo continua recusada. O
  texto fixo da tela não muda, e o que já foi lançado não é regravado.
- **Q603.** **Bonificação** sai da lista de escolha manual e aparece só no item
  em que há motivo: o CFOP do item termina em 910, ou o item está fora do total
  da nota (Q564), ou a sugestão ou o valor já gravado é bonificação. "Aplicar a
  todos" não espalha bonificação para item sem esse motivo. Consequência
  aceita: item cobrado no total, com CFOP comum, deixa de poder entrar a custo
  zero.
- A ordem da lista fica: Uso e consumo, Matéria-prima, Mercadoria para revenda,
  Prestação de serviço, Outra despesa (e Bonificação por último, quando couber).

### 5.4 Menu e o aviso de Compras (pedidos 5 e 6)

- **Q604.** Decisão do usuário em 28/12: Compras **sai** do grupo "Estoque". O
  menu lateral (`src/lib/emporio/menu.ts`) ganha um grupo novo, **Compras**,
  logo depois de "Estoque", com três itens nesta ordem: Compras, Notas
  recebidas e Fornecedores. O grupo "Estoque" fica com Produtos, Estoque e
  Transferências, e mantém o nome. Nenhum endereço muda, e quem abre cada tela
  continua sendo decidido por `paginas.ts`. O grupo com o mesmo nome de um item
  já existe em "Vendas". O que acompanha:
  - `PAGINAS_DO_EMPORIO` (`src/lib/emporio/paginas.ts`) é lida "na ordem do
    menu" pelos cartões do Início: Fornecedores sobe para junto de Compras e
    Notas recebidas;
  - o menu do Caixa e o de quem abre poucas telas seguem a regra de hoje (grupo
    de um item vira item; até cinco itens, menu plano), sem caso novo;
  - `scripts/m130-emporio-menu-agrupado.test.ts` e os roteiros de navegador
    que abrem o grupo "Estoque" para chegar a Compras, Notas recebidas ou
    Fornecedores são atualizados (`npm run textos-defasados` não os acha,
    porque o texto "Estoque" continua existindo).
- **Q605.** O painel "Adicionar conta" ganha, para quem pode lançar compra, o
  aviso: "Comprou um produto que entra no estoque, mesmo sem nota? Lance em
  Compras: lá a compra gera o estoque e a conta a pagar.", com o link. A conta
  avulsa continua sendo descrição livre, sem produto.

### 5.5 Função Fiscal (pedido 3)

Hoje (`src/lib/emporio/papel.ts`, `src/lib/emporio/paginas.ts`): os papéis são
Dono, Gerente geral, Financeiro, Gestor, Vendedor e Caixa. Notas recebidas
exigem a ação `notas`, que hoje é o mesmo conjunto de `dinheiro`.

O que a Agromax disse, e que manda no desenho: quem dá entrada "pode
visualizar" vendas e orçamentos; "não olha caixa, não mexe em caixa"; lança
conta avulsa, mas "não pode ter ação nenhuma sobre as contas que ele não
lança"; e "tem que poder editar" o que lançou errado.

- **Q606.** Papel novo `fiscal` no enum `EmporioRole`, rótulo "Fiscal". Vale em
  todas as lojas (`lojas: null`) e é só do Empório (`soDaLoja: true`). Texto na
  Equipe: "Dá entrada nas notas recebidas e nas compras, lança contas a pagar e
  cadastra fornecedores e produtos. Consulta vendas e orçamentos. Não paga, não
  recebe e não vê o caixa."
- **Q607.** Em `pode()`, o Fiscal é **lista fechada**: passa em `notas`,
  `fora_do_caixa`, `lancar_conta` (Q608) e em duas ações novas que **só ele**
  tem, `entrada_fiscal` e `consulta_fiscal`. Em todas as outras devolve falso,
  inclusive as chaves do Vendedor, `vendedor_da_loja`, `fatura_na_loja`,
  `gestor_da_loja`, `dinheiro` e `conta`. Ele **não** recebe
  `chave:lancar_compra` nem `chave:cadastrar_produto`: essas chaves abrem
  também franqueado, vendedor, máquina, arquivar produto e converter unidade,
  que ele só lê. As duas ações novas entram por `exigirUma`, ao lado da
  exigência de hoje, só nestes pontos:
  - `entrada_fiscal`: lançar compra, dar entrada no estoque (o "receber
    compra"), achar a compra pela chave bipada, cadastrar e editar fornecedor,
    cadastrar e editar produto e apresentação (sem preço, sem arquivar e sem
    converter unidade);
  - `consulta_fiscal`: abrir um orçamento e buscá-lo pelo número (a lista já
    passa por `fora_do_caixa`).

  Como só o Fiscal tem essas duas ações, nenhum outro papel ganha nada: o
  Financeiro continua sem receber compra.
- **Q608.** Ação nova `lancar_conta` (abrir o A pagar e lançar conta avulsa
  **pendente**): Dono, Gerente geral, Financeiro, Gestor na loja dele e
  Fiscal. A conta que nasce paga segue exigindo o que exige hoje, e o Fiscal a
  recebe recusada: "Quem dá entrada não paga. Lance a conta como pendente."
- **Q609.** No A pagar, o Fiscal vê as abas **Contas** e **Pagas** e os
  cartões, para consulta. Não vê as abas Despesas fixas e Vendeu, Pagou, nem
  Pagar, Prever, Corrigir valor ou o status "Paga" no painel de adicionar. A
  página não lê o caixa para ele (hoje ela chama `lerCaixaAction` sempre).
  Nas contas avulsas puras (Q597) **que ele lançou** e que não têm pagamento
  vivo, ele edita e arquiva. Nas outras, nenhuma ação. Hoje o servidor também
  o recusaria: `filtroDeContasAPagar` e `cancelarContaAction` passam a aceitar
  o que esta decisão descreve.
- **Q610.** Para a Q609 valer, a conta avulsa passa a **gravar quem a lançou**:
  hoje `created_by_user_id` fica vazio (`gravarContaAvulsaNaTx` não o passa, e
  `createLinkedEntry`, em `src/lib/financial.ts`, não o aceita). Conta antiga
  fica sem autor, e o Fiscal não a edita. É aceito: a conta é limpa antes da
  virada.
- **Q611.** Notas e compras: o Fiscal importa, descarta e lança a nota, e
  lança a compra. Ele só lança **a prazo**. Hoje o servidor não confere papel
  no pagamento feito no ato (a compra paga pela gaveta e a nota à vista passam
  sem checagem), então entra uma recusa nova, por papel, antes de qualquer
  gravação: "Quem dá entrada não paga. Lance a prazo: a conta vai para o A
  pagar." A tela não lhe oferece a opção à vista.
- **Q612.** Consertar o próprio erro: o Fiscal desfaz o lançamento da nota que
  ele lançou (`launched_by_id`) e cancela a compra que ele lançou
  (`created_by_user_id`), enquanto **nenhuma conta dela tem pagamento vivo**
  (`temBaixaViva`). Hoje os dois caminhos estornam sozinhos o pagamento feito
  no ato; para o Fiscal a recusa vem **antes** do estorno. Nota ou compra de
  outra pessoa, ou com pagamento, só quem pode hoje.
- **Q613.** Caixa e Fiado ficam fechados ao Fiscal. As duas páginas têm hoje
  `exige: null`; passam a exigir a ação nova `ve_caixa_e_fiado`, verdadeira
  para todo papel menos o Fiscal. No servidor, toda leitura de dinheiro que
  hoje não confere papel ganha a recusa `recusarFiscal(db, ator, oQue)`, irmã
  de `recusarCaixa`. Ponto de partida, a conferir uma a uma: saldos e gavetas
  (`lerCaixaAction`), boletos, cheques, turnos e o relatório do turno,
  conferências, a lista de caixas, o fiado (`GET /receivables`), taxas e
  adquirentes do cartão, configurações e a ficha e os recebimentos do cliente.
- **Q614.** O que ele abre, por tela: Início (como o de qualquer papel sem
  `dinheiro`), Vendas e Orçamentos (leitura), Produtos, Estoque, Compras, Notas
  recebidas, Transferências de estoque (leitura), Fornecedores, Franqueados,
  Vendedores e Gestão de Máquinas (leitura), Lojas (leitura) e A pagar. Não
  abre: Vender, Clientes, Fiado, Caixa, Hoje, A receber, Encontro de contas,
  Aprovações, Fechamentos, Centros de custo, Estatísticas, Equipe, Histórico e
  Configurações. Ele continua lendo a árvore de centros de custo dentro dos
  formulários. O `/meu-dia`, aberto a quem é só do Empório, não lhe mostra
  dinheiro.

**Como se prova que nada vazou (parte da entrega, não opcional):**

- Uma suíte "matriz do Fiscal" que, com um usuário Fiscal, chama **toda** rota
  `GET` de `/api/v1/emporio` e compara com uma tabela escrita à mão de duas
  listas: liberadas e recusadas (403). Rota que não estiver em nenhuma das
  duas reprova a suíte: rota nova obriga a decidir.
- Na mesma suíte, uma a uma, as escritas liberadas e as recusadas das Q608 a
  Q612.
- Como as páginas e `/emporio/imprimir/*` leem as actions direto, sem passar
  pela rota, o roteiro de navegador do Fiscal abre **cada** endereço do menu
  inteiro (os que ele não tem, pelo endereço digitado) e a folha impressa.

## 6. Migração

Uma migração, dois comandos, sem dado alterado:

- `ALTER TYPE "EmporioRole" ADD VALUE 'fiscal'`
- `ALTER TYPE "EmporioConsumptionClass" ADD VALUE 'servico'`

O valor novo de enum não pode ser usado na mesma transação em que é criado: a
migração só cria, e nenhum `UPDATE` vai junto. O modelo a seguir é
`prisma/migrations/20261223120000_emporio_uso_e_consumo/migration.sql`. Aplicar
no Docker local, rodar as suítes, ensaiar em produção com ROLLBACK (script no
scratchpad, sem Neon CLI) e só então aplicar no Neon, com a URL Direct, **antes
do push** e com autorização do usuário na conversa.

## 7. Provas

- **Suítes escritas da spec, em paralelo à implementação:** cartões e lista
  (Q592 a Q596), editar conta (Q597 a Q600), destinos da nota (Q601 a Q603),
  matriz do Fiscal (Q606 a Q614). Cada uma vista **falhando** com a regra
  desfeita antes de valer.
- **Casos que discriminam** (o teste que passa antes e depois não prova nada):
  - cartão "Vencida" com período que não contém nenhuma vencida: zero, e a
    lista vazia;
  - busca por fornecedor com mais contas do que o limite padrão da lista: o
    cartão soma todas, não só as que a lista mostra;
  - clicar num cartão com subcentro escolhido: o subcentro continua na URL;
  - editar só a descrição de uma conta de mês fechado: passa; editar o
    vencimento da mesma conta: recusa;
  - a conta de despesa de uma nota e a de uma máquina: sem Editar, e a rota
    recusa;
  - o Financeiro mudando o destinatário: passa; o Gestor: recusa;
  - Fiscal tentando editar conta avulsa lançada por outra pessoa: recusa;
  - Fiscal lançando nota à vista e compra paga pela gaveta direto pela rota,
    sem a tela: recusa, e nada foi gravado;
  - Fiscal desfazendo nota com conta já paga: recusa, e o pagamento não foi
    estornado;
  - Fiscal editando franqueado, vendedor e máquina pela rota: recusa;
  - Fiscal abrindo `/emporio/caixa` pelo endereço: volta ao Início;
  - CT-e lançado antes desta entrega: a tela mostra o mesmo texto de antes;
  - NF-e com item de serviço: nenhum CFOP de entrada sugerido.
- **Navegador** (`npm run navegador`), um roteiro por vez: os roteiros do A
  pagar e das notas atualizados, e um roteiro novo do Fiscal (§5.5).
- `npm run textos-defasados`, `npm run check`, `tsc`, `lint`, a suíte inteira
  e juiz independente antes de pedir o merge.

## 8. Entrega B: o que já está decidido e o que falta

Sem plano ainda. Registrado aqui para não se perder.

- **Campo de escolha com busca (pedido 9).** Não depende da Agromax: um
  primitivo novo no kit (`src/components/ui/`), aplicado primeiro ao subcentro,
  ao fornecedor e ao produto. É o primeiro item da Entrega B.
- **Produto por loja (pedido 7).** Direção: o produto vale em todas as lojas
  por padrão, e o cadastro ganha "Lojas deste produto". Ficha, preço por loja,
  estoque por loja, Vender, orçamento e compra passam a mostrar só essas lojas.
  Falta saber: como marcar centenas de produtos de uma vez (em lote na lista,
  ou por categoria).
- **Tipo do produto (pedido 8).** Direção: venda, matéria-prima e uso e
  consumo, partindo da marca "insumo" que já existe (`is_supply`, Q486). O de
  uso e consumo não tem apresentação nem preço. Falta saber: se matéria-prima é
  o insumo de hoje, e se despesa passa a apontar para produto (o resto do
  pedido 4).
- **Orçamentos que foram venda (pedido 10).** Recomendação desta sessão, ainda
  não aprovada: marcar o orçamento como "vendido fora do sistema", com data, e
  mostrá-lo na ficha do cliente como compra. Nenhuma venda é criada, e nada de
  dinheiro, comissão ou estoque se move. Falta saber: se são todos os não
  cancelados até 31/12, ou os que a Agromax marcar.

## 9. O que fica para quem executa

- Os nomes internos das rotas e dos componentes novos, seguindo o que a área já
  usa.
- Em quais leituras exatamente entra o `recusarFiscal` (Q613): o plano lista os
  arquivos de partida; a matriz da §5.5 é quem decide se ficou completo.
- Qual rota serve as transferências de estoque e qual serve as de dinheiro
  (há duas actions de mesmo nome): a de estoque o Fiscal lê, a de dinheiro não.
- A redação fina dos textos de tela que este desenho não cita entre aspas.

Decisões desta sessão, não ditas pela Agromax, que o usuário deve conferir ao
ler:

1. O grupo novo "Compras" leva também Notas recebidas e Fornecedores; o usuário pediu só que Compras saísse de "Estoque" (Q604).
2. Bonificação só aparece quando há motivo (Q603).
3. O Financeiro passa a poder mudar o destinatário de uma conta avulsa; o
   Gestor continua sem poder mudar destinatário, vencimento e subcentro (Q599).
4. O Fiscal cadastra e edita fornecedor e produto, mas só lê franqueado,
   vendedor e máquina, e não arquiva produto (Q607).
5. O Fiscal só lança a prazo (Q611).
6. O Fiscal desfaz nota e cancela compra só as que ele lançou e sem pagamento
   (Q612); nas contas a pagar, a regra de "só as dele" foi dita pela Agromax.
7. O Fiscal vê só as abas Contas e Pagas do A pagar (Q609).
8. Caixa e Fiado fechados a ele (Q613).
