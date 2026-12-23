import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M167: Módulo 39 (Empório), Documento Mestre, Entrega 4c-2, Task 2: os pares cliente e fornecedor, os títulos de cada
 * lado do encontro de contas e a transportadora do frete (C80, C81, C82, C84, C90 leituras).
 * Roda: `npm run test:m167`
 *
 * As regras puras rodam direto; as leituras e a transportadora passam pelas ROTAS (Request construído com token).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🤝 M167: Módulo 39 (Empório), Entrega 4c-2: pares e títulos do encontro de contas\n");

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
const chave = (p: string) => `m167-${p}-${stamp}-${(seq += 1)}`;
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const somaDias = (k: number) => new Date(Date.now() + k * DIA);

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
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelFinanceiro, papelDeFixture, virarGestor, vincularTodas } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const V = await import("@/lib/actions/emporio-vendas");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Ac = await import("@/lib/actions/emporio-acordos");
  const Cp = await import("@/lib/actions/emporio-compras");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const P = await import("@/lib/emporio/encontro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = {
    candidatos: () => import("@/app/api/v1/emporio/finance/offsets/candidates/route"),
    titulos: () => import("@/app/api/v1/emporio/finance/offsets/titles/route"),
    transportadora: () => import("@/app/api/v1/emporio/payables/[id]/carrier/route"),
  };

  // ------------------------------------------------------------------ Seção 1: regras puras
  console.log("Seção 1: regras puras (C80, C82)");
  const t0 = (entry_id: string, open_cent: number, due_date: string | null, issued_on = "2026-12-01") => ({ entry_id, open_cent, due_date, issued_on });
  const d1 = P.distribuirPeloVencimento([t0("b", 5000, "2026-12-20"), t0("a", 3000, "2026-12-10"), t0("c", 4000, "2026-12-30")], 6000);
  check("distribui_pelo_vencimento_mais_antigo_sem_passar_do_aberto: 30 no mais antigo, 30 no seguinte, nada no último",
    j(d1) === j([{ entry_id: "a", cent: 3000 }, { entry_id: "b", cent: 3000 }]), j(d1));
  const d1b = P.distribuirPeloVencimento([t0("a", 3000, "2026-12-10")], 9000);
  check("total maior que o aberto reparte só o que cabe", j(d1b) === j([{ entry_id: "a", cent: 3000 }]), j(d1b));
  const d2 = P.distribuirPeloVencimento(
    [t0("sem", 1000, null, "2026-11-01"), t0("y", 1000, "2026-12-10", "2026-12-02"), t0("z", 1000, "2026-12-10", "2026-12-01"), t0("x", 1000, "2026-12-10", "2026-12-01")],
    4000,
  );
  check("sem_vencimento_vai_por_ultimo_e_empate_pela_emissao: x e z (mesma emissão, entrando z antes de x: o id desempata), y, e sem vencimento por último",
    j(d2.map((p) => p.entry_id)) === j(["x", "z", "y", "sem"]), j(d2));
  const ok1 = [{ entry_id: "a", cent: 5000 }];
  check("conferir_lados: lados iguais passam", P.conferirLados(ok1, [{ entry_id: "p", cent: 5000 }]) === null);
  check("conferir_lados: soma diferente recusa", P.conferirLados(ok1, [{ entry_id: "p", cent: 4000 }]) !== null);
  check("conferir_lados: parte zero recusa", P.conferirLados([{ entry_id: "a", cent: 0 }], [{ entry_id: "p", cent: 0 }]) !== null);
  check("conferir_lados: título repetido recusa", P.conferirLados([{ entry_id: "a", cent: 100 }, { entry_id: "a", cent: 100 }], [{ entry_id: "p", cent: 200 }]) !== null);
  check("conferir_lados: lado vazio recusa", P.conferirLados([], [{ entry_id: "p", cent: 200 }]) !== null);
  check("documento_com_mascara_casa_e_vazio_nunca_casa: CPF com pontos e sem pontos casam",
    P.documentoComparavel("123.456.789-09") === "12345678909" && P.documentoComparavel("12345678909") === "12345678909");
  check("CNPJ alfanumérico vai para maiúsculas e sem pontuação", P.documentoComparavel("12.abc.345/0001-zz") === "12ABC3450001ZZ");
  check("documento vazio, em branco ou nulo nunca vira chave", P.documentoComparavel("") === null && P.documentoComparavel("  .-/ ") === null && P.documentoComparavel(null) === null && P.documentoComparavel(undefined) === null);

  try {
    // ------------------------------------------------------------------ mundo
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M167 ${nome} ${stamp}`, document: `M167${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M167" } });
    const emp2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M167" } });
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M167", company_id: emp1.id } });
    const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M167", company_id: emp2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (tenantId: string, suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({
        data: { tenant_id: tenantId, name: `M167 ${suf}`, email: `m167-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra },
      });
    const ownerRow = await mkUser(t.id, "own", "OWNER");
    const finRow = await mkUser(t.id, "fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gerRow = await mkUser(t.id, "ger", "ADMIN", papelDeFixture("ADMIN"));
    const gestorRow = await mkUser(t.id, "gest", "OPERADOR", papelDeFixture("OPERADOR"));
    await virarGestor(prisma as never, gestorRow.id);
    await vincularTodas(prisma as never, t.id, [gestorRow.id], [loja1.id]);
    const ownerB = await mkUser(tB.id, "ownB", "OWNER");
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokGer = await token(gerRow.email);
    const tokGestor = await token(gestorRow.email);
    const tokB = await token(ownerB.email);
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });

    const cat = await db.productCategory.create({ data: scoped({ name: `M167 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M167 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja1.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja1.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja1.id, number: 1 } });
    await abrirTurnoDeTeste(db, ator, loja1.id);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const hoje = diaBr(new Date());

    const cliente = (nome: string, document: string | null, extra: Dado = {}) =>
      prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M167 ${nome}`, phone: "(65) 99999-1234", document, ...extra } });
    const fornecedor = (nome: string, document: string | null, tenantId = t.id) =>
      prisma.emporioSupplier.create({ data: { tenant_id: tenantId, kind: "externo", name: `M167 ${nome}`, document } });
    const fiado = async (cli: Dado, valor: number, pagamento?: Dado) => {
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja1.id, cash_register_id: caixa.id, customer_id: cli.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
        payments: [pagamento ?? { kind: "fiado", amount: valor, due_date: new Date(`${diaBr(somaDias(5))}T12:00:00.000Z`) }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const vendaId = (r.data as Dado).id as string;
      const entry = await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_module: "emporio", related_id: vendaId, entry_type: "income" } });
      const venda = await prisma.emporioSale.findUnique({ where: { id: vendaId } });
      return { vendaId, numero: venda?.number as number, entry: entry as NonNullable<typeof entry> };
    };
    const avulsaAReceber = async (cli: Dado, valor: number, descricao: string, lojaId = loja1.id) => {
      const r = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: lojaId, cost_center_id: receita, description: descricao, amount: valor, issued_on: new Date(`${hoje}T00:00:00.000Z`),
        parcelas: [{ amount: valor, due_date: new Date(`${hoje}T00:00:00.000Z`) }], customer_id: cli.id,
      } as Dado);
      if (!r.ok) throw new Error(`conta a receber: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const avulsaAPagar = async (forn: Dado, valor: number, descricao: string, lojaId = loja1.id, dias = 7) => {
      const r = await Dp.criarContaAvulsaAction(db, ator, {
        establishment_id: lojaId, description: descricao, amount: valor, due_date: somaDias(dias), status: "pending",
        emporio_supplier_id: forn.id, cost_center_id: despesa,
      });
      if (!r.ok) throw new Error(`conta avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };

    // Ana: cliente e fornecedora, o documento escrito de dois jeitos.
    const ana = await cliente("Ana", "123.456.789-09");
    const anaForn = await fornecedor("Ana ME", "12345678909");
    // Bia: só cliente. Caio: cliente e fornecedor de documentos diferentes. Consumidor final: nunca casa.
    const bia = await cliente("Bia", "90000000001");
    const caio = await cliente("Caio", "90000000002");
    const caioForn = await fornecedor("Caio Fornecedor", "90000000003");
    const cf = (await prisma.emporioCustomer.findFirst({ where: { tenant_id: t.id, system_key: "consumidor_final" } })) ??
      (await cliente("Consumidor final", null, { system_key: "consumidor_final" }));
    await prisma.emporioCustomer.update({ where: { id: cf.id }, data: { document: "55566677788" } });
    const cfForn = await fornecedor("Mesmo documento do consumidor final", "555.666.777-88");
    const semDocForn = await fornecedor("Sem documento", null);

    console.log("\nSeção 2: títulos do cliente (C80)");
    const vendaAna = await fiado(ana, 100);
    const vendaAc = await fiado(ana, 90);
    const acordo = await Ac.fazerAcordoAction(db, ator, ana.id, {
      entry_ids: [vendaAc.entry.id],
      installments: [{ due_date: diaBr(somaDias(10)), amount: 45 }, { due_date: diaBr(somaDias(40)), amount: 45 }],
    });
    if (!acordo.ok) throw new Error(`acordo: ${j(acordo)}`);
    const avulsaAna = await avulsaAReceber(ana, 50, "Aluguel do silo");
    await fiado(bia, 30);
    await fiado(caio, 30);
    // Dora: cliente sem documento, contra o fornecedor sem documento (nulo contra nulo nunca casa).
    const dora = await cliente("Dora", null);
    await avulsaAReceber(dora, 20, "Da Dora");
    // Fiado da Ana numa loja de OUTRA empresa: o a receber da empresa 1 não pode somá-lo.
    const avulsaAnaLoja2 = await avulsaAReceber(ana, 17, "Da Ana na Loja 2", loja2.id);
    // A conta avulsa recusa o consumidor final, então o título dele nasce por cópia de uma conta de cliente: é só para
    // provar que, se um dia existir, o encontro não o toma por par.
    const modelo = await prisma.financialEntry.findUniqueOrThrow({ where: { id: avulsaAna } });
    const { id: _id, ...copia } = modelo;
    void _id;
    await prisma.financialEntry.create({ data: { ...copia, emporio_customer_id: cf.id, amount: 25 } as Dado });
    // Boleto: a venda não fica em aberto no fiado, então o cliente não ganha título a receber por ele.
    const boletoAna = await fiado(ana, 70, { kind: "boleto", amount: 70, boleto: { due_on: somaDias(15), number: "B-1" } });
    void boletoAna;

    console.log("Seção 3: títulos do fornecedor (C80, C81)");
    const apAvulsa = await avulsaAPagar(anaForn, 80, "Conserto do silo", loja1.id, 3);
    // A avulsa emitida há 10 dias (emporio_issued_on), a compra retroativa de 20 dias e o frete de venda de 3 dias atrás.
    await prisma.financialEntry.update({ where: { id: apAvulsa }, data: { emporio_issued_on: new Date(`${diaBr(somaDias(-10))}T00:00:00.000Z`) } });
    const compra = await Cp.criarCompraAction(db, ator, {
      operation_key: chave("compra"), establishment_id: loja1.id, supplier_id: anaForn.id, purchased_at: somaDias(-20), received: true, freight: 0,
      items: [{ emporio_product_id: prod.data.id, quantity: 10, item_total: 60 }],
      payment: { kind: "a_prazo", due_date: somaDias(9) },
    } as Dado);
    if (!compra.ok) throw new Error(`compra: ${j(compra)}`);
    const apCompra = (await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_id: (compra.data as Dado).id, entry_type: "expense" } }))!;
    await avulsaAPagar(caioForn, 33, "Do Caio");
    await avulsaAPagar(cfForn, 35, "Do documento do consumidor final");
    await avulsaAPagar(semDocForn, 36, "Sem documento");
    // Contas de Ana que ficam de fora do encontro: direta, em aprovação e de loja de outra empresa.
    const apDireta = await avulsaAPagar(anaForn, 11, "Lançamento direto");
    await prisma.financialEntry.update({ where: { id: apDireta }, data: { emporio_direct: true } });
    const apAprov = await avulsaAPagar(anaForn, 12, "Em aprovação");
    await prisma.emporioPaymentRequest.create({
      data: { tenant_id: t.id, requested_by_user_id: ownerRow.id, entry_ids: [apAprov], total: 12, status: "pendente" },
    });
    const apOutraEmpresa = await avulsaAPagar(anaForn, 13, "Da loja da outra empresa", loja2.id);
    // O frete nasce sem fornecedor.
    const vFrete = await V.venderAction(db, ator, {
      operation_key: chave("frete"), establishment_id: loja1.id, cash_register_id: caixa.id, customer_id: bia.id,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 10 }],
      payments: [{ kind: "dinheiro", amount: 120 }], freight_amount: 20,
    } as Dado);
    if (!vFrete.ok) throw new Error(`venda com frete: ${j(vFrete)}`);
    const vendaFreteId = (vFrete.data as Dado).id as string;
    const numeroFrete = (await prisma.emporioSale.findUnique({ where: { id: vendaFreteId } }))!.number as number;
    const freteEntry = (await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_id: vendaFreteId, category: "Frete de entrega" } }))!;
    await prisma.emporioSale.update({ where: { id: vendaFreteId }, data: { sold_at: somaDias(-3) } });

    const pares = (c: string, tk = tok) => chamar(tk, R.candidatos, "GET", `emporio/finance/offsets/candidates?company_id=${c}`);
    const titulosDe = (cl: string, fo: string, c = emp1.id, tk = tok) =>
      chamar(tk, R.titulos, "GET", `emporio/finance/offsets/titles?company_id=${c}&customer_id=${cl}&supplier_id=${fo}`);

    const tAna = await titulosDe(ana.id, anaForn.id);
    const receb: Dado[] = tAna.corpo?.data?.receivables ?? [];
    const pagar: Dado[] = tAna.corpo?.data?.payables ?? [];
    check("titulos_do_cliente_venda_acordo_e_avulsa: 200, venda, duas parcelas de acordo e a conta avulsa", tAna.status === 200 &&
      receb.length === 4 && receb.filter((x) => x.origin === "venda").length === 1 && receb.filter((x) => x.origin === "acordo").length === 2 &&
      receb.filter((x) => x.origin === "avulsa").length === 1, j(tAna.corpo).slice(0, 600));
    const rVenda = receb.find((x) => x.entry_id === vendaAna.entry.id);
    check("a venda traz o rótulo com o número, a emissão de hoje, o vencimento, a loja e o aberto",
      rVenda?.label === `Venda nº ${vendaAna.numero}` && rVenda?.issued_on === hoje && rVenda?.establishment_name === "Loja 1 M167" && rVenda?.open === 100 && rVenda?.amount === 100 && rVenda?.due_date === diaBr(somaDias(5)), j(rVenda));
    check("a parcela de acordo e a conta avulsa trazem o rótulo",
      receb.filter((x) => x.origin === "acordo").every((x) => /^Parcela [12]\/2 do acordo de /.test(x.label)) && receb.find((x) => x.entry_id === avulsaAna)?.label === "Aluguel do silo", j(receb));
    check("a venda no boleto não vira título a receber do cliente (cheque, boleto e cartão ficam de fora)",
      !receb.some((x) => x.label.includes("B-1")) && receb.reduce((s, x) => s + x.open, 0) === 240, j(receb.map((x) => [x.label, x.open])));

    check("titulos_do_fornecedor_avulsa_compra_e_frete: avulsa e compra, e o frete só depois da transportadora",
      pagar.length === 2 && pagar.some((x) => x.entry_id === apAvulsa && x.origin === "avulsa" && x.label === "Conserto do silo" && x.open === 80) &&
        pagar.some((x) => x.entry_id === apCompra.id && x.origin === "compra" && x.open === 60 && x.establishment_name === "Loja 1 M167") &&
        !pagar.some((x) => x.entry_id === freteEntry.id), j(pagar));
    check("cheque_boleto_cartao_direto_entre_empresas_e_em_aprovacao_ficam_de_fora: o direto (11), a em aprovação (12) e a da outra empresa (13) não entram",
      !pagar.some((x) => [apDireta, apAprov, apOutraEmpresa].includes(x.entry_id)), j(pagar.map((x) => [x.label, x.open])));
    check("loja_de_outra_empresa_fica_de_fora: a conta da Loja 2 não aparece para a empresa 1", !pagar.some((x) => x.entry_id === apOutraEmpresa));

    // Título entre empresas: o CHECK do banco exige loja nula quando há contraparte, então não existe título entre
    // empresas que passe pelo filtro de loja (por isso a action não tem filtro de contraparte à parte). Prova: a conta
    // entra enquanto tem loja, e sai quando vira título de empresa.
    const apEntre = await avulsaAPagar(anaForn, 14, "Vai virar entre empresas");
    const comLoja = await titulosDe(ana.id, anaForn.id);
    check("antes de virar título entre empresas, a conta de 14 entra", (comLoja.corpo?.data?.payables ?? []).some((x: Dado) => x.entry_id === apEntre), j(comLoja.corpo).slice(0, 300));
    await prisma.financialEntry.update({
      where: { id: apEntre },
      data: { establishment_id: null, emporio_company_id: emp1.id, emporio_counterparty_company_id: emp2.id },
    });
    const tAna2 = await titulosDe(ana.id, anaForn.id);
    check("o título a pagar entre empresas (com contraparte e sem loja) fica de fora", (tAna2.corpo?.data?.payables ?? []).length === 2, j(tAna2.corpo).slice(0, 300));
    check("filtro de empresa no a receber: a conta a receber da Ana na Loja 2 (17) não entra para a empresa 1",
      receb.every((x) => x.entry_id !== avulsaAnaLoja2) && receb.reduce((s, x) => s + x.open, 0) === 240, j(receb.map((x) => [x.label, x.open])));
    check("a emissão do a pagar: avulsa pela data emitida (-10), compra pela data da compra (-20), antes do frete",
      pagar.find((x) => x.entry_id === apAvulsa)?.issued_on === diaBr(somaDias(-10)) && pagar.find((x) => x.entry_id === apCompra.id)?.issued_on === diaBr(somaDias(-20)),
      j(pagar.map((x) => [x.label, x.issued_on])));

    // Transportadora do frete (C81).
    console.log("\nSeção 4: transportadora do frete (C81)");
    const k1 = chave("transp");
    const antes = await Dp.listarContasAPagarAction(db, ator, { status: "pending" } as Dado);
    const freteAntes = antes.ok ? (antes.data as Dado[]).find((c: Dado) => c.entry_id === freteEntry.id) : null;
    check("o frete nasce sem fornecedor", !!freteAntes && freteAntes.supplier_id === null, j(freteAntes));
    const rT = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: k1, supplier_id: anaForn.id }, freteEntry.id);
    check("frete_ganha_transportadora_e_vira_titulo_do_fornecedor: 200, replayed false", rT.status === 200 && rT.corpo?.data?.supplier_id === anaForn.id && rT.corpo?.data?.replayed === false, j(rT));
    const depois = await Dp.listarContasAPagarAction(db, ator, { status: "pending" } as Dado);
    const freteDepois = depois.ok ? (depois.data as Dado[]).find((c: Dado) => c.entry_id === freteEntry.id) : null;
    check("a lista do A pagar devolve o fornecedor também no frete", freteDepois?.supplier_id === anaForn.id && freteDepois?.supplier_name === anaForn.name, j(freteDepois));
    const tAna3 = await titulosDe(ana.id, anaForn.id);
    const frete = (tAna3.corpo?.data?.payables ?? []).find((x: Dado) => x.entry_id === freteEntry.id);
    check("o frete entra nos títulos do fornecedor, com o rótulo da venda e o aberto de 20",
      frete?.origin === "frete" && frete?.label === `Frete da venda nº ${numeroFrete}` && frete?.open === 20 && frete?.issued_on === diaBr(somaDias(-3)), j(frete));
    const transp = (key: string | undefined, sup: string | null, id = freteEntry.id, tk = tok) =>
      chamar(tk, R.transportadora, "POST", "emporio/payables/x/carrier", key === undefined ? { supplier_id: sup } : { operation_key: key, supplier_id: sup }, id);
    const historicos = () => prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "conta.transportadora", target_id: freteEntry.id } });
    const fornecedorDoFrete = async () => (await prisma.financialEntry.findUnique({ where: { id: freteEntry.id } }))?.emporio_supplier_id;
    const rT2 = await transp(k1, anaForn.id);
    check("mesma chave duas vezes grava uma vez: a segunda devolve replayed true e não grava histórico novo",
      rT2.status === 200 && rT2.corpo?.data?.replayed === true && (await historicos()) === 1, j(rT2));
    const outraTransp = await fornecedor("Outra transportadora", "90000000077");
    const parada = await fornecedor("Transportadora parada", "90000000078");
    await prisma.emporioSupplier.update({ where: { id: parada.id }, data: { archived_at: new Date() } });
    const rParada = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: `${k1}-parada`, supplier_id: parada.id }, freteEntry.id);
    check(
      "transportadora arquivada: 422 em supplier_id, com a frase",
      rParada.status === 422 && rParada.corpo?.error?.field === "supplier_id" && rParada.corpo?.error?.message === "Esse fornecedor está arquivado: desarquive em Fornecedores.",
      j(rParada),
    );
    const kMuda = chave("transp-muda");
    const rMuda = await transp(kMuda, outraTransp.id);
    check("outra chave com outro fornecedor grava (replayed false) e o frete passa a ser da outra transportadora",
      rMuda.status === 200 && rMuda.corpo?.data?.replayed === false && (await fornecedorDoFrete()) === outraTransp.id && (await historicos()) === 2, j(rMuda));
    const rVelha = await transp(k1, anaForn.id);
    check("depois de mudar o fornecedor com outra chave, repetir a chave antiga NÃO regrava",
      rVelha.status === 200 && rVelha.corpo?.data?.replayed === true && (await fornecedorDoFrete()) === outraTransp.id && (await historicos()) === 2, j(rVelha));
    const rConflito = await transp(k1, outraTransp.id);
    check("a mesma chave com fornecedor diferente recusa CONFLICT 409 em operation_key, sem gravar",
      erroDe(rConflito, 409, "operation_key", "CONFLICT") && (await fornecedorDoFrete()) === outraTransp.id && (await historicos()) === 2, j(rConflito));
    const rNovaMesmo = await transp(chave("transp-igual"), outraTransp.id);
    check("chave nova com o fornecedor que já está gravado devolve replayed true, sem histórico", rNovaMesmo.status === 200 && rNovaMesmo.corpo?.data?.replayed === true && (await historicos()) === 2, j(rNovaMesmo));
    const rVolta = await transp(chave("transp-volta"), anaForn.id);
    check("voltar para a Ana com chave nova grava", rVolta.status === 200 && rVolta.corpo?.data?.replayed === false && (await fornecedorDoFrete()) === anaForn.id, j(rVolta));
    const rAvulsa = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("t3"), supplier_id: anaForn.id }, apAvulsa);
    check("transportadora_so_em_frete_pendente: conta avulsa recusa NOT_FREIGHT em entry_id", erroDe(rAvulsa, 422, "entry_id", "NOT_FREIGHT"), j(rAvulsa));
    const rCompra = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("t4"), supplier_id: anaForn.id }, apCompra.id);
    check("a conta de compra também recusa", erroDe(rCompra, 422, "entry_id", "NOT_FREIGHT"), j(rCompra));
    const vFrete2 = await V.venderAction(db, ator, {
      operation_key: chave("frete2"), establishment_id: loja1.id, cash_register_id: caixa.id, customer_id: bia.id,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 5 }],
      payments: [{ kind: "dinheiro", amount: 60 }], freight_amount: 10,
    } as Dado);
    if (!vFrete2.ok) throw new Error(`venda com frete 2: ${j(vFrete2)}`);
    const frete2 = (await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_id: (vFrete2.data as Dado).id, category: "Frete de entrega" } }))!;
    const rOutraConta = await transp(k1, anaForn.id, frete2.id);
    check("a chave já usada noutra conta (outro frete pendente) recusa CONFLICT", erroDe(rOutraConta, 409, "operation_key", "CONFLICT") && (await prisma.financialEntry.findUnique({ where: { id: frete2.id } }))?.emporio_supplier_id === null, j(rOutraConta));
    await prisma.financialEntry.update({ where: { id: frete2.id }, data: { status: "paid" } });
    const rPago = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("t5"), supplier_id: anaForn.id }, frete2.id);
    check("o frete que já não está pendente recusa NOT_PENDING em entry_id", erroDe(rPago, 422, "entry_id", "NOT_PENDING"), j(rPago));
    const rSemForn = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("t6"), supplier_id: "nao-existe" }, freteEntry.id);
    check("fornecedor inexistente: 404 em supplier_id", erroDe(rSemForn, 404, "supplier_id"), j(rSemForn));
    const rSemChave = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { supplier_id: anaForn.id }, freteEntry.id);
    check("sem operation_key: 422 em operation_key", erroDe(rSemChave, 422, "operation_key"), j(rSemChave));
    const rVar = await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("t7"), supplier_id: null }, freteEntry.id);
    check("supplier_id nulo tira a transportadora", rVar.status === 200 && rVar.corpo?.data?.supplier_id === null &&
      (await prisma.financialEntry.findUnique({ where: { id: freteEntry.id } }))?.emporio_supplier_id === null, j(rVar));
    await chamar(tok, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("t8"), supplier_id: anaForn.id }, freteEntry.id);

    console.log("\nSeção 5: pares (C80)");
    const rp = await pares(emp1.id);
    const lista: Dado[] = rp.corpo?.data?.pairs ?? [];
    check("par_so_com_aberto_nos_dois_lados_e_na_empresa_escolhida: 200 e só o par da Ana, com 240 a receber e 160 a pagar",
      rp.status === 200 && lista.length === 1 && lista[0].customer.id === ana.id && lista[0].supplier.id === anaForn.id &&
        lista[0].receivable_open === 240 && lista[0].payable_open === 160 && lista[0].document === "12345678909", j(rp.corpo));
    check("Bia (sem fornecedor) e Caio (documentos diferentes) não são par, e documento vazio nunca casa (Dora e o fornecedor sem documento)",
      !lista.some((p) => [bia.id, caio.id, dora.id].includes(p.customer.id)) && !lista.some((p) => p.supplier.id === semDocForn.id));
    check("consumidor_final_nunca_vira_par: mesmo com documento igual ao de um fornecedor e título nos dois lados",
      !lista.some((p) => p.customer.id === cf.id || p.supplier.id === cfForn.id));
    const rp2 = await pares(emp2.id);
    const lista2: Dado[] = rp2.corpo?.data?.pairs ?? [];
    check("filtro de empresa nos pares: na empresa 2 só há o par da Ana com o que é da Loja 2 (17 a receber, 13 a pagar)",
      rp2.status === 200 && lista2.length === 1 && lista2[0].customer.id === ana.id && lista2[0].receivable_open === 17 && lista2[0].payable_open === 13, j(rp2.corpo));
    const dEntre = await titulosDe(caio.id, caioForn.id);
    check("documentos_diferentes_recusa_field_supplier_id: 422 DOCUMENTOS_DIFERENTES", erroDe(dEntre, 422, "supplier_id", "DOCUMENTOS_DIFERENTES"), j(dEntre));
    const dCf = await titulosDe(cf.id, cfForn.id);
    check("o consumidor final também recusa nos títulos", erroDe(dCf, 422, "supplier_id", "DOCUMENTOS_DIFERENTES"), j(dCf));
    const dDora = await titulosDe(dora.id, semDocForn.id);
    check("documento vazio na action: cliente sem documento contra fornecedor sem documento recusa nos títulos", erroDe(dDora, 422, "supplier_id", "DOCUMENTOS_DIFERENTES"), j(dDora));
    const dSem = await titulosDe(ana.id, semDocForn.id);
    check("fornecedor sem documento recusa nos títulos", erroDe(dSem, 422, "supplier_id", "DOCUMENTOS_DIFERENTES"), j(dSem));

    console.log("\nSeção 6: papéis e isolamento (C84)");
    const statusDe = async (tk: string) => (await pares(emp1.id, tk)).status;
    check("gerente_geral_e_gestor_recusam_403_dono_e_financeiro_passam",
      (await statusDe(tokGer)) === 403 && (await statusDe(tokGestor)) === 403 && (await statusDe(tok)) === 200 && (await statusDe(tokFin)) === 200);
    const gerT = await titulosDe(ana.id, anaForn.id, emp1.id, tokGer);
    check("os títulos também recusam o gerente geral, com a frase do encontro", gerT.status === 403 && /encontro de contas/.test(gerT.corpo?.error?.message ?? ""), j(gerT));
    const finT = await titulosDe(ana.id, anaForn.id, emp1.id, tokFin);
    check("o financeiro lê os títulos", finT.status === 200);
    const rTGer = await chamar(tokGer, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("tg"), supplier_id: anaForn.id }, freteEntry.id);
    const rTFin = await chamar(tokFin, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("tf"), supplier_id: anaForn.id }, freteEntry.id);
    const rTGestor = await chamar(tokGestor, R.transportadora, "POST", "emporio/payables/x/carrier", { operation_key: chave("tgt"), supplier_id: anaForn.id }, freteEntry.id);
    check("a transportadora é de quem corrige a conta: gerente geral passa, financeiro e gestor recebem 403", rTGer.status === 200 && rTFin.status === 403 && rTGestor.status === 403, j([rTGer.status, rTFin.status, rTGestor.status]));
    const outroTenant = await titulosDe(ana.id, anaForn.id, emp1.id, tokB);
    check("cliente_de_outro_tenant_404: a empresa de outra conta é 404 em company_id", erroDe(outroTenant, 404, "company_id"), j(outroTenant));
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M167" } });
    const clienteB = await prisma.emporioCustomer.create({ data: { tenant_id: tB.id, name: "Cliente B M167", document: "123.456.789-09" } });
    const fornB = await fornecedor("Fornecedor B", "12345678909", tB.id);
    const cB = await titulosDe(ana.id, fornB.id, empB.id, tokB);
    check("o cliente de outra conta é 404 em customer_id", erroDe(cB, 404, "customer_id"), j(cB));
    const fB = await titulosDe(clienteB.id, anaForn.id, empB.id, tokB);
    check("o fornecedor de outra conta é 404 em supplier_id", erroDe(fB, 404, "supplier_id"), j(fB));
    const cB2 = await titulosDe(clienteB.id, anaForn.id, emp1.id, tok);
    check("o cliente de outra conta, lido pela conta A, é 404 em customer_id", erroDe(cB2, 404, "customer_id"), j(cB2));
    const semEmpresa = await chamar(tok, R.candidatos, "GET", "emporio/finance/offsets/candidates");
    check("sem company_id: 422 em company_id", erroDe(semEmpresa, 422, "company_id"), j(semEmpresa));

    console.log("\nSeção 7: cadastro arquivado entra (C80)");
    await prisma.emporioCustomer.update({ where: { id: ana.id }, data: { archived_at: new Date() } });
    await prisma.emporioSupplier.update({ where: { id: anaForn.id }, data: { archived_at: new Date() } });
    const parArq = await pares(emp1.id);
    const titArq = await titulosDe(ana.id, anaForn.id);
    check("cadastro_arquivado_entra: com cliente e fornecedor arquivados o par continua, com 240 e 160",
      parArq.status === 200 && (parArq.corpo?.data?.pairs ?? []).length === 1 && parArq.corpo.data.pairs[0].receivable_open === 240 && parArq.corpo.data.pairs[0].payable_open === 160, j(parArq.corpo));
    check("e os títulos dos dois lados continuam (4 a receber, 3 a pagar com o frete)",
      titArq.status === 200 && titArq.corpo.data.receivables.length === 4 && titArq.corpo.data.payables.length === 3, j(titArq.corpo).slice(0, 300));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M167 (Módulo 39, Empório): os pares e os títulos do encontro passaram." : `\n❌ M167 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
