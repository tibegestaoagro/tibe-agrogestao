import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M183: Módulo 39 (Empório), Documento Mestre, Entrega 7a, Task 3: a DRE de caixa (C124, C125).
 * Roda: `npm run test:m183`
 *
 * Num mês com venda em dinheiro, no PIX, no cartão (crédito no mês seguinte à venda), recebimento de fiado, compra de
 * mercadoria paga, despesas pagas (fixa, variável, sem classificação, financeira, tributária), lançamento direto de
 * receita, estorno de baixa e de cartão, mais a transferência interna com tarifa e a transferência entre empresas
 * (essas duas na data de hoje, porque a action grava sempre hoje). Prova a linha de cada valor, o mês de cada um, a
 * transferência interna fora, "Entre empresas" fora do resultado, o estorno abatendo a linha da baixa, o resultado
 * batendo com o extrato consolidado, o escopo por loja e a origem sem mapa em "Outras" com a lacuna.
 * Os movimentos que a tela só cria por fluxos longos (pagamento de despesa, compra, estorno de baixa) entram direto no
 * banco, no formato que as actions gravam; a leitura é a que está sob teste.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M183: Módulo 39 (Empório), Entrega 7a: a DRE de caixa\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m183-${p}-${stamp}-${(seq += 1)}`;
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const recusou = (r: Dado, status: number, field?: string, code?: string) =>
  r && r.ok === false && r.status === status && (field === undefined || r.field === field) && (code === undefined || r.code === code);
const linha = (v: Dado, key: string): Dado => v?.lines?.find((l: Dado) => l.key === key);
const valor = (v: Dado, key: string) => linha(v, key)?.amount;
const gapsDe = (v: Dado, key: string): Dado[] => (v?.gaps ?? []).filter((g: Dado) => g.key === key);
const arred = (n: number) => Math.round(n * 100) / 100;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cli = await import("@/lib/actions/emporio-clientes");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const K = await import("@/lib/actions/emporio-cartoes");
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const Fin = await import("@/lib/actions/emporio-financeiro");
  const Ee = await import("@/lib/actions/emporio-entre-empresas");
  const Dre = await import("@/lib/actions/emporio-dre");
  const DreLib = await import("@/lib/emporio/dre");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash("SenhaForte#2026", 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const mAtual = M.textoDoMes(atual);
    const m1 = M.textoDoMes(M.somarMeses(atual, -1));
    const m2 = M.textoDoMes(M.somarMeses(atual, -2));
    const m3 = M.textoDoMes(M.somarMeses(atual, -3));
    const ultimo = (txt: string) => {
      const mm = M.lerMes(txt) as { ano: number; mes: number };
      return `${txt}-${String(M.diasNoMes(mm)).padStart(2, "0")}`;
    };

    const t = await prisma.tenant.create({
      data: { name: `M183 ${stamp}`, document: `M183${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa A M183" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa B M183" } });
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M183 ${suf}`, email: `m183-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser("own", "OWNER", papelDeFixture("OWNER"));
    const gestorRow = await mkUser("gestor", "OPERADOR", { emporio_role: "gestor", emporio_only: true });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const gestor = { id: gestorRow.id as string, role: "OPERADOR" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkLoja = async (nome: string, empresa: string) => {
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa } as Dado);
      if (!l.ok) throw new Error(`loja ${nome}: ${j(l)}`);
      const c = await Cx.criarContaAction(db, dono, { name: `Conta ${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      const px = await Cx.definirContaPixAction(db, dono, l.data.id, { bank_account_id: c.data.id });
      if (!px.ok) throw new Error(`pix: ${j(px)}`);
      return { loja: l.data.id as string, conta: c.data.id as string };
    };
    const A1 = await mkLoja("Loja A1", empA.id);
    const A2 = await mkLoja("Loja A2", empA.id);
    const B1 = await mkLoja("Loja B1", empB.id);
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorRow.id, establishment_id: A2.loja } });

    const cat = await db.productCategory.create({ data: scoped({ name: "M183 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M183 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    for (const x of [A1, A2, B1]) {
      const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: x.loja, presentation_id: pres.data.id, price: 10 });
      if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
      const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: x.loja, emporio_product_id: prod.data.id, sealed: [], loose_qty: 5000, unit_cost: 6 });
      if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    }
    const turnoA1 = await abrirTurnoDeTeste(db, dono, A1.loja);
    const turnoA2 = await abrirTurnoDeTeste(db, dono, A2.loja);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const cliente = (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M183 cliente", phone: "(65) 99999-4321" } })) as Dado;

    // Cartão à vista na loja A1, caindo na conta da loja.
    const adq = await K.criarAdquirenteAction(db, dono, { name: `M183 adq ${stamp}` });
    if (!adq.ok) throw new Error(`adquirente: ${j(adq)}`);
    const taxa = await K.criarTaxaAction(db, dono, {
      establishment_id: A1.loja, acquirer_id: adq.data.id, brand: "qualquer", kind: "credito_vista", installments_from: 1, installments_to: 1,
      fee_pct: 5, days: 1, bank_account_id: A1.conta, valid_from: meioDia("2020-01-01"),
    });
    if (!taxa.ok) throw new Error(`taxa: ${j(taxa)}`);

    const vender = async (x: { loja: string; conta: string }, turno: Dado, o: { qtd: number; kind: "dinheiro" | "pix" | "fiado" | "cartao"; dia: string }) => {
      const total = o.qtd * 10;
      const pagamento =
        o.kind === "dinheiro" ? { kind: "dinheiro", amount: total }
        : o.kind === "pix" ? { kind: "pix", amount: total, bank_account_id: x.conta }
        : o.kind === "fiado" ? { kind: "fiado", amount: total }
        : { kind: "credito_vista", amount: total, acquirer_id: adq.data.id, brand: "visa_master" };
      const r = await Vd.venderAction(db, dono, {
        operation_key: chave("venda"), establishment_id: x.loja, cash_register_id: turno.cash_register_id,
        customer_id: o.kind === "fiado" ? cliente.id : consumidor,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: o.qtd }],
        payments: [pagamento],
        sold_at: meioDia(o.dia),
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparo (${o.kind}): ${j(r)}`);
      return r.data as Dado;
    };

    // Centros e classificações.
    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const raizR = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "receita" } })).id as string;
    const mkCentro = async (nome: string, pai: string) => {
      const c = await Cus.criarCentroAction(db, dono, { name: nome, parent_id: pai });
      if (!c.ok) throw new Error(`centro ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const classificar = async (id: string, o: Dado) => {
      const r = await Cus.classificarCentroAction(db, dono, id, { valid_from: "2020-01-01", ...o });
      if (!r.ok) throw new Error(`classificar: ${j(r)}`);
    };
    const cAluguel = await mkCentro("Aluguel", raizD);
    const cVar = await mkCentro("Comissão", raizD);
    const cFin = await mkCentro("Juros bancários", raizD);
    const cTrib = await mkCentro("IRPJ", raizD);
    const cRec = await mkCentro("Aluguel de espaço", raizR);
    await classificar(cAluguel, { behavior: "fixo", nature: "operacional" });
    await classificar(cVar, { behavior: "variavel", nature: "operacional" });
    await classificar(cFin, { behavior: "variavel", nature: "financeira" });
    await classificar(cTrib, { behavior: "fixo", nature: "tributaria_resultado" });
    const sistema = async (k: string) => (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, k as Parameters<typeof E.idDoCentroDeSistema>[1]))) as string;
    const nMercadorias = await sistema("mercadorias");
    const nAClassificar = await sistema("a_classificar");

    /** Um título já pago e o movimento que a baixa gerou, no formato das actions. */
    const baixar = async (o: {
      centro: string; valor: number; dia: string; conta: string; origem: string; tipo?: "expense" | "income"; loja?: string | null; empresa?: string | null;
      estornoDe?: Dado; sale_id?: string | null;
    }) => {
      const tipo = o.tipo ?? "expense";
      const entry = o.estornoDe
        ? o.estornoDe.entry
        : ((await P.financialEntry.create({
            data: {
              tenant_id: t.id, entry_type: tipo, amount: o.valor, related_module: "emporio", due_date: diaUtc(o.dia), status: "paid",
              establishment_id: o.loja === undefined ? A1.loja : o.loja, emporio_company_id: o.empresa ?? null, emporio_cost_center_id: o.centro,
              emporio_manual_description: `M183 ${o.origem}`,
            },
          })) as Dado);
      const fp = (await P.financialPayment.create({
        data: {
          tenant_id: t.id, entry_id: entry.id, amount: o.estornoDe ? -o.valor : o.valor, paid_at: meioDia(o.dia),
          ...(o.estornoDe ? { reverses_payment_id: o.estornoDe.fp.id } : {}),
        },
      })) as Dado;
      const entrada = (tipo === "income") !== !!o.estornoDe;
      const mv = (await P.cashMovement.create({
        data: {
          tenant_id: t.id, bank_account_id: o.conta, direction: entrada ? "entrada" : "saida", amount: o.valor, origin: o.origem, occurred_at: meioDia(o.dia),
          financial_payment_id: fp.id, sale_id: o.sale_id ?? null, ...(o.estornoDe ? { reverses_movement_id: o.estornoDe.mv.id } : {}),
        },
      })) as Dado;
      return { entry, fp, mv };
    };

    // ------------------------------------------------------------------ os fatos de m1 (empresa A)
    // Vendas: dinheiro e PIX da A1, dinheiro da A2, cartão da A1 vendido em m2 e creditado em m1, fiado da A1.
    await vender(A1, turnoA1, { qtd: 10, kind: "dinheiro", dia: `${m1}-10` }); // 100
    await vender(A1, turnoA1, { qtd: 5, kind: "pix", dia: `${m1}-11` }); // 50
    await vender(A2, turnoA2, { qtd: 3, kind: "dinheiro", dia: `${m1}-12` }); // 30
    const vCartao = await vender(A1, turnoA1, { qtd: 20, kind: "cartao", dia: `${m2}-28` }); // 200 bruto, 190 liquido, cai em m1
    const parcelas = (await P.cardReceivable.findMany({ where: { sale_id: vCartao.id } })) as Dado[];
    if (parcelas.length !== 1) throw new Error(`esperava 1 parcela, vieram ${parcelas.length}`);
    await P.cardReceivable.update({
      where: { id: parcelas[0].id },
      data: { expected_on: diaUtc(`${m1}-05`), effective_on: diaUtc(`${m1}-05`), net_amount: 190, effective_net: 190, fee_amount: 10 },
    });
    const vFiado = await vender(A1, turnoA1, { qtd: 8, kind: "fiado", dia: `${m1}-12` }); // 80, sem dinheiro até o recebimento
    const tituloFiado = (await P.financialEntry.findFirstOrThrow({ where: { tenant_id: t.id, related_id: vFiado.id, entry_type: "income" } })) as Dado;
    const rec = await Cx.receberFiadoAction(db, dono, {
      operation_key: chave("rec"), establishment_id: A1.loja, customer_id: cliente.id, kind: "pix", bank_account_id: A1.conta, amount: Number(tituloFiado.amount),
      // O último dia de m1: está sempre dentro da janela de 31 dias da baixa (um dia fixo sai dela no fim do mês).
      entry_id: tituloFiado.id, received_on: ultimo(m1),
    } as Dado);
    if (!rec.ok) throw new Error(`recebimento do fiado: ${j(rec)}`);

    // Estorno do cartão (saída da conta ligada à parcela e à venda).
    await P.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: A1.conta, direction: "saida", amount: 20, origin: "estorno_cartao", occurred_at: meioDia(`${m1}-22`), sale_id: vCartao.id, card_receivable_id: parcelas[0].id },
    });
    // Lançamento direto de receita (outras entradas).
    await baixar({ centro: cRec, valor: 60, dia: `${m1}-14`, conta: A1.conta, origem: "lancamento_direto", tipo: "income" });
    // Saídas pagas.
    await baixar({ centro: nMercadorias, valor: 300, dia: `${m1}-15`, conta: A1.conta, origem: "pagamento_compra" });
    await baixar({ centro: cAluguel, valor: 120, dia: `${m1}-16`, conta: A1.conta, origem: "pagamento_despesa" });
    const variavel = await baixar({ centro: cVar, valor: 40, dia: `${m1}-17`, conta: A1.conta, origem: "pagamento_despesa" });
    await baixar({ centro: nAClassificar, valor: 25, dia: `${m1}-18`, conta: A1.conta, origem: "pagamento_despesa" });
    await baixar({ centro: cFin, valor: 30, dia: `${m1}-19`, conta: A1.conta, origem: "pagamento_despesa" });
    await baixar({ centro: cTrib, valor: 15, dia: `${m1}-21`, conta: A1.conta, origem: "pagamento_despesa" });
    // Despesa fixa sem loja, da empresa (entra só na empresa e na consolidada).
    await baixar({ centro: cAluguel, valor: 11, dia: `${m1}-23`, conta: A1.conta, origem: "pagamento_despesa", loja: null, empresa: empA.id });
    // O estorno parcial (10) da despesa variável: abate a linha da baixa estornada.
    await baixar({ centro: cVar, valor: 10, dia: `${m1}-25`, conta: A1.conta, origem: "estorno_baixa", estornoDe: variavel });
    // Implantação de saldo em m3, na conta A2: não é fluxo, fica fora (e o extrato a conta como entrada).
    await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: A2.conta, direction: "entrada", amount: 10000, origin: "implantacao", occurred_at: meioDia(`${m3}-02`) } });
    // Conferência de caixa com falta de 7 na gaveta da A1 (outras saídas).
    await P.cashMovement.create({ data: { tenant_id: t.id, establishment_id: A1.loja, direction: "saida", amount: 7, origin: "conferencia", occurred_at: meioDia(`${m1}-26`) } });

    // Hoje: transferência interna A2 -> A1 (com tarifa de 3,5) e entre empresas A2 -> B1 (500).
    const tInterna = await Cx.transferirCaixaAction(db, dono, {
      operation_key: chave("interna"), from: { bank_account_id: A2.conta }, to: { bank_account_id: A1.conta }, amount: 100, fee_amount: 3.5, fee_establishment_id: A1.loja,
    });
    if (!tInterna.ok) throw new Error(`transferência interna: ${j(tInterna)}`);
    const tEntre = await Ee.transferirEntreEmpresasAction(db, dono, {
      operation_key: chave("entre"), from_bank_account_id: A2.conta, to_bank_account_id: B1.conta, amount: 500, obrigacao_de_devolver: false,
    });
    if (!tEntre.ok) throw new Error(`transferência entre empresas: ${j(tEntre)}`);

    const dreDe = (scope: string, id: string | undefined, from: string, to = from, ator: Dado = dono) =>
      Dre.lerDreAction(db, ator, { scope, id, from, to, regime: "caixa" });
    const dreOk = async (scope: string, id: string | undefined, from: string, to = from) => {
      const r = await dreDe(scope, id, from, to);
      if (!r.ok) throw new Error(`DRE de caixa ${scope}: ${j(r)}`);
      return r.data as Dado;
    };

    // ------------------------------------------------------------------ seção 1: cada valor na linha e no mês certos
    console.log("Seção 1: a linha de cada valor, no mês do dinheiro (empresa A, m1)");
    const a1 = await dreOk("empresa", empA.id, m1);
    check("o regime vem como caixa e sem CMV nem deduções", a1.regime === "caixa" && !linha(a1, "cmv") && !linha(a1, "deducoes"), j(a1.lines.map((l: Dado) => l.key)));
    check("as linhas, na ordem da C124 (mais Outras saídas e Entre empresas)", j(a1.lines.map((l: Dado) => l.key)) === j([
      "entradas_vendas", "recebimentos_prazo", "outras_entradas", "pagamento_mercadorias", "despesas_variaveis_pagas", "despesas_fixas_pagas",
      "sem_classificacao", "financeiras", "tributos", "outras_saidas", "resultado_caixa", "entre_empresas",
    ]), j(a1.lines.map((l: Dado) => l.key)));
    // dinheiro 100 + PIX 50 + dinheiro da A2 30 + cartão creditado em m1 190 - estorno do cartão 20
    check("entradas de vendas 350: dinheiro, PIX, cartão no mês do crédito e o estorno do cartão com sinal trocado", valor(a1, "entradas_vendas") === 350, String(valor(a1, "entradas_vendas")));
    check("recebimento de fiado (80) é 'vendas a prazo', na data da baixa", valor(a1, "recebimentos_prazo") === 80, String(valor(a1, "recebimentos_prazo")));
    check("lançamento direto de receita (60) vai para outras entradas", valor(a1, "outras_entradas") === 60, String(valor(a1, "outras_entradas")));
    check("compra de mercadoria paga (300) tem a sua linha", valor(a1, "pagamento_mercadorias") === 300, String(valor(a1, "pagamento_mercadorias")));
    check("despesa variável paga 40 menos o estorno de 10: 30", valor(a1, "despesas_variaveis_pagas") === 30, String(valor(a1, "despesas_variaveis_pagas")));
    check("despesas fixas pagas 131 (120 da loja e 11 sem loja)", valor(a1, "despesas_fixas_pagas") === 131, String(valor(a1, "despesas_fixas_pagas")));
    check("'A classificar' pago (25) cai em sem classificação, com a lacuna", valor(a1, "sem_classificacao") === 25 && gapsDe(a1, "sem_classificacao").length === 1 && gapsDe(a1, "sem_classificacao")[0].count === 1, j(a1.gaps));
    check("natureza financeira (30) e tributária (15) nas suas linhas", valor(a1, "financeiras") === 30 && valor(a1, "tributos") === 15, j([valor(a1, "financeiras"), valor(a1, "tributos")]));
    check("a falta de conferência (7) vai para outras saídas, sem lacuna de origem", valor(a1, "outras_saidas") === 7 && gapsDe(a1, "origem_nao_mapeada").length === 0, j([valor(a1, "outras_saidas"), a1.gaps]));
    const entradas = 350 + 80 + 60;
    const saidas = 300 + 30 + 131 + 25 + 30 + 15 + 7;
    check("resultado de caixa = entradas menos saídas (-48)", valor(a1, "resultado_caixa") === entradas - saidas && entradas - saidas === -48, String(valor(a1, "resultado_caixa")));
    check("percentuais sobre o total das entradas (490)", linha(a1, "entradas_vendas").pct === arred((350 / entradas) * 100) && linha(a1, "pagamento_mercadorias").pct === arred((300 / entradas) * 100) && linha(a1, "resultado_caixa").pct === arred((-48 / entradas) * 100), j(a1.lines.map((l: Dado) => [l.key, l.pct])));
    check("markup nulo em caixa", a1.markup.factor === null && a1.markup.pct === null, j(a1.markup));
    check("a implantação de saldo e as saídas de sangria não aparecem: o resultado não tem 10.000", Math.abs(valor(a1, "resultado_caixa")) < 1000);

    console.log("\nSeção 2: o mês certo (cartão vendido em m2, creditado em m1)");
    const a2 = await dreOk("empresa", empA.id, m2);
    check("em m2 (mês da venda no cartão) não há entrada de cartão nem nada", valor(a2, "entradas_vendas") === 0 && valor(a2, "resultado_caixa") === 0, j(a2.lines.map((l: Dado) => [l.key, l.amount])));
    const a3 = await dreOk("empresa", empA.id, m3);
    check("m3 só tem a implantação de saldo (10.000), e ela fica fora do resultado", valor(a3, "resultado_caixa") === 0 && valor(a3, "outras_entradas") === 0, j(a3.lines.map((l: Dado) => [l.key, l.amount])));
    const periodo = await dreOk("empresa", empA.id, m3, mAtual);
    check("o período m3 a mês atual soma os meses (entradas de vendas 350)", valor(periodo, "entradas_vendas") === 350, String(valor(periodo, "entradas_vendas")));

    // ------------------------------------------------------------------ seção 3: transferências
    console.log("\nSeção 3: transferência interna fora; entre empresas fora do resultado (mês atual)");
    const aHoje = await dreOk("empresa", empA.id, mAtual);
    check("a transferência interna A2 para A1 não aparece em nenhuma linha de entrada", valor(aHoje, "entradas_vendas") === 0 && valor(aHoje, "outras_entradas") === 0 && valor(aHoje, "recebimentos_prazo") === 0, j(aHoje.lines.map((l: Dado) => [l.key, l.amount])));
    check("a tarifa da transferência (3,5) cai em financeiras pela chave de tarifas bancárias", valor(aHoje, "financeiras") === 3.5, String(valor(aHoje, "financeiras")));
    check("o resultado de caixa do mês atual é a tarifa (-3,5): a transferência entre empresas fica fora", valor(aHoje, "resultado_caixa") === -3.5, String(valor(aHoje, "resultado_caixa")));
    check("a linha 'entre_empresas' da empresa A mostra a saída de 500, fora do resultado", valor(aHoje, "entre_empresas") === -500, String(valor(aHoje, "entre_empresas")));
    const bHoje = await dreOk("empresa", empB.id, mAtual);
    check("na empresa B a mesma transferência é +500 em 'entre_empresas', e o resultado de B é 0", valor(bHoje, "entre_empresas") === 500 && valor(bHoje, "resultado_caixa") === 0, j(bHoje.lines.map((l: Dado) => [l.key, l.amount])));
    const todasHoje = await dreOk("consolidada", undefined, mAtual);
    check("na consolidada as duas pontas se anulam em 'entre_empresas'", valor(todasHoje, "entre_empresas") === 0 && valor(todasHoje, "resultado_caixa") === -3.5, j(todasHoje.lines.map((l: Dado) => [l.key, l.amount])));

    // ------------------------------------------------------------------ seção 4: bate com o extrato
    console.log("\nSeção 4: o resultado bate com as entradas menos as saídas externas do extrato");
    const lugaresA = [
      { kind: "conta" as const, id: A1.conta }, { kind: "conta" as const, id: A2.conta },
      { kind: "gaveta" as const, id: A1.loja }, { kind: "gaveta" as const, id: A2.loja },
    ];
    const extrato = async (mes: string) => {
      const r = await Fin.lerExtratoConsolidadoAction(db, dono, { lugares: lugaresA, de: diaUtc(`${mes}-01`), ate: diaUtc(ultimo(mes)) });
      if (!r.ok) throw new Error(`extrato ${mes}: ${j(r)}`);
      return r.data as Dado;
    };
    const ex1 = await extrato(m1);
    check("m1: resultado de caixa = entradas externas - saídas externas do extrato", arred(ex1.totals.inflow_external - ex1.totals.outflow_external) === valor(a1, "resultado_caixa"), j([ex1.totals, valor(a1, "resultado_caixa")]));
    const exHoje = await extrato(mAtual);
    check("mês atual: o extrato - a transferência entre empresas (-500) = resultado de caixa", arred(exHoje.totals.inflow_external - exHoje.totals.outflow_external + 500) === valor(aHoje, "resultado_caixa"), j([exHoje.totals, valor(aHoje, "resultado_caixa")]));
    const ex3 = await extrato(m3);
    check("m3: o extrato conta a implantação (10.000) como entrada, e a DRE de caixa não", ex3.totals.inflow_external === 10000 && valor(a3, "resultado_caixa") === 0, j(ex3.totals));

    // ------------------------------------------------------------------ seção 5: escopo
    console.log("\nSeção 5: escopo por loja e permissão");
    const lA1 = await dreOk("loja", A1.loja, m1);
    const lA2 = await dreOk("loja", A2.loja, m1);
    check("loja A1: dinheiro 100 + PIX 50 + cartão 190 - estorno 20 = 320 (a loja do PIX e do cartão vem da venda)", valor(lA1, "entradas_vendas") === 320, String(valor(lA1, "entradas_vendas")));
    check("loja A2: dinheiro 30", valor(lA2, "entradas_vendas") === 30, String(valor(lA2, "entradas_vendas")));
    check("o pago sem loja (11) entra na empresa e não entra em nenhuma loja", valor(lA1, "despesas_fixas_pagas") === 120 && valor(lA2, "despesas_fixas_pagas") === 0, j([valor(lA1, "despesas_fixas_pagas"), valor(lA2, "despesas_fixas_pagas")]));
    const todas = await dreOk("consolidada", undefined, m1);
    check("a consolidada de m1 é a da empresa A (a empresa B não tem caixa em m1)", valor(todas, "resultado_caixa") === -48 && valor(todas, "entradas_vendas") === 350, j(todas.lines.map((l: Dado) => [l.key, l.amount])));
    const gA2 = await dreDe("loja", A2.loja, m1, m1, gestor);
    check("o gestor da A2 lê a DRE de caixa da A2", gA2.ok && valor(gA2.data, "entradas_vendas") === 30, j(gA2));
    check("o gestor da A2 não lê a loja A1 (404 no campo id)", recusou(await dreDe("loja", A1.loja, m1, m1, gestor), 404, "id"));
    check("o gestor da A2 não lê a empresa nem a consolidada (403 no campo scope)", recusou(await dreDe("empresa", empA.id, m1, m1, gestor), 403, "scope") && recusou(await dreDe("consolidada", undefined, m1, m1, gestor), 403, "scope"));
    check("regime inválido segue recusado no campo regime", recusou(await Dre.lerDreAction(db, dono, { scope: "empresa", id: empA.id, from: m1, to: m1, regime: "outro" }), 422, "regime"));

    // ------------------------------------------------------------------ seção 6: origem
    console.log("\nSeção 6: a origem das linhas de caixa");
    const origem = (line: string, extra: Dado = {}, scope = "empresa", id: string | undefined = empA.id, mes = m1) =>
      Dre.lerOrigemDaLinhaDaDreAction(db, dono, { scope, id, from: mes, to: mes, regime: "caixa", line, ...extra });
    const oV = await origem("entradas_vendas");
    check("entradas de vendas: 5 itens (3 vendas à vista, 1 cartão, 1 estorno) somando 350", oV.ok && oV.data.items.length === 5 && arred(oV.data.items.reduce((s: number, i: Dado) => s + i.amount, 0)) === 350, j(oV.ok ? oV.data.items.map((i: Dado) => [i.kind, i.amount]) : oV));
    check("os itens de venda levam o link da venda", oV.ok && oV.data.items.filter((i: Dado) => i.href?.startsWith("/emporio/vendas/")).length >= 4, j(oV.ok ? oV.data.items.map((i: Dado) => i.href) : oV));
    const oVar = await origem("despesas_variaveis_pagas", { cost_center_id: cVar });
    check("despesa variável paga: dois itens (40 e o estorno -10) com o link do lançamento", oVar.ok && oVar.data.items.length === 2 && arred(oVar.data.items.reduce((s: number, i: Dado) => s + i.amount, 0)) === 30 && oVar.data.items.every((i: Dado) => i.href?.startsWith("/emporio/financeiro/lancamentos/")), j(oVar));
    const oEe = await origem("entre_empresas", {}, "empresa", empA.id, mAtual);
    check("entre empresas: um item de -500", oEe.ok && oEe.data.items.length === 1 && oEe.data.items[0].amount === -500, j(oEe));
    check("linha calculada (resultado de caixa) não tem origem", recusou(await origem("resultado_caixa"), 422, "line"));
    check("linha de competência não vale no regime de caixa", recusou(await origem("valor_bruto"), 422, "line"));

    // ------------------------------------------------------------------ seção 7: origem sem mapa
    console.log("\nSeção 7: origem sem mapa vai para 'Outras' com a lacuna");
    const sem = DreLib.linhaDeCaixaDaOrigem("origem_nova_do_futuro", "saida", null);
    check("a função de mapa manda a origem desconhecida (saída) para outras saídas, marcada", sem.linha === "outras_saidas" && sem.naoMapeada === true, j(sem));
    const semE = DreLib.linhaDeCaixaDaOrigem("origem_nova_do_futuro", "entrada", null);
    check("e a de entrada para outras entradas", semE.linha === "outras_entradas" && semE.naoMapeada === true, j(semE));
    const fato = (o: Partial<Dado>): Dado => ({
      id: "x", kind: "movimento", data: `${m1}-10`, mes: m1, company_id: empA.id, establishment_id: null, origem: "venda", linha: "entradas_vendas", cent: 100000,
      centro_id: null, centro: "", centro_pai: null, descricao: "x", sale_id: null, entry_id: null, nao_mapeada: false, ...o,
    });
    const pura = DreLib.montarLinhasDeCaixa(
      [fato({}), fato({ id: "y", origem: "origem_nova_do_futuro", linha: "outras_saidas", cent: -25000, nao_mapeada: true })],
      { scope: "empresa", from: m1, to: m1, regime: "caixa", deducoes: [] },
    ) as Dado;
    check("a linha Outras saídas mostra 250 e o resultado é 750", valor(pura, "outras_saidas") === 250 && valor(pura, "resultado_caixa") === 750, j(pura.lines.map((l: Dado) => [l.key, l.amount])));
    const gp = gapsDe(pura, "origem_nao_mapeada");
    check("a lacuna origem_nao_mapeada nomeia a origem, com contagem e total", gp.length === 1 && gp[0].message === "origem não mapeada: origem_nova_do_futuro" && gp[0].count === 1 && gp[0].total === 250, j(gp));
    const vazia = DreLib.montarLinhasDeCaixa([], { scope: "empresa", from: m1, to: m1, regime: "caixa", deducoes: [] }) as Dado;
    check("sem nenhuma entrada, o percentual é nulo (não zero)", linha(vazia, "entradas_vendas").pct === null && valor(vazia, "resultado_caixa") === 0, j(vazia.lines.map((l: Dado) => [l.key, l.amount, l.pct])));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M183 (Módulo 39, Empório): a DRE de caixa passou." : `\n❌ M183 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
