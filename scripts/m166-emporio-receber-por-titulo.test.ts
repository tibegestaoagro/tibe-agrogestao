import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M166: Módulo 39 (Empório), Entrega 4c-1b, Task 4: o A receber por título (C73 a C76).
 * Roda: `npm run test:m166`
 *
 * Seção 1: o fiado traz número da venda, emissão e rótulo (C76): venda, parcela de acordo e conta avulsa.
 * Seção 2: receber por título pela rota de lote: só a venda mais nova, parcial, acima do aberto, dois clientes.
 * Seção 3: as funções puras que montam as linhas (Review Focus 5): sem duplicar, sem sumir, o total bate com a vista por cliente.
 * Seção 4: ordenar e buscar.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M166: Módulo 39 (Empório), Entrega 4c-1b: A receber por título\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, field?: string) => r.status === status && (field === undefined || r.corpo?.error?.field === field);
let seq = 0;
const chave = (p: string) => `m166-${p}-${stamp}-${(seq += 1)}`;
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST", url: string, corpo?: unknown): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const V = await import("@/lib/actions/emporio-vendas");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Ac = await import("@/lib/actions/emporio-acordos");
  const { listarContasAReceberAction } = await import("@/lib/actions/emporio-financeiro");
  const T = await import("@/lib/emporio/titulos-a-receber");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = { lote: () => import("@/app/api/v1/emporio/settlements/route") };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M166 A ${stamp}`, document: `M166A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M166" } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M166", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M166 own", email: `m166-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const cat = await db.productCategory.create({ data: scoped({ name: `M166 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M166 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const contaR = await Cx.criarContaAction(db, ator, { name: `M166 Conta ${stamp}`, bank: "Banco M166", company_id: empresa1.id } as Dado);
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const B1 = contaR.data.id as string;
    await prisma.bankAccount.update({ where: { id: B1 }, data: { company_id: empresa1.id } });
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const reg = caixa.id as string;
    await abrirTurnoDeTeste(db, ator, loja.id);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;

    const status = async (entryId: string) => (await prisma.financialEntry.findUnique({ where: { id: entryId } }))?.status;
    const pagoPrincipal = async (entryId: string) =>
      Number((await prisma.financialPayment.aggregate({ where: { entry_id: entryId }, _sum: { amount: true } }))._sum.amount ?? 0);
    // O CPF é único por conta: o da Ana é o 12345678909, e os outros ganham um próprio.
    let cpfSeq = 0;
    const cliente = (nome: string) => {
      const document = cpfSeq === 0 ? "123.456.789-09" : `9000000${String(cpfSeq).padStart(4, "0")}`;
      cpfSeq += 1;
      return prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M166 ${nome}`, phone: "(65) 99999-1234", document } });
    };
    const fiado = async (cli: Dado, valor: number, venc = 5) => {
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: reg, customer_id: cli.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
        payments: [{ kind: "fiado", amount: valor, due_date: new Date(Date.now() + venc * DIA) }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const vendaId = (r.data as Dado).id as string;
      const entry = await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_module: "emporio", related_id: vendaId, entry_type: "income" } });
      const venda = await prisma.emporioSale.findUnique({ where: { id: vendaId } });
      return { vendaId, numero: venda?.number as number, entry: entry as NonNullable<typeof entry> };
    };
    const lote = (corpo: Dado) => chamar(tok, R.lote, "POST", "emporio/settlements", { kind: "receber", establishment_id: loja.id, ...corpo });
    // O corpo sai da MESMA função que a tela usa: se ela perder o entry_id, a Seção 2 reprova.
    const linhaPix = (entryId: string, customerId: string | null, amount: number) =>
      T.montarLinhasDeRecebimento([{ entry_id: entryId, customer_id: customerId, valor: amount }], { method: "pix", bank_account_id: B1 })[0];
    const hoje = diaBr(new Date());
    const contaAvulsa = async (descricao: string, valor: number, extra: Dado = {}) => {
      const r = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: loja.id, cost_center_id: receita, description: descricao, amount: valor, issued_on: new Date(`${hoje}T00:00:00.000Z`),
        parcelas: [{ amount: valor, due_date: new Date(`${hoje}T00:00:00.000Z`) }], ...extra,
      });
      if (!r.ok) throw new Error(`conta avulsa: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const lerFiado = async () => {
      const r = await Cx.listarFiadoAction(db, ator);
      if (!r.ok) throw new Error(`fiado: ${j(r)}`);
      return r.data;
    };

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: o fiado traz número da venda, emissão e rótulo (C76)");
    const ana = await cliente("Ana");
    const vendaAna = await fiado(ana, 100);
    const acordoCli = await cliente("Acordo");
    const vendaAc = await fiado(acordoCli, 90);
    const acordo = await Ac.fazerAcordoAction(db, ator, acordoCli.id, {
      entry_ids: [vendaAc.entry.id],
      installments: [
        { due_date: diaBr(new Date(Date.now() + 10 * DIA)), amount: 45 },
        { due_date: diaBr(new Date(Date.now() + 40 * DIA)), amount: 45 },
      ],
    });
    if (!acordo.ok) throw new Error(`acordo: ${j(acordo)}`);
    const avulsaAna = await contaAvulsa("Aluguel do silo", 200, { customer_id: ana.id, document: "NF 77" });
    let fiadoAgora = await lerFiado();
    const daAna = fiadoAgora.find((c) => c.customer_id === ana.id)?.entries ?? [];
    const eVenda = daAna.find((e) => e.entry_id === vendaAna.entry.id);
    const eAvulsa = daAna.find((e) => e.entry_id === avulsaAna);
    const parcelas = fiadoAgora.find((c) => c.customer_id === acordoCli.id)?.entries ?? [];
    check("entrada_traz_numero_da_venda_emissao_e_rotulo: a venda traz o número, a emissão de hoje e nenhum rótulo",
      eVenda?.sale_number === vendaAna.numero && eVenda?.issued_on === hoje && eVenda?.label === null, j(eVenda));
    check("a parcela de acordo traz o rótulo da parcela, sem número de venda, emitida hoje",
      parcelas.length === 2 && parcelas.every((p) => p.sale_number === null && p.issued_on === hoje) &&
        parcelas.some((p) => /^Parcela 1\/2 do acordo de /.test(p.label ?? "")) && parcelas.some((p) => /^Parcela 2\/2 do acordo de /.test(p.label ?? "")),
      j(parcelas));
    check("a conta avulsa do cliente traz a descrição como rótulo, sem número de venda",
      eAvulsa?.label === "Aluguel do silo" && eAvulsa?.sale_number === null && eAvulsa?.issued_on === hoje, j(eAvulsa));

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: receber por título pela rota de lote");
    const bia = await cliente("Bia");
    const antiga = await fiado(bia, 100, 3);
    const nova = await fiado(bia, 60, 20);
    const so = await lote({ operation_key: chave("so"), linhas: [linhaPix(nova.entry.id, bia.id, 60)] });
    check("receber_so_a_venda_mais_nova_deixa_a_antiga_intacta: 201, a nova quitou",
      so.status === 201 && (await status(nova.entry.id)) === "paid", `${so.status} ${j(so.corpo)}`);
    check("a venda mais antiga, que venceria primeiro na fila, não recebeu nada", (await status(antiga.entry.id)) === "pending" && (await pagoPrincipal(antiga.entry.id)) === 0);

    // Controle: sem o entry_id, a linha por cliente cai na fila e abate a venda mais ANTIGA. É por isso que a tela manda o título.
    const eli = await cliente("Eli");
    const eliAntiga = await fiado(eli, 100, 3);
    const eliNova = await fiado(eli, 60, 20);
    const semTitulo = await lote({ operation_key: chave("controle"), linhas: [{ customer_id: eli.id, method: "pix", amount: 60, bank_account_id: B1 }] });
    check("controle: a linha só com o cliente abate a venda mais antiga (a fila), não a nova",
      semTitulo.status === 201 && (await pagoPrincipal(eliAntiga.entry.id)) === 60 && (await pagoPrincipal(eliNova.entry.id)) === 0, `${semTitulo.status}`);

    const parc = await lote({ operation_key: chave("parcial"), linhas: [linhaPix(antiga.entry.id, bia.id, 40)] });
    check("parcial_num_titulo_deixa_parcial: 201, o título segue pendente com 40 pagos", parc.status === 201 && (await status(antiga.entry.id)) === "pending" && (await pagoPrincipal(antiga.entry.id)) === 40, `${parc.status} ${j(parc.corpo)}`);
    const restante = (await lerFiado()).find((c) => c.customer_id === bia.id)?.entries.find((e) => e.entry_id === antiga.entry.id);
    check("a leitura mostra recebido 40 e em aberto 60", restante?.paid === 40 && restante?.open === 60, j(restante));

    const acima = await lote({ operation_key: chave("acima"), linhas: [linhaPix(antiga.entry.id, bia.id, 61)] });
    check("acima_do_aberto_do_titulo_recusa_com_field: 422 no campo linhas, nada gravado", erroDe(acima, 422, "linhas") && (await pagoPrincipal(antiga.entry.id)) === 40, `${acima.status} ${j(acima.corpo)}`);

    const cadu = await cliente("Cadu");
    const duda = await cliente("Duda");
    const vc = await fiado(cadu, 50);
    const vd = await fiado(duda, 70);
    const dois = await lote({ operation_key: chave("dois"), linhas: [linhaPix(vc.entry.id, cadu.id, 50), linhaPix(vd.entry.id, duda.id, 30)] });
    check("titulos_de_dois_clientes_num_recebimento_so: 201 numa liquidação só, com as duas baixas",
      dois.status === 201 && !!dois.corpo.data?.settlement_id &&
        (await prisma.financialPayment.count({ where: { settlement_id: String(dois.corpo.data?.settlement_id) } })) === 2,
      `${dois.status} ${j(dois.corpo)}`);
    check("cada título abateu exatamente o que a sua linha disse", (await status(vc.entry.id)) === "paid" && (await pagoPrincipal(vd.entry.id)) === 30 && (await status(vd.entry.id)) === "pending");

    const semCliente = await contaAvulsa("Venda de esterco", 80, { other_name: "Fulano da Silva" });
    const semClienteRecebe = await lote({ operation_key: chave("sem"), linhas: [linhaPix(semCliente, null, 80)] });
    check("um título sem cliente também se recebe pelo entry_id", semClienteRecebe.status === 201 && (await status(semCliente)) === "paid", `${semClienteRecebe.status} ${j(semClienteRecebe.corpo)}`);

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: as linhas da tabela (funções puras)");
    const sobra1 = await contaAvulsa("Frete a receber", 150, { other_name: "Cooperativa do Vale" });
    const cleo = await cliente("Cleo");
    const avulsaCleo = await contaAvulsa("Arrendamento", 300, { customer_id: cleo.id });
    const gil = await cliente("Gil");
    const parceladas = await Rc.criarContaAReceberAction(db, ator, {
      establishment_id: loja.id, cost_center_id: receita, description: "Arrendamento parcelado", amount: 300, issued_on: new Date(`${hoje}T00:00:00.000Z`),
      customer_id: gil.id, document: "NF 9",
      parcelas: [1, 2, 3].map((n) => ({ amount: 100, due_date: new Date(Date.now() + n * 30 * DIA) })),
    });
    if (!parceladas.ok) throw new Error(`parceladas: ${j(parceladas)}`);
    const dados = await listarContasAReceberAction(db, ator, { establishment_id: loja.id });
    if (!dados.ok) throw new Error(`a receber: ${j(dados)}`);
    const manual = dados.data.manual_titles;
    const linhas = T.montarLinhasDeTitulos(dados.data.fiado, manual, hoje, null);
    const ids = linhas.map((l) => l.entry_id);
    check("conta_avulsa_do_cliente_uma_vez_e_sem_cliente_aparece: a conta de cliente vem nos dois e conta uma vez", ids.filter((i) => i === avulsaCleo).length === 1 && manual.some((m) => m.entry_id === avulsaCleo));
    check("a conta avulsa sem cliente aparece, com o nome livre do devedor", ids.includes(sobra1) && linhas.find((l) => l.entry_id === sobra1)?.cliente === "Cooperativa do Vale" && linhas.find((l) => l.entry_id === sobra1)?.customer_id === null);
    check("nenhum título repetido, e todo título aberto do fiado está lá", new Set(ids).size === ids.length &&
      dados.data.fiado.every((c) => c.entries.every((e) => ids.includes(e.entry_id))));
    const doCliente = (id: string) => linhas.filter((l) => l.customer_id === id);
    check("a linha da venda diz 'Venda nº N', e a parcela e a conta dizem o rótulo",
      linhas.find((l) => l.entry_id === vendaAna.entry.id)?.documento === `Venda nº ${vendaAna.numero}` &&
        linhas.find((l) => l.entry_id === avulsaAna)?.documento === "Aluguel do silo, NF 77" &&
        doCliente(acordoCli.id).every((l) => l.origem === "acordo" && /^Parcela \d\/2 do acordo de /.test(l.documento)));
    const docsGil = doCliente(gil.id).map((l) => l.documento);
    check("conta_parcelada_do_cliente: cada parcela tem o seu documento (Parcela N/3, descrição, NF), sem linhas idênticas",
      docsGil.length === 3 && new Set(docsGil).size === 3 &&
        [1, 2, 3].every((n) => docsGil.includes(`Parcela ${n}/3, Arrendamento parcelado, NF 9`)), j(docsGil));
    const marcados = [
      { entry_id: "e1", customer_id: "c1", valor: 60 },
      { entry_id: "e2", customer_id: null, valor: 25.5, desconto: 5, juros: 1 },
    ];
    const corpo = T.montarLinhasDeRecebimento(marcados, { method: "pix", bank_account_id: "b1", discount_reason: "Acordo" });
    check("o corpo do recebimento traz UMA linha por título, cada uma com o entry_id e o valor dele",
      corpo.length === 2 && corpo.every((l, i) => l.entry_id === marcados[i].entry_id && l.amount === marcados[i].valor) &&
        corpo[0].customer_id === "c1" && corpo[1].customer_id === undefined && corpo[1].discount === 5 && corpo[1].discount_reason === "Acordo" && corpo[1].interest === 1 &&
        corpo[0].bank_account_id === "b1" && corpo[0].discount === undefined, j(corpo));
    // Desconto: o valor da linha é dinheiro, o principal abatido é valor + desconto - encargos.
    const semEncargo = (d: number) => ({ descontoCent: d, encargosCent: 0 });
    check("aberto 100, desconto 10, valor 90 abate 100 e cabe no aberto",
      T.principalAbatido(9000, semEncargo(1000)) === 10000 && T.principalAbatido(9000, semEncargo(1000)) <= 10000);
    check("aberto 100, desconto 10, valor 100 abate 110 e passa do aberto (máximo em dinheiro 90)",
      T.principalAbatido(10000, semEncargo(1000)) === 11000 && T.principalAbatido(10000, semEncargo(1000)) > 10000 &&
        T.maximoEmDinheiro(10000, semEncargo(1000)) === 9000);
    check("encargos entram sem abater: valor 105 com juros 5 abate 100; máximo com desconto 10 e juros 5 é 95",
      T.principalAbatido(10500, { descontoCent: 0, encargosCent: 500 }) === 10000 &&
        T.maximoEmDinheiro(10000, { descontoCent: 1000, encargosCent: 500 }) === 9500);
    const somaCliente = (ver: "vencido" | "hoje" | "a_vencer" | null) =>
      T.somaEmReais([
        ...dados.data.fiado.map((c) => (ver === "vencido" ? c.overdue_amount : ver === "hoje" ? c.due_today_amount : ver === "a_vencer" ? c.upcoming_amount : c.owed)),
        ...manual
          .filter((m) => m.customer_id === null && T.montarLinhasDeTitulos([], [m], hoje, ver).length > 0)
          .map((m) => m.open),
      ]);
    for (const ver of [null, "vencido", "hoje", "a_vencer"] as const) {
      const doRecorte = T.montarLinhasDeTitulos(dados.data.fiado, manual, hoje, ver);
      check(`total_da_tabela_bate_com_a_vista_por_cliente_mais_avulsas (${ver ?? "tudo"})`, T.somaEmReais(doRecorte.map((l) => l.aberto)) === somaCliente(ver),
        `${T.somaEmReais(doRecorte.map((l) => l.aberto))} x ${somaCliente(ver)}`);
    }

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: ordenar e buscar");
    const porVenc = T.ordenarTitulos(linhas, "vencimento", "asc");
    check("o vencimento mais antigo vem primeiro", porVenc.every((l, i) => i === 0 || (porVenc[i - 1].vencimento ?? "9999") <= (l.vencimento ?? "9999")));
    const porValorDesc = T.ordenarTitulos(linhas, "aberto", "desc");
    check("em aberto decrescente", porValorDesc.every((l, i) => i === 0 || porValorDesc[i - 1].aberto >= l.aberto));
    check("ordenar não mexe na lista de entrada", linhas.map((l) => l.entry_id).join() === ids.join());
    check("a busca acha por nome, por telefone, por CPF e pelo número da venda",
      T.linhaBateComABusca(linhas.find((l) => l.entry_id === vendaAna.entry.id)!, "m166 ana") &&
        T.linhaBateComABusca(linhas.find((l) => l.entry_id === vendaAna.entry.id)!, "99999-1234") &&
        T.linhaBateComABusca(linhas.find((l) => l.entry_id === vendaAna.entry.id)!, "12345678909") &&
        T.linhaBateComABusca(linhas.find((l) => l.entry_id === vendaAna.entry.id)!, String(vendaAna.numero)) &&
        !T.linhaBateComABusca(linhas.find((l) => l.entry_id === vendaAna.entry.id)!, "zzz"));
    fiadoAgora = [];
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M166 (Módulo 39, Empório): o A receber por título passou." : `\n❌ M166 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
