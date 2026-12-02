import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M148: Módulo 39 (Empório), Documento Mestre, Entrega 3 (cheques), Tarefa 2: os dados obrigatórios do cheque e o
 * estado "A completar" (C22 a C24, Q413).
 * Roda: `npm run test:m148`
 *
 * O que está sob prova passa pelas ROTAS (Request construído com token); as fixtures usam rota e prisma.
 *
 * Seção 1: `campoFaltante`, `chequeIncompleto` e `grupoNaCarteira`, puras.
 * Seção 2: a venda com cheque incompleto continua gravando (Q413) e o cheque aparece "A completar".
 * Seção 3: o depósito recusa com o `field` do primeiro obrigatório que falta, na ordem da spec.
 * Seção 4: completar aceita agência, conta, CPF/CNPJ e observação; CPF errado recusa; CNPJ com máscara aceita.
 * Seção 5: o Histórico do completar traz antes e depois.
 * Seção 6: cheque antigo (só número, banco e data) passa a "A completar"; reapresentado também.
 * Seção 7: isolamento entre tenants.
 * Seção 8 (Task 4): devolução temporária e reapresentação (RF-FIN-025, 026), roda antes da 7 no arquivo.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M148: Módulo 39 (Empório), Entrega 3: dados obrigatórios do cheque e \"A completar\"\n");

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
const chave = (p: string) => `m148-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const emDias = (k: number) => new Date(new Date(`${hojeStr}T12:00:00Z`).getTime() + k * DIA).toISOString().slice(0, 10);

const CPF = "529.982.247-25";
const CNPJ_MASCARA = "11.222.333/0001-81";

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, id?: string): Promise<Resp> {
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
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const M = (await import("@/lib/emporio/cheque")) as Dado;
  const { papelDeFixture, vincularTodas } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const R = {
    sales: () => import("@/app/api/v1/emporio/sales/route"),
    checks: () => import("@/app/api/v1/emporio/checks/route"),
    cheque: () => import("@/app/api/v1/emporio/checks/[id]/route"),
    deposit: () => import("@/app/api/v1/emporio/checks/[id]/deposit/route"),
    clear: () => import("@/app/api/v1/emporio/checks/[id]/clear/route"),
    voltou: () => import("@/app/api/v1/emporio/checks/[id]/return/route"),
    temporary: () => import("@/app/api/v1/emporio/checks/[id]/temporary-return/route"),
    projection: () => import("@/app/api/v1/emporio/finance/projection/route"),
  };

  async function montar(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M148 ${rotulo} ${stamp}`, document: `M148${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: `M148 ${rotulo}`, email: `m148-${rotulo}-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const owner = { id: u.id, role: "OWNER" as const, email: u.email };
    const db = prismaForTenant(t.id) as Dado;
    const l = await Cat.criarEstabelecimentoAction(db, owner, { name: `M148 ${rotulo} Loja` });
    if (!l.ok) throw new Error(`loja: ${j(l)}`);
    const loja = l.data.id as string;
    await vincularTodas(prisma, t.id, [], [loja]);
    const cat = await db.productCategory.create({ data: scoped({ name: `M148 categoria ${rotulo}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `M148 Ração ${rotulo} ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, owner, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, owner, { establishment_id: loja, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, owner, { establishment_id: loja, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    await abrirTurnoDeTeste(db, owner, loja);
    const reg = (await db.cashRegister.findFirst({ where: { establishment_id: loja, number: 1 } }))?.id as string;
    const cli = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M148 Cliente ${rotulo}` } });
    const conta = (await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: `M148 Banco ${rotulo}` } })).id;
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    return { tenantId: t.id as string, loja, reg, cliente: cli.id as string, conta, prodId: prod.data.id as string, presId: pres.data.id as string, tok };
  }

  type Mundo = Awaited<ReturnType<typeof montar>>;

  /** Venda pela rota com um cheque (preço 10 o quilo); devolve a venda e o cheque. */
  async function vendaComCheque(w: Mundo, amount: number, check: Dado) {
    const resp = await chamar(w.tok, R.sales, "POST", "emporio/sales", {
      operation_key: chave("venda"), establishment_id: w.loja, cash_register_id: w.reg, customer_id: w.cliente,
      items: [{ emporio_product_id: w.prodId, presentation_id: w.presId, quantity: amount / 10 }],
      payments: [{ kind: "cheque", amount, check }],
    });
    if (resp.status !== 201) return { resp, id: "" };
    const c = await P.emporioCheck.findFirst({ where: { sale_id: resp.corpo.data.id } });
    return { resp, id: c?.id as string };
  }
  const patch = (w: Mundo, id: string, corpo: unknown) => chamar(w.tok, R.cheque, "PATCH", `emporio/checks/${id}`, corpo, id);
  const depositar = (w: Mundo, id: string) => chamar(w.tok, R.deposit, "POST", `emporio/checks/${id}/deposit`, { bank_account_id: w.conta }, id);
  const lerCheque = (id: string): Promise<Dado> => P.emporioCheck.findUnique({ where: { id } });

  try {
    // ------------------------------------------------------------------ seção 1
    console.log("1. campoFaltante, chequeIncompleto e grupoNaCarteira, puras");
    const cheio = { status: "recebido", bank: "Sicredi", agency: "0001", account: "12345-6", number: "5001", holder_name: "Fulano", holder_document: "52998224725", amount: 100, good_for: new Date("2026-12-10T12:00:00Z") };
    check("completo: campoFaltante é null", typeof M.campoFaltante === "function" && M.campoFaltante(cheio) === null);
    const ordem = ["bank", "agency", "account", "number", "holder_name", "holder_document", "amount", "good_for"];
    const campos: Dado = { bank: null, agency: null, account: null, number: null, holder_name: "   ", holder_document: null, amount: 0, good_for: null };
    const quebrado: Dado = { ...cheio, ...campos };
    let ordemOk = typeof M.campoFaltante === "function";
    for (const campo of ordem) {
      const parcial = { ...quebrado };
      for (const antes of ordem.slice(0, ordem.indexOf(campo))) parcial[antes] = cheio[antes as keyof typeof cheio];
      if (M.campoFaltante?.(parcial) !== campo) ordemOk = false;
    }
    check("o primeiro faltante segue a ordem: banco, agência, conta, número, nome, documento, valor, bom para", ordemOk);
    check("nome só com espaço conta como faltando", M.campoFaltante?.({ ...cheio, holder_name: "  " }) === "holder_name");
    check("valor 0 conta como faltando", M.campoFaltante?.({ ...cheio, amount: 0 }) === "amount");
    check("recebido sem CPF/CNPJ: incompleto", M.chequeIncompleto({ ...cheio, holder_document: null }) === true);
    check("reapresentado sem agência: incompleto", M.chequeIncompleto({ ...cheio, status: "reapresentado", agency: null }) === true);
    for (const st of ["depositado", "compensado", "devolvido", "devolvido_ao_cliente", "repassado"]) {
      check(`${st} com tudo nulo nunca é "A completar"`, M.chequeIncompleto({ ...cheio, status: st, bank: null, agency: null, holder_document: null, good_for: null }) === false);
    }
    check("grupo 1: sem bom para", M.grupoNaCarteira({ ...cheio, good_for: null }) === 1);
    check("grupo 2: com bom para e sem CPF/CNPJ", M.grupoNaCarteira({ ...cheio, holder_document: null }) === 2);
    check("grupo 3: completo", M.grupoNaCarteira(cheio) === 3);
    check("grupo 1 também vale para reapresentado", M.grupoNaCarteira({ ...cheio, status: "reapresentado", good_for: null }) === 1);

    // ------------------------------------------------------------------ mundo
    const A = await montar("A");
    const B = await montar("B");

    // ------------------------------------------------------------------ seção 2
    console.log("\n2. venda com cheque incompleto continua gravando (Q413)");
    const v = await vendaComCheque(A, 100, { holder_name: "Emitente M148" });
    check("a venda com cheque só de nome e valor grava (201)", v.resp.status === 201, `${v.resp.status} ${j(v.resp.corpo).slice(0, 200)}`);
    const lista = await chamar(A.tok, R.checks, "GET", "emporio/checks");
    const visto = (lista.corpo?.data ?? []).find((c: Dado) => c.id === v.id);
    check("o cheque aparece na carteira como incomplete", visto?.incomplete === true, j(visto));

    // ------------------------------------------------------------------ seção 3
    console.log("\n3. o depósito recusa com o field do primeiro faltante");
    const passos: [string, Dado][] = [
      ["bank", { bank: "Sicredi" }],
      ["agency", { agency: "0001" }],
      ["account", { account: "12345-6" }],
      ["number", { number: "5001" }],
      ["holder_document", { holder_document: CPF }],
      ["good_for", { good_for: emDias(10) }],
    ];
    for (const [esperado, completa] of passos) {
      const r = await depositar(A, v.id);
      check(`depositar recusa 409 CHEQUE_INCOMPLETO com field ${esperado}`, erroDe(r, 409, esperado, "CHEQUE_INCOMPLETO"), `${r.status} ${j(r.corpo?.error)}`);
      const p = await patch(A, v.id, completa);
      check(`completar ${esperado} aceita`, p.status === 200, `${p.status} ${j(p.corpo?.error)}`);
    }
    const dep = await depositar(A, v.id);
    check("completo, o cheque deposita", dep.status === 200 && dep.corpo?.data?.status === "depositado", `${dep.status} ${j(dep.corpo?.error)}`);

    // ------------------------------------------------------------------ seção 4
    console.log("\n4. completar: agência, conta, documento e observação (C22, C23)");
    const k = await vendaComCheque(A, 50, { holder_name: "Emitente K" });
    const p1 = await patch(A, k.id, { agency: " 1234 ", account: "99999-0", holder_document: CPF, notes: "  entregue pelo filho  " });
    check("aceita os quatro campos novos", p1.status === 200, `${p1.status} ${j(p1.corpo?.error)}`);
    const d1 = await lerCheque(k.id);
    check("grava agência e conta aparadas", d1.agency === "1234" && d1.account === "99999-0", j(d1));
    check("grava o CPF só com dígitos", d1.holder_document === "52998224725", String(d1.holder_document));
    check("grava a observação aparada", d1.notes === "entregue pelo filho", String(d1.notes));
    check("a resposta traz os campos novos", p1.corpo?.data?.agency === "1234" && p1.corpo?.data?.holder_document === "52998224725" && p1.corpo?.data?.notes === "entregue pelo filho", j(p1.corpo?.data));
    const pErr = await patch(A, k.id, { holder_document: "529.982.247-26" });
    check("CPF com dígito errado recusa VALIDATION_ERROR em holder_document", erroDe(pErr, 422, "holder_document", "VALIDATION_ERROR"), `${pErr.status} ${j(pErr.corpo?.error)}`);
    check("o CPF errado não gravou", (await lerCheque(k.id)).holder_document === "52998224725");
    const pCurto = await patch(A, k.id, { holder_document: "123" });
    check("documento com tamanho errado recusa em holder_document", erroDe(pCurto, 422, "holder_document"), `${pCurto.status} ${j(pCurto.corpo?.error)}`);
    const pCnpj = await patch(A, k.id, { holder_document: CNPJ_MASCARA });
    check("CNPJ válido com máscara aceita", pCnpj.status === 200, `${pCnpj.status} ${j(pCnpj.corpo?.error)}`);
    check("o CNPJ grava só os 14 dígitos", (await lerCheque(k.id)).holder_document === "11222333000181");
    const pCnpjRuim = await patch(A, k.id, { holder_document: "11.222.333/0001-82" });
    check("CNPJ com dígito errado recusa", erroDe(pCnpjRuim, 422, "holder_document"), `${pCnpjRuim.status} ${j(pCnpjRuim.corpo?.error)}`);
    const pVazio = await patch(A, k.id, { agency: "" });
    check("apagar a agência que já existe recusa em agency", erroDe(pVazio, 422, "agency"), `${pVazio.status} ${j(pVazio.corpo?.error)}`);

    // ------------------------------------------------------------------ seção 5
    console.log("\n5. o Histórico traz antes e depois");
    const k2 = await vendaComCheque(A, 30, { holder_name: "Emitente K2" });
    await patch(A, k2.id, { agency: "0007" });
    await patch(A, k2.id, { agency: "0008", notes: "obs nova" });
    const logs: Dado[] = await P.emporioAuditLog.findMany({ where: { target_id: k2.id, action: "cheque.completar" }, orderBy: { created_at: "asc" } });
    check("duas escritas, duas linhas no Histórico", logs.length === 2, String(logs.length));
    const ch = (logs[1]?.changes ?? []) as Dado[];
    const ag = ch.find((c) => /ag[eê]ncia/i.test(String(c.campo)));
    check("a segunda traz agência de 0007 para 0008", ag?.antes === "0007" && ag?.depois === "0008", j(ch));
    check("e a observação, de nada para o texto", ch.some((c) => /observa/i.test(String(c.campo)) && (c.antes ?? null) === null && c.depois === "obs nova"), j(ch));
    check("o resumo não diz null", !/null|undefined/.test(String(logs[1]?.summary)), String(logs[1]?.summary));

    // ------------------------------------------------------------------ seção 6
    console.log("\n6. cheque antigo e reapresentado");
    // O cheque antigo: o que existia antes da Entrega 3 tinha só número, banco e data.
    const antigo = { id: (await vendaComCheque(A, 40, { holder_name: "Antigo" })).id };
    await P.emporioCheck.update({ where: { id: antigo.id }, data: { number: "777", bank: "Banco do Brasil", good_for: new Date(`${emDias(5)}T12:00:00Z`) } });
    const lista2 = await chamar(A.tok, R.checks, "GET", "emporio/checks");
    const visto2 = (lista2.corpo?.data ?? []).find((c: Dado) => c.id === antigo.id);
    check("o cheque antigo (só número, banco e data) aparece A completar", visto2?.incomplete === true, j(visto2));
    const dAntigo = await depositar(A, antigo.id);
    check("e não deposita: field agency", erroDe(dAntigo, 409, "agency", "CHEQUE_INCOMPLETO"), `${dAntigo.status} ${j(dAntigo.corpo?.error)}`);
    const reap = { id: (await vendaComCheque(A, 40, { holder_name: "Reapresentado" })).id };
    await P.emporioCheck.update({
      where: { id: reap.id },
      data: { number: "778", bank: "Banco do Brasil", agency: "0001", account: "1-1", good_for: new Date(`${emDias(5)}T12:00:00Z`), status: "reapresentado" },
    });
    const lista3 = await chamar(A.tok, R.checks, "GET", "emporio/checks");
    const visto3 = (lista3.corpo?.data ?? []).find((c: Dado) => c.id === reap.id);
    check("o reapresentado sem CPF/CNPJ aparece A completar", visto3?.incomplete === true, j(visto3));
    const pReap = await patch(A, reap.id, { holder_document: CPF });
    check("e dá para completar o reapresentado", pReap.status === 200 && pReap.corpo?.data?.incomplete === false, `${pReap.status} ${j(pReap.corpo?.error)}`);
    const dReap = await depositar(A, reap.id);
    check("o reapresentado completo deposita (Task 4)", dReap.status === 200 && dReap.corpo?.data?.status === "depositado", `${dReap.status} ${j(dReap.corpo?.error)}`);

    // ------------------------------------------------------------------ seção 8
    console.log("\n8. temporaria_e_reapresentacao (RF-FIN-025, 026)");
    const temporaria = (w: Mundo, id: string, corpo: unknown) => chamar(w.tok, R.temporary, "POST", `emporio/checks/${id}/temporary-return`, corpo, id);
    const compensar = (w: Mundo, id: string) => chamar(w.tok, R.clear, "POST", `emporio/checks/${id}/clear`, {}, id);
    const voltou = (w: Mundo, id: string, corpo: unknown) => chamar(w.tok, R.voltou, "POST", `emporio/checks/${id}/return`, corpo, id);
    const completo = (extra: Dado = {}) => ({
      number: `${(seq += 1)}`, bank: "Sicredi", agency: "0001", account: "12345-6", holder_name: "Emitente T4", holder_document: CPF, good_for: emDias(5), ...extra,
    });
    /** A venda não leva agência, conta e documento: o cheque nasce "A completar" e é completado pela rota. */
    const vendaCompleta = async (w: Mundo, amount: number, dados: Dado) => {
      const { agency, account, holder_document, ...naVenda } = dados;
      const v8 = await vendaComCheque(w, amount, naVenda);
      if (v8.id) await patch(w, v8.id, { agency, account, holder_document });
      return v8;
    };
    const doEntrada = async (id: string): Promise<Dado> => {
      const c = await lerCheque(id);
      const pg = await P.financialPayment.findUnique({ where: { id: c.financial_payment_id } });
      return { cheque: c, pagamento: pg, entrada: await P.financialEntry.findUnique({ where: { id: pg.entry_id } }) };
    };
    const semanaDe = (fluxo: Dado, d: string) => (fluxo.corpo?.data?.weeks ?? []).find((s: Dado) => s.de <= d && d <= s.ate);

    // temporaria_mantem_a_divida_quitada_e_nao_move_dinheiro
    const t1 = await vendaCompleta(A, 120, completo());
    await depositar(A, t1.id);
    const antes1 = await doEntrada(t1.id);
    const t8_r1 = await temporaria(A, t1.id, { reason: "Sem fundos, reapresentar", good_for: emDias(20) });
    check("temporaria: 200 e status reapresentado", t8_r1.status === 200 && t8_r1.corpo?.data?.status === "reapresentado", `${t8_r1.status} ${j(t8_r1.corpo?.error)}`);
    const t8_d1 = await doEntrada(t1.id);
    check("temporaria: sai da conta (deposited_at e bank_account_id nulos)", t8_d1.cheque.deposited_at === null && t8_d1.cheque.bank_account_id === null, j(t8_d1.cheque));
    check("temporaria: grava a nova previsão, a data e a contagem", t8_d1.cheque.good_for?.toISOString().slice(0, 10) === emDias(20) && t8_d1.cheque.represented_at !== null && t8_d1.cheque.represent_count === 1, j(t8_d1.cheque));
    check("temporaria: a dívida continua quitada e a baixa não foi estornada", t8_d1.entrada.status === "paid" && antes1.entrada.status === "paid" && t8_d1.pagamento.reversed_at === null);
    check("temporaria: nenhum movimento de dinheiro do cheque", (await P.cashMovement.count({ where: { check_id: t1.id } })) === 0);
    check("temporaria: Histórico gravado uma vez", (await P.emporioAuditLog.count({ where: { target_id: t1.id, action: "cheque.devolvido_temporario" } })) === 1);
    const t8_r1b = await temporaria(A, t1.id, { reason: "De novo", good_for: emDias(30) });
    check("temporaria: o segundo clique recusa por estado (409 CHECK_STATUS)", erroDe(t8_r1b, 409, undefined, "CHECK_STATUS"), `${t8_r1b.status} ${j(t8_r1b.corpo?.error)}`);
    check("temporaria: a contagem não subiu", (await lerCheque(t1.id)).represent_count === 1);

    // reapresentado_deposita_de_novo_e_compensa_uma_vez
    const dNovo = await depositar(A, t1.id);
    check("reapresentado deposita de novo", dNovo.status === 200 && dNovo.corpo?.data?.status === "depositado", `${dNovo.status} ${j(dNovo.corpo?.error)}`);
    const t8_c1 = await compensar(A, t1.id);
    check("e compensa", t8_c1.status === 200 && t8_c1.corpo?.data?.status === "compensado", `${t8_c1.status} ${j(t8_c1.corpo?.error)}`);
    const t8_c1b = await compensar(A, t1.id);
    check("compensar de novo recusa (409)", t8_c1b.status === 409, `${t8_c1b.status}`);
    const movs1: Dado[] = await P.cashMovement.findMany({ where: { check_id: t1.id } });
    check("o banco recebeu uma vez só, de 120", movs1.length === 1 && Number(movs1[0].amount) === 120 && movs1[0].direction === "entrada", j(movs1));
    const t8_t1c = await temporaria(A, t1.id, { reason: "Tarde demais", good_for: emDias(30) });
    check("cheque compensado não tem devolução temporária (409 CHECK_STATUS)", erroDe(t8_t1c, 409, undefined, "CHECK_STATUS"), `${t8_t1c.status} ${j(t8_t1c.corpo?.error)}`);

    // definitiva_depois_da_temporaria_estorna_uma_vez
    const t3 = await vendaCompleta(A, 90, completo());
    await depositar(A, t3.id);
    await temporaria(A, t3.id, { reason: "Sem fundos", good_for: emDias(12) });
    const pg3 = (await lerCheque(t3.id)).financial_payment_id as string;
    const df = await voltou(A, t3.id, { reason: "Emitente sumiu" });
    check("definitiva depois da temporária: 200 devolvido", df.status === 200 && df.corpo?.data?.status === "devolvido", `${df.status} ${j(df.corpo?.error)}`);
    const t8_c3 = await lerCheque(t3.id);
    const pagVenda = await P.financialPayment.findUnique({ where: { id: pg3 } });
    const estornos3 = pagVenda ? await P.financialPayment.count({ where: { entry_id: pagVenda.entry_id, amount: { lt: 0 } } }) : -1;
    check("a baixa foi estornada uma vez só", !!pagVenda && pagVenda.reversed_at !== null && estornos3 === 1, `${estornos3} ${j(pagVenda)}`);
    check("a dívida voltou a pendente", !!pagVenda && (await P.financialEntry.findUnique({ where: { id: pagVenda.entry_id } })).status === "pending");
    check("o cheque está devolvido e sem a baixa", t8_c3.status === "devolvido" && t8_c3.financial_payment_id === null);
    const df2 = await voltou(A, t3.id, { reason: "Outra vez" });
    check("a segunda definitiva recusa (409 CHECK_STATUS) e não estorna de novo", erroDe(df2, 409, undefined, "CHECK_STATUS") && pagVenda !== null &&
      (await P.financialPayment.count({ where: { entry_id: pagVenda.entry_id, amount: { lt: 0 } } })) === 1);

    // a definitiva também vale com o cheque ainda reapresentado (sem novo depósito)
    const t5 = await vendaCompleta(A, 60, completo());
    await depositar(A, t5.id);
    await temporaria(A, t5.id, { reason: "Sem fundos", good_for: emDias(9) });
    const df5 = await voltou(A, t5.id, { reason: "Sem fundos de vez" });
    check("o cheque reapresentado volta de vez (200 devolvido)", df5.status === 200 && df5.corpo?.data?.status === "devolvido", `${df5.status} ${j(df5.corpo?.error)}`);

    // temporaria_de_cheque_recebido_recusa_CHECK_STATUS
    const t4 = await vendaCompleta(A, 50, completo());
    const t8_r4 = await temporaria(A, t4.id, { reason: "Sem fundos", good_for: emDias(9) });
    check("temporaria de cheque recebido recusa 409 CHECK_STATUS", erroDe(t8_r4, 409, undefined, "CHECK_STATUS"), `${t8_r4.status} ${j(t8_r4.corpo?.error)}`);
    check("e nada mudou", (await lerCheque(t4.id)).status === "recebido" && (await lerCheque(t4.id)).represent_count === 0);

    // temporaria_sem_nova_previsao_recusa_field_good_for
    const t6 = await vendaCompleta(A, 40, completo());
    await depositar(A, t6.id);
    const semData = await temporaria(A, t6.id, { reason: "Sem fundos" });
    check("temporaria sem nova previsão recusa 422 em good_for", erroDe(semData, 422, "good_for"), `${semData.status} ${j(semData.corpo?.error)}`);
    const dataRuim = await temporaria(A, t6.id, { reason: "Sem fundos", good_for: "31/12/2026" });
    check("temporaria com data inválida recusa 422 em good_for", erroDe(dataRuim, 422, "good_for"), `${dataRuim.status} ${j(dataRuim.corpo?.error)}`);
    const noPassado = await temporaria(A, t6.id, { reason: "Sem fundos", good_for: emDias(-1) });
    check("temporaria_com_previsao_no_passado_recusa: 422 em good_for", erroDe(noPassado, 422, "good_for") && String(noPassado.corpo?.error?.message).includes("antes de hoje"), `${noPassado.status} ${j(noPassado.corpo?.error)}`);
    check("e o cheque segue depositado, sem nova previsão", (await lerCheque(t6.id)).status === "depositado" && (await lerCheque(t6.id)).represent_count === 0);
    const semMotivo = await temporaria(A, t6.id, { good_for: emDias(9) });
    check("temporaria sem motivo recusa 422 em reason", erroDe(semMotivo, 422, "reason"), `${semMotivo.status} ${j(semMotivo.corpo?.error)}`);
    check("as recusas não mexeram: segue depositado", (await lerCheque(t6.id)).status === "depositado");

    // projecao_usa_a_nova_previsao
    const t7 = await vendaCompleta(A, 77, completo({ good_for: emDias(5) }));
    await depositar(A, t7.id);
    const f0 = await chamar(A.tok, R.projection, "GET", "emporio/finance/projection?days=90");
    await temporaria(A, t7.id, { reason: "Sem fundos", good_for: emDias(50) });
    const f1 = await chamar(A.tok, R.projection, "GET", "emporio/finance/projection?days=90");
    const velha0 = semanaDe(f0, emDias(5))?.receivables?.checks;
    const velha1 = semanaDe(f1, emDias(5))?.receivables?.checks;
    const nova0 = semanaDe(f0, emDias(50))?.receivables?.checks;
    const nova1 = semanaDe(f1, emDias(50))?.receivables?.checks;
    check("projecao_usa_a_nova_previsao: a semana da previsão antiga perde 77", f1.status === 200 && Math.round((velha0 - velha1) * 100) === 7700, `${velha0} -> ${velha1}`);
    check("e a semana da nova previsão ganha 77 (o reapresentado entra pela nova data)", Math.round((nova1 - nova0) * 100) === 7700, `${nova0} -> ${nova1}`);

    // O reapresentado "A completar" segue na carteira e no Hoje.
    const lista4 = await chamar(A.tok, R.checks, "GET", "emporio/checks?status=reapresentado");
    check("a lista filtra por status reapresentado", lista4.status === 200 && (lista4.corpo?.data ?? []).some((c: Dado) => c.id === t7.id), `${lista4.status} ${j(lista4.corpo?.error)}`);

    // ------------------------------------------------------------------ seção 9
    console.log("\n9. balcão: o cheque da venda leva agência, conta, documento e observação (C22, C23, Q413)");
    const emitente = { agency: " 0001 ", account: "98765-4", holder_document: CPF, notes: "  entregue pela filha  " };

    // venda_com_cheque_completo_no_balcao_nasce_completo
    const b1 = await vendaComCheque(A, 80, { number: "9001", bank: "Sicredi", good_for: emDias(15), holder_name: "Emitente Balcão", ...emitente });
    check("balcão: a venda com os campos novos grava (201)", b1.resp.status === 201, `${b1.resp.status} ${j(b1.resp.corpo?.error)}`);
    const cb1 = b1.id ? await lerCheque(b1.id) : null;
    check("balcão: grava agência e conta aparadas", cb1?.agency === "0001" && cb1?.account === "98765-4", j(cb1));
    check("balcão: grava o CPF só com dígitos e a observação aparada", cb1?.holder_document === "52998224725" && cb1?.notes === "entregue pela filha", j(cb1));
    const listaB = await chamar(A.tok, R.checks, "GET", "emporio/checks");
    const vistoB = (listaB.corpo?.data ?? []).find((c: Dado) => c.id === b1.id);
    check("balcão: o cheque nasce completo (incomplete false)", vistoB?.incomplete === false, j(vistoB));
    const depB = b1.id ? await depositar(A, b1.id) : null;
    check("balcão: e deposita sem passar pelo completar", depB?.status === 200 && depB?.corpo?.data?.status === "depositado", `${depB?.status} ${j(depB?.corpo?.error)}`);

    // venda_com_cpf_invalido_no_cheque_recusa
    const rCpf = await vendaComCheque(A, 80, { holder_name: "Emitente Ruim", holder_document: "529.982.247-26" });
    check("balcão: CPF com dígito errado recusa 422 em payments", erroDe(rCpf.resp, 422, "payments", "VALIDATION_ERROR"), `${rCpf.resp.status} ${j(rCpf.resp.corpo?.error)}`);
    const rCnpj = await vendaComCheque(A, 80, { holder_name: "Emitente Ruim", holder_document: "11.222.333/0001-82" });
    check("balcão: CNPJ com dígito errado recusa 422 em payments", erroDe(rCnpj.resp, 422, "payments"), `${rCnpj.resp.status} ${j(rCnpj.resp.corpo?.error)}`);
    const rLong = await vendaComCheque(A, 80, { holder_name: "Emitente Ruim", agency: "12345678901" });
    check("balcão: agência acima de 10 caracteres recusa em payments", erroDe(rLong.resp, 422, "payments"), `${rLong.resp.status} ${j(rLong.resp.corpo?.error)}`);
    check("balcão: a recusa não deixou cheque nem venda", (await P.emporioCheck.count({ where: { holder_name: "Emitente Ruim" } })) === 0);

    // venda_sem_os_campos_novos_continua_gravando_a_completar
    const b3 = await vendaComCheque(A, 60, { holder_name: "Emitente Sem Campos", number: "9003", bank: "Sicredi", good_for: emDias(9) });
    const cb3 = b3.id ? await lerCheque(b3.id) : null;
    check("balcão: sem os campos novos a venda grava (201)", b3.resp.status === 201, `${b3.resp.status} ${j(b3.resp.corpo?.error)}`);
    check("balcão: os quatro ficam nulos e o cheque é A completar", cb3?.agency === null && cb3?.account === null && cb3?.holder_document === null && cb3?.notes === null &&
      ((await chamar(A.tok, R.checks, "GET", "emporio/checks")).corpo?.data ?? []).find((c: Dado) => c.id === b3.id)?.incomplete === true, j(cb3));

    // editar_venda_preserva_os_campos_do_emitente
    const R2 = { replace: () => import("@/app/api/v1/emporio/sales/[id]/replace/route") };
    const b4 = await vendaComCheque(A, 70, { holder_name: "Emitente Edição", number: "9004", bank: "Sicredi", good_for: emDias(12), ...emitente });
    const corpoEdicao = {
      operation_key: chave("edicao"), establishment_id: A.loja, cash_register_id: A.reg, customer_id: A.cliente,
      items: [{ emporio_product_id: A.prodId, presentation_id: A.presId, quantity: 7 }], reason: "teste M148",
      payments: [{ kind: "cheque", amount: 70, check: { holder_name: "Emitente Edição", number: "9004", bank: "Sicredi", good_for: emDias(12), ...emitente } }],
    };
    const ed = await chamar(A.tok, R2.replace, "POST", `emporio/sales/${b4.resp.corpo?.data?.id}/replace`, corpoEdicao, String(b4.resp.corpo?.data?.id));
    check("editar a venda reenviando os campos do emitente: 2xx", ed.status >= 200 && ed.status < 300, `${ed.status} ${j(ed.corpo?.error)}`);
    const novoCh = await P.emporioCheck.findFirst({ where: { sale_id: ed.corpo?.data?.id } });
    check("a venda nova leva agência, conta, CPF e observação", novoCh?.agency === "0001" && novoCh?.account === "98765-4" && novoCh?.holder_document === "52998224725" && novoCh?.notes === "entregue pela filha", j(novoCh));

    // editar_venda_pela_view_preserva_os_campos_do_emitente: o corpo do /replace sai SÓ do que a view devolve, como a tela faz.
    const R3 = { sale: () => import("@/app/api/v1/emporio/sales/[id]/route"), replace: () => import("@/app/api/v1/emporio/sales/[id]/replace/route") };
    const b5 = await vendaComCheque(A, 90, { holder_name: "Emitente View", number: "9005", bank: "Sicredi", good_for: emDias(14), ...emitente });
    const idB5 = String(b5.resp.corpo?.data?.id);
    const lida = await chamar(A.tok, R3.sale, "GET", `emporio/sales/${idB5}`, undefined, idB5);
    const pgView = (lida.corpo?.data?.payments ?? []).find((p: Dado) => p.kind === "cheque");
    check("a view da venda traz agência, conta, CPF/CNPJ e observação do cheque", pgView?.check?.agency === "0001" && pgView?.check?.account === "98765-4" &&
      pgView?.check?.holder_document === "52998224725" && pgView?.check?.notes === "entregue pela filha", j(pgView?.check));
    const cv = pgView?.check ?? {};
    const corpoDaView = {
      operation_key: chave("edicao-view"), establishment_id: A.loja, cash_register_id: A.reg, customer_id: A.cliente,
      items: [{ emporio_product_id: A.prodId, presentation_id: A.presId, quantity: 9 }], reason: "teste M148 view",
      payments: [{
        kind: "cheque", amount: pgView?.amount,
        check: { holder_name: cv.holder_name, number: cv.number, bank: cv.bank, good_for: cv.good_for?.slice(0, 10), agency: cv.agency, account: cv.account, holder_document: cv.holder_document, notes: cv.notes },
      }],
    };
    const edV = await chamar(A.tok, R3.replace, "POST", `emporio/sales/${idB5}/replace`, corpoDaView, idB5);
    check("editar com o corpo montado pela view: 2xx", edV.status >= 200 && edV.status < 300, `${edV.status} ${j(edV.corpo?.error)}`);
    const chV = await P.emporioCheck.findFirst({ where: { sale_id: edV.corpo?.data?.id } });
    check("o cheque recriado mantém os quatro campos", chV?.agency === "0001" && chV?.account === "98765-4" && chV?.holder_document === "52998224725" && chV?.notes === "entregue pela filha", j(chV));
    const listaV = await chamar(A.tok, R.checks, "GET", "emporio/checks");
    check("e continua completo (não volta a A completar)", ((listaV.corpo?.data ?? []).find((c: Dado) => c.id === chV?.id))?.incomplete === false);

    // ------------------------------------------------------------------ seção 7
    console.log("\n7. isolamento");
    const cruzado = await patch(B, v.id, { agency: "0009" });
    check("outro tenant não completa o cheque de A (404)", cruzado.status === 404, `${cruzado.status} ${j(cruzado.corpo?.error)}`);
    check("e nada mudou", (await lerCheque(v.id)).agency === "0001");
  } finally {
    const { prisma: pr } = await import("@/lib/prisma");
    for (const id of tenantIds) await pr.tenant.delete({ where: { id } }).catch(() => undefined);
  }

  if (falhas > 0) {
    console.log(`\n❌ M148: ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M148: tudo certo");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
