import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M155: Módulo 39 (Empório), Documento Mestre, Entrega 4b, Tarefa 2: o fluxo de caixa por dia (C37, C38, C39).
 * Roda: `npm run test:m155`
 *
 * Seção 1: o calendário puro (semana de segunda a domingo, mês, trimestre, semestre e ano, a virada do ano).
 * Seção 2: o fluxo por dia no mundo A (duas empresas): o realizado fecha com as disponibilidades, a transferência entre
 *          lugares do escopo some, a previsão manda no dia, cheque, cartão, boleto e fixa caem no dia certo, os vencidos
 *          e os sem vencimento ficam fora dos dias, o filtro de empresa, os grupos, o CSV e as recusas.
 * Seção 3: o mínimo, o máximo e as datas críticas (mundo C, saldo que fica negativo).
 * Seção 4: a virada de mês e de ano no fuso de Brasília (mundo B, datas fixas no passado) e o isolamento entre tenants.
 * Seção 5: a projeção antiga (por semana) responde como antes da extração do helper comum.
 *
 * O saldo é sempre a soma das movimentações: nada aqui grava saldo. O que está sob prova passa pela ROTA quando há rota.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📈 M155: Módulo 39 (Empório), Entrega 4b: o fluxo de caixa por dia\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const em = (n: number) => somarDias(hojeStr, n);
const meioDiaSp = (dia: string) => new Date(`${dia}T15:00:00Z`);
const cent = (x: number) => Math.round(x * 100);
const mesSeguinte = (() => {
  const [a, m] = hojeStr.split("-").map(Number);
  const t = a * 12 + m;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
})();
const diaFixa = `${mesSeguinte}-15`;
const offsetFixa = Math.round((Date.parse(`${diaFixa}T00:00:00Z`) - Date.parse(`${hojeStr}T00:00:00Z`)) / DIA);

type Resp = { status: number; corpo: Dado; texto: string; tipo: string };
async function chamar(tok: string, url: string, rotaImport: () => Promise<Dado>): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  let m: Dado;
  try {
    m = await rotaImport();
  } catch {
    return { status: 0, corpo: {}, texto: "rota inexistente", tipo: "" };
  }
  const req = new Request(`http://localhost/api/v1/${url}`, { method: "GET", headers: { "content-type": "application/json" } });
  const res = await withBearer(tok, (): Promise<Response> => m.GET(req));
  const texto = await res.text();
  let json: Dado = {};
  try {
    json = JSON.parse(texto);
  } catch {
    // CSV
  }
  return { status: res.status, corpo: json, texto, tipo: res.headers.get("content-type") ?? "" };
}

type Dia = { date: string; inflow: number; outflow: number; closing_balance: number; realized: boolean };
type Grupo = { label: string; from: string; to: string; opening_balance: number; inflow: number; outflow: number; closing_balance: number; min: { balance: number; date: string }; max: { balance: number; date: string } };

/** Constrói a sequência esperada de fechamentos a partir da abertura e de um mapa de deslocamentos (em reais). */
function esperado(abertura: number, de: number, ate: number, mapa: Record<number, [number, number]>) {
  const out: { off: number; date: string; inflow: number; outflow: number; closing: number }[] = [];
  let saldo = cent(abertura);
  for (let off = de; off <= ate; off += 1) {
    const [e, s] = mapa[off] ?? [0, 0];
    saldo += cent(e) - cent(s);
    out.push({ off, date: em(off), inflow: e, outflow: s, closing: saldo / 100 });
  }
  return out;
}
const soma = (a: Record<number, [number, number]>, b: Record<number, [number, number]>) => {
  const r: Record<number, [number, number]> = {};
  for (const m of [a, b]) for (const [k, [e, s]] of Object.entries(m)) {
    const o = Number(k);
    r[o] = [(r[o]?.[0] ?? 0) + e, (r[o]?.[1] ?? 0) + s];
  }
  return r;
};

async function secao1Pura() {
  console.log("1. o calendário puro (sem banco)");
  const Pr = await import("@/lib/emporio/projecao");
  const lim = (d: string, a: string) => Pr.limitesDoGrupo(d, a as never);
  const sem = lim("2026-12-02", "semana");
  check("semana vai de segunda a domingo: quarta 02/12/2026 cai em 30/11 a 06/12", sem.from === "2026-11-30" && sem.to === "2026-12-06", j(sem));
  const dom = lim("2026-12-06", "semana");
  const seg = lim("2026-11-30", "semana");
  check("domingo e segunda ficam na semana certa", dom.from === "2026-11-30" && seg.from === "2026-11-30" && lim("2026-12-07", "semana").from === "2026-12-07");
  const mes = lim("2028-02-10", "mes");
  check("mês de fevereiro bissexto termina em 29", mes.from === "2028-02-01" && mes.to === "2028-02-29", j(mes));
  check("trimestre: 15/11 é o 4º (out a dez); 31/03 é o 1º", lim("2026-11-15", "trimestre").from === "2026-10-01" && lim("2026-11-15", "trimestre").to === "2026-12-31" && lim("2026-03-31", "trimestre").to === "2026-03-31");
  check("semestre: 30/06 é o 1º (até 30/06); 01/07 abre o 2º", lim("2026-06-30", "semestre").to === "2026-06-30" && lim("2026-07-01", "semestre").from === "2026-07-01" && lim("2026-07-01", "semestre").to === "2026-12-31");
  check("ano: 01/01 a 31/12", lim("2027-05-05", "ano").from === "2027-01-01" && lim("2027-05-05", "ano").to === "2027-12-31");
  check("uma semana que atravessa o ano (29/12/2025 a 04/01/2026) fica inteira", lim("2026-01-01", "semana").from === "2025-12-29" && lim("2026-01-01", "semana").to === "2026-01-04");

  const dias = [] as { date: string; inflow: number; outflow: number; closing: number }[];
  let s = 1000;
  for (let i = 0; i < 6; i += 1) {
    const d = somarDias("2026-12-29", i);
    const e = (i + 1) * 100;
    const sd = i === 2 ? 50 : 0;
    s += e - sd;
    dias.push({ date: d, inflow: e, outflow: sd, closing: s });
  }
  const gm = Pr.agruparDias(dias, 1000, "mes");
  check("agrupar por mês na virada do ano: dezembro (29 a 31) e janeiro (01 a 03), saldos encadeados",
    gm.length === 2 && gm[0].from === "2026-12-29" && gm[0].to === "2026-12-31" && gm[1].from === "2027-01-01" && gm[1].opening === gm[0].closing && gm[0].opening === 1000, j(gm));
  const ga = Pr.agruparDias(dias, 1000, "ano");
  check("agrupar por ano: 2026 e 2027, a soma dos dias", ga.length === 2 && ga[0].inflow === 600 && ga[1].inflow === 1500 && ga[0].outflow === 50, j(ga));
  const gd = Pr.agruparDias(dias, 1000, "dia");
  check("agrupar por dia: um grupo por dia", gd.length === 6 && gd.every((g, i) => g.inflow === dias[i].inflow && g.min.balance === g.closing && g.max.date === g.from));
  check("diasDoPeriodo conta as duas pontas", Pr.diasDoPeriodo("2026-01-01", "2026-01-01") === 1 && Pr.diasDoPeriodo("2026-01-01", "2026-02-01") === 32);
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Pv = await import("@/lib/actions/emporio-previsao");
  const Pj = (await import("@/lib/actions/emporio-projecao")) as Dado;
  const Disp = await import("@/lib/actions/emporio-relatorios-financeiro");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    fluxo: () => import("@/app/api/v1/emporio/finance/cash-flow/route"),
    projecao: () => import("@/app/api/v1/emporio/finance/projection/route"),
  };
  const hoje = hojeEmBrasilia() as Date;
  const mais = (n: number) => new Date(hoje.getTime() + n * DIA);
  const dado = <T>(r: { ok: boolean } & Dado): T => {
    if (!r.ok) throw new Error(`esperava ok: ${j(r)}`);
    return r.data as T;
  };

  try {
    await secao1Pura();

    // ------------------------------------------------------------------ mundos
    const mkMundo = async (rot: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M155 ${rot} ${stamp}`, document: `M155${rot}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      await P.emporioSettings.upsert({
        where: { tenant_id: t.id },
        create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
        update: {},
      });
      const empresa1 = await empresaDeTeste(t.id);
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      const owner = await prisma.user.create({ data: { tenant_id: t.id, name: `M155 own ${rot}`, email: `m155-own-${rot}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
      const tokDe = async (email: string) =>
        String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
        }))).json()) as Dado)?.data?.access_token ?? "");
      const tok = await tokDe(owner.email);
      const ator = { id: owner.id as string, role: "OWNER" as const };
      const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, ...extra } });
      return { t, db, owner, tok, ator, empresa1, mov, tokDe };
    };

    const A = await mkMundo("A");
    const empresa2 = await P.emporioCompany.create({ data: { tenant_id: A.t.id, name: "Empresa 2 M155" } });
    const lojaA = await P.establishment.create({ data: { tenant_id: A.t.id, name: "Loja A M155", company_id: A.empresa1 } });
    const lojaX = await P.establishment.create({ data: { tenant_id: A.t.id, name: "Loja X M155", company_id: empresa2.id } });
    const contaA = await P.bankAccount.create({ data: { tenant_id: A.t.id, name: `M155 conta A ${stamp}`, company_id: A.empresa1 } });
    const contaA2 = await P.bankAccount.create({ data: { tenant_id: A.t.id, name: `M155 conta A2 ${stamp}`, company_id: A.empresa1 } });
    const contaX = await P.bankAccount.create({ data: { tenant_id: A.t.id, name: `M155 conta X ${stamp}`, company_id: empresa2.id } });
    const { mov } = A;

    const entra = (extra: Dado, valor: number, dia: string | null) => mov({ direction: "entrada", amount: valor, origin: "lancamento_direto", occurred_at: dia ? meioDiaSp(dia) : new Date(), ...extra });
    const sai = (extra: Dado, valor: number, dia: string | null) => mov({ direction: "saida", amount: valor, origin: "pagamento_despesa", occurred_at: dia ? meioDiaSp(dia) : new Date(), ...extra });
    // Aberturas, longe no passado (dia -30).
    for (const [onde, v] of [[{ bank_account_id: contaA.id }, 1000], [{ establishment_id: lojaA.id }, 200], [{ manager_establishment_id: lojaA.id }, 50], [{ bank_account_id: contaX.id }, 500], [{ establishment_id: lojaX.id }, 100]] as [Dado, number][]) {
      await mov({ ...onde, direction: "entrada", amount: v, origin: "implantacao", occurred_at: meioDiaSp(em(-30)) });
    }
    await entra({ bank_account_id: contaA.id }, 100, em(-3));
    await sai({ establishment_id: lojaA.id }, 20, em(-3));
    await sai({ bank_account_id: contaA.id }, 40, em(-2));
    await entra({ bank_account_id: contaX.id }, 70, em(-1));
    await entra({ bank_account_id: contaA.id }, 15, null); // hoje
    await sai({ bank_account_id: contaA.id }, 25, em(2)); // agendado
    // Transferências: A para X (cruza empresas) e A para A2 (dentro da empresa 1).
    const transf = async (de: Dado, para: Dado, valor: number, dia: string, chaveT: string) => {
      const tr = await P.cashTransfer.create({
        data: { tenant_id: A.t.id, operation_key: `m155-${chaveT}-${stamp}`, amount: valor, from_bank_account_id: de.id, to_bank_account_id: para.id },
      });
      await sai({ bank_account_id: de.id, cash_transfer_id: tr.id, origin: "transferencia" }, valor, dia);
      await entra({ bank_account_id: para.id, cash_transfer_id: tr.id, origin: "transferencia" }, valor, dia);
    };
    await transf(contaA, contaX, 60, em(-2), "ax");
    await transf(contaA, contaA2, 30, em(-1), "aa2");

    // Títulos projetados.
    const cli = await P.emporioCustomer.create({ data: { tenant_id: A.t.id, name: `M155 cliente ${stamp}` } });
    const centroReceita = (await runSerializableTenantTransaction(A.db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const centroDespesa = (await runSerializableTenantTransaction(A.db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const receber = async (loja: string, valor: number, venc: number): Promise<string> => {
      const r = dado<Dado>(await Rc.criarContaAReceberAction(A.db, A.ator, {
        establishment_id: loja, cost_center_id: centroReceita, description: `Receber ${valor}`, amount: valor, issued_on: mais(Math.min(0, venc)),
        other_name: "Devedor M155", parcelas: [{ amount: valor, due_date: mais(venc) }],
      }));
      return r.entries[0].id as string;
    };
    const pagar = async (loja: string, valor: number, venc: number): Promise<string> =>
      dado<Dado>(await Dp.criarContaAvulsaAction(A.db, A.ator, {
        establishment_id: loja, description: `Pagar ${valor}`, amount: valor, due_date: mais(venc), status: "pending", emporio_other_name: "Fornecedor M155", cost_center_id: centroDespesa,
      })).entry.entry_id as string;
    const prever = async (id: string, off: number) => {
      const r = await Pv.preverLiquidacaoAction(A.db, A.ator, { entry_id: id, expected_on: mais(off), reason: "Combinado por telefone" });
      if (!r.ok) throw new Error(`previsão: ${j(r)}`);
    };
    await receber(lojaA.id, 200, 3);
    const r80 = await receber(lojaX.id, 80, 5);
    await prever(r80, 9); // vence em 5, previsto para 9
    await receber(lojaA.id, 60, -4); // vencido
    await pagar(lojaA.id, 150, 4);
    const p40 = await pagar(lojaA.id, 40, 4);
    await prever(p40, 12);
    await pagar(lojaX.id, 90, -2); // vencido
    const semVenc = await pagar(lojaA.id, 33, 10);
    await A.db.financialEntry.update({ where: { id: semVenc }, data: { due_date: null } });

    let numVenda = 5000;
    const venda = async (loja: string, pagamento: Dado) => {
      numVenda += 1;
      const v = await P.emporioSale.create({ data: { tenant_id: A.t.id, establishment_id: loja, operation_key: `m155-${stamp}-${numVenda}`, number: numVenda, sold_at: new Date(), net_amount: pagamento.amount } });
      const p = await P.emporioSalePayment.create({ data: { tenant_id: A.t.id, sale_id: v.id, ...pagamento } });
      return { v, p };
    };
    const cartao = async (off: number, liquido: number) => {
      const { v, p } = await venda(lojaA.id, { kind: "credito_vista", amount: liquido, bank_account_id: contaA.id });
      await P.cardReceivable.create({
        data: {
          tenant_id: A.t.id, sale_id: v.id, sale_payment_id: p.id, establishment_id: lojaA.id, bank_account_id: contaA.id, installment: 1, installments: 1,
          gross_amount: liquido, net_amount: liquido, expected_on: new Date(`${em(off)}T00:00:00Z`), effective_on: new Date(`${em(off)}T00:00:00Z`), effective_net: liquido,
        },
      });
    };
    await cartao(0, 22); // caiu hoje: já está no saldo
    await cartao(7, 35);
    const cheque = async (off: number, valor: number, numero: string) => {
      const { v, p } = await venda(lojaA.id, { kind: "cheque", amount: valor });
      await P.emporioCheck.create({
        data: { tenant_id: A.t.id, sale_id: v.id, sale_payment_id: p.id, customer_id: cli.id, establishment_id: lojaA.id, holder_name: "Titular M155", amount: valor, good_for: new Date(`${em(off)}T00:00:00Z`), status: "recebido", number: numero },
      });
    };
    await cheque(6, 45, "M155-1");
    await cheque(-3, 10, "M155-2"); // good_for vencido: cai hoje
    {
      const { v, p } = await venda(lojaX.id, { kind: "boleto", amount: 18 });
      await P.emporioBoleto.create({ data: { tenant_id: A.t.id, sale_id: v.id, sale_payment_id: p.id, customer_id: cli.id, establishment_id: lojaX.id, due_on: new Date(`${em(8)}T00:00:00Z`), amount: 18 } });
    }
    // A despesa fixa de 100 na Loja A, ainda sem conta no mês seguinte: entra como estimativa no dia 15 do mês seguinte.
    await P.fixedExpenseTemplate.create({
      data: {
        tenant_id: A.t.id, name: "Aluguel M155", category: "Aluguel", amount: 100, due_day: 15, split_kind: "valor", starts_on: new Date(`${mesSeguinte}-01T00:00:00Z`),
        splits: { create: [{ tenant_id: A.t.id, establishment_id: lojaA.id, value: 100 }] },
      },
    });

    const fluxo = (input: Dado, ator: Dado = A.ator) => (typeof Pj.lerFluxoDeCaixaAction === "function" ? Pj.lerFluxoDeCaixaAction(A.db, ator, input) : Promise.resolve({ ok: false, status: 0, code: "AUSENTE", message: "action ainda não existe" }));
    const rota = (qs: string, tok = A.tok) => chamar(tok, `emporio/finance/cash-flow?${qs}`, R.fluxo);
    const DE = -5;
    const ATE = 70;
    // A fixa é estimada em TODO mês até o fim do período (C42): conforme o dia de hoje, o dia 15 de mais de um mês cabe.
    const fixasNoPeriodo: number[] = [];
    for (let k = 0; ; k += 1) {
      const [a, m] = mesSeguinte.split("-").map(Number);
      const dia15 = new Date(Date.UTC(a, m - 1 + k, 15)).toISOString().slice(0, 10);
      const off = Math.round((Date.parse(`${dia15}T00:00:00Z`) - Date.parse(`${hojeStr}T00:00:00Z`)) / DIA);
      if (off > ATE) break;
      fixasNoPeriodo.push(off);
    }
    const mapaFixas: Record<number, [number, number]> = Object.fromEntries(fixasNoPeriodo.map((o) => [o, [0, 100] as [number, number]]));
    const base = await fluxo({ de: em(DE), ate: em(ATE), agrupar: "dia" });
    const v = (base.ok ? base.data : {}) as Dado;
    const diasV = (v.days ?? []) as Dia[];
    const noDia = (off: number) => diasV.find((d) => d.date === em(off));
    const consolidado = soma(
      soma(
        { [-3]: [100, 20], [-2]: [0, 40], [-1]: [70, 0], 0: [37, 0] },
        { 0: [10, 0], 2: [0, 25], 3: [200, 0], 4: [0, 150], 6: [45, 0], 7: [35, 0], 8: [18, 0], 9: [80, 0], 12: [0, 40] },
      ),
      mapaFixas,
    );

    // ------------------------------------------------------------------ seção 2
    console.log("\n2. o fluxo por dia (mundo A)");
    check("o fluxo responde 200 ok e traz hoje, o período e os dias", base.ok && v.today === hojeStr && v.from === em(DE) && v.to === em(ATE) && diasV.length === ATE - DE + 1, j(base).slice(0, 200));

    // realizado_de_ontem_fecha_com_os_saldos
    const disp = await Disp.lerDisponibilidadesAction(A.db, A.ator, {});
    const somaDisp = disp.ok ? disp.data.consolidated.net_total : NaN;
    const movHoje = 15 + 22; // o movimento de hoje (15) e a parcela de cartão que caiu hoje (22)
    check(
      "realizado_de_ontem_fecha_com_os_saldos: o saldo final de ontem é a soma das disponibilidades menos o que se moveu hoje",
      Math.abs((noDia(-1)?.closing_balance ?? NaN) - (somaDisp - movHoje)) < 0.005,
      `${noDia(-1)?.closing_balance} vs ${somaDisp} - ${movHoje}`,
    );
    check("o saldo inicial é a soma dos movimentos antes de `de` (1850: contas, gavetas e gerência)", v.opening_balance === 1850, String(v.opening_balance));
    check("dias antes de hoje são realizados; hoje e depois, não", diasV.filter((d) => d.date < hojeStr).every((d) => d.realized) && diasV.filter((d) => d.date >= hojeStr).every((d) => !d.realized));
    const seq = esperado(1850, DE, ATE, consolidado);
    const diverge = seq.filter((x) => {
      const d = noDia(x.off);
      return !d || Math.abs(d.inflow - x.inflow) > 0.005 || Math.abs(d.outflow - x.outflow) > 0.005 || Math.abs(d.closing_balance - x.closing) > 0.005;
    });
    check("os 76 dias batem com o esperado do cenário (entradas, saídas e saldo, dia a dia)", diverge.length === 0, j(diverge.slice(0, 3).map((x) => [x.date, x.inflow, x.outflow, x.closing, noDia(x.off)])));
    check("hoje soma o realizado (15 do movimento e 22 do cartão) ao projetado (10 do cheque vencido) sem contar duas vezes: entradas 47", noDia(0)?.inflow === 47, j(noDia(0)));

    // transferencia_entre_lugares_do_escopo_nao_aparece
    check("transferencia_entre_lugares_do_escopo_nao_aparece: no consolidado, a A para X (dia -2) e a A para A2 (dia -1) não entram", noDia(-2)?.outflow === 40 && noDia(-2)?.inflow === 0 && noDia(-1)?.outflow === 0 && noDia(-1)?.inflow === 70, j([noDia(-2), noDia(-1)]));

    // projetado_usa_previsao_e_depois_vencimento
    check("projetado_usa_previsao_e_depois_vencimento: a conta a receber de 80 vence no dia 5 e está prevista para o 9: entra no 9", noDia(5)?.inflow === 0 && noDia(9)?.inflow === 80, j([noDia(5), noDia(9)]));
    check("a conta a pagar de 40 vence no dia 4 e está prevista para o 12: sai no 12; o dia 4 só tem a de 150", noDia(4)?.outflow === 150 && noDia(12)?.outflow === 40, j([noDia(4), noDia(12)]));
    check("sem previsão vale o vencimento: a de 200 entra no dia 3", noDia(3)?.inflow === 200, j(noDia(3)));

    // cheque_cartao_e_recorrente_entram_no_dia_certo
    check("cheque_cartao_e_recorrente_entram_no_dia_certo: cheque no good_for (6), cartão no effective_on (7), boleto no vencimento (8)", noDia(6)?.inflow === 45 && noDia(7)?.inflow === 35 && noDia(8)?.inflow === 18, j([noDia(6), noDia(7), noDia(8)]));
    check("o cheque com good_for vencido entra hoje; a baixa agendada sai no dia da data (2)", noDia(0)?.inflow === 47 && noDia(2)?.outflow === 25, j([noDia(0), noDia(2)]));
    check(`a despesa fixa sem conta gerada entra como estimativa no vencimento (${diaFixa}): saída de 100`, fixasNoPeriodo[0] === offsetFixa && fixasNoPeriodo.every((o) => noDia(o)?.outflow === 100), j(fixasNoPeriodo.map((o) => noDia(o))));

    // vencidos_e_sem_vencimento_fora_dos_dias
    check("vencidos_e_sem_vencimento_fora_dos_dias: overdue (60 a receber, 90 a pagar, 2 títulos) e sem vencimento (33), fora dos dias",
      v.overdue?.receivables === 60 && v.overdue?.payables === 90 && v.overdue?.count === 2 && v.without_due?.count === 1 && v.without_due?.total === 33, j([v.overdue, v.without_due]));
    const totSai = diasV.filter((d) => d.date >= hojeStr).reduce((s, d) => s + cent(d.outflow), 0) / 100;
    check("e nenhum dia soma os vencidos nem os sem vencimento: as saídas projetadas são só 25 + 150 + 40 e 100 por mês de fixa", totSai === 215 + 100 * fixasNoPeriodo.length, String(totSai));
    check("as notas avisam da estimativa e dos atrasados", Array.isArray(v.notes) && v.notes.length >= 2, j(v.notes));

    // dia_sem_movimento_carrega_o_saldo
    check("dia_sem_movimento_carrega_o_saldo: sem nada no dia, o saldo é o do dia anterior (dias -5, -4, 1 e 10)",
      noDia(-5)?.closing_balance === 1850 && noDia(-4)?.closing_balance === 1850 && noDia(1)?.closing_balance === noDia(0)?.closing_balance && noDia(10)?.closing_balance === noDia(9)?.closing_balance, j([noDia(-4), noDia(1)]));
    const futuro = await fluxo({ de: em(20), ate: em(25), agrupar: "dia" });
    const fd = (futuro.ok ? futuro.data : {}) as Dado;
    check("período todo no futuro: o saldo inicial é o saldo projetado de véspera (fecho do dia 19) e o primeiro dia soma a partir dele",
      fd.opening_balance === seq.find((x) => x.off === 19)?.closing && fd.days?.[0]?.closing_balance === seq.find((x) => x.off === 20)?.closing && fd.days?.length === 6, j([fd.opening_balance, fd.days?.[0]]));
    check("o saldo inicial do período é o saldo antes de `de` quando `de` é um dia passado (dia -3: fecho do dia -4)", (await fluxo({ de: em(-3), ate: em(-3) })).data?.opening_balance === 1850);

    // periodo_acima_de_400_dias_recusa_field_ate
    const longo = await fluxo({ de: em(-300), ate: em(101) });
    check("periodo_acima_de_400_dias_recusa_field_ate: 402 dias recusa 422 em ate", !longo.ok && longo.status === 422 && longo.field === "ate", j(longo));
    const justo = await fluxo({ de: em(-300), ate: em(99) });
    check("400 dias (as duas pontas) ainda vale", justo.ok === true && justo.data?.days?.length === 400, j(justo).slice(0, 160));
    const invertido = await fluxo({ de: em(5), ate: em(2) });
    check("ate antes de de: 422 em ate", !invertido.ok && invertido.status === 422 && invertido.field === "ate", j(invertido));
    const semDe = await fluxo({ de: "2026-13-40", ate: em(2) });
    const semAte = await fluxo({ de: em(1), ate: "ontem" });
    check("data inválida: 422 em de e em ate", !semDe.ok && semDe.field === "de" && !semAte.ok && semAte.field === "ate", j([semDe, semAte]));
    const longe = await fluxo({ de: em(401), ate: em(402) });
    check("ate mais de 400 dias à frente de hoje: 422 em ate", !longe.ok && longe.status === 422 && longe.field === "ate", j(longe));
    const ruimAgrupar = await fluxo({ de: em(1), ate: em(2), agrupar: "quinzena" });
    check("agrupar desconhecido: 422 em agrupar", !ruimAgrupar.ok && ruimAgrupar.status === 422 && ruimAgrupar.field === "agrupar", j(ruimAgrupar));
    check("as recusas estão em português", [longo, invertido, semDe].every((x) => typeof x.message === "string" && !/[Ee]xpected|Invalid/.test(x.message)));
    const rota422 = await rota(`de=${em(-300)}&ate=${em(101)}`);
    const rotaSemDe = await rota(`ate=${em(2)}`);
    check("a rota recusa o período longo e a falta de `de` com 422 e o field", rota422.status === 422 && rota422.corpo?.error?.field === "ate" && rotaSemDe.status === 422 && rotaSemDe.corpo?.error?.field === "de", j([rota422.corpo, rotaSemDe.corpo]));

    // filtro_de_empresa
    const emp1Mapa = soma(
      soma(
        { [-3]: [100, 20], [-2]: [0, 100], 0: [37, 0] },
        { 0: [10, 0], 2: [0, 25], 3: [200, 0], 4: [0, 150], 6: [45, 0], 7: [35, 0], 12: [0, 40] },
      ),
      mapaFixas,
    );
    const f1 = await fluxo({ de: em(DE), ate: em(ATE), agrupar: "dia", company_id: A.empresa1 });
    const v1 = (f1.ok ? f1.data : {}) as Dado;
    const seq1 = esperado(1250, DE, ATE, emp1Mapa);
    const dv1 = (v1.days ?? []) as Dia[];
    const diverge1 = seq1.filter((x) => {
      const d = dv1.find((y) => y.date === x.date);
      return !d || Math.abs(d.inflow - x.inflow) > 0.005 || Math.abs(d.outflow - x.outflow) > 0.005 || Math.abs(d.closing_balance - x.closing) > 0.005;
    });
    check("filtro_de_empresa: a empresa 1 abre em 1250 e os 76 dias batem (a transferência dela para a empresa 2 aparece como saída; a interna, não)", v1.opening_balance === 1250 && diverge1.length === 0, j([v1.opening_balance, diverge1.slice(0, 2)]));
    check("o recorte traz só os vencidos e os sem vencimento da empresa (60 a receber, nada a pagar vencido; sem vencimento 33)", v1.overdue?.receivables === 60 && v1.overdue?.payables === 0 && v1.overdue?.count === 1 && v1.without_due?.total === 33, j([v1.overdue, v1.without_due]));
    const f2 = await fluxo({ de: em(DE), ate: em(ATE), agrupar: "dia", company_id: empresa2.id });
    const v2 = (f2.ok ? f2.data : {}) as Dado;
    const mapa2 = soma({ [-1]: [70, 0], [-2]: [60, 0] }, { 8: [18, 0], 9: [80, 0] });
    const seq2 = esperado(600, DE, ATE, mapa2);
    const diverge2 = seq2.filter((x) => {
      const d = (v2.days ?? []).find((y: Dia) => y.date === x.date);
      return !d || Math.abs(d.inflow - x.inflow) > 0.005 || Math.abs(d.outflow - x.outflow) > 0.005 || Math.abs(d.closing_balance - x.closing) > 0.005;
    });
    check("a empresa 2 abre em 600; recebe a transferência da empresa 1 (60 no dia -2); boleto e a conta prevista entram", v2.opening_balance === 600 && diverge2.length === 0 && v2.overdue?.payables === 90 && v2.without_due?.count === 0, j([v2.opening_balance, diverge2.slice(0, 2), v2.overdue, v2.without_due]));
    const naoExiste = await fluxo({ de: em(1), ate: em(2), company_id: "nao-existe" });
    check("empresa que não existe: 404 em company_id", !naoExiste.ok && naoExiste.status === 404 && naoExiste.field === "company_id", j(naoExiste));
    const vazia = await fluxo({ de: em(1), ate: em(2), company_id: "" });
    check("company_id vazio é o consolidado", vazia.ok === true && vazia.data?.company_id === null, j(vazia).slice(0, 120));

    // agrupar_por_semana_mes_trimestre_semestre_ano_soma_os_dias
    for (const agr of ["dia", "semana", "mes", "trimestre", "semestre", "ano"]) {
      const g = await fluxo({ de: em(DE), ate: em(ATE), agrupar: agr });
      const gv = (g.ok ? g.data : {}) as Dado;
      const grupos = (gv.groups ?? []) as Grupo[];
      const dsv = (gv.days ?? []) as Dia[];
      let ok = grupos.length > 0 && grupos[0].from === em(DE) && grupos[grupos.length - 1].to === em(ATE);
      let anterior = cent(gv.opening_balance);
      let det = "";
      for (const gr of grupos) {
        const ds = dsv.filter((d) => d.date >= gr.from && d.date <= gr.to);
        const ent = ds.reduce((s, d) => s + cent(d.inflow), 0);
        const sai2 = ds.reduce((s, d) => s + cent(d.outflow), 0);
        const fim = ds.length ? cent(ds[ds.length - 1].closing_balance) : NaN;
        const menor = Math.min(...ds.map((d) => cent(d.closing_balance)));
        const maior = Math.max(...ds.map((d) => cent(d.closing_balance)));
        if (cent(gr.inflow) !== ent || cent(gr.outflow) !== sai2 || cent(gr.closing_balance) !== fim || cent(gr.opening_balance) !== anterior || cent(gr.min.balance) !== menor || cent(gr.max.balance) !== maior) {
          ok = false;
          det = j(gr);
        }
        anterior = cent(gr.closing_balance);
      }
      const diasContados = grupos.reduce((s, gr) => s + dsv.filter((d) => d.date >= gr.from && d.date <= gr.to).length, 0);
      check(`agrupar por ${agr}: ${grupos.length} grupo(s) que somam os dias, encadeiam os saldos e cobrem o período sem sobrepor`, ok && diasContados === dsv.length, det || `${diasContados}/${dsv.length}`);
    }
    const porSemana = ((await fluxo({ de: em(DE), ate: em(ATE), agrupar: "semana" })).data?.groups ?? []) as Grupo[];
    check("por semana, cada grupo (menos o primeiro e o último) começa numa segunda e termina num domingo",
      porSemana.slice(1, -1).every((g) => new Date(`${g.from}T00:00:00Z`).getUTCDay() === 1 && new Date(`${g.to}T00:00:00Z`).getUTCDay() === 0));
    const porMes = ((await fluxo({ de: em(DE), ate: em(ATE), agrupar: "mes" })).data?.groups ?? []) as Grupo[];
    check("por mês, os grupos do meio vão do dia 1 ao último dia do mês", porMes.slice(1, -1).every((g) => g.from.endsWith("-01") && g.to === somarDias(`${somarDias(g.from, 32).slice(0, 7)}-01`, -1)));
    check("sem `agrupar`, o padrão é por dia", ((await fluxo({ de: em(1), ate: em(3) })).data?.groups ?? []).length === 3);

    // rota e CSV (csv_do_fluxo)
    const rj = await rota(`de=${em(DE)}&ate=${em(ATE)}&agrupar=mes`);
    check("a rota devolve 200 e o mesmo fluxo da action", rj.status === 200 && rj.corpo?.data?.opening_balance === 1850 && rj.corpo?.data?.days?.length === 76 && rj.corpo?.data?.groups?.length === porMes.length, `${rj.status} ${rj.texto.slice(0, 120)}`);
    const rc = await rota(`de=${em(DE)}&ate=${em(ATE)}&agrupar=semana&format=csv`);
    const linhas = rc.texto.replace(/^﻿/, "").split("\r\n").filter(Boolean);
    check("csv_do_fluxo: text/csv, cabeçalho com as colunas dos grupos", rc.status === 200 && rc.tipo.includes("text/csv") &&/Saldo inicial/.test(linhas[0] ?? "") && /Saldo final/.test(linhas[0] ?? "") && /Menor saldo/.test(linhas[0] ?? "") && /Maior saldo/.test(linhas[0] ?? ""), `${rc.status} ${rc.tipo} ${linhas[0]}`);
    check("csv_do_fluxo: uma linha por semana, e os blocos de vencidos e de sem vencimento", linhas.length >= porSemana.length + 3 && rc.texto.includes("Atrasados sem previsão") && /Sem vencimento/.test(rc.texto), `${linhas.length} linhas`);
    check("csv_do_fluxo: vírgula decimal e `;` como separador (a abertura 1850,00)", rc.texto.includes("1850,00") && (linhas[0] ?? "").includes(";"));
    const rcBad = await rota(`de=${em(1)}&ate=${em(2)}&format=xml`);
    check("format desconhecido: 422 em format", rcBad.status === 422 && rcBad.corpo?.error?.field === "format", j(rcBad.corpo));

    // permissão: a mesma da projeção
    const vend = await prisma.user.create({
      data: { tenant_id: A.t.id, name: "M155 vend", email: `m155-vend-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", emporio_role: "vendedor", emporio_keys: [] } as Dado,
    });
    const tokVend = await A.tokDe(vend.email);
    const vendRota = await rota(`de=${em(1)}&ate=${em(2)}`, tokVend);
    const vendProj = await chamar(tokVend, "emporio/finance/projection?days=30", R.projecao);
    check("quem não vê o dinheiro leva a mesma recusa da projeção (403)", vendProj.status === 403 && vendRota.status === 403, `${vendRota.status} ${vendProj.status}`);

    // ------------------------------------------------------------------ seção 3
    console.log("\n3. mínimo, máximo e datas críticas (mundo C)");
    const C = await mkMundo("C");
    const lojaC = await P.establishment.create({ data: { tenant_id: C.t.id, name: "Loja C M155", company_id: C.empresa1 } });
    const contaC = await P.bankAccount.create({ data: { tenant_id: C.t.id, name: `M155 conta C ${stamp}`, company_id: C.empresa1 } });
    await C.mov({ bank_account_id: contaC.id, direction: "entrada", amount: 100, origin: "implantacao", occurred_at: meioDiaSp(em(-10)) });
    const centroDespesaC = (await runSerializableTenantTransaction(C.db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const centroReceitaC = (await runSerializableTenantTransaction(C.db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    dado(await Dp.criarContaAvulsaAction(C.db, C.ator, { establishment_id: lojaC.id, description: "Pagar 300", amount: 300, due_date: mais(2), status: "pending", emporio_other_name: "Forn C", cost_center_id: centroDespesaC }));
    dado(await Rc.criarContaAReceberAction(C.db, C.ator, { establishment_id: lojaC.id, cost_center_id: centroReceitaC, description: "Receber 500", amount: 500, issued_on: hoje, other_name: "Dev C", parcelas: [{ amount: 500, due_date: mais(6) }] }));
    const fc = (input: Dado) => (typeof Pj.lerFluxoDeCaixaAction === "function" ? Pj.lerFluxoDeCaixaAction(C.db, C.ator, input) : Promise.resolve({ ok: false, status: 0, message: "ausente" }));
    const cr = await fc({ de: em(-1), ate: em(8), agrupar: "ano" });
    const cv = (cr.ok ? cr.data : {}) as Dado;
    const cdias = (cv.days ?? []) as Dia[];
    const fechos = [100, 100, 100, -200, -200, -200, -200, 300, 300, 300];
    check("(fixture) o saldo passa de 100 para -200 no dia 2 e volta a 300 no dia 6", cdias.length === 10 && cdias.every((d, i) => d.closing_balance === fechos[i]), j(cdias.map((d) => d.closing_balance)));
    const datas = (cv.critical_dates ?? []) as { date: string; closing_balance: number }[];
    check("minimo_maximo_e_datas_criticas: datas críticas são os dias 2 a 5, todos com saldo -200", datas.length === 4 && datas[0]?.date === em(2) && datas[3]?.date === em(5) && datas.every((d) => d.closing_balance === -200), j(datas));
    const gs = (cv.groups ?? []) as Grupo[];
    const menorG = gs.reduce((m, g) => (g.min.balance < m.balance ? g.min : m), { balance: Infinity, date: "" });
    const maiorG = gs.reduce((m, g) => (g.max.balance > m.balance ? g.max : m), { balance: -Infinity, date: "" });
    check("o menor saldo é -200 no dia 2 e o maior é 300 no dia 6 (com a data de cada)", menorG.balance === -200 && menorG.date === em(2) && maiorG.balance === 300 && maiorG.date === em(6), j([menorG, maiorG]));
    check("a abertura do período é 100 e o fechamento, 300", cv.opening_balance === 100 && cv.closing_balance === 300, j([cv.opening_balance, cv.closing_balance]));
    const cSemCrit = await fc({ de: em(-1), ate: em(1) });
    check("sem dia negativo, não há datas críticas", cSemCrit.ok && (cSemCrit.data?.critical_dates ?? []).length === 0, j(cSemCrit).slice(0, 120));

    // ------------------------------------------------------------------ seção 4
    console.log("\n4. a virada de mês e de ano em Brasília, e o isolamento (mundo B)");
    const B = await mkMundo("B");
    const contaB = await P.bankAccount.create({ data: { tenant_id: B.t.id, name: `M155 conta B ${stamp}`, company_id: B.empresa1 } });
    // 23h30 de Brasília é 02h30 UTC do dia seguinte: o dia civil é o de Brasília.
    await B.mov({ bank_account_id: contaB.id, direction: "entrada", amount: 10, origin: "lancamento_direto", occurred_at: new Date("2025-12-31T23:30:00-03:00") });
    await B.mov({ bank_account_id: contaB.id, direction: "entrada", amount: 5, origin: "lancamento_direto", occurred_at: new Date("2026-01-31T23:30:00-03:00") });
    await B.mov({ bank_account_id: contaB.id, direction: "entrada", amount: 7, origin: "lancamento_direto", occurred_at: new Date("2026-02-01T00:30:00-03:00") });
    const fb = (input: Dado) => (typeof Pj.lerFluxoDeCaixaAction === "function" ? Pj.lerFluxoDeCaixaAction(B.db, B.ator, input) : Promise.resolve({ ok: false, status: 0, message: "ausente" }));
    const bm = await fb({ de: "2025-12-30", ate: "2026-02-02", agrupar: "mes" });
    const bd = (bm.ok ? bm.data : {}) as Dado;
    const dB = (d: string) => (bd.days ?? []).find((x: Dia) => x.date === d);
    check("23h30 de 31/12 e de 31/01 ficam no dia 31 (não no seguinte, que é o dia em UTC), e 00h30 de 01/02 fica no dia 1", dB("2025-12-31")?.inflow === 10 && dB("2026-01-31")?.inflow === 5 && dB("2026-02-01")?.inflow === 7 && dB("2026-01-01")?.inflow === 0, j([dB("2025-12-31"), dB("2026-01-01"), dB("2026-01-31"), dB("2026-02-01")]));
    const gb = (bd.groups ?? []) as Grupo[];
    check("por mês: dezembro 10, janeiro 5, fevereiro 7, com os saldos encadeados", gb.length === 3 && gb[0].inflow === 10 && gb[1].inflow === 5 && gb[2].inflow === 7 && gb[1].opening_balance === 10 && gb[2].opening_balance === 15 && gb[2].closing_balance === 22, j(gb));
    const ba = (await fb({ de: "2025-12-30", ate: "2026-02-02", agrupar: "ano" })).data?.groups as Grupo[];
    check("por ano: 2025 fecha em 31/12 com 10, e 2026 começa em 01/01 com 12 de entradas", ba?.length === 2 && ba[0].to === "2025-12-31" && ba[0].inflow === 10 && ba[1].from === "2026-01-01" && ba[1].inflow === 12, j(ba));
    const bt = (await fb({ de: "2025-12-30", ate: "2026-02-02", agrupar: "trimestre" })).data?.groups as Grupo[];
    const bs = (await fb({ de: "2025-12-30", ate: "2026-02-02", agrupar: "semestre" })).data?.groups as Grupo[];
    check("por trimestre e por semestre: a virada de 2025 para 2026 abre um grupo novo", bt?.length === 2 && bt[1].from === "2026-01-01" && bs?.length === 2 && bs[1].from === "2026-01-01", j([bt, bs]));
    const aSobreB = A.t.id !== B.t.id && v.opening_balance === 1850;
    check("o isolamento: o mundo A não enxerga nada do B (a abertura do A segue 1850, sem os 22 do B)", aSobreB);
    const cruzada = await Pj.lerFluxoDeCaixaAction?.(A.db, A.ator, { de: em(1), ate: em(2), company_id: B.empresa1 });
    check("a empresa de outro tenant dá 404 em company_id", cruzada?.ok === false && cruzada?.status === 404 && cruzada?.field === "company_id", j(cruzada));

    // ------------------------------------------------------------------ seção 5
    console.log("\n5. a projeção antiga responde como antes");
    const antiga = await Pj.lerFluxoProjetadoAction(A.db, A.ator, { days: 30 });
    const w = (antiga.ok ? antiga.data : {}) as Dado;
    const semanaDe = (off: number) => (w.weeks ?? []).find((s: Dado) => s.de <= em(off) && em(off) <= s.ate);
    const s1 = semanaDe(0);
    const s2 = semanaDe(8);
    check("projecao_antiga_responde_igual: today, days, 5 semanas e a abertura (a soma das posições de hoje: 1997)", w.today === hojeStr && w.days === 30 && w.weeks?.length === 5 && w.opening_balance === 1997, j([w.today, w.days, w.weeks?.length, w.opening_balance]));
    check("semana 1: fiado 200, cartão 0 (o de hoje já está no saldo), cheque 45 + 10 (o vencido cai na primeira), agendada 25 a pagar, contas 150",
      s1?.receivables?.fiado === 200 && s1?.receivables?.cards === 0 && s1?.receivables?.checks === 55 && s1?.receivables?.scheduled === 0 && s1?.payables?.scheduled === 25 && s1?.payables?.entries === 150 && s1?.receivables?.total === 255 && s1?.payables?.total === 175, j(s1));
    check("semana 2: cartão 35, boleto 18, fiado 80 (pela previsão), contas 40 (pela previsão)", s2?.receivables?.cards === 35 && s2?.receivables?.boletos === 18 && s2?.receivables?.fiado === 80 && s2?.payables?.entries === 40, j(s2));
    const fixasNaJanela = offsetFixa <= 29 ? 100 : 0;
    check("a estimativa fixa só entra se o vencimento cai na janela de 30 dias", (w.weeks ?? []).reduce((a: number, s: Dado) => a + s.payables.fixed_estimated, 0) === fixasNaJanela, String(fixasNaJanela));
    check("faixa dos atrasados e sem vencimento como antes", w.overdue?.receivables === 60 && w.overdue?.payables === 90 && w.overdue?.count === 2 && w.without_due?.count === 1 && w.without_due?.total === 33, j([w.overdue, w.without_due]));
    let anterior = cent(w.opening_balance);
    let fecha = true;
    for (const s of w.weeks ?? []) {
      anterior += cent(s.receivables.total) - cent(s.payables.total);
      if (cent(s.closing_balance) !== anterior) fecha = false;
    }
    check("cada semana fecha com a anterior mais o que entra menos o que sai, e o closing_balance é o da última", fecha && cent(w.closing_balance) === anterior);
    check("as notas, na ordem de sempre: estimativa (se houver) e atrasados", (w.notes ?? []).some((x: string) => /Atrasados sem previsão/.test(x)));
    const ppRota = await chamar(A.tok, "emporio/finance/projection?days=30", R.projecao);
    check("a rota da projeção segue respondendo 200 com as mesmas semanas", ppRota.status === 200 && ppRota.corpo?.data?.weeks?.length === 5 && ppRota.corpo?.data?.opening_balance === 1997, `${ppRota.status}`);

    // ------------------------------------------------------------------ seção 6
    console.log("\n6. conta paga hoje e a parcela de cartão com recorte de empresa (mundo D)");
    {
      const D = await mkMundo("D");
      const empresaD2 = await P.emporioCompany.create({ data: { tenant_id: D.t.id, name: "Empresa 2 M155 D" } });
      const lojaD1 = await P.establishment.create({ data: { tenant_id: D.t.id, name: "Loja D1 M155", company_id: D.empresa1 } });
      const contaD1 = await P.bankAccount.create({ data: { tenant_id: D.t.id, name: `M155 conta D1 ${stamp}`, company_id: D.empresa1 } });
      const contaD2 = await P.bankAccount.create({ data: { tenant_id: D.t.id, name: `M155 conta D2 ${stamp}`, company_id: empresaD2.id } });
      await D.mov({ bank_account_id: contaD1.id, direction: "entrada", amount: 1000, origin: "implantacao", occurred_at: meioDiaSp(em(-30)) });
      await D.mov({ bank_account_id: contaD2.id, direction: "entrada", amount: 500, origin: "implantacao", occurred_at: meioDiaSp(em(-30)) });
      const centroD = (await runSerializableTenantTransaction(D.db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

      // Uma conta de 40 que vence hoje e foi paga hoje: o dinheiro saiu (realizado) e a conta não é mais projetada.
      const paga = dado<Dado>(await Dp.criarContaAvulsaAction(D.db, D.ator, {
        establishment_id: lojaD1.id, description: "Paga hoje M155", amount: 40, due_date: mais(0), status: "pending", emporio_other_name: "Fornecedor D", cost_center_id: centroD,
      })).entry.entry_id as string;
      const aberta = dado<Dado>(await Dp.criarContaAvulsaAction(D.db, D.ator, {
        establishment_id: lojaD1.id, description: "Aberta hoje M155", amount: 25, due_date: mais(0), status: "pending", emporio_other_name: "Fornecedor D", cost_center_id: centroD,
      })).entry.entry_id as string;
      void aberta;
      await P.financialPayment.create({ data: { tenant_id: D.t.id, entry_id: paga, amount: 40, paid_at: new Date(), method: "dinheiro" } });
      await P.financialEntry.update({ where: { id: paga }, data: { status: "paid", paid_at: new Date() } });
      await D.mov({ bank_account_id: contaD1.id, direction: "saida", amount: 40, origin: "pagamento_despesa", occurred_at: new Date() });
      const fd = await Pj.lerFluxoDeCaixaAction(D.db, D.ator, { de: em(-1), ate: em(1), agrupar: "dia" });
      const hojeD = (fd.ok ? fd.data.days : []).find((d: Dia) => d.date === hojeStr);
      check("conta_paga_hoje_entra_no_realizado_e_nao_no_projetado: hoje sai 65 (os 40 pagos, uma vez, e os 25 ainda abertos), não 105", hojeD?.outflow === 65, j(hojeD));

      // A parcela de cartão de uma loja da empresa 1, que cai na conta da empresa 2.
      const venda = await P.emporioSale.create({ data: { tenant_id: D.t.id, establishment_id: lojaD1.id, operation_key: `m155-d-${stamp}`, number: 9001, sold_at: new Date(), net_amount: 50 } });
      const pg = await P.emporioSalePayment.create({ data: { tenant_id: D.t.id, sale_id: venda.id, kind: "credito_vista", amount: 50, bank_account_id: contaD2.id } });
      await P.cardReceivable.create({
        data: {
          tenant_id: D.t.id, sale_id: venda.id, sale_payment_id: pg.id, establishment_id: lojaD1.id, bank_account_id: contaD2.id, installment: 1, installments: 1,
          gross_amount: 50, net_amount: 50, expected_on: new Date(`${em(5)}T00:00:00Z`), effective_on: new Date(`${em(5)}T00:00:00Z`), effective_net: 50,
        },
      });
      const doRecorte = async (empresa: string | undefined) => {
        const r = await Pj.lerFluxoDeCaixaAction(D.db, D.ator, { de: em(0), ate: em(6), agrupar: "dia", ...(empresa ? { company_id: empresa } : {}) });
        return (r.ok ? r.data.days : []).find((d: Dia) => d.date === em(5))?.inflow;
      };
      // A loja é da empresa 1 e a conta é da empresa 2: com recorte, a parcela segue a CONTA, como o realizado.
      check("cartao_projetado_segue_a_conta_no_recorte: a parcela que cai na conta da empresa 2 é projetada só nela (0 na empresa 1, 50 na 2)", (await doRecorte(D.empresa1)) === 0 && (await doRecorte(empresaD2.id)) === 50,j([await doRecorte(D.empresa1), await doRecorte(empresaD2.id)]));
      check("e o consolidado, sem recorte, continua projetando os 50 uma vez", (await doRecorte(undefined)) === 50, String(await doRecorte(undefined)));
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

  console.log(falhas === 0 ? "\n✅ M155 completo" : `\n❌ M155: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
