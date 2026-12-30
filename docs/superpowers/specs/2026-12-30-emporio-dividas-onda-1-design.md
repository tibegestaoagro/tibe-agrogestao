# Empório, dívidas, onda 1: os consertos pequenos que a loja vê (Q661 a Q668)

Desenho escrito em 30/12/2026. Nasce do pedido do usuário de 30/12, "finalizar as dívidas desse projeto", e da faxina
do mesmo dia em [dividas.md](../../agents/dividas.md). Cada conserto abaixo foi conferido no código, só lendo, em
30/12: o arquivo e o trecho citados são os daquele dia.

## 1. O problema

A triagem da lista de dívidas achou 86 consertos pequenos ainda abertos. Cerca de metade aparece para quem trabalha na
loja: mensagem que manda a pessoa a uma tela que ela não abre, aviso que falta, recusa que só chega depois do envio,
botão ativo que não faz nada, aba que some no celular. A outra metade é arrumação interna, sem efeito na tela.

O uso real da cliente começa em 04/01/2027. Um teste (`test:m121`) reprova sozinho nos dias 1, 2 e 3 de todo mês, sem
defeito no sistema, e daria vermelho falso na véspera.

## 2. O que se quer, e o que não

- **Objetivo:** fechar os 43 consertos visíveis e o teste dos dias 1 a 3, antes de 04/01.
- **Não é objetivo:** a arrumação interna (onda 2, depois de 04/01); os 134 itens que pedem desenho; as 21 decisões do
  usuário; o que espera a Agromax; o que pede olho humano.
- **Seria um fracasso:** mudar regra de dinheiro, de estoque ou de permissão; mudar o banco; quebrar contrato de API
  (campo novo pode, campo trocado ou tirado não); mexer num primitivo de `src/components/ui/`; um conserto sem prova
  que o veja falhar; texto novo diferente do texto que o sistema já usa para o mesmo caso.

## 3. Caminhos considerados

1. **Os 43 visíveis e o teste, agora (escolhido pelo usuário em 30/12).** Cerca de um dia. Fecha com a suíte inteira,
   o juiz e os 106 roteiros.
2. **Só o mínimo das telas de todo dia** (Compras, Notas recebidas, Vender, Orçamento). Menos mudança na véspera, mas
   deixa aviso errado nas telas de dinheiro no primeiro dia de uso.
3. **Os 86 de uma vez.** Zera o grupo mais cedo, mas mexe em action de dinheiro (só limpeza) antes do uso real.

## 4. Decisões

- **Q661, escopo.** Entra o que muda o que a pessoa lê ou consegue fazer na tela, sem regra nova. O resto é onda 2.
- **Q662, ano na frase do saldo.** A frase "Em 20/12 havia R$ ..." passa a mostrar o ano só quando o dia é de outro
  ano ("Em 30/12/2026 havia ..."). No mesmo ano fica como é.
- **Q663, abas do A receber.** As abas sobem para logo abaixo do título, como no A pagar. Muda a ordem da tela também
  no computador.
- **Q664, CPF do emitente do cheque.** O aviso aparece no próprio campo, ao sair dele. O servidor não muda: o `field`
  da recusa (`payments` no balcão, `check` no recebimento) é contrato testado.
- **Q665, 429 sem corpo.** `src/lib/client-api.ts` passa a tratar o 429 sem corpo do Tibé como `RATE_LIMITED`, com a
  frase que o servidor já usa. Resposta com corpo do Tibé não muda.
- **Q666, o mesmo defeito na tela vizinha entra junto.** A busca que não acompanha o "voltar" é corrigida também em
  Franqueados e Vendedores; a quebra de texto do cabeçalho também no papel A4 da venda e do orçamento; a falha ao
  carregar contas também no recebimento por título.
- **Q667, campo novo na API é documentado.** Os campos aditivos dos consertos C32, C37, C39, C42 e C43 entram em
  `src/app/(public)/docs/api/endpoints.ts`, numa tarefa só.
- **Q668, o que sai.** Ver a seção 6.

## 5. Os consertos

`EMP` é `src/app/(dashboard)/emporio`. Cada item traz a dívida de origem entre parênteses. Texto entre aspas é o texto
exato da tela.

### 5.1 Compras e notas

- **C01 (5.82) CNPJ.** `EMP/compras/notas/_components/nota-digitada-form.tsx`, constante `SEM_EMPRESA_COM_CNPJ`. Hoje
  a frase manda Fiscal, Administrativo e Financeiro cadastrar o CNPJ numa seção que só o Dono e o Gerente geral abrem.
  Texto novo: "Nenhuma empresa desta conta tem CNPJ cadastrado. Para lançar notas, o dono ou o gerente geral precisa
  cadastrar o CNPJ em Configurações > Empresas." O Manual diz o mesmo
  (`src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx`, no trecho da nota impressa). A recusa do servidor não
  muda (a `m242` a fixa).
- **C02 (5.82) PIN sem gestor.** `EMP/_components/autorizacao-gestor.tsx`. Com a lista de gestores vazia, o botão
  "Autorizar o desconto" fica desativado; o aviso "Nenhum gestor desta loja tem PIN cadastrado..." já explica. Sem
  texto novo. A linha do `placeholder` não muda (a `m289` a exige literal).
- **C03 (5.82) rótulo.** No painel da nota impressa, a grade de Frete, Desconto e Outras despesas passa de três para
  duas colunas (`sm:grid-cols-2`). O rótulo "Outras despesas (R$)" fica numa linha só. O nome não muda.
- **C04 (5.64) selo.** O selo "Assinatura não oficial" ganha contorno de 1 px com token que já existe, sem opacidade,
  nos três lugares: `EMP/compras/notas/page.tsx`, `EMP/compras/notas/[id]/page.tsx` e a linha do lote em
  `importar-nota-form.tsx`. O `Badge` do kit não muda. "Pendente" continua sem contorno.
- **C05 (5.69) 429.** Decisão Q665. Frase: "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo."
  `EMP/compras/notas/_components/lote.ts` não muda.
- **C06 (5.69) Parar o aceite.** `importar-nota-form.tsx`. Ao parar o aceite em lote com arquivos ainda por aceitar,
  a tela mostra, embaixo do resumo: "Aceite parado. Falta 1 arquivo para aceitar." ou "Aceite parado. Faltam N
  arquivos para aceitar." O aviso some nos mesmos pontos que limpam o fim do lote.
- **C07 (5.69) lote todo recusado e sessão vencida.** `importar-nota-form.tsx`. Quando todos os arquivos são
  recusados na própria tela, o parágrafo `aria-live` recebe "Importação terminada: ..." com o resumo. No envio de um
  arquivo só, o 401 mostra no rodapé: "Sua sessão expirou. Entre de novo e envie o arquivo."

### 5.2 Produtos, Vender e cadastros

- **C09 (5.79) etiquetas.** `EMP/produtos/etiquetas/_components/etiquetas-escolha.tsx`. Sem nenhum item, a tela diz
  "Nenhum produto para etiquetar" e "Não há produto à venda nas lojas que você acessa.", e não manda definir preço.
- **C10 (5.79) leitor.** `EMP/_components/venda-campos-itens.tsx`. Quando o que foi digitado é um código, a frase é
  "1 produto com esse código é de outra loja." ou "N produtos com esse código são de outras lojas."
- **C11 (5.79) resumo do lote.** `EMP/_components/lojas-do-produto-form.tsx`. Em lote, quando algum produto já
  estava como pedido, o aviso acrescenta "1 produto já estava assim." ou "N produtos já estavam assim." A conta é
  feita na tela; a API não muda. Sem mudança e sem recusa, o painel continua fechando calado (D12).
- **C45 (5.80) "por página" de Produtos.** `EMP/_components/paginacao-da-url.tsx` leva para o endereço os campos do
  formulário em volta antes de gravar o "por página", como `EMP/_components/segmento-filtro.tsx` já faz. Só em
  Produtos o componente fica dentro de um formulário; nas outras listas nada muda.
- **C12 (5.17) Balcão.** `EMP/_components/balcao.tsx`. Trocar para Venda tira o quadro "Orçamento nº N salvo...".
  Depois de vender, o endereço perde o `?orcamento=` mesmo quando o orçamento já tinha sido tirado.
- **C13 (5.17) busca de Orçamentos.** `EMP/orcamentos/page.tsx`: o filtro recebe `key={q}`.
- **C14 (5.20) buscas e caixa de marcar.** Decisão Q666. Em Clientes, Fornecedores, Franqueados e Vendedores, a caixa
  de busca acompanha o `q` do endereço ao voltar no navegador. A caixa "Mostrar arquivados" usa o estilo do "Pedido
  para entrega" (área de toque de 44 px, cor do sistema), onde a caixa crua existir.
- **C15 (5.62) quem lançou.** `EMP/vendas/page.tsx` e `EMP/vendas/[id]/page.tsx`. Venda sem vendedor mostra
  "Registrada por Fulano": na ficha, numa linha; na lista, em letra pequena embaixo do "-".
- **C16 (5.71) ficha do fornecedor.** `EMP/fornecedores/_components/a-pagar-do-fornecedor.tsx`. Com loja escolhida no
  topo e conta em aberto de outra loja (ou sem loja), a ficha avisa acima do link: "Este total soma todas as lojas. O
  A pagar mostra só a loja escolhida no topo (NOME DA LOJA). Para ver tudo lá, escolha todas as lojas no topo." O
  filtro do A pagar não muda.
- **C17 (5.22) painel Mudar.** `EMP/_components/mudar-pedido-para-entrega-form.tsx` e
  `EMP/_components/pedido-para-entrega-campos.tsx`. A frase do que falta aparece uma vez só, antes e depois do
  envio. Antes de Salvar, o quadro amarelo continua com a frase e o botão "Completar cadastro", como hoje: é o
  aviso que chega antes do envio. Depois que o servidor recusa, a frase fica embaixo do campo "Cliente" e o quadro
  mostra só o botão; sem botão (Consumidor final), o quadro some. O painel avisa o componente por uma propriedade
  nova, opcional; o Balcão não a passa e não muda. (Decisão do agente, depois da leitura do revisor: tirar a frase
  do quadro desde o começo deixaria um botão sem explicação até a pessoa tentar salvar.)
- **C18 (5.22) cabeçalho do papel.** Decisão Q666. `src/components/emporio/impresso/romaneio-a4.tsx` e
  `src/components/emporio/impresso/papel-a4.tsx`: o bloco da loja quebra texto longo e não empurra o resto para fora
  da folha.
- **C19 (5.16) caixa sem nome.** `src/lib/actions/emporio-impressao.ts`, nos dois pontos. Sem nome de quem registrou,
  o papel diz "Caixa N", sem "(sem nome)".

### 5.3 Dinheiro: frases e avisos das actions

- **C20 (5.74) ano na frase do saldo.** Decisão Q662. `haviaNoDia` em `src/lib/actions/emporio-caixa.ts`. A `m274`
  (auxiliar `ddmm`) e o roteiro `emporio-pagar-gerencia` seguem a mesma regra, senão reprovam na virada do ano.
- **C29 (5.54) motivo do arquivamento.** `src/lib/emporio/arquivo-de-conta.ts`, `juntarNota`: a barra vertical da nota
  nova vira "/" antes de juntar. Vale para motivo novo; os já gravados não mudam.
- **C38 (5.41) outra empresa.** `src/lib/actions/emporio-empresas.ts`. Textos novos: "Esta conta é de outra empresa.
  Escolha uma conta da empresa desta loja." e "Esta loja é de outra empresa. Escolha o dinheiro de uma loja da mesma
  empresa da conta que está pagando ou recebendo." `code`, `status` e `field` não mudam.
- **C41 (5.39) nota de estimativa.** `src/lib/actions/emporio-projecao.ts`, `NOTA_ESTIMATIVA`. O começo fica igual e
  ganha no fim: "O mesmo vale para os valores recorrentes a receber, que entram como entrada."
- **C42 (5.51) Equilíbrio.** `src/lib/actions/emporio-equilibrio.ts`. Receita sem classificação diferente de zero
  gera o aviso `receitas_sem_classificacao`: "R$ X em receitas sem classificação ficaram fora da receita e da margem
  deste cálculo." A conta não muda.

### 5.4 Dinheiro: campos novos da API e a tela que os mostra

- **C32 (5.35) estorno na ficha do cliente.** Campo aditivo `reversal_must_be_whole` no `RecebimentoView` de
  `src/lib/actions/emporio-financeiro.ts`, preenchido em `src/lib/actions/emporio-clientes.ts` com a função
  `temEncargosOuDesconto`. `EMP/clientes/_components/recebimentos-do-cliente.tsx` passa `soInteira`. Baixa com
  desconto ou encargos abre com o valor travado e a frase que o painel já tem. O outro `RecebimentoView`, o de
  `emporio-caixa.ts`, não muda.
- **C37 (5.33) lançamentos do subcentro.** Campo aditivo `description` em `lancamentosDoCentroAction`
  (`src/lib/actions/emporio-centros-de-custo.ts`). `EMP/centros-de-custo/_components/lancamentos-do-centro.tsx`
  mostra a descrição digitada no título e a categoria na linha pequena.
- **C39 (5.46) retrato do fechamento.** Campo aditivo `frozen` em `resultadoPorLojaAction`
  (`src/lib/actions/emporio-resultado.ts`). `EMP/_components/estatisticas-resultado.tsx` mostra o aviso que
  `EMP/_components/resultado-fechado-aviso.tsx` já tem, também para quem alcança só parte das lojas.
- **C43 (5.49) unidade nos parados.** Campo aditivo `base_unit` em `src/lib/actions/emporio-estoque-resultado.ts`.
  `EMP/_components/tabela-de-parados.tsx` e `src/components/emporio/impresso/relatorio-estatisticas-a4.tsx` mostram o
  número com o sufixo da unidade. A planilha não muda.
- **C44 documentação.** Decisão Q667.

### 5.5 Dinheiro: telas

- **C21 (5.76) Pagas com período.** `EMP/financeiro/pagar/page.tsx`. A leitura das contas sem vencimento passa a valer
  também na aba Pagas, com o aviso: `1 conta sem vencimento ficou fora do "A vencer" deste período.` (plural: `N
  contas sem vencimento ficaram fora do "A vencer" deste período.`). Na aba Contas o texto fica como é.
- **C22 (5.57) data do recebimento.** `EMP/_components/receber-cartao-form.tsx`: o campo ganha `max` igual a hoje.
- **C23 (5.56) conta arquivada na forma.** `EMP/configuracoes/_components/forma-pagamento-form.tsx`. A conta
  arquivada ligada à forma aparece no seletor como "NOME (arquivada)", como já acontece com a maquininha.
- **C24 (5.56) linha da taxa.** Mesmo arquivo. A recusa da tela diz a parcela: "Em 3x, a taxa vai de 0% a 100%." e
  "Em 3x, a taxa fixa não pode ser negativa." Vale a primeira linha errada, de cima para baixo.
- **C25 (5.52) Voltar ao Caixa.** `EMP/_components/extrato-da-url.tsx`: o link leva `loja`, `de` e `ate`.
- **C26 (5.52) falha ao carregar contas.** Decisão Q666. `EMP/_components/receber-fiado-form.tsx` e
  `EMP/_components/receber-titulos-form.tsx`: "Não foi possível carregar as contas. Feche este painel e abra de novo."
- **C27 (5.52) empresa sem conta ativa.** `receber-fiado-form.tsx`, linha extra de transferência: "Esta empresa não
  tem conta bancária ativa.", na linha e na recusa da tela.
- **C28 (5.63) abas do A receber.** Decisão Q663. `EMP/financeiro/receber/page.tsx`.
- **C30 (5.38) destinos do transferir.** `EMP/caixa/page.tsx`. Com empresa escolhida, a lista "Para" mostra só as
  contas dela e as sem empresa. O filtro vale só para essa lista: o depósito de cheque usa a mesma leitura e não
  muda. A nota da tela perde a frase "Só a lista de destinos do formulário de transferir mostra todas as contas." e
  passa a citar os destinos entre o que a empresa recorta.
- **C31 (5.37) CPF do emitente.** Decisão Q664. `EMP/_components/cheque-campos.tsx` e
  `EMP/_components/venda-campos-pagamento.tsx`. Ao sair do campo com texto que `documentoDoEmitente` recusa, aparece
  embaixo dele a frase que o servidor já usa: "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para o
  emitente do cheque." Some ao digitar.
- **C33 (5.34) aviso de saldo negativo.** `EMP/_components/estornar-baixa-form.tsx`. Mudar o motivo ou a data apaga o
  aviso, e o botão volta a "Estornar".
- **C34 (5.33) pesquisa da árvore.** `EMP/centros-de-custo/_components/arvore.tsx` e `EMP/centros-de-custo/page.tsx`.
  As duas chaves do `sessionStorage` levam o id do usuário, e a gravação fica dentro de `try`.
- **C35 (5.33) aviso de troca de grupo.** `arvore.tsx`: Desfazer e Refazer apagam o aviso.
- **C36 (5.33) ordem depois de salvar.** `arvore.tsx`: a lista mantém a ordem nova até os dados chegarem, sem voltar à
  antiga por um instante. Salvar, Desfazer, Refazer e a reordenação ficam travados nessa espera.
- **C40 (5.45) Fechamentos.** `EMP/financeiro/fechamentos/page.tsx` e os dois painéis de
  `EMP/financeiro/fechamentos/_components/`. A coluna "Resultado" aparece no celular (a tabela já rola de lado). As
  pendências saem no singular ou no plural certo: "1 movimento sem conciliar" e "N movimentos sem conciliar", e o
  mesmo para cheque, parcela de cartão, despesa sem subcentro, despesa fixa não paga, item com custo estimado e perda
  sem custo.

### 5.6 Teste

- **C08 (5.33) `test:m121`.** `scripts/m121-emporio-conferir-cartao.test.ts`, seção 3. A parcela passa a ser datada
  no maior entre "hoje menos 3 dias" e o dia 1 do mês corrente. Do dia 4 em diante nada muda. A seção 6 não muda.

## 6. O que sai da onda (Q668)

- **"40 sc" em vez de "40 sacas" (5.66).** A abreviação é decisão escrita em `EMP/_components/formato.ts` e vale em
  cerca de 25 arquivos. Vira pergunta ao usuário, com as outras decisões.
- **Reenvio com aceite recusado de novo (5.64).** Com o aceite, o servidor não devolve mais a mesma recusa. O item é
  apagado.
- **Balcão, "recusa genérica" (5.17).** Já resolvido: a frase cita produto e apresentação. O trecho é apagado.
- **Falha ao listar as formas de pagamento (5.56).** A leitura só recusa por permissão, e nesse caso a seção já não é
  desenhada. Vai para [limites-aceitos.md](../../agents/limites-aceitos.md).
- **Recusa de empresas diferentes no campo "Para" (5.33).** O erro é do par origem e destino, a `m161` exige o campo
  de propósito, e com o C30 o caso deixa de acontecer com empresa escolhida. Vai para os limites aceitos.
- **`field` `id` no desfazer a antecipação (5.45).** A mensagem sai num aviso, não num campo. Vai para os limites
  aceitos.
- **Formato de data repetido no romaneio (5.22).** Arrumação interna: onda 2.

## 7. Como se prova

- Cada conserto tem uma conferência que o vê falhar sem ele. Efeito de action: na suíte que já cobre a action.
  Efeito de tela: no roteiro de navegador que já abre a tela. Conferência nova nasce provada nos dois sentidos.
- Suítes que ganham conferência: `m289` (C01), `m238` (C05), `m91` (C19), `m274` (C20), `m203` (C29), `m137` (C38),
  `m101` (C41), `m188` (C42), `m142` (C32), `m138` (C37), `m179` (C39), `m189` (C43), `m121` (C08).
- Roteiros que ganham conferência: `emporio-notas-digitada` (C03), `emporio-desconto-pin` (C02), `emporio-notas-b1`
  (C04), `emporio-notas-lote` (C06, C07), `emporio-produto-por-loja` (C09, C10, C11, C45),
  `emporio-orcamento` (C12, C13, C15), `emporio-clientes` e `emporio-fornecedor-ficha` (C14, C16), `emporio-romaneio`
  (C17, C18), `emporio-a-pagar-cartoes` (C21), `emporio-recebido-com-taxa` (C22), `emporio-formas-de-pagamento` (C23,
  C24), `emporio-ajustes-financeiro` (C25), `emporio-contas-por-loja` (C26, C27), `emporio-abas-pagas` (C28),
  `emporio-tesouraria` (C30), `emporio-cheques` (C31), `emporio-estorno` (C32, C33), `emporio-centros-de-custo` (C34
  a C37), `emporio-fechamento` (C39, C40), `emporio-equilibrio-estoque` (C42, C43), `emporio-pagar-gerencia` (C20).
- Fecho: `tsc`, `lint`, `npm run check`, a suíte inteira, o juiz sobre o range e os 106 roteiros. As figuras do Manual
  que mostram as abas do A receber são refeitas, uma por vez.
- Olho humano que fica: celular de verdade e tema escuro.

## 8. Ordem e publicação

- Primeiro o produto e as suítes, em tarefas de arquivos disjuntos. Depois os roteiros. No fim, as figuras, a
  documentação da API, a baixa na lista de dívidas e o handoff.
- Sem migração. Merge e push na `main` pedem a autorização do usuário, na conversa.
- Ao publicar, os itens fechados saem de `dividas.md`, e os três da seção 6 que são limite aceito vão para
  `limites-aceitos.md`.
