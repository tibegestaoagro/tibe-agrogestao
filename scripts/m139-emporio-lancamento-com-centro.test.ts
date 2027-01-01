import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M139: Módulo 39 (Empório), Documento Mestre, Entrega 1: todo lançamento com centro de custo.
 * Roda: `npm run test:m139`
 *
 * Seção 1: conta avulsa (centro obrigatório, folha ativa de despesa, Histórico, pela rota e pela action).
 * Seção 2: os lançamentos automáticos, cada um na chave de sistema certa (venda com fiado, taxa de cartão,
 *          frete, regra variável com e sem centro, compra, antecipação, diferença de caixa em sobra e
 *          falta pela conferência e pela entrega à gerência, acordo).
 * Seção 3: despesa fixa (a ocorrência, inclusive a refeita pelo recálculo, herda o centro do modelo; sem centro, "A classificar").
 * Seção 4: reclassificar (pela rota e pela action, Histórico, tipo errado).
 * Seção 5: exceção individual (motivo obrigatório, os quatro campos, quem e quando, limpar, Histórico).
 * Seção 6: lançamento da fazenda continua sem subcentro e sem mudança.
 * Seção 7: `lancamentosDoCentroAction` com lançamentos sem vencimento na virada da página (55: 50 + 5).
 * Seção 8: `hojeEmData` usa o dia de Brasília.
 * Seção 9: a própria trava (conferência 21 do `npm run check`) em fixtures de texto.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M139: Módulo 39 (Empório), Documento Mestre, Entrega 1: lançamento com centro de custo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];
let seq = 0;
const chave = (p: string) => `m139-${stamp}-${p}-${(seq += 1)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const SENHA = "SenhaForte#2026";

async function main() {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction, createLinkedEntry } = await import("@/lib/financial");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Cp = await import("@/lib/actions/emporio-compras");
  const Ac = await import("@/lib/actions/emporio-acordos");
  const An = await import("@/lib/actions/emporio-antecipacao");
  const Tu = await import("@/lib/actions/emporio-turno");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Cc = await import("@/lib/actions/emporio-centros-de-custo");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { diaIsoEmBrasilia } = await import("@/lib/dia-calendario");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");

  const R = {
    avulsa: () => import("@/app/api/v1/emporio/payables/route"),
    reclass: () => import("@/app/api/v1/emporio/payables/[id]/cost-center/route"),
    excecao: () => import("@/app/api/v1/emporio/payables/[id]/classification-override/route"),
  };

  try {
    // ----- o mundo: uma conta, uma loja, produto, estoque, banco, cartão e turno aberto -----
    const t = await prisma.tenant.create({
      data: { name: `M139 ${stamp}`, document: `M139${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "fazenda", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const hash = await bcrypt.hash(SENHA, 4);
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M139 dono", email: `m139-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const dono = { id: u.id as string, role: "OWNER" as const };
    const gestorU = await prisma.user.create({
      data: { tenant_id: t.id, name: "M139 gestor", email: `m139-gestor-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] },
    });
    const token = async (email: string) =>
      String(
        ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
        }))).json()) as Dado)?.data?.access_token ?? "",
      );
    const tokDono = await token(u.email);
    const tokGestor = await token(gestorU.email);
    const db = prismaForTenant(t.id) as Dado;

    const L = await Cat.criarEstabelecimentoAction(db, dono, { name: "M139 Loja" });
    if (!L.ok) throw new Error(`loja: ${JSON.stringify(L)}`);
    const lojaId = L.data.id as string;
    // D21 (Q695): esta suíte supõe a entrega aguardando; a chave da loja nasce desligada.
    await prisma.establishment.updateMany({ where: { id: lojaId }, data: { handover_confirmation_required: true } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorU.id, establishment_id: lojaId } });
    const cat = await db.productCategory.create({ data: scoped({ name: `M139 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M139 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" } as Dado);
    if (!prod.ok) throw new Error(`produto: ${JSON.stringify(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false } as Dado);
    if (!pres.ok) throw new Error(`apresentação: ${JSON.stringify(pres)}`);
    for (const r of [
      await Cat.definirPrecoAction(db, dono, { establishment_id: lojaId, presentation_id: pres.data.id, price: 10 }),
      await Est.implantarEstoqueAction(db, dono, { establishment_id: lojaId, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 } as Dado),
    ]) if (!r.ok) throw new Error(`preço/estoque: ${JSON.stringify(r)}`);
    const conta = await Cx.criarContaAction(db, dono, { name: "M139 Banco", bank: "Banco M139" });
    if (!conta.ok) throw new Error(`conta: ${JSON.stringify(conta)}`);
    const rc = await Cx.definirRegraCartaoAction(db, dono, { establishment_id: lojaId, kind: "credito_vista", fee_pct: 2, days: 5, bank_account_id: conta.data.id });
    if (!rc.ok) throw new Error(`regra de cartão: ${JSON.stringify(rc)}`);
    const turno = await abrirTurnoDeTeste(db, dono, lojaId);
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M139 Devedor", person_kind: "pf", phone: "34998761234" } as Dado });
    const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "M139 Fornecedor" } as Dado });

    const sistema = async (k: string) => (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, system_key: k as Dado } })).id as string;
    const centro = async (name: string, parent: string) => {
      const r = await Cc.criarCentroAction(db, dono, { name, parent_id: parent });
      if (!r.ok) throw new Error(`centro ${name}: ${JSON.stringify(r)}`);
      return r.data.id as string;
    };
    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const idAclass = await sistema("a_classificar");
    const idMarketing = await centro("Marketing", raizD);
    const idAluguel = await centro("Aluguel", raizD);
    const idPai = await centro("Utilidades", raizD);
    await centro("Energia", idPai);
    const idInativo = await centro("Desativado", raizD);
    await Cc.definirAtivoAction(db, dono, idInativo, { active: false });

    const lancs = (where: Dado) => prisma.financialEntry.findMany({ where: { tenant_id: t.id, ...where } });

    // ---------------- Seção 1: conta avulsa ----------------
    console.log("Seção 1: conta avulsa");
    const base = { establishment_id: lojaId, description: "Conserto", amount: 100, due_date: new Date(Date.now() + 5 * DIA), status: "pending" as const, emporio_other_name: "Eletricista" };
    const semCentro = await Dp.criarContaAvulsaAction(db, dono, base as Dado);
    check("sem cost_center_id: 422 no campo cost_center_id, com a frase pedida", !semCentro.ok && semCentro.status === 422 && semCentro.field === "cost_center_id" && semCentro.message === "Escolha o centro de custo.", JSON.stringify(semCentro));
    const comFilho = await Dp.criarContaAvulsaAction(db, dono, { ...base, cost_center_id: idPai });
    check("nó com subcentros: NOT_A_LEAF", !comFilho.ok && comFilho.code === "NOT_A_LEAF" && comFilho.field === "cost_center_id", JSON.stringify(comFilho));
    const inativa = await Dp.criarContaAvulsaAction(db, dono, { ...base, cost_center_id: idInativo });
    check("centro inativo: COST_CENTER_INACTIVE (409)", !inativa.ok && inativa.code === "COST_CENTER_INACTIVE" && inativa.status === 409, JSON.stringify(inativa));
    const deReceita = await Dp.criarContaAvulsaAction(db, dono, { ...base, cost_center_id: await sistema("vendas") });
    check("folha de receita: TYPE_MISMATCH", !deReceita.ok && deReceita.code === "TYPE_MISMATCH" && deReceita.field === "cost_center_id", JSON.stringify(deReceita));
    check("as recusas não criaram conta", (await lancs({ emporio_manual: true })).length === 0);
    const certa = await Dp.criarContaAvulsaAction(db, dono, { ...base, cost_center_id: idMarketing });
    check("folha certa: grava", certa.ok, JSON.stringify(certa));
    const idAvulsa = certa.ok ? (certa.data.entry.entry_id as string) : "";
    const avulsaBanco = await prisma.financialEntry.findUniqueOrThrow({ where: { id: idAvulsa } });
    check("a conta tem o centro e a category segue Conta avulsa", avulsaBanco.emporio_cost_center_id === idMarketing && avulsaBanco.category === "Conta avulsa");
    check("a view traz cost_center { id, code, name }", certa.ok && certa.data.entry.cost_center?.id === idMarketing && typeof certa.data.entry.cost_center?.code === "number" && certa.data.entry.cost_center?.name === "Marketing", certa.ok ? JSON.stringify(certa.data.entry.cost_center) : "");
    check("o Histórico registrou a conta avulsa", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "despesa.avulsa.criar", target_id: idAvulsa } })) === 1);

    const rotaSem = await chamar(tokDono, R.avulsa, "POST", "emporio/payables", { ...base, due_date: "2026-12-30" });
    check("rota sem cost_center_id: 422 no campo cost_center_id", erroDe(rotaSem, 422, "cost_center_id"), `${rotaSem.status} ${JSON.stringify(rotaSem.corpo)}`);
    const rotaCom = await chamar(tokDono, R.avulsa, "POST", "emporio/payables", { ...base, due_date: "2026-12-30", description: "Pela rota", cost_center_id: idAluguel });
    check("rota com cost_center_id: 201 e o centro na resposta", rotaCom.status === 201 && rotaCom.corpo.data.entry.cost_center.id === idAluguel, `${rotaCom.status} ${JSON.stringify(rotaCom.corpo).slice(0, 200)}`);
    const filtro = await chamar(tokDono, R.avulsa, "GET", `emporio/payables?cost_center_id=${idMarketing}`);
    check("filtro cost_center_id da lista: só a conta do centro", filtro.status === 200 && filtro.corpo.data.length === 1 && filtro.corpo.data[0].entry_id === idAvulsa, `${filtro.status} ${JSON.stringify(filtro.corpo).slice(0, 200)}`);

    // ---------------- Seção 2: os automáticos ----------------
    console.log("\nSeção 2: lançamentos automáticos, cada um na chave certa");
    const r1 = await Dp.criarRegraVariavelAction(db, dono, { establishment_id: lojaId, name: "M139 Comissão A", kind: "percentual", value: 10, cost_center_id: idMarketing });
    const r2 = await Dp.criarRegraVariavelAction(db, dono, { establishment_id: lojaId, name: "M139 Comissão B", kind: "percentual", value: 5 });
    check("regra com centro grava o centro; sem centro vai para A classificar", r1.ok && r1.data.cost_center_id === idMarketing && r2.ok && r2.data.cost_center_id === idAclass, JSON.stringify([r1, r2]).slice(0, 300));
    const regraRuim = await Dp.criarRegraVariavelAction(db, dono, { establishment_id: lojaId, name: "M139 Ruim", kind: "percentual", value: 1, cost_center_id: idPai });
    check("regra com nó que tem filho: NOT_A_LEAF", !regraRuim.ok && regraRuim.code === "NOT_A_LEAF" && regraRuim.field === "cost_center_id");

    const itens = (q: number) => [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: q }];
    const vender = async (extra: Dado) => {
      const r = await Vd.venderAction(db, dono, { operation_key: chave("v"), establishment_id: lojaId, cash_register_id: turno.cash_register_id, customer_id: cliente.id, ...extra });
      if (!r.ok) throw new Error(`venda: ${JSON.stringify(r)}`);
      return r.data as Dado;
    };
    const vendaFiado = await vender({ items: itens(10), payments: [{ kind: "fiado", amount: 100, due_date: new Date(Date.now() + 10 * DIA) }] });
    const vendaCartao = await vender({ items: itens(10), freight_amount: 20, origin: "ecommerce", payments: [{ kind: "credito_vista", amount: 120 }] });
    await vender({ items: itens(5), payments: [{ kind: "dinheiro", amount: 50 }] });

    const deVenda = async (id: string) => lancs({ related_id: id, related_module: "emporio" });
    const chaveDe = async (e: Dado) => (await prisma.emporioCostCenter.findUniqueOrThrow({ where: { id: e.emporio_cost_center_id } })).system_key as string | null;
    const fiadoEntries = await deVenda(vendaFiado.id);
    const receitaFiado = fiadoEntries.find((e) => e.category === "Vendas do Empório");
    check("venda com fiado: a receita está em vendas", !!receitaFiado && (await chaveDe(receitaFiado)) === "vendas");
    const comissaoA = fiadoEntries.find((e) => e.category === "M139 Comissão A");
    const comissaoB = fiadoEntries.find((e) => e.category === "M139 Comissão B");
    check("a despesa da regra com centro herda o centro da regra", comissaoA?.emporio_cost_center_id === idMarketing);
    check("a da regra sem centro está em A classificar", comissaoB?.emporio_cost_center_id === idAclass);
    const cartaoEntries = await deVenda(vendaCartao.id);
    const taxa = cartaoEntries.find((e) => e.category === "Taxas de cartão");
    const frete = cartaoEntries.find((e) => e.category === "Frete de entrega");
    check("taxa de cartão em taxas_cartao", !!taxa && (await chaveDe(taxa)) === "taxas_cartao");
    check("frete em frete", !!frete && (await chaveDe(frete)) === "frete");

    const compra = await Cp.criarCompraAction(db, dono, {
      operation_key: chave("cp"), establishment_id: lojaId, supplier_id: fornecedor.id, purchased_at: new Date(), received: false,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 1, item_total: 300 }],
      payment: { kind: "a_prazo", due_date: new Date(Date.now() + 10 * DIA) },
    } as Dado);
    if (!compra.ok) throw new Error(`compra: ${JSON.stringify(compra)}`);
    const dasCompras = await lancs({ related_id: compra.data.id });
    check("compra em mercadorias", dasCompras.length === 1 && (await chaveDe(dasCompras[0])) === "mercadorias", String(dasCompras.length));

    const parcelas = await prisma.cardReceivable.findMany({ where: { tenant_id: t.id, canceled_at: null } });
    check("preparação: a venda no cartão gerou parcela a receber", parcelas.length === 1, String(parcelas.length));
    const hojeStr = diaIsoEmBrasilia(new Date());
    const previsto = Number(parcelas[0].net_amount);
    const ant = await An.anteciparAction(db, dono, { receivable_ids: [parcelas[0].id], operated_on: new Date(`${hojeStr}T12:00:00Z`), received_net: Math.round((previsto - 3) * 100) / 100 });
    check("antecipar: ok", ant.ok, JSON.stringify(ant).slice(0, 300));
    const dasAnt = ant.ok ? await lancs({ related_id: ant.data.id }) : [];
    check("o custo da antecipação em antecipacao", dasAnt.length >= 1 && (await chaveDe(dasAnt[0])) === "antecipacao", String(dasAnt.length));

    const saldo1 = await Cx.saldoDoCaixa(db, turno.cash_register_id);
    const sobra = await Cx.conferirGavetaAction(db, dono, { cash_register_id: turno.cash_register_id, counted: (saldo1 + 500) / 100, justification: "sobrou" });
    check("conferência com sobra: ok", sobra.ok, JSON.stringify(sobra).slice(0, 200));
    const saldo2 = await Cx.saldoDoCaixa(db, turno.cash_register_id);
    const falta = await Cx.conferirGavetaAction(db, dono, { cash_register_id: turno.cash_register_id, counted: (saldo2 - 300) / 100, justification: "faltou" });
    check("conferência com falta: ok", falta.ok, JSON.stringify(falta).slice(0, 200));
    const dif = await lancs({ category: "Diferença de caixa" });
    const difR = dif.find((e) => e.entry_type === "income");
    const difD = dif.find((e) => e.entry_type === "expense");
    check("sobra de caixa em diferenca_caixa_sobra (receita)", !!difR && (await chaveDe(difR)) === "diferenca_caixa_sobra");
    check("falta de caixa em diferenca_caixa_falta (despesa)", !!difD && (await chaveDe(difD)) === "diferenca_caixa_falta", `${JSON.stringify(dif.map((e) => [e.entry_type, e.amount]))} ${JSON.stringify(falta).slice(0, 200)}`);

    const sangria = await Tu.sangriaAction(db, dono, turno.id, { operation_key: chave("sg"), amount: 10 });
    if (!sangria.ok) throw new Error(`sangria: ${JSON.stringify(sangria)}`);
    const conf = await Tu.confirmarEntregaAction(db, dono, sangria.data.id, { operation_key: chave("ce"), received_amount: 7, notes: "quebra" });
    check("entrega à gerência com falta: ok", conf.ok, JSON.stringify(conf).slice(0, 200));
    const dasEntregas = await lancs({ related_id: sangria.data.id });
    check("a falta da entrega em diferenca_caixa_falta", dasEntregas.length === 1 && (await chaveDe(dasEntregas[0])) === "diferenca_caixa_falta", String(dasEntregas.length));

    const origem = fiadoEntries.find((e) => e.category === "Vendas do Empório" && e.status === "pending");
    const ac = await Ac.fazerAcordoAction(db, dono, cliente.id, { entry_ids: [origem!.id], installments: [{ due_date: hojeStr, amount: 100 }] });
    check("acordo: ok", ac.ok, JSON.stringify(ac).slice(0, 300));
    const parcelasAcordo = ac.ok ? await lancs({ agreement_id: ac.data.id, entry_type: "income", category: "Acordo de fiado" }) : [];
    check("a parcela do acordo em acordo", parcelasAcordo.length >= 1 && (await chaveDe(parcelasAcordo[0])) === "acordo", String(parcelasAcordo.length));

    const todosDoEmporio = await lancs({ related_module: "emporio" });
    check("todo lançamento do Empório criado até aqui tem subcentro", todosDoEmporio.every((e) => e.emporio_cost_center_id !== null), String(todosDoEmporio.filter((e) => e.emporio_cost_center_id === null).map((e) => e.category)));

    // ---------------- Seção 3: despesa fixa ----------------
    console.log("\nSeção 3: despesa fixa");
    const fixaBase = { other_name: "Fornecedor de teste", amount: 100, due_day: 10, split_kind: "valor", splits: [{ establishment_id: lojaId, value: 100 }] };
    const fixaComCentro = await Dp.criarDespesaFixaAction(db, dono, { ...fixaBase, name: "M139 Internet", cost_center_id: idAluguel });
    check("despesa fixa com centro: ok", fixaComCentro.ok && fixaComCentro.data.cost_center_id === idAluguel, JSON.stringify(fixaComCentro).slice(0, 200));
    const ocorrCom = fixaComCentro.ok ? await prisma.fixedExpenseOccurrence.findMany({ where: { template_id: fixaComCentro.data.id }, include: { financial_entry: true } }) : [];
    check("as 12 ocorrências herdam o centro do modelo", ocorrCom.length === 12 && ocorrCom.every((o) => o.financial_entry.emporio_cost_center_id === idAluguel), String(ocorrCom.length));
    const fixaSem = await Dp.criarDespesaFixaAction(db, dono, { ...fixaBase, name: "M139 Limpeza" });
    check("despesa fixa sem centro: A classificar", fixaSem.ok && fixaSem.data.cost_center_id === idAclass, JSON.stringify(fixaSem).slice(0, 200));
    const ocorrSem = fixaSem.ok ? await prisma.fixedExpenseOccurrence.findMany({ where: { template_id: fixaSem.data.id }, include: { financial_entry: true } }) : [];
    check("as ocorrências sem centro estão em A classificar", ocorrSem.length === 12 && ocorrSem.every((o) => o.financial_entry.emporio_cost_center_id === idAclass));
    const fixaRuim = await Dp.criarDespesaFixaAction(db, dono, { ...fixaBase, name: "M139 Ruim", cost_center_id: idInativo });
    check("despesa fixa com centro inativo: COST_CENTER_INACTIVE e nada criado", !fixaRuim.ok && fixaRuim.code === "COST_CENTER_INACTIVE" && (await prisma.fixedExpenseTemplate.count({ where: { tenant_id: t.id, name: "M139 Ruim" } })) === 0);
    const editada = fixaSem.ok ? await Dp.editarDespesaFixaAction(db, dono, fixaSem.data.id, { cost_center_id: idMarketing }) : null;
    const ocorrEd = fixaSem.ok ? await prisma.fixedExpenseOccurrence.findMany({ where: { template_id: fixaSem.data.id }, include: { financial_entry: true } }) : [];
    check("editar o centro do modelo muda o das contas sem pagamento", !!editada?.ok && ocorrEd.every((o) => o.financial_entry.emporio_cost_center_id === idMarketing), JSON.stringify(editada).slice(0, 200));

    // Propagação ao editar o centro do modelo: só vale para a conta sem pagamento que ainda está no centro ANTERIOR.
    const idTelefonia = await centro("Telefonia", raizD);
    const ocs = [...ocorrCom].sort((x, y) => x.period.getTime() - y.period.getTime());
    await prisma.financialPayment.create({ data: { tenant_id: t.id, entry_id: ocs[0].financial_entry_id, amount: 100, paid_at: new Date() } as Dado });
    const aMao = await Cc.reclassificarLancamentoAction(db, dono, ocs[1].financial_entry_id, { cost_center_id: idMarketing });
    check("preparação: uma conta do modelo reclassificada à mão para outro centro", aMao.ok, JSON.stringify(aMao));
    const mudaB = fixaComCentro.ok ? await Dp.editarDespesaFixaAction(db, dono, fixaComCentro.data.id, { cost_center_id: idTelefonia }) : null;
    check("editar o modelo do centro A para B: ok", !!mudaB?.ok && mudaB.data.cost_center_id === idTelefonia, JSON.stringify(mudaB).slice(0, 200));
    const depoisB = new Map((await lancs({ id: { in: ocs.map((o) => o.financial_entry_id) } })).map((e) => [e.id, e.emporio_cost_center_id]));
    check("as contas sem pagamento e ainda no centro anterior vão para B", ocs.slice(2).every((o) => depoisB.get(o.financial_entry_id) === idTelefonia), JSON.stringify(ocs.slice(2).map((o) => depoisB.get(o.financial_entry_id))));
    check("a conta reclassificada à mão continua em C", depoisB.get(ocs[1].financial_entry_id) === idMarketing);
    check("a conta paga não muda (segue em A)", depoisB.get(ocs[0].financial_entry_id) === idAluguel);

    const auto = await Dp.criarDespesaFixaAction(db, dono, { other_name: "Fornecedor de teste", name: "M139 Energia", amount: 100, due_day: 12, split_kind: "faturamento", cost_center_id: idAluguel } as Dado);
    check("despesa fixa de rateio automático com centro: ok", auto.ok, JSON.stringify(auto).slice(0, 200));
    const mesAgora = hojeStr.slice(0, 7);
    const recalc = auto.ok ? await Dp.recalcularMesDaDespesaFixaAction(db, dono, auto.data.id, { month: mesAgora }) : null;
    check("recalcular o mês: ok", !!recalc?.ok, JSON.stringify(recalc).slice(0, 200));
    const dasAuto = auto.ok ? await lancs({ related_id: auto.data.id, related_module: "emporio" }) : [];
    const novasAuto = dasAuto.filter((e) => e.status !== "cancelled");
    check("as contas refeitas pelo recálculo herdam o centro do modelo", novasAuto.length >= 1 && novasAuto.every((e) => e.emporio_cost_center_id === idAluguel) && dasAuto.every((e) => e.emporio_cost_center_id === idAluguel), `${novasAuto.length}/${dasAuto.length}`);

    // ---------------- Seção 4: reclassificar ----------------
    console.log("\nSeção 4: reclassificar");
    const alvo = comissaoB!;
    check("preparação: a comissão B está em A classificar", alvo.emporio_cost_center_id === idAclass);
    const paraReceita = await chamar(tokDono, R.reclass, "PATCH", "emporio/payables/x/cost-center", { cost_center_id: await sistema("vendas") }, alvo.id);
    check("despesa para folha de receita: 409 TYPE_MISMATCH em cost_center_id", erroDe(paraReceita, 409, "cost_center_id", "TYPE_MISMATCH"), `${paraReceita.status} ${JSON.stringify(paraReceita.corpo)}`);
    const paraPai = await chamar(tokDono, R.reclass, "PATCH", "emporio/payables/x/cost-center", { cost_center_id: idPai }, alvo.id);
    check("para nó com subcentros: 409 NOT_A_LEAF", erroDe(paraPai, 409, "cost_center_id", "NOT_A_LEAF"));
    const semCampo = await chamar(tokDono, R.reclass, "PATCH", "emporio/payables/x/cost-center", {}, alvo.id);
    check("sem cost_center_id: 422 no campo", erroDe(semCampo, 422, "cost_center_id"));
    const ok1 = await chamar(tokDono, R.reclass, "PATCH", "emporio/payables/x/cost-center", { cost_center_id: idAluguel }, alvo.id);
    const depois = await prisma.financialEntry.findUniqueOrThrow({ where: { id: alvo.id } });
    check("reclassificar para folha de despesa: 200, grava, a category não muda", ok1.status === 200 && ok1.corpo.data.cost_center.id === idAluguel && depois.emporio_cost_center_id === idAluguel && depois.category === alvo.category, `${ok1.status} ${JSON.stringify(ok1.corpo)}`);
    check("o Histórico registrou a reclassificação", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "lancamento.reclassificar", target_id: alvo.id } })) === 1);
    check("Gestor não reclassifica: 403", (await chamar(tokGestor, R.reclass, "PATCH", "emporio/payables/x/cost-center", { cost_center_id: idMarketing }, alvo.id)).status === 403);
    const receitaLanc = receitaFiado!;
    const recParaDesp = await chamar(tokDono, R.reclass, "PATCH", "emporio/payables/x/cost-center", { cost_center_id: idMarketing }, receitaLanc.id);
    check("receita para folha de despesa: 409 TYPE_MISMATCH", erroDe(recParaDesp, 409, "cost_center_id", "TYPE_MISMATCH"));
    const recOk = await Cc.reclassificarLancamentoAction(db, dono, receitaLanc.id, { cost_center_id: await sistema("receitas_a_classificar") });
    check("receita para folha de receita (pela action): ok", recOk.ok, JSON.stringify(recOk));

    // ---------------- Seção 5: exceção individual ----------------
    console.log("\nSeção 5: exceção individual");
    const semMotivo = await chamar(tokDono, R.excecao, "PUT", "emporio/payables/x/classification-override", { behavior: "variavel" }, alvo.id);
    check("sem reason: 422 no campo reason", erroDe(semMotivo, 422, "reason"), `${semMotivo.status} ${JSON.stringify(semMotivo.corpo)}`);
    const gravaExc = await chamar(tokDono, R.excecao, "PUT", "emporio/payables/x/classification-override", { behavior: "variavel", nature: "financeira", recurring: false, cash: true, reason: "Pico de safra" }, alvo.id);
    const exc = await prisma.financialEntry.findUniqueOrThrow({ where: { id: alvo.id } });
    check(
      "com reason: grava os quatro campos, quem e quando",
      gravaExc.status === 200 && exc.emporio_override_behavior === "variavel" && exc.emporio_override_nature === "financeira" && exc.emporio_override_recurring === false && exc.emporio_override_cash === true && exc.emporio_override_reason === "Pico de safra" && exc.emporio_override_by_user_id === dono.id && !!exc.emporio_override_at,
      `${gravaExc.status} ${JSON.stringify(gravaExc.corpo)}`,
    );
    check("a exceção não mexe no centro do lançamento", exc.emporio_cost_center_id === idAluguel);
    const limpa = await chamar(tokDono, R.excecao, "PUT", "emporio/payables/x/classification-override", { limpar: true }, alvo.id);
    const volta = await prisma.financialEntry.findUniqueOrThrow({ where: { id: alvo.id } });
    check(
      "limpar volta ao padrão (tudo nulo)",
      limpa.status === 200 && volta.emporio_override_behavior === null && volta.emporio_override_nature === null && volta.emporio_override_recurring === null && volta.emporio_override_cash === null && volta.emporio_override_reason === null && volta.emporio_override_by_user_id === null && volta.emporio_override_at === null,
      `${limpa.status} ${JSON.stringify(limpa.corpo)}`,
    );
    const acoes = (await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: alvo.id, action: { startsWith: "lancamento.excecao" } }, select: { action: true } })).map((a) => a.action).sort();
    check("o Histórico guarda a exceção e o desfazer", acoes.join(",") === "lancamento.excecao,lancamento.excecao_limpar", acoes.join(","));
    const exRec = await chamar(tokDono, R.excecao, "PUT", "emporio/payables/x/classification-override", { behavior: "fixo", reason: "x" }, receitaLanc.id);
    check("receita não tem classificação: 409 TYPE_MISMATCH", erroDe(exRec, 409, undefined, "TYPE_MISMATCH"));
    const exVazia = await Cc.sobrescreverClassificacaoAction(db, dono, alvo.id, { reason: "só motivo" });
    check("exceção sem nenhum dos quatro itens: 422", !exVazia.ok && exVazia.status === 422);

    // ---------------- Seção 6: a fazenda ----------------
    console.log("\nSeção 6: lançamento da fazenda");
    const fazenda = await runSerializableTenantTransaction(db, (tx: Dado) =>
      createLinkedEntry(tx, { entry_type: "expense", category: "Adubo", amount: 10, related_module: "lavoura", related_id: `m139-${stamp}`, occurred_at: new Date() }),
    );
    const fazBanco = await prisma.financialEntry.findUniqueOrThrow({ where: { id: fazenda.id } });
    check("lançamento da fazenda continua sem subcentro", fazBanco.emporio_cost_center_id === null && fazBanco.related_module === "lavoura");
    const recFaz = await chamar(tokDono, R.reclass, "PATCH", "emporio/payables/x/cost-center", { cost_center_id: idAluguel }, fazenda.id);
    check("a fazenda não se reclassifica: 404", recFaz.status === 404);
    check("e nenhum lançamento fora do Empório ganhou subcentro", (await lancs({ related_module: { not: "emporio" }, emporio_cost_center_id: { not: null } })).length === 0);

    // ---------------- Seção 7: paginação com lançamentos sem vencimento ----------------
    console.log("\nSeção 7: lançamentos do centro, com e sem vencimento");
    const idPag = await centro("Paginação", raizD);
    const base0 = Date.now();
    await prisma.financialEntry.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        tenant_id: t.id,
        entry_type: "expense" as const,
        category: "Paginação",
        amount: 1 + i,
        due_date: i < 50 ? new Date(base0 - i * DIA) : null,
        created_at: new Date(base0 + i * 1000),
        emporio_cost_center_id: idPag,
      })),
    });
    const p1 = await Cc.lancamentosDoCentroAction(db, dono, idPag, {});
    check("página 1: 50 itens e cursor", p1.ok && p1.data.items.length === 50 && typeof p1.data.next_cursor === "string", p1.ok ? String(p1.data.items.length) : JSON.stringify(p1));
    const p2 = p1.ok ? await Cc.lancamentosDoCentroAction(db, dono, idPag, { cursor: p1.data.next_cursor as string }) : null;
    check("página 2: os 5 sem vencimento e sem cursor", !!p2 && p2.ok && p2.data.items.length === 5 && p2.data.next_cursor === null, p2 && p2.ok ? String(p2.data.items.length) : JSON.stringify(p2));
    const juntos = [...(p1.ok ? p1.data.items : []), ...(p2 && p2.ok ? p2.data.items : [])];
    check("55 itens, sem repetir nem perder", new Set(juntos.map((e) => e.id)).size === 55);
    check("os datados vêm antes dos sem vencimento", juntos.slice(0, 50).every((e) => e.due_date !== null) && juntos.slice(50).every((e) => e.due_date === null));

    // A virada de página DENTRO dos sem vencimento: o cursor é um lançamento com `due_date` nulo.
    const idMeio = await centro("Paginação no meio", raizD);
    await prisma.financialEntry.createMany({
      data: Array.from({ length: 62 }, (_, i) => ({
        tenant_id: t.id,
        entry_type: "expense" as const,
        category: "Paginação no meio",
        amount: 1 + i,
        due_date: i < 30 ? new Date(base0 - i * DIA) : null,
        created_at: new Date(base0 + (i % 7 === 0 ? 0 : i) * 1000),
        emporio_cost_center_id: idMeio,
      })),
    });
    const m1 = await Cc.lancamentosDoCentroAction(db, dono, idMeio, {});
    const m2 = m1.ok && m1.data.next_cursor ? await Cc.lancamentosDoCentroAction(db, dono, idMeio, { cursor: m1.data.next_cursor }) : null;
    const meio = [...(m1.ok ? m1.data.items : []), ...(m2 && m2.ok ? m2.data.items : [])];
    check("cursor num lançamento sem vencimento: 50 + 12, sem repetir nem perder", meio.length === 62 && new Set(meio.map((e) => e.id)).size === 62 && !!m2 && m2.ok && m2.data.next_cursor === null, `${meio.length} ${new Set(meio.map((e) => e.id)).size}`);

    // ---------------- Seção 8: o dia de Brasília ----------------
    console.log("\nSeção 8: hojeEmData no dia de Brasília");
    const arvore = await Cc.listarArvoreAction(db, dono);
    const hojeBr = diaIsoEmBrasilia(new Date());
    await Cc.classificarCentroAction(db, dono, idMarketing, { valid_from: hojeBr, behavior: "fixo" });
    const arv2 = await Cc.listarArvoreAction(db, dono);
    const mk = arv2.ok ? arv2.data.find((c) => c.id === idMarketing) : null;
    check("classificação que começa hoje em Brasília já vale hoje", arvore.ok && mk?.classification?.behavior === "fixo" && mk?.classification?.valid_from === hojeBr, JSON.stringify(mk?.classification));

    // ---------------- Seção 9: a própria trava (conferência 21 do npm run check) ----------------
    console.log("\nSeção 9: a conferência 21 em fixtures de texto");
    const { criacoesDeLancamentoSemCentro: trava } = await import("./check-repo");
    const dentro = (corpo: string) => `async function f(tx: Tx) {\n  ${corpo}\n}\n`;
    const fixSemCampo = trava(dentro('await createLinkedEntry(tx, { entry_type: "expense", category: "X", amount: 1, related_module: "emporio", related_id: "a", occurred_at: new Date() });'));
    check("objeto literal sem o campo: reprova", fixSemCampo.length === 1 && fixSemCampo[0].chamada === "createLinkedEntry" && fixSemCampo[0].motivo === "falta emporio_cost_center_id", JSON.stringify(fixSemCampo));
    const comCampo = trava(dentro('await createLinkedEntry(tx, { entry_type: "expense", related_module: "emporio", emporio_cost_center_id: await idDoCentroDeSistema(tx, "frete") });'));
    check("objeto literal com o campo: passa", comCampo.length === 0, JSON.stringify(comCampo));
    const porVariavel = trava(dentro("const dados = montar();\n  await createLinkedEntry(tx, dados);"));
    check("argumento por variável: reprova", porVariavel.length === 1 && porVariavel[0].motivo.startsWith("dados por variavel"), JSON.stringify(porVariavel));
    const comSpread = trava(dentro('await createLinkedEntry(tx, { ...base, related_module: "lavoura" });'));
    check("spread sem o campo explícito: reprova", comSpread.length === 1 && comSpread[0].motivo.startsWith("usa spread"), JSON.stringify(comSpread));
    const spreadComCampo = trava(dentro("await createLinkedEntry(tx, { ...base, emporio_cost_center_id: centro });"));
    check("spread com o campo listado junto: passa", spreadComCampo.length === 0, JSON.stringify(spreadComCampo));
    const outroModulo = trava(dentro('await createLinkedEntry(tx, { entry_type: "expense", category: "Adubo", amount: 1, related_module: "lavoura", related_id: "a", occurred_at: new Date() });'));
    check("objeto de outro módulo (sem related_module emporio): passa", outroModulo.length === 0, JSON.stringify(outroModulo));
    const prismaDireto = trava(dentro('await tx.financialEntry.create({ data: scoped({ related_module: "emporio", amount: 1 }) });'));
    check("financialEntry.create do Empório sem o campo: reprova", prismaDireto.length === 1 && prismaDireto[0].chamada === "financialEntry.create", JSON.stringify(prismaDireto));
    const prismaVariavel = trava(dentro("await tx.financialEntry.createMany({ data: linhas });"));
    check("financialEntry.createMany com data por variável: reprova", prismaVariavel.length === 1 && prismaVariavel[0].motivo.startsWith("dados por variavel"), JSON.stringify(prismaVariavel));
    const emComentario = trava(dentro('// await createLinkedEntry(tx, dados);\n  const x = 1;'));
    check("chamada só em comentário: não conta", emComentario.length === 0, JSON.stringify(emComentario));
  } finally {
    const { prisma } = await import("@/lib/prisma");
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M139 (Módulo 39, Empório): lançamento com centro de custo passou." : `\n❌ M139 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH" | "PUT", url: string, corpo?: unknown, id?: string): Promise<Resp> {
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
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
