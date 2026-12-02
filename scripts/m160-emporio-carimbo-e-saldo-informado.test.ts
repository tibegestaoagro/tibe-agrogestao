import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M160: Módulo 39 (Empório), Documento Mestre, Entrega 5, Task 4: o carimbo manual com origem, em lote, o filtro
 * do extrato por origem e o saldo informado (C49, C50). Roda: `npm run test:m160`
 *
 * Tudo passa pela ROTA (Request construído com token). Os movimentos e as linhas do extrato são montados por
 * Prisma, com datas relativas a hoje. A parcela de cartão nasce de uma venda, como na m159.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M160: Módulo 39 (Empório), Entrega 5: carimbo manual em lote e saldo informado\n");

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

const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (dia: string, k: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + k * DIA).toISOString().slice(0, 10);
const atras = (k: number) => somaDias(hojeStr, -k);
const meioDia = (dia: string) => new Date(`${dia}T12:00:00Z`);
const dUTC = (dia: string) => new Date(`${dia}T00:00:00Z`);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "DELETE", url: string, corpo?: unknown, params?: Record<string, string>): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, params ? { params: Promise.resolve(params) } : undefined));
  const texto = await res.text();
  let json: Dado = {};
  try {
    json = JSON.parse(texto);
  } catch {
    // sem corpo JSON
  }
  return { status: res.status, corpo: json };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const K = await import("@/lib/actions/emporio-cartoes");
  const V = await import("@/lib/actions/emporio-vendas");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    reconciliar: () => import("@/app/api/v1/emporio/finance/statement/reconcile/route"),
    extrato: () => import("@/app/api/v1/emporio/finance/statement/route"),
    saldos: () => import("@/app/api/v1/emporio/bank-accounts/[id]/balance-checks/route"),
  };

  try {
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M160 ${nome} ${stamp}`, document: `M160${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M160" } });
    const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M160" } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M160 ${suf}`, email: `m160-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const caixaRow = await mkUser("cx", "OPERADOR", { emporio_role: "caixa" });
    const owner = { id: ownerRow.id, role: "OWNER" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokCaixa = await token(caixaRow.email);

    const loja = await Cat.criarEstabelecimentoAction(db, owner, { name: `M160 Loja ${stamp}` });
    if (!loja.ok) throw new Error(`loja: ${j(loja)}`);
    const lojaId = loja.data.id as string;
    const cat = await db.productCategory.create({ data: scoped({ name: `M160 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `M160 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, owner, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, owner, { establishment_id: lojaId, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, owner, { establishment_id: lojaId, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    await abrirTurnoDeTeste(db, owner, lojaId);
    const caixaId = (await db.cashRegister.findFirst({ where: { establishment_id: lojaId, number: 1 } }))?.id as string;
    const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M160 Cliente ${stamp}` } });

    let seq = 0;
    const mkConta = async (n: string, ownerTenant = t.id, company = empresa.id) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: ownerTenant, name: `M160 ${n} ${stamp}`, company_id: company } });
      const importacao = await P.emporioBankStatementImport.create({
        data: { tenant_id: ownerTenant, bank_account_id: c.id, file_name: "teste.ofx", sha256: `m160-${stamp}-${(seq += 1)}`, format: "ofx1", new_lines: 0, repeated_lines: 0 },
      });
      return { id: c.id, importId: importacao.id as string, tenant: ownerTenant };
    };
    type Conta = Awaited<ReturnType<typeof mkConta>>;
    const mkMov = async (c: Conta, direcao: "entrada" | "saida", valor: number, dia: string, extra: Dado = {}): Promise<string> =>
      (await P.cashMovement.create({
        data: { tenant_id: c.tenant, bank_account_id: c.id, direction: direcao, amount: valor, origin: "lancamento_direto", occurred_at: meioDia(dia), created_by_user_id: owner.id, ...extra },
      })).id as string;
    const movDe = async (id: string): Promise<Dado> => P.cashMovement.findUnique({ where: { id } });
    const contar = async () => ({
      mov: await P.cashMovement.count({ where: { tenant_id: t.id } }),
      lanc: await P.financialEntry.count({ where: { tenant_id: t.id } }),
      pag: await P.financialPayment.count({ where: { tenant_id: t.id } }),
    });
    const acoes = async (prefixo: string): Promise<Dado[]> => P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: { startsWith: prefixo } } });

    const carimbar = (tk: string, corpo: unknown) => chamar(tk, R.reconciliar, "POST", "emporio/finance/statement/reconcile", corpo);
    const descarimbar = (tk: string, corpo: unknown) => chamar(tk, R.reconciliar, "DELETE", "emporio/finance/statement/reconcile", corpo);
    const extrato = (tk: string, c: { id: string }, qs = "") =>
      chamar(tk, R.extrato, "GET", `emporio/finance/statement?bank_account_id=${c.id}&de=${atras(30)}&ate=${hojeStr}${qs}`);
    const consolidado = (tk: string, c: { id: string }, qs = "") =>
      chamar(tk, R.extrato, "GET", `emporio/finance/statement?places=conta:${c.id}&de=${atras(30)}&ate=${hojeStr}${qs}`);
    const informar = (tk: string, c: { id: string }, corpo: unknown) =>
      chamar(tk, R.saldos, "POST", `emporio/bank-accounts/${c.id}/balance-checks`, corpo, { id: c.id });
    const historico = (tk: string, c: { id: string }, qs = "") =>
      chamar(tk, R.saldos, "GET", `emporio/bank-accounts/${c.id}/balance-checks${qs}`, undefined, { id: c.id });

    // ------------------------------------------------------------------ 1. origem do carimbo
    console.log("1. origem do carimbo");
    const c1 = await mkConta("origem");
    const m1 = await mkMov(c1, "entrada", 10, atras(3));
    const rUm = await carimbar(tok, { kind: "movimento", id: m1 });
    check("carimbo_manual_grava_origem: o carimbo de uma linha grava a origem manual", rUm.status === 200 && (await movDe(m1)).reconciled_source === "manual", j([rUm.corpo, (await movDe(m1)).reconciled_source]));
    const mAntigo = await mkMov(c1, "saida", 4, atras(3), { reconciled_at: new Date(), reconciled_by_user_id: owner.id });
    check("(fixture) o carimbo antigo tem a origem nula no banco", (await movDe(mAntigo)).reconciled_source === null);
    const e1 = await extrato(tok, c1);
    const lm1 = e1.corpo?.data?.lines?.find((l: Dado) => l.id === m1);
    const lAnt = e1.corpo?.data?.lines?.find((l: Dado) => l.id === mAntigo);
    check("a linha carimbada agora mostra reconciled_source manual", lm1?.reconciled_source === "manual", j(lm1));
    check("carimbo_antigo_aparece_como_manual: origem nula com carimbo vira manual na view, sem migração", lAnt?.reconciled_source === "manual" && lAnt?.reconciled_at !== null, j(lAnt));
    const mSem = await mkMov(c1, "entrada", 3, atras(2));
    const e1b = await extrato(tok, c1);
    check("a linha sem carimbo mostra reconciled_source nulo", e1b.corpo?.data?.lines?.find((l: Dado) => l.id === mSem)?.reconciled_source === null);
    const rDesc = await descarimbar(tok, { kind: "movimento", id: m1 });
    check("descarimbar uma linha limpa a origem", rDesc.status === 200 && (await movDe(m1)).reconciled_source === null && (await movDe(m1)).reconciled_at === null, j(rDesc.corpo));

    // ------------------------------------------------------------------ 2. lote
    console.log("\n2. lote");
    const c2 = await mkConta("lote");
    const ids200: string[] = [];
    for (let i = 0; i < 200; i += 1) ids200.push(await mkMov(c2, "entrada", 1 + i, atras(4)));
    const semAntes = await contar();
    const rLote = await carimbar(tok, { ids: ids200 });
    const carimbados = await P.cashMovement.count({ where: { id: { in: ids200 }, reconciled_at: { not: null }, reconciled_source: "manual", reconciled_by_user_id: owner.id } });
    check("lote_de_200_carimba: 200 ids, todos com carimbo e origem manual", rLote.status === 200 && carimbados === 200, j([rLote.status, carimbados, rLote.corpo]).slice(0, 300));
    check("o lote devolve a contagem", rLote.corpo?.data?.count === 200 || rLote.corpo?.data?.carimbadas === 200 || rLote.corpo?.data?.stamped === 200, j(rLote.corpo));
    const hLote = await acoes("conciliacao.carimbar_lote");
    check("o Histórico do lote é UM registro com a contagem", hLote.length === 1 && /200/.test(hLote[0].summary), j(hLote.map((h: Dado) => h.summary)));
    const depois = await contar();
    check("o lote não criou movimento, lançamento nem baixa", depois.mov === semAntes.mov && depois.lanc === semAntes.lanc && depois.pag === semAntes.pag);
    const rLoteDesc = await descarimbar(tok, { ids: ids200 });
    const aindaCarimbados = await P.cashMovement.count({ where: { id: { in: ids200 }, reconciled_at: { not: null } } });
    check("descarimbar em lote de 200 limpa todos", rLoteDesc.status === 200 && aindaCarimbados === 0 && (await acoes("conciliacao.descarimbar_lote")).length === 1, j([rLoteDesc.status, aindaCarimbados]));

    const ids201 = [...ids200, await mkMov(c2, "entrada", 999, atras(4))];
    const r201 = await carimbar(tok, { ids: ids201 });
    check("lote_acima_de_200_recusa: 201 ids dão 422 em ids", erroDe(r201, 422, "ids") && (await P.cashMovement.count({ where: { id: { in: ids201 }, reconciled_at: { not: null } } })) === 0, j(r201.corpo));
    check("o mesmo no descarimbar: 422 em ids", erroDe(await descarimbar(tok, { ids: ids201 }), 422, "ids"));
    check("lista vazia: 422 em ids", erroDe(await carimbar(tok, { ids: [] }), 422, "ids"));
    const mRep = await mkMov(c2, "entrada", 7, atras(4));
    const rRep = await carimbar(tok, { ids: [mRep, mRep] });
    check("id repetido na lista: 422 em ids, nada gravado", erroDe(rRep, 422, "ids") && (await movDe(mRep)).reconciled_at === null, j(rRep.corpo));

    // recusa do lote inteiro
    const mA = await mkMov(c2, "entrada", 11, atras(4));
    const mB = await mkMov(c2, "entrada", 12, atras(4));
    const mJa = await mkMov(c2, "entrada", 13, atras(4), { reconciled_at: new Date(), reconciled_by_user_id: owner.id, reconciled_source: "manual" });
    const rJa = await carimbar(tok, { ids: [mA, mJa, mB] });
    check("id já carimbado: recusa o lote INTEIRO, 409 JA_CARIMBADO em ids, com details do id", erroDe(rJa, 409, "ids", "JA_CARIMBADO") && rJa.corpo?.error?.details?.id === mJa && (await movDe(mA)).reconciled_at === null && (await movDe(mB)).reconciled_at === null, j(rJa.corpo));
    const rNada = await carimbar(tok, { ids: [mA, "id-que-nao-existe"] });
    check("id inexistente: 404 em ids, nada gravado", erroDe(rNada, 404, "ids") && (await movDe(mA)).reconciled_at === null, j(rNada.corpo));
    const mGaveta = (await P.cashMovement.create({
      data: { tenant_id: t.id, establishment_id: lojaId, cash_register_id: caixaId, direction: "entrada", amount: 5, origin: "lancamento_direto", occurred_at: meioDia(atras(4)), created_by_user_id: owner.id },
    })).id as string;
    const rGav = await carimbar(tok, { ids: [mA, mGaveta] });
    check("linha que não é de conta (gaveta): 422 LINHA_NAO_E_DE_CONTA em ids, nada gravado", erroDe(rGav, 422, "ids", "LINHA_NAO_E_DE_CONTA") && (await movDe(mA)).reconciled_at === null, j(rGav.corpo));
    const rSem = await descarimbar(tok, { ids: [mA, mJa] });
    check("descarimbar lote com um sem carimbo: 409 SEM_CARIMBO, o carimbado segue carimbado", erroDe(rSem, 409, "ids", "SEM_CARIMBO") && !!(await movDe(mJa)).reconciled_at, j(rSem.corpo));
    const rOk = await carimbar(tok, { ids: [mA, mB] });
    check("lote pequeno válido: 200", rOk.status === 200 && (await movDe(mA)).reconciled_source === "manual" && (await movDe(mB)).reconciled_source === "manual", j(rOk.corpo));
    check("o formato antigo (uma linha) segue valendo na mesma rota", (await carimbar(tok, { kind: "movimento", id: mRep })).status === 200 && (await movDe(mRep)).reconciled_source === "manual");

    // casado com o extrato
    const mCasado = await mkMov(c2, "entrada", 21, atras(4), { reconciled_at: new Date(), reconciled_by_user_id: owner.id, reconciled_source: "ofx" });
    const mOutro = await mkMov(c2, "entrada", 22, atras(4), { reconciled_at: new Date(), reconciled_by_user_id: owner.id, reconciled_source: "manual" });
    await P.emporioBankStatementLine.create({
      data: { tenant_id: t.id, import_id: c2.importId, bank_account_id: c2.id, fitid: `m160-${stamp}-casada`, posted_on: dUTC(atras(4)), amount: 21, description: "Casada", status: "casada", cash_movement_id: mCasado, matched_by_user_id: owner.id, matched_at: new Date() },
    });
    const rCas = await descarimbar(tok, { ids: [mOutro, mCasado] });
    check(
      "descarimbar_em_lote_com_um_casado_recusa_tudo: 409 CASADA_NO_EXTRATO em ids, nenhum dos dois perde o carimbo",
      erroDe(rCas, 409, "ids", "CASADA_NO_EXTRATO") && rCas.corpo?.error?.details?.id === mCasado && !!(await movDe(mOutro)).reconciled_at && !!(await movDe(mCasado)).reconciled_at && (await movDe(mCasado)).reconciled_source === "ofx",
      j(rCas.corpo),
    );
    const rCasUm = await descarimbar(tok, { kind: "movimento", id: mCasado });
    check("achado 1: o descarimbar de uma linha casada segue recusando com CASADA_NO_EXTRATO", erroDe(rCasUm, 409, "id", "CASADA_NO_EXTRATO") && !!(await movDe(mCasado)).reconciled_at, j(rCasUm.corpo));

    // permissão
    check("o Caixa não carimba em lote: 403", (await carimbar(tokCaixa, { ids: [mSem] })).status === 403 && (await movDe(mSem)).reconciled_at === null);
    check("o Caixa não descarimba em lote: 403", (await descarimbar(tokCaixa, { ids: [mOutro] })).status === 403 && !!(await movDe(mOutro)).reconciled_at);
    const cB = await mkConta("alheia", tB.id, empresaB.id);
    const mAlheio = await mkMov(cB, "entrada", 8, atras(3));
    check("movimento de outro tenant no lote: 404 em ids", erroDe(await carimbar(tok, { ids: [mAlheio] }), 404, "ids") && (await movDe(mAlheio)).reconciled_at === null);

    // ------------------------------------------------------------------ 3. filtro por origem
    console.log("\n3. filtro por origem do carimbo");
    const c3 = await mkConta("filtro");
    const fSem = await mkMov(c3, "entrada", 31, atras(3));
    const fMan = await mkMov(c3, "entrada", 32, atras(3), { reconciled_at: new Date(), reconciled_by_user_id: owner.id, reconciled_source: "manual" });
    const fOfx = await mkMov(c3, "entrada", 33, atras(3), { reconciled_at: new Date(), reconciled_by_user_id: owner.id, reconciled_source: "ofx" });
    const fAnt = await mkMov(c3, "entrada", 34, atras(3), { reconciled_at: new Date(), reconciled_by_user_id: owner.id });
    const idsDe = (r: Resp) => (r.corpo?.data?.lines ?? []).map((l: Dado) => l.id).sort();
    const so = (...x: string[]) => x.sort();
    const todas = await extrato(tok, c3);
    const eMan = await extrato(tok, c3, "&origem_carimbo=manual");
    const eOfx = await extrato(tok, c3, "&origem_carimbo=ofx");
    const eSem = await extrato(tok, c3, "&origem_carimbo=sem");
    check("sem filtro: as quatro linhas", j(idsDe(todas)) === j(so(fSem, fMan, fOfx, fAnt)), j(idsDe(todas)));
    check("filtro_por_origem: manual traz o manual e o antigo (origem nula)", j(idsDe(eMan)) === j(so(fMan, fAnt)), j(idsDe(eMan)));
    check("ofx traz só o casado pelo OFX", j(idsDe(eOfx)) === j(so(fOfx)), j(idsDe(eOfx)));
    check("sem traz só a linha sem carimbo", j(idsDe(eSem)) === j(so(fSem)), j(idsDe(eSem)));
    check("o saldo de fechamento não muda com o filtro", eOfx.corpo?.data?.closing_balance === todas.corpo?.data?.closing_balance && todas.corpo?.data?.closing_balance === 130, j([eOfx.corpo?.data?.closing_balance, todas.corpo?.data?.closing_balance]));
    const eRuim = await extrato(tok, c3, "&origem_carimbo=qualquer");
    check("origem inválida: 422 em origem_carimbo", erroDe(eRuim, 422, "origem_carimbo"), j(eRuim.corpo));
    const cMan = await consolidado(tok, c3, "&origem_carimbo=manual");
    const cOfx = await consolidado(tok, c3, "&origem_carimbo=ofx");
    const cTodas = await consolidado(tok, c3);
    check("consolidado: o filtro por origem vale e cada linha traz reconciled_source", j(idsDe(cMan)) === j(so(fMan, fAnt)) && j(idsDe(cOfx)) === j(so(fOfx)) && cOfx.corpo?.data?.lines?.[0]?.reconciled_source === "ofx", j([idsDe(cMan), idsDe(cOfx)]));
    check("consolidado: o saldo corrido segue o do extrato inteiro (a linha ofx vem com o saldo depois dela)", cOfx.corpo?.data?.lines?.[0]?.running_balance === cTodas.corpo?.data?.lines?.find((l: Dado) => l.id === fOfx)?.running_balance && cOfx.corpo?.data?.closing_balance === 130, j([cOfx.corpo?.data?.lines?.[0]?.running_balance, cOfx.corpo?.data?.closing_balance]));
    check("consolidado: origem inválida: 422 em origem_carimbo", erroDe(await consolidado(tok, c3, "&origem_carimbo=x"), 422, "origem_carimbo"));

    // ------------------------------------------------------------------ 4. saldo informado
    console.log("\n4. saldo informado");
    const c4 = await mkConta("saldo");
    const aq = await K.criarAdquirenteAction(db, owner, { name: `M160 adq ${stamp}` });
    if (!aq.ok) throw new Error(`adquirente: ${j(aq)}`);
    const taxa = await K.criarTaxaAction(db, owner, {
      establishment_id: lojaId, acquirer_id: aq.data.id, brand: "qualquer", kind: "credito_vista", installments_from: 1, installments_to: 1,
      fee_pct: 2, days: 1, bank_account_id: c4.id, valid_from: meioDia("2020-01-01"),
    });
    if (!taxa.ok) throw new Error(`taxa: ${j(taxa)}`);
    const venda = async (net: number, on: string) => {
      const gross = Math.max(10, Math.ceil(net / 10) * 10);
      let r: Dado = null;
      for (let tentativa = 0; tentativa < 5; tentativa += 1) {
        try {
          r = await V.venderAction(db, owner, {
            operation_key: `m160-${stamp}-${(seq += 1)}`, establishment_id: lojaId, cash_register_id: caixaId, customer_id: cliente.id,
            items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: gross / 10 }],
            payments: [{ kind: "credito_vista", amount: gross, acquirer_id: aq.data.id, brand: "visa_master" }],
          } as Dado);
          break;
        } catch (e) {
          if (tentativa === 4 || !/write conflict|deadlock/i.test(String(e))) throw e;
          await new Promise((res) => setTimeout(res, 300 * (tentativa + 1)));
        }
      }
      if (!r.ok) throw new Error(`venda: ${j(r)}`);
      const p = ((await P.cardReceivable.findMany({ where: { sale_id: r.data.id } })) as Dado[])[0];
      await P.cardReceivable.update({ where: { id: p.id }, data: { expected_on: dUTC(on), effective_on: dUTC(on), net_amount: net, effective_net: net, fee_amount: Math.round((gross - net) * 100) / 100 } });
      return p.id as string;
    };
    await mkMov(c4, "entrada", 1000, atras(10));
    await mkMov(c4, "saida", 200, atras(5));
    await mkMov(c4, "entrada", 50, atras(2));
    await venda(97.5, atras(3));
    await venda(40, somaDias(hojeStr, 2));
    const antes4 = await contar();

    const r1 = await informar(tok, c4, { balance_on: atras(6), bank_balance: 1000 });
    const d1 = r1.corpo?.data;
    check("saldo_informado_compara_com_o_do_sistema_na_data: em D-6 o sistema tem 1000 (só o primeiro movimento)", r1.status < 300 && d1?.system_balance === 1000 && d1?.difference === 0 && d1?.has_difference === false && d1?.source === "manual" && d1?.balance_on === atras(6), j(r1.corpo));
    const r2 = await informar(tok, c4, { balance_on: atras(4), bank_balance: 750, notes: "extrato do aplicativo" });
    const d2 = r2.corpo?.data;
    check("em D-4 o sistema tem 800 (a saída do dia D-5 já entrou); o banco disse 750: diferença -50", d2?.system_balance === 800 && d2?.difference === -50 && d2?.has_difference === true && d2?.notes === "extrato do aplicativo", j(r2.corpo));
    const r3 = await informar(tok, c4, { balance_on: atras(5), bank_balance: 800 });
    check("o fim do dia conta o movimento do próprio dia: em D-5 o sistema tem 800", r3.corpo?.data?.system_balance === 800 && r3.corpo?.data?.has_difference === false, j(r3.corpo));
    const r4 = await informar(tok, c4, { balance_on: atras(3), bank_balance: 900 });
    check("parcela_de_cartao_conta_no_saldo_do_sistema: em D-3 entra a parcela de 97,50 (897,50) e a diferença é 2,50", r4.corpo?.data?.system_balance === 897.5 && r4.corpo?.data?.difference === 2.5 && r4.corpo?.data?.has_difference === true, j(r4.corpo));
    const r4b = await informar(tok, c4, { balance_on: atras(4), bank_balance: 800 });
    check("a parcela de D-3 NÃO entra no saldo de D-4 (800)", r4b.corpo?.data?.system_balance === 800, j(r4b.corpo));
    const rHoje = await informar(tok, c4, { balance_on: hojeStr, bank_balance: 947.5 });
    check("hoje é permitido; a parcela que cai depois de hoje não conta (947,50)", rHoje.status < 300 && rHoje.corpo?.data?.system_balance === 947.5 && rHoje.corpo?.data?.has_difference === false, j(rHoje.corpo));
    const depois4 = await contar();
    check("diferenca_destacada_e_nada_ajustado: nenhum movimento, lançamento ou baixa foi criado", depois4.mov === antes4.mov && depois4.lanc === antes4.lanc && depois4.pag === antes4.pag, j([antes4, depois4]));
    check("e a diferença segue só no registro (o sistema não se ajusta)", d2?.has_difference === true && (await P.cashMovement.count({ where: { bank_account_id: c4.id, origin: { in: ["ajuste_cartao"] } } })) === 0);

    const rFut = await informar(tok, c4, { balance_on: somaDias(hojeStr, 1), bank_balance: 10 });
    check("saldo_informado_no_futuro_recusa: 422 em balance_on", erroDe(rFut, 422, "balance_on"), j(rFut.corpo));
    check("data que não existe: 422 em balance_on", erroDe(await informar(tok, c4, { balance_on: "2026-02-31", bank_balance: 1 }), 422, "balance_on"));
    check("sem data: 422 em balance_on", erroDe(await informar(tok, c4, { bank_balance: 1 }), 422, "balance_on"));
    check("saldo que não é número: 422 em bank_balance", erroDe(await informar(tok, c4, { balance_on: atras(1), bank_balance: "abc" }), 422, "bank_balance"));
    check("saldo com mais de duas casas: 422 em bank_balance", erroDe(await informar(tok, c4, { balance_on: atras(1), bank_balance: 10.005 }), 422, "bank_balance"));
    check("observação com mais de 300 caracteres: 422 em notes", erroDe(await informar(tok, c4, { balance_on: atras(1), bank_balance: 10, notes: "x".repeat(301) }), 422, "notes"));
    const rNeg = await informar(tok, c4, { balance_on: atras(1), bank_balance: -25.5 });
    check("saldo negativo (conta no limite) é válido", rNeg.status < 300 && rNeg.corpo?.data?.bank_balance === -25.5, j(rNeg.corpo));
    check("nenhuma das recusas gravou", (await P.emporioBankBalanceCheck.count({ where: { bank_account_id: c4.id } })) === 7);

    // histórico
    console.log("\n5. histórico dos saldos");
    await P.emporioBankBalanceCheck.create({
      data: { tenant_id: t.id, bank_account_id: c4.id, balance_on: dUTC(atras(8)), bank_balance: 1000, source: "ofx", import_id: c4.importId, created_by_user_id: owner.id },
    });
    const h = await historico(tok, c4);
    const lista: Dado[] = h.corpo?.data?.checks ?? [];
    const datas = lista.map((x) => x.balance_on);
    check("historico_dos_saldos: devolve todos os registros, os mais recentes primeiro", h.status === 200 && lista.length === 8 && j(datas) === j([...datas].sort().reverse()), j(datas));
    check("mais de um registro na mesma data é permitido (histórico): D-4 aparece duas vezes", lista.filter((x) => x.balance_on === atras(4)).length === 2);
    const doOfx = lista.find((x) => x.source === "ofx");
    check("o registro do OFX vem com a origem ofx, o saldo do sistema e a diferença (1000 em D-8: sistema 1000)", doOfx?.system_balance === 1000 && doOfx?.difference === 0 && doOfx?.balance_on === atras(8), j(doOfx));
    check("cada registro traz system_balance, difference e has_difference", lista.every((x) => typeof x.system_balance === "number" && typeof x.difference === "number" && typeof x.has_difference === "boolean"));
    check("a diferença é saldo do banco menos saldo do sistema, em centavos (D-3: 2,50)", lista.find((x) => x.balance_on === atras(3))?.difference === 2.5);
    const hFaixa = await historico(tok, c4, `?de=${atras(5)}&ate=${atras(3)}`);
    check("de e ate recortam o histórico: só D-5, D-4 (dois) e D-3 entram, 4 registros", (hFaixa.corpo?.data?.checks ?? []).length === 4, j((hFaixa.corpo?.data?.checks ?? []).map((x: Dado) => x.balance_on)));
    check("de inválido: 422 em de", erroDe(await historico(tok, c4, "?de=ontem"), 422, "de"));
    check("de depois de ate: 422 em de", erroDe(await historico(tok, c4, `?de=${atras(1)}&ate=${atras(3)}`), 422, "de"));
    const hAud = await acoes("conciliacao.saldo_informado");
    check("o Histórico do Empório registra cada saldo informado", hAud.length === 7, String(hAud.length));

    // permissão e isolamento
    check("o Caixa não informa saldo: 403", (await informar(tokCaixa, c4, { balance_on: atras(1), bank_balance: 1 })).status === 403);
    check("o Caixa não lê o histórico: 403", (await historico(tokCaixa, c4)).status === 403);
    check("conta de outro tenant: 404 em bank_account_id (informar e listar)", erroDe(await informar(tok, cB, { balance_on: atras(1), bank_balance: 1 }), 404, "bank_account_id") && erroDe(await historico(tok, cB), 404, "bank_account_id"));
    check("nada foi gravado na conta do outro tenant", (await P.emporioBankBalanceCheck.count({ where: { bank_account_id: cB.id } })) === 0);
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

  console.log(falhas === 0 ? "\n✅ M160 completo" : `\n❌ M160: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
