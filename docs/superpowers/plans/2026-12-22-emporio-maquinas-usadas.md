# Empório: máquinas e implementos usados, etapa 1 (plano de implementação)

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: `superpowers:subagent-driven-development` (recomendada) ou `superpowers:executing-plans`, com os campos e as regras de commit da skill `orquestrar-ondas`. Os passos usam caixa de seleção (`- [ ]`).

**Objetivo:** cada máquina usada tem uma ficha que soma compra, frete e reforma, e a venda dela grava esse custo, sem contar nada duas vezes.

**Arquitetura:** a máquina é um `EmporioProduct` de uma unidade com uma ficha 1 para 1. Cada custo é uma linha que aponta para a sua origem (saída de estoque ou conta a pagar), sem valor gravado. As contas da reforma ficam num centro de sistema novo, fora das linhas da DRE; a venda lê o acumulado em `planejarBaixa`, e é só ali que o custo da venda muda.

**Tecnologia:** Next.js 16, Prisma 7, Postgres, Zod 4, `@vercel/blob` (só na T9).

**Spec que manda:** [2026-12-22-emporio-maquinas-usadas-design.md](../specs/2026-12-22-emporio-maquinas-usadas-design.md) (Q527 a Q538). Quem executa lê os dois.

**Branch:** `emporio-maquinas-usadas`, a partir da `main` `107e7e2e`. **Tem migração.**

## Restrições globais

- Texto de tela, mensagem, comentário e commit em português. Nunca o travessão (U+2014).
- `tenant_id` nunca vem do client: client escopado e `scoped(...)`. Os 3 models novos entram em `TENANT_SCOPED_MODELS`.
- O custo acumulado nunca é gravado (invariante 2). Não tocar `src/lib/emporio/custo-medio.ts`.
- Regra em `src/lib/actions/*`; rota fina com `guardEmporio`, Zod (`apiErroDeZod`) e `respostaDaAction`. Ordem: action, rota, tela.
- Recusa de campo leva o 4º parâmetro de `fail()`, com o nome da API, igual ao `id` do `<Field>`.
- Toda action de escrita chama `registrarNoHistorico` e `guardaDoPeriodo` (ou `semEfeitoNoPeriodo` com motivo): conferências 19 e 22 do `npm run check`.
- Toda escrita da ficha roda em `runSerializableTenantTransaction`: é o que impede lançar custo e vender ao mesmo tempo.
- Banco sempre local, com a URL inline: `DATABASE_URL="postgresql://tibe:tibe@127.0.0.1:55432/tibe_dev?schema=public" REDIS_URL="redis://127.0.0.1:56379"`. Abaixo, `<LOCAL>` é esse prefixo. Nada roda contra produção.
- Subagente não commita e não usa `git stash`, `reset`, `checkout` nem `restore`. A sessão principal commita uma tarefa por vez, com o `HEAD` fresco, e é a única que edita `package.json` (as entradas `test:mNNN`).
- Repositório público: nenhum token, URL de blob, dado da cliente ou arquivo real em commit. Nunca `vercel env pull`.
- Fim de tarefa que mexe em `src/`: `npx tsc --noEmit`, `npm run lint` e `npm run check` limpos.
- Merge, push na `main`, deploy e escrita no Neon são do usuário, autorizados na conversa, a cada vez.

## Foco da revisão

Cinco casos que a spec implica e que mais podem morder quem usa. O teste de cada um está na tarefa dona.

1. **Toque duplo em Salvar** (celular, sinal ruim): uma máquina só, uma compra só, uma conta só. T3 e T4.
2. **Máquina que já era nossa, comprada num mês já fechado:** a entrada precisa ser aceita, porque é o caso comum. T3.
3. **Venda feita por outra loja**, ainda mais se ela permite estoque negativo: recusa, a máquina fica na loja dela. T5.
4. **A mesma máquina em duas linhas da venda:** recusa, sem depender do saldo. T5.
5. **Conta da reforma mexida pelo A pagar**, fora da ficha: antes da venda, o custo acompanha; depois, corrigir, arquivar e trazer do arquivo são recusados. T4 e T5.

## Decisões deste plano (a spec deixou em aberto)

| ponto | decisão |
|---|---|
| Data da entrada "já era nossa" | `entry_date` fica na ficha (dias em estoque). A movimentação `implantacao` é de hoje, como em `implantarEstoqueAction`; assim mês fechado não atrapalha |
| Data da peça do estoque | `occurred_at` fica na linha de custo. A saída `utilizacao` é de hoje, pelo custo vigente de hoje, como em `registrarPerdaAction` |
| Custo digitado errado em "já era nossa" | A edição da ficha aceita `entry_cost` e `entry_date` até a venda: cancela a movimentação e cria outra |
| Peça sem custo conhecido no estoque | Recusa: "Este produto está sem custo no estoque. Informe o custo dele antes de lançar na máquina." |
| Vendida | Existe item da máquina em venda não cancelada. Como devolução é recusada, equivale a saldo zero |
| Arquivar a máquina | Só sem entrada, sem custo ativo e não vendida (cadastro feito por engano) |
| Preço | Quem cadastra sem `gestor_da_loja` não define preço: recusa no campo `price`, e a tela esconde o campo |
| Ligar parcelas | Vão juntas as contas da mesma nota recebida **e do mesmo centro**. A tela mostra quantas são e o total antes de confirmar |
| Desligar conta com o centro antigo inutilizável | Se ele sumiu, foi desativado ou ganhou filhos, a conta vai para `a_classificar` |
| Regime de caixa | Conta paga do centro novo cai em "Pagamento de mercadorias", como a compra |
| Uma origem em no máximo uma linha ativa | `stock_movement_id` é `@unique`; a conta é conferida na transação serializável. Sem índice parcial novo, que o `migrate diff` tentaria derrubar |

## Contratos (decididos aqui, ninguém inventa na execução)

### Rotas, todas em `/api/v1/emporio/used-machines`

| rota | corpo ou query | resposta |
|---|---|---|
| `GET /` | `establishment_id`, `stage` (`em_reforma`, `disponivel`, `vendida`) | `{ machines, summary: { count, capital } }` (só as não vendidas no resumo) |
| `POST /` | `operation_key, establishment_id, machine_type, brand, model, year, serial, hour_meter, stage, notes, price, entry_mode, entry_date, entry_cost, purchase` | 201 `MaquinaView`; 200 na chave repetida |
| `GET /[id]` | | `MaquinaView` |
| `PATCH /[id]` | os mesmos dados, parciais, menos `establishment_id`, `entry_mode` e `purchase` | `MaquinaView` |
| `POST /[id]/archive` | | `MaquinaView` |
| `POST /[id]/costs` | `operation_key, kind, description, occurred_at` e: `product_id, presentation_id, quantity` (peça) ou `supplier_id, amount, due_date` (conta) ou `financial_entry_id` (ligar) | 201 `MaquinaView` |
| `DELETE /[id]/costs/[costId]` | | `MaquinaView` |
| `GET /[id]/linkable-entries` | `q` | `ContaParaLigarView[]` (até 50) |
| `POST /[id]/attachments/token` | corpo do `handleUpload` | o que o `handleUpload` devolve |
| `POST /[id]/attachments` | `pathname, file_name` | 201 `AnexoView` |
| `GET` e `DELETE /[id]/attachments/[attachmentId]` | | o arquivo; `{ id }` |

`purchase` = `{ supplier_id, purchased_at, received, freight, item_total, payment, confirmar_saldo_negativo }`, com o mesmo `payment` de `POST /purchases`. A recusa que vier com `field: "items"` sai como `item_total`. `product_id` do custo é o id do `EmporioProduct`.

### Recusas novas

| code | status, field | texto |
|---|---|---|
| `MACHINE_SOLD` | 409 | "Esta máquina já foi vendida." Na ficha: "Esta máquina já foi vendida: o custo dela está fechado." |
| `MACHINE_NO_ENTRY` | 409, `items` | "Lance a entrada da máquina antes de vender." |
| `MACHINE_NOT_AVAILABLE` | 409, `items` | "Marque a máquina como Disponível antes de vender." |
| `MACHINE_OTHER_STORE` | 409, `items` na venda, `establishment_id` na compra | "Esta máquina fica na loja {nome}." |
| `MACHINE_QUANTITY` | 422, `items` | "Máquina se vende e se compra uma por vez: a quantidade é 1." |
| `MACHINE_ALREADY_ENTERED` | 409, `items` | "Esta máquina já tem uma entrada lançada. Para lançar outra, cancele a primeira." |
| `MACHINE_NO_RETURN` | 409, `items` | "Venda com máquina usada não tem devolução nem troca. Edite a venda para tirar outro item, ou cancele a venda." |
| `MACHINE_NO_TRANSFER` | 409, `items` | "Máquina usada não se transfere entre lojas." |
| `USE_MACHINE_PAGE` | 409 | "Este produto é uma máquina usada: mexa nele pela ficha, em Máquinas usadas." |
| `COST_CENTER_RESERVED` | 409, `cost_center_id` | "Estoque de máquinas usadas só recebe lançamento pela ficha da máquina. Escolha outro centro." |
| `ENTRY_IN_MACHINE` | 409, `cost_center_id` | "Esta conta está ligada à máquina {código}. Desfaça na ficha antes de mudar o centro." |
| `ENTRY_IN_SOLD_MACHINE` | 409, o campo da action | "Esta conta faz parte do custo da máquina {código}, já vendida: não dá para mudar." |
| `COST_ALREADY_LINKED` | 409, `financial_entry_id` | "Esta conta já está ligada à máquina {código}." |
| `ENTRY_NOT_LINKABLE` | 422, `financial_entry_id` | "Só dá para ligar conta avulsa desta loja, não cancelada. Compra de mercadoria, despesa fixa e despesa de venda não entram." |
| `PART_WITHOUT_COST` | 422, `product_id` | ver a tabela de decisões |
| `COST_PAID` | 409 | "Esta conta já foi paga. Estorne o pagamento no A pagar antes de desfazer." |

## Arquivos

| arquivo | responsabilidade | tarefa |
|---|---|---|
| `prisma/schema.prisma` e migração | 3 models, 3 enums, 1 valor de enum | T1 |
| `src/lib/emporio/custo-da-maquina.ts` | função pura do acumulado | T2 |
| `src/lib/emporio/maquina.ts` | leitura e recusas comuns, usadas pelas outras actions | T3 |
| `src/lib/actions/emporio-maquinas-usadas.ts` | cadastro, entradas, leitura | T3 |
| `src/lib/actions/emporio-maquinas-custos.ts` | lançar, ligar, desfazer | T4 |
| `src/lib/actions/emporio-maquinas-anexos.ts` | anexos | T9 |
| `src/app/api/v1/emporio/used-machines/**` | rotas | T7, T9 |
| `src/app/(dashboard)/emporio/maquinas-usadas/**` | lista e ficha | T8, T9 |
| `scripts/_maquina-de-teste.ts` | montagem das suítes m246 a m250 | T3 |

---

### Task T1: Schema, migração, centro de sistema e chaves

**Agente:** `servidor-dados`
**Arquivos:** `prisma/schema.prisma`, `prisma/migrations/20261222120000_emporio_maquinas_usadas/migration.sql`, `src/lib/prisma.ts`, `src/lib/emporio/nos-de-sistema.ts`, `src/lib/emporio/estrutura.ts`, `src/lib/emporio/entra-na-dre.ts`, `src/lib/actions/emporio-dre-caixa.ts`, `src/lib/emporio/numeracao.ts`, `src/lib/emporio/historico.ts`, `src/lib/actions/emporio-centros-de-custo.ts` (só o comentário dos 14), `scripts/m239-*.ts`
**Depende-de:** nenhuma

**Produz:**
- Enums: `EmporioMachineType` (`trator, colheitadeira, plantadeira, pulverizador, implemento, outro`), `EmporioMachineStage` (`em_reforma, disponivel`), `EmporioMachineCostKind` (`peca_estoque, peca_comprada, servico, pneu, pintura, outro`).
- `EmporioUsedMachine`: `id, tenant_id, emporio_product_id @unique, establishment_id, code, operation_key, machine_type, brand, model, year Int?, serial?, hour_meter Decimal(12,1)?, stage, entry_date?, notes?, archived_at?, created_by_user_id?, updated_by_user_id?, created_at, updated_at`. `@@unique([tenant_id, code])`, `@@unique([tenant_id, operation_key])`. Produto e loja com `onDelete: NoAction`. Relação inversa em `EmporioProduct`: `used_machine`.
- `EmporioUsedMachineCost`: `id, tenant_id, machine_id, kind, description, occurred_at, operation_key?, stock_movement_id? @unique, financial_entry_id?, linked Boolean @default(false), previous_cost_center_id?, canceled_at?, canceled_by_user_id?, created_by_user_id?, created_at`. `@@unique([tenant_id, operation_key])`, `@@index([financial_entry_id])`. Movimentação e conta com `onDelete: NoAction`, como em `EmporioReceivedInvoiceEntry` (`Restrict` barraria a exclusão em cascata da conta, que as suítes usam).
- `EmporioUsedMachineAttachment`: `id, tenant_id, machine_id, file_name, mime_type, size_bytes Int, pathname, uploaded_by_user_id?, created_at, deleted_at?`. `@@unique([tenant_id, pathname])`.
- `EmporioCostCenterSystemKey.estoque_maquinas_usadas`, nome "Estoque de máquinas usadas", tipo `despesa`.
- `ChaveDoContador` ganha `"maquina"`. `ACOES_DO_HISTORICO` ganha `maquina.criar`, `.editar`, `.situacao`, `.arquivar`, `.entrada.corrigir`, `.custo.lancar`, `.custo.ligar`, `.custo.desfazer`, `.anexo.enviar`, `.anexo.apagar`; o alvo `maquina` leva a `/emporio/maquinas-usadas/{id}`.

- [ ] **1. Teste que falha.** Na `m239`, troque 14 por 15 nas duas contagens e acrescente `estoque_maquinas_usadas: { nome: "Estoque de máquinas usadas", tipo: "despesa" }` ao mapa esperado. Acrescente:

```ts
check("fica fora das linhas da DRE", CHAVES_FORA_DAS_LINHAS.includes("estoque_maquinas_usadas"));
check("o nome é travado", nomeTravado({ system_key: "estoque_maquinas_usadas", parent_id: "x", type: "despesa" }) === "Estoque de máquinas usadas");
```

  Rode `npm run test:m239`: reprova.
- [ ] **2. Schema e migração.** Gere o SQL com `<LOCAL> npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`. Remova os `DROP INDEX` de `WhatsAppProviderConfig_one_active` e `AnimalBatch_tenant_ear_tag_key`. Acrescente à mão o CHECK de origem única:

```sql
ALTER TABLE "EmporioUsedMachineCost" ADD CONSTRAINT "EmporioUsedMachineCost_uma_origem"
  CHECK (("stock_movement_id" IS NULL) <> ("financial_entry_id" IS NULL));
```

  A migração não cria o nó: o Postgres não deixa usar o valor novo do enum na mesma transação, e `idDoCentroDeSistema` já cria sob demanda.
- [ ] **3. Código.** O valor novo vai no fim de `ORDEM_DOS_NOS` (a `sort_order` das outras não muda) e em `CHAVES_FORA_DAS_LINHAS`. Em `emporio-dre-caixa.ts:177`, `mercadorias` passa a valer também para a chave nova. Troque "14" por "15" nos comentários. Os 3 models entram em `TENANT_SCOPED_MODELS`.
- [ ] **4. Aplique e confira.** `<LOCAL> npm run db:deploy`, `npx prisma generate`. Depois `test:m239`, `test:m138`, `test:m164`, `test:m165`, `test:isolation`, `test:drift` e as suítes da DRE, todas com `<LOCAL>`. Esperado: verdes. Se `m138`, `m164` ou `m165` contarem nós, o número sobe em 1.
- [ ] **5. Prova da conta antiga.** Na `m138`, caso novo: apague o nó `estoque_maquinas_usadas` de uma conta já estruturada, chame `idDoCentroDeSistema(tx, "estoque_maquinas_usadas")` e confira que ele nasce sob a raiz de despesa, uma vez só em duas chamadas.
- [ ] **6. Commit** (sessão principal): `Máquinas usadas: schema, migração e o centro de sistema fora da DRE`.

### Task T2: Função pura do custo acumulado

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/custo-da-maquina.ts`, `scripts/m245-emporio-custo-da-maquina.test.ts`
**Depende-de:** nenhuma (mesma onda da T1)

**Produz:**

```ts
export type LinhaDeCusto = {
  canceled_at: Date | null;
  movimento: { quantity: number; unit_cost: number | null; canceled_at: Date | null } | null;
  conta: { amount: number; status: string } | null;
};
export type Aquisicao = { quantity: number; unit_cost: number | null };
/** Em reais, 2 casas. `null` quando a linha não conta (desfeita, ou origem cancelada). */
export function valorDaLinha(l: LinhaDeCusto): number | null;
export function custoDaMaquina(a: Aquisicao | null, linhas: LinhaDeCusto[]): { aquisicao: number | null; reforma: number; total: number };
```

- [ ] **1. Suíte `m245`** (sem banco, no molde da `m244`), com estes casos:

```ts
const linha = (x: Partial<LinhaDeCusto>): LinhaDeCusto => ({ canceled_at: null, movimento: null, conta: null, ...x });
const conta = (amount: number, status = "pending") => linha({ conta: { amount, status } });
const peca = (quantity: number, unit_cost: number | null, canceled_at: Date | null = null) => linha({ movimento: { quantity, unit_cost, canceled_at } });
const dia = new Date("2026-12-01T12:00:00Z");

const c = custoDaMaquina({ quantity: 1, unit_cost: 50800 }, [conta(1200, "paid"), conta(300.1), peca(3, 33.3333)]);
check("compra com frete", c.aquisicao === 50800);
check("reforma: 1200 + 300,10 + 100,00", c.reforma === 1600.1, String(c.reforma));
check("total", c.total === 52400.1, String(c.total));
check("0,10 + 0,20 sem deriva", custoDaMaquina(null, [conta(0.1), conta(0.2)]).reforma === 0.3);
check("linha desfeita não soma", valorDaLinha({ ...conta(10), canceled_at: dia }) === null);
check("conta cancelada não soma", valorDaLinha(conta(10, "cancelled")) === null);
check("movimentação cancelada não soma", valorDaLinha(peca(1, 10, dia)) === null);
check("sem entrada: aquisição nula, total é a reforma", custoDaMaquina(null, [conta(5)]).aquisicao === null && custoDaMaquina(null, [conta(5)]).total === 5);
```

- [ ] **2.** `npm run test:m245` reprova (módulo não existe). **3.** Implemente, somando em centavos. **4.** Passa. **5. Commit:** `Máquinas usadas: o custo acumulado é a soma das origens`.

### Task T3: Cadastro, três entradas e a trava da segunda entrada

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/emporio/maquina.ts`, `src/lib/actions/emporio-maquinas-usadas.ts`, `src/lib/actions/emporio-compras.ts`, `scripts/_maquina-de-teste.ts`, `scripts/m246-emporio-maquinas-cadastro.test.ts`
**Depende-de:** T1, T2

**Consome:** `custoDaMaquina`; `planejarCompra` e `gravarCompraNaTx`; `proximoNumero(tx, "maquina")` e `formatarNumero`; `runSerializableTenantTransaction`.

**Produz** em `src/lib/emporio/maquina.ts`:

```ts
export const NAO_E_MAQUINA = { used_machine: { is: null } } satisfies Prisma.EmporioProductWhereInput;
export type MaquinaLida = { id: string; code: string; name: string; emporio_product_id: string; establishment_id: string; establishment_name: string; stage: EmporioMachineStage; tem_entrada: boolean; venda_id: string | null; custo: { aquisicao: number | null; reforma: number; total: number } };
/** Uma por EmporioProduct que é máquina; os outros ids ficam fora do mapa. */
export async function lerMaquinas(tx: Tx, emporioProductIds: string[]): Promise<Map<string, MaquinaLida>>;
export async function recusaDeEntrada(tx: Tx, lojaId: string, itens: { emporio_product_id: string; quantity: number }[]): Promise<ActionFail | null>;
export async function recusaSeMaquina(tx: Tx, emporioProductIds: string[], recusa: () => ActionFail): Promise<ActionFail | null>;
```

`tem_entrada` = movimentação `compra` ou `implantacao` não cancelada. `venda_id` = item em venda não cancelada.

**Produz** em `emporio-maquinas-usadas.ts`: `listarMaquinasAction(db, ator, { establishment_id?, stage? })`, `lerMaquinaAction(db, ator, id)`, `criarMaquinaAction(db, ator, input)` (devolve `MaquinaView & { replayed: boolean }`), `editarMaquinaAction(db, ator, id, input)`, `arquivarMaquinaAction(db, ator, id)`.

```ts
export type MaquinaLinhaView = { id: string; code: string; name: string; machine_type: string; establishment_id: string; establishment_name: string; stage: "em_reforma" | "disponivel" | "vendida"; entry_state: "recebida" | "compra_pendente" | "aguardando_nota"; entry_date: string | null; days_in_stock: number | null; cost_total: number; price: number | null; cost_above_price: boolean };
export type CustoView = { id: string; kind: string; description: string; occurred_at: string; amount: number | null; origin: "estoque" | "conta" | "conta_ligada"; stock_movement_id: string | null; financial_entry_id: string | null; entry_status: string | null; canceled_at: string | null; can_undo: boolean };
export type MaquinaView = MaquinaLinhaView & { emporio_product_id: string; presentation_id: string; brand: string; model: string; year: number | null; serial: string | null; hour_meter: number | null; notes: string | null; archived_at: string | null; entry: { mode: "purchase" | "owned"; purchase_id: string | null; cost: number | null } | null; costs: CustoView[]; cost_acquisition: number | null; cost_repair: number; sale: { id: string; number: number; sold_at: string; price: number; cost: number; margin: number } | null; attachments: { id: string; file_name: string; mime_type: string; size_bytes: number; created_at: string }[] };
```

Regras:
- Ver: `fora_do_caixa` e loja visível. Escrever: `chave:lancar_compra` e loja visível.
- Obrigatórios: `establishment_id`, `machine_type`, `brand`, `model`, `entry_mode`. `year` entre 1900 e o ano atual mais 1. `stage` nasce `em_reforma` sem escolha.
- Nome do produto: `{Tipo} {marca} {modelo} {ano} ({código})`, sem o ano quando nulo; refeito na edição. Produto com `created_in_emporio: true` (some das listas da fazenda), `base_unit: "unidade"`, `internal_code` igual ao código, categoria "Máquinas usadas" criada se faltar, e uma apresentação "Unidade" de `base_qty` 1, não lacrada.
- Produto, ficha, preço e entrada nascem numa transação só: compra recusada não deixa ficha órfã. Como `planejarCompra` lê o produto pelo banco, chame-a com o client da transação, depois de criar o produto.
- `owned` exige `entry_cost` maior que zero e `entry_date` não futura.
- `recusaDeEntrada` é chamada no começo de `gravarCompraNaTx`: quantidade 1, loja da máquina, nenhuma entrada viva. Compra não cancelada e ainda não recebida conta como entrada. A nota recebida passa pelo mesmo ponto.
- `cancelarCompraAction` passa a usar `runSerializableTenantTransaction` e recusa com `MACHINE_SOLD` se um item é máquina vendida.
- `editarMaquinaAction` recusa máquina vendida. `margin` = preço do item já com desconto, menos o custo congelado.

- [ ] **1. Montagem** `scripts/_maquina-de-teste.ts`: conta com 2 lojas (a segunda com `allow_negative_stock`), dono, gestor, vendedor com e sem `lancar_compra`, fornecedor, cliente, um produto comum com saldo 10 a R$ 25,00, e `novaMaquina(mundo, extra?)`.
- [ ] **2. Suíte `m246` que falha**, com estas asserções:
  - compra a prazo de 50.000 com frete 800: código `MAQ-000001`, `cost_acquisition === 50800`, `entry_state === "recebida"`, conta a pagar no centro `mercadorias`; a segunda máquina é `MAQ-000002`;
  - `awaiting_invoice`: `entry_state === "aguardando_nota"`, `cost_total === 0`; depois, `criarCompraAction` com o produto da máquina a deixa "recebida";
  - `owned` de 30.000: 1 movimentação `implantacao`, nenhum `FinancialEntry` novo;
  - **foco 2:** `owned` com `entry_date` em mês fechado é aceita, e `entry_date` volta igual;
  - **foco 1:** a mesma `operation_key` duas vezes, em sequência e em `Promise.all`: 1 máquina, 1 compra, `replayed: true` na repetida;
  - segunda entrada recusada nos pares compra e compra, `owned` e compra, compra pendente e compra: `MACHINE_ALREADY_ENTERED`;
  - compra com quantidade 2: `MACHINE_QUANTITY`; compra em outra loja: `MACHINE_OTHER_STORE`;
  - cancelar a compra volta a "aguardando_nota", e uma compra nova é aceita;
  - compra recusada (sem fornecedor ou com pagamento inválido): nenhum produto nem ficha gravados;
  - corrigir `entry_cost` de 30.000 para 31.000: acumulado 31.000 e uma só movimentação viva;
  - vendedor sem a chave: 403; vendedor com a chave e `price`: recusa no campo `price`;
  - arquivar com entrada: recusa; sem entrada: arquiva a ficha e o produto;
  - isolamento: a conta B recebe 404 ao ler e editar, e a lista dela vem vazia.
- [ ] **3.** `<LOCAL> npm run test:m246` reprova. **4.** Implemente. **5.** Passa, junto com as suítes de compras e de notas (`grep -l "emporio-compras\|emporio-notas" scripts/m*.test.ts`). **6. Commit:** `Máquinas usadas: ficha, código MAQ e as três entradas, uma só por máquina`.

### Task T4: Custos da reforma: lançar, ligar e desfazer

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-maquinas-custos.ts`, `src/lib/emporio/maquina.ts`, `src/lib/actions/emporio-despesas.ts`, `src/lib/actions/emporio-centros-de-custo.ts`, `scripts/m247-emporio-maquinas-custos.test.ts`
**Depende-de:** T3

**Consome:** `lerMaquinas`, `lerMaquinaAction`, `validarContaAvulsa`, `gravarContaAvulsaNaTx`, `custoVigente`, `idDoCentroDeSistema`.

**Produz:**

```ts
// emporio-maquinas-custos.ts
export async function lancarCustoAction(db, ator, machineId: string, input: LancarCustoInput): Promise<ActionResult<MaquinaView>>;
export async function ligarContaAction(db, ator, machineId: string, input: { kind: Exclude<EmporioMachineCostKind, "peca_estoque">; description?: string | null; occurred_at?: Date; financial_entry_id: string }): Promise<ActionResult<MaquinaView>>;
export async function desfazerCustoAction(db, ator, machineId: string, costId: string): Promise<ActionResult<MaquinaView>>;
export async function listarContasParaLigarAction(db, ator, machineId: string, q?: string): Promise<ActionResult<ContaParaLigarView[]>>;
export type ContaParaLigarView = { id: string; description: string; supplier_name: string | null; amount: number; due_date: string | null; status: string; installments_count: number; installments_total: number };
// maquina.ts
export async function recusaDeContaEmMaquinaVendida(tx: Tx, entryId: string, field: string): Promise<ActionFail | null>;
// emporio-centros-de-custo.ts
export async function exigirFolhaAtiva(tx: Tx, id: string, tipo: Tipo, opts?: { daFichaDaMaquina?: boolean }): Promise<ActionFail | null>;
```

`validarContaAvulsa` e `gravarContaAvulsaNaTx` recebem e repassam `daFichaDaMaquina`. Sem ela, o centro novo é recusado com `COST_CENTER_RESERVED` (Q538).

Regras:
- **Período (Q533):** lançar, ligar e desfazer passam por `guardaDoPeriodo` com `{ companyId, data: occurred_at, tipo: "economico", field: "occurred_at" }`. Data futura: 422. Padrão: hoje.
- **Ligar e desligar** somam as duas guardas de `reclassificarLancamentoAction`: o mês do vencimento (econômico) e o mês de cada baixa (financeiro), para cada parcela.
- **Peça:** produto comum, não máquina; lacrado, fração e saldo como em `registrarPerdaAction`; `movement_type: "utilizacao"`.
- **Ligáveis:** `entry_type expense`, `related_module "emporio"`, `emporio_manual: true`, mesma loja, status diferente de `cancelled`, sem `fixed_occurrence` nem `sale_variable_expense`, sem linha de custo ativa.
- **Desfazer:** peça cancela a movimentação; conta da ficha em aberto é cancelada (com aprovação ou encontro vivo, as recusas de `cancelarContaAction`), com baixa viva recusa `COST_PAID`; conta ligada volta ao centro anterior. As parcelas ligadas juntas se desligam juntas.
- `reclassificarLancamentoAction` recusa com `ENTRY_IN_MACHINE` se há linha ativa. `corrigirDespesaAction`, `cancelarContaAction` e `desarquivarContaAction` chamam `recusaDeContaEmMaquinaVendida`.

- [ ] **1. Suíte `m247` que falha:**
  - peça: 2 unidades a R$ 25,00: `cost_repair === 50`, saldo do produto de 10 para 8, nenhum `FinancialEntry`;
  - serviço de 1.200: conta pendente no centro `estoque_maquinas_usadas`, com o fornecedor; `cost_repair === 1250`;
  - **DRE do mês:** as linhas de despesa são iguais antes e depois do serviço; no regime de caixa, a conta paga entra em `pagamento_mercadorias`;
  - **foco 1:** a mesma `operation_key` duas vezes gera 1 conta e 1 linha;
  - **foco 5, antes da venda:** corrigir a conta de 1.200 para 1.300 pelo A pagar leva o custo junto; arquivar tira da soma; trazer do arquivo devolve;
  - ligar conta avulsa de 400 já paga: sai da DRE do mês dela, o centro muda, `linked` verdadeiro; desligar volta ao centro anterior, e a conta segue paga;
  - ligar 1 de 3 parcelas da mesma nota e centro: as 3 ligadas, `installments_total` igual à soma;
  - não ligáveis: de compra, fixa, de venda, cancelada, de outra loja (`ENTRY_NOT_LINKABLE`); já ligada (`COST_ALREADY_LINKED`);
  - centro anterior desativado antes de desligar: a conta vai para `a_classificar`;
  - mês fechado recusa: custo com `occurred_at` nele, ligar conta com vencimento nele, desfazer linha dele;
  - `COST_CENTER_RESERVED` em conta avulsa, despesa fixa, regra variável, lançamento direto, nota recebida e reclassificar; `ENTRY_IN_MACHINE` ao reclassificar conta ligada;
  - peça sem custo: `PART_WITHOUT_COST`; peça além do saldo: `INSUFFICIENT_STOCK`; máquina como peça: `USE_MACHINE_PAGE`;
  - desfazer conta paga: `COST_PAID`; desfazer peça: saldo volta a 10;
  - Vendeu, Pagou: a saída de peça não cria `SaleVariableExpense` e não aparece na lista dele;
  - isolamento: a conta B não lança, não liga e não desfaz.
- [ ] **2.** Reprova. **3.** Implemente. **4.** Passa, junto com `m138`, `m164`, `m165`, `m239` e as suítes de despesas, DRE e fechamento. **5. Commit:** `Máquinas usadas: custo por peça, conta nova ou conta ligada, uma vez só`.

### Task T5: Venda pelo custo individual e as recusas

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-vendas.ts`, `src/lib/actions/emporio-orcamentos.ts`, `src/lib/actions/emporio-transferencias.ts`, `src/lib/actions/emporio-estoque.ts`, `src/lib/actions/emporio-catalogo.ts`, `src/lib/actions/emporio-producao.ts`, `src/lib/actions/emporio-conversao.ts`, `scripts/m248-emporio-maquinas-venda.test.ts`
**Depende-de:** T4

**Consome:** `lerMaquinas(tx, ids)`, `recusaSeMaquina`.

Regras:
- `planejarBaixa` lê as máquinas dos itens uma vez, dentro da transação. Para máquina, nesta ordem: repetida na venda ou quantidade diferente de 1, `MACHINE_OTHER_STORE`, `MACHINE_SOLD`, `MACHINE_NO_ENTRY`, `MACHINE_NOT_AVAILABLE`. Depois `custo = maquina.custo.total`, `cost_estimated: false`, `cost_provisional: false`. O resto do laço não muda. A edição já cancela a venda antiga antes de planejar, então a leitura na transação não a vê como vendida.
- `prepararCorpo` do orçamento recusa só `MACHINE_QUANTITY`, com a mesma máquina em duas linhas incluída.
- `validarItensDevolvidos` recusa a venda inteira quando algum item é máquina (spec 5.5); o item comum sai editando a venda. `trocarAction` recusa máquina entre os itens novos.
- `enviarTransferenciaAction` recusa. Implantação, contagem, perda, limites, lista de compra, produção (como resultado e como componente), edição e arquivamento de produto, apresentações e conversão de unidade recusam com `USE_MACHINE_PAGE`. `definirPrecoAction` segue aceitando.

- [ ] **1. Suíte `m248` que falha.** Máquina base: compra 50.000, frete 800, serviço 1.200, peça 50, total 52.050, preço 60.000, `disponivel`.
  - Vender: `unit_cost` do item 52.050; `sale.margin === 7950`; `stage === "vendida"`; CMV da DRE do mês 52.050 e nenhuma despesa a mais que a de antes da reforma;
  - orçamento em `em_reforma`: salva; faturar recusa `MACHINE_NOT_AVAILABLE`; após Disponível, fatura com custo 52.050;
  - escopo de custo "empresa" ligado: o custo segue 52.050;
  - loja com `allow_negative_stock`: vendida de novo dá `MACHINE_SOLD`; sem entrada, `MACHINE_NO_ENTRY`;
  - **foco 3:** venda na outra loja, com estoque negativo permitido: `MACHINE_OTHER_STORE`;
  - **foco 4:** a máquina em duas linhas: `MACHINE_QUANTITY`, nenhuma venda gravada;
  - acréscimo para 61.000 e desconto de 5% seguem as regras de qualquer item, e o custo não muda;
  - depois da venda: lançar, ligar, desfazer e editar recusam `MACHINE_SOLD`; **foco 5:** corrigir, arquivar e trazer do arquivo a conta ligada recusam `ENTRY_IN_SOLD_MACHINE`; pagar a conta passa;
  - cancelar a compra da máquina vendida: recusa;
  - editar a venda (outro cliente): mesmo custo, uma só movimentação `venda` viva; editar tirando a máquina: a ficha reabre;
  - cancelar a venda: volta a "disponivel", aceita custo novo de 100, e a venda seguinte grava 52.150;
  - devolver e trocar a máquina: `MACHINE_NO_RETURN`, também para o item comum da mesma venda; editar tirando o item comum devolve o estoque dele;
  - transferência, contagem, perda, limite, produção e edição do produto: recusas;
  - lançar custo e vender em `Promise.all`: ou o custo entrou no `unit_cost`, ou foi recusado; nunca linha ativa fora do custo gravado.
- [ ] **2.** Reprova. **3.** Implemente. **4.** Passa, junto com todas as suítes do Empório de venda, orçamento, estoque, transferência e produção. **5. Sentido contrário:** desligue o desvio do custo em `planejarBaixa` e confirme que o caso de 52.050 reprova; religue. **6. Commit:** `Máquinas usadas: a venda grava o custo da ficha`.

### Task T6: Fora do catálogo comum, com trava

**Agente:** `servidor-acao`
**Arquivos:** `src/lib/actions/emporio-catalogo.ts`, `src/lib/actions/emporio-estoque.ts`, `src/lib/actions/emporio-estoque-resultado.ts`, `src/lib/actions/emporio-primeiros-passos.ts`, `src/app/(dashboard)/emporio/compras/page.tsx`, `src/app/(dashboard)/emporio/compras/notas/[id]/page.tsx`, `src/app/(dashboard)/emporio/financeiro/pagar/page.tsx`, `src/app/(dashboard)/emporio/produtos/[id]/page.tsx`, `src/app/(dashboard)/emporio/transferencias/page.tsx`, `src/app/(dashboard)/emporio/produtos/etiquetas/_dados.ts`, `src/components/emporio/seletor-de-centro.tsx`, `scripts/m249-emporio-maquinas-fora-das-listas.test.ts`
**Depende-de:** T5

| leitor | máquina |
|---|---|
| `listarProdutosEmporioAction`, `montarLinhasDeEstoque` sem produto pedido, valor e parados do estoque, primeiros passos, etiquetas | escondida |
| listas de produto de Compras, Transferências, A pagar e composição do produto | escondida |
| ligar item em Notas recebidas | só a que está sem entrada, da loja da nota |
| Vender, orçamento, vendas, itens vendidos, curva ABC, Resultado, DRE | aparece |
| leitura por ids já escolhidos | sem filtro |

O `SeletorDeCentro` e a lista de centros do A pagar deixam de oferecer `estoque_maquinas_usadas`. A árvore de Centros de custo segue mostrando. A página de produto de uma máquina redireciona para a ficha.

- [ ] **1. Suíte `m249` que falha**, em duas partes. Com banco: a máquina não vem nas actions escondidas da tabela, e vem em `carregarCatalogoDeVenda` (a busca por `MAQ-000001` acha). Estática: varre `src/` por `emporioProduct.findMany|count|groupBy` e exige, em cada chamada, `NAO_E_MAQUINA` ou uma linha na lista `MOSTRA_MAQUINA` da suíte, com arquivo, função e motivo. Leitor novo sem decisão reprova.
- [ ] **2.** Reprova. **3.** Implemente. **4.** Passa. **5. Sentido contrário:** tire o filtro de `listarProdutosEmporioAction`; as duas partes reprovam; restaure. **6. Commit:** `Máquinas usadas: fora das listas de produto, dentro do Vender`.

### Task T7: Rotas e `/docs/api`

**Agente:** `servidor-acao`
**Arquivos:** `src/app/api/v1/emporio/used-machines/route.ts`, `.../[id]/route.ts`, `.../[id]/archive/route.ts`, `.../[id]/costs/route.ts`, `.../[id]/costs/[costId]/route.ts`, `.../[id]/linkable-entries/route.ts`, `src/app/(public)/docs/api/endpoints.ts`, `scripts/m246-emporio-maquinas-cadastro.test.ts`, `scripts/m247-emporio-maquinas-custos.test.ts`
**Depende-de:** T4 (mesma onda da T6: arquivos disjuntos)

`POST /costs` com `financial_entry_id` chama `ligarContaAction`; sem ele, `lancarCustoAction`. Tabela de contratos acima, ao pé da letra.

- [ ] **1. Testes que falham**, uma seção "rotas" em cada suíte: criar pela rota dá 201 e a repetida 200; `year: "abc"` dá 422 com `field: "year"` e mensagem em português; compra sem valor dá `field: "item_total"`; sem sessão 401; conta B 404 em `GET`, `PATCH`, `POST /costs` e `DELETE`. **2.** Reprova. **3.** Implemente no molde de `purchases/route.ts`. **4.** Passam `m246`, `m247`, `test:docs-api` e `test:isolation`. **5. Commit:** `Máquinas usadas: rotas e documentação da API`.

### Task T8: Lista e ficha

**Agente:** `tela-pagina`
**Arquivos:** `src/app/(dashboard)/emporio/maquinas-usadas/page.tsx`, `.../maquinas-usadas/[id]/page.tsx`, `.../maquinas-usadas/_components/` (`maquinas-filtro.tsx`, `maquina-form.tsx`, `custo-peca-form.tsx`, `custo-conta-form.tsx`, `ligar-conta-form.tsx`, `desfazer-custo-botao.tsx`, `situacao-botao.tsx`), `src/lib/emporio/menu.ts`, `src/lib/emporio/paginas.ts`, `src/lib/emporio/loja-do-topo.ts`
**Depende-de:** T6, T7

- **Menu:** grupo Estoque, "Máquinas usadas", logo depois de "Estoque". Página com `exige: "fora_do_caixa"`.
- **Lista:** colunas da spec 5.7; topo "Máquinas em estoque" (quantidade) e "Capital a custo"; filtro Todas, Em reforma, Disponível, Vendida; selo "Custo acima do preço"; vazio com o botão "Nova máquina".
- **Nova máquina:** `FormSheet` com `ORDEM` nos nomes da API. `entry_mode` em três opções: "Comprei agora", "Aguardando a nota", "Já era nossa". A terceira avisa junto de `entry_cost`: "Não some reforma que já foi lançada como despesa: ela já pesou no resultado do mês dela." Os campos de pagamento reaproveitam os de `compra-form.tsx`; se não estiverem separados, extraia-os sem mudar a tela de Compras.
- **Ficha:** dados, situação, preço, entrada (link para a compra), custos com origem e link, total, e depois da venda a venda e a margem. Máquina vendida não mostra ação de escrita. "Desfazer" pede confirmação e diz o que acontece com a origem.
- `operation_key` nasce ao abrir o painel e só troca depois do sucesso. `SALDO_NEGATIVO_CONFIRMAR` usa o componente de confirmação que Compras já usa.

- [ ] **1.** Construa a lista e a ficha. **2.** `tsc`, `lint` e `check` limpos (conferências 8 a 12, 15 e 20 são as que pegam tela). **3.** Abra no `next dev` com `_sessao-local.ts`, em 1280 px e 390 px: cadastrar nos três modos, lançar peça e serviço, ligar conta, desfazer. Toda recusa aparece no campo dela; nada rola na horizontal. **4. Commit:** `Máquinas usadas: lista e ficha`.

### Task T9: Anexos no Vercel Blob

**Agente:** `servidor-acao` para action e rotas, depois `tela-pagina` para a tela
**Arquivos:** `package-lock.json`, `src/lib/actions/emporio-maquinas-anexos.ts`, `src/app/api/v1/emporio/used-machines/[id]/attachments/**`, `src/app/(dashboard)/emporio/maquinas-usadas/_components/anexos.tsx`, `src/app/(dashboard)/emporio/maquinas-usadas/[id]/page.tsx`, `src/app/(public)/docs/api/endpoints.ts`, `scripts/m250-emporio-maquinas-anexos.test.ts`
**Depende-de:** T8

**Produz:** `anexosLigados(): boolean` (há `BLOB_READ_WRITE_TOKEN`), `autorizarEnvioAction`, `confirmarAnexoAction`, `lerAnexoAction`, `apagarAnexoAction`. As que falam com o Blob recebem um `ArmazemDeAnexos` (`conferir(pathname)`, `ler(pathname)`, `apagar(pathname)`), para a suíte usar um falso.

Regras: caminho `emporio/{tenant}/{machine}/{aleatório}`, montado no servidor; a confirmação recusa caminho fora do prefixo da conta e da máquina, e confere tipo e tamanho **no Blob**, não no corpo. JPEG, PNG, WEBP e PDF até 10 MB. A leitura sai com `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` e o tipo gravado. Nenhuma resposta traz `pathname` nem URL. Anexar é permitido depois da venda.

- [ ] **1.** A sessão principal instala `@vercel/blob` (a versão publicada hoje é a 3.0.1; a spec pede 2.3 ou mais nova). Leia os tipos do pacote instalado para `handleUpload`, `head`, `get` e `del` com store privado antes de escrever: os nomes da spec vieram da 2.x.
- [ ] **2. Suíte `m250` que falha**, com armazém falso: sem token, a ficha lê normal e o envio recusa 503 `ATTACHMENTS_OFF` "Os anexos estão desligados nesta conta: falta configurar o armazenamento."; tipo `text/html` e 11 MB recusados; caminho de outra máquina ou de outra conta recusado; confirmar duas vezes gera 1 anexo; a conta B recebe 404 ao ler e apagar; apagado some da ficha e o armazém recebe `apagar`; nenhuma resposta contém `blob.vercel-storage.com` nem `pathname`.
- [ ] **3.** Reprova. **4.** Implemente action e rotas. **5.** Passa. **6.** Tela: enviar (com câmera no celular), miniatura, abrir, apagar com confirmação, e o aviso de desligado. **7.** Com o token de teste no `.env.local`, envie uma foto de 6 MB no navegador e abra. Sem o token, registre no handoff "envio real não provado" e siga: o Blob não trava a entrega. **8. Commit:** `Máquinas usadas: fotos e documentos na ficha`.

### Task T10: Roteiro de navegador e Manual

**Agente:** `prova-viva` (roteiro e cenário), `tela-pagina` (Manual)
**Arquivos:** `scripts/_cenario-emporio-maquinas-usadas.ts`, `scripts/navegador/emporio-maquinas-usadas.py`, `src/app/(dashboard)/manual/_conteudo/**`, figuras novas do Manual
**Depende-de:** T9

- [ ] **1. Roteiro**, como dono: compra a prazo, peça, serviço, conta ligada, custo total na ficha; vender em reforma recusa na tela; Disponível, venda pelo Vender achando por `MAQ-`, margem na ficha; segunda máquina por orçamento; "já era nossa"; a máquina fora de Produtos e Estoque; ficha a 390 px. Confere na DRE que o serviço não virou despesa.
- [ ] **2. Dois sentidos:** desligue o desvio do custo da T5, o roteiro reprova na margem; religue, passa.
- [ ] **3. Manual:** página "Máquinas usadas" (os três modos, os três custos, vender, o que trava depois) e o passo a passo da troca pelo Encontro de contas (spec 5.6). Inclua: conta que cobre duas máquinas é lançada como duas contas; máquina que já está como produto comum se zera por contagem antes. Figuras com `FIGURAS=<id>`, uma por vez.
- [ ] **4. Commit:** `Máquinas usadas: roteiro e Manual`.

### Task T11: Fechamento da frente

**Quem:** sessão principal, com `prova-juiz`
**Depende-de:** T10

- [ ] **1.** `npm run textos-defasados`, depois os roteiros vizinhos, um por vez: `emporio-acrescimo`, `emporio-orcamento`, `emporio-orcamento-editar`, `emporio-balcao-rapido`, `emporio-notas-b2`, `emporio-conta-avulsa-smoke`, `emporio-contas-por-loja`, `emporio-centros-f1`, `emporio-dre`, `emporio-encontro-de-contas`, `emporio-equilibrio-estoque`. Os sete vermelhos anteriores estão no handoff.
- [ ] **2.** `<LOCAL> npm run test:all`.
- [ ] **3. Juiz** sobre o range inteiro, só com a spec e o range, em Opus (última onda da frente). Rubrica: nada contado duas vezes; custo da venda igual à ficha; recusas da Q537 com estoque negativo; travas depois da venda; `custo-medio.ts` intocado; isolamento, anexos incluídos; ortografia e texto das telas.
- [ ] **4.** Corrija os achados, atualize o handoff e commite.
- [ ] **5.** Peça ao usuário, na conversa, uma autorização para cada ação: ensaio da migração em produção com ROLLBACK, migração no Neon (URL Direct) **antes** do push, merge e push na `main`. Confirme que o Blob de produção existe ou que os anexos sobem desligados.

## Ondas

| onda | tarefas | em paralelo? |
|---|---|---|
| 1 | T1, T2 | sim |
| 2 | T3 | |
| 3 | T4 | |
| 4 | T5 | |
| 5 | T6, T7 | sim |
| 6 | T8 | |
| 7 | T9 | |
| 8 | T10 | |
| 9 | T11 | |
