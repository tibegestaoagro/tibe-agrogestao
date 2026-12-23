import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M265: Módulo 39 (Empório), limpeza T4 (Q567): a data de Compras pela ROTA e o fornecedor arquivado no
 * recorrente e na troca de quem recebe.
 * Roda: `npx tsx scripts/m265-emporio-compra-data.test.ts`
 *
 * Seção 1: data que não existe é recusada com o campo, e nada é gravado.
 * Seção 2: data só com o dia grava ao meio-dia de Brasília; data com hora fica como veio; o vencimento só com o
 * dia continua sendo o mesmo dia de calendário.
 * Seção 3: fornecedor arquivado recusa com 422 e a frase; o que não existe continua 404.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📅 M265: Empório, data em Compras e fornecedor arquivado\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const ARQUIVADO = "Esse fornecedor está arquivado: desarquive em Fornecedores.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rotaCompras = await import("@/app/api/v1/emporio/purchases/route");
  const rotaReceber = await import("@/app/api/v1/emporio/purchases/[id]/receive/route");
  const rotaMaquinas = await import("@/app/api/v1/emporio/used-machines/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    const t = await prisma.tenant.create({
      data: { name: `M265 ${stamp}`, document: `M265${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empresa = await empresaDeTeste(t.id);
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const owner = await prisma.user.create({ data: { tenant_id: t.id, name: "M265 own", email: `m265-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const loja = await P.establishment.create({ data: { tenant_id: t.id, name: "Loja M265", company_id: empresa } });
    const forn = await P.emporioSupplier.create({ data: { tenant_id: t.id, name: "Forn M265", kind: "externo" } });
    const arquivado = await P.emporioSupplier.create({ data: { tenant_id: t.id, name: "Forn arquivado M265", kind: "externo", archived_at: new Date() } });
    const cr = await Cx.criarContaAction(db, ator, { name: `Conta M265 ${stamp}`, bank: "Banco M265", company_id: empresa });
    if (!cr.ok) throw new Error(`conta: ${j(cr)}`);
    const conta = cr.data.id as string;
    await P.bankAccount.update({ where: { id: conta }, data: { company_id: empresa } });
    const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: conta, amount: 100000 });
    if (!sb.ok) throw new Error(`saldo: ${j(sb)}`);
    const cat = await db.productCategory.create({ data: scoped({ name: "M265 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M265 Sal ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);

    let seq = 0;
    const AVISTA = { kind: "a_vista", paid_from: { bank_account_id: conta } };
    const comprar = async (extra: Dado = {}) => {
      seq += 1;
      const corpo = {
        operation_key: `m265-${stamp}-${seq}`,
        establishment_id: loja.id,
        supplier_id: forn.id,
        purchased_at: "2026-12-10",
        received: true,
        items: [{ emporio_product_id: prod.data.id, quantity: 1, item_total: 10 }],
        payment: AVISTA,
        ...extra,
      };
      const res = await withBearer(tok, (): Promise<Response> =>
        rotaCompras.POST(new Request("http://localhost/api/v1/emporio/purchases", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })),
      );
      return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
    };
    type Resp = Awaited<ReturnType<typeof comprar>>;
    const recusa = (r: Resp, campo: string) => r.status === 422 && r.corpo?.error?.field === campo;
    const compras = () => P.emporioPurchase.count({ where: { tenant_id: t.id } }) as Promise<number>;

    console.log("1) data que não existe");
    check("purchased_at 2026-02-31: 422 no campo", recusa(await comprar({ purchased_at: "2026-02-31" }), "purchased_at"));
    check("purchased_at 05/12/2026: 422 no campo", recusa(await comprar({ purchased_at: "05/12/2026" }), "purchased_at"));
    const vPrazo = await comprar({ payment: { kind: "a_prazo", due_date: "2026-02-31" } });
    check("vencimento 2026-02-31: 422 em due_date", recusa(vPrazo, "due_date"), j(vPrazo));
    const vParc = await comprar({ payment: { kind: "parcelada", installments: [{ amount: 10, due_date: "2026-02-31" }] } });
    check("parcela 2026-02-31: 422 em installments", recusa(vParc, "installments"), j(vParc));
    const forma = await comprar({ payment: { kind: "x" } });
    check("forma de pagamento desconhecida: 422 em payment", recusa(forma, "payment"), j(forma));
    check("as recusas não gravaram compra", (await compras()) === 0, String(await compras()));

    console.log("\n2) o dia gravado");
    const gravado = async (r: Resp) => {
      const id = String(r.corpo?.data?.id ?? "x");
      const compra = await P.emporioPurchase.findFirst({ where: { tenant_id: t.id, id } });
      const lanc: Dado[] = await P.financialEntry.findMany({ where: { tenant_id: t.id, related_id: id }, include: { payments: true }, orderBy: { due_date: "asc" } });
      return { compra, lanc };
    };
    const MEIO_DIA = "2026-12-10T15:00:00.000Z";
    const soDia = await comprar();
    const g1 = await gravado(soDia);
    check("só o dia, à vista: 201", soDia.status === 201, j(soDia));
    check("a compra fica ao meio-dia de Brasília do dia 10", g1.compra?.purchased_at.toISOString() === MEIO_DIA, j(g1.compra?.purchased_at));
    const pago = g1.lanc[0]?.payments?.[0];
    check("o pagamento é do dia 10", pago?.paid_at.toISOString() === MEIO_DIA, j(pago?.paid_at));
    const mov = pago ? await P.cashMovement.findFirst({ where: { tenant_id: t.id, financial_payment_id: pago.id } }) : null;
    check("o dinheiro sai da conta no dia 10", mov?.occurred_at.toISOString() === MEIO_DIA, j(mov?.occurred_at));

    const comHora = await comprar({ purchased_at: "2026-12-10T18:30:00.000Z" });
    const g2 = await gravado(comHora);
    check("data com hora continua aceita e fica como veio", comHora.status === 201 && g2.compra?.purchased_at.toISOString() === "2026-12-10T18:30:00.000Z", j(g2.compra?.purchased_at ?? comHora));

    const comOffset = await comprar({ purchased_at: "2026-12-10T12:00:00-03:00" });
    check("data com hora e fuso continua aceita", comOffset.status === 201 && (await gravado(comOffset)).compra?.purchased_at.toISOString() === MEIO_DIA, j(comOffset));

    const prazo = await comprar({ payment: { kind: "a_prazo", due_date: "2027-01-15" } });
    const g3 = await gravado(prazo);
    check("vencimento só com o dia continua no dia 15", prazo.status === 201 && g3.lanc[0]?.due_date.toISOString().slice(0, 10) === "2027-01-15", j(g3.lanc[0]?.due_date ?? prazo));
    const parc = await comprar({ payment: { kind: "parcelada", installments: [{ amount: 4, due_date: "2027-01-15" }, { amount: 6, due_date: "2027-02-15T15:00:00.000Z" }] } });
    const g4 = await gravado(parc);
    check(
      "parcelas, com e sem hora, ficam nos dias pedidos",
      parc.status === 201 && j(g4.lanc.map((l) => l.due_date.toISOString().slice(0, 10))) === j(["2027-01-15", "2027-02-15"]),
      j(parc.status === 201 ? g4.lanc.map((l) => l.due_date) : parc),
    );

    console.log("\n2b) o recebimento e a compra da máquina seguem a mesma regra");
    const postar = async (rota: () => Promise<Response>) => {
      const res = await withBearer(tok, rota);
      return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
    };
    const pedido = (caminho: string, corpo: Dado) =>
      new Request(`http://localhost/api/v1/emporio/${caminho}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    const aReceber = await comprar({ received: false });
    const idAReceber = aReceber.corpo?.data?.id as string;
    const receber = (received_at: string) =>
      postar(() => rotaReceber.POST(pedido(`purchases/${idAReceber}/receive`, { received_at }), { params: Promise.resolve({ id: idAReceber }) }));
    check("receber em 2026-02-31: 422 no campo", recusa(await receber("2026-02-31"), "received_at"));
    const recebida = await receber("2026-12-10");
    const noBanco = await P.emporioPurchase.findUnique({ where: { id: idAReceber } });
    check("receber só com o dia grava o dia 10", recebida.status === 200 && noBanco?.received_at?.toISOString() === MEIO_DIA, j(noBanco?.received_at ?? recebida));

    const maquina = await postar(() =>
      rotaMaquinas.POST(
        pedido("used-machines", {
          operation_key: `m265-maq-${stamp}`, establishment_id: loja.id, machine_type: "trator", brand: "Marca", model: "M265", entry_mode: "purchase",
          purchase: { supplier_id: forn.id, purchased_at: "2026-12-10", received: true, item_total: 100, payment: AVISTA },
        }),
      ),
    );
    const daMaquina = await P.emporioPurchase.findFirst({ where: { tenant_id: t.id }, orderBy: { created_at: "desc" } });
    check(
      "a compra da máquina, só com o dia, fica no dia 10",
      maquina.status === 201 && daMaquina?.purchased_at.toISOString() === MEIO_DIA,
      j(maquina.status === 201 ? daMaquina?.purchased_at : maquina),
    );

    console.log("\n3) fornecedor arquivado");
    const INEXISTENTE = "nao-existe-m265";
    const base = (extra: Dado = {}) => ({
      name: `Aluguel ${++seq}`, kind: "pagar", cost_center_id: despesa, amount: 800, due_day: 20, split_kind: "percentual",
      splits: [{ establishment_id: loja.id, value: 100 }], ...extra,
    });
    const eArquivado = (r: Dado) => !r.ok && r.status === 422 && r.code === "VALIDATION_ERROR" && r.field === "supplier_id" && r.message === ARQUIVADO;
    const eNaoAchado = (r: Dado) => !r.ok && r.status === 404 && r.field === "supplier_id";

    const fArq = await Dp.criarDespesaFixaAction(db, ator, base({ supplier_id: arquivado.id }));
    check("recorrente novo com arquivado: 422 e a frase", eArquivado(fArq), j(fArq));
    const fNao = await Dp.criarDespesaFixaAction(db, ator, base({ supplier_id: INEXISTENTE }));
    check("recorrente novo com fornecedor que não existe: 404", eNaoAchado(fNao), j(fNao));
    const fixa = await Dp.criarDespesaFixaAction(db, ator, base({ other_name: "Maria" }));
    if (!fixa.ok) throw new Error(`fixa: ${j(fixa)}`);
    const eArq = await Dp.editarDespesaFixaAction(db, ator, fixa.data.id, { supplier_id: arquivado.id });
    check("recorrente editado para arquivado: 422 e a frase", eArquivado(eArq), j(eArq));
    const eNao = await Dp.editarDespesaFixaAction(db, ator, fixa.data.id, { supplier_id: INEXISTENTE });
    check("recorrente editado para quem não existe: 404", eNaoAchado(eNao), j(eNao));

    const avulsa = await Dp.criarContaAvulsaAction(db, ator, {
      establishment_id: loja.id, description: "Conta M265", amount: 50, due_date: new Date(Date.now() + 5 * DIA),
      status: "pending", cost_center_id: despesa, emporio_other_name: "Maria",
    });
    if (!avulsa.ok) throw new Error(`avulsa: ${j(avulsa)}`);
    const entryId = avulsa.data.entry.entry_id as string;
    const tArq = await Dp.mudarDestinatarioAction(db, ator, entryId, { supplier_id: arquivado.id });
    check("trocar quem recebe para arquivado: 422 e a frase", eArquivado(tArq), j(tArq));
    const tNao = await Dp.mudarDestinatarioAction(db, ator, entryId, { supplier_id: INEXISTENTE });
    check("trocar quem recebe para quem não existe: 404", eNaoAchado(tNao), j(tNao));
    const tOk = await Dp.mudarDestinatarioAction(db, ator, entryId, { supplier_id: forn.id });
    check("trocar para fornecedor ativo continua ok", tOk.ok === true, j(tOk));
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M265 completo" : `\n❌ M265: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
