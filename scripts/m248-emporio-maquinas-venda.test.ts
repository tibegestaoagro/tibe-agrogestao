import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M248: máquinas usadas do Empório, a venda pelo custo da ficha e as recusas nos outros caminhos.
 * Roda: `npm run test:m248` (precisa do Redis local).
 */

import { chaveDeTeste, limparMundo, montarMundo, novaMaquina } from "./_maquina-de-teste";
import { abrirTurnoDeTeste } from "./_emporio-turno";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 300)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 5).join(" | ") : String(e));
  }
}

const recusa = (r: Dado, code: string, field?: string, status?: number) =>
  !r.ok && r.code === code && (field === undefined || r.field === field) && (status === undefined || r.status === status);

async function main() {
  const { prisma, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const M = (await import("@/lib/actions/emporio-maquinas-usadas")) as Dado;
  const C = (await import("@/lib/actions/emporio-maquinas-custos")) as Dado;
  const { isSerializableConflict } = await import("@/lib/financial");
  const V = (await import("@/lib/actions/emporio-vendas")) as Dado;
  const Orc = (await import("@/lib/actions/emporio-orcamentos")) as Dado;
  const Transf = (await import("@/lib/actions/emporio-transferencias")) as Dado;
  const Est = (await import("@/lib/actions/emporio-estoque")) as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const Prod = (await import("@/lib/actions/emporio-producao")) as Dado;
  const Conv = (await import("@/lib/actions/emporio-conversao")) as Dado;
  const Comp = (await import("@/lib/actions/emporio-compras")) as Dado;
  const Desp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Direto = (await import("@/lib/actions/emporio-lancamento-direto")) as Dado;
  const Dre = (await import("@/lib/actions/emporio-dre")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Catalogo = (await import("@/app/(dashboard)/emporio/_components/catalogo-venda")) as Dado;
  const Estado = (await import("@/app/(dashboard)/emporio/_components/venda-estado")) as Dado;
  const { idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");

  const HOJE = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);
  const MES = hojeEmBrasilia().slice(0, 7);
  const ids: string[] = [];
  try {
    const A = await montarMundo("E");
    ids.push(A.tenantId);
    const owner = A.owner;
    for (const loja of [A.L1, A.L2]) await abrirTurnoDeTeste(A.db, owner, loja);
    // Cada máquina base gasta 2 peças.
    for (const establishment_id of [A.L1, A.L2]) {
      const r = await Est.registrarContagemAction(A.db, owner, { establishment_id, emporio_product_id: A.produto.e, loose_qty: 200, reason: "teste" });
      if (!r.ok) throw new Error(`contagem: ${JSON.stringify(r)}`);
    }
    const precoDaPeca = await Cat.definirPrecoAction(A.db, owner, { establishment_id: A.L1, presentation_id: A.produto.p, price: 40 });
    if (!precoDaPeca.ok) throw new Error(`preço da peça: ${JSON.stringify(precoDaPeca)}`);
    const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
    const centro = (chave: string) => runSerializableTenantTransaction(A.db, (tx: Dado) => idDoCentroDeSistema(tx, chave as Dado));
    const centroComum = await centro("a_classificar");
    const banco = await Cx.criarContaAction(A.db, owner, { name: "Banco M248", company_id: loja.company_id });
    if (!banco.ok) throw new Error(`banco: ${JSON.stringify(banco)}`);
    const bancoId = banco.data.id;
    const outroCliente = await P.emporioCustomer.create({ data: { tenant_id: A.tenantId, name: "M248 Bia", person_kind: "pf", phone: "11977776666" } });

    const ler = async (id: string) => ((await M.lerMaquinaAction(A.db, owner, id)) as Dado).data;
    const apresentacaoDe = async (emporioProductId: string) =>
      (await P.productPresentation.findFirst({ where: { emporio_product_id: emporioProductId } })).id as string;

    const servico = (machineId: string, amount: number, extra: Dado = {}) =>
      C.lancarCustoAction(A.db, owner, machineId, {
        operation_key: chaveDeTeste("sv"),
        kind: "servico",
        description: "Serviço na máquina",
        supplier_id: A.fornecedorId,
        amount,
        due_date: HOJE,
        ...extra,
      });
    const peca = (machineId: string, extra: Dado = {}) =>
      C.lancarCustoAction(A.db, owner, machineId, { operation_key: chaveDeTeste("pc"), kind: "peca_estoque", product_id: A.produto.e, quantity: 2, ...extra });

    /** A máquina base: compra 50.000 + frete 800 + serviço 1.200 + peça 50 = 52.050, preço 60.000. */
    const base = async (extra: Dado = {}) => {
      const r = (await novaMaquina(A, {
        entry_mode: "purchase",
        entry_date: undefined,
        entry_cost: undefined,
        price: 60000,
        stage: "disponivel",
        purchase: {
          supplier_id: A.fornecedorId,
          purchased_at: new Date(),
          received: true,
          freight: 800,
          item_total: 50000,
          payment: { kind: "a_prazo", due_date: HOJE },
        },
        ...extra,
      })) as Dado;
      if (!r.ok) throw new Error(`máquina: ${JSON.stringify(r)}`);
      const s = await servico(r.data.id, 1200);
      const p = await peca(r.data.id);
      if (!s.ok || !p.ok) throw new Error(`custos: ${JSON.stringify([s, p])}`);
      const d = await ler(r.data.id);
      return { ...d, presentation_id: await apresentacaoDe(d.emporio_product_id) } as Dado;
    };

    const item = (m: Dado, extra: Dado = {}) => ({ emporio_product_id: m.emporio_product_id, presentation_id: m.presentation_id, quantity: 1, unit_price: 60000, ...extra });
    const comum = (quantity = 1) => ({ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity, unit_price: 40 });
    const total = (items: Dado[]) => items.reduce((s, i) => s + i.quantity * i.unit_price, 0);
    const corpo = (items: Dado[], extra: Dado = {}) => ({
      operation_key: chaveDeTeste("vd"),
      establishment_id: A.L1,
      customer_id: A.clienteId,
      items,
      payments: [{ kind: "fiado", amount: extra.amount ?? total(items) }],
      ...extra,
    });
    const vender = (items: Dado[], extra: Dado = {}) => V.venderAction(A.db, owner, corpo(items, extra));
    const cancelar = (saleId: string) => V.cancelarVendaAction(A.db, owner, saleId, { reason: "teste" });
    const vivas = (saleId: string) => P.stockMovement.count({ where: { sale_id: saleId, movement_type: "venda", canceled_at: null } });
    const contagem = async () => ({
      vendas: await P.emporioSale.count({ where: { tenant_id: A.tenantId } }),
      movimentos: await P.stockMovement.count({ where: { tenant_id: A.tenantId } }),
      lancamentos: await P.financialEntry.count({ where: { tenant_id: A.tenantId } }),
    });
    const nadaGravado = async (nome: string, antes: Dado) => {
      const depois = await contagem();
      check(`${nome}: nada gravado`, JSON.stringify(antes) === JSON.stringify(depois), { antes, depois });
    };
    const dre = async () => {
      const r = (await Dre.lerDreAction(A.db, owner, { scope: "loja", id: A.L1, from: MES, to: MES, regime: "competencia" })) as Dado;
      if (!r.ok) throw new Error(`dre: ${JSON.stringify(r)}`);
      return Object.fromEntries((r.data.lines as Dado[]).map((l) => [l.key, l.amount ?? 0])) as Record<string, number>;
    };

    await rodar("1. Venda pelo custo da ficha e a DRE", async () => {
      const antes = await dre();
      const m = await base();
      check("custo da ficha 52.050", m.cost_total === 52050, m.cost_total);
      const r = await vender([item(m)]);
      check("vende", r.ok, r);
      const it = r.data?.items[0];
      check("unit_cost 52.050, nem estimado nem provisório", it?.unit_cost === 52050 && it.cost_estimated === false && it.cost_provisional === false, it);
      const lida = await ler(m.id);
      check("vendida, com margem 7950", lida.stage === "vendida" && lida.sale?.margin === 7950 && lida.sale.cost === 52050, lida.sale);
      const depois = await dre();
      const delta = (k: string) => Math.abs((depois[k] ?? 0) - (antes[k] ?? 0));
      check("CMV do mês 52.050", delta("cmv") === 52050, { antes: antes.cmv, depois: depois.cmv });
      const despesas = ["despesas_variaveis", "perdas", "despesas_fixas", "sem_classificacao", "depreciacao", "resultado_financeiro", "tributos"];
      check("nenhuma despesa a mais que antes da reforma", despesas.every((k) => delta(k) === 0), despesas.map((k) => [k, antes[k], depois[k]]));
    });

    await rodar("2. Orçamento em reforma e Disponível", async () => {
      const m = await base({ stage: "em_reforma" });
      const q = await Orc.salvarOrcamentoAction(A.db, owner, {
        operation_key: chaveDeTeste("orc"),
        establishment_id: A.L1,
        customer_id: A.clienteId,
        items: [item(m)],
      });
      check("o orçamento salva em reforma", q.ok, q);
      const antes = await contagem();
      const cedo = await vender([item(m)], { quote_id: q.data?.id });
      check("faturar em reforma: MACHINE_NOT_AVAILABLE", recusa(cedo, "MACHINE_NOT_AVAILABLE", "items", 409), cedo);
      check("a recusa diz qual máquina", cedo.message === `Marque a máquina como Disponível antes de vender (${m.code}).`, cedo.message);
      await nadaGravado("em reforma", antes);
      const ed = await M.editarMaquinaAction(A.db, owner, m.id, { stage: "disponivel" });
      check("marca Disponível", ed.ok, ed);
      const r = await vender([item(m)], { quote_id: q.data?.id });
      check("fatura com custo 52.050", r.ok && r.data.items[0].unit_cost === 52050, r);
    });

    await rodar("3. Recusas do orçamento", async () => {
      const m = await base();
      const orcar = (items: Dado[]) =>
        Orc.salvarOrcamentoAction(A.db, owner, { operation_key: chaveDeTeste("orc"), establishment_id: A.L1, customer_id: A.clienteId, items });
      const duas = await orcar([item(m), item(m)]);
      check("a máquina em duas linhas: MACHINE_QUANTITY", recusa(duas, "MACHINE_QUANTITY", "items", 422), duas);
      const qtd = await orcar([item(m, { quantity: 2 })]);
      check("quantidade 2: MACHINE_QUANTITY", recusa(qtd, "MACHINE_QUANTITY", "items", 422), qtd);
    });

    await rodar("4. Custo da empresa não muda o custo da máquina", async () => {
      const m = await base();
      await P.emporioSettings.upsert({
        where: { tenant_id: A.tenantId },
        create: { tenant_id: A.tenantId, cost_scope: "empresa" },
        update: { cost_scope: "empresa" },
      });
      const r = await vender([item(m)]);
      check("escopo empresa: o custo segue 52.050", r.ok && r.data.items[0].unit_cost === 52050, r);
      await P.emporioSettings.update({ where: { tenant_id: A.tenantId }, data: { cost_scope: "loja" } });
    });

    await rodar("5. Vendida de novo e sem entrada, na loja com estoque negativo", async () => {
      const m = await base({ establishment_id: A.L2 });
      const r = await vender([item(m)], { establishment_id: A.L2 });
      check("vende na loja 2", r.ok, r);
      const antes = await contagem();
      const outra = await vender([item(m)], { establishment_id: A.L2 });
      check("vender de novo: MACHINE_SOLD", recusa(outra, "MACHINE_SOLD", undefined, 409), outra);
      check("vendida diz qual máquina", outra.message === `Esta máquina já foi vendida (${m.code}).`, outra.message);
      await nadaGravado("vendida de novo", antes);

      const s = (await novaMaquina(A, { establishment_id: A.L2, entry_mode: "awaiting_invoice", entry_date: undefined, entry_cost: undefined, price: 60000, stage: "disponivel" })) as Dado;
      const sem = { ...s.data, presentation_id: await apresentacaoDe(s.data.emporio_product_id) };
      const antes2 = await contagem();
      const v = await vender([item(sem)], { establishment_id: A.L2 });
      check("sem entrada: MACHINE_NO_ENTRY", recusa(v, "MACHINE_NO_ENTRY", "items", 409), v);
      check("sem entrada diz qual máquina", v.message === `Lance a entrada da máquina antes de vender (${s.data.code}).`, v.message);
      await nadaGravado("sem entrada", antes2);
    });

    await rodar("6. Outra loja e máquina em duas linhas", async () => {
      const m = await base();
      // Com preço na outra loja, só a regra da máquina recusa.
      const preco = await Cat.definirPrecoAction(A.db, owner, { establishment_id: A.L2, presentation_id: m.presentation_id, price: 60000 });
      check("preço na outra loja", preco.ok, preco);
      let antes = await contagem();
      const outra = await vender([item(m)], { establishment_id: A.L2 });
      check("outra loja: MACHINE_OTHER_STORE", recusa(outra, "MACHINE_OTHER_STORE", "items", 409), outra);
      check("outra loja diz qual máquina", outra.message === `Esta máquina fica na loja MAQ E Loja 1 (${m.code}).`, outra.message);
      await nadaGravado("outra loja", antes);
      antes = await contagem();
      const duas = await vender([item(m), item(m)]);
      check("duas linhas: MACHINE_QUANTITY", recusa(duas, "MACHINE_QUANTITY", "items", 422), duas);
      await nadaGravado("duas linhas", antes);
      const qtd = await vender([item(m, { quantity: 2 })]);
      check("quantidade 2: MACHINE_QUANTITY", recusa(qtd, "MACHINE_QUANTITY", "items", 422), qtd);
      check("quantidade diz qual máquina", qtd.message === `Máquina se vende e se compra uma por vez: a quantidade é 1 (${m.code}).`, qtd.message);
    });

    await rodar("7. Acréscimo e desconto", async () => {
      const a = await base();
      const acima = await vender([item(a, { unit_price: 61000 })]);
      check("acréscimo para 61.000, mesmo custo", acima.ok && acima.data.items[0].unit_price === 61000 && acima.data.items[0].unit_cost === 52050, acima);
      const b = await base();
      const desc = await vender([{ ...item(b), unit_price: undefined, discount_pct: 5 }], { amount: 57000 });
      check("desconto de 5%, mesmo custo", desc.ok && desc.data.items[0].unit_price === 57000 && desc.data.items[0].unit_cost === 52050, desc);
    });

    await rodar("8. Depois da venda a ficha e as contas fecham", async () => {
      const m = await base();
      const avulsa = async () => {
        const r = await Desp.criarContaAvulsaAction(A.db, owner, {
          establishment_id: A.L1,
          description: "Peça comprada fora",
          amount: 400,
          due_date: HOJE,
          status: "pending",
          emporio_supplier_id: A.fornecedorId,
          cost_center_id: centroComum,
        });
        if (!r.ok) throw new Error(`avulsa: ${JSON.stringify(r)}`);
        return r.data.entry.entry_id as string;
      };
      const ligada = await avulsa();
      const lig = await C.ligarContaAction(A.db, owner, m.id, { kind: "peca_comprada", financial_entry_id: ligada });
      check("liga antes da venda", lig.ok, lig);
      const paraArquivar = (await servico(m.id, 70)).data.costs.find((c: Dado) => c.amount === 70).financial_entry_id as string;
      const arq = await Desp.cancelarContaAction(A.db, owner, { entry_id: paraArquivar, reason: "teste" });
      check("arquiva uma conta antes da venda", arq.ok, arq);
      const r = await vender([item(m)]);
      check("vende com 52.450", r.ok && r.data.items[0].unit_cost === 52450, r);

      const fechada = (x: Dado) => recusa(x, "MACHINE_SOLD", undefined, 409);
      const lancar = await servico(m.id, 10);
      check("lançar recusa", fechada(lancar), lancar);
      const ligarDepois = await C.ligarContaAction(A.db, owner, m.id, { kind: "peca_comprada", financial_entry_id: await avulsa() });
      check("ligar recusa", fechada(ligarDepois), ligarDepois);
      const desfazer = await C.desfazerCustoAction(A.db, owner, m.id, lig.data.costs.find((c: Dado) => c.origin === "conta_ligada").id);
      check("desfazer recusa", fechada(desfazer), desfazer);
      const editar = await M.editarMaquinaAction(A.db, owner, m.id, { notes: "x" });
      check("editar recusa", fechada(editar), editar);

      const contaNaVendida = (x: Dado) => recusa(x, "ENTRY_IN_SOLD_MACHINE", undefined, 409);
      const cor = await Desp.corrigirDespesaAction(A.db, owner, ligada, { amount: 500 });
      check("corrigir a conta ligada recusa", contaNaVendida(cor), cor);
      const can = await Desp.cancelarContaAction(A.db, owner, { entry_id: ligada, reason: "teste" });
      check("arquivar recusa", contaNaVendida(can), can);
      const volta = await Desp.desarquivarContaAction(A.db, owner, paraArquivar);
      check("trazer do arquivo recusa", contaNaVendida(volta), volta);
      const pag = await Desp.pagarDespesasAction(A.db, owner, { entry_ids: [ligada], paid_at: new Date(), from: { bank_account_id: bancoId }, confirmar_saldo_negativo: true });
      check("pagar a conta passa", pag.ok, pag);

      const compra = await P.emporioPurchaseItem.findFirst({ where: { emporio_product_id: m.emporio_product_id } });
      const canc = await Comp.cancelarCompraAction(A.db, owner, compra.purchase_id, { reason: "engano" });
      check("cancelar a compra da máquina vendida recusa", recusa(canc, "MACHINE_SOLD"), canc);
    });

    await rodar("9. Editar e cancelar a venda", async () => {
      const m = await base();
      const r = await vender([item(m)]);
      const ed = await V.editarVendaAction(A.db, owner, r.data.id, {
        operation_key: chaveDeTeste("ed"),
        customer_id: outroCliente.id,
        items: [item(m)],
        payments: [{ kind: "fiado", amount: 60000 }],
      });
      check("edita o cliente, mesmo custo", ed.ok && ed.data.customer_id === outroCliente.id && ed.data.items[0].unit_cost === 52050, ed);
      check("uma só movimentação de venda viva", (await vivas(r.data.id)) === 0 && (await vivas(ed.data.id)) === 1);
      const sem = await V.editarVendaAction(A.db, owner, ed.data.id, {
        operation_key: chaveDeTeste("ed"),
        items: [comum()],
        payments: [{ kind: "fiado", amount: 40 }],
      });
      check("editar tirando a máquina", sem.ok, sem);
      const aberta = await ler(m.id);
      check("a ficha reabre", aberta.stage === "disponivel" && aberta.sale === null, aberta);

      const v = await vender([item(m)]);
      const c = await cancelar(v.data.id);
      check("cancela a venda", c.ok, c);
      check("volta a disponível", (await ler(m.id)).stage === "disponivel");
      const mais = await servico(m.id, 100);
      check("aceita custo novo de 100", mais.ok && mais.data.cost_total === 52150, mais);
      const de = await vender([item(m)]);
      check("a venda seguinte grava 52.150", de.ok && de.data.items[0].unit_cost === 52150, de);
    });

    await rodar("10. Devolver e trocar", async () => {
      const m = await base();
      const r = await vender([item(m), comum()]);
      const daMaquina = r.data.items.find((i: Dado) => i.emporio_product_id === m.emporio_product_id);
      const doProduto = r.data.items.find((i: Dado) => i.emporio_product_id === A.produto.e);
      const antes = await contagem();
      for (const [nome, sale_item_id] of [["a máquina", daMaquina.id], ["o item comum", doProduto.id]]) {
        const d = await V.devolverAction(A.db, owner, r.data.id, { operation_key: chaveDeTeste("dev"), refund_kind: "abater_fiado", items: [{ sale_item_id, quantity: 1 }] });
        check(`devolver ${nome}: MACHINE_NO_RETURN`, recusa(d, "MACHINE_NO_RETURN", "items", 409), d);
        const t = await V.trocarAction(A.db, owner, r.data.id, {
          operation_key: chaveDeTeste("tr"),
          items_devolvidos: [{ sale_item_id, quantity: 1 }],
          venda: { customer_id: A.clienteId, items: [comum()], payments: [] },
        });
        check(`trocar ${nome}: MACHINE_NO_RETURN`, recusa(t, "MACHINE_NO_RETURN", "items_devolvidos", 409), t);
      }
      await nadaGravado("devolver e trocar", antes);

      // A máquina como item novo de uma troca: ficaria sem cancelamento, edição nem devolução.
      const livre = await base();
      const soComum = await vender([comum()], { payments: [{ kind: "dinheiro", amount: 40 }] });
      const antes2 = await contagem();
      const entra = await V.trocarAction(A.db, owner, soComum.data.id, {
        operation_key: chaveDeTeste("tr"),
        items_devolvidos: [{ sale_item_id: soComum.data.items[0].id, quantity: 1 }],
        venda: { customer_id: A.clienteId, items: [item(livre)], payments: [{ kind: "fiado", amount: 59960 }] },
      });
      check("máquina como item novo da troca: MACHINE_NO_RETURN", recusa(entra, "MACHINE_NO_RETURN", "items", 409), entra);
      await nadaGravado("máquina na troca", antes2);

      // A saída para o item comum da venda com máquina é editar a venda.
      const saldo = async () => (await Est.saldoDoProdutoAction(A.db, owner, A.produto.e)).data.consolidated.total_qty as number;
      const n = await base();
      const antesDaVenda = await saldo();
      const junta = await vender([item(n), comum()]);
      check("o item comum saiu do estoque", (await saldo()) === antesDaVenda - 1, { antesDaVenda, depois: await saldo() });
      const ed = await V.editarVendaAction(A.db, owner, junta.data.id, {
        operation_key: chaveDeTeste("ed"),
        items: [item(n)],
        payments: [{ kind: "fiado", amount: 60000 }],
      });
      check("editar tirando o item comum", ed.ok && ed.data.items.length === 1, ed);
      check("o estoque do item comum volta", (await saldo()) === antesDaVenda, { antesDaVenda, depois: await saldo() });
      const vendida = await ler(n.id);
      check("a máquina segue vendida com o mesmo custo", vendida.stage === "vendida" && vendida.sale?.cost === 52050, vendida.sale);
      const canc = await cancelar(ed.data.id);
      check("depois cancela", canc.ok, canc);
      const aberta = await ler(n.id);
      check("e a ficha reabre", aberta.stage === "disponivel" && aberta.sale === null, aberta);
    });

    await rodar("11. Transferência, estoque, limites e lista", async () => {
      const m = await base();
      const antes = await contagem();
      const alvo = { establishment_id: A.L1, emporio_product_id: m.emporio_product_id };
      const naFicha = (x: Dado) => recusa(x, "USE_MACHINE_PAGE", undefined, 409);
      const t = await Transf.enviarTransferenciaAction(A.db, owner, {
        operation_key: chaveDeTeste("tf"),
        origin_establishment_id: A.L1,
        destination_establishment_id: A.L2,
        items: [{ emporio_product_id: m.emporio_product_id, quantity: 1 }],
      });
      check("transferir: MACHINE_NO_TRANSFER", recusa(t, "MACHINE_NO_TRANSFER", "items", 409), t);
      const imp = await Est.implantarEstoqueAction(A.db, owner, { ...alvo, establishment_id: A.L2, loose_qty: 1, unit_cost: 1 });
      check("estoque inicial", naFicha(imp), imp);
      const cont = await Est.registrarContagemAction(A.db, owner, { ...alvo, loose_qty: 0, reason: "teste" });
      check("contagem", naFicha(cont), cont);
      const perda = await Est.registrarPerdaAction(A.db, owner, { ...alvo, quantity: 1, reason: "avaria" });
      check("perda", naFicha(perda), perda);
      const lim = await Est.definirLimitesAction(A.db, owner, { ...alvo, min_qty: 1, max_qty: 2 });
      check("limites", naFicha(lim), lim);
      const lista = await Est.encaminharParaListaAction(A.db, owner, { ...alvo, quantity: 1 });
      check("lista de compra", naFicha(lista), lista);
      await nadaGravado("estoque", antes);
    });

    await rodar("12. Produção", async () => {
      const m = await base();
      const maquinaComoResultado = await Prod.definirComposicaoAction(A.db, owner, m.emporio_product_id, {
        reference_qty: 1,
        items: [{ component_emporio_product_id: A.produto.e, quantity: 1 }],
      });
      check("composição da máquina", recusa(maquinaComoResultado, "USE_MACHINE_PAGE", undefined, 409), maquinaComoResultado);
      const cat = await A.db.productCategory.create({ data: scoped({ name: `M248 ${chaveDeTeste("cat")}` }) });
      const final = await Cat.criarProdutoEmporioAction(A.db, owner, { name: "M248 Kit", category_id: cat.id, base_unit: "unidade" });
      const comoComponente = await Prod.definirComposicaoAction(A.db, owner, final.data.id, {
        reference_qty: 1,
        items: [{ component_emporio_product_id: m.emporio_product_id, quantity: 1 }],
      });
      check("máquina como componente", recusa(comoComponente, "USE_MACHINE_PAGE", undefined, 409), comoComponente);

      // Composição gravada por fora, para a produção ter a própria recusa.
      const compor = async (resultado: string, componente: string) => {
        const c = await A.db.composition.create({ data: scoped({ emporio_product_id: resultado, reference_qty: 1 }) });
        await A.db.compositionItem.create({ data: scoped({ composition_id: c.id, component_emporio_product_id: componente, quantity: 1 }) });
      };
      await compor(final.data.id, m.emporio_product_id);
      await compor(m.emporio_product_id, A.produto.e);
      const antes = await contagem();
      const produzir = (emporio_product_id: string) =>
        Prod.produzirAction(A.db, owner, { operation_key: chaveDeTeste("pr"), establishment_id: A.L1, emporio_product_id, produced_qty: 1 });
      const p1 = await produzir(final.data.id);
      check("produzir consumindo a máquina", recusa(p1, "USE_MACHINE_PAGE", undefined, 409), p1);
      const p2 = await produzir(m.emporio_product_id);
      check("produzir a máquina", recusa(p2, "USE_MACHINE_PAGE", undefined, 409), p2);
      await nadaGravado("produção", antes);
    });

    await rodar("13. Produto, apresentação, conversão e preço", async () => {
      const m = await base();
      const naFicha = (x: Dado) => recusa(x, "USE_MACHINE_PAGE", undefined, 409);
      const ed = await Cat.editarProdutoEmporioAction(A.db, owner, m.emporio_product_id, { name: "Outro nome" });
      check("editar o produto", naFicha(ed), ed);
      const arq = await Cat.arquivarProdutoEmporioAction(A.db, owner, m.emporio_product_id, true);
      check("arquivar o produto", naFicha(arq), arq);
      const nova = await Cat.criarApresentacaoAction(A.db, owner, m.emporio_product_id, { name: "Par", base_qty: 2 });
      check("criar apresentação", naFicha(nova), nova);
      const edAp = await Cat.editarApresentacaoAction(A.db, owner, m.presentation_id, { base_qty: 2 });
      check("editar apresentação", naFicha(edAp), edAp);
      const arqAp = await Cat.arquivarApresentacaoAction(A.db, owner, m.presentation_id, true);
      check("arquivar apresentação", naFicha(arqAp), arqAp);
      const previa = await Conv.lerPreviaConversaoAction(A.db, owner, m.emporio_product_id);
      check("prévia da conversão", naFicha(previa), previa);
      const conv = await Conv.converterUnidadeAction(A.db, owner, m.emporio_product_id, { content_qty: 1 });
      check("converter", naFicha(conv), conv);
      const preco = await Cat.definirPrecoAction(A.db, owner, { establishment_id: A.L1, presentation_id: m.presentation_id, price: 61000 });
      check("definir o preço segue valendo", preco.ok && preco.data.price === 61000, preco);
      const lida = await ler(m.id);
      check("a máquina não mudou", lida.name === m.name && !lida.archived, lida);
    });

    await rodar("14. Estornar o lançamento direto ligado", async () => {
      const m = await base();
      const direto = async () => {
        const r = await Direto.lancarDiretoAction(A.db, owner, {
          operation_key: chaveDeTeste("ld"),
          nature: "saida",
          establishment_id: A.L1,
          occurred_on: hojeEmBrasilia(),
          amount: 300,
          description: "Pneu pago no balcão",
          cost_center_id: centroComum,
          supplier_id: A.fornecedorId,
          place: { bank_account_id: bancoId },
          confirmar_saldo_negativo: true,
        });
        if (!r.ok) throw new Error(`direto: ${JSON.stringify(r)}`);
        const lig = await C.ligarContaAction(A.db, owner, m.id, { kind: "pneu", financial_entry_id: r.data.entry_id });
        if (!lig.ok) throw new Error(`ligar: ${JSON.stringify(lig)}`);
        return r.data.entry_id as string;
      };
      const estornar = (entry_id: string) =>
        Direto.estornarLancamentoDiretoAction(A.db, owner, { entry_id, reason: "engano", operation_key: chaveDeTeste("es"), confirmar_saldo_negativo: true });

      const antesDaVenda = await estornar(await direto());
      check("antes da venda estorna", antesDaVenda.ok, antesDaVenda);
      const ligado = await direto();
      const v = await vender([item(m)]);
      check("vende com 52.350", v.ok && v.data.items[0].unit_cost === 52350, v);
      const foto = async () => ({
        conta: await P.financialEntry.findUnique({ where: { id: ligado }, select: { status: true, notes: true, paid_at: true } }),
        baixas: await P.financialPayment.count({ where: { entry_id: ligado } }),
        movimentos: await P.cashMovement.count({ where: { tenant_id: A.tenantId } }),
      });
      const antes = await foto();
      const depois = await estornar(ligado);
      check("depois da venda: ENTRY_IN_SOLD_MACHINE", recusa(depois, "ENTRY_IN_SOLD_MACHINE", "entry_id", 409), depois);
      check("e nada muda", JSON.stringify(await foto()) === JSON.stringify(antes), { antes, depois: await foto() });
    });

    await rodar("15. Lançar custo e vender ao mesmo tempo", async () => {
      for (let n = 1; n <= 4; n++) {
        const m = await base();
        // Alterna quem sai primeiro, para as duas ordens aparecerem.
        const lancar = () => servico(m.id, 100);
        // A venda que perde o conflito três vezes lança (vale para qualquer venda): nada foi gravado, vende de novo.
        const venda = () =>
          vender([item(m)]).catch((e: unknown) => {
            if (!isSerializableConflict(e)) throw e;
            return vender([item(m)]);
          });
        const [s, v] = n % 2 ? await Promise.all([lancar(), venda()]) : (await Promise.all([venda(), lancar()])).reverse();
        const lida = await ler(m.id);
        const gravado = v.ok ? v.data.items[0].unit_cost : null;
        const entrou = s.ok && gravado === 52150;
        const barrado = !s.ok && ["MACHINE_SOLD", "CONFLITO"].includes(s.code) && gravado === 52050;
        console.log(`  rodada ${n}: ${n % 2 ? "custo" : "venda"} saiu primeiro; o custo ${s.ok ? "entrou" : `foi recusado (${s.code})`}, a venda gravou ${gravado}`);
        check(`rodada ${n}: o custo entrou ou foi recusado, sem linha fora do gravado`, v.ok && (entrou || barrado) && lida.cost_total === gravado, { s, gravado, ficha: lida.cost_total, v: v.ok ? "ok" : v });
      }
      // A venda primeiro, de propósito: o ramo da recusa não pode depender de quem chega antes.
      const m = await base();
      const v = await vender([item(m)]);
      const s = await servico(m.id, 100);
      check("venda na frente: o custo é recusado com MACHINE_SOLD", v.ok && recusa(s, "MACHINE_SOLD", undefined, 409), { s, v });
      check("venda na frente: a ficha segue no custo gravado", (await ler(m.id)).cost_total === 52050 && v.data?.items[0].unit_cost === 52050);
    });

    await rodar("16. A vendida fica no catálogo, marcada, e a busca não a oferece", async () => {
      const m = await base();
      const catalogo = async (manter?: Set<string>) => (await Catalogo.carregarCatalogoDeVenda(A.db, [A.L1], { manter })).produtos as Dado[];
      const marca = async (id: string, manter?: Set<string>) => (await catalogo(manter)).find((p) => p.id === id)?.vendida;
      check("antes da venda, sem marca", (await marca(m.emporio_product_id)) === false);
      const r = await vender([item(m), comum()]);
      check("vende com um item comum junto", r.ok, r);
      check("vendida continua no catálogo, marcada", (await marca(m.emporio_product_id)) === true);
      check("o produto comum vendido não é marcado", (await marca(A.produto.e)) === false);
      check("na edição que a contém, sem marca", (await marca(m.emporio_product_id, new Set([m.presentation_id]))) === false);
      check("manter outra embalagem não tira a marca", (await marca(m.emporio_product_id, new Set([A.produto.p]))) === true);
      const oferecidos = (Estado.produtosParaAdicionar(await catalogo()) as Dado[]).map((p) => p.id);
      check("a busca não oferece a marcada", !oferecidos.includes(m.emporio_product_id));
      check("a busca segue oferecendo o produto comum", oferecidos.includes(A.produto.e));
      const c = await cancelar(r.data.id);
      check("cancelada a venda, sem marca", c.ok && (await marca(m.emporio_product_id)) === false, c);
    });

    await rodar("17. Duas vendas da mesma máquina ao mesmo tempo", async () => {
      // A loja 2 permite estoque negativo: lá só a trava da máquina segura a segunda venda.
      for (const [n, establishment_id] of [A.L1, A.L2, A.L1, A.L2, A.L2, A.L2].entries()) {
        const m = await base({ establishment_id });
        const venda = () => {
          const pedido = corpo([item(m)], { establishment_id });
          const tentar = () => V.venderAction(A.db, owner, pedido);
          return tentar().catch((e: unknown) => {
            if (!isSerializableConflict(e)) throw e;
            return tentar();
          });
        };
        const rs = (await Promise.all([venda(), venda()])) as Dado[];
        const certas = rs.filter((r) => r.ok);
        const barradas = rs.filter((r) => !r.ok && ["MACHINE_SOLD", "CONFLITO"].includes(r.code));
        const baixas = await P.stockMovement.count({
          where: { tenant_id: A.tenantId, movement_type: "venda", canceled_at: null, product: { emporio: { id: m.emporio_product_id } } },
        });
        const vivasDaMaquina = await P.emporioSaleItem.count({
          where: { emporio_product_id: m.emporio_product_id, sale: { status: "concluida", canceled_at: null } },
        });
        const nome = `rodada ${n + 1}, loja ${establishment_id === A.L1 ? 1 : 2}`;
        check(`${nome}: uma vende, a outra é recusada`, certas.length === 1 && barradas.length === 1, rs.map((r) => (r.ok ? "ok" : [r.code, r.message])));
        check(`${nome}: uma baixa e uma venda viva`, baixas === 1 && vivasDaMaquina === 1, { baixas, vivas: vivasDaMaquina });
      }
    });
  } finally {
    for (const id of ids.reverse()) await limparMundo(id);
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M248: venda das máquinas usadas passou." : `\n❌ M248: ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
