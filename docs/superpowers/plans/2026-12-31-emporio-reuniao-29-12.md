# Empório: Caixa e Vender depois da reunião de 29/12. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o Caixa abre numa loja e mostra menos coisa, a sangria e o malote entram na hora (salvo na loja que pedir confirmação) e a sangria errada se desfaz, um formulário só tira dinheiro da gaveta, a conta bancária diz em quais lojas aparece, as categorias de produto ganham cadastro, o cliente é editado de dentro da venda, e o grupo "Dinheiro" do menu vira "Financeiro".

**Architecture:** uma migração só, com uma tabela nova (`EmporioBankAccountStore`) e cinco colunas nulas ou com padrão, sem preencher linha existente. A regra de confirmação de hoje fica inteira atrás de uma chave por loja; desligada, a sangria nasce confirmada e grava a entrada no destino na mesma transação. Desfazer grava movimentos inversos, nunca apaga. A loja escolhida no Caixa é um parâmetro de URL que as leituras que já aceitam loja passam a receber. Três rotas novas; o resto muda dentro de actions que já existem. As tarefas de servidor rodam em paralelo, cada uma na sua cópia do banco.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 7, PostgreSQL 17. Suítes em `scripts/mNNN-*.test.ts` (tsx). Roteiros de navegador em `scripts/navegador/*.py`.

**Spec:** `docs/superpowers/specs/2026-12-31-emporio-reuniao-29-12-design.md` (Q694 a Q703). O plano argumenta a partir dela: quem executa lê os dois. Em conflito, a spec vence.

## Global Constraints

- As 8 invariantes do `CLAUDE.md`. Nunca travessão. Nunca conteúdo com escape por heredoc (use Edit e Write).
- **Merge, push na `main`, deploy, ensaio e migração em produção só com autorização do usuário na conversa, a cada vez.** Nenhum subagente recebe essa autorização. Subagente não commita: a sessão principal commita, uma tarefa por vez, com o `HEAD` fresco.
- **Migração antes do push (invariante 3).** Só a Task 1 toca `prisma/`. Ela aplica a migração no Docker local, com a URL inline. O Neon é do fecho (Task 18), pela sessão principal, com autorização.
- **Nada do que já foi gravado muda (Q695).** Nenhum `UPDATE` na migração. A entrega que já estava aguardando continua aguardando e confirmável, com a chave ligada ou não. Código antigo funciona com a tabela e as colunas novas (num rollback, não apague nada).
- **O saldo nunca é gravado (invariante 2).** Desfazer a sangria grava movimentos inversos (`reverses_movement_id`); nada é apagado nem editado, salvo o carimbo `undone_at` e `undone_by_user_id` na entrega.
- **A conta por loja é só visão (Q698).** Não muda para onde vai o dinheiro de uma venda, nem quais formas de pagamento a loja aceita, nem as contas que a sangria oferece. Quem se pegar mexendo em `ACT/emporio-vendas.ts`, `ACT/emporio-formas-pagamento.ts` ou em `listarContasDaLojaAction` saiu do plano: pare e relate.
- **As duas operações da gaveta continuam as de hoje (Q696).** `sangriaAction` e `transferirEntreGavetasAction` não se fundem; as rotas `withdrawals`, `drawer-transfers` e `drawer-targets` continuam. Só a tela junta.
- **Três rotas novas, e só elas:** `POST /api/v1/emporio/cash/handovers/[id]/undo`; `GET` e `POST /api/v1/emporio/product-categories`; `PATCH /api/v1/emporio/product-categories/[id]`. A rota `GET /api/v1/product-categories` (da fazenda) não muda. Nenhum primitivo de `src/components/ui/`.
- **Contrato:** campo só entra. Nenhum campo sai nem troca de nome. `EntregaView.status` ganha o valor `"undone"` (aditivo, D6). `code`, `status` e `field` das recusas que já existem ficam como estão.
- **Endereço das telas e slug do Manual não mudam (Q694).** Só rótulos.
- **Textos entre aspas neste plano e na spec são para usar como estão.** As suítes e os roteiros procuram por eles.
- `EMP` é `src/app/(dashboard)/emporio`; `CMP` é `EMP/_components`; `ACT` é `src/lib/actions`; `API` é `src/app/api/v1/emporio`; `MAN` é `src/app/(dashboard)/manual/_conteudo`.
- Banco sempre local, com as duas URLs inline. A tarefa que usa banco recebe o nome do banco dela (D1); `tibe_dev` fica com a sessão principal e com os roteiros.
- Repositório público: nenhum dado real da cliente em código, teste ou documento. Fixture nova usa nomes inventados.
- Branch de trabalho: `emporio-reuniao-29-12`.
- Comentário de código: até três linhas, só o que o código não mostra, com o código da decisão (Q694 a Q703).
- Modelos: implementação, suíte, roteiro, revisão e juiz em Sonnet; exploração em Haiku.
- Toda action de escrita do Empório tem `registrarNoHistorico`; a de dinheiro tem a guarda do período ou `escritaComDataDeHoje` (o `npm run check` reprova sem isso).
- Roteiro de navegador: um por vez, em janela visível, no Chrome de testes. Ao terminar a tarefa, encerrar o Chrome de testes e o `next dev`. Nunca usar o Chrome do usuário.
- **Dias 01 a 03 do mês:** suíte ou roteiro que reprove por data tem a causa medida antes de qualquer conserto (o `emporio-informacao-amarrada` reprova no dia 01 sem defeito).

## Decisões deste plano, onde a spec não desceu ao detalhe

- **D1, um banco por tarefa de servidor.** Depois da Task 1, a sessão principal cria `tibe_r_1` a `tibe_r_4` por dump e restore do `tibe_dev` já migrado, com Redis nos índices 11 a 14. Suítes: `tibe_r_1`. Sangria: `tibe_r_2`. Conta por loja: `tibe_r_3`. Loja principal e, na onda seguinte, categorias: `tibe_r_4`. As cópias são apagadas no fecho.
- **D2, a migração.** Pasta `prisma/migrations/<timestamp>_emporio_reuniao_29_12/`. Gerada por `migrate diff` com a URL do Docker inline. As duas linhas de `DROP INDEX` dos índices parciais (`WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`) saem do SQL. O que entra:
  - `Establishment.handover_confirmation_required Boolean @default(false)`;
  - `EmporioSettings.main_establishment_id String?`, com relação para `Establishment` (`onDelete: SetNull`);
  - `CashHandover.undone_at DateTime?` e `CashHandover.undone_by_user_id String?`;
  - `ProductCategory.origin_name String?`;
  - model `EmporioBankAccountStore { id, tenant_id, bank_account_id, establishment_id, created_at }`, `@@unique([bank_account_id, establishment_id])`, `@@index([tenant_id])`, `@@index([establishment_id])`, as três relações com `onDelete: Cascade`, relação inversa `stores` em `BankAccount`. Entra em `TENANT_SCOPED_MODELS` (`src/lib/prisma.ts`).
- **D3, a chave da loja (Q695).** `EstablishmentInput` e `EstablishmentView` ganham `handover_confirmation_required: boolean`. Muda quem tem `gestor_da_loja` na loja (o Financeiro, que só edita área e funcionários, não). A diferença entra no Histórico de `estabelecimento.editar`. No formulário da loja: caixa de marcar "Pedir confirmação de quem recebe o dinheiro", com a dica "Desligado, a sangria e o malote entram na hora com a gerência ou na conta. Ligado, ficam aguardando até alguém confirmar o valor recebido."
- **D4, a sangria e o malote que entram na hora (Q695).** A chave é lida dentro da transação. Desligada: a entrega nasce com `confirmed_at` igual ao instante da criação, `confirmed_by_user_id` de quem fez, `received_amount` igual ao valor, `difference` zero e `confirm_operation_key` nula; a mesma transação grava a entrada no destino, igual à que `confirmarEntregaAction` grava hoje (gerência: `manager_establishment_id`, origem `entrega_gerencia`; conta: `bank_account_id`, origem `sangria`). Vale para `sangriaAction` e para o malote de `encerrarTurnoAction`. O resumo do Histórico ganha o fim ", que entrou na hora". Ligada: nada muda.
- **D5, desfazer (Q703).** Action `desfazerSangriaAction(db, ator, handoverId)` em `ACT/emporio-turno.ts`; rota `POST cash/handovers/[id]/undo`, sem corpo. Porta: `vendedor_da_loja` na loja da entrega; depois, quem fez (`created_by_user_id`) ou quem tem `gestor_da_loja` nela. `escritaComDataDeHoje()`. Numa transação serializável, com `updateMany` de `undone_at: null`:
  - a gaveta recebe uma `entrada` (origem `sangria`, `cash_register_id` e `cash_session_id` do turno, `cash_handover_id`, `reverses_movement_id` da saída original);
  - se a entrega estava confirmada, o destino recebe uma `saida` com a mesma origem e o mesmo lugar da entrada dela, e `reverses_movement_id` dela;
  - os dois movimentos levam `notes` "Sangria desfeita" (com as notas da sangria depois de dois pontos, se houver): é o que o extrato mostra, sem mexer em `descricaoDoMovimento`;
  - Histórico `caixa.desfazer_sangria` ("Desfez uma sangria").

  Recusas, sem gravar nada: 404 `NOT_FOUND` (loja fora do alcance); 403 `FORBIDDEN` (não fez nem é Gestor); 409 `NAO_E_SANGRIA` "Só a sangria pode ser desfeita. O malote do fechamento não."; a recusa de turno encerrado que o arquivo já tem; 409 `SANGRIA_COM_DIFERENCA` "Esta sangria foi confirmada com valor diferente e não pode ser desfeita."; 409 `SEM_SALDO_NO_DESTINO` "O dinheiro desta sangria já saiu do destino: não dá para desfazer."; 409 `MOVIMENTO_CONCILIADO` "A entrada desta sangria na conta já foi conciliada com o extrato: desfaça a conciliação antes." Desfazer de novo a mesma entrega devolve a entrega desfeita com `replayed: true`, sem novo movimento.
- **D6, o que a entrega passa a dizer.** `EntregaView` ganha `undone_at`, `undone_by_user_id`, `session_open: boolean` (o turno dela está aberto) e `auto_confirmed: boolean` (confirmada sem chave de confirmação). `status` passa a `"pending" | "confirmed" | "undone"`; desfeita vence as outras. `listarEntregasAction` com `status=pending` não traz desfeita. `confirmarEntregaAction` recusa a desfeita: 409 `ENTREGA_DESFEITA` "Esta sangria foi desfeita: não há o que confirmar."
- **D7, o relatório do turno fecha.** Em `ACT/emporio-relatorio-turno.ts`: `sangrias` deixa de listar a desfeita; campo novo `sangrias_desfeitas: { em: string; valor: number }[]`; em `COM_LINHA`, `sangria` passa a `"ambas"`. O esperado continua sendo a soma dos movimentos, e os dois movimentos da desfeita se anulam.
- **D8, a loja do Caixa (Q697).** `EmporioSettingsView` ganha `main_establishment_id`, `main_establishment_name` e `main_establishment_archived`. `PATCH settings` aceita `main_establishment_id` (texto ou nulo), sozinho, sem mexer nos outros campos; loja inexistente, de outro tenant ou arquivada: 422 `VALIDATION_ERROR`, campo `main_establishment_id`, "Escolha uma loja ativa." Função pura em `src/lib/emporio/dinheiro-telas.ts`:
  `lojaDoCaixa(daUrl: string | undefined, visiveis: { id: string }[], principal: string | null): string`. Devolve o id da loja ou `""` (todas). Regra: `"todas"` devolve `""`; id que está em `visiveis` devolve o id; sem valor válido: uma loja visível só devolve essa; senão a principal, se estiver em `visiveis`; senão `""`. `visiveis` já vem cortado pela empresa da URL e sem arquivadas. `enderecoDoCaixa` passa a levar `loja` adiante.
- **D9, o seletor.** `LojaFiltro` sobe do `CaixaPosicoes` para o alto da página do Caixa, logo abaixo do filtro de empresa, e ganha a prop `valorDeTodas?: string`: no Caixa, escolher "Todas as lojas" grava `loja=todas` na URL (a ausência passou a significar "a loja padrão"). Abas, paginação e ordenação do Caixa preservam `loja`.
- **D10, o que a loja escolhida filtra (Q697).** Com loja: `lerCaixaAction`, `listarBoletosAction`, `listarEntregasAction` e `lerResumoHojeAction` recebem `establishment_id` (todas já aceitam); `listarContasAction` e `listarTransferenciasAction` ganham `establishment_id?`. Em `lerCaixaAction` com loja: `accounts` traz só as contas que valem para ela (D11), e `movements` traz a gaveta e a gerência da loja mais as contas marcadas só para ela. `listarTransferenciasAction` com loja traz a transferência com uma ponta na gaveta ou na gerência da loja, ou numa conta que vale para ela. `lerResumoHojeAction` com loja traz só as contas que valem para ela. O formulário "Transferir dinheiro" não é filtrado. `CaixaView.drawers[]` ganha `handover_confirmation_required`.
- **D11, a conta e as lojas dela (Q698).** Arquivo novo `src/lib/emporio/lojas-da-conta.ts`, no molde de `src/lib/emporio/lojas-do-produto.ts`:
  - `contaValeNaLojaWhere(lojaId: string)`: filtro Prisma, conta sem linha ou com linha da loja;
  - `lerLojasDasContas(c: unknown, contaIds?: string[]): Promise<Map<string, Set<string>>>` (conta ausente do mapa vale em todas);
  - `contasSoDaLoja(c: unknown, lojaId: string): Promise<Set<string>>` (ativas, com exatamente uma linha, a desta loja);
  - `gravarLojasDaConta(tx: unknown, contaId: string, storeIds: string[] | null): Promise<void>` (apaga e regrava; nulo apaga tudo).

  `criarContaAction` e `editarContaAction` aceitam `store_ids?: string[] | null`: ausente não mexe; nulo é "todas"; lista vazia: 422, campo `store_ids`, "Marque pelo menos uma loja, ou escolha Todas as lojas."; loja arquivada, inexistente ou de outra empresa, conferida contra a empresa que a conta terá depois da edição: 422, campo `store_ids`, "Só dá para marcar loja ativa da empresa desta conta." Trocar a empresa da conta sem mandar lojas novas cai na mesma recusa. `ContaView` ganha `all_stores: boolean` e `stores: { id: string; name: string }[]`. O resumo do Histórico de `conta_bancaria.criar` e `.editar` cita as lojas. A porta é a de hoje (`conta` ou `dinheiro`).
- **D12, a projeção e a posição por loja (Q699).** Com loja, `lerPosicoes` e `lerFontesDoFluxo` recebem `comContas: true` e o conjunto de `contasSoDaLoja` quando ele não é vazio (em `ACT/emporio-projecao.ts`, perto das linhas 285 e 288, e em `lerPosicaoPorLugarAction`, `ACT/emporio-relatorios-financeiro.ts`, perto da 401). A nota: sem conta só da loja, `NOTA_CONTA` como hoje; com conta só da loja e outras contas ativas fora dela, a nota nova "Só as contas marcadas apenas para esta loja entram aqui. As outras são da rede e entram em Todas as lojas."; se todas as contas ativas do recorte são só desta loja, nenhuma nota.
- **D13, a tela do Caixa (Q695, Q696, Q703).**
  - Formulário "Sangria": descrição "Tire dinheiro do caixa e leve à gerência, ao banco ou a outra gaveta." O campo "Para onde vai" lista "Gerência da loja", as contas (como hoje) e uma opção por gaveta aberta, "Outra gaveta: Caixa {n}, {loja}", lida de `drawer-targets` ao abrir. Sem gaveta aberta, uma opção desligada: "Outra gaveta: nenhuma com o turno aberto". Gaveta escolhida: `POST drawer-transfers`; senão `POST withdrawals`. A recusa de `to_session_id` aparece no mesmo campo. `CMP/passar-gaveta-form.tsx` e o botão dele saem.
  - Aviso depois de gravar: "Sangria de {valor} feita." quando a resposta vem confirmada; "Sangria de {valor} feita. Aguarda confirmação." quando vem pendente; para a gaveta, o aviso que o formulário antigo dava.
  - No cartão de cada caixa com turno aberto, a lista "Sangrias deste turno" (valor, destino, hora, e o selo "Entrou na hora", "Aguardando", "Confirmada" ou "Desfeita"). O botão "Desfazer" aparece quando a entrega é sangria, não está desfeita, `session_open` é verdadeiro, `difference` é nula ou zero, e quem vê fez a sangria ou é Gestor da loja. Confirmação: "Desfazer a sangria de {valor}? O dinheiro volta para a gaveta do {caixa}." Aviso: "Sangria desfeita. {valor} de volta na gaveta."
  - A seção "Aguardando o gerente" (ou "Aguardando confirmação") só aparece com entrega aguardando. Com loja escolhida e entrega aguardando em outra loja que a pessoa pode confirmar: a linha "Há {n} entrega(s) aguardando em outras lojas." com o link "Ver todas as lojas".
  - O texto do encerramento que diz que o malote aguarda confirmação só aparece na loja com a chave ligada.
  - A impressão do relatório do turno mostra as sangrias desfeitas em linha própria, fora da soma.
- **D14, o cadastro da conta (Q698).** No `CMP/conta-form.tsx`, campo "Lojas desta conta" com "Todas as lojas" e "Só estas", reaproveitando `CMP/lojas-do-produto-campo.tsx` (que ganha uma prop para o `aria-label`). Só lista loja da empresa escolhida no formulário. Dica: "Em Todas as lojas, uma loja nova entra sozinha. Isto só muda onde a conta aparece: não muda para onde vai o dinheiro das vendas."
- **D15, a loja principal na tela (Q697).** Em Configurações, no alto da seção "Cabeçalho das lojas", um formulário pequeno: campo "Loja principal" com "Nenhuma" e as lojas ativas; dica "É a loja em que o Caixa abre para quem enxerga mais de uma loja." Com a principal arquivada: "A loja principal está arquivada e deixou de valer: escolha outra." Só para quem altera as Configurações hoje.
- **D16, categorias (Q700).** Arquivo novo `ACT/emporio-categorias.ts`, no molde de `ACT/emporio-segmentos.ts`:
  - `listarCategoriasAction(db, ator, opts?: { incluir_arquivadas?: boolean }): Promise<ActionResult<CategoriaView[]>>`;
  - `criarCategoriaAction(db, ator, input: { name: string })`;
  - `editarCategoriaAction(db, ator, id: string, input: { name?: string; archived?: boolean })`;
  - `CategoriaView = { id: string; name: string; archived: boolean; products_count: number; system: boolean }` (`system`: é a categoria de máquinas).

  Porta das três: `exigirUma(db, ator, ["chave:cadastrar_produto", "entrada_fiscal"], "mexer nas categorias")`. Nome: sem espaços nas pontas, de 1 a 60 caracteres ("Informe o nome da categoria." e "O nome vai até 60 caracteres.", 422, campo `name`). Repetição, sem diferenciar maiúscula, contando arquivadas, 409 `CATEGORIA_REPETIDA`, campo `name`: com outra ativa, "Já existe uma categoria com esse nome."; com outra arquivada, "Já existe uma categoria arquivada com esse nome. Reative a que existe."; com o `origin_name` de outra, "Esse era o nome de origem da categoria {nome atual}. Escolha outro nome." Na primeira vez que uma categoria é renomeada, `origin_name` recebe o nome antigo; depois não muda mais. Arquivar a de máquinas: 409 `CATEGORIA_DE_SISTEMA`, campo `archived`, "A Gestão de Máquinas grava nesta categoria: ela pode ser renomeada, mas não arquivada." Histórico: `categoria.criar` ("Criou uma categoria"), `categoria.editar` ("Renomeou uma categoria"), `categoria.arquivar` ("Arquivou uma categoria"), `categoria.reativar` ("Reativou uma categoria").
- **D17, o nome antigo não volta (Q700).** `ensureProductCategories` (`ACT/products.ts`) passa a considerar existente o nome que está em `name` ou em `origin_name`. `categoriaDeMaquinas` (`ACT/emporio-maquinas-usadas.ts`) acha pelo `origin_name` primeiro e pelo `name` depois. A categoria de máquinas é a que tem um dos dois igual a "Máquinas usadas".
- **D18, a tela de categorias.** Página `EMP/produtos/categorias/page.tsx`, no molde de `EMP/produtos/segmentos/page.tsx`: título "Categorias" no cabeçalho padrão, a frase "As categorias valem para a conta inteira: são as mesmas do Estoque da fazenda e da Lista de compra.", botão "Nova categoria", e por linha "Renomear", "Arquivar" ou "Reativar", com o selo "Arquivada". Arquivar pede confirmação: "Arquivar {nome}? Ela some das escolhas. Os {n} produtos que a usam continuam com ela." Em Produtos, o botão "Categorias" ao lado de "Segmentos", para quem passa na porta da D16. No cadastro e na edição do produto, a lista de categorias traz as ativas e a do próprio produto, mesmo arquivada, com "(arquivada)" depois do nome.
- **D19, editar o cliente na venda (Q701, Q702).** `ClienteForm` ganha o modo `"editar"`: como o `"completar"` (carrega pelo `contatoId` e faz `PATCH`), com o título "Editar cliente" e o botão "Salvar cliente". Em `EscolherCliente`, o botão "Editar" (`aria-label` "Editar cliente") fica ao lado de "Trocar"; com `travado`, fica ao lado de "Cliente do orçamento". Não aparece para o Consumidor final nem quando `permitirCadastro` é falso. Ao salvar, chama o mesmo `onEscolher` do "Completar cadastro". A venda mantém itens, pagamentos, vendedor e a escolha do endereço; a lista de endereços de entrega é lida de novo para mostrar o cadastro atualizado.
- **D20, "Financeiro" (Q694).** Muda o rótulo do grupo em `src/lib/emporio/menu.ts`, as migalhas das telas do grupo, os dois cartões das Estatísticas, o Manual e os roteiros e suítes que citam o grupo. O item "Dinheiro" como forma de pagamento não muda em lugar nenhum.
- **D21, as suítes que já existem.** As que supõem a entrega aguardando ligam a chave na loja da fixture (`handover_confirmation_required: true`); nenhuma expectativa delas muda. Os cenários de roteiro fazem o mesmo.
- **D22, `endpoints.ts` numa tarefa só** (Task 12). `npm run test:docs-api` só fica verde depois dela.
- **D23, prova nos dois sentidos.** Toda suíte nova é vista vermelha antes do conserto. Suítes novas, todas com banco: `m297` (sangria e malote na hora), `m298` (desfazer a sangria), `m299` (conta por loja, Caixa por loja, loja principal, projeção), `m300` (categorias).
- **D24, o que fica de fora vai para a dívida 5.87:** acesso por pessoa, tela simplificada do caixa, quem paga conta com a gaveta, desfazer o malote e a passagem entre gavetas, apagar categoria, e a loja principal por pessoa.

## Review Focus

O que a spec implica e nenhuma tarefa prova sozinha. Cada linha tem dono.

1. **Entrega antiga aguardando, depois do deploy.** Criada com a regra antiga, numa loja agora com a chave desligada: aparece em "Aguardando", é confirmada com o valor certo, e pode ser desfeita com o turno aberto (T2 na `m297` e na `m298`).
2. **Corrida.** Duas sangrias ao mesmo tempo com saldo para uma só: uma entra, a outra é recusada, e a gerência sobe uma vez. Dois "Desfazer" ao mesmo tempo: um par de movimentos inversos só (T2 na `m297` e na `m298`).
3. **O destino já gastou.** A gerência transferiu ou a conta pagou depois da sangria: desfazer é recusado, saldos e extrato intactos; e o relatório do turno fecha com uma sangria feita, outra desfeita e uma pendente (T2 na `m298`).
4. **Loja da URL torta.** `?loja=` de loja inexistente, arquivada, de outra empresa ou que a pessoa não enxerga; loja principal arquivada ou fora do alcance: o Caixa abre sem erro, no que a regra da D8 mandar (T2 na `m299`, T15 no roteiro).
5. **A conta não se perde.** Conta marcada só para lojas que foram arquivadas: continua em "Todas as lojas" e editável; e a venda no cartão de outra loja continua caindo numa conta marcada para uma loja só (T2 na `m299`).
6. **Categoria arquivada em uso.** Editar e salvar um produto com categoria arquivada não perde a categoria; abrir Produtos, Estoque e Lista de compra não recria a renomeada nem a arquivada (T2 na `m300`, T16 no roteiro).
7. **Papel.** Quem só opera o próprio turno não desfaz sangria alheia; o Vendedor sem a chave de produto recebe 403 nas categorias; o Financeiro não liga a chave da loja (T2 na `m298`, na `m300` e na `m297`).

## Ondas

| onda | tarefa | agente | banco |
|---|---|---|---|
| 1 | T1 schema e migração | servidor-dados | `tibe_dev` |
| 2 | T2 suítes da spec | prova-suite | `tibe_r_1` |
| 3 | T3 sangria na hora e desfazer (servidor) | servidor-acao | `tibe_r_2` |
| 3 | T4 conta por loja e Caixa por loja (servidor) | servidor-acao | `tibe_r_3` |
| 3 | T5 loja principal (servidor) | servidor-acao | `tibe_r_4` |
| 3 | T6 menu "Financeiro"; T7 cliente editado na venda | tela-pagina | não |
| 4 | T8 categorias (servidor) | servidor-acao | `tibe_r_4` |
| 4 | T9 tela do Caixa; T10 telas da loja e das Configurações | tela-pagina | não |
| 5 | T11 tela de categorias; T12 documentação da API | tela-pagina; servidor-acao | não |
| 6 | T13 Manual; T14 catracas | tela-pagina; prova-suite | não |
| 7 | T15 roteiros do Caixa | prova-viva | `tibe_dev` |
| 8 | T16 roteiros novos e figuras | prova-viva | `tibe_dev` |
| 9 | T17 juiz | prova-juiz | não |
| 10 | T18 fecho | sessão principal | todos |

T3 e T8 mexem em `src/lib/emporio/historico.ts`: por isso estão em ondas diferentes. Depois de cada onda de produto (3 a 6): `npx tsc --noEmit`, `npm run lint`, `npm run check`, as suítes tocadas, e um commit por tarefa com o `HEAD` fresco.

---

### Task 1: schema e migração

**Agente:** `servidor-dados` (sonnet). **Depende-de:** nenhuma. **Banco:** `tibe_dev`. **Itens:** Q695, Q697, Q698, Q700, Q703.

**Arquivos:**
- Alterar: `prisma/schema.prisma`, `src/lib/prisma.ts` (`TENANT_SCOPED_MODELS`)
- Criar: `prisma/migrations/<timestamp>_emporio_reuniao_29_12/migration.sql`

**Interfaces (o que as outras tarefas consomem):** as cinco colunas e o model da D2, com estes nomes.

- [ ] **Passo 1.** As colunas, o model e as relações no schema (D2). `EmporioBankAccountStore` em `TENANT_SCOPED_MODELS`.
- [ ] **Passo 2.** Gerar o SQL com `migrate diff` e a URL do Docker inline, como o `CLAUDE.md` manda. Tirar as duas linhas de `DROP INDEX`. Conferir que o SQL tem só: uma `CREATE TABLE` com os índices e as três chaves estrangeiras dela, cinco `ADD COLUMN` e a chave estrangeira de `EmporioSettings.main_establishment_id`. Nenhum `UPDATE`, nenhum `DROP`.
- [ ] **Passo 3.** `npm run db:deploy` com a URL do Docker inline; `npx prisma generate`.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run check`, `npm run test:drift` e `npm run test:isolation` (as duas últimas com as URLs inline). Todas verdes.

Depois do commit, a sessão principal cria as cópias da D1.

---

### Task 2: suítes escritas da spec

**Agente:** `prova-suite` (sonnet). **Depende-de:** T1. **Banco:** `tibe_r_1`. Escreve a partir da spec e deste plano, sem ler implementação nova (ela ainda não existe). Segue o molde das suítes vizinhas (`m92`, `m206`, `m287`, `m288`) para fixture, sessão e limpeza.

**Arquivos:**
- Criar: `scripts/m297-emporio-sangria-na-hora.test.ts`, `scripts/m298-emporio-desfazer-sangria.test.ts`, `scripts/m299-emporio-caixa-e-conta-por-loja.test.ts`, `scripts/m300-emporio-categorias.test.ts`
- Alterar: `package.json` (quatro entradas); as suítes que supõem a entrega aguardando (D21), entre `m92`, `m102`, `m125`, `m126`, `m139`, `m177`, `m206`, `m207`, `m215`, `m264`, `m279`, `m285` e `m293`; as suítes `m130` e `m133` (o grupo do menu passa a "Financeiro")

**Interfaces:** as assinaturas, rotas, códigos e textos das D3 a D19.

- [ ] **`m297`, sangria e malote na hora.** Casos: (a) loja com a chave desligada, sangria para a gerência: a resposta vem `status: "confirmed"`, `auto_confirmed: true`, `difference: 0`; o saldo "Com a gerência" sobe o valor; nada em `handovers?status=pending`. (b) O mesmo para uma conta: o saldo da conta sobe. (c) Encerrar o turno com malote, chave desligada: o malote vem confirmado e a gerência sobe. (d) Chave ligada: sangria e malote vêm `pending`, a gerência não muda, e a confirmação funciona como hoje. (e) Review Focus 1: entrega criada pendente, chave desligada depois: continua pendente e é confirmada. (f) Review Focus 2: duas sangrias em paralelo com saldo para uma. (g) `PATCH establishments/[id]` com `handover_confirmation_required`: o Gestor muda, o Financeiro recebe 403, a view devolve o campo. (h) A mesma `operation_key` repetida devolve a mesma entrega, com `replayed: true`, sem segunda entrada no destino.
- [ ] **`m298`, desfazer.** Casos: (a) sangria na hora para a gerência, desfeita por quem fez: gaveta e gerência voltam ao saldo de antes; a entrega vem `status: "undone"`; existem dois movimentos com `reverses_movement_id` e `notes` começando por "Sangria desfeita". (b) O mesmo para uma conta. (c) Sangria pendente (chave ligada) desfeita: só a gaveta volta; confirmar depois devolve 409 `ENTREGA_DESFEITA`; some de `status=pending`. (d) O Gestor desfaz a de outro; outro vendedor recebe 403. (e) Cada recusa da D5, com `code` e sem movimento novo: malote, turno encerrado, confirmada com diferença, destino sem saldo (gerência e conta), entrada conciliada. (f) Desfazer duas vezes, em série e em paralelo: um par de movimentos, a segunda com `replayed: true`. (g) Relatório do turno (D7) com uma sangria feita, uma desfeita e uma pendente: `sangrias` com duas, `sangrias_desfeitas` com uma, `outros_dinheiro` zero, e o encerramento com o esperado igual ao saldo. (h) Uma linha `caixa.desfazer_sangria` no Histórico por desfeita.
- [ ] **`m299`, conta por loja e Caixa por loja.** Casos: (a) conta sem `store_ids`: `all_stores: true`, aparece em `listarContasAction` de qualquer loja. (b) Marcada para a loja A: aparece em A e em "todas", some de B. (c) As recusas de `store_ids` da D11 (lista vazia, loja de outra empresa, loja arquivada, troca de empresa). (d) `lerCaixaAction` com `establishment_id`: `accounts` segue a regra; `movements` traz a conta só da loja e não a compartilhada. (e) `listarTransferenciasAction` com loja. (f) Projeção e posição por lugar (D12): a conta só da loja entra no saldo de abertura da loja, a compartilhada não, e as três situações da nota. (g) Review Focus 5. (h) `lojaDoCaixa`, tabela de casos da D8, inclusive o Review Focus 4. (i) `PATCH settings` só com `main_establishment_id`: grava, não mexe nos outros campos, recusa loja arquivada, aceita nulo; a view devolve os três campos.
- [ ] **`m300`, categorias.** Casos: (a) criar, renomear, arquivar, reativar, com o Histórico de cada um. (b) Cada recusa da D16, com `code`, `status`, `field` e a frase. (c) Renomear "Outros" e chamar `ensureProductCategories`: nenhuma "Outros" nova; `origin_name` guarda o nome antigo e não muda numa segunda renomeação. (d) Arquivar uma categoria inicial e chamar `ensureProductCategories`: não recria. (e) Renomear a categoria de máquinas e criar uma máquina usada: o produto dela cai na categoria renomeada, sem categoria nova. (f) Arquivar a de máquinas: 409 `CATEGORIA_DE_SISTEMA`. (g) Review Focus 6: produto com categoria arquivada é editado e mantém a categoria. (h) Review Focus 7: Vendedor sem a chave recebe 403 nas três rotas; com a chave, passa. (i) `GET /api/v1/product-categories` continua sem trazer a arquivada.
- [ ] **Suítes que já existem (D21).** Onde a fixture cria a loja, ligar a chave. Não mudar expectativa.
- [ ] **Rodar:** as quatro novas, vistas vermelhas pelo motivo certo (rota, campo ou função que ainda não existe); as alteradas pela D21 continuam verdes; `m130` e `m133` ficam vermelhas até a T6. `npm run check` verde.

---

### Task 3: sangria na hora e desfazer (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1, T2. **Banco:** `tibe_r_2`. **Itens:** Q695, Q703.

**Arquivos:**
- Alterar: `ACT/emporio-turno.ts`, `ACT/emporio-relatorio-turno.ts`, `ACT/emporio-catalogo.ts` (só a chave da loja), `src/lib/emporio/historico.ts`
- Alterar: `API/establishments/route.ts`, `API/establishments/[id]/route.ts` (só o schema de entrada)
- Criar: `API/cash/handovers/[id]/undo/route.ts`

**Interfaces (o que T9, T10 e T12 consomem):** `EstablishmentView.handover_confirmation_required`; `EntregaView` com os campos e o `status` da D6; `desfazerSangriaAction(db: TenantPrismaClient, ator: Ator, handoverId: string): Promise<ActionResult<EntregaView & { replayed: boolean }>>`; `RelatorioTurno.sangrias_desfeitas`.

- [ ] **Passo 1.** A chave da loja em criar e editar (D3).
- [ ] **Passo 2.** `sangriaAction` e o malote de `encerrarTurnoAction` com a chave (D4). A entrada no destino usa o mesmo formato da que `confirmarEntregaAction` grava: extraia esse trecho para uma função interna e use nos três lugares.
- [ ] **Passo 3.** `EntregaView`, `listarEntregasAction` e `confirmarEntregaAction` (D6).
- [ ] **Passo 4.** `desfazerSangriaAction` e a rota fina (D5). O saldo do destino é conferido dentro da transação (`saldoDaGerencia`, `saldosDasContas`).
- [ ] **Passo 5.** O relatório do turno (D7). A chave `caixa.desfazer_sangria` no catálogo do Histórico.
- [ ] **Rodar, uma por vez:** `test:m297` e `test:m298` (verdes inteiras), `test:m92`, `test:m206`, `test:m207`, `test:m264`, `test:m285`, `test:m293`.

---

### Task 4: conta por loja e Caixa por loja (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1, T2. **Banco:** `tibe_r_3`. **Itens:** Q697 (leituras), Q698, Q699.

**Arquivos:**
- Criar: `src/lib/emporio/lojas-da-conta.ts`
- Alterar: `ACT/emporio-caixa.ts`, `ACT/emporio-financeiro.ts` (só `lerResumoHojeAction`), `ACT/emporio-projecao.ts`, `ACT/emporio-relatorios-financeiro.ts`
- Alterar: `API/bank-accounts/route.ts`, `API/bank-accounts/[id]/route.ts`, `API/cash/transfers/route.ts` (só o schema de entrada e o repasse de `establishment_id`)

**Interfaces (o que T9 e T12 consomem):** as quatro funções da D11; `ContaView.all_stores` e `.stores`; `listarContasAction(..., { establishment_id? })`; `listarTransferenciasAction(..., { establishment_id? })`; `CaixaView.drawers[].handover_confirmation_required`.

- [ ] **Passo 1.** `lojas-da-conta.ts` (D11), espelhando `lojas-do-produto.ts`.
- [ ] **Passo 2.** Criar e editar conta com `store_ids`, as recusas, a view e o Histórico (D11).
- [ ] **Passo 3.** As leituras com loja (D10): `listarContasAction`, `lerCaixaAction` (contas, movimentos e a chave em `drawers`), `listarTransferenciasAction`, `lerResumoHojeAction`. Loja fora do alcance: a recusa 404 de `establishment_id` que as vizinhas já dão.
- [ ] **Passo 4.** Projeção e posição por lugar (D12), com a nota nova.
- [ ] **Rodar, uma por vez:** `test:m299` (verde, salvo os casos (h) e (i), que são da T5), `test:m215`, `test:m125`, `test:m272`, `test:m273`, `test:m274`, e as suítes da projeção e da posição que uma busca por `lerPosicoes` e por `cash-by-place` em `scripts` apontar.

---

### Task 5: loja principal (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1, T2. **Banco:** `tibe_r_4`. **Item:** Q697.

**Arquivos:**
- Alterar: `ACT/emporio-configuracoes.ts`, `API/settings/route.ts`, `src/lib/emporio/dinheiro-telas.ts`

**Interfaces (o que T9 e T10 consomem):** os três campos da view e `lojaDoCaixa` (D8); `enderecoDoCaixa` aceitando a loja.

- [ ] **Passo 1.** `main_establishment_id` em ler e gravar Configurações, com a recusa e os três campos da view (D8). O Histórico de `configuracoes.editar` cita a mudança.
- [ ] **Passo 2.** `lojaDoCaixa` e `enderecoDoCaixa` (D8), funções puras.
- [ ] **Rodar:** `test:m299` casos (h) e (i) verdes; as suítes que uma busca por `emporio/settings` em `scripts` apontar.

---

### Task 6: menu "Financeiro"

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T2. **Item:** Q694.

**Arquivos:**
- Alterar: `src/lib/emporio/menu.ts`; as migalhas em `EMP/centros-de-custo/page.tsx`, `EMP/financeiro/aprovacoes/page.tsx`, `EMP/financeiro/encontro-de-contas/page.tsx`, `EMP/financeiro/fechamentos/page.tsx`, `EMP/financeiro/pagar/page.tsx`, `EMP/financeiro/receber/page.tsx`; `CMP/estatisticas-visao-geral.tsx`, `CMP/estatisticas-imprimir.tsx`

- [ ] **Passo 1.** O rótulo do grupo e cada migalha e cartão que cita o grupo passam a "Financeiro" (D20). Antes de trocar, buscar "Dinheiro" em `src/lib/emporio` e em `EMP` e separar o grupo do menu da forma de pagamento: só o primeiro muda.
- [ ] **Rodar:** `test:m130` e `test:m133` verdes; `npm run check`.

---

### Task 7: cliente editado na venda

**Agente:** `tela-pagina` (sonnet). **Depende-de:** nenhuma. **Itens:** Q701, Q702.

**Arquivos:**
- Alterar: `CMP/cliente-form.tsx`, `CMP/escolher-cliente.tsx`, `CMP/pedido-para-entrega-campos.tsx`; se a venda perder algo ao receber o mesmo cliente de volta, `CMP/balcao.tsx`

- [ ] **Passo 1.** O modo `"editar"` do `ClienteForm` (D19).
- [ ] **Passo 2.** O botão "Editar" no `EscolherCliente`, nos dois casos (com "Trocar" e com "Cliente do orçamento").
- [ ] **Passo 3.** Conferir no `balcao.tsx` o que `setCliente` faz quando o cliente devolvido tem o mesmo id: itens, pagamentos, vendedor e a escolha do endereço ficam. Se algo é zerado nesse caso, manter quando o id não mudou. A lista de endereços de entrega é lida de novo depois da edição.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`. A prova viva é da T16.

---

### Task 8: categorias (servidor)

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T1, T2, T3 (pelo `historico.ts`). **Banco:** `tibe_r_4`. **Item:** Q700.

**Arquivos:**
- Criar: `ACT/emporio-categorias.ts`, `API/product-categories/route.ts`, `API/product-categories/[id]/route.ts`
- Alterar: `ACT/products.ts` (`ensureProductCategories`), `ACT/emporio-maquinas-usadas.ts` (`categoriaDeMaquinas`), `src/lib/emporio/historico.ts`

**Interfaces (o que T11 e T12 consomem):** as três actions e `CategoriaView` (D16).

- [ ] **Passo 1.** As três actions e as rotas finas, no molde de `ACT/emporio-segmentos.ts` e de `API/segments` (D16). O `origin_name` é gravado na mesma escrita da primeira renomeação.
- [ ] **Passo 2.** `ensureProductCategories` e `categoriaDeMaquinas` (D17).
- [ ] **Passo 3.** As quatro chaves no catálogo do Histórico, e o destino do link para `/emporio/produtos/categorias`.
- [ ] **Rodar, uma por vez:** `test:m300` (verde inteira), `test:m288`, e as suítes que uma busca por `ensureProductCategories` e por "Máquinas usadas" em `scripts` apontar.

---

### Task 9: tela do Caixa

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T3, T4, T5. **Itens:** Q695, Q696, Q697, Q698, Q703.

**Arquivos:**
- Alterar: `EMP/caixa/page.tsx`, `CMP/sangria-form.tsx`, `CMP/caixa-posicoes.tsx`, `CMP/loja-filtro.tsx`, `CMP/conta-form.tsx`, `CMP/lojas-do-produto-campo.tsx`, `CMP/encerrar-turno-form.tsx`, o componente de `DisponibilidadesSecao`, `src/app/(impressao)/emporio/imprimir/turno/[id]/page.tsx`
- Criar: `CMP/desfazer-sangria-botao.tsx`
- Apagar: `CMP/passar-gaveta-form.tsx`

- [ ] **Passo 1.** A loja da página (D8, D9): a página resolve a loja com `lojaDoCaixa`, mostra o `LojaFiltro` no alto e passa a loja a cada leitura da D10. `CaixaPosicoes` recebe a loja pronta e deixa de ter o seletor. Disponibilidades e limites seguem as contas mostradas.
- [ ] **Passo 2.** O formulário da sangria com os três destinos (D13) e a retirada do `PassarGavetaForm`.
- [ ] **Passo 3.** "Sangrias deste turno" e o botão "Desfazer" (D13), com o padrão de confirmação que a página já usa em `ContaArquivarBotao`. A recusa do servidor aparece com a frase dela.
- [ ] **Passo 4.** "Aguardando" só com entrega, e a linha das outras lojas (D13). O texto do malote no encerramento (D13).
- [ ] **Passo 5.** "Lojas desta conta" no cadastro da conta (D14).
- [ ] **Passo 6.** As sangrias desfeitas na impressão do relatório do turno (D13).
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`, `test:m215`. Abrir a tela no `next dev` em 360, 390 e 1280 px, com e sem loja escolhida, e relatar o que viu.

---

### Task 10: telas da loja e das Configurações

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T3, T5. **Itens:** Q695, Q697.

**Arquivos:**
- Alterar: `CMP/estabelecimento-form.tsx`, `EMP/configuracoes/page.tsx`
- Criar: `EMP/configuracoes/_components/loja-principal-form.tsx`

- [ ] **Passo 1.** A caixa de marcar da D3 no formulário da loja, fora do modo `somenteMedidas`.
- [ ] **Passo 2.** O formulário da loja principal (D15).
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`.

---

### Task 11: tela de categorias

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T8. **Item:** Q700.

**Arquivos:**
- Criar: `EMP/produtos/categorias/page.tsx`, `CMP/categoria-form.tsx`, `CMP/categorias-lista.tsx`
- Alterar: `EMP/produtos/page.tsx` (o botão), `CMP/produto-novo-form.tsx` e o formulário de edição do produto (a lista com a categoria arquivada do próprio produto); o mapa de telas por papel, só se a página de Segmentos estiver nele (seguir o que ela faz)

- [ ] **Passo 1.** A página, o formulário e a lista (D18), no molde de `CMP/segmento-form.tsx` e `CMP/segmentos-lista.tsx`. O título fica no cabeçalho padrão.
- [ ] **Passo 2.** O botão "Categorias" em Produtos e a opção "(arquivada)" na edição do produto.
- [ ] **Rodar:** `npx tsc --noEmit`, `npm run lint`, `npm run check`, `test:m300`.

---

### Task 12: documentação da API

**Agente:** `servidor-acao` (sonnet). **Depende-de:** T3, T4, T5, T8.

**Arquivos:**
- Alterar: `src/app/(public)/docs/api/endpoints.ts`

- [ ] **Passo 1.** As três rotas novas, e os campos novos das que mudaram: `establishments` (a chave), `bank-accounts` (`store_ids`, `all_stores`, `stores`, e o filtro por loja da lista), `settings` (a loja principal), `cash` e `cash/transfers` (o filtro por loja), `cash/handovers` (os campos e o `status` novos), `cash/sessions/[id]/withdrawals` e `close` (entram na hora sem a chave), `cash/sessions/[id]/report` (`sangrias_desfeitas`).
- [ ] **Rodar:** `npm run test:docs-api` e `npm run check`.

---

### Task 13: Manual

**Agente:** `tela-pagina` (sonnet). **Depende-de:** T6, T7, T9, T10, T11.

**Arquivos:**
- Alterar: os arquivos de `MAN` que citam o grupo "Dinheiro", a sangria, a passagem entre gavetas, a confirmação do gerente, o Caixa, o cadastro da conta bancária e as categorias (`indice.ts`, `partes-tarefa-1.tsx`, `partes-tarefa-4.tsx`, `partes-funcao.tsx`, `partes-consulta.tsx`, `figuras.ts`, e os que uma busca por "Dinheiro", "sangria", "outra gaveta" e "Aguardando o gerente" em `MAN` apontar)

- [ ] **Passo 1.** Cada trecho passa a dizer a tela de hoje: grupo "Financeiro"; a sangria entra na hora, salvo na loja com a chave; um formulário com três destinos; "Desfazer"; o Caixa abre numa loja; "Lojas desta conta"; a tela "Categorias"; "Editar" o cliente na venda. Slugs não mudam.
- [ ] **Passo 2.** Listar no relato as figuras que ficaram defasadas, para a T16 refazer uma a uma.
- [ ] **Rodar:** `npm run check` e as suítes do Manual que uma busca por `manual` nos nomes de `scripts/m*.test.ts` apontar.

---

### Task 14: catracas

**Agente:** `prova-suite` (sonnet). **Depende-de:** T9, T10, T11.

**Arquivos:**
- Alterar: as linhas de base em `scripts/` (arquivos `baseline-*.json`) que citarem `passar-gaveta-form.tsx` ou que tiverem encolhido com as telas novas

- [ ] **Passo 1.** `npm run check`. Encolher só o que encolheu; nenhuma linha nova entra em linha de base. Se uma tela nova pedir linha nova, o defeito é da tela: relatar.
- [ ] **Rodar:** `npm run check` verde.

---

### Task 15: roteiros do Caixa

**Agente:** `prova-viva` (sonnet). **Depende-de:** T9, T10, T14. **Banco:** `tibe_dev`. Um roteiro por vez.

**Arquivos:**
- Alterar: `scripts/navegador/emporio-sangria-e-gaveta.py`, `emporio-turno.py`, `emporio-caixa-abas.py`, `emporio-f3b.py`, `emporio-administrativo.py`, `emporio-paginacao-listas.py`, e os cenários deles em `scripts/` (arquivos `_cenario-emporio-*.ts`), pela D21

- [ ] **Passo 1.** `emporio-sangria-e-gaveta`: com a chave desligada, a sangria aparece em "Com a gerência" no mesmo passo e não há "Aguardando"; a sangria para outra gaveta pelo mesmo formulário; sem gaveta aberta, a opção desligada; "Desfazer" devolve o dinheiro e o selo vira "Desfeita"; numa segunda loja com a chave ligada, o fluxo de hoje inteiro.
- [ ] **Passo 2.** `emporio-caixa-abas`: o Caixa abre na loja principal; "Todas as lojas" é escolha e se mantém ao trocar de aba e de página; a conta marcada para uma loja some nas outras; a linha das entregas em outras lojas; o Review Focus 4 pela URL.
- [ ] **Passo 3.** Os outros roteiros da lista, ajustados à tela de hoje. Antes de trocar um texto esperado, conferir na spec que a mudança foi intencional.
- [ ] **Passo 4.** Prova nos dois sentidos: com a chave da loja ligada no cenário, o passo "entra na hora" do roteiro reprova. Relatar a saída.
- [ ] **Rodar:** cada roteiro verde, com o número de conferências. Encerrar o Chrome de testes e o `next dev`.

---

### Task 16: roteiros novos e figuras

**Agente:** `prova-viva` (sonnet). **Depende-de:** T6, T7, T11, T13, T15. **Banco:** `tibe_dev`. Um roteiro por vez.

**Arquivos:**
- Criar: `scripts/navegador/emporio-categorias.py`, `scripts/_cenario-emporio-categorias.ts`, `scripts/navegador/emporio-cliente-editado-na-venda.py`, `scripts/_cenario-emporio-cliente-editado.ts`
- Alterar: `scripts/navegador/_lib.py`, `emporio-cliente-menu.py`, `emporio-fiscal.py`, `emporio-ux-onda1.py`, `emporio-fechamento.py` (o grupo "Financeiro"); as figuras de `public/manual/emporio/` que a T13 listou

- [ ] **Passo 1.** `emporio-categorias`: criar, renomear, arquivar e reativar pela tela; as recusas de nome repetido com a frase; depois de renomear, abrir Produtos, Estoque e Lista de compra e ver que o nome antigo não voltou; o produto com categoria arquivada abre, mostra "(arquivada)" e salva.
- [ ] **Passo 2.** `emporio-cliente-editado-na-venda`: no Vender, com itens e um pagamento lançados, "Editar" muda o telefone e o endereço do cliente; a venda continua com os itens, o pagamento e o cliente, e a escolha do endereço mostra o endereço novo; num orçamento com o cliente travado, "Editar" aparece e funciona; o Consumidor final não tem o botão.
- [ ] **Passo 3.** O grupo "Financeiro" nos roteiros que abrem o menu.
- [ ] **Passo 4.** As figuras do Manual, uma por vez (`FIGURAS=<id>`), revertendo os PNGs que sobrarem.
- [ ] **Passo 5.** Prova nos dois sentidos de cada roteiro novo: com o conserto desfeito (o botão "Editar" escondido; `ensureProductCategories` olhando só `name`), o roteiro reprova.
- [ ] **Rodar:** cada roteiro verde, com o número de conferências. Encerrar o Chrome de testes e o `next dev`.

---

### Task 17: juiz

**Agente:** `prova-juiz` (sonnet). **Depende-de:** todas as anteriores. Recebe só a spec (Q694 a Q703) e o range de commits deste plano. Não recebe relato de quem implementou, e não toma mensagem de commit como verdade.

Rubrica:
1. A migração tem só o que a D2 lista; nenhum `UPDATE`, nenhum `DROP`; o model novo está em `TENANT_SCOPED_MODELS`.
2. Dinheiro não some nem dobra: em cada caminho (na hora, pendente, confirmada, desfeita), a soma de gaveta, gerência e contas antes e depois bate, e nenhum saldo é gravado.
3. Com a chave ligada, o comportamento é o de antes; a entrega antiga continua confirmável.
4. Desfazer só acontece dentro das regras da Q703, e cada recusa não grava nada.
5. A conta por loja não mudou para onde o dinheiro vai: venda, forma de pagamento e destino da sangria intocados.
6. A categoria renomeada ou arquivada não é recriada; a de máquinas não é arquivada; nenhuma categoria é apagada.
7. Toda action de escrita nova ou alterada registra no Histórico; a de dinheiro tem a guarda do período ou `escritaComDataDeHoje`. `tenant_id` nunca vem do client; as rotas novas são finas.
8. Os sete itens do Review Focus têm prova.
9. Nada fora do escopo entrou (D24), e nenhum endereço de tela ou slug do Manual mudou.

---

### Task 18: fecho (sessão principal)

- [ ] `npm run textos-defasados`; `npx tsc --noEmit`, `npm run lint`, `npm run check`, `npm run test:drift`.
- [ ] A suíte inteira, nas quatro cópias do banco local (recriadas do `tibe_dev` migrado). Apagar `tibe_r_1` a `tibe_r_4`.
- [ ] Todos os roteiros `emporio-*`, em pistas. Vermelho que não seja desta entrega entra no relatório com a causa medida.
- [ ] Baixa em `docs/agents/dividas.md`: a 2.47 sai; a 5.87 recebe o que a D24 lista e o que as tarefas relatarem.
- [ ] Handoff (`docs/agents/current-handoff.md`): estado, commits, o que foi provado e o olho humano que fica (celular, tema escuro, a equipe da loja entrando com cada função).
- [ ] **Produção, cada passo com autorização do usuário na conversa, nesta ordem:** (1) ensaio da migração em produção, numa transação com `ROLLBACK`, por script no scratchpad; (2) aplicar a migração no Neon com a URL Direct inline e conferir com `npx prisma migrate status`; (3) merge na `main`; (4) push na `main`. Depois do deploy de Production, conferir uma rota nova em `/docs/api`, no navegador.
- [ ] Relatório ao usuário, com as decisões tomadas durante a execução, e o aviso: no dia do deploy as 8 lojas passam a entrar na hora; a loja que precisar da confirmação liga a chave no cadastro dela.
