# Limites aceitos do Tibé

Separado de [dividas.md](dividas.md) em 30/12/2026. Aqui fica o que foi cortado
de escopo ou aceito por decisão (do usuário, da spec ou do juiz que aprovou).
Nada daqui é trabalho pendente: o registro existe para uma sessão futura não
"consertar" o que é decisão.

**Como usar:** antes de tratar um comportamento como defeito, procure aqui.
Para reabrir um item, a decisão precisa mudar, e isso é conversa com o usuário.
Item reaberto volta para o `dividas.md` com o mesmo número.

Os títulos e os números são os das entradas de origem no `dividas.md`. Limite
registrado sem decisão explícita não veio para cá: continua lá, como dívida.

---

## 2. Escopo desenhado e adiado

### 2.15 a 2.27: o que o Meu Empório deixou de fora de propósito

| # | o que falta | decisão | o que custaria |
|---|---|---|---|
| 2.15 | estoque da fazenda e do Empório se cruzarem (milho da fazenda vendido na loja, sal da loja no gado), e compra e venda do Empório como Negociação | Q2, Q42 | transferência entre `Property` e `Establishment` levando custo, sem mexer no resultado do rebanho |
| 2.16 | Empório pelo WhatsApp | Q10 | estudo próprio de quais intenções entram; as actions já nascem prontas para o agente |
| 2.17 | Base Rural: sinônimos e nomes regionais editáveis ("saco" e "saca") | Q11 | tabela de sinônimos mantida pela Plataforma |
| 2.19 | contas bancárias no Financeiro da fazenda | Q47 | `FinancialPayment` apontando para a conta, nas telas e no WhatsApp |
| 2.20 | cadastro público e cobrança da conta só de Empório | Q7, Q16 | opção "sou comerciante" no cadastro, plano e preço no Asaas |
| 2.22 | o agente do WhatsApp enxerga o produto criado no Empório ao procurar produto da fazenda ("usei ração para cachorro") | Q51, F1 | a Q51 só esconde nas telas da fazenda; resolver junto do agente do Empório (2.16) |
| 2.23 | custo extra na produção da loja (mão de obra, embalagem) somado ao custo do produto feito aqui | Q78, F2b | mexe no "Vendeu, Pagou" e na margem (F3, F4); hoje o custo é só a soma dos componentes |
| 2.24 | crédito na loja na devolução (o cliente sai com saldo para gastar depois) | Q86, F3a | precisa de um saldo do cliente, que não existe; hoje a devolução sai em dinheiro, abate do fiado ou vira troca |
| 2.25 | a **taxa por número de parcelas saiu em 09/11/2026** (entrega 1 das taxas de cartão: faixa de parcelas por linha, bandeira e adquirente). A antecipação do recebível saiu em 09/11/2026. Fica de fora o cheque no recebimento de fiado | Q89, Q91, F3b, Q252 | o cheque do recebimento sem venda por trás |
| 2.26 | "Vendeu, Pagou" informado (valor digitado na venda) e despesa fixa semanal e anual. O terceiro item (conta do Empório paga pelo Financeiro sem sair da gaveta ou da conta) **fechado em 07/11/2026** (entrega 1 do financeiro do Empório): o Tibé recusa a conta do Empório com `ENTRY_DO_EMPORIO` | Q97, Q100, F4a | campo opcional no balcão por regra informada; periodicidade no modelo |
| 2.27 | **não vai existir: decisão Q222 de 07/11/2026, o Empório tem financeiro próprio.** O Financeiro do Tibé é só da fazenda e o `area` das rotas é aceito e ignorado | Q106, F4b, Q222 | nada: o filtro "Fazenda / Empório / Tudo" foi retirado |
| 2.48 | rateio por faturamento em loja nova: sem mês anterior fechado o faturamento é zero e a loja recebe zero até o mês seguinte (com aviso na despesa) | entrega 4 do financeiro, Q236, Q240 | base alternativa para o primeiro mês (partes iguais, ou o mês corrente parcial). **Limite aceito pelo usuário em 31/12/2026:** loja nova é rara, o aviso já aparece na despesa e o mês seguinte se acerta |
| 2.52 | `FixedExpenseSplit` com `value` 0 nos modelos automáticos: fica por ser inócuo e por servir à limpeza da demonstração; `fixaVisivelParaEscrita` pode ler o split velho de loja arquivada para decidir quem edita | entrega 4 do financeiro, Q240, revisão da task 3 | parar de gravar o split no automático e ajustar a limpeza da demonstração e `fixaVisivelParaEscrita` |
| 2.77 | PIX com QR na venda (frente E do plano do GestãoClick): ficou fora do ciclo de 17/11/2026 | Q341 | gerar a cobrança PIX com QR no balcão e baixar sozinho quando o banco confirmar; depende de integração com o banco da loja |

## 5. Higiene menor

- **A numeração de suíte descolou da de módulo** por volta do `m25` e não tem
  volta (renumerar colide). Já está documentado no `CLAUDE.md` e o
  `npm run check` reprova suíte órfã, então é convivência, não dívida.

### 5.20 Empório, clientes e fornecedores (Frente 1, Q191 a Q198): o que ficou para depois

- A migração não tem `lock_timeout` nos `LOCK TABLE`: aplicar em horário de
  pouco uso (já é a regra da janela do deploy, Q198).

### 5.22 Empório, pedido para entrega e romaneio (Frente 3, Q205 a Q213): o que ficou para depois

- A venda da troca nasce como retirada (Q211): quem atende na loja precisa marcá-la
  para entrega depois, em "Mudar".

### 5.70 Empório, máquinas usadas etapa 1 (Q527 a Q538): o que ficou para depois

- **Compra paga no próprio lançamento não se cancela: RESOLVIDA** (Q554 a Q562, 23/12). Ficou só a compra antiga sem
  saída de caixa registrada (Q561): continua recusada, com `PURCHASE_PAYMENT_UNTRACKED`.

### 5.80 Empório, segmento do produto (Q632 a Q637): o que ficou para depois

- **A API devolve `stock_value` ao Gestor também para lojas que não são dele** (`stock/consolidated`), porque quantidade e
  custo médio dessas lojas ele já lê (Q128). A tela e a folha somam só as dele.
- **Por decisão, não por falta:** máquina usada fica fora do segmento (D3), e produto em dois segmentos entra no total de
  cada um, então somar as folhas passa do estoque real.

### 5.78 Empório, ajustes de 29/12, plano 2 (Administrativo, Q624 a Q631): o que ficou para depois

- **Vende e recebe no caixa que outra pessoa abriu**, como o Vendedor, sem ver saldo. Travar pararia a loja de um caixa só.

### 5.77 Empório, ajustes de 29/12, plano 1 (Q615 a Q623): o que ficou para depois

- **Repetir o envio da troca não avisa a falta na gaveta:** com a mesma `operation_key`, `trocarAction` devolve
  `cash_shortfall` nulo, como a spec pede. Quem perdeu a primeira resposta por queda de rede não vê o aviso.

### 5.69 Empório, vários XMLs de uma vez em Notas recebidas (Q508 a Q510, 16/12): o que ficou para depois

- **Lote longo:** com a fila, 100 arquivos levam de 20 a 30 minutos com o
  painel aberto (as tentativas barradas também contam, mas a janela fixa não
  renova). Se pesar, a fila no servidor em segundo plano (descartada na Q510).

### 5.66 Empório, bipar a nota e o Manual das notas (Onda B3 de 15/12): o que ficou para depois

- **Existência dentro da conta:** quem recebe compra descobre, pelo bipar, se
  uma chave é de nota pendente, descartada, só de despesa ou de outra loja
  (chamadas C1 a C4, aprovadas). Nada de valor, item ou fornecedor vaza.
- **Decisão do usuário em 31/12/2026, a unidade fica abreviada:** a tela e as figuras dizem "40 sc" (sufixo do kit), não "40 sacas".
  A abreviação é decisão escrita em `src/app/(dashboard)/emporio/_components/formato.ts` e vale em
  cerca de 25 arquivos (Q668).

### 5.65 Empório, lançar a nota recebida (Onda B2 de 14/12, Q501): o que ficou para depois

- **Data padrão da compra:** a nota começa com a data de emissão (spec e
  plano); o juiz sugeriu a de hoje. Fica como está até a Agromax pedir.

### 5.61 Empório, notas recebidas pelo XML (Onda B1 de 14/12): o que ficou para depois

- **Segurança, aceito por decisão:** a cadeia não confere keyUsage, pathLen
  nem revogação (CRL); a tela avisa que o cancelamento não é conferido. A raiz
  da ICP-Brasil não tem a validade conferida (âncora de confiança). A
  validade usa `dhEmi` (data do emitente), como a spec §6.4 pede.

### 5.59 Empório, ajustes do financeiro: o juiz final da frente

- despesas fixas antigas, sem destinatário, seguem gerando contas "Sem destinatário" todo mês (Q454), e a lista não sinaliza o modelo sem ele;
- Q479 seguida ao pé da letra: numa forma que aceita as parcelas originais, a edição em 1x passa (a pessoa vê "Venda original: crédito em Nx."); a mensagem cita só o primeiro parcelado da original;

### 5.76 Empório, ajustes de 28/12, Entrega A (Q592 a Q614): o que ficou para depois

- **O Fiscal lê "Fiado em aberto" em Vendas** (total da lista e "O cliente ainda deve" na ficha). A Q614 libera
  Vendas e a Q613 fecha o fiado. Decisão do usuário em 31/12/2026: fica como está, quem abre Vendas vê os dois valores.

### 5.58 Empório, ajustes do financeiro Onda 6: o que ficou para depois

- **Escolhas confirmadas pelo usuário em 31/12/2026:**
  - sai do Caixa o aviso "As taxas de cartão agora ficam em Configurações" (as taxas viraram formas na Onda 5a);
  - o rótulo "Gavetas (N aguardando)" avisa o Financeiro, que abre em Contas;
  - a marca 3 da figura `caixa-gaveta` diz "As abas do Caixa. Cada pessoa vê as abas do seu papel, e quem trabalha na loja abre em Gavetas.", e não lista as cinco (a persona vê três).

### 5.57 Empório, ajustes do financeiro Onda 5b: o que ficou para depois

- **Escolhas confirmadas pelo usuário em 31/12/2026:**
  - parcela aberta, para o "Recebido com taxa", é a não conferida e não antecipada, tenha caído ou não (a caixa do "Antecipar" continua só com parcela futura);
  - a taxa vazia é recusada pela tela: a pessoa digita 0 de propósito;
  - a corrida perdida responde "Esta venda não tem parcela de cartão a receber."; o conflito esgotado com a venda ainda aberta responde "Outra pessoa mexeu nesta venda ao mesmo tempo. Recarregue e tente de novo.", no rodapé.

### 5.56 Empório, ajustes do financeiro Onda 5a: o que ficou para depois

- **Falha ao listar as formas de pagamento vira "Nenhuma forma"** (Q668, 2026-12-30): a leitura só recusa
  por permissão, e nesse caso a seção já não é desenhada.
- **Escolhas confirmadas pelo usuário em 31/12/2026:**
  - a forma ligada sempre tem maquininha (a do nome, criada ou reativada);
  - o "Outro" grava como crédito por dentro;
  - o caminho antigo do cartão por API continua aceito;
  - o grupo da conversão com conta de outra empresa, ou crédito sem 1x, nasce desligado;
  - arquivar a maquininha recusa enquanto uma forma ligada a usa (também pelo PATCH);
  - editar uma forma arquivada recusa.

### 5.55 Empório, ajustes do financeiro Onda 4: o que ficou para depois

- **Escolhas confirmadas pelo usuário em 31/12/2026:** a conta bancária arquivada depois da
  sangria ainda recebe a confirmação (o dinheiro já foi depositado nela); a
  transferência entre gavetas não tem estorno ("transfira de volta"); quem
  passa o dinheiro não precisa enxergar a loja de destino; a entrada no banco
  aparece no extrato com a origem "Sangria".

### 5.54 Empório, ajustes do financeiro Onda 3: o que ficou para depois

- **Do juiz:** a recusa "Este mês da despesa fixa já tem outra conta." (C169)
  não foi feita, por decisão: `FixedExpenseOccurrence` é única por modelo,
  loja e mês, e o "Recalcular este mês" pula a arquivada. A `m203` prova isso
  (seção 4b, reprova sem a checagem). Se o Recalcular um dia passar a
  substituir a arquivada, a recusa volta a ser necessária.
- **Escolhas confirmadas pelo usuário em 31/12/2026:** "Saldo hoje" só aparece no extrato
  quando o período chega até hoje (em período passado, só "Com agendados");
  a visão Arquivadas esconde o filtro de período.

### 5.53 Empório, ajustes do financeiro Onda 2: o que ficou para depois

- **Escolhas confirmadas pelo usuário em 31/12/2026:** a tarifa
  bancária da transferência leva o banco da conta de origem como destinatário
  ("Banco" se vazio); conta do Vendeu, Pagou não troca de destinatário; o
  "Total pago no filtro" soma o encontro de contas e mostra a parte dele entre
  parênteses (o cartão "Pago" segue sem o encontro). O selo "Encontro de
  contas nº" da linha repete o que a coluna "Saiu de" já dizia: dá para tirar
  o selo.

### 5.52 Empório, ajustes do financeiro Onda 1: o que ficou para depois

- **Fora da onda, de propósito:** o recebimento em lote não tem "Transferência
  ou depósito"; o filtro de empresa não vale em Despesas fixas nem em Vendeu,
  Pagou.

### 5.45 Empório, Documento Mestre entrega 6a (fechamento financeiro): o que ficou para depois

- **O desfazer antecipação recusa no `field` `id`** (Q668, 2026-12-30): a mensagem sai num aviso, não num
  campo.

### 5.42 Empório, Documento Mestre entrega 4c-1b (A receber por título e importação de centros): o que ficou para depois

- A vista por título do A receber não tem Prever, Cancelar conta nem receber
  com vários meios: ficam na vista por cliente (`?modo=cliente`), e a tela
  avisa.

### 5.39 Empório, Documento Mestre entrega 4b (fluxo por dia e recorrentes): o que ficou para depois

- Safra no fluxo fica para a Entrega 7 (precisa da configuração de safra).

### 5.38 Empório, Documento Mestre entrega 4a (tesouraria): o que ficou para depois

- "PDF" do extrato é imprimir em PDF pelo navegador (C31); arquivo gerado
  no servidor não existe.
- Comprovante da transferência é só texto (C36): o Tibé não guarda arquivo.
- Tarifa precisa de loja (o lançamento direto exige): com várias lojas na
  empresa da conta, a tela pede a loja (R2).

### 5.37 Empório, Documento Mestre entrega 3 (cheques): o que ficou para depois

- Foto do cheque (A12) fica de fora: o Tibé não guarda arquivo.
- Repasse a fornecedor só com uma despesa por pagamento (R3); lote com
  cheque recusa `CHECK_SINGLE_ENTRY`. Rateio de cheque entre despesas não
  existe.

### 5.36 Empório, Documento Mestre fatia 2b-2 (conta a receber manual, lançamento direto, previsão): o que ficou para depois

- "Documentos" é só o número (C21): anexo de arquivo não existe.
- O Financeiro não lança direto pela gaveta (regra de sempre: o dinheiro da
  gaveta é da loja); só pela conta bancária.

### 5.33 Empório, Documento Mestre entrega 1 (empresa e centros de custo, Q398 a Q411): o que ficou para depois

- **`EMPRESAS_DIFERENTES` sai no campo `to` mesmo quando o problema é a conta de origem** (Q668,
  2026-12-30): o erro é do par origem e destino, a `m161` exige o campo de propósito, e com empresa
  escolhida a lista "Para" já não mostra conta de outra empresa.

### 5.28 Empório, paginação das listas e curva ABC (Q366, Q367): o que ficou para depois

- **Lucro da curva diferente do Resultado** é decisão do usuário (venda menos
  custo), não defeito; a tela e o manual dizem isso.
- **API:** quem chama as listas sem `page` nem `limit` recebe 20 linhas (antes,
  até 200); o `meta.total` diz quantos há. Fica assim (D7 da 5.31).

### 5.25 Empório, balcão rápido (frente D, Q357 a Q361): o que ficou para depois

- **A corrida de dois cadastros** fica só na `m123` (não cabe em roteiro).

### 5.30 Empório, data da baixa (Q370 a Q373)

- A lista de pagamentos das Despesas ficou sem a marca de agendado (D5). O
  resto da entrada foi fechado em 20/11/2026 pela 5.31.

### 5.11 Pelo `execute-action`, negócio com dois itens vira duas conversas

Achado na validação viva da E5 (08/10, 01h55 UTC, telefone do `npm run wa`,
que não está no canário). "comprei uns bezerro e umas novilha do Ze Teste por
50 mil" chegou do classificador do n8n como DUAS chamadas de
`registrar_negocio_gado`, um item cada, sem quantidade: o produtor leu "Quantos
animais?" duas vezes, e a resposta seguinte ("13 a 24 meses") foi classificada
como `registrar_movimentacao_rebanho`, longe do negócio. Não gravou nada (a
conversa terminou em "não"), mas a correção da 5.0b só vale quando os itens
chegam juntos, o que a rota de turno faz.

Não é do Tibé: o classificador do n8n está congelado por decisão do usuário, e
a Fase 7 troca o `execute-action` pela rota de turno. Custo de fechar aqui:
nenhum, se a Fase 7 fechar; senão, ensinar o nó do n8n a mandar os itens numa
chamada só. Ainda falta ver a 5.0b ao vivo pela rota de turno: a cópia
`--homologacao` está desligada no n8n (404), e ligá-la, ou pôr o telefone de
teste no canário, é escrita no n8n de produção.

**Limite aceito pelo usuário em 31/12/2026:** não tratar. O classificador do n8n segue congelado, e o caso
se resolve na origem se a rota de turno substituir o `execute-action`.

### 5.0d A lista de quem grava sem confirmar precisa de catraca

`INTENCOES_QUE_GRAVAM_SEM_CONFIRMAR` (`whatsapp-handlers/shared.ts`) hoje tem
uma intenção só, e duas pontas distantes dependem dela: o handler do estoque e
a porta de mensagem ambígua do turno. A lista é lida pelas duas, então editar
uma ponta mostra a outra; **mas nada obriga quem escrever um handler NOVO que
grave sem confirmar a se declarar nela**, e esse esquecimento reabre o caminho
de gravação indevida que a Fase 4 fechou.

Fechado em 2026-09-16 pela catraca da seção 1c de `scripts/m68-agente-turno.test.ts`,
no mesmo molde da seção 8 de `m67`: toda intenção de escrita ou está na lista,
ou o arquivo do handler dela contém `"confirmacao"`. Fica aqui o registro do
porquê, que a suíte não tem como contar.
