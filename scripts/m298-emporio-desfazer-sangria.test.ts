import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M298: Módulo 39 (Meu Empório), reunião de 29/12 (Q703): desfazer a sangria.
 * Escrita da spec e do plano (D5, D6, D7).
 *
 *   npx tsx scripts/m298-emporio-desfazer-sangria.test.ts
 *
 * a: gerência. b: conta. c: pendente. d: quem pode. e: recusas. f: duas vezes.
 * g: relatório do turno. h: Histórico. i: Meu Dia. j: a confirmada por quem recebeu.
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

const NAO_E_SANGRIA = "Só a sangria pode ser desfeita. O malote do fechamento não.";
const COM_DIFERENCA = "Esta sangria foi confirmada com valor diferente e não pode ser desfeita.";
const SEM_SALDO = "O dinheiro desta sangria já saiu do destino: não dá para desfazer.";
const CONCILIADA = "A entrada desta sangria na conta já foi conciliada com o extrato: desfaça a conciliação antes.";
const DESFEITA = "Esta sangria foi desfeita: não há o que confirmar.";

async function main() {
  console.log("↩️  M298: Meu Empório, reunião de 29/12: desfazer a sangria");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Tu = (await import("@/lib/actions/emporio-turno")) as Dado;
  const Rel = (await import("@/lib/actions/emporio-relatorio-turno")) as Dado;
  const { rotuloDaAcao } = await import("@/lib/emporio/historico");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { emitirCookieTenant } = await import("./_sessao-cookie");
  const { withCookie } = await import("./_escopo-de-requisicao");
  const { vincularTodas, TODAS_AS_CHAVES } = await import("./_emporio-papel");

  const tenants: string[] = [];
  const stamp = Date.now().toString(36);
  let seq = 0;
  const k = (p: string) => `m298-${stamp}-${p}-${(seq += 1)}`;
  const desfeitas: string[] = [];

  try {
    const A = await montarMundo("M298");
    tenants.push(A.tenantId);
    const { db, owner, L1, L2, gestor } = A;
    const vend = A.vendSemChave;
    async function vendedorNa(sufixo: string, loja: string): Promise<AtorDeTeste> {
      const u = await P.user.create({
        data: { tenant_id: A.tenantId, name: `M298 ${sufixo}`, email: `m298-${sufixo}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", emporio_role: "vendedor", emporio_keys: [...TODAS_AS_CHAVES] },
      });
      await vincularTodas(P, A.tenantId, [u.id], [loja]);
      return { id: u.id, role: "OPERADOR" };
    }
    const outroVend = await vendedorNa("outro", L1);
    const deFora = await vendedorNa("fora", L2);

    const companyId = (await P.establishment.findUnique({ where: { id: L1 } })).company_id as string;
    const novaConta = async (nome: string) =>
      (await P.bankAccount.create({ data: { tenant_id: A.tenantId, company_id: companyId, name: `M298 ${nome}`, bank: "Banco M298" } })).id as string;
    const conta = await novaConta("Conta");
    const contaGasta = await novaConta("Conta que gasta");
    const contaExtrato = await novaConta("Conta do extrato");

    const caixaDe = async (loja: string) => (await db.cashRegister.findFirst({ where: { establishment_id: loja, number: 1 } })).id as string;
    const R1 = await caixaDe(L1);
    const R2 = await caixaDe(L2);
    for (const id of [R1, R2]) {
      const r = await Cx.saldoInicialCaixaAction(db, owner, { cash_register_id: id, amount: 5000 });
      if (!r.ok) throw new Error(`saldo inicial: ${JSON.stringify(r)}`);
    }
    const T1 = (await abrirTurnoDeTeste(db, vend, L1)).id;

    const gaveta = (r: string) => Cx.saldoDoCaixa(db, r) as Promise<number>;
    const gerencia = (loja: string) => Cx.saldoDaGerencia(db, loja) as Promise<number>;
    const saldoDaConta = async (id: string) => ((await Cx.saldosDasContas(db)) as Map<string, number>).get(id) ?? 0;
    const chave = (loja: string, ligada: boolean) =>
      P.establishment.update({ where: { id: loja }, data: { handover_confirmation_required: ligada } });
    const movsDe = (handoverId: string) => db.cashMovement.findMany({ where: { cash_handover_id: handoverId } }) as Promise<Dado[]>;
    const inversosDe = async (handoverId: string) => (await movsDe(handoverId)).filter((m) => !!m.reverses_movement_id);
    const linha = (id: string) => db.cashHandover.findFirst({ where: { id } }) as Promise<Dado>;
    const totalDeMovs = () => db.cashMovement.count() as Promise<number>;

    /** A action ainda não existe: a conferência reprova com um código legível, sem derrubar a seção. */
    async function desfazer(ator: AtorDeTeste, handoverId: string): Promise<Dado> {
      if (typeof Tu.desfazerSangriaAction !== "function") {
        return { ok: false, code: "SEM_ACAO", status: 0, message: "desfazerSangriaAction não existe" };
      }
      return Tu.desfazerSangriaAction(db, ator, handoverId);
    }
    async function sangrar(ator: AtorDeTeste, turno: string, amount: number, extra: Dado = {}) {
      const r = await Tu.sangriaAction(db, ator, turno, { operation_key: k("sg"), amount, ...extra });
      if (!r.ok) throw new Error(`sangria: ${JSON.stringify(r)}`);
      return r.data.id as string;
    }
    async function recusa(nome: string, ator: AtorDeTeste, id: string, status: number, code: string, frase?: string) {
      const antes = await totalDeMovs();
      const r = await desfazer(ator, id);
      const semMov = (await totalDeMovs()) === antes;
      const semCarimbo = (await linha(id))?.undone_at === null;
      check(
        `${nome}: ${status} ${code}${frase ? `, "${frase}"` : ""}, sem movimento novo`,
        r.ok === false && r.status === status && r.code === code && (frase === undefined || r.message === frase) && semMov && semCarimbo,
        { r, semMov, semCarimbo },
      );
    }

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
    /** Sem corpo (D5). Rota ausente vira uma resposta legível. */
    async function rotaDesfazer(ator: AtorDeTeste, id: string): Promise<Resposta> {
      let modulo: Dado;
      try {
        modulo = await import(`${ROTA}/cash/handovers/[id]/undo/route`);
      } catch {
        return { status: 0, data: undefined, error: { code: "ROTA_AUSENTE" } };
      }
      const request = new Request(`http://localhost/api/v1/emporio/cash/handovers/${id}/undo`, { method: "POST" });
      const cookie = await cookieDe(ator);
      const res = (await withCookie(cookie, () => modulo.POST(request, { params: Promise.resolve({ id }) }))) as Response;
      const json = await res.json().catch(() => ({}));
      return { status: res.status, data: json.data, error: json.error };
    }

    // ============================================================ a
    await rodar("a. sangria na hora para a gerência, desfeita por quem fez", async () => {
      const g0 = await gaveta(R1);
      const ger0 = await gerencia(L1);
      const id = await sangrar(vend, T1, 100, { notes: "troco do banco" });
      check("a sangria entrou na gerência", (await gerencia(L1)) === ger0 + 10000, [ger0, await gerencia(L1)]);
      const r = await desfazer(vend, id);
      if (r.ok) desfeitas.push(id);
      check('desfaz: status "undone", com replayed false', r.ok && r.data.status === "undone" && r.data.replayed === false, r);
      check("a entrega diz quando e quem desfez", !!r.data?.undone_at && r.data?.undone_by_user_id === vend.id, r.data);
      check("a gaveta volta ao saldo de antes", (await gaveta(R1)) === g0, [g0, await gaveta(R1)]);
      check("a gerência volta ao saldo de antes", r.ok && (await gerencia(L1)) === ger0, [ger0, await gerencia(L1)]);
      const movs = await movsDe(id);
      const inv = movs.filter((m) => !!m.reverses_movement_id);
      check("dois movimentos com reverses_movement_id", inv.length === 2, movs);
      check('os dois com notes começando por "Sangria desfeita", e as notas da sangria depois', inv.length === 2 && inv.every((m) => m.notes === "Sangria desfeita: troco do banco"), inv.map((m) => m.notes));
      const saida = movs.find((m) => !m.reverses_movement_id && m.direction === "saida");
      const entrada = movs.find((m) => !m.reverses_movement_id && m.direction === "entrada");
      const volta = inv.find((m) => m.direction === "entrada");
      const tira = inv.find((m) => m.direction === "saida");
      check("a gaveta recebe uma entrada de origem sangria, no caixa e no turno, invertendo a saída", !!volta && volta.origin === "sangria" && volta.cash_register_id === R1 && volta.cash_session_id === T1 && volta.reverses_movement_id === saida?.id, volta);
      check("o destino recebe uma saída com a origem e o lugar da entrada, invertendo a entrada", !!tira && tira.origin === entrada?.origin && tira.manager_establishment_id === L1 && tira.reverses_movement_id === entrada?.id, tira);
      check("nada foi apagado: a saída e a entrada originais seguem", movs.length === 4, movs.length);
    });

    // ============================================================ b
    await rodar("b. sangria na hora para a conta, desfeita", async () => {
      const g0 = await gaveta(R1);
      const c0 = await saldoDaConta(conta);
      const id = await sangrar(vend, T1, 70, { bank_account_id: conta });
      check("a sangria entrou na conta", (await saldoDaConta(conta)) === c0 + 7000, [c0, await saldoDaConta(conta)]);
      const r = await desfazer(vend, id);
      if (r.ok) desfeitas.push(id);
      check('desfaz: status "undone"', r.ok && r.data.status === "undone", r);
      check("a gaveta volta", (await gaveta(R1)) === g0, [g0, await gaveta(R1)]);
      check("a conta volta", r.ok && (await saldoDaConta(conta)) === c0, [c0, await saldoDaConta(conta)]);
      const inv = await inversosDe(id);
      check('um par de inversos, com notes "Sangria desfeita"', inv.length === 2 && inv.every((m) => m.notes === "Sangria desfeita"), inv);
      const tira = inv.find((m) => m.direction === "saida");
      check("a saída do destino é na conta, origem sangria", !!tira && tira.bank_account_id === conta && tira.origin === "sangria", tira);
    });

    // ============================================================ c
    await rodar("c. sangria pendente desfeita", async () => {
      await chave(L1, true);
      const g0 = await gaveta(R1);
      const ger0 = await gerencia(L1);
      const id = await sangrar(vend, T1, 40);
      check("(controle) aguarda confirmação", (await linha(id)).confirmed_at === null);
      await chave(L1, false);
      const r = await desfazer(vend, id);
      if (r.ok) desfeitas.push(id);
      check('desfaz, mesmo com a chave já desligada: status "undone"', r.ok && r.data.status === "undone", r);
      check("só a gaveta volta", (await gaveta(R1)) === g0 && (await gerencia(L1)) === ger0, [g0, await gaveta(R1)]);
      check("um inverso só, na gaveta", (await inversosDe(id)).length === 1, await inversosDe(id));
      const c = await Tu.confirmarEntregaAction(db, owner, id, { operation_key: k("cd"), received_amount: 40 });
      check(`confirmar depois: 409 ENTREGA_DESFEITA, "${DESFEITA}"`, c.ok === false && c.status === 409 && c.code === "ENTREGA_DESFEITA" && c.message === DESFEITA, c);
      check("a confirmação recusada não mexeu na gerência", (await gerencia(L1)) === ger0, [ger0, await gerencia(L1)]);
      const lista = await Tu.listarEntregasAction(db, owner, { establishment_id: L1, status: "pending" });
      check("some de status=pending", r.ok && lista.ok && !lista.data.linhas.some((e: Dado) => e.id === id), lista);
    });

    // ============================================================ d
    await rodar("d. quem pode desfazer", async () => {
      const id = await sangrar(vend, T1, 11);
      await recusa("outro vendedor da loja", outroVend, id, 403, "FORBIDDEN");
      await recusa("vendedor de outra loja (fora do alcance)", deFora, id, 404, "NOT_FOUND");
      const negada = await rotaDesfazer(outroVend, id);
      check("pela rota, outro vendedor recebe 403", negada.status === 403, negada);
      const g0 = await gaveta(R1);
      const r = await desfazer(gestor, id);
      if (r.ok) desfeitas.push(id);
      check("o Gestor da loja desfaz a de outro", r.ok && r.data.status === "undone" && r.data.undone_by_user_id === gestor.id, r);
      check("e a gaveta recebe de volta", (await gaveta(R1)) === g0 + 1100, [g0, await gaveta(R1)]);
      const id2 = await sangrar(vend, T1, 12);
      const pela = await rotaDesfazer(vend, id2);
      if (pela.status === 200) desfeitas.push(id2);
      check('pela rota, quem fez recebe 200 com status "undone"', pela.status === 200 && pela.data?.status === "undone", pela);
    });

    // ============================================================ f
    await rodar("f. desfazer duas vezes", async () => {
      const g0 = await gaveta(R1);
      const ger0 = await gerencia(L1);
      const id = await sangrar(vend, T1, 21);
      const r1 = await desfazer(vend, id);
      const r2 = await desfazer(vend, id);
      if (r1.ok) desfeitas.push(id);
      check("em série: a segunda devolve a desfeita com replayed true", r1.ok && r2.ok && r1.data.replayed === false && r2.data.replayed === true && r2.data.status === "undone", [r1, r2]);
      check("um par de inversos só", (await inversosDe(id)).length === 2, await inversosDe(id));
      check("os saldos voltam uma vez só", r1.ok && (await gaveta(R1)) === g0 && (await gerencia(L1)) === ger0, [g0, await gaveta(R1)]);

      const id2 = await sangrar(vend, T1, 22);
      const par = await Promise.all([desfazer(vend, id2), desfazer(gestor, id2)]);
      if (par.some((r) => r.ok)) desfeitas.push(id2);
      check("em paralelo: as duas ok, uma delas com replayed true", par.every((r) => r.ok) && par.filter((r) => r.data.replayed === true).length === 1, par);
      check("em paralelo: um par de inversos só", (await inversosDe(id2)).length === 2, await inversosDe(id2));
      check("em paralelo: os saldos voltam uma vez só", (await gaveta(R1)) === g0 && (await gerencia(L1)) === ger0, [g0, await gaveta(R1)]);
    });

    // ============================================================ e
    await rodar("e. as recusas", async () => {
      const dif = await (async () => {
        await chave(L1, true);
        const id = await sangrar(vend, T1, 30);
        await chave(L1, false);
        const c = await Tu.confirmarEntregaAction(db, owner, id, { operation_key: k("cdif"), received_amount: 25, notes: "faltou" });
        if (!c.ok) throw new Error(`confirmar: ${JSON.stringify(c)}`);
        return id;
      })();
      await recusa("confirmada com diferença", vend, dif, 409, "SANGRIA_COM_DIFERENCA", COM_DIFERENCA);

      // O destino já gastou: sobra saldo, mas menos que a sangria.
      const semGer = await sangrar(vend, T1, 33);
      const saldoGer = await gerencia(L1);
      if (saldoGer > 3200) {
        const t = await Cx.transferirCaixaAction(db, owner, { operation_key: k("tg"), from: { manager_establishment_id: L1 }, to: { bank_account_id: conta }, amount: (saldoGer - 3200) / 100 });
        if (!t.ok) throw new Error(`gastar a gerência: ${JSON.stringify(t)}`);
      }
      check("a gerência fica com 32, menos que a sangria de 33", (await gerencia(L1)) === 3200, await gerencia(L1));
      await recusa("a gerência só tem parte do dinheiro", vend, semGer, 409, "SEM_SALDO_NO_DESTINO", SEM_SALDO);

      const semConta = await sangrar(vend, T1, 34, { bank_account_id: contaGasta });
      const saldoC = await saldoDaConta(contaGasta);
      if (saldoC > 3200) {
        const t = await Cx.transferirCaixaAction(db, owner, { operation_key: k("tc"), from: { bank_account_id: contaGasta }, to: { bank_account_id: conta }, amount: (saldoC - 3200) / 100 });
        if (!t.ok) throw new Error(`gastar a conta: ${JSON.stringify(t)}`);
      }
      check("a conta fica com 32, menos que a sangria de 34", (await saldoDaConta(contaGasta)) === 3200, await saldoDaConta(contaGasta));
      await recusa("a conta só tem parte do dinheiro", vend, semConta, 409, "SEM_SALDO_NO_DESTINO", SEM_SALDO);

      const conc = await sangrar(vend, T1, 35, { bank_account_id: contaExtrato });
      const marcada = await db.cashMovement.updateMany({
        where: { cash_handover_id: conc, direction: "entrada" },
        data: { reconciled_at: new Date(), reconciled_by_user_id: owner.id },
      });
      check("a sangria para a conta já nasce com a entrada, para ser conciliada", marcada.count === 1, marcada);
      await recusa("entrada conciliada", vend, conc, 409, "MOVIMENTO_CONCILIADO", CONCILIADA);

      // Turno encerrado e malote: um turno à parte, na Loja 2.
      const TF = (await abrirTurnoDeTeste(db, owner, L2)).id;
      const antiga = await sangrar(owner, TF, 36);
      const enc = await Tu.encerrarTurnoAction(db, owner, TF, { operation_key: k("enc"), counted: (await gaveta(R2)) / 100, malote_amount: 15 });
      if (!enc.ok) throw new Error(`encerrar: ${JSON.stringify(enc)}`);
      await recusa("turno encerrado", owner, antiga, 409, "SESSION_CLOSED", "Este turno já foi encerrado.");
      const malote = await db.cashHandover.findFirst({ where: { cash_session_id: TF, kind: "malote" } });
      await recusa("o malote do fechamento", owner, malote.id, 409, "NAO_E_SANGRIA", NAO_E_SANGRIA);
    });

    // ============================================================ g
    await rodar("g. o relatório do turno: uma feita, uma desfeita, uma pendente", async () => {
      const T = (await abrirTurnoDeTeste(db, owner, L2)).id;
      await sangrar(owner, T, 10);
      const errada = await sangrar(owner, T, 20);
      const r = await desfazer(owner, errada);
      if (r.ok) desfeitas.push(errada);
      check("a do meio é desfeita", r.ok === true, r);
      await chave(L2, true);
      await sangrar(owner, T, 30);
      await chave(L2, false);

      const ler = async () => {
        const rel = await Rel.lerRelatorioDoTurnoAction(db, owner, T);
        if (!rel.ok) throw new Error(`relatório: ${JSON.stringify(rel)}`);
        return rel.data as Dado;
      };
      const d = await ler();
      const valores = (l: Dado[] | undefined) => (l ?? []).map((s) => s.valor).sort((a, b) => a - b);
      check("sangrias com duas: 10 e 30", JSON.stringify(valores(d.sangrias)) === "[10,30]", d.sangrias);
      check("sangrias_desfeitas com uma: 20, com a hora", d.sangrias_desfeitas?.length === 1 && d.sangrias_desfeitas[0].valor === 20 && !!d.sangrias_desfeitas[0].em, d.sangrias_desfeitas);
      check("(controle) outros_dinheiro zero", d.outros_dinheiro === 0, d.outros_dinheiro);

      const saldo = await gaveta(R2);
      const enc = await Tu.encerrarTurnoAction(db, owner, T, { operation_key: k("encg"), counted: saldo / 100, malote_amount: 0 });
      check("(controle) encerra contando o saldo, sem pedir justificativa", enc.ok === true, enc);
      const f = await ler();
      check("(controle) o esperado do encerramento é o saldo, com diferença zero", f.esperado === saldo / 100 && f.diferenca === 0, [f.esperado, saldo / 100, f.diferenca]);
      check("e a conta fecha com as duas sangrias: troco menos 40", Math.round(f.esperado * 100) === Math.round(f.troco_inicial * 100) - 4000, [f.troco_inicial, f.esperado]);
    });

    // ============================================================ h
    await rodar("h. o Histórico", async () => {
      check('o rótulo de caixa.desfazer_sangria é "Desfez uma sangria"', (rotuloDaAcao as (a: string) => string)("caixa.desfazer_sangria") === "Desfez uma sangria", (rotuloDaAcao as (a: string) => string)("caixa.desfazer_sangria"));
      const linhas = (await db.emporioAuditLog.findMany({ where: { action: "caixa.desfazer_sangria" } })) as Dado[];
      check("há desfeitas para conferir", desfeitas.length > 0, desfeitas.length);
      check(
        "uma linha por sangria desfeita, mesmo desfeita duas vezes",
        desfeitas.length > 0 && desfeitas.every((id) => linhas.filter((l) => l.target_id === id).length === 1) && linhas.length === desfeitas.length,
        { linhas: linhas.length, desfeitas: desfeitas.length },
      );
    });

    // ============================================================ i
    await rodar("i. a desfeita sai do Meu Dia", async () => {
      const { itensDoEmporioNoDia } = await import("@/lib/actions/emporio-meu-dia");
      // Loja só deste caso, com a chave ligada: o total aguardando é exatamente o que ele cria.
      const L3 = (await P.establishment.create({ data: { tenant_id: A.tenantId, name: `M298 Loja do Meu Dia ${stamp}`, company_id: companyId, handover_confirmation_required: true } })).id as string;
      const R3 = (await P.cashRegister.create({ data: { tenant_id: A.tenantId, establishment_id: L3, number: 1 } })).id as string;
      await vincularTodas(P, A.tenantId, [gestor.id], [L3]);
      const saldo = await Cx.saldoInicialCaixaAction(db, owner, { cash_register_id: R3, amount: 100 });
      if (!saldo.ok) throw new Error(`saldo inicial: ${JSON.stringify(saldo)}`);
      const T = (await abrirTurnoDeTeste(db, owner, L3)).id;
      const aDesfazer = await sangrar(owner, T, 17);
      const aFicar = await sangrar(owner, T, 23);
      const aviso = async () => (await itensDoEmporioNoDia(db, gestor)).find((i) => i.chave === `emporio_entrega:${L3}`);
      const centavos = (v: number | null | undefined) => (typeof v === "number" ? Math.round(v * 100) : null);
      const antes = await aviso();
      check("(controle) o Meu Dia do Gestor mostra as duas aguardando: 4000 centavos", centavos(antes?.valor) === 4000, antes);
      const r = await desfazer(owner, aDesfazer);
      check("a de 17 é desfeita", r.ok === true, r);
      const depois = await aviso();
      check("depois de desfazer, o total cai o valor dela: 2300 centavos, a outra pendente continua", centavos(depois?.valor) === 2300, depois);
      const r2 = await desfazer(owner, aFicar);
      const fim = await aviso();
      check("desfeita também a outra, o aviso da loja some", r2.ok === true && fim === undefined, fim ?? r2);
    });

    // ============================================================ j
    await rodar("j. a confirmada por quem recebeu não se desfaz", async () => {
      const FRASE = "Esta sangria já foi confirmada por quem recebeu e não pode ser desfeita.";
      await chave(L1, true);
      const confirmada = await sangrar(vend, T1, 100);
      const pendente = await sangrar(vend, T1, 13);
      await chave(L1, false);
      const c = await Tu.confirmarEntregaAction(db, gestor, confirmada, { operation_key: k("cj"), received_amount: 100 });
      check("(controle) o Gestor confirma 100 de 100, sem diferença", c.ok === true && c.data.difference === 0, c);
      const g0 = await gaveta(R1);
      const ger0 = await gerencia(L1);
      const movs0 = (await movsDe(confirmada)).length;
      const hist = () => db.emporioAuditLog.count({ where: { action: "caixa.desfazer_sangria" } }) as Promise<number>;
      const h0 = await hist();
      await recusa("quem fez tenta desfazer a confirmada", vend, confirmada, 409, "SANGRIA_CONFIRMADA", FRASE);
      await recusa("o Gestor tenta desfazer a confirmada", gestor, confirmada, 409, "SANGRIA_CONFIRMADA", FRASE);
      const pela = await rotaDesfazer(vend, confirmada);
      check("pela rota: 409 SANGRIA_CONFIRMADA com a mesma frase", pela.status === 409 && pela.error?.code === "SANGRIA_CONFIRMADA" && pela.error?.message === FRASE, pela);
      check("a recusa não mexeu na gaveta nem na gerência", (await gaveta(R1)) === g0 && (await gerencia(L1)) === ger0, { gaveta: [g0, await gaveta(R1)], gerencia: [ger0, await gerencia(L1)] });
      check("nenhum movimento novo ligado à entrega e undone_at nulo", (await movsDe(confirmada)).length === movs0 && (await linha(confirmada)).undone_at === null, await movsDe(confirmada));
      check("nenhuma linha nova de desfazer no Histórico", (await hist()) === h0, [h0, await hist()]);
      const p = await desfazer(vend, pendente);
      check("(controle) a que ainda aguarda, na mesma loja, desfaz normalmente", p.ok === true && p.data.status === "undone", p);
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
  console.log("\n✅ M298 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
