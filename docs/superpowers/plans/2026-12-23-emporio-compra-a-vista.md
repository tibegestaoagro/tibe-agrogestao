# Corrigir e cancelar o que foi pago à vista: plano de implementação

> **Para quem executa:** SUB-SKILL: superpowers:executing-plans (execução nesta sessão). Passos com `- [ ]`.

**Objetivo:** "Cancelar compra" e "Corrigir lançamento" desfazem também o pagamento feito no próprio lançamento, com
aviso de quanto dinheiro volta e para onde; o Estornar passa a valer para a compra paga no ato.

**Arquitetura:** um módulo novo acha os pagamentos do lançamento e monta as voltas (`desfazer-pagamento.ts`). As duas
actions o usam dentro da transação que já abrem: planejar, conferir o total mostrado, estornar pelo motor que existe
(`executarEstornos`) e só então seguir o caminho de hoje. Duas rotas GET dão a prévia para a tela.

**Stack:** Next.js 16, Prisma 7, Zod 4, suítes `tsx`, roteiros browser-harness.

**Desenho:** [2026-12-23-emporio-compra-a-vista-design.md](../specs/2026-12-23-emporio-compra-a-vista-design.md)
(Q554 a Q562, aprovado em 23/12). Branch `emporio-compra-a-vista`, a partir de `9bd6339e`.

## Regras gerais

- Sem migração. Nada é apagado: o estorno é baixa negativa e movimento inverso.
- Regra em `src/lib/actions` e `src/lib/emporio`; rota fina; ordem action, rota, tela.
- `tenant_id` nunca vem do client; sem travessão; frases em português com o valor em `R$ 1.234,56`.
- As permissões de cada botão não mudam. Merge, push na `main` e deploy pedem autorização nova.
- Suítes de nota dividem `.tibe-icp-teste.pem`: uma por vez, e nunca junto dos roteiros de nota.

## Pontos de revisão (cada um tem teste na tarefa citada)

1. Página aberta antes da publicação cancela sem mandar o total: recusa e mostra o valor, não estorna calado (T1).
2. Compra com entrada à vista e a primeira parcela já paga pelo A pagar: recusa pela parcela, e a entrada fica (T1).
3. Compra à vista agendada (data futura): a volta usa a data do pagamento, e não "hoje", que seria anterior (T1).
4. Pagamento do lançamento já estornado pelo Estornar: não volta de novo, e a compra cancela com total zero (T1).
5. Nota mista à vista: a compra e a despesa voltam juntas, somadas numa linha só do aviso (T2).

---

### T1: servidor da compra

**Arquivos:**
- Criar: `src/lib/emporio/desfazer-pagamento.ts`, `src/app/api/v1/emporio/purchases/[id]/undo-preview/route.ts`,
  `scripts/m261-emporio-desfazer-a-vista.test.ts` (e `test:m261` no `package.json`)
- Alterar: `src/lib/actions/emporio-estornos.ts`, `emporio-compras.ts`, `emporio-despesas.ts` (`reversible`),
  `src/app/api/v1/emporio/purchases/[id]/cancel/route.ts`, `src/app/(public)/docs/api/endpoints.ts`
- Testes que mudam: `scripts/m79-emporio-f2a.test.ts`

**Interfaces que nascem aqui:**

```ts
// src/lib/emporio/desfazer-pagamento.ts
export type VoltaDoDinheiro = {
  place: { kind: "conta" | "gaveta"; id: string; name: string };
  amount: number;
  occurred_on: string; // AAAA-MM-DD, o dia em que a volta entra
};
export type PreviaDoDesfazer = { refunds: VoltaDoDinheiro[]; refund_total: number };
export type BaixaDoLancamento = { payment_id: string; entry_id: string; cent: number; dia: Date; instante: Date; place: VoltaDoDinheiro["place"]; conciliada: boolean };
/** As baixas vivas feitas no próprio lançamento destas contas (Q556), com a data da volta (Q558). */
export async function baixasDoLancamento(tx: TenantTransactionClient, entryIds: string[]): Promise<BaixaDoLancamento[]>;
/** Uma linha por lugar e dia. */
export function previaDasVoltas(baixas: BaixaDoLancamento[]): PreviaDoDesfazer;
/** Q557 e Q560: total diferente do mostrado ou ausente, e saída conciliada. Null quando pode seguir. */
export function recusaDoDesfazer(baixas: BaixaDoLancamento[], refundTotal: number | undefined): ActionResult<never> | null;

// src/lib/actions/emporio-estornos.ts
export async function estornarBaixasDoLancamentoNaTx(tx: Tx, ator: Ator, baixas: BaixaDoLancamento[], motivo: string): Promise<ActionResult<null>>;

// src/lib/actions/emporio-compras.ts
export async function lerPreviaDoCancelamentoAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<PreviaDoDesfazer>>;
// cancelarCompraAction: input vira { reason: string; refund_total?: number }
```

Regras: na compra, movimento de origem `pagamento_compra`; na despesa, `pagamento_despesa` com
`payment.created_at - entry.created_at` de até 60 s. `cent` é o que resta da baixa. Conta bancária: dia do
`paid_at`, ou hoje se o financeiro daquele mês está fechado; gaveta: hoje. Conciliada: `reconciled_at` ou
`statement_line` no movimento. Chave do estorno: `desfazer:<payment_id>`.

Recusas novas, todas 409: `REFUND_CHANGED` ("O dinheiro que volta agora é R$ X. Confira e confirme de novo.", com
`details.refund_total`), `PAYMENT_RECONCILED` ("Este pagamento já foi conferido com o banco. Desfaça a conferência na
Conciliação antes."), `PURCHASE_PAYMENT_UNTRACKED` ("Esta compra foi paga antes de o Tibé registrar de onde saiu o
dinheiro: ela não se cancela por aqui."). `PURCHASE_HAS_PAYMENT` fica para o pagamento feito depois.

- [x] **1. Suíte `m261`, seções da compra, vista falhar.** Casos e o que conferir:
  - conta: compra de 100,00 à vista; prévia `refund_total` 100 com a conta e o dia; cancelar com `refund_total: 100` dá
    ok; saldo da conta igual ao de antes da compra; estoque zero; conta `cancelled`; 2 baixas e 2 movimentos no banco;
  - gaveta: volta no turno aberto, com data de hoje; sem turno aberto recusa `CASH_CLOSED` e nada muda;
  - sem `refund_total` e com 99,99: `REFUND_CHANGED` com `details.refund_total` 100, e nada muda;
  - entrada de 40 e parcela de 60: volta só 40; com a parcela paga pelo A pagar: `PURCHASE_HAS_PAYMENT`, e nada muda;
  - data de mês com o financeiro fechado: a volta entra hoje; data futura: a volta usa a data do pagamento;
  - Estornar solto na compra à vista (`estornarBaixaAction`): ok, conta `pending`, compra viva; depois cancelar com
    total 0 dá ok; `reversible` da linha em Pagas é `true` antes e `false` depois;
  - conciliada: `PAYMENT_RECONCILED`; movimento apagado à mão (compra antiga): `PURCHASE_PAYMENT_UNTRACKED`;
  - máquina usada comprada à vista: não vendida cancela; vendida recusa `MACHINE_SOLD`, e o dinheiro não volta;
  - Gestor da loja cancela; Vendedor 403; outra conta 404 na prévia e no cancelar;
  - dois cancelamentos em paralelo: um passa, o outro recusa, e existe um estorno só.
- [x] **2. Implementar** o módulo, o estorno e as actions. `pagamento_compra` entra em `ORIGENS_ESTORNAVEIS` e em
  `comSaidaEstornavel`. A ordem na transação: ler contas, `baixasDoLancamento`, `recusaDoDesfazer`, estornar,
  `cancelarCompraNaTx` (sem mudança nas conferências dele).
- [x] **3. Rotas:** `GET .../undo-preview` (permissão de cancelar a compra) e `refund_total` opcional no cancelar.
  Documentar as duas em `endpoints.ts`.
- [x] **4. `m79`:** a compra à vista sem total passa a recusar `REFUND_CHANGED`; com o total, cancela e o saldo volta.
- [x] **5. Verdes:** `m261`, `m79`, `m141`, `m252`, `m253`, `docs-api`, `tsc`, `lint`, `check`. Commit.

### T2: servidor da nota

**Arquivos:** `src/lib/actions/emporio-notas-desfazer.ts`, criar
`src/app/api/v1/emporio/received-invoices/[id]/undo-preview/route.ts`, `undo-launch/route.ts`, `endpoints.ts`,
`scripts/m257-emporio-corrigir-lancamento.test.ts`, `scripts/m261-...`.

**Interfaces:** consome as de T1. Nasce `lerPreviaDaCorrecaoAction(db, ator, id): Promise<ActionResult<PreviaDoDesfazer>>`;
`desfazerLancamentoDaNotaAction` recebe `{ reason?: string; refund_total?: number }`.

- [x] **1. Casos novos em `m261`, vistos falhar:** nota de mercadoria à vista corrige e volta para pendente com as
  escolhas; só despesa à vista corrige num passo; mista à vista: uma linha no aviso com a soma, e saldo igual ao de
  antes; relançar em seguida com outro centro funciona e o saldo desconta uma vez só; despesa paga depois segue
  `ENTRY_HAS_PAYMENTS`; mês com o resultado fechado segue `PERIODO_FECHADO`, e o dinheiro não volta.
- [x] **2. Implementar:** `conferirImpedimentos` deixa passar a conta cujo único pagamento vivo está em
  `baixasDoLancamento`; o ramo `PURCHASE_PAID_ON_LAUNCH` sai. Estornar antes de cancelar a compra e as contas.
- [x] **3. `m257`:** o caso "à vista" passa a esperar `REFUND_CHANGED` sem o total, e a linha das Pagas, `reversible`.
- [x] **4. Verdes, em série:** `m261`, `m257`, `m258`, `m260`, `docs-api`. Commit.

### T3: telas

**Arquivos:** criar `src/app/(dashboard)/emporio/_components/dinheiro-que-volta.tsx`; alterar
`corrigir-lancamento-form.tsx`, `compra-acoes.tsx`, `financeiro/lancamentos/[id]/page.tsx` (origem na lista de
`comDinheiro`).

**Interfaces:** `useVoltas(url: string, aberto: boolean)` devolve `{ previa, carregando, erro, recarregar }`;
`<DinheiroQueVolta previa carregando />` mostra o bloco do desenho, ou nada quando não há volta.

- [x] **1.** O painel busca a prévia ao abrir; o botão fica travado enquanto carrega ou se a prévia falhou, com a
  frase do erro e "Tentar de novo". Envia `refund_total`. Em `REFUND_CHANGED`, recarrega a prévia e mantém o motivo.
- [x] **2.** Descrições: sem prometer o que não acontece quando não há volta. O aviso de sucesso diz que o dinheiro voltou.
- [x] **3.** `tsc`, `lint`, `check`. Commit.

### T4: navegador, Manual e dívidas

**Arquivos:** `scripts/navegador/emporio-a-vista.py` (novo, sobre o cenário de `emporio-notas-destinos`),
`scripts/navegador/emporio-f2a.py`, `manual/_conteudo/partes-tarefa-1.tsx` e a seção de cancelar compra,
`docs/agents/dividas.md`.

- [x] **1. Roteiro:** lança uma nota à vista, abre Corrigir lançamento, confere o bloco (valor, conta, data), corrige,
  relança com outro destino, confere o saldo da conta; cancela uma compra à vista pela tela; o Estornar na aba Pagas;
  computador e celular (390 px, sem rolagem lateral). Visto falhar com a mudança desfeita.
- [x] **2. Manual:** sai "Fale com o suporte"; entra o que volta, para onde e quando. Entram os novos impedimentos.
- [x] **3. Dívidas:** fechar o item da 5.70 e o da 5.71; abrir o do relatório do turno (sem linha para compra paga
  da gaveta nem para estorno).
- [x] **4.** `textos-defasados`; roteiros vizinhos em série: `emporio-f2a`, `emporio-notas-destinos`,
  `emporio-notas-b2`, `emporio-fornecedor-ficha`, `emporio-contas-por-loja`, `emporio-maquinas-usadas`. Commit.

### T5: fechamento

- [x] Juiz independente (`prova-juiz`, sonnet) com o desenho e o range; corrigir o que ele achar.
- [ ] Push da branch, CI verde, handoff. Pedir ao usuário a autorização de merge e push na `main`.
