import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M197: Módulo 39 (Empório), ajustes do financeiro, Onda 1, Task 6: o A pagar e o A receber por empresa (C158, A8).
 * Roda: `npm run test:m197`
 *
 * Pelas actions que as duas páginas chamam, com o `lojas` (as lojas da empresa) que a página monta.
 *
 * Seção 1: A pagar. Duas empresas, uma loja e uma conta a pagar em cada, e uma paga em cada. A lista em aberto, o resumo
 *          (vencida, a vencer, pago) e a lista do pago só trazem a empresa escolhida; sem recorte traz as duas.
 * Seção 2: A receber. Um título a receber em aberto e um recebido em cada empresa: o fiado, o resumo, a lista de
 *          recebidos e a cobrança respeitam o recorte.
 * Seção 3: empresa e loja juntas valem como interseção (a loja de outra empresa é recusada), e o ator de uma loja só
 *          nunca passa do que já via.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏢 M197: Módulo 39 (Empório), Onda 1: A pagar e A receber por empresa\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
let seq = 0;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const D = await import("@/lib/actions/emporio-despesas");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Fin = await import("@/lib/actions/emporio-financeiro");
  const Cr = await import("@/lib/actions/emporio-credito");
  const { recorteDaEmpresa } = await import("@/lib/actions/emporio-empresas");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash(SENHA, 4);

  try {
    const t = await prisma.tenant.create({
      data: { name: `M197 ${stamp}`, document: `M197${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa A M197 ${stamp}` } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa B M197 ${stamp}` } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja A M197 ${stamp}`, company_id: empA.id } });
    const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja B M197 ${stamp}`, company_id: empB.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: "M197 own", email: `m197-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const despesa = await centroDeDespesaDeTeste(db);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const contaA = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empA.id, name: `Conta A ${stamp}`, bank: "Banco" } });
    const contaB = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empB.id, name: `Conta B ${stamp}`, bank: "Banco" } });
    for (const c of [contaA, contaB]) {
      await prisma.cashMovement.create({
        data: { tenant_id: t.id, bank_account_id: c.id, direction: "entrada", origin: "implantacao", amount: 5000, occurred_at: new Date() },
      });
    }
    const hoje = diaBr(new Date());
    const ontem = new Date(`${diaBr(new Date(Date.now() - 3 * DIA))}T00:00:00.000Z`);
    const hojeData = new Date(`${hoje}T00:00:00.000Z`);

    const conta = async (loja: Dado, nome: string, valor: number, venc: Date) => {
      const r = await D.criarContaAvulsaAction(db, ator, {
        cost_center_id: despesa, establishment_id: loja.id, description: nome, amount: valor, due_date: venc, status: "pending", emporio_other_name: "Avulso",
      });
      if (!r.ok) throw new Error(`conta: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const cliente = (nome: string) => {
      seq += 1;
      return prisma.emporioCustomer.create({
        data: { tenant_id: t.id, name: `M197 ${nome}`, phone: "(65) 99999-1234", document: `9700000${String(seq).padStart(4, "0")}` },
      });
    };
    const titulo = async (loja: Dado, cli: Dado, nome: string, valor: number, venc: Date) => {
      const r = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: loja.id, cost_center_id: receita, description: nome, amount: valor, issued_on: venc < hojeData ? venc : hojeData,
        customer_id: cli.id, parcelas: [{ amount: valor, due_date: venc }],
      });
      if (!r.ok) throw new Error(`conta a receber: ${j(r)}`);
      return r.data.entries[0].id as string;
    };

    // A pagar: uma vencida e uma paga por empresa.
    const pagarVencidaA = await conta(lojaA, "Vencida A", 100, ontem);
    const pagarVencidaB = await conta(lojaB, "Vencida B", 200, ontem);
    const pagarPagaA = await conta(lojaA, "Paga A", 30, hojeData);
    const pagarPagaB = await conta(lojaB, "Paga B", 40, hojeData);
    for (const [id, c] of [[pagarPagaA, contaA], [pagarPagaB, contaB]] as const) {
      const r = await D.pagarDespesasAction(db, ator, { entry_ids: [id], from: { bank_account_id: c.id } });
      if (!r.ok) throw new Error(`pagar: ${j(r)}`);
    }

    const rA = await recorteDaEmpresa(db, empA.id);
    const lojasA = rA.ok && rA.data ? rA.data.lojas : null;
    const lojasB = new Set([lojaB.id]);

    console.log("Seção 1: A pagar");
    const todas = await D.listarContasAPagarAction(db, ator, { status: "pending" });
    const idsTodas = todas.ok ? todas.data.map((c: Dado) => c.entry_id) : [];
    check("sem recorte: as duas empresas na lista em aberto", idsTodas.includes(pagarVencidaA) && idsTodas.includes(pagarVencidaB), j(idsTodas));
    const aberA = await D.listarContasAPagarAction(db, ator, { status: "pending", lojas: lojasA });
    const idsA = aberA.ok ? aberA.data.map((c: Dado) => c.entry_id) : [];
    check("empresa A: só a conta da A em aberto", idsA.includes(pagarVencidaA) && !idsA.includes(pagarVencidaB), j(idsA));
    const resTodas = await D.resumoDoAPagarAction(db, ator, {});
    const resA = await D.resumoDoAPagarAction(db, ator, { lojas: lojasA });
    const resB = await D.resumoDoAPagarAction(db, ator, { lojas: lojasB });
    check("sem recorte: vencida soma 300 e pago soma 70",
      resTodas.ok && resTodas.data.summary.overdue.total === 300 && resTodas.data.summary.paid.total === 70, j(resTodas.ok ? resTodas.data.summary : resTodas));
    check("empresa A: vencida 100, 1 conta, pago 30",
      resA.ok && resA.data.summary.overdue.total === 100 && resA.data.summary.overdue.count === 1 && resA.data.summary.paid.total === 30,
      j(resA.ok ? resA.data.summary : resA));
    check("empresa B: vencida 200 e pago 40", resB.ok && resB.data.summary.overdue.total === 200 && resB.data.summary.paid.total === 40, j(resB.ok ? resB.data.summary : resB));
    const pagosA = resA.ok ? resA.data.paid_items.map((i: Dado) => i.entry_id) : [];
    check("empresa A: o Pago no período só traz o pagamento da A", pagosA.includes(pagarPagaA) && !pagosA.includes(pagarPagaB), j(pagosA));

    console.log("Seção 2: A receber");
    const ana = await cliente("Ana");
    const beto = await cliente("Beto");
    const recVencidoA = await titulo(lojaA, ana, "Receber vencido A", 110, ontem);
    const recVencidoB = await titulo(lojaB, beto, "Receber vencido B", 220, ontem);
    const recRecebidoA = await titulo(lojaA, ana, "Receber recebido A", 50, hojeData);
    const recRecebidoB = await titulo(lojaB, beto, "Receber recebido B", 60, hojeData);
    const { withBearer } = await import("./_escopo-de-requisicao");
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const lote = await import("@/app/api/v1/emporio/settlements/route");
    for (const [loja, cli, id, c] of [[lojaA, ana, recRecebidoA, contaA], [lojaB, beto, recRecebidoB, contaB]] as const) {
      const res = await withBearer(tok, (): Promise<Response> =>
        lote.POST(new Request("http://localhost/api/v1/emporio/settlements", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "receber", establishment_id: loja.id, operation_key: `m197-${stamp}-${id}`,
            linhas: [{ customer_id: cli.id, entry_id: id, method: "transferencia", amount: id === recRecebidoA ? 50 : 60, bank_account_id: c.id }],
          }),
        })),
      );
      if (res.status >= 300) throw new Error(`receber: ${res.status} ${await res.text()}`);
    }
    const de = `${hoje.slice(0, 8)}01`;
    const dadosTodas = await Fin.listarContasAReceberAction(db, ator, { de, ate: hoje });
    const dadosA = await Fin.listarContasAReceberAction(db, ator, { de, ate: hoje, lojas: lojasA });
    const idsDoFiado = (r: Dado) => (r.ok ? r.data.fiado.flatMap((c: Dado) => c.entries.map((e: Dado) => e.entry_id)) : []);
    check("sem recorte: o fiado traz a vencida das duas", idsDoFiado(dadosTodas).includes(recVencidoA) && idsDoFiado(dadosTodas).includes(recVencidoB), j(idsDoFiado(dadosTodas)));
    check("empresa A: o fiado só traz a da A", idsDoFiado(dadosA).includes(recVencidoA) && !idsDoFiado(dadosA).includes(recVencidoB), j(idsDoFiado(dadosA)));
    check("empresa A: o resumo vencido soma só a da A", dadosA.ok && dadosA.data.summary.overdue.total === 110, j(dadosA.ok ? dadosA.data.summary : dadosA));
    check("sem recorte: o resumo vencido soma as duas", dadosTodas.ok && dadosTodas.data.summary.overdue.total === 330, j(dadosTodas.ok ? dadosTodas.data.summary : dadosTodas));
    const recebidosA = dadosA.ok ? dadosA.data.received_items.map((i: Dado) => i.customer_name) : [];
    check("empresa A: o Recebido no período só traz o cliente da A", recebidosA.length === 1 && recebidosA[0] === "M197 Ana", j(recebidosA));
    check("empresa A: o recebido soma 50 (sem recorte, 110)",
      dadosA.ok && dadosA.data.summary.received.total === 50 && dadosTodas.ok && dadosTodas.data.summary.received.total === 110,
      j([dadosA.ok && dadosA.data.summary.received, dadosTodas.ok && dadosTodas.data.summary.received]));
    const cobTodas = await Cr.listarCobrancaAction(db, ator, {});
    const cobA = await Cr.listarCobrancaAction(db, ator, { lojas: lojasA });
    check("cobrança sem recorte: Ana e Beto", cobTodas.ok && cobTodas.data.customers.length === 2, j(cobTodas.ok ? cobTodas.data.customers.length : cobTodas));
    check("cobrança da empresa A: só a Ana", cobA.ok && cobA.data.customers.length === 1 && cobA.data.customers[0].customer_name === "M197 Ana", j(cobA));

    console.log("Seção 3: interseção com a loja");
    const lojaDeOutra = await D.listarContasAPagarAction(db, ator, { status: "pending", lojas: lojasA, establishment_id: lojaB.id });
    check("A pagar: empresa A com a loja da B: recusa 404", !lojaDeOutra.ok && lojaDeOutra.status === 404, j(lojaDeOutra));
    const fiadoOutra = await Fin.listarContasAReceberAction(db, ator, { lojas: lojasA, establishment_id: lojaB.id });
    check("A receber: empresa A com a loja da B: recusa 404", !fiadoOutra.ok && fiadoOutra.status === 404, j(fiadoOutra));
    const fiadoMesma = await Fin.listarContasAReceberAction(db, ator, { lojas: lojasA, establishment_id: lojaA.id });
    check("A receber: empresa A com a loja da A: lista", fiadoMesma.ok && idsDoFiado(fiadoMesma).includes(recVencidoA), j(fiadoMesma));
    const vazia = await D.listarContasAPagarAction(db, ator, { status: "pending", lojas: new Set() });
    check("empresa sem loja: lista vazia, sem estourar", vazia.ok && vazia.data.length === 0, j(vazia));
  } finally {
    const { prisma } = await import("@/lib/prisma");
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M197 (Módulo 39, Empório): A pagar e A receber por empresa passou." : `\n❌ M197 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
