import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { diaIsoEmBrasilia, somarDiasCalendario } from "../src/lib/dia-calendario";

exigirBancoLocal();

/**
 * M274: Módulo 39 (Empório): o saldo no dia do pagamento (Q589, Q590). Nenhuma saída com data passada deixa a
 * gaveta ou a gerência negativa no fim de um dia.
 * Roda: `npm run test:m274`
 *
 * Escrita do desenho `docs/superpowers/specs/2026-12-24-emporio-fechamento-com-gerencia-design.md`, seção 4.
 * Todo dia é dia de Brasília, calculado pelo relógio. Cada caso tem a própria loja, para uma falha não sujar o
 * saldo do caso seguinte. O movimento do passado é plantado direto no banco.
 *
 * Seção 1: `piorSaldoDesde` chamada direto.
 * Seção 2: pagar contas pela gerência, pela rota.
 * Seção 3: pela gaveta: contas e compra.
 * Seção 4: crédito de franqueado, comissão de vendedor, transferência saindo da gerência (não aceita data, então
 *          nada muda nela) e estorno de recebimento em dinheiro (`occurred_on`).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📆 M274: Módulo 39 (Empório): o saldo no dia do pagamento\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const semNbsp = (s: unknown) => String(s ?? "").replace(/\u00a0/g, " ");

const HOJE = diaIsoEmBrasilia(new Date());
/** O dia de Brasília a `n` dias de hoje (negativo é passado). */
const D = (n: number) => somarDiasCalendario(HOJE, n);
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
// Q662 (C20): o ano aparece só quando o dia é de outro ano.
const ddmm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}${dia.slice(0, 4) === HOJE.slice(0, 4) ? "" : `/${dia.slice(0, 4)}`}`;

async function chamar(tok: string, rota: () => Promise<Dado>, url: string, corpo: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

/** Um caso que quebra não esconde os outros. */
async function rodar(nome: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    check(`o caso "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 4).join(" | ") : String(e));
  }
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    compras: () => import("@/app/api/v1/emporio/purchases/route"),
    franqueado: () => import("@/app/api/v1/emporio/franchisees/[id]/payments/route"),
    vendedor: () => import("@/app/api/v1/emporio/sellers/[id]/payments/route"),
    transferir: () => import("@/app/api/v1/emporio/cash/transfers/route"),
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    estornar: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
  };

  try {
    // ------------------------------------------------------------------ o mundo
    const t = await prisma.tenant.create({
      data: { name: `M274 ${stamp}`, document: `M274${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M274 ${stamp}` } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, payment_approval_limit: null },
      update: { payment_approval_limit: null },
    });

    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M274 ${suf}`, email: `m274-${suf}-${stamp}@teste.local`, password_hash: hash, ...extra } });
    const donoU = await mkU("dono", { role: "OWNER" });
    const gestorU = await mkU("gestor", { role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] });
    const dono = { id: donoU.id as string, role: "OWNER" as const };
    const token = async (email: string) =>
      String(
        ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
        }))).json()) as Dado)?.data?.access_token ?? "",
      );
    const tok = await token(donoU.email);
    const tokGestor = await token(gestorU.email);

    type Loja = { id: string; nome: string; reg: string };
    let nLoja = 0;
    const mkLoja = async (): Promise<Loja> => {
      nLoja += 1;
      const l = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja ${nLoja} M274`, company_id: empresa.id } });
      const reg = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: l.id, number: 1 } });
      await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorU.id, establishment_id: l.id } });
      return { id: l.id as string, nome: l.name as string, reg: reg.id as string };
    };

    type Linha = [direction: "entrada" | "saida", reais: number, quando: Date];
    const plantar = async (lugar: Dado, linhas: Linha[]) => {
      for (const [direction, amount, occurred_at] of linhas) {
        await P.cashMovement.create({ data: { tenant_id: t.id, ...lugar, direction, amount, origin: "implantacao", occurred_at } });
      }
    };
    /** Loja nova com estas linhas no dinheiro da gerência. */
    const comGerencia = async (linhas: Linha[]) => {
      const loja = await mkLoja();
      await plantar({ manager_establishment_id: loja.id }, linhas);
      return loja;
    };
    /** Loja nova com o caixa aberto e estas linhas na gaveta. */
    const comGaveta = async (linhas: Linha[]) => {
      const loja = await mkLoja();
      const turno = await abrirTurnoDeTeste(db, dono, loja.id);
      await plantar({ establishment_id: loja.id, cash_register_id: loja.reg, cash_session_id: turno.id }, linhas);
      return loja;
    };
    /** O cenário da 1a: R$ 100,00 em D-5 e R$ 400,00 em D-2. */
    const cenarioA = (): Linha[] => [["entrada", 100, meioDia(D(-5))], ["entrada", 400, meioDia(D(-2))]];
    /** O cenário da 1b: 300 em D-5, sai 250 em D-3, entram 400 em D-1. */
    const cenarioB = (): Linha[] => [["entrada", 300, meioDia(D(-5))], ["saida", 250, meioDia(D(-3))], ["entrada", 400, meioDia(D(-1))]];

    const centro = await centroDeDespesaDeTeste(db);
    let nTitulo = 0;
    const titulo = async (valor: number, loja: Loja) => {
      nTitulo += 1;
      const r = await Dp.criarContaAvulsaAction(db, dono, {
        cost_center_id: centro, establishment_id: loja.id, description: `M274 conta ${nTitulo} ${stamp}`, amount: valor, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
      });
      if (!r.ok) throw new Error(`titulo: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const status = async (entryId: string) => (await prisma.financialEntry.findUnique({ where: { id: entryId } }))?.status;
    const baixas = (entryId: string) => prisma.financialPayment.count({ where: { entry_id: entryId } });
    const gerencia = (loja: Loja) => Cx.saldoDaGerencia(db, loja.id);
    const gaveta = (loja: Loja) => Cx.saldoDaGaveta(db, loja.id);

    const recusaPorSaldo = (nome: string, r: Resp) =>
      check(`${nome}: 409 INSUFFICIENT_CASH`, r.status === 409 && r.corpo?.error?.code === "INSUFFICIENT_CASH", `${r.status} ${j(r.corpo)}`);
    const diz = (nome: string, r: Resp, frase: string) =>
      check(`${nome}: a frase diz "${frase}"`, semNbsp(r.corpo?.error?.message).includes(frase), j(r.corpo?.error?.message ?? r.corpo));

    // ------------------------------------------------------------------ Seção 1
    console.log("1. piorSaldoDesde, chamada direto");
    const pior = (loja: Loja, desde: Date) => Cx.piorSaldoDesde(db, { manager_establishment_id: loja.id }, desde);
    const igual = async (nome: string, loja: Loja, desde: Date, saldoCent: number, dia: string | null) => {
      const r = await pior(loja, desde);
      check(`${nome}: { saldoCent: ${saldoCent}, dia: ${dia} }`, r.saldoCent === saldoCent && r.dia === dia, j(r));
    };

    await rodar("1a e 1c", async () => {
      const loja = await comGerencia(cenarioA());
      await igual("a. desde D-5", loja, meioDia(D(-5)), 10000, D(-5));
      await igual("a. desde D-2", loja, meioDia(D(-2)), 50000, null);
      await igual("o primeiro dia do intervalo conta mesmo sem movimento nele (desde D-4)", loja, meioDia(D(-4)), 10000, D(-4));
      await igual("desde as 23h30 de Brasília de D-5 ainda é o dia D-5", loja, new Date(`${D(-4)}T02:30:00.000Z`), 10000, D(-5));
      await igual("c. desde amanhã: o total, sem dia", loja, meioDia(D(1)), 50000, null);
    });
    await rodar("1b", async () => {
      const loja = await comGerencia(cenarioB());
      await igual("b. o pior fim de dia é o primeiro dos menores (D-3)", loja, meioDia(D(-5)), 5000, D(-3));
    });
    await rodar("1 virada do dia", async () => {
      // A saída das 23h30 de Brasília de D-4 já é D-3 em UTC.
      const loja = await comGerencia([["entrada", 100, meioDia(D(-5))], ["saida", 80, new Date(`${D(-3)}T02:30:00.000Z`)], ["entrada", 200, meioDia(D(-2))]]);
      await igual("a saída das 23h30 de D-4 pesa no fim de D-4, dia de Brasília", loja, meioDia(D(-5)), 2000, D(-4));
    });
    await rodar("1 ano na frase", async () => {
      const passado = Number(HOJE.slice(0, 4)) - 1;
      const outro = semNbsp(Cx.haviaNoDia(`${passado}-12-30`, 15000));
      check("C20: dia de outro ano leva o ano na frase", outro === `Em 30/12/${passado} havia R$ 150,00`, j(outro));
      const deste = semNbsp(Cx.haviaNoDia(HOJE, 15000));
      check("C20: dia do ano corrente sai sem o ano", deste === `Em ${HOJE.slice(8, 10)}/${HOJE.slice(5, 7)} havia R$ 150,00`, j(deste));
    });
    await rodar("1d", async () => {
      const loja = await mkLoja();
      await igual("d. lugar sem movimento", loja, meioDia(D(-5)), 0, null);
    });

    // ------------------------------------------------------------------ Seção 2
    console.log("\n2. pagar contas pela gerência, pela rota");
    const pagarGerencia = (loja: Loja, entryId: string, paid_at?: string) =>
      chamar(tokGestor, R.pagar, "emporio/payables/pay", { entry_ids: [entryId], from: { manager_establishment_id: loja.id }, ...(paid_at ? { paid_at } : {}) });
    const nadaPago = async (nome: string, entryId: string, saldo: Promise<number>, esperadoCent: number) => {
      const s = await saldo;
      check(`${nome}: a conta continua aberta e o saldo não muda`, (await status(entryId)) === "pending" && (await baixas(entryId)) === 0 && s === esperadoCent, `${await status(entryId)} ${s}`);
    };

    await rodar("2a e 2b", async () => {
      const loja = await comGerencia(cenarioA());
      const c = await titulo(200, loja);
      const r = await pagarGerencia(loja, c, meioDia(D(-5)).toISOString());
      recusaPorSaldo("a. pagar R$ 200 com data de D-5", r);
      diz("a", r, `Em ${ddmm(D(-5))} havia R$ 100,00 com a gerência da ${loja.nome}, e as contas somam R$ 200,00.`);
      await nadaPago("a", c, gerencia(loja), 50000);
      const c2 = await titulo(200, loja);
      const ok = await pagarGerencia(loja, c2, meioDia(D(-2)).toISOString());
      check("b. o mesmo pagamento com data de D-2 passa (201)", ok.status === 201, `${ok.status} ${j(ok.corpo)}`);
      check("b. e o saldo da gerência vai a R$ 300", (await gerencia(loja)) === 30000, String(await gerencia(loja)));
    });
    await rodar("2c", async () => {
      const loja = await comGerencia(cenarioB());
      const c = await titulo(200, loja);
      const r = await pagarGerencia(loja, c, meioDia(D(-5)).toISOString());
      recusaPorSaldo("c. o dinheiro de D-5 foi gasto em D-3", r);
      diz("c", r, `Em ${ddmm(D(-3))} havia R$ 50,00 com a gerência da ${loja.nome}, e as contas somam R$ 200,00.`);
      await nadaPago("c", c, gerencia(loja), 45000);
    });
    await rodar("2d", async () => {
      const loja = await comGerencia(cenarioA());
      const c = await titulo(600, loja);
      const r = await pagarGerencia(loja, c);
      recusaPorSaldo("d. sem data, valor acima do total", r);
      const msg = semNbsp(r.corpo?.error?.message);
      check(
        "d. a frase é a de hoje, sem citar dia",
        msg === `Saldo insuficiente com a gerência da ${loja.nome}: há R$ 500,00 e as contas somam R$ 600,00.` && !msg.includes("Em "),
        j(msg),
      );
      await nadaPago("d", c, gerencia(loja), 50000);
    });
    await rodar("2e", async () => {
      const loja = await comGerencia([["entrada", 300, new Date()]]);
      const c = await titulo(200, loja);
      // 00:00:01 de Brasília de hoje: antes, no relógio, de o dinheiro entrar.
      const r = await pagarGerencia(loja, c, `${HOJE}T03:00:01.000Z`);
      check("e. pagar com data de hoje, antes da hora da entrada, passa (vale o fim do dia)", r.status === 201, `${r.status} ${j(r.corpo)}`);
      check("e. o saldo vai a R$ 100", (await gerencia(loja)) === 10000, String(await gerencia(loja)));
    });

    // ------------------------------------------------------------------ Seção 3
    console.log("\n3. pela gaveta, com o caixa aberto");
    const daGaveta = (loja: Loja) => ({ establishment_id: loja.id, cash_register_id: loja.reg });
    const pagarGaveta = (loja: Loja, entryId: string, paid_at: string) =>
      chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [entryId], from: { establishment_id: loja.id }, cash_register_id: loja.reg, paid_at });

    await rodar("3a", async () => {
      const loja = await comGaveta(cenarioA());
      const c = await titulo(200, loja);
      const r = await pagarGaveta(loja, c, meioDia(D(-5)).toISOString());
      recusaPorSaldo("a. pagar conta pela gaveta com data de D-5", r);
      diz("a", r, `Em ${ddmm(D(-5))} havia R$ 100,00 na gaveta, e as contas somam R$ 200,00.`);
      await nadaPago("a", c, gaveta(loja), 50000);
      const c2 = await titulo(200, loja);
      const ok = await pagarGaveta(loja, c2, meioDia(D(-2)).toISOString());
      check("com data de D-2 a gaveta paga (201) e vai a R$ 300", ok.status === 201 && (await gaveta(loja)) === 30000, `${ok.status} ${j(ok.corpo)} ${await gaveta(loja)}`);
    });

    const forn = await P.emporioSupplier.create({ data: { tenant_id: t.id, name: `Forn M274 ${stamp}`, kind: "externo" } });
    const cat = await db.productCategory.create({ data: scoped({ name: "M274 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M274 Sal ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);

    await rodar("3b", async () => {
      const loja = await comGaveta(cenarioA());
      const corpo = (quando: string, chave: string) => ({
        operation_key: chave,
        establishment_id: loja.id,
        supplier_id: forn.id,
        purchased_at: quando,
        received: true,
        items: [{ emporio_product_id: prod.data.id, quantity: 1, item_total: 200 }],
        payment: { kind: "a_vista", paid_from: daGaveta(loja) },
      });
      const compras = () => P.emporioPurchase.count({ where: { tenant_id: t.id, establishment_id: loja.id } });
      const r = await chamar(tok, R.compras, "emporio/purchases", corpo(D(-5), `m274-compra-a-${stamp}`));
      recusaPorSaldo("b. compra paga pela gaveta em D-5", r);
      diz("b", r, `Em ${ddmm(D(-5))} havia R$ 100,00 na gaveta, e a parte paga da compra é R$ 200,00.`);
      check("b. nada foi gravado", (await compras()) === 0 && (await gaveta(loja)) === 50000, `${await compras()} ${await gaveta(loja)}`);
      const ok = await chamar(tok, R.compras, "emporio/purchases", corpo(D(-2), `m274-compra-b-${stamp}`));
      check("a mesma compra em D-2 passa (201) e a gaveta vai a R$ 300", ok.status === 201 && (await gaveta(loja)) === 30000, `${ok.status} ${j(ok.corpo).slice(0, 300)} ${await gaveta(loja)}`);
    });

    // ------------------------------------------------------------------ Seção 4
    console.log("\n4. franqueado, vendedor, transferência e estorno de recebimento");
    let nVenda = 0;
    const venda = (loja: Loja, extra: Dado) => {
      nVenda += 1;
      return P.emporioSale.create({
        data: { tenant_id: t.id, establishment_id: loja.id, operation_key: `m274-venda-${stamp}-${nVenda}`, number: 9000 + nVenda, sold_at: meioDia(D(-10)), net_amount: 1000, ...extra },
      });
    };

    await rodar("4a", async () => {
      const loja = await comGaveta(cenarioA());
      const f = await P.emporioFranchisee.create({ data: { tenant_id: t.id, name: `M274 Franqueado ${stamp}`, phone: "11988887777" } });
      await venda(loja, { franchisee_id: f.id, franchisee_credit: 300 });
      const pagar = (quando: string, chave: string) =>
        chamar(tok, R.franqueado, `emporio/franchisees/${f.id}/payments`, { operation_key: chave, amount: 200, paid_at: quando, paid_from: daGaveta(loja) }, f.id);
      const pagos = () => P.emporioFranchiseePayment.count({ where: { franchisee_id: f.id } });
      const r = await pagar(meioDia(D(-5)).toISOString(), `m274-fr-a-${stamp}`);
      recusaPorSaldo("a. crédito de franqueado pela gaveta em D-5", r);
      diz("a", r, `Em ${ddmm(D(-5))} havia R$ 100,00 na gaveta, e o pagamento é R$ 200,00.`);
      check("a. nada foi gravado", (await pagos()) === 0 && (await gaveta(loja)) === 50000, `${await pagos()} ${await gaveta(loja)}`);
      const ok = await pagar(meioDia(D(-2)).toISOString(), `m274-fr-b-${stamp}`);
      check("o mesmo crédito em D-2 passa (201)", ok.status === 201 && (await gaveta(loja)) === 30000, `${ok.status} ${j(ok.corpo).slice(0, 300)} ${await gaveta(loja)}`);
    });

    await rodar("4b", async () => {
      const loja = await comGaveta(cenarioA());
      const s = await P.emporioSeller.create({ data: { tenant_id: t.id, name: `M274 Vendedor ${stamp}` } });
      await venda(loja, { seller_id: s.id, seller_commission_pct: 30, seller_commission: 300 });
      const pagar = (quando: string, chave: string) =>
        chamar(tok, R.vendedor, `emporio/sellers/${s.id}/payments`, { operation_key: chave, amount: 200, paid_at: quando, paid_from: daGaveta(loja) }, s.id);
      const pagos = () => P.emporioSellerPayment.count({ where: { seller_id: s.id } });
      const r = await pagar(meioDia(D(-5)).toISOString(), `m274-ve-a-${stamp}`);
      recusaPorSaldo("b. comissão de vendedor pela gaveta em D-5", r);
      diz("b", r, `Em ${ddmm(D(-5))} havia R$ 100,00 na gaveta, e o pagamento é R$ 200,00.`);
      check("b. nada foi gravado", (await pagos()) === 0 && (await gaveta(loja)) === 50000, `${await pagos()} ${await gaveta(loja)}`);
      const ok = await pagar(meioDia(D(-2)).toISOString(), `m274-ve-b-${stamp}`);
      check("a mesma comissão em D-2 passa (201)", ok.status === 201 && (await gaveta(loja)) === 30000, `${ok.status} ${j(ok.corpo).slice(0, 300)} ${await gaveta(loja)}`);
    });

    // 4c: a transferência não recebe data, ela grava sempre agora (Q589 a deixa de fora). O que se prova aqui é
    // que dias passados menores não recusam nada, e que a recusa pelo total segue sem citar dia.
    await rodar("4c", async () => {
      const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Conta M274 ${stamp}`, bank: "Banco M274" } });
      const loja = await comGerencia(cenarioA());
      const transferir = (amount: number, chave: string) =>
        chamar(tok, R.transferir, "emporio/cash/transfers", { operation_key: chave, from: { manager_establishment_id: loja.id }, to: { bank_account_id: conta.id }, amount });
      const acima = await transferir(600, `m274-tr-a-${stamp}`);
      recusaPorSaldo("c. transferência acima do total da gerência", acima);
      const msg = semNbsp(acima.corpo?.error?.message);
      check("c. sem dia no passado, a frase não cita dia", msg.length > 0 && !msg.includes("Em "), j(msg));
      const ok = await transferir(200, `m274-tr-b-${stamp}`);
      check("c. transferir hoje R$ 200 passa (201), apesar de D-5 só ter R$ 100", ok.status === 201 && (await gerencia(loja)) === 30000, `${ok.status} ${j(ok.corpo).slice(0, 300)} ${await gerencia(loja)}`);
    });

    await rodar("4d", async () => {
      const loja = await comGaveta([]);
      const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M274 Fiado ${stamp}` } });
      const v = await venda(loja, { customer_id: cliente.id, net_amount: 200 });
      const entry = await prisma.financialEntry.create({
        data: {
          tenant_id: t.id, entry_type: "income", category: "Vendas do Empório", amount: 200, related_module: "emporio",
          related_id: v.id, status: "pending", establishment_id: loja.id, emporio_customer_id: cliente.id,
        },
      });
      const rec = await chamar(tok, R.receber, "emporio/receivables/receive", {
        operation_key: `m274-rec-${stamp}`, customer_id: cliente.id, establishment_id: loja.id, amount: 200, kind: "dinheiro",
        cash_register_id: loja.reg,
      });
      const baixaId = String(rec.corpo?.data?.parts?.[0]?.financial_payment_id);
      const entrou = await prisma.cashMovement.findFirst({ where: { tenant_id: t.id, financial_payment_id: baixaId } });
      check(
        "d. o recebimento de R$ 200 em dinheiro entra na gaveta",
        rec.status === 201 && entrou?.cash_register_id === loja.reg,
        `${rec.status} ${j(rec.corpo).slice(0, 300)}`,
      );
      // Dinheiro na gaveta só se recebe com a data de hoje: a baixa nasce pela rota e é recuada para D-5 no banco.
      await prisma.cashMovement.updateMany({ where: { tenant_id: t.id, financial_payment_id: baixaId }, data: { occurred_at: meioDia(D(-5)) } });
      await prisma.financialPayment.update({ where: { id: baixaId }, data: { paid_at: meioDia(D(-5)) } });
      await prisma.emporioSettlement.update({ where: { id: String(rec.corpo?.data?.settlement_id) }, data: { occurred_at: meioDia(D(-5)) } });
      await plantar({ establishment_id: loja.id, cash_register_id: loja.reg }, [["saida", 150, meioDia(D(-3))], ["entrada", 400, meioDia(D(-1))]]);
      check("d. o cenário do estorno parte de R$ 450 na gaveta", (await gaveta(loja)) === 45000, String(await gaveta(loja)));

      const estornar = (occurred_on: string, chave: string) =>
        chamar(tok, R.estornar, `emporio/payments/${baixaId}/reverse`, { operation_key: chave, reason: "Recebimento lançado errado", occurred_on }, baixaId);
      const estornos = () => prisma.financialPayment.count({ where: { reverses_payment_id: baixaId } });
      const r = await estornar(D(-4), `m274-est-a-${stamp}`);
      recusaPorSaldo("d. estornar em D-4, com o dinheiro gasto em D-3", r);
      diz("d", r, `Em ${ddmm(D(-3))} havia R$ 50,00 na gaveta, e o estorno tira R$ 200,00.`);
      const original = await prisma.financialPayment.findUnique({ where: { id: baixaId } });
      check(
        "d. nada gravado: a baixa segue sem estorno e a gaveta em R$ 450",
        (await estornos()) === 0 && original?.reversed_at === null && (await status(entry.id)) === "paid" && (await gaveta(loja)) === 45000,
        `${await estornos()} ${j(original?.reversed_at)} ${await status(entry.id)} ${await gaveta(loja)}`,
      );
      const ok = await estornar(D(-1), `m274-est-b-${stamp}`);
      check("d. o mesmo estorno em D-1 passa (201)", ok.status === 201, `${ok.status} ${j(ok.corpo).slice(0, 300)}`);
      check("d. e a gaveta vai a R$ 250", (await gaveta(loja)) === 25000 && (await estornos()) === 1, `${await gaveta(loja)} ${await estornos()}`);
    });
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.warn("limpeza:", e instanceof Error ? e.message.slice(0, 300) : e));
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M274: tudo certo" : `\n❌ M274: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
