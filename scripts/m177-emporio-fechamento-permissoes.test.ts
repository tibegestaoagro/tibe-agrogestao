import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M177: Módulo 39 (Empório), Documento Mestre, Entrega 6a, Task 6: as permissões de fechar e reabrir mês (C105, C112).
 * Roda: `npm run test:m177`
 *
 * A rota `PATCH /api/v1/emporio/team/:userId/close-permissions`: só o Dono grava, só vale para Financeiro, a lista
 * é conferida, o Histórico guarda `equipe.permissoes_fechamento` e a permissão negada vira 403 em fechar.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, userId?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, userId === undefined ? undefined : { params: Promise.resolve({ userId, id: userId }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture, papelFinanceiro } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = {
    permissoes: () => import("@/app/api/v1/emporio/team/[userId]/close-permissions/route"),
    equipe: () => import("@/app/api/v1/emporio/team/route"),
    fechar: () => import("@/app/api/v1/emporio/finance/period-closes/route"),
  };

  try {
    const t = await prisma.tenant.create({
      data: { name: `M177 ${stamp}`, document: `M177${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M177" } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M177 ${suf}`, email: `m177-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const dono = await mkUser("own", "OWNER");
    const fin = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const finOutro = await mkUser("fin2", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const ger = await mkUser("ger", "ADMIN");
    const vend = await mkUser("vend", "OPERADOR");
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokDono = await token(dono.email);
    const tokFin = await token(fin.email);
    const tokGer = await token(ger.email);

    const patch = (tk: string, id: string, corpo: unknown) => chamar(tk, R.permissoes, "PATCH", `emporio/team/${id}/close-permissions`, corpo, id);
    const negadasDe = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).emporio_close_denied;
    const mesPassado = M.textoDoMes(M.somarMeses(M.mesAtualEmBrasilia(), -1));

    console.log("🔒 M177: Módulo 39 (Empório), Entrega 6a: permissões de fechar e reabrir mês\n");

    console.log("Seção 1: quem grava");
    const padrao = await negadasDe(fin.id);
    check("todo Financeiro nasce sem negadas (tem as quatro)", padrao.length === 0, j(padrao));
    const semDono = await patch(tokFin, fin.id, { denied: [] });
    check("o próprio Financeiro não grava (403)", semDono.status === 403, j(semDono.corpo));
    const gerente = await patch(tokGer, fin.id, { denied: ["fechar_financeiro"] });
    check("o Gerente geral não grava (403)", gerente.status === 403, j(gerente.corpo));
    check("nada mudou depois das recusas", (await negadasDe(fin.id)).length === 0);

    console.log("\nSeção 2: o Dono grava");
    const ok1 = await patch(tokDono, fin.id, { denied: ["reabrir_financeiro", "fechar_financeiro"] });
    check("o Dono nega duas (200)", ok1.status === 200, j(ok1.corpo));
    check("a resposta traz as negadas na ordem das permissões", j(ok1.corpo?.data?.denied) === j(["fechar_financeiro", "reabrir_financeiro"]), j(ok1.corpo));
    check("o banco guarda as duas", j(await negadasDe(fin.id)) === j(["fechar_financeiro", "reabrir_financeiro"]), j(await negadasDe(fin.id)));
    const outro = await negadasDe(finOutro.id);
    check("o outro Financeiro não muda", outro.length === 0);
    const hist = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "equipe.permissoes_fechamento" } });
    check("o Histórico guarda uma linha equipe.permissoes_fechamento", hist.length === 1, String(hist.length));
    const repetido = await patch(tokDono, fin.id, { denied: ["fechar_financeiro", "reabrir_financeiro"] });
    check("repetir a mesma lista é 200 e não duplica o Histórico", repetido.status === 200 && (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "equipe.permissoes_fechamento" } })) === 1);

    console.log("\nSeção 3: o efeito em fechar");
    const recusaFechar = await chamar(tokFin, R.fechar, "POST", "emporio/finance/period-closes", { company_id: emp.id, month: mesPassado });
    check("Financeiro com fechar_financeiro negada recebe 403 ao fechar", recusaFechar.status === 403, j(recusaFechar.corpo));
    const volta = await patch(tokDono, fin.id, { denied: [] });
    check("o Dono marca de novo (lista vazia)", volta.status === 200 && (await negadasDe(fin.id)).length === 0, j(volta.corpo));
    const fecha = await chamar(tokFin, R.fechar, "POST", "emporio/finance/period-closes", { company_id: emp.id, month: mesPassado });
    check("com a permissão de volta, o Financeiro fecha (201)", fecha.status === 201, j(fecha.corpo));
    const eq = await chamar(tokDono, R.equipe, "GET", "emporio/team");
    const linhaFin = (eq.corpo?.data?.users ?? []).find((u: Dado) => u.id === fin.id);
    check("GET team traz emporio_close_denied", Array.isArray(linhaFin?.emporio_close_denied), j(linhaFin));

    console.log("\nSeção 4: recusas de conteúdo");
    const ruim = await patch(tokDono, fin.id, { denied: ["fechar_tudo"] });
    check("permissão desconhecida: 422 em denied", ruim.status === 422 && ruim.corpo?.error?.field === "denied", j(ruim.corpo));
    const naoLista = await patch(tokDono, fin.id, { denied: "fechar_financeiro" });
    check("denied que não é lista: 422", naoLista.status === 422, j(naoLista.corpo));
    const gerenteAlvo = await patch(tokDono, ger.id, { denied: ["fechar_financeiro"] });
    check("alvo que não é Financeiro: 409 NOT_FINANCEIRO", gerenteAlvo.status === 409 && gerenteAlvo.corpo?.error?.code === "NOT_FINANCEIRO", j(gerenteAlvo.corpo));
    const vendAlvo = await patch(tokDono, vend.id, { denied: [] });
    check("Vendedor como alvo: 409", vendAlvo.status === 409, j(vendAlvo.corpo));
    const donoAlvo = await patch(tokDono, dono.id, { denied: [] });
    check("Dono como alvo: 403", donoAlvo.status === 403, j(donoAlvo.corpo));
    const inexistente = await patch(tokDono, "nao-existe", { denied: [] });
    check("usuário inexistente: 404", inexistente.status === 404, j(inexistente.corpo));

    console.log("\nSeção 5: entre contas");
    const t2 = await prisma.tenant.create({
      data: { name: `M177 B ${stamp}`, document: `M177B${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t2.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t2.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t2.id, feature_key: "emporio", enabled: true } });
    const finDeFora = await prisma.user.create({
      data: { tenant_id: t2.id, name: "M177 fin de fora", email: `m177-fin-b-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", ...papelFinanceiro(), emporio_keys: [] },
    });
    const entreContas = await patch(tokDono, finDeFora.id, { denied: ["fechar_financeiro", "reabrir_financeiro"] });
    check("o Dono de outra conta não grava as negadas deste usuário (404)", entreContas.status === 404, j(entreContas.corpo));
    check("emporio_close_denied do usuário de fora não mudou", (await negadasDe(finDeFora.id)).length === 0, j(await negadasDe(finDeFora.id)));
    check("nenhuma linha de Histórico nasceu na conta de fora", (await prisma.emporioAuditLog.count({ where: { tenant_id: t2.id, action: "equipe.permissoes_fechamento" } })) === 0);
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
      console.log(`\n❌ M177: ${falhas} falha(s)`);
      process.exit(1);
    }
    console.log("\n✅ M177 completo");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
