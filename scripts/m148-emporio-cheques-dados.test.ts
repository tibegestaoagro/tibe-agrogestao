import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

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
    const conta = (await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M148 Banco ${rotulo}` } })).id;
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
    const quebrado: Dado = { ...cheio };
    const campos: Dado = { bank: null, agency: null, account: null, number: null, holder_name: "   ", holder_document: null, amount: 0, good_for: null };
    let ordemOk = typeof M.campoFaltante === "function";
    for (const campo of [...ordem].reverse()) {
      quebrado[campo] = campos[campo];
      // vai quebrando de trás para frente: o primeiro que falta é sempre o último quebrado ao final
    }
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
    check("o reapresentado completo não deposita por aqui (a etapa é outra): 409 sem ser CHEQUE_INCOMPLETO", dReap.status === 409 && dReap.corpo?.error?.code !== "CHEQUE_INCOMPLETO", `${dReap.status} ${j(dReap.corpo?.error)}`);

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
