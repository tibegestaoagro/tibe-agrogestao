# Empório: Documento Mestre, roteiro das sete entregas

> **Para quem executa:** este arquivo é o ROTEIRO. Cada entrega ganha um plano
> detalhado próprio (`2026-MM-DD-emporio-mestre-entrega-N-*.md`), escrito
> quando a anterior estiver em produção, porque a auditoria das baixas (C1) e
> o que cada entrega ensina mudam as seguintes. O plano detalhado da Entrega 1
> já existe: `2026-11-30-emporio-mestre-entrega-1-empresa-e-centros.md`.

**Objetivo:** construir o que o Documento Mestre da Agromax pede e que não
depende de resposta dela: empresa, centros de custo, tesouraria completa,
conciliação, fechamentos e Central de Resultados.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md)
(Q398 a Q411, decisões de construção C1 a C7). As perguntas da Agromax estão
no `docs/agents/dividas.md`, de 2.78 a 2.103; as respostas de 01/12 estão na
spec §11 e mudam as entregas 3 (cheque com campos obrigatórios), 4
(transferência e encontro de contas dentro do grupo, conta por raiz), 6
(quatro permissões de fechamento) e 7 (custo médio por raiz, calendário
segunda a sexta com feriados, ABC 80/15/5).

## Regras que valem para toda entrega

- Ordem: schema e migração, action, rota, tela. Tela sem rota atrás não conta.
- Migração aplicada no Docker local, suítes verdes, e no Neon **antes** do push
  que leva o código (invariante 3). Campo novo obrigatório entra em duas
  entregas: anulável e preenchido, depois obrigatório.
- Todo model novo com `tenant_id` em `TENANT_SCOPED_MODELS`;
  `npm run test:isolation` verde.
- Toda escrita do Empório registra no Histórico (`registrarNoHistorico`) e é
  idempotente por chave de operação quando pode ser repetida por clique
  duplo.
- Suíte escrita **da spec** (agente `prova-suite`), em paralelo à
  implementação, com número livre a partir de `m137`. Roteiro de navegador em
  `scripts/navegador/`, provado nos dois sentidos. Juiz (`prova-juiz`, em
  Sonnet) sobre o range de commits da entrega. Manual (`/manual`) e figuras atualizados quando a tela
  muda.
- `tsc`, `lint`, `npm run check`, `npm run test:docs-api` e `npm run test:all`
  limpos antes de pedir merge. Merge e push na `main` só com autorização na
  conversa.
- A conta Da Mata é dado real da Agromax: nada de escrever nela pelo agente.

## Entrega 1: Empresa e centros de custo (§6.1, §6.2)

Plano detalhado pronto. Resumo: `EmporioCompany`, `company_id` em loja e conta
bancária, árvore `EmporioCostCenter` com classificação por vigência, nós de
sistema, "A classificar", todo lançamento novo do Empório com subcentro,
reclassificação e exceção individual, tela da árvore, filtro de empresa, trava
nova no `check`. Suítes `m137` a `m139`.

**Pronto quando:** toda despesa nova do Empório nasce com subcentro; as
antigas estão em "A classificar" ou num nó de sistema; a árvore ordena, move
e inativa sem perder nada; uma conta com uma empresa não percebe diferença no
uso de hoje.

**1b (deploy separado, depois da 1 em produção):** `company_id` obrigatório em
loja e conta bancária.

## Entrega 2: Títulos (§6.3, C1, C5)

Depende da 1 (subcentro na conta a receber manual e no lançamento direto).
Pode ser fatiada em 2a (baixa e estorno) e 2b (o resto) (C4).

1. **Auditoria dos leitores de `FinancialPayment`** (C1): os 20 arquivos de
   `src/lib` que leem baixas. Para cada um: soma, máximo, filtro por valor
   positivo, contagem, listagem. Saída: tabela no plano detalhado e a escolha
   entre baixa negativa e plano B. Nada de código antes disso.
2. `EmporioSettlement` (liquidação) e os campos novos de `FinancialPayment`
   (juros, multa, acréscimos, desconto, `settlement_id`, estorno).
3. Liquidação a pagar com baixa parcial, vários meios e contas, lote,
   desconto e encargos manuais; estado derivado aberto, parcial, liquidado;
   pedido de pagamento com valor parcial.
4. Liquidação a receber (fiado) com os mesmos recursos e cheque como meio
   (o cheque completo é a entrega 3; aqui só o encaixe).
5. Estorno (parcial, individual, da liquidação inteira) com motivo;
   `chequeVoltouAction` e `boletoParaFiadoAction` passam a estornar.
6. Saldo negativo na conta bancária com confirmação
   (`SALDO_NEGATIVO_CONFIRMAR`); gaveta segue recusando.
7. Conta a receber manual com parcelas; entrada e saída direta.
8. Previsão de liquidação com motivo.

**Pronto quando:** os testes B do documento passam (título 10.000, recebe
4.000 com desconto 500: saldo 5.500, dinheiro 4.000; estorno restaura saldo e
inverte o dinheiro, com histórico); nenhum relatório existente muda de número
para lançamentos antigos.

**Fatiada em 2a e 2b (C4).** A 2a (baixa parcial, liquidação, estorno, saldo
negativo) tem plano próprio: `2026-12-01-emporio-mestre-entrega-2a-baixa-e-estorno.md`.
A 2b leva o resto da Entrega 2 e herda da 2a (dívida 5.34): o pedido de
pagamento com valor por conta (schema), a Q402 em compras e repasse a
franqueado, e o prefixo nas chaves de pagar e receber.

## Entrega 3: Cheques (§6.4)

Depende da 2 (liquidação e estorno). Campos novos do cheque, cheque no fiado,
devolução temporária (`reapresentado`) e definitiva, repasse a fornecedor
(`repassado`) e devolução do repassado.

**Pronto quando:** o teste D do documento passa (cheque recebido e entregue
ao fornecedor sem crédito bancário inventado; devolução definitiva restaura
as obrigações sem duplicar movimento).

## Entrega 4: Tesouraria (§6.5) e juros automáticos (§6.3)

Depende da 2. **Herda da Entrega 1 o filtro "Empresa" nas telas de dinheiro**
(Hoje, Caixa, extrato, disponibilidades), calculado no servidor: na 1 ele
saiu porque somar leituras por loja no navegador dava número errado (dívida
5.33). Herda também a checagem de empresa da despesa sem loja. Extrato de várias contas com saldo acumulado, cliente e
fornecedor, CSV e PDF; transferência com tarifa e estorno; limite bancário
informativo; central de disponibilidades com empresa e limite; fluxo de
caixa diário e agrupamentos, previsão e faixa de vencidos sem previsão;
recorrentes com antecedência e vigência de valor, e recorrente a receber;
parâmetros de juros e multa por empresa, cliente, fornecedor e título,
desligados.

**Pronto quando:** uma transferência interna não infla os totais do extrato;
o fluxo usa a previsão quando existe; juros desligados não mudam nenhuma
baixa.

**Fatiada em 4a, 4b e 4c (C28).** A 4a (filtro de empresa no servidor,
extrato de vários lugares, tarifa e estorno da transferência, limite e
disponibilidades) tem plano próprio:
`2026-12-01-emporio-mestre-entrega-4a-tesouraria.md`. A 4b leva o fluxo por
dia e os recorrentes; a 4c, o que é entre empresas (A04 a A06) e os
parâmetros de juros, e depende da resposta 2.98.

## Entrega 5: Conciliação (§6.6)

Depende da 4 (extrato). Leitor OFX 1.x e 2.x, sugestão de pares, confirmação
um a um e em lote, desfazer, importação repetida recusada; carimbo manual em
lote com origem; saldo bancário informado.

**Pronto quando:** o teste G do documento passa (importar o mesmo OFX duas
vezes não duplica; divergência gera aviso).

## Entrega 6: Fechamentos (§6.7, C6, C7)

Depende de 2 a 5 (a guarda cobre todas as escritas). `EmporioPeriodClose`,
fechamento financeiro e econômico por empresa, reabertura com motivo, retrato
do mês, guarda única chamada por toda escrita de dinheiro e de resultado,
trava nova no `npm run check`, geração recorrente respeitando mês fechado.

**Pronto quando:** o teste F do documento passa (financeiro fechado e
econômico aberto, e o inverso: só os efeitos do período protegido são
recusados; reabrir com motivo e histórico).

## Entrega 7: Central de Resultados (§6.8, §6.9)

Depende da 1 (classificação) e da 6 (retrato do econômico). Herda da Entrega 1
o filtro "Empresa" na aba Resultado, no servidor (dívida 5.33). DRE por empresa,
loja e consolidada, competência e caixa; resultado por item com filtros;
custo histórico e reposição; equilíbrio e lucro desejado com complemento e
necessidade diária; comparações; participação; ABC por contribuição com
limites configuráveis; estoque a custo, cobertura e sem vendas;
configurações neutras (calendário, safra, ABC, impostos).

**Pronto quando:** os testes A e E do documento passam (A: venda 10.000,
deduções 500, CMV 6.000, variáveis 500: receita líquida 9.500, lucro bruto
3.500, contribuição 3.000, markup 66,67%, margem de contribuição 30%. E: fixas
180.000 + complemento 220.000, contribuição 25%, vendas 1.000.000: equilíbrio
1.600.000, restante 600.000, DRE inalterada); o que falta de regra aparece como
"não informado", nunca como zero.

## Juiz final, em Opus 5.5

Decisão do usuário em 02/12/2026: cada entrega tem o seu juiz em Sonnet, e
depois da última onda planejada (Entrega 7, com 4c-2, 4c-3 e 6 já em
produção) roda um juiz em Opus 5.5 (`claude-opus-5-5`) sobre o range
inteiro do Documento Mestre, do primeiro commit da Entrega 1 ao último da 7,
contra a spec inteira. Os achados dele entram numa onda única de correção,
como nas entregas.

## O teste H do documento

O teste H (timeout de ordenação, verificações automáticas e manuais) não se
aplica: a máquina de verificações saiu por decisão do usuário (Q403). A
Entrega 1 cobre a intenção dele: salvar a ordem é idempotente e a falha
recarrega o estado oficial.
