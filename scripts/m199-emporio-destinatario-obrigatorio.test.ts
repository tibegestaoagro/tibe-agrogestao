import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M199: Módulo 39 (Empório), ajustes do financeiro, Onda 2, Tarefa 2: toda conta a pagar nova diz para quem é
 * (C160) e a despesa fixa a pagar leva o destinatário para cada mês gerado (C161).
 * Roda: `npm run test:m199`
 *
 * Seção 1: conta avulsa e lançamento direto de saída recusam sem destinatário (e a entrada sem identificação segue).
 * Seção 2: despesa fixa a pagar: recusas, nome livre, fornecedor, o nome na lista de contas a pagar.
 * Seção 3: trocar o destinatário do modelo muda a ocorrência pendente, nunca a paga; o modelo antigo exige o destinatário na edição (C160), pela action e pela rota.
 * Seção 4: a despesa a receber segue com o devedor; isolamento (fornecedor de outro tenant); rota.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏷️ M199: Empório, ajustes do financeiro: o destinatário da conta a pagar\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const FRASE = "Escolha para quem é a conta: um fornecedor ou o nome de quem recebe.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Ld = (await import("@/lib/actions/emporio-lancamento-direto")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Mes = await import("@/lib/emporio/mes");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const m0 = Mes.mesAtualEmBrasilia();
  const m1 = Mes.somarMeses(m0, 1);

  try {
    const mkMundo = async (rot: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M199 ${rot} ${stamp}`, document: `M199${rot}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
      const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
      const owner = await prisma.user.create({ data: { tenant_id: t.id, name: `M199 own ${rot}`, email: `m199-own-${rot}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
      const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
      const ator = { id: owner.id as string, role: "OWNER" as const };
      const loja = await P.establishment.create({ data: { tenant_id: t.id, name: `Loja M199 ${rot}`, company_id: empresa } });
      const fornecedor = await P.emporioSupplier.create({ data: { tenant_id: t.id, name: `Forn ${rot} M199`, kind: "externo" } });
      const cr = await Cx.criarContaAction(db, ator, { name: `Conta ${rot} ${stamp}`, bank: "Banco M199", company_id: empresa });
      if (!cr.ok) throw new Error(`conta: ${j(cr)}`);
      const conta = cr.data.id as string;
      await P.bankAccount.update({ where: { id: conta }, data: { company_id: empresa } });
      const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: conta, amount: 5000 });
      if (!sb.ok) throw new Error(`saldo: ${j(sb)}`);
      const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `Cli ${rot} M199` } });
      return { t, db, tok, ator, loja, fornecedor, conta, despesa, receita, cliente };
    };
    const A = await mkMundo("A");
    const B = await mkMundo("B");

    const hoje = hojeEmBrasilia() as Date;
    let seq = 0;
    const avulsa = (extra: Dado = {}) =>
      Dp.criarContaAvulsaAction(A.db, A.ator, {
        establishment_id: A.loja.id, description: `Conta ${++seq}`, amount: 50, due_date: new Date(hoje.getTime() + 5 * DIA),
        status: "pending", cost_center_id: A.despesa, ...extra,
      });
    const direto = (extra: Dado = {}) =>
      Ld.lancarDiretoAction(A.db, A.ator, {
        operation_key: `m199-${stamp}-${++seq}`, nature: "saida", establishment_id: A.loja.id, occurred_on: hoje, amount: 10,
        description: `Direto ${seq}`, cost_center_id: A.despesa, place: { bank_account_id: A.conta }, ...extra,
      });

    // ---------------------------------------------------------------- 1
    console.log("1) conta avulsa e lançamento direto");
    const semDest = (await avulsa()) as Dado;
    check("conta avulsa sem destinatário: 422 em emporio_supplier_id com a frase", !semDest.ok && semDest.status === 422 && semDest.field === "emporio_supplier_id" && semDest.message === FRASE, j(semDest));
    const comForn = (await avulsa({ emporio_supplier_id: A.fornecedor.id })) as Dado;
    check("conta avulsa com fornecedor: ok, e o nome do fornecedor está na conta", comForn.ok === true && comForn.data.entry.supplier_name === A.fornecedor.name, j(comForn));
    const comOutros = (await avulsa({ emporio_other_name: "Maria Souza" })) as Dado;
    check("conta avulsa com Outros: ok, e o nome livre está na conta", comOutros.ok === true && comOutros.data.entry.supplier_name === "Maria Souza", j(comOutros));

    const dSem = (await direto()) as Dado;
    check("direto de saída sem destinatário: 422 em supplier_id com a frase", !dSem.ok && dSem.status === 422 && dSem.field === "supplier_id" && dSem.message === FRASE, j(dSem));
    check("e a recusa não gravou lançamento", (await P.financialEntry.count({ where: { tenant_id: A.t.id, emporio_direct: true } })) === 0);
    const dForn = (await direto({ supplier_id: A.fornecedor.id })) as Dado;
    check("direto de saída com fornecedor: ok", dForn.ok === true, j(dForn));
    const dOutro = (await direto({ other_name: "Chaveiro" })) as Dado;
    check("direto de saída com Outros: ok", dOutro.ok === true, j(dOutro));
    const dEntrada = (await direto({ nature: "entrada", cost_center_id: A.receita })) as Dado;
    check("direto de ENTRADA sem identificação continua ok", dEntrada.ok === true, j(dEntrada));

    // ---------------------------------------------------------------- 2
    console.log("\n2) despesa fixa a pagar");
    const base = (extra: Dado = {}) => ({
      name: `Aluguel ${++seq}`, kind: "pagar", cost_center_id: A.despesa, amount: 800, due_day: 20, split_kind: "percentual",
      splits: [{ establishment_id: A.loja.id, value: 100 }], ...extra,
    });
    const fSem = (await Dp.criarDespesaFixaAction(A.db, A.ator, base())) as Dado;
    check("sem destinatário: 422 em supplier_id com a frase", !fSem.ok && fSem.status === 422 && fSem.field === "supplier_id" && fSem.message === FRASE, j(fSem));
    const fDois = (await Dp.criarDespesaFixaAction(A.db, A.ator, base({ supplier_id: A.fornecedor.id, other_name: "Maria" }))) as Dado;
    check("fornecedor E nome juntos: 422 em supplier_id", !fDois.ok && fDois.status === 422 && fDois.field === "supplier_id", j(fDois));
    const fOutroTenant = (await Dp.criarDespesaFixaAction(A.db, A.ator, base({ supplier_id: B.fornecedor.id }))) as Dado;
    check("isolamento: fornecedor de outro tenant recusa em supplier_id", !fOutroTenant.ok && fOutroTenant.field === "supplier_id", j(fOutroTenant));
    check("as recusas não criaram modelo", (await P.fixedExpenseTemplate.count({ where: { tenant_id: A.t.id } })) === 0);

    const fMaria = (await Dp.criarDespesaFixaAction(A.db, A.ator, base({ other_name: "Maria Souza" }))) as Dado;
    check("com other_name: ok, o modelo guarda o nome", fMaria.ok === true && fMaria.data.other_name === "Maria Souza" && fMaria.data.supplier_id === null, j(fMaria));
    const idMaria = fMaria.data?.id as string;
    const occMaria: Dado[] = await P.fixedExpenseOccurrence.findMany({ where: { template_id: idMaria }, orderBy: { period: "asc" }, include: { financial_entry: true } });
    check("cada mês gerado leva emporio_other_name = Maria Souza", occMaria.length >= 12 && occMaria.every((o) => o.financial_entry.emporio_other_name === "Maria Souza" && o.financial_entry.emporio_supplier_id === null), `n=${occMaria.length}`);
    const lista = (await Dp.listarContasAPagarAction(A.db, A.ator, {})) as Dado;
    const daMaria = lista.ok ? (lista.data.items ?? lista.data).filter((c: Dado) => c.origin === "despesa_fixa") : [];
    check("a conta a pagar da despesa fixa mostra o destinatário em supplier_name", daMaria.length > 0 && daMaria.every((c: Dado) => c.supplier_name === "Maria Souza"), j(lista).slice(0, 200));

    const fForn = (await Dp.criarDespesaFixaAction(A.db, A.ator, base({ supplier_id: A.fornecedor.id }))) as Dado;
    check("com fornecedor: ok, o modelo traz supplier_name", fForn.ok === true && fForn.data.supplier_id === A.fornecedor.id && fForn.data.supplier_name === A.fornecedor.name, j(fForn));
    const occForn: Dado[] = await P.fixedExpenseOccurrence.findMany({ where: { template_id: fForn.data.id }, include: { financial_entry: true } });
    check("cada mês leva emporio_supplier_id", occForn.length >= 12 && occForn.every((o) => o.financial_entry.emporio_supplier_id === A.fornecedor.id));

    // ---------------------------------------------------------------- 3
    console.log("\n3) trocar o destinatário do modelo");
    const paga = occMaria[0].financial_entry_id as string;
    const pg = (await Dp.pagarDespesasAction(A.db, A.ator, { entry_ids: [paga], paid_at: hoje, from: { bank_account_id: A.conta } })) as Dado;
    check("(preparo) a primeira ocorrência foi paga", pg.ok === true, j(pg).slice(0, 200));
    const troca = (await Dp.editarDespesaFixaAction(A.db, A.ator, idMaria, { supplier_id: A.fornecedor.id })) as Dado;
    check("trocar para fornecedor: ok, e o outro nome some do modelo", troca.ok === true && troca.data.supplier_id === A.fornecedor.id && troca.data.other_name === null, j(troca));
    const depois: Dado[] = await P.fixedExpenseOccurrence.findMany({ where: { template_id: idMaria }, orderBy: { period: "asc" }, include: { financial_entry: true } });
    const pendentes = depois.filter((o) => o.financial_entry_id !== paga && o.financial_entry.status === "pending");
    check("as pendentes passam a ter o fornecedor e perdem o nome livre", pendentes.length >= 11 && pendentes.every((o) => o.financial_entry.emporio_supplier_id === A.fornecedor.id && o.financial_entry.emporio_other_name === null), `n=${pendentes.length}`);
    const aPaga = depois.find((o) => o.financial_entry_id === paga)!;
    check("a já paga NÃO muda", aPaga.financial_entry.emporio_other_name === "Maria Souza" && aPaga.financial_entry.emporio_supplier_id === null, j(aPaga.financial_entry));
    const trocaVazia = (await Dp.editarDespesaFixaAction(A.db, A.ator, idMaria, { other_name: " " })) as Dado;
    check("limpar o destinatário (nenhum dos dois): 422 em supplier_id", !trocaVazia.ok && trocaVazia.field === "supplier_id", j(trocaVazia));

    // modelo antigo, sem destinatário: quem edita preenche uma vez (C160)
    const antigo = await P.fixedExpenseTemplate.create({
      data: { tenant_id: A.t.id, name: "Antigo M199", kind: "pagar", category: "Antigo M199", cost_center_id: A.despesa, amount: 100, due_day: 10, split_kind: "percentual", starts_on: new Date(Date.UTC(m1.ano, m1.mes - 1, 1)), created_by_user_id: A.ator.id, updated_by_user_id: A.ator.id },
    });
    await P.fixedExpenseSplit.create({ data: { tenant_id: A.t.id, template_id: antigo.id, establishment_id: A.loja.id, value: 100 } });
    const renomear = (await Dp.editarDespesaFixaAction(A.db, A.ator, antigo.id, { name: "Antigo renomeado M199" })) as Dado;
    check("modelo antigo sem destinatário: renomear sem destinatário recusa 422 em supplier_id com a frase", !renomear.ok && renomear.status === 422 && renomear.field === "supplier_id" && renomear.message === FRASE, j(renomear));
    const renomearComNome = (await Dp.editarDespesaFixaAction(A.db, A.ator, antigo.id, { name: "Antigo renomeado M199", other_name: "Maria Souza" })) as Dado;
    check("renomear mandando other_name: 200 e grava o destinatário", renomearComNome.ok === true && renomearComNome.data.name === "Antigo renomeado M199" && renomearComNome.data.other_name === "Maria Souza", j(renomearComNome));
    const renomearDepois = (await Dp.editarDespesaFixaAction(A.db, A.ator, antigo.id, { name: "Antigo de novo M199" })) as Dado;
    check("com o destinatário preenchido, renomear sem mexer nele segue ok", renomearDepois.ok === true && renomearDepois.data.other_name === "Maria Souza", j(renomearDepois));
    const antigoRota = await P.fixedExpenseTemplate.create({
      data: { tenant_id: A.t.id, name: "Antigo rota M199", kind: "pagar", category: "Antigo rota M199", cost_center_id: A.despesa, amount: 100, due_day: 10, split_kind: "percentual", starts_on: new Date(Date.UTC(m1.ano, m1.mes - 1, 1)), created_by_user_id: A.ator.id, updated_by_user_id: A.ator.id },
    });
    await P.fixedExpenseSplit.create({ data: { tenant_id: A.t.id, template_id: antigoRota.id, establishment_id: A.loja.id, value: 100 } });
    const rotaId = await import("@/app/api/v1/emporio/fixed-expenses/[id]/route");
    const patchRota = async (id: string, corpo: Dado) => {
      const res = await withBearer(A.tok, (): Promise<Response> =>
        rotaId.PATCH(new Request("http://localhost/api/v1/emporio/fixed-expenses/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }), { params: Promise.resolve({ id }) }),
      );
      return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
    };
    const pr1 = await patchRota(antigoRota.id, { name: "Renomeado pela rota" });
    check("rota PATCH de modelo antigo sem destinatário: 422 com field supplier_id", pr1.status === 422 && pr1.corpo?.error?.field === "supplier_id", j(pr1));
    const pr2 = await patchRota(antigoRota.id, { name: "Renomeado pela rota", supplier_id: A.fornecedor.id });
    check("rota PATCH com supplier_id: 200", pr2.status === 200 && pr2.corpo?.data?.supplier_id === A.fornecedor.id, j(pr2).slice(0, 300));

    // critério automático a pagar (sem splits)
    const auto = (await Dp.criarDespesaFixaAction(A.db, A.ator, { name: `Luz auto ${++seq}`, kind: "pagar", cost_center_id: A.despesa, amount: 300, due_day: 15, split_kind: "area" })) as Dado;
    check("despesa fixa automática a pagar sem destinatário: 422 em supplier_id com a frase", !auto.ok && auto.status === 422 && auto.field === "supplier_id" && auto.message === FRASE, j(auto));
    const autoOk = (await Dp.criarDespesaFixaAction(A.db, A.ator, { name: `Luz auto ${++seq}`, kind: "pagar", cost_center_id: A.despesa, amount: 300, due_day: 15, split_kind: "area", other_name: "Companhia de Luz" })) as Dado;
    check("despesa fixa automática a pagar com destinatário: ok", autoOk.ok === true && autoOk.data.other_name === "Companhia de Luz", j(autoOk));

    // ---------------------------------------------------------------- 4
    console.log("\n4) a receber, isolamento e rota");
    const rSem = (await Dp.criarDespesaFixaAction(A.db, A.ator, base({ kind: "receber", cost_center_id: A.receita }))) as Dado;
    check("a receber sem devedor continua recusando em customer_id", !rSem.ok && rSem.field === "customer_id", j(rSem));
    const rOk = (await Dp.criarDespesaFixaAction(A.db, A.ator, base({ kind: "receber", cost_center_id: A.receita, customer_id: A.cliente.id }))) as Dado;
    check("a receber com cliente continua ok", rOk.ok === true && rOk.data.customer_id === A.cliente.id && rOk.data.supplier_id === null, j(rOk));
    const rForn = (await Dp.criarDespesaFixaAction(A.db, A.ator, base({ kind: "receber", cost_center_id: A.receita, customer_id: A.cliente.id, supplier_id: A.fornecedor.id }))) as Dado;
    check("a receber com fornecedor: 422 em supplier_id", !rForn.ok && rForn.field === "supplier_id", j(rForn));

    const rota = await import("@/app/api/v1/emporio/fixed-expenses/route");
    const post = async (corpo: Dado) => {
      const res = await withBearer(A.tok, (): Promise<Response> =>
        rota.POST(new Request("http://localhost/api/v1/emporio/fixed-expenses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })),
      );
      return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
    };
    const rt1 = await post(base());
    check("rota: sem destinatário devolve 422 com field supplier_id", rt1.status === 422 && rt1.corpo?.error?.field === "supplier_id", j(rt1));
    const rt2 = await post(base({ supplier_id: A.fornecedor.id }));
    check("rota: com supplier_id devolve 201", rt2.status === 201 && rt2.corpo?.data?.supplier_id === A.fornecedor.id, j(rt2).slice(0, 300));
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

  console.log(falhas === 0 ? "\n✅ M199 completo" : `\n❌ M199: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
