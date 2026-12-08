import "./_env-local";
import { papelDeFixture, vincularTodas, virarGestor } from "./_emporio-papel";
import { AsyncLocalStorage } from "node:async_hooks";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();
(globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = AsyncLocalStorage;

/**
 * Meu Empório, ajustes do financeiro, Onda 5b, Task 1 (C195 a C197): o "recebido no cartão
 * com a taxa da antecipação, pela venda". Roda: `npm run test:m213`
 *
 * Escrita do brief da Task 1 (Review Focus 1 a 5 e as recusas literais da C196), antes da
 * implementação. Seções: 1 o caso principal (3x com a parcela 1 já caída), 2 desfazer,
 * 3 duas pessoas ao mesmo tempo, 4 mês fechado, 5 a antecipação comum não afrouxa,
 * 6 taxa zero, 7 recusas, 8 permissão e isolamento, 9 a rota.
 */

let falhas = 0;
let totalChecks = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  totalChecks += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type R = { ok: true; data: Dado } | { ok: false; code: string; message: string; status: number; field?: string };
type Role = "OWNER" | "ADMIN" | "OPERADOR" | "VISUALIZADOR";
type Ator = { id: string; role: Role };
type Acao = (...args: unknown[]) => Promise<R>;

const j = (x: unknown): string => JSON.stringify(x) ?? "undefined";
const n = (x: unknown) => (x === null || x === undefined ? NaN : Number(x));
const cent = (x: unknown) => Math.round(n(x) * 100);
const DIA = 86_400_000;
const brDia = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const meioDia = (s: string) => new Date(`${s}T12:00:00Z`);
const somaDias = (s: string, k: number) => new Date(meioDia(s).getTime() + k * DIA).toISOString().slice(0, 10);
const dia = (x: Date | string | null | undefined) => (x ? new Date(x).toISOString().slice(0, 10) : "");
const dia0 = (s: string) => new Date(`${s}T00:00:00.000Z`);
const mesDe = (s: string) => s.slice(0, 7);
const recusa = (r: R, code: string, field: string | null, status: number, message?: string) =>
  !r.ok && r.code === code && r.status === status && (field === null ? r.field === undefined : r.field === field) && (message === undefined || r.message === message);

const HOJE = brDia(new Date());
const ONTEM = somaDias(HOJE, -1);
const AMANHA = somaDias(HOJE, 1);
const CAT_ANT = "Antecipação de recebíveis";
const SEM_PARCELA = "Esta venda não tem parcela de cartão a receber.";
const MSG_TAXA = "Informe a taxa da antecipação, zero ou mais.";
const MSG_DATA = "Informe a data do recebimento (AAAA-MM-DD).";
const MSG_FUTURO = "A data do recebimento não pode estar no futuro.";
const MSG_ANTES = "A data do recebimento não pode ser antes da venda.";
const MSG_CONTAS = "As parcelas desta venda caem em contas diferentes: antecipe pela lista do A receber.";
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");

console.log("💳 M213: Empório, recebido no cartão com a taxa da antecipação, pela venda\n");

async function comBanco() {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const carregar = async (c: string): Promise<Record<string, Acao>> => {
    try {
      return (await import(c)) as Record<string, Acao>;
    } catch {
      return {};
    }
  };
  const C = await carregar("@/lib/actions/emporio-catalogo");
  const E = await carregar("@/lib/actions/emporio-estoque");
  const V = await carregar("@/lib/actions/emporio-vendas");
  const X = await carregar("@/lib/actions/emporio-caixa");
  const K = await carregar("@/lib/actions/emporio-cartoes");
  const AN = await carregar("@/lib/actions/emporio-antecipacao");
  const DRE = await carregar("@/lib/actions/emporio-dre");

  const stamp = Date.now();
  const tenantIds: string[] = [];
  try {
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M213 ${rotulo} ${stamp}`, document: `M213${rotulo}${stamp}`.slice(0, 14), plan: "fazenda", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      const mkUser = async (suf: string, role: Role): Promise<Ator & { email: string }> => {
        const email = `m213-${rotulo}-${suf}-${stamp}@teste.local`;
        const u = await prisma.user.create({ data: { tenant_id: t.id, name: `M213 ${rotulo} ${suf}`, email, password_hash: "x", role, ...papelDeFixture(role) } });
        return { id: u.id, role, email };
      };
      return { t, mkUser };
    };
    const TA = await mkTenant("A");
    const TB = await mkTenant("B");
    const owner = await TA.mkUser("own", "OWNER");
    const admin = await TA.mkUser("adm", "ADMIN");
    const vend = await TA.mkUser("vnd", "OPERADOR");
    const gestor = await TA.mkUser("ges", "OPERADOR");
    const gestorFora = await TA.mkUser("gesfora", "OPERADOR");
    const caixa = await TA.mkUser("cx", "OPERADOR");
    const ownerB = await TB.mkUser("own", "OWNER");
    const db = prismaForTenant(TA.t.id);
    const dbB = prismaForTenant(TB.t.id);
    const dbx = db as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: "M213 categoria" }) });
    const cf = (await (await import("@/lib/actions/emporio-clientes")).garantirConsumidorFinal(db)).id;

    const dados = (r: R): Dado => (r.ok ? r.data : undefined);
    const cc = (nome: string, ...a: unknown[]): Promise<R> => C[nome](db, ...a);
    const ee = (nome: string, ...a: unknown[]): Promise<R> => E[nome](db, ...a);
    const vv = (nome: string, ...a: unknown[]): Promise<R> => V[nome](db, ...a);
    const kk = (nome: string, ...a: unknown[]): Promise<R> => K[nome](db, ...a);
    const xx = (nome: string, ...a: unknown[]): Promise<R> => X[nome](db, ...a);
    const aa = (nome: string, ...a: unknown[]): Promise<R> => AN[nome](db, ...a);
    const receber = (ator: Ator, saleId: string, input: Dado) => aa("receberCartaoDaVendaAction", ator, saleId, input);

    const mkLoja = async (nome: string) => {
      const l = dados(await cc("criarEstabelecimentoAction", owner, { name: `M213 ${nome}`, kind: "ponto_venda" }));
      if (!l) throw new Error(`não criou a loja ${nome}`);
      return l as { id: string };
    };
    const L1 = await mkLoja("Loja 1");
    const L2 = await mkLoja("Loja 2 outra");
    await vincularTodas(prisma, TA.t.id, [vend.id, gestor.id, caixa.id], [L1.id]);
    await vincularTodas(prisma, TA.t.id, [gestorFora.id], [L2.id]);
    await virarGestor(prisma, gestor.id);
    await virarGestor(prisma, gestorFora.id);
    await prisma.user.update({ where: { id: caixa.id }, data: { emporio_role: "caixa", emporio_keys: [] } });
    const { abrirTurnoDeTeste } = await import("./_emporio-turno");
    const turno = (await abrirTurnoDeTeste(db, owner, L1.id)).cash_register_id;
    const empresaDaL1 = (await prisma.establishment.findFirstOrThrow({ where: { id: L1.id }, select: { company_id: true } })).company_id;

    const mkConta = async (rotulo: string) => {
      const id = dados(await xx("criarContaAction", admin, { name: `M213 Conta ${rotulo} ${stamp}`, bank: "Sicredi" }))?.id as string;
      if (!id) throw new Error(`conta ${rotulo}`);
      return id;
    };
    const conta = await mkConta("principal");
    const contaOutra = await mkConta("outra");

    const P = dados(await cc("criarProdutoEmporioAction", owner, { name: `M213 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" }));
    const presId = dados(await cc("criarApresentacaoAction", owner, P.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).id as string;
    for (const L of [L1]) {
      await cc("definirPrecoAction", admin, { establishment_id: L.id, presentation_id: presId, price: 50 });
      await ee("implantarEstoqueAction", owner, { establishment_id: L.id, emporio_product_id: P.id, sealed: [], loose_qty: 1000, unit_cost: 10 });
    }
    const aq = dados(await kk("criarAdquirenteAction", admin, { name: `M213 Adq ${stamp}` }))?.id as string;
    const DESDE = meioDia("2020-01-01");
    // Taxa zero e prazo de 1 dia: três parcelas de 100,00 líquidos (a taxa que importa é a da antecipação).
    await kk("criarTaxaAction", admin, { establishment_id: L1.id, acquirer_id: aq, brand: "qualquer", kind: "credito_parcelado", installments_from: 2, installments_to: 12, fee_pct: 0, days: 1, bank_account_id: conta, valid_from: DESDE });

    let seq = 0;
    const vender = (payments: Dado[], qtd = 6) =>
      vv("venderAction", admin, {
        operation_key: `m213-${stamp}-${(seq += 1)}`,
        establishment_id: L1.id,
        customer_id: cf,
        items: [{ emporio_product_id: P.id, presentation_id: presId, quantity: qtd }],
        payments,
        cash_register_id: turno,
      });
    const venda3x = async () => {
      const r = await vender([{ kind: "credito_parcelado", amount: 300, installments: 3, acquirer_id: aq, brand: "visa_master" }]);
      if (!r.ok) throw new Error(`venda 3x: ${j(r)}`);
      return r.data.id as string;
    };
    const parcelasDe = async (saleId: string): Promise<Dado[]> =>
      ((await dbx.cardReceivable.findMany({ where: { sale_id: saleId } })) as Dado[]).sort((a, b) => a.installment - b.installment);
    const despesas = (where: Dado) => dbx.financialEntry.findMany({ where: { entry_type: "expense", category: CAT_ANT, ...where } }) as Promise<Dado[]>;
    const saldoDe = async (contaId: string) => {
      const m = await (X.saldosDasContas as unknown as (d: Dado) => Promise<Map<string, number>>)(db);
      return m.get(contaId) ?? 0;
    };
    /** A parcela 1 já caiu: o previsto e o efetivo dela ficam em ontem. */
    const jaCaiu = async (p: Dado, quando = ONTEM) =>
      dbx.cardReceivable.update({ where: { id: p.id }, data: { expected_on: dia0(quando), effective_on: dia0(quando) } });
    const venda = async (id: string) => (await dbx.emporioSale.findFirstOrThrow({ where: { id } })) as Dado;
    const operacoes = () => dbx.cardAnticipation.count() as Promise<number>;

    // ---------------------------------------------------------------- 1
    console.log("1. Venda em 3x com a parcela 1 já caída: recebe hoje com taxa de R$ 10 (Review Focus 1)");
    let S1 = "";
    let OP1 = "";
    let saldoAntes1 = 0;
    {
      S1 = await venda3x();
      const pa = await parcelasDe(S1);
      check("preparação: a venda 3x gerou três parcelas de 100,00", pa.length === 3 && pa.every((p) => cent(p.net_amount) === 10000), j(pa.map((p) => p.net_amount)));
      await jaCaiu(pa[0]);
      saldoAntes1 = await saldoDe(conta);
      const v = await venda(S1);
      const opsAntes = await operacoes();
      const r = await receber(gestor, S1, { received_on: HOJE, fee_amount: 10, notes: "combinado com a Stone" });
      check("o gestor da loja recebe a venda com taxa de 10,00: ok", r.ok, j(r));
      const d = dados(r);
      OP1 = d?.id ?? "";
      check("a view traz pontual, a conta, previsto 300, recebido 290, custo 10 e 3 parcelas", !!d && d.kind === "pontual" && d.bank_account_id === conta && cent(d.expected_net) === 30000 && cent(d.received_net) === 29000 && cent(d.fee_amount) === 1000 && d.receivables_count === 3 && d.operated_on === HOJE, j(d));
      const pd = await parcelasDe(S1);
      check("as três parcelas apontam para a operação e ficam conferidas", pd.every((p) => p.anticipation_id === OP1 && p.reconciled_at !== null && p.reconciled_by_user_id === gestor.id), j(pd.map((p) => [p.anticipation_id, p.reconciled_at])));
      check("a parcela 1 fica no dia dela (ontem)", dia(pd[0].effective_on) === ONTEM, dia(pd[0].effective_on));
      check("as parcelas 2 e 3 vêm para hoje", dia(pd[1].effective_on) === HOJE && dia(pd[2].effective_on) === HOJE, j(pd.map((p) => dia(p.effective_on))));
      check("o líquido efetivo das três soma 290,00 e a taxa soma 10,00", pd.reduce((s, p) => s + cent(p.effective_net), 0) === 29000 && pd.reduce((s, p) => s + cent(p.anticipation_fee), 0) === 1000, j(pd.map((p) => [p.effective_net, p.anticipation_fee])));
      check("cada parcela fica com o confirmed_net igual ao efetivo", pd.every((p) => cent(p.confirmed_net) === cent(p.effective_net)), j(pd.map((p) => p.confirmed_net)));
      check("o previsto (expected_on e net_amount) não muda", pd.every((p, i) => dia(p.expected_on) === (i === 0 ? ONTEM : dia(pa[i].expected_on)) && cent(p.net_amount) === 10000), j(pd.map((p) => [p.expected_on, p.net_amount])));
      const op = (await dbx.cardAnticipation.findFirstOrThrow({ where: { id: OP1 } })) as Dado;
      check("a observação da operação começa por 'Taxa de antecipação' e traz a da pessoa", typeof op.notes === "string" && op.notes.startsWith("Taxa de antecipação") && op.notes.includes("combinado com a Stone"), j(op.notes));
      const dd = await despesas({ related_id: OP1 });
      check("nasce UMA despesa em 'Antecipação de recebíveis', paga, de 10,00, na loja", dd.length === 1 && dd[0].status === "paid" && cent(dd[0].amount) === 1000 && dd[0].establishment_id === L1.id, j(dd));
      check("a despesa leva a descrição 'Taxa de antecipação' (emporio_manual_description)", dd.length === 1 && dd[0].emporio_manual_description === "Taxa de antecipação", j(dd[0]?.emporio_manual_description));
      const subida = pd.reduce((s, p) => s + cent(p.effective_net), 0) - 10000;
      check("o saldo da conta sobe o líquido recebido (290,00) menos a parcela 1, que já estava no saldo (100,00)", (await saldoDe(conta)) - saldoAntes1 === subida && subida === 19000, `${(await saldoDe(conta)) - saldoAntes1} esperado ${subida}`);
      check("uma operação nova, só", (await operacoes()) === opsAntes + 1);
      const log = (await dbx.emporioAuditLog.findFirst({ where: { action: "cartao.receber_venda", target_id: OP1 } })) as Dado;
      const frase = `Recebeu a venda nº ${v.number} no cartão (3 parcelas, líquido ${brl(300)}) com taxa de antecipação de ${brl(10)}`;
      check("o Histórico registra cartao.receber_venda na loja da venda, com a frase da C196", !!log && log.establishment_id === L1.id && log.summary === frase, j(log?.summary) + " esperado " + frase);

      // DRE do mês: a taxa cai na linha da antecipação, não na da taxa do cartão
      const dre = await DRE.lerDreAction(db, owner, { scope: "loja", id: L1.id, from: mesDe(HOJE), to: mesDe(HOJE), regime: "competencia" });
      const centros = dre.ok ? (dre.data.lines as Dado[]).flatMap((l) => (l.cost_centers ?? []).map((c: Dado) => ({ linha: l.key, nome: c.name, amount: c.amount }))) : [];
      const daAnt = centros.filter((c: Dado) => /ntecipa/i.test(c.nome));
      const daTaxa = centros.filter((c: Dado) => /taxas? de cart/i.test(c.nome));
      check("o DRE do mês mostra 10,00 na linha da antecipação", daAnt.length >= 1 && Math.abs(daAnt.reduce((s: number, c: Dado) => s + n(c.amount), 0) - 10) < 0.005, j({ ok: dre.ok, centros }));
      check("e essa taxa não aparece na linha da taxa do cartão", daTaxa.every((c: Dado) => !daAnt.some((a: Dado) => a.linha === c.linha && a.nome === c.nome)), j(daTaxa));
    }

    // ---------------------------------------------------------------- 2
    console.log("\n2. Desfazer depois do recebimento (Review Focus 2)");
    {
      const pa = await parcelasDe(S1);
      const rd = await aa("desfazerAntecipacaoAction", admin, OP1);
      check("desfazer a operação: ok", rd.ok, j(rd));
      const pv = await parcelasDe(S1);
      check("as três parcelas voltam ao previsto, sem taxa, sem operação e sem conferência", pv.every((p) => dia(p.effective_on) === dia(p.expected_on) && cent(p.effective_net) === cent(p.net_amount) && p.anticipation_fee === null && p.anticipation_id === null && p.reconciled_at === null && p.confirmed_net === null), j(pv.map((p) => [p.effective_on, p.effective_net, p.anticipation_id, p.reconciled_at])));
      check("a parcela 1 segue no dia dela", dia(pv[0].effective_on) === ONTEM && dia(pa[0].effective_on) === ONTEM);
      const dd = await despesas({ related_id: OP1 });
      check("a despesa da taxa é cancelada", dd.length === 1 && dd[0].status === "cancelled", j(dd));
      check("o saldo da conta volta ao de antes", (await saldoDe(conta)) === saldoAntes1, `${await saldoDe(conta)} contra ${saldoAntes1}`);
      const r2 = await receber(gestor, S1, { received_on: HOJE, fee_amount: 10 });
      check("depois de desfeito, a venda pode ser recebida de novo", r2.ok, j(r2));
      if (r2.ok) await aa("desfazerAntecipacaoAction", admin, r2.data.id);
    }

    // ---------------------------------------------------------------- 3
    console.log("\n3. Duas pessoas ao mesmo tempo (Review Focus 3)");
    {
      const s = await venda3x();
      const pa = await parcelasDe(s);
      await jaCaiu(pa[0]);
      const opsAntes = await operacoes();
      const [a, b] = await Promise.all([
        receber(gestor, s, { received_on: HOJE, fee_amount: 10 }),
        receber(admin, s, { received_on: HOJE, fee_amount: 10 }),
      ]);
      const oks = [a, b].filter((x) => x.ok).length;
      check("em paralelo: exatamente um grava", oks === 1, j([a, b]).slice(0, 400));
      const perdeu = [a, b].find((x) => !x.ok);
      check("o outro recusa com 'Esta venda não tem parcela de cartão a receber.' (409)", !!perdeu && !perdeu.ok && perdeu.message === SEM_PARCELA && perdeu.status === 409, j(perdeu).slice(0, 300));
      check("há uma operação só e uma despesa só", (await operacoes()) === opsAntes + 1 && (await despesas({ related_id: [a, b].find((x) => x.ok)?.ok ? (dados([a, b].find((x) => x.ok) as R).id as string) : "" })).length === 1);
    }

    // ---------------------------------------------------------------- 4
    console.log("\n4. Mês fechado (Review Focus 4)");
    {
      const s = await venda3x();
      const pa = await parcelasDe(s);
      const mesFechado = mesDe(somaDias(HOJE, -75));
      await jaCaiu(pa[0], `${mesFechado}-15`);
      await dbx.emporioPeriodClose.create({ data: { tenant_id: TA.t.id, company_id: empresaDaL1, month: mesFechado, kind: "financeiro", closed_at: new Date(), snapshot: {} } });
      const opsAntes = await operacoes();
      const antes = await parcelasDe(s);
      const r = await receber(admin, s, { received_on: HOJE, fee_amount: 10 });
      check("com o mês da parcela 1 fechado, o recebimento recusa com PERIODO_FECHADO (409)", !r.ok && r.code === "PERIODO_FECHADO" && r.status === 409, j(r).slice(0, 300));
      check("a recusa aponta o campo received_on, nunca receivable_ids", !r.ok && r.field === "received_on", j(r));
      const depois = await parcelasDe(s);
      check("nada é gravado: nenhuma operação, parcelas e despesas intactas", (await operacoes()) === opsAntes && depois.every((p, i) => p.anticipation_id === null && p.reconciled_at === null && dia(p.effective_on) === dia(antes[i].effective_on)), j(depois.map((p) => [p.anticipation_id, p.effective_on])));
    }

    // ---------------------------------------------------------------- 5
    console.log("\n5. O atalho não afrouxa a antecipação comum (Review Focus 5)");
    {
      const s = await venda3x();
      const pa = await parcelasDe(s);
      await jaCaiu(pa[0]);
      const opsAntes = await operacoes();
      const r = await aa("anteciparAction", admin, { receivable_ids: [pa[0].id], operated_on: meioDia(HOJE), received_net: 50 });
      check("anteciparAction com parcela que já caiu continua recusando, com o texto de sempre", !r.ok && r.code === "VALIDATION_ERROR" && r.field === "receivable_ids" && r.message === "Só se antecipa parcela que cai depois da data da operação.", j(r));
      const r2 = await aa("anteciparAction", admin, { receivable_ids: [pa[0].id, pa[1].id], operated_on: meioDia(HOJE), received_net: 150 });
      check("e recusa também quando a parcela que caiu vem junto das futuras", !r2.ok && r2.field === "receivable_ids", j(r2));
      check("nada foi gravado", (await operacoes()) === opsAntes);
      const r3 = await aa("anteciparAction", admin, { receivable_ids: [pa[1].id, pa[2].id], operated_on: meioDia(HOJE), received_net: 190 });
      check("a antecipação comum das futuras segue funcionando", r3.ok, j(r3));
      if (r3.ok) await aa("desfazerAntecipacaoAction", admin, r3.data.id);
    }

    // ---------------------------------------------------------------- 6
    console.log("\n6. Taxa zero: parcelas conferidas, nenhuma despesa");
    {
      const s = await venda3x();
      const pa = await parcelasDe(s);
      await jaCaiu(pa[0]);
      const v = await venda(s);
      const saldo0 = await saldoDe(conta);
      const r = await receber(admin, s, { received_on: HOJE, fee_amount: 0 });
      check("receber com taxa zero: ok", r.ok, j(r));
      const pd = await parcelasDe(s);
      check("as três parcelas ficam recebidas e conferidas, sem taxa", pd.every((p) => p.anticipation_id === dados(r)?.id && p.reconciled_at !== null && cent(p.effective_net) === 10000 && cent(p.anticipation_fee) === 0), j(pd.map((p) => [p.effective_net, p.anticipation_fee])));
      check("a operação grava custo 0 e recebido 300", cent(dados(r)?.fee_amount) === 0 && cent(dados(r)?.received_net) === 30000, j(dados(r)));
      check("nenhuma despesa nasce", (await despesas({ related_id: dados(r)?.id })).length === 0);
      check("o saldo sobe 200,00 (as parcelas 2 e 3)", (await saldoDe(conta)) - saldo0 === 20000, String((await saldoDe(conta)) - saldo0));
      const log = (await dbx.emporioAuditLog.findFirst({ where: { action: "cartao.receber_venda", target_id: dados(r)?.id } })) as Dado;
      check("o Histórico diz '... sem taxa'", !!log && log.summary === `Recebeu a venda nº ${v.number} no cartão (3 parcelas, líquido ${brl(300)}) sem taxa`, j(log?.summary));
    }

    // ---------------------------------------------------------------- 7
    console.log("\n7. Recusas da C196 (texto literal e campo)");
    {
      const s = await venda3x();
      const pa = await parcelasDe(s);
      await jaCaiu(pa[0]);
      const opsAntes = await operacoes();
      const ok0 = { received_on: HOJE, fee_amount: 10 };
      check("venda inexistente: 404 sem campo", recusa(await receber(admin, "m213-nao-existe", ok0), "NOT_FOUND", null, 404));
      check("taxa negativa: 422 em fee_amount", recusa(await receber(admin, s, { ...ok0, fee_amount: -1 }), "VALIDATION_ERROR", "fee_amount", 422, MSG_TAXA));
      check("taxa NaN: 422 em fee_amount", recusa(await receber(admin, s, { ...ok0, fee_amount: Number.NaN }), "VALIDATION_ERROR", "fee_amount", 422, MSG_TAXA));
      check("taxa texto: 422 em fee_amount", recusa(await receber(admin, s, { ...ok0, fee_amount: "10" }), "VALIDATION_ERROR", "fee_amount", 422, MSG_TAXA));
      check("taxa ausente: 422 em fee_amount", recusa(await receber(admin, s, { received_on: HOJE }), "VALIDATION_ERROR", "fee_amount", 422, MSG_TAXA));
      check("taxa igual ao líquido: 422 em fee_amount, com o líquido", recusa(await receber(admin, s, { ...ok0, fee_amount: 300 }), "VALIDATION_ERROR", "fee_amount", 422, `A taxa não pode ser igual ou maior que o líquido das parcelas (${brl(300)}).`));
      check("taxa maior que o líquido: 422 em fee_amount", recusa(await receber(admin, s, { ...ok0, fee_amount: 301 }), "VALIDATION_ERROR", "fee_amount", 422, `A taxa não pode ser igual ou maior que o líquido das parcelas (${brl(300)}).`));
      check("data vazia: 422 em received_on", recusa(await receber(admin, s, { ...ok0, received_on: "" }), "VALIDATION_ERROR", "received_on", 422, MSG_DATA));
      check("data inexistente: 422 em received_on", recusa(await receber(admin, s, { ...ok0, received_on: "2026-02-31" }), "VALIDATION_ERROR", "received_on", 422, MSG_DATA));
      check("data fora do formato: 422 em received_on", recusa(await receber(admin, s, { ...ok0, received_on: "08/12/2026" }), "VALIDATION_ERROR", "received_on", 422, MSG_DATA));
      check("data no futuro: 422 em received_on", recusa(await receber(admin, s, { ...ok0, received_on: AMANHA }), "VALIDATION_ERROR", "received_on", 422, MSG_FUTURO));
      check("data antes da venda: 422 em received_on", recusa(await receber(admin, s, { ...ok0, received_on: ONTEM }), "VALIDATION_ERROR", "received_on", 422, MSG_ANTES));
      check("as recusas não gravaram nada", (await operacoes()) === opsAntes);

      const sc = await venda3x();
      const pc = await parcelasDe(sc);
      await dbx.cardReceivable.update({ where: { id: pc[1].id }, data: { bank_account_id: contaOutra } });
      check("parcelas em contas diferentes: 422 em received_on", recusa(await receber(admin, sc, ok0), "VALIDATION_ERROR", "received_on", 422, MSG_CONTAS));

      const sx = await venda3x();
      const rCan = await vv("cancelarVendaAction", admin, sx, { reason: "m213 venda cancelada" });
      check("preparação: cancelou a venda", rCan.ok, j(rCan));
      check("venda cancelada: 409 SEM_PARCELA, sem campo", recusa(await receber(admin, sx, ok0), "SEM_PARCELA", null, 409, SEM_PARCELA));

      const sd = await vender([{ kind: "dinheiro", amount: 300 }]);
      check("venda sem cartão: 409 SEM_PARCELA", sd.ok && recusa(await receber(admin, sd.data.id, ok0), "SEM_PARCELA", null, 409, SEM_PARCELA), j(sd).slice(0, 200));

      const sr = await venda3x();
      const rOk = await receber(admin, sr, { received_on: HOJE, fee_amount: 5 });
      check("preparação: recebeu a venda", rOk.ok, j(rOk));
      check("venda já recebida: 409 SEM_PARCELA", recusa(await receber(admin, sr, ok0), "SEM_PARCELA", null, 409, SEM_PARCELA));

      const sp = await venda3x();
      const pp = await parcelasDe(sp);
      await dbx.cardReceivable.update({ where: { id: pp[0].id }, data: { reconciled_at: new Date() } });
      const rParcial = await receber(admin, sp, { received_on: HOJE, fee_amount: 5 });
      const pAdep = await parcelasDe(sp);
      check("parcela já conferida fica de fora: recebe só as abertas (líquido 200)", rParcial.ok && cent(dados(rParcial).expected_net) === 20000 && pAdep[0].anticipation_id === null, j(rParcial).slice(0, 300));
    }

    // ---------------------------------------------------------------- 8
    console.log("\n8. Permissão e isolamento");
    {
      const s = await venda3x();
      const opsAntes = await operacoes();
      const rCaixa = await receber(caixa, s, { received_on: HOJE, fee_amount: 10 });
      check("o caixa recebe 403 (FORBIDDEN)", !rCaixa.ok && rCaixa.code === "FORBIDDEN" && rCaixa.status === 403, j(rCaixa));
      const rVend = await receber(vend, s, { received_on: HOJE, fee_amount: 10 });
      check("o vendedor também: 403", !rVend.ok && rVend.status === 403, j(rVend));
      const rFora = await receber(gestorFora, s, { received_on: HOJE, fee_amount: 10 });
      check("o gestor de outra loja recebe 404, sem campo", recusa(rFora, "NOT_FOUND", null, 404), j(rFora));
      const rB: R = await AN.receberCartaoDaVendaAction(dbB, ownerB, s, { received_on: HOJE, fee_amount: 10 });
      check("o tenant B não recebe a venda do A: 404", !rB.ok && rB.status === 404, j(rB));
      check("nada foi gravado", (await operacoes()) === opsAntes);
    }

    // ---------------------------------------------------------------- 9
    console.log("\n9. A rota POST /api/v1/emporio/sales/[id]/card-receipt");
    {
      const { emitirCookieTenant } = await import("./_sessao-cookie");
      const { withCookie } = await import("./_escopo-de-requisicao");
      const rota = await import("@/app/api/v1/emporio/sales/[id]/card-receipt/route");
      check("a rota exporta POST", typeof rota.POST === "function");
      const cookieA = await emitirCookieTenant(owner.email);
      const cookieB = await emitirCookieTenant(ownerB.email);
      const chamar = (cookie: { nome: string; valor: string }, id: string, body: unknown) =>
        withCookie(`${cookie.nome}=${cookie.valor}`, () =>
          rota.POST(new Request(`http://localhost/api/v1/emporio/sales/${id}/card-receipt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }),
        );
      const s = await venda3x();
      const pa = await parcelasDe(s);
      await jaCaiu(pa[0]);
      const opsAntes = await operacoes();
      const rTaxa = await chamar(cookieA, s, { received_on: HOJE, fee_amount: -5 });
      const jTaxa = await rTaxa.json();
      check("a rota recusa como a action: taxa negativa, 422 em fee_amount", rTaxa.status === 422 && jTaxa.error?.field === "fee_amount" && jTaxa.error?.message === MSG_TAXA, j(jTaxa));
      const rTipo = await chamar(cookieA, s, { received_on: HOJE, fee_amount: "10" });
      const jTipo = await rTipo.json();
      check("taxa em texto: 422 em fee_amount, em português", rTipo.status === 422 && jTipo.error?.field === "fee_amount" && !/expected|number/i.test(jTipo.error?.message ?? ""), j(jTipo));
      const rSemData = await chamar(cookieA, s, { fee_amount: 10 });
      const jSemData = await rSemData.json();
      check("sem a data: 422 em received_on", rSemData.status === 422 && jSemData.error?.field === "received_on" && jSemData.error?.message === MSG_DATA, j(jSemData));
      const rFut = await chamar(cookieA, s, { received_on: AMANHA, fee_amount: 10 });
      const jFut = await rFut.json();
      check("data no futuro: a recusa da action atravessa (422, received_on)", rFut.status === 422 && jFut.error?.field === "received_on" && jFut.error?.message === MSG_FUTURO, j(jFut));
      check("as recusas não gravaram", (await operacoes()) === opsAntes);
      const rB = await chamar(cookieB, s, { received_on: HOJE, fee_amount: 10 });
      check("o tenant B não recebe a venda do A pela rota: 404", rB.status === 404, String(rB.status));
      const rOk = await chamar(cookieA, s, { received_on: HOJE, fee_amount: 10, notes: "pela rota" });
      const jOk = await rOk.json();
      check("o sucesso devolve 201 com a AntecipacaoView", rOk.status === 201 && jOk.data?.kind === "pontual" && jOk.data?.fee_amount === 10 && jOk.data?.received_net === 290 && jOk.data?.receivables_count === 3 && typeof jOk.meta === "object", j(jOk).slice(0, 300));
      const rDeNovo = await chamar(cookieA, s, { received_on: HOJE, fee_amount: 10 });
      const jDeNovo = await rDeNovo.json();
      check("receber de novo pela rota: 409 SEM_PARCELA", rDeNovo.status === 409 && jDeNovo.error?.code === "SEM_PARCELA" && jDeNovo.error?.message === SEM_PARCELA, j(jDeNovo));
    }
  } finally {
    const p = prisma as Dado;
    for (const id of tenantIds) {
      try {
        await p.tenant.delete({ where: { id } });
        continue;
      } catch {
        // o cascade esbarra em Restrict (venda aponta para a taxa, antecipação para a conta): limpa na ordem
      }
      try {
        await p.cashMovement.deleteMany({ where: { tenant_id: id } });
        await p.cardReceivable.deleteMany({ where: { tenant_id: id } });
        await p.cardAnticipation.deleteMany({ where: { tenant_id: id } });
        await p.cashCount.deleteMany({ where: { tenant_id: id } });
        await p.cashTransfer.deleteMany({ where: { tenant_id: id } });
        await p.emporioCheck.deleteMany({ where: { tenant_id: id } });
        await p.stockMovement.deleteMany({ where: { tenant_id: id } });
        await p.emporioSalePayment.deleteMany({ where: { tenant_id: id } });
        await p.cardFeeRate.deleteMany({ where: { tenant_id: id } });
        await p.cardAcquirer.deleteMany({ where: { tenant_id: id } });
        await p.emporioSaleReturnItem.deleteMany({ where: { tenant_id: id } });
        await p.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, replaces_sale_id: null } });
        await p.emporioSaleReturn.deleteMany({ where: { tenant_id: id } });
        await p.emporioSaleItem.deleteMany({ where: { tenant_id: id } });
        await p.emporioSale.deleteMany({ where: { tenant_id: id } });
        await p.stockLimit.deleteMany({ where: { tenant_id: id } });
        await p.shoppingItem.deleteMany({ where: { tenant_id: id } });
        await p.financialEntry.deleteMany({ where: { tenant_id: id } });
        await p.presentationPrice.deleteMany({ where: { tenant_id: id } });
        await p.productPresentation.deleteMany({ where: { tenant_id: id } });
        await p.userEstablishment.deleteMany({ where: { tenant_id: id } });
        await p.emporioProduct.deleteMany({ where: { tenant_id: id } });
        await p.product.deleteMany({ where: { tenant_id: id } });
        await p.establishment.deleteMany({ where: { tenant_id: id } });
        await p.bankAccount.deleteMany({ where: { tenant_id: id } });
        await p.emporioCustomer.deleteMany({ where: { tenant_id: id } });
        await p.contact.deleteMany({ where: { tenant_id: id } });
        await p.productCategory.deleteMany({ where: { tenant_id: id } });
        await p.property.deleteMany({ where: { tenant_id: id } });
        await p.tenant.delete({ where: { id } });
      } catch (e) {
        falhas += 1;
        console.log(`  ❌ limpeza do tenant ${id} falhou: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      }
    }
    const sobrou = await prisma.tenant.count({ where: { id: { in: tenantIds } } });
    check("a limpeza não deixou tenant para trás", sobrou === 0, String(sobrou));
    await prisma.$disconnect();
  }
}

comBanco()
  .catch((e) => {
    falhas += 1;
    console.log(`  ❌ a suíte quebrou: ${e instanceof Error ? e.message : String(e)}`);
  })
  .finally(() => {
    console.log(falhas === 0 ? `\n✅ M213 verde (${totalChecks} checagens)` : `\n❌ M213: ${falhas} falha(s) em ${totalChecks} checagens`);
    process.exit(falhas === 0 ? 0 : 1);
  });
