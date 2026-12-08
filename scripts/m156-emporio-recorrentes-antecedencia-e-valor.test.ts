import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M156: Módulo 39 (Empório), Documento Mestre, Entrega 4b, Tarefa 3: a antecedência e a mudança de valor com vigência
 * das despesas fixas (C40, C41).
 * Roda: `npm run test:m156`
 *
 * Seção 1: o valor vigente (função pura).
 * Seção 2: a antecedência: gera do mês atual até `advance_months` adiante, sem duplicar (nem com acessos ao mesmo
 *          tempo), voltar a 0 não apaga, e fora de 0 a 12 recusa em `advance_months`.
 * Seção 3: a mudança de valor: lista as abertas a partir do mês, a que tem baixa não muda, confirmar muda só a escolhida,
 *          o mês que nasce depois usa o valor novo, duas mudanças no mesmo mês recusam, e tudo vai ao Histórico.
 * Seção 4: as rotas (amount-changes e apply).
 * Seção 5: o fluxo de caixa não conta duas vezes o mês gerado com antecedência.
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

console.log("📅 M156: Módulo 39 (Empório), Entrega 4b: antecedência e mudança de valor das despesas fixas\n");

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
  const Mes = await import("@/lib/emporio/mes");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    mudancas: () => import("@/app/api/v1/emporio/fixed-expenses/[id]/amount-changes/route"),
    aplicar: () => import("@/app/api/v1/emporio/fixed-expenses/[id]/amount-changes/apply/route"),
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
  async function chamar(tok: string, metodo: "GET" | "POST" | "PATCH", rota: () => Promise<Dado>, id: string | undefined, corpo?: unknown): Promise<Resp> {
    let m: Dado;
    try {
      m = await rota();
    } catch {
      return { status: 0, corpo: {} };
    }
    const req = new Request("http://localhost/api/v1/emporio/fixed-expenses/x", {
      method: metodo,
      headers: { "content-type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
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
    // ---------------------------------------------------------------- seção 1
    console.log("1. o valor vigente (sem banco)");
    {
      const vv = Dp.valorVigente as (b: number, c: { amount: number; effective_from: Date }[], m: unknown) => number;
      const ch = [
        { amount: 120, effective_from: new Date("2027-03-01T00:00:00Z") },
        { amount: 150, effective_from: new Date("2027-06-01T00:00:00Z") },
      ];
      check("antes da primeira mudança vale o valor do modelo", typeof vv === "function" && vv(100, ch, { ano: 2027, mes: 2 }) === 100);
      check("no mês da mudança já vale o valor novo", typeof vv === "function" && vv(100, ch, { ano: 2027, mes: 3 }) === 120);
      check("entre duas mudanças vale a mais recente que já começou", typeof vv === "function" && vv(100, ch, { ano: 2027, mes: 5 }) === 120);
      check("depois da última vale a última, mesmo se a lista vier fora de ordem", typeof vv === "function" && vv(100, [...ch].reverse(), { ano: 2028, mes: 1 }) === 150);
    }

    // ---------------------------------------------------------------- mundo
    const mkMundo = async (rot: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M156 ${rot} ${stamp}`, document: `M156${rot}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
      const owner = await prisma.user.create({ data: { tenant_id: t.id, name: `M156 own ${rot}`, email: `m156-own-${rot}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
      const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
      const ator = { id: owner.id as string, role: "OWNER" as const };
      const loja1 = await P.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M156", company_id: empresa, area_m2: 100 } });
      const loja2 = await P.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M156", company_id: empresa, area_m2: 100 } });
      const conta = await P.bankAccount.create({ data: { tenant_id: t.id, name: `M156 conta ${rot} ${stamp}`, company_id: empresa } });
      return { t, db, tok, ator, loja1, loja2, conta };
    };

    const A = await mkMundo("A");
    const nova = async (extra: Dado, mundo = A): Promise<string> =>
      (dado<Dado>(await Dp.criarDespesaFixaAction(mundo.db, mundo.ator, { other_name: "Fornecedor de teste", name: `Fixa ${Math.random().toString(36).slice(2, 8)}`, amount: 1000, due_day: 28, split_kind: "area", ...extra }))).id as string;
    const ocorrencias = (id: string): Promise<Dado[]> =>
      P.fixedExpenseOccurrence.findMany({ where: { template_id: id }, orderBy: [{ period: "asc" }, { establishment_id: "asc" }], include: { financial_entry: true } });
    const valoresDoMes = async (id: string, mes: string) =>
      (await ocorrencias(id)).filter((o: Dado) => o.period.toISOString().slice(0, 7) === mes).map((o: Dado) => Number(o.financial_entry.amount));

    // ---------------------------------------------------------------- seção 2
    console.log("\n2. a antecedência (C40)");
    const dois = await nova({ advance_months: 2 });
    {
      const oc = await ocorrencias(dois);
      const meses = new Set(oc.map((o: Dado) => o.period.toISOString().slice(0, 7)));
      check("antecedencia_2_gera_tres_meses: o mês atual e os dois seguintes, uma por loja (6 ocorrências)", oc.length === 6 && meses.size === 3 && meses.has(t0) && meses.has(t1) && meses.has(t2), `${oc.length} ${[...meses].join(",")}`);
      check("cada mês tem o valor dividido pela área (500 e 500)", (await valoresDoMes(dois, t2)).join() === "500,500", j(await valoresDoMes(dois, t2)));
      const zero = await nova({});
      check("com antecedência 0 nasce só o mês atual (igual a antes)", (await ocorrencias(zero)).length === 2);
      const view = dado<Dado>(await Dp.listarDespesasFixasAction(A.db, A.ator)).find((v: Dado) => v.id === dois);
      check("a visão da despesa traz advance_months", view?.advance_months === 2, j(view?.advance_months));
    }
    {
      for (const ruim of [13, -1, 1.5, "2"]) {
        const r = (await Dp.criarDespesaFixaAction(A.db, A.ator, { other_name: "Fornecedor de teste", name: `Ruim ${String(ruim)}`, amount: 100, due_day: 5, split_kind: "area", advance_months: ruim })) as Dado;
        check(`advance_months ${j(ruim)} recusa 422 no campo advance_months`, !r.ok && r.status === 422 && r.field === "advance_months", j(r));
      }
      const e = (await Dp.editarDespesaFixaAction(A.db, A.ator, dois, { advance_months: 13 })) as Dado;
      check("editar com advance_months 13 recusa 422 no campo", !e.ok && e.status === 422 && e.field === "advance_months", j(e));
      const viaRota = await chamar(A.tok, "POST", R.criar, undefined, { name: "Rota ruim", amount: 100, due_day: 5, split_kind: "area", advance_months: 20 });
      check("a rota de criar recusa advance_months fora de 0 a 12 com 422", viaRota.status === 422, String(viaRota.status));
    }
    {
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator);
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator);
      await Dp.listarDespesasFixasAction(A.db, A.ator);
      check("acessar_duas_vezes_nao_duplica: continuam 6 ocorrências", (await ocorrencias(dois)).length === 6);
    }
    {
      const id = (await P.fixedExpenseTemplate.create({
        data: { tenant_id: A.t.id, name: `Concorrente ${stamp}`, category: `Concorrente ${stamp}`, amount: 800, due_day: 20, split_kind: "area", starts_on: Mes.primeiroDia(m0), advance_months: 3 },
      })).id as string;
      const rs = await Promise.all(Array.from({ length: 5 }, () => Dp.garantirOcorrenciasDoMes(A.db, A.ator)));
      const oc = await ocorrencias(id);
      const chaves = new Set(oc.map((o: Dado) => `${o.establishment_id}|${o.period.toISOString()}`));
      check("acessos_concorrentes_nao_duplicam: 4 meses por 2 lojas, sem repetir", oc.length === 8 && chaves.size === 8, `${oc.length}/${chaves.size} ${j(rs)}`);
      const soma = oc.filter((o: Dado) => o.period.toISOString().startsWith(t1)).reduce((a: number, o: Dado) => a + cent(Number(o.financial_entry.amount)), 0);
      check("cada mês gerado soma o valor do modelo (sem parte repetida)", soma === 80000, String(soma));
    }
    {
      const antes = (await ocorrencias(dois)).length;
      const r = (await Dp.editarDespesaFixaAction(A.db, A.ator, dois, { advance_months: 0 })) as Dado;
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator);
      const depois = (await ocorrencias(dois)).length;
      check("voltar_antecedencia_para_zero_nao_apaga: editar ok e as 6 ocorrências continuam", r.ok === true && antes === 6 && depois === 6, `${r.ok} ${antes} ${depois}`);
      const e2 = (await Dp.editarDespesaFixaAction(A.db, A.ator, dois, { advance_months: 2 })) as Dado;
      check("e subir a antecedência de novo aceita (2)", e2.ok === true && e2.data?.advance_months === 2, j(e2));
    }

    // ---------------------------------------------------------------- seção 3
    console.log("\n3. a mudança de valor com vigência (C41)");
    const mud = await nova({ advance_months: 2 });
    {
      const r = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, mud, { amount: 1200, effective_from: t1, reason: "Reajuste do contrato" })) as Dado;
      const oc: Dado[] = r.ok ? r.data.occurrences : [];
      check("mudanca_lista_as_abertas_a_partir_do_mes: grava e lista as 4 ocorrências de m1 e m2, nenhuma travada", r.ok && oc.length === 4 && oc.every((o) => !o.locked) && oc.every((o) => o.period >= t1), j(r).slice(0, 300));
      check("cada aberta vem com o valor atual (500) e o novo (600)", oc.length === 4 && oc.every((o) => o.current_amount === 500 && o.new_amount === 600), j(oc[0]));
      check("o mês atual não entra na lista, e a mudança guarda o mês normalizado (primeiro dia)", !oc.some((o) => o.period === t0) && r.data?.change?.effective_from === `${t1}-01`, j(r.data?.change));
      check("gravar a mudança não mexeu em nenhuma conta (todas seguem em 500)", (await valoresDoMes(mud, t1)).join() === "500,500" && (await valoresDoMes(mud, t2)).join() === "500,500");
      const dup = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, mud, { amount: 1300, effective_from: `${t1}-01`, reason: "Outra" })) as Dado;
      check("duas_mudancas_no_mesmo_mes_recusa: 409 no campo effective_from", !dup.ok && dup.status === 409 && dup.field === "effective_from", j(dup));
      const dia15 = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, mud, { amount: 1300, effective_from: `${t2}-15`, reason: "Meio do mês" })) as Dado;
      check("effective_from que não é o primeiro dia do mês: 422 no campo effective_from", !dia15.ok && dia15.status === 422 && dia15.field === "effective_from", j(dia15));
      const semMotivo = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, mud, { amount: 1300, effective_from: t2, reason: "  " })) as Dado;
      check("motivo vazio: 422 no campo reason", !semMotivo.ok && semMotivo.status === 422 && semMotivo.field === "reason", j(semMotivo));
      const semValor = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, mud, { amount: 0, effective_from: t2, reason: "Zero" })) as Dado;
      check("valor zero: 422 no campo amount", !semValor.ok && semValor.status === 422 && semValor.field === "amount", j(semValor));
      check("as recusas não gravaram mudança nenhuma (só a primeira existe)", (await P.fixedExpenseAmountChange.count({ where: { template_id: mud } })) === 1);
      const isoCompleto = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, mud, { amount: 1300, effective_from: `${t2}-01`, reason: "Segundo reajuste" })) as Dado;
      check("a data AAAA-MM-01 completa também vale", isoCompleto.ok === true, j(isoCompleto));
    }
    {
      // Confirmar uma: a escolhida muda, as outras não.
      const oc = await ocorrencias(mud);
      const m1l1 = oc.find((o: Dado) => o.period.toISOString().startsWith(t1) && o.establishment_id === A.loja1.id);
      const apl = (await Dp.aplicarValorVigenteAction(A.db, A.ator, mud, { occurrence_id: m1l1.id })) as Dado;
      check("confirmar_muda_so_a_escolhida: a de m1 da loja 1 vai a 600", apl.ok === true && apl.data?.changed === true && apl.data?.amount === 600 && apl.data?.previous_amount === 500, j(apl));
      const v1 = (await ocorrencias(mud)).filter((o: Dado) => o.period.toISOString().startsWith(t1)).map((o: Dado) => `${o.establishment_id === A.loja1.id ? "L1" : "L2"}:${Number(o.financial_entry.amount)}`).sort();
      check("a irmã da loja 2 em m1 continua 500, e m2 inteiro continua 500", v1.join() === "L1:600,L2:500" && (await valoresDoMes(mud, t2)).join() === "500,500", v1.join());
      const de = (await ocorrencias(mud)).find((o: Dado) => o.id === m1l1.id);
      check("a conta segue pendente, pelo mesmo lançamento", de.financial_entry.status === "pending" && de.financial_entry_id === m1l1.financial_entry_id);
      const rep = (await Dp.aplicarValorVigenteAction(A.db, A.ator, mud, { financial_entry_id: m1l1.financial_entry_id })) as Dado;
      check("repetir é idempotente (agora pelo financial_entry_id): ok, nada a mudar", rep.ok === true && rep.data?.changed === false && rep.data?.amount === 600, j(rep));
      const m2l1 = oc.find((o: Dado) => o.period.toISOString().startsWith(t2) && o.establishment_id === A.loja1.id);
      const apl2 = (await Dp.aplicarValorVigenteAction(A.db, A.ator, mud, { occurrence_id: m2l1.id })) as Dado;
      check("em m2 vale a segunda mudança (1300 / 2 = 650)", apl2.ok === true && apl2.data?.amount === 650, j(apl2));
      const nada = (await Dp.aplicarValorVigenteAction(A.db, A.ator, mud, {})) as Dado;
      check("sem occurrence_id nem financial_entry_id: 422", !nada.ok && nada.status === 422, j(nada));
      const alheia = (await Dp.aplicarValorVigenteAction(A.db, A.ator, mud, { occurrence_id: "nao-existe" })) as Dado;
      check("ocorrência que não existe: 404", !alheia.ok && alheia.status === 404, j(alheia));
    }
    {
      // Baixa parcial: a ocorrência não muda e aparece travada.
      const pago = await nova({ advance_months: 1 });
      const oc = await ocorrencias(pago);
      const alvo = oc.find((o: Dado) => o.period.toISOString().startsWith(t1) && o.establishment_id === A.loja1.id);
      await P.financialPayment.create({ data: { tenant_id: A.t.id, entry_id: alvo.financial_entry_id, amount: 100, paid_at: new Date(), method: "dinheiro" } });
      const r = (await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, pago, { amount: 1400, effective_from: t1, reason: "Reajuste" })) as Dado;
      const lista: Dado[] = r.ok ? r.data.occurrences : [];
      const travada = lista.find((o) => o.occurrence_id === alvo.id);
      const livre = lista.find((o) => o.period === t1 && o.establishment_id === A.loja2.id);
      check("ocorrencia_com_baixa_nao_muda: vem marcada locked com o motivo 'já tem pagamento'", r.ok && travada?.locked === true && /já tem pagamento/i.test(travada?.locked_reason ?? ""), j(travada));
      check("a irmã sem baixa segue aberta na mesma lista", livre?.locked === false && livre?.new_amount === 700, j(livre));
      const apl = (await Dp.aplicarValorVigenteAction(A.db, A.ator, pago, { occurrence_id: alvo.id })) as Dado;
      check("confirmar a que tem baixa: 409 OCCURRENCE_HAS_PAYMENT", !apl.ok && apl.status === 409 && apl.code === "OCCURRENCE_HAS_PAYMENT", j(apl));
      const dep = await P.financialEntry.findFirst({ where: { id: alvo.financial_entry_id } });
      check("e o valor dela segue 500", Number(dep.amount) === 500);
      // Baixa total (conta paga).
      const outra = oc.find((o: Dado) => o.period.toISOString().startsWith(t1) && o.establishment_id === A.loja2.id);
      await P.financialPayment.create({ data: { tenant_id: A.t.id, entry_id: outra.financial_entry_id, amount: 500, paid_at: new Date(), method: "dinheiro" } });
      await P.financialEntry.update({ where: { id: outra.financial_entry_id }, data: { status: "paid", paid_at: new Date() } });
      const apl2 = (await Dp.aplicarValorVigenteAction(A.db, A.ator, pago, { occurrence_id: outra.id })) as Dado;
      check("a quitada também: 409 OCCURRENCE_HAS_PAYMENT", !apl2.ok && apl2.status === 409 && apl2.code === "OCCURRENCE_HAS_PAYMENT", j(apl2));
    }
    {
      // O mês seguinte nasce com o valor novo.
      const sem = await nova({ advance_months: 0 });
      await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, sem, { amount: 1200, effective_from: t1, reason: "Reajuste" });
      check("antes de o mês chegar, nada de m1 existe", (await valoresDoMes(sem, t1)).length === 0);
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator, m1);
      check("mes_seguinte_nasce_com_o_valor_novo: m1 nasce com 600 e 600 (valor vigente), e m0 segue 500", (await valoresDoMes(sem, t1)).join() === "600,600" && (await valoresDoMes(sem, t0)).join() === "500,500", j(await valoresDoMes(sem, t1)));
      // Com antecedência, a geração ao acessar também usa o vigente.
      const com = await nova({ advance_months: 0 });
      await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, com, { amount: 2000, effective_from: t2, reason: "Contrato novo" });
      await Dp.editarDespesaFixaAction(A.db, A.ator, com, { advance_months: 2 });
      await Dp.garantirOcorrenciasDoMes(A.db, A.ator);
      check("subir a antecedência depois da mudança gera m1 com o valor do modelo (500) e m2 com o vigente (1000)", (await valoresDoMes(com, t1)).join() === "500,500" && (await valoresDoMes(com, t2)).join() === "1000,1000", `${j(await valoresDoMes(com, t1))} ${j(await valoresDoMes(com, t2))}`);
    }
    {
      const hist = (await P.emporioAuditLog.findMany({ where: { tenant_id: A.t.id, target_id: mud }, orderBy: { created_at: "asc" } })) as Dado[];
      const muds = hist.filter((h) => h.action === "despesa.fixa.valor");
      const apls = hist.filter((h) => h.action === "despesa.fixa.valor_aplicar");
      check("historico_da_mudanca_e_da_confirmacao: 2 mudanças gravadas (as recusas não gravam) e 2 confirmações que mudaram (a idempotente não grava)", muds.length === 2 && apls.length === 2, `${muds.length}/${apls.length}`);
      check("o Histórico da mudança guarda o motivo e o valor", /Reajuste do contrato/.test(muds[0]?.summary ?? "") && /1\.200,00/.test(muds[0]?.summary ?? ""), muds[0]?.summary);
      check("o da confirmação guarda o antes e o depois", j(apls[0]?.changes ?? "").includes("500") && j(apls[0]?.changes ?? "").includes("600"), j(apls[0]?.changes));
    }

    console.log("\n3b. o PATCH do modelo não aplica a mudança pendente");
    {
      const id = await nova({ advance_months: 2 });
      await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, id, { amount: 1200, effective_from: t1, reason: "Reajuste" });
      const ren = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { name: `Renomeada ${stamp}` })) as Dado;
      const dd = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { due_day: 20 })) as Dado;
      check("renomear_nao_aplica_mudanca_pendente: as abertas de m1 e m2 seguem em 500", ren.ok && dd.ok && (await valoresDoMes(id, t1)).join() === "500,500" && (await valoresDoMes(id, t2)).join() === "500,500", j([await valoresDoMes(id, t1), await valoresDoMes(id, t2)]));
      const lista = dado<Dado[]>(await Dp.listarMudancasDeValorAction(A.db, A.ator, id));
      check("e continuam com needs_apply true (4 ocorrências)", lista[0].occurrences.length === 4 && lista[0].occurrences.every((o: Dado) => o.needs_apply === true), j(lista[0].occurrences.map((o: Dado) => o.needs_apply)));
    }
    {
      const id = await nova({ advance_months: 2 });
      await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, id, { amount: 1200, effective_from: t1, reason: "Reajuste" });
      const r = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { amount: 800 })) as Dado;
      check("editar_valor_base_respeita_mes_com_mudanca: o valor base vai a 800 (m0 = 400) e m1 e m2, cobertos pela mudança registrada (1200), ficam com o valor dela (600), não com o base", r.ok && (await valoresDoMes(id, t0)).join() === "400,400" && (await valoresDoMes(id, t1)).join() === "600,600" && (await valoresDoMes(id, t2)).join() === "600,600", j([await valoresDoMes(id, t0), await valoresDoMes(id, t1)]));
      const lista = dado<Dado[]>(await Dp.listarMudancasDeValorAction(A.db, A.ator, id));
      check("a mudança segue valendo (1200 em m1: nova parte 600)", lista[0].occurrences.every((o: Dado) => o.new_amount === 600), j(lista[0].occurrences.map((o: Dado) => o.new_amount)));
    }
    {
      const id = await nova({ advance_months: 2 });
      await Dp.editarDespesaFixaAction(A.db, A.ator, id, { advance_months: 0 });
      const r = (await Dp.editarDespesaFixaAction(A.db, A.ator, id, { amount: 2000 })) as Dado;
      check("baixar a antecedência não deixa o mês +2 para trás: o editar de valor reconstrói as abertas até o último mês existente (1000 em m0, m1 e m2)", r.ok && (await valoresDoMes(id, t2)).join() === "1000,1000" && (await valoresDoMes(id, t1)).join() === "1000,1000", j([await valoresDoMes(id, t1), await valoresDoMes(id, t2)]));
    }
    {
      // Critério valor com total indivisível: 100 em 3 partes de 33,33 (fecha 99,99) não vale; usa 1 / 2 de 10: 10 = 3,33 + 6,67.
      const id = (dado<Dado>(await Dp.criarDespesaFixaAction(A.db, A.ator, {
        other_name: "Fornecedor de teste",
        name: `Valor ${stamp}`, amount: 10, due_day: 10, split_kind: "valor",
        splits: [{ establishment_id: A.loja1.id, value: 3.33 }, { establishment_id: A.loja2.id, value: 6.67 }],
      }))).id as string;
      await Dp.mudarValorDaDespesaFixaAction(A.db, A.ator, id, { amount: 10.01, effective_from: t1, reason: "Centavo" });
      const lista = dado<Dado[]>(await Dp.listarMudancasDeValorAction(A.db, A.ator, id));
      const m1s = lista[0].occurrences.filter((o: Dado) => o.period === t1);
      const nova1 = m1s.find((o: Dado) => o.establishment_id === A.loja1.id)?.new_amount;
      const nova2 = m1s.find((o: Dado) => o.establishment_id === A.loja2.id)?.new_amount;
      check("criterio_valor_indivisivel: as partes de 10,01 somam exatamente 10,01, e o centavo que sobra fica na primeira loja", m1s.length === 2 && cent(nova1) + cent(nova2) === 1001 && nova1 === 3.34 && nova2 === 6.67, j([nova1, nova2]));
      const ocs = await ocorrencias(id);
      const o1 = ocs.find((o: Dado) => o.period.toISOString().startsWith(t1) && o.establishment_id === A.loja1.id);
      const o2 = ocs.find((o: Dado) => o.period.toISOString().startsWith(t1) && o.establishment_id === A.loja2.id);
      await Dp.aplicarValorVigenteAction(A.db, A.ator, id, { occurrence_id: o1.id });
      await Dp.aplicarValorVigenteAction(A.db, A.ator, id, { occurrence_id: o2.id });
      const somaGravada = (await valoresDoMes(id, t1)).reduce((a: number, v: number) => a + cent(v), 0);
      check("confirmadas as duas, as contas gravadas somam 10,01", somaGravada === 1001, String(somaGravada));
    }

    // ---------------------------------------------------------------- seção 4
    console.log("\n4. as rotas");
    {
      const id = await nova({ advance_months: 2 });
      const post = await chamar(A.tok, "POST", R.mudancas, id, { amount: 1500, effective_from: t1, reason: "Reajuste pela rota" });
      check("POST amount-changes: 201 com a mudança e as ocorrências", post.status === 201 && post.corpo?.data?.occurrences?.length === 4 && post.corpo?.data?.change?.amount === 1500, `${post.status} ${j(post.corpo).slice(0, 200)}`);
      const dup = await chamar(A.tok, "POST", R.mudancas, id, { amount: 1600, effective_from: t1, reason: "Repetida" });
      check("a segunda no mesmo mês: 409 com field effective_from", dup.status === 409 && dup.corpo?.error?.field === "effective_from", `${dup.status} ${j(dup.corpo)}`);
      const sem = await chamar(A.tok, "POST", R.mudancas, id, { amount: 1600, effective_from: t2 });
      check("sem motivo: 422 (pelo Zod, com campo)", sem.status === 422 && sem.corpo?.error?.field === "reason", `${sem.status} ${j(sem.corpo)}`);
      const get = await chamar(A.tok, "GET", R.mudancas, id);
      const lista: Dado[] = get.corpo?.data ?? [];
      check("GET amount-changes: lista a mudança com as ocorrências afetadas", get.status === 200 && lista.length === 1 && lista[0].occurrences?.length === 4 && lista[0].reason === "Reajuste pela rota", `${get.status} ${j(get.corpo).slice(0, 200)}`);
      const alvo = lista[0]?.occurrences?.[0];
      const apl = await chamar(A.tok, "POST", R.aplicar, id, { occurrence_id: alvo?.occurrence_id });
      check("POST apply com occurrence_id: 200 e o valor novo", apl.status === 200 && apl.corpo?.data?.amount === 750 && apl.corpo?.data?.changed === true, `${apl.status} ${j(apl.corpo)}`);
      const rep = await chamar(A.tok, "POST", R.aplicar, id, { occurrence_id: alvo?.occurrence_id });
      check("repetir pela rota: 200 e changed false", rep.status === 200 && rep.corpo?.data?.changed === false, `${rep.status}`);
      const get2 = await chamar(A.tok, "GET", R.mudancas, id);
      const a2 = (get2.corpo?.data?.[0]?.occurrences ?? []).find((o: Dado) => o.occurrence_id === alvo?.occurrence_id);
      check("depois de aplicada, a lista mostra current_amount igual ao new_amount", a2?.current_amount === 750 && a2?.new_amount === 750, j(a2));
      const vazio = await chamar(A.tok, "POST", R.aplicar, id, {});
      check("apply sem identificador: 422", vazio.status === 422, String(vazio.status));
      const ed = await chamar(A.tok, "PATCH", R.editar, id, { advance_months: 5 });
      check("PATCH aceita advance_months", ed.status === 200 && ed.corpo?.data?.advance_months === 5, `${ed.status} ${j(ed.corpo).slice(0, 200)}`);
      const B = await mkMundo("B");
      const alheio = await chamar(B.tok, "POST", R.mudancas, id, { amount: 10, effective_from: t1, reason: "Invasão" });
      check("outro tenant não vê a despesa: 404", alheio.status === 404, String(alheio.status));
    }

    // ---------------------------------------------------------------- seção 5
    console.log("\n5. o fluxo de caixa não conta duas vezes");
    {
      const C = await mkMundo("C");
      await nova({ advance_months: 2, due_day: 28 }, C);
      const ate = somarDias(hojeStr, 150);
      const r = (await Pj.lerFluxoDeCaixaAction(C.db, C.ator, { de: hojeStr, ate, agrupar: "dia" })) as Dado;
      let esperado = 0;
      for (let k = 0; k < 8; k += 1) {
        const m = Mes.somarMeses(m0, k);
        const venc = `${Mes.textoDoMes(m)}-28`;
        if (venc >= hojeStr && venc <= ate) esperado += 1000;
      }
      const saiu = r.ok ? (r.data.days as Dado[]).reduce((a: number, d: Dado) => a + cent(d.outflow), 0) / 100 : -1;
      check("fluxo_nao_conta_duas_vezes_o_mes_gerado_com_antecedencia: o fixo de 1000 sai uma vez por mês (gerado ou estimado)", r.ok && saiu === esperado && esperado > 0, `saiu ${saiu}, esperado ${esperado} ${r.ok ? "" : j(r)}`);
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

  console.log(falhas === 0 ? "\n✅ M156 completo" : `\n❌ M156: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
