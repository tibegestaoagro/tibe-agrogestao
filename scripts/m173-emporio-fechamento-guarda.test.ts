import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { podeFechamento, PERMISSOES_FECHAMENTO, type PapelEmporio } from "../src/lib/emporio/papel";

exigirBancoLocal();

/**
 * M173: Módulo 39 (Empório), Documento Mestre, Entrega 6a: fechamento financeiro do mês (C104 a C113).
 * Roda: `npm run test:m173`
 *
 * Seção 1 (Task 1, sem banco): a tabela de `podeFechamento`. As seções com banco entram na Task 2.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M173: Módulo 39 (Empório), Entrega 6a: fechamento do mês\n");

console.log("Seção 1: podeFechamento (C105), sem banco");
for (const qual of PERMISSOES_FECHAMENTO) {
  check(`dono sempre pode ${qual}`, podeFechamento("dono", [], qual) && podeFechamento("dono", [qual], qual));
  check(`financeiro sem negadas pode ${qual}`, podeFechamento("financeiro", [], qual));
  check(`financeiro com ${qual} negada não pode`, !podeFechamento("financeiro", [qual], qual));
  const outras = PERMISSOES_FECHAMENTO.filter((q) => q !== qual);
  check(`financeiro com as outras negadas ainda pode ${qual}`, podeFechamento("financeiro", outras, qual));
  for (const papel of ["gerente_geral", "gestor", "vendedor", "caixa"] as PapelEmporio[]) {
    check(`${papel} nunca pode ${qual}`, !podeFechamento(papel, [], qual));
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Seções 2 a 6 (Task 2, com banco): mês, guarda, fechar, retrato, reabrir e rota.
// ---------------------------------------------------------------------------------------------------------------------

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);
let seq = 0;
const chave = (p: string) => `m173-${p}-${stamp}-${(seq += 1)}`;

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST", url: string, corpo?: unknown, id?: string): Promise<Resp> {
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
  const F = await import("@/lib/emporio/fechamento");
  const M = await import("@/lib/emporio/mes");
  const Fx = await import("@/lib/actions/emporio-financeiro");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    lista: () => import("@/app/api/v1/emporio/finance/period-closes/route"),
    previa: () => import("@/app/api/v1/emporio/finance/period-closes/preview/route"),
    reabrir: () => import("@/app/api/v1/emporio/finance/period-closes/[id]/reopen/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const atual = M.mesAtualEmBrasilia();
    const mesAtual = M.textoDoMes(atual);
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const mesRetrasado = M.textoDoMes(M.somarMeses(atual, -2));
    const mesPassadoPorExtenso = F.mesPorExtenso(mesPassado);

    const t = await prisma.tenant.create({
      data: { name: `M173 ${stamp}`, document: `M173${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M173" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M173" } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M173", company_id: empA.id } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja B M173", company_id: empB.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M173 ${suf}`, email: `m173-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const finRow = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const finSemFecharRow = await mkUser("fin-sf", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [], emporio_close_denied: ["fechar_financeiro"] });
    const finSemReabrirRow = await mkUser("fin-sr", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [], emporio_close_denied: ["reabrir_financeiro"] });
    const gerRow = await mkUser("ger", "ADMIN");
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokSemFechar = await token(finSemFecharRow.email);
    const tokSemReabrir = await token(finSemReabrirRow.email);
    const tokGer = await token(gerRow.email);
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const contaA = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M173 Conta A ${stamp}`, company_id: empA.id } });
    const contaB = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M173 Conta B ${stamp}`, company_id: empB.id } });
    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, ...extra } });
    // Saldo de abertura (mês retrasado) e dois movimentos do mês passado, sem carimbo.
    await mov({ bank_account_id: contaA.id, direction: "entrada", amount: 500, origin: "implantacao", occurred_at: new Date(`${mesRetrasado}-10T15:00:00.000Z`) });
    await mov({ bank_account_id: contaA.id, direction: "entrada", amount: 1000, origin: "lancamento_direto", occurred_at: new Date(`${mesPassado}-05T15:00:00.000Z`) });
    await mov({ bank_account_id: contaA.id, direction: "saida", amount: 200, origin: "lancamento_direto", occurred_at: new Date(`${mesPassado}-20T15:00:00.000Z`) });
    const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M173 cliente ${stamp}` } });
    const liq = await P.emporioSettlement.create({ data: { tenant_id: t.id, kind: "receber", occurred_at: new Date(`${mesPassado}-10T15:00:00.000Z`) } });
    await P.emporioCheck.create({
      data: { tenant_id: t.id, settlement_id: liq.id, customer_id: cliente.id, establishment_id: lojaA.id, holder_name: "Emitente M173", amount: 30, status: "recebido", created_at: new Date(`${mesPassado}-12T15:00:00.000Z`) },
    });

    const fechar = (tk: string, corpo: Dado) => chamar(tk, R.lista, "POST", "emporio/finance/period-closes", corpo);
    const reabrir = (tk: string, id: string, corpo: Dado) => chamar(tk, R.reabrir, "POST", `emporio/finance/period-closes/${id}/reopen`, corpo, id);
    const guarda = (efeitos: Dado[]) => runSerializableTenantTransaction(db, (tx: Dado) => F.guardaDoPeriodo(tx, efeitos));
    const linhasDe = (companyId: string, month: string, kind = "financeiro") =>
      P.emporioPeriodClose.findMany({ where: { company_id: companyId, month, kind }, orderBy: { created_at: "asc" } }) as Promise<Dado[]>;

    // ------------------------------------------------------------------ seção 2: o mês
    console.log("\nSeção 2: mesDe (C106)");
    check("mesDe de 30/11 às 23:30 em Brasília é 2026-11", F.mesDe("2026-11-30T23:30:00-03:00") === "2026-11");
    check("mesDe de 01/12 às 02:30Z (23:30 do dia 30 em Brasília) é 2026-11", F.mesDe("2026-12-01T02:30:00Z") === "2026-11");
    check("mesDe de 01/12 às 03:00Z (meia-noite em Brasília) é 2026-12", F.mesDe("2026-12-01T03:00:00Z") === "2026-12");
    check("mesDe do dia de calendário '2026-12-01' é 2026-12", F.mesDe("2026-12-01") === "2026-12");
    check("mesDe de um Date à meia-noite UTC (dia de calendário) vale o próprio dia", F.mesDe(new Date("2026-12-01T00:00:00.000Z")) === "2026-12");

    // ------------------------------------------------------------------ seção 3: fechar
    console.log("\nSeção 3: fechar o financeiro do mês");
    const k1 = chave("fecha");
    const antesDeFechar = await guarda([{ companyId: empA.id, data: `${mesPassado}-15`, tipo: "financeiro", field: "paid_on" }]);
    check("sem nenhuma linha de fechamento a guarda passa (nada muda)", antesDeFechar.ok);
    const lista0 = await chamar(tok, R.lista, "GET", "emporio/finance/period-closes");
    check("sem fechamento a lista vem vazia", lista0.status === 200 && Array.isArray(lista0.corpo.data) && lista0.corpo.data.length === 0, j(lista0.corpo));

    const corrente = await fechar(tok, { company_id: empA.id, month: mesAtual });
    check("fechar o mês corrente recusa MES_NAO_TERMINOU (422, month)", erroDe(corrente, 422, "month", "MES_NAO_TERMINOU"), j(corrente.corpo));
    const futuro = await fechar(tok, { company_id: empA.id, month: M.textoDoMes(M.somarMeses(atual, 1)) });
    check("fechar mês futuro também recusa MES_NAO_TERMINOU", erroDe(futuro, 422, "month", "MES_NAO_TERMINOU"), j(futuro.corpo));
    const mesRuim = await fechar(tok, { company_id: empA.id, month: "2026-13" });
    check("mês inválido recusa no campo month", erroDe(mesRuim, 422, "month"), j(mesRuim.corpo));
    const semEmpresa = await fechar(tok, { company_id: "nao-existe", month: mesPassado });
    check("empresa inexistente: 404 em company_id", erroDe(semEmpresa, 404, "company_id"), j(semEmpresa.corpo));
    // Desde a Entrega 6b o `economico` fecha (suíte m178); aqui a recusa vale para um tipo que não existe.
    const eco = await fechar(tok, { company_id: empA.id, month: mesPassado, kind: "outro" });
    check("rota: kind desconhecido recusa VALIDATION_ERROR (422, kind)", erroDe(eco, 422, "kind", "VALIDATION_ERROR"), j(eco.corpo));
    check("nada foi gravado pelas recusas", (await linhasDe(empA.id, mesPassado)).length === 0 && (await P.emporioPeriodClose.count({ where: { tenant_id: t.id } })) === 0);

    const negSem = await fechar(tokSemFechar, { company_id: empA.id, month: mesPassado });
    check("Financeiro com fechar_financeiro negada recebe 403", erroDe(negSem, 403), j(negSem.corpo));
    const negGer = await fechar(tokGer, { company_id: empA.id, month: mesPassado });
    check("Gerente geral recebe 403", erroDe(negGer, 403), j(negGer.corpo));
    check("os 403 não gravaram nada", (await linhasDe(empA.id, mesPassado)).length === 0);

    const f1 = await fechar(tok, { company_id: empA.id, month: mesPassado, operation_key: k1 });
    check("Dono fecha o mês passado da empresa A: 201", f1.status === 201 && f1.corpo.data?.kind === "financeiro" && f1.corpo.data?.month === mesPassado, j(f1.corpo));
    const f1b = await fechar(tok, { company_id: empA.id, month: mesPassado, operation_key: k1 });
    check("a mesma operation_key duas vezes: 200 com o mesmo id", f1b.status === 200 && f1b.corpo.data?.id === f1.corpo.data?.id, j(f1b.corpo));
    check("a mesma operation_key grava uma linha só", (await linhasDe(empA.id, mesPassado)).length === 1);
    const f1c = await fechar(tok, { company_id: empA.id, month: mesPassado, operation_key: chave("outra") });
    check("fechar duas vezes (outra chave) recusa JA_FECHADO (409, month)", erroDe(f1c, 409, "month", "JA_FECHADO"), j(f1c.corpo));
    const f1d = await fechar(tok, { company_id: empA.id, month: mesPassado });
    check("fechar duas vezes (sem chave) recusa JA_FECHADO", erroDe(f1d, 409, "month", "JA_FECHADO"), j(f1d.corpo));
    const f1e = await fechar(tok, { company_id: empB.id, month: mesPassado, operation_key: k1 });
    check("a chave de outra operação recusa CONFLICT em operation_key", erroDe(f1e, 409, "operation_key", "CONFLICT"), j(f1e.corpo));
    const linha1 = (await linhasDe(empA.id, mesPassado))[0];
    check("a linha grava quem fechou, o tipo e o mês", linha1?.closed_by_user_id === ownerRow.id && linha1?.kind === "financeiro" && linha1?.month === mesPassado && linha1?.reopened_at === null);

    // ------------------------------------------------------------------ seção 4: a guarda
    console.log("\nSeção 4: guardaDoPeriodo (C107)");
    const fraseFin = `O financeiro de ${mesPassadoPorExtenso} da empresa AGROMAX M173 está fechado. Use uma data de um mês aberto ou peça para reabrir o mês.`;
    const g1 = (await guarda([{ companyId: empA.id, data: `${mesPassado}-15`, tipo: "financeiro", field: "paid_on" }])) as Dado;
    check("financeiro do mês fechado na empresa A recusa PERIODO_FECHADO (409) no field dado", !g1.ok && g1.code === "PERIODO_FECHADO" && g1.status === 409 && g1.field === "paid_on", j(g1));
    check("a frase é a da C107", !g1.ok && g1.message === fraseFin, g1.message);
    const g1b = (await guarda([{ companyId: empA.id, data: new Date(`${mesPassado}-15T15:00:00.000Z`), tipo: "financeiro", field: "occurred_at" }])) as Dado;
    check("um Date do meio do mês também recusa", !g1b.ok && g1b.code === "PERIODO_FECHADO", j(g1b));
    check("o econômico de A no mês passado passa", (await guarda([{ companyId: empA.id, data: `${mesPassado}-15`, tipo: "economico", field: "sold_at" }])).ok);
    check("o financeiro de A no mês corrente passa", (await guarda([{ companyId: empA.id, data: `${mesAtual}-01`, tipo: "financeiro", field: "paid_on" }])).ok);
    check("o financeiro de A no mês retrasado (aberto) passa: meses fecham em qualquer ordem", (await guarda([{ companyId: empA.id, data: `${mesRetrasado}-15`, tipo: "financeiro", field: "paid_on" }])).ok);
    check("o financeiro de B no mês passado passa", (await guarda([{ companyId: empB.id, data: `${mesPassado}-15`, tipo: "financeiro", field: "paid_on" }])).ok);
    check("lista vazia passa", (await guarda([])).ok);
    const gMix = (await guarda([
      { companyId: empB.id, data: `${mesPassado}-15`, tipo: "financeiro", field: "a" },
      { companyId: empA.id, data: `${mesPassado}-16`, tipo: "financeiro", field: "b" },
    ])) as Dado;
    check("com vários efeitos, recusa no field do que cai no mês fechado", !gMix.ok && gMix.field === "b", j(gMix));
    const gAntiga = (await guarda([
      { companyId: empA.id, data: `${mesAtual}-02`, tipo: "financeiro", field: "occurred_on" },
      { companyId: empA.id, data: `${mesPassado}-28`, tipo: "financeiro", field: "occurred_on_antiga" },
    ])) as Dado;
    check("a data antiga de uma correção também é conferida", !gAntiga.ok && gAntiga.field === "occurred_on_antiga", j(gAntiga));

    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "economico", closed_at: new Date(), snapshot: {} } });
    const gEco = (await guarda([{ companyId: empA.id, data: `${mesPassado}-15`, tipo: "economico", field: "sold_at" }])) as Dado;
    check("um econômico fechado recusa o efeito econômico com 'O resultado de ...'", !gEco.ok && gEco.code === "PERIODO_FECHADO" && gEco.message.startsWith(`O resultado de ${mesPassadoPorExtenso} da empresa AGROMAX M173 está fechado.`), j(gEco));
    check("e o financeiro de A segue recusado só pelo financeiro", !((await guarda([{ companyId: empA.id, data: `${mesPassado}-15`, tipo: "financeiro", field: "x" }])) as Dado).ok);
    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empB.id, month: mesPassado, kind: "economico", closed_at: new Date(), reopened_at: new Date(), reopen_reason: "teste", snapshot: {} } });
    check("uma linha reaberta não recusa", (await guarda([{ companyId: empB.id, data: `${mesPassado}-15`, tipo: "economico", field: "sold_at" }])).ok);

    const helpers = await runSerializableTenantTransaction(db, async (tx: Dado) => ({
      loja: await F.empresaDaLoja(tx, lojaA.id),
      conta: await F.empresaDaConta(tx, contaB.id),
    }));
    check("empresaDaLoja e empresaDaConta devolvem a empresa", helpers.loja === empA.id && helpers.conta === empB.id);
    const tituloComLoja = await P.financialEntry.findFirst({ where: { tenant_id: t.id } });
    check("empresaDoTitulo de um título inexistente é nulo", (await runSerializableTenantTransaction(db, (tx: Dado) => F.empresaDoTitulo(tx, "nao-existe"))) === null && tituloComLoja === null);

    // ------------------------------------------------------------------ seção 5: o retrato
    console.log("\nSeção 5: o retrato (C110)");
    const snap = linha1?.snapshot as Dado;
    const extrato = (await Fx.lerExtratoDaContaAction(db, ator, { bank_account_id: contaA.id, de: new Date(`${mesPassado}-01T00:00:00.000Z`), ate: new Date(Date.UTC(atual.ano, atual.mes - 1, 0)) })) as Dado;
    const lugarA = (snap?.summary?.places as Dado[] | undefined)?.find((p) => p.id === contaA.id);
    check("o resumo traz a conta A com o saldo inicial de 500", lugarA?.kind === "conta" && lugarA.opening_balance === 500, j(snap?.summary));
    check("entradas 1000, saídas 200, saldo final 1300", lugarA?.inflow === 1000 && lugarA?.outflow === 200 && lugarA?.closing_balance === 1300, j(lugarA));
    check("o saldo inicial e o final batem com o extrato do mês", extrato.ok && extrato.data.opening_balance === lugarA?.opening_balance && extrato.data.closing_balance === lugarA?.closing_balance, j(extrato.ok ? extrato.data.closing_balance : extrato));
    check("a conta B, sem movimento, não entra no resumo da empresa A", !(snap?.summary?.places as Dado[] | undefined)?.some((p) => p.id === contaB.id));
    check("pendência: 2 movimentos do mês sem carimbo, de 1200 no total", snap?.pendencias?.unreconciled?.count === 2 && snap?.pendencias?.unreconciled?.total === 1200, j(snap?.pendencias?.unreconciled));
    check("pendência: 1 cheque recebido e não compensado, de 30", snap?.pendencias?.checks_not_cleared?.count === 1 && snap?.pendencias?.checks_not_cleared?.total === 30, j(snap?.pendencias?.checks_not_cleared));
    check("o retrato guarda a empresa e o mês", snap?.company?.id === empA.id && snap?.month === mesPassado);

    const previa = await chamar(tok, R.previa, "GET", `emporio/finance/period-closes/preview?company_id=${empA.id}&month=${mesPassado}`);
    const placeA = (previa.corpo.data?.summary?.places as Dado[] | undefined)?.find((p) => p.id === contaA.id);
    check("a prévia devolve o mesmo retrato, sem gravar", previa.status === 200 && placeA?.closing_balance === 1300 && previa.corpo.data?.pendencias?.unreconciled?.count === 2, j(previa.corpo).slice(0, 300));
    const previaB = await chamar(tok, R.previa, "GET", `emporio/finance/period-closes/preview?company_id=${empB.id}&month=${mesPassado}`);
    check("a prévia da empresa B não traz nada da A", previaB.status === 200 && (previaB.corpo.data?.summary?.places as Dado[]).length === 0 && previaB.corpo.data?.pendencias?.checks_not_cleared?.count === 0, j(previaB.corpo));
    const previaRuim = await chamar(tok, R.previa, "GET", `emporio/finance/period-closes/preview?company_id=${empA.id}&month=2026-99`);
    check("prévia com mês inválido recusa no campo month", erroDe(previaRuim, 422, "month"), j(previaRuim.corpo));
    const previaGer = await chamar(tokGer, R.previa, "GET", `emporio/finance/period-closes/preview?company_id=${empA.id}&month=${mesPassado}`);
    check("Gerente geral não lê a prévia (403)", erroDe(previaGer, 403), j(previaGer.corpo));

    // ------------------------------------------------------------------ seção 6: reabrir
    console.log("\nSeção 6: reabrir e fechar de novo");
    const r0 = await reabrir(tok, linha1.id, { reason: "   " });
    check("sem motivo recusa no field reason (422)", erroDe(r0, 422, "reason"), j(r0.corpo));
    const rLongo = await reabrir(tok, linha1.id, { reason: "x".repeat(301) });
    check("motivo com mais de 300 caracteres recusa no field reason", erroDe(rLongo, 422, "reason"), j(rLongo.corpo));
    const rGer = await reabrir(tokGer, linha1.id, { reason: "teste" });
    check("Gerente geral não reabre (403)", erroDe(rGer, 403), j(rGer.corpo));
    const rNeg = await reabrir(tokSemReabrir, linha1.id, { reason: "teste" });
    check("Financeiro com reabrir_financeiro negada recebe 403", erroDe(rNeg, 403), j(rNeg.corpo));
    const rNao = await reabrir(tok, "nao-existe", { reason: "teste" });
    check("fechamento inexistente: 404 em close_id", erroDe(rNao, 404, "close_id"), j(rNao.corpo));
    check("as recusas não reabriram nada", (await linhasDe(empA.id, mesPassado))[0].reopened_at === null);

    const kr = chave("reabre");
    const r1 = await reabrir(tokSemFechar, linha1.id, { reason: "Faltou uma conta", operation_key: kr });
    check("Financeiro sem fechar (mas com reabrir) reabre: 200", r1.status === 200 && r1.corpo.data?.id === linha1.id, j(r1.corpo));
    const r1b = await reabrir(tokSemFechar, linha1.id, { reason: "Faltou uma conta", operation_key: kr });
    check("a mesma operation_key devolve o mesmo resultado (200)", r1b.status === 200 && r1b.corpo.data?.id === linha1.id, j(r1b.corpo));
    const r2 = await reabrir(tok, linha1.id, { reason: "de novo" });
    check("reabrir duas vezes recusa JA_REABERTO (409, close_id)", erroDe(r2, 409, "close_id", "JA_REABERTO"), j(r2.corpo));
    const reaberta = (await linhasDe(empA.id, mesPassado))[0];
    check("a linha grava quando, quem e o motivo", reaberta.reopened_at !== null && reaberta.reopened_by_user_id === finSemFecharRow.id && reaberta.reopen_reason === "Faltou uma conta");
    check("depois de reabrir, a guarda libera o financeiro de A", (await guarda([{ companyId: empA.id, data: `${mesPassado}-15`, tipo: "financeiro", field: "paid_on" }])).ok);
    const retardado = await fechar(tok, { company_id: empA.id, month: mesPassado, operation_key: k1 });
    check("retry atrasado do fechar com a chave de uma linha já reaberta: 409 CONFLICT em operation_key", erroDe(retardado, 409, "operation_key", "CONFLICT"), j(retardado.corpo));
    check("e esse retry não criou linha nova nem fechou o mês", (await linhasDe(empA.id, mesPassado)).length === 1 && (await linhasDe(empA.id, mesPassado))[0].reopened_at !== null);

    const f2 = await fechar(tok, { company_id: empA.id, month: mesPassado });
    check("fechar de novo cria a segunda linha (201)", f2.status === 201 && f2.corpo.data?.id !== linha1.id, j(f2.corpo));
    const duas = await linhasDe(empA.id, mesPassado);
    check("duas linhas: a primeira reaberta, a segunda vigente", duas.length === 2 && duas[0].reopened_at !== null && duas[1].reopened_at === null);
    check("e a guarda volta a recusar", !((await guarda([{ companyId: empA.id, data: `${mesPassado}-15`, tipo: "financeiro", field: "paid_on" }])) as Dado).ok);

    const hist = (await P.emporioAuditLog.findMany({
      where: { tenant_id: t.id, action: { startsWith: "fechamento." }, target_id: { in: duas.map((d: Dado) => d.id) } },
      orderBy: { created_at: "asc" },
    })) as Dado[];
    check("o Histórico tem fechamento.fechar, fechamento.reabrir e fechamento.fechar", hist.map((h) => h.action).join(",") === "fechamento.fechar,fechamento.reabrir,fechamento.fechar", j(hist.map((h) => h.action)));
    check("a frase do Histórico diz a empresa, o mês e o tipo", /financeiro/.test(hist[0]?.summary ?? "") && (hist[0]?.summary ?? "").includes("AGROMAX M173") && (hist[0]?.summary ?? "").includes(mesPassadoPorExtenso), hist[0]?.summary);
    check("a frase da reabertura leva o motivo", (hist[1]?.summary ?? "").includes("Faltou uma conta"));

    // ------------------------------------------------------------------ clique duplo e lista
    console.log("\nSeção 7: clique duplo e a lista");
    const kd = chave("duplo");
    const [d1, d2] = await Promise.all([
      fechar(tokFin, { company_id: empB.id, month: mesPassado, operation_key: kd }),
      fechar(tokFin, { company_id: empB.id, month: mesPassado, operation_key: kd }),
    ]);
    check("clique duplo com a mesma chave: as duas respostas são sucesso", [d1, d2].every((r) => r.status === 200 || r.status === 201), `${d1.status} ${d2.status} ${j(d1.corpo)} ${j(d2.corpo)}`);
    check("clique duplo grava uma linha só", (await linhasDe(empB.id, mesPassado)).length === 1);
    const listaA = await chamar(tokFin, R.lista, "GET", `emporio/finance/period-closes?company_id=${empA.id}&year=${mesPassado.slice(0, 4)}`);
    const itens = (listaA.corpo.data as Dado[] | undefined) ?? [];
    check("a lista da empresa A traz as três linhas (2 financeiro e 1 econômico), só da A", listaA.status === 200 && itens.length === 3 && itens.every((i) => i.company_id === empA.id), j(listaA.corpo).slice(0, 300));
    check("a lista marca qual está vigente e traz quem fechou", itens.filter((i) => i.kind === "financeiro" && i.active).length === 1 && itens.some((i) => i.closed_by === "M173 own"));
    const listaGer = await chamar(tokGer, R.lista, "GET", "emporio/finance/period-closes");
    check("Gerente geral não lê a lista (403)", erroDe(listaGer, 403), j(listaGer.corpo));
    const listaAno = await chamar(tok, R.lista, "GET", `emporio/finance/period-closes?year=2001`);
    check("ano sem fechamento: lista vazia", listaAno.status === 200 && (listaAno.corpo.data as Dado[]).length === 0);
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.emporioPeriodClose.deleteMany({ where: { tenant_id: id } });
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
      console.log(`\n❌ M173: ${falhas} falha(s)`);
      process.exit(1);
    }
    console.log("\n✅ M173 completo");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
