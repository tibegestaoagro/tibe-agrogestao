# Ajustes do financeiro, Onda 5a: formas de pagamento configuráveis no Vender

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a Agromax cadastra as formas de pagamento em Configurações (nome, tipo, conta de destino, prazo, lojas e a taxa de cada número de parcelas), o Vender mostra essas formas no lugar dos botões Débito, Crédito e Parcelado, e as taxas de cartão de hoje viram formas, sem perder nada.

**Architecture:**
- Model novo `EmporioPaymentMethod`, com a taxa por número de parcelas em `EmporioPaymentMethodFee` e as lojas em `EmporioPaymentMethodEstablishment` (o mesmo desenho de `pix_all_establishments` e `BankAccountPixEstablishment` na conta).
- A forma fica por cima da maquininha (Q451): ela aponta para uma `CardAcquirer`, e a venda continua gravando o pagamento de cartão com `kind` `debito`, `credito_vista` ou `credito_parcelado`, as parcelas em `CardReceivable` e a taxa congelada no pagamento. Conciliação, antecipação, saldo agendado e cancelamento seguem como estão.
- A venda recebe `{ kind: "forma", payment_method_id, installments? }`. O servidor deriva o `kind` gravado, a conta, o prazo e a taxa da forma. A bandeira sai (Q465).
- A tabela de taxas (`CardFeeRate`) para de ser usada pela tela. A API antiga continua aceita, para as suítes e as vendas antigas.
- Um script converte as taxas de hoje em formas (ensaio por padrão, `--gravar` para escrever) e garante as quatro formas iniciais desligadas (Q467).

**Tech Stack:** Next.js 16, Prisma 7, Postgres, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-07-emporio-ajustes-do-financeiro-design.md` (B3; Q449, Q451, Q464 a Q468, Q470). A taxa da antecipação (Q469) é a Onda 5b, fora deste plano.

## Decisões do controlador (C185 a C194)

- **C185 (schema).** Uma migração:
  - enum `EmporioPaymentMethodKind { debito credito outro }`;
  - `EmporioPaymentMethod`: `id`, `tenant_id`, `name`, `kind`, `acquirer_id String?` (Restrict), `bank_account_id String?` (Restrict), `days Int @default(1)`, `installments_enabled Boolean @default(false)`, `all_establishments Boolean @default(true)`, `enabled Boolean @default(false)`, `seed_key String?`, `archived_at DateTime?`, `updated_by_user_id String?`, `created_at`, `updated_at`. Únicos: `@@unique([tenant_id, name])` e `@@unique([tenant_id, seed_key])`. Índice `@@index([tenant_id, enabled, archived_at])`;
  - `EmporioPaymentMethodFee`: `id`, `tenant_id`, `method_id` (Cascade), `installments Int`, `fee_pct Decimal(5,2)`, `fee_fixed Decimal(14,2) @default(0)`. Único `@@unique([method_id, installments])`;
  - `EmporioPaymentMethodEstablishment`: `id`, `tenant_id`, `method_id` (Cascade), `establishment_id` (Cascade). Único `@@unique([method_id, establishment_id])`;
  - `EmporioSalePayment.payment_method_id String?` (Restrict) e `@@index([tenant_id, payment_method_id])`;
  - os três models novos entram em `TENANT_SCOPED_MODELS`;
  - os dois índices parciais NÃO entram no SQL. Nenhuma linha existente muda.
- **C186 (cadastro, servidor).** Arquivo novo `src/lib/actions/emporio-formas-pagamento.ts`:
  - `listarFormasAction(db, ator)`: todas as formas, arquivadas no fim. Chama `garantirFormasIniciais` antes de ler. Permissão: `exigirUma(db, ator, ["dinheiro", "conta"], "ver as formas de pagamento")`;
  - `criarFormaAction(db, ator, input: EntradaDaForma)` e `editarFormaAction(db, ator, id, input: EntradaDaForma)`. `EntradaDaForma = { name; kind; acquirer_id?; bank_account_id?; days; installments_enabled; all_establishments; establishment_ids; enabled; fees: { installments; fee_pct; fee_fixed }[] }`. A edição troca todas as linhas de taxa da forma de uma vez. A taxa nova vale para as vendas novas: a venda antiga guarda a taxa no pagamento. Permissão: `exigirUma(db, ator, ["dinheiro", "conta"], "cadastrar uma forma de pagamento")`;
  - `arquivarFormaAction(db, ator, id)` e `reativarFormaAction(db, ator, id)`. A forma arquivada sai do Vender e guarda o nome (o nome continua ocupado). A forma reativada volta desligada se não tiver conta;
  - ao ligar uma forma sem `acquirer_id`, a action usa a adquirente ativa com o mesmo nome da forma (sem diferença de maiúscula) ou cria uma com esse nome e os padrões de hoje (`proximo_dia_util`, sem antecipação automática). Forma ligada sempre tem adquirente;
  - `FormaView = { id; name; kind; acquirer_id; acquirer_name; bank_account_id; bank_account_name; days; installments_enabled; all_establishments; establishment_ids; enabled; archived_at; fees; in_use }`. `in_use` diz se algum pagamento aponta para a forma;
  - cada escrita registra no Histórico (`forma.criar`, `forma.editar`, `forma.arquivar`, `forma.reativar`; resumo "Criou a forma de pagamento <nome>" e afins) e declara `semEfeitoNoPeriodo` com o motivo "cadastro sem dinheiro";
  - recusas, literais:
    - nome vazio: "Dê um nome à forma de pagamento." (422, `name`);
    - nome repetido, mesmo arquivada: "Já existe uma forma com este nome." (409, `name`);
    - tipo inválido: "Escolha o tipo: cartão de débito, cartão de crédito ou outro." (422, `kind`);
    - tipo mudado numa forma com venda: "A forma já tem vendas: o tipo não muda. Crie outra forma." (409, `kind`);
    - prazo fora de 0 a 365 ou não inteiro: "O prazo vai de 0 a 365 dias." (422, `days`);
    - ligar sem conta: "Escolha a conta de destino antes de ligar a forma." (422, `bank_account_id`);
    - conta não achada: 404, `bank_account_id`; conta arquivada: "Esta conta está arquivada: escolha outra." (422, `bank_account_id`);
    - loja de outra empresa que a conta: "A loja <nome> é de outra empresa que a conta." (409, `EMPRESAS_DIFERENTES`, `establishment_ids`). Com `all_establishments`, a regra vale para as lojas ativas da empresa da conta, e as lojas das outras empresas simplesmente não veem a forma;
    - `all_establishments` falso sem loja: "Escolha ao menos uma loja." (422, `establishment_ids`);
    - adquirente não achada ou arquivada: "Escolha uma maquininha ativa." (422, `acquirer_id`);
    - taxa fora de 0 a 100: "A taxa vai de 0% a 100%." (422, `fees`); taxa fixa negativa: "A taxa fixa não pode ser negativa." (422, `fees`);
    - parcelas fora de 1 a 12, não inteiras ou repetidas: "Cada número de parcelas vai de 1 a 12 e aparece uma vez." (422, `fees`);
    - sem a linha 1x: "Preencha a taxa à vista (1x)." (422, `fees`);
    - débito com linha acima de 1x: "O cartão de débito tem uma taxa só, sem parcelas." (422, `fees`);
    - parcelado ligado sem nenhuma linha de 2x a 12x: "Preencha a taxa de ao menos um número de parcelas, ou desligue o parcelado." (422, `fees`).
- **C187 (formas iniciais, Q467).** `garantirFormasIniciais(db)`, no mesmo arquivo, idempotente pelo `seed_key`:
  - cria, desligadas, sem conta e sem adquirente, com a taxa 1x de 0% e prazo 1: "Cielo" (`credito`, `seed_key` `inicial:cielo`), "Stone" (`credito`, `inicial:stone`), "Mercado Pago" (`outro`, `inicial:mercado-pago`) e "Mercado Livre" (`outro`, `inicial:mercado-livre`);
  - não cria a do nome X quando já existe forma cujo nome começa por X (sem diferença de maiúscula), ou quando existe adquirente ativa de nome X com taxa vigente. É isso que impede a "Stone" genérica na Central do Milho, mesmo se a tela for aberta antes do script de conversão rodar;
  - se o nome já está ocupado por outra forma, não cria e não recusa.
- **C188 (rotas do cadastro).** Finas, em `src/app/api/v1/emporio/payment-methods/`:
  - `GET` e `POST /payment-methods`;
  - `PATCH /payment-methods/[id]`;
  - `POST /payment-methods/[id]/archive` e `POST /payment-methods/[id]/unarchive`;
  - entram no `endpoints.ts` do `/docs/api`.
- **C189 (venda com forma, servidor).** Em `venderAction` (`emporio-vendas.ts`, bloco dos pagamentos ~1256):
  - aceita o pagamento `{ kind: "forma", payment_method_id, amount, installments? }`. O `pagamentoDeVendaSchema` (`src/lib/emporio/venda-schema.ts`) aceita `"forma"` e `payment_method_id`;
  - `installments` ausente vale 1. O `kind` gravado: `debito` na forma de débito; `credito_vista` em 1x; `credito_parcelado` acima de 1x;
  - conta, prazo, regra de dia útil e antecipação automática vêm da forma e da adquirente dela. `fee_pct`, `fee_fixed_amount` e `fee_amount` vêm da linha da forma para aquele número de parcelas (`taxaDoPagamentoCent`). `brand` e `fee_rate_id` ficam nulos; `acquirer_id` é o da forma; `payment_method_id` é gravado;
  - as parcelas (`CardReceivable`) nascem como hoje, com `datasDasParcelas(soldAt, days, n, regra)` e a antecipação automática da adquirente;
  - recusas, todas no campo `payments`:
    - forma não achada: "Forma de pagamento não encontrada." (404);
    - desligada: "A forma <nome> está desligada: ligue em Configurações ou escolha outra." (422);
    - arquivada: "A forma <nome> está arquivada: escolha outra." (422);
    - fora das lojas da forma, ou loja de outra empresa que a conta: "A forma <nome> não vale nesta loja." (422);
    - parcelas fora de 1 a 12: "As parcelas vão de 1 a 12." (422);
    - débito com mais de 1x, ou parcelado desligado: "A forma <nome> não aceita parcelado." (422);
    - sem linha para Nx: "A forma <nome> não tem taxa para Nx: cadastre em Configurações." (422);
    - taxa fixa que não cabe: o texto de hoje;
  - `editarVendaAction` passa pelo mesmo caminho (a substituição usa a taxa de hoje da forma). `cancelarVendaAction` não muda;
  - o caminho antigo (`kind` de cartão com `acquirer_id` e `brand`) continua aceito pela API e não muda.
- **C190 (leitura do balcão e efeitos em volta).**
  - `listarFormasDoBalcaoAction(db, ator, establishmentId)` devolve as formas ligadas, não arquivadas, que valem na loja: `{ id; name; kind; installments_enabled; days; business_day_rule; fees }`. Permissão: `vendedor_da_loja` da loja. Rota fina: `GET /api/v1/emporio/establishments/[id]/payment-methods`;
  - `emporio-primeiros-passos.ts` (~83): o passo do cartão passa a conferir "ao menos uma forma ligada", e o texto aponta para "Formas de pagamento" em Configurações;
  - o detalhe da venda (`vendas/[id]`) e o recibo (`emporio-impressao.ts` ~318) mostram o nome da forma quando o pagamento tem `payment_method_id`: "<forma>" no débito e no 1x, "<forma> em Nx" no parcelado. Sem forma, o rótulo de hoje.
- **C191 (conversão das taxas, Q467 e Q468).** Script `scripts/formas-de-pagamento-iniciais.ts`, no padrão de `scripts/zerar-estoque-conta.ts` (como ele escolhe o banco e o tenant):
  - padrão: ensaio, só imprime. `--gravar` escreve, numa transação por conta. `--conta=<tenant_id>` limita a uma conta. `--parcelado-desligado=<tenant_id>` (repetível) cria as formas de crédito dessa conta com o parcelado desligado e as taxas de 2x a 12x copiadas (Q451: a Da Mata);
  - lê as `CardFeeRate` vigentes hoje, de adquirente não arquivada. Família: `debito` vira forma `debito`; `credito_vista` e `credito_parcelado` viram forma `credito`;
  - para cada loja, adquirente e família monta a tabela: 1x da linha de débito ou de crédito à vista, e cada N de 2 a 12 da linha de parcelado que cobre N. A linha de cada N sai de `resolverTaxa` com a bandeira `visa_master` (a exata vence `qualquer`). Sem linha `visa_master` nem `qualquer`, usa a de maior `fee_pct` entre as bandeiras e avisa na saída;
  - prazo e conta vêm da linha 1x (ou da menor N). Divergência de prazo ou de conta dentro do grupo é avisada na saída;
  - as lojas com a mesma adquirente, família, conta, prazo e tabela viram uma forma só, com `all_establishments` falso e essas lojas;
  - nome: "<Adquirente> débito" ou "<Adquirente> crédito". Se o nome repetir na conta, recebe as lojas entre parênteses: "Stone crédito (Loja A, Loja B)";
  - a forma nasce ligada, com a adquirente e a conta da taxa, e `installments_enabled` verdadeiro quando há linha de 2x ou mais (salvo `--parcelado-desligado`). `seed_key`: `conversao:<acquirer_id>:<familia>:<ids das lojas em ordem>`. Rodar duas vezes não cria nada novo;
  - depois da conversão, chama `garantirFormasIniciais`;
  - a saída lista, por conta: cada forma, as lojas, a conta, o prazo, a tabela e os avisos;
  - registra no Histórico cada forma criada só se `registrarNoHistorico` puder ser chamado sem usuário. O relato diz o que achou.
- **C192 (tela de Configurações).**
  - Seção nova "Formas de pagamento", acima da seção de cartões: a lista (nome, tipo, conta, prazo, lojas, Ligada ou Desligada) e o painel de escrita de cada forma;
  - campos: Nome; Tipo ("Cartão de débito", "Cartão de crédito", "Outro (link de pagamento, marketplace)"); Conta de destino; Prazo em dias; Lojas ("Todas as lojas" ou a escolha); Maquininha (opcional, "A mesma do nome" por padrão); Ligada. No crédito e no outro, a chave "Aceita parcelado" e a tabela de taxa por parcelas (1x sempre; 2x a 12x com o parcelado ligado), em % e taxa fixa em R$. No débito, uma taxa só;
  - cada recusa aparece no seu campo (`name`, `kind`, `days`, `bank_account_id`, `establishment_ids`, `acquirer_id`, `fees`);
  - a forma inicial desligada mostra "Escolha a conta de destino para ligar.";
  - a tabela de taxas de hoje vira "Taxas antigas (só consulta)": sem criar, editar, renovar nem remover. A seção das adquirentes continua igual.
- **C193 (tela do Vender).**
  - os botões de forma passam a ser: Dinheiro, PIX, cada forma da loja (pelo nome, na ordem alfabética), Cheque, Boleto e Fiado. Débito, Crédito, Parcelado, bandeira e adquirente saem da tela;
  - na forma com parcelado, o seletor de parcelas mostra só 1x e os N que têm taxa;
  - a prévia do líquido usa a taxa da forma, com a mesma conta do servidor;
  - sem forma ligada na loja, nenhum botão de cartão aparece, e o aviso diz "Cadastre as formas de pagamento em Configurações.";
  - ao editar uma venda antiga com cartão, a linha vem sem forma escolhida, e quem edita escolhe;
  - a recusa do servidor aparece no rodapé dos pagamentos, como hoje.
- **C194 (Manual).** O Manual de Configurações e do Vender explica a forma de pagamento: o cadastro, a taxa por parcelas, o "Outro" para link de pagamento e marketplace, as lojas e as formas iniciais desligadas. Palavras de busca: "forma de pagamento", "link de pagamento", "taxa do cartão", "parcelado", "Mercado Livre", "maquininha".
- **O que NÃO muda:**
  - nenhuma venda antiga muda: taxa, parcelas e conta ficam como estão;
  - conciliação, conferência da parcela, antecipação e cancelamento com estorno da taxa;
  - a API antiga do cartão;
  - o enum `EmporioPaymentKind` e os relatórios que agrupam por ele.

## Global Constraints

- Invariantes do `CLAUDE.md`:
  - `tenant_id` só pelo client escopado, e os três models novos em `TENANT_SCOPED_MODELS`;
  - saldo nunca gravado;
  - regra em `src/lib/actions`;
  - nada de travessão;
  - nada de heredoc com escape;
  - migração antes do push na `main`.
- **Uma migração** (C185), gerada pelo fluxo do `CLAUDE.md` (`migrate diff` com a URL do Docker inline, depois `db:deploy` local). O `npm run test:drift` passa. No Neon, só no merge, com ensaio em ROLLBACK e autorização do usuário.
- **O script de conversão nunca roda com `--gravar` fora do banco local** sem autorização do usuário na conversa. O ensaio contra produção é só leitura, e fica para o encerramento.
- Toda action de escrita nova registra no Histórico e declara a guarda do período. `npm run check` com 0 falhas.
- Recusas com `field` quando pertencem a um campo, e em português. Dinheiro pelo formatador brasileiro. Tela só com tokens e o kit.
- Nenhuma asserção existente muda, salvo as que conferem os botões Débito, Crédito e Parcelado do Vender ou o passo do cartão nos primeiros passos. O relato cita cada arquivo.
- Subagentes nunca usam `run_in_background`. As URLs locais vão inline. Ninguém toca o Neon nem a conta Da Mata.
- Suítes novas: `test:m209` a `test:m212`, cada uma com a entrada no `package.json`.

## Review Focus

1. **Forma que muda entre abrir o Vender e fechar a venda:** a forma é desligada, arquivada ou tirada da loja depois que o balcão carregou. A venda recusa com o texto da C189, e nada é gravado (Task 3).
2. **Taxa mudada depois da venda:** a venda de ontem fica com a taxa e as parcelas de ontem, e a de hoje usa a taxa nova (Task 3).
3. **Parcelado sem taxa daquele N:** a forma tem 1x, 2x e 3x. A venda em 4x recusa com "não tem taxa para 4x", e a forma com parcelado desligado recusa 2x (Task 3).
4. **Conversão rodada duas vezes, ou depois da tela:** a segunda rodada não cria nada, e a "Stone" genérica não nasce onde há taxa da Stone, mesmo com a lista de formas aberta antes do script (Task 4).
5. **Loja de outra empresa:** a forma com "Todas as lojas" e conta da empresa A não aparece no balcão de uma loja da empresa B, e a venda por API nessa loja recusa (Tasks 2 e 3).

---

### Task 1: Schema das formas de pagamento (C185)

**Agente:** `servidor-dados`.

**Files:**
- Modify: `prisma/schema.prisma` (os três models novos, o enum, `EmporioSalePayment`, e as relações inversas em `Tenant`, `CardAcquirer`, `BankAccount` e `Establishment`)
- Modify: a lista `TENANT_SCOPED_MODELS`
- Create: `prisma/migrations/<timestamp>_formas_de_pagamento/migration.sql`

- [ ] Mudar o schema e gerar a migração conforme a C185. Tirar do SQL os `DROP INDEX` dos dois índices parciais.
- [ ] Aplicar no Docker com `db:deploy` (URL inline). Rodar `npx prisma generate`, `npm run test:isolation` e `npm run test:drift` (URL inline). Esperado: verdes.
- [ ] Commit (pela sessão principal): `Empório: formas de pagamento configuráveis (schema)`.

### Task 2: Cadastro das formas e formas iniciais (C186 a C188)

**Agente:** `servidor-acao`.

**Files:**
- Create: `src/lib/actions/emporio-formas-pagamento.ts`
- Create: as rotas da C188 em `src/app/api/v1/emporio/payment-methods/`
- Modify: `src/lib/emporio/historico.ts` (as ações novas), `src/app/(public)/docs/api/endpoints.ts`
- Test: `scripts/m209-emporio-formas-de-pagamento.test.ts` (`test:m209`)

**Interfaces:**
- Produces: `listarFormasAction`, `criarFormaAction`, `editarFormaAction`, `arquivarFormaAction`, `reativarFormaAction`, `garantirFormasIniciais(db)`, os tipos `EntradaDaForma` e `FormaView`, e as rotas.

- [ ] Escrever a `m209` antes, rodar e ver falhar:
  - criar uma forma de crédito com conta, prazo 30, parcelado ligado e taxas 1x, 2x e 3x. A `FormaView` devolve tudo, com a adquirente criada pelo nome da forma;
  - ligar uma forma sem `acquirer_id` quando já existe adquirente ativa com o mesmo nome: usa a existente, não cria outra;
  - cada recusa da C186, com o seu `field` e o seu texto;
  - Review Focus 5: com "Todas as lojas" e conta da empresa A, a escolha explícita de uma loja da empresa B recusa com `EMPRESAS_DIFERENTES`;
  - editar a taxa 2x: a forma passa a ter a taxa nova, e as outras linhas ficam;
  - arquivar e reativar: o nome continua ocupado enquanto arquivada; reativada sem conta volta desligada;
  - `garantirFormasIniciais` numa conta nova cria as quatro, desligadas; chamada de novo, não cria nada; numa conta com adquirente "Stone" com taxa vigente, não cria a "Stone";
  - um usuário `caixa` recebe 403 ao listar e ao criar;
  - cada escrita deixa uma linha no Histórico;
  - as rotas respondem e recusam como as actions, e um tenant não vê a forma do outro.
- [ ] Implementar a C186, a C187 e a C188.
- [ ] Rodar `test:m209`, `test:isolation` e `test:docs-api` (URL inline). Esperado: verdes. Rodar `npm run check` e `npx tsc --noEmit`.
- [ ] Commit: `Empório: cadastro das formas de pagamento e as formas iniciais desligadas`.

### Task 3: Vender com a forma de pagamento (C189 e C190)

**Agente:** `servidor-acao`.

**Files:**
- Modify: `src/lib/actions/emporio-vendas.ts` (`venderAction`, a leitura da venda), `src/lib/emporio/venda-schema.ts`
- Modify: `src/lib/actions/emporio-formas-pagamento.ts` (`listarFormasDoBalcaoAction`), `src/lib/actions/emporio-primeiros-passos.ts`, `src/lib/actions/emporio-impressao.ts`, `src/app/(public)/docs/api/endpoints.ts`
- Create: `src/app/api/v1/emporio/establishments/[id]/payment-methods/route.ts`
- Test: `scripts/m210-emporio-venda-com-forma.test.ts` (`test:m210`)

**Interfaces:**
- Consumes: `FormaView` e as actions da Task 2.
- Produces: o pagamento `{ kind: "forma", payment_method_id, amount, installments? }`; `listarFormasDoBalcaoAction` e a rota; o nome da forma na leitura da venda (`VendaView`, campo `payment_method_name` em cada pagamento).

- [ ] Escrever a `m210` antes, rodar e ver falhar:
  - venda de R$ 300 em 3x numa forma com 3x a 4%: o pagamento grava `credito_parcelado`, `installments` 3, `fee_pct` 4, `fee_amount` 12, `payment_method_id`, `brand` nulo, e nascem 3 `CardReceivable` na conta da forma, com as datas de `datasDasParcelas`;
  - débito e crédito 1x: `kind` `debito` e `credito_vista`, com a taxa 1x;
  - forma do tipo "outro" em 1x e em 2x: `credito_vista` e `credito_parcelado`;
  - Review Focus 1: desligar, arquivar e tirar a loja da forma; cada venda recusa com o seu texto, e nenhuma venda, pagamento ou parcela é gravado;
  - Review Focus 2: vender, mudar a taxa 1x, vender de novo. A primeira venda mantém `fee_amount` e as parcelas; a segunda usa a taxa nova;
  - Review Focus 3: 4x sem linha de 4x recusa; 2x com parcelado desligado recusa; 0x e 13x recusam com "As parcelas vão de 1 a 12.";
  - Review Focus 5: a venda numa loja da empresa B com a forma da empresa A recusa, e `listarFormasDoBalcaoAction` dessa loja não traz a forma;
  - a adquirente da forma com antecipação automática ligada: as parcelas do crédito nascem antecipadas, como no caminho antigo;
  - a substituição da venda (`editarVendaAction`) com forma grava o pagamento novo pela forma;
  - o caminho antigo (cartão com `acquirer_id` e `brand`) continua gravando igual;
  - o cancelamento de uma venda com forma estorna as parcelas como hoje;
  - os primeiros passos dão o passo do cartão como feito com uma forma ligada, e como pendente sem nenhuma;
  - a rota do balcão responde só ao vendedor da loja.
- [ ] Implementar a C189 e a C190.
- [ ] Rodar `test:m210` e as suítes do cartão e da venda: `test:m82`, `test:m103`, `test:m104`, `test:m120`, `test:m121`, `test:m159` (URL inline). Esperado: verdes. Rodar `npm run check` e `npx tsc --noEmit`.
- [ ] Commit: `Empório: a venda no cartão passa pela forma de pagamento`.

### Task 4: As taxas de hoje viram formas (C191)

**Agente:** `servidor-acao`.

**Files:**
- Create: `scripts/formas-de-pagamento-iniciais.ts`
- Test: `scripts/m211-emporio-conversao-das-taxas.test.ts` (`test:m211`), que chama a função exportada do script contra o banco local

**Interfaces:**
- Consumes: `garantirFormasIniciais` da Task 2.
- Produces: `converterTaxasEmFormas(opcoes: { gravar: boolean; contas?: string[]; parceladoDesligado: string[] }): Promise<RelatorioDaConversao>`, exportada; o script só lê os argumentos e chama a função.

- [ ] Escrever a `m211` antes, rodar e ver falhar, com um cenário local de duas lojas:
  - Stone com débito 1,5% e crédito à vista 3% nas duas lojas, mesma conta e prazo: nascem "Stone débito" e "Stone crédito", cada uma com as duas lojas, ligadas, com a conta e o prazo da taxa;
  - parcelado de 2x a 6x a 5% e de 7x a 12x a 8%: a forma de crédito tem `installments_enabled` e as linhas 2x a 12x com essas taxas;
  - linha da bandeira `visa_master` e linha `qualquer` para o mesmo N: vale a `visa_master`;
  - uma loja com taxa diferente: viram duas formas, com as lojas entre parênteses no nome;
  - `--parcelado-desligado` na conta: a forma de crédito nasce com o parcelado desligado e as linhas copiadas;
  - taxa encerrada (`valid_to` no passado) e adquirente arquivada: não viram forma;
  - Review Focus 4: rodar duas vezes não cria nada novo; a "Stone" genérica não nasce; "Cielo", "Mercado Pago" e "Mercado Livre" nascem desligadas; chamar `garantirFormasIniciais` antes da conversão também não cria a "Stone";
  - sem `gravar`, nada é escrito, e o relatório lista o que seria criado;
  - venda pela forma convertida dá a mesma taxa que a venda pelo caminho antigo, na mesma loja e no mesmo número de parcelas.
- [ ] Implementar a C191.
- [ ] Rodar `test:m211` e `test:m209` (URL inline). Rodar o script em ensaio contra o banco local e conferir a saída. Rodar `npm run check` e `npx tsc --noEmit`.
- [ ] Commit: `Empório: script que converte as taxas de cartão em formas de pagamento`.

### Task 5: Tela das formas em Configurações (C192)

**Agente:** `tela-pagina`.

**Files:**
- Create: `src/app/(dashboard)/emporio/configuracoes/_components/formas-pagamento-secao.tsx` e o painel de escrita da forma
- Modify: `src/app/(dashboard)/emporio/configuracoes/page.tsx`, `cartoes-secao.tsx` e `taxas-cartao-lista.tsx` (taxas antigas só consulta)

- [ ] Implementar a C192 com os componentes do kit (painel de escrita, `<Field>` com `error=`, `useAviso()`), dinheiro e porcentagem pelos formatadores brasileiros e só tokens. Os textos da C192 são literais.
- [ ] Rodar `npx tsc --noEmit`, `npm run check` e `npm run lint` nas pastas tocadas. Se o `next dev` estiver de pé, conferir no Chrome de testes, a 1280 e a 390 px.
- [ ] Commit: `Empório: tela das formas de pagamento em Configurações`.

### Task 6: Vender com a lista de formas (C193)

**Agente:** `tela-pagina`.

**Files:**
- Modify: `src/app/(dashboard)/emporio/_components/venda-campos-pagamento.tsx`, `venda-estado.ts`, `venda-rotulos.ts`, `balcao.tsx`, e o detalhe da venda em `src/app/(dashboard)/emporio/vendas/[id]/`

**Interfaces:**
- Consumes: a rota `GET /api/v1/emporio/establishments/[id]/payment-methods` e o pagamento `kind: "forma"` da Task 3; `payment_method_name` na leitura da venda.

- [ ] Implementar a C193, e no detalhe da venda o nome da forma da C190. A prévia do líquido usa `taxaDoPagamentoCent` com a linha da forma.
- [ ] Rodar `npx tsc --noEmit`, `npm run check` e `npm run lint` nas pastas tocadas, e `test:m132` e `test:m136` (URL inline). Se o `next dev` estiver de pé, conferir no Chrome de testes, a 1280 e a 390 px.
- [ ] Commit: `Empório: o Vender mostra as formas de pagamento da loja`.

### Task 7: Manual, prova viva e figuras

**Agente:** `prova-viva`.

**Files:**
- Modify: o Manual de Configurações e do Vender (`manual/_conteudo/*` e `indice.ts`), com as palavras da C194
- Create: `scripts/navegador/emporio-formas-de-pagamento.py` e o cenário dele
- Modify: os roteiros que clicam em Débito, Crédito ou Parcelado no balcão (achar por `credito_parcelado`, `Débito` e `Parcelado` em `scripts/navegador/`)
- Test: `scripts/m212-emporio-busca-do-manual-onda5a.test.ts` (`test:m212`): "link de pagamento" e "forma de pagamento" acham a parte das formas, e "Mercado Livre" também

- [ ] O roteiro prova pela tela:
  - criar uma forma "Link Mercado Pago" do tipo Outro, com conta, parcelado e taxas 1x e 2x, e ver a recusa de ligar sem conta aparecer no campo;
  - ligar a forma inicial "Cielo" escolhendo a conta;
  - vender em 2x pela forma nova no Vender, e ver o líquido certo na prévia e o nome da forma no detalhe da venda;
  - a venda nas parcelas a receber do cartão;
  - a 390 px, o painel da forma e os botões do Vender.

  Ele nasce provado nos dois sentidos.
- [ ] Ajustar e rodar os roteiros do balcão e do cartão: `emporio-cartoes`, `emporio-antecipacao`, `emporio-f3b`, `emporio-taxas-encerradas` e os do balcão que o ajuste tocar. Esperado: verdes.
- [ ] Refazer as figuras do Manual que mostram os botões de pagamento do Vender e a seção de cartões de Configurações (`FIGURAS=<ids>`, uma de cada vez).
- [ ] Commit: `Roteiro e Manual: formas de pagamento, Onda 5a`.

## Encerramento

1. `npm run test:all` com as URLs locais, sem roteiro rodando ao mesmo tempo. A `m155` (dívida 5.52) não conta.
2. O juiz (`prova-juiz`, sonnet) julga o range.
3. A dívida 5.56 recebe o que ficou de fora.
4. O script de conversão roda em ensaio contra produção (só leitura). A saída vai para o usuário conferir as formas de cada conta, e ele diz quais contas recebem `--parcelado-desligado`.
5. Atualizar o handoff ("em produção após o merge") antes do merge.
6. Pedir ao usuário o ensaio da migração, a migração, o merge, o push e a conversão com `--gravar` em produção.
7. Antes do push na `main`, a migração vai ao Neon com ensaio em ROLLBACK. O ensaio confere que nenhuma linha existente muda (só tabelas novas e uma coluna nula). A conversão com `--gravar` roda depois do deploy verde.
