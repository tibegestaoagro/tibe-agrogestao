# Empório, Compras: a nota impressa na tela Compras, e quatro dívidas junto (Q653 a Q660)

Desenho curto, escrito em 30/12/2026. Nasce do pedido da cliente de 30/12 (áudios e prints na pasta de ajustes do dia,
fora do git) e fecha itens das dívidas 5.75, 5.76, 5.77, 5.80 e 5.81.

## 1. O problema

A cliente abriu **Compras > Nova compra** para lançar uma nota que só existe no papel e não achou chave de acesso,
natureza da operação, CFOP nem NCM. Ela pediu que a entrada manual fosse "o espelho da nota bipada" e que o painel
simples mudasse de nome.

Quase tudo o que ela pediu já existe, em outro lugar: **Compras > Notas recebidas > Lançar nota impressa**. Esse painel
pede a chave (e tira dela o número, a série, a UF e o CNPJ de quem emitiu), a empresa que recebeu, o fornecedor, a data
de emissão, a natureza da operação, os itens com CFOP, frete, desconto, outras despesas, o total para conferir, as
parcelas e o transporte. A nota entra como pendente e passa pelo Lançar, como a nota do XML.

O que falta de verdade:

1. **O caminho.** Na tela Compras só existem "Bipar nota" e "Nova compra". Quem tem a nota na mão vai no botão que vê.
2. **O nome.** "Nova compra" não diz que ali não entra nota fiscal.
3. **O NCM.** O painel da nota impressa não tem o campo. O servidor já aceita (`ncm` no item, 8 números) e a tela da
   nota já mostra "NCM ... · CFOP ...".

## 2. O que se quer, e o que não

- **Objetivo:** quem tem a nota fiscal na mão acha "Lançar nota impressa" na tela Compras, digita CFOP e NCM por item,
  e não confunde mais esse caminho com a compra simples.
- **Junto, por decisão do usuário:** quatro dívidas pequenas, da mesma área ou de tela, listadas na seção 5.
- **Não é objetivo:** pôr campo fiscal na compra simples; mudar banco, rota ou action da nota e da compra; mudar quem
  pode lançar nota (segue a permissão `notas`); trocar o nome do grupo "Dinheiro" do menu (pedido da reunião de 29/12,
  outro desenho); refazer todas as figuras do Manual.
- **Seria um fracasso:** existirem dois jeitos de digitar a mesma nota; um roteiro ou o Manual continuar citando "Nova
  compra"; o Gestor imprimir conta de loja que não é dele; o selo cinza mudar de tamanho e desalinhar tabela.

## 3. Caminhos considerados

1. **Levar o painel da nota impressa para a tela Compras e renomear a compra simples (escolhido).** Um painel só, o
   mesmo de Notas recebidas, com a mesma rota. Sem banco. A nota digitada continua com a conferência de chave repetida,
   o destino fiscal e as parcelas da duplicata.
2. **Pôr chave, CFOP e NCM dentro do painel "Nova compra".** Seria o pedido ao pé da letra, mas cria uma segunda
   entrada da mesma nota: a compra nasceria sem nota recebida, sem a recusa de chave repetida e sem o destino por item.
   Quando o XML da mesma nota chegasse, a compra dobraria.
3. **Esconder a compra simples de quem lança nota.** Tira a confusão, mas a compra sem nota fiscal existe (o usuário
   confirmou o nome "Compra sem nota"), e essa pessoa ficaria sem como lançá-la.

## 4. Decisões da nota impressa

- **Q653, o nome.** "Nova compra" vira **"Compra sem nota"**: o botão da tela Compras, o título do painel e o atalho do
  Início. Escolha do usuário em 30/12; a cliente sugeriu "lançamento avulso", que se confunde com a conta avulsa do A
  pagar. O endereço do atalho (`/emporio/compras?nova=1`), a rota, a action e a chave `lancar_compra` não mudam de nome.
- **Q654, o painel diz para que serve.** A descrição do painel "Compra sem nota" passa a ser: "Para a compra que não
  tem nota fiscal. A mercadoria entra no estoque quando a compra é recebida." Logo abaixo, uma linha de apoio, que é a
  contenção para a pessoa não repetir o engano:
  - para quem tem a permissão `notas`: "Tem a nota fiscal? Feche este painel e use Bipar nota ou Lançar nota impressa:
    a nota entra com a chave, o CFOP e o NCM.";
  - para quem não tem: "Tem a nota fiscal? Feche este painel e use Bipar nota. Se a nota ainda não chegou ao Tibé, peça
    ao escritório para lançá-la."
- **Q655, o botão em Compras.** A tela Compras ganha **"Lançar nota impressa"** para quem tem a permissão `notas`, com
  o mesmo painel de Notas recebidas (`NotaDigitadaForm`), a mesma rota e o mesmo destino depois de guardar: a página da
  nota. Ordem dos botões: Notas recebidas, Bipar nota, Lançar nota impressa, Compra sem nota. O botão novo tem o mesmo
  tamanho e o mesmo contorno do "Bipar nota". "Compra sem nota" continua sendo o botão cheio: o peso dos botões não
  muda nesta entrega (decisão de quem desenhou; o nome e a linha de apoio já desfazem a confusão). Em Notas recebidas
  nada muda.
- **Q656, o NCM.** Cada item do painel da nota impressa ganha o campo **"NCM"**, ao lado do CFOP. É opcional, tem 8
  números e aceita os pontos como vêm impressos (o servidor já tira ponto e espaço). Preenchido com outra quantidade
  de números, a tela recusa antes de enviar, no quadro Itens: "Item N: o NCM tem 8 números." Vazio, o item segue sem
  NCM. É opcional por decisão de quem desenhou: o servidor já o aceita assim, nenhuma regra do Empório lê o NCM (ele só
  aparece na tela da nota) e nota antiga ou rasurada não pode travar a entrada.

O que a cliente pediu e já existe, sem mudança: chave de acesso, número e série (tirados da chave, no quadro "O que a
chave diz"), fornecedor, natureza da operação e CFOP por item.

## 5. Decisões das dívidas

- **Q657, o Gestor imprime o A pagar (5.76).** A folha `contas-a-pagar` passa a abrir para quem abre a tela A pagar
  (a mesma regra de `/emporio/financeiro/pagar`). Na prática entra só o Gestor da loja: Dono, Gerente geral,
  Financeiro, Fiscal e Administrativo já abriam. As contas são as das lojas dele, pelo mesmo filtro da tela
  (`filtroDeContasAPagar`); nenhuma leitura nova. Sem loja escolhida, quem não alcança todas as lojas lê no cabeçalho
  da folha "Todas as minhas lojas", e não "Todas as lojas". As outras folhas (A receber e relatórios) não mudam. A
  regra de quem abre cada folha vira função pura, provada papel por papel.
- **Q658, quatro consertos de tela.**
  - **Compra sem produto (5.77).** Na recusa do campo `items`, o foco vai para o botão Produto do primeiro item sem
    produto. Se todos têm produto, o foco fica no quadro Itens, como hoje. A mensagem continua embaixo do quadro.
  - **PIN do gestor (5.77).** Se a leitura dos gestores falha, o painel mostra "Não foi possível ler os gestores desta
    loja." com o botão "Tentar de novo", que lê outra vez sem fechar o painel. O campo deixa de dizer "Carregando..." e
    o botão de autorizar fica parado até a lista chegar. Mesmo tratamento da passagem entre gavetas, mais o botão,
    porque este painel abre no meio de uma venda.
  - **Boleto acima do teto (5.75).** `pagarBoletoAction` responde "O valor pago é maior que o sistema aceita." A frase
    já existe duas linhas abaixo e hoje é inalcançável: a conferência anterior engole o caso. Zero, negativo e valor
    que não é número continuam com "Informe o valor pago, maior que zero."
  - **Frase de corte da folha (5.81).** A folha do A pagar passa a dizer o limite e a unidade que valeram, como a
    tela: "Atenção: a lista foi cortada no limite de 200 linhas e pode haver mais, então o total não é o devido. Filtre
    por loja ou por subcentro para ver o resto." No teto da leitura, a unidade é contas. Hoje ela cita a quantidade de
    contas impressas.
- **Q659, o Manual em dia (5.76).** O Manual descreve o menu como ele é (`MENU_DO_EMPORIO`): o grupo Estoque tem
  Produtos, Estoque e Transferências; o grupo Compras tem Compras, Notas recebidas e Fornecedores; Gestão de Máquinas
  vem logo depois de Compras. A tarefa da compra manda clicar em "Compra sem nota" e avisa de quem tem a nota fiscal.
  A tarefa da nota impressa diz que o botão está em Compras e em Notas recebidas, e cita o NCM. As três figuras da
  tela Compras (`compra-nova`, `compra-receber`, `compra-bipar`) são refeitas, uma por vez.
- **Q660, o selo cinza com contorno (5.80).** No primitivo `Badge`, as variantes `gray` e `default` têm o fundo da
  página e somem fora de cartão. As duas ganham um contorno de 1 px para dentro, na cor `borda-forte`, que não muda o
  tamanho do selo. O contorno avulso da página Segmentos sai. Vale no Tibé inteiro: o `gray` está escrito direto em
  62 lugares de 48 arquivos, fora os que chegam por mapa de situação (como "Cancelada" em Compras). Nenhum token
  muda, então o gate de contraste não muda. O contorno é enfeite de borda, e não precisa de 3:1: o texto do selo já é
  legível. Se nas fotos ele gritar ou sumir, a alavanca é o tom (`borda` ou `borda-forte`), nunca a espessura.

## 6. O que fica para quem constrói

- Como a página Compras lê as empresas com CNPJ que o painel da nota impressa pede (a página de Notas recebidas já lê).
- A disposição do NCM na grade do item, no computador e em 390 px.
- O nome e o lugar da função que decide quem abre cada folha.
- Como a folha carrega o limite e a unidade do corte.
- Os roteiros que clicam em "Nova compra" (13 arquivos em `scripts/navegador/`, o `manual-emporio.py` entre eles)
  passam a clicar em "Compra sem nota". `npm run textos-defasados` lista o que sobrar.

## 7. Como se prova

- **Suíte nova** (próximo número livre), escrita deste desenho: a função de acesso da folha, papel por papel; o boleto
  acima do teto e o boleto zero, cada um com a sua frase; a nota digitada com NCM guardando o NCM no item, e com NCM
  de 7 números recusada; os textos fixados aqui, lidos do fonte.
- **Roteiros:** o `emporio-notas-digitada` abre o painel pela tela Compras e digita um NCM; um roteiro com a sessão do
  Gestor imprime o A pagar e não vê conta de outra loja; a leitura dos gestores do PIN é derrubada de propósito; a
  compra sem produto foca o botão certo. Cada trava nova é vista falhar antes de passar.
- **Fotos, olhadas por quem executa:** a tela Compras com os quatro botões (computador e 390 px), o item com NCM, e o
  selo cinza em pelo menos seis telas, dentro e fora do Empório, dentro e fora de cartão.
- **No fim:** `npm run check`, `tsc`, `lint`, a suíte inteira, `npm run textos-defasados` e todos os roteiros
  `emporio-*`, porque o nome novo e o selo tocam muitas telas. Depois, o juiz independente.

## 8. O que continua em dívida

- 5.77: as demais figuras do Manual ainda mostram campos sem busca e os cheques abertos.
- 5.81: paginar o A pagar, tirar o limite de 500 marcadas e pagar centenas de contas de uma vez.
- 5.76: o Fiscal lendo "Fiado em aberto" e os demais itens da lista.
- Da reunião de 29/12: o grupo "Dinheiro" virar "Financeiro".
