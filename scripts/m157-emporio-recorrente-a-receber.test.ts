import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M157: Módulo 39 (Empório), Documento Mestre, Entrega 4b, Tarefa 4: o recorrente a receber (C42).
 * Roda: `npm run test:m157`
 *
 * Seção 1: o modelo `receber` gera uma conta a receber avulsa por loja e mês (rateio), sem venda, com o devedor
 *          (cliente ou "outro") e o subcentro de receita.
 * Seção 2: as recusas: sem devedor, devedor duplo, cliente que não existe, subcentro que não é de receita, tipo que não muda.
 * Seção 3: antecedência, mudança de valor com vigência e a aplicação uma a uma (com recebimento, trava).
 * Seção 4: A receber (lista do cliente) e fluxo de caixa: a conta gerada e a estimativa do mês sem conta, sem contar duas vezes.
 * Seção 5: Histórico e a edição (devedor, categoria da conta preservada).
 * Seção 6: as rotas.
 *
 * O saldo é sempre a soma das movimentações: nada aqui grava saldo.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📥 M157: Módulo 39 (Empório), Entrega 4b: o recorrente a receber\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const cent = (x: number) => Math.round(x * 100);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Pj = (await import("@/lib/actions/emporio-projecao")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Rc = (await import("@/lib/actions/emporio-receber")) as Dado;
  const Mes = await import("@/lib/emporio/mes");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    criar: () => import("@/app/api/v1/emporio/fixed-expenses/route"),
    editar: () => import("@/app/api/v1/emporio/fixed-expenses/[id]/route"),
  };

  const m0 = Mes.mesAtualEmBrasilia();
  const m1 = Mes.somarMeses(m0, 1);
  const m2 = Mes.somarMeses(m0, 2);
  const t0 = Mes.textoDoMes(m0);
  const t1 = Mes.textoDoMes(m1);
  const t2 = Mes.textoDoMes(m2);
  const dado = <T>(r: { ok: boolean } & Dado): T => {
    if (!r.ok) throw new Error(`esperava ok: ${j(r)}`);
    return r.data as T;
  };

  type Resp = { status: number; corpo: Dado };
  async function chamar(tok: string, metodo: "POST" | "PATCH", rota: () => Promise<Dado>, id: string | undefined, corpo: unknown): Promise<Resp> {
    const m = await rota();
    const req = new Request("http://localhost/api/v1/emporio/fixed-expenses/x", {
      method: metodo,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
    let json: Dado = {};
    try {
      json = JSON.parse(await res.text());
    } catch {
      // sem corpo
    }
    return { status: res.status, corpo: json };
  }

  try {
    const mkMundo = async (rot: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M157 ${rot} ${stamp}`, document: `M157${rot}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
      const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
      const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
      const owner = await prisma.user.create({ data: { tenant_id: t.id, name: `M157 own ${rot}`, email: `m157-own-${rot}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
      const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
      const ator = { id: owner.id as string, role: "OWNER" as const };
      const loja1 = await P.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M157", company_id: empresa, area_m2: 100 } });
      const loja2 = await P.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M157", company_id: empresa, area_m2: 100 } });
      const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M157 Cliente ${rot} ${stamp}` } });
      return { t, db, tok, ator, loja1, loja2, cliente, receita, despesa };
    };

    const A = await mkMundo("A");
    const nova = async (extra: Dado, mundo = A): Promise<string> =>
      (dado<Dado>(await Dp.criarDespesaFixaAction(mundo.db, mundo.ator, {
        name: `Aluguel recebido ${Math.random().toString(36).slice(2, 8)}`, kind: "receber", customer_id: mundo.cliente.id, cost_center_id: mundo.receita,
        amount: 1000, due_day: 28, split_kind: "area", ...extra,
      }))).id as string;
    const ocorrencias = (id: string): Promise<Dado[]> =>
      P.fixedExpenseOccurrence.findMany({ where: { template_id: id }, orderBy: [{ period: "asc" }, { establishment_id: "asc" }], include: { financial_entry: true } });
    const valoresDoMes = async (id: string, mes: string) =>
      (await ocorrencias(id)).filter((o: Dado) => o.period.toISOString().slice(0, 7) === mes).map((o: Dado) => Number(o.financial_entry.amount));

    // ---------------------------------------------------------------- seção 1
    console.log("1. o modelo a receber gera a conta a receber avulsa");
    const vendasAntes = await P.emporioSale.count({ where: { tenant_id: A.t.id } });
    const base = await nova({});
    {
      const oc = await ocorrencias(base);
      check("recorrente_a_receber_gera_conta_a_receber_avulsa: uma ocorrência por loja no mês atual (2)", oc.length === 2, String(oc.length));
      const e = oc.map((o: Dado) => o.financial_entry);
      check(
        "cada conta é receita avulsa do Empório, pendente, categoria da conta a receber avulsa, com o devedor e o subcentro de receita",
        e.every((x: Dado) => x.entry_type === "income" && x.category === Rc.CATEGORIA_RECEBER_AVULSA && x.status === "pending" && x.emporio_manual === true &&
          x.emporio_customer_id === A.cliente.id && x.emporio_other_name === null && x.emporio_cost_center_id === A.receita && x.related_module === "emporio"),
        j(e[0]),
      );
      check("dividida pela área (500 e 500), vencendo no due_day do mês", e.map((x: Dado) => Number(x.amount)).join() === "500,500" &&
        e.every((x: Dado) => x.due_date.toISOString().slice(0, 10) === `${t0}-28`), j(e.map((x: Dado) => [Number(x.amount), x.due_date])));
      check("a ocorrência liga a conta ao modelo", oc.every((o: Dado) => o.template_id === base && o.financial_entry_id === o.financial_entry.id));
      const view = dado<Dado[]>(await Dp.listarDespesasFixasAction(A.db, A.ator)).find((v: Dado) => v.id === base);
      check("a lista de despesas fixas mostra o tipo e o devedor", view?.kind === "receber" && view?.customer_id === A.cliente.id && view?.customer_name === A.cliente.name, j(view));
      const pagar = dado<Dado>(await Dp.criarDespesaFixaAction(A.db, A.ator, { name: `Luz ${stamp}`, amount: 100, due_day: 5, split_kind: "area", other_name: "Fornecedor de teste" }));
      check("sem kind, o modelo segue sendo a pagar (compatível)", pagar.kind === "pagar" && pagar.customer_id === null && pagar.other_name === "Fornecedor de teste");
      const contasAPagar = dado<Dado>(await Dp.listarContasAPagarAction(A.db, A.ator, {}));
      const lista: Dado[] = Array.isArray(contasAPagar) ? contasAPagar : (contasAPagar.entries ?? contasAPagar.items ?? []);
      check("a conta a receber não aparece em A pagar", !lista.some((c: Dado) => oc.some((o: Dado) => o.financial_entry_id === c.entry_id)), String(lista.length));
    }
    {
      const vendas = await P.emporioSale.count({ where: { tenant_id: A.t.id } });
      const pagamentos = await P.emporioSalePayment.count({ where: { tenant_id: A.t.id } });
      const entradasDeVenda = await P.financialEntry.count({ where: { tenant_id: A.t.id, category: "Vendas do Empório" } });
      check("nao_gera_venda: nenhuma venda, pagamento de venda nem lançamento de venda nasceu", vendas === vendasAntes && pagamentos === 0 && entradasDeVenda === 0, `${vendas}/${pagamentos}/${entradasDeVenda}`);
    }
    {
      const id = await nova({ customer_id: null, other_name: "Locatário Avulso Ltda" });
      const e = (await ocorrencias(id)).map((o: Dado) => o.financial_entry);
      check("devedor_outro_funciona: a conta guarda o nome livre e nenhum cliente", e.length === 2 && e.every((x: Dado) => x.emporio_customer_id === null && x.emporio_other_name === "Locatário Avulso Ltda"), j(e[0]));
      const v = dado<Dado[]>(await Dp.listarDespesasFixasAction(A.db, A.ator)).find((x: Dado) => x.id === id);
      check("a lista mostra o nome livre e nenhum cliente", v?.other_name === "Locatário Avulso Ltda" && v?.customer_id === null && v?.customer_name === null, j(v));
    }
    {
      const id = await nova({ split_kind: "percentual", splits: [{ establishment_id: A.loja1.id, value: 60 }, { establishment_id: A.loja2.id, value: 40 }], advance_months: 0 });
      const oc = await ocorrencias(id);
      check("no rateio manual nascem os 12 meses (24 contas) como a despesa fixa, 600 e 400", oc.length === 24 && (await valoresDoMes(id, t0)).sort().join() === "400,600", `${oc.length} ${j(await valoresDoMes(id, t0))}`);
      check("e todas são contas a receber avulsas", oc.every((o: Dado) => o.financial_entry.entry_type === "income" && o.financial_entry.category === Rc.CATEGORIA_RECEBER_AVULSA));
    }

    // ---------------------------------------------------------------- seção 2
    console.log("\n2. as recusas");
    {
      const tenta = (extra: Dado) => Dp.criarDespesaFixaAction(A.db, A.ator, { name: `Recusa ${Math.random().toString(36).slice(2, 7)}`, kind: "receber", cost_center_id: A.receita, amount: 100, due_day: 5, split_kind: "area", ...extra }) as Promise<Dado>;
      const n0 = await P.fixedExpenseTemplate.count({ where: { tenant_id: A.t.id } });
      const sem = await tenta({});
      check("sem_devedor_recusa: 422 no campo customer_id", !sem.ok && sem.status === 422 && sem.field === "customer_id", j(sem));
      const ambos = await tenta({ customer_id: A.cliente.id, other_name: "Fulano" });
      check("cliente e nome livre juntos: 422 no campo customer_id", !ambos.ok && ambos.status === 422 && ambos.field === "customer_id", j(ambos));
      const naoExiste = await tenta({ customer_id: "nao-existe" });
      check("cliente que não existe: 422 no campo customer_id", !naoExiste.ok && naoExiste.status === 422 && naoExiste.field === "customer_id", j(naoExiste));
      const arquivado = await P.emporioCustomer.create({ data: { tenant_id: A.t.id, name: `M157 Arquivado ${stamp}`, archived_at: new Date() } });
      const arq = await tenta({ customer_id: arquivado.id });
      check("cliente arquivado: 422 no campo customer_id", !arq.ok && arq.status === 422 && arq.field === "customer_id", j(arq));
      const pagarComDevedor = (await Dp.criarDespesaFixaAction(A.db, A.ator, { name: `Pagar ${stamp}`, amount: 100, due_day: 5, split_kind: "area", customer_id: A.cliente.id })) as Dado;
      check("despesa a pagar com devedor: 422 no campo customer_id", !pagarComDevedor.ok && pagarComDevedor.status === 422 && pagarComDevedor.field === "customer_id", j(pagarComDevedor));
      const kindRuim = await tenta({ kind: "outro", customer_id: A.cliente.id });
      check("kind desconhecido: 422 no campo kind", !kindRuim.ok && kindRuim.status === 422 && kindRuim.field === "kind", j(kindRuim));

      const semCentro = await tenta({ customer_id: A.cliente.id, cost_center_id: null });
      check("subcentro_de_receita_obrigatorio: sem subcentro, 422 no campo cost_center_id", !semCentro.ok && semCentro.status === 422 && semCentro.field === "cost_center_id", j(semCentro));
      const centroDeDespesa = await tenta({ customer_id: A.cliente.id, cost_center_id: A.despesa });
      check("com subcentro de despesa: recusa (TYPE_MISMATCH) no campo cost_center_id", !centroDeDespesa.ok && centroDeDespesa.code === "TYPE_MISMATCH" && centroDeDespesa.field === "cost_center_id", j(centroDeDespesa));
      const pagarComReceita = (await Dp.criarDespesaFixaAction(A.db, A.ator, { name: `Pagar2 ${stamp}`, amount: 100, due_day: 5, split_kind: "area", cost_center_id: A.receita, other_name: "Fornecedor de teste" })) as Dado;
      check("despesa a pagar com subcentro de receita: recusa (TYPE_MISMATCH) no campo cost_center_id", !pagarComReceita.ok && pagarComReceita.code === "TYPE_MISMATCH" && pagarComReceita.field === "cost_center_id", j(pagarComReceita));
      const n1 = await P.fixedExpenseTemplate.count({ where: { tenant_id: A.t.id } });
      check("as recusas não deixaram modelo nenhum", n1 === n0, `${n0} -> ${n1}`);
    }
    {
      const id = await nova({});
      const muda = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { kind: "pagar" })) as Dado;
      check("kind_nao_muda_depois_de_criado: editar para pagar recusa 422 no campo kind", !muda.ok && muda.status === 422 && muda.field === "kind", j(muda));
      const modelo = await P.fixedExpenseTemplate.findFirst({ where: { id } });
      check("e o modelo segue receber, com as ocorrências", modelo.kind === "receber" && (await ocorrencias(id)).length === 2);
      const igual = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { kind: "receber", name: `Renomeado ${stamp}` })) as Dado;
      check("mandar o mesmo kind não é mudança: aceita", igual.ok === true && igual.data?.kind === "receber", j(igual));
      const semCentroNoEditar = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { cost_center_id: A.despesa })) as Dado;
      check("editar o subcentro para um de despesa recusa no campo cost_center_id", !semCentroNoEditar.ok && semCentroNoEditar.field === "cost_center_id", j(semCentroNoEditar));
      const ambos = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { customer_id: A.cliente.id, other_name: "Fulano" })) as Dado;
      check("editar com cliente e nome livre juntos: 422 no campo customer_id", !ambos.ok && ambos.status === 422 && ambos.field === "customer_id", j(ambos));
    }

    // ---------------------------------------------------------------- seção 3
    console.log("\n3. antecedência, mudança de valor e aplicação uma a uma");
    const ant = await nova({ advance_months: 2 });
    {
      const oc = await ocorrencias(ant);
      const meses = new Set(oc.map((o: Dado) => o.period.toISOString().slice(0, 7)));
      check("receber_com_antecedencia: o mês atual e os dois seguintes, uma por loja (6 contas a receber)", oc.length === 6 && meses.has(t0) && meses.has(t1) && meses.has(t2), `${oc.length} ${[...meses].join(",")}`);
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator);
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator);
      check("acessar de novo não duplica", (await ocorrencias(ant)).length === 6);
      const r = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, ant, { amount: 1200, effective_from: t1, reason: "Reajuste do aluguel" })) as Dado;
      const lista: Dado[] = r.ok ? r.data.occurrences : [];
      check("a mudança lista as 4 abertas de m1 e m2 com 500 e 600", r.ok && lista.length === 4 && lista.every((o) => o.current_amount === 500 && o.new_amount === 600 && !o.locked), j(r).slice(0, 300));
      check("gravar a mudança não mexeu em conta nenhuma", (await valoresDoMes(ant, t1)).join() === "500,500");
      const oc2 = await ocorrencias(ant);
      const alvo = oc2.find((o: Dado) => o.period.toISOString().startsWith(t1) && o.establishment_id === A.loja1.id);
      const apl = (await Dp.aplicarValorVigenteAction(A.db, A.ator, ant, { occurrence_id: alvo.id })) as Dado;
      const conta = await P.financialEntry.findFirst({ where: { id: alvo.financial_entry_id } });
      check("confirmar_aplica_uma_a_uma: a escolhida vai a 600, segue a mesma conta a receber, e a irmã fica", apl.ok && apl.data?.amount === 600 &&
        Number(conta.amount) === 600 && conta.entry_type === "income" && conta.category === Rc.CATEGORIA_RECEBER_AVULSA && (await valoresDoMes(ant, t1)).sort().join() === "500,600", j(apl));
      // Recebimento parcial: trava.
      const irma = oc2.find((o: Dado) => o.period.toISOString().startsWith(t1) && o.establishment_id === A.loja2.id);
      await P.financialPayment.create({ data: { tenant_id: A.t.id, entry_id: irma.financial_entry_id, amount: 100, paid_at: new Date(), method: "dinheiro" } });
      const r2 = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, ant, { amount: 1400, effective_from: t2, reason: "Segundo reajuste" })) as Dado;
      const lista2 = dado<Dado[]>(await Dp.listarMudancasDeValorAction(A.db, A.ator, ant));
      const travada = lista2[0].occurrences.find((o: Dado) => o.occurrence_id === irma.id);
      check("com recebimento a conta não muda: locked com 'já tem pagamento'", r2.ok && travada?.locked === true && /já tem pagamento/i.test(travada?.locked_reason ?? ""), j(travada));
      const apl2 = (await Dp.aplicarValorVigenteAction(A.db, A.ator, ant, { occurrence_id: irma.id })) as Dado;
      check("confirmar a que tem recebimento: 409 OCCURRENCE_HAS_PAYMENT", !apl2.ok && apl2.status === 409 && apl2.code === "OCCURRENCE_HAS_PAYMENT", j(apl2));
    }
    {
      const sem = await nova({ advance_months: 0 });
      await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, sem, { amount: 1200, effective_from: t1, reason: "Reajuste" });
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator, m1);
      check("o mês que nasce depois nasce com o valor vigente (600) como conta a receber", (await valoresDoMes(sem, t1)).join() === "600,600" && (await valoresDoMes(sem, t0)).join() === "500,500", j(await valoresDoMes(sem, t1)));
      const e = (await ocorrencias(sem)).map((o: Dado) => o.financial_entry);
      check("e todas seguem receita avulsa com o devedor do modelo", e.length === 4 && e.every((x: Dado) => x.entry_type === "income" && x.emporio_customer_id === A.cliente.id && x.category === Rc.CATEGORIA_RECEBER_AVULSA));
    }

    // ---------------------------------------------------------------- seção 4
    console.log("\n4. A receber e fluxo de caixa");
    {
      const B = await mkMundo("B");
      const id = await nova({ amount: 1000, due_day: 28 }, B);
      const fiado = dado<Dado[]>(await Cx.listarFiadoAction(B.db, B.ator, {}));
      const cli = fiado.find((c: Dado) => c.customer_id === B.cliente.id);
      check("aparece_no_a_receber: o cliente deve 1000 em 2 contas (a conta gerada é uma conta a receber como qualquer outra)", cli?.owed === 1000 && cli?.entries?.length === 2, j(cli).slice(0, 300));
      const ate = somarDias(hojeStr, 150);
      const r = (await Pj.lerFluxoDeCaixaAction(B.db, B.ator, { de: hojeStr, ate, agrupar: "dia" })) as Dado;
      let esperado = 0;
      for (let k = 0; k < 8; k += 1) {
        const venc = `${Mes.textoDoMes(Mes.somarMeses(m0, k))}-28`;
        if (venc >= hojeStr && venc <= ate) esperado += 1000;
      }
      const entrou = r.ok ? (r.data.days as Dado[]).reduce((a: number, d: Dado) => a + cent(d.inflow), 0) / 100 : -1;
      const saiu = r.ok ? (r.data.days as Dado[]).reduce((a: number, d: Dado) => a + cent(d.outflow), 0) / 100 : -1;
      check("aparece_no_fluxo: o recorrente entra uma vez por mês como ENTRADA (a conta gerada mais a estimativa dos meses sem conta), e nada sai", r.ok && entrou === esperado && esperado > 0 && saiu === 0, `entrou ${entrou}, esperado ${esperado}, saiu ${saiu} ${r.ok ? "" : j(r)}`);
      const nota = r.ok ? (r.data.notes as string[]) : [];
      check("a nota de estimativa aparece (há meses sem conta)", nota.some((x) => /estimativa/i.test(x)), j(nota));

      // Com antecedência 2 nascem 3 meses: o que já nasceu não é estimado de novo.
      const C = await mkMundo("C");
      await nova({ amount: 1000, due_day: 28, advance_months: 2 }, C);
      const rc = (await Pj.lerFluxoDeCaixaAction(C.db, C.ator, { de: hojeStr, ate, agrupar: "dia" })) as Dado;
      const entrouC = rc.ok ? (rc.data.days as Dado[]).reduce((a: number, d: Dado) => a + cent(d.inflow), 0) / 100 : -1;
      check("com antecedência o mês gerado não é contado duas vezes (mesma entrada total)", rc.ok && entrouC === esperado, `entrou ${entrouC}, esperado ${esperado}`);

      // A visão por semana (a antiga) também enxerga a entrada.
      const sem = (await Pj.lerFluxoProjetadoAction(B.db, B.ator, { days: 90 })) as Dado;
      const fiadoSemanas = sem.ok ? (sem.data.weeks as Dado[]).reduce((a: number, w: Dado) => a + cent(w.receivables.fiado), 0) / 100 : -1;
      let esperado90 = 0;
      const ate90 = somarDias(hojeStr, 89);
      for (let k = 0; k < 5; k += 1) {
        const venc = `${Mes.textoDoMes(Mes.somarMeses(m0, k))}-28`;
        if (venc >= hojeStr && venc <= ate90) esperado90 += 1000;
      }
      check("a projeção por semana soma o recorrente a receber na coluna de a receber", sem.ok && fiadoSemanas >= esperado90 && esperado90 > 0, `semanas ${fiadoSemanas} esperado ${esperado90}`);

      // Encerrado, não estima mais.
      await Dp.encerrarDespesaFixaAction(B.db, B.ator, id);
      const re = (await Pj.lerFluxoDeCaixaAction(B.db, B.ator, { de: hojeStr, ate, agrupar: "dia" })) as Dado;
      const entrouE = re.ok ? (re.data.days as Dado[]).reduce((a: number, d: Dado) => a + cent(d.inflow), 0) / 100 : -1;
      const venc0 = `${t0}-28`;
      check("encerrado, não se estima mais mês nenhum (só resta a conta do mês atual, se ainda vence)", re.ok && entrouE === (venc0 >= hojeStr ? 1000 : 0), `entrou ${entrouE}`);
    }

    // ---------------------------------------------------------------- seção 5
    console.log("\n5. Histórico e edição");
    {
      const id = await nova({ name: `Historico ${stamp}` });
      const hist = (await P.emporioAuditLog.findMany({ where: { tenant_id: A.t.id, target_id: id }, orderBy: { created_at: "asc" } })) as Dado[];
      check("historico: a criação do recorrente a receber vai ao Histórico, dizendo que é a receber", hist.length === 1 && hist[0].action === "despesa.fixa" && /recorrente a receber/.test(hist[0].summary), j(hist.map((h) => h.summary)));
      const ed = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { customer_id: null, other_name: "Novo Devedor", amount: 2000 })) as Dado;
      const e = (await ocorrencias(id)).map((o: Dado) => o.financial_entry);
      check(
        "editar troca o devedor e o valor das contas abertas, e a categoria da conta a receber continua a mesma",
        ed.ok && e.every((x: Dado) => x.emporio_customer_id === null && x.emporio_other_name === "Novo Devedor" && Number(x.amount) === 1000 && x.category === Rc.CATEGORIA_RECEBER_AVULSA),
        j(ed).slice(0, 200) + j(e[0]),
      );
      const hist2 = (await P.emporioAuditLog.findMany({ where: { tenant_id: A.t.id, target_id: id } })) as Dado[];
      check("a edição também vai ao Histórico", hist2.length === 2, String(hist2.length));
    }

    console.log("\n5b. cliente arquivado depois e renomear");
    {
      const cli = await P.emporioCustomer.create({ data: { tenant_id: A.t.id, name: `M157 Sairá ${stamp}` } });
      const id = await nova({ customer_id: cli.id });
      await P.emporioCustomer.update({ where: { id: cli.id }, data: { archived_at: new Date() } });
      const r = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { name: `Renomeado arquivado ${stamp}` })) as Dado;
      check("editar_modelo_de_cliente_arquivado_sem_trocar_devedor: renomear aceita", r.ok === true && r.data?.customer_id === cli.id, j(r).slice(0, 200));
      const troca = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { customer_id: cli.id, other_name: null })) as Dado;
      check("mandar o mesmo cliente arquivado também não é troca: aceita", troca.ok === true, j(troca).slice(0, 200));
      const novoArq = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { customer_id: (await P.emporioCustomer.create({ data: { tenant_id: A.t.id, name: `M157 Outro arq ${stamp}`, archived_at: new Date() } })).id })) as Dado;
      check("trocar para outro cliente arquivado segue recusando 422 em customer_id", !novoArq.ok && novoArq.status === 422 && novoArq.field === "customer_id", j(novoArq));
    }
    {
      const id = await nova({ advance_months: 1, name: `Nome antigo ${stamp}` });
      const oc = await ocorrencias(id);
      const paga = oc.find((o: Dado) => o.period.toISOString().startsWith(t0) && o.establishment_id === A.loja1.id);
      await P.financialPayment.create({ data: { tenant_id: A.t.id, entry_id: paga.financial_entry_id, amount: 100, paid_at: new Date(), method: "dinheiro" } });
      const r = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { name: `Nome novo ${stamp}` })) as Dado;
      const depois = await ocorrencias(id);
      const desc = (o: Dado) => o.financial_entry.emporio_manual_description as string;
      const abertas = depois.filter((o: Dado) => o.id !== paga.id);
      check(
        "renomear_atualiza_a_descricao_das_abertas: as sem recebimento passam a 'Nome novo (mês/ano)'",
        r.ok && abertas.length === 3 && abertas.every((o: Dado) => desc(o).startsWith(`Nome novo ${stamp} (`)),
        j(abertas.map(desc)),
      );
      const intacta = depois.find((o: Dado) => o.id === paga.id);
      check("a que já tem recebimento mantém o nome antigo", desc(intacta).startsWith(`Nome antigo ${stamp} (`), desc(intacta));
    }

    // ---------------------------------------------------------------- seção 6
    console.log("\n6. as rotas");
    {
      const ok = await chamar(A.tok, "POST", R.criar, undefined, { name: `Rota receber ${stamp}`, kind: "receber", customer_id: A.cliente.id, cost_center_id: A.receita, amount: 300, due_day: 10, split_kind: "area" });
      check("POST com kind receber: 201 com o tipo e o devedor", ok.status === 201 && ok.corpo?.data?.kind === "receber" && ok.corpo?.data?.customer_id === A.cliente.id, `${ok.status} ${j(ok.corpo).slice(0, 200)}`);
      const outro = await chamar(A.tok, "POST", R.criar, undefined, { name: `Rota outro ${stamp}`, kind: "receber", other_name: "Locatário", cost_center_id: A.receita, amount: 300, due_day: 10, split_kind: "area" });
      check("POST com other_name: 201", outro.status === 201 && outro.corpo?.data?.other_name === "Locatário", `${outro.status} ${j(outro.corpo).slice(0, 200)}`);
      const sem = await chamar(A.tok, "POST", R.criar, undefined, { name: `Rota sem ${stamp}`, kind: "receber", cost_center_id: A.receita, amount: 300, due_day: 10, split_kind: "area" });
      check("sem devedor: 422 com field customer_id", sem.status === 422 && sem.corpo?.error?.field === "customer_id", `${sem.status} ${j(sem.corpo)}`);
      const ruim = await chamar(A.tok, "POST", R.criar, undefined, { name: `Rota ruim ${stamp}`, kind: "xis", customer_id: A.cliente.id, amount: 300, due_day: 10, split_kind: "area" });
      check("kind inválido: 422 com field kind (pelo Zod)", ruim.status === 422 && ruim.corpo?.error?.field === "kind", `${ruim.status} ${j(ruim.corpo)}`);
      const id = ok.corpo?.data?.id as string;
      const muda = await chamar(A.tok, "PATCH", R.editar, id, { kind: "pagar" });
      check("PATCH tentando mudar o tipo: 422 com field kind", muda.status === 422 && muda.corpo?.error?.field === "kind", `${muda.status} ${j(muda.corpo)}`);
      const troca = await chamar(A.tok, "PATCH", R.editar, id, { customer_id: null, other_name: "Trocado pela rota" });
      check("PATCH troca o devedor para um nome livre", troca.status === 200 && troca.corpo?.data?.other_name === "Trocado pela rota" && troca.corpo?.data?.customer_id === null, `${troca.status} ${j(troca.corpo).slice(0, 200)}`);
    }

    // ---------------------------------------------------------------- seção acordo
    console.log("\n7. acordo: a conta absorvida por um acordo de fiado nunca revive (Ruling R5)");
    {
      const Ac = (await import("@/lib/actions/emporio-acordos")) as Dado;
      const clienteB = await P.emporioCustomer.create({ data: { tenant_id: A.t.id, name: `M157 Devedor acordo ${stamp}` } });
      const id = await nova({ customer_id: clienteB.id, advance_months: 0 });
      const oc0 = (await ocorrencias(id)).filter((o: Dado) => o.period.toISOString().slice(0, 7) === t0);
      const origem = oc0[0].financial_entry_id as string;
      const irma = oc0[1].financial_entry_id as string;
      const ac = (await Ac.fazerAcordoAction(A.db, A.ator, clienteB.id, {
        entry_ids: [origem],
        installments: [{ due_date: somarDias(hojeStr, 30), amount: 250 }, { due_date: somarDias(hojeStr, 60), amount: 250 }],
      })) as Dado;
      check("o acordo absorve a conta do recorrente (setup)", ac.ok === true, j(ac));
      const lerOrigem = () => P.financialEntry.findUnique({ where: { id: origem } });
      const parcelas = () => P.financialEntry.findMany({ where: { tenant_id: A.t.id, agreement_id: ac.data?.id, status: { not: "cancelled" } }, orderBy: { due_date: "asc" } });
      const antes = await lerOrigem();
      check("origem cancelada com agreement_id e duas parcelas abertas (setup)", antes.status === "cancelled" && !!antes.agreement_id && (await parcelas()).length === 2);
      const parcelasAntes = j((await parcelas()).map((p: Dado) => [p.id, p.status, Number(p.amount), p.due_date]));

      const ed = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { name: `Renomeado ${stamp}`, amount: 1200 })) as Dado;
      check("editar o modelo (renomear e mudar o valor) é aceito", ed.ok === true, j(ed));
      const depois = await lerOrigem();
      check(
        "editar_modelo_nao_reabre_conta_absorvida_por_acordo: a origem segue cancelada, com agreement_id, valor, vencimento e descrição intactos",
        depois.status === "cancelled" && depois.agreement_id === antes.agreement_id && Number(depois.amount) === Number(antes.amount) &&
          depois.due_date.getTime() === antes.due_date.getTime() && depois.emporio_manual_description === antes.emporio_manual_description,
        j(depois),
      );
      check("as parcelas do acordo não mudam", j((await parcelas()).map((p: Dado) => [p.id, p.status, Number(p.amount), p.due_date])) === parcelasAntes);
      const irmaDepois = await P.financialEntry.findUnique({ where: { id: irma } });
      check("a conta irmã (de outra loja, sem acordo) segue o modelo", irmaDepois.status === "pending" && Number(irmaDepois.amount) === 600, j(irmaDepois));
      const aReceber = await P.financialEntry.count({ where: { tenant_id: A.t.id, emporio_customer_id: clienteB.id, status: "pending", agreement_id: null } });
      check("o cliente não passa a dever duas vezes: só a irmã e as parcelas do acordo abertas", aReceber === 1, String(aReceber));

      const rec = (await Dp.recalcularMesDaDespesaFixaAction(A.db, A.ator, id, { month: t0 })) as Dado;
      const aposRec = await lerOrigem();
      const ocAposRec = (await ocorrencias(id)).find((o: Dado) => o.id === oc0[0].id);
      check(
        "recalcular_mes_nao_reabre_conta_absorvida: a origem segue cancelada com agreement_id e a ocorrência ainda aponta para ela",
        (rec.ok === true || rec.code === "MES_FECHADO") && aposRec.status === "cancelled" && aposRec.agreement_id === antes.agreement_id && ocAposRec.financial_entry_id === origem,
        j(rec) + j(aposRec),
      );
      check("e as parcelas do acordo continuam as mesmas", j((await parcelas()).map((p: Dado) => [p.id, p.status, Number(p.amount), p.due_date])) === parcelasAntes);

      const mv = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, id, { amount: 1500, effective_from: t0, reason: "teste acordo" })) as Dado;
      const lista: Dado[] = mv.ok ? mv.data.occurrences : [];
      check(
        "mudar_valor_nao_lista_a_absorvida_como_aberta: a ocorrência absorvida não aparece na lista",
        mv.ok === true && !lista.some((o: Dado) => o.financial_entry_id === origem) && lista.some((o: Dado) => o.occurrence_id === oc0[1].id),
        j(mv).slice(0, 300),
      );
      const ap = (await Dp.aplicarValorVigenteAction(A.db, A.ator, id, { financial_entry_id: origem })) as Dado;
      const aposAp = await lerOrigem();
      check("aplicar o valor vigente na absorvida recusa e não a muda", ap.ok === false && ap.status === 409 && aposAp.status === "cancelled" && Number(aposAp.amount) === Number(antes.amount), j(ap));
    }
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

  console.log(falhas === 0 ? "\n✅ M157 completo" : `\n❌ M157: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
