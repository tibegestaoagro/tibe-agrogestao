import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M163: Módulo 39 (Empório), Documento Mestre, Entrega 4c-1, Task 4: a posição entre empresas (C59) e o tratamento dos
 * títulos entre empresas no fluxo de caixa e no consolidado (C58).
 * Roda: `npm run test:m163`
 *
 * Tudo passa pelas ROTAS (Request construído com token); o estado é lido do banco. O aberto de um título é sempre o
 * valor menos a soma das baixas, e o saldo é sempre a soma dos movimentos: nada aqui grava saldo.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏛️ M163: Módulo 39 (Empório), Entrega 4c-1: posição entre empresas e fluxo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado; texto: string };
const j = (x: unknown) => JSON.stringify(x);
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const em = (n: number) => somarDias(hojeStr, n);
let seq = 0;
const chave = (p: string) => `m163-${p}-${stamp}-${(seq += 1)}`;

async function chamar(tok: string, rota: () => Promise<Dado>, url: string, metodo: "GET" | "POST" = "GET", corpo?: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  const texto = await res.clone().text();
  let json: Dado = {};
  try {
    json = JSON.parse(texto);
  } catch {
    json = {};
  }
  return { status: res.status, corpo: json, texto };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture, papelFinanceiro, virarVendedor } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    transferir: () => import("@/app/api/v1/emporio/finance/intercompany/transfers/route"),
    devolver: () => import("@/app/api/v1/emporio/finance/intercompany/repayments/route"),
    estornarDev: () => import("@/app/api/v1/emporio/finance/intercompany/repayments/[id]/reverse/route"),
    posicao: () => import("@/app/api/v1/emporio/finance/intercompany/position/route"),
    fluxo: () => import("@/app/api/v1/emporio/finance/cash-flow/route"),
    extrato: () => import("@/app/api/v1/emporio/finance/statement/route"),
  };

  async function mundo(rotulo: string, duasEmpresas: boolean) {
    const t = await prisma.tenant.create({
      data: { name: `M163 ${rotulo} ${stamp}`, document: `M163${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Matriz M163${rotulo}` } });
    const emp2 = duasEmpresas ? await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Filial M163${rotulo}` } }) : null;
    await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja 1 M163${rotulo}`, company_id: emp1.id } });
    if (emp2) await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja 2 M163${rotulo}`, company_id: emp2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M163 ${suf}`, email: `m163-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const owner = await mkUser("own", "OWNER");
    const tok = await token(owner.email);
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const mkConta = async (n: string, empresaId: string, saldo: number) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M163 ${n} ${stamp}`, company_id: empresaId } });
      if (saldo > 0) await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: new Date() } });
      return c;
    };
    return { t, emp1, emp2, tok, mkUser, token, mkConta };
  }

  try {
    // ------------------------------------------------------------------ mundo A: duas empresas
    const A = await mundo("A", true);
    const { tok, emp1 } = A;
    const emp2 = A.emp2!;
    const finRow = await A.mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const vendRow = await A.mkUser("vend", "OPERADOR");
    await virarVendedor(prisma as Dado, vendRow.id);
    const tokFin = await A.token(finRow.email);
    const tokVend = await A.token(vendRow.email);
    const c1 = await A.mkConta("c1 matriz", emp1.id, 10000);
    const c2 = await A.mkConta("c2 filial", emp2.id, 500);

    const emprestar = async (de: { id: string }, para: { id: string }, valor: number, parcelas: { due: string; amount: number }[]) => {
      const r = await chamar(tok, R.transferir, "emporio/finance/intercompany/transfers", "POST", {
        operation_key: chave("emp"),
        from_bank_account_id: de.id,
        to_bank_account_id: para.id,
        amount: valor,
        obrigacao_de_devolver: true,
        parcelas: parcelas.map((p) => ({ due_date: p.due, amount: p.amount })),
      });
      if (r.status !== 201) throw new Error(`empréstimo falhou: ${r.texto}`);
      return { transferId: r.corpo.data.transfer_id as string, pagar: r.corpo.data.payable_ids as string[], receber: r.corpo.data.receivable_ids as string[] };
    };

    // A Matriz empresta 1000 à Filial (600 vencida ontem, 400 em 20 dias); a Filial empresta 300 à Matriz (em 5 dias).
    const ida = await emprestar(c1, c2, 1000, [{ due: em(-1), amount: 600 }, { due: em(20), amount: 400 }]);
    const volta = await emprestar(c2, c1, 300, [{ due: em(5), amount: 300 }]);
    // A Filial devolve 200 da primeira parcela.
    const dev = await chamar(tok, R.devolver, "emporio/finance/intercompany/repayments", "POST", {
      operation_key: chave("dev"),
      payable_entry_id: ida.pagar[0],
      amount: 200,
      from_bank_account_id: c2.id,
      to_bank_account_id: c1.id,
    });
    check("preparo: a devolução parcial de 200 passou", dev.status === 201, dev.texto);

    const pegarPosicao = (qs = "", tk = tok) => chamar(tk, R.posicao, `emporio/finance/intercompany/position${qs}`);
    const par = (r: Resp, empresa: string, contra: string) => (r.corpo?.data?.pairs ?? []).find((p: Dado) => p.company.name.startsWith(empresa) && p.counterparty.name.startsWith(contra));

    // ------------------------------------------------------------------ 1: a posição
    console.log("1. a posição");
    const pos = await pegarPosicao();
    const pM = par(pos, "Matriz", "Filial");
    const pF = par(pos, "Filial", "Matriz");
    check("posicao_por_par: 200 e dois pares (Matriz-Filial e Filial-Matriz)", pos.status === 200 && pos.corpo?.data?.pairs?.length === 2 && !!pM && !!pF, pos.texto);
    check(
      "posicao_por_par: a Matriz tem a receber 1000 originais, 200 liquidados, 800 abertos, 400 vencidos",
      j(pM?.rights) === j({ original: 1000, settled: 200, open: 800, overdue: 400 }),
      j(pM?.rights),
    );
    check(
      "posicao_por_par: a Matriz deve 300, nada liquidado, nada vencido",
      j(pM?.obligations) === j({ original: 300, settled: 0, open: 300, overdue: 0 }),
      j(pM?.obligations),
    );
    check("liquida: direitos abertos menos obrigações abertas (800 - 300 = 500; do outro lado -500)", pM?.net === 500 && pF?.net === -500, `${pM?.net} ${pF?.net}`);
    check(
      "o par da Filial é o espelho: deve 1000 (800 abertos), tem a receber 300",
      j(pF?.obligations) === j({ original: 1000, settled: 200, open: 800, overdue: 400 }) && j(pF?.rights) === j({ original: 300, settled: 0, open: 300, overdue: 0 }),
      j(pF),
    );
    const tit = (pM?.titles ?? []) as Dado[];
    const parcela1 = tit.find((x) => x.entry_id === ida.receber[0]);
    check(
      "titulos: o a receber da primeira parcela traz 600, aberto 400 e a baixa de 200 (não estornada)",
      tit.length === 3 && parcela1?.direction === "receber" && parcela1?.amount === 600 && parcela1?.open === 400 && parcela1?.installment_no === 1 && parcela1?.due_date === em(-1) &&
        parcela1?.payments?.length === 1 && parcela1.payments[0].amount === 200 && parcela1.payments[0].reversed === false,
      j(parcela1),
    );
    check("titulos: os do par também trazem o a pagar da volta", tit.some((x) => x.entry_id === volta.pagar[0] && x.direction === "pagar" && x.open === 300));
    const [aRec1, aRec2] = (await Promise.all(ida.receber.map((id) => P.financialEntry.findFirst({ where: { id } })))) as Dado[];
    check("o aberto não é campo: o título gravado segue com o valor cheio (600) e a situação sai da soma", Number(aRec1.amount) === 600 && Number(aRec2.amount) === 400);

    console.log("\n2. nunca compensa");
    check(
      "posicao_nunca_compensa: direitos e obrigações do mesmo par seguem os dois, sem ser abatidos um no outro",
      pM?.rights.open === 800 && pM?.obligations.open === 300 && pM?.rights.original === 1000 && pM?.obligations.original === 300,
    );

    console.log("\n3. filtro por empresa");
    const fM = await pegarPosicao(`?company_id=${emp1.id}`);
    check("filtro_por_empresa: só os pares da Matriz", fM.status === 200 && fM.corpo?.data?.pairs?.length === 1 && fM.corpo.data.pairs[0].company.id === emp1.id, fM.texto);
    const fX = await pegarPosicao("?company_id=naoexiste");
    check("empresa inexistente: 404 em company_id", fX.status === 404 && fX.corpo?.error?.field === "company_id", fX.texto);

    console.log("\n4. o `ate` muda o vencido");
    const antes = par(await pegarPosicao(`?ate=${em(-5)}`), "Matriz", "Filial");
    check("ate_muda_o_vencido: ate 5 dias atrás, nada vencido", antes?.rights.overdue === 0 && antes?.rights.open === 800, j(antes?.rights));
    const depois = par(await pegarPosicao(`?ate=${em(30)}`), "Matriz", "Filial");
    check("ate daqui a 30 dias: tudo o que está aberto venceu (800 a receber, 300 a pagar)", depois?.rights.overdue === 800 && depois?.obligations.overdue === 300, j([depois?.rights, depois?.obligations]));
    const ruim = await pegarPosicao("?ate=amanha");
    check("ate inválido: 422 em ate", ruim.status === 422 && ruim.corpo?.error?.field === "ate", ruim.texto);

    console.log("\n5. CSV");
    const csv = await pegarPosicao("?format=csv");
    check(
      "csv_da_posicao: 200 com o cabeçalho e uma linha por título (6: 3 de cada lado do par)",
      csv.status === 200 && csv.texto.includes("Empresa;Contraparte;Sentido") && csv.texto.includes("Matriz M163A") && csv.texto.split("\r\n").filter((l) => l.length > 0).length === 1 + 6,
      csv.texto.slice(0, 300),
    );

    console.log("\n6. permissões");
    const vend = await pegarPosicao("", tokVend);
    check("vendedor_recusa_403", vend.status === 403, vend.texto);
    const fin = await pegarPosicao("", tokFin);
    check("o Financeiro lê: 200", fin.status === 200, fin.texto);

    // ------------------------------------------------------------------ fluxo
    console.log("\n7. o fluxo de caixa");
    const fluxo = (qs: string) => chamar(tok, R.fluxo, `emporio/finance/cash-flow?${qs}`);
    const amanha = em(1);
    const dias = (r: Resp) => (r.corpo?.data?.days ?? []) as Dado[];
    const dia = (r: Resp, d: string) => dias(r).find((x) => x.date === d);
    const semEmpresa = await fluxo(`de=${amanha}&ate=${em(30)}&agrupar=dia`);
    check(
      "fluxo_sem_empresa_ignora_os_titulos_entre_empresas: nenhum dia futuro tem entrada ou saída, e nada vencido",
      semEmpresa.status === 200 && dias(semEmpresa).length === 30 && dias(semEmpresa).every((d) => d.inflow === 0 && d.outflow === 0) && semEmpresa.corpo.data.overdue.count === 0,
      semEmpresa.texto.slice(0, 400),
    );
    const daMatriz = await fluxo(`de=${amanha}&ate=${em(30)}&agrupar=dia&company_id=${emp1.id}`);
    check(
      "fluxo_com_empresa_mostra_so_os_dela_na_data_certa: a Matriz recebe 400 em +20 dias e paga 300 em +5",
      daMatriz.status === 200 && dia(daMatriz, em(20))?.inflow === 400 && dia(daMatriz, em(5))?.outflow === 300 &&
        dias(daMatriz).reduce((s, d) => s + d.inflow, 0) === 400 && dias(daMatriz).reduce((s, d) => s + d.outflow, 0) === 300,
      daMatriz.texto.slice(0, 400),
    );
    check(
      "a parcela vencida ontem (400 abertos) vai para os atrasados da Matriz, fora dos dias",
      daMatriz.corpo?.data?.overdue?.receivables === 400 && daMatriz.corpo.data.overdue.payables === 0 && daMatriz.corpo.data.overdue.count === 1,
      j(daMatriz.corpo?.data?.overdue),
    );
    const daFilial = await fluxo(`de=${amanha}&ate=${em(30)}&agrupar=dia&company_id=${emp2.id}`);
    check(
      "a Filial é o espelho: recebe 300 em +5 dias, paga 400 em +20, e 400 vencidos a pagar",
      dia(daFilial, em(5))?.inflow === 300 && dia(daFilial, em(20))?.outflow === 400 && daFilial.corpo?.data?.overdue?.payables === 400,
      daFilial.texto.slice(0, 400),
    );

    console.log("\n8. o realizado e o consolidado não inflam");
    const hojeSemEmpresa = await fluxo(`de=${hojeStr}&ate=${hojeStr}&agrupar=dia`);
    const dHoje = dia(hojeSemEmpresa, hojeStr);
    check(
      "o realizado de hoje, sem empresa: só as duas implantações (10500) entram; as transferências entre as duas contas somem",
      dHoje?.inflow === 10500 && dHoje?.outflow === 0 && hojeSemEmpresa.corpo?.data?.closing_balance === 10500,
      j(dHoje),
    );
    const hojeMatriz = await fluxo(`de=${hojeStr}&ate=${hojeStr}&agrupar=dia&company_id=${emp1.id}`);
    const dMat = dia(hojeMatriz, hojeStr);
    // Da Matriz: implantação 10000, empréstimo -1000, volta +300, devolução +200.
    check(
      "o realizado de hoje da Matriz: o dinheiro entre empresas conta como entrada e saída dela (entra 10500, sai 1000)",
      dMat?.inflow === 10500 && dMat?.outflow === 1000 && hojeMatriz.corpo?.data?.closing_balance === 9500,
      j(dMat),
    );
    const ext = await chamar(tok, R.extrato, `emporio/finance/statement?places=conta:${c1.id},conta:${c2.id}&de=${hojeStr}&ate=${hojeStr}`);
    const tt = ext.corpo?.data?.totals;
    check(
      "extrato_consolidado_das_duas_contas_nao_infla: externo 10500 de entrada, 0 de saída, e o saldo é a soma dos movimentos",
      ext.status === 200 && tt?.inflow_external === 10500 && tt?.outflow_external === 0 && ext.corpo.data.closing_balance === 10500,
      j(ext.corpo?.data?.totals),
    );

    // ------------------------------------------------------------------ estorno da devolução reabre
    console.log("\n9. estornar a devolução reabre o aberto");
    const est = await chamar(tok, R.estornarDev, `emporio/finance/intercompany/repayments/${dev.corpo?.data?.transfer_id}/reverse`, "POST", { operation_key: chave("est"), reason: "Valor errado" }, dev.corpo?.data?.transfer_id);
    check("estorno: 201", est.status === 201, est.texto);
    const pos2 = await pegarPosicao();
    const pM2 = par(pos2, "Matriz", "Filial");
    const p1 = ((pM2?.titles ?? []) as Dado[]).find((x) => x.entry_id === ida.receber[0]);
    check(
      "o estorno é baixa negativa: liquidado 0, aberto 1000, vencido 600; a baixa original marcada como estornada",
      pM2?.rights.settled === 0 && pM2?.rights.open === 1000 && pM2?.rights.overdue === 600 && p1?.payments?.length === 2 &&
        p1.payments.some((p: Dado) => p.amount === 200 && p.reversed === true) && p1.payments.some((p: Dado) => p.amount === -200),
      j(p1),
    );

    // ------------------------------------------------------------------ o título entre empresas não é da fazenda
    console.log("\n9b. o título entre empresas fica fora do Meu Dia e dos alertas da fazenda");
    {
      const { lerItensDoDia, historicoDoDia, resumoDaFazenda } = await import("@/lib/actions/meu-dia");
      const { generateAlertsForTenant } = await import("@/lib/actions/alerts");
      // Um empréstimo com parcela vencendo em 2 dias (dentro da janela do Meu Dia e dos 3 dias do alerta `bill_due`).
      const curto = await emprestar(c1, c2, 100, [{ due: em(2), amount: 100 }]);
      const titulosEntre = [...ida.pagar, ...ida.receber, ...volta.pagar, ...volta.receber, ...curto.pagar, ...curto.receber];
      const daFazenda = await P.financialEntry.count({ where: { tenant_id: A.t.id, establishment_id: null, emporio_company_id: null } });
      check("preparo: o tenant não tem nenhum lançamento de fazenda, só os entre empresas", daFazenda === 0, String(daFazenda));
      const dbA = prismaForTenant(A.t.id) as Dado;
      const itens = (await lerItensDoDia(dbA, {})) as Dado[];
      const dosTitulos = itens.filter((i) => titulosEntre.some((id) => i.chave === `pagar:${id}` || i.chave === `receber:${id}`));
      check("meu_dia_nao_lista_titulo_entre_empresas: nenhum a pagar nem a receber entre empresas entra nos itens do dia", dosTitulos.length === 0, j(dosTitulos.map((i) => i.chave)));
      const resumo = await resumoDaFazenda(dbA, { temFazenda: false });
      check("meu_dia_totais_sem_entre_empresas: a pagar e a receber da fazenda ficam em zero", resumo.aPagar === 0 && resumo.aReceber === 0, j([resumo.aPagar, resumo.aReceber]));
      await generateAlertsForTenant(A.t.id);
      const alertas = await P.alert.count({ where: { tenant_id: A.t.id, alert_type: "bill_due" } });
      check("alerta_bill_due_ignora_entre_empresas: nenhum alerta de conta a vencer de fazenda", alertas === 0, String(alertas));
      const { listPendingEntries } = await import("@/lib/actions/financial-reports");
      const fim = new Date(Date.now() + 60 * DIA);
      const pagarPend = (await listPendingEntries(dbA, { entry_type: "expense", end: fim })) as Dado[];
      const receberPend = (await listPendingEntries(dbA, { entry_type: "income", end: fim })) as Dado[];
      const vazados = [...pagarPend, ...receberPend].filter((e) => titulosEntre.includes(e.id));
      check("pendentes_a_pagar_e_a_receber_sem_entre_empresas: listPendingEntries (WhatsApp) não traz título entre empresas", vazados.length === 0, `${vazados.length} títulos`);
      // As baixas da devolução (e as negativas do estorno) nascem hoje: o histórico do dia da fazenda não as mostra.
      const baixas = (await P.financialPayment.findMany({ where: { tenant_id: A.t.id }, select: { id: true } })) as Dado[];
      const historico = (await historicoDoDia(dbA, {})) as Dado[];
      const dasBaixas = historico.filter((h) => baixas.some((b) => h.chave === `pagamento:${b.id}`));
      check("meu_dia_historico_sem_baixa_entre_empresas: as baixas da devolução não entram nas baixas do dia", baixas.length >= 4 && dasBaixas.length === 0, `${baixas.length} baixas, ${dasBaixas.length} no histórico`);
    }

    // ------------------------------------------------------------------ mundo B: uma empresa só
    console.log("\n10. conta com uma empresa só");
    const B = await mundo("B", false);
    const b1 = await B.mkConta("b1", B.emp1.id, 700);
    // Uma baixa agendada, para o fluxo ter o que mostrar.
    await P.cashMovement.create({
      data: { tenant_id: B.t.id, bank_account_id: b1.id, direction: "entrada", amount: 90, origin: "implantacao", occurred_at: new Date(Date.now() + 7 * DIA) },
    });
    const semB = await chamar(B.tok, R.fluxo, `emporio/finance/cash-flow?de=${hojeStr}&ate=${em(30)}&agrupar=dia`);
    const comB = await chamar(B.tok, R.fluxo, `emporio/finance/cash-flow?de=${hojeStr}&ate=${em(30)}&agrupar=dia&company_id=${B.emp1.id}`);
    const sem = semB.corpo?.data ?? {};
    const com = comB.corpo?.data ?? {};
    check(
      "conta_com_uma_empresa_responde_igual: o fluxo com e sem company_id traz os mesmos dias, grupos, saldos e atrasados",
      semB.status === 200 && comB.status === 200 && j(sem.days) === j(com.days) && j(sem.groups) === j(com.groups) && sem.closing_balance === com.closing_balance && j(sem.overdue) === j(com.overdue),
      `${j(sem.closing_balance)} ${j(com.closing_balance)}`,
    );
    const posB = await chamar(B.tok, R.posicao, "emporio/finance/intercompany/position");
    check("e a posição entre empresas vem vazia", posB.status === 200 && posB.corpo?.data?.pairs?.length === 0, posB.texto);
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M163 completo" : `\n❌ M163: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
