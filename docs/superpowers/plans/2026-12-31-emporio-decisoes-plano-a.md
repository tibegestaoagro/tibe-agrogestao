# Empório, decisões de 31/12, plano A: quem vê o quê, e os textos. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** comissão, taxa e líquido do cartão passam a aparecer só para a gerência (na tela e na API), os contatos da fazenda fecham para quem é só do Empório, o Gerente geral vê a prévia do custo médio, e cinco textos e comportamentos de tela são acertados, tudo antes de 04/01/2027.

**Architecture:** nenhuma rota nova, nenhum schema, nenhuma regra de dinheiro. Duas ações novas de papel (`ve_valores_da_venda`, `ve_comissao`) decidem um recorte aplicado na saída das actions: o campo que a pessoa não pode ver volta `null`. As telas só deixam de mostrar o que já não chega. Os consertos de tela (busca, cheque, frases) não tocam o servidor, menos dois campos aditivos na leitura dos recebimentos do cliente.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind, Prisma 7. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-31-emporio-decisoes-31-12-design.md` (Q669 a Q692; itens A1 a A9, seção 5.1). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write).
- **Merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` fresco.
- **Sem migração, sem rota nova, sem primitivo de `src/components/ui/`.** Quem se pegar editando `prisma/` ou criando pasta em `src/app/api/` saiu do plano: pare e relate.
- **O recorte vale no servidor (Q671).** Campo que a pessoa não pode ver volta `null` (lista, vazia). Nunca `0`. O que está gravado no banco não muda: a comissão continua nascendo na venda de quem não a vê.
- **Contrato:** campo só entra ou passa a aceitar `null`. Nenhum campo sai nem troca de nome. `code`, `status` e `field` das recusas que já existem ficam como estão.
- **A gerência (Q670):** Dono, Gerente geral, Gestor da loja e Financeiro. Fiscal e Administrativo têm lista fechada em `pode()`: ação nova fora das listas já é negada a eles, e as listas não mudam.
- **Textos entre aspas neste plano e na spec são para usar como estão.** As suítes procuram por eles.
- `EMP` é `src/app/(dashboard)/emporio`; `ACT` é `src/lib/actions`; `MAN` é `src/app/(dashboard)/manual/_conteudo`.
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. Fixture nova usa nomes inventados.
- Branch de trabalho: `emporio-decisoes-31-12` (já existe, com a spec e este plano).
- Comentário de código: até três linhas, só o que o código não mostra, com o código da decisão (Q670 a Q677).
- Modelos: implementação, suíte, roteiro, revisão e juiz em Sonnet; exploração em Haiku.
- **Em cada onda, só a tarefa marcada "usa o banco" roda suíte com banco.** As outras rodam `npx tsc --noEmit` e a suíte sem banco indicada. Cada agente toca só os arquivos da sua tarefa.
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar a tarefa, encerrar o Chrome de testes e o `next dev`. Nunca usar o Chrome do usuário.
- **Dias 01 a 03 do mês:** suíte ou roteiro que reprove por data tem a causa medida antes de qualquer conserto (Q692). O roteiro `emporio-informacao-amarrada` reprova no dia 01 sem defeito.
- As fichas de pesquisa ficam só no desktop, em `.superpowers/triagem-2026-12-31/` (fora do git). São apoio; o que decide é a spec e este plano.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano.

- **D1, as duas ações.** Em `pode()`, antes da linha que nega tudo ao Financeiro: `ve_valores_da_venda` = Dono, Gerente geral, Financeiro, ou Gestor com a loja no alcance (sem loja, Gestor de qualquer loja); `ve_comissao` = Dono, Gerente geral, Financeiro ou Gestor. Frase das duas em `FRASES`: "Só o gestor da loja, o financeiro, o gerente geral e o dono podem ver isso."
- **D2, um campo que diz "escondido".** `null` já significa "vendedor sem comissão" e "forma sem taxa". Para a tela não confundir, entram dois campos aditivos: `commission_visible: boolean` no vendedor e `fees_visible: boolean` na forma do balcão. A venda não ganha campo: nela, `null` só esconde.
- **D3, o que a forma do balcão esconde.** Para quem não passa em `ve_valores_da_venda` na loja: `fees` vem com uma linha por parcela existente, com `fee_pct` e `fee_fixed` nulos; `days`, `business_day_rule` e os quatro campos `auto_anticipation_*` vêm nulos. `id`, `name`, `kind` e `installments_enabled` continuam.
- **D4, as leituras de configuração de taxa.** `GET card-fee-rates` e `GET card-acquirers` passam a exigir `ve_valores_da_venda` (sem loja), com 403. Conferido em 31/12: só a tela Configurações as usa, e ela abre para `gestor_da_loja` ou `dinheiro`, que é a própria gerência. A recusa do Fiscal, que já existe, fica na frente, com a frase dela. Em `scripts/_administrativo-matriz.ts`, as duas rotas passam de "libera" a "recusa".
- **D5, a frase dos contatos.** Fiscal e Administrativo continuam com a frase de hoje ("O acesso fiscal não inclui os contatos."). Os outros papéis só do Empório recebem a frase que o `guard` já usa: "Seu acesso é só ao Empório.", com 403 `FORBIDDEN`.
- **D6, as suítes.** Duas novas: `m291` (com banco, matriz papel por rota, itens A1, A2, A3 e A7) e `m292` (sem banco, textos e fonte, itens A4, A5, A6, A8 e A9). A `m290:78`, que exige o `key={q}`, muda junto.
- **D7, testes que mudam de sentido e não foram achados na leitura.** Depois da onda 3 roda a suíte inteira. Cada vermelho é classificado: muda de sentido pela spec (o teste é corrigido pela `prova-suite`, citando a decisão) ou é regressão (volta a quem implementou). Nenhum teste é afrouxado sem decisão que o explique.
- **D8, o Manual.** Além das frases de A4, A5 e A6, a seção do vendedor em `MAN/partes-tarefa-3.tsx` (linhas 725 a 780) ganha uma frase: "O percentual, o saldo e o extrato de comissão aparecem só para o Dono, o Gerente geral, o Gestor da loja e o Financeiro."
- **D9, a prova nos dois sentidos dos roteiros.** Por roteiro: desfazer à mão o conserto que ele confere, ver as conferências novas reprovarem, refazer, ver passar.
- **D10, o que fica para o plano C.** A frase do A6 termina em "por Importar XML."; o "ou Bipar nota" entra com o C4.

## Review Focus

1. **Quem não vê a comissão não a apaga.** Editar um vendedor sem enviar `commission_pct` mantém o percentual gravado; o formulário de quem não é da gerência não envia o campo; enviar o campo é 403, e nada é gravado (T1 na `m291`; T8 na tela).
2. **A venda de quem não vê continua gravando tudo.** Vendedor e Caixa fecham venda no cartão com vendedor comissionado: a resposta vem com os campos nulos, e no banco a comissão, a taxa e as parcelas do cartão existem com os valores certos. Vale também para a resposta repetida pela mesma chave (T1 na `m291`).
3. **O balcão de quem não vê a taxa ainda vende no cartão e ainda avisa.** Com `fees_visible` falso, a venda parcelada fecha, a linha de taxa e líquido não aparece, e a forma sem taxa para as parcelas escolhidas mostra "A forma X não tem taxa para Nx: cadastre em Configurações." antes do envio (T9; T10 no roteiro).
4. **O Gestor vê na loja dele, e o Financeiro em todas.** Gestor da loja 1 abre a venda da loja 1 com os valores; o Financeiro abre a venda de qualquer loja com os valores; o Gestor continua sem abrir a venda de loja que não alcança (T1 na `m291`).
5. **Contatos: a página e o agente não mudam.** `listContacts` e `getContactDetail` sem ator continuam respondendo; o Dono com Empório continua com 200 na API; usuário desativado é recusado (T1 na `m291`; `m55` e `m90` seguem verdes sem alteração).
6. **Recebimento sem desconto nem encargo não muda de frase.** A linha continua "Recebimento de R$ X em dd/mm/aaaa", e os dois campos novos vêm `0` (T1 na `m291`; T10 no roteiro).

## Ondas

| onda | tarefa | agente | banco | depende de |
|---|---|---|---|---|
| 1 | T1, suítes escritas da spec | `prova-suite` | sim | nenhuma |
| 2 | T2, papéis, vendas e vendedores (servidor) | `servidor-acao` | sim | T1 |
| 2 | T4, prévia do custo médio para o Gerente geral | `tela-pagina` | não | T1 |
| 2 | T5, Manual e a frase da compra sem nota | `tela-pagina` | não | T1 |
| 2 | T6, cursor da busca de Orçamentos | `tela-pagina` | não | T1 |
| 2 | T7, CPF do cheque só no campo | `tela-pagina` | não | T1 |
| 3 | T3, formas do balcão, taxas, contatos, estorno e documentação (servidor) | `servidor-acao` | sim | T2 |
| 3 | T8, telas de Vendedores e ficha da venda | `tela-pagina` | não | T2 |
| 4 | T9, Vender sem a taxa, e a linha do estorno | `tela-pagina` | não | T3, T7 |
| 5 | T10, roteiros de quem vê o quê | `prova-viva` | sim | T8, T9 |
| 6 | T11, roteiros dos textos e das telas | `prova-viva` | sim | T10 |
| 7 | T12, figura `compra-nova` do Manual | `prova-viva` | sim | T11 |
| 8 | T13, juiz | `prova-juiz` | não | T12 |
| 9 | T14, fecho | sessão principal | sim | T13 |

As tarefas de uma mesma onda têm arquivos totalmente disjuntos. As ondas 5 a 7 são em série porque dividem o navegador e o banco.

**Depois de cada onda de produto (2, 3 e 4), a sessão principal roda:** `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run test:m292`, e as suítes com banco tocadas pela onda, uma por vez. Depois da onda 3, a suíte inteira (D7). Commit por tarefa, na ordem da onda, com o `HEAD` fresco antes de cada um.

---

### Task 1: suítes escritas da spec

**Agente:** `prova-suite` (sonnet). **Depende-de:** nenhuma. **Usa o banco.**

**Arquivos:**
- Criar: `scripts/m291-emporio-quem-ve-valores.test.ts`, `scripts/m292-emporio-decisoes-textos.test.ts`
- Alterar: `package.json` (entradas `test:m291` e `test:m292`)
- Alterar: `scripts/m290-emporio-dividas-onda-1.test.ts` (só a linha 78), `scripts/m289-emporio-compra-sem-nota.test.ts` (linhas 105 e 106)
- Alterar: `scripts/m87-emporio-f6b.test.ts`, `scripts/m279-emporio-fiscal.test.ts`, `scripts/m284-emporio-administrativo.test.ts`, `scripts/_administrativo-matriz.ts`

Escreva da spec e das decisões D1 a D6, sem ler a implementação além do preciso para montar a fixture. Tudo pela ROTA (Request construído, como a `m229`), salvo onde está dito "pelo banco". As conferências novas nascem vermelhas.

- [ ] **Passo 1: fixture da `m291`.** Um tenant, duas lojas (L1 e L2) da mesma empresa, uma forma de cartão com taxa para 1x e 3x ligada a L1 e L2, um vendedor cadastrado com 2,5% de comissão, e um usuário por papel: dono, gerente geral, gestor de L1, financeiro, vendedor de L1 (com a chave `lancar_compra`), caixa de L1, fiscal, administrativo (com a chave `lancar_compra`). Reaproveite os auxiliares de usuário e token da `m284` e da `m229`.

- [ ] **Passo 2: `m291`, seção 1, a venda (A1, A2, Review Focus 2 e 4).** O vendedor fecha em L1 uma venda de R$ 200,00 no cartão em 3x, com o vendedor comissionado.

| quem lê | rota | exige |
|---|---|---|
| vendedor | resposta do `POST sales` | `seller_commission === null`, `seller_commission_pct === null`; no pagamento, `fee_pct`, `fee_amount`, `fee_fixed_amount`, `fee_rate_id` nulos e `receivables` com tamanho 0; `seller_name` preenchido; `total === 200` |
| vendedor | o mesmo `POST` repetido com a mesma chave | os mesmos nulos, `replayed === true` |
| pelo banco | `EmporioSale` e `CardReceivable` | `seller_commission` igual a 5,00; três parcelas de cartão gravadas com `net_amount` maior que zero |
| vendedor, caixa, administrativo | `GET sales/:id` e a linha dela em `GET sales` | os mesmos nulos |
| dono, gerente geral, gestor de L1, financeiro | `GET sales/:id` e `GET sales` | `seller_commission === 5`, `seller_commission_pct === 2.5`, `fee_pct` numérico, `receivables.length === 3` |
| vendedor | `PATCH sales/:id/delivery` (resposta) | os mesmos nulos |
| vendedor ou quem o sistema deixar | `POST sales/:id/return` de um item | na devolução, `seller_commission === null`; a mesma devolução lida pelo dono vem com número maior que zero |
| dono | `POST sales/:id/cancel`, `replace` e `exchange`, em vendas próprias da seção | valores presentes (o recorte não apaga para a gerência) |

Uma segunda venda, em L2, fechada pelo dono: o financeiro a lê com os valores; o gestor de L1 recebe a mesma recusa que recebia antes desta entrega (a suíte confere o `status` que o sistema já devolve, sem fixar regra nova).

- [ ] **Passo 3: `m291`, seção 2, Vendedores (Q672, Review Focus 1).**

| quem | rota | exige |
|---|---|---|
| dono, gerente geral, gestor de L1, financeiro | `GET sellers` e `GET sellers/:id` | `commission_visible === true`, `commission_pct === 2.5`, `balance` igual ao saldo calculado pelo banco (comissões menos devoluções e pagamentos) e maior que zero, `statement.length > 0` |
| vendedor, fiscal, administrativo | as mesmas | `commission_visible === false`, `commission_pct === null`, `balance === null`, `statement` com tamanho 0; `name` e `phone` preenchidos |
| caixa | as mesmas | o 403 de hoje, sem mudança |
| administrativo | `POST sellers` com `commission_pct: 3` | 403, `code === "FORBIDDEN"`, `field === "commission_pct"`; nenhum vendedor criado (pelo banco) |
| administrativo | `POST sellers` sem `commission_pct` | 201; pelo banco, percentual nulo |
| vendedor (com a chave) | `PATCH sellers/:id` só com `phone` | 200; pelo banco, o percentual continua 2,5 |
| vendedor (com a chave) | `PATCH sellers/:id` com `commission_pct: 9` | 403 em `commission_pct`; pelo banco, continua 2,5 |
| gestor de L1 | `PATCH sellers/:id` com `commission_pct: 3` | 200; pelo banco, 3 |

- [ ] **Passo 4: `m291`, seção 3, taxas (Q673, D3, D4).**

| quem | rota | exige |
|---|---|---|
| dono, gestor de L1, financeiro | `GET establishments/L1/payment-methods` | `fees_visible === true`; a linha de 3x com `fee_pct` numérico; `days` numérico |
| vendedor, caixa, administrativo | a mesma | `fees_visible === false`; `fees` com as parcelas 1 e 3; em toda linha `fee_pct === null` e `fee_fixed === null`; `days`, `business_day_rule` e os quatro `auto_anticipation_*` nulos; `name` e `installments_enabled` preenchidos |
| vendedor, caixa, administrativo | `GET card-fee-rates` e `GET card-acquirers` | 403 `FORBIDDEN` |
| fiscal | as duas | o 403 de hoje, com a frase de hoje |
| dono, gerente geral, gestor de L1, financeiro | as duas | 200 |

Em `scripts/_administrativo-matriz.ts`, `card-acquirers` e `card-fee-rates` passam a `"recusa"`, com o comentário `// Q673: taxa do cartão é da gerência`.

- [ ] **Passo 5: `m291`, seção 4, contatos (A3, D5, Review Focus 5).** Um contato com uma negociação com valor.

| quem | exige |
|---|---|
| gerente geral, gestor, financeiro, vendedor, caixa | `GET contacts`, `POST contacts`, `GET contacts/:id`, `PATCH contacts/:id` e `PATCH contacts/:id/archive`: 403 `FORBIDDEN`, mensagem "Seu acesso é só ao Empório."; pelo banco, nada criado, editado nem arquivado |
| fiscal, administrativo | 403 com a frase de hoje |
| dono | 200 nos cinco |
| sem ator | `listContacts(db)` e `getContactDetail(db, id)` devolvem o contato |
| usuário desativado | 401 ou 403, como o sistema já responde hoje (confira o `status` atual e fixe que não é 200) |

Nas três suítes antigas, troque o sentido e cite a decisão no nome da conferência: `m87` linhas 498 a 512 (Gestor, Vendedor e Gerente geral passam a receber 403) e 609 a 626 (o controle da Q190 passa a chamar `/api/v1/meu-dia`); `m279` linhas 575, 576 e 597 a 600; `m284` linhas 503 e 504.

- [ ] **Passo 6: `m291`, seção 5, o estorno (A7, Review Focus 6).** Três recebimentos de fiado do mesmo cliente: simples de R$ 30,00; com desconto (principal 50, desconto 5, dinheiro 45); com encargos (principal 50, juros 3, multa 2, dinheiro 55). Em `GET customers/:id/receipts`: simples com `discount_amount === 0` e `charges_amount === 0`; a do desconto com `discount_amount === 5`, `charges_amount === 0`, `amount === 45` e `reversible === 50`; a dos encargos com `charges_amount === 5`, `discount_amount === 0`, `amount === 55` e `reversible === 50`.

- [ ] **Passo 7: `m292`, sem banco.** Copie da `m290` os auxiliares `check`, `secao`, `fonte` e `noFonte(caminho, tem, naoTem)`. Não chame `exigirBancoLocal`.

| seção | arquivo | tem | não tem |
|---|---|---|---|
| A4 | `EMP/configuracoes/page.tsx` | `pode(papel, "dinheiro") ? lerEscopoDoCustoAction` | `veResultados ? lerEscopoDoCustoAction` |
| A4 | `MAN/partes-tarefa-3.tsx` | `O Dono, o Gerente geral e o Financeiro veem a prévia` | `O Dono e o Financeiro veem a prévia` |
| A5 | `MAN/partes-tarefa-2.tsx` | `aba Fiado, depois de clicar em` | |
| A5 | `MAN/partes-tarefa-4.tsx` | `O Gestor da loja não abre o A receber: ele prevê pela ficha do cliente ou pelo A pagar.` | |
| A6 | `EMP/_components/compra-form.tsx` | as duas frases da spec (A6), inteiras | `Tem a nota fiscal? Feche este painel` |
| Q672 | `MAN/partes-tarefa-3.tsx` | a frase da D8 | |
| A7 | `EMP/clientes/_components/recebimentos-do-cliente.tsx` | `de desconto`, `de juros e multa`, `discount_amount`, `charges_amount` | |
| A8 | `EMP/orcamentos/page.tsx` | | `key={q}` |
| A8 | `EMP/orcamentos/_components/orcamentos-filtro.tsx` | `setAnterior(q)` e `.focus()` | |
| A9 | `EMP/_components/cheque-campos.tsx` | `forcarAvisoDoDocumento` | |
| A9 | `EMP/_components/receber-fiado-form.tsx`, `EMP/_components/receber-titulos-form.tsx` | `forcarAvisoDoDocumento` | |
| A9 | `EMP/_components/venda-estado.ts` | `chequeComDocumentoInvalido` | |
| Q673 | `EMP/_components/venda-estado.ts` | `fees_visible` | |

Na `m290`, a linha 78 deixa de exigir `<OrcamentosFiltro key={q}` (a `m292` passa a exigir a ausência). Na `m289`, linhas 105 e 106, os literais passam a ser as duas frases novas do A6.

- [ ] **Passo 8: rodar e relatar.** `npm run test:m292`, `npm run test:m290`, `npm run test:m289` e, com as duas URLs inline, `test:m291`, `test:m87`, `test:m279`, `test:m284`, `test:m283`, uma por vez. Esperado: só as conferências novas ou invertidas vermelhas, e todas as outras verdes. Relate, por suíte, quantas reprovaram e a frase de cada uma. Se uma conferência nova passar antes do conserto, ela não discrimina: reescreva.

---

### Task 2: papéis, vendas e vendedores (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Usa o banco.** **Itens:** A1, A2 (parte do servidor), Q672.

**Arquivos:**
- Alterar: `src/lib/emporio/papel.ts`
- Alterar: `ACT/emporio-vendas.ts`
- Alterar: `ACT/emporio-vendedores.ts`
- Ajuste mínimo de tipo, só se o `tsc` pedir e sem mudar o que aparece: `EMP/vendedores/page.tsx`, `EMP/vendedores/[id]/page.tsx`, `EMP/vendas/[id]/page.tsx` (a T8 faz a tela de verdade depois). Nenhum outro arquivo de tela: se o `tsc` acusar outro, pare e relate.

**Interfaces (o que T3, T8 e T9 consomem):**
- `AcaoEmporio` ganha `"ve_valores_da_venda"` e `"ve_comissao"`, com a regra e a frase da D1. Não entram em `ACOES_DO_FISCAL` nem em `ACOES_DO_ADMINISTRATIVO`.
- `VendaView`: `seller_commission_pct` e `seller_commission` já aceitam `null`; `DevolucaoView.seller_commission` passa a `number | null`; nos pagamentos, `fee_pct`, `fee_amount`, `fee_fixed_amount` e `fee_rate_id` aceitam `null`.
- `SellerView`: `commission_visible: boolean` (novo); `balance: number | null`.

- [ ] **Passo 1: `papel.ts`.** As duas ações, antes de `if (c.papel === "financeiro") return false;`, e as duas frases em `FRASES`.
- [ ] **Passo 2: o recorte da venda.** Em `emporio-vendas.ts`, uma função `recortarVenda(c: PapelContexto, v: VendaView): VendaView` que, sem `pode(c, "ve_valores_da_venda", v.establishment_id)`, devolve a venda com os campos da Q671 nulos, `receivables: []` em todo pagamento, e `seller_commission: null` em cada item de `returns`. Aplique em **todo** retorno público que carrega `VendaView` ou `DevolucaoView`: `lerVendaAction`, `listarVendasAction`, `venderAction` e `editarVendaAction` (inclusive os ramos `replayed`), `cancelarVendaAction`, `mudarPedidoParaEntregaAction`, `devolverAction` e `trocarAction` (venda nova e devolução). Leia o papel uma vez por chamada. Funções internas (`vendaPorId`, `montarVendas`) continuam devolvendo tudo: outras actions as usam.
- [ ] **Passo 3: vendedores.** `listarVendedoresAction` e `lerVendedorAction`: sem `ve_comissao`, `commission_pct: null`, `balance: null`, `statement: []`, `commission_visible: false`. `cadastrarVendedorAction` e `editarVendedorAction`: se a entrada traz a chave `commission_pct` (qualquer valor, inclusive `null`) e o ator não passa em `ve_comissao`, `fail("FORBIDDEN", <frase da D1>, 403, "commission_pct")`, antes de gravar. A resposta do cadastro e da edição segue o mesmo recorte.
- [ ] **Passo 4: rodar, com as URLs inline, uma por vez:** `test:m291` (seções 1 e 2 verdes; 3, 4 e 5 ainda vermelhas), `test:m229`, `test:m228`, `test:m274`, `test:m283`, `test:m279`. Vermelho fora das seções 3 a 5 da `m291`: classifique como a D7 manda e relate, sem alterar o teste.

---

### Task 3: formas do balcão, taxas, contatos, estorno e documentação (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T2. **Usa o banco.** **Itens:** Q673 (servidor), A3, A7 (servidor), e a documentação de todo o plano.

**Arquivos:**
- Alterar: `ACT/emporio-formas-pagamento.ts`, `ACT/emporio-cartoes.ts`
- Alterar: `ACT/contacts.ts`
- Alterar: `ACT/emporio-financeiro.ts` (só o tipo `RecebimentoView`), `ACT/emporio-clientes.ts`
- Alterar: `src/app/(public)/docs/api/endpoints.ts`

**Interfaces:**
- Consome: `ve_valores_da_venda` e `ve_comissao` (T2).
- Produz: `FormaDoBalcao` com `fees_visible: boolean` e os campos da D3 aceitando `null`; `RecebimentoView` com `discount_amount?: number` e `charges_amount?: number` (opcionais no tipo, sempre preenchidos na leitura dos recebimentos do cliente; `charges_amount` é juros mais multa mais outros encargos).

- [ ] **Passo 1: `listarFormasDoBalcaoAction`** (`emporio-formas-pagamento.ts:434`), conforme a D3, com `pode(papel, "ve_valores_da_venda", loja.data.id)`.
- [ ] **Passo 2: `listarTaxasAction` e `listarAdquirentesAction`** (`emporio-cartoes.ts:564` e `204`), conforme a D4. A recusa do Fiscal fica antes.
- [ ] **Passo 3: contatos.** Em `contacts.ts`, `recusaDosContatos` (189) e a recusa de `getContactDetail` (387): primeiro `recusarListaFechada` (frase de hoje para Fiscal e Administrativo); depois, se `papelDoEmporio(db, ator).soDaLoja`, `fail("FORBIDDEN", "Seu acesso é só ao Empório.", 403)`. Sem ator, nada muda. As rotas não mudam.
- [ ] **Passo 4: estorno.** Em `leituraFinanceiraDoCliente` (`emporio-clientes.ts`, perto da linha 606), a linha `fiado` ganha `discount_amount` e `charges_amount`, calculados dos campos da baixa que a consulta já seleciona para `temEncargosOuDesconto`. As outras linhas da mesma leitura levam `0` nos dois.
- [ ] **Passo 5: documentação.** Em `endpoints.ts`: nas rotas de `sales` (lista, detalhe, criar, editar, cancelar, entrega, devolução, troca), a frase "Comissão, taxa, líquido e parcelas do cartão vêm nulos para quem não é Dono, Gerente geral, Gestor da loja ou Financeiro."; em `sellers` (lista, detalhe, criar, editar), o campo `commission_visible` e o 403 em `commission_pct`; em `establishments/:id/payment-methods`, `fees_visible` e os nulos da D3; em `card-fee-rates` e `card-acquirers` (GET), quem lê; nas cinco entradas de `contacts`, "quem é só do Empório recebe 403" no lugar de "o Fiscal e o Administrativo recebem 403"; em `customers/:id/receipts`, os dois campos novos.
- [ ] **Passo 6: rodar, com as URLs inline, uma por vez:** `test:m291` (toda verde), `test:m87`, `test:m279`, `test:m284`, `test:m283`, `test:m209`, `test:m210`, `test:m142`, `test:m55`, `test:m90`, `test:docs-api`. Vermelho que não seja desta tarefa: classifique como a D7 manda e relate.

---

### Task 4: prévia do custo médio para o Gerente geral

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Item:** A4.

**Arquivos:**
- Alterar: `EMP/configuracoes/page.tsx`

- [ ] Leia o custo com `pode(papel, "dinheiro") ? lerEscopoDoCustoAction(db, user) : Promise.resolve(null)`. `veResultados` continua `pode(papel, "acordo")`.
- [ ] Para quem passa em `dinheiro` e não em `acordo`, renderize uma seção "Resultados" só com `CustoMedioSecao`, com o mesmo atributo `data-custo-medio` e sem o botão de troca (`podeTrocarCusto` continua só do Dono). Regime, calendário, feriados e safras não aparecem nem são lidos para ele.
- [ ] Para Dono e Financeiro, a tela fica idêntica à de hoje.
- [ ] **Rodar:** `npx tsc --noEmit` e `npm run test:m292` (a seção A4 da página verde).

---

### Task 5: Manual e a frase da compra sem nota

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Itens:** A5, A6, e o texto do Manual de A4 e da Q672.

**Arquivos:**
- Alterar: `EMP/_components/compra-form.tsx` (linhas 233 a 238)
- Alterar: `MAN/partes-tarefa-1.tsx`, `MAN/partes-tarefa-2.tsx`, `MAN/partes-tarefa-3.tsx`, `MAN/partes-tarefa-4.tsx`

- [ ] **A6.** As duas frases do painel, como estão na spec (item A6), terminando em "por Importar XML." (D10). No passo 2 do Manual (`partes-tarefa-1.tsx:423`), acrescente: "Nota de serviço com XML entra em Notas recebidas, por Importar XML."
- [ ] **A5.** As duas frases da spec (item A5), em `partes-tarefa-2.tsx:270` e `partes-tarefa-4.tsx:145`.
- [ ] **A4.** `partes-tarefa-3.tsx`, perto da linha 182: "O Dono, o Gerente geral e o Financeiro veem a prévia".
- [ ] **Q672 (D8).** Na seção do vendedor de `partes-tarefa-3.tsx` (725 a 780), a frase da D8, logo depois do passo que diz que o vendedor "aparece na lista com a comissão e o saldo a pagar". Leia a seção inteira e ajuste o que passar a contradizer as Q670 a Q673; liste no relato cada frase mexida.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run test:m292` (seções A4 do Manual, A5, A6 e Q672 verdes), `npm run test:m289`, `npm run check`.

---

### Task 6: cursor da busca de Orçamentos

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Item:** A8.

**Arquivos:**
- Alterar: `EMP/orcamentos/page.tsx` (linha 104), `EMP/orcamentos/_components/orcamentos-filtro.tsx`

- [ ] Tire `key={q}` da página.
- [ ] No filtro, o padrão de `EMP/clientes/_components/clientes-filtro.tsx`: estado `anterior`, e `if (q !== anterior) { setAnterior(q); setBusca(q); }` durante o render. Um `ref` na caixa "Buscar orçamento" e `ref.current?.focus()` no `onSubmit`, depois de `ir({})`.
- [ ] O comportamento do "voltar" do navegador (a caixa acompanha o endereço) não pode regredir: é o conserto C13 da onda 1.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run test:m292` (seção A8 verde), `npm run test:m290`.

---

### Task 7: CPF do cheque só no campo

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Item:** A9.

**Arquivos:**
- Alterar: `EMP/_components/cheque-campos.tsx`, `EMP/_components/receber-fiado-form.tsx`, `EMP/_components/receber-titulos-form.tsx`
- Alterar: `EMP/_components/venda-estado.ts`, `EMP/_components/venda-campos-pagamento.tsx`

**Interfaces (a T9 mexe nos dois últimos arquivos depois desta tarefa):**
- `CamposDoCheque` ganha a prop `forcarAvisoDoDocumento?: boolean`: com ela, o aviso do CPF aparece mesmo sem o campo ter perdido o foco.
- `EstadoDaVenda` ganha `chequeComDocumentoInvalido: string | null` (a `key` do pagamento).

- [ ] **Recebimentos.** No `submit()` dos dois formulários, antes de chamar o servidor: se algum cheque tem `holder_document` preenchido e `documentoDoEmitente(...) === null`, não envie, ligue `forcarAvisoDoDocumento` no bloco daquele cheque e leve o foco a `{idBase}-holder_document`. Não grave erro em `check` nem em `linhas`. Digitar no campo desliga o aviso, como hoje.
- [ ] **Vender e troca.** Em `venda-estado.ts`, na montagem do corpo (perto da linha 985, antes das recusas de `novos.payments`): mesmo teste; se reprovar, grave `chequeComDocumentoInvalido`, leve o foco a `cheque-documento-{key}` e não envie, sem escrever em `novos.payments`. Em `venda-campos-pagamento.tsx`, o aviso aparece quando `saiuDoDocumento` ou `v.chequeComDocumentoInvalido === p.key`, e o bloco do cheque abre se estiver fechado. Editar o documento limpa o estado.
- [ ] O servidor não muda. Documento vazio continua aceito, como hoje.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run test:m292` (seção A9 verde), `npm run test:m290`.

---

### Task 8: telas de Vendedores e ficha da venda

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T2. **Itens:** A1, A2 (tela), Q672 (tela).

**Arquivos:**
- Alterar: `EMP/vendedores/page.tsx`, `EMP/vendedores/[id]/page.tsx`, `EMP/vendedores/_components/vendedor-form.tsx`
- Alterar, se preciso: `EMP/vendas/[id]/page.tsx`

**Interfaces:**
- Consome: `SellerView.commission_visible`, `balance: number | null` (T2).

- [ ] **Lista.** Sem `commission_visible`, as colunas "Comissão" e "Saldo" não são renderizadas (nem cabeçalho, nem célula).
- [ ] **Ficha.** Sem `commission_visible`: sem o bloco do saldo, sem o percentual, sem o extrato e sem os botões de pagar. Ficam nome, telefone, documento, usuário ligado e anotação.
- [ ] **Formulário (Review Focus 1).** Sem `commission_visible`, o campo "Comissão (%)" não é renderizado e o corpo enviado não tem a chave `commission_pct`, no cadastro e na edição. A página passa `podeVerComissao` ao formulário; no cadastro, vem de `pode(papel, "ve_comissao")`.
- [ ] **Ficha da venda.** Confira, lendo `EMP/vendas/[id]/page.tsx` (238 a 247 e 433 em diante): com os campos nulos, a linha fica "Vendedor: X", sem percentual nem valor, e o bloco de taxa, líquido e parcelas não aparece. Só mexa se algo sobrar na tela (por exemplo "comissão de" sem número).
- [ ] **Rodar:** `npx tsc --noEmit`.

---

### Task 9: Vender sem a taxa, e a linha do estorno

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T3 e T7. **Itens:** Q673 (tela), A7 (tela).

**Arquivos:**
- Alterar: `EMP/_components/venda-estado.ts`, `EMP/_components/venda-campos-pagamento.tsx`
- Alterar: `EMP/clientes/_components/recebimentos-do-cliente.tsx`

**Interfaces:**
- Consome: `FormaDoBalcao.fees_visible` e os nulos da D3; `RecebimentoView.discount_amount` e `charges_amount` (T3).

- [ ] **Vender (Review Focus 3).** O tipo `FormaDaLoja` (`venda-estado.ts:130`) ganha `fees_visible` e os campos nulos. Com `fees_visible` falso: `InfoDaForma` não mostra "Taxa X%: líquido ...", nem a linha de antecipação, nem "Escolha a forma para ver a taxa."; continua mostrando "A forma X não tem taxa para Nx: cadastre em Configurações." quando a parcela não existe em `fees`. Sem forma escolhida, vale o `fees_visible` de qualquer forma já carregada da loja (o ator e a loja são os mesmos para todas). `taxaDe` não pode fazer conta com `null`: quem lê o resultado dele para saber se a taxa existe (`cartaoIncompleto`, `semTaxa`) continua funcionando. A lista de parcelas oferecidas não muda.
- [ ] **Estorno.** Em `recebimentos-do-cliente.tsx:150`, a `descricao` do painel segue a spec (item A7): só desconto, "Recebimento de R$ 45,00, mais R$ 5,00 de desconto, em dd/mm/aaaa"; só encargos, "Recebimento de R$ 55,00, sendo R$ 5,00 de juros e multa, em dd/mm/aaaa"; os dois, "Recebimento de R$ X, sendo R$ J de juros e multa, com R$ D de desconto, em dd/mm/aaaa"; nenhum, a frase de hoje. Na célula do valor, uma linha pequena (`block text-xs text-texto-secundario`) com o mesmo complemento: "mais R$ 5,00 de desconto", "sendo R$ 5,00 de juros e multa", ou os dois.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run test:m292` (toda verde).

---

### Task 10: roteiros de quem vê o quê

**Agente:** `prova-viva` (sonnet). **Depende-de:** T8, T9. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-comissao.py`, `scripts/_cenario-emporio-comissao.ts`
- Alterar: `scripts/navegador/emporio-custo-empresa.py`, `scripts/_cenario-emporio-custo-empresa.ts`
- Alterar: `scripts/navegador/emporio-formas-de-pagamento.py` e o cenário dele

- [ ] **`emporio-comissao`.** O cenário ganha um vendedor com login (sessão nova no cabeçalho). Conferências novas: o caixa e o vendedor abrem a venda e leem "Vendedor: <nome>" sem "comissão de" e sem "R$ 5,00" naquela linha; o dono continua lendo a comissão (conferência de hoje, linha 187); o vendedor abre Vendedores e não vê as colunas Comissão e Saldo, abre a ficha e não vê saldo nem extrato, e o formulário de edição não tem o campo "Comissão (%)"; o dono continua vendo tudo.
- [ ] **`emporio-custo-empresa`.** O cenário ganha um Gerente geral (sessão nova). Ele abre Configurações e vê `[data-custo-medio]`, sem botão de "custo por empresa" ou "custo por loja", e sem as seções de regime, calendário, feriados e safras.
- [ ] **`emporio-formas-de-pagamento`.** O cenário ganha um vendedor da loja (sessão nova). No Vender, com a forma de cartão escolhida: ele não lê "Taxa" nem "líquido" no bloco do pagamento; escolhendo uma quantidade de parcelas sem taxa (o cenário deixa uma), lê "não tem taxa para"; com parcela que tem taxa, a venda fecha. As conferências do dono (linhas 268 e 294) continuam.
- [ ] **Prova nos dois sentidos (D9)**, por roteiro, e o relato diz qual conserto foi desfeito e o que reprovou.
- [ ] Encerrar o Chrome de testes e o `next dev` ao terminar.

---

### Task 11: roteiros dos textos e das telas

**Agente:** `prova-viva` (sonnet). **Depende-de:** T10. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-compra-sem-nota.py` (linhas 36, 37 e 234)
- Alterar: `scripts/navegador/emporio-orcamento.py` (perto das linhas 286 a 295)
- Alterar: `scripts/navegador/emporio-cheques.py` (passo 5, linhas 653 a 673, e passo 6b)
- Alterar: `scripts/navegador/emporio-estorno.py` e o cenário dele

- [ ] **`emporio-compra-sem-nota`.** Os dois literais passam a ser as frases novas; a conferência da linha 234 continua exigindo "Lançar nota impressa" para quem tem a chave `notas`.
- [ ] **`emporio-orcamento`.** Depois de buscar com Enter, e depois de buscar clicando em "Buscar", `document.activeElement` é a caixa "Buscar orçamento". A conferência do "voltar" (C13) continua.
- [ ] **`emporio-cheques`.** Passo 5: com CPF inválido, ao enviar, a frase `CPF_DO_EMITENTE_INVALIDO` aparece uma vez no painel (conte as ocorrências), embaixo do campo do CPF, e nada embaixo de "Outros meios"; o foco está no campo do CPF; nenhuma chamada ao servidor criou recebimento. Passo 6b (balcão): a mesma frase uma vez, no campo, e nada em "Pagamento".
- [ ] **`emporio-estorno`.** O cenário ganha um recebimento com desconto (principal 50, desconto 5). Na ficha do cliente: a linha pequena "mais R$ 5,00 de desconto" embaixo de "R$ 45,00"; no painel do estorno, "Recebimento de R$ 45,00, mais R$ 5,00 de desconto" e o campo travado em 50,00. O recebimento simples do cenário continua com a frase antiga.
- [ ] **Prova nos dois sentidos (D9)**, por roteiro.
- [ ] `npm run textos-defasados`: corrigir o roteiro ou a suíte que ainda espere texto apagado por este plano, e relatar cada um.
- [ ] Encerrar o Chrome de testes e o `next dev` ao terminar.

---

### Task 12: figura `compra-nova` do Manual

**Agente:** `prova-viva` (sonnet). **Depende-de:** T11. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: `public/manual/emporio/compra-nova.png`, `public/manual/emporio/compra-nova-celular.png`

- [ ] `FIGURAS=compra-nova` no roteiro `manual-emporio` (o Manual inteiro passa de 10 minutos: refaça só esta figura). Reverta com `git checkout` qualquer outro PNG que o roteiro tenha tocado.
- [ ] Abra as duas imagens e confira que a frase nova aparece inteira, sem corte, no computador e no celular.
- [ ] Encerrar o Chrome de testes e o `next dev` ao terminar.

---

### Task 13: juiz

**Agente:** `prova-juiz` (sonnet). **Depende-de:** T12.

Recebe só a spec, este plano e o range (do commit deste plano até o `HEAD`). Não recebe relato de quem implementou, e não toma mensagem de commit como verdade.

Rubrica:

1. Cada item A1 a A9 está no código como a spec descreve, com os textos exatos.
2. O recorte vale no servidor: nenhuma resposta pública de venda, vendedor, forma do balcão ou taxa entrega comissão, taxa, líquido ou parcela de cartão a quem não é da gerência. O juiz procura retorno de `VendaView`, `DevolucaoView` ou `SellerView` que não passe pelo recorte, inclusive fora de `emporio-vendas.ts`.
3. Nada gravado mudou: a venda de quem não vê grava comissão, taxa e parcelas como antes.
4. Nenhum arquivo em `prisma/`, nenhuma rota nova, nenhum primitivo de `src/components/ui/` tocado; nenhum `code`, `status` ou `field` de recusa existente trocado.
5. Os seis itens do Review Focus têm teste, e o teste discrimina (o juiz escolhe quatro, desfaz o conserto numa cópia de trabalho limpa e roda).
6. Os testes que mudaram de sentido (`m87`, `m279`, `m284`, `m290:78`, `m289`, `_administrativo-matriz.ts` e os que a D7 achou) mudaram pelo que a spec decide, e não para acomodar o código.
7. A documentação (`endpoints.ts`) e o Manual dizem o que o sistema faz agora.

- [ ] Despachar, conferir os números do veredito antes de aceitar ou contestar, e confirmar com `git status` que o juiz não escreveu nada.

---

### Task 14: fecho (sessão principal)

- [ ] `npm run textos-defasados`.
- [ ] `npx tsc --noEmit`, `npm run lint`, `npm run check`.
- [ ] A suíte inteira, nas quatro cópias do banco local.
- [ ] Todos os roteiros `emporio-*`, em pistas. Vermelho que não seja desta entrega entra no relatório com a causa medida.
- [ ] Baixa em `docs/agents/dividas.md`: saem dos itens 5.44, 5.62, 5.76, 5.82 e 5.83 as partes fechadas por este plano; a dívida nova 5.84 recebe o que a seção 7 da spec lista e o que as tarefas relatarem.
- [ ] Handoff (`docs/agents/current-handoff.md`): estado, commits, o que foi provado e o olho humano que fica (celular de verdade, tema escuro, e a equipe da loja entrando com cada papel).
- [ ] Relatório ao usuário, com as decisões tomadas durante a execução, e pedido de autorização para o merge e o push na `main`. Sem migração.
