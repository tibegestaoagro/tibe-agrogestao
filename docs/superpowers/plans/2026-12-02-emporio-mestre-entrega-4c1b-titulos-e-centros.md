# Empório, Documento Mestre, Entrega 4c-1b: A receber por título e importação de centros. Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. No Tibé, subagente não commita: a sessão principal commita uma tarefa por vez.

**Goal:** a Agromax cadastra a árvore de centros de custo dela subindo a planilha pela tela (Q421 a Q423), e recebe no A receber marcando título por título numa tabela com colunas (Q424).

**Architecture:** o centro de custo ganha um código de texto editável (`code_label`) e a natureza ganha "Tributária sobre resultado". A importação é uma action com prévia (`dry_run`): o navegador lê o `.xlsx` e manda as linhas cruas em JSON; o servidor traduz, valida e devolve o que vai fazer, e a confirmação grava tudo numa transação só. A prévia e a gravação usam o mesmo cálculo, então o que a tela mostra é o que entra. No A receber, a aba Fiado passa a listar um título por linha, com caixa de marcar; receber os marcados usa o recebimento por linhas que já existe (`receberPorLinhas`, uma linha por `entry_id`).

**Tech Stack:** Next.js 16, Prisma 7, PostgreSQL, Zod 4, `read-excel-file` (novo, no navegador), suítes `tsx` com `check()`, roteiros Python do `npm run navegador`.

**Spec:** [2026-11-30-emporio-financeiro-mestre-design.md](../specs/2026-11-30-emporio-financeiro-mestre-design.md) §6.2, Q399, Q421 a Q424. Planilha da Agromax: `docs/ajustes-financeiro-emporio/_respostas/02_Cadastro_Mestre_Centros.xlsx` (fora do git; aba "Árvore", 191 linhas). Base: Entrega 4c-1 em produção (merge `00eac563`). Depois desta: 4c-2 (plano a escrever, reaproveita a tabela da Task 4).

## Decisões de construção (do agente, 02/12/2026)

- **C62. `code_label String?`** em `EmporioCostCenter`, `@@unique([tenant_id, code_label])` (vários nulos valem). Texto livre de até 20 caracteres, sem espaço nas pontas; vazio grava nulo. O `code` numérico continua sendo o número automático. Onde o centro aparece (árvore, seletores de despesa, exceção, relatórios), o rótulo é `"<code_label> <name>"` quando há código, e só `name` quando não há.
- **C63. Natureza `tributaria_resultado`** em `EmporioCostNature`, rótulo "Tributária sobre resultado". Entra na classificação do centro e na exceção do lançamento (`excecao-form.tsx`, `classification-override`).
- **C64. Nó de sistema pode morar dentro de um grupo.** `moverCentroAction` deixa de exigir que o nó de sistema fique direto na raiz: ele vai para qualquer centro do mesmo tipo que aceite filhos. Continua sem inativar e sem receber subcentro. As raízes continuam sem mover. A árvore mostra "Mover" no nó de sistema. Antes de mudar, a tarefa confere quem lê `system_key` esperando o nó na raiz.
- **C65. A planilha é lida no navegador** (`read-excel-file`), na primeira aba cujo cabeçalho tem "Código" e "Descrição". As colunas são achadas pelo NOME (sem acento, sem caixa), não pela posição. Entram: Código, Código pai, Nível, Descrição, Aceita despesa, Comportamento, Natureza, Recorrência, Efeito financeiro. "Situação", "Observação" e qualquer outra coluna são ignoradas (Q421). Linha sem Código e sem Descrição é pulada. Teto: 1.000 linhas.
- **C66. Tradução no servidor.** A rota recebe o texto cru; o servidor traduz (sem acento, sem caixa): Comportamento "Fixa" ou "Fixo" → `fixo`, "Variável" → `variavel`, "A validar" ou vazio → nulo. Natureza "Operacional", "Financeira", "Tributária sobre resultado" → os três valores; vazio → nulo. Recorrência "Recorrente" → verdadeiro, "Não recorrente" → falso, vazio → nulo. Efeito financeiro "Com desembolso" → verdadeiro, "Sem desembolso" → falso, "A validar" ou vazio → nulo. Valor fora dessa lista recusa a linha, com a coluna e o valor na frase.
- **C67. Estrutura pela coluna "Código pai".** Pai vazio: o centro nasce dentro da raiz Despesas (a planilha é toda de despesa; receita fica fora desta entrega). Pai preenchido: o pai tem de estar na planilha ou já existir na conta com esse `code_label`, senão a linha recusa. Ordem entre irmãos: a da planilha. "Nível" e "Aceita despesa" não se gravam: o sistema deriva os dois do lugar na árvore e de o centro ser folha. Quando não batem (nível diferente da profundidade, "Não" numa folha, "Sim" num grupo), a prévia mostra um aviso, sem recusar.
- **C68. Os nós de sistema da Q423**, tabela fixa no código: `04.01.01` → `frete`, `09.01.04` → `taxas_cartao`, `09.01.01` → `tarifas_bancarias`, `09.02.05` → `antecipacao`. Na linha com esse código, a importação não cria nada: move o nó de sistema para o pai da linha e grava nele o `code_label`, o nome da planilha e a classificação. Os lançamentos continuam ligados no nó.
- **C69. Reimportar não duplica.** Uma linha cujo código já existe na conta (inclusive num nó de sistema já movido) aparece como "Já existe" e não muda nada. Por isso a importação não precisa de `operation_key`: repetir a mesma planilha é inofensivo. Um nome repetido com código diferente vale (a planilha tem "Manutenção preventiva" em 06.01 e em 06.02).
- **C70. Tudo ou nada.** Com qualquer linha recusada, a confirmação recusa (`IMPORT_HAS_ERRORS`, 422, field `rows`) e não grava nada; a tela mantém o botão desligado enquanto houver recusa. A gravação é uma transação serializável só, com `timeout` de 60 s. Classificação: uma `EmporioCostCenterClassification` por centro com pelo menos um dos quatro campos preenchido, com `valid_from` igual ao "Vale a partir de" da tela (padrão: dia 1 do mês corrente em Brasília).
- **C71. Permissão e Histórico.** Importar exige `dinheiro`, como criar centro. Histórico: uma linha `centro_de_custo.importar` dentro da transação: "Importou N centros de custo da planilha (M já existiam, K do sistema reposicionados)".
- **C72. Rota:** `POST /api/v1/emporio/cost-centers/import`, com corpo `{ rows: LinhaDaPlanilha[], valid_from?: string, dry_run: boolean }`. Zod na rota, recusas com `field`.
- **C73. A receber por título é a vista padrão da aba Fiado** do A receber. A vista por cliente de hoje continua em `?modo=cliente`. A página Fiado do balcão (`/emporio/fiado`) não muda.
- **C74. As linhas da tabela** são os títulos de `fiado[].entries` (venda, parcela de acordo e conta avulsa do cliente) mais os `manual_titles` sem cliente, cada `entry_id` uma vez só. Colunas: caixa | Documento (venda nº N, "Parcela 2/3 do acordo…" ou a descrição da conta) | Emissão | Vencimento | Cliente | Loja | Valor | Recebido | Em aberto | Situação (vencido, vence hoje, a vencer, previsão). O cabeçalho ordena ao clicar (crescente e decrescente); o padrão é o vencimento mais antigo primeiro. A busca procura por cliente, CPF ou CNPJ, telefone e número da venda. O recorte dos cartões (`?ver=`) e a loja do topo continuam valendo. No rodapé: o total em aberto da lista e o total marcado.
- **C75. Receber os marcados** abre um formulário com uma linha por título marcado: valor (padrão: o aberto, editável para parcial), mais desconto e encargos por título só para quem pode dar desconto (Q412). Meio, conta e caixa são os mesmos do "Receber dos marcados" de hoje (`ReceberEmLoteForm`). O envio vai para `liquidarEmLoteAction` com `kind: "receber"` e uma `LinhaDeRecebimento` por título (`entry_id`, `customer_id`). Títulos de lojas diferentes: o botão fica desligado, com a frase "Marque títulos de uma loja só." (o recebimento tem uma loja por pedido).
- **C76. `FiadoEntradaView` ganha, por extensão aditiva:** `sale_number: number | null`, `issued_on: string` (AAAA-MM-DD em Brasília: a data da venda na venda, a criação do lançamento na parcela e na conta avulsa) e `label: string | null` (o rótulo da parcela ou a descrição da conta avulsa).
- **C77. A maquininha fica como está** nesta entrega. Ela não tem empresa nem conta de recebimento, e a pergunta à Agromax sobre isso fica aberta. Registrar como dívida.

## Global Constraints

- Invariantes do `CLAUDE.md`: `tenant_id` só pelo client escopado; saldo nunca gravado; migração no Docker e no Neon antes do push (com autorização); nada de travessão; nada de heredoc com escape; regra de negócio em `src/lib/actions`.
- Toda escrita do Empório registra no Histórico, dentro da transação; recusas com `field` em português; telas no kit; dinheiro no formato brasileiro; `<input type="number">` proibido (conferência do `check`).
- Conta sem `code_label` em nenhum centro: a árvore e os seletores mostram exatamente o que mostram hoje.
- A conta Da Mata é dado real: o agente não importa nem grava nela. Quem sobe a planilha em produção é a Agromax, pela tela.
- **Subagentes nunca usam `run_in_background`** para servidor nem suíte.

## Review Focus

1. **Prévia igual à gravação:** a mesma planilha em `dry_run: true` e depois `false` cria exatamente as linhas que a prévia disse, com os mesmos pais e a mesma ordem; uma segunda importação igual não cria nada.
2. **Planilha da Agromax de verdade:** os 191 itens da `02_Cadastro_Mestre_Centros.xlsx` entram sem recusa; 187 centros novos e 4 nós de sistema reposicionados; IRPJ e CSLL com a natureza nova; "A validar" em branco.
3. **Planilha com defeito:** código repetido no arquivo, pai que não existe, valor estranho em Comportamento, coluna faltando (sem "Código pai") e arquivo sem a aba certa. Cada um recusa com a linha e a coluna na frase, sem gravar nada.
4. **Receber o título certo:** marcar só a venda mais NOVA de um cliente abate essa venda e deixa a mais antiga intacta. Parcial num título deixa o título parcial, e o valor acima do aberto recusa com `field`.
5. **Sem duplicar nem sumir título:** a conta avulsa do cliente aparece uma vez só; a conta avulsa sem cliente aparece; o total em aberto da tabela é igual ao da vista por cliente somado às avulsas sem cliente.

---

### Task 1: Código, natureza nova e nó de sistema que se move (C62 a C64)

**Files:** `prisma/schema.prisma`; migração `prisma/migrations/20261203130000_emporio_codigo_do_centro/migration.sql`; `src/lib/actions/emporio-centros-de-custo.ts` (`CentroView.code_label`, `editarCentroAction` aceita `code_label`, `moverCentroAction` C64, classificação aceita a natureza nova); rotas `cost-centers/[id]` e `cost-centers/[id]/classification`, `payables/[id]/classification-override`; telas `centros-de-custo/_components/arvore.tsx`, `centro-form.tsx`, `classificacao-form.tsx`, `_components/excecao-form.tsx`; seletores de centro nas telas de despesa (rótulo da C62).
**Test:** `scripts/m164-emporio-codigo-do-centro.test.ts` (`test:m164`).

**Interfaces (produz):** `CentroView` com `code_label: string | null`; `editarCentroAction(db, ator, id, { name?, description?, code_label?: string | null })`; `rotuloDoCentro(c: { code_label: string | null; name: string }): string` em `src/lib/emporio/centros.ts` (novo, ou junto do que já formata centro).

- [ ] Testes (RED): `codigo_grava_e_aparece_na_arvore`; `codigo_repetido_na_conta_recusa_CODE_TAKEN_field_code_label`; `codigo_vazio_grava_nulo`; `codigo_igual_em_outro_tenant_vale`; `natureza_tributaria_resultado_na_classificacao_e_na_excecao`; `no_de_sistema_move_para_dentro_de_um_grupo_e_os_lancamentos_seguem`; `no_de_sistema_continua_sem_inativar_e_sem_receber_subcentro`; `raiz_continua_sem_mover`; `conta_sem_codigo_mostra_o_rotulo_de_hoje`.
- [ ] Schema e SQL pelo fluxo do `CLAUDE.md` (sem os dois `DROP INDEX` de sempre); `ALTER TYPE ... ADD VALUE` sozinho na sua migração se o Postgres pedir (como na 4c-1, `20261203115900`); `db:deploy` no Docker; `generate`. Conferir quem lê `system_key` esperando o nó na raiz (`grep -rn "system_key" src/lib`) antes de mudar a C64. Implementar; GREEN; vizinhas de centros (`m137` a `m139`); `tsc`, `lint`, `check`, `test:isolation`, `test:drift`, `test:docs-api`. Commit.

### Task 2: Importação, action e rota (C65 a C72)

**Files:** `src/lib/actions/emporio-centros-importar.ts` (novo); `src/lib/emporio/historico.ts` (`centro_de_custo.importar`); rota `src/app/api/v1/emporio/cost-centers/import/route.ts`; `endpoints.ts`.
**Test:** `scripts/m165-emporio-importar-centros.test.ts` (`test:m165`). A suíte monta as linhas da planilha da Agromax como dado fixo dentro do teste (191 linhas, colunas Código a Efeito financeiro, mais "Situação" e "Observação" com texto qualquer). Ela não lê o `.xlsx`, que está fora do git.

**Interfaces (produz):**
- `type LinhaDaPlanilha = { linha: number; codigo?: string; codigo_pai?: string; nivel?: string; descricao?: string; aceita_despesa?: string; comportamento?: string; natureza?: string; recorrencia?: string; efeito_financeiro?: string }` (texto cru; `linha` é o número da linha no arquivo).
- `importarCentrosAction(db, ator, { rows: LinhaDaPlanilha[]; valid_from?: string; dry_run: boolean }) => ActionResult<{ dry_run: boolean; rows: { linha: number; codigo: string; descricao: string; acao: "criar" | "existe" | "mover_sistema" | "recusa"; motivo?: string; avisos: string[] }[]; totals: { criar: number; existe: number; mover_sistema: number; recusa: number } }>`. Com `dry_run: false` e alguma recusa: `IMPORT_HAS_ERRORS` (422, field `rows`).

- [ ] Testes (RED): `planilha_da_agromax_entra_inteira` (Review Focus 2: 187 criados, 4 de sistema movidos, nenhum recusado, árvore com 12 grupos dentro de Despesas); `previa_nao_grava_e_bate_com_a_gravacao` (Review Focus 1); `reimportar_nao_cria_nada`; `traducao_dos_valores` (cada valor da C66, inclusive "A validar" nulo e "Tributária sobre resultado"); `situacao_e_observacao_ignoradas`; `nivel_e_aceita_despesa_so_avisam`; `codigo_repetido_no_arquivo_recusa`, `pai_inexistente_recusa`, `valor_estranho_recusa_com_coluna_e_valor` (Review Focus 3); `pai_que_ja_existe_na_conta_vale`; `uma_recusa_nao_grava_nada_IMPORT_HAS_ERRORS`; `no_de_sistema_recebe_codigo_nome_e_classificacao_e_mantem_os_lancamentos`; `classificacao_com_vale_a_partir_de`; `mais_de_1000_linhas_recusa_field_rows`; `vendedor_e_gestor_recusam_403`; `historico_uma_linha`; `outro_tenant_nao_ve_nem_muda`.
- [ ] Implementar; GREEN; `test:m164`, `m137` a `m139`; `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 3: Tela da importação

**Files:** `package.json` (`read-excel-file`); `src/app/(dashboard)/emporio/centros-de-custo/_components/importar-planilha.tsx` (novo); `centros-de-custo/page.tsx` (botão "Importar planilha" para quem tem `dinheiro`).

- [ ] O painel (kit de escrita) recebe o `.xlsx`, acha a aba e as colunas (C65), mostra "Vale a partir de" e chama a rota com `dry_run: true`. A prévia mostra os totais e uma tabela por linha (linha, código, descrição, o que acontece, motivo e avisos), com as recusas primeiro. "Importar N centros" fica desligado com recusa ou com zero a criar. Depois de gravar, a árvore recarrega. Arquivo sem a aba certa ou sem uma coluna obrigatória (Código, Código pai, Descrição): frase na tela, sem chamar a rota.
- [ ] `tsc`, `lint`, `check`. Commit.

### Task 4: A receber por título (C73 a C76)

**Files:** `src/lib/actions/emporio-caixa.ts` (`FiadoEntradaView`, C76); `src/app/(dashboard)/emporio/_components/titulos-a-receber-tabela.tsx` (novo, reaproveitável pela 4c-2: recebe as linhas, as colunas, a seleção e o rodapé por props); `receber-titulos-form.tsx` (novo, C75); `financeiro-receber.tsx` (vista padrão e `?modo=cliente`); a página `financeiro/receber/page.tsx`.
**Test:** `scripts/m166-emporio-receber-por-titulo.test.ts` (`test:m166`), pela action e pela rota de lote.

- [ ] Testes (RED): `entrada_traz_numero_da_venda_emissao_e_rotulo` (venda, parcela de acordo, conta avulsa); `receber_so_a_venda_mais_nova_deixa_a_antiga_intacta` (Review Focus 4); `parcial_num_titulo_deixa_parcial`; `acima_do_aberto_do_titulo_recusa_com_field`; `titulos_de_dois_clientes_num_recebimento_so`; `conta_avulsa_do_cliente_uma_vez_e_sem_cliente_aparece` e `total_da_tabela_bate_com_a_vista_por_cliente_mais_avulsas` (Review Focus 5, sobre as funções puras que montam as linhas, exportadas de um módulo sem JSX).
- [ ] Implementar a C76, depois a tabela, o formulário e a troca de vista; GREEN; vizinhas do fiado e do lote (`grep -l "liquidarEmLote\|receivables/receive\|listarFiado" scripts/m*.test.ts`); `tsc`, `lint`, `check`, `test:docs-api`. Commit.

### Task 5: Roteiro e manual

- [ ] Roteiro `scripts/navegador/emporio-centros-e-titulos.py`, com cenário próprio no banco local, provado nos dois sentidos: sobe uma planilha `.xlsx` de teste gerada pelo cenário (fictícia, com uma linha de cada caso da C66 e um nó de sistema da C68), confere a prévia, importa, confere a árvore e o código editável; no A receber, marca só a venda mais nova, recebe e confere que a antiga continua em aberto; volta para `?modo=cliente`.
- [ ] Manual (`/manual`): seções "Importar a planilha de centros" e "Receber por título", com figuras; `test:m136`.
- [ ] `tsc`, `lint`, `check`, `test:docs-api`, `test:all` (sem agente editando em paralelo). Commit.

### Fechamento

- [ ] Juiz (`prova-juiz`, Sonnet) sobre o range; achados corrigidos numa onda só, ou triados como dívida 5.42 (com a C77).
- [ ] Ensaio da migração em produção numa transação com ROLLBACK (coluna e valor de enum criados, nenhum centro nem lançamento alterado).
- [ ] Migração no Neon, merge e push só com autorização do usuário na conversa.
- [ ] Avisar o usuário: a Agromax sobe a planilha na conta Da Mata pela tela; o agente não importa.
