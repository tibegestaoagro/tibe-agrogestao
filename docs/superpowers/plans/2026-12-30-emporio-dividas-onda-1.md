# Empório, dívidas, onda 1: os 43 consertos que a loja vê e o teste dos dias 1 a 3. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** fechar, antes de 04/01/2027, os 43 consertos pequenos que a equipe da loja enxerga e o teste `test:m121`, que reprova sozinho nos dias 1, 2 e 3 de cada mês.

**Architecture:** nenhuma rota nova, nenhum schema, nenhuma regra de dinheiro, de estoque ou de permissão muda. São trocas de texto, avisos que chegam antes do envio, estado de tela e quatro campos aditivos em leituras que já existem (mais um aviso novo numa lista de avisos). Cada conserto tem uma conferência que reprova sem ele: texto literal numa suíte sem banco (`m290`), efeito de action na suíte que já cobre a action, efeito de tela no roteiro de navegador que já abre a tela.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-30-emporio-dividas-onda-1-design.md` (Q661 a Q668, consertos C01 a C45). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write).
- **Merge, push na `main` e deploy só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` fresco.
- **Sem migração e sem mudança de dado.** Quem se pegar editando `prisma/`, criando rota em `src/app/api/` ou mexendo num primitivo de `src/components/ui/` saiu do plano: pare e relate.
- **Nenhuma regra muda.** `code`, `status` e `field` das recusas ficam como estão. Campo de API só entra, nunca sai nem troca de nome. Se um conserto parecer pedir regra nova, pare e relate.
- **Textos entre aspas neste plano e na spec são para usar como estão.** A suíte `m290` procura por eles no fonte. Texto que o sistema já usa para o mesmo caso é reaproveitado, não reescrito.
- `EMP` é `src/app/(dashboard)/emporio`.
- Banco sempre local, com as duas URLs inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. Fixture nova usa nomes inventados.
- Branch de trabalho: `dividas-faxina` (já existe, com a faxina, a spec e este plano).
- Comentário de código: regra de `.claude/rules/convencoes-codigo.md` (até três linhas, só o que o código não mostra, com o código da decisão: Q661 a Q668).
- Modelos: implementação, suíte, roteiro, revisão e juiz em Sonnet; exploração em Haiku.
- **Nas ondas 2 e 3 vários agentes trabalham ao mesmo tempo.** Cada um toca só os arquivos da sua tarefa. Só a tarefa marcada "usa o banco" roda suíte com banco naquela onda. Os outros rodam só `npm run test:m290` (sem banco) e olham a própria seção. `tsc`, `lint` e `check` são da sessão principal, depois da onda.
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar a tarefa, encerrar o Chrome de testes e o `next dev`. Nunca encerrar o Chrome pelo nome do perfil.
- As fichas de pesquisa de cada conserto (onde está, como está, alcance) ficam só no desktop, na pasta `.superpowers/triagem-2026-12-30/` (fora do git). São apoio; o que decide é a spec e este plano. As linhas citadas nelas são as de 30/12.

## Decisões deste plano, onde a spec não desceu ao detalhe

O usuário confere esta lista ao aprovar o plano.

- **D1, as suítes.** Uma suíte nova sem banco, `m290`, lê os textos literais no fonte, em seções por tarefa. O 429 entra na `m238` (que já é sem banco) e o CNPJ na `m289`, como a spec manda. Os efeitos de action entram nas 11 suítes com banco que a spec lista.
- **D2, o contorno do selo (C04).** Classe `ring-1 ring-inset ring-atencao-tinta`, sem opacidade.
- **D3, a frase do CPF (C31).** A frase do servidor vira a constante exportada `CPF_DO_EMITENTE_INVALIDO`, em `src/lib/emporio/cheque.ts`, com o mesmo texto. O servidor e as duas telas usam a constante.
- **D4, o texto do Manual (C01).** Em "A empresa que recebeu não aparece na lista": "Só aparecem as empresas com CNPJ cadastrado, porque a nota é da empresa pelo CNPJ. Peça ao dono ou ao gerente geral para cadastrar o CNPJ dela em Configurações > Empresas e abra o painel de novo."
- **D5, o campo do estorno (C32).** `reversal_must_be_whole` é opcional no tipo (`RecebimentoView` serve outras listas) e a leitura dos recebimentos do cliente sempre o preenche, com `true` ou `false`.
- **D6, Franqueados e Vendedores (C14).** A prova de navegador fica em Clientes e Fornecedores. Nas outras duas telas vale a leitura de fonte da `m290` e o juiz.
- **D7, a ordem das ondas.** As duas tarefas de action usam o banco, então ficam em ondas diferentes. A tela dos campos novos vem depois da action que cria os campos.
- **D8, as figuras do Manual.** Só as figuras do A receber em que as abas aparecem são refeitas (C28). A grade de Frete e Desconto (C03) não aparece em figura nenhuma.
- **D9, a prova nos dois sentidos dos roteiros.** Por roteiro: desfazer à mão os consertos que ele confere, ver as conferências novas reprovarem numa rodada, refazer, ver passar. Duas rodadas por roteiro.

## Review Focus

1. **429 com corpo do Tibé não muda, e a fila não fica presa.** Resposta 429 com `error.code` do Tibé mantém o código e a frase dela; 500 sem corpo continua "Erro inesperado"; com 429 repetido, "Parar" interrompe a espera (T1 na `m238`; T13 no `emporio-notas-lote`).
2. **O filtro dos destinos não vaza para o depósito de cheque.** Com empresa escolhida, "Para" mostra as contas dela e as sem empresa; o depósito de cheque continua vendo todas (T9; T15 no `emporio-tesouraria`).
3. **Baixa sem desconto nem encargos continua com estorno parcial.** O campo vem `false` e o "Valor a estornar" segue editável; o outro `RecebimentoView`, de `emporio-caixa.ts`, não ganha campo (T1 na `m142`; T15 no `emporio-estorno`).
4. **"Por página" fora de Produtos não muda, e o valor novo vence o escondido.** Em Estoque e Caixa, sem formulário em volta, o seletor continua funcionando; em Produtos, o endereço sai com o `por_pagina` escolhido, não com o do campo escondido (T4; T14 no `emporio-produto-por-loja`).
5. **Recusa ao salvar a ordem destrava a árvore.** Se o servidor recusa, Salvar, Desfazer e Refazer voltam a responder e o rótulo sai de "Salvando..." (T10; o juiz confere no código, sem teste automático).

## Ondas

| onda | tarefa | agente | banco | depende de |
|---|---|---|---|---|
| 1 | T1, suítes escritas da spec e o `m121` | `prova-suite` | sim | nenhuma |
| 2 | T2, Compras: CNPJ, PIN, grade e Manual | `tela-pagina` | não | T1 |
| 2 | T3, Notas recebidas: selo, 429, parar e sessão | `tela-pagina` | não | T1 |
| 2 | T4, Produtos, etiquetas, leitor e "por página" | `tela-pagina` | não | T1 |
| 2 | T5, Balcão, orçamentos, vendas e cadastros | `tela-pagina` | não | T1 |
| 2 | T6, painel Mudar e cabeçalho do papel | `tela-pagina` | não | T1 |
| 2 | T8, A pagar, A receber e recebimentos | `tela-pagina` | não | T1 |
| 2 | T9, Caixa, formas de pagamento e cheque | `tela-pagina` | não | T1 |
| 2 | T10, centros de custo e Fechamentos | `tela-pagina` | não | T1 |
| 2 | T11, campos novos nas leituras e a documentação | `servidor-acao` | sim | T1 |
| 3 | T7, frases e avisos das actions | `servidor-acao` | sim | T1 |
| 3 | T12, as telas dos campos novos | `tela-pagina` | não | T11 |
| 4 | T13, roteiros de Compras e Notas | `prova-viva` | sim | T2, T3 |
| 5 | T14, roteiros de Produtos, Vender e cadastros | `prova-viva` | sim | T4, T5, T6 |
| 6 | T15, roteiros do dinheiro | `prova-viva` | sim | T8, T9, T12 |
| 7 | T16, roteiros de centros, fechamento e estatísticas | `prova-viva` | sim | T7, T10, T12 |
| 8 | T17, figuras do Manual do A receber | `prova-viva` | sim | T15 |
| 9 | T18, juiz | `prova-juiz` | não | T17 |
| 10 | T19, fecho | sessão principal | sim | T18 |

As tarefas de uma mesma onda têm arquivos totalmente disjuntos. As ondas 4 a 8 são em série porque dividem o navegador e o banco.

**Depois de cada onda de produto (2 e 3), a sessão principal roda:** `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run test:m290`, e as suítes com banco tocadas pela onda, uma por vez. Suíte vermelha volta ao implementador da tarefa dona do arquivo.

---

### Task 1: suítes escritas da spec, e o `m121`

**Agente:** `prova-suite` (sonnet). **Depende-de:** nenhuma. **Usa o banco.**

**Arquivos:**
- Criar: `scripts/m290-emporio-dividas-onda-1.test.ts`
- Alterar: `package.json` (entrada `"test:m290": "tsx scripts/m290-emporio-dividas-onda-1.test.ts"`)
- Alterar: `scripts/m289-emporio-compra-sem-nota.test.ts`, `scripts/m238-emporio-notas-em-lote.test.ts`, `scripts/m91-emporio-impressao.test.ts`, `scripts/m274-emporio-saldo-no-dia.test.ts`, `scripts/m203-emporio-arquivar-conta.test.ts`, `scripts/m137-emporio-empresas.test.ts`, `scripts/m101-emporio-financeiro-projecao.test.ts`, `scripts/m188-emporio-equilibrio.test.ts`, `scripts/m142-emporio-encargos-e-desconto.test.ts`, `scripts/m138-emporio-centros-de-custo.test.ts`, `scripts/m179-emporio-resultado-retrato.test.ts`, `scripts/m189-emporio-estoque-a-custo.test.ts`, `scripts/m121-emporio-conferir-cartao.test.ts`

Escreva da spec, sem ler a implementação além do que for preciso para montar a fixture. As conferências novas nascem vermelhas (o produto ainda não mudou), menos a do `m121`.

- [ ] **Passo 1: a suíte `m290`, sem banco.** Copie da `m289` os auxiliares `check`, `secao`, `fonte` e `noFonte(caminho, tem, naoTem)`. Não chame `exigirBancoLocal`. Uma seção por tarefa de produto, com o código do conserto no nome de cada conferência:

| seção | arquivo (a partir de `src/`) | tem | não tem |
|---|---|---|---|
| T2 (C02) | `app/(dashboard)/emporio/_components/autorizacao-gestor.tsx` | `!gestores?.length` | |
| T3 (C04) | `app/(dashboard)/emporio/compras/notas/page.tsx`, `.../notas/[id]/page.tsx`, `.../notas/_components/importar-nota-form.tsx` | `ring-1 ring-inset ring-atencao-tinta` (nos três) | |
| T3 (C06) | `.../notas/_components/importar-nota-form.tsx` | `Aceite parado. Falta 1 arquivo para aceitar.` e `arquivos para aceitar.` | |
| T3 (C07) | o mesmo | `Sua sessão expirou. Entre de novo e envie o arquivo.` | |
| T4 (C09) | `.../produtos/etiquetas/_components/etiquetas-escolha.tsx` | `Nenhum produto para etiquetar` e `Não há produto à venda nas lojas que você acessa.` | |
| T4 (C10) | `.../_components/venda-campos-itens.tsx` | `com esse código é de outra loja.` e `com esse código são de outras lojas.` | |
| T4 (C11) | `.../_components/lojas-do-produto-form.tsx` | `produto já estava assim.` e `produtos já estavam assim.` | |
| T4 (C45) | `.../_components/paginacao-da-url.tsx` | `closest("form")` | |
| T5 (C13) | `.../orcamentos/page.tsx` | `<OrcamentosFiltro key={q}` | |
| T5 (C14) | os quatro filtros: `clientes`, `fornecedores`, `franqueados`, `vendedores` (`.../<tela>/_components/<tela>-filtro.tsx`) | `accent-primaria-tinta` | `focus:ring-primaria` |
| T5 (C15) | `.../vendas/page.tsx` | `Registrada por` | |
| T5 (C16) | `.../fornecedores/_components/a-pagar-do-fornecedor.tsx` | `Este total soma todas as lojas.` | |
| T6 (C18) | `components/emporio/impresso/romaneio-a4.tsx` e `components/emporio/impresso/papel-a4.tsx` | `overflow-wrap: anywhere` | |
| T8 (C21) | `.../financeiro/pagar/page.tsx` | `fora do "A vencer" deste período.` | |
| T8 (C22) | `.../_components/receber-cartao-form.tsx` | `max={hojeEmBrasilia()}` | |
| T8 (C26) | `.../_components/receber-fiado-form.tsx` e `.../_components/receber-titulos-form.tsx` | `Não foi possível carregar as contas. Feche este painel e abra de novo.` | |
| T9 (C24) | `.../configuracoes/_components/forma-pagamento-form.tsx` | `x, a taxa vai de 0% a 100%.` e `x, a taxa fixa não pode ser negativa.` | |
| T9 (C25) | `.../_components/extrato-da-url.tsx` | `de: q.de` e `ate: q.ate` | |
| T9 (C30) | `.../caixa/page.tsx` | `e os destinos do formulário de transferir.` | `Só a lista de destinos do formulário de transferir mostra todas as contas.` |
| T9 (C31) | `lib/emporio/cheque.ts`; `.../_components/cheque-campos.tsx`; `.../_components/venda-campos-pagamento.tsx` | `export const CPF_DO_EMITENTE_INVALIDO` (no primeiro); `CPF_DO_EMITENTE_INVALIDO` (nos outros dois) | |
| T10 (C40) | `.../financeiro/fechamentos/page.tsx` | | `hidden sm:table-cell` |
| T10 (C40) | `.../fechamentos/_components/fechar-mes-form.tsx` | `movimentos sem conciliar` | `movimento(s)`, `cheque(s)`, `parcela(s)` |
| T10 (C40) | `.../fechamentos/_components/fechar-resultado-form.tsx` | `despesas fixas do mês ainda não pagas` | `despesa(s)`, `item(ns)`, `perda(s)` |

- [ ] **Passo 2: `m289` (C01).** Uma seção nova com `noFonte`: `nota-digitada-form.tsx` tem "Nenhuma empresa desta conta tem CNPJ cadastrado. Para lançar notas, o dono ou o gerente geral precisa cadastrar o CNPJ em Configurações > Empresas." e não tem "Cadastre o CNPJ em Configurações > Empresas para lançar notas."; `app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx` tem "Peça ao dono ou ao gerente geral para cadastrar o CNPJ dela em Configurações > Empresas" e não tem "Cadastre o CNPJ dela em Configurações > Empresas".

- [ ] **Passo 3: `m238` (C05, Review Focus 1).** Troque `globalThis.fetch` por uma resposta fixa e chame `apiPost` de `src/lib/client-api.ts`; restaure o `fetch` no fim. Três conferências:
  - 429 sem corpo: `ok === false`, `code === "RATE_LIMITED"`, `message === "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo."`;
  - 429 com corpo `{ error: { code: "OUTRO", message: "Frase do servidor" } }`: `code === "OUTRO"` e `message === "Frase do servidor"`;
  - 500 sem corpo: `code === "ERROR"` e `message === "Erro inesperado"`.

- [ ] **Passo 4: suítes com banco, uma conferência por conserto.**

| suíte | conserto | o que a conferência exige |
|---|---|---|
| `m91` | C19 | venda com `sold_by_user_id` nulo e turno de caixa: o campo `caixa` dos dados do papel da venda e do romaneio é exatamente `Caixa N` (N é o número do caixa), sem parênteses |
| `m274` | C20 | `haviaNoDia("<ano passado>-12-30", 15000)` devolve `Em 30/12/<ano passado> havia R$ 150,00`; com um dia do ano corrente, devolve `Em DD/MM havia ...`, sem ano. O auxiliar `ddmm` da suíte passa a seguir a mesma regra (ano só quando o dia é de outro ano) |
| `m203` | C29 | `juntarNota("x", "a \| b")` devolve `x \| a / b`; arquivar uma conta com o motivo `a \| b` devolve `archive_reason` igual a `a / b` |
| `m137` | C38 | pagar com conta de outra empresa: a mensagem é "Esta conta é de outra empresa. Escolha uma conta da empresa desta loja."; com loja de outra empresa: "Esta loja é de outra empresa. Escolha o dinheiro de uma loja da mesma empresa da conta que está pagando ou recebendo."; `code`, `status` e `field` iguais aos de hoje |
| `m101` | C41 | a nota de estimativa é exatamente "Despesas fixas dos meses sem conta gerada são estimativa (as automáticas, com a base de hoje). O mesmo vale para os valores recorrentes a receber, que entram como entrada." |
| `m188` | C42 | com receita sem classificação no mês, `avisos` tem `key: "receitas_sem_classificacao"` e `message` igual a `<valor em reais> em receitas sem classificação ficaram fora da receita e da margem deste cálculo.`; sem ela, a chave não existe; o ponto de equilíbrio é o mesmo nos dois casos |
| `m142` | C32 | na lista de recebimentos do cliente, a baixa com desconto (e a com encargos) vem com `reversal_must_be_whole === true`; a baixa simples, com `false` |
| `m138` | C37 | `lancamentosDoCentroAction`: a conta avulsa vem com `description` igual à descrição digitada; lançamento sem descrição manual vem com `description === null` |
| `m179` | C39 | `resultadoPorLojaAction` para um Gestor de parte das lojas: antes do fechamento `frozen` é `[]`; depois, traz uma entrada por loja fechada que ele alcança, no formato de `ResultadoDaLojaView["frozen"]` |
| `m189` | C43 | cada item das listas de parados e de sem vendas traz `base_unit` igual à unidade-base do produto |

Na tabela acima, `\|` é só a barra vertical, escrita assim por estar dentro de uma tabela.

- [ ] **Passo 5: `m121` (C08).** Na seção 3, a data da parcela vira o maior entre `emDias(-3)` e `${mesAtual}-01` (as duas são texto `AAAA-MM-DD`, a comparação de texto serve). Acrescente a conferência "a parcela da seção 3 cai no mês lido": a data começa com `mesAtual`. Não mexa na seção 6.

- [ ] **Passo 6: rodar e relatar.** `npm run test:m290`, `npm run test:m238`, `npm run test:m289` e, com as duas URLs inline, as 11 suítes com banco, uma por vez. Esperado: `m121` verde; nas outras, só as conferências novas vermelhas, e todas as antigas verdes. Relate, por suíte, quantas novas reprovaram e a frase de cada reprovação. Conferência nova que nasce verde é defeito da conferência: conserte ou relate.

---

### Task 2: Compras: CNPJ, PIN, grade e Manual

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C01, C02, C03.

**Arquivos:**
- Alterar: `EMP/compras/notas/_components/nota-digitada-form.tsx`
- Alterar: `EMP/_components/autorizacao-gestor.tsx`
- Alterar: `src/app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx`

- [ ] **C01.** Troque o texto da constante `SEM_EMPRESA_COM_CNPJ` pelo da spec. No Manual, o item "A empresa que recebeu não aparece na lista" recebe o texto da D4. A recusa do servidor em `emporio-notas-digitada.ts` não muda.
- [ ] **C02.** No botão de enviar do `PedidoDeAutorizacao`: `pending={enviando || !gestores?.length || falhaDeLeitura}`. Não mexa na linha do `placeholder`, que a `m289` exige literal.
- [ ] **C03.** A grade de Frete, Desconto e Outras despesas passa de `sm:grid-cols-3` para `sm:grid-cols-2`. O rótulo não muda.
- [ ] **Rodar:** `npm run test:m290` (seção T2 verde) e `npm run test:m289` com as URLs inline (seção nova do C01 verde, as antigas verdes).

---

### Task 3: Notas recebidas: selo, 429, parar e sessão

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C04, C05, C06, C07.

**Arquivos:**
- Alterar: `EMP/compras/notas/page.tsx`, `EMP/compras/notas/[id]/page.tsx`
- Alterar: `EMP/compras/notas/_components/importar-nota-form.tsx`
- Alterar: `src/lib/client-api.ts`

- [ ] **C04.** O selo "Assinatura não oficial" ganha `ring-1 ring-inset ring-atencao-tinta` nos três lugares (no lote, na `classe` do estado `nao_oficial`). O `Badge` do kit e o selo "Pendente" não mudam.
- [ ] **C05.** Em `client-api.ts`, quando a resposta não traz `error.code` e `res.status === 429`: `code: "RATE_LIMITED"` e `message: "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo."`. Todo outro caso fica como é. `lote.ts` não muda.
- [ ] **C06.** Estado `parado: number | null` em `importar-nota-form.tsx`. No fim de `aceitarEmLote`, se a pessoa parou (`pararRef.current`), não houve interrupção (`interrupcaoRef.current`) e ainda há linhas aceitáveis, guarde quantas faltam. Embaixo do resumo, parágrafo visível: "Aceite parado. Falta 1 arquivo para aceitar." ou "Aceite parado. Faltam N arquivos para aceitar." Limpe nos mesmos pontos que limpam `fim`.
- [ ] **C07.** (a) Quando todos os arquivos são recusados na tela (o `return` de `indices.length === 0`), antes de sair: `setFim` com "Importação terminada: " mais `resumoDoLote(linhasRef.current)`. (b) No envio de um arquivo só, se `res.code === "UNAUTHORIZED"`, a mensagem passada a `err.doServidor` é "Sua sessão expirou. Entre de novo e envie o arquivo."
- [ ] **Rodar:** `npm run test:m290` (seção T3 verde) e `npm run test:m238` (as três conferências do 429 verdes).

---

### Task 4: Produtos, etiquetas, leitor e "por página"

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C09, C10, C11, C45.

**Arquivos:**
- Alterar: `EMP/produtos/etiquetas/_components/etiquetas-escolha.tsx`
- Alterar: `EMP/_components/venda-campos-itens.tsx`
- Alterar: `EMP/_components/lojas-do-produto-form.tsx`
- Alterar: `EMP/_components/paginacao-da-url.tsx`

- [ ] **C09.** Antes dos dois ramos de lista vazia, um ramo `itens.length === 0`: `EmptyState` com título "Nenhum produto para etiquetar" e texto "Não há produto à venda nas lojas que você acessa."
- [ ] **C10.** Quando o que foi digitado é um código (`codigo` não nulo), as duas frases de outra loja dizem "com esse código" no lugar de "com esse nome". Com busca por nome, ficam como são.
- [ ] **C11.** Em lote, `iguais = ids.length - changed.length - (ids distintos em refused)`. Com `iguais > 0`, o aviso de sucesso e o quadro do parcial acrescentam "1 produto já estava assim." ou "N produtos já estavam assim." Sem mudança e sem recusa, o painel continua fechando calado. O contrato `{ changed, refused }` não muda.
- [ ] **C45 (Review Focus 4).** Em `trocar`, como `EMP/_components/segmento-filtro.tsx` já faz: `ref` na `div`, `closest("form")`; se houver formulário, leve os campos do `FormData` para os parâmetros, e só depois grave `chave` e apague a página (nessa ordem: o formulário tem um `por_pagina` escondido com o valor velho). Sem formulário em volta, o comportamento é o de hoje.
- [ ] **Rodar:** `npm run test:m290` (seção T4 verde).

---

### Task 5: Balcão, orçamentos, vendas e cadastros

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C12, C13, C14, C15, C16.

**Arquivos:**
- Alterar: `EMP/_components/balcao.tsx`
- Alterar: `EMP/orcamentos/page.tsx`
- Alterar: `EMP/clientes/_components/clientes-filtro.tsx`, `EMP/fornecedores/_components/fornecedores-filtro.tsx`, `EMP/franqueados/_components/franqueados-filtro.tsx`, `EMP/vendedores/_components/vendedores-filtro.tsx`
- Alterar: `EMP/vendas/page.tsx`, `EMP/vendas/[id]/page.tsx`
- Alterar: `EMP/fornecedores/_components/a-pagar-do-fornecedor.tsx`

- [ ] **C12.** Em `mudarModo`, acrescente `setOrcamentoSalvo(null)`. Na limpeza do endereço depois de vender, tire o `orcamento &&` da condição: basta o endereço ter `orcamento`.
- [ ] **C13.** `<OrcamentosFiltro key={q} ... />`.
- [ ] **C14.** Nos quatro filtros: o texto da caixa acompanha `q` quando ele muda (`const [anterior, setAnterior] = useState(q); if (q !== anterior) { setAnterior(q); setTexto(q); }`). A caixa "Mostrar arquivados": rótulo com `flex min-h-11 cursor-pointer items-center gap-2 text-sm text-texto`, caixa com `size-5 shrink-0 rounded border-borda-forte accent-primaria-tinta`.
- [ ] **C15.** Na ficha, sem `seller_name` e com `sold_by_name`: uma linha "Registrada por Fulano". Na lista, na célula do vendedor: "-" e, embaixo, em `text-xs text-texto-secundario`, "Registrada por Fulano". Com vendedor, as duas ficam como são.
- [ ] **C16.** A ficha lê a loja do topo com `lerLojaDoTopo(db, user)` (`src/lib/emporio/loja-do-topo-servidor.ts`). Com loja escolhida e alguma conta em aberto de outra loja ou sem loja, mostra acima do link, em `text-sm text-texto-secundario`: "Este total soma todas as lojas. O A pagar mostra só a loja escolhida no topo (NOME DA LOJA). Para ver tudo lá, escolha todas as lojas no topo." Sem loja escolhida, ou com todas as contas na loja escolhida, não mostra. O link e o filtro do A pagar não mudam.
- [ ] **Rodar:** `npm run test:m290` (seção T5 verde).

---

### Task 6: painel Mudar e cabeçalho do papel

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C17, C18.

**Arquivos:**
- Alterar: `EMP/_components/mudar-pedido-para-entrega-form.tsx`
- Alterar: `EMP/_components/pedido-para-entrega-campos.tsx`
- Alterar: `src/components/emporio/impresso/romaneio-a4.tsx`, `src/components/emporio/impresso/papel-a4.tsx`

**Interfaces:**
- Produz: `PedidoParaEntregaCampos` ganha a propriedade opcional `recusaDoCliente?: string`. O Balcão não a passa.

- [ ] **C17.** O painel Mudar passa `recusaDoCliente={err.erros.customer_id}`. No quadro amarelo do componente: sem `recusaDoCliente`, tudo como hoje (frase e botão). Com ela, a frase some do quadro (fica só embaixo do campo "Cliente") e resta o botão "Completar cadastro"; sem botão (cliente fixo, o Consumidor final), o quadro inteiro some.
- [ ] **C18.** No CSS dos dois papéis, o bloco da loja ganha `min-width: 0; overflow-wrap: anywhere` (seletor `.a4 .loja`; no `papel-a4.tsx`, o seletor equivalente do bloco da loja).
- [ ] **Rodar:** `npm run test:m290` (seção T6 verde).

---

### Task 7: frases e avisos das actions

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Usa o banco.** **Consertos:** C19, C20, C29, C38, C41, C42.

**Arquivos:**
- Alterar: `src/lib/actions/emporio-impressao.ts`
- Alterar: `src/lib/actions/emporio-caixa.ts` (só `haviaNoDia`)
- Alterar: `src/lib/emporio/arquivo-de-conta.ts`
- Alterar: `src/lib/actions/emporio-empresas.ts`
- Alterar: `src/lib/actions/emporio-projecao.ts`
- Alterar: `src/lib/actions/emporio-equilibrio.ts`

- [ ] **C19.** Nos dois pontos que montam `caixa`: com nome, `Caixa N (nome)`; sem nome, `Caixa N`.
- [ ] **C20 (Q662).** `haviaNoDia(dia: string, saldoCent: number): string`: o ano aparece só quando `dia.slice(0, 4)` é diferente do ano de `diaIsoEmBrasilia(new Date())`. Assinatura e nome não mudam; as sete frases que a usam não são tocadas.
- [ ] **C29.** Em `juntarNota(notas, nova)`, a barra vertical da nota nova vira "/" antes de juntar, nos dois retornos. O separador entre notas não muda.
- [ ] **C38.** Troque só as duas frases, pelas da spec. Atualize o comentário do topo do arquivo se ele ainda disser que transferir entre empresas não existe.
- [ ] **C41.** `NOTA_ESTIMATIVA` ganha, no fim, "O mesmo vale para os valores recorrentes a receber, que entram como entrada." O começo fica igual.
- [ ] **C42.** Leia `linha("receitas_sem_classificacao")`; diferente de zero, empurre o aviso `{ key: "receitas_sem_classificacao", message: "<brl do valor absoluto> em receitas sem classificação ficaram fora da receita e da margem deste cálculo." }`. A conta não muda.
- [ ] **Rodar, com as URLs inline, uma por vez:** `test:m91`, `test:m274`, `test:m203`, `test:m137`, `test:m101`, `test:m188`. Todas verdes, antigas e novas. Rode também `test:m272` e `test:m155` (leem as mesmas frases e não podem quebrar).

---

### Task 8: A pagar, A receber e recebimentos

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C21, C22, C26, C27, C28, C33.

**Arquivos:**
- Alterar: `EMP/financeiro/pagar/page.tsx`
- Alterar: `EMP/_components/receber-cartao-form.tsx`
- Alterar: `EMP/_components/receber-fiado-form.tsx`, `EMP/_components/receber-titulos-form.tsx`
- Alterar: `EMP/financeiro/receber/page.tsx`
- Alterar: `EMP/_components/estornar-baixa-form.tsx`

- [ ] **C21.** A leitura `sem_vencimento: true` passa a depender de `periodoDosCartoes`, não de `periodoDaLista`. O aviso: na aba Contas, o texto de hoje; na aba Pagas, `1 conta sem vencimento ficou fora do "A vencer" deste período.` ou `N contas sem vencimento ficaram fora do "A vencer" deste período.`
- [ ] **C22.** O campo "Data do recebimento" ganha `max={hojeEmBrasilia()}`.
- [ ] **C26 (Q666).** Nos dois formulários, estado `falhaContas` (liga quando a leitura das contas devolve `!res.ok`, desliga quando dá certo) e um parágrafo `role="alert"`, em `text-sm text-perigo-tinta`: "Não foi possível carregar as contas. Feche este painel e abra de novo."
- [ ] **C27.** Em `receber-fiado-form.tsx`, linha extra de transferência: com `contasDaEmpresa.length === 0`, a validação usa "Esta empresa não tem conta bancária ativa." (a frase que a primeira linha já usa) e a linha mostra essa frase num parágrafo no lugar do seletor.
- [ ] **C28 (Q663).** Mova `{abas}` para logo depois do `CabecalhoDaTela`, como no A pagar, e apague o ponto antigo. `AbasDaTela` não muda.
- [ ] **C33.** `setSaldoNegativo(null)` nos três pontos que faltam: mudar o motivo e mudar a data no estorno da baixa, e mudar a data no estorno da liquidação.
- [ ] **Rodar:** `npm run test:m290` (seção T8 verde).

---

### Task 9: Caixa, formas de pagamento e cheque

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C23, C24, C25, C30, C31.

**Arquivos:**
- Alterar: `EMP/configuracoes/_components/forma-pagamento-form.tsx`
- Alterar: `EMP/_components/extrato-da-url.tsx`
- Alterar: `EMP/caixa/page.tsx`
- Alterar: `src/lib/emporio/cheque.ts` (só a constante)
- Alterar: `EMP/_components/cheque-campos.tsx`, `EMP/_components/venda-campos-pagamento.tsx`

**Interfaces:**
- Produz: `export const CPF_DO_EMITENTE_INVALIDO = "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para o emitente do cheque."`, em `src/lib/emporio/cheque.ts`, usada também onde o texto está solto hoje.

- [ ] **C23.** Ao editar uma forma cujo `bank_account_id` não está em `contas`, o seletor ganha a opção `NOME (arquivada)`, com `forma.bank_account_name`, como o arquivo já faz com a maquininha. Na criação nada muda.
- [ ] **C24.** As duas recusas da tabela de taxas levam a parcela: `Em ${n}x, a taxa vai de 0% a 100%.` e `Em ${n}x, a taxa fixa não pode ser negativa.` Vale a primeira linha errada, de cima para baixo (`novos.fees ??=`).
- [ ] **C25.** `const voltar = `/emporio/caixa${consulta({ empresa: companyId, loja, de: q.de, ate: q.ate })}`;`
- [ ] **C30 (Review Focus 2).** Peça `company_id` no `select` de `contasDoBanco` e filtre só em `destinos`: com `empresa`, ficam as contas com `company_id === empresa` e as com `company_id === null`. Não filtre a consulta: o depósito de cheque usa a mesma leitura. A nota da tela termina em "...boletos, entregas, movimentos, transferências e os destinos do formulário de transferir." e perde a frase "Só a lista de destinos do formulário de transferir mostra todas as contas."
- [ ] **C31 (Q664).** Nos dois campos do CPF ou CNPJ do emitente: ao sair do campo com texto que `documentoDoEmitente(valor)` devolve `null`, aparece embaixo dele `CPF_DO_EMITENTE_INVALIDO`, com `role="alert"`, `aria-invalid` no campo e `text-sm text-perigo-tinta`. Some ao digitar. Campo vazio não avisa. O `field` da recusa do servidor não muda.
- [ ] **Rodar:** `npm run test:m290` (seção T9 verde).

---

### Task 10: centros de custo e Fechamentos

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T1. **Consertos:** C34, C35, C36, C40.

**Arquivos:**
- Alterar: `EMP/centros-de-custo/_components/arvore.tsx`, `EMP/centros-de-custo/page.tsx`
- Alterar: `EMP/financeiro/fechamentos/page.tsx`
- Alterar: `EMP/financeiro/fechamentos/_components/fechar-mes-form.tsx`, `EMP/financeiro/fechamentos/_components/fechar-resultado-form.tsx`

- [ ] **C34.** A página passa `usuarioId={user.id}` para `Arvore`. As duas chaves do `sessionStorage` terminam com `:` e o id. As duas gravações ficam dentro de `try { } catch { }`.
- [ ] **C35.** `desfazer` e `refazer` chamam `setTrocaDeGrupo(false)`.
- [ ] **C36 (Review Focus 5).** `const [atualizando, iniciar] = useTransition()`. No sucesso de salvar a ordem, não zere a ordem local na hora: `iniciar(() => router.refresh())`, e o efeito de `[centros]` limpa quando o dado novo chega. Na recusa, o caminho de hoje (zera e atualiza). `salvando || atualizando` trava Salvar, Desfazer, Refazer e a reordenação, e mantém o rótulo "Salvando...". Nessa espera, não mostre "A ordem mudou e ainda não foi salva...".
- [ ] **C40.** Tire `hidden sm:table-cell` do cabeçalho e da célula "Resultado". Plural por contagem, com estes textos (o resto de cada frase fica igual):
  - "1 movimento sem conciliar" / "N movimentos sem conciliar";
  - "1 cheque recebido e não compensado" / "N cheques recebidos e não compensados";
  - "1 parcela de cartão a creditar neste mês" / "N parcelas de cartão a creditar neste mês";
  - "1 despesa ainda sem subcentro (A classificar)" / "N despesas ainda sem subcentro (A classificar)";
  - "1 despesa fixa do mês ainda não paga." / "N despesas fixas do mês ainda não pagas.";
  - "1 item vendido com custo estimado." / "N itens vendidos com custo estimado.";
  - "1 perda sem custo registrado." / "N perdas sem custo registrado."
- [ ] **Rodar:** `npm run test:m290` (seção T10 verde).

---

### Task 11: campos novos nas leituras, e a documentação

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1. **Usa o banco.** **Consertos:** C32, C37, C39, C43 (parte do servidor) e C44.

**Arquivos:**
- Alterar: `src/lib/actions/emporio-financeiro.ts` (só o tipo `RecebimentoView`), `src/lib/actions/emporio-clientes.ts`
- Alterar: `src/lib/actions/emporio-centros-de-custo.ts`
- Alterar: `src/lib/actions/emporio-resultado.ts`
- Alterar: `src/lib/actions/emporio-estoque-resultado.ts`
- Alterar: `src/app/(public)/docs/api/endpoints.ts`

**Interfaces (contrato que a T12 consome):**

| leitura | campo novo | tipo | valor |
|---|---|---|---|
| recebimentos do cliente (`RecebimentoView` de `emporio-financeiro.ts`) | `reversal_must_be_whole` | `boolean`, opcional no tipo | `temEncargosOuDesconto(...)` da baixa (`src/lib/emporio/baixas.ts`); sempre preenchido nessa leitura |
| `lancamentosDoCentroAction` | `description` | `string \| null` | a descrição manual do lançamento (`emporio_manual_description`) |
| `resultadoPorLojaAction` (`ResultadoPorLojaView`) | `frozen` | `ResultadoDaLojaView["frozen"]` | a junção do `frozen` de cada loja lida, nos três ramos da action |
| parados e sem vendas (`emporio-estoque-resultado.ts`) | `base_unit` | `string` | a unidade-base do produto |

- [ ] **C32 (Review Focus 3).** O `select` da baixa passa a trazer juros, multa, outros encargos e desconto. O outro `RecebimentoView`, de `emporio-caixa.ts`, não muda.
- [ ] **C37, C39, C43.** Conforme a tabela. Nenhuma conta muda; a planilha (CSV) não muda.
- [ ] **C44 (Q667).** Em `endpoints.ts`, acrescente os campos novos às descrições e exemplos das rotas dos recebimentos do cliente, de `/api/v1/emporio/cost-centers/:id/entries`, de `/api/v1/emporio/result/stores` e da leitura de parados; e, em `/api/v1/emporio/result/break-even`, o aviso `receitas_sem_classificacao` (a T7 o cria).
- [ ] **Rodar, com as URLs inline, uma por vez:** `test:m142`, `test:m138`, `test:m179`, `test:m189`, `test:m134`, `test:docs-api`. Todas verdes.

---

### Task 12: as telas dos campos novos

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T11. **Consertos:** C32, C37, C39, C43 (parte da tela).

**Arquivos:**
- Alterar: `EMP/clientes/_components/recebimentos-do-cliente.tsx`
- Alterar: `EMP/centros-de-custo/_components/lancamentos-do-centro.tsx`
- Alterar: `EMP/_components/estatisticas-resultado.tsx`, `EMP/_components/resultado-fechado-aviso.tsx`
- Alterar: `EMP/_components/tabela-de-parados.tsx`, `src/components/emporio/impresso/relatorio-estatisticas-a4.tsx`

**Interfaces:**
- Consome: os quatro campos da tabela da T11.

- [ ] **C32.** `<EstornarBaixaForm ... soInteira={r.reversal_must_be_whole} />`. O painel já trava o valor e mostra "Esta baixa teve desconto ou encargos: só se estorna inteira."
- [ ] **C37.** Título da linha: `l.description ?? l.category ?? (o texto de hoje)`. Com descrição, a linha pequena começa pela categoria: "Conta avulsa, Despesa, Loja Centro".
- [ ] **C39.** `ResultadoFechadoAviso` passa a aceitar `r: Pick<ResultadoDaLojaView, "frozen" | "stores">`. Em `estatisticas-resultado.tsx`, depois de `{aviso}`: `<ResultadoFechadoAviso r={{ frozen: res.data.frozen, stores: res.data.lojas }} mes={mes} />`. Os textos do aviso não mudam.
- [ ] **C43.** A célula de estoque, na tela e na folha: `{numeroBr(p.quantity)} {UNIDADE_BASE_SUFIXO[p.base_unit] ?? p.base_unit}` (mapa em `EMP/_components/formato.ts`).
- [ ] **Rodar:** `npx tsc --noEmit` (a sessão principal confirma depois da onda).

---

### Depois das ondas 2 e 3 (sessão principal)

- [ ] `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run test:m290`.
- [ ] As suítes com banco tocadas, uma por vez. Depois da onda 3, as 13 suítes da T1 estão todas verdes.
- [ ] Commit por tarefa, na ordem da onda, com o `HEAD` fresco antes de cada um. Push da branch só com tudo verde.

---

### Task 13: roteiros de Compras e Notas

**Agente:** `prova-viva` (sonnet). **Depende-de:** T2, T3. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-notas-digitada.py`, `scripts/navegador/emporio-desconto-pin.py`, `scripts/navegador/emporio-notas-b1.py`, `scripts/navegador/emporio-notas-lote.py` (e o cenário de cada um, se a conferência pedir fixture)

Conferências novas, cada uma provada pela D9:

- [ ] **C03, `emporio-notas-digitada`:** no painel da nota impressa, no computador, o rótulo "Outras despesas (R$)" tem a mesma altura do rótulo "Frete (R$)".
- [ ] **C02, `emporio-desconto-pin`:** com a leitura dos gestores devolvendo lista vazia (a técnica do passo 6b), o botão de enviar está desativado e o aviso "Nenhum gestor desta loja tem PIN cadastrado" está na tela.
- [ ] **C04, `emporio-notas-b1`:** o `box-shadow` do selo "Assinatura não oficial" não é `none`; o do selo "Pendente" é.
- [ ] **C06, `emporio-notas-lote`:** parar no meio do aceite em lote mostra "Aceite parado." com o número que falta.
- [ ] **C07, `emporio-notas-lote`:** dois arquivos que não são XML preenchem o parágrafo `aria-live` com "Importação terminada:"; um arquivo só com 401 simulado mostra "Sua sessão expirou. Entre de novo e envie o arquivo." no rodapé.
- [ ] **Review Focus 1, `emporio-notas-lote`:** com 429 sem corpo simulado, a linha fica esperando (não vira recusada) e "Parar" interrompe.
- [ ] **Fechar:** os quatro roteiros verdes do começo ao fim, um por vez. Encerrar o Chrome de testes e o `next dev`. Relatar, por roteiro, a rodada vermelha e a verde.

---

### Task 14: roteiros de Produtos, Vender e cadastros

**Agente:** `prova-viva` (sonnet). **Depende-de:** T4, T5, T6. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-produto-por-loja.py`, `scripts/navegador/emporio-orcamento.py`, `scripts/navegador/emporio-clientes.py`, `scripts/navegador/emporio-fornecedor-ficha.py`, `scripts/navegador/emporio-romaneio.py` (e os cenários, se preciso)

- [ ] **C09, `emporio-produto-por-loja`:** usuário preso a uma loja onde nenhum produto vale: Etiquetas diz "Nenhum produto para etiquetar" e não contém "Defina o preço".
- [ ] **C10:** no Vender, 8 dígitos do meio do código de um produto de outra loja mostram "com esse código" e não "com esse nome".
- [ ] **C11:** lote com um produto que muda, um recusado e um já igual mostra as três contas, com "1 produto já estava assim."
- [ ] **C45 (Review Focus 4):** em Produtos, escolher a loja sem tocar em "Buscar" e trocar o "por página": o endereço sai com `loja=` e com o `por_pagina=` escolhido. Em Estoque, trocar o "por página" continua mudando o endereço.
- [ ] **C12, `emporio-orcamento`:** salvar o orçamento e tocar em "Venda": o quadro "salvo, válido até" some. Abrir por `?orcamento=`, tirar o orçamento e vender: o endereço fica `/emporio/vender`.
- [ ] **C13:** buscar um nome em Orçamentos, voltar no navegador: a caixa fica igual ao `q` do endereço (vazia).
- [ ] **C15:** uma venda sem vendedor mostra "Registrada por" na ficha e na linha da lista.
- [ ] **C14, `emporio-clientes` e `emporio-fornecedor-ficha`:** buscar, voltar no navegador: a caixa fica igual ao `q` do endereço. A caixa "Mostrar arquivados" tem área de toque de pelo menos 44 px de altura.
- [ ] **C16, `emporio-fornecedor-ficha`:** com uma loja no topo e conta em aberto de outra loja, a ficha mostra "Este total soma todas as lojas."; com todas as lojas no topo, não mostra.
- [ ] **C17, `emporio-romaneio`:** no painel Mudar, antes de salvar, o quadro amarelo tem a frase e o botão; depois de salvar sem CPF, a frase aparece exatamente uma vez no painel e o botão "Completar cadastro" continua.
- [ ] **C18, `emporio-romaneio`:** com nome de loja longo e sem espaços, o conteúdo do A4 não passa da largura da folha (`scrollWidth` igual a `clientWidth`).
- [ ] **Fechar:** os cinco roteiros verdes do começo ao fim, um por vez. Encerrar o Chrome de testes e o `next dev`. Relatar as rodadas.

---

### Task 15: roteiros do dinheiro

**Agente:** `prova-viva` (sonnet). **Depende-de:** T8, T9, T12. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-a-pagar-cartoes.py`, `emporio-recebido-com-taxa.py`, `emporio-formas-de-pagamento.py`, `emporio-ajustes-financeiro.py`, `emporio-contas-por-loja.py`, `emporio-abas-pagas.py`, `emporio-tesouraria.py`, `emporio-cheques.py`, `emporio-estorno.py` (todos em `scripts/navegador/`, e os cenários, se preciso)

- [ ] **C21, `emporio-a-pagar-cartoes`:** em `?aba=pagas` com `de` e `ate` e uma conta sem vencimento, o aviso `fora do "A vencer" deste período.` aparece; na aba Contas, o texto antigo continua.
- [ ] **C22, `emporio-recebido-com-taxa`:** o campo de data do painel tem `max` igual a hoje.
- [ ] **C23, `emporio-formas-de-pagamento`:** forma com conta arquivada abre o painel com "(arquivada)" no seletor da conta.
- [ ] **C24:** com 150 na taxa de 3x, a mensagem começa com "Em 3x".
- [ ] **C25, `emporio-ajustes-financeiro`:** abrindo o extrato com `loja`, `de` e `ate`, o link "Voltar ao Caixa" leva os três.
- [ ] **C26, `emporio-contas-por-loja`:** com a leitura das contas falhando (interceptada no navegador), o aviso "Não foi possível carregar as contas." aparece no painel do fiado e no painel por título.
- [ ] **C27:** empresa sem conta ativa: a linha extra em transferência mostra "Esta empresa não tem conta bancária ativa."
- [ ] **C28, `emporio-abas-pagas`:** em 360 px, a aba "Recebidas" do A receber está à vista sem rolar (a função `aba_a_vista` do roteiro), e as abas vêm antes dos cartões.
- [ ] **C30 (Review Focus 2), `emporio-tesouraria`:** com a empresa A escolhida, as opções de "Para" não contêm a conta da empresa B e contêm a conta sem empresa; o painel de depósito de cheque continua listando as contas de antes.
- [ ] **C31, `emporio-cheques`:** CPF com dígito errado, ao sair do campo, mostra a frase embaixo dele, no balcão e no receber; CPF certo e campo vazio não mostram; digitar de novo apaga.
- [ ] **C32 (Review Focus 3), `emporio-estorno`:** na ficha do cliente, a baixa com desconto abre com o "Valor a estornar" só para leitura e a frase; a baixa simples abre com o valor editável.
- [ ] **C33:** com o aviso de saldo negativo aberto, mudar a data apaga o aviso e o botão volta a "Estornar".
- [ ] **Fechar:** os nove roteiros verdes do começo ao fim, um por vez. Encerrar o Chrome de testes e o `next dev`. Relatar as rodadas.

---

### Task 16: roteiros de centros, fechamento e estatísticas

**Agente:** `prova-viva` (sonnet). **Depende-de:** T7, T10, T12. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: `scripts/navegador/emporio-centros-de-custo.py`, `emporio-fechamento.py`, `emporio-equilibrio-estoque.py`, `emporio-pagar-gerencia.py` (todos em `scripts/navegador/`, e os cenários, se preciso)

- [ ] **C34, `emporio-centros-de-custo`:** depois de pesquisar, a chave gravada no `sessionStorage` termina com o id do usuário.
- [ ] **C35:** mover num grupo, tentar mover em outro, clicar em Desfazer: o aviso de troca de grupo some.
- [ ] **C36:** depois de "Salvar ordem", a primeira linha do grupo nunca volta a ser a antiga (observar a lista até o botão desligar).
- [ ] **C37:** nos lançamentos de um subcentro, a linha da conta avulsa traz a descrição digitada no título.
- [ ] **C39, `emporio-fechamento`:** um Gestor de parte das lojas vê o aviso de resultado fechado em Estatísticas depois do fechamento.
- [ ] **C40:** em 390 px a célula "Resultado" é visível e a página segue sem rolar de lado; o painel com uma pendência diz "1 movimento sem conciliar".
- [ ] **C42, `emporio-equilibrio-estoque`:** com receita sem classificação no mês, a aba Equilíbrio mostra o aviso com o valor.
- [ ] **C43:** a célula de estoque de um produto parado termina com a unidade, na tela e na folha.
- [ ] **C20, `emporio-pagar-gerencia`:** a data esperada na frase do saldo segue a regra da Q662 (ano só quando o dia é de outro ano), para o roteiro não reprovar na virada do ano. Aqui não há rodada vermelha: a prova é rodar verde hoje e ler o cálculo.
- [ ] **Fechar:** os quatro roteiros verdes do começo ao fim, um por vez. Encerrar o Chrome de testes e o `next dev`. Relatar as rodadas.

---

### Task 17: figuras do Manual do A receber

**Agente:** `prova-viva` (sonnet). **Depende-de:** T15. **Usa o banco e o navegador.**

**Arquivos:**
- Alterar: PNGs em `public/manual/emporio/` das figuras refeitas
- Alterar: `scripts/navegador/manual-emporio.py` só se uma bolinha ou recorte sair do lugar com as abas no alto

- [ ] **Passo 1:** das figuras tiradas em `/emporio/financeiro/receber` (`financeiro-cobranca`, `receber-por-titulo`, `receber-titulos-marcados`, `juros-e-multa-receber`, `receber-lote`, `conta-a-receber-nova`, `prever-titulo`), abra o PNG atual de cada uma e liste as que mostram as abas ou a área que mudou de ordem.
- [ ] **Passo 2:** refaça só essas, uma por vez, com `FIGURAS=<id>` no roteiro `manual-emporio`. Reverta com `git checkout` todo PNG que mudar sem ser o da figura pedida.
- [ ] **Passo 3:** olhe cada PNG novo: as abas logo abaixo do título, as bolinhas em cima do que apontam, no computador e no celular.
- [ ] **Passo 4:** relate as figuras refeitas e as que ficaram como estavam, com o motivo.

---

### Task 18: juiz

**Agente:** `prova-juiz` (sonnet). **Depende-de:** T17.

Recebe só a spec, este plano e o range (do commit deste plano até o `HEAD`). Não recebe relato de quem implementou, e não toma mensagem de commit como verdade.

Rubrica:

1. Cada um dos 43 consertos (C01 a C45, menos os que a seção 6 da spec tirou) está no código como a spec descreve, com o texto exato.
2. Nenhuma regra mudou: nenhum `code`, `status` ou `field` de recusa trocado; nenhum arquivo em `prisma/`; nenhuma rota nova; nenhum primitivo de `src/components/ui/` tocado.
3. Os campos novos da API são só adição, e estão em `endpoints.ts`.
4. Os cinco itens do Review Focus: os quatro com teste têm o teste, e o quinto (recusa ao salvar a ordem) está certo no código.
5. O que a Q668 tirou não entrou: "sc" continua "sc"; o `field` do campo "Para" e o do desfazer antecipação não mudaram; `DATA_HORA` não foi mexido.
6. Cada conferência nova de suíte discrimina: falha sem o conserto (o juiz escolhe cinco, desfaz o conserto numa cópia de trabalho limpa e roda).
7. Texto novo que repete um caso já existente usa a mesma frase do sistema (C26, C27, C31, C32).

- [ ] Despachar, conferir os números do veredito antes de aceitar ou contestar, e confirmar com `git status` que o juiz não escreveu nada.

---

### Task 19: fecho (sessão principal)

- [ ] `npm run textos-defasados`; corrigir roteiro ou suíte que ainda espere texto apagado.
- [ ] `npx tsc --noEmit`, `npm run lint`, `npm run check`.
- [ ] A suíte inteira, nas quatro cópias do banco local.
- [ ] Os 106 roteiros do Empório, em pistas. Vermelho que não seja desta entrega entra no relatório com a causa.
- [ ] Baixa em `docs/agents/dividas.md`: saem os itens fechados (C01 a C45), o reenvio com aceite e a "recusa genérica" do Balcão. Em `docs/agents/limites-aceitos.md` entram os três da Q668: a falha ao listar as formas, o campo "Para" entre empresas e o `field` `id` do desfazer antecipação. A pergunta do "40 sc" fica em `dividas.md`, marcada como decisão do usuário.
- [ ] Handoff (`docs/agents/current-handoff.md`): estado, commits, o que foi provado e o olho humano que fica (celular de verdade e tema escuro).
- [ ] Relatório ao usuário e pedido de autorização para o merge e o push na `main`. Sem migração.
