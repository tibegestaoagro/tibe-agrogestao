import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M207: Módulo 39 (Empório), ajustes do financeiro, Onda 4, Task 3: passar dinheiro de uma gaveta para outra,
 * na mesma empresa (C180), e o relatório do turno mostrando a passagem (C181).
 * Roda: `npm run test:m207`
 *
 * Seção 1: mesma loja, R$ 200 no Caixa 1 e R$ 0 no Caixa 2, passar R$ 50 (saldos 150 e 50, relatório dos dois turnos).
 * Seção 2: entre lojas da mesma empresa passa; entre empresas recusa (EMPRESAS_DIFERENTES).
 * Seção 3: destino encerrado depois da lista: recusa e nada gravado.
 * Seção 4: o mesmo caixa, valor maior que a gaveta, valor zero, destino inexistente: cada um com o seu field.
 * Seção 5: outro operador na loja com papel caixa recusa como a sangria; turno de origem encerrado.
 * Seção 6: a lista de gavetas de destino.
 * Seção 7: estorno recusado, repetição pela mesma chave, transferências do Caixa, Histórico.
 * Seção 8: as duas rotas; a rota cash/transfers segue recusando a gaveta.
 * Seção 9: apagar o tenant com uma transferência entre gavetas gravada.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔁 M207: Módulo 39 (Empório), Onda 4: gaveta para gaveta\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];
let seq = 0;
const k = (p: string) => `m207-${stamp}-${p}-${(seq += 1)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const rec = (r: Dado, code: string, status: number, field?: string) =>
  !!r && !r.ok && r.code === code && r.status === status && (field === undefined || r.field === field);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Tu: Dado = await import("@/lib/actions/emporio-turno");
  const { lerRelatorioDoTurnoAction } = await import("@/lib/actions/emporio-relatorio-turno");
  const { vincularTodas } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { signAccessToken } = await import("@/lib/auth-token");
  const { withBearer } = await import("./_escopo-de-requisicao");

  async function novoTenant(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M207 ${rotulo} ${stamp}`, document: `M207${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M207 ${rotulo} ${stamp}` } });
    const outra = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Outra M207 ${rotulo} ${stamp}` } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    // Cada loja tem o Caixa 1 com R$ 200 e o Caixa 2 vazio.
    const mkLoja = async (nome: string, companyId: string) => {
      const l = await prisma.establishment.create({ data: { tenant_id: t.id, name: `${nome} M207 ${rotulo} ${stamp}`, company_id: companyId } });
      const r1 = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: l.id, number: 1 } });
      const r2 = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: l.id, number: 2 } });
      await prisma.cashMovement.create({
        data: { tenant_id: t.id, establishment_id: l.id, cash_register_id: r1.id, direction: "entrada", origin: "implantacao", amount: 200, occurred_at: new Date(Date.now() - DIA) },
      });
      return { l, r1, r2 };
    };
    const L1 = await mkLoja("L1", empresa.id);
    const L2 = await mkLoja("L2", empresa.id);
    const L3 = await mkLoja("L3", outra.id);
    const mkUser = (nome: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M207 ${nome}`, email: `m207-${rotulo}-${nome}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...extra } });
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: `M207 ${rotulo}`, email: `m207-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    const caixa1 = await mkUser("caixa1", { emporio_role: "caixa" });
    const caixa2 = await mkUser("caixa2", { emporio_role: "caixa" });
    await vincularTodas(prisma as Dado, t.id, [caixa1.id, caixa2.id], [L1.l.id]);
    const ator = (u: Dado, role: Dado = "OPERADOR") => ({ id: u.id as string, role });
    return { t, db, L1, L2, L3, owner: ator(owner, "OWNER"), ownerId: owner.id as string, caixa1: ator(caixa1), caixa2: ator(caixa2) };
  }

  const saldo = async (X: Dado, registerId: string) => (await Cx.saldoDoCaixa(X.db, registerId)) as number;
  const movs = (X: Dado) => X.db.cashMovement.count({ where: { origin: "transferencia" } }) as Promise<number>;
  const transfs = (X: Dado) => X.db.cashTransfer.count() as Promise<number>;
  const abrir = (X: Dado, user: Dado, L: Dado, r: Dado) => abrirTurnoDeTeste(X.db, user, L.l.id, undefined, { cash_register_id: r.id });

  try {
    const A = await novoTenant("a");
    const B = await novoTenant("b");

    const T1 = (await abrir(A, A.owner, A.L1, A.L1.r1)).id;
    const T2 = (await abrir(A, A.owner, A.L1, A.L1.r2)).id;

    console.log("Seção 1: mesma loja, R$ 50 do Caixa 1 para o Caixa 2");
    check("antes: 200 e 0", (await saldo(A, A.L1.r1.id)) === 20000 && (await saldo(A, A.L1.r2.id)) === 0);
    const chave1 = k("s1");
    const r1 = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: chave1, to_session_id: T2, amount: 50, notes: "troco" });
    check("passa e devolve a transferência", r1.ok && r1.data.amount === 50 && r1.data.replayed === false, j(r1));
    check(
      "a view traz as duas pontas da gaveta",
      r1.ok && r1.data.from.establishment_id === A.L1.l.id && r1.data.to.establishment_id === A.L1.l.id && r1.data.from.cash_register_id === A.L1.r1.id && r1.data.to.cash_register_id === A.L1.r2.id,
      j(r1.data),
    );
    check("saldoDoCaixa: 150 e 50", (await saldo(A, A.L1.r1.id)) === 15000 && (await saldo(A, A.L1.r2.id)) === 5000);
    const linhas = await A.db.cashMovement.findMany({ where: { cash_transfer_id: r1.data?.id }, orderBy: { direction: "asc" } });
    check(
      "dois movimentos transferencia, cada um no turno do seu lado",
      linhas.length === 2 &&
        linhas.every((m: Dado) => m.origin === "transferencia") &&
        linhas.find((m: Dado) => m.direction === "saida")?.cash_session_id === T1 &&
        linhas.find((m: Dado) => m.direction === "entrada")?.cash_session_id === T2 &&
        linhas.find((m: Dado) => m.direction === "saida")?.cash_register_id === A.L1.r1.id &&
        linhas.find((m: Dado) => m.direction === "entrada")?.cash_register_id === A.L1.r2.id,
      j(linhas),
    );
    const ct = await A.db.cashTransfer.findFirst({ where: { id: r1.data?.id } });
    check(
      "a CashTransfer leva loja e caixa das duas pontas",
      ct?.from_establishment_id === A.L1.l.id && ct?.to_establishment_id === A.L1.l.id && ct?.from_cash_register_id === A.L1.r1.id && ct?.to_cash_register_id === A.L1.r2.id,
    );
    const rel1: Dado = await lerRelatorioDoTurnoAction(A.db, A.owner, T1);
    const rel2: Dado = await lerRelatorioDoTurnoAction(A.db, A.owner, T2);
    check(
      "o relatório da origem mostra a enviada, com a outra gaveta",
      rel1.ok && rel1.data.gavetas_enviadas.length === 1 && rel1.data.gavetas_enviadas[0].valor === 50 && rel1.data.gavetas_enviadas[0].gaveta === `Caixa 2 da ${A.L1.l.name}` && rel1.data.gavetas_recebidas.length === 0,
      j(rel1.data),
    );
    check(
      "o relatório do destino mostra a recebida, com a outra gaveta",
      rel2.ok && rel2.data.gavetas_recebidas.length === 1 && rel2.data.gavetas_recebidas[0].valor === 50 && rel2.data.gavetas_recebidas[0].gaveta === `Caixa 1 da ${A.L1.l.name}` && rel2.data.gavetas_enviadas.length === 0,
      j(rel2.data),
    );

    console.log("Seção 1b: a transferência antiga (gaveta para gerência) não vira gaveta enviada");
    const C = await novoTenant("c");
    const TC = (await abrir(C, C.owner, C.L1, C.L1.r1)).id;
    const antigaC = await prisma.cashTransfer.create({
      data: {
        tenant_id: C.t.id,
        operation_key: k("antiga-c"),
        from_establishment_id: C.L1.l.id,
        from_cash_register_id: C.L1.r1.id,
        to_manager_establishment_id: C.L1.l.id,
        amount: 5,
      },
    });
    await prisma.cashMovement.create({
      data: {
        tenant_id: C.t.id,
        establishment_id: C.L1.l.id,
        cash_register_id: C.L1.r1.id,
        cash_session_id: TC,
        cash_transfer_id: antigaC.id,
        direction: "saida",
        origin: "transferencia",
        amount: 5,
        occurred_at: new Date(),
      },
    });
    const relC: Dado = await lerRelatorioDoTurnoAction(C.db, C.owner, TC);
    check("a antiga não aparece em gavetas_enviadas nem em gavetas_recebidas", relC.ok && relC.data.gavetas_enviadas.length === 0 && relC.data.gavetas_recebidas.length === 0, j(relC.data));

    console.log("Seção 2: entre lojas da mesma empresa e entre empresas");
    const T3 = (await abrir(A, A.owner, A.L2, A.L2.r2)).id;
    const r2 = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s2"), to_session_id: T3, amount: 20 });
    check("entre lojas da mesma empresa passa", r2.ok && r2.data.to.establishment_id === A.L2.l.id, j(r2));
    check("saldos: 130 e 20", (await saldo(A, A.L1.r1.id)) === 13000 && (await saldo(A, A.L2.r2.id)) === 2000);
    const T4 = (await abrir(A, A.owner, A.L3, A.L3.r2)).id;
    const m0 = await movs(A);
    const t0 = await transfs(A);
    const r3 = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s3"), to_session_id: T4, amount: 10 });
    check("entre empresas: 409 EMPRESAS_DIFERENTES em to_session_id", rec(r3, "EMPRESAS_DIFERENTES", 409, "to_session_id") && r3.message === "A gaveta de destino é de outra empresa.", j(r3));
    check("nada gravado", (await movs(A)) === m0 && (await transfs(A)) === t0);

    console.log("Seção 3: o destino encerra depois da lista");
    const lista = await Tu.listarGavetasDeDestinoAction(A.db, A.owner, T1);
    check("o T3 estava na lista", lista.ok && lista.data.some((g: Dado) => g.session_id === T3), j(lista));
    await A.db.cashSession.update({ where: { id: T3 }, data: { closed_at: new Date(), open_register_id: null } });
    const m1 = await movs(A);
    const t1 = await transfs(A);
    const r4 = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s4"), to_session_id: T3, amount: 10 });
    check("destino encerrado: 422 em to_session_id", rec(r4, "VALIDATION_ERROR", 422, "to_session_id") && r4.message === "A gaveta de destino não está com o turno aberto.", j(r4));
    check("nenhum movimento nem CashTransfer gravado", (await movs(A)) === m1 && (await transfs(A)) === t1);

    console.log("Seção 4: recusas com o seu field");
    const g1 = await saldo(A, A.L1.r1.id);
    const mesmo = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s5"), to_session_id: T1, amount: 10 });
    check("o mesmo caixa: 422 'Escolha outra gaveta.' em to_session_id", rec(mesmo, "VALIDATION_ERROR", 422, "to_session_id") && mesmo.message === "Escolha outra gaveta.", j(mesmo));
    const grande = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s6"), to_session_id: T2, amount: 100000 });
    check("mais que a gaveta: 409 INSUFFICIENT_CASH em amount", rec(grande, "INSUFFICIENT_CASH", 409, "amount"), j(grande));
    const zero = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s7"), to_session_id: T2, amount: 0 });
    check("valor zero: 422 em amount", rec(zero, "VALIDATION_ERROR", 422, "amount") && zero.message === "O valor da transferência deve ser maior que zero.", j(zero));
    const neg = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s8"), to_session_id: T2, amount: -5 });
    check("valor negativo: 422 em amount", rec(neg, "VALIDATION_ERROR", 422, "amount"), j(neg));
    const inex = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s9"), to_session_id: "nao-existe", amount: 5 });
    check("destino inexistente: 422 em to_session_id", rec(inex, "VALIDATION_ERROR", 422, "to_session_id"), j(inex));
    const semDest = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s10"), to_session_id: "", amount: 5 });
    check("sem destino: 422 em to_session_id", rec(semDest, "VALIDATION_ERROR", 422, "to_session_id"), j(semDest));
    const semChave = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: "", to_session_id: T2, amount: 5 });
    check("sem chave: 422 em operation_key", rec(semChave, "VALIDATION_ERROR", 422, "operation_key"), j(semChave));
    check("a origem não mudou", (await saldo(A, A.L1.r1.id)) === g1);

    console.log("Seção 5: quem pode, e turno de origem encerrado");
    const outro = await Tu.transferirEntreGavetasAction(A.db, A.caixa2, T1, { operation_key: k("s11"), to_session_id: T2, amount: 5 });
    check("outro operador, sem ser o gestor, na loja com papel caixa: 403 como a sangria", rec(outro, "NOT_SESSION_OWNER", 403), j(outro));
    const semPermissao = await Tu.sangriaAction(A.db, A.caixa2, T1, { operation_key: k("sg"), amount: 5 });
    check("a sangria recusa do mesmo jeito", rec(semPermissao, "NOT_SESSION_OWNER", 403), j(semPermissao));
    const dono = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: k("s12"), to_session_id: T2, amount: 5 });
    check("o gestor (dono) passa", dono.ok, j(dono));
    // Origem encerrada: o T2 (Caixa 2) encerra e tenta mandar.
    await A.db.cashSession.update({ where: { id: T2 }, data: { closed_at: new Date(), open_register_id: null } });
    const encerrada = await Tu.transferirEntreGavetasAction(A.db, A.owner, T2, { operation_key: k("s13"), to_session_id: T1, amount: 5 });
    check("origem encerrada: 409 SESSION_CLOSED", rec(encerrada, "SESSION_CLOSED", 409), j(encerrada));

    console.log("Seção 6: a lista de gavetas de destino");
    // Reabre o T2 (outro turno) para a lista: o do Caixa 2 da L1 voltou a estar aberto.
    await A.db.cashSession.update({ where: { id: T2 }, data: { closed_at: null, open_register_id: A.L1.r2.id } });
    const lst = await Tu.listarGavetasDeDestinoAction(A.db, A.owner, T1);
    const ids = lst.ok ? lst.data.map((g: Dado) => g.session_id) : [];
    check("traz o Caixa 2 da mesma loja", lst.ok && ids.includes(T2), j(lst));
    check("não traz o próprio caixa", !ids.includes(T1));
    check("não traz o turno fechado (T3)", !ids.includes(T3));
    check("não traz loja de outra empresa (T4)", !ids.includes(T4));
    const item = lst.ok ? lst.data.find((g: Dado) => g.session_id === T2) : null;
    check(
      "o item tem session_id, establishment_id, establishment_name e register_number",
      !!item && item.establishment_id === A.L1.l.id && item.establishment_name === A.L1.l.name && item.register_number === 2,
      j(item),
    );
    const T5 = (await abrir(A, A.owner, A.L2, A.L2.r1)).id;
    const lst2 = await Tu.listarGavetasDeDestinoAction(A.db, A.owner, T1);
    check("traz a gaveta de outra loja da mesma empresa", lst2.ok && lst2.data.some((g: Dado) => g.session_id === T5 && g.register_number === 1), j(lst2));
    const lstOutra = await Tu.listarGavetasDeDestinoAction(A.db, A.owner, "nao-existe");
    check("turno inexistente: 404", rec(lstOutra, "NOT_FOUND", 404), j(lstOutra));

    console.log("Seção 7: estorno, repetição, lista de transferências e Histórico");
    const est: Dado = await Cx.estornarTransferenciaAction(A.db, A.owner, r1.data.id, { reason: "engano", operation_key: k("est") });
    check("o estorno recusa com o texto da C180 (422)", rec(est, "VALIDATION_ERROR", 422) && est.message === "A transferência entre gavetas não tem estorno: transfira de volta.", j(est));
    const t2antes = await transfs(A);
    const rep = await Tu.transferirEntreGavetasAction(A.db, A.owner, T1, { operation_key: chave1, to_session_id: T2, amount: 50, notes: "troco" });
    check("a repetição pela mesma chave devolve a mesma transferência", rep.ok && rep.data.id === r1.data.id && rep.data.replayed === true, j(rep));
    check("a repetição não grava de novo", (await transfs(A)) === t2antes);
    const outraChave = await Tu.transferirEntreGavetasAction(A.db, A.owner, T5, { operation_key: chave1, to_session_id: T2, amount: 50 });
    check("a chave de outro turno: 409 OPERATION_KEY_REUSED", rec(outraChave, "OPERATION_KEY_REUSED", 409), j(outraChave));
    // A lista recebe dia de calendário: o de Brasília, porque das 21h à meia-noite o dia UTC já é o seguinte.
    const diaDeBrasilia = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const hoje = new Date(`${diaDeBrasilia}T00:00:00.000Z`);
    const lt = await Cx.listarTransferenciasAction(A.db, A.owner, { de: hoje, ate: hoje });
    const linha = lt.ok ? lt.data.find((x: Dado) => x.id === r1.data.id) : null;
    check(
      "a lista mostra as duas gavetas pelo nome",
      !!linha && linha.from_name === `Caixa 1 da ${A.L1.l.name}` && linha.to_name === `Caixa 2 da ${A.L1.l.name}` && linha.can_reverse === false,
      j(linha),
    );
    const hist = await A.db.emporioAuditLog.findFirst({ where: { action: "caixa.transferir_gaveta", target_id: r1.data.id } });
    check(
      "Histórico caixa.transferir_gaveta na loja de origem",
      !!hist && hist.establishment_id === A.L1.l.id && hist.summary === `Passou R$ 50,00 do Caixa 1 da ${A.L1.l.name} para o Caixa 2 da ${A.L1.l.name}`,
      j(hist?.summary),
    );
    const antiga = await Cx.transferirCaixaAction(A.db, A.owner, {
      operation_key: k("antiga"),
      from: { establishment_id: A.L1.l.id },
      to: { manager_establishment_id: A.L1.l.id },
      amount: 5,
    });
    check("transferirCaixaAction segue recusando a gaveta (DRAWER_TRANSFER)", rec(antiga, "DRAWER_TRANSFER", 422, "from"), j(antiga));

    console.log("Seção 8: as rotas");
    type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
    const modPost = (await import("@/app/api/v1/emporio/cash/sessions/[id]/drawer-transfers/route")) as unknown as Record<string, Handler>;
    const modGet = (await import("@/app/api/v1/emporio/cash/sessions/[id]/drawer-targets/route")) as unknown as Record<string, Handler>;
    const modAntiga = (await import("@/app/api/v1/emporio/cash/transfers/route")) as unknown as Record<string, (req: Request) => Promise<Response>>;
    const tok = signAccessToken(A.ownerId);
    const post = async (corpo: Dado) => {
      const res = await withBearer(tok, () =>
        modPost.POST(new Request(`http://localhost/api/v1/emporio/cash/sessions/${T1}/drawer-transfers`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }), {
          params: Promise.resolve({ id: T1 }),
        }),
      );
      return { status: res.status, json: (await res.json().catch(() => null)) as Dado };
    };
    const chaveRota = k("rota");
    const p1 = await post({ operation_key: chaveRota, to_session_id: T2, amount: 3 });
    check("POST passa (201) e devolve a transferência", p1.status === 201 && p1.json?.data?.amount === 3 && p1.json?.data?.to?.cash_register_id === A.L1.r2.id, j(p1));
    const p1b = await post({ operation_key: chaveRota, to_session_id: T2, amount: 3 });
    check("a repetição devolve 200 com o mesmo id", p1b.status === 200 && p1b.json?.data?.id === p1.json?.data?.id, j(p1b));
    const p2 = await post({ operation_key: k("rota2"), to_session_id: T1, amount: 3 });
    check("POST no mesmo caixa: 422 com field to_session_id", p2.status === 422 && p2.json?.error?.field === "to_session_id", j(p2));
    const p3 = await post({ operation_key: k("rota3"), to_session_id: T4, amount: 3 });
    check("POST entre empresas: 409 EMPRESAS_DIFERENTES com o field", p3.status === 409 && p3.json?.error?.code === "EMPRESAS_DIFERENTES" && p3.json?.error?.field === "to_session_id", j(p3));
    const p4 = await post({ operation_key: k("rota4"), to_session_id: T2, amount: 0 });
    check("POST valor zero: 422 com field amount", p4.status === 422 && p4.json?.error?.field === "amount", j(p4));
    const p5 = await post({ operation_key: k("rota5"), amount: 3 });
    check("POST sem to_session_id: 422 pelo Zod com field", p5.status === 422 && p5.json?.error?.field === "to_session_id", j(p5));
    const gt = await withBearer(tok, () =>
      modGet.GET(new Request(`http://localhost/api/v1/emporio/cash/sessions/${T1}/drawer-targets`), { params: Promise.resolve({ id: T1 }) }),
    );
    const gj = (await gt.json().catch(() => null)) as Dado;
    check("GET devolve as gavetas de destino (200)", gt.status === 200 && Array.isArray(gj?.data) && gj.data.some((g: Dado) => g.session_id === T2), j(gj));
    const ant = await withBearer(tok, () =>
      modAntiga.POST(
        new Request("http://localhost/api/v1/emporio/cash/transfers", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ operation_key: k("rota6"), from: { establishment_id: A.L1.l.id }, to: { manager_establishment_id: A.L1.l.id }, amount: 1 }),
        }),
      ),
    );
    const antj = (await ant.json().catch(() => null)) as Dado;
    check("a rota cash/transfers segue recusando a gaveta", ant.status === 422 && antj?.error?.code === "DRAWER_TRANSFER", j(antj));

    console.log("Seção 9: isolamento entre tenants");
    const TB = (await abrir(B, B.owner, B.L1, B.L1.r1)).id;
    const cruzada = await Tu.transferirEntreGavetasAction(B.db, B.owner, TB, { operation_key: k("cruz"), to_session_id: T2, amount: 1 });
    check("destino de outro tenant: 422 em to_session_id", rec(cruzada, "VALIDATION_ERROR", 422, "to_session_id"), j(cruzada));
    const cruzada2 = await Tu.listarGavetasDeDestinoAction(B.db, B.owner, T1);
    check("a lista com turno de outro tenant: 404", rec(cruzada2, "NOT_FOUND", 404), j(cruzada2));

    console.log("Seção 10: apagar o tenant com transferência entre gavetas gravada");
    const apagar = await prisma.tenant.delete({ where: { id: B.t.id } }).then(() => null, (e: unknown) => String(e).slice(0, 200));
    check("tenant B (sem transferência) apaga", apagar === null, String(apagar));
    tenantIds.splice(tenantIds.indexOf(B.t.id), 1);
    const TD = (await novoTenant("d"));
    const D1 = (await abrir(TD, TD.owner, TD.L1, TD.L1.r1)).id;
    const D2 = (await abrir(TD, TD.owner, TD.L1, TD.L1.r2)).id;
    const rd = await Tu.transferirEntreGavetasAction(TD.db, TD.owner, D1, { operation_key: k("del"), to_session_id: D2, amount: 7 });
    check("o tenant C grava uma transferência entre gavetas", rd.ok, j(rd));
    const cascata = await prisma.tenant.delete({ where: { id: TD.t.id } }).then(() => null, (e: unknown) => String(e).slice(0, 300));
    check("apagar o tenant inteiro funciona (a cascata não esbarra no Restrict)", cascata === null, String(cascata));
    if (cascata === null) tenantIds.splice(tenantIds.indexOf(TD.t.id), 1);
  } finally {
    // CashTransfer.from/to_cash_register_id é Restrict: as transferências (e os movimentos) saem antes dos caixas e lojas.
    for (const id of tenantIds) {
      await prisma.cashMovement.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.cashTransfer.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.cashHandover.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e) => console.log(`limpeza: ${String(e).slice(0, 200)}`));
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M207 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
