import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M151: Módulo 39 (Empório), Documento Mestre, Entrega 4a, Tarefa 2: o filtro "Empresa" calculado no servidor
 * nas leituras de dinheiro (C29, dívida 5.33): Hoje, extrato e posição por lugar (com o CSV).
 * Roda: `npm run test:m151`
 *
 * O que está sob prova passa pelas ROTAS (Request construído com token); as fixtures usam action e prisma.
 *
 * Seção 1: o Hoje sem empresa é o de sempre, e com empresa soma só as lojas e contas dela, número por número.
 * Seção 2: as posições (gaveta, gerência e conta) com empresa, e a loja de outra empresa recusa.
 * Seção 3: o extrato de conta ou loja de outra empresa some (404).
 * Seção 4: a posição por lugar com empresa, e o CSV acompanha.
 * Seção 5: empresa de outro tenant ou inexistente é 404; empresa arquivada ainda filtra; o alcance do papel não amplia.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M151: Módulo 39 (Empório), Entrega 4a: o dinheiro por empresa\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado; texto: string };
const j = (x: unknown) => JSON.stringify(x);
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

async function chamar(tok: string, rota: () => Promise<Dado>, url: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, { method: "GET" });
  const res = await withBearer(tok, (): Promise<Response> => m.GET(req));
  const texto = await res.text();
  let corpo: Dado = {};
  try {
    corpo = JSON.parse(texto);
  } catch {
    corpo = {};
  }
  return { status: res.status, corpo, texto };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Rc = await import("@/lib/actions/emporio-receber");
  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { empresaDeTeste } = await import("./_emporio-empresa-de-teste");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const R = {
    today: () => import("@/app/api/v1/emporio/finance/today/route"),
    statement: () => import("@/app/api/v1/emporio/finance/statement/route"),
    porLugar: () => import("@/app/api/v1/emporio/finance/reports/cash-by-place/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M151 ${rotulo} ${stamp}`, document: `M151${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const empresa1Id = await empresaDeTeste(t.id);
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M151" } });
    const empresaB = await empresaDeTeste(tB.id);
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Um M151", company_id: empresa1Id } });
    const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Dois M151", company_id: empresa2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M151 ${suf}`, email: `m151-${suf}-${stamp}@teste.local`, password_hash: hash, ...extra } });
    const ownerRow = await mkU("own", { role: "OWNER" });
    const finU = await mkU("fin", { role: "OPERADOR", emporio_role: "financeiro", emporio_keys: [] });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tokDe = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await tokDe(ownerRow);
    const tokFin = await tokDe(finU);
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const conta1 = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M151 Conta 1 ${stamp}`, company_id: empresa1Id } });
    const conta2 = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M151 Conta 2 ${stamp}`, company_id: empresa2.id } });
    const agora = new Date();
    const entrada = (extra: Dado, valor: number) =>
      P.cashMovement.create({ data: { tenant_id: t.id, direction: "entrada", amount: valor, origin: "implantacao", occurred_at: agora, ...extra } });
    await entrada({ establishment_id: loja1.id }, 100);
    await entrada({ establishment_id: loja2.id }, 200);
    await entrada({ manager_establishment_id: loja1.id }, 10);
    await entrada({ manager_establishment_id: loja2.id }, 20);
    await entrada({ bank_account_id: conta1.id }, 1000);
    await entrada({ bank_account_id: conta2.id }, 5000);

    const centro = await centroDeDespesaDeTeste(db);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const hoje = new Date(`${hojeStr}T00:00:00.000Z`);
    const despesa = async (lojaId: string, valor: number) => {
      const r = await criarContaAvulsaAction(db, ator, {
        cost_center_id: centro, establishment_id: lojaId, description: `M151 despesa ${valor}`, amount: valor, due_date: hoje, status: "pending",
        emporio_other_name: "Fulano",
      } as Dado);
      if (!r.ok) throw new Error(`despesa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const despesa1 = await despesa(loja1.id, 30);
    const despesa2 = await despesa(loja2.id, 70);
    const fiado = async (lojaId: string, rotulo: string, valor: number) => {
      const cli = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M151 ${rotulo} ${stamp}` } });
      const rt = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: lojaId, cost_center_id: receita, description: `Contrato ${rotulo}`, amount: valor,
        issued_on: new Date(hoje.getTime() - 20 * DIA), customer_id: cli.id,
        parcelas: [{ amount: valor, due_date: new Date(hoje.getTime() - 5 * DIA) }],
      } as Dado);
      if (!rt.ok) throw new Error(`fiado: ${j(rt)}`);
    };
    await fiado(loja1.id, "c1", 40);
    await fiado(loja2.id, "c2", 60);
    const cheque = async (lojaId: string, rotulo: string, valor: number) => {
      const cli = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M151 cheque ${rotulo} ${stamp}` } });
      const liq = await P.emporioSettlement.create({ data: { tenant_id: t.id, kind: "receber", occurred_at: new Date() } });
      await P.emporioCheck.create({
        data: { tenant_id: t.id, settlement_id: liq.id, customer_id: cli.id, establishment_id: lojaId, holder_name: `Emitente ${rotulo}`, amount: valor, status: "recebido", good_for: new Date(hoje.getTime() - DIA) },
      });
    };
    await cheque(loja1.id, "1", 11);
    await cheque(loja2.id, "2", 22);
    // Pedido de aprovação pela conta de cada empresa (o recorte pela origem do dinheiro).
    const pedido = (extra: Dado, total: number) =>
      P.emporioPaymentRequest.create({
        data: { tenant_id: t.id, status: "pendente", total, entry_ids: [], requested_by_user_id: ownerRow.id, ...extra },
      });
    await pedido({ bank_account_id: conta1.id }, 3);
    await pedido({ bank_account_id: conta2.id }, 4);
    // Pedido pago só com cheque: sem loja nem conta de origem. A empresa vem do lançamento que ele paga.
    await pedido({ entry_ids: [despesa1] }, 5);
    await pedido({ entry_ids: [despesa2] }, 6);

    // movimento de conta sem carimbo, de empresas diferentes (já entram em `unreconciled` pelas duas entradas acima)

    const hojeDe = (q = "") => chamar(tok, R.today, `emporio/finance/today${q}`);
    const num = (r: Resp, caminho: string) => caminho.split(".").reduce((o: Dado, k) => o?.[k], r.corpo?.data);

    // ------------------------------------------------------------------ seção 1
    console.log("1. o Hoje: sem empresa é o de sempre; com empresa soma só as lojas e contas dela");
    const sem = await hojeDe();
    check("hoje_sem_empresa_igual_ao_de_antes: 200 e o total é a soma de tudo (100+200+10+20+1000+5000)", sem.status === 200 && num(sem, "total_balance") === 6330, `${sem.status} ${sem.texto.slice(0, 200)}`);
    check("hoje_sem_empresa_igual_ao_de_antes: a lista tem as duas lojas e as duas contas", num(sem, "positions")?.length === 6, j(num(sem, "positions")));
    check("hoje_sem_empresa_igual_ao_de_antes: a pagar 2 contas (100), fiado 2 clientes, cheques 33", num(sem, "payables_due.count") === 2 && num(sem, "payables_due.total") === 100 && num(sem, "receivables_due.fiado.count") === 2 && num(sem, "receivables_due.checks.total") === 33, j(num(sem, "receivables_due")));
    const vazio = await hojeDe("?company_id=");
    check("company_id vazio é o mesmo que sem o parâmetro", vazio.status === 200 && j(vazio.corpo.data) === j(sem.corpo.data));

    const h1 = await hojeDe(`?company_id=${empresa1Id}`);
    check("hoje_com_empresa_soma_so_as_lojas_e_contas_dela: 200", h1.status === 200, `${h1.status} ${h1.texto.slice(0, 200)}`);
    check("posições: gaveta e gerência da loja 1 e a conta 1; total 1110", num(h1, "positions")?.length === 3 && num(h1, "total_balance") === 1110 &&
      num(h1, "positions").every((p: Dado) => p.id === loja1.id || p.id === conta1.id), j(num(h1, "positions")));
    check("a pagar: só a despesa da loja 1 (30)", num(h1, "payables_due.count") === 1 && num(h1, "payables_due.total") === 30 && num(h1, "payables_due.items")?.length === 1);
    check("fiado a receber: só o cliente da loja 1 (40); vencido: 1 cliente, 40",
      num(h1, "receivables_due.fiado.count") === 1 && num(h1, "receivables_due.fiado.total") === 40 && num(h1, "overdue_fiado.customers") === 1 && num(h1, "overdue_fiado.total") === 40, j(num(h1, "receivables_due")));
    check("cheques a vencer: só o da loja 1 (11); a completar: só o da loja 1",
      num(h1, "receivables_due.checks.count") === 1 && num(h1, "receivables_due.checks.total") === 11 && num(h1, "checks_to_complete.count") === 1 && num(h1, "checks_to_complete.total") === 11, j(num(h1, "receivables_due.checks")));
    check("linhas sem carimbo: só as da conta 1 (1 de 1000)", num(h1, "unreconciled.count") === 1 && num(h1, "unreconciled.total") === 1000, j(num(h1, "unreconciled")));
    check("pedidos de aprovação: o da conta 1 (3) e o só-cheque da despesa da loja 1 (5)", num(h1, "pending_approvals.count") === 2 && num(h1, "pending_approvals.total") === 8, j(num(h1, "pending_approvals")));
    check("pedido_so_cheque_aparece_na_empresa_da_despesa: sem empresa são 4 pedidos (18)", num(sem, "pending_approvals.count") === 4 && num(sem, "pending_approvals.total") === 18, j(num(sem, "pending_approvals")));
    const h2 = await hojeDe(`?company_id=${empresa2.id}`);
    check("a empresa 2 é o complemento: total 5220, a pagar 70, fiado 60, cheques 22",
      num(h2, "total_balance") === 5220 && num(h2, "payables_due.total") === 70 && num(h2, "receivables_due.fiado.total") === 60 && num(h2, "receivables_due.checks.total") === 22, j(h2.corpo?.data?.receivables_due));
    check("as duas empresas somam o total sem empresa (sem contar duas vezes)", num(h1, "total_balance") + num(h2, "total_balance") === num(sem, "total_balance"));
    check("pedidos: empresa 1 mais empresa 2 dá o total (contagem e valor)",
      num(h1, "pending_approvals.count") + num(h2, "pending_approvals.count") === num(sem, "pending_approvals.count") &&
      num(h1, "pending_approvals.total") + num(h2, "pending_approvals.total") === num(sem, "pending_approvals.total") && num(h2, "pending_approvals.total") === 10, j(num(h2, "pending_approvals")));
    const hLojaFora = await hojeDe(`?company_id=${empresa1Id}&establishment_id=${loja2.id}`);
    check("loja de outra empresa com o filtro: 404 em establishment_id", hLojaFora.status === 404 && hLojaFora.corpo?.error?.field === "establishment_id", `${hLojaFora.status}`);
    const hLojaDela = await hojeDe(`?company_id=${empresa1Id}&establishment_id=${loja1.id}`);
    check("a loja da própria empresa passa e limita a ela", hLojaDela.status === 200 && num(hLojaDela, "positions")?.length === 3 && num(hLojaDela, "payables_due.total") === 30);

    // ------------------------------------------------------------------ seção 2
    console.log("2. as posições");
    const pos = (num(h1, "positions") as Dado[]).map((p) => `${p.kind}:${p.balance}`).sort();
    check("posicoes_com_empresa: gaveta 100, gerência 10, conta 1000", j(pos) === j(["conta:1000", "gaveta:100", "gerencia:10"]), j(pos));

    // ------------------------------------------------------------------ seção 3
    console.log("3. o extrato");
    const de = new Date(Date.now() - 2 * DIA).toISOString().slice(0, 10);
    const ate = hojeStr;
    const ext = (q: string) => chamar(tok, R.statement, `emporio/finance/statement?de=${de}&ate=${ate}&${q}`);
    const exSem = await ext(`kind=conta&id=${conta2.id}`);
    check("extrato da conta 2 sem empresa: 200, fechamento 5000", exSem.status === 200 && num(exSem, "closing_balance") === 5000, `${exSem.status} ${exSem.texto.slice(0, 160)}`);
    const exFora = await ext(`kind=conta&id=${conta2.id}&company_id=${empresa1Id}`);
    check("extrato_de_conta_de_outra_empresa_some_com_filtro: 404 em bank_account_id", exFora.status === 404 && exFora.corpo?.error?.field === "bank_account_id", `${exFora.status} ${exFora.texto.slice(0, 160)}`);
    const exDentro = await ext(`kind=conta&id=${conta2.id}&company_id=${empresa2.id}`);
    check("a conta da própria empresa passa: 200, fechamento 5000", exDentro.status === 200 && num(exDentro, "closing_balance") === 5000);
    const exLojaFora = await ext(`kind=gaveta&id=${loja1.id}&company_id=${empresa2.id}`);
    check("a gaveta de loja de outra empresa some: 404 em id", exLojaFora.status === 404 && exLojaFora.corpo?.error?.field === "id", `${exLojaFora.status}`);
    const exLojaDentro = await ext(`kind=gaveta&id=${loja1.id}&company_id=${empresa1Id}`);
    check("a gaveta da própria empresa passa: 200, fechamento 100", exLojaDentro.status === 200 && num(exLojaDentro, "closing_balance") === 100, `${exLojaDentro.status}`);

    // ------------------------------------------------------------------ seção 4
    console.log("4. a posição por lugar e o CSV");
    const pl = (q = "") => chamar(tok, R.porLugar, `emporio/finance/reports/cash-by-place${q}`);
    const plSem = await pl();
    check("posição por lugar sem empresa: 6 lugares, total 6330", plSem.status === 200 && num(plSem, "places")?.length === 6 && num(plSem, "total_balance") === 6330, `${plSem.status} ${plSem.texto.slice(0, 160)}`);
    const pl1 = await pl(`?company_id=${empresa1Id}`);
    check("cash_by_place_com_empresa: 3 lugares da empresa 1, total 1110", pl1.status === 200 && num(pl1, "places")?.length === 3 && num(pl1, "total_balance") === 1110 &&
      (num(pl1, "places") as Dado[]).every((p) => p.id === loja1.id || p.id === conta1.id), j(num(pl1, "places")?.map((p: Dado) => p.id)));
    const csv1 = await pl(`?company_id=${empresa1Id}&format=csv`);
    check("cash_by_place_com_empresa_e_csv: o CSV traz a loja e a conta da empresa 1 e nenhuma da 2",
      csv1.status === 200 && csv1.texto.includes("Loja Um M151") && csv1.texto.includes("Conta 1") && !csv1.texto.includes("Loja Dois M151") && !csv1.texto.includes("Conta 2"), csv1.texto.slice(0, 300));
    const csvSem = await pl("?format=csv");
    check("o CSV sem empresa traz as duas", csvSem.texto.includes("Loja Um M151") && csvSem.texto.includes("Loja Dois M151") && csvSem.texto.includes("Conta 2"));
    const plLojaFora = await pl(`?company_id=${empresa1Id}&establishment_id=${loja2.id}`);
    check("loja de outra empresa na posição por lugar: 404", plLojaFora.status === 404, `${plLojaFora.status}`);

    // ------------------------------------------------------------------ seção 5
    console.log("5. empresa de outro tenant, inexistente, arquivada, e o alcance do papel");
    for (const [rotulo, rota, q] of [
      ["Hoje", R.today, "emporio/finance/today"],
      ["extrato", R.statement, `emporio/finance/statement?de=${de}&ate=${ate}&kind=conta&id=${conta1.id}`],
      ["posição por lugar", R.porLugar, "emporio/finance/reports/cash-by-place"],
    ] as const) {
      const sep = q.includes("?") ? "&" : "?";
      const outro = await chamar(tok, rota, `${q}${sep}company_id=${empresaB}`);
      check(`empresa_de_outro_tenant_404: ${rotulo}`, outro.status === 404 && outro.corpo?.error?.field === "company_id", `${outro.status} ${outro.texto.slice(0, 120)}`);
      const nao = await chamar(tok, rota, `${q}${sep}company_id=nao-existe-${stamp}`);
      check(`empresa inexistente: 404 (${rotulo})`, nao.status === 404 && nao.corpo?.error?.field === "company_id", `${nao.status}`);
    }
    await prisma.emporioCompany.update({ where: { id: empresa2.id }, data: { archived_at: new Date() } });
    const arq = await hojeDe(`?company_id=${empresa2.id}`);
    check("empresa_arquivada_ainda_filtra: o Hoje da empresa 2 segue com total 5220", arq.status === 200 && num(arq, "total_balance") === 5220 && num(arq, "payables_due.total") === 70, `${arq.status} ${arq.texto.slice(0, 160)}`);
    const arqPl = await pl(`?company_id=${empresa2.id}`);
    check("empresa arquivada na posição por lugar: 200, total 5220", arqPl.status === 200 && num(arqPl, "total_balance") === 5220);
    await prisma.emporioCompany.update({ where: { id: empresa2.id }, data: { archived_at: null } });

    // O Financeiro vê todas as lojas; com a loja 1 como única visível, o recorte da empresa 2 não amplia o alcance.
    const finHoje = await chamar(tokFin, R.today, `emporio/finance/today?company_id=${empresa2.id}`);
    check("o Financeiro lê o recorte da empresa 2 (200)", finHoje.status === 200 && num(finHoje, "total_balance") === 5220, `${finHoje.status} ${finHoje.texto.slice(0, 120)}`);
    const { cruzarLojas } = await import("@/lib/actions/emporio-empresas");
    const cruz = cruzarLojas(new Set([loja1.id]), new Set([loja2.id]));
    check("cruzarLojas nunca amplia: alcance {loja1} com recorte {loja2} dá vazio; alcance total com recorte dá o recorte",
      cruz?.size === 0 && cruzarLojas(null, new Set([loja2.id]))?.size === 1 && cruzarLojas(new Set([loja1.id]), null)?.has(loja1.id) === true);
  } finally {
    const { prisma: pr } = await import("@/lib/prisma");
    for (const id of tenantIds) await pr.tenant.delete({ where: { id } }).catch(() => undefined);
  }

  if (falhas > 0) {
    console.log(`\n❌ M151: ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M151: tudo certo");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
