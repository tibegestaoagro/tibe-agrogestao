import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M279: Módulo 39 (Empório), ajustes de 28/12, a função Fiscal nas actions (Q606 a Q614).
 *
 *   npx tsx scripts/m279-emporio-fiscal.test.ts
 *
 * 1: a matriz das rotas GET. 2: o que ele faz. 3: o que ele não faz. 4: a conta que é dele.
 * 5: desfazer a nota e cancelar a compra. 6: os papéis antigos respondem como antes.
 */

import { chaveDeTeste, limparMundo, montarMundo, type AtorDeTeste } from "./_maquina-de-teste";
import { ROTAS_GET_DO_FISCAL } from "./_fiscal-matriz";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";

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

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 6).join(" | ") : String(e));
  }
}

const passou = (r: Dado) => r?.ok === true;
const barrado = (r: Dado) => r?.ok === false && r.status === 403;
const recusaExata = (r: Dado, message: string, field?: string) => barrado(r) && r.message === message && (field === undefined || r.field === field);

const PAGAR_A_PRAZO = "Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar.";
const PAGAR_PENDENTE = "Quem dá entrada não paga. Lance a conta como pendente.";
const SO_EDITA = "Você só edita a conta que lançou e que ainda não tem pagamento.";
const SO_ARQUIVA = "Você só arquiva a conta que lançou e que ainda não tem pagamento.";
const SO_DESFAZ = "Você só desfaz o lançamento que fez e que ainda não tem pagamento.";
const SO_CANCELA = "Você só cancela a compra que lançou e que ainda não tem pagamento.";

const data = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const EMIT = cnpjDeTeste("11223379");
const OUTRA_CA = cnpjDeTeste("99887779");
const DEST = cnpjDeTeste("55667779");

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const acao = async (nome: string) => (await import(`@/lib/actions/emporio-${nome}`)) as Dado;
  const [Acordos, Antec, Aprov, Aut, Cx, Cartoes, Cat, Centros, Cli, Compras, Conc, Conf, ConfR, Editar, Conv, Cred, Custo, Desp, Dre, Emp, Enc, Encontro, Entre, Equil, Equipe, Est, EstRes, Fech, Fin, Formas, Forn, Franq, Hist, Impr, Inicio, Itens, Limites, MaqAnexos, MaqCustos, Maq, Notas, Desfazer, Digitada, Orc, Primeiros, Prod, Proj, Receber, Rel, RelFin, RelTurno, Res, Turno, Transf, Vendas, Vended, MeuDia, Segm, Categ] =
    await Promise.all(
      [
        "acordos", "antecipacao", "aprovacoes", "autorizacao", "caixa", "cartoes", "catalogo", "centros-de-custo", "clientes", "compras",
        "conciliacao", "configuracoes", "configuracoes-resultado", "conta-editar", "conversao", "credito", "custo-escopo", "despesas", "dre",
        "empresas", "encargos", "encontro", "entre-empresas", "equilibrio", "equipe", "estoque", "estoque-resultado", "fechamentos",
        "financeiro", "formas-pagamento", "fornecedores", "franqueados", "historico", "impressao", "inicio", "itens", "limites",
        "maquinas-anexos", "maquinas-custos", "maquinas-usadas", "notas", "notas-desfazer", "notas-digitada", "orcamentos",
        "primeiros-passos", "producao", "projecao", "receber", "relatorios", "relatorios-financeiro", "relatorio-turno", "resultado",
        "turno", "transferencias", "vendas", "vendedores", "meu-dia", "segmentos", "categorias",
      ].map(acao),
    );
  const Material = await acao("material");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { vincularTodas, papelFiscal, papelFinanceiro, TODAS_AS_CHAVES } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");

  const ids: string[] = [];
  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  try {
    instalarPkiDeTeste(pki);
    const A = await montarMundo("F");
    ids.push(A.tenantId);
    const { owner, gestor, db } = A;
    const stamp = Date.now().toString(36);
    const mkUser = async (suf: string, extra: Dado): Promise<AtorDeTeste> => {
      const u = await P.user.create({
        data: { tenant_id: A.tenantId, name: `M279 ${suf}`, email: `m279-${suf}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...extra },
      });
      return { id: u.id, role: "OPERADOR" };
    };
    const fiscal = await mkUser("fiscal", papelFiscal());
    const financeiro = await mkUser("fin", papelFinanceiro());
    const vendedor = A.vendComChave;
    await P.user.update({ where: { id: vendedor.id }, data: { emporio_keys: [...TODAS_AS_CHAVES] } });
    await vincularTodas(P, A.tenantId, [gestor.id, vendedor.id], [A.L1, A.L2]);

    const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
    await P.emporioCompany.update({ where: { id: loja.company_id }, data: { document: DEST } });
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const banco = await Cx.criarContaAction(db, owner, { name: "Banco M279", company_id: loja.company_id });
    if (!banco.ok) throw new Error(`banco: ${JSON.stringify(banco)}`);
    const categoria = await P.productCategory.create({ data: { tenant_id: A.tenantId, name: `M279 ${stamp}` } });
    const hoje = data(new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()));

    let numero = 7900;
    /** A nota de um item, importada por `ator`. */
    const importar = async (ator: AtorDeTeste, valor = 1000) => {
      const n = ++numero;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M279 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero: n,
        itens: [{ codigo: `S${n}`, cfop: "5102", valor, quantidade: "2.0000" }],
        assinar: assinarCom(pki.emitente),
      }).xml;
      await resetLoginRateLimit("emporio-nfe", ator.id);
      return Notas.importarNotaAction(db, ator, { file_name: `n${n}.xml`, content: xml }) as Promise<Dado>;
    };
    const itensDaNota = (destino: "mercadoria" | "despesa") => [
      destino === "mercadoria"
        ? { item_number: 1, destination: destino, emporio_product_id: A.produto.e, presentation_id: A.produto.p }
        : { item_number: 1, destination: destino },
    ];
    const lancar = (ator: AtorDeTeste, nota: Dado, payment: Dado, destino: "mercadoria" | "despesa" = "mercadoria") =>
      Notas.lancarNotaAction(db, ator, nota.id, {
        establishment_id: A.L1, purchased_at: hoje, received: true, items: itensDaNota(destino),
        ...(destino === "despesa" ? { cost_center_id: centro } : {}), payment,
      }) as Promise<Dado>;
    const parcelas = () => ({ kind: "parcelas", installments: [{ due_date: data("2027-03-10"), amount: 4 }, { due_date: data("2027-04-10"), amount: 6 }] });
    const compra = (ator: AtorDeTeste, payment: Dado, extra: Dado = {}) =>
      Compras.criarCompraAction(db, ator, {
        operation_key: chaveDeTeste("m279"), establishment_id: A.L1, supplier_id: A.fornecedorId, purchased_at: hoje, received: false,
        items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 2, item_total: 50 }],
        payment, ...extra,
      }) as Promise<Dado>;
    const aPrazo = () => ({ kind: "a_prazo", due_date: data("2027-03-15") });
    const conta = (ator: AtorDeTeste, extra: Dado = {}) =>
      Desp.criarContaAvulsaAction(db, ator, {
        establishment_id: A.L1, description: `Conta ${chaveDeTeste("c")}`, amount: 100, due_date: data("2027-03-10"), status: "pending",
        emporio_supplier_id: A.fornecedorId, cost_center_id: centro, ...extra,
      }) as Promise<Dado>;
    const pagarParte = async (entryId: string) => {
      const r = (await Desp.pagarDespesasAction(db, financeiro, {
        entry_ids: [entryId], paid_at: hoje, from: { bank_account_id: banco.data.id }, valores: [{ entry_id: entryId, amount: 1 }], confirmar_saldo_negativo: true,
      })) as Dado;
      if (!r.ok) throw new Error(`pagar: ${JSON.stringify(r)}`);
      const depois = (await P.financialEntry.findUnique({ where: { id: entryId }, select: { status: true } })) as Dado;
      if (depois.status !== "pending") throw new Error("pagarParte pagou a conta inteira");
    };
    const quantosPagamentos = () => P.financialPayment.count({ where: { tenant_id: A.tenantId } }) as Promise<number>;
    const quantas = (m: string) => P[m].count({ where: { tenant_id: A.tenantId } }) as Promise<number>;

    const preco = (await Cat.definirPrecoAction(db, owner, { establishment_id: A.L1, presentation_id: A.produto.p, price: 40 })) as Dado;
    check("cenário: o preço", passou(preco), preco);
    await abrirTurnoDeTeste(db, owner, A.L1);
    const venda = (await Vendas.venderAction(db, owner, {
      operation_key: chaveDeTeste("venda"), establishment_id: A.L1, customer_id: A.clienteId,
      items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 1, unit_price: 40 }],
      payments: [{ kind: "dinheiro", amount: 40 }],
    })) as Dado;
    check("cenário: a venda do Dono", passou(venda), venda);

    await rodar("1. a matriz das rotas GET", async () => {
      const x = "nao-existe";
      const de = data("2027-01-01");
      const ate = data("2027-01-31");
      const periodo = { from: "2027-01-01", to: "2027-01-31" };
      const mes = { month: "2027-01" };
      const dre = { scope: "todas", regime: "competencia", from: "2027-01", to: "2027-01" };
      const chave = "1".repeat(44);
      const f = fiscal;
      const chamadas: Record<string, () => Promise<Dado> | Dado> = {
        "": () => ({ ok: true }),
        "bank-accounts": () => Cx.listarContasAction(db, f),
        "bank-accounts/[id]/balance-checks": () => Conc.listarSaldosInformadosAction(db, f, x),
        "bank-accounts/[id]/limits": () => Limites.listarLimitesAction(db, f, x),
        "bank-accounts/[id]/statement-imports": () => Conc.listarImportacoesAction(db, f, x),
        "bank-accounts/[id]/statement-lines": () => Conc.sugerirParesAction(db, f, x),
        boletos: () => Cx.listarBoletosAction(db, f),
        "card-acquirers": () => Cartoes.listarAdquirentesAction(db, f),
        "card-anticipations": () => Antec.listarAntecipacoesAction(db, f, {}),
        "card-fee-rates": () => Cartoes.listarTaxasAction(db, f),
        cash: () => Cx.lerCaixaAction(db, f),
        "cash/counts": () => Cx.listarConferenciasAction(db, f),
        "cash/handovers": () => Turno.listarEntregasAction(db, f),
        "cash/registers": () => Turno.listarCaixasAction(db, f, x),
        "cash/sessions": () => Turno.listarTurnosAction(db, f),
        "cash/sessions/[id]": () => Turno.lerTurnoAction(db, f, x),
        "cash/sessions/[id]/drawer-targets": () => Turno.listarGavetasDeDestinoAction(db, f, x),
        "cash/sessions/[id]/report": () => RelTurno.lerRelatorioDoTurnoAction(db, f, x),
        "cash/transfers": () => Cx.listarTransferenciasAction(db, f, { de, ate }),
        checks: () => Cx.listarChequesAction(db, f),
        companies: () => Emp.listarEmpresasAction(db, f),
        "cost-centers": () => Centros.listarArvoreAction(db, f),
        "cost-centers/[id]/entries": () => Centros.lancamentosDoCentroAction(db, f, x),
        customers: () => Cli.listarClientesAction(db, f, {}),
        "customers/[id]": () => Cli.lerClienteAction(db, f, x),
        "customers/[id]/agreements": () => Acordos.listarAcordosDoClienteAction(db, f, x),
        "customers/[id]/credit": () => Cred.lerCreditoDoClienteAction(db, f, x),
        "customers/[id]/delivery-options": () => Cli.lerOpcoesDeEntregaDoClienteAction(db, f, x),
        "customers/[id]/receipts": () => Cli.listarRecebimentosDoClienteAction(db, f, x),
        "customers/search": () => Cli.buscarClientesAction(db, f, {}),
        establishments: () => Cat.listarEstabelecimentosAction(db, f),
        "establishments/[id]": () => Cat.lerEstabelecimentoAction(db, f, A.L1),
        "establishments/[id]/authorizers": () => Aut.listarAutorizadoresDaLojaAction(db, f, x),
        "establishments/[id]/payment-methods": () => Formas.listarFormasDoBalcaoAction(db, f, x),
        "establishments/[id]/pix-accounts": () => Cx.listarContasPixDaLojaAction(db, f, x),
        "establishments/[id]/sellers": () => Vendas.listarVendedoresDaLojaAction(db, f, x),
        "finance/availability": () => RelFin.lerDisponibilidadesAction(db, f),
        "finance/cash-flow": () => Proj.lerFluxoDeCaixaAction(db, f, { de: "2027-01-01", ate: "2027-01-31" }),
        "finance/charge-rules": () => Enc.listarRegrasDeEncargoAction(db, f),
        "finance/charges": () => Enc.lerPreviaDeEncargosAction(db, f, { entry_ids: [x], date: "2027-01-01" }),
        "finance/collections": () => Cred.listarCobrancaAction(db, f),
        "finance/intercompany/position": () => Entre.lerPosicaoEntreEmpresasAction(db, f),
        "finance/offsets": () => Encontro.listarEncontrosAction(db, f),
        "finance/offsets/candidates": () => Encontro.listarParesParaEncontroAction(db, f, { company_id: x }),
        "finance/offsets/titles": () => Encontro.lerTitulosParaEncontroAction(db, f, { company_id: x, customer_id: x, supplier_id: x }),
        "finance/payment-requests": () => Aprov.listarPedidosDePagamentoAction(db, f),
        "finance/period-closes": () => Fech.listarFechamentosAction(db, f),
        "finance/period-closes/preview": async () => {
          const a = await Fech.lerPreviaDoFechamentoAction(db, f, { company_id: x, month: "2027-01" });
          const b = await Fech.lerPreviaDoFechamentoEconomicoAction(db, f, { company_id: x, month: "2027-01" });
          return barrado(a) ? b : a;
        },
        "finance/projection": () => Proj.lerFluxoProjetadoAction(db, f, { days: 30 }),
        "finance/receivables": () => Fin.listarContasAReceberAction(db, f),
        "finance/reports/cash-by-place": () => RelFin.lerPosicaoPorLugarAction(db, f, { de, ate }),
        "finance/reports/payables-by-due": async () => {
          const a = await RelFin.lerAPagarPorVencimentoAction(db, f, {});
          const b = await RelFin.lerAPagarPorVencimentoCsvAction(db, f, {});
          return barrado(a) ? b : a;
        },
        "finance/reports/receivables-aging": () => RelFin.lerAReceberPorIdadeAction(db, f),
        "finance/statement": async () => {
          const lugar = { tipo: "conta", bank_account_id: x };
          const a = await Fin.lerExtratoAction(db, f, { lugar, de, ate });
          const b = await Fin.lerExtratoConsolidadoAction(db, f, { lugares: [lugar], de, ate });
          return barrado(a) ? b : a;
        },
        "finance/today": () => Fin.lerResumoHojeAction(db, f),
        "first-steps": () => Primeiros.primeirosPassosAction(db, f),
        "fixed-expenses": () => Desp.listarDespesasFixasAction(db, f),
        "fixed-expenses/[id]/amount-changes": () => Desp.listarMudancasDeValorAction(db, f, x),
        franchisees: () => Franq.listarFranqueadosAction(db, f),
        "franchisees/[id]": () => Franq.lerFranqueadoAction(db, f, x),
        history: () => Hist.listarHistoricoAction(db, f),
        inicio: () => Inicio.lerInicioAction(db, f),
        payables: () => Desp.listarContasAPagarAction(db, f),
        "payables/summary": () => Desp.resumoDoAPagarAction(db, f),
        "payment-methods": () => Formas.listarFormasAction(db, f),
        production: () => Prod.listarProducoesAction(db, f),
        products: () => Cat.listarProdutosEmporioAction(db, f),
        "products/[id]": () => Cat.lerProdutoEmporioAction(db, f, x),
        "products/[id]/composition": () => Prod.lerComposicaoAction(db, f, x),
        "products/[id]/convert-unit": () => Conv.lerPreviaConversaoAction(db, f, x),
        "products/[id]/material-purchases": () => Material.lerComprasDoMaterialAction(db, f, x),
        "products/[id]/stock": () => Est.saldoDoProdutoAction(db, f, x),
        "products/candidates": () => Cat.listarCandidatosAction(db, f),
        purchases: () => Compras.listarComprasAction(db, f),
        "purchases/[id]": () => Compras.lerCompraAction(db, f, x),
        "purchases/[id]/undo-preview": () => Compras.lerPreviaDoCancelamentoAction(db, f, x),
        "purchases/by-invoice-key/[chave]": () => Notas.buscarCompraPelaChaveAction(db, f, chave),
        quotes: () => Orc.listarOrcamentosAction(db, f),
        "quotes/[id]": () => Orc.lerOrcamentoAction(db, f, x),
        "quotes/lookup": () => Orc.buscarOrcamentoPorNumeroAction(db, f, A.L1, 999),
        receivables: async () => {
          const a = await Receber.listarContasAReceberArquivadasAction(db, f);
          const b = await Cx.listarFiadoAction(db, f);
          return barrado(a) ? b : a;
        },
        "received-invoices": () => Notas.listarNotasAction(db, f),
        "received-invoices/[id]": () => Notas.lerNotaAction(db, f, x),
        "received-invoices/[id]/undo-preview": () => Desfazer.lerPreviaDaCorrecaoAction(db, f, x),
        "received-invoices/by-key/[chave]": () => Notas.buscarNotaPelaChaveAction(db, f, chave),
        "received-invoices/manual/supplier": () => Digitada.buscarFornecedorPorDocumentoAction(db, f, EMIT),
        "reports/abc": () => Rel.curvaAbcAction(db, f, { kind: "products", measure: "revenue", ...periodo }),
        "reports/sales": () => Rel.relatorioDeVendasAction(db, f, periodo),
        "reports/sales/comparison": () => Rel.compararVendasAction(db, f, periodo),
        result: () => Res.resultadoDaLojaAction(db, f, mes),
        "result/break-even": () => Equil.lerEquilibrioAction(db, f, mes),
        "result/dre": () => Dre.lerDreAction(db, f, dre),
        "result/dre/comparison": () => Dre.lerComparacaoDaDreAction(db, f, { ...dre, compare: "periodo_anterior" }),
        "result/dre/origin": () => Dre.lerOrigemDaLinhaDaDreAction(db, f, { ...dre, line: "perdas" }),
        "result/items": () => Itens.lerResultadoPorItemAction(db, f, periodo),
        "result/negative-sales": () => Res.vendasComMargemNegativaAction(db, f, mes),
        "result/products": () => Res.produtosDoMesAction(db, f, mes),
        "result/stock": () => EstRes.lerEstoqueDoPeriodoAction(db, f, periodo),
        "result/stores": () => Res.resultadoPorLojaAction(db, f, mes),
        sales: () => Vendas.listarVendasAction(db, f),
        "sales/[id]": () => Vendas.lerVendaAction(db, f, venda.data.id),
        "sales/[id]/packing-list": () => Impr.lerRomaneioDaVendaAction(db, f, venda.data.id),
        "sales/[id]/receipt": () => Impr.lerImpressoDaVendaAction(db, f, venda.data.id),
        "product-categories": () => Categ.listarCategoriasAction(db, f),
        segments: () => Segm.listarSegmentosAction(db, f),
        sellers: () => Vended.listarVendedoresAction(db, f),
        "sellers/[id]": () => Vended.lerVendedorAction(db, f, x),
        settings: () => Conf.lerConfiguracoesAction(db, f),
        "settings/calendar": () => ConfR.lerCalendarioAction(db, f),
        "settings/cost-scope": () => Custo.lerEscopoDoCustoAction(db, f),
        "settings/harvests": () => ConfR.listarSafrasAction(db, f),
        "settings/holidays": () => ConfR.listarFeriadosAction(db, f),
        "settings/logo": () => Conf.lerLogoAction(db, f),
        "settings/tax-regimes": () => ConfR.listarRegimesAction(db, f),
        stock: () => Est.saldoDaLojaAction(db, f, A.L1),
        "stock/consolidated": () => Est.estoqueConsolidadoAction(db, f),
        "stock/restock": () => Est.precisaReporAction(db, f),
        suppliers: () => Forn.listarFornecedoresAction(db, f, {}),
        "suppliers/[id]": () => Forn.lerFornecedorAction(db, f, x),
        "suppliers/property-options": () => Forn.listarPropriedadesLivresAction(db, f),
        "suppliers/search": () => Forn.buscarFornecedoresAction(db, f, {}),
        team: () => Equipe.listarEquipeAction(db, f),
        transfers: () => Transf.listarTransferenciasAction(db, f),
        "transfers/[id]": () => Transf.lerTransferenciaAction(db, f, x),
        "used-machines": () => Maq.listarMaquinasAction(db, f),
        "used-machines/[id]": () => Maq.lerMaquinaAction(db, f, x),
        "used-machines/[id]/attachments/[attachmentId]": () => MaqAnexos.lerAnexoAction(db, f, x, x),
        "used-machines/[id]/linkable-entries": () => MaqCustos.listarContasParaLigarAction(db, f, x),
        "variable-expense-rules": () => Desp.listarRegrasVariaveisAction(db, f),
      };
      const semChamada = Object.keys(ROTAS_GET_DO_FISCAL).filter((r) => !chamadas[r]);
      check("toda rota da matriz tem chamada", semChamada.length === 0, semChamada);
      const erradas: unknown[] = [];
      for (const [rota, esperado] of Object.entries(ROTAS_GET_DO_FISCAL)) {
        if (!chamadas[rota]) continue;
        let r: Dado;
        try {
          r = await chamadas[rota]();
        } catch (e) {
          erradas.push([rota, "quebrou", (e as Error).message.slice(0, 80)]);
          continue;
        }
        if (barrado(r) !== (esperado === "recusa")) erradas.push([rota, esperado, r?.ok ? "ok" : `${r.status} ${r.code}`]);
      }
      for (const e of erradas) console.log(`     ${JSON.stringify(e)}`);
      check(`as ${Object.keys(ROTAS_GET_DO_FISCAL).length} rotas respondem como a matriz`, erradas.length === 0, erradas.length);
      check("o logo da folha continua para os outros papéis", !barrado(await Conf.lerLogoAction(db, vendedor)));
      check("o comprovante que ele abre vem inteiro", passou(await Impr.lerImpressoDaVendaAction(db, fiscal, venda.data.id)));
    });

    await rodar("2. o que o Fiscal faz", async () => {
      const forn = (await Forn.cadastrarFornecedorAction(db, fiscal, { kind: "externo", name: "Fornecedor do Fiscal" })) as Dado;
      check("cadastra fornecedor", passou(forn), forn);
      check("edita fornecedor", passou(await Forn.editarFornecedorAction(db, fiscal, forn.data?.id ?? "-", { name: "Fornecedor Corrigido" })));
      const prod = (await Cat.criarProdutoEmporioAction(db, fiscal, { name: "Produto do Fiscal", category_id: categoria.id, base_unit: "unidade" })) as Dado;
      check("cria produto", passou(prod), prod);
      check("edita produto", passou(await Cat.editarProdutoEmporioAction(db, fiscal, prod.data?.id ?? "-", { brand: "Marca" })));
      const ap = (await Cat.criarApresentacaoAction(db, fiscal, prod.data?.id ?? "-", { name: "Caixa", base_qty: 10 })) as Dado;
      check("cria apresentação", passou(ap), ap);
      check("edita apresentação", passou(await Cat.editarApresentacaoAction(db, fiscal, ap.data?.id ?? "-", { name: "Caixa com 10" })));
      check("gera código de barras", passou(await Cat.gerarCodigoDeBarrasAction(db, fiscal)));

      const c = await compra(fiscal, aPrazo());
      check("lança compra a prazo", passou(c), c);
      check("receber a compra", passou(await Compras.receberCompraAction(db, fiscal, c.data?.id ?? "-", {})));

      const n = await importar(fiscal);
      check("importa nota", passou(n), n);
      const l = await lancar(fiscal, n.data, parcelas());
      check("lança a nota em parcelas", passou(l) && l.data.status === "lancada", l);
      const bipada = (await Notas.buscarCompraPelaChaveAction(db, fiscal, n.data.access_key)) as Dado;
      check("acha a compra pela chave bipada", passou(bipada), bipada);

      const orc = (await Orc.salvarOrcamentoAction(db, owner, {
        operation_key: chaveDeTeste("orc"), establishment_id: A.L1, customer_id: A.clienteId,
        items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 1, unit_price: 40 }],
      })) as Dado;
      check("cenário: orçamento do Dono", passou(orc), orc);
      check("abre o orçamento", passou(await Orc.lerOrcamentoAction(db, fiscal, orc.data?.id ?? "-")));
      check("busca o orçamento pelo número", passou(await Orc.buscarOrcamentoPorNumeroAction(db, fiscal, A.L1, orc.data?.number)));
      const vs = (await Vendas.listarVendasAction(db, fiscal)) as Dado;
      check("lista as vendas", passou(vs) && vs.data.total >= 1, vs);

      check("lista o A pagar e o resumo", passou(await Desp.listarContasAPagarAction(db, fiscal)) && passou(await Desp.resumoDoAPagarAction(db, fiscal)));
      const minha = await conta(fiscal);
      check("lança conta avulsa pendente", passou(minha), minha);
      const ed = (await Editar.editarContaAvulsaAction(db, fiscal, minha.data?.entry.entry_id ?? "-", {
        description: "Corrigida", supplier_id: null, other_name: "Outra pessoa", amount: 120, due_date: data("2027-05-10"),
      })) as Dado;
      check("edita a conta que lançou", passou(ed) && ed.data.amount === 120 && ed.data.name === "Corrigida", ed);
      const arq = (await Desp.cancelarContaAction(db, fiscal, { entry_id: minha.data?.entry.entry_id ?? "-", reason: "erro" })) as Dado;
      check("arquiva a conta que lançou", passou(arq), arq);

      const dia = (await MeuDia.itensDoEmporioNoDia(db, fiscal, { agora: data("2027-03-09") })) as Dado[];
      check("o Meu Dia não lhe mostra dinheiro", dia.every((i) => i.valor === null), dia);
      const doDono = (await MeuDia.itensDoEmporioNoDia(db, owner, { agora: data("2027-03-09") })) as Dado[];
      check("o do Dono continua com valor", doDono.some((i) => i.valor !== null), doDono.length);
      const resumo = (await MeuDia.resumoDoEmporio(db, fiscal)) as Dado;
      check("o resumo do Meu Dia não vem", resumo === null, resumo);
    });

    await rodar("3. o que o Fiscal não faz", async () => {
      const x = "nao-existe";
      const escritas: [string, () => Promise<Dado>][] = [
        ["arquivar produto", () => Cat.arquivarProdutoEmporioAction(db, fiscal, A.produto.e, true)],
        ["arquivar apresentação", () => Cat.arquivarApresentacaoAction(db, fiscal, A.produto.p, true)],
        ["converter unidade", () => Conv.converterUnidadeAction(db, fiscal, A.produto.e, {})],
        ["mudar preço", () => Cat.definirPrecoAction(db, fiscal, { establishment_id: A.L1, presentation_id: A.produto.p, price: 99 })],
        ["criar franqueado", () => Franq.cadastrarFranqueadoAction(db, fiscal, { name: "X" })],
        ["editar franqueado", () => Franq.editarFranqueadoAction(db, fiscal, x, { name: "X" })],
        ["criar vendedor", () => Vended.cadastrarVendedorAction(db, fiscal, { name: "X" })],
        ["editar vendedor", () => Vended.editarVendedorAction(db, fiscal, x, { name: "X" })],
        ["criar máquina", () => Maq.criarMaquinaAction(db, fiscal, {})],
        ["editar máquina", () => Maq.editarMaquinaAction(db, fiscal, x, {})],
        ["arquivar fornecedor", () => Forn.arquivarFornecedorAction(db, fiscal, A.fornecedorId, true)],
        ["criar despesa fixa", () => Desp.criarDespesaFixaAction(db, fiscal, {})],
        ["pagar conta", () => Desp.pagarDespesasAction(db, fiscal, { entry_ids: [x], paid_at: hoje, from: { bank_account_id: banco.data.id } })],
        ["desarquivar conta", () => Desp.desarquivarContaAction(db, fiscal, x)],
        ["vender", () => Vendas.venderAction(db, fiscal, {})],
        ["salvar orçamento", () => Orc.salvarOrcamentoAction(db, fiscal, {})],
      ];
      for (const [nome, fn] of escritas) {
        const r = await fn();
        check(`${nome}: 403`, barrado(r), r);
      }

      const antes = { contas: await quantas("financialEntry"), pagamentos: await quantosPagamentos(), compras: await quantas("emporioPurchase") };
      const paga = await conta(fiscal, { status: "paid", paid_at: hoje, from: { bank_account_id: banco.data.id } });
      check("conta avulsa paga: recusa no status", recusaExata(paga, PAGAR_PENDENTE, "status"), paga);
      const nota = await importar(fiscal);
      const vista = await lancar(fiscal, nota.data, { kind: "a_vista", paid_from: { bank_account_id: banco.data.id } });
      check("nota à vista: recusa no pagamento", recusaExata(vista, PAGAR_A_PRAZO, "payment"), vista);
      const vistaDespesa = await lancar(fiscal, nota.data, { kind: "a_vista", paid_from: { bank_account_id: banco.data.id } }, "despesa");
      check("nota de despesa à vista: recusa", recusaExata(vistaDespesa, PAGAR_A_PRAZO, "payment"), vistaDespesa);
      check("a nota segue pendente", (await P.emporioReceivedInvoice.findFirst({ where: { id: nota.data.id } })).status === "pendente");
      for (const [nome, pg] of [
        ["à vista", { kind: "a_vista", paid_from: { bank_account_id: banco.data.id } }],
        ["com entrada", { kind: "parcelada", down_payment: 10, installments: [{ due_date: data("2027-03-10"), amount: 40 }], paid_from: { bank_account_id: banco.data.id } }],
        ["paga pela gaveta", { kind: "a_vista", paid_from: { establishment_id: A.L1 } }],
      ] as const) {
        const r = await compra(fiscal, pg);
        check(`compra ${nome}: recusa no pagamento`, recusaExata(r, PAGAR_A_PRAZO, "payment"), r);
      }
      check(
        "nada foi gravado",
        (await quantas("financialEntry")) === antes.contas && (await quantosPagamentos()) === antes.pagamentos && (await quantas("emporioPurchase")) === antes.compras,
        antes,
      );
    });

    await rodar("4. a conta que é dele", async () => {
      const doDono = (await conta(owner)).data.entry.entry_id as string;
      const e1 = (await Editar.editarContaAvulsaAction(db, fiscal, doDono, { description: "Não grava" })) as Dado;
      check("editar a conta do Dono: 403", recusaExata(e1, SO_EDITA, "description"), e1);
      const a1 = (await Desp.cancelarContaAction(db, fiscal, { entry_id: doDono, reason: "x" })) as Dado;
      check("arquivar a conta do Dono: 403", recusaExata(a1, SO_ARQUIVA), a1);
      const linha = await P.financialEntry.findUnique({ where: { id: doDono } });
      check("a conta do Dono não mudou", linha.status === "pending" && linha.emporio_manual_description !== "Não grava");

      const minha = (await conta(fiscal)).data.entry.entry_id as string;
      await pagarParte(minha);
      const e2 = (await Editar.editarContaAvulsaAction(db, fiscal, minha, { description: "Não grava" })) as Dado;
      check("editar a própria depois de paga em parte: 403", recusaExata(e2, SO_EDITA), e2);
      const a2 = (await Desp.cancelarContaAction(db, fiscal, { entry_id: minha, reason: "x" })) as Dado;
      check("arquivar a própria paga em parte: 403", recusaExata(a2, SO_ARQUIVA), a2);

      // A conta que nasce de uma nota dele tem origem: não é avulsa pura.
      const nota = await importar(fiscal);
      const l = await lancar(fiscal, nota.data, parcelas(), "despesa");
      const daNota = l.data.launch.entries[0].id as string;
      const e3 = (await Editar.editarContaAvulsaAction(db, fiscal, daNota, { description: "Não grava" })) as Dado;
      check("a conta da nota dele não se edita", e3.ok === false, e3);
      const a3 = (await Desp.cancelarContaAction(db, fiscal, { entry_id: daNota, reason: "x" })) as Dado;
      check("nem se arquiva: 403", recusaExata(a3, SO_ARQUIVA), a3);
    });

    await rodar("5. desfazer a nota e cancelar a compra", async () => {
      const corrigir = (ator: AtorDeTeste, id: string) =>
        Desfazer.desfazerLancamentoDaNotaAction(db, ator, id, { reason: "lancei errado", refund_total: 0 }) as Promise<Dado>;
      for (const destino of ["mercadoria", "despesa"] as const) {
        const nota = await importar(fiscal);
        await lancar(fiscal, nota.data, parcelas(), destino);
        check(`prévia da minha nota (${destino})`, passou(await Desfazer.lerPreviaDaCorrecaoAction(db, fiscal, nota.data.id)));
        const r = await corrigir(fiscal, nota.data.id);
        check(`desfaz a nota que lançou (${destino})`, passou(r) && r.data.status === "pendente", r);

        await lancar(fiscal, nota.data, parcelas(), destino);
        const contas = await P.emporioReceivedInvoiceEntry.findMany({ where: { invoice_id: nota.data.id }, include: { financial_entry: true } });
        const uma = contas.length
          ? contas[0].financial_entry_id
          : (await P.financialEntry.findFirst({ where: { related_id: (await P.emporioReceivedInvoice.findFirst({ where: { id: nota.data.id } })).purchase_id } })).id;
        await pagarParte(uma);
        const antes = await quantosPagamentos();
        const rec = await corrigir(fiscal, nota.data.id);
        check(`com parcela paga (${destino}): 403`, recusaExata(rec, SO_DESFAZ), rec);
        const prev = (await Desfazer.lerPreviaDaCorrecaoAction(db, fiscal, nota.data.id)) as Dado;
        check(`prévia com parcela paga (${destino}): 403`, recusaExata(prev, SO_DESFAZ), prev);
        check(`a baixa continua viva (${destino})`, (await quantosPagamentos()) === antes && (await P.financialPayment.count({ where: { entry_id: uma } })) === 1);

        const deles = await importar(owner);
        await lancar(owner, deles.data, parcelas(), destino);
        const r3 = await corrigir(fiscal, deles.data.id);
        check(`nota lançada pelo Dono (${destino}): 403`, recusaExata(r3, SO_DESFAZ), r3);
      }

      const cancelar = (ator: AtorDeTeste, id: string) =>
        Compras.cancelarCompraAction(db, ator, id, { reason: "lancei errado", refund_total: 0 }) as Promise<Dado>;
      const minha = await compra(fiscal, aPrazo());
      check("prévia da minha compra", passou(await Compras.lerPreviaDoCancelamentoAction(db, fiscal, minha.data.id)));
      check("cancela a compra que lançou", passou(await cancelar(fiscal, minha.data.id)));
      const paga = await compra(fiscal, aPrazo());
      await pagarParte((await P.financialEntry.findFirst({ where: { related_id: paga.data.id } })).id);
      const antes = await quantosPagamentos();
      const r = await cancelar(fiscal, paga.data.id);
      check("compra com pagamento: 403", recusaExata(r, SO_CANCELA), r);
      const prev = (await Compras.lerPreviaDoCancelamentoAction(db, fiscal, paga.data.id)) as Dado;
      check("prévia da compra paga: 403", recusaExata(prev, SO_CANCELA), prev);
      check("a compra segue viva e a baixa também", (await quantosPagamentos()) === antes && !(await P.emporioPurchase.findFirst({ where: { id: paga.data.id } })).canceled_at);
      const doDono = await compra(owner, aPrazo());
      const r2 = await cancelar(fiscal, doDono.data.id);
      check("compra do Dono: 403", recusaExata(r2, SO_CANCELA), r2);
    });

    await rodar("6. os papéis antigos respondem como antes", async () => {
      for (const [nome, ator] of [["gestor", gestor], ["vendedor", vendedor]] as const) {
        const c = await compra(ator, aPrazo());
        check(`${nome}: lança compra`, passou(c), c);
        check(`${nome}: recebe compra`, passou(await Compras.receberCompraAction(db, ator, c.data?.id ?? "-", {})));
        const f = (await Forn.cadastrarFornecedorAction(db, ator, { kind: "externo", name: `Forn ${nome}` })) as Dado;
        check(`${nome}: cadastra fornecedor`, passou(f), f);
        const p = (await Cat.criarProdutoEmporioAction(db, ator, { name: `Prod ${nome}`, category_id: categoria.id, base_unit: "unidade" })) as Dado;
        check(`${nome}: cria produto`, passou(p), p);
      }
      const r = (await Compras.receberCompraAction(db, financeiro, "x", {})) as Dado;
      check("financeiro segue sem receber compra", barrado(r), r);
      check("financeiro segue sem lançar compra", barrado(await compra(financeiro, aPrazo())));
      check("financeiro segue sem cadastrar fornecedor", barrado(await Forn.cadastrarFornecedorAction(db, financeiro, { kind: "externo", name: "Y" })));
      check("financeiro lança conta", passou(await conta(financeiro)));
      check("gestor lança conta", passou(await conta(gestor)));
      const v = await conta(vendedor);
      check("vendedor segue sem lançar conta", recusaExata(v, "Só o gestor da loja pode mexer nas despesas da loja."), v);
      check("vendedor segue sem ver o A pagar", barrado(await Desp.listarContasAPagarAction(db, vendedor)));
      const minhaDoGestor = (await conta(gestor)).data.entry.entry_id as string;
      check("gestor segue sem arquivar", barrado(await Desp.cancelarContaAction(db, gestor, { entry_id: minhaDoGestor, reason: "x" })));
      check("financeiro arquiva conta alheia", passou(await Desp.cancelarContaAction(db, financeiro, { entry_id: minhaDoGestor, reason: "x" })));
      check("vendedor segue vendo o fiado e os turnos", passou(await Cx.listarFiadoAction(db, vendedor)) && passou(await Turno.listarTurnosAction(db, vendedor)));
      check("vendedor segue vendo as configurações e a gaveta", passou(await Conf.lerConfiguracoesAction(db, vendedor)) && passou(await Cx.lerCaixaAction(db, vendedor)));
    });
    await rodar("7. corrigir só o valor, pela action e pela rota", async () => {
      const valorDe = async (id: string) => Number((await P.financialEntry.findUnique({ where: { id } })).amount);
      const minha = (await conta(fiscal)).data.entry.entry_id as string;
      const r = (await Desp.corrigirDespesaAction(db, fiscal, minha, { amount: 130 })) as Dado;
      check("corrige o valor da própria", passou(r) && (await valorDe(minha)) === 130, r);
      const doDono = (await conta(owner)).data.entry.entry_id as string;
      const r2 = (await Desp.corrigirDespesaAction(db, fiscal, doDono, { amount: 1 })) as Dado;
      check("valor da conta do Dono: 403", recusaExata(r2, SO_EDITA, "amount") && (await valorDe(doDono)) === 100, r2);
      await pagarParte(minha);
      const r3 = (await Desp.corrigirDespesaAction(db, fiscal, minha, { amount: 140 })) as Dado;
      check("valor da própria com baixa: 403", recusaExata(r3, SO_EDITA, "amount") && (await valorDe(minha)) === 130, r3);

      const bcrypt = (await import("bcryptjs")).default;
      await P.user.update({ where: { id: fiscal.id }, data: { password_hash: await bcrypt.hash("Senha-m279-teste", 4) } });
      const { email } = await P.user.findUnique({ where: { id: fiscal.id } });
      const rotaTok = await import("@/app/api/v1/auth/token/route");
      const { withBearer } = await import("./_escopo-de-requisicao");
      const json = (metodo: string, corpo?: Dado) =>
        new Request("http://localhost/x", { method: metodo, headers: { "content-type": "application/json" }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
      const tok = String(((await (await rotaTok.POST(json("POST", { email, password: "Senha-m279-teste" }))).json()) as Dado)?.data?.access_token ?? "");
      const rota = await import("@/app/api/v1/emporio/payables/[id]/route");
      const patch = async (id: string, corpo: Dado) => {
        const res = await withBearer(tok, (): Promise<Response> => rota.PATCH(json("PATCH", corpo), { params: Promise.resolve({ id }) }));
        return { status: res.status, corpo: (await res.json()) as Dado };
      };
      const outra = (await conta(fiscal)).data.entry.entry_id as string;
      const q = await patch(outra, { amount: 150 });
      check("rota: PATCH só com o valor da própria", q.status === 200 && (await valorDe(outra)) === 150, q);
      const q2 = await patch(doDono, { amount: 1 });
      check("rota: PATCH só com o valor da conta do Dono", q2.status === 403 && q2.corpo.error.field === "amount" && q2.corpo.error.message === SO_EDITA, q2);

      const contato = await P.contact.create({ data: { tenant_id: A.tenantId, name: "Contato M279" } });
      const rotaContato = await import("@/app/api/v1/contacts/[id]/route");
      const g = await withBearer(tok, (): Promise<Response> => rotaContato.GET(json("GET"), { params: Promise.resolve({ id: contato.id }) }));
      check("GET /contacts/:id: 403 ao Fiscal", g.status === 403, g.status);
      const Contatos = await import("@/lib/actions/contacts");
      const doVend = (await Contatos.getContactDetail(db, contato.id, vendedor)) as Dado;
      check("Q674: o Vendedor não vê mais a ficha do contato", doVend.ok === false && doVend.status === 403 && doVend.message === "Seu acesso é só ao Empório.", doVend);
      check("o Dono segue vendo a ficha", passou(await Contatos.getContactDetail(db, contato.id, owner)));

      const rotaLista = await import("@/app/api/v1/contacts/route");
      const rotaArquivo = await import("@/app/api/v1/contacts/[id]/archive/route");
      const retrato = async () =>
        JSON.stringify(await P.contact.findMany({ where: { tenant_id: A.tenantId }, orderBy: { id: "asc" } }));
      const quatro = async (quem: string, id: string) => {
        const chamar = async (fn: () => Promise<Response>) => {
          const res = await withBearer(quem, fn);
          return { status: res.status, corpo: (await res.json()) as Dado };
        };
        const p = { params: Promise.resolve({ id }) };
        return [
          ["GET /contacts", await chamar(() => rotaLista.GET(json("GET")))],
          ["POST /contacts", await chamar(() => rotaLista.POST(json("POST", { name: "Novo M279" })))],
          ["PATCH /contacts/:id", await chamar(() => rotaContato.PATCH(json("PATCH", { name: "Trocado M279" }), p))],
          ["PATCH /contacts/:id/archive", await chamar(() => rotaArquivo.PATCH(json("PATCH", { archived: true }), p))],
        ] as [string, Dado][];
      };

      const antes = await retrato();
      for (const [nome, r] of await quatro(tok, contato.id)) {
        check(`${nome}: 403 ao Fiscal`, r.status === 403 && r.corpo.error?.message === "O acesso fiscal não inclui os contatos.", r);
      }
      for (const [nome, r] of (await quatro(tok, "nao-existe")).slice(2)) check(`${nome}: 403 antes de buscar`, r.status === 403, r);
      check("nenhum contato mudou", (await retrato()) === antes);

      await P.user.update({ where: { id: vendedor.id }, data: { password_hash: await bcrypt.hash("Senha-m279-teste", 4) } });
      const { email: emailVend } = await P.user.findUnique({ where: { id: vendedor.id } });
      const tokVend = String(((await (await rotaTok.POST(json("POST", { email: emailVend, password: "Senha-m279-teste" }))).json()) as Dado)?.data?.access_token ?? "");
      const antesDoVend = await retrato();
      for (const [nome, r] of await quatro(tokVend, contato.id)) {
        check(`Q674: ${nome}: 403 ao Vendedor`, r.status === 403 && r.corpo.error?.message === "Seu acesso é só ao Empório.", r);
      }
      check("Q674: o Vendedor não criou nem mudou contato", (await retrato()) === antesDoVend);
    });

    await rodar("8. voltar a nota lançada por outra pessoa", async () => {
      const deles = await importar(owner);
      await lancar(owner, deles.data, parcelas());
      const r = (await Notas.voltarNotaParaPendenteAction(db, fiscal, deles.data.id)) as Dado;
      check("nota lançada pelo Dono: 403", recusaExata(r, SO_DESFAZ), r);
      const minha = await importar(fiscal);
      await Notas.descartarNotaAction(db, fiscal, minha.data.id, { reason: "duplicada" });
      const v = (await Notas.voltarNotaParaPendenteAction(db, fiscal, minha.data.id)) as Dado;
      check("a descartada continua livre", passou(v), v);
    });

    await rodar("9. o pagamento que entra entre a conferência e a gravação", async () => {
      /** O `db` em que o Financeiro paga no instante em que a action abre a transação. */
      const comPagamentoNoMeio = (entryId: string) => {
        let pago = false;
        return new Proxy(db, {
          get(alvo, prop) {
            if (prop !== "$transaction") return alvo[prop];
            return async (...args: Dado[]) => {
              if (!pago) {
                pago = true;
                await pagarParte(entryId);
              }
              return alvo.$transaction(...args);
            };
          },
        });
      };
      const nova = async () => (await conta(fiscal)).data.entry.entry_id as string;

      const c1 = await nova();
      const r1 = (await Desp.cancelarContaAction(comPagamentoNoMeio(c1), fiscal, { entry_id: c1, reason: "x" })) as Dado;
      check("arquivar: 403 na transação", recusaExata(r1, SO_ARQUIVA), r1);
      const c2 = await nova();
      const r2 = (await Desp.corrigirDespesaAction(comPagamentoNoMeio(c2), fiscal, c2, { amount: 140 })) as Dado;
      check("corrigir valor: 403 na transação", recusaExata(r2, SO_EDITA, "amount"), r2);

      const cp = await compra(fiscal, aPrazo());
      const daCompra = (await P.financialEntry.findFirst({ where: { related_id: cp.data.id } })).id;
      const r3 = (await Compras.cancelarCompraAction(comPagamentoNoMeio(daCompra), fiscal, cp.data.id, { reason: "x", refund_total: 0 })) as Dado;
      check("cancelar compra: 403 na transação", recusaExata(r3, SO_CANCELA), r3);

      const nota = await importar(fiscal);
      const l = await lancar(fiscal, nota.data, parcelas(), "despesa");
      const daNota = l.data.launch.entries[0].id as string;
      const r4 = (await Desfazer.desfazerLancamentoDaNotaAction(comPagamentoNoMeio(daNota), fiscal, nota.data.id, { reason: "x", refund_total: 0 })) as Dado;
      check("desfazer a nota: 403 na transação", recusaExata(r4, SO_DESFAZ), r4);
    });

    await rodar("10. o Meu Dia sem o recurso Empório", async () => {
      await P.financialEntry.create({
        data: { tenant_id: A.tenantId, entry_type: "expense", category: "Conta da fazenda", amount: 77, status: "pending", due_date: hoje },
      });
      await P.tenantFeature.updateMany({ where: { tenant_id: A.tenantId, feature_key: "emporio" }, data: { enabled: false } });
      const userDe = (a: AtorDeTeste) => ({ id: a.id, role: a.role, tenant_id: A.tenantId });
      const doFiscal = (await MeuDia.lerItensDoDiaCompleto(db, userDe(fiscal))) as Dado[];
      check("o Fiscal não recebe item da fazenda", doFiscal.length === 0, doFiscal);
      const doDono = (await MeuDia.lerItensDoDiaCompleto(db, userDe(owner))) as Dado[];
      check("o Dono recebe", doDono.some((i) => i.valor === 77), doDono);
    });

  } finally {
    desinstalarPkiDeTeste();
    for (const id of ids) {
      // FKs NoAction: ligações e notas antes de compra, conta e produto.
      await P.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
      await P.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
      await P.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
      await limparMundo(id);
    }
  }

  console.log(falhas === 0 ? "\n✅ M279 passou" : `\n❌ M279: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
