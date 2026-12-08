import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M145: Módulo 39 (Empório), Documento Mestre, fatia 2b-2, Task 8: entrada e saída direta (RF-FIN-042, C18).
 * Roda: `npm run test:m145`
 *
 * Seção 1: saída (conta sem saldo pede confirmação, gaveta sem saldo recusa, outra empresa).
 * Seção 2: entrada (gaveta no caixa do turno, conta, data).
 * Seção 3: fora de A pagar e de A receber, e adiar/cancelar recusam.
 * Seção 4: estorno (inverte o movimento exato e cancela o título; duas vezes recusa; saldo da gaveta).
 * Seção 5: papel, chave repetida e as rotas.
 * (`prever` nasce na Task 9, que também recusa o lançamento direto.)
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💸 M145: Módulo 39 (Empório), Documento Mestre 2b-2: lançamento direto\n");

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
const chave = (p: string) => `m145-${p}-${stamp}-${(seq += 1)}`;

async function chamar(tok: string, rota: () => Promise<Dado>, url: string, corpo: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Ld = await import("@/lib/actions/emporio-lancamento-direto");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Rt = await import("@/lib/actions/emporio-relatorio-turno");
  const Cl = await import("@/lib/actions/emporio-clientes");
  const { listarContasAReceberAction: ContasAReceber } = await import("@/lib/actions/emporio-financeiro");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const R = {
    lancar: () => import("@/app/api/v1/emporio/direct-entries/route"),
    estornar: () => import("@/app/api/v1/emporio/direct-entries/[id]/reverse/route"),
    estornarBaixa: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
    estornarLiq: () => import("@/app/api/v1/emporio/settlements/[id]/reverse/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M145 A ${stamp}`, document: `M145A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M145" } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M145" } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M145", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M145 ${suf}`, email: `m145-${suf}-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", ...extra } });
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M145 own", email: `m145-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tokDe = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await tokDe(ownerRow);
    const gestorU = await mkU("gest", { emporio_role: "gestor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorU.id, establishment_id: loja.id } });
    const gestorAtor = { id: gestorU.id as string, role: "OPERADOR" as const };
    const tokGestor = await tokDe(gestorU);
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const mkConta = async (nome: string, empresaId: string, saldo: number) => {
      const r = await Cx.criarContaAction(db, ator, { name: `${nome} ${stamp}`, bank: "Banco M145", company_id: empresaId } as Dado);
      if (!r.ok) throw new Error(`conta: ${j(r)}`);
      const id = r.data.id as string;
      await prisma.bankAccount.update({ where: { id }, data: { company_id: empresaId } });
      if (saldo > 0) {
        const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: id, amount: saldo });
        if (!sb.ok) throw new Error(`saldo inicial: ${j(sb)}`);
      }
      return id;
    };
    const B1 = await mkConta("Conta com saldo", empresa1.id, 1000);
    const B0 = await mkConta("Conta vazia", empresa1.id, 0);
    const B2 = await mkConta("Conta da outra empresa", empresa2.id, 1000);
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const turno = await abrirTurnoDeTeste(db, ator, loja.id);
    const receita = await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar")) as string;
    const despesa = await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar")) as string;
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M145 Cliente ${stamp}` } });

    const hoje = hojeEmBrasilia() as Date;
    const mais = (n: number) => new Date(hoje.getTime() + n * DIA);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const saldoConta = async (id: string) => (await Cx.saldosDasContas(db)).get(id) ?? 0;
    const saldoGaveta = async () => Cx.saldoDoCaixa(db, turno.cash_register_id);
    const status = async (id: string) => (await prisma.financialEntry.findUnique({ where: { id } }))?.status;
    const diretos = () => prisma.financialEntry.count({ where: { tenant_id: t.id, emporio_direct: true } });
    const liquidacoes = () => prisma.emporioSettlement.count({ where: { tenant_id: t.id } });
    const movimentosDe = (entryId: string) => prisma.cashMovement.findMany({ where: { financial_payment: { entry_id: entryId } }, orderBy: { created_at: "asc" } });
    const base = (extra: Dado = {}) => ({
      operation_key: chave("k"), nature: "entrada" as const, establishment_id: loja.id, occurred_on: hoje, amount: 100,
      description: `Lançamento ${seq}`, cost_center_id: receita, place: { bank_account_id: B1 }, ...extra,
    });
    const entrada = (extra: Dado = {}) => Ld.lancarDiretoAction(db, ator, base(extra));
    const saida = (extra: Dado = {}) => Ld.lancarDiretoAction(db, ator, base({ nature: "saida", cost_center_id: despesa, other_name: "Fornecedor de teste", ...extra }));
    const dado = <T>(r: { ok: boolean } & Dado): T => {
      if (!r.ok) throw new Error(`esperava ok: ${j(r)}`);
      return r.data as T;
    };

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: saída");
    const k1 = chave("s1");
    const b0Antes = await saldoConta(B0);
    const n0 = await diretos();
    const l0 = await liquidacoes();
    const s1 = await saida({ operation_key: k1, place: { bank_account_id: B0 }, amount: 100 });
    check("saida_da_conta_sem_saldo_pede_confirmacao: 409 SALDO_NEGATIVO_CONFIRMAR no campo place, com o saldo", !s1.ok && s1.code === "SALDO_NEGATIVO_CONFIRMAR" &&
      s1.status === 409 && s1.field === "place" && (s1 as Dado).details?.saldo_atual === 0, j(s1));
    check("e a recusa não gravou nada (nem título, nem liquidação, nem movimento)", (await diretos()) === n0 && (await liquidacoes()) === l0 && (await saldoConta(B0)) === b0Antes);
    const s1b = await saida({ operation_key: k1, place: { bank_account_id: B0 }, amount: 100, confirmar_saldo_negativo: true });
    check("saida_da_conta_sem_saldo_segue_com_a_confirmação (mesma chave): ok e a conta fica negativa em 100", s1b.ok && (await saldoConta(B0)) === b0Antes - 10000, j(s1b));
    const e1 = dado<Dado>(s1b);
    const linha1 = await prisma.financialEntry.findUnique({ where: { id: e1.entry_id } });
    check("o título é direto, pago, de despesa, com subcentro e vencimento = data do lançamento", !!linha1 && linha1.emporio_direct && linha1.status === "paid" &&
      linha1.entry_type === "expense" && linha1.emporio_cost_center_id === despesa && iso(linha1.due_date as Date) === iso(hoje) && linha1.emporio_manual === true, j(linha1));
    const mov1 = await movimentosDe(e1.entry_id);
    check("um movimento de saída de 100 da conta, origem pagamento_despesa", mov1.length === 1 && mov1[0].direction === "saida" && Number(mov1[0].amount) === 100 &&
      mov1[0].bank_account_id === B0 && mov1[0].origin === "pagamento_despesa");
    check("a resposta traz o lugar, a liquidação e a baixa", e1.place.bank_account_id === B0 && e1.nature === "saida" && !!e1.settlement_id && !!e1.financial_payment_id && e1.replayed === false);
    check("o Histórico registrou lancamento.direto.criar", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "lancamento.direto.criar" } })) === 1);

    const g0 = await saldoGaveta();
    const sg = await saida({ place: { cash_register_id: turno.cash_register_id }, amount: g0 / 100 + 50 });
    check("saida_da_gaveta_sem_saldo_recusa: 409 INSUFFICIENT_CASH no campo place", !sg.ok && sg.code === "INSUFFICIENT_CASH" && sg.field === "place", j(sg));
    check("e a gaveta e a contagem de lançamentos seguem iguais", (await saldoGaveta()) === g0 && (await diretos()) === n0 + 1);

    const eo = await entrada({ place: { bank_account_id: B2 } });
    check("entrada_em_conta_de_outra_empresa_recusa_EMPRESAS_DIFERENTES (campo place)", !eo.ok && eo.code === "EMPRESAS_DIFERENTES" && eo.field === "place", j(eo));
    const so = await saida({ place: { bank_account_id: B2 } });
    check("saída em conta de outra empresa: EMPRESAS_DIFERENTES (campo place)", !so.ok && so.code === "EMPRESAS_DIFERENTES" && so.field === "place", j(so));
    const dReceita = await saida({ cost_center_id: receita });
    check("saída com centro de receita: TYPE_MISMATCH no campo cost_center_id", !dReceita.ok && dReceita.code === "TYPE_MISMATCH" && dReceita.field === "cost_center_id", j(dReceita));
    const eDesp = await entrada({ cost_center_id: despesa });
    check("entrada com centro de despesa: TYPE_MISMATCH no campo cost_center_id", !eDesp.ok && eDesp.code === "TYPE_MISMATCH" && eDesp.field === "cost_center_id", j(eDesp));
    check("nenhuma dessas recusas gravou lançamento", (await diretos()) === n0 + 1);

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: entrada");
    const gAntes = await saldoGaveta();
    const e2r = await entrada({ place: { cash_register_id: turno.cash_register_id }, amount: 100 });
    const e2 = dado<Dado>(e2r);
    check("entrada_na_gaveta_aparece_no_caixa_do_turno: o saldo da gaveta sobe 100", (await saldoGaveta()) === gAntes + 10000, String(await saldoGaveta()));
    const mov2 = await movimentosDe(e2.entry_id);
    check("o movimento é de entrada, da loja, do caixa e do turno aberto (origem lancamento_direto, sem venda)", mov2.length === 1 && mov2[0].direction === "entrada" &&
      mov2[0].establishment_id === loja.id && mov2[0].cash_register_id === turno.cash_register_id && mov2[0].cash_session_id === turno.id &&
      mov2[0].origin === "lancamento_direto" && mov2[0].sale_id === null);
    const linha2 = await prisma.financialEntry.findUnique({ where: { id: e2.entry_id } });
    check("o título é direto, de receita, pago, manual, com subcentro e devedor sem identificação", !!linha2 && linha2.emporio_direct && linha2.status === "paid" &&
      linha2.entry_type === "income" && linha2.emporio_cost_center_id === receita && linha2.emporio_other_name === Ld.DEVEDOR_NAO_IDENTIFICADO && linha2.emporio_customer_id === null, j(linha2));
    const pg2 = await prisma.financialPayment.findMany({ where: { entry_id: e2.entry_id } });
    check("uma baixa de 100 numa liquidação de receber com a chave", pg2.length === 1 && Number(pg2[0].amount) === 100 && pg2[0].method === "dinheiro" && pg2[0].settlement_id === e2.settlement_id);

    const b1Antes = await saldoConta(B1);
    const e3 = dado<Dado>(await entrada({ place: { bank_account_id: B1 }, amount: 250.5, customer_id: cliente.id }));
    check("entrada na conta: o saldo sobe 250,50 e o título leva o cliente", (await saldoConta(B1)) === b1Antes + 25050 && e3.customer_id === cliente.id, String(await saldoConta(B1)));
    const passado = dado<Dado>(await entrada({ place: { bank_account_id: B1 }, occurred_on: mais(-3), other_name: "Cooperativa" }));
    check("entrada de 3 dias atrás na conta: vence na data dela, com nome livre", passado.occurred_on === iso(mais(-3)) && passado.other_name === "Cooperativa", j(passado));
    const rel = await Rt.lerRelatorioDoTurnoAction(db, ator, turno.id);
    check("entrada_direta_fora_do_fiado_recebido_no_turno_e_no_resumo: o relatório do turno tem a gaveta em lançamentos diretos (100) e nenhum fiado recebido",
      rel.ok && rel.data.fiado_recebido.length === 0 && rel.data.lancamentos_diretos.length === 1 && rel.data.lancamentos_diretos[0].valor === 100, j(rel));
    const arR = await ContasAReceber(db, ator, {});
    check("e o resumo de A receber não soma o lançamento direto como fiado recebido (nem o da conta)", arR.ok &&
      !arR.data.received_items.some((x: Dado) => x.kind === "fiado" && [100, 250.5, 12.34].includes(x.amount)) &&
      arR.data.summary.received.total === 0, arR.ok ? j(arR.data.summary.received) : j(arR));
    // A entrada de 3 dias atrás pode cair no mês anterior: o período explícito garante as três.
    const arAmplo = await ContasAReceber(db, ator, { de: iso(mais(-5)), ate: iso(mais(0)) });
    const dirItens = arAmplo.ok ? (arAmplo.data.received_items as Dado[]).filter((x) => x.direct === true) : [];
    const dirDe = (id: string) => dirItens.find((x) => x.entry_id === id);
    check("entrada_direta_aparece_em_recebido_no_periodo_com_marca: as três entradas na lista, com direct e o id do título, e nenhuma como fiado",
      arAmplo.ok && dirItens.length === 3 && dirDe(e2.entry_id)?.amount === 100 && dirDe(e2.entry_id)?.kind === "dinheiro" &&
      dirDe(e3.entry_id)?.amount === 250.5 && dirDe(e3.entry_id)?.customer_id === cliente.id && dirItens.every((x) => x.kind !== "fiado"), j(dirItens));
    check("o total de fiado recebido não inclui a entrada direta: total 0 e count 0 no resumo, e o direto vem à parte (3 lançamentos, 450,50)", arAmplo.ok &&
      arAmplo.data.summary.received.total === 0 && arAmplo.data.summary.received.count === 0 && arAmplo.data.summary.received.direct.count === 3 &&
      arAmplo.data.summary.received.direct.total === 450.5, arAmplo.ok ? j(arAmplo.data.summary.received) : j(arAmplo));
    const extrato = await Cl.listarRecebimentosDoClienteAction(db, ator, cliente.id);
    check("entrada_direta_fora_do_extrato_do_cliente: o lançamento de 250,50 com o cliente não é recebimento de fiado dele", extrato.ok &&
      !extrato.data.items.some((x: Dado) => x.amount === 250.5 || x.kind === "fiado"), extrato.ok ? j(extrato.data.items) : j(extrato));
    const origem2 = (await movimentosDe(e2.entry_id))[0]?.origin;
    check("a origem do movimento da entrada é lancamento_direto (a da saída segue pagamento_despesa)", origem2 === "lancamento_direto" && mov1[0].origin === "pagamento_despesa");
    const futura = await entrada({ occurred_on: mais(2) });
    check("data futura: 422 no campo occurred_on", !futura.ok && futura.status === 422 && futura.field === "occurred_on", j(futura));
    const gavPassada = await entrada({ place: { cash_register_id: turno.cash_register_id }, occurred_on: mais(-1) });
    check("gaveta com data passada: 422 occurred_on (dinheiro na gaveta é de hoje)", !gavPassada.ok && gavPassada.field === "occurred_on", j(gavPassada));
    const lugarNenhum = await entrada({ place: {} });
    const lugarDois = await entrada({ place: { cash_register_id: turno.cash_register_id, bank_account_id: B1 } });
    check("lugar vazio ou duplo: 422 no campo place", !lugarNenhum.ok && lugarNenhum.field === "place" && !lugarDois.ok && lugarDois.field === "place");
    const semValor = await entrada({ amount: 0 });
    const clienteEForn = await entrada({ supplier_id: "x" });
    check("valor zero: 422 amount; entrada com fornecedor: 422 supplier_id", !semValor.ok && semValor.field === "amount" && !clienteEForn.ok && clienteEForn.field === "supplier_id");
    const semDesc = await entrada({ description: "  " });
    check("descrição vazia: 422 description", !semDesc.ok && semDesc.field === "description", j(semDesc));
    const fechada = await Ld.lancarDiretoAction(db, ator, base({ place: { cash_register_id: "caixa-que-nao-existe" } }));
    check("gaveta de um caixa sem turno aberto: recusa no campo place", !fechada.ok && fechada.field === "place", j(fechada));

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: fora de A pagar e de A receber");
    const normal = dado<Dado>(await Dp.criarContaAvulsaAction(db, ator, {
      emporio_other_name: "Fornecedor de teste",
      establishment_id: loja.id, description: "Conta comum M145", amount: 30, due_date: mais(5), status: "pending", cost_center_id: despesa,
    } as Dado));
    const aPagar = await Dp.listarContasAPagarAction(db, ator, { status: "all" });
    const idsAPagar = aPagar.ok ? aPagar.data.map((c: Dado) => c.entry_id) : [];
    check("nao_aparece_em_a_pagar: a conta comum aparece e a saída direta não (em nenhum status)", idsAPagar.includes(normal.entry.entry_id) && !idsAPagar.includes(e1.entry_id), j(idsAPagar));
    const resumo = await Dp.resumoDoAPagarAction(db, ator, {});
    // Achado do navegador (Tarefa 12b): o selo e o Estornar da lista "Pago no período" nunca apareciam, porque o filtro
    // de A pagar (`emporio_direct: false`) valia também para as baixas. A saída direta saiu dinheiro: entra no Pago, com a marca.
    check("o resumo de A pagar lista a saída direta como paga, marcada direct", resumo.ok && resumo.data.paid_items.some((p: Dado) => p.entry_id === e1.entry_id && p.direct === true), j(resumo.ok ? resumo.data.paid_items : resumo));
    // Simetria com o recebido: a saída direta fica na lista mas FORA de total, count e % do previsto; vem à parte em paid.direct.
    const centP = (n: number) => Math.round(n * 100);
    const itensPagos = resumo.ok ? (resumo.data.paid_items as Dado[]) : [];
    const pagosNormais = itensPagos.filter((p) => !p.direct);
    const pagosDiretos = itensPagos.filter((p) => p.direct);
    check("saida_direta_fora_do_pago_no_periodo: total e count so contam o que nao e direto; o direto vem a parte em paid.direct (100)", resumo.ok &&
      pagosDiretos.length >= 1 && resumo.data.summary.paid.direct.count === pagosDiretos.length &&
      centP(resumo.data.summary.paid.direct.total) === pagosDiretos.reduce((x, p) => x + centP(p.amount), 0) &&
      centP(resumo.data.summary.paid.direct.total) >= 10000 &&
      resumo.data.summary.paid.count === pagosNormais.length &&
      centP(resumo.data.summary.paid.total) === pagosNormais.reduce((x, p) => x + centP(p.amount), 0), resumo.ok ? j(resumo.data.summary.paid) : j(resumo));
    const aReceber = await ContasAReceber(db, ator, {});
    check("nao_aparece_em_a_receber: nem em manual_titles nem em fiado", aReceber.ok && !aReceber.data.manual_titles.some((x: Dado) => [e2.entry_id, e3.entry_id].includes(x.entry_id)) &&
      !aReceber.data.fiado.some((c: Dado) => c.entries.some((x: Dado) => [e2.entry_id, e3.entry_id].includes(x.entry_id))));
    const fiado = await Cx.listarFiadoAction(db, ator);
    check("a ficha do cliente (fiado) segue sem o lançamento direto", fiado.ok && !(fiado.data as Dado[]).some((c) => c.entries.some((x: Dado) => x.entry_id === e3.entry_id)));
    const adiar = await Dp.adiarVencimentoContaAction(db, ator, { entry_id: e1.entry_id, due_date: mais(9) });
    check("adiar_prever_e_cancelar_recusam_lancamento_direto: adiar a saída direta (409 DIRECT_ENTRY)", !adiar.ok && adiar.code === "DIRECT_ENTRY" && adiar.status === 409, j(adiar));
    const canP = await Dp.cancelarContaAction(db, ator, { entry_id: e1.entry_id, reason: "x" });
    check("cancelar a pagar: 409 DIRECT_ENTRY e o título segue pago", !canP.ok && canP.code === "DIRECT_ENTRY" && (await status(e1.entry_id)) === "paid", j(canP));
    const canR = await Rc.cancelarContaAReceberAction(db, ator, { entry_id: e2.entry_id, reason: "x" });
    check("cancelar a receber: 409 DIRECT_ENTRY e o título segue pago", !canR.ok && canR.code === "DIRECT_ENTRY" && (await status(e2.entry_id)) === "paid", j(canR));
    const corrigir = await Dp.corrigirDespesaAction(db, ator, e1.entry_id, { amount: 5 });
    check("corrigir o valor da saída direta também recusa", !corrigir.ok && corrigir.code === "DIRECT_ENTRY", j(corrigir));

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: estorno");
    const genBaixaE = await chamar(tok, R.estornarBaixa, "emporio/payments/x/reverse", { operation_key: chave("gb"), reason: "Pelo caminho genérico" }, e3.financial_payment_id);
    const genBaixaS = await chamar(tok, R.estornarBaixa, "emporio/payments/x/reverse", { operation_key: chave("gb"), reason: "Pelo caminho genérico" }, e1.financial_payment_id);
    check("estorno_generico_de_baixa_direta_recusa_DIRECT_ENTRY: entrada e saída pela rota payments/:id/reverse (422)", erroDe(genBaixaE, 422, undefined, "DIRECT_ENTRY") &&
      erroDe(genBaixaS, 422, undefined, "DIRECT_ENTRY") && (await status(e3.entry_id)) === "paid" && (await status(e1.entry_id)) === "paid",
      `${genBaixaE.status} ${j(genBaixaE.corpo)} ${genBaixaS.status} ${j(genBaixaS.corpo)}`);
    const genLiqE = await chamar(tok, R.estornarLiq, "emporio/settlements/x/reverse", { operation_key: chave("gl"), reason: "Pela liquidação" }, e3.settlement_id);
    const genLiqS = await chamar(tok, R.estornarLiq, "emporio/settlements/x/reverse", { operation_key: chave("gl"), reason: "Pela liquidação" }, e1.settlement_id);
    check("estorno_da_liquidacao_direta_pelo_caminho_generico_recusa: DIRECT_ENTRY nas duas liquidações, nada estornado", erroDe(genLiqE, 422, undefined, "DIRECT_ENTRY") &&
      erroDe(genLiqS, 422, undefined, "DIRECT_ENTRY") && (await prisma.financialPayment.count({ where: { entry_id: { in: [e1.entry_id, e3.entry_id] }, amount: { lt: 0 } } })) === 0,
      `${genLiqE.status} ${j(genLiqE.corpo)} ${genLiqS.status} ${j(genLiqS.corpo)}`);
    const bEntr = await saldoConta(B1);
    const estE = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e3.entry_id, reason: "Lançado errado", operation_key: chave("est") });
    check("estorno_inverte_o_movimento_e_cancela_o_titulo (entrada): ok, o saldo da conta desce os 250,50", estE.ok && (await saldoConta(B1)) === bEntr - 25050, j(estE));
    check("o título fica cancelado (não pendente) e sem pago em aberto", (await status(e3.entry_id)) === "cancelled");
    const mov3 = await movimentosDe(e3.entry_id);
    const orig3 = mov3.find((m) => m.origin === "lancamento_direto");
    const inv3 = mov3.find((m) => m.origin === "estorno_baixa");
    check("o movimento inverso é de saída, do mesmo valor e lugar, apontando para o original", !!orig3 && !!inv3 && inv3.direction === "saida" && Number(inv3.amount) === 250.5 &&
      inv3.bank_account_id === B1 && inv3.reverses_movement_id === orig3.id, j(mov3));
    const pg3 = await prisma.financialPayment.findMany({ where: { entry_id: e3.entry_id }, orderBy: { created_at: "asc" } });
    check("a baixa original ganhou reversed_at e a negativa aponta para ela (nada apagado)", pg3.length === 2 && pg3[0].reversed_at !== null && Number(pg3[1].amount) === -250.5 && pg3[1].reverses_payment_id === pg3[0].id);
    const arDepois = await ContasAReceber(db, ator, {});
    check("nada sobra em A receber depois do estorno", arDepois.ok && !arDepois.data.manual_titles.some((x: Dado) => x.entry_id === e3.entry_id));
    check("a entrada estornada sai de Recebido no período (a lista não oferece estornar duas vezes)", arDepois.ok &&
      !(arDepois.data.received_items as Dado[]).some((x) => x.entry_id === e3.entry_id) && (arDepois.data.received_items as Dado[]).some((x) => x.entry_id === e2.entry_id));

    const bSaida = await saldoConta(B0);
    const estS = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e1.entry_id, reason: "Saída errada", operation_key: chave("est") });
    check("estorno da saída: ok, o dinheiro volta (a conta vazia sobe 100) e o título fica cancelado", estS.ok && (await saldoConta(B0)) === bSaida + 10000 && (await status(e1.entry_id)) === "cancelled", j(estS));
    const aPagar2 = await Dp.listarContasAPagarAction(db, ator, { status: "all" });
    check("nada sobra em A pagar (nem pendente) depois do estorno", aPagar2.ok && !aPagar2.data.some((c: Dado) => c.entry_id === e1.entry_id));
    check("o Histórico registrou lancamento.direto.estornar (2)", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "lancamento.direto.estornar" } })) === 2);

    const kRep = chave("rep");
    const e5 = dado<Dado>(await entrada({ place: { bank_account_id: B1 }, amount: 40 }));
    const r1 = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e5.entry_id, reason: "Teste", operation_key: kRep });
    const pgAntes = await prisma.financialPayment.count({ where: { entry_id: e5.entry_id } });
    const r2 = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e5.entry_id, reason: "Teste", operation_key: kRep });
    check("estorno_duas_vezes_recusa: a mesma chave devolve o estorno gravado, sem gravar de novo", r1.ok && r2.ok && (r2 as Dado).data.replayed === true &&
      (r2 as Dado).data.settlement_id === (r1 as Dado).data.settlement_id && (await prisma.financialPayment.count({ where: { entry_id: e5.entry_id } })) === pgAntes);
    const r3 = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e5.entry_id, reason: "Outra vez", operation_key: chave("rep") });
    check("estorno_duas_vezes_recusa: outra chave recusa 409 PAYMENT_ALREADY_REVERSED", !r3.ok && r3.code === "PAYMENT_ALREADY_REVERSED" && r3.status === 409 && r3.field === "entry_id", j(r3));
    const r4 = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e2.entry_id, reason: "Chave alheia", operation_key: kRep });
    check("a chave de um estorno usada em outro lançamento: 409 CONFLICT", !r4.ok && r4.code === "CONFLICT" && r4.field === "operation_key", j(r4));
    const semMotivo = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e2.entry_id, reason: " ", operation_key: chave("est") });
    check("estorno sem motivo: 422 reason", !semMotivo.ok && semMotivo.field === "reason", j(semMotivo));
    const alheio = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: normal.entry.entry_id, reason: "x", operation_key: chave("est") });
    check("estornar um título que não é lançamento direto: 404", !alheio.ok && alheio.status === 404, j(alheio));

    // A entrada da gaveta (e2, 100) é gasta numa saída da gaveta: estornar a entrada não cabe no saldo.
    const gasto = dado<Dado>(await saida({ place: { cash_register_id: turno.cash_register_id }, amount: (await saldoGaveta()) / 100 }));
    const estSemSaldo = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e2.entry_id, reason: "Sem saldo", operation_key: chave("est") });
    check("estornar a entrada da gaveta sem saldo recusa INSUFFICIENT_CASH e o título segue pago", !estSemSaldo.ok && estSemSaldo.code === "INSUFFICIENT_CASH" && (await status(e2.entry_id)) === "paid", j(estSemSaldo));
    const estGasto = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: gasto.entry_id, reason: "Devolve", operation_key: chave("est") });
    const estE2 = await Ld.estornarLancamentoDiretoAction(db, ator, { entry_id: e2.entry_id, reason: "Agora cabe", operation_key: chave("est") });
    check("estornada a saída, a entrada da gaveta estorna e a gaveta volta ao começo", estGasto.ok && estE2.ok && (await saldoGaveta()) === gAntes, `${await saldoGaveta()} ${gAntes}`);

    // ------------------------------------------------------------------ Seção 5
    console.log("\nSeção 5: papel, chave repetida e as rotas");
    const nAntesGest = await diretos();
    const gest = await Ld.lancarDiretoAction(db, gestorAtor, base());
    check("gestor_da_loja_nao_lanca (ação): 403", !gest.ok && gest.status === 403, j(gest));
    const gestRota = await chamar(tokGestor, R.lancar, "emporio/direct-entries", { ...base(), occurred_on: iso(hoje) });
    check("gestor_da_loja_nao_lanca (rota): 403 e nada gravado", gestRota.status === 403 && (await diretos()) === nAntesGest, `${gestRota.status} ${j(gestRota.corpo)}`);
    const gestEst = await chamar(tokGestor, R.estornar, "emporio/direct-entries/x/reverse", { operation_key: chave("g"), reason: "x" }, e5.entry_id);
    check("o gestor também não estorna: 403", gestEst.status === 403, `${gestEst.status}`);

    const kRepL = chave("same");
    const primeira = dado<Dado>(await entrada({ operation_key: kRepL, amount: 12.34, description: "Repetido", place: { bank_account_id: B1 } }));
    const nDepois1 = await diretos();
    const lDepois1 = await liquidacoes();
    const bRep = await saldoConta(B1);
    const repetida = await entrada({ operation_key: kRepL, amount: 12.34, description: "Repetido", place: { bank_account_id: B1 } });
    check("repeticao_da_chave_nao_grava_de_novo: devolve o mesmo lançamento (replayed) e nada muda", repetida.ok && (repetida as Dado).data.replayed === true &&
      (repetida as Dado).data.entry_id === primeira.entry_id && (await diretos()) === nDepois1 && (await liquidacoes()) === lDepois1 && (await saldoConta(B1)) === bRep, j(repetida));
    const outroValor = await entrada({ operation_key: kRepL, amount: 12.35, description: "Repetido", place: { bank_account_id: B1 } });
    const outroLugar = await entrada({ operation_key: kRepL, amount: 12.34, description: "Repetido", place: { bank_account_id: B0 } });
    const outraNatureza = await saida({ operation_key: kRepL, amount: 12.34, description: "Repetido", place: { bank_account_id: B1 } });
    check("conteúdo_diferente_409: valor, lugar ou natureza diferentes dão 409 CONFLICT em operation_key", [outroValor, outroLugar, outraNatureza].every((r) => !r.ok && r.code === "CONFLICT" && r.status === 409 && r.field === "operation_key"),
      j([outroValor, outroLugar, outraNatureza]));
    check("e nada foi gravado por elas", (await diretos()) === nDepois1 && (await saldoConta(B1)) === bRep);
    // A liquidação do lançamento direto leva `receber:<chave>`, a mesma forma do recebimento: receber com a mesma chave
    // não pode devolver a entrada direta como se fosse um "recebimento" (nem gravar outro por cima).
    const comoRecebimento = await Cx.receberPorLinhas(db, ator, {
      operation_key: kRepL, establishment_id: loja.id, customer_id: cliente.id, linhas: [{ method: "pix", bank_account_id: B1, amount: 12.34 }],
    } as Dado);
    check("recebimento_nao_devolve_liquidacao_de_lancamento_direto: receber com a chave de uma entrada direta é 409 CONFLICT em operation_key",
      !comoRecebimento.ok && comoRecebimento.code === "CONFLICT" && comoRecebimento.status === 409 && comoRecebimento.field === "operation_key", j(comoRecebimento));
    check("e não gravou nada: mesmos lançamentos, liquidações e saldo", (await diretos()) === nDepois1 && (await liquidacoes()) === lDepois1 && (await saldoConta(B1)) === bRep);
    const chaveDaCompra = chave("liq");
    const paga = await Dp.criarContaAvulsaAction(db, ator, {
      emporio_other_name: "Fornecedor de teste",
      establishment_id: loja.id, description: "Paga comum", amount: 5, due_date: hoje, status: "paid", cost_center_id: despesa, paid_at: new Date(), from: { bank_account_id: B1 },
    } as Dado);
    check("controle: a conta avulsa comum paga segue funcionando como antes (não é direta)", paga.ok && !(await prisma.financialEntry.findUnique({ where: { id: (paga as Dado).data.entry.entry_id } }))?.emporio_direct, j(paga));
    void chaveDaCompra;

    const rota1 = await chamar(tok, R.lancar, "emporio/direct-entries", {
      operation_key: chave("rota"), nature: "saida", establishment_id: loja.id, occurred_on: iso(hoje), amount: 20, description: "Pela rota", cost_center_id: despesa,
      supplier_id: null, other_name: "Chaveiro", place: { bank_account_id: B1 },
    });
    check("rota POST: 201 com o lançamento direto (sem o campo replayed)", rota1.status === 201 && rota1.corpo.data?.nature === "saida" && rota1.corpo.data?.other_name === "Chaveiro" &&
      rota1.corpo.data?.replayed === undefined, `${rota1.status} ${j(rota1.corpo)}`);
    const corpoRota = {
      operation_key: chave("rota2"), nature: "entrada", establishment_id: loja.id, occurred_on: iso(hoje), amount: 33, description: "Entrada pela rota", cost_center_id: receita,
      place: { cash_register_id: turno.cash_register_id },
    };
    const rota2 = await chamar(tok, R.lancar, "emporio/direct-entries", corpoRota);
    const rota3 = await chamar(tok, R.lancar, "emporio/direct-entries", corpoRota);
    check("rota POST: a chave repetida devolve 200 com o mesmo lançamento", rota2.status === 201 && rota3.status === 200 && rota3.corpo.data?.entry_id === rota2.corpo.data?.entry_id, `${rota2.status} ${rota3.status}`);
    const rotaSaldo = await chamar(tok, R.lancar, "emporio/direct-entries", { ...corpoRota, operation_key: chave("rota3"), nature: "saida", cost_center_id: despesa, other_name: "Fornecedor de teste", place: { bank_account_id: B0 }, amount: 9999 });
    check("rota POST: SALDO_NEGATIVO_CONFIRMAR chega com details e field place", erroDe(rotaSaldo, 409, "place", "SALDO_NEGATIVO_CONFIRMAR") && rotaSaldo.corpo.error?.details?.saldo_resultante !== undefined, `${rotaSaldo.status} ${j(rotaSaldo.corpo)}`);
    const rotaZod = await chamar(tok, R.lancar, "emporio/direct-entries", { nature: "outra" });
    check("rota POST: corpo inválido sai do Zod com field", rotaZod.status === 422 && !!rotaZod.corpo?.error?.field, `${rotaZod.status} ${j(rotaZod.corpo)}`);
    const rotaEst = await chamar(tok, R.estornar, "emporio/direct-entries/x/reverse", { operation_key: chave("re"), reason: "Pela rota" }, rota2.corpo.data?.entry_id);
    check("rota estornar: 201, título cancelado", rotaEst.status === 201 && (await status(rota2.corpo.data?.entry_id)) === "cancelled" && rotaEst.corpo.data?.replayed === undefined, `${rotaEst.status} ${j(rotaEst.corpo)}`);
    const rotaEst2 = await chamar(tok, R.estornar, "emporio/direct-entries/x/reverse", { operation_key: chave("re"), reason: "Pela rota" }, rota2.corpo.data?.entry_id);
    check("rota estornar com outra chave: 409 PAYMENT_ALREADY_REVERSED", erroDe(rotaEst2, 409, "entry_id", "PAYMENT_ALREADY_REVERSED"), `${rotaEst2.status} ${j(rotaEst2.corpo)}`);
    const rotaEst3 = await chamar(tok, R.estornar, "emporio/direct-entries/x/reverse", { operation_key: chave("re"), reason: "" }, normal.entry.entry_id);
    check("rota estornar sem motivo: 422 reason", erroDe(rotaEst3, 422, "reason"), `${rotaEst3.status} ${j(rotaEst3.corpo)}`);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M145 (Módulo 39, Empório): lançamento direto passou." : `\n❌ M145 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
