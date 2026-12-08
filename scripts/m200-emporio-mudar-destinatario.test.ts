import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M200: Módulo 39 (Empório), ajustes do financeiro, Onda 2, Tarefa 3: mudar o destinatário de uma conta a pagar que
 * já existe, mesmo paga (C162). Rota `PATCH /api/v1/emporio/payables/:id/payee`.
 * Roda: `npm run test:m200`
 *
 * Seção 1: conta avulsa paga sem destinatário, lançamento direto de saída, despesa fixa: a troca vale e vai ao Histórico.
 * Seção 2: recusas: compra, frete, os dois juntos, nenhum dos dois, fornecedor de outro tenant.
 * Seção 3: o mês fechado não impede, a permissão e o isolamento (404 de outro tenant).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏷️ M200: Empório, ajustes do financeiro: mudar o destinatário de uma conta\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const FRASE = "Escolha para quem é a conta: um fornecedor ou o nome de quem recebe.";
const FRASE_COMPRA = "O fornecedor desta conta vem da compra.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction, createLinkedEntry } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Ld = (await import("@/lib/actions/emporio-lancamento-direto")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Fech = (await import("@/lib/actions/emporio-fechamentos")) as Dado;
  const Mes = await import("@/lib/emporio/mes");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const { papelFinanceiro } = await import("./_emporio-papel");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const rota = await import("@/app/api/v1/emporio/payables/[id]/payee/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const m0 = Mes.mesAtualEmBrasilia();
  const mPassado = Mes.somarMeses(m0, -1);

  try {
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const mkMundo = async (rot: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M200 ${rot} ${stamp}`, document: `M200${rot}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
      const owner = await prisma.user.create({ data: { tenant_id: t.id, name: `M200 own ${rot}`, email: `m200-own-${rot}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
      const fin = await prisma.user.create({
        data: { tenant_id: t.id, name: `M200 fin ${rot}`, email: `m200-fin-${rot}-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", ...papelFinanceiro(), emporio_keys: [] },
      });
      const tok = await token(owner.email);
      const tokFin = await token(fin.email);
      const ator = { id: owner.id as string, role: "OWNER" as const };
      const loja = await P.establishment.create({ data: { tenant_id: t.id, name: `Loja M200 ${rot}`, company_id: empresa } });
      const fornecedor = await P.emporioSupplier.create({ data: { tenant_id: t.id, name: `Forn ${rot} M200`, kind: "externo" } });
      const cr = await Cx.criarContaAction(db, ator, { name: `Conta ${rot} ${stamp}`, bank: "Banco M200", company_id: empresa });
      if (!cr.ok) throw new Error(`conta: ${j(cr)}`);
      const conta = cr.data.id as string;
      await P.bankAccount.update({ where: { id: conta }, data: { company_id: empresa } });
      const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: conta, amount: 5000 });
      if (!sb.ok) throw new Error(`saldo: ${j(sb)}`);
      return { t, db, tok, tokFin, ator, loja, fornecedor, conta, despesa, empresa };
    };
    const A = await mkMundo("A");
    const B = await mkMundo("B");

    const hoje = hojeEmBrasilia() as Date;
    let seq = 0;
    const avulsaSemDestino = async (extra: Dado = {}) => {
      // O modelo antigo não existe mais pela action (C160): a conta "Sem destinatário" é criada com Outros e depois limpa no banco.
      const r = (await Dp.criarContaAvulsaAction(A.db, A.ator, {
        establishment_id: A.loja.id, description: `Conta ${++seq}`, amount: 50, due_date: new Date(hoje.getTime() + 5 * DIA),
        status: "pending", cost_center_id: A.despesa, emporio_other_name: "temp", ...extra,
      })) as Dado;
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      const id = r.data.entry.entry_id as string;
      await P.financialEntry.update({ where: { id }, data: { emporio_other_name: null, emporio_supplier_id: null } });
      return id;
    };
    const patch = async (tok: string, id: string, corpo: Dado) => {
      const res = await withBearer(tok, (): Promise<Response> =>
        rota.PATCH(new Request("http://localhost/api/v1/emporio/payables/x/payee", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }), { params: Promise.resolve({ id }) }),
      );
      return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
    };
    const historico = (id: string) => P.emporioAuditLog.count({ where: { tenant_id: A.t.id, action: "conta.destinatario", target_id: id } });
    const linha = (id: string) => P.financialEntry.findUnique({ where: { id } }) as Promise<Dado>;

    // ---------------------------------------------------------------- 1
    console.log("1) a troca vale e vai ao Histórico");
    const idPaga = await avulsaSemDestino();
    const pg = (await Dp.pagarDespesasAction(A.db, A.ator, { entry_ids: [idPaga], paid_at: hoje, from: { bank_account_id: A.conta } })) as Dado;
    check("(preparo) a conta avulsa sem destinatário foi paga", pg.ok === true, j(pg).slice(0, 200));
    const r1 = await patch(A.tok, idPaga, { supplier_id: A.fornecedor.id });
    check("PATCH com fornecedor na conta paga: 200 e a view traz o nome", r1.status === 200 && r1.corpo?.data?.supplier_name === A.fornecedor.name && r1.corpo?.data?.situation === "liquidada", j(r1).slice(0, 300));
    const l1 = await linha(idPaga);
    check("a linha guarda o fornecedor, sem nome livre, e valor e vencimento não mudaram", l1.emporio_supplier_id === A.fornecedor.id && l1.emporio_other_name === null && Number(l1.amount) === 50 && l1.status === "paid", j(l1));
    check("o Histórico registrou uma vez", (await historico(idPaga)) === 1);
    const r2 = await patch(A.tok, idPaga, { other_name: "  Maria Souza  " });
    const l2 = await linha(idPaga);
    check("trocar para nome livre: 200, o fornecedor sai e o nome é aparado", r2.status === 200 && r2.corpo?.data?.supplier_name === "Maria Souza" && l2.emporio_supplier_id === null && l2.emporio_other_name === "Maria Souza", j(r2).slice(0, 300));
    const log2 = await P.emporioAuditLog.findFirst({ where: { tenant_id: A.t.id, action: "conta.destinatario", target_id: idPaga }, orderBy: { created_at: "desc" } });
    check("o Histórico guarda o antes e o depois", j(log2?.changes).includes(A.fornecedor.name) && j(log2?.changes).includes("Maria Souza"), j(log2?.changes));

    const dir = (await Ld.lancarDiretoAction(A.db, A.ator, {
      operation_key: `m200-${stamp}-${++seq}`, nature: "saida", establishment_id: A.loja.id, occurred_on: hoje, amount: 10,
      description: "Direto M200", cost_center_id: A.despesa, place: { bank_account_id: A.conta }, other_name: "Chaveiro",
    })) as Dado;
    check("(preparo) lançamento direto de saída criado", dir.ok === true, j(dir).slice(0, 200));
    const idDireto = (await P.financialEntry.findFirst({ where: { tenant_id: A.t.id, emporio_direct: true }, orderBy: { created_at: "desc" } })).id as string;
    const r3 = await patch(A.tok, idDireto, { supplier_id: A.fornecedor.id });
    check("lançamento direto: 200 e passa a ter o fornecedor", r3.status === 200 && (await linha(idDireto)).emporio_supplier_id === A.fornecedor.id, j(r3).slice(0, 300));

    const fx = (await Dp.criarDespesaFixaAction(A.db, A.ator, {
      name: `Aluguel M200 ${++seq}`, kind: "pagar", cost_center_id: A.despesa, amount: 800, due_day: 20, split_kind: "percentual",
      splits: [{ establishment_id: A.loja.id, value: 100 }], other_name: "Locador",
    })) as Dado;
    if (!fx.ok) throw new Error(`fixa: ${j(fx)}`);
    const occ = (await P.fixedExpenseOccurrence.findFirst({ where: { template_id: fx.data.id }, include: { financial_entry: true } })) as Dado;
    const r4 = await patch(A.tok, occ.financial_entry_id, { supplier_id: A.fornecedor.id });
    check("conta de despesa fixa (aberta): 200 e muda só essa conta", r4.status === 200 && (await linha(occ.financial_entry_id)).emporio_supplier_id === A.fornecedor.id, j(r4).slice(0, 300));
    const tmpl = (await P.fixedExpenseTemplate.findUnique({ where: { id: fx.data.id } })) as Dado;
    check("o modelo da despesa fixa não muda", tmpl.other_name === "Locador" && tmpl.supplier_id === null, j(tmpl));

    // ---------------------------------------------------------------- 2
    console.log("\n2) recusas");
    const idAberta = await avulsaSemDestino();
    const compra = await P.emporioPurchase.create({ data: { tenant_id: A.t.id, establishment_id: A.loja.id, operation_key: `m200-c-${stamp}`, purchased_at: hoje, supplier_id: A.fornecedor.id } });
    const idCompra = (await runSerializableTenantTransaction(A.db, (tx: Dado) =>
      createLinkedEntry(tx, { entry_type: "expense", category: "Compra de mercadoria", amount: 60, related_module: "emporio", related_id: compra.id, occurred_at: new Date(), status: "pending", due_date: hoje, establishment_id: A.loja.id, emporio_supplier_id: A.fornecedor.id }),
    )) as Dado;
    const rCompra = await patch(A.tok, idCompra.id, { supplier_id: A.fornecedor.id });
    check("conta de compra: 422 em supplier_id com a frase", rCompra.status === 422 && rCompra.corpo?.error?.field === "supplier_id" && rCompra.corpo?.error?.message === FRASE_COMPRA, j(rCompra));
    const venda = await P.emporioSale.create({ data: { tenant_id: A.t.id, establishment_id: A.loja.id, operation_key: `m200-v-${stamp}`, number: 1, sold_at: hoje, net_amount: 100, freight_amount: 20 } });
    const idFrete = (await runSerializableTenantTransaction(A.db, (tx: Dado) =>
      createLinkedEntry(tx, { entry_type: "expense", category: "Frete de entrega", amount: 20, related_module: "emporio", related_id: venda.id, occurred_at: new Date(), status: "pending", due_date: hoje, establishment_id: A.loja.id }),
    )) as Dado;
    const rFrete = await patch(A.tok, idFrete.id, { other_name: "Fulano" });
    check("conta de frete: 422 em supplier_id com a frase", rFrete.status === 422 && rFrete.corpo?.error?.field === "supplier_id" && rFrete.corpo?.error?.message === FRASE_COMPRA, j(rFrete));
    check("compra e frete seguem como estavam", (await linha(idCompra.id)).emporio_supplier_id === A.fornecedor.id && (await linha(idFrete.id)).emporio_other_name === null);

    const rDois = await patch(A.tok, idAberta, { supplier_id: A.fornecedor.id, other_name: "Maria" });
    check("os dois juntos: 422 em supplier_id", rDois.status === 422 && rDois.corpo?.error?.field === "supplier_id", j(rDois));
    const rNenhum = await patch(A.tok, idAberta, {});
    check("nenhum dos dois: 422 em supplier_id com a frase da C160", rNenhum.status === 422 && rNenhum.corpo?.error?.field === "supplier_id" && rNenhum.corpo?.error?.message === FRASE, j(rNenhum));
    const rVazio = await patch(A.tok, idAberta, { supplier_id: null, other_name: "  " });
    check("nulo e nome em branco: 422 com a frase", rVazio.status === 422 && rVazio.corpo?.error?.message === FRASE, j(rVazio));
    const rForaDoTenant = await patch(A.tok, idAberta, { supplier_id: B.fornecedor.id });
    check("fornecedor de outro tenant: 404 em supplier_id", rForaDoTenant.status === 404 && rForaDoTenant.corpo?.error?.field === "supplier_id", j(rForaDoTenant));
    const lAberta = await linha(idAberta);
    check("as recusas não gravaram nada na conta", lAberta.emporio_supplier_id === null && lAberta.emporio_other_name === null && (await historico(idAberta)) === 0, j(lAberta));
    const rTipo = await patch(A.tok, idAberta, { supplier_id: 5 });
    check("corpo com tipo errado: 422 pelo Zod", rTipo.status === 422, j(rTipo));

    // ---------------------------------------------------------------- 3
    console.log("\n3) mês fechado, permissão e isolamento");
    const venc = new Date(Date.UTC(mPassado.ano, mPassado.mes - 1, 15));
    const rv = (await Dp.criarContaAvulsaAction(A.db, A.ator, {
      establishment_id: A.loja.id, description: `Do mês passado ${++seq}`, amount: 70, due_date: venc, status: "pending", cost_center_id: A.despesa, emporio_other_name: "temp",
    })) as Dado;
    if (!rv.ok) throw new Error(`avulsa do mês passado: ${j(rv)}`);
    const idPassado = rv.data.entry.entry_id as string;
    await P.financialEntry.update({ where: { id: idPassado }, data: { emporio_other_name: null } });
    const fecha = (await Fech.fecharMesEconomicoAction(A.db, A.ator, { company_id: A.empresa, month: Mes.textoDoMes(mPassado) })) as Dado;
    check("(preparo) o mês passado foi fechado no econômico", fecha.ok === true, j(fecha).slice(0, 300));
    const tentativa = (await Dp.adiarVencimentoContaAction(A.db, A.ator, { entry_id: idPassado, due_date: new Date(venc.getTime() + DIA) })) as Dado;
    check("(prova da trava) adiar a mesma conta com o mês fechado é recusado", tentativa.ok === false && tentativa.code === "PERIODO_FECHADO", j(tentativa).slice(0, 200));
    const rFechado = await patch(A.tok, idPassado, { supplier_id: A.fornecedor.id });
    check("com o mês fechado, o PATCH passa (200)", rFechado.status === 200 && (await linha(idPassado)).emporio_supplier_id === A.fornecedor.id, j(rFechado).slice(0, 300));

    const rFin = await patch(A.tokFin, idAberta, { supplier_id: A.fornecedor.id });
    check("quem não é Dono nem Gerente geral (Financeiro): 403", rFin.status === 403 && (await historico(idAberta)) === 0, j(rFin));
    const rOutro = await patch(B.tok, idAberta, { supplier_id: B.fornecedor.id });
    check("isolamento: o dono de outro tenant recebe 404 na conta", rOutro.status === 404, j(rOutro));
    const rInexistente = await patch(A.tok, "nao-existe", { supplier_id: A.fornecedor.id });
    check("conta que não existe: 404", rInexistente.status === 404, j(rInexistente));
    const rSemSessao = await withBearer(null, (): Promise<Response> =>
      rota.PATCH(new Request("http://localhost/api/v1/emporio/payables/x/payee", { method: "PATCH", body: "{}" }), { params: Promise.resolve({ id: idAberta }) }),
    );
    check("sem sessão: 401", rSemSessao.status === 401, String(rSemSessao.status));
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

  console.log(falhas === 0 ? "\n✅ M200 completo" : `\n❌ M200: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
