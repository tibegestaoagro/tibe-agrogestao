import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M246: máquinas usadas do Empório, cadastro, as três entradas e a entrada única.
 * Roda: `npm run test:m246`.
 */

import { chaveDeTeste, limparMundo, montarMundo, novaMaquina, type MundoDeMaquina } from "./_maquina-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe).slice(0, 260)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 4).join(" | ") : String(e));
  }
}

const recusa = (r: Dado, code: string, field?: string, status?: number) =>
  !r.ok && r.code === code && (field === undefined || r.field === field) && (status === undefined || r.status === status);

const HOJE = new Date();
const VENCE = new Date(Date.now() + 30 * 86_400_000);

/** A compra "agora" de 50.000 a prazo, com 800 de frete. */
const compra = (w: MundoDeMaquina, extra: Dado = {}) => ({
  supplier_id: w.fornecedorId,
  purchased_at: HOJE,
  received: true,
  freight: 800,
  item_total: 50000,
  payment: { kind: "a_prazo", due_date: VENCE },
  ...extra,
});

async function main() {
  // As rotas são chamadas direto, sem servidor: o Next pede o AsyncLocalStorage global.
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const M = (await import("@/lib/actions/emporio-maquinas-usadas")) as Dado;
  const Comp = await import("@/lib/actions/emporio-compras");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const { createLinkedEntry } = await import("@/lib/financial");
  const { recusaDeEntrada } = await import("@/lib/emporio/maquina");
  const ids: string[] = [];
  try {
    const A = await montarMundo("A");
    ids.push(A.tenantId);
    const B = await montarMundo("B");
    ids.push(B.tenantId);

    const conta = async () => ({
      produtos: await P.emporioProduct.count({ where: { tenant_id: A.tenantId } }),
      fichas: await P.emporioUsedMachine.count({ where: { tenant_id: A.tenantId } }),
      compras: await P.emporioPurchase.count({ where: { tenant_id: A.tenantId } }),
      lancamentos: await P.financialEntry.count({ where: { tenant_id: A.tenantId } }),
    });
    const movimentos = async (emporioProductId: string) => {
      const ep = await P.emporioProduct.findUnique({ where: { id: emporioProductId } });
      return P.stockMovement.findMany({ where: { tenant_id: A.tenantId, product_id: ep.product_id }, orderBy: { created_at: "asc" } });
    };
    const comprar = (produtoId: string, extra: Dado = {}) =>
      Comp.criarCompraAction(A.db, A.owner, {
        operation_key: chaveDeTeste("c"),
        establishment_id: A.L1,
        supplier_id: A.fornecedorId,
        purchased_at: HOJE,
        received: true,
        items: [{ emporio_product_id: produtoId, quantity: 1, item_total: 1000 }],
        payment: { kind: "a_prazo", due_date: VENCE },
        ...extra,
      });
    const aguardando = async (extra: Dado = {}) => {
      const r = (await novaMaquina(A, { entry_mode: "awaiting_invoice", entry_date: undefined, entry_cost: undefined, ...extra })) as Dado;
      if (!r.ok) throw new Error(`aguardando: ${JSON.stringify(r)}`);
      return r.data as Dado;
    };

    await rodar("1. Compra agora", async () => {
      const r = (await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A), price: 70000 })) as Dado;
      const d = r.data;
      check("cadastra com a compra", r.ok, r);
      check("código MAQ-000001", d?.code === "MAQ-000001", d?.code);
      check("nome montado da ficha", d?.name === "Trator MF 275 2010 (MAQ-000001)", d?.name);
      check("custo de aquisição 50.800", d?.cost_acquisition === 50800 && d?.cost_total === 50800, d);
      check("entrada recebida, de hoje, 0 dias", d?.entry_state === "recebida" && d?.days_in_stock === 0, d);
      check("entrada ligada à compra", d?.entry?.mode === "purchase" && !!d?.entry?.purchase_id && d?.entry?.cost === 50800, d?.entry);
      check("nasce em reforma, com preço, sem aviso de custo", d?.stage === "em_reforma" && d?.price === 70000 && d?.cost_above_price === false, d);
      const lancs = await P.financialEntry.findMany({ where: { tenant_id: A.tenantId, related_id: d?.entry?.purchase_id ?? "-" }, include: { emporio_cost_center: true } });
      check("uma conta a pagar no centro mercadorias", lancs.length === 1 && lancs[0].status === "pending" && lancs[0].emporio_cost_center?.system_key === "mercadorias", lancs);
      const ep = await P.emporioProduct.findUnique({ where: { id: d?.emporio_product_id ?? "-" }, include: { presentations: true, product: { include: { category: true } } } });
      check(
        "produto por unidade, criado no Empório, com o código e a categoria",
        ep?.base_unit === "unidade" && ep.created_in_emporio && ep.internal_code === "MAQ-000001" && ep.product.category.name === "Máquinas usadas",
        ep,
      );
      check("uma apresentação Unidade", ep?.presentations.length === 1 && ep.presentations[0].name === "Unidade" && Number(ep.presentations[0].base_qty) === 1);
      const segunda = (await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A), price: 1000, year: null })) as Dado;
      check("a segunda é MAQ-000002", segunda.data?.code === "MAQ-000002", segunda);
      check("sem ano o nome não o traz", segunda.data?.name === "Trator MF 275 (MAQ-000002)", segunda.data?.name);
      check("custo acima do preço avisa", segunda.data?.cost_above_price === true, segunda.data);
    });

    await rodar("2. Aguardando a nota", async () => {
      const d = await aguardando();
      check("sem entrada", d.entry_state === "aguardando_nota" && d.cost_total === 0 && d.entry === null && d.days_in_stock === null && d.entry_date === null, d);
      const c = await comprar(d.emporio_product_id);
      check("a compra pelo caminho comum é aceita", c.ok, c);
      const depois = await M.lerMaquinaAction(A.db, A.owner, d.id);
      check("passa a recebida", depois.data?.entry_state === "recebida" && depois.data.cost_total === 1000, depois);
    });

    await rodar("3. Já era nossa", async () => {
      const antes = await conta();
      const r = (await novaMaquina(A)) as Dado;
      check("cadastra", r.ok, r);
      const movs = await movimentos(r.data.emporio_product_id);
      check("uma movimentação implantacao de 30.000", movs.length === 1 && movs[0].movement_type === "implantacao" && Number(movs[0].unit_cost) === 30000, movs);
      check("nenhum lançamento financeiro", (await conta()).lancamentos === antes.lancamentos);
      check("entrada própria, com a data informada", r.data.entry?.mode === "owned" && r.data.entry.cost === 30000 && r.data.entry_date === "2026-01-15" && r.data.days_in_stock > 0, r.data);
    });

    await rodar("4. Data em mês fechado (já era nossa)", async () => {
      const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
      for (const kind of ["financeiro", "economico"]) {
        await P.emporioPeriodClose.create({ data: { tenant_id: A.tenantId, company_id: loja.company_id, month: "2025-03", kind, closed_at: new Date(), snapshot: {} } });
      }
      const r = (await novaMaquina(A, { entry_date: "2025-03-10" })) as Dado;
      check("aceita a entrada", r.ok, r);
      check("entry_date volta igual", r.data?.entry_date === "2025-03-10", r.data?.entry_date);
    });

    await rodar("5. Chave repetida", async () => {
      const antes = await conta();
      const corpo = { operation_key: chaveDeTeste("rep"), entry_mode: "purchase", purchase: compra(A) };
      const um = (await novaMaquina(A, corpo)) as Dado;
      const dois = (await novaMaquina(A, corpo)) as Dado;
      check("em sequência: a repetida devolve a mesma", um.ok && dois.ok && um.data.id === dois.data.id && !um.data.replayed && dois.data.replayed, dois);
      const meio = await conta();
      check("uma máquina, uma compra, uma conta", meio.fichas === antes.fichas + 1 && meio.compras === antes.compras + 1 && meio.lancamentos === antes.lancamentos + 1, { antes, meio });
      const par = { operation_key: chaveDeTeste("par"), entry_mode: "purchase", purchase: compra(A) };
      const [x, y] = (await Promise.all([novaMaquina(A, par), novaMaquina(A, par)])) as Dado[];
      check("em paralelo: as duas respondem com a mesma máquina", x.ok && y.ok && x.data.id === y.data.id && [x.data.replayed, y.data.replayed].filter(Boolean).length === 1, [x, y]);
      const fim = await conta();
      check("uma máquina, uma compra, uma conta (paralelo)", fim.fichas === meio.fichas + 1 && fim.compras === meio.compras + 1 && fim.lancamentos === meio.lancamentos + 1 && fim.produtos === meio.produtos + 1, { meio, fim });
    });

    await rodar("6. Uma entrada só", async () => {
      const a = await aguardando();
      await comprar(a.emporio_product_id);
      const r1 = await comprar(a.emporio_product_id);
      check("compra e compra", recusa(r1, "MACHINE_ALREADY_ENTERED", "items", 409), r1);
      const b = (await novaMaquina(A)) as Dado;
      const r2 = await comprar(b.data.emporio_product_id);
      check("já era nossa e compra", recusa(r2, "MACHINE_ALREADY_ENTERED"), r2);
      const c = await aguardando();
      const pend = await comprar(c.emporio_product_id, { received: false });
      const lida = await M.lerMaquinaAction(A.db, A.owner, c.id);
      check("compra sem receber aparece como pendente", pend.ok && lida.data?.entry_state === "compra_pendente" && lida.data.cost_total === 0, lida);
      const r3 = await comprar(c.emporio_product_id);
      check("compra pendente e compra", recusa(r3, "MACHINE_ALREADY_ENTERED"), r3);
      const rec = await Comp.receberCompraAction(A.db, A.owner, pend.ok ? pend.data.id : "-");
      const recebida = await M.lerMaquinaAction(A.db, A.owner, c.id);
      check("receber a pendente vira recebida", rec.ok && recebida.data?.entry_state === "recebida", rec);
      const d = await aguardando();
      const r4 = await comprar(d.emporio_product_id, { items: [{ emporio_product_id: d.emporio_product_id, quantity: 2, item_total: 1000 }] });
      check("quantidade 2", recusa(r4, "MACHINE_QUANTITY", "items", 422), r4);
      const r5 = await comprar(d.emporio_product_id, { establishment_id: A.L2 });
      check("outra loja", recusa(r5, "MACHINE_OTHER_STORE", "establishment_id", 409), r5);
      const linha = { emporio_product_id: d.emporio_product_id, quantity: 1, item_total: 1000 };
      const r6 = await comprar(d.emporio_product_id, { items: [linha, linha] });
      check("a mesma máquina em duas linhas", recusa(r6, "MACHINE_ALREADY_ENTERED"), r6);
      const e = await aguardando();
      const antes = await conta();
      const par = { operation_key: chaveDeTeste("cpar") };
      const [x, y] = (await Promise.all([comprar(e.emporio_product_id, par), comprar(e.emporio_product_id, par)])) as Dado[];
      check("duas compras de mesma chave juntas: as duas ok, uma repetida", x.ok && y.ok && x.data.id === y.data.id && [x.data.replayed, y.data.replayed].filter(Boolean).length === 1, [x, y]);
      check("uma compra só", (await conta()).compras === antes.compras + 1);
    });

    await rodar("7. Cancelar a compra", async () => {
      const a = await aguardando();
      const c = await comprar(a.emporio_product_id);
      const canc = await Comp.cancelarCompraAction(A.db, A.owner, c.ok ? c.data.id : "-", { reason: "engano" });
      check("cancela", canc.ok, canc);
      const lida = await M.lerMaquinaAction(A.db, A.owner, a.id);
      check("volta a aguardando a nota", lida.data?.entry_state === "aguardando_nota" && lida.data.cost_total === 0, lida);
      const nova = await comprar(a.emporio_product_id);
      check("uma compra nova é aceita", nova.ok, nova);
    });

    await rodar("8. Compra recusada não deixa ficha órfã", async () => {
      const antes = await conta();
      const semF = (await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A, { supplier_id: null }) })) as Dado;
      check("sem fornecedor", recusa(semF, "VALIDATION_ERROR", "supplier_id"), semF);
      const pag = (await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A, { payment: { kind: "fiado" } }) })) as Dado;
      check("pagamento inválido", recusa(pag, "VALIDATION_ERROR", "payment"), pag);
      // Recusa que só sai na gravação (depois do produto e da ficha): gaveta sem turno aberto.
      const caixa = (await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A, { payment: { kind: "a_vista", paid_from: { establishment_id: A.L1 } } }) })) as Dado;
      check("gaveta sem turno aberto", !caixa.ok, caixa);
      const valor = (await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A, { item_total: -1 }) })) as Dado;
      check("a recusa dos itens sai em item_total", recusa(valor, "VALIDATION_ERROR", "item_total"), valor);
      const depois = await conta();
      check("nenhum produto, ficha, compra ou lançamento", JSON.stringify(antes) === JSON.stringify(depois), { antes, depois });
      const proxima = (await novaMaquina(A)) as Dado;
      check("e nenhum número MAQ queimado", proxima.data?.code === `MAQ-${String(antes.fichas + 1).padStart(6, "0")}`, { code: proxima.data?.code, fichas: antes.fichas });
    });

    await rodar("9. Validações", async () => {
      const casos: [string, Dado, string][] = [
        ["sem loja", { establishment_id: "" }, "establishment_id"],
        ["tipo inválido", { machine_type: "carro" }, "machine_type"],
        ["sem marca", { brand: " " }, "brand"],
        ["sem modelo", { model: "" }, "model"],
        ["ano 1899", { year: 1899 }, "year"],
        ["ano futuro demais", { year: new Date().getFullYear() + 2 }, "year"],
        ["sem forma de entrada", { entry_mode: undefined }, "entry_mode"],
        ["custo zero", { entry_cost: 0 }, "entry_cost"],
        ["data futura", { entry_date: "2099-01-01" }, "entry_date"],
        ["data que não existe", { entry_date: "2026-02-30" }, "entry_date"],
      ];
      for (const [nome, extra, field] of casos) {
        const r = (await novaMaquina(A, extra)) as Dado;
        check(nome, !r.ok && r.field === field, r);
      }
    });

    await rodar("10. Editar", async () => {
      const m = ((await novaMaquina(A, { price: 40000 })) as Dado).data;
      const c = await M.editarMaquinaAction(A.db, A.owner, m.id, { entry_cost: 31000 });
      check("corrige o custo para 31.000", c.ok && c.data.cost_total === 31000 && c.data.entry?.cost === 31000, c);
      const movs = await movimentos(m.emporio_product_id);
      check("uma só movimentação viva", movs.length === 2 && movs.filter((x: Dado) => !x.canceled_at).length === 1, movs);
      const e = await M.editarMaquinaAction(A.db, A.owner, m.id, { model: "290", year: null, stage: "disponivel", price: 45000 });
      check("refaz o nome", e.data?.name === `Trator MF 290 (${m.code})`, e);
      check("muda situação e preço sem mexer no custo", e.data?.stage === "disponivel" && e.data.price === 45000 && e.data.cost_total === 31000, e);
      const compraDela = ((await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A) })) as Dado).data;
      const x = await M.editarMaquinaAction(A.db, A.owner, compraDela.id, { entry_cost: 1 });
      check("custo de compra não se corrige pela ficha", !x.ok && x.field === "entry_cost", x);
      const igual = await M.editarMaquinaAction(A.db, A.owner, compraDela.id, { entry_cost: compraDela.entry.cost, entry_date: compraDela.entry_date, model: "280" });
      check("devolver o custo e a data lidos não é recusado", igual.ok && igual.data.model === "280" && igual.data.cost_total === 50800, igual);
      const y = await M.editarMaquinaAction(A.db, A.owner, compraDela.id, { entry_cost: compraDela.entry.cost, entry_date: "2026-01-02" });
      check("data diferente segue recusada", !y.ok && y.field === "entry_date", y);
    });

    await rodar("11. Papéis", async () => {
      const semChave = (await novaMaquina(A, {}, A.vendSemChave)) as Dado;
      check("vendedor sem a chave: 403", recusa(semChave, "FORBIDDEN", undefined, 403), semChave);
      const comPreco = (await novaMaquina(A, { price: 1000 }, A.vendComChave)) as Dado;
      check("vendedor com a chave e preço: recusa em price", !comPreco.ok && comPreco.field === "price" && comPreco.status === 403, comPreco);
      const semPreco = (await novaMaquina(A, {}, A.vendComChave)) as Dado;
      check("vendedor com a chave cadastra sem preço", semPreco.ok, semPreco);
      const edita = await M.editarMaquinaAction(A.db, A.vendComChave, semPreco.data.id, { price: 10 });
      check("nem na edição ele põe preço", !edita.ok && edita.field === "price", edita);
      const outra = (await novaMaquina(A, { establishment_id: A.L2 }, A.vendComChave)) as Dado;
      check("loja fora do alcance: 404", recusa(outra, "NOT_FOUND", "establishment_id", 404), outra);
      const gestor = (await novaMaquina(A, { price: 1000 }, A.gestor)) as Dado;
      check("gestor cadastra com preço", gestor.ok && gestor.data.price === 1000, gestor);
    });

    await rodar("12. Lista e resumo", async () => {
      const tudo = await M.listarMaquinasAction(A.db, A.owner, {});
      const soma = (tudo.data?.machines ?? []).reduce((s: number, m: Dado) => s + m.cost_total, 0);
      check("resumo conta e soma as não vendidas", tudo.ok && tudo.data.summary.count === tudo.data.machines.length && Math.abs(tudo.data.summary.capital - soma) < 0.005, tudo.data?.summary);
      const disp = await M.listarMaquinasAction(A.db, A.owner, { stage: "disponivel" });
      check("filtro por situação", disp.ok && disp.data.machines.length > 0 && disp.data.machines.every((m: Dado) => m.stage === "disponivel") && disp.data.summary.count === tudo.data.summary.count, disp);
      const vend = await M.listarMaquinasAction(A.db, A.owner, { stage: "vendida" });
      check("nenhuma vendida", vend.ok && vend.data.machines.length === 0, vend);
      const l2 = await M.listarMaquinasAction(A.db, A.owner, { establishment_id: A.L2 });
      check("filtro por loja", l2.ok && l2.data.machines.every((m: Dado) => m.establishment_id === A.L2), l2);
    });

    await rodar("12b. Valor que não cabe na coluna", async () => {
      /** O estouro da coluna sai como exceção: vira resultado, para cada caso aparecer sozinho. */
      const tentar = async (p: () => Promise<Dado>) => p().catch((e: unknown) => ({ ok: false, code: `EXCECAO ${(e as { code?: string }).code ?? ""}` }));
      const cabe = (nome: string, r: Dado, field: string) =>
        check(nome, recusa(r, "VALIDATION_ERROR", field, 422) && /grande demais/.test(r.message), r);
      const antes = await conta();
      const comCompra = (extra: Dado) => ({ entry_mode: "purchase", purchase: compra(A, extra) });
      const casos: [string, Dado, string][] = [
        ["horímetro com número de série", { hour_meter: 1e11 }, "hour_meter"],
        ["horímetro que só estoura ao arredondar", { hour_meter: 99_999_999_999.95 }, "hour_meter"],
        ["preço", { price: 1e10 }, "price"],
        ["preço que só estoura ao arredondar", { price: 9_999_999_999.995 }, "price"],
        ["custo da já era nossa", { entry_cost: 1e10 }, "entry_cost"],
        ["valor da compra", comCompra({ item_total: 1e10 }), "item_total"],
        ["frete da compra", comCompra({ freight: 1e10 }), "freight"],
        ["valor mais frete", comCompra({ item_total: 9_000_000_000, freight: 2_000_000_000 }), "freight"],
      ];
      for (const [nome, extra, field] of casos) cabe(`cadastro: ${nome}`, await tentar(() => novaMaquina(A, extra)), field);
      check("nada gravado nas recusas", JSON.stringify(antes) === JSON.stringify(await conta()), { antes, depois: await conta() });

      const borda = (await tentar(() =>
        novaMaquina(A, { hour_meter: 99_999_999_999.9, price: 9_999_999_999.99, entry_cost: 9_999_999_999.99 }),
      )) as Dado;
      check("o maior que cabe é aceito", borda.ok && borda.data.hour_meter === 99_999_999_999.9 && borda.data.price === 9_999_999_999.99 && borda.data.cost_total === 9_999_999_999.99, borda);
      for (const [nome, extra, field] of [
        ["horímetro", { hour_meter: 1e11 }, "hour_meter"],
        ["preço", { price: 1e10 }, "price"],
        ["custo", { entry_cost: 1e10 }, "entry_cost"],
      ] as [string, Dado, string][]) {
        cabe(`edição: ${nome}`, await tentar(() => M.editarMaquinaAction(A.db, A.owner, borda.data?.id ?? "-", extra)), field);
      }
      await M.arquivarMaquinaAction(A.db, A.owner, borda.data?.id ?? "-");
    });

    const Est = (await import("@/lib/actions/emporio-estoque")) as Dado;
    const V = (await import("@/lib/actions/emporio-vendas")) as Dado;
    const { dinheiro } = await import("@/lib/emporio/historico");
    const { abrirTurnoDeTeste } = await import("./_emporio-turno");
    const saldoNaLoja = async (emporioProductId: string) => {
      const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
      const linhas = (await A.db.$transaction((tx: Dado) => Est.montarLinhasDeEstoque(tx, [loja], { emporio_product_id: emporioProductId }))) as Dado[];
      return linhas.reduce((s, l) => s + l.loose_qty, 0);
    };
    const patio = async () => ((await M.listarMaquinasAction(A.db, A.owner, {})) as Dado).data;
    const custoAMao = async (machineId: string) => {
      // A linha de custo nasce à mão: lançar custo é de outra action.
      const lanc = await createLinkedEntry(A.db, {
        entry_type: "expense", category: "Oficina", amount: 10, related_module: "emporio", related_id: machineId, occurred_at: HOJE, status: "pending",
      });
      return A.db.emporioUsedMachineCost.create({
        data: scoped({ machine_id: machineId, kind: "servico", description: "Solda", occurred_at: HOJE, financial_entry_id: lanc.id }),
      });
    };
    const desfazerAMao = (id: string) => A.db.emporioUsedMachineCost.update({ where: { id }, data: { canceled_at: new Date() } });
    /** A "já era nossa" arquivada: sem entrada viva, sem saldo e fora do pátio. */
    const conferirArquivada = async (rotulo: string, m: Dado, antes: Dado, r: Dado) => {
      check(`${rotulo}: arquiva`, r.ok && !!r.data.archived_at, r);
      const movs = await movimentos(m.emporio_product_id);
      const entradas = movs.filter((x: Dado) => x.movement_type === "implantacao");
      check(
        `${rotulo}: a implantação é cancelada com o motivo`,
        entradas.length === 1 && !!entradas[0].canceled_at && entradas[0].canceled_reason === `Máquina ${m.code} arquivada`,
        entradas,
      );
      const saldo = await saldoNaLoja(m.emporio_product_id);
      check(`${rotulo}: saldo da loja zero`, saldo === 0, saldo);
      const lida = (await M.lerMaquinaAction(A.db, A.owner, m.id)) as Dado;
      check(
        `${rotulo}: a ficha lê sem entrada, sem custo e sem dias em estoque`,
        lida.ok && lida.data.entry === null && lida.data.cost_acquisition === null && lida.data.cost_total === 0 && lida.data.days_in_stock === null && lida.data.entry_date === null,
        lida,
      );
      const depois = await patio();
      check(
        `${rotulo}: sai da lista, da contagem e do capital a custo`,
        depois.machines.every((x: Dado) => x.id !== m.id) &&
          depois.summary.count === antes.count - 1 &&
          Math.round((antes.capital - depois.summary.capital) * 100) === 3_000_000,
        { antes, depois: depois.summary },
      );
    };
    const historico = (id: string) => P.emporioAuditLog.findFirst({ where: { tenant_id: A.tenantId, target_id: id, action: "maquina.arquivar" } });

    await rodar("13. Arquivar", async () => {
      const com = ((await novaMaquina(A)) as Dado).data;
      const antes = (await patio()).summary;
      check("antes: saldo 1", (await saldoNaLoja(com.emporio_product_id)) === 1);
      await conferirArquivada("já era nossa", com, antes, (await M.arquivarMaquinaAction(A.db, A.owner, com.id)) as Dado);
      const h = await historico(com.id);
      check("o Histórico conta a entrada cancelada", h?.summary === `Arquivou a máquina ${com.name} e cancelou a entrada dela, de ${dinheiro(30000)}`, h?.summary);

      const recusaDaCompra = (x: Dado) => recusa(x, "MACHINE_HAS_ENTRY", undefined, 409) && /cancele a compra em Compras/i.test(x.message);
      const comprada = ((await novaMaquina(A, { entry_mode: "purchase", purchase: compra(A) })) as Dado).data;
      const rcomp = await M.arquivarMaquinaAction(A.db, A.owner, comprada.id);
      check("com compra: recusa e diz o caminho", recusaDaCompra(rcomp), rcomp);
      const pend = await aguardando();
      const compraPend = await comprar(pend.emporio_product_id, { received: false });
      const rp = await M.arquivarMaquinaAction(A.db, A.owner, pend.id);
      check("com compra pendente: recusa", recusaDaCompra(rp), rp);
      const cancPend = await Comp.cancelarCompraAction(A.db, A.owner, compraPend.ok ? compraPend.data.id : "-", { reason: "engano" });
      const rpc = await M.arquivarMaquinaAction(A.db, A.owner, pend.id);
      check("a compra pendente cancelada em Compras: arquiva", cancPend.ok && rpc.ok && !!rpc.data.archived_at, [cancPend, rpc]);
      const receb = await aguardando();
      const compraReceb = await comprar(receb.emporio_product_id);
      const cancReceb = await Comp.cancelarCompraAction(A.db, A.owner, compraReceb.ok ? compraReceb.data.id : "-", { reason: "engano" });
      const rrc = await M.arquivarMaquinaAction(A.db, A.owner, receb.id);
      check("a compra recebida cancelada em Compras: arquiva", cancReceb.ok && rrc.ok && !!rrc.data.archived_at, [cancReceb, rrc]);

      const reforma = ((await novaMaquina(A)) as Dado).data;
      const linhaViva = await custoAMao(reforma.id);
      const rc = await M.arquivarMaquinaAction(A.db, A.owner, reforma.id);
      check("com custo ativo: recusa", recusa(rc, "MACHINE_HAS_COST", undefined, 409), rc);
      check("e a entrada continua viva", (await movimentos(reforma.emporio_product_id)).every((x: Dado) => !x.canceled_at) && (await saldoNaLoja(reforma.emporio_product_id)) === 1);
      await desfazerAMao(linhaViva.id);
      const antesDaReforma = (await patio()).summary;
      await conferirArquivada("com o custo desfeito", reforma, antesDaReforma, (await M.arquivarMaquinaAction(A.db, A.owner, reforma.id)) as Dado);

      await abrirTurnoDeTeste(A.db, A.owner, A.L1);
      const vendida = ((await novaMaquina(A, { price: 60000, stage: "disponivel" })) as Dado).data;
      const ap = await P.productPresentation.findFirst({ where: { emporio_product_id: vendida.emporio_product_id } });
      const venda = (await V.venderAction(A.db, A.owner, {
        operation_key: chaveDeTeste("vd"),
        establishment_id: A.L1,
        customer_id: A.clienteId,
        items: [{ emporio_product_id: vendida.emporio_product_id, presentation_id: ap.id, quantity: 1, unit_price: 60000 }],
        payments: [{ kind: "fiado", amount: 60000 }],
      })) as Dado;
      check("vende a já era nossa", venda.ok, venda);
      const rv = await M.arquivarMaquinaAction(A.db, A.owner, vendida.id);
      check("vendida: recusa", recusa(rv, "MACHINE_SOLD", undefined, 409), rv);
      const canc = await V.cancelarVendaAction(A.db, A.owner, venda.data?.id ?? "-", { reason: "teste" });
      check("cancela a venda", canc.ok, canc);
      const antesDaVenda = (await patio()).summary;
      await conferirArquivada("com a venda cancelada", vendida, antesDaVenda, (await M.arquivarMaquinaAction(A.db, A.owner, vendida.id)) as Dado);

      const sem = await aguardando();
      const linha = await custoAMao(sem.id);
      await desfazerAMao(linha.id);
      const ok = await M.arquivarMaquinaAction(A.db, A.owner, sem.id);
      check("sem entrada nem custo: arquiva", ok.ok && !!ok.data.archived_at, ok);
      check("e o Histórico não fala em entrada", (await historico(sem.id))?.summary === `Arquivou a máquina ${sem.name}`);
      const ep = await P.emporioProduct.findUnique({ where: { id: sem.emporio_product_id } });
      check("arquiva o produto junto", !!ep?.archived_at, ep);
      const lista = await M.listarMaquinasAction(A.db, A.owner, {});
      check("some da lista", lista.data.machines.every((m: Dado) => m.id !== sem.id));
      const entrada = await A.db.$transaction((tx: Dado) => recusaDeEntrada(tx, A.L1, [{ emporio_product_id: sem.emporio_product_id, quantity: 1 }]));
      check("arquivada não recebe entrada", !!entrada && entrada.code === "MACHINE_ARCHIVED" && entrada.message === "Essa máquina está arquivada.", entrada);
    });

    await rodar("14. Isolamento", async () => {
      const m = ((await novaMaquina(A)) as Dado).data;
      const ler = await M.lerMaquinaAction(B.db, B.owner, m.id);
      check("B não lê", recusa(ler, "NOT_FOUND", undefined, 404), ler);
      const ed = await M.editarMaquinaAction(B.db, B.owner, m.id, { brand: "X" });
      check("B não edita", recusa(ed, "NOT_FOUND", undefined, 404), ed);
      const arq = await M.arquivarMaquinaAction(B.db, B.owner, m.id);
      check("B não arquiva", recusa(arq, "NOT_FOUND", undefined, 404), arq);
      const lista = await M.listarMaquinasAction(B.db, B.owner, {});
      check("a lista de B vem vazia", lista.ok && lista.data.machines.length === 0, lista);
      const na = (await novaMaquina(B, { establishment_id: A.L1 })) as Dado;
      check("B não cadastra na loja de A", recusa(na, "NOT_FOUND", "establishment_id"), na);
    });

    await rodar("15. Rotas", async () => {
      const { withBearer } = await import("./_escopo-de-requisicao");
      const bcrypt = (await import("bcryptjs")).default;
      const rotaTok = await import("@/app/api/v1/auth/token/route");
      const senha = "SenhaDeTeste1!";
      const token = async (userId: string) => {
        const u = await P.user.update({ where: { id: userId }, data: { password_hash: await bcrypt.hash(senha, 4) } });
        const res = await rotaTok.POST(
          new Request("http://localhost/api/v1/auth/token", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: u.email, password: senha }),
          }),
        );
        return String(((await res.json()) as Dado)?.data?.access_token ?? "");
      };
      const tokA = await token(A.owner.id);
      const tokB = await token(B.owner.id);

      const R = {
        lista: () => import("@/app/api/v1/emporio/used-machines/route"),
        uma: () => import("@/app/api/v1/emporio/used-machines/[id]/route"),
        arquivar: () => import("@/app/api/v1/emporio/used-machines/[id]/archive/route"),
      };
      const chamar = async (tok: string | null, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", caminho: string, corpo?: unknown, id?: string) => {
        const m = await rota();
        const req = new Request(`http://localhost/api/v1/emporio/used-machines${caminho}`, {
          method: metodo,
          headers: { "content-type": "application/json" },
          ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        });
        const res: Response = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
        return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
      };
      const erro = (r: Dado, status: number, field?: string, code?: string) =>
        r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

      const corpo = {
        operation_key: chaveDeTeste("rota"),
        establishment_id: A.L1,
        machine_type: "trator",
        brand: "MF",
        model: "275",
        year: 2012,
        serial: "ABC123",
        hour_meter: 1500.5,
        stage: "disponivel",
        notes: "pela rota",
        price: 60000,
        entry_mode: "purchase",
        purchase: {
          supplier_id: A.fornecedorId,
          purchased_at: HOJE.toISOString(),
          received: true,
          freight: 800,
          item_total: 50000,
          payment: { kind: "a_prazo", due_date: VENCE.toISOString() },
        },
        tenant_id: B.tenantId,
      };
      const um = await chamar(tokA, R.lista, "POST", "", corpo);
      const d = um.corpo?.data;
      check("criar dá 201", um.status === 201 && !!d?.id && d.cost_total === 50800, um);
      check(
        "todos os campos atravessam",
        d?.serial === "ABC123" && d.hour_meter === 1500.5 && d.stage === "disponivel" && d.notes === "pela rota" && d.price === 60000 && d.year === 2012,
        d,
      );
      check("sem replayed na resposta", !!d && !("replayed" in d), d);
      const dois = await chamar(tokA, R.lista, "POST", "", corpo);
      check("a repetida dá 200 com a mesma", dois.status === 200 && dois.corpo?.data?.id === d?.id, dois);
      check("o tenant_id do corpo é ignorado", (await P.emporioUsedMachine.findUnique({ where: { id: d?.id ?? "-" } }))?.tenant_id === A.tenantId);

      const propria = await chamar(tokA, R.lista, "POST", "", {
        operation_key: chaveDeTeste("rota"), establishment_id: A.L1, machine_type: "trator", brand: "MF", model: "265", entry_mode: "owned", entry_date: "2026-01-15", entry_cost: 30000, purchase: null,
      });
      check("já era nossa, com a data informada", propria.status === 201 && propria.corpo?.data?.entry_date === "2026-01-15" && propria.corpo.data.cost_total === 30000, propria);

      const ano = await chamar(tokA, R.lista, "POST", "", { ...corpo, operation_key: chaveDeTeste("rota"), year: "abc" });
      check("year \"abc\": 422 em year", erro(ano, 422, "year", "VALIDATION_ERROR"), ano);
      check("mensagem em português", /ano/i.test(ano.corpo?.error?.message ?? ""), ano.corpo?.error);
      const semValor = await chamar(tokA, R.lista, "POST", "", {
        ...corpo,
        operation_key: chaveDeTeste("rota"),
        purchase: { ...corpo.purchase, item_total: undefined },
      });
      check("compra sem valor: field item_total", erro(semValor, 422, "item_total", "VALIDATION_ERROR") && /valor/i.test(semValor.corpo.error.message), semValor);
      const semData = await chamar(tokA, R.lista, "POST", "", {
        ...corpo,
        operation_key: chaveDeTeste("rota"),
        purchase: { ...corpo.purchase, purchased_at: "ontem" },
      });
      check("data da compra inválida: field purchased_at", erro(semData, 422, "purchased_at"), semData);
      const semCompra = await chamar(tokA, R.lista, "POST", "", { ...corpo, operation_key: chaveDeTeste("rota"), purchase: null });
      check("compra agora sem os dados: field purchase", erro(semCompra, 422, "purchase"), semCompra);

      const comCompra = (purchase: Dado) =>
        chamar(tokA, R.lista, "POST", "", { ...corpo, operation_key: chaveDeTeste("rota"), purchase: { ...corpo.purchase, ...purchase } });
      for (const ruim of ["2026-02-31", "05/12/2026", "2026-02-31T12:00:00.000Z"]) {
        const r = await comCompra({ purchased_at: ruim });
        check(`data da compra ${ruim}: 422 em purchased_at`, erro(r, 422, "purchased_at"), r);
        const v = await comCompra({ payment: { kind: "a_prazo", due_date: ruim } });
        check(`vencimento ${ruim}: 422 em payment.due_date`, erro(v, 422, "payment.due_date"), v);
        const p = await comCompra({ payment: { kind: "parcelada", installments: [{ amount: 50800, due_date: ruim }] } });
        check(`parcela ${ruim}: 422 no vencimento dela`, erro(p, 422, "payment.installments.0.due_date"), p);
      }

      const banco = await Cx.criarContaAction(A.db, A.owner, {
        name: "Banco M246",
        company_id: (await P.establishment.findUnique({ where: { id: A.L1 } })).company_id,
      });
      if (!banco.ok) throw new Error(`banco: ${JSON.stringify(banco)}`);
      const parcelada = await comCompra({
        purchased_at: "2026-03-05",
        confirmar_saldo_negativo: true,
        payment: {
          kind: "parcelada",
          down_payment: 800,
          installments: [
            { amount: 25000, due_date: "2027-03-10" },
            { amount: 25000, due_date: "2027-04-10T12:00:00-03:00" },
          ],
          paid_from: { bank_account_id: banco.data.id },
        },
      });
      const compraId = parcelada.corpo?.data?.entry?.purchase_id ?? "-";
      const gravada = await P.emporioPurchase.findUnique({ where: { id: compraId } });
      const contas = await P.financialEntry.findMany({ where: { tenant_id: A.tenantId, related_id: compraId }, orderBy: { due_date: "asc" } });
      const saida = await P.cashMovement.findMany({ where: { tenant_id: A.tenantId, bank_account_id: banco.data.id, origin: "pagamento_compra" } });
      check("parcelada pela rota: 201, com a data informada", parcelada.status === 201 && gravada?.purchased_at.toISOString() === "2026-03-05T00:00:00.000Z", { parcelada, gravada });
      check(
        "installments chega à action: entrada e duas parcelas nos dias certos",
        contas.length === 3 &&
          contas.map((c: Dado) => `${c.due_date.toISOString().slice(0, 10)} ${Number(c.amount)}`).join("|") === "2026-03-05 800|2027-03-10 25000|2027-04-10 25000",
        contas,
      );
      check("paid_from chega à action: a entrada sai da conta", saida.length === 1 && Number(saida[0].amount) === 800, saida);

      check("sem sessão: 401 na lista", (await chamar(null, R.lista, "GET", "")).status === 401);
      check("sem sessão: 401 no cadastro", (await chamar(null, R.lista, "POST", "", corpo)).status === 401);

      const lista = await chamar(tokA, R.lista, "GET", `?establishment_id=${A.L1}&stage=disponivel`);
      check(
        "GET lista com os filtros e o resumo",
        lista.status === 200 && lista.corpo.data.machines.every((m: Dado) => m.stage === "disponivel" && m.establishment_id === A.L1) && lista.corpo.data.summary.count > 0,
        lista,
      );
      const situacao = await chamar(tokA, R.lista, "GET", "?stage=xyz");
      check("situação inválida: 422 em stage", erro(situacao, 422, "stage"), situacao);
      const ler = await chamar(tokA, R.uma, "GET", `/${d.id}`, undefined, d.id);
      check("GET de uma", ler.status === 200 && ler.corpo.data.id === d.id, ler);
      const ed = await chamar(tokA, R.uma, "PATCH", `/${d.id}`, { model: "290", year: null, price: 61000, establishment_id: A.L2, entry_mode: "owned" }, d.id);
      check(
        "PATCH parcial, sem trocar loja nem entrada",
        ed.status === 200 && ed.corpo.data.model === "290" && ed.corpo.data.year === null && ed.corpo.data.price === 61000 && ed.corpo.data.establishment_id === A.L1 && ed.corpo.data.serial === "ABC123" && ed.corpo.data.entry.mode === "purchase",
        ed,
      );
      const edRuim = await chamar(tokA, R.uma, "PATCH", `/${d.id}`, { hour_meter: "muito" }, d.id);
      check("PATCH com tipo errado: 422 em hour_meter", erro(edRuim, 422, "hour_meter"), edRuim);
      const arqCom = await chamar(tokA, R.arquivar, "POST", `/${d.id}/archive`, undefined, d.id);
      check("arquivar com compra: 409 MACHINE_HAS_ENTRY", erro(arqCom, 409, undefined, "MACHINE_HAS_ENTRY"), arqCom);
      const pid = propria.corpo?.data?.id;
      const arqPropria = await chamar(tokA, R.arquivar, "POST", `/${pid}/archive`, undefined, pid);
      check("arquivar a já era nossa: 200, sem entrada", arqPropria.status === 200 && !!arqPropria.corpo?.data?.archived_at && arqPropria.corpo.data.entry === null, arqPropria);
      const sem = await chamar(tokA, R.lista, "POST", "", {
        operation_key: chaveDeTeste("rota"), establishment_id: A.L1, machine_type: "trator", brand: "MF", model: "50X", entry_mode: "awaiting_invoice",
      });
      const arq = await chamar(tokA, R.arquivar, "POST", `/${sem.corpo?.data?.id}/archive`, undefined, sem.corpo?.data?.id);
      check("arquivar cadastro sem entrada: 200", arq.status === 200 && !!arq.corpo.data.archived_at, arq);

      check("B não lê pela rota: 404", (await chamar(tokB, R.uma, "GET", `/${d.id}`, undefined, d.id)).status === 404);
      check("B não edita pela rota: 404", (await chamar(tokB, R.uma, "PATCH", `/${d.id}`, { brand: "X" }, d.id)).status === 404);
      check("B não arquiva pela rota: 404", (await chamar(tokB, R.arquivar, "POST", `/${d.id}/archive`, undefined, d.id)).status === 404);
    });
  } finally {
    for (const id of ids.reverse()) await limparMundo(id);
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M246: cadastro e entradas das máquinas usadas passou." : `\n❌ M246: ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
