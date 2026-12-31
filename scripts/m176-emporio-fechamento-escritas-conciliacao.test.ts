import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M176: Módulo 39 (Empório), Documento Mestre, Entrega 6a, Task 5: a guarda do período na conciliação, nos carimbos,
 * na correção de data do movimento, no saldo informado, na conferência de cartão e na reclassificação de lançamento
 * (C107, C108, C109).
 * Roda: `npm run test:m176`
 *
 * Fecha o financeiro do mês passado (pelo relógio, nunca um mês fixo) da empresa A e prova, caminho por caminho, que a
 * escrita que carimba, descarimba, corrige a data ou informa saldo nesse mês recusa PERIODO_FECHADO no campo certo sem
 * gravar nada, e que a mesma escrita na empresa B (mês aberto) ou em dia aberto passa. Importar o extrato passa, porque
 * importar não muda dinheiro. Depois fecha o ECONÔMICO do mês passado e prova a reclassificação e a exceção de
 * classificação de um lançamento da competência fechada. As suítes antigas provam o resto: sem fechamento, nada muda.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M176: Módulo 39 (Empório), Entrega 6a: guarda do período em conciliação, carimbos, saldo informado, cartão e reclassificação\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

/** A recusa da guarda: 409 PERIODO_FECHADO no campo dado. */
const fechada = (r: Dado, field: string) => r?.ok === false && r.code === "PERIODO_FECHADO" && r.status === 409 && r.field === field;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Fin = await import("@/lib/actions/emporio-financeiro");
  const Conc = await import("@/lib/actions/emporio-conciliacao");
  const Cc = await import("@/lib/actions/emporio-conferencia-cartao");
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const mesAtualTxt = M.textoDoMes(atual);
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const mesRetrasado = M.textoDoMes(M.somarMeses(atual, -2));
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDoMesPassado = `${mesPassado}-${String(ultimoDia).padStart(2, "0")}`;
    const primeiroDoMesAtual = `${mesAtualTxt}-01`;
    const diaRetrasado = `${mesRetrasado}-10`;

    const t = await prisma.tenant.create({
      data: { name: `M176 ${stamp}`, document: `M176${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M176" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M176" } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M176 own", email: `m176-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const dono = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkLoja = async (nome: string, empresa: string) => {
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa } as Dado);
      if (!l.ok) throw new Error(`loja ${nome}: ${j(l)}`);
      return l.data.id as string;
    };
    const lojaA = await mkLoja("Loja A", empA.id);
    const lojaB = await mkLoja("Loja B", empB.id);
    const mkConta = async (nome: string, empresa: string) => {
      const c = await Cx.criarContaAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const contaA = await mkConta("Conta A", empA.id);
    const contaB = await mkConta("Conta B", empB.id);
    const contaOfx = await mkConta("Conta OFX", empA.id);

    // Movimento de conta: a linha do extrato que o Financeiro carimba e que o Banco casa.
    let valorSeq = 100;
    const mov = (conta: string, instante: Date, extra: Dado = {}) =>
      P.cashMovement.create({
        data: { tenant_id: t.id, bank_account_id: conta, direction: "entrada", origin: "venda", amount: (valorSeq += 1), occurred_at: instante, ...extra },
      }) as Promise<Dado>;
    const movDe = (id: string) => P.cashMovement.findFirst({ where: { id } }) as Promise<Dado>;
    const carimbado = (extra: Dado = {}) => ({ reconciled_at: new Date(), reconciled_by_user_id: dono.id, reconciled_source: "manual", ...extra });

    // Importação e linha de extrato escritas no banco (importar é testado à parte, pela action).
    let importSeq = 0;
    const importacaoDe = async (conta: string) =>
      (await P.emporioBankStatementImport.create({
        data: { tenant_id: t.id, bank_account_id: conta, file_name: `m176-${(importSeq += 1)}.ofx`, sha256: `m176-${stamp}-${importSeq}`, format: "ofx2", new_lines: 0, repeated_lines: 0 },
      })).id as string;
    const impA = await importacaoDe(contaA);
    const impB = await importacaoDe(contaB);
    const linha = async (conta: string, importId: string, dia: string, valor: number, extra: Dado = {}) =>
      (await P.emporioBankStatementLine.create({
        data: { tenant_id: t.id, import_id: importId, bank_account_id: conta, fitid: `m176-${stamp}-${(seq += 1)}`, posted_on: diaUtc(dia), amount: valor, description: "PIX M176", ...extra },
      })) as Dado;
    const linhaDe = (id: string) => P.emporioBankStatementLine.findFirst({ where: { id } }) as Promise<Dado>;
    const confirmar = (conta: string, line: string, kind: "movimento" | "cartao", alvo: string) =>
      Conc.confirmarParesAction(db, dono, conta, { pairs: [{ line_id: line, kind, [kind === "movimento" ? "cash_movement_id" : "card_receivable_id"]: alvo }] });

    const fechamentoA = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "financeiro", closed_at: new Date(), snapshot: {} },
    });
    const reabrirA = () => P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: new Date(), reopen_reason: "preparo do teste" } });
    const refecharA = () => P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: null, reopen_reason: null } });

    // ------------------------------------------------------------------ seção 1: confirmar par
    console.log("Seção 1: confirmar par da conciliação (confirmarParesAction)");
    const mN = await mov(contaA, meioDia(diaDoMesPassado));
    const lN = await linha(contaA, impA, diaDoMesPassado, Number(mN.amount));
    const c1 = await confirmar(contaA, lN.id, "movimento", mN.id);
    check("confirmar par de uma linha de novembro (mês fechado): PERIODO_FECHADO em pairs", fechada(c1, "pairs"), j(c1));
    check("e nada foi gravado: a linha segue aberta e o movimento sem carimbo", (await linhaDe(lN.id)).status === "aberta" && (await movDe(mN.id)).reconciled_at === null);

    // As duas pontas: a linha em dia aberto com o movimento no mês fechado (a tolerância é de 3 dias), e o inverso.
    const mFim = await mov(contaA, meioDia(diaDoMesPassado));
    const lAbre = await linha(contaA, impA, primeiroDoMesAtual, Number(mFim.amount));
    const c2 = await confirmar(contaA, lAbre.id, "movimento", mFim.id);
    check("linha em dia aberto e movimento no mês fechado: PERIODO_FECHADO em pairs (a guarda olha a ponta do movimento)", fechada(c2, "pairs"), j(c2));
    check("e nada foi gravado", (await linhaDe(lAbre.id)).status === "aberta" && (await movDe(mFim.id)).reconciled_at === null);
    const mAbre = await mov(contaA, meioDia(primeiroDoMesAtual));
    const lFim = await linha(contaA, impA, diaDoMesPassado, Number(mAbre.amount));
    const c3 = await confirmar(contaA, lFim.id, "movimento", mAbre.id);
    check("linha no mês fechado e movimento em dia aberto: PERIODO_FECHADO em pairs (a guarda olha a ponta da linha)", fechada(c3, "pairs"), j(c3));

    const mHoje = await mov(contaA, new Date());
    const lHoje = await linha(contaA, impA, hojeStr, Number(mHoje.amount));
    const c4 = await confirmar(contaA, lHoje.id, "movimento", mHoje.id);
    check("o mesmo par com as duas datas de hoje passa", c4.ok && (await linhaDe(lHoje.id)).status === "casada", j(c4));

    const mB = await mov(contaB, meioDia(diaDoMesPassado));
    const lB = await linha(contaB, impB, diaDoMesPassado, Number(mB.amount));
    const c5 = await confirmar(contaB, lB.id, "movimento", mB.id);
    check("empresa B (mês aberto) confirma par com a data do mês passado: passa", c5.ok && (await movDe(mB.id)).reconciled_at !== null, j(c5));

    // ------------------------------------------------------------------ seção 2: desfazer par e ignorar
    console.log("\nSeção 2: desfazer par, ignorar e voltar a aberta");
    await reabrirA();
    const mD = await mov(contaA, meioDia(diaDoMesPassado));
    const lD = await linha(contaA, impA, diaDoMesPassado, Number(mD.amount));
    const cD = await confirmar(contaA, lD.id, "movimento", mD.id);
    check("com o mês reaberto, o par de novembro confirma", cD.ok, j(cD));
    await refecharA();
    const d1 = await Conc.desfazerParAction(db, dono, contaA, lD.id);
    check("desfazer par de novembro (mês fechado): PERIODO_FECHADO em line_id", fechada(d1, "line_id"), j(d1));
    check("e o par segue de pé: linha casada, movimento carimbado", (await linhaDe(lD.id)).status === "casada" && (await movDe(mD.id)).reconciled_at !== null);
    const d2 = await Conc.desfazerParAction(db, dono, contaA, lHoje.id);
    check("desfazer o par de hoje passa", d2.ok && (await linhaDe(lHoje.id)).status === "aberta", j(d2));
    const d3 = await Conc.desfazerParAction(db, dono, contaB, lB.id);
    check("empresa B desfaz o par do mês passado: passa", d3.ok && (await movDe(mB.id)).reconciled_at === null, j(d3));

    const lIgn = await linha(contaA, impA, diaDoMesPassado, 12.34);
    const ig1 = await Conc.ignorarLinhaAction(db, dono, contaA, lIgn.id, { reason: "tarifa que o Tibé não lança" });
    check("ignorar uma linha de novembro passa: não carimba nem movimenta dinheiro", ig1.ok && (await linhaDe(lIgn.id)).status === "ignorada", j(ig1));
    const ig2 = await Conc.desfazerParAction(db, dono, contaA, lIgn.id);
    check("voltar a aberta a linha ignorada de novembro passa", ig2.ok && (await linhaDe(lIgn.id)).status === "aberta", j(ig2));

    // ------------------------------------------------------------------ seção 3: carimbar e descarimbar
    console.log("\nSeção 3: carimbar e descarimbar linha do extrato (um a um e em lote)");
    const mC = await mov(contaA, meioDia(diaDoMesPassado));
    const k1 = await Fin.carimbarLinhaAction(db, dono, { kind: "movimento", id: mC.id });
    check("carimbar linha de novembro: PERIODO_FECHADO em id", fechada(k1, "id"), j(k1));
    check("e a linha segue sem carimbo", (await movDe(mC.id)).reconciled_at === null);
    const mC2 = await mov(contaA, meioDia(diaDoMesPassado));
    const mC3 = await mov(contaA, new Date());
    const k2 = await Fin.carimbarLinhasEmLoteAction(db, dono, { kind: "movimento", ids: [mC2.id, mC3.id] });
    check("carimbar em lote com uma linha de novembro: PERIODO_FECHADO em ids", fechada(k2, "ids"), j(k2));
    check("e o lote inteiro ficou sem carimbo (a linha de hoje também)", (await movDe(mC2.id)).reconciled_at === null && (await movDe(mC3.id)).reconciled_at === null);
    const k3 = await Fin.carimbarLinhaAction(db, dono, { kind: "movimento", id: mC3.id });
    check("carimbar a linha de hoje passa", k3.ok && (await movDe(mC3.id)).reconciled_at !== null, j(k3));
    const k4 = await Fin.descarimbarLinhaAction(db, dono, { kind: "movimento", id: mC3.id });
    check("descarimbar a linha de hoje passa", k4.ok && (await movDe(mC3.id)).reconciled_at === null, j(k4));

    const mCar = await mov(contaA, meioDia(diaDoMesPassado), carimbado());
    const mCar2 = await mov(contaA, meioDia(diaDoMesPassado), carimbado());
    const k5 = await Fin.descarimbarLinhaAction(db, dono, { kind: "movimento", id: mCar.id });
    check("descarimbar linha de novembro: PERIODO_FECHADO em id", fechada(k5, "id"), j(k5));
    const k6 = await Fin.descarimbarLinhasEmLoteAction(db, dono, { kind: "movimento", ids: [mCar.id, mCar2.id] });
    check("descarimbar em lote linhas de novembro: PERIODO_FECHADO em ids", fechada(k6, "ids"), j(k6));
    check("e o carimbo de novembro segue de pé", (await movDe(mCar.id)).reconciled_at !== null && (await movDe(mCar2.id)).reconciled_at !== null);

    const mCB = await mov(contaB, meioDia(diaDoMesPassado));
    const mCB2 = await mov(contaB, meioDia(diaDoMesPassado));
    const k7 = await Fin.carimbarLinhaAction(db, dono, { kind: "movimento", id: mCB.id });
    check("empresa B carimba linha do mês passado: passa", k7.ok, j(k7));
    const k8 = await Fin.carimbarLinhasEmLoteAction(db, dono, { kind: "movimento", ids: [mCB2.id] });
    check("empresa B carimba em lote linha do mês passado: passa", k8.ok, j(k8));
    const k9 = await Fin.descarimbarLinhasEmLoteAction(db, dono, { kind: "movimento", ids: [mCB.id, mCB2.id] });
    check("empresa B descarimba em lote linhas do mês passado: passa", k9.ok, j(k9));

    // ------------------------------------------------------------------ seção 4: corrigir a data
    console.log("\nSeção 4: corrigir a data de um movimento (as duas pontas)");
    const mX1 = await mov(contaA, new Date());
    const x1 = await Fin.corrigirDataDoMovimentoAction(db, dono, mX1.id, { occurred_on: diaDoMesPassado });
    check("corrigir a data de dezembro para novembro (mês fechado): PERIODO_FECHADO em occurred_on", fechada(x1, "occurred_on"), j(x1));
    check("e a data não mudou", (await movDe(mX1.id)).occurred_at.getTime() === mX1.occurred_at.getTime());
    const mX2 = await mov(contaA, meioDia(diaDoMesPassado));
    const x2 = await Fin.corrigirDataDoMovimentoAction(db, dono, mX2.id, { occurred_on: hojeStr });
    check("corrigir a data de novembro (mês fechado) para dezembro: PERIODO_FECHADO em occurred_on", fechada(x2, "occurred_on"), j(x2));
    check("e a data não mudou", (await movDe(mX2.id)).occurred_at.getTime() === mX2.occurred_at.getTime());
    const mX3 = await mov(contaA, meioDia(diaRetrasado));
    const x3 = await Fin.corrigirDataDoMovimentoAction(db, dono, mX3.id, { occurred_on: hojeStr });
    check("corrigir de um mês aberto para outro mês aberto passa", x3.ok, j(x3));
    const mX4 = await mov(contaB, meioDia(diaDoMesPassado));
    const x4 = await Fin.corrigirDataDoMovimentoAction(db, dono, mX4.id, { occurred_on: hojeStr });
    check("empresa B corrige a data de novembro para dezembro: passa", x4.ok, j(x4));

    // ------------------------------------------------------------------ seção 5: saldo informado
    console.log("\nSeção 5: saldo informado do banco");
    const s1 = await Conc.informarSaldoAction(db, dono, contaA, { balance_on: diaDoMesPassado, bank_balance: 1000 });
    check("informar saldo com o dia em novembro (mês fechado): PERIODO_FECHADO em balance_on", fechada(s1, "balance_on"), j(s1));
    check("e nenhum saldo foi gravado", (await P.emporioBankBalanceCheck.count({ where: { tenant_id: t.id, bank_account_id: contaA } })) === 0);
    const s2 = await Conc.informarSaldoAction(db, dono, contaA, { balance_on: hojeStr, bank_balance: 1000 });
    check("o mesmo saldo com o dia de hoje passa", s2.ok, j(s2));
    const s3 = await Conc.informarSaldoAction(db, dono, contaB, { balance_on: diaDoMesPassado, bank_balance: 1000 });
    check("empresa B informa saldo com o dia do mês passado: passa", s3.ok, j(s3));

    // ------------------------------------------------------------------ seção 6: importar o extrato
    console.log("\nSeção 6: importar o extrato (importar não muda dinheiro)");
    const aaaammdd = diaDoMesPassado.replaceAll("-", "");
    const ofx = (fitid: string) =>
      `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>M176</ACCTID></BANKACCTFROM><BANKTRANLIST>` +
      `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>${aaaammdd}<TRNAMT>55.00<FITID>${fitid}</STMTTRN></BANKTRANLIST>` +
      `<LEDGERBAL><BALAMT>1000.00<DTASOF>${aaaammdd}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const im = await Conc.importarOfxAction(db, dono, contaOfx, { file_name: "novembro.ofx", content: ofx(`F${stamp}`) });
    check("importar um OFX com linha e saldo de novembro (mês fechado) passa", im.ok && im.data.new_lines === 1, j(im));
    check(
      "e a linha entrou aberta, sem carimbo nem movimento",
      (await P.emporioBankStatementLine.count({ where: { tenant_id: t.id, bank_account_id: contaOfx, status: "aberta" } })) === 1 && (await P.cashMovement.count({ where: { tenant_id: t.id, bank_account_id: contaOfx } })) === 0,
    );
    const linhaOfx = await P.emporioBankStatementLine.findFirstOrThrow({ where: { tenant_id: t.id, bank_account_id: contaOfx } });
    const mOfx = await mov(contaOfx, meioDia(diaDoMesPassado), { amount: 55 });
    const co = await confirmar(contaOfx, linhaOfx.id, "movimento", mOfx.id);
    check("mas casar essa linha importada com um movimento de novembro recusa: só carimbar muda dinheiro", fechada(co, "pairs"), j(co));

    // Q683: o saldo de mês fechado não é gravado em nenhum dos dois lugares, e a resposta avisa.
    const diaBrDe = (d: string) => d.split("-").reverse().join("/");
    const avisoDoSaldo = `O extrato entrou, mas o saldo de ${diaBrDe(diaDoMesPassado)} não foi gravado: o mês está fechado. Para gravá-lo, reabra o mês e informe o saldo.`;
    const pulado = (im.ok ? (im.data as unknown as Record<string, unknown>).balance_skipped : undefined) as Record<string, unknown> | null | undefined;
    check(
      "mês fechado: a resposta traz balance_skipped com a data, o saldo e a frase",
      !!pulado && String(pulado.balance_on).slice(0, 10) === diaDoMesPassado && pulado.bank_balance === 1000 && pulado.message === avisoDoSaldo,
      j(pulado ?? "ausente"),
    );
    check(
      "mês fechado: nenhuma conferência de saldo daquela conta e data",
      (await P.emporioBankBalanceCheck.count({ where: { tenant_id: t.id, bank_account_id: contaOfx, balance_on: diaUtc(diaDoMesPassado) } })) === 0,
    );
    const impFechada = await P.emporioBankStatementImport.findFirstOrThrow({ where: { tenant_id: t.id, bank_account_id: contaOfx } });
    check("mês fechado: a importação fica com bank_balance e bank_balance_on nulos", impFechada.bank_balance === null && impFechada.bank_balance_on === null, j([impFechada.bank_balance, impFechada.bank_balance_on]));
    const histImp = await P.emporioAuditLog.findFirst({ where: { tenant_id: t.id, action: "conciliacao.importar" }, orderBy: { created_at: "desc" } });
    check("mês fechado: o Histórico diz que não gravou o saldo", !!histImp && histImp.summary.endsWith(", sem gravar o saldo (mês fechado)"), j(histImp?.summary));

    console.log("\nSeção 6b: importar o extrato em mês aberto continua gravando o saldo (Q683)");
    const contaAberta = await mkConta("Conta OFX aberta", empA.id);
    const ofxHoje = ofx(`H${stamp}`).replaceAll(aaaammdd, hojeStr.replaceAll("-", ""));
    const ab = await Conc.importarOfxAction(db, dono, contaAberta, { file_name: "aberto.ofx", content: ofxHoje });
    check("(continua) importar em mês aberto passa", ab.ok && ab.data.new_lines === 1, j(ab));
    check("mês aberto: balance_skipped é null", ab.ok && (ab.data as unknown as Record<string, unknown>).balance_skipped === null, j(ab.ok ? (ab.data as unknown as Record<string, unknown>).balance_skipped ?? "ausente" : ab));
    const confAberta = await P.emporioBankBalanceCheck.findMany({ where: { tenant_id: t.id, bank_account_id: contaAberta } });
    check(
      "(continua) mês aberto: a conferência de saldo existe com source ofx, e a importação guarda o saldo",
      confAberta.length === 1 && confAberta[0].source === "ofx" && Number(confAberta[0].bank_balance) === 1000 &&
        Number((await P.emporioBankStatementImport.findFirstOrThrow({ where: { tenant_id: t.id, bank_account_id: contaAberta } })).bank_balance) === 1000,
      j(confAberta),
    );
    const denovo = await Conc.importarOfxAction(db, dono, contaAberta, { file_name: "aberto.ofx", content: ofxHoje });
    check("(continua) o mesmo arquivo reenviado devolve IMPORT_REPEATED", !denovo.ok && denovo.code === "IMPORT_REPEATED", j(denovo));

    // ------------------------------------------------------------------ seção 7: conferência de cartão
    console.log("\nSeção 7: conferência de cartão");
    const acq = await P.cardAcquirer.create({ data: { tenant_id: t.id, name: `Adq M176 ${stamp}` } });
    let numeroDaVenda = 0;
    const parcela = async (loja: string, conta: string, dia: string, extra: Dado = {}) => {
      const v = await P.emporioSale.create({
        data: { tenant_id: t.id, establishment_id: loja, operation_key: `m176-sale-${stamp}-${(seq += 1)}`, number: (numeroDaVenda += 1), sold_at: new Date(), net_amount: 100 },
      });
      const sp = await P.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: v.id, kind: "credito_vista", amount: 100, bank_account_id: conta } });
      return (await P.cardReceivable.create({
        data: {
          tenant_id: t.id, sale_id: v.id, sale_payment_id: sp.id, establishment_id: loja, bank_account_id: conta, installment: 1, installments: 1,
          gross_amount: 100, net_amount: 100, expected_on: diaUtc(dia), effective_on: diaUtc(dia), effective_net: 100, acquirer_id: acq.id, ...extra,
        },
      })) as Dado;
    };
    const parcelaDe = (id: string) => P.cardReceivable.findFirst({ where: { id } }) as Promise<Dado>;
    const ajustes = (where: Dado = {}) => P.cashMovement.count({ where: { tenant_id: t.id, origin: "ajuste_cartao", ...where } }) as Promise<number>;

    const pN = await parcela(lojaA, contaA, diaDoMesPassado);
    const cf1 = await Cc.conferirParcelaAction(db, dono, pN.id, { received_amount: 90 });
    check("conferir parcela que caiu em novembro (mês fechado): PERIODO_FECHADO em id", fechada(cf1, "id"), j(cf1));
    check("e nem o carimbo nem o ajuste foram gravados", (await parcelaDe(pN.id)).reconciled_at === null && (await ajustes()) === 0);
    const cf1b = await Fin.carimbarLinhaAction(db, dono, { kind: "cartao", id: pN.id });
    check("carimbar a linha de cartão de novembro (que é conferir): PERIODO_FECHADO em id", fechada(cf1b, "id"), j(cf1b));

    const cf2 = await Cc.conferirDiaAction(db, dono, { bank_account_id: contaA, acquirer_id: acq.id, effective_on: diaDoMesPassado, received_total: 90 });
    check("ajuste de conferência do dia com effective_on em novembro (mês fechado): PERIODO_FECHADO em effective_on", fechada(cf2, "effective_on"), j(cf2));
    check("e nem o carimbo nem o ajuste foram gravados", (await parcelaDe(pN.id)).reconciled_at === null && (await ajustes()) === 0);

    const pHoje = await parcela(lojaA, contaA, hojeStr);
    const cf3 = await Cc.conferirParcelaAction(db, dono, pHoje.id, { received_amount: 90 });
    check("conferir a parcela de hoje passa e grava o ajuste", cf3.ok && (await ajustes({ card_receivable_id: pHoje.id })) === 1, j(cf3));

    const pB = await parcela(lojaB, contaB, diaDoMesPassado);
    const cf4 = await Cc.conferirParcelaAction(db, dono, pB.id, { received_amount: 90 });
    check("empresa B confere parcela de novembro: passa", cf4.ok, j(cf4));
    const cf5 = await Cc.desfazerConferenciaAction(db, dono, pB.id, { reason: "engano do teste" });
    check("empresa B desfaz a conferência de novembro: passa", cf5.ok, j(cf5));

    const pConf = await parcela(lojaA, contaA, diaDoMesPassado, { reconciled_at: new Date(), reconciled_by_user_id: dono.id, confirmed_net: 100 });
    const cf6 = await Cc.desfazerConferenciaAction(db, dono, pConf.id, { reason: "engano do teste" });
    check("desfazer conferência de parcela de novembro (mês fechado): PERIODO_FECHADO em id", fechada(cf6, "id"), j(cf6));
    check("e a conferência segue de pé", (await parcelaDe(pConf.id)).reconciled_at !== null);
    const cf7 = await Fin.descarimbarLinhaAction(db, dono, { kind: "cartao", id: pConf.id });
    check("descarimbar a linha de cartão de novembro: PERIODO_FECHADO em id", fechada(cf7, "id"), j(cf7));

    // ------------------------------------------------------------------ seção 8: reclassificar (econômico)
    console.log("\nSeção 8: reclassificar lançamento e exceção de classificação (efeito econômico)");
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const outro = await Cus.criarCentroAction(db, dono, { name: `Marketing M176 ${stamp}`, parent_id: raizD });
    if (!outro.ok) throw new Error(`centro: ${j(outro)}`);
    const avulsa = async (loja: string, vencimento: string) => {
      const r = await Dp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        establishment_id: loja, description: `Conta M176 ${(seq += 1)}`, amount: 100, due_date: diaUtc(vencimento), status: "pending", cost_center_id: despesa,
      } as Dado);
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const eNovembro = await avulsa(lojaA, diaDoMesPassado);
    const eNovembro2 = await avulsa(lojaA, diaDoMesPassado);
    const eHoje = await avulsa(lojaA, hojeStr);
    const eHoje2 = await avulsa(lojaA, hojeStr);
    const eB = await avulsa(lojaB, diaDoMesPassado);
    const eB2 = await avulsa(lojaB, diaDoMesPassado);
    const centroDe = async (id: string) => (await P.financialEntry.findFirst({ where: { id } })).emporio_cost_center_id as string;

    // Só o ECONÔMICO fecha aqui: o financeiro fechado não segura a reclassificação (que não mexe em dinheiro).
    const re0 = await Cus.reclassificarLancamentoAction(db, dono, eNovembro, { cost_center_id: outro.data.id });
    check("com só o financeiro fechado, reclassificar a despesa de novembro passa (não muda dinheiro)", re0.ok, j(re0));
    await Cus.reclassificarLancamentoAction(db, dono, eNovembro, { cost_center_id: despesa });
    const economicoA = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "economico", closed_at: new Date(), snapshot: {} },
    });
    const re1 = await Cus.reclassificarLancamentoAction(db, dono, eNovembro, { cost_center_id: outro.data.id });
    check("reclassificar lançamento com a competência de novembro fechada (econômico): PERIODO_FECHADO em cost_center_id", fechada(re1, "cost_center_id"), j(re1));
    check("e o centro não mudou", (await centroDe(eNovembro)) === despesa);
    const re2 = await Cus.reclassificarLancamentoAction(db, dono, eHoje, { cost_center_id: outro.data.id });
    check("reclassificar o lançamento de hoje passa", re2.ok && (await centroDe(eHoje)) === outro.data.id, j(re2));
    const re3 = await Cus.reclassificarLancamentoAction(db, dono, eB, { cost_center_id: outro.data.id });
    check("empresa B reclassifica o lançamento de novembro: passa", re3.ok, j(re3));

    const ex1 = await Cus.sobrescreverClassificacaoAction(db, dono, eNovembro2, { behavior: "fixo", reason: "exceção do teste" });
    check("abrir exceção de classificação em lançamento de novembro fechado: PERIODO_FECHADO em entry_id", fechada(ex1, "entry_id"), j(ex1));
    check("e a exceção não foi gravada", (await P.financialEntry.findFirst({ where: { id: eNovembro2 } })).emporio_override_behavior === null);
    const ex2 = await Cus.sobrescreverClassificacaoAction(db, dono, eHoje2, { behavior: "fixo", reason: "exceção do teste" });
    check("a exceção no lançamento de hoje passa", ex2.ok, j(ex2));
    const ex3 = await Cus.sobrescreverClassificacaoAction(db, dono, eB2, { behavior: "fixo", reason: "exceção do teste" });
    check("empresa B abre exceção no lançamento de novembro: passa", ex3.ok, j(ex3));

    // Reabrir libera.
    await P.emporioPeriodClose.update({ where: { id: economicoA.id }, data: { reopened_at: new Date(), reopen_reason: "preparo do teste" } });
    const re4 = await Cus.reclassificarLancamentoAction(db, dono, eNovembro, { cost_center_id: outro.data.id });
    check("com o econômico reaberto, reclassificar o lançamento de novembro passa", re4.ok, j(re4));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M176 (Módulo 39, Empório): a guarda do período em conciliação, carimbos, saldo informado, cartão e reclassificação passou." : `\n❌ M176 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
