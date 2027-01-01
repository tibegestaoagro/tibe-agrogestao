import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { hojeEmBrasilia } from "@/lib/emporio/datas";

exigirBancoLocal();

/**
 * M228: Módulo 39 (Meu Empório), Onda C: o cadastro do vendedor, o extrato, pagar e cancelar o pagamento da comissão
 * (Q491 a Q494; spec 2026-12-14, §11).
 * Roda: `npm run test:m228`
 *
 * Tudo passa pela ROTA (Request construído), em dois tenants. As vendas com comissão são gravadas direto no banco
 * (a Task 3 da onda é quem calcula a comissão na venda), e a gaveta e a conta ganham saldo por entrada direta.
 *
 * Seção 1: cadastro (percentual opcional, limites, usuário ligado, recusas).
 * Seção 2: papéis (Caixa, Financeiro, Vendedor).
 * Seção 3: saldo e pagamento pela gaveta (acima do saldo, parcial, CashMovement, sem FinancialEntry).
 * Seção 4: pagamento pela conta bancária.
 * Seção 5: cancelar o pagamento (estorno, repetição, turno fechado, auditoria).
 * Seção 6: a guarda do período.
 * Seção 7: extrato, devolução e venda cancelada.
 * Seção 8: isolamento entre tenants e a FK.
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
const n = (x: unknown) => Number(x);
const perto = (a: unknown, b: number, tol = 0.005) => typeof a === "number" && Math.abs(a - b) < tol;

console.log("🧾 M228: Módulo 39 (Meu Empório), Onda C, vendedor e comissão (Q491 a Q494)\n");

const SENHA = "SenhaForte#2026";
const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

type Usuario = { id: string; role: "OWNER"; email: string };
type Mundo = {
  tenantId: string;
  db: Dado;
  owner: Usuario;
  tok: string;
  tokCaixa: string;
  tokFinanceiro: string;
  tokVendedor: string;
  userVendedorId: string;
  L1: string;
  empresaId: string;
  reg: string;
  contaId: string;
};

async function montar(rotulo: string): Promise<Mundo> {
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { papelDeFixture, papelFinanceiro, vincularTodas, virarVendedor } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Caixa = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const t = await prisma.tenant.create({
    data: { name: `M228 ${rotulo} ${stamp}`, document: `M228${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "fazenda", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const usuario = (sufixo: string, extra: Dado) =>
    prisma.user.create({
      data: { tenant_id: t.id, name: `M228 ${sufixo}`, email: `m228-${rotulo}-${sufixo}-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...extra },
    });
  const u = await usuario("own", papelDeFixture("OWNER"));
  const owner: Usuario = { id: u.id, role: "OWNER", email: u.email };
  const uCaixa = await usuario("caixa", { role: "OPERADOR", emporio_role: "caixa", emporio_keys: [] });
  const uFin = await usuario("fin", { role: "OPERADOR", ...papelFinanceiro() });
  const uVend = await usuario("vend", { role: "OPERADOR" });
  await virarVendedor(prisma as Dado, uVend.id);

  const db = prismaForTenant(t.id) as Dado;
  const l1 = await Cat.criarEstabelecimentoAction(db, owner, { name: `M228 ${rotulo} Loja 1` });
  if (!l1.ok) throw new Error(`loja: ${j(l1)}`);
  const L1 = l1.data.id as string;
  await vincularTodas(prisma as Dado, t.id, [uCaixa.id, uVend.id], [L1]);
  const loja = await prisma.establishment.findUniqueOrThrow({ where: { id: L1 } });
  await abrirTurnoDeTeste(db, owner, L1);
  const reg = (await db.cashRegister.findFirst({ where: { establishment_id: L1, number: 1 } }))?.id as string;
  const conta = await Caixa.criarContaAction(db, owner, { name: `M228 Conta ${rotulo} ${stamp}`, bank: "Sicredi" });
  if (!conta?.ok) throw new Error(`conta: ${j(conta)}`);

  const token = async (email: string) =>
    String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
  return {
    tenantId: t.id,
    db,
    owner,
    tok: await token(owner.email),
    tokCaixa: await token(uCaixa.email),
    tokFinanceiro: await token(uFin.email),
    tokVendedor: await token(uVend.email),
    userVendedorId: uVend.id,
    L1,
    empresaId: loja.company_id,
    reg,
    contaId: conta.data.id as string,
  };
}

const R = {
  sellers: () => import("@/app/api/v1/emporio/sellers/route"),
  seller: () => import("@/app/api/v1/emporio/sellers/[id]/route"),
  archive: () => import("@/app/api/v1/emporio/sellers/[id]/archive/route"),
  payments: () => import("@/app/api/v1/emporio/sellers/[id]/payments/route"),
  cancelPayment: () => import("@/app/api/v1/emporio/sellers/[id]/payments/[paymentId]/cancel/route"),
};

type Resp = { status: number; corpo: Dado };
async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, params?: Record<string, string>): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  let m: Dado;
  try {
    m = await rota();
  } catch (e) {
    return { status: 0, corpo: { import_error: e instanceof Error ? e.message.slice(0, 120) : String(e) } };
  }
  if (typeof m[metodo] !== "function") return { status: 0, corpo: { sem_metodo: metodo } };
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, params === undefined ? undefined : { params: Promise.resolve(params) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}
const erro = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

async function rodar(nome: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 3).join(" | ") : String(e));
  }
}

let seq = 0;
const chave = (p: string) => `m228-${p}-${stamp}-${(seq += 1)}`;
const idDe = (r: Resp) => String(r.corpo?.data?.id ?? "");

const cadastrar = (w: Mundo, corpo: Dado, tok?: string) => chamar(tok ?? w.tok, R.sellers, "POST", "emporio/sellers", corpo);
const ficha = (w: Mundo, id: string, tok?: string) => chamar(tok ?? w.tok, R.seller, "GET", `emporio/sellers/${id}`, undefined, { id });
const saldoDe = async (w: Mundo, id: string): Promise<number> => n((await ficha(w, id)).corpo?.data?.balance);
const pagar = (w: Mundo, id: string, amount: number, paid_from: Dado, extra: Dado = {}, tok?: string) =>
  chamar(tok ?? w.tok, R.payments, "POST", `emporio/sellers/${id}/payments`, { operation_key: chave("pgto"), amount, paid_from, ...extra }, { id });
const cancelar = (w: Mundo, id: string, paymentId: string, corpo: Dado = {}, tok?: string) =>
  chamar(tok ?? w.tok, R.cancelPayment, "POST", `emporio/sellers/${id}/payments/${paymentId}/cancel`, corpo, { id, paymentId });

let numeroVenda = 0;
/** Venda já com a comissão gravada, direto no banco. */
async function vendaComComissao(w: Mundo, sellerId: string, net: number, pct: number, quando = new Date()) {
  const { prisma } = await import("@/lib/prisma");
  numeroVenda += 1;
  return (await prisma.emporioSale.create({
    data: {
      tenant_id: w.tenantId,
      establishment_id: w.L1,
      operation_key: chave("venda"),
      number: 9000 + numeroVenda,
      sold_at: quando,
      net_amount: net,
      seller_id: sellerId,
      seller_commission_pct: pct,
      seller_commission: Math.round(net * pct) / 100,
    } as Dado,
  })) as Dado;
}

/** Dá saldo à gaveta (turno aberto) e à conta, por entrada direta. */
async function abastecer(w: Mundo, gaveta: number, conta: number) {
  const { prisma } = await import("@/lib/prisma");
  const turno = await prisma.cashSession.findFirstOrThrow({ where: { open_register_id: w.reg } });
  await prisma.cashMovement.create({
    data: { tenant_id: w.tenantId, establishment_id: w.L1, cash_register_id: w.reg, cash_session_id: turno.id, direction: "entrada", amount: gaveta, origin: "reforco", occurred_at: new Date() } as Dado,
  });
  await prisma.cashMovement.create({
    data: { tenant_id: w.tenantId, bank_account_id: w.contaId, direction: "entrada", amount: conta, origin: "implantacao", occurred_at: new Date() } as Dado,
  });
}

async function main() {
  const { prisma } = await import("@/lib/prisma");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const P = prisma as Dado;
  try {
    const A = await montar("A");
    const B = await montar("B");
    await abastecer(A, 50, 50);
    let V1 = "";
    let userB = "";

    // -------------------------------------------------------------------- 1
    await rodar("cadastro", async () => {
      console.log("1. Cadastro do vendedor (Q491)");
      const semNome = await cadastrar(A, { commission_pct: 2 });
      check("sem nome: 422 no campo name", erro(semNome, 422, "name", "VALIDATION_ERROR"), `${semNome.status} ${j(semNome.corpo)}`);

      const sem = await cadastrar(A, { name: "M228 Sem Percentual" });
      check("sem percentual: 201 e commission_pct nulo", sem.status === 201 && sem.corpo?.data?.commission_pct === null && n(sem.corpo?.data?.balance) === 0, `${sem.status} ${j(sem.corpo)}`);
      const com = await cadastrar(A, { name: "M228 Vendedor Um", commission_pct: 2.5, phone: "11999990000" });
      V1 = idDe(com);
      check("com 2,5: 201 e gravado", com.status === 201 && n(com.corpo?.data?.commission_pct) === 2.5, `${com.status} ${j(com.corpo)}`);
      const zero = await cadastrar(A, { name: "M228 Zero", commission_pct: 0 });
      const cem = await cadastrar(A, { name: "M228 Cem", commission_pct: 100 });
      check("0 e 100 são válidos", zero.status === 201 && cem.status === 201, `${zero.status} ${cem.status}`);

      const alto = await cadastrar(A, { name: "M228 Alto", commission_pct: 100.01 });
      check("100,01: 422 no campo commission_pct", erro(alto, 422, "commission_pct", "VALIDATION_ERROR"), `${alto.status} ${j(alto.corpo)}`);
      const casas = await cadastrar(A, { name: "M228 Casas", commission_pct: 2.555 });
      check("2,555: 422 no campo commission_pct", erro(casas, 422, "commission_pct", "VALIDATION_ERROR"), `${casas.status} ${j(casas.corpo)}`);
      const neg = await cadastrar(A, { name: "M228 Negativo", commission_pct: -1 });
      check("-1: 422 no campo commission_pct", erro(neg, 422, "commission_pct"), `${neg.status} ${j(neg.corpo)}`);

      const l1 = await chamar(A.tok, R.sellers, "GET", "emporio/sellers");
      check("as recusas não cadastraram ninguém (só 4 dos válidos)", l1.status === 200 && (l1.corpo?.data ?? []).filter((x: Dado) => String(x.name).startsWith("M228")).length === 4, `${l1.corpo?.data?.length}`);

      const ed = await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${V1}`, { commission_pct: 3 }, { id: V1 });
      check("PATCH do percentual: 200", ed.status === 200 && n(ed.corpo?.data?.commission_pct) === 3, `${ed.status} ${j(ed.corpo)}`);
      const edRuim = await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${V1}`, { commission_pct: 101 }, { id: V1 });
      check("PATCH com 101: 422 no campo commission_pct", erro(edRuim, 422, "commission_pct"), `${edRuim.status} ${j(edRuim.corpo)}`);
      const limpa = await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${V1}`, { commission_pct: null }, { id: V1 });
      check("PATCH com nulo limpa o percentual", limpa.status === 200 && limpa.corpo?.data?.commission_pct === null, `${limpa.status} ${j(limpa.corpo)}`);
      const nomeVazio = await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${V1}`, { name: "" }, { id: V1 });
      check("PATCH com nome vazio: 422 no campo name", erro(nomeVazio, 422, "name"), `${nomeVazio.status} ${j(nomeVazio.corpo)}`);
      await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${V1}`, { commission_pct: 2.5 }, { id: V1 });

      // usuário ligado
      const lig = await cadastrar(A, { name: "M228 Ligado", user_id: A.userVendedorId });
      check("ligado a um usuário: 201 e user_id gravado", lig.status === 201 && lig.corpo?.data?.user_id === A.userVendedorId, `${lig.status} ${j(lig.corpo)}`);
      const dup = await cadastrar(A, { name: "M228 Ligado De Novo", user_id: A.userVendedorId });
      check("o mesmo usuário em outro vendedor: 409 SELLER_USER_TAKEN no campo user_id", erro(dup, 409, "user_id", "SELLER_USER_TAKEN"), `${dup.status} ${j(dup.corpo)}`);
      const outro = await cadastrar(A, { name: "M228 Livre" });
      const editDup = await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${idDe(outro)}`, { user_id: A.userVendedorId }, { id: idDe(outro) });
      check("PATCH ligando um usuário já usado: 409 SELLER_USER_TAKEN", erro(editDup, 409, "user_id", "SELLER_USER_TAKEN"), `${editDup.status} ${j(editDup.corpo)}`);
      const proprio = await chamar(A.tok, R.seller, "PATCH", `emporio/sellers/${idDe(lig)}`, { user_id: A.userVendedorId, notes: "mesmo usuário" }, { id: idDe(lig) });
      check("PATCH mantendo o próprio usuário: 200", proprio.status === 200, `${proprio.status} ${j(proprio.corpo)}`);

      const { prisma: pr } = await import("@/lib/prisma");
      const uB = await pr.user.findFirstOrThrow({ where: { tenant_id: B.tenantId } });
      userB = uB.id;
      const deOutro = await cadastrar(A, { name: "M228 Usuário Alheio", user_id: userB });
      check("user_id de outra conta: 422 INVALID_USER no campo user_id", erro(deOutro, 422, "user_id", "INVALID_USER"), `${deOutro.status} ${j(deOutro.corpo)}`);
      const inativo = await pr.user.create({
        data: { tenant_id: A.tenantId, name: "M228 Inativo", email: `m228-inativo-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", active: false },
      });
      const comInativo = await cadastrar(A, { name: "M228 Com Inativo", user_id: inativo.id });
      check("usuário inativo: 422 INVALID_USER", erro(comInativo, 422, "user_id", "INVALID_USER"), `${comInativo.status} ${j(comInativo.corpo)}`);
      const inexistente = await cadastrar(A, { name: "M228 Com Fantasma", user_id: "nao-existe" });
      check("usuário inexistente: 422 INVALID_USER", erro(inexistente, 422, "user_id", "INVALID_USER"), `${inexistente.status} ${j(inexistente.corpo)}`);

      const arq = await chamar(A.tok, R.archive, "POST", `emporio/sellers/${idDe(outro)}/archive`, {}, { id: idDe(outro) });
      check("arquivar: 200 e archived_at preenchido", arq.status === 200 && !!arq.corpo?.data?.archived_at, `${arq.status} ${j(arq.corpo)}`);
      const lista = await chamar(A.tok, R.sellers, "GET", "emporio/sellers");
      check("o arquivado some da lista", !(lista.corpo?.data ?? []).some((x: Dado) => x.id === idDe(outro)));
      const listaTodos = await chamar(A.tok, R.sellers, "GET", "emporio/sellers?include_archived=1");
      check("e volta com include_archived=1", (listaTodos.corpo?.data ?? []).some((x: Dado) => x.id === idDe(outro)));
      const des = await chamar(A.tok, R.archive, "POST", `emporio/sellers/${idDe(outro)}/archive`, { archived: false }, { id: idDe(outro) });
      check("desarquivar: 200", des.status === 200 && des.corpo?.data?.archived_at === null, `${des.status} ${j(des.corpo)}`);
    });

    // -------------------------------------------------------------------- 2
    await rodar("papéis", async () => {
      console.log("\n2. Papéis (cadastrar, pagar)");
      const caixa = await cadastrar(A, { name: "M228 Do Caixa" }, A.tokCaixa);
      check("Caixa não cadastra: 403", caixa.status === 403, `${caixa.status} ${j(caixa.corpo)}`);
      const caixaLista = await chamar(A.tokCaixa, R.sellers, "GET", "emporio/sellers");
      check("Caixa não lista (fora do caixa): 403", caixaLista.status === 403, `${caixaLista.status}`);
      const fin = await cadastrar(A, { name: "M228 Do Financeiro" }, A.tokFinanceiro);
      check("Financeiro não cadastra (sem a chave): 403", fin.status === 403, `${fin.status} ${j(fin.corpo)}`);
      const vend = await cadastrar(A, { name: "M228 Do Vendedor" }, A.tokVendedor);
      check("Vendedor com a chave lancar_compra cadastra: 201", vend.status === 201, `${vend.status} ${j(vend.corpo)}`);

      await vendaComComissao(A, V1, 40, 2.5); // 1,00
      const naoPaga = await pagar(A, V1, 0.5, { establishment_id: A.L1, cash_register_id: A.reg }, {}, A.tokVendedor);
      check("Vendedor não paga: 403", naoPaga.status === 403, `${naoPaga.status} ${j(naoPaga.corpo)}`);
      const caixaPaga = await pagar(A, V1, 0.5, { establishment_id: A.L1, cash_register_id: A.reg }, {}, A.tokCaixa);
      check("Caixa não paga: 403", caixaPaga.status === 403, `${caixaPaga.status}`);
      const arquivar = await chamar(A.tokVendedor, R.archive, "POST", `emporio/sellers/${V1}/archive`, {}, { id: V1 });
      check("Vendedor não arquiva: 403", arquivar.status === 403, `${arquivar.status}`);
      const finPaga = await pagar(A, V1, 0.5, { bank_account_id: A.contaId }, {}, A.tokFinanceiro);
      check("Financeiro paga: 201", finPaga.status === 201, `${finPaga.status} ${j(finPaga.corpo)}`);
      const cancFin = await cancelar(A, V1, String(finPaga.corpo?.data?.payment?.id), {}, A.tokVendedor);
      check("Vendedor não cancela pagamento: 403", cancFin.status === 403, `${cancFin.status}`);
      await cancelar(A, V1, String(finPaga.corpo?.data?.payment?.id), {}, A.tokFinanceiro);
      const paraVenda = await import("@/lib/actions/emporio-vendedores");
      const lv = (await paraVenda.listarVendedoresParaVendaAction(A.db, { id: A.userVendedorId, role: "OPERADOR" } as Dado)) as Dado;
      check("a lista da venda traz só ativos, com id, name e user_id", lv.ok && lv.data.length > 0 && lv.data.every((x: Dado) => Object.keys(x).sort().join() === "id,name,user_id"), j(lv));
    });

    // -------------------------------------------------------------------- 3
    let pgGaveta = "";
    await rodar("pagar pela gaveta", async () => {
      console.log("\n3. Saldo e pagamento pela gaveta (Q494)");
      const s = await cadastrar(A, { name: "M228 Vendedor Gaveta", commission_pct: 2.5 });
      const SG = idDe(s);
      await vendaComComissao(A, SG, 200, 2.5);
      check("venda de 200 a 2,5% (comissão 5,00): saldo 5,00", perto(await saldoDe(A, SG), 5), `${await saldoDe(A, SG)}`);

      const acima = await pagar(A, SG, 5.01, { establishment_id: A.L1, cash_register_id: A.reg });
      check("pagar 5,01: 422 AMOUNT_ABOVE_BALANCE no campo amount", erro(acima, 422, "amount", "AMOUNT_ABOVE_BALANCE"), `${acima.status} ${j(acima.corpo)}`);
      check("a recusa não mexeu no saldo nem gravou pagamento", perto(await saldoDe(A, SG), 5) && (await P.emporioSellerPayment.count({ where: { seller_id: SG } })) === 0);
      const zero = await pagar(A, SG, 0, { establishment_id: A.L1, cash_register_id: A.reg });
      check("pagar 0: 422 no campo amount", erro(zero, 422, "amount"), `${zero.status} ${j(zero.corpo)}`);
      const mudo = await pagar(A, SG, 1, {});
      check("sem origem do dinheiro: 422 no campo paid_from", erro(mudo, 422, "paid_from"), `${mudo.status} ${j(mudo.corpo)}`);

      const lancamentosAntes = await P.financialEntry.count({ where: { tenant_id: A.tenantId } });
      const pg = await pagar(A, SG, 3, { establishment_id: A.L1, cash_register_id: A.reg });
      check("pagar 3,00 pela gaveta: 201", pg.status === 201, `${pg.status} ${j(pg.corpo)}`);
      pgGaveta = String(pg.corpo?.data?.payment?.id ?? "");
      check("o saldo cai para 2,00", perto(await saldoDe(A, SG), 2), `${await saldoDe(A, SG)}`);
      const mov = await P.cashMovement.findMany({ where: { seller_payment_id: pgGaveta } });
      check(
        "um CashMovement de saída pagamento_comissao de 3,00 na gaveta e no turno",
        mov.length === 1 && mov[0].direction === "saida" && mov[0].origin === "pagamento_comissao" && perto(n(mov[0].amount), 3) && mov[0].cash_register_id === A.reg && !!mov[0].cash_session_id && mov[0].establishment_id === A.L1,
        j(mov),
      );
      check("nenhum FinancialEntry foi criado (Q494)", (await P.financialEntry.count({ where: { tenant_id: A.tenantId } })) === lancamentosAntes);

      const repetido = await chamar(A.tok, R.payments, "POST", `emporio/sellers/${SG}/payments`, { operation_key: String(pg.corpo?.data?.payment?.operation_key), amount: 3, paid_from: { establishment_id: A.L1, cash_register_id: A.reg } }, { id: SG });
      check("repetir a operation_key devolve o mesmo pagamento, sem duplicar", repetido.status === 201 && repetido.corpo?.data?.payment?.id === pgGaveta && (await P.emporioSellerPayment.count({ where: { seller_id: SG } })) === 1, `${repetido.status} ${j(repetido.corpo)}`);

      const futuro = await pagar(A, SG, 1, { establishment_id: A.L1, cash_register_id: A.reg }, { paid_at: new Date(Date.now() + 3 * DIA).toISOString() });
      check("data futura: 422 no campo paid_at", erro(futuro, 422, "paid_at"), `${futuro.status} ${j(futuro.corpo)}`);

      const f = (await ficha(A, SG)).corpo?.data ?? {};
      const kinds = (f.statement ?? []).map((x: Dado) => x.kind).sort().join();
      check("o extrato tem a comissão e o pagamento, com o número da venda", kinds === "comissao,pagamento" && (f.statement ?? []).find((x: Dado) => x.kind === "comissao")?.sale_number > 9000, j(f.statement));

      // gaveta sem dinheiro
      const gordo = await cadastrar(A, { name: "M228 Gordo", commission_pct: 100 });
      await vendaComComissao(A, idDe(gordo), 500, 100);
      const semCaixa = await pagar(A, idDe(gordo), 400, { establishment_id: A.L1, cash_register_id: A.reg });
      check("gaveta sem saldo: 409 INSUFFICIENT_CASH no campo paid_from", erro(semCaixa, 409, "paid_from", "INSUFFICIENT_CASH"), `${semCaixa.status} ${j(semCaixa.corpo)}`);
    });

    // -------------------------------------------------------------------- 4
    await rodar("pagar pela conta", async () => {
      console.log("\n4. Pagamento pela conta bancária");
      const s = await cadastrar(A, { name: "M228 Vendedor Conta", commission_pct: 2.5 });
      const SC = idDe(s);
      await vendaComComissao(A, SC, 200, 2.5);
      const pg = await pagar(A, SC, 3, { bank_account_id: A.contaId });
      check("pagar 3,00 pela conta: 201", pg.status === 201, `${pg.status} ${j(pg.corpo)}`);
      check("saldo 2,00", perto(await saldoDe(A, SC), 2), `${await saldoDe(A, SC)}`);
      const mov = await P.cashMovement.findMany({ where: { seller_payment_id: String(pg.corpo?.data?.payment?.id) } });
      check("o movimento de saída tem bank_account_id e nenhuma gaveta", mov.length === 1 && mov[0].bank_account_id === A.contaId && mov[0].establishment_id === null && mov[0].origin === "pagamento_comissao" && mov[0].direction === "saida", j(mov));

      const gordo = await cadastrar(A, { name: "M228 Gordo Conta", commission_pct: 100 });
      await vendaComComissao(A, idDe(gordo), 500, 100);
      const semSaldo = await pagar(A, idDe(gordo), 400, { bank_account_id: A.contaId });
      check("conta sem saldo: 409 SALDO_NEGATIVO_CONFIRMAR no campo paid_from", erro(semSaldo, 409, "paid_from", "SALDO_NEGATIVO_CONFIRMAR"), `${semSaldo.status} ${j(semSaldo.corpo)}`);
      const confirmado = await pagar(A, idDe(gordo), 400, { bank_account_id: A.contaId }, { confirmar_saldo_negativo: true });
      check("confirmando, paga e a conta fica negativa", confirmado.status === 201, `${confirmado.status} ${j(confirmado.corpo)}`);
    });

    // -------------------------------------------------------------------- 5
    await rodar("cancelar o pagamento", async () => {
      console.log("\n5. Cancelar o pagamento");
      const s = await cadastrar(A, { name: "M228 Vendedor Cancela", commission_pct: 2.5 });
      const SX = idDe(s);
      await vendaComComissao(A, SX, 200, 2.5);
      const pg = await pagar(A, SX, 3, { establishment_id: A.L1, cash_register_id: A.reg });
      const pid = String(pg.corpo?.data?.payment?.id);
      check("pagou 3,00: saldo 2,00", perto(await saldoDe(A, SX), 2));

      const c = await cancelar(A, SX, pid, { reason: "valor errado" });
      check("cancelar: 200 e o pagamento volta com canceled_at", c.status === 200 && !!c.corpo?.data?.payment?.canceled_at && c.corpo?.data?.payment?.cancel_reason === "valor errado", `${c.status} ${j(c.corpo)}`);
      check("o saldo volta a 5,00", perto(await saldoDe(A, SX), 5), `${await saldoDe(A, SX)}`);
      const movs = await P.cashMovement.findMany({ where: { seller_payment_id: pid }, orderBy: { created_at: "asc" } });
      const saida = movs.find((m: Dado) => m.direction === "saida");
      const entrada = movs.find((m: Dado) => m.direction === "entrada");
      check(
        "o movimento de entrada desfaz o de saída (mesma gaveta, mesmo valor, reverses_movement_id)",
        movs.length === 2 && !!saida && !!entrada && entrada.reverses_movement_id === saida.id && perto(n(entrada.amount), 3) && entrada.cash_register_id === A.reg && entrada.establishment_id === A.L1 && entrada.origin === "pagamento_comissao",
        j(movs),
      );
      const linha = await P.emporioSellerPayment.findUnique({ where: { id: pid } });
      check("auditável: canceled_at, canceled_by_user_id e cancel_reason gravados, nada apagado", !!linha?.canceled_at && linha.canceled_by_user_id === A.owner.id && linha.cancel_reason === "valor errado");
      const de2 = await cancelar(A, SX, pid);
      check("cancelar de novo: 409 PAYMENT_ALREADY_CANCELED", erro(de2, 409, undefined, "PAYMENT_ALREADY_CANCELED"), `${de2.status} ${j(de2.corpo)}`);
      check("e não criou outro movimento", (await P.cashMovement.count({ where: { seller_payment_id: pid } })) === 2);
      const f = (await ficha(A, SX)).corpo?.data ?? {};
      check("o extrato mostra o pagamento e o pagamento_cancelado, e o saldo bate", (f.statement ?? []).some((x: Dado) => x.kind === "pagamento_cancelado" && x.payment_id === pid) && (f.statement ?? []).some((x: Dado) => x.kind === "pagamento" && x.payment_id === pid) && perto(n(f.balance), 5), j(f.statement));
      const inexistente = await cancelar(A, SX, "nao-existe");
      check("pagamento inexistente: 404", erro(inexistente, 404, undefined, "NOT_FOUND"), `${inexistente.status} ${j(inexistente.corpo)}`);
      const outroVend = await cancelar(A, V1, pid);
      check("pagamento de outro vendedor: 404", erro(outroVend, 404, undefined, "NOT_FOUND"), `${outroVend.status} ${j(outroVend.corpo)}`);

      // pela conta
      const pgConta = await pagar(A, SX, 2, { bank_account_id: A.contaId }, { confirmar_saldo_negativo: true });
      const cConta = await cancelar(A, SX, String(pgConta.corpo?.data?.payment?.id));
      const movConta = await P.cashMovement.findMany({ where: { seller_payment_id: String(pgConta.corpo?.data?.payment?.id) } });
      check("pela conta: a entrada volta para a mesma conta", cConta.status === 200 && movConta.length === 2 && movConta.every((m: Dado) => m.bank_account_id === A.contaId) && movConta.some((m: Dado) => m.direction === "entrada"), j(movConta));

      // turno original fechado: cai no turno aberto do mesmo caixa; sem turno aberto, recusa
      const pg3 = await pagar(A, SX, 1, { establishment_id: A.L1, cash_register_id: A.reg });
      const p3 = String(pg3.corpo?.data?.payment?.id);
      const sessaoAntiga = (await P.emporioSellerPayment.findUnique({ where: { id: p3 } })).cash_session_id as string;
      await P.cashSession.update({ where: { id: sessaoAntiga }, data: { open_register_id: null } });
      const fechado = await cancelar(A, SX, p3);
      check("sem turno aberto no caixa do pagamento: 409 CASH_SESSION_CLOSED, nada gravado", erro(fechado, 409, undefined, "CASH_SESSION_CLOSED") && (await P.cashMovement.count({ where: { seller_payment_id: p3 } })) === 1 && !(await P.emporioSellerPayment.findUnique({ where: { id: p3 } })).canceled_at, `${fechado.status} ${j(fechado.corpo)}`);
      const { abrirTurnoDeTeste } = await import("./_emporio-turno");
      const novoTurno = await abrirTurnoDeTeste(A.db, A.owner, A.L1);
      check("o turno novo é outro, no mesmo caixa", novoTurno.id !== sessaoAntiga && novoTurno.cash_register_id === A.reg);
      const noNovo = await cancelar(A, SX, p3);
      const movNovo = await P.cashMovement.findFirst({ where: { seller_payment_id: p3, direction: "entrada" } });
      check("com outro turno aberto no mesmo caixa: a entrada cai nele", noNovo.status === 200 && movNovo?.cash_session_id === novoTurno.id && movNovo?.cash_register_id === A.reg, `${noNovo.status} ${j(noNovo.corpo)} ${j(movNovo)}`);

      const hist = await P.emporioAuditLog.findMany({ where: { tenant_id: A.tenantId, target_type: "vendedor" } });
      const acoes = new Set(hist.map((h: Dado) => h.action));
      check(
        "o Histórico tem cadastrar, editar, arquivar, desarquivar, pagar e cancelar_pagamento",
        ["vendedor.cadastrar", "vendedor.editar", "vendedor.arquivar", "vendedor.desarquivar", "vendedor.pagar", "vendedor.cancelar_pagamento"].every((a) => acoes.has(a)),
        [...acoes].join(),
      );
    });

    // -------------------------------------------------------------------- 6
    await rodar("guarda do período", async () => {
      console.log("\n6. A guarda do período");
      const s = await cadastrar(A, { name: "M228 Vendedor Fechado", commission_pct: 10 });
      const SF = idDe(s);
      await vendaComComissao(A, SF, 100, 10); // 10,00
      const mesHoje = hojeEmBrasilia().slice(0, 7);
      const [ano, numeroDoMes] = mesHoje.split("-").map(Number);
      // `Date.UTC` conta o mês a partir de zero: o anterior é o número menos 2.
      const passado = new Date(Date.UTC(ano, numeroDoMes - 2, 15, 15, 0, 0));
      const mes = passado.toISOString().slice(0, 7);
      await P.emporioPeriodClose.create({ data: { tenant_id: A.tenantId, company_id: A.empresaId, month: mes, kind: "financeiro", closed_at: new Date(), snapshot: {} } });
      const r = await pagar(A, SF, 2, { establishment_id: A.L1, cash_register_id: A.reg }, { paid_at: passado.toISOString() });
      check("pagar num mês fechado: 409 PERIODO_FECHADO no campo paid_at", erro(r, 409, "paid_at", "PERIODO_FECHADO"), `${r.status} ${j(r.corpo)}`);
      check("nada foi gravado", (await P.emporioSellerPayment.count({ where: { seller_id: SF } })) === 0 && perto(await saldoDe(A, SF), 10));
      const rConta = await pagar(A, SF, 2, { bank_account_id: A.contaId }, { paid_at: passado.toISOString() });
      check("pela conta também recusa", erro(rConta, 409, "paid_at", "PERIODO_FECHADO"), `${rConta.status} ${j(rConta.corpo)}`);
      const hojeOk = await pagar(A, SF, 2, { establishment_id: A.L1, cash_register_id: A.reg });
      check("pagar hoje (mês aberto) segue funcionando", hojeOk.status === 201, `${hojeOk.status} ${j(hojeOk.corpo)}`);

      // cancelar com o mês de hoje fechado
      await P.emporioPeriodClose.create({ data: { tenant_id: A.tenantId, company_id: A.empresaId, month: mesHoje, kind: "financeiro", closed_at: new Date(), snapshot: {} } });
      const c = await cancelar(A, SF, String(hojeOk.corpo?.data?.payment?.id));
      check("cancelar com o mês de hoje fechado: 409 PERIODO_FECHADO", erro(c, 409, "canceled_at", "PERIODO_FECHADO"), `${c.status} ${j(c.corpo)}`);
      await P.emporioPeriodClose.deleteMany({ where: { tenant_id: A.tenantId } });
    });

    // -------------------------------------------------------------------- 7
    await rodar("devolução e venda cancelada", async () => {
      console.log("\n7. Devolução e venda cancelada no saldo");
      const s = await cadastrar(A, { name: "M228 Vendedor Devolve", commission_pct: 5 });
      const SD = idDe(s);
      const v1 = await vendaComComissao(A, SD, 100, 5); // 5
      const v2 = await vendaComComissao(A, SD, 200, 5); // 10
      check("duas vendas: saldo 15,00", perto(await saldoDe(A, SD), 15), `${await saldoDe(A, SD)}`);
      await P.emporioSaleReturn.create({
        data: { tenant_id: A.tenantId, sale_id: v1.id, operation_key: chave("dev"), refund_kind: "dinheiro", amount: 40, seller_commission: 2, returned_at: new Date() } as Dado,
      });
      check("devolução de 40 (comissão 2,00): saldo 13,00", perto(await saldoDe(A, SD), 13), `${await saldoDe(A, SD)}`);
      const f = (await ficha(A, SD)).corpo?.data ?? {};
      check("o extrato tem a devolução", (f.statement ?? []).some((x: Dado) => x.kind === "devolucao" && perto(n(x.amount), 2)), j(f.statement));
      await P.emporioSale.update({ where: { id: v2.id }, data: { canceled_at: new Date() } });
      check("venda cancelada tira a comissão inteira: saldo 3,00", perto(await saldoDe(A, SD), 3), `${await saldoDe(A, SD)}`);
      const lista = await chamar(A.tok, R.sellers, "GET", "emporio/sellers");
      check("a lista traz o mesmo saldo", perto(n((lista.corpo?.data ?? []).find((x: Dado) => x.id === SD)?.balance), 3));
    });

    // -------------------------------------------------------------------- 8
    await rodar("isolamento", async () => {
      console.log("\n8. Isolamento entre tenants e a FK");
      const lerB = await ficha(B, V1);
      check("B não lê o vendedor de A: 404", lerB.status === 404, `${lerB.status}`);
      const edB = await chamar(B.tok, R.seller, "PATCH", `emporio/sellers/${V1}`, { name: "Invadido" }, { id: V1 });
      check("B não edita: 404 e o nome não mudou", edB.status === 404 && (await P.emporioSeller.findUnique({ where: { id: V1 } })).name === "M228 Vendedor Um", `${edB.status}`);
      const arqB = await chamar(B.tok, R.archive, "POST", `emporio/sellers/${V1}/archive`, {}, { id: V1 });
      check("B não arquiva: 404", arqB.status === 404, `${arqB.status}`);
      const pgB = await pagar(B, V1, 1, { establishment_id: B.L1, cash_register_id: B.reg });
      check("B não paga: 404", pgB.status === 404, `${pgB.status} ${j(pgB.corpo)}`);
      const pgA = await P.emporioSellerPayment.findFirstOrThrow({ where: { seller_id: { not: V1 }, tenant_id: A.tenantId, canceled_at: null } });
      const cancB = await cancelar(B, pgA.seller_id, String(pgA.id));
      check("B não cancela pagamento de A: 404", cancB.status === 404, `${cancB.status}`);
      const listaB = await chamar(B.tok, R.sellers, "GET", "emporio/sellers?include_archived=1");
      check("B lista só os dele (nenhum de A)", listaB.status === 200 && (listaB.corpo?.data ?? []).length === 0, j(listaB.corpo));

      const sB = await cadastrar(B, { name: "M228 Vendedor B", user_id: userB });
      check("o usuário de B liga a um vendedor de B", sB.status === 201, `${sB.status} ${j(sB.corpo)}`);
      const lista = await chamar(A.tok, R.sellers, "GET", "emporio/sellers?include_archived=1");
      check("A não vê o vendedor de B", !(lista.corpo?.data ?? []).some((x: Dado) => x.id === idDe(sB)));

      // a FK: o tenant com vendedor e pagamento se apaga sem deleteMany manual
      await P.tenant.delete({ where: { id: A.tenantId } });
      check(
        "o tenant A (com vendedores, pagamentos e movimentos) apagou sem deleteMany manual",
        (await P.emporioSeller.count({ where: { tenant_id: A.tenantId } })) === 0 && (await P.emporioSellerPayment.count({ where: { tenant_id: A.tenantId } })) === 0,
      );
      tenantIds.splice(tenantIds.indexOf(A.tenantId), 1);
    });
  } finally {
    for (const id of tenantIds) await P.tenant.delete({ where: { id } }).catch(() => null);
    await P.$disconnect();
  }
}

main()
  .then(() => {
    console.log(falhas === 0 ? "\n✅ M228 passou" : `\n❌ M228: ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
