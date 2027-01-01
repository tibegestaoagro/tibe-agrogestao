import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";
import { hojeEmBrasilia } from "@/lib/emporio/datas";

exigirBancoLocal();

/**
 * M144: Módulo 39 (Empório), Documento Mestre, fatia 2b-2, Task 7: conta a receber manual (RF-FIN-008, C15 a C17, C21).
 * Roda: `npm run test:m144`
 *
 * Seção 1: criar em parcelas e as recusas (soma, centro, cliente e outro juntos, papel).
 * Seção 2: Review Focus 1: a 2ª parcela recebida com desconto; só ela muda.
 * Seção 3: Review Focus 2: o devedor "outro" recebe por PIX sem cliente e estorna; fora da ficha e do limite.
 * Seção 4: C16 e C17: com cliente entra no devendo e no limite; o Resultado da Loja não muda.
 * Seção 5: cancelar (baixa viva recusa; o grupo cancela só as abertas).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M144: Módulo 39 (Empório), Documento Mestre 2b-2: conta a receber manual\n");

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
const chave = (p: string) => `m144-${p}-${stamp}-${(seq += 1)}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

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
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Rc = await import("@/lib/actions/emporio-receber");
  const { listarContasAReceberAction: ContasAReceber } = await import("@/lib/actions/emporio-financeiro");
  const { estadoDeCredito } = await import("@/lib/actions/emporio-credito");
  const { resultadoDaLojaAction } = await import("@/lib/actions/emporio-resultado");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const R = {
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    criar: () => import("@/app/api/v1/emporio/receivables/route"),
    lote: () => import("@/app/api/v1/emporio/settlements/route"),
    cancelar: () => import("@/app/api/v1/emporio/receivables/[id]/cancel/route"),
    estornarLiq: () => import("@/app/api/v1/emporio/settlements/[id]/reverse/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M144 A ${stamp}`, document: `M144A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = { id: await empresaDeTeste(t.id) };
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M144", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M144 ${suf}`, email: `m144-${suf}-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", ...extra } });
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M144 own", email: `m144-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tokDe = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await tokDe(ownerRow);
    const vendU = await mkU("vend", { emporio_role: "vendedor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendU.id, establishment_id: loja.id } });
    const tokVend = await tokDe(vendU);
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const contaR = await Cx.criarContaAction(db, ator, { name: `M144 Conta ${stamp}`, bank: "Banco M144", company_id: empresa1.id } as Dado);
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const B1 = contaR.data.id as string;
    await prisma.bankAccount.update({ where: { id: B1 }, data: { company_id: empresa1.id } });
    const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: B1, amount: 1000 });
    if (!sb.ok) throw new Error(`saldo inicial: ${j(sb)}`);
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    await abrirTurnoDeTeste(db, ator, loja.id);
    const receita = await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar")) as string;
    const despesa = await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar")) as string;
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M144 Cliente ${stamp}` } });

    const hoje = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);
    const mais = (n: number) => new Date(hoje.getTime() + n * DIA);
    const saldoConta = async (id: string) => (await (await import("@/lib/actions/emporio-caixa")).saldosDasContas(db)).get(id) ?? 0;
    const pagoPrincipal = async (id: string) => Number((await prisma.financialPayment.aggregate({ where: { entry_id: id }, _sum: { amount: true } }))._sum.amount ?? 0);
    const status = async (id: string) => (await prisma.financialEntry.findUnique({ where: { id } }))?.status;
    const tres = (extra: Dado = {}) => ({
      establishment_id: loja.id, cost_center_id: receita, description: `Contrato ${seq}`, amount: 3000, issued_on: hoje,
      parcelas: [{ amount: 1000, due_date: mais(5) }, { amount: 1000, due_date: mais(35) }, { amount: 1000, due_date: mais(65) }],
      ...extra,
    });
    const criar = async (extra: Dado = {}) => {
      const r = await Rc.criarContaAReceberAction(db, ator, tres(extra));
      if (!r.ok) throw new Error(`criar: ${j(r)}`);
      return r.data;
    };
    const receberRota = (corpo: Dado, tk = tok) => chamar(tk, R.receber, "POST", "emporio/receivables/receive", { establishment_id: loja.id, ...corpo });
    const resultado = async () => j((await resultadoDaLojaAction(db, ator, { establishment_id: loja.id, month: hojeEmBrasilia().slice(0, 7) })));
    const fiadoDeTodos = async () => ((await Cx.listarFiadoAction(db, ator)) as Dado).data as Dado[];

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: criar em parcelas e as recusas");
    const res0 = await resultado();
    const c1 = await criar({ customer_id: cliente.id, document: "NF 123" });
    check("cria_tres_parcelas_que_somam_o_total: 3 parcelas de 1.000, números 1, 2, 3, mesmo grupo", c1.entries.length === 3 &&
      c1.entries.map((e: Dado) => e.installment_no).join() === "1,2,3" && c1.entries.every((e: Dado) => e.amount === 1000), j(c1));
    const linhas1 = await prisma.financialEntry.findMany({ where: { emporio_title_group_id: c1.group_id }, orderBy: { emporio_installment_no: "asc" } });
    check("as três gravadas como receita do Empório, manual, no mesmo grupo, com documento e subcentro", linhas1.length === 3 &&
      linhas1.every((l) => l.entry_type === "income" && l.related_module === "emporio" && l.related_id === loja.id && l.emporio_manual && l.category === Rc.CATEGORIA_RECEBER_AVULSA &&
        l.emporio_document === "NF 123" && l.emporio_cost_center_id === receita && l.emporio_customer_id === cliente.id && l.status === "pending" && !l.emporio_direct));
    check("o Histórico registrou receber.avulsa.criar", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "receber.avulsa.criar" } })) === 1);

    const soma = await Rc.criarContaAReceberAction(db, ator, tres({ amount: 3000.01, customer_id: cliente.id }));
    check("soma_diferente_recusa_TOTAL_MISMATCH no campo parcelas", !soma.ok && soma.code === "TOTAL_MISMATCH" && soma.field === "parcelas", j(soma));
    const desp = await Rc.criarContaAReceberAction(db, ator, tres({ cost_center_id: despesa, customer_id: cliente.id }));
    check("centro_de_despesa_recusa_TYPE_MISMATCH no campo cost_center_id", !desp.ok && desp.code === "TYPE_MISMATCH" && desp.field === "cost_center_id", j(desp));
    const juntos = await Rc.criarContaAReceberAction(db, ator, tres({ customer_id: cliente.id, other_name: "Fulano" }));
    check("cliente_e_outro_juntos_recusa no campo customer_id", !juntos.ok && juntos.field === "customer_id", j(juntos));
    const nenhum = await Rc.criarContaAReceberAction(db, ator, tres());
    check("nem cliente nem outro: recusa no campo customer_id", !nenhum.ok && nenhum.field === "customer_id", j(nenhum));
    const antes = await Rc.criarContaAReceberAction(db, ator, tres({ customer_id: cliente.id, parcelas: [{ amount: 3000, due_date: mais(-1) }] }));
    check("vencimento antes da emissão: recusa em parcelas", !antes.ok && antes.field === "parcelas", j(antes));
    const doc = await Rc.criarContaAReceberAction(db, ator, tres({ customer_id: cliente.id, document: "x".repeat(61) }));
    check("documento com mais de 60: recusa em document", !doc.ok && doc.field === "document", j(doc));
    const muitas = await Rc.criarContaAReceberAction(db, ator, tres({ customer_id: cliente.id, amount: 61, parcelas: Array.from({ length: 61 }, () => ({ amount: 1, due_date: mais(3) })) }));
    check("61 parcelas: recusa em parcelas", !muitas.ok && muitas.field === "parcelas", j(muitas));
    const semNada = await prisma.financialEntry.count({ where: { tenant_id: t.id, category: Rc.CATEGORIA_RECEBER_AVULSA } });
    check("nenhuma recusa gravou parcela (só as 3 da primeira)", semNada === 3, String(semNada));
    const vend = await chamar(tokVend, R.criar, "POST", "emporio/receivables", { ...tres({ customer_id: cliente.id }), issued_on: iso(hoje), parcelas: [{ amount: 3000, due_date: iso(mais(3)) }] });
    check("vendedor_nao_cria: 403", vend.status === 403, `${vend.status} ${j(vend.corpo)}`);

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2 (Review Focus 1): a 2ª parcela com 50,00 de desconto");
    const [p1, p2, p3] = linhas1;
    const b0 = await saldoConta(B1);
    const r2 = await receberRota({
      operation_key: chave("r"), customer_id: cliente.id,
      linhas: [{ entry_id: p2.id, method: "pix", amount: 950, bank_account_id: B1, discount: 50, discount_reason: "Pagou adiantado" }],
    });
    check("recebe a 2ª parcela com desconto: 201", r2.status === 201, `${r2.status} ${j(r2.corpo)}`);
    check("segunda_parcela_recebida_com_desconto_so_ela_muda: principal 1.000, dinheiro 950", (await pagoPrincipal(p2.id)) === 1000 && (await status(p2.id)) === "paid" &&
      (await saldoConta(B1)) === b0 + 95000, `${await pagoPrincipal(p2.id)} ${await saldoConta(B1)} ${b0}`);
    check("a 1ª e a 3ª seguem abertas, sem baixa", (await status(p1.id)) === "pending" && (await status(p3.id)) === "pending" &&
      (await pagoPrincipal(p1.id)) === 0 && (await pagoPrincipal(p3.id)) === 0);
    const ficha = (await fiadoDeTodos()).find((c) => c.customer_id === cliente.id);
    check("na ficha e em A receber o cliente deve 2.000 e as duas parcelas abertas aparecem (sem sale_id)", ficha?.owed === 2000 && ficha.entries.length === 2 &&
      ficha.entries.every((e: Dado) => e.sale_id === null) && ficha.entries.some((e: Dado) => e.entry_id === p1.id) && ficha.entries.some((e: Dado) => e.entry_id === p3.id), j(ficha));

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3 (Review Focus 2): o devedor outro");
    const co = await criar({ other_name: "Cooperativa do Vale", amount: 500, parcelas: [{ amount: 500, due_date: mais(2) }] });
    const eo = co.entries[0].id as string;
    const gOutro = await Cx.listarFiadoAction(db, ator);
    check("outro_fora_da_ficha_e_do_limite: não aparece na lista de quem deve", gOutro.ok && !(gOutro.data as Dado[]).some((c) => c.entries.some((e: Dado) => e.entry_id === eo)));
    const credCli = await estadoDeCredito(db, cliente.id);
    check("e não entra no limite do cliente (devendo 2.000)", credCli.owed_cent === 200000, String(credCli.owed_cent));
    const semCliente = await receberRota({ operation_key: chave("x"), linhas: [{ method: "pix", amount: 500, bank_account_id: B1 }] });
    check("linha sem entry_id e sem cliente: 422 em linhas", erroDe(semCliente, 422, "linhas"), `${semCliente.status} ${j(semCliente.corpo)}`);
    const bO = await saldoConta(B1);
    const ro = await receberRota({ operation_key: chave("o"), linhas: [{ entry_id: eo, method: "pix", amount: 500, bank_account_id: B1 }] });
    check("outro_recebe_por_pix_sem_cliente: 201, quitou e a conta ganhou 500", ro.status === 201 && (await status(eo)) === "paid" && (await saldoConta(B1)) === bO + 50000 &&
      ro.corpo.data?.parts?.[0]?.sale_id === null, `${ro.status} ${j(ro.corpo)}`);
    const movO = await prisma.cashMovement.findFirst({ where: { financial_payment_id: ro.corpo.data?.parts?.[0]?.financial_payment_id } });
    check("o movimento do recebimento não aponta para venda nenhuma", !!movO && movO.sale_id === null);
    const eso = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${ro.corpo.data?.settlement_id}/reverse`, { operation_key: chave("e"), reason: "Recebido por engano" }, String(ro.corpo.data?.settlement_id));
    check("e estorna: o título volta a pendente e a conta devolve os 500", eso.status === 201 && (await status(eo)) === "pending" && (await saldoConta(B1)) === bO, `${eso.status} ${j(eso.corpo)}`);
    const ar = await ContasAReceber(db, ator, {});
    const tit = ar.ok ? ar.data.manual_titles : [];
    const doOutro = tit.find((x: Dado) => x.entry_id === eo);
    check("a_receber_lista_o_outro_e_as_parcelas: o outro vem com nome, parcela 1/1 e aberto 500", !!doOutro && doOutro.customer_id === null &&
      doOutro.other_name === "Cooperativa do Vale" && doOutro.installment_no === 1 && doOutro.installments === 1 && doOutro.open === 500 && doOutro.amount === 500 &&
      typeof doOutro.due_date === "string", j(doOutro));
    const doCli = tit.filter((x: Dado) => x.customer_id === cliente.id).sort((a: Dado, b: Dado) => a.installment_no - b.installment_no);
    check("a_receber_lista_o_outro_e_as_parcelas: as parcelas abertas do cliente (1/3 e 3/3, documento NF 123), a paga fora", doCli.length === 2 &&
      doCli[0].installment_no === 1 && doCli[1].installment_no === 3 && doCli.every((x: Dado) => x.installments === 3 && x.document === "NF 123" && x.open === 1000 && x.customer_name === cliente.name && x.other_name === null), j(doCli));
    check("e o outro continua fora de `fiado` (lista de cliente)", ar.ok && !ar.data.fiado.some((c: Dado) => c.entries.some((e: Dado) => e.entry_id === eo)) &&
      ar.data.fiado.some((c: Dado) => c.entries.some((e: Dado) => e.entry_id === p1.id)));
    const sumario = ar.ok ? ar.data.summary : null;
    check("o outro entra no summary por título (a vencer: 2.000 do cliente em 1 cliente, mais 500 do outro em 1 título)", !!sumario && sumario.upcoming.total === 2500 && sumario.upcoming.count === 2, j(sumario));
    const viaRotaFin = await chamar(tok, () => import("@/app/api/v1/emporio/finance/receivables/route"), "GET", "emporio/finance/receivables");
    check("a rota finance/receivables devolve manual_titles com o outro", viaRotaFin.status === 200 && viaRotaFin.corpo.data?.manual_titles?.some((x: Dado) => x.entry_id === eo && x.other_name === "Cooperativa do Vale"),
      `${viaRotaFin.status}`);
    const comCliente = await receberRota({ operation_key: chave("c"), customer_id: cliente.id, linhas: [{ entry_id: eo, method: "pix", amount: 500, bank_account_id: B1 }] });
    check("com o cliente na linha o título do outro não vale (404 em linhas)", erroDe(comCliente, 404, "linhas"), `${comCliente.status} ${j(comCliente.corpo)}`);
    const dos = await receberRota({ operation_key: chave("d"), linhas: [{ entry_id: p1.id, method: "pix", amount: 100, bank_account_id: B1 }] });
    check("a linha sem cliente não recebe título de cliente (404 em linhas)", erroDe(dos, 404, "linhas") && (await pagoPrincipal(p1.id)) === 0, `${dos.status} ${j(dos.corpo)}`);

    const bL = await saldoConta(B1);
    const lote = await chamar(tok, R.lote, "POST", "emporio/settlements", {
      kind: "receber", operation_key: chave("l"), establishment_id: loja.id,
      linhas: [{ entry_id: eo, method: "pix", amount: 500, bank_account_id: B1 }],
    });
    check("lote_pela_rota_recebe_o_outro_sem_cliente: 201, quitou e a conta ganhou 500", lote.status === 201 && (await status(eo)) === "paid" && (await saldoConta(B1)) === bL + 50000,
      `${lote.status} ${j(lote.corpo)}`);
    const loteSem = await chamar(tok, R.lote, "POST", "emporio/settlements", {
      kind: "receber", operation_key: chave("l"), establishment_id: loja.id, linhas: [{ method: "pix", amount: 10, bank_account_id: B1 }],
    });
    check("lote sem cliente e sem entry_id: 422 em linhas", erroDe(loteSem, 422, "linhas"), `${loteSem.status} ${j(loteSem.corpo)}`);
    const arDepois = await ContasAReceber(db, ator, {});
    check("quitado, o outro sai de manual_titles", arDepois.ok && !arDepois.data.manual_titles.some((x: Dado) => x.entry_id === eo));

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4 (C16, C17): dívida inclui, resultado não");
    check("com_cliente_entra_no_devendo_e_no_limite: owed 2.000, só as duas parcelas abertas", credCli.owed_cent === 200000 &&
      ficha?.entries.length === 2);
    const c4 = await criar({ customer_id: cliente.id, amount: 100, parcelas: [{ amount: 100, due_date: mais(1) }] });
    const credDepois = await estadoDeCredito(db, cliente.id);
    check("uma conta nova de 100 com o cliente sobe o devendo para 2.100", credDepois.owed_cent === 210000 && c4.entries.length === 1, String(credDepois.owed_cent));
    // C17 + C13: a conta a receber não entra no resultado, mas o DESCONTO da baixa dela (50) entra na linha financeira
    // `discount_given`, como em qualquer baixa. Tudo o mais (vendas, margem, fixas, resultado) tem de ficar igual.
    const ler = (s: string) => JSON.parse(s).data as Dado;
    const a0 = ler(res0);
    const a1 = ler(await resultado());
    const mudou = Object.keys(a1).filter((k) => j(a1[k]) !== j(a0[k]));
    check("resultado_da_loja_nao_muda (C17): só o desconto da baixa aparece na linha financeira", a0.discount_given === 0 && a1.discount_given === 50 &&
      mudou.every((k) => k === "discount_given" || k === "result") &&
      a1.sales === a0.sales && a1.margin === a0.margin && a1.fixed_expenses === a0.fixed_expenses && a1.cost === a0.cost, `mudou: ${mudou.join(",")}`);
    console.log(`  (campos que mudaram: ${mudou.join(", ")})`);

    // ------------------------------------------------------------------ Seção 5
    console.log("\nSeção 5: cancelar");
    const cBaixa = await Rc.cancelarContaAReceberAction(db, ator, { entry_id: p2.id, reason: "Teste" });
    check("cancelar_com_baixa_viva_recusa_ENTRY_HAS_PAYMENTS", !cBaixa.ok && cBaixa.code === "ENTRY_HAS_PAYMENTS", j(cBaixa));
    const cG = await Rc.cancelarContaAReceberAction(db, ator, { entry_id: p1.id, reason: "Contrato desfeito", whole_group: true });
    check("cancelar_grupo_cancela_so_as_abertas: a 1ª e a 3ª canceladas, a paga fica", cG.ok && cG.data.cancelled_ids.length === 2 &&
      (await status(p1.id)) === "cancelled" && (await status(p3.id)) === "cancelled" && (await status(p2.id)) === "paid", j(cG));
    const cDeNovo = await Rc.cancelarContaAReceberAction(db, ator, { entry_id: p1.id, reason: "De novo" });
    check("cancelar de novo: 409 ENTRY_CANCELED", !cDeNovo.ok && cDeNovo.code === "ENTRY_CANCELED", j(cDeNovo));
    const semMotivo = await chamar(tok, R.cancelar, "POST", `emporio/receivables/${c4.entries[0].id}/cancel`, { reason: "" }, c4.entries[0].id);
    check("rota sem motivo: 422 em reason", erroDe(semMotivo, 422, "reason"), `${semMotivo.status} ${j(semMotivo.corpo)}`);
    const cUma = await chamar(tok, R.cancelar, "POST", `emporio/receivables/${c4.entries[0].id}/cancel`, { reason: "Lançada errada" }, c4.entries[0].id);
    check("rota cancelar: 200 e a parcela cancelada", cUma.status === 200 && (await status(c4.entries[0].id)) === "cancelled", `${cUma.status} ${j(cUma.corpo)}`);
    check("o Histórico registrou os cancelamentos", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "receber.avulsa.cancelar" } })) === 2);

    // ------------------------------------------------------------------ rota
    console.log("\nRota POST /emporio/receivables");
    const ok1 = await chamar(tok, R.criar, "POST", "emporio/receivables", {
      establishment_id: loja.id, other_name: "Rota Ltda", cost_center_id: receita, description: "Venda de contrato", amount: 200, issued_on: iso(hoje), document: "REC-9",
      parcelas: [{ amount: 100, due_date: iso(mais(10)) }, { amount: 100, due_date: iso(mais(40)) }],
    });
    check("rota_POST_201: grupo e duas parcelas", ok1.status === 201 && ok1.corpo.data?.entries?.length === 2 && !!ok1.corpo.data?.group_id, `${ok1.status} ${j(ok1.corpo)}`);
    const rec = await chamar(tok, R.criar, "POST", "emporio/receivables", {
      establishment_id: loja.id, cost_center_id: receita, description: "x", amount: 200, issued_on: iso(hoje), other_name: "Rota", parcelas: [{ amount: 150, due_date: iso(mais(10)) }],
    });
    check("rota_recusa_com_field: TOTAL_MISMATCH em parcelas", erroDe(rec, 422, "parcelas", "TOTAL_MISMATCH"), `${rec.status} ${j(rec.corpo)}`);
    const rz = await chamar(tok, R.criar, "POST", "emporio/receivables", { establishment_id: loja.id, description: "x" });
    check("rota_recusa_com_field: corpo incompleto sai do Zod com field", rz.status === 422 && !!rz.corpo?.error?.field, `${rz.status} ${j(rz.corpo)}`);

    // ------------------------------------------------------------------ Seção 6: o devedor sem cadastro na cobrança
    console.log("\nSeção 6: o devedor sem cadastro nos vencidos, na idade da dívida e no Meu Dia (Q685)");
    const { itensDoEmporioNoDia } = await import("@/lib/actions/emporio-meu-dia");
    const { papelFinanceiro } = await import("./_emporio-papel");
    const { withBearer } = await import("./_escopo-de-requisicao");
    const tB = await prisma.tenant.create({
      data: { name: `M144 B ${stamp}`, document: `M144B${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(tB.id);
    await prisma.tenantProfile.create({ data: { tenant_id: tB.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: tB.id, feature_key: "emporio", enabled: true } });
    const empresaB = { id: await empresaDeTeste(tB.id) };
    const lojaB = await prisma.establishment.create({ data: { tenant_id: tB.id, name: "Loja B M144", company_id: empresaB.id } });
    const dbB = prismaForTenant(tB.id) as Dado;
    await runSerializableTenantTransaction(dbB, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkB = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: tB.id, name: `M144 B ${suf}`, email: `m144b-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const donoRowB = await mkB("own", "OWNER");
    const finRowB = await mkB("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const vendRowB = await mkB("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: tB.id, user_id: vendRowB.id, establishment_id: lojaB.id } });
    const donoB = { id: donoRowB.id as string, role: "OWNER" as const };
    const tokB = await tokDe(donoRowB);
    await prisma.emporioSettings.upsert({
      where: { tenant_id: tB.id },
      create: { tenant_id: tB.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const receitaB = await runSerializableTenantTransaction(dbB, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar")) as string;
    const cadastrado = await prisma.emporioCustomer.create({ data: { tenant_id: tB.id, name: "Sitio Boa Vista" } });
    const titulo = async (quem: Dado, valorT: number, vence: Date) => {
      const r = await Rc.criarContaAReceberAction(dbB, donoB, {
        establishment_id: lojaB.id, cost_center_id: receitaB, description: `Título M144 ${(seq += 1)}`, amount: valorT, issued_on: mais(-40),
        parcelas: [{ amount: valorT, due_date: vence }], ...quem,
      });
      if (!r.ok) throw new Error(`título B: ${j(r)}`);
    };
    await titulo({ customer_id: cadastrado.id }, 30, mais(-8));

    const R6 = {
      hoje: () => import("@/app/api/v1/emporio/finance/today/route"),
      idade: () => import("@/app/api/v1/emporio/finance/reports/receivables-aging/route"),
      ficha: () => import("@/app/api/v1/emporio/customers/[id]/route"),
      credito: () => import("@/app/api/v1/emporio/customers/[id]/credit/route"),
    };
    const vencidosDeHoje = async () => {
      const r = await chamar(tokB, R6.hoje, "GET", "emporio/finance/today");
      if (r.status !== 200) throw new Error(`today: ${r.status} ${j(r.corpo)}`);
      return r.corpo.data.overdue_fiado as { customers: number; total: number };
    };
    const doCadastrado = async () => {
      const fiado = (await Cx.listarFiadoAction(dbB, donoB)) as Dado;
      const ficha = await chamar(tokB, R6.ficha, "GET", `emporio/customers/${cadastrado.id}`, undefined, cadastrado.id);
      const credito = await chamar(tokB, R6.credito, "GET", `emporio/customers/${cadastrado.id}/credit`, undefined, cadastrado.id);
      return { fiado: j(fiado.data), ficha: `${ficha.status} ${j(ficha.corpo.data)}`, credito: `${credito.status} ${j(credito.corpo.data)}`, limite: j(await estadoDeCredito(dbB, cadastrado.id)) };
    };
    const antesVencidos = await vencidosDeHoje();
    const antesCad = await doCadastrado();
    check("(preparo) antes das contas sem cadastro: 1 devedor vencido, 30,00", antesVencidos.customers === 1 && antesVencidos.total === 30, j(antesVencidos));

    // "mês que vem" é o dia 15 do mês seguinte, em qualquer dia em que a suíte rode.
    const mesQueVem = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() + 1, 15));
    await titulo({ other_name: "Sitio Boa Vista" }, 100, mais(-10));
    await titulo({ other_name: "SITIO BOA VISTA " }, 50, mais(-5));
    await titulo({ other_name: "Chacara Nova" }, 70, mesQueVem);

    const idade = await chamar(tokB, R6.idade, "GET", "emporio/finance/reports/receivables-aging");
    const linhasIdade = (idade.corpo?.data?.customers ?? []) as Dado[];
    const semCadastro = linhasIdade.filter((c) => c.customer_id === null);
    check("idade da dívida: UMA linha sem cadastro, com o nome do título mais antigo, total 150 e sem telefone",
      idade.status === 200 && semCadastro.length === 1 && semCadastro[0].customer_name === "Sitio Boa Vista" && semCadastro[0].total === 150 && semCadastro[0].phone === null,
      `${idade.status} ${j(linhasIdade.map((c) => [c.customer_id, c.customer_name, c.total]))}`);
    check("idade da dívida: o cliente cadastrado de mesmo nome segue separado, com 30",
      linhasIdade.filter((c) => c.customer_id === cadastrado.id && c.total === 30).length === 1, j(linhasIdade.map((c) => [c.customer_id, c.total])));
    check("(continua) a conta que vence no mês que vem não está nos vencidos", !linhasIdade.some((c) => c.customer_name === "Chacara Nova"), j(linhasIdade.map((c) => c.customer_name)));
    check("idade da dívida: o total geral é 180", idade.corpo?.data?.totals?.total === 180, j(idade.corpo?.data?.totals));

    const depoisVencidos = await vencidosDeHoje();
    check("vencidos do resumo: o grupo sem cadastro soma 1 devedor e 150,00",
      depoisVencidos.customers === antesVencidos.customers + 1 && depoisVencidos.total === antesVencidos.total + 150, j([antesVencidos, depoisVencidos]));

    const diaFin = await itensDoEmporioNoDia(dbB, { id: finRowB.id, role: "OPERADOR" });
    const doOutroNoDia = diaFin.filter((i) => i.href === "/emporio/financeiro/receber");
    check("Meu Dia, como Financeiro: um item do devedor Sitio Boa Vista, de 150, com link para o A receber",
      doOutroNoDia.length === 1 && doOutroNoDia[0].titulo.includes("Sitio Boa Vista") && doOutroNoDia[0].valor === 150, j(diaFin.map((i) => [i.titulo, i.valor, i.href])));
    const diaVend = await itensDoEmporioNoDia(dbB, { id: vendRowB.id, role: "OPERADOR" });
    check("(continua) Meu Dia, como Vendedor: o item sem cadastro não aparece",
      !diaVend.some((i) => i.href === "/emporio/financeiro/receber" || (/sitio boa vista/i.test(i.titulo) && i.href !== "/emporio/fiado")), j(diaVend.map((i) => [i.titulo, i.href])));

    const depoisCad = await doCadastrado();
    check("(continua) listarFiadoAction não muda", depoisCad.fiado === antesCad.fiado, depoisCad.fiado.slice(0, 300));
    check("(continua) a ficha e o limite de crédito do cliente cadastrado não mudam",
      depoisCad.ficha.startsWith("200 ") && depoisCad.credito.startsWith("200 ") && depoisCad.ficha === antesCad.ficha && depoisCad.credito === antesCad.credito && depoisCad.limite === antesCad.limite,
      j([antesCad.credito, depoisCad.credito]).slice(0, 400));

    const rotaIdade = await R6.idade();
    const csv = await (await withBearer(tokB, (): Promise<Response> => rotaIdade.GET(new Request("http://localhost/api/v1/emporio/finance/reports/receivables-aging?format=csv")))).text();
    const linhaCsv = csv.split("\n").filter((l) => l.includes("Sitio Boa Vista") && l.includes("150,00"));
    check("o CSV da idade da dívida traz a linha do devedor sem cadastro, com o nome", linhaCsv.length === 1, csv.slice(0, 500));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M144 (Módulo 39, Empório): conta a receber manual passou." : `\n❌ M144 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
