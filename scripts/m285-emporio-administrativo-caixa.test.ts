import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M285: Módulo 39 (Empório), ajustes de 29/12: no Caixa, o Administrativo só vê e opera o próprio turno (Q628).
 * Roda: `npx tsx scripts/m285-emporio-administrativo-caixa.test.ts`
 *
 * 1: leituras sem turno. 2: escritas no turno alheio. 3: abertura às cegas. 4: com o turno dele. 5: extrato.
 * 6: repetição de chave e turno encerrado. 7: Vendedor e Gestor seguem como antes. 8: a falta da troca.
 * A loja 1 não tem usuário Caixa de propósito: é onde "qualquer um da loja" encerra o turno dos outros.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}
const j = (x: unknown) => JSON.stringify(x);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

console.log("🧾 M285: Módulo 39 (Empório): o caixa só do próprio turno\n");

const stamp = Date.now().toString(36);
const tenantIds: string[] = [];
let seq = 0;
const k = (p: string) => `m285-${p}-${stamp}-${(seq += 1)}`;

const SALDOS = ["1234.56", "1284.56", "765.43", "2468.13", "987.65", "4321.09", "333.33", "2383.32"];
const vazou = (x: unknown, menos: string[] = []) => SALDOS.filter((v) => !menos.includes(v) && j(x).includes(v));
const recusou = (r: Dado, status: number, message: string, field?: string) =>
  r?.ok === false && r.status === status && r.message === message && (field === undefined || r.field === field);
const semDado = (r: Dado) => r?.ok === false;
const registros = (r: Dado): Dado[] => (r?.data?.drawers ?? []).flatMap((d: Dado) => d.registers);

async function montar() {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { papelDeFixture, papelAdministrativo, vincularTodas } = await import("./_emporio-papel");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Caixa = await import("@/lib/actions/emporio-caixa");
  const Turno = await import("@/lib/actions/emporio-turno");

  const t = await prisma.tenant.create({
    data: { name: `M285 ${stamp}`, document: `M285${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 86_400_000) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const mk = async (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) => {
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: `M285 ${suf}`, email: `m285-${suf}-${stamp}@teste.local`, password_hash: "x", role, ...papelDeFixture(role), ...extra },
    });
    return { id: u.id as string, role, email: u.email as string };
  };
  const dono = await mk("dono", "OWNER");
  const gestor = await mk("gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const vendedor = await mk("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });
  const adm = await mk("adm", "OPERADOR", papelAdministrativo(["devolver_trocar"]));

  const db = prismaForTenant(t.id) as Dado;
  const l1 = await Cat.criarEstabelecimentoAction(db, dono, { name: "M285 Loja 1" });
  const l2 = await Cat.criarEstabelecimentoAction(db, dono, { name: "M285 Loja 2" });
  if (!l1.ok || !l2.ok) throw new Error(`loja: ${j(l1)} ${j(l2)}`);
  const L1 = l1.data.id;
  const L2 = l2.data.id;
  await vincularTodas(prisma as Dado, t.id, [gestor.id, vendedor.id], [L1]);

  const cat = await db.productCategory.create({ data: scoped({ name: "M285 categoria" }) });
  const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M285 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
  if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
  const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
  if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
  const pr = await Cat.definirPrecoAction(db, dono, { establishment_id: L1, presentation_id: pres.data.id, price: 10 });
  if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
  const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: L1, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
  if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);

  const caixaDe = async (loja: string) => (await db.cashRegister.findFirst({ where: { establishment_id: loja, number: 1 } }))?.id as string;
  const c1 = await caixaDe(L1);
  const c21 = await caixaDe(L2);
  const n2 = await Turno.criarCaixaAction(db, dono, { establishment_id: L1 });
  const n3 = await Turno.criarCaixaAction(db, dono, { establishment_id: L1 });
  if (!n2.ok || !n3.ok) throw new Error(`caixa: ${j(n2)} ${j(n3)}`);
  const c2 = n2.data.id;
  const c3 = n3.data.id;

  const conta = await Caixa.criarContaAction(db, dono, { name: `M285 Banco ${stamp}` });
  if (!conta.ok) throw new Error(`conta: ${j(conta)}`);
  for (const onde of [
    { cash_register_id: c1, amount: 1234.56 },
    { cash_register_id: c2, amount: 765.43 },
    { cash_register_id: c3, amount: 333.33 },
    { cash_register_id: c21, amount: 2468.13 },
    { manager_establishment_id: L1, amount: 987.65 },
    { bank_account_id: conta.data.id, amount: 4321.09 },
  ]) {
    const r = await Caixa.saldoInicialCaixaAction(db, dono, onde as Dado);
    if (!r.ok) throw new Error(`saldo inicial: ${j(r)}`);
  }
  const cli = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M285 Cliente" } as Dado });

  return { db, dono, gestor, vendedor, adm, L1, L2, c1, c2, c3, c21, contaId: conta.data.id, cliId: cli.id, prodId: prod.data.id, presId: pres.data.id };
}

async function main() {
  const { prisma } = await import("@/lib/prisma");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  try {
    const w = await montar();
    const { db, adm, vendedor, gestor, dono } = w;
    const Caixa = (await import("@/lib/actions/emporio-caixa")) as Dado;
    const Turno = (await import("@/lib/actions/emporio-turno")) as Dado;
    const Rel = (await import("@/lib/actions/emporio-relatorio-turno")) as Dado;
    const Fin = (await import("@/lib/actions/emporio-financeiro")) as Dado;
    const Vendas = (await import("@/lib/actions/emporio-vendas")) as Dado;

    const chaveDoVendedor = k("abre-vend");
    const tv = await Turno.abrirTurnoAction(db, vendedor, { operation_key: chaveDoVendedor, cash_register_id: w.c1, counted: 1234.56 });
    if (!tv.ok) throw new Error(`turno do vendedor: ${j(tv)}`);
    const turnoV = tv.data.id as string;
    const venda = await Vendas.venderAction(db, vendedor, {
      operation_key: k("venda"),
      establishment_id: w.L1,
      cash_register_id: w.c1,
      customer_id: w.cliId,
      items: [{ emporio_product_id: w.prodId, presentation_id: w.presId, quantity: 5 }],
      payments: [{ kind: "dinheiro", amount: 50 }],
    });
    if (!venda.ok) throw new Error(`venda: ${j(venda)}`);
    const conf = await Caixa.conferirGavetaAction(db, vendedor, { cash_register_id: w.c1, counted: 1284.56 });
    if (!conf.ok) throw new Error(`conferência do vendedor: ${j(conf)}`);

    console.log("1. Leituras sem turno");
    const r1 = await Caixa.lerCaixaAction(db, adm);
    check("lerCaixaAction responde", r1.ok === true, j(r1));
    const gavetas: Dado[] = r1.data?.drawers ?? [];
    check("vê as duas lojas e os quatro caixas", gavetas.length === 2 && registros(r1).length === 4, j(gavetas.map((d) => d.name)));
    check("balance, manager_balance e last_count nulos", gavetas.every((d) => d.balance === null && d.manager_balance === null && d.last_count === null), j(gavetas));
    check("saldo nulo em todo caixa", registros(r1).every((c) => c.saldo === null), j(registros(r1)));
    const alheio = registros(r1).find((c) => c.id === w.c1)?.turno_aberto;
    check(
      "o turno do Vendedor vem com quem abriu, sem vendas e sem total",
      alheio?.id === turnoV && alheio.aberto_por?.id === vendedor.id && !!alheio.aberto_em && j(alheio.vendas) === "[]" && alheio.vendas_total === null,
      j(alheio),
    );
    check("movements vazio e movimentos_total 0", j(r1.data?.movements) === "[]" && r1.data?.movimentos_total === 0, j(r1.data?.movimentos_total));
    check("accounts e card_receivables vazios", j(r1.data?.accounts) === "[]" && j(r1.data?.card_receivables) === "[]");
    check("nenhum saldo aparece na resposta do caixa", vazou(r1.data).length === 0, j(vazou(r1.data)));
    for (const loja of [w.L1, w.L2]) {
      const r = await Turno.listarCaixasAction(db, adm, loja);
      check(`listarCaixasAction (${loja === w.L1 ? "loja 1" : "loja 2"}): saldo nulo e nada vaza`, r.ok && r.data.every((c: Dado) => c.saldo === null) && vazou(r.data).length === 0, j(r));
    }
    const semTurnos = await Turno.listarTurnosAction(db, adm);
    check("listarTurnosAction vazio", semTurnos.ok && semTurnos.data.length === 0, j(semTurnos));
    check("lerTurnoAction do Vendedor: 404", recusou(await Turno.lerTurnoAction(db, adm, turnoV), 404, "Turno não encontrado."));
    check("relatório do turno do Vendedor: 404", recusou(await Rel.lerRelatorioDoTurnoAction(db, adm, turnoV), 404, "Turno não encontrado."));
    const semConf = await Caixa.listarConferenciasAction(db, adm);
    check("listarConferenciasAction vazio", semConf.ok && semConf.data.total === 0 && semConf.data.linhas.length === 0, j(semConf));
    const gav = await Turno.listarGavetasDeDestinoAction(db, adm, turnoV);
    check("gavetas de destino: só nomes", gav.ok && vazou(gav.data).length === 0, j(gav));

    console.log("\n2. Escritas no turno do Vendedor");
    const movimentosAntes = await db.cashMovement.count({});
    const sang = await Turno.sangriaAction(db, adm, turnoV, { operation_key: k("sang"), amount: 1 });
    check("sangria: 403", recusou(sang, 403, "Só quem abriu o caixa ou o gestor da loja faz sangria neste turno."), j(sang));
    const sangGrande = await Turno.sangriaAction(db, adm, turnoV, { operation_key: k("sang"), amount: 999999 });
    check("sangria maior que a gaveta: 403, não revela se há saldo", sangGrande.ok === false && sangGrande.status === 403, j(sangGrande));
    const enc = await Turno.encerrarTurnoAction(db, adm, turnoV, { operation_key: k("enc"), counted: 1, malote_amount: 0 });
    check("encerrar: 403, sem a diferença na frase", recusou(enc, 403, "Só quem abriu o caixa ou o gestor da loja encerra este turno."), j(enc));
    const conf1 = await Caixa.conferirGavetaAction(db, adm, { cash_register_id: w.c1, counted: 1 });
    check("conferir o caixa 1: 403 no campo do caixa", recusou(conf1, 403, "Você só confere a gaveta do caixa que abriu.", "cash_register_id"), j(conf1));
    const conf1b = await Caixa.conferirGavetaAction(db, adm, { establishment_id: w.L1, counted: 1 });
    check("conferir pela loja (só o turno alheio aberto): 403", recusou(conf1b, 403, "Você só confere a gaveta do caixa que abriu.", "cash_register_id"), j(conf1b));
    const daGerencia = await Caixa.transferirCaixaAction(db, adm, { operation_key: k("tr"), from: { manager_establishment_id: w.L1 }, to: { bank_account_id: w.contaId }, amount: 1 });
    check("transferir saindo da gerência: 403", daGerencia.ok === false && daGerencia.status === 403, j(daGerencia));
    const daConta = await Caixa.transferirCaixaAction(db, adm, { operation_key: k("tr"), from: { bank_account_id: w.contaId }, to: { manager_establishment_id: w.L1 }, amount: 1 });
    check("transferir saindo de conta: 403", daConta.ok === false && daConta.status === 403, j(daConta));
    check("nada foi gravado", (await db.cashMovement.count({})) === movimentosAntes);

    console.log("\n3. Abertura às cegas");
    const errada = await Turno.abrirTurnoAction(db, adm, { operation_key: k("abre"), cash_register_id: w.c3, counted: 5 });
    check(
      "contagem errada sem justificativa: 422 no campo justification",
      recusou(errada, 422, "O troco contado não bate com o esperado. Explique a diferença.", "justification"),
      j(errada),
    );
    check("a recusa não diz o esperado nem a diferença", !/333|328|R\$/.test(j(errada)), j(errada));
    // Sem justificativa, a resposta não pode depender do saldo da gerência, senão acha-se o saldo por busca binária.
    const sondar = (reinforcement: number) =>
      Turno.abrirTurnoAction(db, adm, { operation_key: k("abre"), cash_register_id: w.c3, counted: 0, reinforcement });
    const pouco = await sondar(1);
    const muito = await sondar(999999);
    check(
      "contagem errada sem justificativa: reforço de 1 e de 999.999 respondem igual",
      pouco.ok === false && pouco.field === "justification" && j(pouco) === j(muito),
      `${j(pouco)} | ${j(muito)}`,
    );
    const reforco = await Turno.abrirTurnoAction(db, adm, { operation_key: k("abre"), cash_register_id: w.c3, counted: 5, reinforcement: 999999, justification: "teste" });
    check(
      "reforço maior que a gerência: frase sem o saldo",
      recusou(reforco, 409, "A gerência não tem esse valor para o reforço.", "reinforcement") && vazou(reforco).length === 0,
      j(reforco),
    );
    const repVend = await Turno.abrirTurnoAction(db, adm, { operation_key: chaveDoVendedor, cash_register_id: w.c1, counted: 0 });
    check("repetir a chave de abertura do Vendedor não devolve o turno dele", semDado(repVend) && vazou(repVend).length === 0, j(repVend));

    console.log("\n4. Com o turno dele");
    const ta = await Turno.abrirTurnoAction(db, adm, { operation_key: k("abre-adm"), cash_register_id: w.c2, counted: 765.43 });
    check("abre o caixa 2 com o troco certo", ta.ok === true, j(ta));
    const turnoA = ta.data?.id as string;
    check("na abertura dele o saldo aparece", ta.data?.balance === 765.43, j(ta.data?.balance));
    const r4 = await Caixa.lerCaixaAction(db, adm);
    const comSaldo = registros(r4).filter((c) => c.saldo !== null);
    check("só o caixa 2 tem saldo", comSaldo.length === 1 && comSaldo[0].id === w.c2 && comSaldo[0].saldo === 765.43, j(registros(r4)));
    check("o turno dele tem total numérico", comSaldo[0]?.turno_aberto?.vendas_total === 0, j(comSaldo[0]));
    check("o balance das lojas segue nulo", (r4.data?.drawers ?? []).every((d: Dado) => d.balance === null && d.manager_balance === null));
    check("nenhum outro saldo vaza", vazou(r4.data, ["765.43"]).length === 0, j(vazou(r4.data, ["765.43"])));
    const sg = await Turno.sangriaAction(db, adm, turnoA, { operation_key: k("sang-adm"), amount: 10 });
    check("faz a sangria do próprio turno", sg.ok === true, j(sg));
    const conf2 = await Caixa.conferirGavetaAction(db, adm, { cash_register_id: w.c2, counted: 755.43 });
    check("confere o caixa 2", conf2.ok === true, j(conf2));
    const r5 = await Caixa.lerCaixaAction(db, adm);
    const movs: Dado[] = r5.data?.movements ?? [];
    check("movements só do turno dele", movs.length === 1 && movs.every((m) => m.cash_session_id === turnoA) && r5.data?.movimentos_total === 1, j(movs));
    const porLoja = await Caixa.lerCaixaAction(db, adm, { establishment_id: w.L2 });
    check("com a loja 2 no filtro, nenhum movimento", porLoja.ok && porLoja.data.movements.length === 0 && porLoja.data.movimentos_total === 0, j(porLoja.data?.movements));
    const meus = await Turno.listarTurnosAction(db, adm);
    check("listarTurnosAction devolve só o dele", meus.ok && j(meus.data.map((x: Dado) => x.id)) === j([turnoA]), j(meus));
    const li = await Turno.lerTurnoAction(db, adm, turnoA);
    check("lê o próprio turno com o saldo", li.ok && li.data.balance === 755.43, j(li));
    const minhasConf = await Caixa.listarConferenciasAction(db, adm);
    check(
      "conferências só das sessões dele",
      minhasConf.ok && minhasConf.data.total === 2 && minhasConf.data.linhas.every((c: Dado) => c.cash_session_id === turnoA),
      j(minhasConf),
    );
    const outra = await Turno.transferirEntreGavetasAction(db, adm, turnoV, { operation_key: k("gav"), to_session_id: turnoA, amount: 1 });
    check("passar dinheiro da gaveta alheia: 403", outra.ok === false && outra.status === 403, j(outra));
    const relMeu = await Rel.lerRelatorioDoTurnoAction(db, adm, turnoA);
    check("relatório do próprio turno", relMeu.ok === true, j(relMeu));

    console.log("\n5. Extrato");
    const periodo = { de: new Date(), ate: new Date() };
    const lugares = [
      { kind: "gaveta", id: w.L1 },
      { kind: "gerencia", id: w.L1 },
      { kind: "conta", id: w.contaId },
    ];
    for (const lugar of lugares) {
      const r = await Fin.lerExtratoAction(db, adm, { lugar, ...periodo });
      check(`extrato de ${lugar.kind}: 403`, recusou(r, 403, "O acesso administrativo não inclui o extrato."), j(r).slice(0, 200));
      const c = await Fin.lerExtratoConsolidadoAction(db, adm, { lugares: [lugar], ...periodo });
      check(`consolidado de ${lugar.kind}: 403`, recusou(c, 403, "O acesso administrativo não inclui o extrato."), j(c).slice(0, 200));
    }
    const ev = await Fin.lerExtratoAction(db, vendedor, { lugar: { kind: "gaveta", id: w.L1 }, ...periodo });
    check("o Vendedor segue lendo o extrato da gaveta", ev.ok === true, j(ev).slice(0, 200));

    console.log("\n6. Repetição de chave e turno encerrado");
    const chaveSang = k("sang-vend");
    const sv = await Turno.sangriaAction(db, vendedor, turnoV, { operation_key: chaveSang, amount: 10 });
    check("sangria do Vendedor", sv.ok === true, j(sv));
    const rs = await Turno.sangriaAction(db, adm, turnoV, { operation_key: chaveSang, amount: 10 });
    check("repetir a chave da sangria alheia não devolve a entrega", semDado(rs), j(rs));
    const chaveEnc = k("enc-vend");
    const ev2 = await Turno.encerrarTurnoAction(db, vendedor, turnoV, { operation_key: chaveEnc, counted: 1274.56, malote_amount: 0 });
    check("o Vendedor encerra", ev2.ok === true, j(ev2));
    const re = await Turno.encerrarTurnoAction(db, adm, turnoV, { operation_key: chaveEnc, counted: 0, malote_amount: 0 });
    check("repetir a chave do encerramento alheio não devolve o turno", semDado(re) && !j(re).includes("1274.56"), j(re));
    const fim = await Turno.encerrarTurnoAction(db, adm, turnoA, { operation_key: k("enc-adm"), counted: 755.43, malote_amount: 0 });
    check("encerra o próprio turno, sem saldo na resposta (caixa fechado)", fim.ok && fim.data.balance === null, j(fim));
    const depois = await Caixa.lerCaixaAction(db, adm);
    check("encerrado, nenhum caixa tem saldo e não há movimentos", registros(depois).every((c) => c.saldo === null) && depois.data?.movimentos_total === 0, j(registros(depois)));
    const hist = await Turno.listarTurnosAction(db, adm);
    check("o turno encerrado dele segue na lista, com balance nulo", hist.ok && hist.data.length === 1 && hist.data[0].balance === null, j(hist));

    console.log("\n7. Vendedor e Gestor como antes");
    const rv = await Turno.abrirTurnoAction(db, vendedor, { operation_key: k("abre-vend2"), cash_register_id: w.c1, counted: 1274.56 });
    if (!rv.ok) throw new Error(`reabrir: ${j(rv)}`);
    for (const [nome, ator] of [["Vendedor", vendedor], ["Gestor", gestor], ["Dono", dono]] as const) {
      const r = await Caixa.lerCaixaAction(db, ator);
      const numeros =
        r.ok &&
        r.data.drawers.every((d: Dado) => typeof d.balance === "number") &&
        registros(r).every((c) => typeof c.saldo === "number" && (!c.turno_aberto || typeof c.turno_aberto.vendas_total === "number"));
      check(`${nome}: saldo, balance e vendas_total numéricos`, numeros === true, j(r.data?.drawers));
      const l = await Turno.listarCaixasAction(db, ator, w.L1);
      check(`${nome}: listarCaixasAction com saldos`, l.ok && l.data.every((c: Dado) => typeof c.saldo === "number"), j(l));
      const ts = await Turno.listarTurnosAction(db, ator);
      check(`${nome}: vê os turnos da loja`, ts.ok && ts.data.length >= 3 && ts.data.every((x: Dado) => typeof x.balance === "number"), j(ts.data?.length));
    }
    check("o Gestor lê o turno do Vendedor", (await Turno.lerTurnoAction(db, gestor, turnoV)).ok === true);
    const cg = await Caixa.listarConferenciasAction(db, gestor);
    check("o Gestor vê as conferências de todos", cg.ok && cg.data.total >= 4, j(cg.data?.total));
    const gv = await Turno.sangriaAction(db, gestor, rv.data.id, { operation_key: k("sang-gestor"), amount: 1 });
    check("o Gestor faz sangria no turno do Vendedor", gv.ok === true, j(gv));

    console.log("8. A falta de dinheiro na troca");
    const gavetaVazia = async (ator: Dado) => {
      const cx = await Turno.criarCaixaAction(db, dono, { establishment_id: w.L1 });
      if (!cx.ok) throw new Error(`caixa vazio: ${j(cx)}`);
      const tu = await Turno.abrirTurnoAction(db, ator, { operation_key: k("abre-vazio"), cash_register_id: cx.data.id, counted: 0 });
      if (!tu.ok) throw new Error(`abrir vazio: ${j(tu)}`);
      return cx.data.id as string;
    };
    const item = { emporio_product_id: w.prodId, presentation_id: w.presId };
    const trocaDe40 = async (ator: Dado, caixaId: string) => {
      const original = await Vendas.venderAction(db, dono, {
        operation_key: k("venda-troca"),
        establishment_id: w.L1,
        cash_register_id: caixaId,
        customer_id: w.cliId,
        items: [{ ...item, quantity: 5 }],
        payments: [{ kind: "pix", amount: 50, bank_account_id: w.contaId }],
      });
      if (!original.ok) throw new Error(`venda da troca: ${j(original)}`);
      return Vendas.trocarAction(db, ator, original.data.id, {
        operation_key: k("troca"),
        items_devolvidos: [{ sale_item_id: original.data.items[0].id, quantity: 5 }],
        cash_register_id: caixaId,
        venda: { customer_id: w.cliId, establishment_id: w.L1, items: [{ ...item, quantity: 1 }], payments: [] },
      });
    };
    const doVendedor = await gavetaVazia(vendedor);
    const alheia = await trocaDe40(adm, doVendedor);
    check("troca do Administrativo no caixa do Vendedor: a falta vem nula", alheia.ok && alheia.data.cash_shortfall === null, j(alheia.ok ? alheia.data.cash_shortfall : alheia));
    const peloDono = await trocaDe40(dono, doVendedor);
    check("o Dono, no mesmo caixa, recebe o número", peloDono.ok && peloDono.data.cash_shortfall === 40, j(peloDono.ok ? peloDono.data.cash_shortfall : peloDono));
    const dele = await gavetaVazia(adm);
    const propria = await trocaDe40(adm, dele);
    check("no turno dele, o Administrativo recebe o número", propria.ok && propria.data.cash_shortfall === 40, j(propria.ok ? propria.data.cash_shortfall : propria));
  } finally {
    for (const id of tenantIds) {
      const P = prisma as Dado;
      await P.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, quote_id: null, replaces_sale_id: null } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 100) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M285 (Módulo 39, Empório): o caixa do Administrativo passou." : `\n❌ M285 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
