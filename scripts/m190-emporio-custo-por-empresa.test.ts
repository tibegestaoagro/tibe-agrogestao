/**
 * M190: Módulo 39 (Empório), Documento Mestre, Entrega 7d: o custo médio por empresa (C141 a C145).
 * Roda: `npm run test:m190`
 *
 * Task 1: a parte pura (`custoMedioDaEmpresa`) e a chave `cost_scope` na coluna. A Task 2 acrescenta, abaixo, a
 * parte com banco (que chama `exigirBancoLocal()` só onde tocar o banco).
 */

import "./_env-local";
import { custoMedio, custoMedioDaEmpresa } from "@/lib/emporio/custo-medio";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}
const perto = (a: number | null, b: number, eps = 1e-9) => a !== null && Math.abs(a - b) < eps;

console.log("🔒 M190: Módulo 39 (Empório), Entrega 7d: o custo médio por empresa\n");

const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const em = (min: number) => new Date(T0 + min * 60_000);
type Mov = Parameters<typeof custoMedioDaEmpresa>[0][number];
type Transf = Parameters<typeof custoMedioDaEmpresa>[1];
let n = 0;
function mov(loja: string | null, tipo: string, quantity: number, min: number, extra: Partial<Mov> = {}): Mov {
  n += 1;
  return {
    movement_type: tipo,
    quantity,
    unit_cost: null,
    occurred_at: em(min),
    created_at: em(min + n / 1000),
    establishment_id: loja,
    transfer_id: null,
    ...extra,
  };
}
const SEM: Transf = new Map();

async function puras() {
  console.log("Propriedade: uma loja só, sem transferência, é igual a custoMedio");
  const seqs: Mov[][] = [
    [mov("A", "compra", 10, 1, { unit_cost: 10 }), mov("A", "venda", 4, 2), mov("A", "compra", 6, 3, { unit_cost: 20 })],
    [mov("A", "compra", 5, 1, { unit_cost: 8 }), mov("A", "perda", 2, 2), mov("A", "venda", 3, 3), mov("A", "compra", 4, 4)],
    [
      mov("A", "compra", 10, 1, { unit_cost: 10 }),
      mov("A", "ajuste", 0, 2, { previous_balance: 10, corrected_balance: 7 }),
      mov("A", "venda", 7, 3),
      mov("A", "compra", 2, 4, { unit_cost: 30 }),
    ],
  ];
  seqs.forEach((s, i) => {
    const a = custoMedio(s.map((m) => ({ ...m })));
    const b = custoMedioDaEmpresa(s.map((m) => ({ ...m })), SEM);
    check(`sequência ${i + 1}`, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} x ${JSON.stringify(b)}`);
  });

  console.log("\nA03: duas lojas, compras a 10 e 20, custo 15");
  {
    const r = custoMedioDaEmpresa([mov("MOC", "compra", 10, 1, { unit_cost: 10 }), mov("BLOCO", "compra", 10, 2, { unit_cost: 20 })], SEM);
    check("custo 15 e saldo 20", perto(r.custo_medio, 15) && r.saldo === 20, JSON.stringify(r));
  }

  console.log("\nFoco 2: trânsito conta na empresa");
  {
    const t: Transf = new Map([["T1", { interna: true, final: false, received_at: null }]]);
    const r = custoMedioDaEmpresa(
      [
        mov("MOC", "compra", 10, 1, { unit_cost: 10 }),
        mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T1", unit_cost: 10 }),
        mov("BLOCO", "compra", 5, 3, { unit_cost: 40 }),
      ],
      t,
    );
    check("custo 20, não 25", perto(r.custo_medio, 20), String(r.custo_medio));
    check("saldo 15 (5 em trânsito contam)", r.saldo === 15, String(r.saldo));
  }

  console.log("\nFoco 3: perda no caminho (enviados 5, recebidos 3)");
  {
    const movs = [
      mov("MOC", "compra", 10, 1, { unit_cost: 10 }),
      mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T1", unit_cost: 10 }),
      mov("BLOCO", "transferencia_entrada", 3, 10, { transfer_id: "T1", unit_cost: 10 }),
    ];
    const emTransito: Transf = new Map([["T1", { interna: true, final: false, received_at: null }]]);
    const final: Transf = new Map([["T1", { interna: true, final: true, received_at: em(10) }]]);
    const antes = custoMedioDaEmpresa(movs, emTransito);
    const depois = custoMedioDaEmpresa(movs, final);
    check("antes do recebimento: saldo 10", antes.saldo === 10, String(antes.saldo));
    check("recebida: saldo 8 (cai 2 no received_at)", depois.saldo === 8, String(depois.saldo));
    check("o custo não muda", perto(depois.custo_medio, 10), String(depois.custo_medio));
    const noEnvio = custoMedioDaEmpresa(
      [...movs, mov("MOC", "venda", 1, 5)],
      new Map([["T1", { interna: true, final: true, received_at: em(10) }]]),
    );
    check("venda no meio do trânsito e perda no recebimento: saldo final 7", noEnvio.saldo === 7, String(noEnvio.saldo));
  }

  console.log("\nFoco 3 (instante): a perda cai no received_at, não no envio");
  {
    const t: Transf = new Map([["T3", { interna: true, final: true, received_at: em(10) }]]);
    const r = custoMedioDaEmpresa(
      [
        mov("MOC", "compra", 10, 0, { unit_cost: 10 }),
        mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T3", unit_cost: 10 }),
        mov("BLOCO", "compra", 5, 5, { unit_cost: 40 }),
        mov("BLOCO", "transferencia_entrada", 3, 10, { transfer_id: "T3", unit_cost: 10 }),
      ],
      t,
    );
    // compra de 5 a 40 sobre saldo 10 (o trânsito conta): 20; a perda de 2 só sai depois: saldo 13.
    // Com a perda no envio, a compra pesaria sobre saldo 8 e o custo seria 280/13 (cerca de 21,54).
    check("custo 20 e saldo 13", perto(r.custo_medio, 20) && r.saldo === 13, JSON.stringify(r));
  }

  console.log("\nTransferência com outra empresa");
  {
    const t: Transf = new Map([["T9", { interna: false, final: true, received_at: em(10) }]]);
    const r = custoMedioDaEmpresa(
      [
        mov("X", "compra", 10, 1, { unit_cost: 10 }),
        mov("X", "transferencia_saida", 4, 2, { transfer_id: "T9", unit_cost: 10 }),
        mov("X", "transferencia_entrada", 4, 10, { transfer_id: "T9", unit_cost: 30 }),
      ],
      t,
    );
    // saída reduz 4 (saldo 6), entrada soma 4 a 30: (6*10 + 4*30) / 10 = 18
    check("entrada pelo unit_cost mexe no custo e a saída reduz o saldo", perto(r.custo_medio, 18) && r.saldo === 10, JSON.stringify(r));
  }

  console.log("\nEstorno nao_enviada de transferência interna");
  {
    const t: Transf = new Map([["T2", { interna: true, final: true, received_at: em(10) }]]);
    const movs = [
      mov("MOC", "compra", 10, 1, { unit_cost: 10 }),
      mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T2", unit_cost: 10 }),
      mov("BLOCO", "transferencia_entrada", 3, 10, { transfer_id: "T2", unit_cost: 10 }),
      mov("MOC", "transferencia_entrada", 2, 10, { transfer_id: "T2", unit_cost: 10 }),
    ];
    const r = custoMedioDaEmpresa(movs, t);
    check("não mexe em nada: saldo 10, custo 10, sem perdido", r.saldo === 10 && perto(r.custo_medio, 10), JSON.stringify(r));
  }

  console.log("\nultima_compra_custo");
  {
    const r = custoMedioDaEmpresa(
      [mov("A", "compra", 1, 1, { unit_cost: 10 }), mov("B", "compra", 1, 5, { unit_cost: 25 }), mov("A", "compra", 1, 3, { unit_cost: 12 })],
      SEM,
    );
    check("a compra mais recente de qualquer loja", r.ultima_compra_custo === 25, String(r.ultima_compra_custo));
  }

  console.log("\nCancelada não conta");
  {
    const r = custoMedioDaEmpresa(
      [mov("A", "compra", 10, 1, { unit_cost: 10 }), mov("B", "compra", 10, 2, { unit_cost: 50, canceled_at: em(3) })],
      SEM,
    );
    check("custo 10, saldo 10", perto(r.custo_medio, 10) && r.saldo === 10, JSON.stringify(r));
  }
}

async function chave() {
  // A coluna e a CHECK existem no banco local (a migração foi aplicada).
  const { exigirBancoLocal } = await import("./_banco-local");
  exigirBancoLocal();
  const { prisma } = await import("@/lib/prisma");
  console.log("\nA chave cost_scope (C141)");
  const col = await prisma.$queryRawUnsafe<{ column_default: string; is_nullable: string }[]>(
    `SELECT column_default, is_nullable FROM information_schema.columns WHERE table_name = 'EmporioSettings' AND column_name = 'cost_scope'`,
  );
  check("coluna existe, NOT NULL, padrão 'loja'", col.length === 1 && col[0].is_nullable === "NO" && /'loja'/.test(col[0].column_default), JSON.stringify(col));
  const chk = await prisma.$queryRawUnsafe<{ conname: string }[]>(
    `SELECT conname FROM pg_constraint WHERE conname = 'EmporioSettings_cost_scope'`,
  );
  check("CHECK EmporioSettings_cost_scope existe", chk.length === 1);
  // Quem desconecta é o fim da suíte (`comBanco`): a conexão é a mesma e a próxima parte ainda a usa.
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";

/** A parte com banco (Task 2): a chave `cost_scope` valendo nos pontos que leem custo. */
async function comBanco() {
  const { exigirBancoLocal } = await import("./_banco-local");
  exigirBancoLocal();
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cli = await import("@/lib/actions/emporio-clientes");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Tr = await import("@/lib/actions/emporio-transferencias");
  const Pr = await import("@/lib/actions/emporio-producao");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Custos = await import("@/lib/emporio/custos-da-loja");
  const bcrypt = (await import("bcryptjs")).default;
  const P = prisma as Dado;
  const hash = await bcrypt.hash(SENHA, 4);
  const tenantIds: string[] = [];
  let seq = 0;
  const chaveOp = (p: string) => `m190-${p}-${stamp}-${(seq += 1)}`;

  try {
    console.log("\nParte com banco: o custo médio respeita a chave (C143)");
    const t = await prisma.tenant.create({
      data: { name: `M190 ${stamp}`, document: `M190${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M190" } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M190" } });
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M190 own", email: `m190-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkLoja = async (nome: string, empresa: string) => {
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa } as Dado);
      if (!l.ok) throw new Error(`loja ${nome}: ${j(l)}`);
      const c = await Cx.criarContaAction(db, dono, { name: `Conta ${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      const px = await Cx.definirContaPixAction(db, dono, l.data.id, { bank_account_id: c.data.id });
      if (!px.ok) throw new Error(`pix: ${j(px)}`);
      return l.data.id as string;
    };
    const MOC = await mkLoja("MOC", empresa1.id);
    const BLOCO = await mkLoja("BLOCO B", empresa1.id);
    const DAMATTA = await mkLoja("DA MATTA", empresa2.id);
    const turnos: Record<string, Dado> = {};
    for (const l of [MOC, BLOCO]) turnos[l] = await abrirTurnoDeTeste(db, dono, l);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const cat = (await db.productCategory.create({ data: scoped({ name: "M190 cat" }) })).id as string;

    const prods: Record<string, { id: string; productId: string; pres: string }> = {};
    const mkProd = async (k: string) => {
      const p = await Cat.criarProdutoEmporioAction(db, dono, { name: `M190 ${k} ${stamp}`, category_id: cat, base_unit: "quilograma" });
      if (!p.ok) throw new Error(`produto ${k}: ${j(p)}`);
      const pr = await Cat.criarApresentacaoAction(db, dono, p.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
      if (!pr.ok) throw new Error(`apresentação ${k}: ${j(pr)}`);
      for (const l of [MOC, BLOCO]) {
        const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: l, presentation_id: pr.data.id, price: 50 });
        if (!preco.ok) throw new Error(`preço ${k}: ${j(preco)}`);
      }
      const row = await P.emporioProduct.findUniqueOrThrow({ where: { id: p.data.id } });
      prods[k] = { id: p.data.id, productId: row.product_id, pres: pr.data.id };
    };
    // A compra entra direto: o que se prova aqui é a leitura do custo, não a action de compra.
    let minutos = 0;
    const compra = (k: string, loja: string, qtd: number, custo: number) =>
      P.stockMovement.create({
        data: {
          tenant_id: t.id, product_id: prods[k].productId, establishment_id: loja, movement_type: "compra",
          quantity: qtd, unit_cost: custo, occurred_at: new Date(Date.now() - 3 * DIA + (minutos += 1) * 60_000),
        },
      });
    const escopo = (v: "loja" | "empresa") => P.emporioSettings.update({ where: { tenant_id: t.id }, data: { cost_scope: v } });
    const vender = async (k: string, loja: string, qtd: number) => {
      const r = await Vd.venderAction(db, dono, {
        operation_key: chaveOp("venda"), establishment_id: loja, cash_register_id: turnos[loja].cash_register_id, customer_id: consumidor,
        items: [{ emporio_product_id: prods[k].id, presentation_id: prods[k].pres, quantity: qtd }],
        payments: [{ kind: "dinheiro", amount: qtd * 50 }],
      } as Dado);
      return r;
    };
    const custoDoItem = async (vendaId: string): Promise<number | null> => {
      const it = await P.emporioSaleItem.findFirstOrThrow({ where: { sale_id: vendaId } });
      return it.unit_cost === null ? null : Number(it.unit_cost);
    };
    const venderOk = async (k: string, loja: string, qtd: number) => {
      const r = await vender(k, loja, qtd);
      if (!r.ok) throw new Error(`venda ${k}: ${j(r)}`);
      return { id: r.data.id as string, custo: await custoDoItem(r.data.id) };
    };
    const vigente = (k: string, loja: string) => db.$transaction((tx: Dado) => Custos.custoVigente(tx, loja, prods[k].productId));
    const perto = (a: number | null | undefined, b: number, eps = 1e-6) => typeof a === "number" && Math.abs(a - b) < eps;

    // ---- A03 e a ida e volta (Focos 1 e 5)
    console.log("\nA03 e ida e volta: venda congela o custo do modo em que foi feita");
    await mkProd("A03");
    await compra("A03", MOC, 10, 10);
    const v1 = await venderOk("A03", MOC, 1); // modo loja, só a MOC tem compra
    check("loja: a venda na MOC congela o custo da MOC (10)", perto(v1.custo, 10), String(v1.custo));
    await compra("A03", BLOCO, 10, 20);
    const v2 = await venderOk("A03", MOC, 1);
    check("loja, com compra na outra loja: continua 10", perto(v2.custo, 10), String(v2.custo));
    await escopo("empresa");
    const v3 = await venderOk("A03", MOC, 1);
    check("empresa: MOC 10 a R$ 10 e BLOCO B 10 a R$ 20 dão R$ 15 (A03)", perto(v3.custo, 15), String(v3.custo));
    await escopo("loja");
    const v4 = await venderOk("A03", MOC, 1);
    check("volta para loja: a venda congela 10 de novo", perto(v4.custo, 10), String(v4.custo));
    await escopo("empresa");
    const v5 = await venderOk("A03", MOC, 1);
    check("liga outra vez: congela 15", perto(v5.custo, 15), String(v5.custo));
    const antigas = await Promise.all([v1, v2, v3, v4].map((v) => custoDoItem(v.id)));
    check("as vendas anteriores não mudaram (10, 10, 15, 10)", perto(antigas[0], 10) && perto(antigas[1], 10) && perto(antigas[2], 15) && perto(antigas[3], 10), j(antigas));
    await escopo("loja");

    // ---- Foco 4: estoque físico por loja
    console.log("\nFoco 4: o saldo físico segue por loja");
    await mkProd("F4");
    await compra("F4", MOC, 10, 10);
    await escopo("empresa");
    const recusada = await vender("F4", BLOCO, 1);
    check("estoque só na MOC: a venda no BLOCO B é recusada com INSUFFICIENT_STOCK", recusada.ok === false && recusada.code === "INSUFFICIENT_STOCK", j(recusada));
    const naMoc = await venderOk("F4", MOC, 1);
    check("e a venda na MOC passa, com o custo da empresa (10)", perto(naMoc.custo, 10), String(naMoc.custo));
    await escopo("loja");

    // ---- "Vendeu, Pagou": a embalagem baixada pela regra congela o custo vigente
    console.log('\n"Vendeu, Pagou": o custo da embalagem');
    await mkProd("VP");
    await mkProd("EMB");
    await compra("VP", MOC, 10, 5);
    await compra("EMB", MOC, 10, 10);
    await compra("EMB", BLOCO, 10, 20);
    const regra = await Dp.criarRegraVariavelAction(db, dono, {
      establishment_id: MOC, name: "M190 Sacola", kind: "embalagem", value: 1, emporio_product_id: prods.VP.id, packaging_emporio_product_id: prods.EMB.id,
    } as Dado);
    if (!regra.ok) throw new Error(`regra: ${j(regra)}`);
    await escopo("empresa");
    const vVp = await venderOk("VP", MOC, 2);
    const utilizacao = await P.stockMovement.findFirstOrThrow({ where: { product_id: prods.EMB.productId, movement_type: "utilizacao", sale_id: null, canceled_at: null } });
    const despesa = await P.saleVariableExpense.findFirstOrThrow({ where: { sale_id: vVp.id } });
    check("empresa: a utilizacao da embalagem congela 15 (MOC 10 e BLOCO B 20)", perto(Number(utilizacao.unit_cost), 15), String(utilizacao.unit_cost));
    check("empresa: a despesa da embalagem é 2 x 15 = 30", perto(Number(despesa.amount), 30), String(despesa.amount));
    await escopo("loja");

    // ---- transferência interna
    console.log("\nTransferência interna: só move a quantidade");
    await mkProd("TI");
    await compra("TI", MOC, 10, 10);
    await compra("TI", BLOCO, 10, 20);
    await escopo("empresa");
    const env = await Tr.enviarTransferenciaAction(db, dono, {
      operation_key: chaveOp("tr"), origin_establishment_id: MOC, destination_establishment_id: BLOCO,
      items: [{ emporio_product_id: prods.TI.id, quantity: 4 }],
    } as Dado);
    if (!env.ok) throw new Error(`envio: ${j(env)}`);
    const itTi = await P.stockTransferItem.findFirstOrThrow({ where: { transfer_id: env.data.id } });
    check("o unit_cost do item é o da empresa (15), não o da MOC (10)", perto(Number(itTi.unit_cost), 15), String(itTi.unit_cost));
    const rec = await Tr.receberTransferenciaAction(db, dono, env.data.id, { items: [{ item_id: itTi.id, received_qty: 4 }] } as Dado);
    if (!rec.ok) throw new Error(`recebimento: ${j(rec)}`);
    const viMoc = await vigente("TI", MOC);
    const viBloco = await vigente("TI", BLOCO);
    check("depois de receber: custo da empresa segue 15 nas duas lojas", perto(viMoc.custo_medio, 15) && perto(viBloco.custo_medio, 15), j([viMoc, viBloco]));
    check("saldo da loja é o dela (6 e 14) e o da empresa é 20", viMoc.saldo === 6 && viBloco.saldo === 14 && viMoc.saldo_empresa === 20, j([viMoc.saldo, viBloco.saldo, viMoc.saldo_empresa]));
    await escopo("loja");
    const lojaMoc = await vigente("TI", MOC);
    check("com a chave em loja, saldo_empresa é nulo e o custo é o da loja (10)", lojaMoc.saldo_empresa === null && perto(lojaMoc.custo_medio, 10), j(lojaMoc));

    // ---- transferência entre empresas (Q443)
    console.log("\nTransferência entre empresas (Q443)");
    // A empresa 1 (MOC a 10, BLOCO B a 20) custa 15, e a MOC sozinha custa 10: os dois modos dão números diferentes.
    for (const modo of ["empresa", "loja"] as const) {
      const k = modo === "empresa" ? "TE" : "TL";
      const custoEnviado = modo === "empresa" ? 15 : 10;
      const custoNaDestino = (10 * 30 + 4 * custoEnviado) / 14;
      await mkProd(k);
      await compra(k, MOC, 10, 10);
      await compra(k, BLOCO, 10, 20);
      await compra(k, DAMATTA, 10, 30);
      await escopo(modo);
      const env2 = await Tr.enviarTransferenciaAction(db, dono, {
        operation_key: chaveOp("tr"), origin_establishment_id: MOC, destination_establishment_id: DAMATTA,
        items: [{ emporio_product_id: prods[k].id, quantity: 4 }],
      } as Dado);
      if (!env2.ok) throw new Error(`envio 2: ${j(env2)}`);
      const itTe = await P.stockTransferItem.findFirstOrThrow({ where: { transfer_id: env2.data.id } });
      check(`${modo}: o unit_cost do item é ${custoEnviado}`, perto(Number(itTe.unit_cost), custoEnviado), String(itTe.unit_cost));
      const rec2 = await Tr.receberTransferenciaAction(db, dono, env2.data.id, { items: [{ item_id: itTe.id, received_qty: 4 }] } as Dado);
      if (!rec2.ok) throw new Error(`recebimento 2: ${j(rec2)}`);
      const dm = await vigente(k, DAMATTA);
      const mo = await vigente(k, MOC);
      check(`${modo}: DA MATTA (10 a R$ 30) recebe 4 a R$ ${custoEnviado}: custo ${custoNaDestino.toFixed(4)}`, perto(dm.custo_medio, custoNaDestino) && dm.saldo === 14, j(dm));
      check(
        `${modo}: o custo da origem não muda (${custoEnviado}) e o saldo da MOC cai para 6`,
        perto(mo.custo_medio, modo === "empresa" ? 15 : 10) && mo.saldo === 6 && (modo === "empresa" ? mo.saldo_empresa === 16 : mo.saldo_empresa === null),
        j(mo),
      );
    }
    await escopo("loja");

    // ---- perda
    console.log("\nPerda e produção: custo da empresa");
    await mkProd("PL");
    await compra("PL", MOC, 10, 10);
    await compra("PL", BLOCO, 10, 20);
    await escopo("empresa");
    const perda = await Est.registrarPerdaAction(db, dono, { establishment_id: MOC, emporio_product_id: prods.PL.id, quantity: 1, reason: "avaria" } as Dado);
    if (!perda.ok) throw new Error(`perda: ${j(perda)}`);
    const mvPerda = await P.stockMovement.findFirstOrThrow({ where: { product_id: prods.PL.productId, movement_type: "perda" } });
    check("empresa: o unit_cost da perda é 15", perto(Number(mvPerda.unit_cost), 15), String(mvPerda.unit_cost));
    await escopo("loja");
    const perda2 = await Est.registrarPerdaAction(db, dono, { establishment_id: MOC, emporio_product_id: prods.PL.id, quantity: 1, reason: "avaria" } as Dado);
    if (!perda2.ok) throw new Error(`perda 2: ${j(perda2)}`);
    const perdas = await P.stockMovement.findMany({ where: { product_id: prods.PL.productId, movement_type: "perda" }, orderBy: { created_at: "asc" } });
    check("loja: a segunda perda leva o custo da MOC (10)", perdas.length === 2 && perto(Number(perdas[1].unit_cost), 10), j(perdas.map((m: Dado) => String(m.unit_cost))));

    // ---- produção
    await mkProd("PC");
    await mkProd("PF");
    await compra("PC", MOC, 10, 10);
    await compra("PC", BLOCO, 10, 20);
    const comp = await Pr.definirComposicaoAction(db, dono, prods.PF.id, { reference_qty: 1, items: [{ component_emporio_product_id: prods.PC.id, quantity: 1 }] } as Dado);
    if (!comp.ok) throw new Error(`composição: ${j(comp)}`);
    await escopo("empresa");
    const prod = await Pr.produzirAction(db, dono, { operation_key: chaveOp("prod"), establishment_id: MOC, emporio_product_id: prods.PF.id, produced_qty: 2 } as Dado);
    if (!prod.ok) throw new Error(`produção: ${j(prod)}`);
    const mvConsumo = await P.stockMovement.findFirstOrThrow({ where: { product_id: prods.PC.productId, movement_type: "producao_consumo" } });
    check("empresa: o unit_cost do consumo da produção é 15", perto(Number(mvConsumo.unit_cost), 15), String(mvConsumo.unit_cost));
    await escopo("loja");

    // ---- página Estoque e sugerido
    console.log("\nPágina Estoque e custo sugerido");
    await mkProd("PE");
    await compra("PE", MOC, 10, 10);
    await compra("PE", BLOCO, 4, 20);
    const lojas = (await P.establishment.findMany({ where: { id: { in: [MOC, BLOCO] } }, select: { id: true, name: true, allow_negative_stock: true, archived_at: true } })) as Dado[];
    const linhasDe = async (k: string) =>
      (await db.$transaction((tx: Dado) => Est.montarLinhasDeEstoque(tx, lojas, { emporio_product_id: prods[k].id }))) as Dado[];
    const emLoja = await linhasDe("PE");
    check("loja: o custo é o de cada loja (10 e 20)", perto(emLoja.find((l) => l.establishment_id === MOC)?.average_cost, 10) && perto(emLoja.find((l) => l.establishment_id === BLOCO)?.average_cost, 20), j(emLoja.map((l) => l.average_cost)));
    await escopo("empresa");
    const emEmpresa = await linhasDe("PE");
    const lm = emEmpresa.find((l) => l.establishment_id === MOC);
    const lb = emEmpresa.find((l) => l.establishment_id === BLOCO);
    check("empresa: average_cost igual nas duas lojas (180 sobre 14)", perto(lm?.average_cost, 180 / 14, 1e-3) && lm?.average_cost === lb?.average_cost, j([lm?.average_cost, lb?.average_cost]));
    check("empresa: total_qty de cada loja continua o dela (10 e 4)", lm?.total_qty === 10 && lb?.total_qty === 4, j([lm?.total_qty, lb?.total_qty]));
    await escopo("loja");

    await mkProd("SG");
    await compra("SG", MOC, 10, 10);
    const sgLoja = (await db.$transaction((tx: Dado) => Est.montarLinhasDeEstoque(tx, lojas, { emporio_product_id: prods.SG.id }))) as Dado[];
    check("loja: a loja sem saldo não usa o médio da outra (sem compra nem referência: origem nula)", sgLoja.find((l) => l.establishment_id === BLOCO)?.suggested_cost_source === null, j(sgLoja.map((l) => l.suggested_cost_source)));
    await escopo("empresa");
    const sgEmp = (await db.$transaction((tx: Dado) => Est.montarLinhasDeEstoque(tx, lojas, { emporio_product_id: prods.SG.id }))) as Dado[];
    const sgB = sgEmp.find((l) => l.establishment_id === BLOCO);
    check("empresa: loja sem saldo numa empresa com saldo usa o médio da empresa (origem medio, 10)", sgB?.total_qty === 0 && sgB?.suggested_cost_source === "medio" && perto(sgB?.suggested_cost, 10), j([sgB?.total_qty, sgB?.suggested_cost_source, sgB?.suggested_cost]));
    check("empresa: average_cost da loja com saldo 0 é o médio da empresa (10)", perto(sgB?.average_cost, 10), String(sgB?.average_cost));
    await escopo("loja");

    // ---- a chave só aceita loja ou empresa, também direto no banco
    const recusaDoBanco = await prisma.$executeRawUnsafe(`UPDATE "EmporioSettings" SET cost_scope = 'rede' WHERE tenant_id = '${t.id}'`).then(
      () => null,
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    check("gravar 'rede' direto no banco é recusado pela CHECK", recusaDoBanco !== null && /EmporioSettings_cost_scope/.test(recusaDoBanco), String(recusaDoBanco).slice(0, 200));
    check("e a chave segue loja", (await P.emporioSettings.findUniqueOrThrow({ where: { tenant_id: t.id } })).cost_scope === "loja");

    // ---- perda no recebimento e transferência cancelada, lidas pelo banco no modo empresa
    console.log("\nPerda no recebimento e cancelamento, pelo banco (modo empresa)");
    await mkProd("RC");
    await compra("RC", MOC, 10, 10);
    await escopo("empresa");
    const envRc = await Tr.enviarTransferenciaAction(db, dono, {
      operation_key: chaveOp("tr"), origin_establishment_id: MOC, destination_establishment_id: BLOCO,
      items: [{ emporio_product_id: prods.RC.id, quantity: 5 }],
    } as Dado);
    if (!envRc.ok) throw new Error(`envio RC: ${j(envRc)}`);
    const emTransitoRc = await vigente("RC", MOC);
    check("em trânsito: saldo da empresa segue 10 (a mercadoria é da empresa)", emTransitoRc.saldo_empresa === 10 && perto(emTransitoRc.custo_medio, 10), j(emTransitoRc));
    const itRc = await P.stockTransferItem.findFirstOrThrow({ where: { transfer_id: envRc.data.id } });
    const recRc = await Tr.receberTransferenciaAction(db, dono, envRc.data.id, {
      items: [{ item_id: itRc.id, received_qty: 3 }], resolution: "perda_no_caminho", reason: "avaria no caminho",
    } as Dado);
    if (!recRc.ok) throw new Error(`recebimento RC: ${j(recRc)}`);
    const statusRc = await P.stockTransfer.findUniqueOrThrow({ where: { id: envRc.data.id } });
    check("a transferência fechou como recebida, com received_at", statusRc.status === "recebida" && statusRc.received_at !== null, j([statusRc.status, statusRc.received_at]));
    const aposRc = await vigente("RC", MOC);
    check("recebeu 3 de 5, perda no caminho: saldo da empresa 8 e custo 10", aposRc.saldo_empresa === 8 && perto(aposRc.custo_medio, 10), j(aposRc));

    await mkProd("CC");
    await compra("CC", MOC, 10, 10);
    const envCc = await Tr.enviarTransferenciaAction(db, dono, {
      operation_key: chaveOp("tr"), origin_establishment_id: MOC, destination_establishment_id: BLOCO,
      items: [{ emporio_product_id: prods.CC.id, quantity: 4 }],
    } as Dado);
    if (!envCc.ok) throw new Error(`envio CC: ${j(envCc)}`);
    const canc = await Tr.cancelarTransferenciaAction(db, dono, envCc.data.id, { reason: "engano" });
    if (!canc.ok) throw new Error(`cancelamento CC: ${j(canc)}`);
    const aposCc = await vigente("CC", MOC);
    check("transferência interna cancelada: saldo da empresa 10 e custo 10", aposCc.saldo_empresa === 10 && perto(aposCc.custo_medio, 10), j(aposCc));
    await escopo("loja");

    // ---- o que o banco de dev tem de recebida sem received_at (a perda só existe com a data)
    const semData = await P.stockTransfer.count({ where: { status: "recebida", received_at: null } });
    console.log(`  (informativo) transferências recebidas com received_at nulo no banco de dev: ${semData}`);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }
}

async function main() {
  await puras();
  await chave();
  await comBanco();
  console.log(falhas === 0 ? "\n✅ M190: tudo verde" : `\n❌ M190: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
