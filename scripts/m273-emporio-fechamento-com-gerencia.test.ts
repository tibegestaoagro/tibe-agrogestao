import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M273: Módulo 39 (Empório): o fechamento do mês traz o dinheiro que está com a gerência de cada loja (Q587, Q588).
 * Roda: `npm run test:m273`
 *
 * Escrita do desenho `docs/superpowers/specs/2026-12-24-emporio-fechamento-com-gerencia-design.md`, seção 4.
 * Tudo pelas rotas de `finance/period-closes`; o movimento do passado é plantado direto no banco.
 * O mês conferido é o passado, calculado pelo relógio.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏦 M273: Módulo 39 (Empório): fechamento do mês com a gerência\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x) ?? "undefined";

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
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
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
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const mesRetrasado = M.textoDoMes(M.somarMeses(atual, -2));
    const mesAntigo = M.textoDoMes(M.somarMeses(atual, -3));
    const noDia = (mes: string, dia: string) => new Date(`${mes}-${dia}T15:00:00.000Z`);

    const t = await prisma.tenant.create({
      data: { name: `M273 ${stamp}`, document: `M273${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa A M273 ${stamp}` } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa B M273 ${stamp}` } });
    const mkLoja = async (nome: string, companyId: string) => {
      const l = await prisma.establishment.create({ data: { tenant_id: t.id, name: `${nome} M273`, company_id: companyId } });
      const reg = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: l.id, number: 1 } });
      return { id: l.id as string, nome: l.name as string, reg: reg.id as string };
    };
    const L1 = await mkLoja("Loja 1", empA.id);
    const L2 = await mkLoja("Loja 2", empA.id);
    const L3 = await mkLoja("Loja 3", empA.id);
    const L5 = await mkLoja("Loja 5", empA.id);
    const L4 = await mkLoja("Loja 4", empB.id);
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "M273 dono", email: `m273-dono-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: dono.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );

    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M273 Conta ${stamp}`, company_id: empA.id } });
    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, origin: "implantacao", ...extra } });
    const gerencia = (loja: { id: string }, direction: "entrada" | "saida", amount: number, quando: Date) =>
      mov({ manager_establishment_id: loja.id, direction, amount, occurred_at: quando });
    const gaveta = (loja: { id: string; reg: string }, direction: "entrada" | "saida", amount: number, quando: Date) =>
      mov({ establishment_id: loja.id, cash_register_id: loja.reg, direction, amount, occurred_at: quando });

    await mov({ bank_account_id: conta.id, direction: "entrada", amount: 1000, occurred_at: noDia(mesPassado, "05") });
    await gerencia(L1, "entrada", 500, noDia(mesPassado, "10"));
    await gerencia(L1, "saida", 200, noDia(mesPassado, "15"));
    await gaveta(L1, "entrada", 80, noDia(mesPassado, "12"));
    await gaveta(L2, "entrada", 40, noDia(mesPassado, "12"));
    await gerencia(L3, "entrada", 100, noDia(mesRetrasado, "10"));
    await gerencia(L4, "entrada", 700, noDia(mesPassado, "10"));
    // Entrou e saiu no mês: saldos zero, mas houve linha.
    await gerencia(L5, "entrada", 50, noDia(mesPassado, "08"));
    await gerencia(L5, "saida", 50, noDia(mesPassado, "09"));

    const previaDe = (companyId: string, mes: string) =>
      chamar(tok, R.previa, "GET", `emporio/finance/period-closes/preview?company_id=${companyId}&month=${mes}`);
    const lugares = (corpo: Dado): Dado[] => (corpo?.data?.summary?.places ?? []) as Dado[];
    const daGerencia = (ps: Dado[], loja: { id: string }) => ps.filter((p) => p.kind === "gerencia" && p.id === loja.id);
    const numeros = (p: Dado) => [p?.opening_balance, p?.inflow, p?.outflow, p?.closing_balance].join("/");

    // ------------------------------------------------------------------ 1
    console.log("1. A prévia do mês passado traz a gerência (Q587)");
    const prev = await previaDe(empA.id, mesPassado);
    check("a prévia responde 200", prev.status === 200, `${prev.status} ${j(prev.corpo)}`);
    const ps = lugares(prev.corpo);
    const g1 = daGerencia(ps, L1);
    check("a. a gerência da Loja 1 aparece uma vez, com o nome da loja", g1.length === 1 && g1[0].name === L1.nome, j(ps));
    check("a. abertura 0, entradas 500, saídas 200, fim 300", numeros(g1[0]) === "0/500/200/300", j(g1[0]));
    const gavetas = ps.filter((p) => p.kind === "gaveta");
    const gaveta1 = gavetas.filter((p) => p.inflow === 80);
    check("b. a gaveta da Loja 1 segue em linha separada, com os R$ 80,00", gaveta1.length === 1 && numeros(gaveta1[0]) === "0/80/0/80", j(gavetas));
    check("b. nenhuma gaveta recebeu os R$ 500,00 da gerência", gavetas.length === 2 && gavetas.every((p) => p.inflow === 80 || p.inflow === 40), j(gavetas));
    check("c. a Loja 2, sem nada com a gerência, não tem lugar gerencia", ps.length > 0 && daGerencia(ps, L2).length === 0, j(ps));
    const g3 = daGerencia(ps, L3);
    check("c. a Loja 3, com saldo parado, aparece com 100/0/0/100", g3.length === 1 && g3[0].name === L3.nome && numeros(g3[0]) === "100/0/0/100", j(g3));
    const g5 = daGerencia(ps, L5);
    check("saldos zerados mas com linhas no mês: aparece com 0/50/50/0", g5.length === 1 && numeros(g5[0]) === "0/50/50/0", j(g5));

    const prevB = await previaDe(empB.id, mesPassado);
    const psB = lugares(prevB.corpo);
    check("d. a Loja 4, de outra empresa, não aparece na prévia da empresa A", ps.length > 0 && !ps.some((p) => p.id === L4.id || p.name === L4.nome), j(ps));
    check(
      "d. e aparece na prévia da empresa dela, sem as lojas da A",
      daGerencia(psB, L4).length === 1 && numeros(daGerencia(psB, L4)[0]) === "0/700/0/700" && psB.filter((p) => p.kind === "gerencia").length === 1,
      j(psB),
    );

    const ordem = ["conta", "gaveta", "gerencia"];
    const posicoes = ps.map((p) => ordem.indexOf(p.kind));
    check(
      "e. ordem: contas, depois gavetas, depois gerências",
      ordem.every((k) => ps.some((p) => p.kind === k)) && posicoes.every((v, i) => v >= 0 && (i === 0 || v >= posicoes[i - 1])),
      ps.map((p) => p.kind).join(","),
    );

    // ------------------------------------------------------------------ 2
    console.log("\n2. Fechar grava a gerência, e o retrato antigo segue valendo (Q588)");
    const fechado = await chamar(tok, R.lista, "POST", "emporio/finance/period-closes", { company_id: empA.id, month: mesPassado });
    check("f. fechar o mês passado: 201", fechado.status === 201, `${fechado.status} ${j(fechado.corpo)}`);
    const linha = await P.emporioPeriodClose.findFirst({ where: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "financeiro" } });
    const psGravados = (linha?.snapshot?.summary?.places ?? []) as Dado[];
    const gravada = daGerencia(psGravados, L1)[0];
    check("f. o snapshot grava o lugar gerencia com os quatro números", gravada?.name === L1.nome && numeros(gravada) === "0/500/200/300", j(psGravados));

    // O retrato antigo: o mesmo formato, só com conta e gaveta.
    const snapshotAntigo = {
      ...((linha?.snapshot ?? {}) as Dado),
      month: mesAntigo,
      summary: { ...((linha?.snapshot?.summary ?? {}) as Dado), places: psGravados.filter((p) => p.kind !== "gerencia") },
    };
    const antigo = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empA.id, month: mesAntigo, kind: "financeiro", closed_at: new Date(), closed_by_user_id: dono.id, snapshot: snapshotAntigo },
    });
    const lista = await chamar(tok, R.lista, "GET", `emporio/finance/period-closes?company_id=${empA.id}`);
    const item = ((lista.corpo?.data ?? []) as Dado[]).find((i) => i.id === antigo.id);
    check("f. o fechamento de retrato antigo continua listado", lista.status === 200 && !!item, `${lista.status} ${j(lista.corpo).slice(0, 400)}`);
    check("f. e o passado não é reescrito: o item listado não ganhou gerencia", !!item && !j(item).includes('"gerencia"'), j(item).slice(0, 600));
    const depois = await P.emporioPeriodClose.findUnique({ where: { id: antigo.id } });
    check("f. o snapshot gravado continua sem gerencia", !j(depois?.snapshot).includes('"gerencia"'), j(depois?.snapshot).slice(0, 400));
    const reaberto = await chamar(tok, R.reabrir, "POST", `emporio/finance/period-closes/${antigo.id}/reopen`, { reason: "Conferir de novo" }, antigo.id);
    check("f. o fechamento de retrato antigo reabre com 200", reaberto.status === 200, `${reaberto.status} ${j(reaberto.corpo)}`);
  } finally {
    for (const id of tenantIds) {
      await prisma.emporioPeriodClose.deleteMany({ where: { tenant_id: id } }).catch(() => {});
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.warn("limpeza:", e instanceof Error ? e.message.slice(0, 200) : e));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M273: tudo certo" : `\n❌ M273: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
