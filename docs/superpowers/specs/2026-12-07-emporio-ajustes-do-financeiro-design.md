# Empório: ajustes pedidos pelo financeiro da Agromax (07/12/2026)

Origem: reunião gravada de 07/12/2026. A equipe financeira mostrou o ERP que
usa hoje e as telas do Tibé. A gravação, os quadros e a transcrição ficam fora
do git (o repositório é público): a pasta `docs/financeiro-emporio-07122026/`
está no `.gitignore`.

O estado atual de cada item foi lido no código em 07/12, na branch
`ambiente-e-proximas`. Decisões do usuário: Q447 a Q451. A ordem também foi
decidida: Onda 1 primeiro e depois as ondas seguintes, cada uma com plano,
revisão e aprovação do usuário antes do merge.

## 1. Itens, estado atual e tipo

| # | Pedido | Estado atual | Tipo |
|---|---|---|---|
| A1 | Receber por título: escolher qualquer conta em "Como pagaram" | A tela só oferece Dinheiro e PIX, e a conta só pode ser uma conta PIX da loja (`receber-titulos-form.tsx`). A rota `POST /api/v1/emporio/settlements` já aceita `bank_account_id` | ajuste de tela |
| A2 | Receber por título: cheque | O cheque existe só no "Por cliente" (`receber-fiado-form.tsx`). A tela por título nasceu sem ele (`86d0e0ec`) e virou a padrão. A rota já aceita `check` por linha | ajuste de tela |
| A3 | Pagar contas: data futura | A tela tem `max={hoje}` e `pagarDespesasAction` recusa (422, `paid_at`). O recebimento aceita até +31 dias (`lerDataDaBaixa`) | ajuste |
| A4 | Extrato de uma conta: abrir focado | Abre embaixo, no Caixa, que tem até 10 seções, sem rolar até ele | ajuste de tela |
| A5 | Extrato: nome do fornecedor ou do cliente | `contraparteDoMovimento` já acha o nome, mas só o extrato consolidado o mostra | ajuste |
| A6 | Estorno de liquidação | Existe, no detalhe do lançamento e na ficha do cliente. Falta acesso: em "Pago no período" a conta não é link, e a busca do Manual só lê título e resumo, por isso "estorno" não acha nada | defeito de acesso |
| A7 | Consultar contas pagas e recebidas por fornecedor ou cliente, com valor original e valor pago | "Pago no período" e "Recebido no período" não filtram por fornecedor ou cliente e só mostram o valor pago | novo |
| A8 | A pagar e A receber por empresa | Só por loja. `FiltroDeContasAPagar.lojas` já recorta por empresa, e o `EmpresaFiltro` existe em outras telas | ajuste |
| A9 | Subcentro: o que é | O campo não tem `hint`. A explicação fica na tela de Centros e no Manual | texto |
| B1 | Excluir lançamento errado | Ver Q447 | novo |
| B2 | Baixa com data futura no saldo | Ver Q448 | novo |
| B3 | Formas de pagamento no Vender | Ver Q449 | novo |
| B4 | Sangria e gaveta | Ver Q450 | novo |
| B5 | Telas longas, principalmente o Caixa | O Caixa tem 10 seções | ajuste visual |
| - | Saldo negativo ao pagar | Já pede confirmação (Q402) | nada a fazer |
| - | Lote e transferência entre contas | Existem | nada a fazer |

## 2. Decisões do usuário (07/12/2026)

**Q447 (arquivar).** "Cancelar" vira "Arquivar", só para conta sem
pagamento. A conta arquivada sai da lista, fica numa lista de arquivados e
pode voltar. Conta com pagamento continua exigindo estorno antes. Motivo
obrigatório, como no cancelar de hoje.

**Q448 (agendados).** O saldo de hoje não muda: só conta movimento até hoje,
para bater com o banco. Ao lado aparece o "Saldo com agendados", que soma as
baixas com data futura. A decisão Q375 continua valendo.

**Q449 (formas de pagamento).** Cadastro novo em Configurações: a Agromax cria
formas de pagamento livres, com nome, conta de destino e prazo. O valor cheio
cai na conta, sem taxa: os juros são lançados à parte pela equipe. "Parcelado"
sai do Vender, e as vendas antigas ficam como estão. Já nascem cadastradas:
Cielo, Stone, Mercado Pago e Mercado Livre.
**Q451 (forma por cima da maquininha).** Leitura de produção em 07/12: a
Central do Milho usa a maquininha STONE, com taxas de débito e de crédito à
vista e 17 parcelas a receber. A Da Mata tem taxas de parcelado de até 17,74% e
3 parcelas. Por isso a forma nova não pode desmontar o cartão. Decisão:
- cada forma cadastrada tem nome, conta de destino, prazo e uma taxa opcional
  (padrão zero), e fica por cima da maquininha;
- no Vender, a lista de formas substitui os botões Débito, Crédito e Parcelado;
- por dentro, a venda continua gerando o "A receber do cartão", e assim
  conciliação, saldo agendado e parcelas abertas seguem como estão;
- as taxas que já existem viram formas (ex.: "Stone débito" e "Stone crédito"
  na Central do Milho), sem perder nada;
- o Parcelado vira uma opção da forma, desligada na Da Mata.

**Q450 (gaveta).** Três mudanças:
1. o Financeiro também confirma a sangria, além do gestor da loja;
2. na sangria, a pessoa escolhe o destino: a gerência (como hoje) ou uma
   conta bancária;
3. existe transferência de uma gaveta para outra gaveta, sem passar pela
   gerência.

**Q452 (consulta, formato).** Uma linha por pagamento (ou recebimento), nas
listas "Pago no período" e "Recebido no período", com filtro por quem recebeu
(ou pagou), a coluna "Valor da conta" ao lado do valor pago e o total do
filtro. Cada linha mostra para quem foi pago: o fornecedor ou, na folha, a
pessoa.

**Q453 (ficha do fornecedor).** A ficha do fornecedor ganha a seção "Contas
pagas", no mesmo formato.

**Q454 (destinatário obrigatório).** Toda conta a pagar NOVA diz para quem é:
um fornecedor cadastrado ou "Outros", com o nome (ex.: o funcionário da folha).
A opção "Nenhum" sai. As contas antigas sem destinatário aparecem como "Sem
destinatário" e podem ganhar um depois.

**Q455 (despesa fixa).** A despesa fixa a pagar ganha o "Destinatário", como a
conta avulsa: fornecedor ou Outros. Cada mês gerado leva o destinatário. Isso
pede um campo novo no banco, com ensaio antes e autorização do usuário no
deploy.

**Q456 (agendados, onde).** O "Saldo com agendados" aparece no Caixa, na
tabela de posições, ao lado do saldo de cada conta, e no topo do extrato da
conta. A tesouraria fica como está.

**Q457 (agendados, cartão).** As parcelas do cartão que ainda vão cair na conta
também entram no "Saldo com agendados", além das baixas com data futura.

**Q458 (arquivar, onde).** O "Cancelar" vira "Arquivar" no A pagar e no A
receber, cada um com a sua lista de arquivadas e o "Voltar para a lista".

**Q459 (arquivar, antigas).** A conta cancelada pela tela antes desta mudança
(a que tem o motivo "Cancelada:") vira arquivada e pode voltar. A conta que o
próprio sistema cancelou (venda cancelada, despesa fixa recalculada) não entra
nos arquivados. Leitura de produção em 08/12: há uma só, uma conta avulsa da Da
Mata.

**Q460 (sangria para o banco).** A sangria com destino numa conta bancária sai
da gaveta na hora e fica pendente até o gestor da loja ou o Financeiro
confirmar o valor que caiu na conta. A falta ou a sobra vira diferença de
caixa, como na sangria para a gerência.

**Q461 (gaveta para gaveta, onde).** A transferência vale entre gavetas de
qualquer loja da mesma empresa (o mesmo CNPJ). Entre empresas diferentes, não.

**Q462 (gaveta para gaveta, confirmação).** Grava na hora: sai de uma gaveta e
entra na outra no mesmo instante, sem confirmação de quem recebe. A conferência
acontece na contagem do encerramento.

**Q463 (malote).** O Financeiro confirma a sangria e também o malote do
encerramento do turno.

**Q464 (forma configurável).** A forma de pagamento é configurada em
Configurações. A forma de cartão tem a taxa de cada número de parcelas. O link
de pagamento e outros meios têm a taxa deles. A taxa não vem da tabela de taxas
por bandeira e vigência.

**Q465 (bandeira).** A bandeira sai do Vender.

**Q466 (lojas).** A forma é cadastrada uma vez e marca em quais lojas aparece
(padrão: todas). A conta de destino é uma só por forma.

**Q467 (formas iniciais).** Cielo, Stone, Mercado Pago e Mercado Livre nascem
em toda conta do Empório, desligadas até alguém escolher a conta de destino. As
formas que vêm das taxas de hoje (ex.: "Stone débito" e "Stone crédito") já
nascem ligadas, com a conta da taxa. Onde já existe Stone pelas taxas, a
"Stone" genérica não nasce.

**Q468 (desenho da forma).** Cada forma tem nome, tipo (cartão de débito,
cartão de crédito ou outro, como link de pagamento ou marketplace), conta de
destino, prazo em dias e as lojas. No crédito e no outro, a pessoa liga ou
desliga o parcelado e preenche a taxa de cada número de parcelas (1x, 2x,
3x...). No débito, a taxa é uma só. A taxa vale para as vendas novas, e a venda
antiga guarda a taxa que usou. A tabela de taxas atual para de ser usada nas
vendas novas, e as taxas de hoje viram formas, com as taxas por parcela
copiadas.

**Q469 (taxa da antecipação).** Ao marcar como recebida uma parcela de cartão
(que costuma cair no dia útil seguinte), a pessoa informa a taxa da
antecipação. O valor vira uma despesa paga "Taxa de antecipação" na conta, e a
parcela fica recebida pelo líquido menos essa taxa. No DRE, ela aparece
separada da taxa do cartão.

**Q470 (duas entregas).** A Onda 5 é dividida em duas entregas, cada uma com
plano, juiz e a aprovação do usuário antes do merge:
- 5a: o cadastro das formas, o Vender com a lista de formas e as taxas de hoje
  virando formas;
- 5b: a taxa da antecipação ao marcar o cartão como recebido.

**Q471 (5b, o que se marca).** O "recebido com a taxa da antecipação" vale
para a venda: marca de uma vez todas as parcelas de cartão abertas dela, e a
pessoa informa uma taxa só. Numa venda em 3x antecipada, a maquininha paga as
três parcelas juntas no dia útil seguinte.

**Q472 (5b, por dentro).** Usa a antecipação pontual que já existe: a despesa
paga cai na categoria "Antecipação de recebíveis" (já separada da taxa do
cartão no DRE), com a descrição "Taxa de antecipação". As parcelas ficam
conferidas, e o "desfazer" da antecipação continua valendo.

**Q473 (5b, valor).** A pessoa informa a taxa em reais. A tela mostra quanto
fica recebido: o líquido das parcelas menos a taxa.

**Q474 (Onda 6, formato).** Na reunião, a equipe reclamou que precisa descer e
subir a tela do Caixa. O Caixa passa a ter abas, com o mesmo padrão do A pagar
e do A receber (`?aba=` na URL). Cada aba mostra só o seu grupo de seções.

**Q475 (Onda 6, repetidos).** Cheques, boletos e A receber do cartão ficam no
Caixa, numa aba "A receber". O motivo: o Vendedor com a chave de depositar
cheque só deposita pelo Caixa, porque não entra no A receber.

**Q476 (Onda 6, aba inicial).** Sem aba na URL, a aba inicial depende do
papel. Quem cuida do dinheiro (Financeiro, Dono) abre em Contas, com os saldos.
Quem trabalha na loja abre em Gavetas.

**Q477 (Onda 6, escopo).** Só o Caixa. Se outra tela incomodar, ela entra numa
onda própria depois da reação da Agromax.

**Q478 (Onda 7, saldo negativo com agendados).** O juiz final mostrou que o
pagamento agendado escapa da confirmação da Q402, porque a conferência usa só
o saldo de hoje. Regra nova: o pagamento por conta bancária pede a confirmação
se o saldo de hoje ficar negativo (pagamento com data de hoje ou anterior) OU
se o saldo "Com agendados" da conta (o mesmo número da Q448, na tela) ficar
negativo depois do pagamento. Vale para qualquer data do pagamento.

**Q479 (Onda 7, venda parcelada antiga).** Editar uma venda gravada em crédito
parcelado mostra a forma original ("Venda original: crédito em 3x"). Se a
forma escolhida na edição não aceitar o mesmo número de parcelas, o servidor
recusa com uma mensagem clara (escolher uma forma que parcele, ou ligar o
parcelado na forma), em vez de gravar parcela única em silêncio. Em produção,
em 09/12, há uma venda assim na Da Mata.

## 3. Ordem de entrega

1. **Onda 1, sem decisão pendente:**
   - A6: a busca do Manual lê o corpo ou palavras-chave, e "Pago no período"
     leva ao detalhe com o Estornar;
   - A1 e A2;
   - A3, com janela de +31 dias, como no recebimento;
   - A5 e A4;
   - A8 e A9.
2. **Onda 2:** A7.
3. **Onda 3:** B1 (Q447) e B2 (Q448).
4. **Onda 4:** B4 (Q450).
5. **Onda 5:** B3 (Q449), que precisa de plano próprio, com schema.
6. **Onda 6:** B5, a limpeza visual do Caixa, depois que as ondas 4 e 5 mexerem nele.
7. **Onda 7:** as correções do juiz final da frente (dívida 5.59): Q478, Q479,
   arquivar a adquirente com taxa antiga, a ajuda do subcentro nos dois
   formulários que faltaram, o nome da forma no relatório do turno, a recusa
   do cheque no campo certo e o texto do Manual. As despesas fixas antigas
   sem destinatário ficam de fora: em 09/12 não há nenhuma a pagar ativa em
   produção, e as novas já exigem o destinatário.

Cada onda segue o protocolo: action, rota e só então tela; roteiro de
navegador; Manual atualizado.
