import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M247: máquinas usadas do Empório, custos da reforma: lançar, ligar conta já lançada e desfazer.
 * Roda: `npm run test:m247` (precisa do `openssl` e do Redis local).
 */

import { chaveDeTeste, limparMundo, montarMundo, novaMaquina, type MundoDeMaquina } from "./_maquina-de-teste";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";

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

const DIA = 86_400_000;
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** Mês que o teste fecha: fixo e no passado, nenhuma outra seção cai nele. */
const FECHADO = "2025-05";
const EMIT = cnpjDeTeste("11223366");
const OUTRA = cnpjDeTeste("99887755");
const DEST = cnpjDeTeste("55667799");

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const C = (await import("@/lib/actions/emporio-maquinas-custos")) as Dado;
  const M = await import("@/lib/actions/emporio-maquinas-usadas");
  const Desp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const Direto = (await import("@/lib/actions/emporio-lancamento-direto")) as Dado;
  const Notas = (await import("@/lib/actions/emporio-notas")) as Dado;
  const Comp = await import("@/lib/actions/emporio-compras");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Rec = (await import("@/lib/actions/emporio-receber")) as Dado;
  const Enc = (await import("@/lib/actions/emporio-encontro")) as Dado;
  const Est = (await import("@/lib/actions/emporio-estoque")) as Dado;
  const Dre = await import("@/lib/actions/emporio-dre");
  const { createLinkedEntry, runSerializableTenantTransaction } = await import("@/lib/financial");
  const { idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");

  const HOJE = dia(hojeEmBrasilia());
  const MES = hojeEmBrasilia().slice(0, 7);
  const ids: string[] = [];
  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  try {
    instalarPkiDeTeste(pki);
    const A = await montarMundo("C");
    ids.push(A.tenantId);
    const B = await montarMundo("D");
    ids.push(B.tenantId);
    const owner = A.owner;

    const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
    const centro = (chave: string) => runSerializableTenantTransaction(A.db, (tx: Dado) => idDoCentroDeSistema(tx, chave as Dado));
    const centroMaquinas = await centro("estoque_maquinas_usadas");
    const centroComum = await centro("a_classificar");
    const banco = await Cx.criarContaAction(A.db, owner, { name: "Banco M247", company_id: loja.company_id });
    if (!banco.ok) throw new Error(`banco: ${JSON.stringify(banco)}`);
    const bancoId = banco.data.id;

    const maquina = async (w: MundoDeMaquina = A, extra: Dado = {}) => {
      const r = (await novaMaquina(w, extra)) as Dado;
      if (!r.ok) throw new Error(`máquina: ${JSON.stringify(r)}`);
      return r.data as Dado;
    };
    const ler = async (id: string) => ((await M.lerMaquinaAction(A.db, owner, id)) as Dado).data;
    const peca = (machineId: string, extra: Dado = {}, ator = owner, w = A) =>
      C.lancarCustoAction(w.db, ator, machineId, {
        operation_key: chaveDeTeste("pc"),
        kind: "peca_estoque",
        product_id: A.produto.e,
        quantity: 2,
        ...extra,
      });
    const servico = (machineId: string, extra: Dado = {}, ator = owner, w = A) =>
      C.lancarCustoAction(w.db, ator, machineId, {
        operation_key: chaveDeTeste("sv"),
        kind: "servico",
        description: "Retífica do motor",
        supplier_id: A.fornecedorId,
        amount: 1200,
        due_date: HOJE,
        ...extra,
      });
    const avulsa = async (extra: Dado = {}, w: MundoDeMaquina = A) => {
      const r = (await Desp.criarContaAvulsaAction(w.db, w.owner, {
        establishment_id: w.L1,
        description: "Peça comprada fora",
        amount: 400,
        due_date: HOJE,
        status: "pending",
        emporio_supplier_id: w.fornecedorId,
        cost_center_id: await runSerializableTenantTransaction(w.db, (tx: Dado) => idDoCentroDeSistema(tx, "a_classificar")),
        ...extra,
      })) as Dado;
      if (!r.ok) throw new Error(`avulsa: ${JSON.stringify(r)}`);
      return r.data.entry.entry_id as string;
    };
    const paga = (extra: Dado = {}) => avulsa({ status: "paid", paid_at: new Date(), from: { bank_account_id: bancoId }, confirmar_saldo_negativo: true, ...extra });
    const ligar = (machineId: string, entryId: string, extra: Dado = {}, ator = owner, w = A) =>
      C.ligarContaAction(w.db, ator, machineId, { kind: "peca_comprada", financial_entry_id: entryId, ...extra });
    const desfazer = (machineId: string, costId: string, ator = owner, w = A) => C.desfazerCustoAction(w.db, ator, machineId, costId);
    const conta = (id: string) => P.financialEntry.findUnique({ where: { id } });
    const linhas = (machineId: string) => P.emporioUsedMachineCost.findMany({ where: { machine_id: machineId }, orderBy: { created_at: "asc" } });
    const saldo = async (lojaId = A.L1) => {
      const movs = await Est.lerMovimentos(P, [lojaId], [A.produto.productId]);
      return [...Est.saldosPorEstado(movs, new Map()).values()].reduce((s: number, n: number) => s + n, 0);
    };
    const dre = async (regime: "competencia" | "caixa") => {
      const r = (await Dre.lerDreAction(A.db, owner, { scope: "loja", id: A.L1, from: MES, to: MES, regime })) as Dado;
      if (!r.ok) throw new Error(`dre: ${JSON.stringify(r)}`);
      return r.data.lines as Dado[];
    };
    const valorDaLinha = (ls: Dado[], key: string) => ls.find((l) => l.key === key)?.amount ?? 0;

    await rodar("1. Peça do estoque", async () => {
      const m = await maquina();
      const lancamentos = await P.financialEntry.count({ where: { tenant_id: A.tenantId } });
      const despesasDaVenda = await P.saleVariableExpense.count({ where: { tenant_id: A.tenantId } });
      const r = await peca(m.id);
      check("lança a peça", r.ok, r);
      check("2 unidades a 25: custo de reforma 50", r.data?.cost_repair === 50 && r.data.cost_total === 30050, r.data);
      check("saldo do produto de 10 para 8", (await saldo()) === 8, await saldo());
      check("nenhum lançamento financeiro", (await P.financialEntry.count({ where: { tenant_id: A.tenantId } })) === lancamentos);
      check("nada do Vendeu, Pagou", (await P.saleVariableExpense.count({ where: { tenant_id: A.tenantId } })) === despesasDaVenda);
      const c = r.data?.costs[0];
      check("linha de origem estoque, com a data de hoje e o nome do produto", c?.origin === "estoque" && c.amount === 50 && c.occurred_at === hojeEmBrasilia() && c.description.includes("MAQ Filtro") && c.can_undo, c);
      const mov = await P.stockMovement.findUnique({ where: { id: c?.stock_movement_id ?? "-" } });
      check("saída utilizacao pelo custo vigente", mov?.movement_type === "utilizacao" && Number(mov.quantity) === 2 && Number(mov.unit_cost) === 25, mov);

      const d = await desfazer(m.id, c.id);
      check("desfazer a peça tira da soma", d.ok && d.data.cost_repair === 0 && d.data.costs[0].amount === null && !d.data.costs[0].can_undo, d);
      check("e o saldo volta a 10", (await saldo()) === 10, await saldo());
      const outra = await desfazer(m.id, c.id);
      check("desfazer de novo é recusado", !outra.ok && outra.status === 409, outra);
    });

    await rodar("2. Recusas da peça", async () => {
      const m = await maquina();
      const semSaldo = await peca(m.id, { quantity: 11 });
      check("além do saldo", recusa(semSaldo, "INSUFFICIENT_STOCK", "quantity", 409), semSaldo);
      const fracao = await peca(m.id, { quantity: 1.5 });
      check("fração em produto por unidade", recusa(fracao, "VALIDATION_ERROR", "quantity"), fracao);
      const zero = await peca(m.id, { quantity: 0 });
      check("quantidade zero", recusa(zero, "VALIDATION_ERROR", "quantity"), zero);
      const outraMaquina = await maquina();
      const maq = await peca(m.id, { product_id: outraMaquina.emporio_product_id, quantity: 1 });
      check("máquina como peça", recusa(maq, "USE_MACHINE_PAGE", "product_id", 409), maq);
      const semProduto = await peca(m.id, { product_id: "" });
      check("sem produto", recusa(semProduto, "VALIDATION_ERROR", "product_id"), semProduto);
      const semChave = await peca(m.id, { operation_key: "" });
      check("sem chave", recusa(semChave, "VALIDATION_ERROR", "operation_key"), semChave);
      const tipo = await peca(m.id, { kind: "gasolina" });
      check("tipo inválido", recusa(tipo, "VALIDATION_ERROR", "kind"), tipo);
      const futura = await peca(m.id, { occurred_at: new Date(Date.now() + 3 * DIA) });
      check("data futura: 422", recusa(futura, "VALIDATION_ERROR", "occurred_at", 422), futura);

      const cat = await A.db.productCategory.create({ data: scoped({ name: `M247 ${chaveDeTeste("cat")}` }) });
      const semCusto = await A.db.product.create({ data: scoped({ name: "M247 sem custo", category_id: cat.id, unit: "unidade" }) });
      const ep = await A.db.emporioProduct.create({ data: scoped({ product_id: semCusto.id, base_unit: "unidade", internal_code: chaveDeTeste("sc"), created_in_emporio: true }) });
      await A.db.stockMovement.create({ data: scoped({ product_id: semCusto.id, establishment_id: A.L1, movement_type: "implantacao", quantity: 5, occurred_at: new Date() }) });
      const sc = await peca(m.id, { product_id: ep.id });
      check("produto sem custo no estoque", recusa(sc, "PART_WITHOUT_COST", "product_id", 422), sc);
      check("nenhuma linha nas recusas", (await linhas(m.id)).length === 0);
      const vend = await peca(m.id, {}, A.vendSemChave);
      check("vendedor sem a chave: 403", recusa(vend, "FORBIDDEN", undefined, 403), vend);
    });

    await rodar("2b. Valor que não cabe na coluna", async () => {
      // A loja 2 permite estoque negativo: lá o saldo não segura a quantidade.
      const m = await maquina(A, { establishment_id: A.L2 });
      const tentar = async (p: () => Promise<Dado>) => p().catch((e: unknown) => ({ ok: false, code: `EXCECAO ${(e as { code?: string }).code ?? ""}` }));
      const qtd = (await tentar(() => peca(m.id, { quantity: 1e11 }))) as Dado;
      check("quantidade da peça", recusa(qtd, "VALIDATION_ERROR", "quantity", 422) && /grande demais/.test(qtd.message), qtd);
      // A conta nova já é guardada pela conta avulsa (validarContaAvulsa).
      const valor = (await tentar(() => servico(m.id, { amount: 1e10 }))) as Dado;
      check("valor da conta", recusa(valor, "VALIDATION_ERROR", "amount", 422), valor);
      check("nenhuma linha", (await linhas(m.id)).length === 0);
    });

    await rodar("3. Serviço com conta nova e a DRE", async () => {
      const m = await maquina();
      await peca(m.id);
      const antes = await dre("competencia");
      const r = await servico(m.id);
      check("lança o serviço", r.ok, r);
      check("custo de reforma 1250", r.data?.cost_repair === 1250, r.data?.cost_repair);
      const c = r.data?.costs.find((x: Dado) => x.origin === "conta");
      const e = await conta(c?.financial_entry_id ?? "-");
      check(
        "conta pendente no centro das máquinas, com o fornecedor, na loja da máquina",
        e?.status === "pending" && e.emporio_cost_center_id === centroMaquinas && e.emporio_supplier_id === A.fornecedorId && e.establishment_id === A.L1 && Number(e.amount) === 1200 && e.emporio_manual,
        e,
      );
      check("a ficha mostra a situação da conta", c?.entry_status === "pending" && c.can_undo && c.amount === 1200 && c.description === "Retífica do motor", c);
      const depois = await dre("competencia");
      check("DRE: as linhas não mudam com o serviço", JSON.stringify(antes) === JSON.stringify(depois), { antes, depois });

      const caixaAntes = valorDaLinha(await dre("caixa"), "pagamento_mercadorias");
      const pag = await Desp.pagarDespesasAction(A.db, owner, { entry_ids: [e.id], paid_at: new Date(), from: { bank_account_id: bancoId }, confirmar_saldo_negativo: true });
      check("paga a conta", pag.ok, pag);
      const caixaDepois = valorDaLinha(await dre("caixa"), "pagamento_mercadorias");
      check("regime de caixa: entra em pagamento de mercadorias", Math.abs(caixaDepois - caixaAntes) === 1200, { caixaAntes, caixaDepois });
      const lida = await ler(m.id);
      const paga_ = lida.costs.find((x: Dado) => x.id === c.id);
      check("conta paga não se desfaz pela ficha", paga_?.can_undo === false && paga_.entry_status === "paid", paga_);
      const d = await desfazer(m.id, c.id);
      check("desfazer conta paga: COST_PAID", recusa(d, "COST_PAID", undefined, 409), d);
    });

    await rodar("4. Desfazer a conta em aberto", async () => {
      const m = await maquina();
      const r = await servico(m.id, { kind: "pintura" });
      const c = r.data.costs[0];
      const d = await desfazer(m.id, c.id);
      check("desfaz", d.ok && d.data.cost_repair === 0, d);
      const e = await conta(c.financial_entry_id);
      check("a conta é cancelada pelo sistema", e?.status === "cancelled" && e.emporio_archived_at === null, e);
      const volta = await Desp.desarquivarContaAction(A.db, owner, e.id);
      check("e não volta do arquivo", !volta.ok, volta);

      const r2 = await servico(m.id);
      const c2 = r2.data.costs.find((x: Dado) => !x.canceled_at);
      await Desp.cancelarContaAction(A.db, owner, { entry_id: c2.financial_entry_id, reason: "engano" });
      const d2 = await desfazer(m.id, c2.id);
      check("desfaz a linha de conta já arquivada", d2.ok, d2);
      const volta2 = await Desp.desarquivarContaAction(A.db, owner, c2.financial_entry_id);
      check("que então não volta sozinha ao centro das máquinas", !volta2.ok, volta2);
    });

    await rodar("5. A mesma chave", async () => {
      const m = await maquina();
      const antes = await P.financialEntry.count({ where: { tenant_id: A.tenantId } });
      const corpo = { operation_key: chaveDeTeste("rep") };
      const um = await servico(m.id, corpo);
      const dois = await servico(m.id, corpo);
      check("em sequência: a repetida devolve a ficha", um.ok && dois.ok && dois.data.cost_repair === 1200, dois);
      check("1 conta e 1 linha", (await P.financialEntry.count({ where: { tenant_id: A.tenantId } })) === antes + 1 && (await linhas(m.id)).length === 1);
      const par = { operation_key: chaveDeTeste("par") };
      const [x, y] = (await Promise.all([servico(m.id, par), servico(m.id, par)])) as Dado[];
      check("em paralelo: as duas respondem com a ficha", x.ok && y.ok, [x, y]);
      check("1 conta e 1 linha a mais (paralelo)", (await P.financialEntry.count({ where: { tenant_id: A.tenantId } })) === antes + 2 && (await linhas(m.id)).length === 2);
      const outra = await maquina();
      const reuso = await servico(outra.id, corpo);
      check("chave de outra máquina é recusada", recusa(reuso, "CONFLITO", "operation_key", 409), reuso);
      const antesDaPeca = await saldo();
      const chavePeca = { operation_key: chaveDeTeste("pp"), quantity: 1 };
      const [p1, p2] = (await Promise.all([peca(m.id, chavePeca), peca(m.id, chavePeca)])) as Dado[];
      check("peça em paralelo: uma saída só", p1.ok && p2.ok && (await saldo()) === antesDaPeca - 1, [p1, p2]);
    });

    await rodar("6. Recusas da conta nova", async () => {
      const m = await maquina();
      const casos: [string, Dado, string][] = [
        ["sem fornecedor", { supplier_id: null }, "supplier_id"],
        ["fornecedor que não existe", { supplier_id: "nao-existe" }, "supplier_id"],
        ["sem descrição", { description: " " }, "description"],
        ["valor zero", { amount: 0 }, "amount"],
        ["sem vencimento", { due_date: undefined }, "due_date"],
      ];
      for (const [nome, extra, field] of casos) {
        const r = await servico(m.id, extra);
        check(nome, !r.ok && r.field === field, r);
      }
      check("nenhuma linha", (await linhas(m.id)).length === 0);
    });

    await rodar("7. A conta mexida pelo A pagar, antes da venda", async () => {
      const m = await maquina();
      const r = await servico(m.id);
      const id = r.data.costs[0].financial_entry_id;
      const cor = await Desp.corrigirDespesaAction(A.db, owner, id, { amount: 1300 });
      check("corrige para 1300", cor.ok, cor);
      check("o custo acompanha", (await ler(m.id)).cost_repair === 1300);
      const arq = await Desp.cancelarContaAction(A.db, owner, { entry_id: id, reason: "teste" });
      check("arquiva", arq.ok, arq);
      check("arquivada sai da soma", (await ler(m.id)).cost_repair === 0);
      const volta = await Desp.desarquivarContaAction(A.db, owner, id);
      check("traz do arquivo", volta.ok, volta);
      check("e volta à soma", (await ler(m.id)).cost_repair === 1300);
      const recl = await Cus.reclassificarLancamentoAction(A.db, owner, id, { cost_center_id: centroComum });
      check("reclassificar conta da ficha: ENTRY_IN_MACHINE", recusa(recl, "ENTRY_IN_MACHINE", "cost_center_id", 409) && !recl.ok && recl.message.includes(m.code), recl);
    });

    await rodar("8. Ligar conta paga e desligar", async () => {
      const m = await maquina();
      const base = await dre("competencia");
      const id = await paga();
      const comConta = await dre("competencia");
      check("a conta avulsa entra na DRE", JSON.stringify(base) !== JSON.stringify(comConta));
      const lista = await C.listarContasParaLigarAction(A.db, owner, m.id, "comprada fora");
      const item = lista.data?.find((x: Dado) => x.id === id);
      check(
        "aparece para ligar",
        lista.ok && item?.amount === 400 && item.status === "paid" && item.supplier_name === "MAQ Fornecedor C" && item.installments_count === 1 && item.installments_total === 400,
        lista,
      );
      const porValor = await C.listarContasParaLigarAction(A.db, owner, m.id, "400,00");
      check("busca pelo valor", porValor.ok && porValor.data.some((x: Dado) => x.id === id), porValor);
      const porNome = await C.listarContasParaLigarAction(A.db, owner, m.id, "Fornecedor C");
      check("busca pelo fornecedor", porNome.ok && porNome.data.some((x: Dado) => x.id === id), porNome);

      const r = await ligar(m.id, id);
      check("liga", r.ok, r);
      const c = r.data?.costs[0];
      check("linha ligada, com o valor da conta", c?.origin === "conta_ligada" && c.amount === 400 && c.description === "Peça comprada fora" && r.data.cost_repair === 400, c);
      const e = await conta(id);
      check("o centro muda", e?.emporio_cost_center_id === centroMaquinas && e.status === "paid", e);
      const linha = (await linhas(m.id))[0];
      check("linked e centro anterior guardado", linha?.linked === true && linha.previous_cost_center_id === centroComum, linha);
      check("sai da DRE do mês", JSON.stringify(await dre("competencia")) === JSON.stringify(base));
      const some = await C.listarContasParaLigarAction(A.db, owner, m.id);
      check("some da lista de ligáveis", some.ok && !some.data.some((x: Dado) => x.id === id), some);

      const d = await desfazer(m.id, c.id);
      check("desliga", d.ok && d.data.cost_repair === 0, d);
      const e2 = await conta(id);
      check("volta ao centro anterior e segue paga", e2?.emporio_cost_center_id === centroComum && e2.status === "paid", e2);
      check("volta à DRE", JSON.stringify(await dre("competencia")) === JSON.stringify(comConta));
      const denovo = await ligar(m.id, id);
      check("liga de novo", denovo.ok && denovo.data.cost_repair === 400, denovo);
      const duas = await ligar(m.id, id);
      check("já ligada", recusa(duas, "COST_ALREADY_LINKED", "financial_entry_id", 409) && !duas.ok && duas.message.includes(m.code), duas);
      const outra = await maquina();
      const emOutra = await ligar(outra.id, id);
      check("já ligada a outra máquina", recusa(emOutra, "COST_ALREADY_LINKED"), emOutra);

      const aberta = await avulsa();
      const [x, y] = (await Promise.all([ligar(m.id, aberta), ligar(outra.id, aberta)])) as Dado[];
      check("duas fichas ligando a mesma conta juntas: uma só passa", [x.ok, y.ok].filter(Boolean).length === 1, [x, y]);
    });

    await rodar("9. Parcelas da mesma nota", async () => {
      await P.emporioCompany.update({ where: { id: loja.company_id }, data: { document: DEST } });
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M247 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero: 7001,
        itens: [{ codigo: "C-D1", cfop: "1653", valor: 30000 }],
        assinar: assinarCom(pki.emitente),
      }).xml;
      const imp = await Notas.importarNotaAction(A.db, owner, { file_name: "n7001.xml", content: xml });
      if (!imp.ok) throw new Error(`importar: ${JSON.stringify(imp)}`);
      const corpo = (cost_center_id: string) => ({
        establishment_id: A.L1,
        purchased_at: HOJE,
        received: true,
        items: [{ item_number: 1, destination: "despesa" }],
        cost_center_id,
        payment: { kind: "parcelas", installments: [30, 60, 90].map((n) => ({ due_date: new Date(HOJE.getTime() + n * DIA), amount: 100 })) },
      });
      const reservado = await Notas.lancarNotaAction(A.db, owner, imp.data.id, corpo(centroMaquinas));
      check("nota recebida: centro reservado", recusa(reservado, "COST_CENTER_RESERVED", "cost_center_id", 409), reservado);
      const lancada = await Notas.lancarNotaAction(A.db, owner, imp.data.id, corpo(centroComum));
      check("lança a nota", lancada.ok, lancada);
      const entradas = lancada.data.launch.entries.map((e: Dado) => e.id ?? e.entry_id) as string[];
      const links = await P.emporioReceivedInvoiceEntry.findMany({ where: { invoice_id: imp.data.id }, include: { financial_entry: true }, orderBy: { financial_entry: { due_date: "asc" } } });
      const parcelas = links.map((l: Dado) => l.financial_entry_id as string);
      check("3 parcelas", parcelas.length === 3, { entradas, parcelas });
      const m = await maquina();
      const lista = await C.listarContasParaLigarAction(A.db, owner, m.id, "NF 7001");
      check("a lista diz quantas vão juntas e o total", lista.ok && lista.data.length === 3 && lista.data.every((x: Dado) => x.installments_count === 3 && x.installments_total === 300), lista);
      const r = await ligar(m.id, parcelas[1]);
      check("ligar 1 liga as 3", r.ok && r.data.costs.length === 3 && r.data.cost_repair === 300, r);
      const centros = await P.financialEntry.findMany({ where: { id: { in: parcelas } }, select: { emporio_cost_center_id: true } });
      check("as 3 no centro das máquinas", centros.every((c: Dado) => c.emporio_cost_center_id === centroMaquinas), centros);
      const d = await desfazer(m.id, r.data.costs[0].id);
      check("desligar 1 desliga as 3", d.ok && d.data.cost_repair === 0 && d.data.costs.every((c: Dado) => c.canceled_at), d);
      const voltaram = await P.financialEntry.findMany({ where: { id: { in: parcelas } }, select: { emporio_cost_center_id: true, status: true } });
      check("as 3 no centro anterior, em aberto", voltaram.every((c: Dado) => c.emporio_cost_center_id === centroComum && c.status === "pending"), voltaram);
    });

    await rodar("10. Não ligáveis", async () => {
      const m = await maquina();
      const tentar = async (nome: string, entryId: string) => {
        const r = await ligar(m.id, entryId);
        check(nome, recusa(r, "ENTRY_NOT_LINKABLE", "financial_entry_id", 422), r);
      };
      const compra = await Comp.criarCompraAction(A.db, owner, {
        operation_key: chaveDeTeste("c"),
        establishment_id: A.L1,
        supplier_id: A.fornecedorId,
        purchased_at: new Date(),
        received: true,
        items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 1, item_total: 25 }],
        payment: { kind: "a_prazo", due_date: HOJE },
      });
      if (!compra.ok) throw new Error(`compra: ${JSON.stringify(compra)}`);
      const daCompra = await P.financialEntry.findFirst({ where: { tenant_id: A.tenantId, related_id: compra.data.id } });
      await tentar("de compra", daCompra.id);
      const fixa = await Desp.criarDespesaFixaAction(A.db, owner, {
        name: "Aluguel M247",
        amount: 100,
        due_day: 28,
        split_kind: "valor",
        splits: [{ establishment_id: A.L1, value: 100 }],
        supplier_id: A.fornecedorId,
      });
      if (!fixa.ok) throw new Error(`fixa: ${JSON.stringify(fixa)}`);
      const ocorrencia = await P.fixedExpenseOccurrence.findFirst({ where: { tenant_id: A.tenantId } });
      await tentar("fixa", ocorrencia.financial_entry_id);
      const deVenda = await createLinkedEntry(A.db, {
        entry_type: "expense", category: "Frete de entrega", amount: 10, related_module: "emporio", related_id: "venda-x", occurred_at: HOJE,
        status: "pending", due_date: HOJE, establishment_id: A.L1,
      });
      await tentar("de venda", deVenda.id);
      const cancelada = await avulsa();
      await Desp.cancelarContaAction(A.db, owner, { entry_id: cancelada, reason: "teste" });
      await tentar("cancelada", cancelada);
      await tentar("de outra loja", await avulsa({ establishment_id: A.L2 }));
      await tentar("de outra conta", await avulsa({}, B));
      await tentar("que não existe", "nao-existe");
      const semConta = await ligar(m.id, "");
      check("sem escolher a conta", recusa(semConta, "VALIDATION_ERROR", "financial_entry_id"), semConta);
      const comoPeca = await ligar(m.id, await avulsa(), { kind: "peca_estoque" });
      check("ligar não é peça do estoque", recusa(comoPeca, "VALIDATION_ERROR", "kind"), comoPeca);
      check("nenhuma linha", (await linhas(m.id)).length === 0);
      const lista = await C.listarContasParaLigarAction(A.db, owner, m.id);
      const na = [daCompra.id, ocorrencia.financial_entry_id, deVenda.id, cancelada];
      check("a lista não as oferece", lista.ok && !lista.data.some((x: Dado) => na.includes(x.id)), lista);
    });

    await rodar("11. Centro anterior desativado", async () => {
      const arvore = await Cus.listarArvoreAction(A.db, owner, {} as Dado);
      const raiz = (arvore as Dado).data.find((c: Dado) => c.parent_id === null && c.type === "despesa");
      const novo = (await Cus.criarCentroAction(A.db, owner, { name: "Oficina M247", parent_id: raiz.id } as Dado)) as Dado;
      if (!novo.ok) throw new Error(`centro: ${JSON.stringify(novo)}`);
      const m = await maquina();
      const id = await avulsa({ cost_center_id: novo.data.id });
      const r = await ligar(m.id, id);
      const off = await Cus.definirAtivoAction(A.db, owner, novo.data.id, { active: false } as Dado);
      check("desativa o centro antigo", r.ok && off.ok, off);
      const d = await desfazer(m.id, r.data.costs[0].id);
      const e = await conta(id);
      check("desligar manda para a classificar", d.ok && e?.emporio_cost_center_id === centroComum, { d, e });
    });

    await rodar("12. Mês fechado", async () => {
      const m = await maquina();
      const antiga = dia(`${FECHADO}-10`);
      const comVencimento = await avulsa({ due_date: antiga });
      const comBaixa = await paga({ paid_at: new Date(`${FECHADO}-12T15:00:00.000Z`) });
      const r = await peca(m.id, { occurred_at: antiga, quantity: 1 });
      check("antes de fechar, lança", r.ok, r);
      const linhaAntiga = r.data.costs[0].id;
      for (const kind of ["financeiro", "economico"]) {
        await P.emporioPeriodClose.create({ data: { tenant_id: A.tenantId, company_id: loja.company_id, month: FECHADO, kind, closed_at: new Date(), snapshot: {} } });
      }
      const p = await peca(m.id, { occurred_at: antiga });
      check("custo com data no mês fechado", recusa(p, "PERIODO_FECHADO", "occurred_at", 409), p);
      const s = await servico(m.id, { occurred_at: antiga });
      check("conta nova com data no mês fechado", recusa(s, "PERIODO_FECHADO", "occurred_at", 409), s);
      const l = await ligar(m.id, await avulsa(), { occurred_at: antiga });
      check("ligar com data no mês fechado", recusa(l, "PERIODO_FECHADO", "occurred_at", 409), l);
      const v = await ligar(m.id, comVencimento);
      check("ligar conta com vencimento nele", recusa(v, "PERIODO_FECHADO", "financial_entry_id", 409), v);
      check("sem trocar o centro", (await conta(comVencimento)).emporio_cost_center_id === centroComum);
      const b = await ligar(m.id, comBaixa);
      check("ligar conta com baixa nele", recusa(b, "PERIODO_FECHADO", "financial_entry_id", 409), b);
      const d = await desfazer(m.id, linhaAntiga);
      check("desfazer linha dele", recusa(d, "PERIODO_FECHADO", "occurred_at", 409), d);
      check("a peça continua lançada", (await ler(m.id)).cost_repair === 25);
    });

    await rodar("13. O centro é só da ficha", async () => {
      const reservado = (r: Dado, field = "cost_center_id") => recusa(r, "COST_CENTER_RESERVED", field, 409);
      const a = await Desp.criarContaAvulsaAction(A.db, owner, {
        establishment_id: A.L1, description: "x", amount: 1, due_date: HOJE, status: "pending", emporio_supplier_id: A.fornecedorId, cost_center_id: centroMaquinas,
        daFichaDaMaquina: true,
      });
      check("conta avulsa (nem com a marca no corpo)", reservado(a), a);
      const f = await Desp.criarDespesaFixaAction(A.db, owner, {
        name: "Fixa M247", amount: 1, due_day: 5, split_kind: "valor", splits: [{ establishment_id: A.L1, value: 1 }], supplier_id: A.fornecedorId, cost_center_id: centroMaquinas,
      });
      check("despesa fixa", reservado(f), f);
      const v = await Desp.criarRegraVariavelAction(A.db, owner, { establishment_id: A.L1, name: "Regra M247", kind: "fixo_por_venda", value: 1, cost_center_id: centroMaquinas });
      check("regra variável", reservado(v), v);
      const l = await Direto.lancarDiretoAction(A.db, owner, {
        operation_key: chaveDeTeste("ld"), nature: "saida", establishment_id: A.L1, occurred_on: hojeEmBrasilia(), amount: 1, description: "x",
        cost_center_id: centroMaquinas, supplier_id: A.fornecedorId, place: { bank_account_id: bancoId }, confirmar_saldo_negativo: true,
      });
      check("lançamento direto", reservado(l), l);
      const rc = await Cus.reclassificarLancamentoAction(A.db, owner, await avulsa(), { cost_center_id: centroMaquinas });
      check("reclassificar", reservado(rc), rc);
    });

    await rodar("14. Máquina vendida", async () => {
      const m = await maquina();
      const r = await servico(m.id);
      const deFicha = r.data.costs[0];
      const ligada = await avulsa();
      await ligar(m.id, ligada);
      const arquivadaAntes = await avulsa();
      await ligar(m.id, arquivadaAntes);
      await Desp.cancelarContaAction(A.db, owner, { entry_id: arquivadaAntes, reason: "antes" });
      const venda = await A.db.emporioSale.create({
        data: scoped({ establishment_id: A.L1, operation_key: chaveDeTeste("venda"), number: 1, sold_at: new Date(), net_amount: 50000 }),
      });
      await A.db.emporioSaleItem.create({
        data: scoped({ sale_id: venda.id, emporio_product_id: m.emporio_product_id, presentation_id: m.presentation_id, quantity: 1, base_qty: 1, unit_price: 50000, total: 50000 }),
      });
      const vendida = (x: Dado, field: string) => recusa(x, "ENTRY_IN_SOLD_MACHINE", field, 409) && x.message.includes(m.code);
      const c = await Desp.corrigirDespesaAction(A.db, owner, ligada, { amount: 500 });
      check("corrigir é recusado", vendida(c, "amount"), c);
      const x = await Desp.cancelarContaAction(A.db, owner, { entry_id: deFicha.financial_entry_id, reason: "depois" });
      check("arquivar é recusado", vendida(x, "entry_id"), x);
      const d = await Desp.desarquivarContaAction(A.db, owner, arquivadaAntes);
      check("trazer do arquivo é recusado", vendida(d, "entry_id"), d);
      const pag = await Desp.pagarDespesasAction(A.db, owner, { entry_ids: [ligada], paid_at: new Date(), from: { bank_account_id: bancoId }, confirmar_saldo_negativo: true });
      check("pagar continua livre", pag.ok, pag);
      const l = await peca(m.id);
      check("lançar é recusado", recusa(l, "MACHINE_SOLD", undefined, 409), l);
      const lg = await ligar(m.id, await avulsa());
      check("ligar é recusado", recusa(lg, "MACHINE_SOLD", undefined, 409), lg);
      const df = await desfazer(m.id, deFicha.id);
      check("desfazer é recusado", recusa(df, "MACHINE_SOLD", undefined, 409), df);
    });

    /** Nota de despesa em 3 parcelas, lançada no centro comum; devolve os ids por vencimento. */
    const notaDeTresParcelas = async (numero: number, valores = [100, 100, 100]) => {
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M247 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens: [{ codigo: "C-D1", cfop: "1653", valor: 30000 }],
        assinar: assinarCom(pki.emitente),
      }).xml;
      const imp = await Notas.importarNotaAction(A.db, owner, { file_name: `n${numero}.xml`, content: xml });
      if (!imp.ok) throw new Error(`importar: ${JSON.stringify(imp)}`);
      const lancada = await Notas.lancarNotaAction(A.db, owner, imp.data.id, {
        establishment_id: A.L1,
        purchased_at: HOJE,
        received: true,
        items: [{ item_number: 1, destination: "despesa" }],
        cost_center_id: centroComum,
        payment: { kind: "parcelas", installments: valores.map((amount, i) => ({ due_date: new Date(HOJE.getTime() + 30 * (i + 1) * DIA), amount })) },
      });
      if (!lancada.ok) throw new Error(`lançar: ${JSON.stringify(lancada)}`);
      const links = await P.emporioReceivedInvoiceEntry.findMany({ where: { invoice_id: imp.data.id }, orderBy: { financial_entry: { due_date: "asc" } } });
      return links.map((l: Dado) => l.financial_entry_id as string);
    };
    const fechar = (month: string, kind: string) =>
      P.emporioPeriodClose.create({ data: { tenant_id: A.tenantId, company_id: loja.company_id, month, kind, closed_at: new Date(), snapshot: {} } });

    await rodar("15. Desfazer um grupo confere o mês de cada linha", async () => {
      const [a, b, c] = await notaDeTresParcelas(7002);
      await Desp.cancelarContaAction(A.db, owner, { entry_id: a, reason: "antes de ligar" });
      const m = await maquina();
      const r1 = await ligar(m.id, b, { occurred_at: dia("2025-06-10") });
      check("liga B e C com data num mês que depois fecha", r1.ok && r1.data.costs.length === 2, r1);
      await Desp.desarquivarContaAction(A.db, owner, a);
      const r2 = await ligar(m.id, a);
      check("A volta do arquivo e é ligada hoje", r2.ok && r2.data.costs.length === 3, r2);
      await fechar("2025-06", "economico");
      const linhaDeA = r2.data.costs.find((x: Dado) => x.financial_entry_id === a);
      const antes = await linhas(m.id);
      const d = await desfazer(m.id, linhaDeA.id);
      check("desfazer A é recusado pelo mês de B e C", recusa(d, "PERIODO_FECHADO", "occurred_at", 409), d);
      const depois = await linhas(m.id);
      check("nenhuma linha muda", JSON.stringify(antes) === JSON.stringify(depois) && depois.every((l: Dado) => !l.canceled_at), depois);
      const centros = await P.financialEntry.findMany({ where: { id: { in: [a, b, c] } }, select: { emporio_cost_center_id: true } });
      check("nenhuma conta muda de centro", centros.every((x: Dado) => x.emporio_cost_center_id === centroMaquinas), centros);
    });

    await rodar("16. O Histórico diz quantas parcelas saíram", async () => {
      const [a] = await notaDeTresParcelas(7003);
      const m = await maquina();
      const r = await ligar(m.id, a);
      await desfazer(m.id, r.data.costs[0].id);
      const h = await P.emporioAuditLog.findFirst({ where: { tenant_id: A.tenantId, action: "maquina.custo.desfazer", target_id: m.id } });
      check("resumo com 3 parcelas e o total", !!h && h.summary.includes("3 parcelas") && h.summary.includes("300,00"), h?.summary);
    });

    await rodar("16b. undo_group: o que sai junto no desfazer", async () => {
      const linhaDe = (ficha: Dado, entryId: string) => ficha.costs.find((x: Dado) => x.financial_entry_id === entryId);
      const grupoDe = (ficha: Dado, entryId: string) => linhaDe(ficha, entryId)?.undo_group;

      const tres = await notaDeTresParcelas(7004, [50, 100, 150]);
      const m = await maquina();
      await peca(m.id);
      await servico(m.id);
      const solta = await avulsa({ description: "Conta única" });
      await ligar(m.id, solta);
      const r = await ligar(m.id, tres[0]);
      check(
        "três parcelas: count 3 e o total 300 em CADA uma",
        r.ok && tres.every((id: string) => JSON.stringify(grupoDe(r.data, id)) === '{"count":3,"total":300}'),
        r.ok ? r.data.costs.map((c: Dado) => c.undo_group) : r,
      );
      const outras = r.data.costs.filter((c: Dado) => !tres.includes(c.financial_entry_id));
      check("peça, conta da ficha e conta única ligada: nulo", outras.length === 3 && outras.every((c: Dado) => c.undo_group === null), outras);
      const d = await desfazer(m.id, linhaDe(r.data, tres[1]).id);
      const saiu = d.data.costs.filter((c: Dado) => c.canceled_at);
      check("o desfazer tira exatamente o grupo", d.ok && saiu.map((c: Dado) => c.financial_entry_id).sort().join() === [...tres].sort().join(), saiu);
      check("linha desfeita: nulo", saiu.every((c: Dado) => c.undo_group === null), saiu);

      // Mesma nota, centros anteriores diferentes: a primeira parcela vem de outro centro.
      const [a, b, c] = await notaDeTresParcelas(7005, [50, 100, 150]);
      await P.financialEntry.update({ where: { id: a }, data: { emporio_cost_center_id: await centro("frete") } });
      const m2 = await maquina();
      await ligar(m2.id, b);
      const r2 = await ligar(m2.id, a);
      check("três linhas da mesma nota na ficha", r2.ok && r2.data.costs.length === 3, r2);
      check(
        "B e C formam um grupo (2, 250); A, de outro centro, fica sozinha",
        JSON.stringify([grupoDe(r2.data, a), grupoDe(r2.data, b), grupoDe(r2.data, c)]) === '[null,{"count":2,"total":250},{"count":2,"total":250}]',
        r2.data.costs.map((x: Dado) => x.undo_group),
      );
      const d2 = await desfazer(m2.id, linhaDe(r2.data, c).id);
      check(
        "desfazer C tira B e C, e A fica",
        d2.ok && !linhaDe(d2.data, a).canceled_at && !!linhaDe(d2.data, b).canceled_at && !!linhaDe(d2.data, c).canceled_at && d2.data.cost_repair === 50,
        d2,
      );
    });

    await rodar("17. Arquivar com linha cuja conta está arquivada", async () => {
      const semEntrada = () => maquina(A, { entry_mode: "awaiting_invoice", entry_date: undefined, entry_cost: undefined });
      for (const origem of ["conta da ficha", "conta ligada"]) {
        const m = await semEntrada();
        const r = origem === "conta da ficha" ? await servico(m.id) : await ligar(m.id, await avulsa());
        const c = r.data.costs[0];
        await Desp.cancelarContaAction(A.db, owner, { entry_id: c.financial_entry_id, reason: "teste" });
        const arq = await M.arquivarMaquinaAction(A.db, owner, m.id);
        check(`${origem}: arquivar a máquina é recusado`, recusa(arq, "MACHINE_HAS_COST", undefined, 409), arq);
        const d = await desfazer(m.id, c.id);
        check(`${origem}: desfazer a linha de conta arquivada funciona`, d.ok && d.data.costs[0].canceled_at !== null, d);
        const arq2 = await M.arquivarMaquinaAction(A.db, owner, m.id);
        check(`${origem}: depois arquiva`, arq2.ok && !!arq2.data.archived_at, arq2);
      }
    });

    await rodar("18. Desfazer conta em aprovação ou em encontro de contas", async () => {
      const fin = await prisma.user.create({
        data: { tenant_id: A.tenantId, name: "M247 fin", email: `m247-fin-${chaveDeTeste("u")}@teste.local`, password_hash: "x", role: "OPERADOR", emporio_role: "financeiro" },
      });
      await P.emporioSettings.upsert({
        where: { tenant_id: A.tenantId },
        create: { tenant_id: A.tenantId, fiado_due_days: 30, fiado_block_after_days: 365, payment_approval_limit: 50 },
        update: { payment_approval_limit: 50 },
      });
      const m = await maquina();
      const r = await servico(m.id);
      const c = r.data.costs[0];
      const pedido = await Desp.pagarDespesasAction(A.db, { id: fin.id, role: "OPERADOR" }, {
        entry_ids: [c.financial_entry_id], paid_at: new Date(), from: { bank_account_id: bancoId }, confirmar_saldo_negativo: true,
      });
      check("o pagamento vira pedido de aprovação", pedido.ok && pedido.data.waiting_approval === true, pedido);
      const d = await desfazer(m.id, c.id);
      check("conta em aprovação", recusa(d, "CONTA_EM_APROVACAO", "financial_entry_id", 409), d);
      await P.emporioSettings.update({ where: { tenant_id: A.tenantId }, data: { payment_approval_limit: null } });

      const cliente = await P.emporioCustomer.create({ data: { tenant_id: A.tenantId, name: "M247 Ana", phone: "11988887777", document: "123.456.789-09" } });
      const forn = await P.emporioSupplier.create({ data: { tenant_id: A.tenantId, kind: "externo", name: "M247 Ana ME", document: "12345678909" } });
      const receita = await centro("receitas_a_classificar");
      const rec = await Rec.criarContaAReceberAction(A.db, owner, {
        establishment_id: A.L1, cost_center_id: receita, description: "A receber da Ana", amount: 100, issued_on: HOJE,
        parcelas: [{ amount: 100, due_date: HOJE }], customer_id: cliente.id,
      });
      if (!rec.ok) throw new Error(`receber: ${JSON.stringify(rec)}`);
      const r2 = await servico(m.id, { supplier_id: forn.id });
      const c2 = r2.data.costs.find((x: Dado) => x.financial_entry_id !== c.financial_entry_id);
      const enc = await Enc.compensarClienteFornecedorAction(A.db, owner, {
        operation_key: chaveDeTeste("enc"), company_id: loja.company_id, customer_id: cliente.id, supplier_id: forn.id,
        receivables: [{ entry_id: rec.data.entries[0].id, amount: 100 }], payables: [{ entry_id: c2.financial_entry_id, amount: 100 }],
      });
      check("faz o encontro de contas", enc.ok, enc);
      const d2 = await desfazer(m.id, c2.id);
      check("conta em encontro vivo", recusa(d2, "TEM_ENCONTRO", "financial_entry_id", 409), d2);
      check("as linhas seguem ativas", (await linhas(m.id)).every((l: Dado) => !l.canceled_at));
    });

    await rodar("19. A unidade da tela na peça", async () => {
      const m = await maquina();
      const antes = await saldo();
      const velha = await peca(m.id, { quantity: 1, base_unit: "quilograma" });
      check("unidade diferente: UNIT_CHANGED", recusa(velha, "UNIT_CHANGED", undefined, 409), velha);
      check("nada sai do estoque", (await saldo()) === antes && (await linhas(m.id)).length === 0);
      const certa = await peca(m.id, { quantity: 1, base_unit: "unidade" });
      check("a unidade certa passa", certa.ok, certa);
    });

    await rodar("20. Isolamento", async () => {
      const m = await maquina();
      const r = await servico(m.id);
      const c = r.data.costs[0];
      const nf = (x: Dado) => recusa(x, "NOT_FOUND", undefined, 404);
      const p = await peca(m.id, {}, B.owner, B);
      check("B não lança", nf(p), p);
      const contaDeB = await avulsa({}, B);
      const l = await ligar(m.id, contaDeB, {}, B.owner, B);
      check("B não liga", nf(l), l);
      const d = await desfazer(m.id, c.id, B.owner, B);
      check("B não desfaz", nf(d), d);
      const lista = await C.listarContasParaLigarAction(B.db, B.owner, m.id);
      check("B não lista", nf(lista), lista);
      const mb = await maquina(B);
      const outroCusto = await desfazer(mb.id, c.id, B.owner, B);
      check("B não desfaz pela ficha dele a linha de A", nf(outroCusto), outroCusto);
      const fornecedor = await servico(mb.id, {}, B.owner, B);
      check("B não usa fornecedor de A", !fornecedor.ok && fornecedor.field === "supplier_id", fornecedor);
      const parte = await peca(mb.id, {}, B.owner, B);
      check("B não usa produto de A", nf(parte), parte);
      check("nada mudou em A", (await ler(m.id)).cost_repair === 1200);
    });

    await rodar("21. Rotas dos custos", async () => {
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
      const tokA = await token(owner.id);
      const tokB = await token(B.owner.id);

      const R = {
        custos: () => import("@/app/api/v1/emporio/used-machines/[id]/costs/route"),
        custo: () => import("@/app/api/v1/emporio/used-machines/[id]/costs/[costId]/route"),
        ligaveis: () => import("@/app/api/v1/emporio/used-machines/[id]/linkable-entries/route"),
      };
      const chamar = async (tok: string | null, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "DELETE", caminho: string, params: Dado, corpo?: unknown) => {
        const mod = await rota();
        const req = new Request(`http://localhost/api/v1/emporio/used-machines/${caminho}`, {
          method: metodo,
          headers: { "content-type": "application/json" },
          ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        });
        const res: Response = await withBearer(tok, (): Promise<Response> => mod[metodo](req, { params: Promise.resolve(params) }));
        return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
      };
      const erro = (r: Dado, status: number, field?: string, code?: string) =>
        r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

      const m = await maquina();
      const lancar = (corpo: Dado, tok: string | null = tokA) => chamar(tok, R.custos, "POST", `${m.id}/costs`, { id: m.id }, corpo);
      const hoje = hojeEmBrasilia();

      const corpoPeca = { operation_key: chaveDeTeste("rp"), kind: "peca_estoque", product_id: A.produto.e, presentation_id: null, quantity: 1, base_unit: "unidade", occurred_at: "2026-02-03" };
      const p = await lancar(corpoPeca);
      const linhaPeca = p.corpo?.data?.costs.find((c: Dado) => c.origin === "estoque");
      check("peça: 201, com a data de calendário informada", p.status === 201 && linhaPeca?.amount === 25 && linhaPeca.occurred_at === "2026-02-03", p);
      const velha = await lancar({ ...corpoPeca, operation_key: chaveDeTeste("rp"), base_unit: "quilograma" });
      check("unidade velha: 409 UNIT_CHANGED", erro(velha, 409, undefined, "UNIT_CHANGED"), velha);
      const apres = await lancar({ ...corpoPeca, operation_key: chaveDeTeste("rp"), presentation_id: A.produto.p });
      check("presentation_id chega à action", erro(apres, 422, "presentation_id"), apres);

      const corpoConta = { operation_key: chaveDeTeste("rc"), kind: "servico", description: "Solda pela rota", supplier_id: A.fornecedorId, amount: 300, due_date: hoje };
      const c = await lancar(corpoConta);
      const linhaConta = c.corpo?.data?.costs.find((x: Dado) => x.origin === "conta");
      const e = await conta(linhaConta?.financial_entry_id ?? "-");
      check("conta: 201, fornecedor, valor e vencimento", c.status === 201 && linhaConta?.amount === 300 && e?.emporio_supplier_id === A.fornecedorId && e.due_date.toISOString().slice(0, 10) === hoje, { c, e });
      const rep = await lancar(corpoConta);
      check("a chave repetida não grava de novo", rep.status === 201 && rep.corpo.data.costs.length === c.corpo.data.costs.length, rep);

      const txt = await lancar({ ...corpoConta, operation_key: chaveDeTeste("rc"), amount: "muito" });
      check("amount em texto: 422 em amount", erro(txt, 422, "amount", "VALIDATION_ERROR") && /valor/i.test(txt.corpo.error.message), txt);
      const qtd = await lancar({ ...corpoPeca, operation_key: chaveDeTeste("rp"), quantity: "2" });
      check("quantity em texto: 422 em quantity", erro(qtd, 422, "quantity"), qtd);
      const data = await lancar({ ...corpoConta, operation_key: chaveDeTeste("rc"), due_date: "amanhã" });
      check("due_date inválida: 422 em due_date", erro(data, 422, "due_date"), data);
      for (const ruim of ["2026-02-31", "05/12/2026"]) {
        const venc = await lancar({ ...corpoConta, operation_key: chaveDeTeste("rc"), due_date: ruim });
        check(`vencimento ${ruim}: 422 em due_date`, erro(venc, 422, "due_date"), venc);
        const dia_ = await lancar({ ...corpoConta, operation_key: chaveDeTeste("rc"), occurred_at: ruim });
        check(`dia do custo ${ruim}: 422 em occurred_at`, erro(dia_, 422, "occurred_at"), dia_);
      }
      const comHora = await lancar({ ...corpoConta, operation_key: chaveDeTeste("rc"), occurred_at: "2026-02-28T12:00:00-03:00", due_date: "2027-02-28T12:00:00.000Z" });
      const nova = comHora.corpo?.data?.costs.find((x: Dado) => x.occurred_at === "2026-02-28");
      check("ISO completo grava o dia certo", comHora.status === 201 && (await conta(nova?.financial_entry_id ?? "-"))?.due_date.toISOString().startsWith("2027-02-28"), comHora);
      const tipo = await lancar({ ...corpoConta, operation_key: chaveDeTeste("rc"), kind: undefined });
      check("sem kind: 422 em kind", erro(tipo, 422, "kind"), tipo);
      const marca = await lancar({ ...corpoConta, operation_key: chaveDeTeste("rc"), daFichaDaMaquina: false, cost_center_id: centroComum });
      const ultima = marca.corpo?.data?.costs.filter((x: Dado) => x.origin === "conta").at(-1);
      check("centro e marca interna no corpo são ignorados", marca.status === 201 && (await conta(ultima?.financial_entry_id ?? "-"))?.emporio_cost_center_id === centroMaquinas, marca);

      const solta = await avulsa({ description: "Conta para ligar pela rota" });
      const lista = await chamar(tokA, R.ligaveis, "GET", `${m.id}/linkable-entries?q=pela%20rota`, { id: m.id });
      check("GET linkable-entries usa o q", lista.status === 200 && lista.corpo.data.length === 1 && lista.corpo.data[0].id === solta, lista);
      const ligada = await lancar({ kind: "peca_comprada", financial_entry_id: solta, description: "Ligada pela rota" });
      const linhaLigada = ligada.corpo?.data?.costs.find((x: Dado) => x.origin === "conta_ligada");
      check("com financial_entry_id liga, sem chave: 201", ligada.status === 201 && linhaLigada?.financial_entry_id === solta && linhaLigada.description === "Ligada pela rota", ligada);
      const duas = await lancar({ kind: "peca_comprada", financial_entry_id: solta });
      check("o segundo toque: COST_ALREADY_LINKED", erro(duas, 409, "financial_entry_id", "COST_ALREADY_LINKED"), duas);
      const vazia = await lancar({ kind: "peca_comprada", financial_entry_id: "" });
      check("financial_entry_id vazio é ligar sem conta", erro(vazia, 422, "financial_entry_id"), vazia);

      check("sem sessão: 401", (await lancar(corpoPeca, null)).status === 401);
      const deB = await lancar({ ...corpoPeca, operation_key: chaveDeTeste("rb") }, tokB);
      check("B não lança pela rota: 404", deB.status === 404, deB);
      const ligaB = await lancar({ kind: "servico", financial_entry_id: solta }, tokB);
      check("B não liga pela rota: 404", ligaB.status === 404, ligaB);
      const listaB = await chamar(tokB, R.ligaveis, "GET", `${m.id}/linkable-entries`, { id: m.id });
      check("B não lista pela rota: 404", listaB.status === 404, listaB);
      const params = { id: m.id, costId: linhaPeca?.id };
      const delB = await chamar(tokB, R.custo, "DELETE", `${m.id}/costs/${params.costId}`, params);
      check("B não desfaz pela rota: 404", delB.status === 404, delB);
      const del = await chamar(tokA, R.custo, "DELETE", `${m.id}/costs/${params.costId}`, params);
      check("DELETE desfaz", del.status === 200 && !!del.corpo.data.costs.find((x: Dado) => x.id === params.costId)?.canceled_at, del);
      const denovo = await chamar(tokA, R.custo, "DELETE", `${m.id}/costs/${params.costId}`, params);
      check("desfazer de novo: 409 COST_CANCELED", erro(denovo, 409, undefined, "COST_CANCELED"), denovo);
    });
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
    for (const id of ids.reverse()) await limparMundo(id);
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M247: custos das máquinas usadas passou." : `\n❌ M247: ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
