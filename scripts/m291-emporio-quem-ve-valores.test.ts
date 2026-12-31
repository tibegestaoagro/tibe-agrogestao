import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { AsyncLocalStorage } from "node:async_hooks";

exigirBancoLocal();

/**
 * M291: Módulo 39 (Empório), decisões de 31/12, plano A: quem vê o quê (Q670 a Q674; itens A1, A2, A3 e A7).
 * Roda: `npm run test:m291`
 *
 * Escrita da spec `2026-12-31-emporio-decisoes-31-12-design.md` e das decisões D1 a D6 do plano A.
 * Tudo pela ROTA, salvo onde está dito "pelo banco" ou "pela action".
 *
 * 1: a venda. 2: vendedores. 3: taxas. 4: contatos. 5: o estorno.
 */

// O Next decide no carregamento entre o AsyncLocalStorage real e um substituto que lança.
(globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = AsyncLocalStorage;

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 400)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
type Usuario = { id: string; role: "OWNER" | "ADMIN" | "OPERADOR"; email: string };

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 4).join(" | ") : String(e));
  }
}

const SENHA = "SenhaForte#2026";
const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SO_EMPORIO = "Seu acesso é só ao Empório.";
const n = (x: unknown) => Number(x);
const cent = (x: unknown) => Math.round(Number(x) * 100);

console.log("🔒 M291: Módulo 39 (Empório), decisões de 31/12: quem vê comissão, taxa, contatos e o estorno (Q670 a Q674)");

const R = {
  sales: () => import("@/app/api/v1/emporio/sales/route"),
  sale: () => import("@/app/api/v1/emporio/sales/[id]/route"),
  delivery: () => import("@/app/api/v1/emporio/sales/[id]/delivery/route"),
  ret: () => import("@/app/api/v1/emporio/sales/[id]/return/route"),
  cancel: () => import("@/app/api/v1/emporio/sales/[id]/cancel/route"),
  replace: () => import("@/app/api/v1/emporio/sales/[id]/replace/route"),
  exchange: () => import("@/app/api/v1/emporio/sales/[id]/exchange/route"),
  sellers: () => import("@/app/api/v1/emporio/sellers/route"),
  seller: () => import("@/app/api/v1/emporio/sellers/[id]/route"),
  formas: () => import("@/app/api/v1/emporio/establishments/[id]/payment-methods/route"),
  taxas: () => import("@/app/api/v1/emporio/card-fee-rates/route"),
  adquirentes: () => import("@/app/api/v1/emporio/card-acquirers/route"),
  contatos: () => import("@/app/api/v1/contacts/route"),
  contato: () => import("@/app/api/v1/contacts/[id]/route"),
  arquivar: () => import("@/app/api/v1/contacts/[id]/archive/route"),
  receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
  recibos: () => import("@/app/api/v1/emporio/customers/[id]/receipts/route"),
};

async function main() {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const bcrypt = (await import("bcryptjs")).default;
  const { withBearer } = await import("./_escopo-de-requisicao");
  const { papelDeFixture, papelFinanceiro, papelFiscal, papelAdministrativo, vincularTodas } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Formas = await import("@/lib/actions/emporio-formas-pagamento");
  const Vendas = await import("@/lib/actions/emporio-vendas");
  const Contatos = await import("@/lib/actions/contacts");
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const tenantIds: string[] = [];

  const tokens = new Map<string, string>();
  const tokenDe = async (u: Usuario) => {
    const guardado = tokens.get(u.id);
    if (guardado) return guardado;
    await resetLoginRateLimit("login", u.email).catch(() => undefined);
    const res = await rotaTok.POST(
      new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }),
    );
    const tok = String(((await res.json()) as Dado)?.data?.access_token ?? "");
    if (!tok) throw new Error(`sem token para ${u.email}: ${res.status}`);
    tokens.set(u.id, tok);
    return tok;
  };
  const chamar = async (quem: Usuario, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, id?: string): Promise<Resp> => {
    const tok = await tokenDe(quem);
    const m = await rota();
    const req = new Request(`http://localhost/api/v1/${url}`, {
      method: metodo,
      headers: { "content-type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
    return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
  };
  const proibido = (r: Resp, message?: string) =>
    r.status === 403 && r.corpo?.error?.code === "FORBIDDEN" && (message === undefined || r.corpo.error.message === message);
  const resumo = (r: Resp) => ({ status: r.status, erro: r.corpo?.error });

  let seq = 0;
  const chave = (p: string) => `m291-${p}-${stamp}-${(seq += 1)}`;

  try {
    // ---------------------------------------------------------------- fixture
    const t = await prisma.tenant.create({
      data: { name: `M291 ${stamp}`, document: `M291${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "fazenda", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;

    const mk = async (suf: string, role: Usuario["role"], extra: Dado = {}): Promise<Usuario> => {
      const u = await P.user.create({
        data: { tenant_id: t.id, name: `M291 ${suf}`, email: `m291-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra },
      });
      return { id: u.id, role, email: u.email };
    };
    const dono = await mk("dono", "OWNER", papelDeFixture("OWNER"));
    const gg = await mk("gg", "ADMIN", { emporio_role: "gerente_geral", emporio_only: true });
    const gestor = await mk("gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [], emporio_only: true });
    const fin = await mk("fin", "OPERADOR", papelFinanceiro());
    // `devolver_trocar` além do `lancar_compra` do plano: é quem devolve o item na seção 1.
    const vend = await mk("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: ["lancar_compra", "devolver_trocar"], emporio_only: true });
    const caixa = await mk("caixa", "OPERADOR", { emporio_role: "caixa", emporio_keys: [], emporio_only: true });
    const fiscal = await mk("fiscal", "OPERADOR", papelFiscal());
    const adm = await mk("adm", "OPERADOR", papelAdministrativo(["lancar_compra"]));

    const atorDono = { id: dono.id, role: "OWNER" as const };
    const atorDe = (u: Usuario) => ({ id: u.id, role: u.role });

    const loja = async (nome: string) => {
      const r = await Cat.criarEstabelecimentoAction(db, atorDono, { name: nome });
      if (!r.ok) throw new Error(`loja: ${JSON.stringify(r)}`);
      return r.data.id as string;
    };
    const L1 = await loja("M291 Loja Um");
    const L2 = await loja("M291 Loja Dois");
    await vincularTodas(P, t.id, [gestor.id, vend.id, caixa.id], [L1]);
    const [e1, e2] = await Promise.all([L1, L2].map((id) => P.establishment.findUnique({ where: { id } })));
    if (!e1.company_id || e1.company_id !== e2.company_id) throw new Error(`as duas lojas precisam da mesma empresa: ${e1.company_id} ${e2.company_id}`);

    const conta = await Cx.criarContaAction(db, atorDono, { name: `M291 Banco ${stamp}`, company_id: e1.company_id });
    if (!conta.ok) throw new Error(`conta: ${JSON.stringify(conta)}`);
    const B1 = conta.data.id as string;

    const categoria = await db.productCategory.create({ data: scoped({ name: `M291 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, atorDono, { name: `M291 Ração ${stamp}`, category_id: categoria.id, base_unit: "unidade" });
    if (!prod.ok) throw new Error(`produto: ${JSON.stringify(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, atorDono, prod.data.id, { name: "Unidade", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${JSON.stringify(pres)}`);
    for (const establishment_id of [L1, L2]) {
      const preco = await Cat.definirPrecoAction(db, atorDono, { establishment_id, presentation_id: pres.data.id, price: 100 });
      if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);
      const imp = await Est.implantarEstoqueAction(db, atorDono, { establishment_id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
      if (!imp.ok) throw new Error(`implantar: ${JSON.stringify(imp)}`);
    }

    const forma = await Formas.criarFormaAction(db, atorDono, {
      name: `M291 Cartão ${stamp}`, kind: "credito", acquirer_id: null, bank_account_id: B1, days: 30, installments_enabled: true,
      all_establishments: false, establishment_ids: [L1, L2], enabled: true,
      fees: [
        { installments: 1, fee_pct: 2.5, fee_fixed: 0 },
        { installments: 3, fee_pct: 4, fee_fixed: 0 },
      ],
    });
    if (!forma.ok) throw new Error(`forma: ${JSON.stringify(forma)}`);
    const formaId = forma.data.id as string;

    const caixaDe: Record<string, string> = {};
    for (const lojaId of [L1, L2]) {
      const reg = await db.cashRegister.findFirst({ where: { establishment_id: lojaId, number: 1 } });
      await P.cashMovement.create({
        data: { tenant_id: t.id, establishment_id: lojaId, cash_register_id: reg.id, direction: "entrada", origin: "implantacao", amount: 5000, occurred_at: new Date() },
      });
      await abrirTurnoDeTeste(db, atorDono, lojaId);
      caixaDe[lojaId] = reg.id as string;
    }

    const cliente = await P.emporioCustomer.create({
      data: { tenant_id: t.id, name: "Cliente Inventado M291", person_kind: "pf", document: "39053344705", phone: "11999990000" },
    });

    const criado = await chamar(dono, R.sellers, "POST", "emporio/sellers", { name: "Vendedora Inventada", phone: "11911112222", commission_pct: 2.5 });
    if (criado.status !== 201) throw new Error(`vendedor: ${criado.status} ${JSON.stringify(criado.corpo)}`);
    const S = String(criado.corpo.data.id);

    const item = (quantity: number) => ({ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity });
    const cartao = (amount: number) => ({ kind: "forma", payment_method_id: formaId, amount, installments: 3 });
    const dinheiro = (amount: number) => ({ kind: "dinheiro", amount });
    const corpoDaVenda = (lojaId: string, quantity: number, payments: Dado[], extra: Dado = {}) => ({
      operation_key: chave("venda"), establishment_id: lojaId, cash_register_id: caixaDe[lojaId], customer_id: cliente.id,
      items: [item(quantity)], payments, seller_id: S, ...extra,
    });
    const vender = async (quem: Usuario, lojaId: string, quantity: number, payments: Dado[]) => {
      const r = await chamar(quem, R.sales, "POST", "emporio/sales", corpoDaVenda(lojaId, quantity, payments));
      if (r.status !== 201) throw new Error(`venda: ${r.status} ${JSON.stringify(r.corpo)}`);
      return r.corpo.data as Dado;
    };
    const ler = (quem: Usuario, id: string) => chamar(quem, R.sale, "GET", `emporio/sales/${id}`, undefined, id);
    const linhaDaLista = async (quem: Usuario, id: string) => {
      const r = await chamar(quem, R.sales, "GET", `emporio/sales?establishment_id=${L1}&per_page=100`);
      return { r, linha: ((r.corpo?.data ?? []) as Dado[]).find((v) => v.id === id) };
    };

    /** Campos de comissão que NÃO vieram `null` (venda e devoluções). Vazio: tudo escondido. */
    const comissaoVisivel = (v: Dado) => {
      const fora: string[] = [];
      if (v?.seller_commission !== null) fora.push(`seller_commission=${v?.seller_commission}`);
      if (v?.seller_commission_pct !== null) fora.push(`seller_commission_pct=${v?.seller_commission_pct}`);
      for (const d of (v?.returns ?? []) as Dado[]) if (d.seller_commission !== null) fora.push(`returns.seller_commission=${d.seller_commission}`);
      return fora;
    };
    /** Campos de taxa e líquido do cartão que não vieram escondidos. */
    const taxaVisivel = (v: Dado) => {
      const fora: string[] = [];
      const pagamentos = (v?.payments ?? []) as Dado[];
      if (pagamentos.length === 0) fora.push("sem pagamentos na resposta");
      for (const p of pagamentos) {
        for (const campo of ["fee_pct", "fee_amount", "fee_fixed_amount", "fee_rate_id"]) if (p[campo] !== null) fora.push(`${campo}=${p[campo]}`);
        if (!Array.isArray(p.receivables) || p.receivables.length !== 0) fora.push(`receivables=${p.receivables?.length}`);
      }
      return fora;
    };
    const escondido = (rotulo: string, status: number, v: Dado) => {
      const c = comissaoVisivel(v);
      check(`Q670: ${rotulo}: comissão e percentual vêm null`, status < 300 && !!v?.id && c.length === 0, { status, fora: c });
      const f = taxaVisivel(v);
      check(`Q673: ${rotulo}: taxa e líquido vêm null, sem parcelas`, status < 300 && !!v?.id && f.length === 0, { status, fora: f });
    };

    // ---------------------------------------------------------------- 1
    await rodar("1. A venda: comissão e líquido do cartão só para a gerência (A1, A2)", async () => {
      const corpo = corpoDaVenda(L1, 2, [cartao(200)]);
      const r1 = await chamar(vend, R.sales, "POST", "emporio/sales", corpo);
      if (r1.status !== 201) throw new Error(`venda no cartão: ${r1.status} ${JSON.stringify(r1.corpo)}`);
      const V1 = r1.corpo.data as Dado;
      const id = String(V1.id);
      check("controle: a venda do Vendedor fecha em 200,00 com o nome do vendedor", n(V1.total_amount) === 200 && V1.seller_name === "Vendedora Inventada", { total: V1.total_amount, seller: V1.seller_name });
      escondido("Vendedor, resposta do POST sales", r1.status, V1);

      const rep = await chamar(vend, R.sales, "POST", "emporio/sales", corpo);
      check("controle: a chave repetida devolve a mesma venda com 200, sem gravar outra", rep.status === 200 && rep.corpo?.data?.id === id && (await P.emporioSale.count({ where: { tenant_id: t.id } })) === 1, resumo(rep));
      escondido("Vendedor, POST repetido pela mesma chave", rep.status, rep.corpo?.data);
      const pelaAcao = (await Vendas.venderAction(db, atorDe(vend), corpo as Dado)) as Dado;
      const acaoFora = pelaAcao.ok ? [...comissaoVisivel(pelaAcao.data), ...taxaVisivel(pelaAcao.data)] : ["recusou"];
      check("Q671: pela action, a repetição (replayed) também vem recortada", pelaAcao.ok && pelaAcao.data.replayed === true && acaoFora.length === 0, { replayed: pelaAcao.data?.replayed, fora: acaoFora });

      const venda = await P.emporioSale.findFirst({ where: { id, tenant_id: t.id } });
      const parcelas = await P.cardReceivable.findMany({ where: { sale_id: id, tenant_id: t.id } });
      check("controle pelo banco: a comissão gravada é 5,00", n(venda?.seller_commission) === 5, String(venda?.seller_commission));
      check("controle pelo banco: três parcelas de cartão com líquido maior que zero", parcelas.length === 3 && parcelas.every((p: Dado) => n(p.net_amount) > 0), parcelas.map((p: Dado) => String(p.net_amount)));

      for (const [nome, u] of [["Vendedor", vend], ["Caixa", caixa], ["Administrativo", adm], ["Fiscal", fiscal]] as const) {
        const g = await ler(u, id);
        escondido(`${nome}, GET sales/:id`, g.status, g.corpo?.data);
        const { r, linha } = await linhaDaLista(u, id);
        escondido(`${nome}, a linha em GET sales`, r.status, linha);
      }

      const veTudo = (v: Dado) =>
        !!v && v.seller_commission === 5 && v.seller_commission_pct === 2.5 && v.payments?.length === 1 &&
        typeof v.payments[0].fee_pct === "number" && v.payments[0].receivables?.length === 3;
      const amostra = (v: Dado) => ({ c: v?.seller_commission, pct: v?.seller_commission_pct, fee: v?.payments?.[0]?.fee_pct, rec: v?.payments?.[0]?.receivables?.length });
      for (const [nome, u] of [["Dono", dono], ["Gerente geral", gg], ["Gestor de L1", gestor], ["Financeiro", fin]] as const) {
        const g = await ler(u, id);
        check(`controle: ${nome} lê a venda com os valores (GET sales/:id)`, g.status === 200 && veTudo(g.corpo?.data), { status: g.status, ...amostra(g.corpo?.data) });
        const { r, linha } = await linhaDaLista(u, id);
        check(`controle: ${nome} lê a venda com os valores (GET sales)`, r.status === 200 && veTudo(linha), { status: r.status, ...amostra(linha) });
      }

      const entrega = await chamar(vend, R.delivery, "PATCH", `emporio/sales/${id}/delivery`, {
        for_delivery: true, delivery_address_kind: "outro", delivery_zip: "01001000", delivery_street: "Rua Inventada", delivery_number: "10",
        delivery_district: "Centro", delivery_city: "Cidade Inventada", delivery_state: "SP",
      }, id);
      check("controle: o Vendedor muda o pedido para entrega", entrega.status === 200 && entrega.corpo?.data?.for_delivery === true, resumo(entrega));
      escondido("Vendedor, PATCH sales/:id/delivery", entrega.status, entrega.corpo?.data);

      const itemId = V1.items?.[0]?.id;
      const dev = await chamar(vend, R.ret, "POST", `emporio/sales/${id}/return`, {
        operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: caixaDe[L1], items: [{ sale_item_id: itemId, quantity: 1 }],
      }, id);
      check("controle: o Vendedor devolve um item (201)", dev.status === 201, resumo(dev));
      check("Q670: a devolução respondida ao Vendedor vem com seller_commission null", dev.status === 201 && dev.corpo?.data?.seller_commission === null, dev.corpo?.data?.seller_commission);
      const comDev = await ler(dono, id);
      check("controle: o Dono lê a mesma devolução com a comissão maior que zero", n(comDev.corpo?.data?.returns?.[0]?.seller_commission) > 0, comDev.corpo?.data?.returns);
      const doVend = await ler(vend, id);
      check("Q670: na venda lida pelo Vendedor, returns[].seller_commission vem null", doVend.corpo?.data?.returns?.length === 1 && doVend.corpo.data.returns[0].seller_commission === null, doVend.corpo?.data?.returns);

      // Q671: a troca só pede `devolver_trocar`, então quem não é da gerência recebe `devolucao` e `venda`.
      const doVendTroca = await vender(vend, L1, 2, [dinheiro(200)]);
      const trocaVend = await chamar(vend, R.exchange, "POST", `emporio/sales/${doVendTroca.id}/exchange`, {
        operation_key: chave("tr-vend"), cash_register_id: caixaDe[L1], items_devolvidos: [{ sale_item_id: doVendTroca.items[0].id, quantity: 1 }],
        venda: { customer_id: cliente.id, items: [item(2)], payments: [cartao(100)] },
      }, doVendTroca.id);
      const nova = trocaVend.corpo?.data?.venda;
      const devolvida = trocaVend.corpo?.data?.devolucao;
      check("controle: o Vendedor troca pagando a diferença no cartão (201)", trocaVend.status === 201 && !!nova?.id && !!devolvida?.id, resumo(trocaVend));
      const novaNoBanco = await P.emporioSale.findFirst({ where: { tenant_id: t.id, id: String(nova?.id ?? "") } });
      const novasParcelas = await P.cardReceivable.count({ where: { tenant_id: t.id, sale_id: String(nova?.id ?? "") } });
      check("controle pelo banco: a venda da troca tem comissão e três parcelas gravadas", n(novaNoBanco?.seller_commission) > 0 && novasParcelas === 3, { c: String(novaNoBanco?.seller_commission), novasParcelas });
      check("Q670: Vendedor, exchange: a devolução vem com seller_commission null", trocaVend.status === 201 && devolvida?.seller_commission === null, devolvida?.seller_commission);
      escondido("Vendedor, exchange, a venda nova", trocaVend.status, nova);

      // Segunda venda, em L2: o Financeiro alcança, o Gestor de L1 não.
      const V2 = await vender(dono, L2, 2, [cartao(200)]);
      const finL2 = await ler(fin, V2.id);
      check("controle: o Financeiro lê a venda de L2 com os valores", finL2.status === 200 && veTudo(finL2.corpo?.data), { status: finL2.status, ...amostra(finL2.corpo?.data) });
      const gestorL2 = await ler(gestor, V2.id);
      check("controle: o Gestor de L1 não abre a venda de L2 (404, como antes)", gestorL2.status === 404, resumo(gestorL2));

      const paraCancelar = await vender(dono, L1, 2, [dinheiro(200)]);
      const canc = await chamar(dono, R.cancel, "POST", `emporio/sales/${paraCancelar.id}/cancel`, { reason: "teste", cash_register_id: caixaDe[L1] }, paraCancelar.id);
      check("controle: cancel respondido ao Dono mantém a comissão", canc.status === 200 && canc.corpo?.data?.seller_commission === 5 && canc.corpo?.data?.seller_commission_pct === 2.5, { ...resumo(canc), c: canc.corpo?.data?.seller_commission });

      const paraEditar = await vender(dono, L1, 2, [dinheiro(200)]);
      const rep2 = await chamar(dono, R.replace, "POST", `emporio/sales/${paraEditar.id}/replace`, {
        operation_key: chave("rep"), customer_id: cliente.id, cash_register_id: caixaDe[L1], items: [item(2)], payments: [dinheiro(200)], seller_id: S, reason: "teste",
      }, paraEditar.id);
      check("controle: replace respondido ao Dono mantém a comissão", rep2.status === 201 && rep2.corpo?.data?.seller_commission === 5 && rep2.corpo?.data?.seller_commission_pct === 2.5, { ...resumo(rep2), c: rep2.corpo?.data?.seller_commission });

      const paraTrocar = await vender(dono, L1, 2, [dinheiro(200)]);
      const troca = await chamar(dono, R.exchange, "POST", `emporio/sales/${paraTrocar.id}/exchange`, {
        operation_key: chave("tr"), cash_register_id: caixaDe[L1], items_devolvidos: [{ sale_item_id: paraTrocar.items[0].id, quantity: 1 }],
        venda: { customer_id: cliente.id, items: [item(1)], payments: [] },
      }, paraTrocar.id);
      check("controle: exchange respondido ao Dono mantém a comissão da devolvida e da nova", troca.status === 201 && n(troca.corpo?.data?.devolucao?.seller_commission) === 2.5 && n(troca.corpo?.data?.venda?.seller_commission) === 2.5, { ...resumo(troca), d: troca.corpo?.data?.devolucao?.seller_commission, v: troca.corpo?.data?.venda?.seller_commission });
    });

    // ---------------------------------------------------------------- 2
    await rodar("2. Vendedores: percentual, saldo e extrato só para quem passa em ve_comissao (Q672)", async () => {
      await P.emporioSellerPayment.create({
        data: { tenant_id: t.id, seller_id: S, amount: 1, paid_at: new Date(), bank_account_id: B1, operation_key: chave("pag") },
      });
      const vendas = await P.emporioSale.findMany({ where: { tenant_id: t.id, seller_id: S, canceled_at: null }, select: { seller_commission: true } });
      const devols = await P.emporioSaleReturn.findMany({ where: { tenant_id: t.id, sale: { seller_id: S, canceled_at: null } }, select: { seller_commission: true } });
      const pags = await P.emporioSellerPayment.findMany({ where: { tenant_id: t.id, seller_id: S, canceled_at: null }, select: { amount: true } });
      const soma = (linhas: Dado[], campo: string) => linhas.reduce((s, l) => s + cent(l[campo]), 0);
      const saldo = (soma(vendas, "seller_commission") - soma(devols, "seller_commission") - soma(pags, "amount")) / 100;
      check("cenário: o saldo do vendedor pelo banco é maior que zero", saldo > 0, saldo);

      const lerDois = async (u: Usuario) => {
        const lista = await chamar(u, R.sellers, "GET", "emporio/sellers");
        const ficha = await chamar(u, R.seller, "GET", `emporio/sellers/${S}`, undefined, S);
        return { lista, ficha, linha: ((lista.corpo?.data ?? []) as Dado[]).find((s) => s.id === S), um: ficha.corpo?.data as Dado };
      };
      for (const [nome, u] of [["Dono", dono], ["Gerente geral", gg], ["Gestor de L1", gestor], ["Financeiro", fin]] as const) {
        const { lista, ficha, linha, um } = await lerDois(u);
        for (const [rota, r, v] of [["GET sellers", lista, linha], ["GET sellers/:id", ficha, um]] as const) {
          check(`controle: ${nome}, ${rota}: percentual 2,5 e saldo do banco`, r.status === 200 && v?.commission_pct === 2.5 && v?.balance === saldo, { status: r.status, pct: v?.commission_pct, balance: v?.balance, saldo });
          check(`Q672: ${nome}, ${rota}: commission_visible true`, v?.commission_visible === true, v?.commission_visible);
        }
        check(`controle: ${nome}: o extrato vem`, (um?.statement?.length ?? 0) > 0, um?.statement?.length);
      }
      for (const [nome, u] of [["Vendedor", vend], ["Fiscal", fiscal], ["Administrativo", adm]] as const) {
        const { lista, ficha, linha, um } = await lerDois(u);
        for (const [rota, r, v] of [["GET sellers", lista, linha], ["GET sellers/:id", ficha, um]] as const) {
          check(`controle: ${nome}, ${rota}: nome e telefone continuam`, r.status === 200 && v?.name === "Vendedora Inventada" && v?.phone === "11911112222", { status: r.status, name: v?.name, phone: v?.phone });
          check(`Q672: ${nome}, ${rota}: commission_visible false`, v?.commission_visible === false, v?.commission_visible);
          check(`Q672: ${nome}, ${rota}: percentual e saldo null`, v?.commission_pct === null && v?.balance === null, { pct: v?.commission_pct, balance: v?.balance });
        }
        check(`Q672: ${nome}: o extrato vem vazio`, Array.isArray(um?.statement) && um.statement.length === 0, um?.statement?.length);
      }
      const cxLista = await chamar(caixa, R.sellers, "GET", "emporio/sellers");
      const cxFicha = await chamar(caixa, R.seller, "GET", `emporio/sellers/${S}`, undefined, S);
      check("controle: o Caixa segue com 403 em GET sellers e GET sellers/:id", proibido(cxLista) && proibido(cxFicha), [resumo(cxLista), resumo(cxFicha)]);

      const antes = await P.emporioSeller.count({ where: { tenant_id: t.id } });
      const comPct = await chamar(adm, R.sellers, "POST", "emporio/sellers", { name: "Vendedor Com Percentual", commission_pct: 3 });
      check("Q672: Administrativo, POST sellers com commission_pct: 403 no campo commission_pct", proibido(comPct) && comPct.corpo?.error?.field === "commission_pct", resumo(comPct));
      check("Q672: e nenhum vendedor foi criado (pelo banco)", (await P.emporioSeller.count({ where: { tenant_id: t.id } })) === antes, await P.emporioSeller.count({ where: { tenant_id: t.id } }));
      const semPct = await chamar(adm, R.sellers, "POST", "emporio/sellers", { name: "Vendedor Sem Percentual" });
      const gravado = await P.emporioSeller.findFirst({ where: { tenant_id: t.id, id: String(semPct.corpo?.data?.id ?? "") } });
      check("controle: Administrativo, POST sellers sem commission_pct: 201, percentual nulo no banco", semPct.status === 201 && !!gravado && gravado.commission_pct === null, resumo(semPct));
      check("Q671: a resposta do cadastro ao Administrativo segue o recorte", semPct.corpo?.data?.commission_visible === false && semPct.corpo?.data?.balance === null, semPct.corpo?.data);

      const pctNoBanco = async () => n((await P.emporioSeller.findFirst({ where: { tenant_id: t.id, id: S } }))?.commission_pct);
      const soFone = await chamar(vend, R.seller, "PATCH", `emporio/sellers/${S}`, { phone: "11933334444" }, S);
      check("controle: Vendedor com a chave, PATCH só com phone: 200 e o percentual continua 2,5", soFone.status === 200 && (await pctNoBanco()) === 2.5, { ...resumo(soFone), pct: await pctNoBanco() });
      check("Q671: a resposta da edição ao Vendedor vem sem percentual e saldo", soFone.corpo?.data?.commission_pct === null && soFone.corpo?.data?.balance === null, soFone.corpo?.data);
      const comNove = await chamar(vend, R.seller, "PATCH", `emporio/sellers/${S}`, { commission_pct: 9 }, S);
      check("Q672: Vendedor com a chave, PATCH com commission_pct: 403 no campo commission_pct", proibido(comNove) && comNove.corpo?.error?.field === "commission_pct", resumo(comNove));
      check("Q672: e o percentual continua 2,5 no banco", (await pctNoBanco()) === 2.5, await pctNoBanco());
      const doGestor = await chamar(gestor, R.seller, "PATCH", `emporio/sellers/${S}`, { commission_pct: 3 }, S);
      check("controle: Gestor de L1, PATCH com commission_pct 3: 200 e gravado", doGestor.status === 200 && (await pctNoBanco()) === 3, { ...resumo(doGestor), pct: await pctNoBanco() });
    });

    // ---------------------------------------------------------------- 3
    await rodar("3. Taxas do cartão (Q673)", async () => {
      const lerFormas = async (u: Usuario) => {
        const r = await chamar(u, R.formas, "GET", `emporio/establishments/${L1}/payment-methods`, undefined, L1);
        return { r, f: ((r.corpo?.data ?? []) as Dado[]).find((x) => x.id === formaId) };
      };
      for (const [nome, u] of [["Dono", dono], ["Gerente geral", gg], ["Gestor de L1", gestor]] as const) {
        const { r, f } = await lerFormas(u);
        const tres = f?.fees?.find((x: Dado) => x.installments === 3);
        check(`Q673: ${nome}: fees_visible true`, f?.fees_visible === true, { status: r.status, fees_visible: f?.fees_visible });
        check(`controle: ${nome}: a taxa de 3x e o prazo vêm em número`, typeof tres?.fee_pct === "number" && typeof f?.days === "number", { tres, days: f?.days });
      }
      // O Financeiro não é vendedor de loja: hoje a rota do balcão o recusa, e a spec não muda isso.
      const doFin = await lerFormas(fin);
      check("controle: o Financeiro segue com 403 nas formas do balcão", proibido(doFin.r), resumo(doFin.r));

      for (const [nome, u] of [["Vendedor", vend], ["Caixa", caixa], ["Administrativo", adm]] as const) {
        const { r, f } = await lerFormas(u);
        const fees = (f?.fees ?? []) as Dado[];
        check(`controle: ${nome}: a forma vem com nome, parcelado e as parcelas 1 e 3`, r.status === 200 && !!f?.name && f.installments_enabled === true && JSON.stringify(fees.map((x) => x.installments)) === "[1,3]", { status: r.status, fees });
        check(`Q673: ${nome}: fees_visible false`, f?.fees_visible === false, f?.fees_visible);
        check(`Q673: ${nome}: taxa e valor fixo null em toda parcela`, fees.length > 0 && fees.every((x) => x.fee_pct === null && x.fee_fixed === null), fees);
        const campos = ["days", "business_day_rule", "auto_anticipation_enabled", "auto_anticipation_pct_month", "auto_anticipation_business_days", "auto_anticipation_since"];
        const fora = campos.filter((c) => f?.[c] !== null);
        check(`Q673: ${nome}: prazo, regra do dia útil e antecipação vêm null`, !!f && fora.length === 0, fora.map((c) => [c, f?.[c]]));
      }

      const leituras = [
        ["GET card-fee-rates", R.taxas, "emporio/card-fee-rates", "O acesso fiscal não inclui as taxas do cartão."],
        ["GET card-acquirers", R.adquirentes, "emporio/card-acquirers", "O acesso fiscal não inclui as adquirentes do cartão."],
      ] as const;
      for (const [rotulo, rota, url, fraseFiscal] of leituras) {
        for (const [nome, u] of [["Vendedor", vend], ["Caixa", caixa], ["Administrativo", adm]] as const) {
          const r = await chamar(u, rota, "GET", url);
          check(`Q673: ${nome}: ${rotulo} é 403 FORBIDDEN`, proibido(r), { status: r.status, erro: r.corpo?.error, linhas: r.corpo?.data?.length });
        }
        const f = await chamar(fiscal, rota, "GET", url);
        check(`controle: Fiscal: ${rotulo} é 403 com a frase de hoje`, proibido(f, fraseFiscal), resumo(f));
        for (const [nome, u] of [["Dono", dono], ["Gerente geral", gg], ["Gestor de L1", gestor], ["Financeiro", fin]] as const) {
          const r = await chamar(u, rota, "GET", url);
          check(`controle: ${nome}: ${rotulo} é 200`, r.status === 200, resumo(r));
        }
      }
    });

    // ---------------------------------------------------------------- 4
    await rodar("4. Contatos da fazenda fechados para quem é só do Empório (A3, D5)", async () => {
      const contato = await P.contact.create({ data: { tenant_id: t.id, name: "Contato Inventado M291", type: "particular" } });
      const fazenda = await P.property.create({ data: { tenant_id: t.id, name: "Fazenda Inventada M291" } });
      await P.negotiation.create({
        data: { tenant_id: t.id, type: "venda_gado", occurred_at: new Date(), property_id: fazenda.id, contact_id: contato.id, amount: 1500 },
      });
      const retrato = async () => JSON.stringify(await P.contact.findUnique({ where: { id: contato.id } }));
      const original = await retrato();
      const restaurar = () => P.contact.update({ where: { id: contato.id }, data: { name: "Contato Inventado M291", archived_at: null } });

      const cinco = async (u: Usuario, nomeNovo: string) => [
        ["GET /contacts", await chamar(u, R.contatos, "GET", "contacts"), 200],
        ["POST /contacts", await chamar(u, R.contatos, "POST", "contacts", { name: nomeNovo }), 201],
        ["GET /contacts/:id", await chamar(u, R.contato, "GET", `contacts/${contato.id}`, undefined, contato.id), 200],
        ["PATCH /contacts/:id", await chamar(u, R.contato, "PATCH", `contacts/${contato.id}`, { name: `Trocado por ${nomeNovo}` }, contato.id), 200],
        ["PATCH /contacts/:id/archive", await chamar(u, R.arquivar, "PATCH", `contacts/${contato.id}/archive`, { archived: true }, contato.id), 200],
      ] as [string, Resp, number][];

      for (const [nome, u] of [["Gerente geral", gg], ["Gestor", gestor], ["Financeiro", fin], ["Vendedor", vend], ["Caixa", caixa]] as const) {
        const nomeNovo = `Novo de ${nome} M291`;
        const respostas = await cinco(u, nomeNovo);
        for (const [rota, r] of respostas) check(`Q674: ${nome}: ${rota} é 403 com a frase "só ao Empório"`, proibido(r, SO_EMPORIO), resumo(r));
        const criados = await P.contact.count({ where: { tenant_id: t.id, name: nomeNovo } });
        check(`Q674: ${nome}: pelo banco, nada criado, editado nem arquivado`, criados === 0 && (await retrato()) === original, { criados });
        await restaurar();
        await P.contact.deleteMany({ where: { tenant_id: t.id, name: nomeNovo } });
      }

      for (const [nome, u, rotulo] of [["Fiscal", fiscal, "fiscal"], ["Administrativo", adm, "administrativo"]] as const) {
        const respostas = await cinco(u, `Novo de ${nome} M291`);
        for (const [rota, r] of respostas) {
          const frase = rota === "GET /contacts/:id" ? `O acesso ${rotulo} não inclui a ficha do contato.` : `O acesso ${rotulo} não inclui os contatos.`;
          check(`controle: ${nome}: ${rota} é 403 com a frase de hoje`, proibido(r, frase), resumo(r));
        }
      }

      const doDono = await cinco(dono, "Novo do Dono M291");
      for (const [rota, r, status] of doDono) check(`controle: Dono: ${rota} responde ${status}`, r.status === status, resumo(r));
      await restaurar();

      const lista = await Contatos.listContacts(db);
      check("controle: sem ator, listContacts devolve o contato (página e agente)", lista.some((c: Dado) => c.id === contato.id));
      const ficha = (await Contatos.getContactDetail(db, contato.id)) as Dado;
      check("controle: sem ator, getContactDetail devolve o contato", ficha.ok === true && ficha.data?.id === contato.id, ficha);

      const saiu = await mk("saiu", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [], emporio_only: true });
      await tokenDe(saiu);
      await P.user.update({ where: { id: saiu.id }, data: { active: false } });
      const rSaiu = await chamar(saiu, R.contatos, "GET", "contacts");
      check("controle: usuário desativado é recusado (401 ou 403) em GET /contacts", rSaiu.status === 401 || rSaiu.status === 403, resumo(rSaiu));
    });

    // ---------------------------------------------------------------- 5
    await rodar("5. O estorno diz o desconto e os encargos (A7)", async () => {
      const comprador = await P.emporioCustomer.create({
        data: { tenant_id: t.id, name: "Freguês Inventado M291", person_kind: "pf", document: "52998224725", phone: "11988880000" },
      });
      await P.emporioSettings.upsert({
        where: { tenant_id: t.id },
        create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
        update: { fiado_block_after_days: 365, fiado_default_limit: null },
      });
      const fiado = async () => {
        const r = await chamar(dono, R.sales, "POST", "emporio/sales", corpoDaVenda(L1, 1, [{ kind: "fiado", amount: 100, due_date: new Date(Date.now() + 5 * DIA).toISOString() }], { customer_id: comprador.id, seller_id: null }));
        if (r.status !== 201) throw new Error(`venda a fiado: ${r.status} ${JSON.stringify(r.corpo)}`);
        const entry = await P.financialEntry.findFirst({ where: { tenant_id: t.id, related_module: "emporio", related_id: r.corpo.data.id, entry_type: "income" } });
        return entry.id as string;
      };
      const receber = async (entry_id: string, amount: number, extra: Dado = {}) => {
        const r = await chamar(dono, R.receber, "POST", "emporio/receivables/receive", {
          operation_key: chave("rec"), customer_id: comprador.id, establishment_id: L1, kind: "pix", bank_account_id: B1, entry_id, amount, ...extra,
        });
        if (r.status !== 201) throw new Error(`receber: ${r.status} ${JSON.stringify(r.corpo)}`);
      };
      const E1 = await fiado();
      const E2 = await fiado();
      const E3 = await fiado();
      await receber(E1, 30);
      await receber(E2, 45, { valores: [{ entry_id: E2, discount: 5, discount_reason: "Combinado no balcão" }] });
      await receber(E3, 55, { valores: [{ entry_id: E3, interest: 3, fine: 2 }] });

      const r = await chamar(dono, R.recibos, "GET", `emporio/customers/${comprador.id}/receipts`, undefined, comprador.id);
      const itens = (r.corpo?.data?.items ?? []) as Dado[];
      const de = (amount: number) => itens.find((i) => i.kind === "fiado" && i.amount === amount);
      const simples = de(30);
      const comDesconto = de(45);
      const comEncargos = de(55);
      check("controle: os três recebimentos vêm na lista, com o que se estorna (30, 50 e 50)", simples?.reversible === 30 && comDesconto?.reversible === 50 && comEncargos?.reversible === 50, { status: r.status, itens: itens.map((i) => [i.amount, i.reversible]) });
      check("A7: recebimento simples de 30,00: discount_amount 0 e charges_amount 0", simples?.discount_amount === 0 && simples?.charges_amount === 0, simples);
      check("A7: recebimento com desconto (45,00): discount_amount 5 e charges_amount 0", comDesconto?.discount_amount === 5 && comDesconto?.charges_amount === 0, comDesconto);
      check("A7: recebimento com juros e multa (55,00): charges_amount 5 e discount_amount 0", comEncargos?.charges_amount === 5 && comEncargos?.discount_amount === 0, comEncargos);
    });
  } finally {
    for (const id of tenantIds) {
      await P.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null, quote_id: null } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }
}

main()
  .catch((e) => {
    falhas += 1;
    console.log(`  ❌ a suíte quebrou: ${e instanceof Error ? e.message : String(e)}`);
  })
  .finally(() => {
    console.log(falhas === 0 ? "\n✅ M291 passou (Módulo 39, decisões de 31/12)" : `\n❌ M291 (Módulo 39, decisões de 31/12): ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  });
