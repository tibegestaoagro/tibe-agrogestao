import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M181: Módulo 39 (Empório), Documento Mestre, Entrega 7a: as configurações neutras da Central de Resultados (C121).
 * Roda: `npm run test:m181`
 *
 * Regime e dedução por vigência, dias comerciais, limites da ABC, feriados e safras: padrões neutros, recusas no campo,
 * permissão (só Dono e Financeiro escrevem), Histórico e isolamento entre contas.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M181: Módulo 39 (Empório), Entrega 7a: configurações da Central de Resultados\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const recusou = (r: Dado, status: number, field?: string, code?: string) =>
  r && r.ok === false && r.status === status && (field === undefined || r.field === field) && (code === undefined || r.code === code);
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "PUT" | "POST" | "DELETE", url: string, corpo?: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture, papelFinanceiro } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const C = await import("@/lib/actions/emporio-configuracoes-resultado");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    regimes: () => import("@/app/api/v1/emporio/settings/tax-regimes/route"),
    calendario: () => import("@/app/api/v1/emporio/settings/calendar/route"),
    feriados: () => import("@/app/api/v1/emporio/settings/holidays/route"),
    feriado: () => import("@/app/api/v1/emporio/settings/holidays/[id]/route"),
    safras: () => import("@/app/api/v1/emporio/settings/harvests/route"),
    safra: () => import("@/app/api/v1/emporio/settings/harvests/[id]/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const mkTenant = async (sufixo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M181 ${sufixo} ${stamp}`, document: `M181${sufixo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("a");
    const tOutra = await mkTenant("b");
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M181" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M181" } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M181", company_id: empA.id } });
    const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja B M181", company_id: empB.id } });
    const empOutra = await prisma.emporioCompany.create({ data: { tenant_id: tOutra.id, name: "Outra conta M181" } });
    const lojaOutra = await prisma.establishment.create({ data: { tenant_id: tOutra.id, name: "Loja Outra M181", company_id: empOutra.id } });
    const db = prismaForTenant(t.id) as Dado;
    const dbOutra = prismaForTenant(tOutra.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkUser = (tid: string, suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: tid, name: `M181 ${suf}`, email: `m181-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser(t.id, "own", "OWNER");
    const finRow = await mkUser(t.id, "fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gerRow = await mkUser(t.id, "ger", "ADMIN");
    const vendRow = await mkUser(t.id, "vend", "OPERADOR");
    const ownerOutraRow = await mkUser(tOutra.id, "own2", "OWNER");
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendRow.id, establishment_id: lojaA.id } });
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokGer = await token(gerRow.email);
    const tokVend = await token(vendRow.email);
    const tokOutra = await token(ownerOutraRow.email);
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const fin = { id: finRow.id as string, role: "OPERADOR" as const };
    const ger = { id: gerRow.id as string, role: "ADMIN" as const };
    const vend = { id: vendRow.id as string, role: "OPERADOR" as const };
    const donoOutra = { id: ownerOutraRow.id as string, role: "OWNER" as const };
    const historico = (acao: string, tipo: string, tid = t.id) => P.emporioAuditLog.count({ where: { tenant_id: tid, action: acao, target_type: tipo } }) as Promise<number>;

    // ------------------------------------------------------------------ seção 1: padrões neutros
    console.log("Seção 1: sem nada gravado");
    const mesJan = { ano: 2026, mes: 1 };
    const neutro = await C.regimeDaEmpresaNoMes(db, empA.id, mesJan);
    check("o regime é nao_informado e a dedução nula", neutro.regime === "nao_informado" && neutro.sales_deduction_pct === null, j(neutro));
    const cal0 = await C.lerCalendarioAction(db, dono);
    check("dias comerciais são 1 a 5 e a ABC 80 e 95", cal0.ok && j(cal0.data.commercial_weekdays) === "[1,2,3,4,5]" && cal0.data.abc_limit_a === 80 && cal0.data.abc_limit_b === 95, j(cal0));
    check("os valores neutros vêm marcados is_default", cal0.ok && cal0.data.is_default === true);
    const lista0 = await C.listarRegimesAction(db, dono);
    check("sem vigência a lista de regimes vem vazia", lista0.ok && lista0.data.length === 0);
    const fer0 = await C.listarFeriadosAction(db, dono);
    const saf0 = await C.listarSafrasAction(db, dono);
    check("sem feriado e sem safra as listas vêm vazias", fer0.ok && fer0.data.length === 0 && saf0.ok && saf0.data.length === 0);
    const calRota0 = await chamar(tok, R.calendario, "GET", "emporio/settings/calendar");
    check("rota GET do calendário devolve o padrão", calRota0.status === 200 && calRota0.corpo.data?.abc_limit_b === 95, j(calRota0.corpo));

    // ------------------------------------------------------------------ seção 2: vigências do regime
    console.log("\nSeção 2: vigências do regime e da dedução");
    const r1 = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-01-01", regime: "lucro_presumido" });
    check("janeiro: presumido sem dedução grava", r1.ok && r1.data.regime === "lucro_presumido" && r1.data.sales_deduction_pct === null && r1.data.valid_from === "2026-01-01", j(r1));
    const r2 = await C.salvarRegimeAction(db, fin, { company_id: empA.id, valid_from: "2026-06-01", regime: "lucro_presumido", sales_deduction_pct: 9.25 });
    check("junho: presumido com 9,25% grava (Financeiro)", r2.ok && r2.data.sales_deduction_pct === 9.25, j(r2));
    const mes = (n: number) => ({ ano: 2026, mes: n });
    const maio = await C.regimeDaEmpresaNoMes(db, empA.id, mes(5));
    const junho = await C.regimeDaEmpresaNoMes(db, empA.id, mes(6));
    const julho = await C.regimeDaEmpresaNoMes(db, empA.id, mes(7));
    const dezAnterior = await C.regimeDaEmpresaNoMes(db, empA.id, { ano: 2025, mes: 12 });
    check("maio lê a vigência de janeiro (sem dedução)", maio.regime === "lucro_presumido" && maio.sales_deduction_pct === null, j(maio));
    check("junho lê a de junho (9,25%)", junho.sales_deduction_pct === 9.25, j(junho));
    check("julho lê a de junho", julho.sales_deduction_pct === 9.25, j(julho));
    check("dezembro de 2025, antes de qualquer vigência, é nao_informado", dezAnterior.regime === "nao_informado" && dezAnterior.sales_deduction_pct === null, j(dezAnterior));
    const outraEmpresa = await C.regimeDaEmpresaNoMes(db, empB.id, mes(7));
    check("a vigência é por empresa: a outra empresa segue nao_informado", outraEmpresa.regime === "nao_informado");
    const corrige = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-06-01", regime: "lucro_presumido", sales_deduction_pct: 7 });
    check("a mesma data corrige a vigência em vez de duplicar", corrige.ok && corrige.data.id === (r2.ok ? r2.data.id : "") && (await P.emporioTaxRegime.count({ where: { company_id: empA.id } })) === 2, j(corrige));
    const lista1 = await C.listarRegimesAction(db, dono, { company_id: empA.id });
    check("a lista traz as vigências da mais recente para a mais antiga", lista1.ok && lista1.data.length === 2 && lista1.data[0].valid_from === "2026-06-01" && lista1.data[0].sales_deduction_pct === 7, j(lista1));
    const zero = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-09-01", regime: "simples_nacional", sales_deduction_pct: 0 });
    const lido0 = await C.regimeDaEmpresaNoMes(db, empA.id, mes(9));
    check("dedução 0 é um valor informado, diferente de nulo", zero.ok && lido0.sales_deduction_pct === 0 && lido0.regime === "simples_nacional", j(lido0));
    check("o Histórico tem a escrita do regime (3 gravações, uma delas correção)", (await historico("configuracoes.editar", "regime_tributario")) === 4, String(await historico("configuracoes.editar", "regime_tributario")));
    const logCorr = await P.emporioAuditLog.findFirst({ where: { tenant_id: t.id, target_type: "regime_tributario", target_id: corrige.ok ? corrige.data.id : "x" }, orderBy: { created_at: "desc" } });
    check("a correção grava o antes e o depois da dedução", Array.isArray(logCorr?.changes) && j(logCorr.changes).includes("9.25") && j(logCorr.changes).includes("7"), j(logCorr?.changes));

    const rRuimNeg = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-10-01", regime: "lucro_real", sales_deduction_pct: -1 });
    check("dedução negativa recusa em sales_deduction_pct", recusou(rRuimNeg, 422, "sales_deduction_pct"), j(rRuimNeg));
    const rRuimAlto = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-10-01", regime: "lucro_real", sales_deduction_pct: 100.01 });
    check("dedução acima de 100 recusa em sales_deduction_pct", recusou(rRuimAlto, 422, "sales_deduction_pct"), j(rRuimAlto));
    const rCem = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-10-01", regime: "lucro_real", sales_deduction_pct: 100 });
    check("dedução 100 é aceita (limite)", rCem.ok);
    const rRegime = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-11-01", regime: "mei" });
    check("regime desconhecido recusa em regime", recusou(rRegime, 422, "regime"), j(rRegime));
    const rData = await C.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2026-02-30", regime: "lucro_real" });
    check("data inexistente recusa em valid_from", recusou(rData, 422, "valid_from"), j(rData));
    const rEmp = await C.salvarRegimeAction(db, dono, { company_id: "nao-existe", valid_from: "2026-11-01", regime: "lucro_real" });
    check("empresa inexistente: 404 em company_id", recusou(rEmp, 404, "company_id"), j(rEmp));
    const rDeOutra = await C.salvarRegimeAction(db, dono, { company_id: empOutra.id, valid_from: "2026-11-01", regime: "lucro_real" });
    check("empresa de outra conta: 404 em company_id", recusou(rDeOutra, 404, "company_id"), j(rDeOutra));
    const rRota = await chamar(tok, R.regimes, "PUT", "emporio/settings/tax-regimes", { company_id: empB.id, valid_from: "2026-03-01", regime: "simples_nacional", sales_deduction_pct: 4.5 });
    check("rota PUT grava a vigência (200)", rRota.status === 200 && rRota.corpo.data?.sales_deduction_pct === 4.5, j(rRota.corpo));
    const rRotaRuim = await chamar(tok, R.regimes, "PUT", "emporio/settings/tax-regimes", { company_id: empB.id, valid_from: "2026-03-01", regime: "lucro_real", sales_deduction_pct: 101 });
    check("rota PUT recusa a dedução 101 no campo", erroDe(rRotaRuim, 422, "sales_deduction_pct"), j(rRotaRuim.corpo));
    const rRotaGet = await chamar(tok, R.regimes, "GET", `emporio/settings/tax-regimes?company_id=${empB.id}`);
    check("rota GET lista as vigências da empresa", rRotaGet.status === 200 && rRotaGet.corpo.data?.length === 1, j(rRotaGet.corpo));

    // ------------------------------------------------------------------ seção 3: calendário e ABC
    console.log("\nSeção 3: dias comerciais e limites da curva ABC");
    const c1 = await C.salvarCalendarioAction(db, dono, { commercial_weekdays: [6, 1, 1, 2, 3, 4, 5], abc_limit_a: 70, abc_limit_b: 90 });
    check("grava dias (sem repetir, em ordem) e limites", c1.ok && j(c1.data.commercial_weekdays) === "[1,2,3,4,5,6]" && c1.data.abc_limit_a === 70 && c1.data.abc_limit_b === 90 && c1.data.is_default === false, j(c1));
    const c1b = await C.lerCalendarioAction(db, fin);
    check("o Financeiro lê o que foi gravado", c1b.ok && c1b.data.abc_limit_a === 70, j(c1b));
    const cB = await C.salvarCalendarioAction(db, dono, { abc_limit_a: 95, abc_limit_b: 80 });
    check("limites 95/80 recusam em abc_limit_b", recusou(cB, 422, "abc_limit_b"), j(cB));
    const cZ = await C.salvarCalendarioAction(db, dono, { abc_limit_a: 0, abc_limit_b: 50 });
    check("limites 0/50 recusam em abc_limit_a", recusou(cZ, 422, "abc_limit_a"), j(cZ));
    const cC = await C.salvarCalendarioAction(db, dono, { abc_limit_a: 80, abc_limit_b: 100 });
    check("limites 80/100 recusam em abc_limit_b", recusou(cC, 422, "abc_limit_b"), j(cC));
    const cIgual = await C.salvarCalendarioAction(db, dono, { abc_limit_a: 90 });
    check("só o A, igual ao B gravado (90), recusa em abc_limit_a", recusou(cIgual, 422, "abc_limit_a"), j(cIgual));
    const cFrac = await C.salvarCalendarioAction(db, dono, { abc_limit_a: 70.5 });
    check("limite fracionado recusa em abc_limit_a", recusou(cFrac, 422, "abc_limit_a"), j(cFrac));
    const cDia = await C.salvarCalendarioAction(db, dono, { commercial_weekdays: [1, 7] });
    check("dia 7 recusa em commercial_weekdays", recusou(cDia, 422, "commercial_weekdays"), j(cDia));
    const cVazio = await C.salvarCalendarioAction(db, dono, { commercial_weekdays: [] });
    check("lista de dias vazia recusa em commercial_weekdays", recusou(cVazio, 422, "commercial_weekdays"), j(cVazio));
    const cDepois = await C.lerCalendarioAction(db, dono);
    check("as recusas não mudaram nada", cDepois.ok && cDepois.data.abc_limit_a === 70 && cDepois.data.abc_limit_b === 90);
    const cSoDias = await C.salvarCalendarioAction(db, dono, { commercial_weekdays: [0, 1, 2, 3, 4, 5, 6] });
    check("mudar só os dias preserva os limites", cSoDias.ok && cSoDias.data.abc_limit_a === 70 && j(cSoDias.data.commercial_weekdays) === "[0,1,2,3,4,5,6]", j(cSoDias));
    const cRota = await chamar(tokFin, R.calendario, "PUT", "emporio/settings/calendar", { abc_limit_a: 60, abc_limit_b: 85 });
    check("rota PUT grava (Financeiro)", cRota.status === 200 && cRota.corpo.data?.abc_limit_a === 60, j(cRota.corpo));
    const cRotaRuim = await chamar(tok, R.calendario, "PUT", "emporio/settings/calendar", { abc_limit_a: 95, abc_limit_b: 80 });
    check("rota PUT recusa 95/80 no campo", erroDe(cRotaRuim, 422, "abc_limit_b"), j(cRotaRuim.corpo));
    check("o Histórico tem as escritas do calendário", (await historico("configuracoes.editar", "calendario_comercial")) === 3, String(await historico("configuracoes.editar", "calendario_comercial")));

    // ------------------------------------------------------------------ seção 4: feriados
    console.log("\nSeção 4: feriados");
    const f1 = await C.criarFeriadoAction(db, dono, { date: "2026-12-25", name: "Natal" });
    check("feriado para todas as lojas grava (establishment_id nulo)", f1.ok && f1.data.establishment_id === null && f1.data.date === "2026-12-25", j(f1));
    const f1dup = await C.criarFeriadoAction(db, dono, { date: "2026-12-25", name: "Natal de novo" });
    check("mesmo dia para todas as lojas recusa (409, date)", recusou(f1dup, 409, "date", "DUPLICATE_HOLIDAY"), j(f1dup));
    const f2 = await C.criarFeriadoAction(db, fin, { date: "2026-12-25", name: "Natal, loja A fecha", establishment_id: lojaA.id });
    check("a exceção por loja convive com o geral na mesma data", f2.ok && f2.data.establishment_id === lojaA.id && f2.data.establishment_name === "Loja A M181", j(f2));
    const f2dup = await C.criarFeriadoAction(db, dono, { date: "2026-12-25", name: "Outra vez", establishment_id: lojaA.id });
    check("mesma data e mesma loja recusa (409, date)", recusou(f2dup, 409, "date", "DUPLICATE_HOLIDAY"), j(f2dup));
    const f3 = await C.criarFeriadoAction(db, dono, { date: "2026-12-25", name: "Natal na B", establishment_id: lojaB.id });
    check("outra loja na mesma data grava", f3.ok);
    const fDataRuim = await C.criarFeriadoAction(db, dono, { date: "25/12/2026", name: "Natal" });
    check("data fora do formato recusa em date", recusou(fDataRuim, 422, "date"), j(fDataRuim));
    const fNome = await C.criarFeriadoAction(db, dono, { date: "2026-12-26", name: "   " });
    check("nome vazio recusa em name", recusou(fNome, 422, "name"), j(fNome));
    const fLoja = await C.criarFeriadoAction(db, dono, { date: "2026-12-26", name: "X", establishment_id: lojaOutra.id });
    check("loja de outra conta: 404 em establishment_id", recusou(fLoja, 404, "establishment_id"), j(fLoja));
    const fLista = await C.listarFeriadosAction(db, ger);
    check("o Gerente geral lê a lista (3 feriados)", fLista.ok && fLista.data.length === 3, j(fLista));
    const fRota = await chamar(tok, R.feriados, "POST", "emporio/settings/holidays", { date: "2027-01-01", name: "Ano Novo" });
    check("rota POST cria (201)", fRota.status === 201 && fRota.corpo.data?.name === "Ano Novo", j(fRota.corpo));
    const fRotaDup = await chamar(tok, R.feriados, "POST", "emporio/settings/holidays", { date: "2027-01-01", name: "Ano Novo" });
    check("rota POST repetido: 409 em date", erroDe(fRotaDup, 409, "date"), j(fRotaDup.corpo));
    const fRem = await chamar(tok, R.feriado, "DELETE", `emporio/settings/holidays/${fRota.corpo.data?.id}`, undefined, fRota.corpo.data?.id);
    check("rota DELETE remove (200)", fRem.status === 200 && (await P.emporioHoliday.count({ where: { tenant_id: t.id } })) === 3, j(fRem.corpo));
    const fRem404 = await chamar(tok, R.feriado, "DELETE", "emporio/settings/holidays/nao-existe", undefined, "nao-existe");
    check("remover feriado que não existe: 404", erroDe(fRem404, 404), j(fRem404.corpo));
    check("o Histórico tem criar e remover feriado (5)", (await historico("configuracoes.editar", "feriado")) === 5, String(await historico("configuracoes.editar", "feriado")));

    // ------------------------------------------------------------------ seção 5: safras
    console.log("\nSeção 5: safras");
    const s1 = await C.criarSafraAction(db, dono, { name: "Safra 2026/27", starts_on: "2026-09-01", ends_on: "2027-03-31" });
    check("safra que cruza o ano grava", s1.ok && s1.data.starts_on === "2026-09-01" && s1.data.ends_on === "2027-03-31", j(s1));
    const sAntes = await C.criarSafraAction(db, dono, { name: "Invertida", starts_on: "2026-09-01", ends_on: "2026-08-31" });
    check("fim antes do início recusa em ends_on", recusou(sAntes, 422, "ends_on"), j(sAntes));
    const sUm = await C.criarSafraAction(db, fin, { name: "Um dia", starts_on: "2026-09-01", ends_on: "2026-09-01" });
    check("safra de um dia é aceita", sUm.ok);
    const sNome = await C.criarSafraAction(db, dono, { name: "", starts_on: "2026-09-01", ends_on: "2026-09-02" });
    check("nome vazio recusa em name", recusou(sNome, 422, "name"), j(sNome));
    const sDt = await C.criarSafraAction(db, dono, { name: "Ruim", starts_on: "2026-13-01", ends_on: "2026-09-02" });
    check("início inválido recusa em starts_on", recusou(sDt, 422, "starts_on"), j(sDt));
    const sRotaRuim = await chamar(tok, R.safras, "POST", "emporio/settings/harvests", { name: "Invertida", starts_on: "2026-09-01", ends_on: "2026-08-31" });
    check("rota POST recusa fim antes do início em ends_on", erroDe(sRotaRuim, 422, "ends_on"), j(sRotaRuim.corpo));
    const sRota = await chamar(tok, R.safras, "POST", "emporio/settings/harvests", { name: "Safrinha", starts_on: "2027-04-01", ends_on: "2027-07-31" });
    check("rota POST cria (201)", sRota.status === 201, j(sRota.corpo));
    const sLista = await chamar(tok, R.safras, "GET", "emporio/settings/harvests");
    check("rota GET lista as 3 safras, a mais recente primeiro", sLista.status === 200 && sLista.corpo.data?.length === 3 && sLista.corpo.data[0].name === "Safrinha", j(sLista.corpo));
    const sRem = await chamar(tok, R.safra, "DELETE", `emporio/settings/harvests/${sRota.corpo.data?.id}`, undefined, sRota.corpo.data?.id);
    check("rota DELETE remove", sRem.status === 200 && (await P.emporioHarvest.count({ where: { tenant_id: t.id } })) === 2, j(sRem.corpo));
    check("o Histórico tem criar e remover safra (4)", (await historico("configuracoes.editar", "safra")) === 4, String(await historico("configuracoes.editar", "safra")));

    // ------------------------------------------------------------------ seção 6: permissão
    console.log("\nSeção 6: quem escreve");
    const totalHist = (await P.emporioAuditLog.count({ where: { tenant_id: t.id } })) as number;
    const totais = async () => [
      await P.emporioTaxRegime.count({ where: { tenant_id: t.id } }),
      await P.emporioHoliday.count({ where: { tenant_id: t.id } }),
      await P.emporioHarvest.count({ where: { tenant_id: t.id } }),
    ];
    const antesTot = await totais();
    for (const [papel, ator, tk] of [["Gerente geral", ger, tokGer], ["Vendedor", vend, tokVend]] as const) {
      const a = await C.salvarRegimeAction(db, ator, { company_id: empA.id, valid_from: "2027-01-01", regime: "lucro_real" });
      check(`${papel} não grava regime (403)`, recusou(a, 403), j(a));
      const b = await C.salvarCalendarioAction(db, ator, { abc_limit_a: 50 });
      check(`${papel} não grava calendário (403)`, recusou(b, 403), j(b));
      const c = await C.criarFeriadoAction(db, ator, { date: "2027-05-01", name: "Trabalho" });
      check(`${papel} não cria feriado (403)`, recusou(c, 403), j(c));
      const d = await C.criarSafraAction(db, ator, { name: "X", starts_on: "2027-01-01", ends_on: "2027-02-01" });
      check(`${papel} não cria safra (403)`, recusou(d, 403), j(d));
      const e = await C.removerFeriadoAction(db, ator, f1.ok ? f1.data.id : "x");
      check(`${papel} não remove feriado (403)`, recusou(e, 403), j(e));
      const f = await C.removerSafraAction(db, ator, s1.ok ? s1.data.id : "x");
      check(`${papel} não remove safra (403)`, recusou(f, 403), j(f));
      const r = await chamar(tk, R.regimes, "PUT", "emporio/settings/tax-regimes", { company_id: empA.id, valid_from: "2027-01-01", regime: "lucro_real" });
      check(`${papel}: a rota PUT do regime devolve 403`, erroDe(r, 403), j(r.corpo));
      const r2b = await chamar(tk, R.calendario, "PUT", "emporio/settings/calendar", { abc_limit_a: 50 });
      check(`${papel}: a rota PUT do calendário devolve 403`, erroDe(r2b, 403), j(r2b.corpo));
    }
    check("os 403 não gravaram nada", j(await totais()) === j(antesTot) && (await P.emporioAuditLog.count({ where: { tenant_id: t.id } })) === totalHist);
    const donoRem = await C.removerFeriadoAction(db, dono, f3.ok ? f3.data.id : "x");
    check("o Dono remove feriado", donoRem.ok);

    // ------------------------------------------------------------------ seção 7: isolamento
    console.log("\nSeção 7: isolamento entre contas");
    const outraRegimes = await C.listarRegimesAction(dbOutra, donoOutra);
    const outraFer = await C.listarFeriadosAction(dbOutra, donoOutra);
    const outraSaf = await C.listarSafrasAction(dbOutra, donoOutra);
    const outraCal = await C.lerCalendarioAction(dbOutra, donoOutra);
    check("a outra conta não vê regime, feriado nem safra", outraRegimes.ok && outraRegimes.data.length === 0 && outraFer.ok && outraFer.data.length === 0 && outraSaf.ok && outraSaf.data.length === 0);
    check("a outra conta segue com o calendário neutro", outraCal.ok && outraCal.data.is_default === true && outraCal.data.abc_limit_a === 80, j(outraCal));
    const outraRegime = await C.regimeDaEmpresaNoMes(dbOutra, empA.id, mes(7));
    check("a outra conta lendo a empresa daqui recebe nao_informado", outraRegime.regime === "nao_informado" && outraRegime.sales_deduction_pct === null, j(outraRegime));
    const delCruzado = await C.removerFeriadoAction(dbOutra, donoOutra, f1.ok ? f1.data.id : "x");
    const delCruzadoS = await C.removerSafraAction(dbOutra, donoOutra, s1.ok ? s1.data.id : "x");
    check("a outra conta não remove feriado nem safra daqui (404)", recusou(delCruzado, 404) && recusou(delCruzadoS, 404), j([delCruzado, delCruzadoS]));
    const rotaOutra = await chamar(tokOutra, R.regimes, "GET", `emporio/settings/tax-regimes?company_id=${empA.id}`);
    check("rota: a outra conta pedindo a empresa daqui recebe 404 em company_id", erroDe(rotaOutra, 404, "company_id"), j(rotaOutra.corpo));
    const rotaOutraFer = await chamar(tokOutra, R.feriados, "GET", "emporio/settings/holidays");
    check("rota: a lista de feriados da outra conta vem vazia", rotaOutraFer.status === 200 && rotaOutraFer.corpo.data?.length === 0, j(rotaOutraFer.corpo));
    const aindaLa = await P.emporioHoliday.count({ where: { tenant_id: t.id } });
    check("nada daqui foi apagado", aindaLa === 2, String(aindaLa));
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
}

main()
  .then(() => {
    if (falhas > 0) {
      console.log(`\n❌ M181: ${falhas} falha(s)`);
      process.exit(1);
    }
    console.log("\n✅ M181 completo");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
