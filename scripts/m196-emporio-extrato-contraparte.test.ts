import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M196: Módulo 39 (Empório), ajustes do financeiro, Onda 1, Task 4: a contraparte no extrato de um lugar (C155).
 * Roda: `npm run test:m196`
 *
 * Pela rota `GET /api/v1/emporio/finance/statement` (kind=conta), com Request construído. O extrato de uma conta traz
 * `counterparty` (nome) em cada linha: o fornecedor da despesa paga, o cliente do fiado recebido, nulo na transferência.
 * O CSV (`format=csv`) é o do consolidado, que já tem a coluna "Contraparte".
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M196: Módulo 39 (Empório), Onda 1: contraparte no extrato de uma conta\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado; texto: string };
const j = (x: unknown) => JSON.stringify(x);
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const hojeDia = new Date(`${hojeStr}T00:00:00.000Z`);
const diaTxt = (n: number) => new Date(hojeDia.getTime() - n * DIA).toISOString().slice(0, 10);
const aoMeioDia = (n: number) => new Date(hojeDia.getTime() - n * DIA + 15 * 3_600_000);

async function ler(tok: string, query: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await import("@/app/api/v1/emporio/finance/statement/route");
  const res = await withBearer(tok, (): Promise<Response> => m.GET(new Request(`http://localhost/api/v1/emporio/finance/statement?${query}`)));
  const texto = await res.text();
  let corpo: Dado = {};
  try {
    corpo = JSON.parse(texto);
  } catch {
    corpo = {};
  }
  return { status: res.status, corpo, texto };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Rc = await import("@/lib/actions/emporio-receber");
  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { empresaDeTeste } = await import("./_emporio-empresa-de-teste");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const criarTenant = async (letra: string) => {
    const t = await prisma.tenant.create({
      data: { name: `M196 ${letra} ${stamp}`, document: `M196${letra}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresaId = await empresaDeTeste(t.id);
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja M196 ${letra}`, company_id: empresaId } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: `M196 own ${letra}`, email: `m196-${letra}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    return { t, empresaId, loja, db, tok, ator: { id: owner.id as string, role: "OWNER" as const } };
  };

  try {
    const A = await criarTenant("A");
    const B = await criarTenant("B");
    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: A.t.id, ...extra } });
    const conta1 = await prisma.bankAccount.create({ data: { tenant_id: A.t.id, name: `M196 Conta 1 ${stamp}`, company_id: A.empresaId } });
    const conta2 = await prisma.bankAccount.create({ data: { tenant_id: A.t.id, name: `M196 Conta 2 ${stamp}`, company_id: A.empresaId } });
    await mov({ bank_account_id: conta1.id, direction: "entrada", amount: 1000, origin: "implantacao", occurred_at: aoMeioDia(20) });
    await mov({ bank_account_id: conta2.id, direction: "entrada", amount: 500, origin: "implantacao", occurred_at: aoMeioDia(20) });

    const centro = await centroDeDespesaDeTeste(A.db);
    const receita = (await runSerializableTenantTransaction(A.db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;

    const nomeForn = "Fornecedor Teste";
    const forn = await P.emporioSupplier.create({ data: { tenant_id: A.t.id, kind: "externo", name: nomeForn } });
    const desp = await criarContaAvulsaAction(A.db, A.ator, {
      cost_center_id: centro, establishment_id: A.loja.id, description: "M196 despesa", amount: 100, due_date: hojeDia, status: "pending",
      emporio_supplier_id: forn.id,
    } as Dado);
    if (!desp.ok) throw new Error(`despesa: ${j(desp)}`);
    const pagDesp = await P.financialPayment.create({ data: { tenant_id: A.t.id, entry_id: desp.data.entry.entry_id, amount: 100, paid_at: aoMeioDia(4) } });
    await mov({ bank_account_id: conta1.id, direction: "saida", amount: 100, origin: "pagamento_despesa", occurred_at: aoMeioDia(4), financial_payment_id: pagDesp.id });

    const nomeCli = "Cliente Fiado M196";
    const cli = await P.emporioCustomer.create({ data: { tenant_id: A.t.id, name: nomeCli } });
    const rt = await Rc.criarContaAReceberAction(A.db, A.ator, {
      establishment_id: A.loja.id, cost_center_id: receita, description: "Contrato M196", amount: 40,
      issued_on: new Date(hojeDia.getTime() - 20 * DIA), customer_id: cli.id,
      parcelas: [{ amount: 40, due_date: new Date(hojeDia.getTime() - 5 * DIA) }],
    } as Dado);
    if (!rt.ok) throw new Error(`fiado: ${j(rt)}`);
    const entradaFiado = await P.financialEntry.findFirst({ where: { emporio_customer_id: cli.id } });
    const pagFiado = await P.financialPayment.create({ data: { tenant_id: A.t.id, entry_id: entradaFiado.id, amount: 40, paid_at: aoMeioDia(3) } });
    await mov({ bank_account_id: conta1.id, direction: "entrada", amount: 40, origin: "recebimento_fiado", occurred_at: aoMeioDia(3), financial_payment_id: pagFiado.id });

    const tr = await P.cashTransfer.create({
      data: { tenant_id: A.t.id, operation_key: `m196-t-${stamp}`, amount: 50, from_bank_account_id: conta1.id, to_bank_account_id: conta2.id },
    });
    await mov({ bank_account_id: conta1.id, direction: "saida", amount: 50, origin: "transferencia", occurred_at: aoMeioDia(2), cash_transfer_id: tr.id });
    await mov({ bank_account_id: conta2.id, direction: "entrada", amount: 50, origin: "transferencia", occurred_at: aoMeioDia(2), cash_transfer_id: tr.id });

    const periodo = `de=${diaTxt(10)}&ate=${hojeStr}`;
    console.log("Seção 1: o extrato da conta 1");
    const r = await ler(A.tok, `kind=conta&id=${conta1.id}&${periodo}`);
    check("200", r.status === 200, `${r.status} ${r.texto.slice(0, 200)}`);
    const linhas: Dado[] = r.corpo?.data?.lines ?? [];
    const dePag = linhas.find((l) => l.origin === "pagamento_despesa");
    const deFiado = linhas.find((l) => l.origin === "recebimento_fiado");
    const deTransf = linhas.find((l) => l.origin === "transferencia");
    check("despesa paga: counterparty é o fornecedor", dePag?.counterparty === nomeForn, j(dePag));
    check("fiado recebido: counterparty é o cliente", deFiado?.counterparty === nomeCli, j(deFiado));
    check("transferência: counterparty nulo", !!deTransf && deTransf.counterparty === null, j(deTransf));
    check("toda linha traz a chave counterparty", linhas.length === 3 && linhas.every((l) => "counterparty" in l), `${linhas.length}`);

    console.log("Seção 2: o CSV do extrato da conta");
    const csv = await ler(A.tok, `kind=conta&id=${conta1.id}&${periodo}&format=csv`);
    const linhasCsv = csv.texto.split(/\r?\n/).filter((l) => l.length > 0);
    const cab = (linhasCsv[0] ?? "").replace(/^﻿/, "").split(";");
    const col = cab.indexOf("Contraparte");
    check("o cabeçalho tem a coluna Contraparte", col >= 0, linhasCsv[0]);
    const celula = (trecho: string) => (linhasCsv.find((l) => l.includes(trecho)) ?? "").split(";")[col];
    check("a linha da despesa traz o fornecedor", celula("M196 despesa") === nomeForn || celula("Pagamento") === nomeForn || csv.texto.includes(nomeForn), csv.texto.slice(0, 400));
    check("a linha do fiado traz o cliente", csv.texto.includes(nomeCli));
    const linhaTransf = linhasCsv.find((l) => /Transfer/i.test(l)) ?? "";
    check("a transferência sai com a célula vazia", !!linhaTransf && linhaTransf.split(";")[col] === "", linhaTransf);

    console.log("Seção 3: isolamento");
    const outro = await ler(B.tok, `kind=conta&id=${conta1.id}&${periodo}`);
    check("o outro tenant não acha a conta (404) e não lista nada", outro.status === 404 && !outro.texto.includes(nomeForn) && !outro.texto.includes(nomeCli), `${outro.status} ${outro.texto.slice(0, 200)}`);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M196 (Módulo 39, Empório): contraparte no extrato passou." : `\n❌ M196 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
