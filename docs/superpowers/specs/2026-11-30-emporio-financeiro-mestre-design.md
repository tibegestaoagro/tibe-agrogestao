# Empório: Documento Mestre (empresa, centros de custo, tesouraria e resultados)

Data: 30/11/2026. Decisões Q398 a Q411, tomadas com o usuário nesta data.
Módulo 39 (Meu Empório), em produção e usado pela Agromax na conta Da Mata.

## 1. Origem e intenção

Em 30/11/2026 a Agromax mandou o "Documento Mestre de melhorias" do Empório
(`EMPORIO_Documento_Mestre.docx`). O documento fica **fora do git**, só na
máquina, em `docs/ajustes-financeiro-emporio/`: ele descreve o ERP interno do
grupo e o repositório é público (Q411). Esta spec cita os códigos dele
(`INV-CC-*`, `RN-CC-*`, `RF-CC-*`, `RF-FIN-*`, `DC-*`) para a rastreabilidade.

O documento pede três áreas: centros e subcentros de custos, financeiro e
tesouraria, e uma Central de Resultados. O objetivo dele, nas palavras do
cliente: "evoluir o ERP existente, gerando estrutura sem gerar
complexidade".

**O que esta spec faz:** constrói tudo o que dá para construir **sem resposta
da Agromax**. O que depende de regra de negócio que só ela pode definir entra
pronto e desligado (ou com valor neutro), e a pergunta vira dívida (§9). O
usuário não consegue respostas da Agromax agora e quer seguir.

O diagnóstico do que existia em 30/11 (três levantamentos no código) está
resumido em §2.

## 2. Ponto de partida (verificado no código em 30/11/2026)

- **Uma conta = uma empresa.** `Tenant.document` é único. A loja
  (`Establishment.document`) tem um CNPJ opcional, que só serve à impressão.
  `BankAccount.document` é o CNPJ da conta (Q310). Não existe entidade
  "empresa".
- **Categoria de despesa é texto solto.** `FinancialEntry.category` é
  `String?`, sem chave. `FinancialCategory` é uma lista plana (nome, tipo,
  ativa), compartilhada com a fazenda, com 17 despesas de campo e nada de
  varejo. A "Conta avulsa" do Empório não tem categoria. Frete, taxa de
  cartão, antecipação e "Mercadorias" são nomes fixos no código.
- **O Empório usa a mesma tabela da fazenda.** Fiado, despesas, boletos e
  acordos são `FinancialEntry` com `related_module = emporio`; as baixas são
  `FinancialPayment`; o dinheiro anda em `CashMovement`. A baixa parcial e o
  cancelamento de pagamento existem só para a fazenda
  (`financial-payments.ts`) e recusam o Empório (`ENTRY_DO_EMPORIO`).
- **Pagar despesa no Empório é sempre o valor inteiro**
  (`emporio-despesas.ts`, `carregarContasDoPagamento`). Receber fiado já
  distribui um valor por vários lançamentos (`receberFiadoAction`).
- **Desfazer baixa apaga o registro.** `chequeVoltouAction`,
  `boletoParaFiadoAction` e o cancelamento da fazenda fazem `delete` do
  `FinancialPayment`. O rastro fica só no `EmporioAuditLog`.
- **Sem saldo, recusa.** Pagar e transferir sem saldo devolvem
  `INSUFFICIENT_CASH` (409), na gaveta e na conta bancária.
- **Saldo nunca é gravado.** O saldo da conta é a soma dos `CashMovement`
  até hoje mais os recebíveis de cartão já creditados (`saldosDasContas`).
- **Já existe e fica:** extrato por conta (uma por vez, sem saldo acumulado,
  sem fornecedor), central de saldos, fluxo projetado semanal de 30/60/90
  dias, carimbo manual de conciliação por linha, data da baixa retroativa
  (Q370 a Q373), despesa fixa mensal com rateio, Histórico
  (`EmporioAuditLog`), Resultado da Loja, ponto de equilíbrio simples,
  curva ABC 80/95, perdas fora do CMV, custo médio ponderado móvel **por loja**
  e produto, congelado na venda.
- **Não existe:** árvore de centros de custo, classificação econômica, DRE do
  Empório, EBITDA e lucro líquido, fechamento do mês, OFX, conta a receber
  manual, desconto e juros fora do boleto, previsão de liquidação,
  reapresentação de cheque, cheque repassado a fornecedor, limite bancário,
  cobertura de estoque.

## 3. Decisões do usuário (30/11/2026)

| Q | decisão |
|---|---|
| Q398 | **A Empresa (CNPJ) entra agora.** Toda conta nasce com uma empresa, feita a partir do CNPJ da conta. Lojas e contas bancárias pertencem a uma empresa. Funciona com 1 ou N CNPJs: depois é só cadastrar as outras e mover as lojas. |
| Q399 | **Árvore de centros de custo nova, só do Empório.** A fazenda e o agente do WhatsApp continuam com as categorias de hoje. Frete, cartão, antecipação e mercadorias viram nós de sistema. As despesas antigas vão para o nó "A classificar". Princípio do usuário: **o financeiro do Empório é pensado separado do financeiro da fazenda.** |
| Q400 | **Separado na regra, na mesma tabela.** Os campos novos são só do Empório (empresa, centro de custo, previsão, desconto, juros, multa, estorno). Toda regra mora nas actions do Empório. A fazenda não enxerga nem muda nada. Sem migração de dados. Tabelas próprias ficam como opção futura. |
| Q401 | **Estorno é lançamento novo.** A baixa original fica, marcada como estornada, com motivo, quem e quando. O dinheiro volta por movimento inverso na data do estorno. Mês fechado não muda. O cheque que voltou e o boleto que vira fiado passam a estornar, não apagar, daqui para frente; o passado fica como está. |
| Q402 | **Saldo negativo: a conta bancária pode, a gaveta não.** Na conta, aviso com saldo atual e resultante, e segue. Na gaveta, a recusa de hoje continua. |
| Q403 | **A tela da árvore segue a intenção do documento, no kit do Tibé.** Entram os comportamentos úteis. Sai a máquina de verificações (RN-CC-100 a RN-CC-126) e as medidas seguem o kit. Item que a Agromax cobrar literal na homologação vira ajuste pontual. |
| Q404 | **Dois fechamentos do mês, independentes, por empresa:** financeiro e econômico. Mês fechado recusa escrita com data dentro dele. Reabrir exige motivo. Por enquanto fecham e reabrem o Dono e o papel Financeiro. |
| Q405 | **Juros e multa automáticos entram prontos e desligados.** Nenhuma taxa é presumida; a Agromax liga quando definir. |
| Q406 | **Configuração com valor neutro:** calendário comercial segunda a sábado, sem feriados; safra sem definir (a opção só aparece depois de configurada); ABC 80/95; impostos "não informado". A DRE nasce com as linhas do documento e mostra "não informado" onde falta regra. |
| Q407 | **Custo médio continua por loja**, como em produção, até a Agromax responder (o documento diz "por CNPJ e produto"). |
| Q408 | **Previsão de liquidação separada do vencimento.** Vencido sem previsão sai da primeira semana do fluxo e vai para uma faixa própria. |
| Q409 | **Entram também:** OFX (leitor genérico, sem criar lançamento sozinho), recorrente a receber, entrada e saída direta com centro de custo, limite bancário informativo, reapresentação de cheque, cheque repassado a fornecedor. |
| Q410 | **Ficam como dívida:** transferência e compensação entre empresas com obrigação de restituir (RF-FIN-017 a 020), a Q311 (contas no fiado, RF-FIN-003), os requisitos de centros de custo anteriores ao nº 100, e toda regra listada em §9. |
| Q411 | O Documento Mestre **não** vai para o git. |
| Q412 | **Desconto só para a gestão (Gestor da loja, Financeiro, Gerente geral, Dono); motivo sempre obrigatório; o teto de aprovação do pagar compara o principal.** Decisão do usuário em 01/12/2026. |

| Q413 | **Cheque: os dados obrigatórios da A12 valem antes de o cheque sair da carteira.** O balcão continua salvando o cheque "A completar" (Q354); depositar, repassar a fornecedor e reapresentar exigem todos os dados. Os cheques antigos continuam como "A completar". Decisão do usuário em 01/12/2026. |
| Q414 | **Transferência entre empresas do grupo sem obrigação de devolver é permitida**, marcada "Transferência entre empresas", sem título e fora da DRE. A tela pergunta se há obrigação de devolver; com obrigação, vale a RF-FIN-017. Decisão do usuário em 02/12/2026. |
| Q415 | **O título entre empresas grava a empresa** (campo novo, só para esses títulos), fica sem loja e fora da DRE; quem transfere não escolhe loja. Exceção aceita à §6.1 ("não se grava `company_id` em `FinancialEntry`"). Decisão do usuário em 02/12/2026. |
| Q416 | **Transferência entre empresas, encontro de contas (entre empresas e com cliente/fornecedor) e o estorno deles: só Dono e Financeiro.** Decisão do usuário em 02/12/2026. |
| Q417 | **Encontro com cliente/fornecedor (RF-FIN-020): fiado e avulsas.** A receber: fiado de venda (inclusive parcelas de acordo) e conta a receber avulsa do cliente. A pagar: conta avulsa, compra e frete do fornecedor. Cheque, boleto e cartão ficam de fora. Decisão do usuário em 02/12/2026. |
| Q418 | **Vários títulos no encontro: divisão automática, ajustável.** A pessoa marca os títulos e o valor; a tela distribui pelo vencimento mais antigo primeiro e deixa ajustar cada um antes de confirmar. Os dois lados sempre somam o mesmo. Decisão do usuário em 02/12/2026. |
| Q419 | **Encontro com cliente/fornecedor em tela própria:** Financeiro › Encontro de contas (escolhe a empresa e a pessoa, vê os dois lados, compensa; lista os encontros, com estorno). O entre empresas fica na tela Entre empresas. Decisão do usuário em 02/12/2026. |
| Q420 | **O estorno desfaz o encontro inteiro**, com motivo, e reabre todos os títulos dele. Não há estorno por título. Decisão do usuário em 02/12/2026. |
| Q421 | **A Agromax cadastra tudo pelas telas.** A planilha de centros (`02_Cadastro_Mestre_Centros.xlsx`) entra por um botão "Importar planilha" na tela Centros de custo: a pessoa sobe o arquivo, vê a prévia e confirma; o agente não grava na conta. As colunas "Situação" e "Observação" são ignoradas (pedido da Agromax em 02/12); o resto entra. Depois ela ajusta tudo na árvore. Decisão do usuário em 02/12/2026. |
| Q422 | **O centro de custo ganha um "Código" de texto** (ex.: `01.01.03`), editável na árvore e único por conta; o número automático continua por baixo. **A natureza ganha um terceiro valor, "Tributária sobre resultado"** (IRPJ, CSLL). "A validar" na planilha entra em branco. Decisão do usuário em 02/12/2026. |
| Q423 | **Os nós de sistema que repetem folhas da planilha vão para o lugar dela:** na importação, o nó de sistema (Frete, Taxas de cartão, Tarifas bancárias, Antecipação) passa para dentro do grupo da planilha e recebe o código e o nome dela; a folha repetida não é criada; os lançamentos seguem ligados nele. Decisão do usuário em 02/12/2026. |
| Q424 | **A receber por título:** uma linha por título (venda, parcela de acordo, conta avulsa), com caixa de marcar e colunas; receber os marcados abate exatamente aqueles títulos. Entra antes da 4c-2, que reaproveita a mesma tabela. Pedido da Agromax em 02/12 (modelo: a tela de títulos do sistema anterior). Decisão do usuário em 02/12/2026. |
| Q425 | **Juros e multa automáticos valem para receber e para pagar.** A empresa tem dois conjuntos de parâmetros (ao receber, ao pagar); a exceção do cliente vale ao receber e a do fornecedor ao pagar. Decisão do usuário em 03/12/2026. |
| Q426 | **A carência é tolerância:** quem paga dentro dela não paga encargo; passou dela, os juros contam desde o vencimento. A validação legal fica com a Agromax (A11). Decisão do usuário em 03/12/2026. |
| Q427 | **Cobrar menos que o calculado (reduzir ou dispensar) é só da gestão**, a mesma do desconto (Q412), sempre com motivo, que vai para o Histórico. Decisão do usuário em 03/12/2026. |
| Q428 | **A sugestão automática vale para fiado e avulsas:** ao receber, fiado de venda, parcela de acordo e conta a receber avulsa; ao pagar, conta avulsa, compra e frete. Cheque, boleto, cartão e entre empresas ficam de fora. Decisão do usuário em 03/12/2026. |
| Q429 | **As quatro permissões de fechamento (A15) só existem para Dono e Financeiro.** O Dono tem sempre as quatro. Cada Financeiro nasce com as quatro marcadas, e o Dono desmarca, uma por uma, na tela Equipe. Decisão do usuário em 03/12/2026. |
| Q430 | **Só fecha mês que já terminou** (no fuso de Brasília): dezembro fecha a partir de 1º de janeiro. O balcão, que grava com a data de hoje, nunca é travado por fechamento. Decisão do usuário em 03/12/2026. |
| Q431 | **A Entrega 6 vai em duas fatias:** 6a (fechamento financeiro, as quatro permissões, a guarda em todas as escritas e a trava do `npm run check`) e 6b (fechamento econômico, retrato lido no Resultado e despesa fixa respeitando mês fechado). O teste F completo fecha na 6b. Decisão do usuário em 03/12/2026. |
| Q432 | **No fechamento econômico, só o quadro do Resultado congela:** o retrato guarda os números de cada loja da empresa (vendas, custo, margem, perdas, fixas, frete, cartão, resultado), e a aba Resultado do mês fechado lê o retrato. Os produtos do mês e as vendas com margem negativa continuam calculados na hora, com um aviso. A Entrega 7 (DRE) lê o mesmo retrato. Decisão do usuário em 03/12/2026. |
| Q433 | **A Entrega 7 vai em quatro fatias:** 7a (configurações neutras e a DRE por empresa, loja e consolidada, competência e caixa, com o filtro Empresa e o teste A), 7b (resultado por item, custo histórico x reposição, participação, ABC por contribuição, comparações), 7c (equilíbrio e lucro desejado com o teste E, estoque a custo, cobertura, sem vendas) e 7d (A03, custo médio por pessoa jurídica, com ensaio da migração). O juiz final em Opus 5.5 vem depois da 7d. Decisão do usuário em 03/12/2026. |
| Q434 | **DRE de caixa = dinheiro que entrou e saiu:** receita pelo dinheiro de venda que entrou (à vista na data da venda, fiado e contas a receber na data da baixa, cartão na data do crédito); despesas pelo pagamento, por subcentro, inclusive a compra de mercadoria; sem CMV. Decisão do usuário em 03/12/2026. |
| Q435 | **O quadro da aba Resultado e a DRE convivem:** o quadro (só despesas fixas, congelado no fechamento) fica como está; a DRE (todas as despesas pelo subcentro) é uma aba nova; as duas telas trazem uma nota com a diferença. Decisão do usuário em 03/12/2026. |

**Revistas pelas respostas da Agromax de 01/12 (§11):** Q403 (os tempos de
espera, salvamento e verificação passam a ser obrigatórios, A25), Q404 (quatro
permissões separadas, A15), Q406 (segunda a sexta com feriados, ABC 80/15/5,
regimes informados, A16 a A21), Q407 (custo médio por raiz do CNPJ, A03) e
Q410 (transferência e encontro de contas dentro do grupo, A04 a A07). Onde
§3 e §11 divergem, vale §11.

## 4. Objetivos, não objetivos e anti-objetivos

**Objetivos**
- A Agromax consegue lançar toda despesa num subcentro, ver a árvore, e ler
  uma DRE por empresa, loja e consolidada, por competência e por caixa.
- Contas a pagar e a receber do Empório aceitam baixa parcial, vários meios e
  contas, lote, desconto, juros e multa manuais, e estorno com motivo.
- O dinheiro tem extrato confiável (várias contas, saldo acumulado,
  cliente e fornecedor, exportação), conciliação por OFX e por mão, e
  fechamento do mês.

**Não objetivos (o documento exclui ou adia)**
- Controle de investimentos (RN-FIN-024), reserva mínima (RN-FIN-038),
  estoque médio e GMROI (DC-41063), central de rentabilidade por cliente
  (RN-RES-027), tudo o que o documento marca "evolução futura, não contratar"
  (RF-RES-002 a 015 e afins).
- Integração bancária direta e transferência bancária automática.
- Mudar o Financeiro da fazenda ou o agente do WhatsApp.

**Anti-objetivos (falha mesmo funcionando)**
- Qualquer número do resultado ou do saldo que mude o passado sem rastro.
- Um valor presumido onde a Agromax não definiu (taxa de juros, imposto,
  safra): o certo é mostrar "não informado", nunca zero disfarçado.
  O documento é explícito: "ausência de informação não equivale a zero".
- Lançamento duplicado por clique duplo ou rede instável.
- Telas mais complexas que as de hoje para quem só vende e recebe no balcão.

## 5. Restrições

- **Invariantes do projeto valem integralmente:** `tenant_id` só pelo client
  escopado e todo model novo em `TENANT_SCOPED_MODELS`; saldo nunca gravado;
  migração antes do push; regra em `src/lib/actions/*`; ordem action, rota,
  tela; escrita do Empório registra no Histórico (conferência 19); cabeçalho
  padrão do Empório (conferência 20); painel de escrita no kit com recusa
  campo a campo (conferências 10, 11 e 15); dinheiro em formato brasileiro.
- **Produção em uso.** A Agromax usa o Empório todo dia. Mudança de schema
  segue o padrão de duas entregas quando um campo novo vira obrigatório
  (anulável, preenche, depois obrigatório), para o código no ar não quebrar
  entre a migração e o deploy.
- **Leitores de `FinancialPayment`.** Resultado, projeção, relatórios, fiado,
  acordos, cheque, boleto e cartão leem as baixas. Qualquer mudança no
  significado de `FinancialPayment.amount` quebra esses leitores; por isso o
  desenho mantém o significado (§6.3).
- **Sem biblioteca de planilha.** "Exportar para Excel" usa o CSV que o
  Empório já gera (`src/lib/emporio/csv-*.ts`). PDF usa a impressão A4 que já
  existe ou o `pdf-lib`. Um `.xlsx` de verdade só se a Agromax cobrar.

## 6. O desenho

### 6.1 Empresa (Q398)

- Model novo `EmporioCompany`: nome, CNPJ (único na conta), arquivada em.
  Tenant-scoped.
- `Establishment.company_id` e `BankAccount.company_id`. Na migração, cada
  conta ganha uma empresa a partir do `Tenant.document`/nome, e todas as lojas
  e contas bancárias apontam para ela. Primeiro anulável e preenchido; na
  entrega seguinte, obrigatório.
- A empresa de um lançamento é a da loja dele; a de um movimento de dinheiro
  é a da loja ou a da conta bancária. Não se grava `company_id` em
  `FinancialEntry` nem em `CashMovement`, a menos que o construtor ache uma
  consulta que precise disso por desempenho (aí entra preenchido na mesma
  transação).
- **Regra provisória entre empresas (Q410):** baixa e transferência só usam
  conta bancária da mesma empresa da loja. Com uma empresa só, nada muda. Com
  mais de uma, a operação cruzada é recusada com mensagem clara ("Transferir
  entre empresas ainda não está disponível"), até a dívida ser resolvida.
- Tela: cadastro de empresas em Configurações do Empório (criar, editar nome e
  CNPJ, arquivar quando não tem loja ativa) e o campo "Empresa" na loja e na
  conta bancária. Filtro por empresa nos relatórios de dinheiro e de
  resultado, ao lado do filtro de loja que já existe.

### 6.2 Centros de custo (Q399, Q403)

**Dados**
- Model novo `EmporioCostCenter`: código, nome, descrição, pai, ordem entre os
  irmãos, tipo (`despesa` ou `receita`, herdado da raiz), ativo, chave de
  sistema (`frete`, `taxas_cartao`, `antecipacao`, `mercadorias`,
  `a_classificar`; nula nos nós do usuário).
- **Código imutável, gerado pelo sistema** (sequencial por conta). Não é
  hierárquico, porque mover um nó mudaria um código hierárquico.
- **Classificação econômica com vigência** (DC-41053): model
  `EmporioCostCenterClassification` com o subcentro, vale a partir de,
  comportamento (fixo, variável), natureza (operacional, financeira),
  recorrente (sim/não) e com desembolso (sim/não; "não" é depreciação e
  afins). As características coexistem. Mudança cria nova vigência; o passado
  usa a vigência da data do lançamento.
- `FinancialEntry.emporio_cost_center_id` (só Empório). Exceção individual
  (DC-41054): campos de classificação sobrescrita no lançamento, com
  justificativa, quem e quando; o padrão do subcentro fica preservado.

**Regras**
- Só nó folha recebe lançamento (INV-CC-01). Nó com lançamento não ganha
  filho: a tela pede para mover os lançamentos antes.
- Mover nó leva os descendentes, não aceita ciclo nem pai inativo, e o nó
  movido vai para o fim dos irmãos (INV-CC-02).
- Inativar um nó inativa os descendentes; nó inativo não recebe lançamento
  novo, mas o histórico continua lendo.
- Nó de sistema não se apaga, não se move para fora da raiz certa e não perde
  a chave. "A classificar" é folha de despesa e recebe as despesas antigas.
- Todo lançamento novo do Empório sai com subcentro: conta avulsa, despesa
  fixa e despesa variável passam a pedir o subcentro. Os automáticos (frete,
  taxa de cartão, antecipação, mercadorias) usam o nó de sistema.

**Tela (intenção do documento, no kit)**
- Árvore com o primeiro nível recolhido, expandir e recolher tudo, pesquisa
  por código, nome e situação, breadcrumb do selecionado com os ancestrais
  destacados, contagem de filhos.
- Ordenar irmãos por arrastar e por teclado, com desfazer e refazer até
  salvar; "Salvar ordem" é uma operação única e idempotente (chave de
  operação). Se a gravação falhar ou a rede cair, a tela recarrega o estado
  oficial e diz que a ordem não foi salva. Durante a gravação, a ordenação
  fica travada.
- Detalhe do subcentro: as despesas dele, inclusive canceladas, paginadas,
  data decrescente, com abertura e volta direta (INV-CC-05). Aviso de edição
  não salva ao sair.
- Mensagem de sucesso no padrão do kit (o documento pede 5 segundos e uma
  por vez).
- **Fora:** RN-CC-100 a RN-CC-126 (tempos limite, verificações automáticas e
  manuais, contagem "Disponível em 00:10") e as medidas exatas
  (RF-CC-143 a RF-CC-164), que seguem o kit. A barra fixa no topo e o
  "Voltar ao topo" entram se a árvore passar de uma tela.

### 6.3 Títulos: baixa, desconto, juros, estorno (Q400, Q401, Q402)

**Significado mantido:** `FinancialPayment.amount` continua sendo o **principal
liquidado**, o que abate o saldo do título. Todo leitor atual continua certo.

**Campos novos (só Empório)**
- Em `FinancialPayment`: juros, multa, outros acréscimos, desconto. O dinheiro
  que anda é `principal + juros + multa + acréscimos - desconto`
  (RF-FIN-015). Exemplo do teste B do documento: título de 10.000, recebe
  4.000 com desconto de 500 = principal 4.500, desconto 500, dinheiro 4.000,
  saldo 5.500.
- Em `FinancialPayment`: `settlement_id`, a liquidação a que pertence.
- Model novo `EmporioSettlement` (liquidação): tipo (receber, pagar), data
  efetiva, chave de operação, quem, observação. Uma liquidação agrupa várias
  baixas: vários títulos (lote, RF-FIN-009), vários meios e contas
  (RF-FIN-013). Grava tudo numa transação só, ou nada.
- Em `FinancialEntry`: data de previsão de liquidação (Q408, RF-FIN-031),
  alterada só com motivo (vai para o Histórico).

**Estorno (Q401)**
- Estornar cria uma baixa **negativa** ligada à original
  (`reverses_payment_id`), com motivo, quem e quando, e um `CashMovement`
  inverso na data do estorno. A original ganha "estornada em" e fica.
- Por que negativa: a soma das baixas continua dando o saldo do título sem
  mudar nenhum leitor, e o extrato mostra as duas linhas, como o documento
  pede (RF-FIN-012).
- Estorno parcial, individual ou da liquidação inteira. Desconto e encargos
  invertem junto. As outras baixas do título não mudam.
- O cheque que voltou (`chequeVoltouAction`) e o boleto que vira fiado
  (`boletoParaFiadoAction`) passam a estornar em vez de apagar. Registros
  apagados no passado ficam como estão.

**Pagar e receber**
- Despesa do Empório aceita baixa parcial (RF-FIN-001). Estado derivado:
  aberto, parcial, liquidado. O `status` atual continua `pending` até
  quitar, para não mudar os leitores.
- Receber fiado aceita, além de dinheiro e PIX, cheque (§6.4) e vários meios
  na mesma liquidação, com desconto e juros manuais.
- A conta escolhida no recebimento continua obedecendo a Q311 (dívida,
  RF-FIN-003).
- O pedido de pagamento com aprovação (`EmporioPaymentRequest`) passa a
  aceitar valor parcial.
- Conta a receber manual, sem venda (RF-FIN-008): devedor (cliente do
  Empório ou outro), subcentro de receita, valor, emissão, vencimento,
  parcelas que somam o total, documentos e observação. Não gera venda nem
  receita de mercadoria.
- Entrada e saída direta, sem título (RF-FIN-042): empresa, loja, conta,
  data, valor, descrição, subcentro, contraparte quando houver.

**Saldo negativo (Q402)**
- A action que tira dinheiro de **conta bancária** sem saldo devolve uma
  recusa própria (por exemplo `SALDO_NEGATIVO_CONFIRMAR`) com o saldo atual e
  o resultante. A tela mostra o aviso e reenvia com a confirmação. Com a
  confirmação, segue.
- Na **gaveta**, a recusa `INSUFFICIENT_CASH` de hoje continua.
- Limite bancário opcional por conta (RF-FIN-022): valor, vigência, taxas.
  Só informa (próprio, limite, usado, disponível, vencido ou excedido); nunca
  bloqueia.

**Juros e multa automáticos (Q405, RF-FIN-016)**
- Parâmetros por empresa, com exceção por cliente, fornecedor e título:
  multa (%), juros (% ao mês, pró-rata por dia), carência (dias). Tudo
  **desligado** por padrão.
- Ligado, o sistema sugere os encargos na baixa a partir do atraso e do saldo
  evolutivo, guarda o calculado e o aplicado, e aceita ajuste ou dispensa com
  motivo. Nunca cobra de novo encargo já liquidado. A precedência entre
  empresa, cliente, fornecedor e título é a mais específica vencendo; a
  Agromax confirma depois (§9).

### 6.4 Cheques (Q409)

- Campos novos em `EmporioCheck`: agência, conta, CPF/CNPJ do emitente,
  previsão de depósito. Opcionais por enquanto (§9).
- Cheque no recebimento do fiado (RF-FIN-007): um ou vários cheques mais
  outros meios na mesma liquidação. A dívida quita no recebimento; o banco só
  é creditado na compensação, como hoje.
- Devolução temporária e definitiva (RF-FIN-025, 026): estado novo
  `reapresentado`. Na temporária, a dívida continua quitada e o cheque ganha
  nova previsão. Só a definitiva estorna a baixa e devolve a dívida (com o
  estorno de §6.3).
- Cheque de terceiro para fornecedor (RF-FIN-027): pagar despesa com um ou
  vários cheques recebidos mais outros meios. O cheque sai da
  disponibilidade, sem movimento bancário inventado. Estado novo
  `repassado`, ligado ao fornecedor e à baixa da despesa.
- Devolução do cheque repassado (RF-FIN-028): o fornecedor devolve, a baixa
  da despesa é estornada e a do cliente também, cada uma quando se tornar
  exigível.

### 6.5 Tesouraria (Q408, Q409)

- **Extrato** (RF-FIN-004, 006): uma ou várias contas e gavetas, período,
  empresa e loja; saldo inicial, movimentos em ordem, origem, cliente ou
  fornecedor, valor, saldo acumulado, totais, saldo final; transferência
  interna identificada e fora dos totais externos; negativo destacado.
  Imprimir (A4) e exportar (CSV e PDF).
- **Transferência entre contas** (RF-FIN-010, 021): tarifa como lançamento
  separado no subcentro de sistema de tarifas, estorno da transferência
  inteira, saldo negativo com aviso na conta (Q402). Comprovante opcional.
- **Central de disponibilidades** (RF-FIN-023): a que existe, mais empresa,
  limite bancário, negativo e líquido separados. Consolidado não sugere que o
  dinheiro circula livre entre CNPJs.
- **Fluxo de caixa** (RF-FIN-029 a 032, 037): calculado por dia; agrupado por
  dia, semana, mês, trimestre, semestre, ano, período livre e, depois de
  configurada, safra. Realizado (movimentos) e projetado (títulos,
  remanescentes, cheques não compensados, recebíveis de cartão, recorrentes),
  usando a previsão quando houver e o vencimento quando não. Vencidos sem
  previsão numa faixa própria. Saldo mínimo e máximo do dia e datas críticas.
  Sem probabilidade, cenário ou previsão de venda.
- **Recorrentes** (RF-FIN-033 a 036): a despesa fixa de hoje ganha
  antecedência configurável e mudança de valor com vigência, que mostra os
  títulos abertos afetados e confirma um a um, sem mexer nos liquidados.
  Recorrente a receber é o mesmo mecanismo, para receita. A geração continua
  ao acessar o Empório (dívida 2.49) e não duplica.

### 6.6 Conciliação (Q409)

- **OFX** (RF-FIN-039): importar arquivo OFX 1.x (SGML) e 2.x (XML), conferir
  que é da conta escolhida, impedir a mesma importação duas vezes (pelo
  identificador da transação), sugerir pares por valor, data e identificador,
  confirmar um a um ou em lote, mostrar o que não casou dos dois lados,
  desfazer. Nunca cria lançamento nem liquida sozinho.
- **Manual** (RF-FIN-040): o carimbo por linha que existe, mais lote, filtro e
  origem (manual ou OFX).
- **Saldo informado** (RF-FIN-041): saldo do banco por conta e data, comparado
  com o do sistema na mesma data, diferença destacada e histórico. Não ajusta
  nada sozinho.

### 6.7 Fechamentos (Q404)

- Model novo `EmporioPeriodClose`: empresa, mês, tipo (financeiro ou
  econômico), fechado em e por, reaberto em e por, motivo, e um retrato
  (resumo, pendências e, no econômico, o resultado do mês). Cada fechamento e
  cada reabertura é uma linha; o histórico é a sequência.
- **Financeiro** (RF-FIN-044, 045): recusa toda escrita de dinheiro com data
  efetiva no mês fechado daquela empresa (baixa, estorno, transferência,
  movimento, correção de data, carimbo de conciliação). O estorno de uma baixa
  de mês fechado cai no mês aberto. Liquidar título antigo no mês aberto
  continua livre. Pendências (conciliação, diferença do saldo informado)
  aparecem no fechamento e não impedem confirmar.
- **Econômico** (DC-41067): recusa o que muda o resultado daquele mês
  (reclassificar lançamento, editar ou cancelar despesa de competência no mês,
  cancelar venda do mês). Devolução continua entrando na data da devolução.
  A leitura do mês fechado usa o retrato gravado; reabrir volta a calcular.
  O retrato é um relatório congelado, não um saldo: não fere o invariante 2.
- Uma função única de guarda, chamada por toda action de escrita do
  Empório que mexe em dinheiro ou resultado. Uma trava do `npm run check`
  reprova action nova de escrita sem a guarda, no padrão da conferência 19.
- Quem fecha e reabre: Dono e Financeiro (Q404), até a Agromax dizer outra
  coisa.

### 6.8 Central de Resultados (Q406, Q407)

Fórmulas do documento (§4.1 dele), aplicadas como estão:

- valor bruto = quantidade x preço bruto; valor vendido = bruto - descontos
  comerciais; receita líquida = valor vendido - demais deduções;
- CMV = quantidade x custo reconhecido na venda (o congelado de hoje, por
  loja, Q407);
- markup fator = valor vendido / CMV; markup % = (fator - 1) x 100;
- lucro bruto = receita líquida - CMV; contribuição = lucro bruto - despesas
  variáveis;
- EBITDA = contribuição - despesas fixas operacionais (sem depreciação);
  resultado operacional = EBITDA - depreciação; antes dos tributos =
  operacional + resultado financeiro; lucro líquido = antes dos tributos -
  tributos sobre o lucro;
- deduções sobre a venda e tributos sobre o lucro: **"não informado"** até a
  Agromax definir o regime (Q406). Lucro líquido aparece como "não
  informado" enquanto o tributo estiver em aberto, com o resultado antes dos
  tributos visível.

Telas e consultas:
- **DRE** (DC-41051, 052): por empresa, loja quando possível e consolidada;
  competência e caixa; linhas que expandem e recolhem, com os subcentros
  embaixo das despesas pela classificação; detalhar até a origem; valores e
  percentuais; comparar períodos; imprimir e exportar; lacunas sinalizadas
  ("A classificar", subcentro sem classificação, custo estimado).
- **Resultado por item** (DC-41048): a lista inteira, não só o top 10, com
  quantidade, preço, desconto, CMV, despesa variável, markup, lucro bruto e
  contribuição; filtros por produto, categoria, marca, fornecedor, cliente,
  vendedor, loja e empresa; devoluções no item original; índices recalculados
  depois de somar.
- **Custo histórico x reposição** (DC-41049): ao lado do custo congelado, a
  referência de reposição com origem e data. A fonte provisória é a última
  compra do produto (custo de entrada), marcada como tal (§9). Nunca soma as
  duas visões nem mexe no estoque.
- **Equilíbrio e lucro desejado** (DC-41050, 055 a 059): despesas fixas
  reconhecidas + complemento manual (opcional, não negativo, separado, não
  mexe na DRE) dividido pela margem de contribuição realizada; vendas
  restantes; objetivo em R$, em % da receita líquida, ou os dois, atendendo o
  mais exigente; necessidade diária pelos dias comerciais restantes do
  calendário (Q406). Sem margem válida, sem dias ou sem tributo definido, a
  tela diz a situação em vez de dividir por zero. Teste E do documento:
  fixas 180.000 + complemento 220.000, contribuição 25%, vendas 1.000.000:
  equilíbrio 1.600.000, restante 600.000, DRE inalterada.
- **Comparações** (DC-41060): mês anterior, mesmo mês do ano anterior, anos,
  safra quando configurada, períodos livres, empresas e lojas; variação em
  R$, % e pontos percentuais; período incompleto e base zero sinalizados.
- **Participação** (DC-41061) por produto e categoria em vendas, lucro bruto
  e contribuição.
- **Curva ABC** (DC-41062): medida nova "contribuição"; limites configuráveis
  com 80/95 de padrão; negativos e nulos separados.
- **Estoque atual** (DC-41064): quantidade x custo, total por loja e empresa,
  CMV/estoque (vezes), lucro bruto e contribuição sobre estoque (%); zero,
  negativo e custo ausente sinalizados; nada de "giro" ou "GMROI" no nome.
- **Cobertura** (DC-41065): quantidade / média diária vendida no período
  escolhido; sem previsão e sem sugestão de compra.
- **Sem vendas** (DC-41066): o "Produtos parados" de hoje passa a exigir
  estoque positivo e ganha última venda, dias sem vender, última compra,
  custo unitário e capital parado.

### 6.9 Configurações novas (Q405, Q406)

Numa seção do Empório (por empresa quando faz sentido): parâmetros de juros e
multa (desligados), calendário comercial (dias da semana, feriados), meses da
safra (sem definir), limites da curva ABC, regime de impostos e deduções
("não informado"). Cada uma com o texto "a definir com a Agromax" enquanto
estiver no valor neutro.

### 6.10 Decisões de construção (do agente, a partir da revisão de 30/11)

Tomadas sem o usuário porque não mudam o que é construído. Ele pode corrigir.

- **C1. Baixa negativa exige auditoria antes.** O schema diz hoje que
  `FinancialPayment.amount` é "sempre > 0". São 20 arquivos em `src/lib` que
  leem baixas (11 do Empório). A entrega 2 começa auditando cada um (soma,
  máximo, filtro por valor positivo, contagem de baixas, listagem). Se algum
  leitor não se adapta barato, o estorno cai no plano B: a baixa original
  marcada "estornada" e os leitores filtram as não estornadas. A escolha final
  fica registrada na auditoria.
- **C2. "Financeiro" é o papel `financeiro` do Empório**, que já existe
  (`EmporioRole`). Fechar e reabrir: `dono` e `financeiro`.
- **C3. Migração para uma empresa só.** Todas as lojas e contas apontam para a
  empresa criada a partir da conta, mesmo que alguma conta bancária tenha
  CNPJ diferente. Outras empresas são cadastradas depois, à mão. Com uma
  empresa, a regra "mesma empresa" nunca recusa nada, então o uso de hoje não
  muda.
- **C4. As entregas podem ser fatiadas** (2a, 2b...). Cada fatia vai à
  produção sozinha, com o mesmo rito.
- **C5. O estorno vale para toda baixa existente não estornada**, inclusive as
  anteriores ao deploy. As que foram apagadas no passado não existem mais e
  não têm o que estornar.
- **C6. Mês financeiro fechado recusa toda escrita com data efetiva nele**,
  inclusive compensação de cheque e antecipação de cartão, que são ações de
  alguém. O crédito do cartão pela agenda não é escrita (já é calculado na
  leitura) e não muda. Cheque não compensado e cartão a creditar aparecem
  como pendência no fechamento.
- **C7. A geração automática de despesa fixa e recorrente** só cria
  ocorrências em meses sem fechamento econômico. Nunca cria título com
  competência num mês fechado.

## 7. Abordagens consideradas

- **Empresa:** criar agora (escolhida, Q398) x adiar e refazer depois x
  agrupar pelo CNPJ solto da loja (frágil: opcional, não único, conta
  bancária fora).
- **Centros de custo:** árvore nova só do Empório (escolhida, Q399) x
  transformar as categorias de hoje em árvore para fazenda e Empório (mexe na
  fazenda e no agente em produção sem pedido).
- **Onde moram os títulos:** mesma tabela, regra separada (escolhida, Q400) x
  tabelas próprias do Empório (migrar tudo e reescrever resultado, projeção,
  relatórios, fiado, acordos e cheques em uso).
- **Estorno:** lançamento novo (escolhida, Q401) x marcar baixa e movimento
  como cancelados (muda saldo de dia passado e briga com fechamento e
  conciliação).
- **Saldo negativo:** conta sim, gaveta não (escolhida, Q402) x as duas.
- **Tela da árvore:** intenção no kit (escolhida, Q403) x as 60 regras à letra.

## 8. Ordem de entrega

Cada entrega vai à produção sozinha, com suíte escrita da spec, roteiro de
navegador provado nos dois sentidos, juiz e Histórico. Tela sem rota atrás
não conta.

1. **Empresa e centros de custo** (§6.1, §6.2, classificação incluída). Base
   de tudo.
2. **Títulos** (§6.3): liquidação, baixa parcial, vários meios e contas, lote,
   desconto e encargos manuais, estorno, saldo negativo, conta a receber
   manual, lançamento direto, previsão.
3. **Cheques** (§6.4).
4. **Tesouraria** (§6.5) e juros automáticos desligados (§6.3).
5. **Conciliação** (§6.6).
6. **Fechamentos** (§6.7), com a guarda em toda escrita e a trava nova.
7. **Central de Resultados** (§6.8) e configurações (§6.9).

A ordem segue o documento (centros de custo, financeiro, resultados) e a
regra dele de priorizar a integridade dos títulos antes da consolidação. O
fechamento vem depois das escritas novas para a guarda cobrir todas de uma
vez.

## 9. Perguntas da Agromax (dívida, Q410)

Entram no `docs/agents/dividas.md`. Cada uma diz o que fica no lugar até a
resposta.

1. Quantos CNPJs, quais lojas e contas em cada (fica: uma empresa).
2. Custo médio por loja ou por CNPJ (fica: por loja, Q407).
3. Transferência e compensação entre empresas com obrigação de restituir,
   validade jurídica, posição por par de CNPJs (RF-FIN-017 a 020) (fica:
   recusa entre empresas).
4. Contas no recebimento do fiado: todas as ativas da empresa ou a Q311 (fica:
   Q311).
5. Juros e multa: taxas, carência, pró-rata, precedência (fica: desligado).
6. Quem fecha e reabre cada fechamento (fica: Dono e Financeiro).
7. Regime de impostos de cada CNPJ e deduções sobre a venda (fica: "não
   informado").
8. Calendário comercial e feriados por loja; meses da safra (fica: segunda a
   sábado; safra sem definir).
9. Limites da curva ABC (fica: 80/95).
10. Fonte do custo de reposição (fica: última compra).
11. Custo de entrada com desconto, bonificação e impostos da nota (depende do
    XML, frente G2) (fica: item + frete rateado, como hoje).
12. Classificação econômica inicial de cada subcentro e se há depreciação
    (fica: o usuário classifica; sem depreciação).
13. Árvore inicial de centros de custo (fica: só os nós de sistema e "A
    classificar").
14. Dados obrigatórios do cheque: agência, conta, CPF/CNPJ (fica: opcionais).
15. Repasse e reapresentação de cheque: confirmar o uso real.
16. Recorrente a receber: caso real.
17. OFX: bancos e arquivo de exemplo de cada (fica: leitor genérico, provado
    com arquivo montado).
18. Requisitos de centros de custo anteriores ao nº 100 e os intervalos
    agrupados ("RF-CC-106-111", "RN-CC-114-120"); inventário mestre v1.0 e
    caderno v0.1.
19. Itens de tela que a Agromax cobrar à letra na homologação (Q403).
20. Formato da homologação por requisito (quem preenche o registro).

## 10. O que fica com o construtor

- Nomes exatos de campos, enums e rotas, seguindo o padrão do schema.
- Onde guardar a empresa por desempenho (§6.1), se precisar.
- A divisão de cada entrega em tarefas e a ordem das ondas.
- Quais telas existentes recebem o filtro de empresa primeiro.
- Os textos de tela, dentro do vocabulário do Empório e do manual.
- Atualizar o manual (`/manual`) e as figuras a cada entrega que mudar tela.

## 11. Respostas da Agromax (01/12/2026)

Fonte: caderno de respostas (26 decisões, referências 41070 a 41095), a
versão 2.0 do Documento Mestre (o texto da v1 mais as 26 decisões, critérios
de homologação e pendências) e a planilha do cadastro mestre de centros, em
`docs/ajustes-financeiro-emporio/_respostas/` (fora do git, Q411). O caderno
diz que prevalece sobre a redação anterior. Abaixo, A01 a A26 seguem a
numeração dele.

**Contas oficiais no Tibé (usuário, 01/12):** "Da Mata Sementes LTDA" (Grupo
Agromax) e "Central do Milho". As demais contas da Plataforma são internas;
"Max Dias Agromax" (3 lojas) está em verificação pelo usuário.

### 11.1 Estrutura e consolidação (A01 a A08)

- **A01:** Grupo Agromax com DA MATTA (14.847.482/0001-24), VAI ADMIN
  (13.396.318/0001-85), AGROMAX MOC (05.671.783/0001-59) e AGROMAX BLOCO B
  (05.671.783/0008-25). Central do Milho com BM (69.544.845/0001-44), CD
  (69.522.026/0001-49) e MOC (CNPJ em desenvolvimento). Sem validação
  externa do CNPJ. Hoje a conta Da Mata tem uma empresa só, com CNPJ de
  exemplo: cadastrar as empresas e mover lojas e contas é tarefa do usuário,
  pelas telas da Entrega 1, quando a Agromax mandar a relação de lojas e
  contas por CNPJ.
- **Leitura de construção:** a Empresa (`EmporioCompany`) é a **pessoa
  jurídica, pela raiz do CNPJ**; a filial (CNPJ completo) fica na loja. Assim
  AGROMAX MOC e BLOCO B são uma empresa com duas lojas, e a regra
  `EMPRESAS_DIFERENTES` da Entrega 1 já é a de "outra pessoa jurídica" (A07).
- **A02:** quatro níveis de consolidação: estabelecimento, pessoa jurídica,
  grupo e geral gerencial, em despesas, financeiro, tesouraria,
  disponibilidades, fluxo, estoque e resultados, sem duplicar o interno.
- **A04 a A06:** transferência (com obrigação de devolver, RF-FIN-017) e
  encontro de contas entre empresas só dentro do mesmo grupo; entre Agromax e
  Central do Milho, bloqueado nos dois sentidos (operação comercial legítima
  não é bloqueada). Encontro de contas com cliente ou fornecedor só na mesma
  contraparte (CPF/CNPJ) e na mesma pessoa jurídica. Fecha a Q410 nesses
  pontos; entram na Entrega 4.
- **A07:** conta bancária com cadastro único por titularidade, compartilhada
  entre as lojas da mesma raiz (inclusive no fiado, a pagar, a receber e
  tesouraria), saldo e extrato únicos; conta de outra pessoa jurídica,
  bloqueada. Substitui a Q311 dentro da raiz.
- **A08:** uma árvore de centros única para os dois grupos, mesmos códigos.

**Bloqueio em aberto (pergunta à Agromax, dívida 2.98):** a Central do Milho
é outra conta no Tibé. Entre contas, o invariante 1 impede árvore
compartilhada e consolidação "geral gerencial". Com as duas contas, cada
conta é um grupo: o bloqueio entre grupos (A04) vale sozinho, a árvore é
importada com os mesmos códigos nas duas, e o nível geral gerencial fica de
fora. Juntar os grupos numa conta pede migrar a Central do Milho.
**Decidido pelo usuário em 02/12/2026: ficam as duas contas.** A 4c
(transferência e encontro de contas entre empresas) vale dentro de cada
conta; o nível geral gerencial fica de fora.

**Respostas de 02/12/2026 (Agromax):** cada grupo tem acessos separados, com
uma árvore em cada conta (confirma a decisão acima e revê a A08 na parte da
árvore "única"). Cada nome é uma loja: no Grupo Agromax, AGROMAX MOC, DA
MATTA, VAI ADMIN e BLOCO B; na Central do Milho, CM BM, CM MOC e CM CD. Pela
leitura da A01, são três empresas em cada conta (na Central do Milho, BM e
CD têm raízes diferentes, e MOC ainda não tem CNPJ). Faltam a loja "AGROMAX"
de hoje e as contas bancárias por CNPJ (dívida 2.99). Conciliação: só
Bradesco por ora; o OFX real foi lido (dívida 5.40).

### 11.2 Centros de custo (A09, A10, A25)

- **A09:** 12 centros principais aprovados: Pessoal e encargos;
  Administrativo; Comercial e marketing; Logística e transporte;
  Infraestrutura e instalações; Máquinas, equipamentos e veículos; Tecnologia
  e comunicação; Armazenagem e operações; Despesas financeiras; Tributos e
  obrigações; Depreciação e amortização; Perdas e outras despesas.
- **A10:** as folhas (145 na planilha, códigos `01.01.01`) e seus atributos
  são **proposta**, não cadastro autorizado: a Agromax aprova a árvore final.
  A planilha traz o mapeamento legado (frete de venda para `04.01.01`, taxa
  de cartão para `09.01.04`, juros bancários para `09.02`, mercadorias para
  estoque e CMV, imobilizado fora da despesa, "A classificar" como
  pendência). EBITDA é derivado das regras. Depreciação existe (centro 11).
- **A25:** são obrigatórios negócio, fórmulas, comportamentos, permissões,
  integridade, **tempos de espera, salvamento e verificação**, falhas,
  auditoria, integração e aceitação; aparência é livre. Revê a Q403: as
  regras RN-CC-100 a 126 voltam ao escopo, mas os requisitos anteriores ao
  nº 100 ainda faltam (pendência da Agromax). Decisão do usuário pendente
  sobre quando entram.

### 11.3 Títulos, cheques e tesouraria (A11 a A14, A24)

- **A11:** juros, multa e carência por pessoa jurídica, cliente, fornecedor
  ou título, sobre saldo e parciais, com dispensa autorizada e histórico;
  taxas, precedência e incidência após a carência dependem de validação
  legal. O mecanismo segue desligado (Q405).
- **A12:** no cheque, **obrigatórios**: banco, agência, conta do emitente,
  número, nome e CPF/CNPJ do emitente, valor, previsão de depósito e o
  cliente que entregou; data de recebimento automática; observações e imagem
  opcionais; emitente distinto do cliente. Mantidas carteira, repasse a
  fornecedor, devolução temporária e definitiva, reapresentação, estorno e
  restabelecimento das obrigações. Entra na Entrega 3.
- **A13:** não há receita recorrente hoje; a funcionalidade fica, sem
  cadastro obrigatório.
- **A14:** conciliação com Bradesco e Banco do Brasil por OFX, sem lançamento
  automático; os OFX de exemplo ainda faltam.
- **A24:** "Recebido" na ficha = recebimentos menos estornos parciais e
  integrais. Confirma o que a 2a faz (dívida 5.34).

### 11.4 Fechamentos e resultados (A03, A15 a A23)

- **A03:** custo médio ponderado móvel **por pessoa jurídica** (MOC e BLOCO B
  compartilham); estoque físico por loja; transferência interna não cria
  custo; custo histórico por item vendido preservado; migrar do modelo por
  loja com validação. Entra na Entrega 7, com plano de migração próprio.
- **A15:** Dono e Financeiro, com quatro permissões independentes: fechar e
  reabrir o financeiro, fechar e reabrir o econômico, configuráveis por
  usuário; reabertura com justificativa e histórico; sem dupla aprovação.
  Entra na Entrega 6.
- **A16, A17:** regimes: DA MATTA, AGROMAX MOC e BLOCO B Lucro Presumido; VAI
  ADMIN Simples Nacional; Central do Milho BM e CD Lucro Real, MOC Lucro Real
  previsto; por pessoa jurídica, com vigência. Tributos sobre venda pelos
  parâmetros do contador; deduções separadas dos tributos sobre o resultado;
  **informação ausente não é zero**.
- **A18, A19:** calendário comercial **segunda a sexta**, sem sábado; venda em
  dia não comercial continua reconhecida. Excluir feriados nacionais,
  estaduais e municipais; exceção por loja, por autorizado.
- **A20:** safras com descrição, início e término livres, inclusive entre
  anos, como filtro e comparação; não alteram o fechamento mensal. Datas
  pendentes.
- **A21:** curva ABC padrão **80/15/5** (acumulados 80, 95, 100),
  configurável (soma 100); critérios valor vendido, lucro bruto e
  contribuição em reais; nulos e negativos separados; quatro níveis; PDF e
  Excel.
- **A22, A23:** referência de custo gerencial escolhida entre a última compra
  válida e o custo médio, por raiz, sem alterar estoque oficial nem DRE
  histórica; custo efetivo = aquisição menos descontos mais frete, seguro,
  despesas atribuíveis e tributos não recuperáveis (XML e contador
  pendentes).

### 11.5 Homologação (A26 e seção 8 da v2)

A desenvolvedora testa e registra, por requisito, esperado, obtido,
evidência, responsável, data, situação e reteste; a Agromax aprova; o
contador valida fiscal, custo e interempresas. Casos pedidos: bloqueio entre
grupos também pela API; MOC e BLOCO B com custo compartilhado e CMV histórico
preservado; conta compartilhada sem duplicar saldo; cheque com campos
obrigatórios, repasse, devolução e reapresentação; calendário com feriado
local e venda no sábado; safra entre anos; referência de custo sem mudar a
DRE histórica; tributo ausente; ABC com valores negativos; as quatro
permissões de fechamento; estorno de R$ 40 sobre recebimento de R$ 100.

### 11.6 Ainda pendente da Agromax

Requisitos de centros de custo anteriores ao nº 100 e os intervalos
agrupados; aprovação da planilha de subcentros; relação de lojas e contas por
CNPJ; OFX dos dois bancos; XML de fornecedores; validação fiscal, contábil,
de encargos e da migração de custo; datas de safra; CNPJ da Central do Milho
MOC; e a pergunta das duas contas (§11.1).
