import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M297: Módulo 39 (Meu Empório), reunião de 29/12 (Q695): a sangria e o malote entram na hora,
 * salvo na loja que pede confirmação. Escrita da spec e do plano (D3, D4, D6).
 *
 *   npx tsx scripts/m297-emporio-sangria-na-hora.test.ts
 *
 * a: gerência. b: conta. c: malote. d: chave ligada. e: a entrega antiga aguardando.
 * f: duas sangrias em paralelo. g: a chave pelo PATCH da loja. h: a mesma operation_key.
 * "(controle)" marca o que já vale hoje e tem de continuar valendo.
 */

import { limparMundo, montarMundo, type AtorDeTeste } from "./_maquina-de-teste";

let falhas = 0;
let falhasNaSecao = 0;
let feitasNaSecao = 0;
const placar: string[] = [];
function check(nome: string, cond: boolean, detalhe?: unknown) {
  feitasNaSecao += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    falhasNaSecao += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 500)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resposta = { status: number; data: Dado; error: Dado };

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  falhasNaSecao = 0;
  feitasNaSecao = 0;
  let quebrou = false;
  try {
    await fn();
  } catch (e) {
    quebrou = true;
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 6).join(" | ") : String(e));
  }
  placar.push(`${nome}: ${feitasNaSecao - falhasNaSecao}/${feitasNaSecao}${quebrou ? " (interrompida)" : ""}`);
}

const ROTA = "@/app/api/v1/emporio";

async function main() {
  console.log("💵 M297: Meu Empório, reunião de 29/12: a sangria e o malote na hora");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Tu = (await import("@/lib/actions/emporio-turno")) as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { emitirCookieTenant } = await import("./_sessao-cookie");
  const { withCookie } = await import("./_escopo-de-requisicao");
  const { papelFinanceiro } = await import("./_emporio-papel");

  const tenants: string[] = [];
  const stamp = Date.now().toString(36);
  let seq = 0;
  const k = (p: string) => `m297-${stamp}-${p}-${(seq += 1)}`;

  try {
    const A = await montarMundo("M297");
    tenants.push(A.tenantId);
    const { db, owner, L1, L2, gestor } = A;
    const finUser = await P.user.create({
      data: { tenant_id: A.tenantId, name: "M297 financeiro", email: `m297-fin-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...papelFinanceiro() },
    });
    const fin: AtorDeTeste = { id: finUser.id, role: "OPERADOR" };
    const companyId = (await P.establishment.findUnique({ where: { id: L1 } })).company_id as string;
    const conta = await P.bankAccount.create({ data: { tenant_id: A.tenantId, company_id: companyId, name: "M297 Conta", bank: "Banco M297" } });

    const caixaDe = async (loja: string) => (await db.cashRegister.findFirst({ where: { establishment_id: loja, number: 1 } })).id as string;
    const R1 = await caixaDe(L1);
    const R2 = await caixaDe(L2);
    for (const id of [R1, R2]) {
      const r = await Cx.saldoInicialCaixaAction(db, owner, { cash_register_id: id, amount: 1000 });
      if (!r.ok) throw new Error(`saldo inicial: ${JSON.stringify(r)}`);
    }
    const T1 = (await abrirTurnoDeTeste(db, owner, L1)).id;
    const T2 = (await abrirTurnoDeTeste(db, owner, L2)).id;

    const gaveta = (r: string) => Cx.saldoDoCaixa(db, r) as Promise<number>;
    const gerencia = (loja: string) => Cx.saldoDaGerencia(db, loja) as Promise<number>;
    const contaSaldo = async () => ((await Cx.saldosDasContas(db)) as Map<string, number>).get(conta.id) ?? 0;
    const entradasDe = (handoverId: string) =>
      db.cashMovement.findMany({ where: { cash_handover_id: handoverId, direction: "entrada" } }) as Promise<Dado[]>;
    const linha = (id: string) => db.cashHandover.findFirst({ where: { id } }) as Promise<Dado>;
    const chave = (loja: string, ligada: boolean) =>
      P.establishment.update({ where: { id: loja }, data: { handover_confirmation_required: ligada } });

    const cookies = new Map<string, string>();
    async function cookieDe(ator: AtorDeTeste) {
      const guardado = cookies.get(ator.id);
      if (guardado) return guardado;
      const u = await P.user.findUnique({ where: { id: ator.id } });
      const c = await emitirCookieTenant(u.email);
      const header = `${c.nome}=${c.valor}`;
      cookies.set(ator.id, header);
      return header;
    }
    async function chamar(ator: AtorDeTeste, rota: string, metodo: string, url: string, corpo?: unknown, id?: string): Promise<Resposta> {
      const modulo = (await import(`${ROTA}/${rota}/route`)) as Dado;
      const request = new Request(`http://localhost/api/v1/emporio/${url}`, {
        method: metodo,
        ...(corpo === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }),
      });
      const cookie = await cookieDe(ator);
      const res = (await withCookie(cookie, () => modulo[metodo](request, { params: Promise.resolve({ id: id ?? "" }) }))) as Response;
      const json = await res.json().catch(() => ({}));
      return { status: res.status, data: json.data, error: json.error };
    }
    const pendentes = async (loja: string) => {
      const r = await chamar(owner, "cash/handovers", "GET", `cash/handovers?establishment_id=${loja}&status=pending`);
      if (r.status !== 200) throw new Error(`pendentes: ${r.status} ${JSON.stringify(r.error)}`);
      return (r.data as Dado[]).map((e) => e.id as string);
    };

    // ============================================================ a
    await rodar("a. chave desligada: sangria para a gerência", async () => {
      const g0 = await gaveta(R1);
      const ger0 = await gerencia(L1);
      const r = await Tu.sangriaAction(db, owner, T1, { operation_key: k("a"), amount: 100 });
      check("a sangria grava", r.ok === true, r);
      check('vem status "confirmed"', r.data?.status === "confirmed", r.data);
      check("vem auto_confirmed true", r.data?.auto_confirmed === true, r.data);
      check("vem session_open true", r.data?.session_open === true, r.data);
      check("o valor recebido é o enviado, com diferença zero", r.data?.received_amount === 100 && r.data?.difference === 0, r.data);
      check("quem confirma é quem fez, na hora", r.data?.confirmed_by_user_id === owner.id && !!r.data?.confirmed_at, r.data);
      const h = await linha(r.data?.id);
      check("a entrega não guarda confirm_operation_key", !!h?.confirmed_at && h.confirm_operation_key === null, h);
      check("(controle) a gaveta cai 100", (await gaveta(R1)) === g0 - 10000);
      check("o saldo com a gerência sobe 100", (await gerencia(L1)) === ger0 + 10000, [ger0, await gerencia(L1)]);
      const ent = await entradasDe(r.data?.id);
      check(
        "a entrada é a da confirmação de hoje: gerência da loja, origem entrega_gerencia",
        ent.length === 1 && ent[0].origin === "entrega_gerencia" && ent[0].manager_establishment_id === L1 && ent[0].bank_account_id === null,
        ent,
      );
      check("nada dela em handovers?status=pending", !(await pendentes(L1)).includes(r.data?.id));
      const h1 = await db.emporioAuditLog.findFirst({ where: { action: "caixa.sangria", target_id: r.data?.id } });
      check('o Histórico termina em ", que entrou na hora"', !!h1 && h1.summary.endsWith(", que entrou na hora"), h1?.summary);
    });

    // ============================================================ b
    await rodar("b. chave desligada: sangria para uma conta", async () => {
      const c0 = await contaSaldo();
      const ger0 = await gerencia(L1);
      const r = await Tu.sangriaAction(db, owner, T1, { operation_key: k("b"), amount: 50, bank_account_id: conta.id });
      check('vem confirmada, com o destino', r.ok && r.data.status === "confirmed" && r.data.bank_account_id === conta.id && r.data.auto_confirmed === true, r);
      check("o saldo da conta sobe 50", (await contaSaldo()) === c0 + 5000, [c0, await contaSaldo()]);
      check("(controle) a gerência não muda", (await gerencia(L1)) === ger0);
      const ent = await entradasDe(r.data?.id);
      check("a entrada é origem sangria, só na conta", ent.length === 1 && ent[0].origin === "sangria" && ent[0].bank_account_id === conta.id && ent[0].manager_establishment_id === null && ent[0].establishment_id === null, ent);
    });

    // ============================================================ h
    await rodar("h. a mesma operation_key", async () => {
      const chaveRep = k("rep");
      const ger0 = await gerencia(L1);
      const g0 = await gaveta(R1);
      const r1 = await Tu.sangriaAction(db, owner, T1, { operation_key: chaveRep, amount: 15 });
      const r2 = await Tu.sangriaAction(db, owner, T1, { operation_key: chaveRep, amount: 15 });
      check("(controle) devolve a mesma entrega com replayed true", r1.ok && r2.ok && r2.data.id === r1.data.id && r2.data.replayed === true, [r1, r2]);
      check('a repetição diz "confirmed"', r2.data?.status === "confirmed" && r2.data?.auto_confirmed === true, r2.data);
      check("uma entrada só no destino", (await entradasDe(r1.data?.id)).length === 1, await entradasDe(r1.data?.id));
      check("a gerência sobe 15 uma vez e a gaveta cai 15 uma vez", (await gerencia(L1)) === ger0 + 1500 && (await gaveta(R1)) === g0 - 1500, [ger0, await gerencia(L1)]);
    });

    // ============================================================ f
    await rodar("f. duas sangrias em paralelo com saldo para uma", async () => {
      const saldo = await gaveta(R1);
      const valor = Math.floor(saldo * 0.6) / 100;
      const ger0 = await gerencia(L1);
      const [p1, p2] = await Promise.all([
        Tu.sangriaAction(db, owner, T1, { operation_key: k("par1"), amount: valor }),
        Tu.sangriaAction(db, owner, T1, { operation_key: k("par2"), amount: valor }),
      ]);
      const oks = [p1, p2].filter((r: Dado) => r.ok);
      const nao = [p1, p2].filter((r: Dado) => !r.ok);
      check("(controle) uma entra e a outra recebe INSUFFICIENT_CASH", oks.length === 1 && nao.length === 1 && nao[0].code === "INSUFFICIENT_CASH" && nao[0].status === 409, [p1, p2]);
      check("a gerência sobe uma vez só, no valor de uma", (await gerencia(L1)) === ger0 + Math.round(valor * 100), [ger0, await gerencia(L1), valor]);
      check("(controle) a gaveta cai uma vez só", (await gaveta(R1)) === saldo - Math.round(valor * 100));
    });

    // ============================================================ c
    await rodar("c. chave desligada: o malote do fechamento", async () => {
      const ger0 = await gerencia(L1);
      const saldo = await gaveta(R1);
      const enc = await Tu.encerrarTurnoAction(db, owner, T1, { operation_key: k("enc"), counted: saldo / 100, malote_amount: 20 });
      check("(controle) o turno encerra com malote de 20", enc.ok === true, enc);
      const h = await db.cashHandover.findFirst({ where: { cash_session_id: T1, kind: "malote" } });
      check("o malote vem confirmado, sem diferença e sem confirm_operation_key", !!h?.confirmed_at && Number(h.received_amount) === 20 && Number(h.difference) === 0 && h.confirmed_by_user_id === owner.id && h.confirm_operation_key === null, h);
      check("a gerência sobe 20", (await gerencia(L1)) === ger0 + 2000, [ger0, await gerencia(L1)]);
      const ent = await entradasDe(h?.id ?? "x");
      check("uma entrada só, na gerência, origem entrega_gerencia", ent.length === 1 && ent[0].origin === "entrega_gerencia" && ent[0].manager_establishment_id === L1, ent);
      check("o malote não está em handovers?status=pending", !(await pendentes(L1)).includes(h?.id));
      const hm = await db.emporioAuditLog.findFirst({ where: { action: "caixa.encerrar", target_id: { in: [T1, h?.id ?? "x"] } } });
      check('o Histórico do malote termina em ", que entrou na hora"', !!hm && hm.summary.endsWith(", que entrou na hora"), hm?.summary);
      const confirmadas = await Tu.listarEntregasAction(db, owner, { establishment_id: L1, status: "confirmed" });
      const doTurno = ((confirmadas.data?.linhas ?? []) as Dado[]).filter((e) => e.cash_session_id === T1);
      check("turno encerrado: toda entrega dele diz session_open false", doTurno.some((e) => e.id === h?.id) && doTurno.every((e) => e.session_open === false), doTurno.map((e) => [e.kind, e.session_open]));
    });

    // ============================================================ d
    await rodar("d. chave ligada: aguarda como hoje", async () => {
      await chave(L2, true);
      const ger0 = await gerencia(L2);
      const s = await Tu.sangriaAction(db, owner, T2, { operation_key: k("d"), amount: 30 });
      check('(controle) a sangria vem "pending"', s.ok && s.data.status === "pending" && !s.data.confirmed_at, s);
      check("auto_confirmed false", s.data?.auto_confirmed === false, s.data);
      check("(controle) a gerência não muda", (await gerencia(L2)) === ger0);
      check("(controle) aparece em pending", (await pendentes(L2)).includes(s.data?.id));
      const c = await Tu.confirmarEntregaAction(db, owner, s.data?.id, { operation_key: k("dc"), received_amount: 30 });
      check("(controle) a confirmação funciona e a gerência sobe 30", c.ok && (await gerencia(L2)) === ger0 + 3000, c);
      check("a confirmada por alguém diz auto_confirmed false", c.data?.auto_confirmed === false, c.data);
      const h1 = await db.emporioAuditLog.findFirst({ where: { action: "caixa.sangria", target_id: s.data?.id } });
      check('(controle) o Histórico dela não diz "entrou na hora"', !!h1 && !h1.summary.includes("entrou na hora"), h1?.summary);

      const saldo = await gaveta(R2);
      const enc = await Tu.encerrarTurnoAction(db, owner, T2, { operation_key: k("enc2"), counted: saldo / 100, malote_amount: 25 });
      const m = await db.cashHandover.findFirst({ where: { cash_session_id: T2, kind: "malote" } });
      check("(controle) o malote vem aguardando", enc.ok && !!m && m.confirmed_at === null, [enc, m]);
      const ger1 = await gerencia(L2);
      const cm = await Tu.confirmarEntregaAction(db, owner, m?.id, { operation_key: k("dm"), received_amount: 25 });
      check("(controle) confirmado o malote, a gerência sobe 25", cm.ok && ger1 === ger0 + 3000 && (await gerencia(L2)) === ger1 + 2500, cm);
    });

    // ============================================================ e
    await rodar("e. a entrega antiga aguardando, com a chave já desligada", async () => {
      await chave(L2, true);
      const T3 = (await abrirTurnoDeTeste(db, owner, L2)).id;
      await db.cashMovement.create({
        data: { tenant_id: A.tenantId, establishment_id: L2, cash_register_id: R2, cash_session_id: T3, direction: "entrada", origin: "implantacao", amount: 200, occurred_at: new Date() },
      });
      const antiga = await Tu.sangriaAction(db, owner, T3, { operation_key: k("e"), amount: 40 });
      check("(controle) criada com a chave ligada, aguarda", antiga.ok && antiga.data.status === "pending", antiga);
      await chave(L2, false);
      check("(controle) desligada a chave, continua pendente", (await pendentes(L2)).includes(antiga.data?.id) && (await linha(antiga.data?.id)).confirmed_at === null);
      const ger0 = await gerencia(L2);
      const nova = await Tu.sangriaAction(db, owner, T3, { operation_key: k("e2"), amount: 10 });
      check("a sangria nova da mesma loja já entra na hora", nova.data?.status === "confirmed" && (await gerencia(L2)) === ger0 + 1000, nova);
      const c = await Tu.confirmarEntregaAction(db, owner, antiga.data?.id, { operation_key: k("ec"), received_amount: 40 });
      check("(controle) a antiga é confirmada com o valor certo", c.ok && c.data.received_amount === 40 && c.data.difference === 0, c);
      const daAntiga = await entradasDe(antiga.data?.id);
      check("(controle) e a gerência sobe os 40 uma vez", daAntiga.length === 1 && Number(daAntiga[0].amount) === 40 && daAntiga[0].manager_establishment_id === L2, daAntiga);
      check("a antiga confirmada diz auto_confirmed false", c.data?.auto_confirmed === false, c.data);
    });

    // ============================================================ g
    await rodar("g. a chave no cadastro da loja", async () => {
      await chave(L1, false);
      const ver = () => chamar(owner, "establishments/[id]", "GET", `establishments/${L1}`, undefined, L1);
      const patch = (ator: AtorDeTeste, corpo: unknown) => chamar(ator, "establishments/[id]", "PATCH", `establishments/${L1}`, corpo, L1);
      const gravada = async () => (await P.establishment.findUnique({ where: { id: L1 } })).handover_confirmation_required as boolean;
      const hist = () => db.emporioAuditLog.count({ where: { action: "estabelecimento.editar", target_id: L1 } }) as Promise<number>;

      const v0 = await ver();
      check("a view da loja devolve handover_confirmation_required false", v0.status === 200 && v0.data.handover_confirmation_required === false, v0);
      const h0 = await hist();
      const liga = await patch(gestor, { handover_confirmation_required: true });
      check("o Gestor liga: 200 e a view diz true", liga.status === 200 && liga.data?.handover_confirmation_required === true, liga);
      check("gravou na loja", (await gravada()) === true);
      check("a diferença entra no Histórico de estabelecimento.editar", (await hist()) === h0 + 1, [h0, await hist()]);
      check("o GET passa a dizer true", (await ver()).data?.handover_confirmation_required === true);
      const nao = await patch(fin, { handover_confirmation_required: false });
      check("o Financeiro recebe 403", nao.status === 403, nao);
      check("e a chave fica ligada", (await gravada()) === true);
      const desliga = await patch(gestor, { handover_confirmation_required: false });
      check("o Gestor desliga: 200 e a view diz false", desliga.status === 200 && desliga.data?.handover_confirmation_required === false && (await gravada()) === false, desliga);

      const nova = await Cat.criarEstabelecimentoAction(db, owner, { name: `M297 Loja com chave ${stamp}`, handover_confirmation_required: true });
      check("loja criada com a chave ligada: a view diz true", nova.ok && nova.data.handover_confirmation_required === true, nova);
      const padrao = await Cat.criarEstabelecimentoAction(db, owner, { name: `M297 Loja sem chave ${stamp}` });
      check("loja criada sem dizer nada: a view diz false", padrao.ok && padrao.data.handover_confirmation_required === false, padrao);
    });
  } finally {
    for (const id of tenants) {
      await prisma.cashMovement.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.cashHandover.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await limparMundo(id);
    }
    await prisma.$disconnect();
  }

  console.log(`\nPlacar:\n  ${placar.join("\n  ")}`);
  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M297 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
