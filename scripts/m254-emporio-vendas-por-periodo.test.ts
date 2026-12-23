import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M254: Módulo 39 (Empório), as vendas por período.
 * Roda: `npm run test:m254` (precisa do Redis local).
 *
 * 1 limites inclusivos e fuso de Brasília (pela rota, com `de` e `ate` em AAAA-MM-DD); 2 recusas 422 no campo;
 * 3 período com situação e origem; 4 resumo sem canceladas; 5 alcance de loja e Caixa; 6 outro tenant; 7 paginação.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📅 M254: Módulo 39 (Empório), vendas por período\n");

const SENHA = "SenhaForte#2026";
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
/** Instante a partir do relógio de Brasília. */
const br = (local: string) => new Date(`${local}-03:00`);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { diaIsoEmBrasilia, periodoDeDatasEmSaoPaulo } = await import("@/lib/dia-calendario");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const V = await import("@/lib/actions/emporio-vendas");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rota = await import("@/app/api/v1/emporio/sales/route");
  const hash = await bcrypt.hash(SENHA, 4);

  try {
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M254 ${rotulo} ${stamp}`, document: `M254${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 86_400_000) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa ${rotulo} M254` } });
      const loja = async (nome: string) => (await prisma.establishment.create({ data: { tenant_id: t.id, name: `${nome} M254`, company_id: empresa.id } })).id;
      return { t, db: prismaForTenant(t.id) as Dado, lojaA: await loja("Loja A"), lojaB: await loja("Loja B") };
    };
    const mkUser = async (tenantId: string, nome: string, role: "OWNER" | "OPERADOR", emporioRole?: string, loja?: string) => {
      const u = await prisma.user.create({
        data: { tenant_id: tenantId, name: `M254 ${nome}`, email: `m254-${nome}-${stamp}@teste.local`, password_hash: hash, role, ...(emporioRole ? { emporio_role: emporioRole as Dado, emporio_keys: [] } : {}) },
      });
      if (loja) await prisma.userEstablishment.create({ data: { tenant_id: tenantId, user_id: u.id, establishment_id: loja } });
      return { id: u.id as string, role, email: u.email as string };
    };
    let numero = 0;
    const venda = async (tenantId: string, loja: string, quando: Date, extra: Dado = {}) => {
      numero += 1;
      const s = await prisma.emporioSale.create({
        data: { tenant_id: tenantId, establishment_id: loja, operation_key: `m254-${stamp}-${numero}`, number: numero, sold_at: quando, net_amount: 100, ...extra },
      });
      return s.id as string;
    };

    const A = await mkTenant("a");
    const B = await mkTenant("b");
    const dono = await mkUser(A.t.id, "dono", "OWNER");
    const gestor = await mkUser(A.t.id, "gestor", "OPERADOR", "gestor", A.lojaA);
    const caixa = await mkUser(A.t.id, "caixa", "OPERADOR", "caixa", A.lojaA);
    const donoB = await mkUser(B.t.id, "donob", "OWNER");

    const token = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", { method: "POST", headers: { "content-type": "application/json" }, body: j({ email: dono.email, password: SENHA }) }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const get = async (query: string) => {
      const res: Response = await withBearer(token, () => rota.GET(new Request(`http://localhost/api/v1/emporio/sales?${query}`)));
      const corpo = (await res.json().catch(() => ({}))) as Dado;
      return { status: res.status, corpo, ids: ((corpo.data ?? []) as Dado[]).map((l) => l.id as string).sort() };
    };

    // O dia 10/03 em Brasília: as quatro dentro, as duas vizinhas fora.
    const meiaNoite = await venda(A.t.id, A.lojaA, br("2026-03-10T00:00:00.000"), { net_amount: 10 });
    const madrugada = await venda(A.t.id, A.lojaA, br("2026-03-10T00:30:00.000"), { net_amount: 20, origin: "ecommerce", freight_amount: 5 });
    const noite = await venda(A.t.id, A.lojaA, br("2026-03-10T22:00:00.000"), { net_amount: 40, franchisee_credit: 7, franchisee_credit_charged: true });
    const ultimo = await venda(A.t.id, A.lojaB, br("2026-03-10T23:59:59.999"), { net_amount: 80, franchisee_credit: 9, franchisee_credit_charged: false });
    const cancelada = await venda(A.t.id, A.lojaA, br("2026-03-10T12:00:00.000"), { net_amount: 1000, freight_amount: 50, status: "cancelada" });
    const vespera = await venda(A.t.id, A.lojaA, br("2026-03-09T23:59:59.999"));
    const seguinte = await venda(A.t.id, A.lojaA, br("2026-03-11T00:00:00.000"));
    const deB = await venda(B.t.id, B.lojaA, br("2026-03-10T12:00:00.000"), { net_amount: 9999 });

    const doDia = [meiaNoite, madrugada, noite, ultimo, cancelada].sort();
    const periodo = (de: string, ate: string) => {
      const p = periodoDeDatasEmSaoPaulo(de, ate);
      return { de: p.since, ate: p.until };
    };
    const dia10 = periodo("2026-03-10", "2026-03-10");
    const listar = async (ator: Dado, opts: Dado, db: Dado = A.db) => (await V.listarVendasAction(db, ator, opts)) as Dado;
    const resumir = async (ator: Dado, opts: Dado, db: Dado = A.db) => (await V.lerResumoDasVendasAction(db, ator, opts)) as Dado;
    const idsDe = (r: Dado) => ((r.data?.linhas ?? []) as Dado[]).map((l) => l.id as string).sort();

    console.log("1. limites inclusivos e fuso, pela rota com de e ate em AAAA-MM-DD");
    const r1 = await get("de=2026-03-10&ate=2026-03-10");
    check("o dia inteiro em Brasília: 00h, 00h30, 22h e 23h59 entram; véspera e dia seguinte não", r1.status === 200 && j(r1.ids) === j(doDia) && r1.corpo.meta.total === 5, `${r1.status} ${r1.ids.length} ${j(r1.corpo.meta)}`);
    const r2 = await get("de=2026-03-09&ate=2026-03-11");
    check("três dias: as sete", r2.corpo.meta?.total === 7 && r2.ids.includes(vespera) && r2.ids.includes(seguinte), j(r2.corpo.meta));
    const r3 = await get("de=2026-03-11");
    check("só de: do começo do dia em diante", j(r3.ids) === j([seguinte]), j(r3.ids));
    const r4 = await get("ate=2026-03-09");
    check("só ate: até o fim do dia", j(r4.ids) === j([vespera]), j(r4.ids));
    const r5 = await get(`de=${encodeURIComponent("2026-03-10T22:00:00.000-03:00")}&ate=2026-03-10`);
    check("instante completo continua valendo como veio", j(r5.ids) === j([noite, ultimo].sort()), j(r5.ids));

    console.log("\n2. recusas na rota");
    for (const [query, campo] of [
      ["de=2026-02-31", "de"],
      ["ate=ontem", "ate"],
      ["de=2026-03-11&ate=2026-03-10", "ate"],
    ] as const) {
      const r = await get(query);
      check(`${query}: 422 em ${campo}`, r.status === 422 && r.corpo.error?.field === campo, `${r.status} ${j(r.corpo.error)}`);
    }

    console.log("\n3. o período soma com os outros filtros");
    const concl = await listar(dono, { ...dia10, status: "concluida" });
    check("período e concluídas", concl.data.total === 4 && !idsDe(concl).includes(cancelada), j(idsDe(concl)));
    const canc = await listar(dono, { ...dia10, status: "cancelada" });
    check("período e canceladas", j(idsDe(canc)) === j([cancelada]), j(idsDe(canc)));
    const ecom = await listar(dono, { ...dia10, origin: "ecommerce" });
    check("período e origem", j(idsDe(ecom)) === j([madrugada]), j(idsDe(ecom)));
    const loja = await listar(dono, { ...dia10, establishment_id: A.lojaB });
    check("período e loja", j(idsDe(loja)) === j([ultimo]), j(idsDe(loja)));

    console.log("\n4. resumo do período");
    const s = await resumir(dono, dia10);
    check("conta só as concluídas e soma os itens, sem a cancelada", s.ok && s.data.quantidade === 4 && s.data.total === 150, j(s));
    check("o cobrado junta o frete e só o crédito cobrado do franqueado", s.data?.total_cobrado === 162, j(s.data));
    const sc = await resumir(dono, { ...dia10, status: "cancelada" });
    check("com o filtro em canceladas, a soma é zero", sc.data?.quantidade === 0 && sc.data.total === 0, j(sc));
    const so = await resumir(dono, { ...dia10, origin: "ecommerce" });
    check("o resumo segue o filtro de origem", so.data?.quantidade === 1 && so.data.total === 20 && so.data.total_cobrado === 25, j(so));
    const vazio = await resumir(dono, periodo("2025-01-01", "2025-01-31"));
    check("período sem venda: zero", vazio.data?.quantidade === 0 && vazio.data.total === 0 && vazio.data.total_cobrado === 0, j(vazio));

    console.log("\n5. alcance de loja e Caixa");
    const lg = await listar(gestor, dia10);
    const sg = await resumir(gestor, dia10);
    check("o gestor da loja A não vê a loja B", lg.data.total === 4 && !idsDe(lg).includes(ultimo), j(idsDe(lg)));
    check("nem a soma dele", sg.data?.quantidade === 3 && sg.data.total === 70, j(sg));
    const fora = await resumir(gestor, { ...dia10, establishment_id: A.lojaB });
    check("resumo de loja fora do alcance é 404", fora.ok === false && fora.status === 404 && fora.field === "establishment_id", j(fora));
    const hojeIso = diaIsoEmBrasilia(new Date());
    const deHoje = await venda(A.t.id, A.lojaA, new Date(), { net_amount: 33 });
    const lc = await listar(caixa, dia10);
    const sca = await resumir(caixa, dia10);
    check("o Caixa não vê período passado, nem a soma dele", lc.data.total === 0 && sca.data?.quantidade === 0, j([lc.data.total, sca.data]));
    const lh = await listar(caixa, periodo("2026-03-01", hojeIso));
    const sh = await resumir(caixa, periodo("2026-03-01", hojeIso));
    check("num período que chega a hoje, o Caixa vê e soma só hoje", j(idsDe(lh)) === j([deHoje]) && sh.data?.total === 33, j([idsDe(lh), sh.data]));

    console.log("\n6. outro tenant");
    const lb = await listar(donoB, dia10, B.db);
    const sb = await resumir(donoB, dia10, B.db);
    check("o Dono de B vê só a dele", j(idsDe(lb)) === j([deB]) && sb.data?.total === 9999, j([idsDe(lb), sb.data]));
    check("e a de B não entra em A", !r1.ids.includes(deB));

    console.log("\n7. paginação com período");
    for (let k = 0; k < 20; k += 1) await venda(A.t.id, A.lojaA, br("2026-03-10T15:00:00.000"));
    const p2 = await get("de=2026-03-10&ate=2026-03-10&page=2&per_page=20");
    check("total do período (25), página 2 com 5", p2.corpo.meta?.total === 25 && p2.corpo.meta.page === 2 && p2.ids.length === 5, j(p2.corpo.meta));
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.emporioSale.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 200));
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M254 completo" : `\n❌ M254: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
