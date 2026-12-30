# Dívidas abertas do Tibé

Levantamento de 2026-08-18, feito com evidência no repositório, não de memória.
Existe para uma sessão nova conseguir escolher o próximo trabalho sem reler o
histórico inteiro.

**Como usar:** cada item tem o que é, a evidência (arquivo e linha, ou comando),
e o que custaria fechar. Nenhum item aqui está em andamento. O que está em
andamento vive no [current-handoff.md](current-handoff.md).

**Regra de manutenção:** ao fechar um item, apague-o daqui e registre no commit.
Lista de dívida que só cresce vira lista que ninguém lê.

⚠️ **A numeração tem buracos, e isso é de propósito.** O item apagado não é
renumerado: o handoff, as specs de `docs/superpowers/` e o comentário da
conferência 8 em `scripts/check-repo.ts` citam a dívida pelo número (`§2.5`,
`§2.8`, `§2.9`), e renumerar transformaria cada citação numa referência para o
item errado. Item novo entra com o próximo número **nunca usado** da
seção: número de item apagado não volta. A 2.8 de 07/10/2026 (opacidade,
fechada em 14/10) reaproveitou o número da 2.8 do Confinamento, fechada em
14/09, e o código cita as duas como "dívida 2.8".

---

## 1. Validação que nunca aconteceu

### 1.1 Estoque no aparelho (Módulo 31, missão 2)

Está em produção desde 2026-08-18, com o classificador do n8n já ensinado, mas
**nunca foi usado num celular de verdade**.

O roteiro está pronto em [roteiro-aparelho-estoque.md](roteiro-aparelho-estoque.md),
6 blocos. Os blocos 1 e 3 já passaram contra produção pelo banco de provas
(`npm run wa`); faltam os blocos 2, 4 e 5, mais o que o banco de provas não
cobre por desenho: entrega no aparelho, áudio e foto de recibo.

**Por que importa mais do que parece:** o bloco 1 FALHOU nesse teste em
2026-08-18, gravando uma compra recusada de R$ 1.200. Cinco rodadas de juiz com
a suíte verde não tinham pego.

**Custo:** uma sessão de celular, mais o cadastro dos três produtos do bloco 0.

### 1.2 App mobile: três itens do reteste não exercitados

O app entrou na `main` em 13/10 (`c27f475`), depois de reteste num Android
real: login, barra de abas acima dos botões do sistema, cartão de Máquinas no
Mais, e máquina criada em modo avião subindo sozinha quando o sinal voltou
(conferida no banco). A mensagem de rede em português apareceu no reteste de
08/10.

Não foram exercitados no aparelho: (1) despesa lançada sem sinal entra na
fila em vez de falhar, (2) a faixa de pendências aparece no Financeiro e no
Início (vista só em Máquinas), (3) "Escolha a fazenda" aparece no próprio
campo. Exige Expo Go do **SDK 54**: o da Play Store se atualiza para o 57 e
recusa o projeto; instalar o APK de `expo.dev/go` e desligar a atualização
automática.

### 1.3 Asaas nunca foi testado contra o sandbox real

O código de cobrança está em produção, mas a integração nunca rodou contra o
Asaas de verdade, nem em sandbox. Hoje isso significa que o caminho de
assinatura paga é o único do sistema sem nenhuma prova de integração.

**Custo:** chave de sandbox, mais uma rodada de teste do ciclo (criar
assinatura, webhook de pagamento, webhook de atraso).

---

## 2. Escopo desenhado e adiado

### 2.4 Rebanho por categoria x por brinco

O maior desalinhamento aberto com o cliente Agromax: foi pedido rebanho **por
categoria**, e o que existe é por brinco com categoria em cima. Não é dívida de
código, é de produto, e precisa de conversa antes de virar tarefa.

Decisão do usuário em 14/10/2026: mostrar à Agromax o que o Módulo 30 já faz,
pelo roteiro [roteiro-agromax-rebanho-por-categoria.md](roteiro-agromax-rebanho-por-categoria.md),
e fechar ou transformar em lista conforme a resposta deles.

### 2.15 a 2.27: o que o Meu Empório deixou de fora de propósito

Decididas com o usuário em 27/10/2026, na entrevista da spec
[module-39-meu-emporio.md](../specs/module-39-meu-emporio.md) (a coluna
"decisão" aponta a pergunta, e o motivo está na seção 3 dela). Nenhuma é
furo: são cortes de escopo da primeira versão, registrados para não serem
redescobertos como defeito.

| # | o que falta | decisão | o que custaria |
|---|---|---|---|
| 2.15 | estoque da fazenda e do Empório se cruzarem (milho da fazenda vendido na loja, sal da loja no gado), e compra e venda do Empório como Negociação | Q2, Q42 | transferência entre `Property` e `Establishment` levando custo, sem mexer no resultado do rebanho |
| 2.16 | Empório pelo WhatsApp | Q10 | estudo próprio de quais intenções entram; as actions já nascem prontas para o agente |
| 2.17 | Base Rural: sinônimos e nomes regionais editáveis ("saco" e "saca") | Q11 | tabela de sinônimos mantida pela Plataforma |
| 2.18 | importar produtos e estoque inicial por planilha. **Planejada em 17/11/2026 como frente G1** (produtos e clientes), no [plano do GestãoClick](../superpowers/specs/2026-11-17-emporio-plano-gestaoclick.md); espera a planilha real exportada do GestãoClick, que o usuário ainda não conseguiu | Q45, Q341 | importação com conferência linha a linha antes de gravar |
| 2.19 | contas bancárias no Financeiro da fazenda | Q47 | `FinancialPayment` apontando para a conta, nas telas e no WhatsApp |
| 2.20 | cadastro público e cobrança da conta só de Empório | Q7, Q16 | opção "sou comerciante" no cadastro, plano e preço no Asaas |
| 2.21 | nota fiscal (NFC-e, NF-e), receituário agronômico, lote e validade obrigatórios | Q9 | projeto à parte (certificado, SEFAZ por estado). **Precisa existir antes de liberar o Empório para quem vende defensivo ou medicamento** |
| 2.22 | o agente do WhatsApp enxerga o produto criado no Empório ao procurar produto da fazenda ("usei ração para cachorro") | Q51, F1 | a Q51 só esconde nas telas da fazenda; resolver junto do agente do Empório (2.16) |
| 2.23 | custo extra na produção da loja (mão de obra, embalagem) somado ao custo do produto feito aqui | Q78, F2b | mexe no "Vendeu, Pagou" e na margem (F3, F4); hoje o custo é só a soma dos componentes |
| 2.24 | crédito na loja na devolução (o cliente sai com saldo para gastar depois) | Q86, F3a | precisa de um saldo do cliente, que não existe; hoje a devolução sai em dinheiro, abate do fiado ou vira troca |
| 2.25 | a **taxa por número de parcelas saiu em 09/11/2026** (entrega 1 das taxas de cartão: faixa de parcelas por linha, bandeira e adquirente). Falta a antecipação do recebível do cartão e o cheque no recebimento de fiado | Q89, Q91, F3b, Q252 | antecipação como transferência com custo (entrega 3, dívida 2.57); o cheque do recebimento sem venda por trás |
| 2.26 | "Vendeu, Pagou" informado (valor digitado na venda) e despesa fixa semanal e anual. O terceiro item (conta do Empório paga pelo Financeiro sem sair da gaveta ou da conta) **fechado em 07/11/2026** (entrega 1 do financeiro do Empório): o Tibé recusa a conta do Empório com `ENTRY_DO_EMPORIO` | Q97, Q100, F4a | campo opcional no balcão por regra informada; periodicidade no modelo |
| 2.27 | **não vai existir: decisão Q222 de 07/11/2026, o Empório tem financeiro próprio.** O Financeiro do Tibé é só da fazenda e o `area` das rotas é aceito e ignorado | Q106, F4b, Q222 | nada: o filtro "Fazenda / Empório / Tudo" foi retirado |
| 2.28 | conciliação por OFX do banco e por NSU com o arquivo da adquirente. O carimbo manual por linha do extrato da conta **saiu em 08/11/2026** (entrega 3 do financeiro); falta a automação | Q226 | importador de OFX e do arquivo da adquirente, com casamento por valor, data e NSU. **Destravada em 09/11/2026:** a adquirente da Agromax é a Stone; o extrato dela é a dívida 2.58 |
| 2.29 | fiado descontado por expectativa de recebimento no fluxo projetado | Q228 | estimar a taxa de recebimento por cliente e aplicá-la nas projeções de 30, 60 e 90 dias |
| 2.30 | DRE formal em três blocos, por loja e consolidada | Q235 | entra quando a nota fiscal entrar (2.21); o Resultado da Loja segue como DRE simplificada |
| 2.31 | juros e multa no fiado: campo reservado, regra desligada | Q218 | ligar a regra e decidir taxa, carência e texto que não ameace (CDC) |
| 2.32 | crediário com parcelas na venda e vencimento na safra: o prazo por cliente e o acordo deixam o lugar | Q214, Q223, Q230 | parcelas na venda, limite por safra e vencimento atrelado à colheita; só vale com cliente que use |
| 2.33 | lembrete automático de cobrança pelo WhatsApp | Q225 | consentimento do cliente, texto padrão que não ameace e chip que não seja o do agente |
| 2.34 | importação do XML da nota do fornecedor. **Planejada em 17/11/2026 como frente G2**; espera um XML real de nota de fornecedor da Agromax | Q229, Q341 | casar item da nota com produto e apresentação, conversão de unidade e custo; vai na frente de nota fiscal |
| 2.37 | **fechada em 09/11/2026**: a checagem de atraso e de limite do fiado roda de novo dentro da transação serializável de `gravarVenda`, e a suíte m104 reproduz a corrida (duas vendas de 50 com limite 500 e dívida 450: só uma passa) | entrega 2 do financeiro, revisão da task 4 | nada: resolvida |
| 2.38 | **fechada em 08/11/2026** (decisão do usuário): a liberação pontual é consumida pela PRIMEIRA venda em fiado do cliente naquela loja, mesmo uma que caberia sem ela; o usuário confirmou esse comportamento, e a alternativa (consumir só quando a venda precisaria da liberação) foi descartada | entrega 2 do financeiro, revisão da task 4, Q224 | nada: decidida |
| 2.36 | "Pedir liberação" sem fila própria: o Caixa e o Vendedor que esbarram em `FIADO_BLOQUEADO` ou `LIMITE_EXCEDIDO` avisam o Gestor fora do sistema, e o Gestor libera na ficha do cliente, logado como ele | entrega 2 do financeiro, Q224 | se a Agromax pedir, a liberação vira um pedido com aviso ao Gestor (tela e WhatsApp do Tibé) |
| 2.39 | **fechada em 10/11/2026**: `desfazerAcordoAction` e `POST /customers/:id/agreements/:aid/undo` desfazem o acordo SEM movimento (parcelas canceladas, origens de volta ao fiado aberto, motivo no Histórico); com parcela paga, abatida ou extra de cheque a recusa é 409 `ACORDO_COM_MOVIMENTO` | Q275, `test:m106`, roteiro `emporio-acordo-rateio` | nada: resolvida (estorno de acordo com movimento é outra conversa) |
| 2.40 | **fechada em 10/11/2026**: o pedido de pagamento acima do teto avisa também por email todo Dono e Gerente geral ativo, além do WhatsApp (`sendEmail` com `EmailLog`) | Q276, `test:m106` | push segue sem decisão |
| 2.41 | **fechada em 08/11/2026** (rodada 1 do juiz da entrega 3): o teto da devolução em dinheiro de venda em acordo desconta o que já voltou em dinheiro ou troca em TODAS as vendas do acordo; a segunda venda só devolve em dinheiro o que sobrou do recebido, e o resto vai por "abater no fiado" | entrega 3 do financeiro, revisão da task 3 | nada: resolvida |
| 2.42 | a parcela do acordo herda a loja da origem mais antiga: acordo com origens de lojas diferentes põe todo o recebimento na loja da primeira | entrega 3 do financeiro, Q230, Q233 | parcela por loja de origem, ou rateio do recebimento |
| 2.43 | **fechada em 09/11/2026**: os pedidos decididos são filtrados e paginados no banco (status `decididos` e cursor `before` por `decided_at`), com "Ver mais antigos" na tela e a rota documentada em `/docs/api` | entrega 3 do financeiro, task 6 | nada: resolvida |
| 2.44 | decisão a confirmar: pedido de pagamento pela gaveta leva o caixa de quem pediu (resolvido no pedido), e o saldo só se confere na aprovação; se o turno já fechou até lá, a aprovação falha com caixa fechado e o pedido fica pendente com o motivo em `last_failure` | entrega 3 do financeiro, Q227 | decidir se o aprovador precisa de turno aberto ou se o pedido de gaveta expira com o turno |
| 2.45 | **fechada em 09/11/2026**: a Projeção ganhou o gráfico de linha do saldo projetado por semana (Recharts, semana negativa em destaque), com a tabela como leitura (Q271) | entrega 4 do financeiro, Q228 | nada: resolvida |
| 2.46 | **fechada em 09/11/2026**: os quatro relatórios do dinheiro saem em planilha (`format=csv`, `;`, vírgula decimal, BOM) e em folha A4 para imprimir ou salvar em PDF, com a loja e o período da tela (Q269, Q270) | entrega 4 do financeiro, Q235 | nada: resolvida |
| 2.47 | por loja, a projeção e a posição por lugar deixam a conta bancária de fora (a conta é da rede), e a nota na tela avisa; só em Todas as lojas a conta entra | entrega 4 do financeiro, Q242 | decidir se a conta se reparte por loja (pela origem do movimento) ou se ganha uma visão própria |
| 2.48 | rateio por faturamento em loja nova: sem mês anterior fechado o faturamento é zero e a loja recebe zero até o mês seguinte (com aviso na despesa) | entrega 4 do financeiro, Q236, Q240 | base alternativa para o primeiro mês (partes iguais, ou o mês corrente parcial) |
| 2.49 | a ocorrência automática só nasce no acesso ao Empório (gatilho de leitura, sem job): quem não abre o Empório no mês não tem a conta do mês até abrir, e o Resultado daquele mês não a mostra antes disso | entrega 4 do financeiro, Q236 | rotina diária que gera as ocorrências do mês de todos os tenants, no `worker` |
| 2.50 | **fechada em 09/11/2026**: a projeção e o a pagar por vencimento listam à parte as contas pendentes sem vencimento ("Sem vencimento", com quantidade e total), por consulta própria que o teto da lista não corta (Q273) | entrega 4 do financeiro, Q228, Q235 | nada: resolvida |
| 2.51 | **fechada em 09/11/2026**: o teto subiu para 5.000 contas (`TETO_DE_CONTAS_A_PAGAR`) e a projeção e os relatórios avisam quando ele corta (a correção veio no commit `bf4c2cc`, depois do juiz da entrega 4, e a linha ficou aberta por esquecimento) | entrega 4 do financeiro, Q235, Q243 | nada: resolvida |
| 2.52 | `FixedExpenseSplit` com `value` 0 nos modelos automáticos: fica por ser inócuo e por servir à limpeza da demonstração; `fixaVisivelParaEscrita` pode ler o split velho de loja arquivada para decidir quem edita | entrega 4 do financeiro, Q240, revisão da task 3 | parar de gravar o split no automático e ajustar a limpeza da demonstração e `fixaVisivelParaEscrita` |
| 2.53 | **fechada em 10/11/2026**: "Recalcular este mês" na despesa fixa automática (`POST /fixed-expenses/:id/recalculate`), só em mês corrente ou futuro sem conta paga (409 `MES_FECHADO`) | Q277, `test:m106`, roteiro `emporio-acordo-rateio` | nada: resolvida |
| 2.54 | **fechada em 09/11/2026**: o relatório de vendas traz o bloco "Por origem" (vendas, faturamento sem o frete, frete e % por origem, e a mesma quebra por loja) (Q268) | ajuste de 09/11/2026, Q248 | nada: resolvida |
| 2.55 | o frete não entra ao editar venda em acordo ou com devolução: Editar recusa essas vendas, e o caminho é cancelar e relançar à mão | ajuste de 09/11/2026, Q249 | deixar Editar tratar a venda com devolução ou acordo, refazendo o frete junto |
| 2.56 | **fechada em 09/11/2026**: cada parcela do recebível guarda a taxa, o previsto, a data e o líquido efetivos, e a adquirente escolhe entre "Próximo dia útil" (fim de semana e feriado nacional passam para o dia seguinte) e "Dias corridos" (Q259 a Q261) | entrega 1 das taxas de cartão, 09/11/2026 | nada: resolvida (feriado estadual e municipal: dívida 2.60) |
| 2.57 | **fechada em 09/11/2026**: a antecipação pontual (marcar parcelas, "Antecipar", "Desfazer") e a automática por adquirente (Q262, Q263, Q265), com o custo como despesa "Antecipação de recebíveis" fora da margem | entrega 1 das taxas de cartão, 09/11/2026 | nada: resolvida |
| 2.58 | o extrato da Stone não é importado: a conferência do que caiu contra o arquivo da adquirente continua manual. **A ponte saiu em 17/11/2026** (frente B, Q349 a Q353): a parcela fica A conferir, Atrasada ou Conferida, com o valor que caiu e o ajuste; o importador preencheria esse mesmo estado sozinho | entrega 1 das taxas de cartão, 09/11/2026 | importador do extrato da Stone, com casamento por valor, data e NSU (entrega 4) |
| 2.59 | **fechada em 09/11/2026**: a sobreposição de taxa é checada em transação serializável; o PATCH da adquirente é uma transação só; o detalhe da venda mostra a taxa fixa à parte; a migração repõe o CHECK da faixa de parcelas; a recusa de `acquirer_id` cai no campo mesmo com uma adquirente só | revisão final da entrega 1 das taxas de cartão, 09/11/2026 | nada: resolvida |
| 2.60 | o calendário de dia útil só conhece feriado nacional (fixos, Carnaval, Sexta-feira Santa e Corpus Christi): feriado estadual e municipal não adiam a data da parcela do cartão | entregas 2 e 3 do cartão, Q259, 09/11/2026 | tabela de feriados por loja (estado e município), lida por `ehDiaUtil` |
| 2.61 | **fechada em 09/11/2026**: o Resultado mostra "Custo do cartão: X% das vendas no cartão", (taxa mais antecipação) sobre o vendido no cartão do mês (Q272) | entregas 2 e 3 do cartão, 09/11/2026 | nada: resolvida |
| 2.62 | uma despesa de taxa por venda decide a devolução no cancelamento: com a venda em duas adquirentes (uma devolve a taxa, a outra não), a regra de devolução da taxa vale pela despesa única, não por pagamento | entregas 2 e 3 do cartão, Q264, 09/11/2026 | uma despesa de taxa por pagamento (ou por adquirente), para cada devolução seguir a regra da sua adquirente |
| 2.63 | **limpeza feita em 09/11/2026**: um tipo só para a regra de dia útil e para a configuração da adquirente, o % efetivo ao mês numa função (`pctEfetivoMes`) usada pela action e pela tela, o cursor `before` dos pedidos decididos com desempate por `id`, a lista de antecipações com cursor e os totais só da loja filtrada, e a checagem de taxa vigente dentro da transação do arquivamento. **Fica aberto só**: o detalhe da venda mostra o líquido efetivo e a antecipação a qualquer papel que lê a venda (confirmar se o vendedor deve ver). (`arquivarAdquirenteAction`/`reativarAdquirenteAction` seguem sem chamador na tela, item da lista original que a rodada não tocou.) | entregas 2 e 3 do cartão, revisão de 09/11/2026 | o item do vendedor é decisão do usuário |
| 2.64 | **fechada em 10/11/2026** (branch `codex/dividas-264-265`): o CSV do a pagar traz o vencimento de cada conta, os totais das antecipações ficam nas lojas visíveis, o dia de Brasília está num helper só (`src/lib/dia-calendario.ts`) e a recusa do cursor aponta o campo que falta | relatórios e limpeza, revisão de 09/11/2026 | nada |
| 2.65 | **fechada em 10/11/2026** (branch `codex/dividas-264-265`): a `test:m99` calcula "hoje" pelo dia de Brasília, como o código, e não reprova mais entre 21h e meia-noite | suíte do crédito do fiado, 09/11/2026 | nada |
| 2.77 | PIX com QR na venda (frente E do plano do GestãoClick): ficou fora do ciclo de 17/11/2026 | Q341 | gerar a cobrança PIX com QR no balcão e baixar sozinho quando o banco confirmar; depende de integração com o banco da loja |
| 2.76 | comissão por vendedor (frente F): fora até a Agromax definir a regra | Q341, Q344 | regra de comissão por vendedor, por produto ou por margem, no Resultado e no relatório de vendas |
| 2.72 | a projeção do financeiro (`src/lib/actions/emporio-projecao.ts`) deu 500 com um modelo de despesa fixa sem rateio entre lojas; visto só depois de apagar lojas direto no banco local com as chaves desligadas, e provavelmente inalcançável pelas telas | manual do Empório, 17/11/2026 | confirmar se alguma tela deixa o modelo sem rateio; se deixar, a projeção pula o modelo em vez de quebrar |
| 2.71 | a compra não propõe atualizar o preço de venda quando o custo novo muda o preço sugerido: quem lança a compra ajusta o preço à mão na formação de preço (o aviso de 10%, Q295, saiu em 11/11/2026 com a Q299) | dois custos, 10/11/2026 | na tela da compra, por item, "o sugerido passou de R$ X para R$ Y: atualizar?" |
| 2.70 | **fechada em 10/11/2026** (a causa não era o grupo do menu: desde a Q190 a equipe da loja só abre o Empório e o cliente mora em `/emporio/clientes`; a conferência passou a exigir Clientes, Contatos fora e `/contatos` levando ao Empório; 106 checks, sabotada: 2 falhas): o roteiro `emporio-f6b` reprova em "o menu tem Meu Empório e Contatos": abre só o grupo Operação e o link /contatos fica em outro grupo do menu (a conferência não rodava desde a 2.68; não é efeito do boleto) | roteiros, 10/11/2026 | abrir o grupo onde fica Contatos antes de ler o menu, ou conferir pelo `src/lib/nav.ts` |
| 2.69 | a tarifa do banco por boleto não é registrada no Tibé: quem quiser lança como despesa comum da loja (Q283) | boleto, 10/11/2026 | tarifa fixa por boleto na conta bancária, lançada como despesa na baixa, se a Agromax pedir |
| 2.68 | **fechada em 10/11/2026** (o rateio de despesa fixa, `FixedExpenseSplit`, segurava a loja; f4a e f6b limpam e rodam duas vezes seguidas): cenários antigos de roteiro não limpam mais as lojas por chave estrangeira das tabelas novas (adquirente, taxa, despesa fixa): `_cenario-emporio-f6b.ts` (roteiro `emporio-impressao`) e `_cenario-emporio-f4a.ts` falham antes de abrir a tela (visto em 10/11/2026) | cenários de roteiro, 10/11/2026 | acrescentar a limpeza de `cardFeeRate`, `cardAcquirer` (`limparTaxasDeCenario` de `scripts/_cartao-cenario.ts`) e das despesas fixas, como nos cenários novos |
| 2.67 | **fechada em 10/11/2026** (a `m107` ganhou a conta paga, o Gestor abaixo e o Dono acima do teto, o 403 do Vendedor e do Caixa; data de pagamento futura recusada na action; a avulsa sem descrição vira "Conta avulsa de <fornecedor ou Outros>" no pedido; o estado `caixa` do formulário não estava morto, é o caixa escolhido): miúdos da conta a pagar avulsa (revisão de 10/11/2026): a `m107` compara o Resultado só com a conta pendente (falta com a paga) e não prova o Gestor pagando abaixo do teto, o Dono acima do teto nem o 403 por papel sem permissão; `paid_at` no futuro só é barrado pela validação interna; estado `caixa` morto em `conta-avulsa-form.tsx`; o nome da conta avulsa sem descrição no aviso de pedido cai na regra genérica | conta avulsa, 10/11/2026 | completar a `m107` e limpar o formulário quando o arquivo for mexido |
| 2.66 | miúdos de desfazer acordo e recalcular o mês: uma conta do mês cancelada à mão fica fora da soma do recálculo (o mês volta a somar o valor inteiro do modelo nas contas novas); o acordo desfeito aparece na ficha só com a data e o motivo, sem as parcelas e as origens que tinha | revisão de 10/11/2026, Q275, Q277 | decidir com o usuário se a conta cancelada à mão conta como parte paga do mês, e se o acordo desfeito mostra o detalhe |

### 2.78 a 2.103: Documento Mestre do Empório, o que espera a Agromax

O Documento Mestre (30/11/2026, fora do git) está sendo construído pela
[spec](../superpowers/specs/2026-11-30-emporio-financeiro-mestre-design.md)
(Q398 a Q411) e pelo
[roteiro das sete entregas](../superpowers/plans/2026-11-30-emporio-mestre-roteiro.md).
O usuário não consegue respostas da Agromax agora (30/11): estas perguntas
ficam abertas, e cada uma diz o que o sistema faz até a resposta. As dívidas
2.28 (OFX), 2.30 (DRE) e 2.31 (juros e multa) entram nas entregas 5, 7 e 4
do roteiro.

**Respondidas em 01/12/2026** (caderno de 26 decisões, A01 a A26, registrado
na spec §11). Nova mensagem enviada pelo usuário à Laiza (Agromax) em 01/12,
14:08, com os pontos 2.98 a 2.103.

| # | pergunta | resposta (spec §11) | situação |
|---|---|---|---|
| 2.78 | CNPJs, lojas e contas | 4 CNPJs na Agromax, 3 na Central do Milho (A01) | **parcial**: falta a relação loja e conta por CNPJ (2.99) |
| 2.79 | custo médio por loja ou CNPJ | por pessoa jurídica, MOC e BLOCO B juntas (A03) | respondida; Entrega 7, com migração |
| 2.80 | transferência e compensação entre empresas | só dentro do grupo, com obrigação de devolver (A04 a A06) | respondida; Entrega 4 |
| 2.81 | contas no fiado | conta compartilhada na mesma raiz (A07) | respondida |
| 2.82 | juros e multa | estrutura confirmada, taxas com validação legal (A11) | **parcial**: mecanismo pronto e desligado desde a 4c-3 (03/12); falta a Agromax definir taxas, carência e ligar em Configurações |
| 2.83 | quem fecha e reabre | Dono e Financeiro, quatro permissões (A15) | respondida; Entrega 6 |
| 2.84 | regime e deduções | regimes por CNPJ; parâmetros do contador (A16, A17) | **parcial**: falta o contador |
| 2.85 | calendário, feriados, safra | segunda a sexta, feriados e exceção por loja; safra livre (A18 a A20) | **parcial**: faltam as datas de safra |
| 2.86 | curva ABC | 80/15/5 configurável, três critérios (A21) | respondida |
| 2.87 | custo de reposição | escolha entre última compra e médio (A22) | respondida |
| 2.88 | custo de entrada | definição de custo efetivo (A23) | **parcial**: faltam XML e contador |
| 2.89 | classificação e depreciação | proposta na planilha; depreciação existe (A10) | **parcial**: aprovação da planilha (2.101) |
| 2.90 | árvore inicial | 12 centros aprovados, folhas em proposta (A09, A10) | **parcial**: aprovação da planilha (2.101) |
| 2.91 | dados do cheque | obrigatórios (A12) | respondida; Entrega 3 |
| 2.92 | repasse e reapresentação | mantidos (A12) | respondida |
| 2.93 | recorrente a receber | não há hoje; mantém sem cadastro (A13) | respondida |
| 2.94 | OFX | Bradesco e Banco do Brasil (A14) | **parcial**: Bradesco real recebido e lido em 02/12; Banco do Brasil no cenário fictício (2.103) |
| 2.95 | requisitos CC antes do 100 | pendência da Agromax | aberta (2.102) |
| 2.96 | tela à letra | tempos obrigatórios, aparência livre (A25) | respondida; revê a Q403, decisão do usuário sobre quando |
| 2.97 | homologação | registro por requisito, Agromax aprova, contador valida (A26) | respondida |

Perguntas novas (enviadas em 01/12):

| # | pergunta | até a resposta |
|---|---|---|
| 2.98 | as mesmas pessoas operam os dois grupos? (Central do Milho é outra conta no Tibé; árvore e consolidação únicas pedem juntar as contas) | **respondida em 02/12: cada grupo com acessos separados**, uma árvore em cada conta (confirma a decisão do usuário: ficam as duas contas, sem nível geral gerencial, a 4c dentro de cada conta) |
| 2.99 | qual loja e qual conta bancária pertencem a cada CNPJ | **parcial (02/12):** cada nome é uma loja. Grupo Agromax: AGROMAX MOC, DA MATTA, VAI ADMIN e BLOCO B; Central do Milho: CM BM, CM MOC e CM CD. Com a A01, dá 3 empresas em cada conta. Faltam: qual das quatro é a loja "AGROMAX" de hoje e a conta bancária de cada CNPJ (proposta pelo nome das contas enviada à Agromax em 02/12). Até lá: uma empresa em cada conta |
| 2.100 | CNPJ da Central do Milho MOC | loja sem CNPJ próprio |
| 2.101 | quem aprova a planilha de subcentros, e quando | sem resposta em 02/12; a planilha segue a de 01/12 (179 folhas "Proposta"). **Usuário decidiu esperar a aprovação.** Árvore só com os nós de sistema |
| 2.102 | requisitos de centros de custo anteriores ao nº 100 (tempos RN-CC-100 a 126) | intenção no kit |
| 2.103 | OFX de exemplo dos dois bancos, XML de fornecedores, datas das safras | **OFX real do Bradesco recebido em 02/12** e lido pelo leitor (depois da correção do `DTASOF`, dívida 5.40); Banco do Brasil: a Agromax só usa Bradesco por ora, fica o cenário fictício. XML e safras seguem abertos |

## 3. Rede de segurança com furo

O item que morava aqui era o `resolverPasto`, que escolhia o primeiro pasto
parecido em silêncio, fechado em 10/09/2026 (bloco 18 da `m34`).

## 4. Cobertura desigual

### 4.1 O app não lê `packages/contracts`

Desde a E9 (13/10/2026) o pacote cobre também rebanho, lavoura, serviços,
negociações e máquinas, e a `m73` (no CI) prende cada contrato ao servidor:
resposta real, chave exata, lista aninhada com item e enum igual ao do
Prisma. As rotas de escrita de máquinas importam o schema do pacote.

Desde 14/10/2026 também confinamento, leite, estoque, contatos, mão de obra,
tarefas e Meu Dia, cada um com a sua seção em `scripts/helpers/contratos/`.

Sobram dois furos. **O app não importa o pacote**: tem tipos próprios em
`apps/mobile/src/types/api.ts`, então a divergência entre app e servidor
continua aparecendo só no aparelho (importar exige configurar o Metro para
ler fora de `apps/mobile`, e reteste no Android). **Nulidade:** campo que o
cenário da `m73` nunca devolve nulo não prova o `.nullable()` do contrato.

**Precedente concreto:** os contratos ficaram parados em 5 tipos de alerta
enquanto o banco chegou a 8, e um alerta de manutenção de máquina quebrava a
lista inteira no app. A E9 achou o mesmo em `RelatedModule` (4 de 8) e
`FinancialEntryStatus` (sem `cancelled`).

---

## 5. Higiene menor

- **A numeração de suíte descolou da de módulo** por volta do `m25` e não tem
  volta (renumerar colide). Já está documentado no `CLAUDE.md` e o
  `npm run check` reprova suíte órfã, então é convivência, não dívida.

### 5.16 Empório, entrega 3 (vendedor e relatórios): o que a revisão deixou para depois

Registrado em 05/11/2026, na revisão final da branch `emporio-vendedor-relatorios`.
Nenhum bloqueia; cada um vale na próxima vez que o arquivo for tocado.
- `relatorioDeVendasAction` carrega até 366 dias de vendas e devoluções em
  memória (`src/lib/actions/emporio-relatorios.ts`); com volume real, `groupBy`.
- Produto só devolvido no período aparece com total negativo em "Vendas por
  produto" e também em "Produtos parados", que só olha venda.
- A devolução proporcional pode diferir 1 centavo de `EmporioSaleReturn.amount`
  no granel fracionado (igual ao `produtosDoMes`, que tem o mesmo cálculo).
- O papel pode sair "Caixa N (sem nome)" se quem registrou não tiver nome.
- `papelDoEmporio` chamado duas vezes no balcão e na venda sem vendedor
  (memorizado por requisição, custo quase nulo); `vendedoresDaLoja` em laço.
- Filtro de Relatórios: `Label` sem alvo quando a loja é fixa, aviso de "mês
  atual" em recusa que não é de data, texto morto "Escolha uma loja.".
- Roteiro `scripts/navegador/emporio-vendedor.py`: a contagem "2" da linha do
  vendedor nunca falha (o nome dele tem "2"), a Loja 2 não é conferida com
  zero, e "o Caixa não está na lista" passa com qualquer opção ausente.
- Testes que faltam: troca em outra loja herdando o vendedor sem revalidar,
  apresentação arquivada com preço nos parados, `por_produto` do Gestor.
- Comentário fora do lugar em `balcao.tsx` (perto da linha 146).

### 5.17 Empório, entrega 4 (orçamento): o que a revisão deixou para depois

Registrado em 05/11/2026, na revisão final da branch `emporio-orcamento`.
Nenhum bloqueia; cada um vale na próxima vez que o arquivo for tocado.
- A busca de orçamento por telefone ou documento compara os dígitos em
  memória, sobre todos os contatos com orçamento nas lojas e na situação
  pedidas, sem limite próprio; com volume, uma coluna de dígitos com índice.
  O `limit` não numérico é ignorado em vez de recusado.
- `orcamentoAFaturar` relê `PresentationPrice` que `precificarItens` já leu.
- `max_discount_pct: unknown` em `src/lib/emporio/precificar.ts`.
- Balcão: `preco_que_vale` nulo cai na recusa genérica do cliente, não na do
  servidor; o resumo do orçamento salvo fica na tela ao trocar para Venda;
  `?orcamento=` fica na URL se o orçamento for tirado e a venda for comum.
- A conferência 15 não vê `number`, `quote_id` e `notes`, que moram em
  `balcao-orcamento.tsx` (conferidos à mão: todos têm `error=`).
- Cupom: a linha "Orçamento nº" da venda não tem classe; não há teste do cupom
  renderizado nem de item sem `preco_sugerido`.
- Lista de Orçamentos: a busca do filtro não se ressincroniza com `q` na
  navegação para trás.
- Roteiro `scripts/navegador/emporio-orcamento.py`: "cancelada" conferido por
  trecho solto; `HOJE` por `utcnow` pode oscilar perto da meia-noite.

### 5.19 Empório, equipe separada do Tibé (Q190): o que a revisão deixou para depois

Registrado em 06/11/2026, na revisão da branch `emporio-equipe-separada`.
- Contar e depois gravar: dois cadastros simultâneos podem passar de 50 na
  equipe, e o convite cria o usuário sem função antes da transação (por um
  instante ele conta no plano).
- `definirVinculosAction` aceita vincular à loja um usuário do Tibé sem função
  (não dá acesso, mas mistura os dois mundos nos dados).
- `api-guard.ts`: o bloqueio do "só da loja" na API só vale com o perfil
  Empório ligado; se a Plataforma desligar o perfil, a equipe volta a ter a API
  da fazenda (a tela segue fechada).
- O rollback do cadastro que falha depois do convite não tem teste.
- O comentário de `emporio_only` em `schema.prisma` ficou velho (o Gerente
  geral agora é sempre só do Empório).
- As figuras da Equipe no manual ainda mostram o texto antigo de assentos.

### 5.20 Empório, clientes e fornecedores (Frente 1, Q191 a Q198): o que ficou para depois

Registrado em 06/11/2026, na branch `emporio-clientes-romaneio` (plano 1 de 3).
Nenhum bloqueia; cada um vale na próxima vez que o arquivo for tocado.
- `Contact.system_key` ficou sem uso: o Consumidor final mora em
  `EmporioCustomer` desde a migração `20261106180000`. A coluna e o índice
  único `[tenant_id, system_key]` podem sair numa migração futura.
- A busca de clientes por telefone e documento era do plano 2: **fechada**
  (06/11, branch `emporio-escolha-do-cliente`, Q199 a Q204). A janela e a tela
  Clientes buscam por nome, pedaço do documento e pedaço do telefone.
- `test:m92` falha de vez em quando com `TransactionWriteConflict` em
  `cashHandover.create` (corrida entre duas transações seriais da própria
  suíte); rodar de novo passa.
- A compra que nasce da Lista de Compra do Tibé (`shopping-items`) para uma loja
  vai sem fornecedor do Empório (`supplier_id` nulo): o contato da fazenda fica
  no item da lista, e Contact não é fornecedor do Empório (decisão da execução
  do plano).
- Arquivar e desarquivar cliente e fornecedor não são idempotentes: repetir a
  mesma chamada grava outra linha no Histórico.
- Editar fornecedor de propriedade sem `notes` grava um update vazio e uma linha
  de Histórico.
- A migração não tem `lock_timeout` nos `LOCK TABLE`: aplicar em horário de
  pouco uso (já é a regra da janela do deploy, Q198).
- Telas: a busca de Clientes e Fornecedores não se ressincroniza com `q` ao
  voltar no navegador; o filtro de Clientes usa checkbox cru. (A recusa antiga de
  `payment` na compra, que não sumia ao trocar para fornecedor de propriedade,
  foi **fechada** no plano 2.)

### 5.21 Empório, a escolha do cliente e do fornecedor (Frente 2, Q199 a Q204): o que ficou para depois

Registrado em 07/11/2026, na branch `emporio-escolha-do-cliente` (plano 2 de 3).
Nenhum bloqueia; cada um vale na próxima vez que o arquivo for tocado.
- A lista de orçamentos (`listarOrcamentosAction`) ainda filtra telefone e
  documento em memória; poderia usar `phone_busca` e a mesma regra da Q199.
- O nome do fornecedor de propriedade é copiado no cadastro do fornecedor e não
  acompanha a propriedade renomeada (`emporio-fornecedores.ts`, na criação e na
  edição). Vem do plano 1.
- O piscar da lista: a cada tecla a lista some e fica só "Buscando...", porque
  a janela só mostra a lista do termo digitado (a correção da corrida). Em
  conexão lenta a lista pisca entre uma tecla e outra. Manter a lista anterior
  esmaecida durante a busca exigiria marcar de qual termo ela é, e o Enter e a
  escolha continuariam a ignorá-la.
- A busca por dígitos da janela chama a rota a cada pausa de 300 ms, sem cache
  entre termos já digitados.
- Roteiros antigos frágeis, anteriores ao plano 2 (nada do plano 2 os
  tocou): `emporio-f1` morre com `IndexError` no passo 7 porque procura
  `operador-emporio@teste.local` em `GET /api/v1/users`, que desde a Q190
  (06/11, `emporio_role: null` na rota) não lista quem tem função no Empório;
  `emporio-f2a` só passou depois de o cenário da F1 ter rodado na mesma conta
  (os seletores dele leem o texto "F1 Loja" de outro cenário; sem ele a ordem
  dos cartões muda). Conserto: o `f1` achar o operador pela equipe do Empório,
  e o `f2a` não depender do cenário vizinho.
- Cada busca lê o papel do ator duas vezes (`exigir` e `lojasDoAtor`).
- O aviso "Cadastro incompleto" ao carregar um orçamento no balcão, o foco da
  recusa nos campos Cliente e Fornecedor (`role="group"`) e o telefone mascarado
  no cadastro aberto pela busca foram corrigidos na revisão final sem roteiro de
  navegador próprio: conferir na próxima vez que o balcão for tocado.

### 5.22 Empório, pedido para entrega e romaneio (Frente 3, Q205 a Q213): o que ficou para depois

Registrado em 07/11/2026, na branch `emporio-entrega-e-romaneio` (plano 3 de 3).
- **Acompanhar a entrega no sistema** (pedido do usuário, futuro): status,
  saiu, entregue, quem recebeu, frete e data agendada. Hoje a entrega fica com a
  logística da loja e o sistema só marca o pedido e imprime o romaneio.
- O orçamento não muda a entrega depois de salvo (não há edição de orçamento):
  quem corrige é o caixa ao faturar, ou qualquer função da loja (o Vendedor
  inclusive, decisão de 07/11), na venda fechada.
- A venda da troca nasce como retirada (Q211): quem atende na loja precisa marcá-la
  para entrega depois, em "Mudar".
- O romaneio não conta volumes (caixas, sacos): o que for preciso dizer vai na
  Observação da venda.
- O "Mudar" lê o estado de antes fora da transação: com duas mudanças
  simultâneas, o Histórico pode guardar um "antes" velho. Trocar só a escolha
  mantendo a mesma linha de endereço grava um Histórico com `changes` vazio.
- A recusa do cliente aparece duas vezes no painel "Mudar" (no campo e no
  rodapé).
- Cobertura de roteiro que falta: a leitura dos endereços que falha e o botão
  "Tentar de novo" (o radio `cadastro_entrega` some enquanto carrega ou se a
  leitura falha); as páginas da bobina são contadas por regex nos bytes do PDF.
- `DATA_HORA` repetido nos dois papéis do romaneio e o cabeçalho da loja no A4
  sem `overflow-wrap`.
- A suíte `m97` não cobre PJ sem documento nem `person_kind` nulo no resolver, e
  a seção 3 confere o `field` mas não a mensagem exata do principal incompleto e
  do "outro" sem bairro.

### 5.45 Empório, Documento Mestre entrega 6a (fechamento financeiro): o que ficou para depois

Triados em 03/12/2026 (juiz Sonnet 8/10, sem achado grave). Plano
`2026-12-03-emporio-mestre-entrega-6a-fechamento-financeiro.md` (C104 a C113,
Q429 a Q431). Nesta entrega só o financeiro fecha; o econômico é a 6b.

- **A conferência 22 é catraca de texto e tem furos conhecidos.** Ela não vê
  action escrita como arrow function (`export const xAction = async`: hoje não
  existe nenhuma no Empório), aceita a guarda chamada sem ler o `.ok`, não sabe
  em que ramo a marca está, não segue model por alias (`const c =
  tx.cashMovement`) nem model fora da lista, e só confere arquivo que escreve
  dinheiro direto: um `emporio-*.ts` que grava só por helper de `lib/emporio`
  fica de fora. A limpeza de texto lê regex literal depois de `return` ou `=>`
  como divisão, e a chamada transitiva casa `obj.metodo(` pelo nome. Inverter o
  critério (todo arquivo com action de escrita) pede marcador em dezenas de
  actions: fazer como catraca, numa entrega própria.
- **Classificar e mover centro de custo** mexem no Resultado de meses passados
  (o `valid_from` e o agrupamento) e ficam com `semEfeitoNoPeriodo` até a 6b
  ligar a guarda econômica. O motivo no código já diz isso.
- **Título do Empório sem loja e sem empresa passa pela guarda sem recusa**
  (`empresaDoTitulo` devolve nulo e a lista de efeitos fica vazia). Em
  produção não existe nenhum (conferido em 03/12); vale um `assert`.
  `efeitosEconomicosDosTitulos` e o adiar também pulam em silêncio.
- **Importar OFX grava o saldo do arquivo em mês fechado** (o brief manda
  passar), e o saldo informado à mão é recusado. Decidir se o do OFX também
  recusa.
- Corridas de milissegundos: o retrato é montado fora da transação
  serializável, e algumas guardas rodam em transação comum (carimbar,
  depositar cheque, corrigir data).
- O retrato lê os cheques pelo status de agora, não pelo do fim do mês.
- `mesDe` lê um instante exato em 00:00:00.000Z como dia de calendário.
- A `m175` caiu uma vez com erro do Prisma logo depois da `m174` e passou nas
  três seguintes; causa não achada.
- Tela: a nota ao pé e o manual citam a coluna Resultado, que some no celular;
  o campo "Mês a fechar" abre selecionado; "1 movimento(s)" na pendência; a
  marca 4 da figura do celular cobre uma letra; o desfazer antecipação recusa
  no field `id`; a troca com sobra devolvida não tem caso de recusa na `m174`.
- Não visto por olho humano: a tela Fechamentos e a coluna nova da Equipe no
  celular, e a cor das pendências no painel.

### 5.70 Empório, máquinas usadas etapa 1 (Q527 a Q538): o que ficou para depois

- **Compra paga no próprio lançamento não se cancela: RESOLVIDA** (Q554 a Q562, 23/12). Ficou só a compra antiga sem
  saída de caixa registrada (Q561): continua recusada, com `PURCHASE_PAYMENT_UNTRACKED`.
- **Arquivo órfão no Blob:** o envio que nunca é confirmado e o apagar que falha deixam o arquivo guardado sem
  linha no banco. Ninguém o vê (o Blob é privado), mas ocupa espaço. Falta uma limpeza periódica.
- **Envio de anexo:** provado com o Blob de teste em 23/12. Falta a câmera, a galeria e o HEIC num aparelho, e um envio
  em produção com login.

### 5.82 Empório, nota impressa em Compras e quatro dívidas (Q653 a Q660): o que ficou para depois

- **A linha de apoio do painel "Compra sem nota" manda toda nota para "Lançar nota impressa"**, que exige a chave de 44
  números. Quem tem talão sem chave ou NFS-e abre o painel e volta. O Manual já distingue os dois casos. O texto é o da
  Q654: mudar pede decisão do usuário, e mexe na `m289`, no roteiro `emporio-compra-sem-nota` e na figura `compra-nova`.
- **"Cadastre o CNPJ em Configurações > Empresas"** aparece no painel da nota impressa para o Fiscal e o Administrativo, que
  não abrem essa tela (`nota-digitada-form.tsx`). Já era assim em Notas recebidas; agora aparece também em Compras.
- **PIN do gestor:** sem nenhum gestor com PIN na loja, "Autorizar o desconto" fica ativo e a recusa "Escolha o gestor" cai
  num campo que não está na tela. Depois de "Tentar de novo" o foco não vai a lugar definido. A releitura que falha ao
  reabrir esconde a lista já guardada. No rótulo, `gestores === null && !falhaDeLeitura` é condição morta, e a `m289` exige o literal.
- **`FormSheet`: na recusa, o `scrollIntoView` rola o painel inteiro uns 18 px e corta o título** (visto em 1300x900, na
  compra sem produto). Vale para todo formulário do kit; o arquivo não mudou nesta entrega.
- **Rótulo "Outras despesas (R$)"** quebra em duas linhas no painel da nota impressa, no computador, e desalinha o campo.
- **Roteiros:** `ir()` de `_lib.py` espera 240 s num "não encontrado" sem `main` (páginas de impressão), e por isso o
  `emporio-compra-sem-nota` tem um `ir_folha` próprio. No `manual-emporio`, `preparar_b3()` só roda quando o filtro `FIGURAS`
  é só da B3 (pedir `compra-bipar` junto com outra figura dá 6 falhas), e `transferencia-nova` escolhe o produto sem
  conferir: a figura pode sair sem produto e com ok.
- **`m289`: o literal `"ncm:"` é frouxo.** Quem prova o envio do NCM é o roteiro `emporio-notas-digitada`.
- **Olho humano:** a folha do Gestor em papel ou PDF, celular de verdade (390 px é emulação), foco só por teclado, e o selo
  com contorno fora do Empório (as variantes `default` e `gray` do `Badge` mudaram no Tibé inteiro).

### 5.81 Empório, A pagar: a lista sem filtro para nas 200 primeiras linhas

A parte urgente fechou em 30/12 (Q649 a Q651): o corte conta linhas, e as comissões de mesmo nome, loja e vencimento valem uma.
Continua aberto:

- **Mais de 200 linhas diferentes** são cortadas, com o aviso embaixo da lista. A saída completa é paginar.
- **Com um cartão escolhido**, a folha imprime o recorte inteiro e a tela mostra 200 linhas.
- **"Imprimir marcadas" leva os ids no endereço**, e por isso para em 500 marcadas, com aviso (Q652). A Vercel recusa endereço
  acima de 14 KB (documentação dela). Para tirar o limite: mandar as marcadas por outro caminho.
- **Pagar centenas de contas de uma vez** faz umas 23 consultas por conta, numa transação de 30 s. Medido em 30/12 no banco local,
  com a máquina ocupada: 156 contas em 7,6 s, o que projeta o estouro perto de 600 ali. Em produção não foi medido, e a rede entre
  a Vercel e o Neon pode trazer o estouro antes. Nele nada é gravado. Para fechar: ler a empresa e gravar as baixas em lote.

### 5.80 Empório, segmento do produto (Q632 a Q637): o que ficou para depois

- **Arquivar um segmento durante um lote não interrompe o lote:** os ativos são lidos uma vez, antes das transações. Os
  produtos seguintes ganham o segmento já arquivado e saem de "Sem segmento". Para fechar: reler `archived_at` dentro da
  transação de cada produto.
- **A ficha manda a lista inteira de segmentos.** Quem abriu a ficha antes de um lote e muda um segmento nela tira o que o
  lote acrescentou. O Histórico registra.
- **Lote grande:** uma transação por produto, como o lote de lojas (5.79). No Docker, 500 produtos levaram 4,5 s com a máquina
  ocupada; no Neon não foi medido.
- **"Itens por página" em Produtos ignora filtro ainda sem "Buscar"** (`PaginacaoDaUrl`): a loja escolhida continua na tela e
  não vale. O filtro de segmento tinha a mesma falha e foi consertado; o componente é usado em várias listas.
- **A API devolve `stock_value` ao Gestor também para lojas que não são dele** (`stock/consolidated`), porque quantidade e
  custo médio dessas lojas ele já lê (Q128). A tela e a folha somam só as dele.
- **`/docs/api`:** os três campos novos (`stock_value`, `no_cost_stores`, `negative_stores`) também saem em
  `products/:id/stock` e `stock/restock`, sem menção.
- **`estoque-a4.tsx` importa `formato` da pasta de telas** (`UNIDADE_BASE_SUFIXO`, `numeroBr`). É o único de `src/components`.
- **Por decisão, não por falta:** máquina usada fica fora do segmento (D3), e produto em dois segmentos entra no total de
  cada um, então somar as folhas passa do estoque real.

### 5.79 Empório, produto por loja (Q638 a Q648): o que ficou para depois

- **Lacrado e avulso que se anulam:** com estoque negativo permitido, a loja sai da lista quando o total é zero, mesmo com
  lacrado positivo e avulso negativo. O par continua à vista no Estoque, marcado como fora das lojas do produto.
- **Marca "estimado" do consolidado:** some quando o par escondido, zerado, era o único com entrada sem custo. Quantidade e
  custo médio não mudam.
- **Etiquetas sem nenhum produto:** quando todos os produtos são de lojas que a pessoa não acessa, a lista chega vazia e a
  tela ainda manda definir o preço. Para fechar: `itensDeEtiqueta` informar que houve produto filtrado.
- **Leitor no Vender:** um trecho de 8 a 14 dígitos que casa só parte do código de um produto de outra loja mostra a frase
  da busca por nome, e não a do leitor.
- **Lote grande:** cada produto que muda faz 7 idas ao banco. No Docker, 100 produtos levam 1,15 s e 500 levam 5,38 s; em
  produção a latência soma. A conta da cliente tem 86 produtos.
- **Produto criado já restrito** não ganha linha própria no Histórico: só "Cadastrou o produto".
- **O resumo do lote não conta** o produto que já estava com a lista pedida: 3 marcados podem dar "1 produto atualizado" e um
  recusado, sem dizer nada do terceiro.
- **`gravarLojasDoProduto` sobre produto existente exige transação serializável:** a recusa por saldo lê o estoque dentro dela.
  Hoje só o `PUT /products/stores` chama assim. Um chamador novo sem isso deixa passar uma entrada simultânea.

### 5.78 Empório, ajustes de 29/12, plano 2 (Administrativo, Q624 a Q631): o que ficou para depois

- **O Administrativo ainda estima dois saldos por tentativa.** O da gerência: abrir o caixa com justificativa e um
  reforço alto; o 409 sai sem gravar, e o primeiro valor aceito diz o teto (e deixa um caixa aberto). O de gaveta
  fechada: conferir de centavo em centavo. Para fechar: registrar no Histórico a tentativa recusada.
- **Vende e recebe no caixa que outra pessoa abriu**, como o Vendedor, sem ver saldo. Travar pararia a loja de um caixa só.
- **Contas sem aviso ao Financeiro:** despesa fixa do Gestor, frete da venda, Vendeu Pagou e conta paga que cai na
  aprovação. A Q630 enumera avulsa, compra e nota. E o envio desiste em 4 segundos (`TETO_MS`), sem repetir.
- **Voltar o código com alguém já Administrativo** (ou Fiscal) quebra a leitura dessa pessoa: o client antigo do Prisma
  não conhece o valor do enum. Antes de um rollback, troque a função dela.
- **Nomes `...DoFiscal`** (`ehAContaDoFiscal`, `recusaDeDesfazerDoFiscal`, `recusaDoFiscalNoCancelamento`) valem para as
  duas funções de `lancaSemPagar`. Só nome.
- **`m283` compara tabelas, não chama action:** desfazer a regra de uma rota não a reprova. Quem prova é a matriz por
  HTTP (`npm run administrativo:matriz`), que pede o `next dev` e não roda no CI.
- **Roteiro de navegador pode seguir com o usuário anterior:** `entrar()` (`scripts/navegador/_lib.py`) troca o cookie e não
  confere quem ficou logado. Uma vez, sob carga, o `emporio-informacao-amarrada` leu a tela do Gestor com os números do
  Dono; repetido duas vezes, passou. A causa provável é resposta atrasada regravando a sessão, não provada.
- **`/docs/api` antigas** (`bank-accounts`, `boletos/:id/pay` e `to-fiado`) omitem o Financeiro na lista de quem pode.

### 5.77 Empório, ajustes de 29/12, plano 1 (Q615 a Q623): o que ficou para depois

- **Repetir o envio da troca não avisa a falta na gaveta:** com a mesma `operation_key`, `trocarAction` devolve
  `cash_shortfall` nulo, como a spec pede. Quem perdeu a primeira resposta por queda de rede não vê o aviso.
- **A conferência 23 não vê** cadeia (`produtos.filter(...).map(`), `(produtos ?? []).map(`, outro nome de variável nem
  lista passada por propriedade a um `Select` genérico. Lista nova com outro nome entra em `LISTA_QUE_CRESCE`.
- **O par `atencao-tinta` sobre `superficie`** (o toast de atenção) está fora do `check-contraste.ts`. Conta feita à mão:
  cerca de 5,0:1.
- **Arrastar a seleção de um texto para fora da `EscolhaComBusca`** fecha a lista: o navegador manda o clique no alvo de fora.
- **Manual:** as figuras (`manual-emporio`, `manual-gifs`) ainda mostram os campos sem busca e os cheques abertos. As três da
  compra foram refeitas em 30/12.

### 5.76 Empório, ajustes de 28/12, Entrega A (Q592 a Q614): o que ficou para depois

- **Vendedor e Caixa alcançam valores da fazenda pela API:** `GET /api/v1/contacts/:id` devolve a eles o valor das
  negociações e dos serviços do contato, e as rotas vizinhas os deixam listar, editar e arquivar clientes fora do
  Histórico do Empório. Já era assim; a entrega fechou só para o Fiscal. Para fechar: o usuário decide,
  e a recusa passa a valer para quem é só do Empório.
- **O Fiscal lê "Fiado em aberto" em Vendas** (total da lista e "O cliente ainda deve" na ficha). A Q614 libera Vendas e a
  Q613 fecha o fiado; a spec não diz qual vence. Decisão do usuário.
- **Pelo id, o Fiscal abre a despesa de devolução de venda** (valor e gaveta, sem nome do cliente). Nenhum link leva lá.
- **A trava 4b da `m275` não vê rota sem `guard()`** (só `getSessionUser`), fora de `/emporio`.
- **Nas Pagas com período, conta sem vencimento** sai do cartão "A vencer" sem aviso.
- **Com período, o resumo lê as pendentes duas vezes.** O número sai certo; é custo de consulta.
- **Correção de nota com produto arquivado** não oferece Bonificação na tela.
- **Conta de nota desfeita e depois desarquivada** fica editável como avulsa: a nota já não aponta para ela.

### 5.75 Empório: defeitos achados ao enxugar comentários (28/12), lidos no código e não reproduzidos

- **"A pagar" do Hoje soma no máximo 500 contas** (`lerResumoHojeAction`, em `emporio-financeiro.ts`): a contagem é do
  filtro inteiro, o total é o da lista. Só erra acima de 500 contas vencidas ou do dia. Para fechar: somar no banco.
- **Despesa fixa automática com pagamento parcial** (`garantirUmMes`, em `emporio-despesas.ts`): só `status` "paid"
  impede refazer a irmã cancelada; a edição usa `comPagamento`, que conta o parcial. O mês poderia somar mais que o
  modelo. Falta saber se algum caminho chega a esse estado.

### 5.74 Empório, fechamento com a gerência e saldo no dia (Q587 a Q591): o que ficou para depois

- **Dentro de um mesmo dia o saldo corrido do extrato pode ficar negativo:** a conferência é pelo fim de cada dia, porque
  a tela manda só o dia. O fim do dia fica certo.
- **Gaveta com dia já negativo no passado** (dado de antes desta entrega) recusa saída datada até aquele dia. A data de
  hoje funciona. Em 24/12, em produção, nenhuma gaveta nem gerência estava assim (conferido só lendo).
- **`piorSaldoDesde` lê uma linha por movimento desde a data informada**, e a data do pagamento não tem piso: um pagamento
  datado de anos atrás numa gaveta movimentada fica lento. O resultado sai certo. Para fechar: agrupar por dia no banco.
- **A frase diz o dia sem o ano** ("Em 20/12 havia..."), e um dia do ano passado se confunde com o deste ano.

### 5.73 Empório, ajustes de 24/12, Entrega 1 (Q571 a Q586): o que ficou para depois

- **NFS-e gerada pelo sistema da prefeitura** (`ambGer` 1) é recusada com `NFSE_PREFEITURA`. Para fechar: uma amostra
  real, que mostre quem assina o arquivo.
- **NFS-e em situação diferente de 100** (substituição, decisão judicial) é recusada com `NFSE_SITUACAO`. Para fechar:
  conferir a tabela oficial de `cStat` e uma amostra.
- **Número da NFS-e acima de 2.147.483.647** é recusado com `NFSE_NUMERO`, porque a coluna é inteira de 32 bits. Para
  fechar: migração da coluna.
- **Imposto retido da NFS-e não é lançado:** a conta a pagar nasce pelo valor líquido, e a retenção fica só nas
  informações da nota. Para fechar: decidir com a Agromax se ela quer a guia do imposto como outra conta.
- **A gerência só paga pelo A pagar.** Compra, nota lançada à vista, custo de máquina e lote continuam só com gaveta e
  conta, por decisão do usuário (24/12). Para fechar: pedido da Agromax.
- **NFS-e só entra pelo XML.** O Bipar reconhece a chave de 50 e recusa com `CHAVE_DE_NFSE`; a Nota digitada também.
  Para fechar: decidir o que ler do QR Code, que traz só a chave.
- **Imagens do Manual:** as que mostravam o menu antigo foram refeitas em 24/12 (novo produto, nova compra, apresentações).
  Sobra: no banco do desktop a lista de fornecedores e a de produtos trazem nomes de teste, e a figura
  `fornecedores-lista` perde a marca 4. Para fechar: um cenário de demonstração limpo antes de refazer.
- **Leitura da NFS-e provada com uma única nota real.** Prestador pessoa física e nota com retenção só foram provados com
  XML fabricado.

### 5.72 Empório, limpeza dos grupos 1 a 3 (Q563 a Q570): o que ficou para depois

- **Nota só de brindes com frete cobrado** não lança, e a frase da recusa aponta uma saída que não resolve. Nenhum caso
  real até hoje.
- **Brinde em uso e consumo junto de mercadoria:** a tela pede o centro de custo da despesa, embora ela valha zero. O valor e
  a etiqueta da nota estão certos.
- **Suíte `m4` no banco do desktop** passa do tempo: a rotina diária percorre as 1.258 contas de teste acumuladas. Num
  banco local vazio (migrado e com o seed), `m4`, `m19` e `m24` passam.
- **Compra pela API com o instante exato de 21h de Brasília** (meia-noite UTC) é lida como só o dia. A tela manda
  meio-dia.
- **Importador de centros de custo:** prazo de 60 s por transação e 8 tentativas; no pior caso a espera é longa.
- **Conflito de gravação em SQL cru** que sobra das 8 tentativas vira 500, sem a frase de "tente de novo".
- **Histórico:** texto que não é data na URL ainda não é recusado.
- **Miniatura:** o Blob que demora mais de 8 s responde 502; a ficha mostra o ícone no lugar da foto.
- **Período em ordem:** a regra tem suíte (`m266`); a ligação em cada tela só foi provada no navegador em Vendas.
- **Certificado de teste:** cada suíte usa o próprio arquivo, mas o cenário `emporio-a-vista` ainda apaga o arquivo
  fixo que outro cenário tenha deixado.

### 5.71 Empório, ajustes de 23/12 (Q539 a Q553): o que ficou para depois

- **Item lançado como Despesa antes de 23/12** aparece como "Outra despesa" na ficha da nota: não há como saber qual das
  duas a pessoa escolheria. Valor e conta não mudam.
- **O aviso de frete já lançado** só acha a conta cuja venda teve a transportadora informada.
- **Ficha do fornecedor:** o total soma todas as lojas, e "Ver no A pagar" respeita a loja do topo.

### 5.69 Empório, vários XMLs de uma vez em Notas recebidas (Q508 a Q510, 16/12): o que ficou para depois

Triados em 16/12/2026. Plano `2026-12-16-emporio-notas-em-lote.md`, branch
`emporio-notas-em-lote`, só tela. Juiz Sonnet 6/10 na primeira rodada (o
limite do servidor de 30 importações por pessoa em 10 minutos não casava com
o lote; virou a Q510 e a Task 4) e 8/10 na segunda, sem achado médio ou alto.

- **429 sem o código do Tibé:** a fila só espera por `RATE_LIMITED`; um 429 de
  borda externa (proxy, CDN) sem corpo JSON chega como `ERROR` e cada arquivo
  seguinte vira recusado. A rota do Tibé sempre manda `RATE_LIMITED`.
- **Parar no meio do aceite em lote** não deixa frase na tela: as linhas não
  enviadas voltam a "Assinatura não oficial" e o botão volta, o que permite
  repetir; o fim é anunciado só ao leitor de tela.
- **Lote longo:** com a fila, 100 arquivos levam de 20 a 30 minutos com o
  painel aberto (as tentativas barradas também contam, mas a janela fixa não
  renova). Se pesar, a fila no servidor em segundo plano (descartada na Q510).
- **Sem anúncio ao leitor de tela** quando todos os arquivos são recusados na
  própria tela (a lista aparece na hora); 401 no envio de um arquivo só segue
  com a recusa do servidor no rodapé, como antes da frente.
- **Não provado contra o mundo:** a 31ª importação real contra o Redis (o
  roteiro simula o 429 e encurta a espera); o cleanup do painel desmontado
  durante a espera; o fechamento real de aba com `beforeunload`.
- Não visto por olho humano: o painel com 40 arquivos reais no celular; a
  etiqueta "Esperando" (cinza claro sobre branco, fraca mas legível nas fotos
  de 16/12).

### 5.68 Empório, o crédito do franqueado de volta e a IE da loja (Onda D, Q504 a Q507, 15/12): o que ficou para depois

Triados em 15/12/2026. Plano `2026-12-15-emporio-onda-d-credito-do-franqueado.md`,
branch `emporio-onda-d-franqueado`. Juiz Sonnet 8/10; revisão final com uma
onda única de correção, re-revisada sem achado novo importante.

- **Uma venda da Q490, não duas:** o ensaio em produção mostrou que a venda 4
  é anterior à Onda C (paga com o crédito) e só a 5 fica com
  `franchisee_credit_charged = false`. A medição anterior estava 3 horas
  deslocada: o driver `pg` lê `timestamp without time zone` como hora local
  nesta máquina. Script de leitura de produção que compara horário tem de usar
  `created_at::text`.
- **Brinde na última linha do impresso:** `fecharLinhasNoTotal` põe o centavo
  de sobra na última linha; se ela for brinde (R$ 0,00) e a sobra negativa, a
  linha sai com -0,01. Sem caso real com os preços de hoje; o total impresso
  continua certo.
- **Lacunas de teste:** devolução paga por boleto numa venda cobrada; o acordo
  misto na ordem inversa (a venda da Q490 devolvida antes); a varredura de
  arredondamento da `m237` lê o valor pela frase da recusa (frágil se a frase
  mudar).
- **Orçamento salvo na janela da Q490 e faturado depois:** a venda nasce
  cobrando o crédito, e o papel do orçamento impresso antes mostrava o total
  sem ele. Nenhum caso em produção.
- **Saldo de repasse no Resultado:** "Créditos de franqueado (repasse)" desconta
  o pago, que inclui o pagamento do crédito da venda da Q490 (que não está no
  recebido): pode ficar R$ 10 abaixo do real.
- **Cenário do `emporio-vendedor`:** agora arquiva no banco de dev os vendedores
  ativos que não são dele; roteiro que precise deles os recria.
- **Não visto por olho humano:** o campo "Inscrição estadual" no cadastro da
  loja no celular, o cabeçalho "CNPJ · IE" com IE longa no cupom de 80 mm.

### 5.67 Empório, correções do juiz final da frente de 14/12 (Q502, Q503, 15/12): o que ficou para depois

Triados em 15/12/2026. Plano `2026-12-15-emporio-correcoes-do-juiz-final.md`,
branch `emporio-frente-14-12-juiz-final`. Juiz Sonnet 8/10; revisão final
com uma onda única de correção, re-revisada limpa.

- **Material de uso (C1):** o fornecedor emite como venda comum (5.102), e a
  sugestão diz Mercadoria. Quem lança troca uma vez e o vínculo aprende.
- **Cenário do Manual (`_cenario-emporio-notas-b3.ts`):** ainda usa CFOP de
  entrada (1102, 1910); a figura sai igual, mas a nota não é como a real.
- **`NFE_CERTIFICADO`:** o certificado ilegível vai ao Histórico sem emissor
  (não há emissor para ler), só com o SHA-256.
- **Não visto por olho humano:** o aviso do fornecedor arquivado e a linha
  "Achado pelo código de barras" no celular e no tema escuro.

### 5.66 Empório, bipar a nota e o Manual das notas (Onda B3 de 15/12): o que ficou para depois

Triados em 15/12/2026. Plano `2026-12-15-emporio-onda-b3-bipar-e-manual.md`,
branch `emporio-notas-onda-b3`. Juiz Sonnet 9/10 sem achado importante; onda
única de correção revisada limpa.

- **Existência dentro da conta:** quem recebe compra descobre, pelo bipar, se
  uma chave é de nota pendente, descartada, só de despesa ou de outra loja
  (chamadas C1 a C4, aprovadas). Nada de valor, item ou fornecedor vaza.
- **Data do recebimento:** `received_at` guarda dois formatos (o instante
  real quando o recebimento é hoje; a meia-noite UTC da data escolhida na
  compra lançada já recebida). A tela do bipar lê os dois por
  `diaDoRecebimento`; o certo seria o servidor gravar um formato só.
- **Testes:** os dois confere de foco das Notas recebidas vêm do kit
  (`FormSheet`) e não foram vistos reprovando; Enter duplo do leitor dispara
  duas buscas (só leitura, inofensivo); esperas fixas curtas no roteiro.
- **Figuras:** a tela diz "40 sc" (sufixo do kit), não "40 sacas"; no
  celular, a bolinha 1 da figura `notas-recebidas` encosta no rótulo
  Situação do filtro.
- **Não visto por olho humano:** o leitor de código de barras físico, o
  Bipar nota no celular de verdade, a borda do bloco do resultado, o aviso
  do receber com o painel fechado.

### 5.65 Empório, lançar a nota recebida (Onda B2 de 14/12, Q501): o que ficou para depois

Triados em 14/12/2026. Plano `2026-12-14-emporio-onda-b2-lancar-notas.md`,
branch `emporio-notas-onda-b2`. Juiz Sonnet 8/10 sem achado importante; onda
única de correção revisada limpa.

- **Data padrão da compra:** a nota começa com a data de emissão (spec e
  plano); o juiz sugeriu a de hoje. Fica como está até a Agromax pedir.
- **Servidor:** voltar a nota para pendente não é serializável; a descrição
  da conta é fixa ("Compra de mercadorias"); `avisarAprovadores` sem teste;
  a categoria é criada fora da transação (herdado da compra).
- **Testes:** o confere do link "Abrir o caixa" no roteiro não foi visto
  reprovando.
- **Não visto por olho humano:** o painel de lançar no celular, o link
  "Abrir o caixa" dentro do campo, a criação do produto pela nota.

### 5.64 Empório, B1 revisada: XML do FSist aceito e nota por CPF (Q499, Q500, 14/12): o que ficou para depois

Triados em 14/12/2026. Plano `2026-12-14-emporio-onda-b1-fsist-e-cpf.md`,
branch `emporio-notas-onda-b1` (rebaseada sobre a `main` `5988242a`),
`58bea08e..` o commit do handoff. Juiz Sonnet 8/10 (a regra da Sefaz olhava o
titular inteiro; corrigida), onda única de correção revisada limpa.

- **Troca pela original:** nota aceita como não oficial, mesmo descartada,
  bloqueia o XML original da mesma chave (`NFE_REPETIDA`, situação
  Descartada). Não há caminho de trocar a cópia do FSist pela original; o
  conteúdo é o mesmo, só muda a assinatura. Decisão de produto pendente.
- **Ordem das recusas:** a cópia do FSist repetida, sem o aceite, devolve a
  recusa da cadeia antes da de nota repetida; com o aceite, vale a repetida.
- **Regra da Sefaz:** reconhece pelo CN do titular ("SECRETARIA" e
  "FAZENDA", ou "SEFAZ") e exige CNPJ no certificado; continua heurística de
  nome, e um e-CNPJ comum com "SECRETARIA DA FAZENDA" no CN passaria. Conferir
  com um certificado real de nota avulsa quando aparecer.
- **Histórico:** a recusa da cadeia não grava Histórico (só o aceite grava); o
  nome de quem assinou fica só no texto do resumo; `nota.recusada_certificado`
  pela rota segue sem teste (a assinatura falha antes numa nota inteira).
- **Tela:** se o reenvio com aceite for recusado de novo pelo mesmo motivo, o
  diálogo fecha sem dizer que o aceite foi tentado; o selo "Assinatura não
  oficial" usa o mesmo tom do "Pendente" e quase não se destaca do fundo.
- **Corte do nome:** `cortar` conta unidades UTF-16 e pode partir um par
  substituto na posição 119 (só o texto exibido).
- **Tema escuro:** o app não tem; `globals.css` só define `:root`. As linhas
  "no tema escuro" das pendências de olho humano não têm efeito.
- **Não visto por olho humano:** o aviso e o diálogo no celular.

### 5.63 Empório, abas Pagas e Recebidas (Q498, 14/12): o que ficou para depois

Triados em 14/12/2026. Spec `2026-12-14-emporio-abas-pagas-e-recebidas-design.md`,
branch `emporio-abas-pagas-recebidas`. Juiz Sonnet 9/10, sem achado
importante; o período que se perdia ao trocar de aba no A pagar foi corrigido
na hora (não passou pelo roteiro de novo, só `tsc`, `lint` e `check`).

- **Prioridade:** `?cheques=a_completar&ver=recebido` abre Recebidas na
  página, mas `abaDoReceber` (testado na `m133`) dá cheques. Nenhum link gera
  essa combinação.
- **Celular:** no A receber são 6 abas, e Recebidas cai na segunda linha.
  Existe e cabe na largura, mas não aparece sem rolar.
- **Roteiro:** a prova nos dois sentidos plantou a falha só no A pagar.
- **Manual:** a figura `financeiro-pagar` foi regravada com a conta do seed
  poluída por cenários (9 empresas, por isso o filtro Empresa; contas "Tes
  Alfa Conta" e "Fornecedor de teste"; valores de outras rodadas). A figura
  antiga já mostrava "Tp Conta A". Imagem limpa pede um seed de manual enxuto.

### 5.62 Empório, vendedor com comissão (Onda C de 14/12): o que ficou para depois

Triados em 14/12/2026. Plano
`2026-12-14-emporio-onda-c-vendedor-e-comissao.md` (Q490 a Q495), branch
`emporio-onda-c-comissao`, `00cbb16d..` o commit do handoff. Juiz Sonnet
8/10, onda única de correção revisada limpa (15 de 15), `test:all` 227/230
(`m70` e `m155` como na 5.60; `m136` contava 32 partes do Manual e foi
corrigida para 33).

- **Cadastro:** a migração liga vendedor só a quem já é usuário numa conta com
  o Empório ligado (`TenantFeature`); usuário criado depois vende sem vendedor
  até alguém ligar pela tela de Vendedores (não há vendedor automático ao
  convidar). O pagamento do vendedor não tem FK para caixa, turno e usuários.
- **Pagar e cancelar:** cancelar mapeia qualquer recusa do turno para
  `CASH_SESSION_CLOSED`; pagamento sem movimento de saída vira erro 500 sem
  teste; `amount` com mais de 2 casas é arredondado em silêncio (igual ao
  franqueado); o saldo da lista é lido fora de transação (só exibição).
  Cancelar pagamento de franqueado continua não existindo (§11.4).
- **Venda:** a ficha e a lista não mostram quem
  lançou quando não há vendedor.
- **Resultado:** a margem por produto e a lista de venda com margem negativa
  não descontam a comissão, então não fecham com a margem do mês.
- **Aba Itens:** link salvo com `?vendedor=<id de usuário>` abre vazio, sem
  aviso (o filtro passou a ser o vendedor do cadastro).
- **Roteiros:** os confere novos de F8, teclas 0 a 9 e vendedor herdado do
  orçamento não foram provados plantando defeito; a conta de dev tem mais de 9
  vendedores; outros `_cenario-emporio-*` que criem loja sem `company_id` podem
  seguir morrendo em "Escolha a empresa." (corrigidos: franqueado,
  balcao-rapido, vendedor, orcamento, ux-onda3, contas-pix, f6b).
- **Manual:** a figura `balcao-cliente-vendedor` esconde os vendedores de
  resíduo de teste da conta de dev, e por isso a numeração pula de "Sem
  vendedor" para o 6. Limpar os vendedores de resíduo do seed (ou um cenário
  com vendedores só de demonstração) devolve 1, 2, 3.
- **Decisão pendente do usuário:** a comissão do vendedor aparece na ficha da
  venda para qualquer papel que a abre.
- **Não visto por olho humano:** telas de Vendedores e o campo Vendedor no
  celular (360 px) e no tema escuro; Resultado e Relatórios com Comissões;
  devolução e cancelamento de venda com comissão na tela.

### 5.61 Empório, notas recebidas pelo XML (Onda B1 de 14/12): o que ficou para depois

Triados em 14/12/2026. Plano
`2026-12-14-emporio-onda-b1-notas-recebidas.md` (spec §5.1 a §5.3 e §6),
branch `emporio-notas-onda-b1`, `ffbc060e..058aa7c9`. Juiz Sonnet 9/10, onda
única de correção, `test:all` 227/230 antes da onda (`m70` e `m155`
conhecidas; `m130` corrigida na onda).

- **Antes do merge, falta prova com o mundo:** 2 ou 3 XML reais da Agromax
  pelo `scripts/_conferir-nfe-real.ts` (os XML ficam fora do git). O leitor é
  estrito (aviso do xmldom vira `NFE_ILEGIVEL`): é a nota real que diz se
  recusa nota legítima.
- **Pergunta aberta para a Agromax:** compram de produtor rural com NF-e
  emitida por CPF? A B1 recusa emitente CPF.
- **Segurança, aceito por decisão:** a cadeia não confere keyUsage, pathLen
  nem revogação (CRL); a tela avisa que o cancelamento não é conferido. A raiz
  da ICP-Brasil não tem a validade conferida (âncora de confiança). A
  validade usa `dhEmi` (data do emitente), como a spec §6.4 pede.
- **Banco:** `imported_by` aponta para `User` com `Restrict`
  (`discarded_by` é `SetNull`); a exclusão do tenant com notas passou na `m227`, mas a ordem da
  cascata não é garantida. Trocar por `NoAction` numa migração futura, se
  falhar.
- **Código:** `normalizarCnpj` aceita máscara; o corte por tamanho é por
  unidade UTF-16; a permissão é conferida depois do `Content-Length` na rota;
  `sha()` faz uma consulta a mais; `file_name` sem limite na coluna; a
  corrida de dois importes do mesmo fornecedor novo depende de temporização no
  teste; a rota lê o corpo com teto e faz `JSON.parse` do texto, que, ao
  contrário do `request.json()`, não tira um BOM no início do corpo (a tela
  não manda BOM).
- **Testes que faltam:** assinatura rsa-sha256 com digest sha256,
  intermediária que não é CA, cadeia com mais de 6 elos.
- **Telas:** o filtro de fornecedor é um Select (fica longo com muitos
  fornecedores); as ações de Compras ficam sempre num `div`.
- **Roteiro:** o fechamento do painel de descarte não é conferido;
  `.tibe-icp-teste.pem` fica na raiz se o roteiro cair no meio (é gitignored).
- **Não visto por olho humano:** Notas recebidas (lista, detalhe, importar e
  descartar) no celular e no tema escuro.

### 5.60 Empório, saldo projetado e insumo (Onda A de 14/12): o que ficou para depois

Triados em 14/12/2026. Plano
`2026-12-14-emporio-onda-a-saldo-projetado-e-insumo.md` (Q480, Q486, Q487),
branch `emporio-notas-e-saldo-projetado`, `16cd0137..11bae051`. Juiz Sonnet
8/10, onda única de correção revisada limpa, `test:all` 224/227.

- **Código:** o bloco do `Field` de insumo se repete em dois formulários
  (`produto-novo-form.tsx` e `dados-comerciais-form.tsx`); a consulta do
  `manter` roda com `in` vazio quando não há o que manter.
- **Roteiro:** a conferência da etiqueta "Insumo" no `emporio-onda-a` pega
  qualquer folha com esse texto exato fora de tabela e rótulo; hoje só a
  Badge o tem.
- **Não visto por olho humano:** a faixa "Daqui para frente" e o selo
  "Agendado" no celular e no tema escuro, os interruptores de insumo e de só
  para compra no celular, e as páginas novas do Manual.

### 5.59 Empório, ajustes do financeiro: o juiz final da frente

Triados em 09/12/2026. Juiz Opus 5.5 sobre `c4154836^..89d97330` (as seis
ondas), nota 7/10.

- Os dois Importantes (saldo negativo com pagamento agendado; adquirente que não arquivava) estão resolvidos no código:
  a recusa usa o saldo com os agendados e a trava por taxa vigente saiu.
- **Menores:**
  - despesas fixas antigas, sem destinatário, seguem gerando contas "Sem destinatário" todo mês (Q454), e a lista não sinaliza o modelo sem ele;
  - a ajuda do subcentro (A9) não chegou a `lancamento-direto-form.tsx` nem a `conta-a-receber-form.tsx` (rótulos diferentes de "Subcentro");
  - editar uma venda antiga parcelada na Da Mata (crédito com parcelado desligado, Q451) grava parcela única sem a pessoa perceber;
  - o relatório do turno agrupa por `kind`: a forma "outro" aparece como "Crédito" e a parcelada como "Parcelado";
  - no A receber por título, a recusa do cheque cai em `linhas`, longe de `CamposDoCheque`, que não tem `error=`;
  - o Manual ainda diz "cancelar conta" (`partes-tarefa-4.tsx`, agora é Arquivar) e "parcela com a bandeira" (`partes-tarefa-2.tsx`, venda nova sem bandeira).
- **O juiz não julgou:** navegador, produção (resultado da conversão), o script
  de conversão por inteiro, o desfazer depois do 5b, e as suítes antigas
  (m83 a m192).
- **Onda 7 (09/12, plano `2026-12-09-emporio-ajustes-financeiro-onda-7.md`)
  resolveu** os dois importantes e cinco dos menores: Q478, adquirente,
  relatório do turno, cheque no campo, Q479, ajuda do subcentro e Manual.
  O que sobrou:
  - despesas fixas antigas sem destinatário: fora da onda por decisão (nenhuma a pagar ativa em produção em 09/12);
  - no fiado, a recusa do cheque de uma linha extra aparece no bloco do cheque principal quando o principal também é cheque, e em "Outros meios" quando não é (o servidor não diz de qual cheque é);
  - Q479 seguida ao pé da letra: numa forma que aceita as parcelas originais, a edição em 1x passa (a pessoa vê "Venda original: crédito em Nx."); a mensagem cita só o primeiro parcelado da original;
  - o caso 6 da `m217` usa a compra com data futura (a transferência interna não aceita data); franqueado, estorno e transferência entre contas só são cobertos pelas suítes antigas;
  - não visto por olho humano: os avisos e a linha "Venda original" no celular e no tema escuro, e o Manual.

### 5.58 Empório, ajustes do financeiro Onda 6: o que ficou para depois

Triados em 09/12/2026. Plano
`2026-12-08-emporio-ajustes-financeiro-onda-6.md` (o Caixa em abas; Q474 a
Q477, C200 a C206, sem migração), juiz Sonnet 8,5/10, `86953591..26aee892`.

- **Decisões tomadas sem o usuário:**
  - sai do Caixa o aviso "As taxas de cartão agora ficam em Configurações" (as taxas viraram formas na Onda 5a);
  - o rótulo "Gavetas (N aguardando)" avisa o Financeiro, que abre em Contas;
  - a marca 3 da figura `caixa-gaveta` diz "As abas do Caixa. Cada pessoa vê as abas do seu papel, e quem trabalha na loja abre em Gavetas.", e não lista as cinco (a persona vê três).
- **Código:** o JSX das seções Gavetas, Cheques e Movimentos ficou sem reindentar dentro do `aba === ...`; o `financeiro-hoje.tsx` mantém um `enderecoDoCaixa` local com o mesmo nome do de `dinheiro-telas.ts`; `listarEstabelecimentosAction` e a leitura das transferências entre empresas rodam em toda aba.
- **Roteiros que reprovam por causa fora da onda (telas não tocadas):**
  - `emporio-cartoes` (1 falha): abrir Configurações cria as formas iniciais (Cielo, Stone, Mercado Pago, Mercado Livre) na conta do seed, e o cenário só apaga as "Crt ";
  - `emporio-desconto-e-lote` (9) e `emporio-data-da-baixa` (4): esperam o fiado por cliente, e desde a C73 o A receber abre por título; falta provar a troca para `?modo=cliente`;
  - `emporio-ux-onda4` (2): no fiado a 390 px o botão Receber passa da tela (x=426), provavelmente pela coluna "Marcar" do lote.
- **Cenários que deixam resíduo no banco local:** `emporio-titulos-e-previsao` deixa um título "Tp Mensalidade" pendente que quebra a rodada seguinte; `emporio-tesouraria` deixa "Tes Alfa" e "Tes Beta" ativas (derruba outros cenários em "Escolha a empresa."); `_cenario-emporio-titulos-e-previsao` e `_cenario-emporio-financeiro-acordo` gravam alçada de R$ 500 no tenant do seed (o do estorno agora zera).
- **Roteiros, conferências fracas:** na tesouraria, a espera por "Caixa" vale pelo cabeçalho; na paginação, `"pagina_mov=3" in caminho()` é verdadeiro por construção, e a independência das duas listas agora é provada por URL e pela outra aba.
- **Figuras:** no celular de `caixa-cartao-cheques`, o botão "Devolução temporária" encosta na borda do contorno da marca 2.
- **Não visto por olho humano:** as abas no celular de verdade (a prova foi por emulação de 390 px) e no tema escuro, e a reação da Agromax.

### 5.57 Empório, ajustes do financeiro Onda 5b: o que ficou para depois

Triados em 08/12/2026. Plano
`2026-12-08-emporio-ajustes-financeiro-onda-5b.md` (C195 a C199, sem
migração), juiz Sonnet 9/10, `bdf2f5e3..01bf2dd6` mais a correção final.

- **Decisões tomadas sem o usuário:**
  - parcela aberta, para o "Recebido com taxa", é a não conferida e não antecipada, tenha caído ou não (a caixa do "Antecipar" continua só com parcela futura);
  - a taxa vazia é recusada pela tela: a pessoa digita 0 de propósito;
  - a corrida perdida responde "Esta venda não tem parcela de cartão a receber."; o conflito esgotado com a venda ainda aberta responde "Outra pessoa mexeu nesta venda ao mesmo tempo. Recarregue e tente de novo.", no rodapé.
- **Servidor:**
  - o conflito esgotado com a venda ainda aberta não tem teste (exigiria forçar erro de serialização repetido);
  - a recusa do mês fechado por causa da data antiga de uma parcela aparece no campo "Data do recebimento", porque a tela não tem campo de parcelas;
  - uma taxa com fração de centavo (0,004) arredonda para zero sem recusa (a tela só aceita centavos);
  - a `m213` lê o dia de hoje pelo relógio e tem um check aninhado difícil de ler.
- **Tela e Manual:**
  - o campo "Data do recebimento" não tem `max`;
  - não há figura do Manual da lista de cartões.
- **Ambiente:** no seed local, outro cenário deixa "Cielo" e "Mercado Pago" ligadas, e o roteiro `emporio-cartoes` reprova até desligá-las.
- **Não visto por olho humano:** o painel do "Recebido com taxa" no celular e no tema escuro, e o texto novo do Manual.

### 5.56 Empório, ajustes do financeiro Onda 5a: o que ficou para depois

Triados em 08/12/2026. Plano
`2026-12-08-emporio-ajustes-financeiro-onda-5a.md` (C185 a C194, uma
migração e o script de conversão das taxas), juiz Sonnet 8/10,
`604980ff..f5059807` mais a correção final.

- **Decisões tomadas sem o usuário:**
  - a forma ligada sempre tem maquininha (a do nome, criada ou reativada);
  - o "Outro" grava como crédito por dentro;
  - o caminho antigo do cartão por API continua aceito;
  - o grupo da conversão com conta de outra empresa, ou crédito sem 1x, nasce desligado;
  - arquivar a maquininha recusa enquanto uma forma ligada a usa (também pelo PATCH);
  - editar uma forma arquivada recusa.
- **Para retirar depois da conversão em produção:** o passo do cartão nos
  primeiros passos aceita a tabela antiga junto com a forma ligada (para a
  conta não ficar pendente entre o deploy e a conversão). Depois de converter,
  deixar só a forma ligada e ajustar a `m85`.
- **Servidor e script:**
  - a conversão não escreve no Histórico, porque `registrarNoHistorico` exige um usuário;
  - na segunda rodada, uma taxa que mudou entre as rodadas cria forma nova;
  - o sufixo numérico do nome repetido não tem teste;
  - no ensaio, o `enabled` das formas que já existem é o calculado, não o gravado;
  - `garantirFormasIniciais` não escreve no Histórico.
- **Telas:**
  - a conta arquivada da forma some do seletor;
  - a falha ao listar as formas vira "Nenhuma forma";
  - a recusa da tabela de taxas não diz qual linha errou;
  - `taxa-cartao-form.tsx` ficou sem uso;
  - não há figura do Manual da seção de formas nem da de cartões.
- **Roteiros:**
  - no roteiro novo, a "venda registra" é por disjunção, o Orçamento só confere que não quebrou, e a faixa do líquido antecipado é larga;
  - os passos de nova taxa, nova vigência e remover saíram da tela, e só a API os cobre;
  - os roteiros dependem de uma segunda rodada na primeira compilação do `next dev`.
- **Suíte da Onda 4:** a `m207` criava dois tenants com o rótulo "c" e quebrava
  na suíte inteira (corrigido nesta onda).
- **Não visto por olho humano:**
  - o painel da forma e os botões do Vender no tema escuro;
  - o Manual com o texto novo;
  - o aviso da venda antiga na edição.

### 5.55 Empório, ajustes do financeiro Onda 4: o que ficou para depois

Triados em 08/12/2026. Plano
`2026-12-08-emporio-ajustes-financeiro-onda-4.md` (C176 a C184, uma
migração), juiz Sonnet 9/10, `0bcc9cfd..23b9aa4d` mais a correção final.

- **Decisões tomadas sem o usuário:** a conta bancária arquivada depois da
  sangria ainda recebe a confirmação (o dinheiro já foi depositado nela); a
  transferência entre gavetas não tem estorno ("transfira de volta"); quem
  passa o dinheiro não precisa enxergar a loja de destino; a entrada no banco
  aparece no extrato com a origem "Sangria".
- **Do juiz:** a repetição de `drawer-transfers` (e a da sangria) pela mesma
  chave devolve a operação gravada sem conferir se o destino e o valor batem.
  A tela não cai nisso, porque a chave muda com a assinatura do envio.
- **Servidor:** a checagem da conta na sangria roda fora da transação
  serializável; a checagem do destino dentro da transação não olha loja
  arquivada; o teste do destino que fecha no meio não exerce o ramo de dentro
  da transação; sem teste do gestor recebendo o aviso de entrega só nas lojas
  dele (`emporio-meu-dia.ts`).
- **Roteiros e cenários:** o cenário da sangria cria uma conta (tenant) nova a
  cada rodada, sem limpeza (padrão dos outros cenários); a limpeza do cenário
  de paginação apaga qualquer pedido pendente sem loja de 2020 em diante na
  conta do seed (as sobras vinham da `m147`); a recusa "A gaveta de destino é
  de outra empresa." só tem a `m207`, porque a tela só oferece gavetas da
  mesma empresa; não há figura do painel "Passar para outra gaveta".
- **Não visto por olho humano:** os painéis da sangria e da passagem no
  celular e no tema escuro; as páginas do Manual com o texto novo; os
  relatórios do turno impressos com as gavetas.

### 5.54 Empório, ajustes do financeiro Onda 3: o que ficou para depois

Triados em 08/12/2026. Plano
`2026-12-08-emporio-ajustes-financeiro-onda-3.md` (C167 a C175, uma
migração), juiz Sonnet 7/10, `a4f8a2d8..2ca47c74`.

- **Do juiz:** a recusa "Este mês da despesa fixa já tem outra conta." (C169)
  não foi feita, por decisão: `FixedExpenseOccurrence` é única por modelo,
  loja e mês, e o "Recalcular este mês" pula a arquivada. A `m203` prova isso
  (seção 4b, reprova sem a checagem). Se o Recalcular um dia passar a
  substituir a arquivada, a recusa volta a ser necessária.
- **Frete de venda cancelada:** a conta do frete arquivada à mão continua nas
  Arquivadas depois que a venda é cancelada, e o "Voltar para a lista" sempre
  recusa ("A venda desta conta foi cancelada: a conta não volta."). A conta de
  COMPRA cancelada some das Arquivadas (regra antiga do `filtroDoEmporio`).
- **Decisões tomadas sem o usuário:** "Saldo hoje" só aparece no extrato
  quando o período chega até hoje (em período passado, só "Com agendados");
  a visão Arquivadas esconde o filtro de período.
- **Servidor:** o desarquivar da despesa fixa não confere o rateio; o motivo é
  cortado no primeiro " | " da nota; a rota `?view=archived` do A receber não
  repassa `lojas`; o `zerar-financeiro-conta.ts` não lista
  `receber.avulsa.cancelar`; `lerPosicoes` faz uma agregação a mais.
- **Testes:** sem a fronteira do movimento às 23h59 e 00h00; a `m204` depende
  do relógio.
- **Roteiro e figuras:** a 390 px o roteiro não vê o A receber nem as
  Arquivadas dele; o texto do (i) do Caixa não é conferido; não existe figura
  da tabela de posições com a coluna "Com agendados".
- **Não visto por olho humano:** as Arquivadas e o "Com agendados" no celular
  e no tema escuro; as páginas do Manual com o texto novo.

### 5.53 Empório, ajustes do financeiro Onda 2: o que ficou para depois

Triados em 08/12/2026. Plano
`2026-12-07-emporio-ajustes-financeiro-onda-2.md` (C159 a C166, uma
migração), juiz Sonnet 8/10, `4fee55d2..ca786d5b`.

- **Do juiz:** o "Ver no A pagar" da ficha do fornecedor busca pelo NOME
  (`quem`, como a C166 pede): "Silva" traz também "Silva Transportes", e o
  total difere do da ficha. Para casar pelo id, o A pagar precisa aceitar
  `supplier_id` pela URL.
- **Decisões tomadas sem o usuário (relatadas no fim da onda):** a tarifa
  bancária da transferência leva o banco da conta de origem como destinatário
  ("Banco" se vazio); conta do Vendeu, Pagou não troca de destinatário; o
  "Total pago no filtro" soma o encontro de contas e mostra a parte dele entre
  parênteses (o cartão "Pago" segue sem o encontro). O selo "Encontro de
  contas nº" da linha repete o que a coluna "Saiu de" já dizia: dá para tirar
  o selo.
- **Figuras:** a `conta-avulsa-nova` não tem marca nem legenda do Destinatário;
  o `alt` da `despesa-rateio-automatico` não foi revisado.
- **Testes:** `m199` sem a edição de modelo AUTOMÁTICO antigo sem
  destinatário; `m200` sem Vendeu, Pagou, conta cancelada, os dois juntos e
  nome acima de 200; `m201` "sem filtro igual ao de antes" compara a lista
  consigo; `periodoDaFicha` sem teste; o rótulo do encontro de contas no Pago
  não tem roteiro (o cenário não monta encontro).
- **Ficha do cliente:** `entry_amount` = `amount`, inclusive em estorno e
  devolução (não é o valor do título).
- **Armadilha de ambiente (de novo):** os cenários
  `emporio-financeiro-projecao` (Pro Empresa) e `emporio-fluxo-e-recorrentes`
  (Fx Alfa, Fx Beta) deixam empresas ativas na conta do seed, e o `f4a` e o
  `ux-onda6` morrem em "Escolha a empresa". As três foram arquivadas no banco
  LOCAL em 08/12. O `emporio-titulos-e-previsao` reprova 1 por uma conta a
  receber órfã ("Tp Mensalidade") de rodada anterior.
- **Não visto por olho humano:** o rótulo e o total com encontro de contas, a
  troca de empresa com busca ativa, as telas no celular.

### 5.52 Empório, ajustes do financeiro Onda 1: o que ficou para depois

Triados em 07/12/2026. Plano
`2026-12-07-emporio-ajustes-financeiro-onda-1.md` (C151 a C158), juiz Sonnet
8/10 sem achado concreto, `b43e52a8..8e67fcdf`.

- **Fora da onda, de propósito:** o recebimento em lote não tem "Transferência
  ou depósito"; o filtro de empresa não vale em Despesas fixas nem em Vendeu,
  Pagou.
- **Defeito anterior à onda:** a 390 px, o botão Receber da vista Por cliente
  sai da tela (`fiado-por-cliente.tsx`, borda em 426 px). O roteiro
  `emporio-ux-onda4` passou a visitar `?modo=cliente` e reprova nisso.
- **Armadilha de ambiente:** o roteiro `emporio-conciliacao` deixa a "Conc
  Empresa" ativa na conta do seed; os roteiros seguintes morrem em "Escolha a
  empresa" até ela ser arquivada.
- **Extrato:** "Voltar ao Caixa" leva só a empresa (perde loja e período); os
  links que vêm de actions (`emporio-inicio`, `historico`, `financeiro-hoje`)
  ainda apontam para `/emporio/caixa?lugar=` e dependem do redirect; a página
  nova não tem seletor de empresa; destaque morto (`lugarAtual=""`) em
  `PosicoesTabela`.
- **Telas do recebimento:** a falha ao carregar as contas some com o seletor
  sem mensagem; a linha extra de transferência na vista Por cliente não diz
  "empresa sem conta ativa"; tipo e seletor de conta duplicados nas duas telas.
- **Testes:** `m196` aceita o nome em qualquer lugar do CSV; `m197` sem cheques
  e boletos com `lojas`; sem teste da loja do topo de outra empresa nas abas
  Fixas e Vendeu, Pagou; `docs/api` não cita `counterparty` no extrato de um
  lugar.
- **Não visto por olho humano:** transferência na vista Por cliente, CSV e
  folha A4 com a contraparte, as telas no celular.

### 5.51 Empório, Documento Mestre entrega 7e (correções do juiz final): o que ficou para depois

Triados em 04/12/2026. O juiz final da frente (Opus 5.5, `bfa36a0a..213bf31d`)
deu 6/10; a 7e corrigiu os três importantes e dois menores, e o juiz dela
(Sonnet) deu 8/10, com a onda única feita. Plano
`2026-12-04-emporio-mestre-entrega-7e-correcoes-do-juiz-final.md` (C146 a
C150, Q445 e Q446).

- **Safra no fluxo de caixa (§6.5):** adiada pela 4b para a Entrega 7 e não
  feita (Q446): fica até haver safra real cadastrada.
- **Testes de aceitação sem prova que discrimine:** E1 ("conta com uma empresa
  não percebe diferença"; "as antigas estão em A classificar") e E2 ("nenhum
  relatório existente muda de número para lançamentos antigos").
- **Reclassificação em massa:** `moverCentroAction` e a vigência da
  classificação ainda podem mudar a DRE de caixa de um mês financeiro fechado
  (a reclassificação de um lançamento já é guardada).
- **Juros e desconto de boleto:** vêm de `EmporioBoleto` (`paid_on`), fora do
  estorno; se o fluxo do boleto puder mudar um mês de resultado fechado, é
  outra frente.
- **Escrita em voo no fechamento:** uma escrita que passou pela guarda antes do
  fechamento e faz commit depois de o retrato ser lido fica dentro do mês e
  fora do retrato (janela de milissegundos; o isolamento serializável não a
  aborta).
- **Retrato abandonado:** um pendente há mais de 2 minutos é reaberto por quem
  fecha de novo; até alguém fechar de novo, o mês fica fechado e lido ao vivo.
  Um fechamento lento de verdade (mais de 2 minutos) poderia ser reaberto por
  um segundo (o lento recebe o 409 "foi reaberto", sem sobrescrever nada).
  Sem prova: repetir a chave depois dessa reabertura devolve `replayed`; o
  Histórico do `fechamento.desfazer_falhou`; a contagem fixa de 6 lançamentos
  no retrato da `m193`.
- **Receita a classificar no equilíbrio:** o aviso `sem_classificacao` do
  equilíbrio só olha a despesa (o cálculo não muda).
- Não visto por olho humano: a linha "(+) Receitas sem classificação" e a
  lacuna na tela da DRE, e as recusas `PERIODO_FECHADO` novas nos formulários
  de conta a receber, entrada direta, acordo e reclassificação.

### 5.50 Empório, Documento Mestre entrega 7d (custo médio por empresa): o que ficou para depois

Triados em 04/12/2026 (juiz Sonnet 9/10; o texto do manual sobre o Gerente
geral, a diferença da prévia com loja arquivada, o aviso de empresa única e a
perda no recebimento provada no banco foram corrigidos na mesma entrega).
Plano `2026-12-04-emporio-mestre-entrega-7d-custo-por-empresa.md` (C141 a
C145, Q442 a Q444).

- **A chave nasce em "loja" em todas as contas.** Quem liga é o Dono, pela
  tela (Configurações › Resultados › Custo médio), depois de cadastrar as
  empresas. Hoje as três contas têm uma empresa só.
- **Conversão de unidade:** a prévia da conversão (`emporio-conversao.ts`)
  mostra o custo da loja mesmo com a chave em "empresa". O plano decidiu que a
  conversão não muda (o fator escala qualquer média), mas a prévia diverge da
  página Estoque nesse modo.
- **Desempenho no modo empresa:** `custoVigente` relê as lojas, as
  movimentações de todas as lojas da empresa e as transferências a cada item
  da venda e da produção, dentro da transação serializável. Venda grande fica
  mais lenta e a janela de conflito cresce. A prévia lê as movimentações duas
  vezes (loja e empresa).
- **Troca da chave:** roda em transação comum; dois PUTs simultâneos do Dono
  com o mesmo valor novo podem gravar dois Históricos.
- **Leitura da prévia pela API:** o GET pede "dinheiro" (inclui o Gerente
  geral), mas a seção na tela só aparece para quem tem "acordo" (Dono e
  Financeiro).
- Não visto por olho humano: a seção Custo médio no celular e no tema escuro,
  o diálogo de confirmação com uma recusa do servidor, e o rótulo "Custo médio
  da empresa" na aba Estoque das Estatísticas (o roteiro prova só a página
  Estoque).

### 5.49 Empório, Documento Mestre entrega 7c (equilíbrio, estoque, cobertura e sem vendas): o que ficou para depois

Triados em 04/12/2026 (juiz Sonnet 8/10; o total sem valor válido, o CMV fora
do total, o aviso de valor ilegível no endereço e a frase da cobertura foram
corrigidos na mesma entrega). Plano
`2026-12-03-emporio-mestre-entrega-7c-equilibrio-e-estoque.md` (C135 a C140,
Q439 a Q441).

- **Unidade na folha de Produtos parados:** a coluna Estoque da folha A4 (e da
  tabela "Sem vendas") sai sem a unidade, porque `SemVendasItem` não traz
  `base_unit`. Campo aditivo, depois tela, folha e CSV.
- **Desempenho:** `produtosSemVendas` lê toda a história de vendas concluídas
  e de compras dos candidatos para achar a mais recente; um `_max` agrupado
  resolve.
- **Roteiro `emporio-ux-onda5` não roda:** o cenário
  `_cenario-emporio-ux-onda5.ts` falha com "loja A: Escolha a empresa" (desde
  a 1b). O cabeçalho do CSV de parados já está atualizado; quando o cenário
  voltar, o "U5 Milheto" precisa de estoque implantado para seguir parado
  (C139).
- **Equilíbrio:** a linha `despesas_fixas` da DRE nula viraria fixas zero
  (hoje a DRE de competência sempre dá número); `complement=` vazio na rota
  vira 0; uma recusa da action (só por endereço digitado à mão) troca a aba
  por um aviso genérico, sem a frase no campo.
- **Estoque:** o custo unitário aparece com 4 casas e o valor usa o custo sem
  arredondar, então quantidade x custo exibido pode não bater no centavo; a
  folha A4 repete a formatação de `tabela-de-parados.tsx`.
- Sem teste: venda cancelada no período não tira o produto de parados; o
  roteiro não afirma o texto do cartão do Resultado no cenário ("já foi
  batido"), só que ele não mostra os números da aba.
- Não visto por olho humano: as abas Equilíbrio e Estoque no celular, os
  selos de zerado, negativo e sem custo no tema escuro, a folha A4 de parados
  com as oito colunas, e a marca 3 da figura `estoque-a-custo`, que encosta na
  célula vizinha.

### 5.48 Empório, Documento Mestre entrega 7b (itens, ABC e comparações): o que ficou para depois

Triados em 03/12/2026 (juiz Sonnet 8/10; o atalho Safra e o rótulo do lucro
foram corrigidos na mesma entrega). Plano
`2026-12-03-emporio-mestre-entrega-7b-itens-abc-comparacoes.md` (C128 a C134,
Q436 a Q438).

- **Desempenho:** a reposição e as opções de fornecedor da aba Itens leem
  todas as compras dos produtos, de qualquer data, e reduzem em memória.
- **Despesa ligada a venda fora do período** (frete ou taxa de uma venda
  cancelada ou de outro mês) fica fora do item e fora de "não rateado", como na
  DRE.
- **Dedução no grupo:** basta uma linha sem dedução para o grupo e o total
  saírem "não informado", descartando a dedução das empresas que têm (a mesma
  regra do consolidado da DRE, 5.47).
- **Curva ABC:** com o total menor ou igual a zero e itens positivos, os
  positivos saem "C" com `classes` vazio (já era assim antes; a A21 não cobre o
  caso). `emporio-relatorios.ts` e `emporio-itens.ts` se importam mutuamente,
  sem risco hoje (só chamadas dentro de funções); mover
  `carregarVendasDoPeriodo` para um módulo neutro.
- **Roteiro `emporio-curva-abc` não roda:** o cenário
  `_cenario-emporio-curva-abc.ts` falha com "Loja 1: Escolha a empresa"
  (anterior à 7b, desde a empresa obrigatória da 1b).
- Sem teste: na `m187`, a safra de outra conta, o mês fechado e o regime de
  caixa na comparação, e a comparação com base de vários meses pela action;
  na tela, "Outra empresa ou loja" com dado real e os papéis Gestor e
  Financeiro na aba Itens.
- Não visto por olho humano: a tabela larga da aba Itens e a DRE comparada no
  celular, o aviso da safra longa e o seletor com a safra futura.

### 5.47 Empório, Documento Mestre entrega 7a (DRE e configurações neutras): o que ficou para depois

Triados em 03/12/2026 (juiz Sonnet 8/10; os quatro achados que pediam código
foram corrigidos na mesma entrega). Plano
`2026-12-03-emporio-mestre-entrega-7a-dre-e-configuracoes.md` (C121 a C127,
Q433 a Q435).

- **Quadro e DRE divergem por desenho em dois pontos além da Q435:** o quadro
  não conta a diferença de malote e sangria (`confirmarEntregaAction` grava a
  "Diferença de caixa" sem `CashCount`, e `apurarLoja` não lê `CashHandover`),
  e não lista lojas arquivadas; a DRE conta as duas. Lacuna anterior à 7a.
- **Nós de sistema sem classificação:** `frete`, `taxas_cartao`,
  `antecipacao` e `tarifas_bancarias` não têm comportamento nem natureza
  semeados. Em produção caem na linha 14, com a lacuna, até a Agromax
  classificar; o EBITDA sai distorcido até lá.
- **Período com mês sem dedução** descarta a dedução dos meses que têm regra
  (sai marcado e com lacuna, honesto, mas pior que o parcial). A dedução é
  arredondada por loja e mês: centavos de diferença contra uma conta única.
- **Meses fechados antes da 7a** mostram a DRE calculada agora, com a lacuna,
  até serem reabertos e fechados de novo. A origem de vendas, devoluções e
  perdas é lida viva mesmo em mês fechado (só os totais congelam). Loja nascida
  depois do fechamento entra viva no mês congelado, sem aviso.
- **Caixa:** a transferência entre empresas só é vista quando as duas pontas são
  contas bancárias; `pagamento_franqueado` e `conferencia` caem em "Outras"
  sem lacuna (decidir com a Agromax). A lacuna de lançamento sem empresa só
  existe na competência, e a consulta dela não exclui título ligado à venda
  (risco teórico).
- **Lacuna `tributos_nao_lancados`** olha o total do período: na consolidada,
  uma empresa de lucro presumido sem tributo some atrás de outra que lançou.
- **Desempenho:** a DRE de 12 meses na consolidada chama `apurarLoja` e o
  extrato em série, por mês e por loja.
- **Configurações:** corrida em `salvarRegimeAction` (PUT simultâneo na mesma
  data dá 500) e no "antes" do calendário; feriado "todas as lojas" sem índice
  parcial (a action barra, com janela de corrida); a escrita reaproveita a
  permissão `acordo`; feriado sem nível (nacional, estadual, municipal), não
  exigido pela A19; valor digitado igual ao neutro volta a mostrar "a definir".
- Sem teste: receita financeira, cancelamento de venda, `cheque_compensado` e
  `boleto_pago` na DRE de caixa; 404 e 403 de `company_id` em
  `resultadoPorLojaAction`; origem com `truncated` e `href` nulo no roteiro.
- Não visto por olho humano: a impressão da DRE, o tema escuro, o toque nos
  valores no celular e as figuras `dre-origem` e `configuracoes-resultados` no
  celular.

### 5.46 Empório, Documento Mestre entrega 6b (fechamento econômico): o que ficou para depois

Triados em 03/12/2026 (juiz Sonnet 8/10, sem achado grave). Plano
`2026-12-03-emporio-mestre-entrega-6b-fechamento-economico.md` (C114 a C120,
Q432).

- **Corrida no fechar:** o retrato econômico é lido fora da transação
  serializável, como o financeiro (5.45). Uma venda com data no mês, gravada
  entre a leitura e a criação do fechamento, passa pela guarda e fica fora do
  retrato; reabrir mostra o número certo. Janela de milissegundos.
- **Loja arquivada depois do fechamento** some de "Todas as lojas" do mês
  fechado (`lerVisao` só lista lojas não arquivadas), e o quadro deixa de bater
  com o `resumo.total` gravado. Já era assim na leitura viva.
- **Visão "Resultado das suas lojas"** (quem alcança só algumas lojas) não
  mostra o aviso do retrato: `resultadoPorLojaAction` não devolve `frozen`.
- **Despesa fixa automática (C7):** a loja pulada num mês fechado não recebe a
  ocorrência depois de reabrir, e o rateio das outras lojas já contou a parte
  dela. Hoje o gatilho só olha o mês corrente e os seguintes, que não fecham.
- O retrato aceita `apuracao` malformada se tiver `formato: 1` (só dado
  corrompido à mão), e a pendência "A classificar" não tem teste por empresa.
- Sem teste: conferir o dia e desfazer a conferência do cartão, o receber por
  linhas com juros, o ramo de refazer do C7, vigência no meio, o importador de
  centros, o caso "N de M lojas" e as linhas de pendência do painel no roteiro.
- O resolver diferença de transferência guarda no instante da resolução: o
  fluxo grava `received_at` agora, então a guarda nunca dispara.
- Não visto por olho humano: o botão "Fechar o resultado" e o aviso no
  Resultado no celular.

### 5.44 Empório, Documento Mestre entrega 4c-3 (juros e multa automáticos): o que ficou para depois

Triados em 03/12/2026 (juiz Sonnet 8,5/10, sem achado grave). Plano
`2026-12-03-emporio-mestre-entrega-4c3-juros-e-multa.md` (C92 a C103, Q425 a
Q428). Tudo abaixo só aparece com uma regra LIGADA; desligado, nenhuma baixa
muda.

- **Desconto que quitaria a conta não quita** (`resolverBaixaComRegra`): conta
  de 100,00 vencida, regra de 2%, desconto de 100,00 e dinheiro zero sem
  informar multa nem juros. O desconto paga os encargos, o principal baixado é
  97,09 e a conta fica com 2,91 aberto. Contorno: informar multa e juros 0 com
  motivo. Decidir com a Agromax se desconto total dispensa o encargo.
- **Teto de aprovação do pagar compara só o principal** (Q412): quem paga
  direto, abaixo do teto, paga principal mais encargos, e o dinheiro pode
  passar do teto sem pedido.
- **Pedido aprovado dias depois paga mais que o total visto** (encargos na
  data da execução, C99): o Histórico e a resposta mostram o dinheiro real e a
  tela de Aprovações avisa. A alternativa (recusar com `PEDIDO_DESATUALIZADO`)
  fica para a Agromax decidir.
- Na distribuição sem `entry_id`, sobra de poucos centavos que não cobre os
  encargos do título seguinte vira recusa ("não cobre os encargos") em vez de
  ser ignorada.
- Repetição de chave no pagar sem `valores`: aceita baixa com juros e multa
  manuais quando a conta tem regra e quitou (mesmo dinheiro). No receber, a
  repetição já não comparava valores (de antes desta entrega).
- O teste de cheque e boleto da `m170` não exige lista não vazia nem status
  `paid` (um `every` sobre lista vazia passaria).
- Miúdos: `Number.MAX_SAFE_INTEGER / 4` como dinheiro disponível sem
  constante nomeada; `field` arbitrário (`customer_id`) com dois alvos no PUT
  de regra; "Calculado" sem `role`; comentário da prévia sem `elegivel`.
- Não visto na tela: modo escuro, celular de fiado, pagar e fichas, o aviso
  das Aprovações e a seção das Configurações como financeiro.
- O agente do WhatsApp que recebe fiado também recebe os encargos automáticos
  quando a regra estiver ligada, mas a resposta dele não os menciona.

### 5.43 Empório, Documento Mestre entrega 4c-2 (encontro de contas): o que ficou para depois

Triados em 03/12/2026 (juiz Sonnet 7/10, um achado corrigido antes do merge:
o acordo de fiado absorvia título com encontro vivo, e o estorno do encontro
depois perdia a dívida do cliente). Plano
`2026-12-02-emporio-mestre-entrega-4c2-encontro-de-contas.md` (C78 a C91,
Q416 a Q420).

- **Termo de compensação** (C89, "validade jurídica" do RF-FIN-019): só a
  referência em texto (`notes`). Termo assinado ou anexo, se a Agromax pedir.
- A ficha do cliente (`emporio-clientes.ts`) não mostra a baixa de encontro;
  o A receber mostra numa tabela própria ("Baixas por encontro de contas").
- Na recusa por título, a tela põe a mensagem (com o rótulo do título) embaixo
  do lado certo, mas não destaca a linha: `useErrosDeFormulario` não expõe
  `details`. O erro de parte acima do aberto, conferido na tela, não diz qual
  título.
- Celular: na tabela do encontro, Valor e Emissão somem abaixo de `md`, e a
  coluna Parte só aparece rolando para o lado. Falta olho humano.
- O roteiro `emporio-encontro-de-contas` entra só como dono e com duas
  empresas: não prova o seletor de empresa sumindo com uma empresa só, o menu
  por papel (as suítes `m130` e `m133` provam) nem o "fora dos totais" do A
  pagar (a suíte `m168` prova).
- Transportadora do frete: chave nova com o fornecedor já gravado devolve
  `replayed` sem guardar a chave; repetida depois de trocar o fornecedor,
  regrava.
- Testes que ainda não discriminam: as quatro recusas do espelho entre
  empresas, o piso da data contando os espelhos (mesmo `created_at`), dupla
  invertida e título já quitado no entre empresas, o `offset_number` da baixa
  de estorno na posição, e `conferirLados` conferido só por `!== null`.
- O rótulo do título fora do conjunto elegível (`rotuloDoTitulo`) é mais pobre
  para compra e acordo do que o da leitura.
- O aviso do `pg` "client.query() already executing" aparece uma vez nas
  suítes `m162`, `m168` e `m169`: vem do caminho comum da 4c-1, não desta
  entrega. Rastrear.
- Devolução em dinheiro de venda cujo fiado foi quitado por encontro: o teto
  conta a baixa de encontro como recebida (como PIX e cheque). Decidido como
  correto (a loja recebeu valor ao abater o que devia), a confirmar com a
  Agromax.

### 5.42 Empório, Documento Mestre entrega 4c-1b (A receber por título e importação de centros): o que ficou para depois

Triados em 02/12/2026 (juiz Sonnet 8/10, três achados corrigidos antes do
merge: código no filtro de A pagar, desconto conferido pelo principal abatido,
código de nó de sistema ocupado por centro comum). Plano
`2026-12-02-emporio-mestre-entrega-4c1b-titulos-e-centros.md` (C62 a C77,
Q421 a Q424).

- **A maquininha (Stone, Cielo, Mercado Pago) não tem empresa nem conta de
  recebimento** (C77). A pergunta à Agromax "cada uma recebe em qual
  empresa?" não tem onde ser respondida no sistema. Decidir com o usuário se
  entra numa entrega.
- A vista por título do A receber não tem Prever, Cancelar conta nem receber
  com vários meios: ficam na vista por cliente (`?modo=cliente`), e a tela
  avisa.
- Títulos de lojas diferentes não se recebem juntos (o recebimento tem uma loja
  por pedido); a tela desliga o botão. A mistura de lojas, a ordenação por
  clique e a busca de título não foram vistas no navegador (o cenário tem uma
  loja), nem PIX, desconto e encargos por título.
- Importação: a ordem dos irmãos sai fora da ordem da planilha quando o filho
  vem antes do pai; a classificação de um nó de sistema na mesma data de
  vigência é sobrescrita (campos vazios inclusive); a linha pulada (sem Código
  e sem Descrição) não é informada; o rótulo desligado diz "Importar 0
  centros".
- Faltam testes: corrida de dois PATCH com o mesmo código (hoje vira retry
  serializável ou `DUPLICATE` sem campo), pai da conta com lançamentos na
  prévia, P2002 de `code_label` no meio da importação, teto de 1.000 linhas na
  leitura; o teste da data padrão da importação é tautológico e o do
  `issued_on` só discrimina entre 21h e 24h de Brasília.
- A prévia da importação no celular (a coluna de motivo desce para baixo da
  descrição) não foi vista em aparelho.

### 5.41 Empório, Documento Mestre entrega 4c-1 (entre empresas): o que ficou para depois

Triados em 02/12/2026 (juiz Sonnet 6/10, um achado corrigido antes do merge:
título entre empresas no Meu Dia, nos alertas da fazenda e nas pendências do
WhatsApp). Plano `2026-12-02-emporio-mestre-entrega-4c1-entre-empresas.md`
(C52 a C61, Q414 a Q416).

- Estorno de transferência entre empresas só pela lista de transferências, que
  cobre até 92 dias: empréstimo mais antigo com lançamento errado não se
  estorna pela tela.
- A lista de títulos do par, na tela Entre empresas, traz os quitados sem
  limite.
- A tabela "Movimentos" do Caixa lê a transferência e as contas de cada
  movimento de transferência em laço, por página (até 100): agrupar se ficar
  lenta.
- O estorno da devolução grava três linhas de Histórico (a do estorno e uma
  `baixa.estornar` por título, com `target_type` "despesa" e "fiado").
- Na posição, se a empresa não for achada, o nome sai vazio (hoje
  inalcançável).
- A frase "Transferir entre empresas ainda não está disponível" também aparece
  na recusa de gerência com conta, onde a tela nova não ajuda.
- O papel Financeiro não foi exercitado no navegador (só o Dono).
- Empréstimos gravados antes desta entrega não existem; se algum dia houver
  `CashTransfer` entre empresas com `created_at` diferente do dia dos
  movimentos, a recusa de "devolução anterior ao empréstimo" usa o
  `created_at`.

### 5.40 Empório, Documento Mestre entrega 5 (conciliação): o que ficou para depois

Triados em 02/12/2026 (juiz Sonnet 9/10, só achados menores, corrigidos
numa onda). Plano `2026-12-02-emporio-mestre-entrega-5-conciliacao.md` (C43 a
C50, R1 e R2).

- ~~Rodar o leitor contra o OFX real~~: **Bradesco feito em 02/12** (commit
  `a1df3fd8`). O arquivo real era recusado inteiro: o Bradesco grava
  `<DTASOF>00000000`; agora vale como "sem data" (saldo no fim do período).
  Lido: 19 linhas, FITIDs únicos, cp1252 com acento certo. Dois traços do
  Bradesco a acompanhar: o período declarado (DTSTART e DTEND) cobre só o
  dia da exportação, mas as linhas vão de um dia antes a oito depois; e vem
  **lançamento agendado** (débito futuro), que pode voltar com outro FITID
  quando cair e aparecer duas vezes. Banco do Brasil: segue o fictício (a
  Agromax só usa Bradesco por ora).
- Um crédito do banco que soma várias parcelas de cartão não casa (pares de
  um para um).
- OFX de cartão de crédito (`CCSTMTRS`) é recusado.
- O carimbo em lote vale só para movimento; parcela de cartão é uma a uma.
- Com o filtro de origem ligado, os totais do extrato são os do extrato
  inteiro (a tela avisa).
- A sugestão de pares carrega todos os movimentos sem carimbo da conta a cada
  leitura: acompanhar em conta grande.
- ~~Tirar o termo "carimbo" da tela~~: **feito em 02/12** (commit `cb57bc8b`,
  branch `ambiente-e-proximas`): "Marcar como conferidas", "Desfazer a
  conferência das marcadas", "Não conferidas", "Conferido à mão", "Conferido
  pelo OFX"; âncora do manual `conferir-em-lote`. Nomes no código e na API
  (`reconciled_*`, `carimbo=sem`, a mensagem de `origem_carimbo`) ficam. Os
  roteiros `emporio-ux-onda1` e `emporio-conciliacao` (passo 8c) reprovam
  qualquer "carimb" no texto. O `emporio-financeiro-acordo` não roda (cenário
  sem empresa, dívida 5.36).

### 5.39 Empório, Documento Mestre entrega 4b (fluxo por dia e recorrentes): o que ficou para depois

Triados em 02/12/2026 (juiz Sonnet 7/10; o achado do acordo foi corrigido).
Plano `2026-12-02-emporio-mestre-entrega-4b-fluxo-e-recorrentes.md` (C37 a
C42, R1 a R5).

- Safra no fluxo fica para a Entrega 7 (precisa da configuração de safra).
- O fluxo usa o filtro de período da aba Dinheiro (até 366 dias); a action
  aceita 400.
- O cartão projetado sem empresa segue a loja, e o realizado segue a conta:
  só discorda quando a loja é do alcance do papel e a conta não é.
- Renomear um modelo automático não recalcula mais as partes pelas bases de
  hoje (efeito da R1); a descrição de conta a receber aberta de mês anterior
  à janela não acompanha o nome novo.
- A nota de estimativa do fluxo diz só "Despesas fixas", e o recorrente a
  receber estimado cai na coluna do fiado da visão semanal.
- O link antigo da projeção ainda copia `dias`, que o fluxo ignora (a `m134`
  confere).
- Cenários que criam empresa (Pro, Tes, Fx) pedem `npm run navegador --
  --limpar` no fim, senão os outros cenários recusam a loja.

### 5.38 Empório, Documento Mestre entrega 4a (tesouraria): o que ficou para depois

Triados em 02/12/2026 (juiz Sonnet 8/10, os dois achados corrigidos). Plano
`2026-12-01-emporio-mestre-entrega-4a-tesouraria.md` (C28 a C36, R1 a R5).
A 4b (fluxo por dia, recorrentes) e a 4c (entre empresas, encontro de
contas, juros; depende da 2.98) seguem no roteiro.

- "PDF" do extrato é imprimir em PDF pelo navegador (C31); arquivo gerado
  no servidor não existe.
- Comprovante da transferência é só texto (C36): o Tibé não guarda arquivo.
- Tarifa precisa de loja (o lançamento direto exige): com várias lojas na
  empresa da conta, a tela pede a loja (R2).
- No extrato consolidado, a linha de ajuste do cartão pode vir antes da
  parcela (só ordem); um par de transferência cortado pela borda do período
  não fecha a soma (raro). "Internas" é o líquido da janela: um estorno na
  janela cuja transferência ficou antes dela dá valor negativo.
- A lista de transferências carrega o período inteiro (até 92 dias) antes de
  filtrar; acima de 500 visíveis, recusa e pede intervalo menor.
- Os destinos do formulário de transferir não seguem o seletor de empresa
  (o servidor recusa cruzar empresas).
- O seletor de empresa não chegou à aba Dinheiro das Estatísticas nem às
  telas de A pagar e A receber.
- Figuras do manual para o seletor, o extrato de vários lugares, a tarifa, o
  estorno, os limites e as disponibilidades não existem: a demonstração do
  manual tem uma empresa só.
- O roteiro `emporio-cheques` passou de 9 minutos num bloco (103 ok até o
  passo 5 de 8): dividir em dois.

### 5.37 Empório, Documento Mestre entrega 3 (cheques): o que ficou para depois

Triados em 01/12/2026 (juiz Sonnet 8/10, achados 1, 2, 3 e 5 corrigidos).
Plano `2026-12-01-emporio-mestre-entrega-3-cheques.md` (C22 a C27, R1 a R6).

- Foto do cheque (A12) fica de fora: o Tibé não guarda arquivo.
- Repasse a fornecedor só com uma despesa por pagamento (R3); lote com
  cheque recusa `CHECK_SINGLE_ENTRY`. Rateio de cheque entre despesas não
  existe.
- O pedido de aprovação não reserva o cheque: se ele sair da carteira antes
  da aprovação, a aprovação recusa.
- Devolução de venda: o teto do "recebido" conta a dívida paga com cheque
  ainda não compensado (devolver dinheiro de cheque que pode voltar).
  Decidir com a Agromax.
- Cheque devolvido depois de compensado (o banco já creditou) não tem
  caminho: a temporária só vale para o depositado.
- O motivo da devolução temporária fica só no Histórico (sem coluna).
- `RecebimentoView.cash_amount` inclui o valor do cheque (nome enganoso; a
  tela não o usa como dinheiro da gaveta).
- Recusa de CPF/CNPJ do emitente no fiado e no balcão sai com `field` da
  linha (`linhas`, `payments`), não do campo do cheque.
- `operation_key` da rota `supplier-return` é aceito e ignorado (o segundo
  pedido recusa por estado).
- Cinco figuras do manual não foram refeitas (`fiado-receber`,
  `fiado-desconto`, `pagar-parcial`, `saldo-negativo-aviso`,
  `pagar-encargos`): o banco local não tem o cenário de demonstração.
- Roteiros que reprovam sem ligação com cheque (conferir em outro dia):
  `emporio-ux-onda4` (botão Receber do Fiado passa de 390 px),
  `emporio-informacao-amarrada` e `emporio-financeiro-projecao` (dia 1 do
  mês).
- Não visto no navegador: projeção com cheque, compensação, permissões por
  papel, pagar contas em 390 px.

### 5.36 Empório, Documento Mestre fatia 2b-2 (conta a receber manual, lançamento direto, previsão): o que ficou para depois

Triados em 01/12/2026 (juiz Sonnet 8/10). Plano
`2026-12-01-emporio-mestre-entrega-2b2-titulos-lancamento-previsao.md` (C15 a
C21).

- Devedor "outro" (sem cliente) fica fora do Meu Dia, da idade da dívida e da
  contagem de vencidos do resumo; só aparece em A receber e no fluxo
  projetado. Decidir com a Agromax se a cobrança deve vê-lo.
- Conta a receber avulsa com cliente pode entrar num acordo de fiado: a
  parcela do acordo nasce no centro de sistema e perde subcentro, documento e
  grupo.
- "Documentos" é só o número (C21): anexo de arquivo não existe.
- Receber título de "outro" na tela aceita uma linha só (dinheiro ou PIX),
  sem desconto nem encargos por tela (o servidor aceita).
- `POST /receivables` não tem `operation_key`: queda de rede no reenvio pode
  criar a conta duas vezes (o botão trava o clique duplo).
- O Financeiro não lança direto pela gaveta (regra de sempre: o dinheiro da
  gaveta é da loja); só pela conta bancária.
- As origens do pagar ficam em `EmporioSettlement.notes` (formato interno);
  se um dia a observação da liquidação for mostrada, separar num campo.
- A ficha do cliente ainda lê o banco direto e chama `listarFiadoAction` duas
  vezes; cada lançamento direto grava duas linhas de Histórico (a do título e
  a do lançamento).
- Faltam testes: cliente arquivado e consumidor final na conta a receber,
  parcelas com centavos quebrados, Gestor de outra loja, cancelar grupo com
  irmã paga em parte, repetição de baixa de dinheiro zero com chave antiga.
- Não visto no navegador: impressos do turno com lançamento direto, modo
  escuro, 390 px, "Limpar previsão", nota do cartão "Pago no período".

### 5.35 Empório, Documento Mestre entrega 2b-1 (desconto, encargos, vários meios, lote): o que ficou para depois

**Fechados na 2b-2 (01/12):** `PARCIAL_PEDE_CONTA` (o pedido guarda os
valores por conta, `pay_input`); repetição no receber compara o valor por
título; no pagar compara as origens mesmo sem movimento.

Triados pelo juiz em 01/12/2026 (8/10) como dívida. Plano
`2026-12-01-emporio-mestre-entrega-2b-encargos-meios-e-titulos.md` (C11 a
C14; Q412: desconto só para a gestão, motivo sempre obrigatório, teto de
aprovação compara o principal).

- O estorno de baixa com encargos ou desconto é sempre do restante inteiro
  (`PARTIAL_REVERSAL_WITH_CHARGES`); o estorno parcial da ficha do cliente não
  trava o valor antes (o servidor recusa embaixo do campo).
- Pedido de aprovação acima do teto não guarda desconto, encargos nem várias
  origens: quem não é Dono ou Gerente geral recebe `PARCIAL_PEDE_CONTA`
  (fica para a Tarefa 9 da 2b-2, com o pedido por conta).
- Repetição de chave: no PIX sem conta, compara com a conta PIX atual da loja
  (409 falso se a loja trocar a conta no meio); no receber, não compara o
  valor por título; no pagar, pula as origens quando não há movimento
  (desconto que quita). Campos de topo (`kind`, `bank_account_id`) somem sem
  aviso quando vêm junto com `linhas`.
- Origens repetidas da mesma loja com caixas diferentes são recusadas.
- O resumo `liquidacao.lote` no Histórico fica fora da transação (o Histórico
  por título fica dentro); se ele falhar, perde-se só a linha de resumo.
- Resultado: baixa sem loja fica fora de "Todas"; uma linha "(+)" pode ficar
  negativa com estorno em outro mês (as duas têm nota na tela).
- Telas: ajuste de uma conta por vez; lote de receber com um meio só e sem
  desconto por linha; cheque fora de "Outros meios" (Entrega 3).
- Faltam testes: segunda origem do pagar sem saldo; lote misturando lojas de
  empresas diferentes; repetição de recebimento de dinheiro zero por usuário
  restrito a uma loja.
- O roteiro `emporio-desconto-e-lote` falha na primeira rodada com o `next
  dev` frio (compilação lenta) e passa na segunda.
- Q412: no pagar, `pode(papel, "gestor_da_loja")` não passa a loja do título
  (hoje o pagar é só para Dono e Gerente geral, risco baixo; falta teste com
  Gestor e título de outra loja); `podeDarDesconto` vale `true` por padrão
  nos formulários (só aparência, o servidor recusa); a repetição de chave
  devolve a baixa gravada antes de conferir o papel (sem gravar nada novo).

### 5.34 Empório, Documento Mestre entrega 2a (baixa parcial, liquidação, estorno, saldo negativo): o que ficou para depois

**Fechados na 2b-2 (01/12):** pagar parcial acima do teto vira pedido com
valores por conta; aviso de saldo negativo (Q402) na compra por conta, no
repasse a franqueado e na lista de compras; chave da liquidação com prefixo
`pagar:`/`receber:` (a mesma chave nos dois não dá mais 500); repetir um pagar
sem `valores` ou com outra origem dá 409.

Triados pelo juiz em 01/12/2026 (8/10) como "pode ser dívida". Plano
`2026-12-01-emporio-mestre-entrega-2a-baixa-e-estorno.md`; auditoria das
baixas `2026-12-01-emporio-mestre-entrega-2-auditoria-baixas.md`.

- **Vão para a 2b (escopo, não defeito):** pagar parcial acima do teto de
  aprovação por quem não é Dono ou Gerente geral é recusado
  (`PARCIAL_PEDE_CONTA`): o pedido de pagamento só guarda `entry_ids` e total,
  e precisa de schema para guardar o valor por conta; compra paga por conta
  bancária e repasse a franqueado continuam recusando sem saldo
  (`INSUFFICIENT_CASH`), sem o aviso de saldo negativo da Q402.
- Nada no banco impõe que o estorno tenha `amount` negativo: só o código
  (testado na `m140`).
- A mesma `operation_key` reusada em pagar e em receber colide na unique da
  liquidação e sobe 500 (só o estorno usa prefixo, `estorno:`); repetir a
  chave de um pagar SEM `valores`, ou com outra conta de saída, devolve a baixa
  gravada em vez de 409 (sem pagar de novo).
- Três ou mais estornos simultâneos da mesma baixa podem esgotar as
  tentativas de serialização e dar 500 (o dinheiro fica certo).
- O recálculo da despesa fixa cancela antes de conferir `temBaixaViva` (o
  `throw` desfaz na transação); `temBaixaViva` roda uma consulta por
  lançamento (compras, despesas, frete da venda).
- O frete com baixa viva fica `pending` depois que a venda é cancelada ("a
  paga fica"): o saldo em aberto dele fica solto até alguém estornar a baixa.
- A taxa de cartão fica fora da guarda no cancelamento da venda (nasce paga
  automaticamente e a adquirente que devolve exige cancelar); não há caminho
  para pagá-la à mão.
- O cartão "Recebido" da ficha do cliente passa a somar os estornos
  (intencional; confirmar com a Agromax no aceite).
- O painel de estorno não desfaz o aviso de saldo negativo ao editar motivo
  ou data; `settlement_count` e o "restante" estão calculados em dois lugares
  (página do lançamento e `emporio-clientes.ts`), e a página do lançamento faz
  consultas diretas.
- Estorno parcial público de cheque precisaria tratar a baixa já estornada em
  parte (hoje inalcançável: cheque e boleto estornam pelo "cheque voltou" e
  "boleto para fiado").
- A conta avulsa paga e a aprovação de pedido com o aviso de saldo negativo
  não foram vistas no navegador (têm teste de rota).
- Cenários de roteiro que criam loja sem `company_id` falham com
  "Escolha a empresa" quando o banco local tem duas empresas;
  `_cenario-emporio-estorno.ts` não limpa lançamento órfão (loja apagada
  vira `establishment_id` nulo).

### 5.33 Empório, Documento Mestre entrega 1 (empresa e centros de custo, Q398 a Q411): o que ficou para depois

Triados pelo juiz em 01/12/2026 (8/10) como "pode ser dívida". Branch
`emporio-mestre`, plano `2026-11-30-emporio-mestre-entrega-1-empresa-e-centros.md`.

- **O filtro "Empresa" nas telas de dinheiro e de resultado saiu da entrega**:
  somar leituras por loja no navegador dava número errado (máximo em vez de
  soma, fiado contado duas vezes, conta de outra empresa no saldo). Volta nas
  entregas 4 (dinheiro) e 7 (resultado), calculado no servidor.
- Arquivar uma empresa só é bloqueado com loja ativa; com conta bancária
  ativa, arquiva, e a conta fica presa a uma empresa arquivada.
- `EMPRESAS_DIFERENTES` sai no campo `to` mesmo quando o problema é a conta de
  origem.
- Despesa sem `establishment_id` pula a checagem de empresa: inofensivo com
  uma empresa, vira falha na entrega 4 (multiempresa).
- A checagem de empresa no pagamento em lote faz uma consulta por despesa.
- `ORDER_STALE` compara o conjunto de irmãos, não a ordem vista: com o mesmo
  conjunto, o último a gravar vence.
- `classificarCentroAction` aceita centro inativo; `listarArvoreAction` abre
  transação serializável para ler, e cada escrita recarrega a árvore inteira.
- `vendeu-pagou.ts` usa o centro da regra sem revalidar a folha (o
  `HAS_DEFAULTS` impede o caso comum: criar filho sob o padrão).
- O Histórico da exceção individual grava `antes: null`, sem a exceção
  anterior.
- A conferência 21 trataria um `financialEntry.upsert` como "dados por
  variável" (usa `create`/`update`, não `data`) e reprova literal em ternário.
- Árvore: as chaves de `sessionStorage` não têm escopo de usuário (o termo de
  pesquisa de quem saiu fica na aba) e o `setItem` não tem `try/catch`; depois
  de salvar a ordem, a lista volta à ordem antiga por um instante; o aviso de
  troca de grupo fica na tela depois de Desfazer.
- O detalhe do subcentro mostra "Conta avulsa" e o valor, sem a descrição
  digitada (ela aparece na página do lançamento).
- Corpos de três `try` novos em `emporio-despesas.ts` (regra variável e
  despesa fixa) ficaram sem reindentar; o arquivo já tinha o mesmo padrão.
- **`test:m121` reprova nos três primeiros dias de cada mês** (visto em
  01/12): a parcela do teste vence `emDias(-3)`, cai no mês anterior, e o
  teste lê o Resultado do mês corrente. Não é regressão (o ajuste grava a data
  da parcela, `emporio-conferencia-cartao.ts:141`, e a branch não mexeu
  nele). Correção: datar a parcela dentro do mês corrente.

### 5.32 Empório, decisões pendentes de 23/11 (Q374 a Q384): o que ficou para depois

Registrado em 23/11/2026 (spec
`2026-11-23-emporio-decisoes-pendentes.md` (no histórico do git)), em produção
desde 23/11. As sobras abaixo saíram na branch `next-16-4-6-sobras-5-32`.

- **Fechado em 23/11:** a migração
  `20261123120000_emporio_devolucao_credito_franqueado` foi aplicada no Neon
  antes do push do merge `576c0f13` (invariante 3).
- **Fechado em 23/11 (Q386):** a ficha do cliente mostra, perto do Recebido, a
  linha "O recebido inclui R$ X de crédito do franqueado." quando há crédito
  (`resumo.credito_franqueado`, líquido das devoluções, campo aditivo); os
  números existentes não mudam. Era a surpresa de comprado em valor de item e
  recebido com o crédito (coerente com a Q303).
- **Fechado em 23/11:** a checagem de linha repetida do orçamento (Q384) agora
  roda antes da precificação; o teste da `m129` usa repetida mais quantidade zero.
- **Fechado em 23/11:** a fixture do `m100` chama `datasDasParcelas`, a função do
  sistema, em vez de reimplementar o vencimento do cartão.
- Aberto (pequeno): a linha da Q386 conta o crédito só de venda sem nada em
  aberto, inclusive acordo com parcela aberta, mas o recebimento AGENDADO de uma
  parcela de acordo não marca a venda como em aberto (o item agendado do fiado
  não traz `sale_id` nem `agreement_id`). Caso raro: crédito, fiado, acordo e
  baixa com data futura juntos.

### 5.31 Empório, sobras sem a Agromax: o que ficou para depois

Registrado em 20/11/2026, na branch `emporio-sobras-sem-agromax` (plano
`2026-11-20-emporio-sobras-sem-agromax.md` (no histórico do git), suíte
`m128`). Ela fechou das 5.23, 5.25, 5.28 e 5.30 tudo o que não depende de
equipamento real. Juiz 6/10, os dois importantes corrigidos numa leva: o
boleto pago com data futura não ficava agendado na ficha do cliente (agora
decide pelo `paid_on`) e a recusa da compensação antes do depósito ficava muda
para o Gestor da loja (agora vai ao rodapé).

**D1 a D7 confirmadas pelo usuário em 23/11/2026 (Q374)**, e as sobras abaixo
marcadas "Fechado" saíram na branch `emporio-decisoes-pendentes` (spec
`2026-11-23-emporio-decisoes-pendentes.md` (no histórico do git)).

Decisões do coordenador, confirmadas em 23/11: D1 "Agendados" do extrato
só até o fim do período (os de depois ficam na Projeção); D2 compensar antes
do dia do depósito é recusado (422); D3 repetir o recebimento do fiado com
outra data devolve 409; D4 cheque compensado com data futura mostra
"Compensa em DD/MM" (âmbar) no lugar de "Compensado"; D5 a lista de pagamentos
das Despesas não ganha marca (conta a pagar já recusa data futura); D6 o teste
da migração Q353 que segura linhas fecha sem código (`test:all` roda uma suíte
por vez, e a `m121` não está no CI); D7 padrão de 20 linhas na API e lucro da
curva ficam como estão.

- **Fechado (Q375):** fiado, cheque compensado ou boleto pago com data futura
  continua no "Em aberto" da ficha do cliente até o dia chegar, marcado
  "Agendado"; a soma dos cartões fecha.
- **Fechado (Q377):** a parcela conferida pela antecipação não mostra mais o
  botão "Desfazer a conferência" (a action sempre recusava); a tela diz para
  desfazer a antecipação.
- **Fechado:** as suítes `m98` e `m100` não supõem mais que hoje é dia útil.
- **Fechado:** o teto do valor pago do boleto não deixa mais o `centavos()`
  estourar o `Decimal(14,2)`.
- **Fechado:** o replay do fiado com outra data confere o papel antes do 409.
- **Fechado:** `viewDoMovimento` não chama mais `fimDeHojeEmBrasilia()` a cada
  linha (o dia de hoje vale uma vez por leitura).
- **Fechado:** o 20 literal em `hrefDoCaixa` e nas Aprovações saiu.
- A página da venda lê `cleared_at` direto de `emporioCheck` (escopado) e tem
  o próprio cálculo do dia em Brasília: duplicação, porque o `PagamentoView`
  não traz o campo.
- `etiquetaEmTexto` tipado como `typeof PADRAO_ETIQUETA` (literais
  `as const`).
- Cobertura: `lerExtratoAction` com `agora` sem teste direto; dois checks
  fracos na `m128` seção 1; a seção 6 prova a ida e volta da conversão, não
  que o formulário a use; o aviso do cheque com data futura não tem passo
  de roteiro; o passo "primeira de asc igual à última de desc" é pulado no dev
  (o caixa tem mais de 100 movimentos). Os passos do Vendedor no Relatórios e
  na curva foram provados com plantio só para esse papel.

### 5.30 Empório, data da baixa (Q370 a Q373): o que ficou para depois

Registrado em 19/11/2026, na branch `emporio-data-da-baixa` (plano
`2026-11-19-emporio-data-da-baixa.md` (no histórico do git); juiz 7/10, os
quatro importantes corrigidos numa leva). **Fechada em 20/11/2026** pela 5.31:
abertura do extrato limitada a hoje, Agendados do período, marca de agendado
nos Movimentos e na ficha do cliente, ordem entre depósito e compensação,
replay do fiado com data nova, teto em centavos, `agora` injetado no extrato e
no saldo, e o Gestor só com data passada no boleto (decisão do usuário em
20/11). A lista de pagamentos das Despesas ficou sem marca (D5).

### 5.29 Empório, sobras das frentes B, C, D e H (Q368, Q369): o que ficou para depois

Registrado em 19/11/2026, na branch `emporio-sobras-gestaoclick` (plano
`2026-11-19-emporio-sobras-gestaoclick.md` (no histórico do git); juiz 7/10,
o importante corrigido: estorno de parcela conferida em zero dava 500). Ela
fechou das 5.23, 5.24, 5.25 e 5.28: estorno da conferida (Q368), ordem da
carteira (Q369), link "A completar", frase das anteriores, aviso das barras,
filtro redundante do Caixa, `eh_404` e os roteiros de Retirar, Carimbar,
antecipação e estorno, e a corrida do cheque.
- **Três roteiros com falha sem relação aparente:** `emporio-impressao` (venda
  com observação fora da lista), `emporio-informacao-amarrada` (frase
  provisória da frente A no Vencido) e `emporio-relatorios-exportacao` (coluna
  "R$ 0,00" a mais em Balcão e E-commerce). Não foram rodados na `main` para
  provar que já falhavam; o juiz descartou o elo com o `eh_404`.
- **Corrida do cheque (`m122` seção 8):** só tirar as duas travas do completar
  juntas (transação serializável e `status: "recebido"` no `updateMany`)
  reprova, e quem pega é a ordem pelo Histórico. A parte (b) prova só ausência
  de 500 e consistência.
- Sem teste da edição de venda com parcela conferida em zero (passa pela mesma
  `cancelarNaTransacao` que o teste do cancelamento cobre).
- O aviso das barras nas Configurações é o `hint` cinza do `Field`; na tela de
  etiquetas é `text-atencao-tinta`. `PADDING_DA_ETIQUETA_MM` repete o `PAD`.
- `numeroDaVenda` roda dentro do laço das parcelas no cancelamento;
  `enderecoDeTudo` (`financeiro-receber.tsx`) repete o `enderecoDaAba`.
- Cenário do cartão: a venda `number: 4043` fixa colide com o unique quando o
  contador da conta do seed chegar lá; o passo 12 do roteiro lê todo
  `main tbody tr`.
- `m121`, linha ~530: um `check` com `every((p) => true)`, cláusula que não
  afirma nada (o resto do mesmo `check` afirma).

### 5.28 Empório, paginação das listas e curva ABC (Q366, Q367): o que ficou para depois

Registrado em 18/11/2026, no merge da branch `emporio-paginacao-listas`, que fechou as
dívidas 5.26 (listas que cortavam em silêncio) e 5.27 (percentuais da curva e
seletor de lucro). Juiz sem bloqueante; os dois importantes (desempate por id e
pendentes das Aprovações) corrigidos.
- **Lucro da curva diferente do Resultado** é decisão do usuário (venda menos
  custo), não defeito; a tela e o manual dizem isso.
- **API:** quem chama as listas sem `page` nem `limit` recebe 20 linhas (antes,
  até 200); o `meta.total` diz quantos há. Fica assim (D7 da 5.31).
- Fechados em 20/11/2026 pela 5.31: ordem dos Movimentos do caixa, tamanho da
  página nas Aprovações, e no roteiro antecipações, conferências, 80 e 100 por
  página em Compras e Transferências e o Vendedor fora do Relatórios.

### 5.25 Empório, balcão rápido (frente D, Q357 a Q361): o que ficou para depois

Registrado em 18/11/2026, no merge da branch `emporio-balcao-rapido` (juiz sem
bloqueante nem importante; três dos quatro menores corrigidos). A 2.74 saiu da
lista com esta frente.
- **Nunca validado com equipamento:** leitor USB de verdade, impressora térmica
  e folha adesiva real (escala 100% no diálogo, margem física da impressora).
  O roteiro simula o leitor pela busca e mede a página em mm; as barras foram
  conferidas contra um codificador EAN independente, e o usuário recebeu a
  imagem para ler com o celular.
- **A corrida de dois cadastros** fica só na `m123` (não cabe em roteiro).
- **A `m123` falhou uma vez dentro do `test:all`** (18/11, 125/126) e passou
  nas sete rodadas seguintes; suspeita: a seção da corrida sob carga. Desde
  20/11 o `test:all` guarda a saída de toda suíte que falha em
  `<tmpdir>/tibe-test-all/<suíte>.log`: se repetir, o log diz o motivo.
- Fechados em 20/11/2026 pela 5.31: no roteiro, desarquivar com código tomado,
  editar o código pelo Editar, F8 como Caixa, o Gestor nas etiquetas e o aviso
  do teto de 2000; o padrão das medidas num lugar só
  (`src/lib/emporio/etiqueta-medidas.ts`).

### 5.24 Empório, cheque em duas etapas (frente C, Q354 a Q356): o que ficou para depois

Registrado em 18/11/2026, depois do merge `76a61ba` (juiz com
os achados importantes corrigidos). A 2.73 saiu da lista com esta frente.
- **Turbopack em laço no `/emporio/vender`** (Next 16.4.3, nesta máquina): a
  página recarregava sem parar e não hidratava. O roteiro rodou com
  `npx next dev --webpack`. Não investigado.

### 5.23 Empório, conferir o cartão (frente B, Q349 a Q353): o que ficou para depois

Registrado em 17/11/2026, depois do merge `cc8a614` (juiz 8/10, achados
corrigidos).
**Fechada em 20/11/2026** pela 5.31: os roteiros do cartão contam os feriados
móveis (`feriados_nacionais(ano)` em `scripts/navegador/_lib.py`, Páscoa pelo
algoritmo de Meeus). O teste da migração Q353 que segura linhas fecha sem
código (D6: o `test:all` roda uma suíte por vez, e a `m121` não está no CI).

### 5.18 Empório, manual e cenário de demonstração: o que a revisão deixou para depois

Registrado em 05/11/2026, nas revisões da branch `emporio-manual-demonstracao`.
Nenhum bloqueia; cada um vale na próxima vez que o arquivo for tocado.
- Roteiro `scripts/navegador/manual-emporio.py`: a marca da figura
  `resultado-loja` depende do mês; a figura `orcamento-salvo` envelhece (o
  orçamento do cenário vence com os dias).
- Marcas numeradas de posição ruim no celular: o 3 de `fiado-lista-celular`
  cobre metade do valor da coluna Vendas, o 2 de `caixa-sangria-celular` fica
  entre o campo e o botão, o 3 de `venda-impressa-celular` encosta na borda do
  quadro Pagamento.
- Cenário de demonstração: os horários de hoje (sangria, conferência) não
  respeitam a hora em que o cenário roda; o CNPJ de demonstração não tem dígito
  verificador válido; rodar em outro dia exige `--apagar` antes. A trava
  manda encerrar o turno pela tela e rodar de novo, mas isso não refaz o
  estado: a chave `turno-dia-<loja>-00` repete o turno já encerrado, hoje fica
  sem turno aberto e os 30 dias mantêm as datas da primeira montagem (nada
  duplica). O "de hoje fica aberto" da Q189 vale na primeira rodada.
- `manual-emporio.py`: o vencimento `"2026-11-15"` da compra pendente é fixo
  (depois dele a figura mostra a compra vencida, sem reprovar); a figura
  `relatorios-periodo` mostra 30 dias, e não o mês atual que a tela abre.
- O roteiro desativa um usuário demo por um instante para a figura
  `equipe-caixa` (só local, desfeito no `finally`).

### 5.15 O filtro de situação das Negociações lê o período inteiro

Registrado na E10.1 (13/10/2026), rodada 2 do Codex; o usuário escolheu
"calcular e filtrar" sabendo do limite. A situação não é gravada, então
`listNegotiations` com `situacao` traz todos os negócios do período com os
lançamentos (uma consulta), filtra em memória e só então pagina; o detalhe da
página continua montado um por um, como na lista sem filtro. Com dezenas de
milhares de negócios no período, a chamada pesa. O caminho é derivar a
situação em SQL ou guardá-la com índice, e hidratar a página em lote.

### 5.13 A busca por nome não tem índice próprio

Registrado na E7 (08/10/2026), a partir da primeira rodada do Codex. A dívida
5.0 fechou: "Ze Carlos" casa "Zé Carlos" no banco, pela coluna gerada
`name_busca` de `Contact` e `ServiceClient`, sem ler a tabela para a memória.
Mas o filtro é `LIKE '%termo%'`, que nenhum índice B-tree atende: o Postgres
lê as linhas do tenant (pelo índice `tenant_id`) e filtra uma a uma. Em 08/10
o maior tenant tinha poucos contatos. Fechar: extensão `pg_trgm` e índice GIN
`gin_trgm_ops` em `name_busca`, quando um tenant passar de dezenas de milhares
de contatos. Termo com menos de 3 letras não usa o índice de qualquer jeito.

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

### 5.10 O buffer de mensagens picadas não é idempotente por mensagem

Achado pela quarta rodada do Codex na E3 (07/10/2026). Desde a 3.1 a conexão
compartilhada do Redis tem limite de 2 s, e um comando que estoura o limite
ainda executa depois. O append do buffer virou um script atômico (contador e
pedaço juntos), mas não sabe qual mensagem é: se o script atrasar e o n8n
reenviar, o atrasado executa depois do retry, avança o contador, e o flush do
retry sai `ready: false`. A mensagem fica no buffer sem ninguém para consumir.

A classe é anterior à 3.1 (antes o comando pendurava, a Vercel devolvia 504 e
o n8n reenviava do mesmo jeito); o limite curto só a torna menos rara. Exige
Redis lento por mais de 2 s E reenvio do n8n. **Custo:** a rota do buffer
receber o id da mensagem (o `message_id`, que o fluxo já tem nesse ponto) e o
script devolver o mesmo token para o mesmo id.

**Conferido em 14/10/2026, lendo o fluxo de produção:** nenhum nó HTTP tem
`retryOnFail`, então o n8n não reenvia sozinho; o cenário só nasce de quem
reexecutar à mão pelo painel. E "mesmo token para o mesmo id" tem um custo
que este texto não via: o webhook DUPLICADO da Evolution (duas execuções com o
mesmo id) passaria a ter as duas vencendo o flush e responderia duas vezes,
onde hoje só a última responde. Fica parada até alguém ligar retry no fluxo.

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

---

## O que NÃO é dívida, e por quê

Registrado para uma sessão futura não "consertar" o que é decisão:

- **Saldo derivado, nunca gravado** (rebanho e estoque): é o invariante 2.
- **Recusa cancela sempre no estoque**, mesmo quando a mensagem traz correção
  contrastiva: decidido em 2026-08-18 depois de a alternativa gravar dinheiro.
  Reabrir exige ancorar no texto digitado, nunca em comparar campos remontados.
- **O produto nunca é criado pela conversa**: cadastro exige categoria e
  unidade, e adivinhar as duas cria três saldos para a mesma coisa.
- **Duas instâncias NextAuth** (tenant e plataforma): é o que impede uma sessão
  de tenant alcançar o painel interno.
- **Os valores estimados da permuta (§12.4 de Negociações)**: fora da v1,
  decisão de 13/08 reconfirmada pelo usuário em 14/10/2026. O valor da permuta é
  só a diferença em dinheiro; reabrir quando um cliente pedir.
- **O histórico das Negociações (aceite 23 do §21)**: o usuário confirmou em
  14/10/2026 que está atendido pela lista com os nove filtros (E10) e pela ficha
  do contato, que lista os negócios dele.
