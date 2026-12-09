import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();
process.env.EMAIL_PROVIDER = "gmail_smtp";
delete process.env.GMAIL_SMTP_USER;
delete process.env.GMAIL_SMTP_APP_PASSWORD;

/**
 * M217: Módulo 39 (Empório), ajustes do financeiro, Onda 7, Task 1: Q478, a confirmação de saldo negativo
 * olha também o "Com agendados" (Módulo 39, não há suíte m217 de outro módulo).
 * Roda: `npm run test:m217`
 *
 * Direto nas actions (a rota `payables/pay` é um wrapper fino sobre `pagarDespesasAction`).
 * Caso 6: a transferência entre contas não aceita data (grava sempre agora) e a entre empresas chama
 * `escritaComDataDeHoje()`; a saída de conta bancária mais próxima que aceita data futura, por outro
 * chamador de `recusaDeSaldoNegativo`, é a compra à vista (`criarCompraAction`, `purchased_at`).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📅 M217: Módulo 39 (Empório), Onda 7: saldo negativo olhando os agendados (Q478)\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];
const j = (x: unknown) => JSON.stringify(x);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dd = await import("@/lib/actions/emporio-despesas");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Cp = await import("@/lib/actions/emporio-compras");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const { empresaDeTeste } = await import("./_emporio-empresa-de-teste");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");

  const emDias = (n: number) => new Date(hojeEmBrasilia().getTime() + n * DIA + 12 * 3_600_000);

  try {
    const t = await prisma.tenant.create({
      data: { name: `M217 ${stamp}`, document: `M217${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: "M217", email: `m217-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const empresaId = await empresaDeTeste(t.id);
    const loja = await db.establishment.create({ data: scoped({ company_id: empresaId, name: "Loja M217" }) });
    const centro = await centroDeDespesaDeTeste(db);

    let n = 0;
    /** Conta nova com R$ 1.000,00 de saldo de hoje. */
    async function novaConta(): Promise<string> {
      n += 1;
      const c = await db.bankAccount.create({ data: scoped({ company_id: empresaId, name: `Conta M217 ${n}`, bank: "Banco M217" }) });
      await db.cashMovement.create({
        data: scoped({ bank_account_id: c.id, direction: "entrada", origin: "implantacao", amount: 1000, occurred_at: new Date(Date.now() - 2 * DIA) }),
      });
      return c.id as string;
    }
    async function conta(valor: number): Promise<string> {
      n += 1;
      const r = await Dd.criarContaAvulsaAction(db, ator, {
        emporio_other_name: "Fornecedor M217", cost_center_id: centro, establishment_id: loja.id,
        description: `Despesa ${n}`, amount: valor, due_date: new Date(), status: "pending",
      });
      if (!r.ok) throw new Error(`conta avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    }
    async function pagar(contaId: string, valor: number, quando: Date, confirmar?: boolean) {
      const entryId = await conta(valor);
      return (await Dd.pagarDespesasAction(db, ator, {
        entry_ids: [entryId], paid_at: quando, from: { bank_account_id: contaId }, confirmar_saldo_negativo: confirmar,
      } as Dado)) as Dado;
    }
    const base = (r: Dado) => r.details?.base;

    console.log("Caso 1: agendar 800 em hoje+10 passa; mais 700 em hoje+12 pede confirmação (agendados)");
    const c1 = await novaConta();
    const a1 = await pagar(c1, 800, emDias(10));
    check("agendar R$ 800 em hoje+10 passa sem confirmação", a1.ok === true, j(a1));
    const a2 = await pagar(c1, 700, emDias(12));
    check("o segundo, de R$ 700 em hoje+12, volta 409 SALDO_NEGATIVO_CONFIRMAR", a2.ok === false && a2.status === 409 && a2.code === "SALDO_NEGATIVO_CONFIRMAR", j(a2));
    const aHoje = await pagar(await novaConta(), 1200, new Date());
    check("details.base, saldo_atual e saldo_resultante", base(a2) === "agendados" && a2.details?.saldo_atual === 200 && a2.details?.saldo_resultante === -500, j(a2.details));
    check("a mensagem diz 'com os agendados'", String(a2.message).includes("com os agendados"), a2.message);
    check("o field é o mesmo da recusa de hoje", typeof a2.field === "string" && a2.field.length > 0 && a2.field === aHoje.field, `${a2.field} x ${aHoje.field}`);

    console.log("Caso 2: o mesmo R$ 700 com confirmação grava");
    const a3 = await pagar(c1, 700, emDias(12), true);
    check("confirmar_saldo_negativo: true grava", a3.ok === true, j(a3));

    console.log("Caso 3: parcela de cartão futura de R$ 1.000 cobre o agendamento de R$ 1.500");
    const c3 = await novaConta();
    const venda = await prisma.emporioSale.create({
      data: { tenant_id: t.id, establishment_id: loja.id, operation_key: `m217-${stamp}-v`, number: 1, sold_at: new Date(), net_amount: 1000 },
    });
    const pg = await prisma.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: venda.id, kind: "credito_vista", amount: 1000, bank_account_id: c3 } });
    await prisma.cardReceivable.create({
      data: {
        tenant_id: t.id, sale_id: venda.id, sale_payment_id: pg.id, establishment_id: loja.id, bank_account_id: c3, installment: 1, installments: 1,
        gross_amount: 1000, net_amount: 1000, expected_on: hojeEmBrasilia(new Date(Date.now() + 5 * DIA)), effective_on: hojeEmBrasilia(new Date(Date.now() + 5 * DIA)), effective_net: 1000,
      },
    });
    const a4 = await pagar(c3, 1500, emDias(10));
    check("agendar R$ 1.500 em hoje+10 passa sem confirmação", a4.ok === true, j(a4));

    console.log("Caso 4: com R$ 900 agendados, pagar R$ 500 hoje pede confirmação (agendados)");
    const c4 = await novaConta();
    const a5 = await pagar(c4, 900, emDias(10));
    check("o agendamento de R$ 900 passa", a5.ok === true, j(a5));
    const a6 = await pagar(c4, 500, new Date());
    check("pagar R$ 500 hoje volta 409 com base agendados", a6.ok === false && a6.status === 409 && base(a6) === "agendados", j(a6));

    console.log("Caso 5: pagar R$ 1.200 hoje, sem agendados, mantém a recusa de hoje");
    check(
      "409 com base hoje e a mensagem antiga",
      aHoje.ok === false && aHoje.status === 409 && base(aHoje) === "hoje" && String(aHoje.message).replace(/ /g, " ").startsWith("A conta tem R$ 1.000,00 e a saída é de R$ 1.200,00"),
      j(aHoje),
    );

    console.log("Caso 6: compra à vista agendada (hoje+3) de R$ 1.100 de uma conta com R$ 1.000");
    const c6 = await novaConta();
    const cat = await db.productCategory.create({ data: scoped({ name: `M217 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M217 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const compra = (confirmar?: boolean) =>
      Cp.criarCompraAction(db, ator, {
        operation_key: `m217-${stamp}-c${confirmar ? "2" : "1"}`, establishment_id: loja.id, purchased_at: emDias(3), received: false,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 100, item_total: 1100 }],
        payment: { kind: "a_vista", paid_from: { bank_account_id: c6 } }, confirmar_saldo_negativo: confirmar,
      } as Dado) as Promise<Dado>;
    const b1 = await compra();
    check("409 SALDO_NEGATIVO_CONFIRMAR com base agendados", b1.ok === false && b1.status === 409 && b1.code === "SALDO_NEGATIVO_CONFIRMAR" && base(b1) === "agendados", j(b1));
    const b2 = await compra(true);
    check("com confirmação grava", b2.ok === true, j(b2));
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M217 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
