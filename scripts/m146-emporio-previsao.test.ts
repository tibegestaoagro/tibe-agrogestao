import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M146: Módulo 39 (Empório), Documento Mestre, fatia 2b-2, Task 9: previsão de liquidação e faixa dos atrasados
 * (RF-FIN-031, Q408, C19, C20).
 * Roda: `npm run test:m146`
 *
 * Seção 1: a previsão (recusas, limpar, Histórico, papel, rota).
 * Seção 2: o fluxo projetado (faixa dos atrasados, previsão que muda a semana, janela, saldo).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📅 M146: Módulo 39 (Empório), Documento Mestre 2b-2: previsão de liquidação\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Ld = await import("@/lib/actions/emporio-lancamento-direto");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Pv = await import("@/lib/actions/emporio-previsao");
  const Pj = await import("@/lib/actions/emporio-projecao");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const rotaPrever = () => import("@/app/api/v1/emporio/entries/[id]/expected-on/route");

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M146 A ${stamp}`, document: `M146A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M146" } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M146", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M146 ${suf}`, email: `m146-${suf}-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", ...extra } });
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M146 own", email: `m146-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tokDe = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await tokDe(ownerRow);
    const vendU = await mkU("vend", { emporio_role: "vendedor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendU.id, establishment_id: loja.id } });
    const vendAtor = { id: vendU.id as string, role: "OPERADOR" as const };
    const tokVend = await tokDe(vendU);
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const receita = await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar")) as string;
    const despesa = await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar")) as string;
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M146 Cliente ${stamp}` } });

    const hoje = hojeEmBrasilia() as Date;
    const mais = (n: number) => new Date(hoje.getTime() + n * DIA);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const dado = <T>(r: { ok: boolean } & Dado): T => {
      if (!r.ok) throw new Error(`esperava ok: ${j(r)}`);
      return r.data as T;
    };
    const pagar = async (valor: number, venc: number): Promise<string> =>
      dado<Dado>(await Dp.criarContaAvulsaAction(db, ator, {
        establishment_id: loja.id, description: `Pagar ${valor}`, amount: valor, due_date: mais(venc), status: "pending",
        emporio_other_name: "Fornecedor M146", cost_center_id: despesa,
      })).entry.entry_id as string;
    const receber = async (valor: number, venc: number, comCliente: boolean): Promise<string> => {
      const r = dado<Dado>(await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: loja.id, cost_center_id: receita, description: `Receber ${valor}`, amount: valor, issued_on: mais(Math.min(0, venc)),
        ...(comCliente ? { customer_id: cliente.id } : { other_name: "Devedor M146" }),
        parcelas: [{ amount: valor, due_date: mais(venc) }],
      }));
      return r.entries[0].id as string;
    };
    const prever = (id: string, quando: Date | null, reason = "Combinado por telefone", a: Dado = ator) =>
      Pv.preverLiquidacaoAction(db, a, { entry_id: id, expected_on: quando, reason });
    const linha = (id: string) => prisma.financialEntry.findUnique({ where: { id } });
    const fluxo = async () => dado<Dado>(await Pj.lerFluxoProjetadoAction(db, ator, { days: 30 }));
    const soma = (f: Dado, quem: "receivables" | "payables", campo: string) =>
      f.weeks.reduce((s: number, w: Dado) => s + w[quem][campo], 0) as number;

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: a previsão");
    const a1 = await pagar(100, 5);
    const rAntes = await prever(a1, mais(-1));
    check("previsao_no_passado_recusa: 422 no campo expected_on", !rAntes.ok && rAntes.status === 422 && rAntes.field === "expected_on", j(rAntes));
    check("e não gravou nada", (await linha(a1))?.expected_on === null);
    const rSem = await prever(a1, mais(3), "   ");
    check("sem_motivo_recusa: 422 no campo reason", !rSem.ok && rSem.status === 422 && rSem.field === "reason", j(rSem));
    const rInv = await Pv.preverLiquidacaoAction(db, ator, { entry_id: a1, expected_on: undefined as unknown as Date, reason: "x" });
    check("data ausente (nem nula): 422 no campo expected_on", !rInv.ok && rInv.field === "expected_on", j(rInv));
    const rHoje = await prever(a1, hoje);
    check("a previsão para hoje vale", rHoje.ok && iso((await linha(a1))?.expected_on as Date) === iso(hoje), j(rHoje));
    const rOk = await prever(a1, mais(10), "Fornecedor pediu mais prazo");
    check("previsão futura grava e devolve o dia", rOk.ok && rOk.data.expected_on === iso(mais(10)) && rOk.data.entry_id === a1, j(rOk));
    check("a coluna expected_on guarda o dia", iso((await linha(a1))?.expected_on as Date) === iso(mais(10)));
    const log = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "titulo.prever", target_id: a1 }, orderBy: { created_at: "desc" } });
    const ch = (log[0]?.changes ?? []) as Dado[];
    check("historico_com_antes_e_depois: titulo.prever com a mudança da última previsão", log.length === 2 && ch.length === 1 && ch[0].antes === iso(hoje) && ch[0].depois === iso(mais(10)), j(log.map((l) => l.changes)));
    check("o motivo vai para o Histórico", String(log[0]?.summary ?? "").includes("Fornecedor pediu mais prazo"), log[0]?.summary);
    const rLimpaSem = await prever(a1, null, "");
    check("limpar a previsão sem motivo recusa (reason)", !rLimpaSem.ok && rLimpaSem.field === "reason" && (await linha(a1))?.expected_on !== null);
    const rLimpa = await prever(a1, null, "Previsão não vale mais");
    check("limpar_previsao_com_motivo: expected_on volta a nulo", rLimpa.ok && rLimpa.data.expected_on === null && (await linha(a1))?.expected_on === null, j(rLimpa));

    const rec = await receber(300, 20, true);
    check("a conta a receber com cliente aceita previsão", (await prever(rec, mais(25))).ok && iso((await linha(rec))?.expected_on as Date) === iso(mais(25)));
    const recSem = await receber(310, 20, false);
    check("a conta a receber de nome livre aceita previsão", (await prever(recSem, mais(26))).ok);
    const Fin = await import("@/lib/actions/emporio-financeiro");
    const fiadoView = await Cx.listarFiadoAction(db, ator, { customer_id: cliente.id });
    const entradaFiado = fiadoView.ok ? fiadoView.data.flatMap((c: Dado) => c.entries).find((x: Dado) => x.entry_id === rec) : undefined;
    check("view_do_fiado_traz_expected_on: a entrada com previsão leva o dia (AAAA-MM-DD) e a categoria", !!entradaFiado && entradaFiado.expected_on === iso(mais(25)) && typeof entradaFiado.category === "string", j(entradaFiado));
    const aRec = await Fin.listarContasAReceberAction(db, ator, {});
    const doFiadoAR = aRec.ok ? aRec.data.fiado.flatMap((c: Dado) => c.entries).find((x: Dado) => x.entry_id === rec) : undefined;
    const avulso = aRec.ok ? aRec.data.manual_titles.find((x: Dado) => x.entry_id === recSem) : undefined;
    check("A receber: o fiado e o título avulso levam expected_on (o do devedor 'outro' também)", doFiadoAR?.expected_on === iso(mais(25)) && avulso?.expected_on === iso(mais(26)), j({ doFiadoAR, avulso }));
    await prever(rec, null, "Limpando para o próximo teste");
    const semPrev = await Cx.listarFiadoAction(db, ator, { customer_id: cliente.id });
    check("sem previsão, expected_on é nulo na view", semPrev.ok && semPrev.data.flatMap((c: Dado) => c.entries).find((x: Dado) => x.entry_id === rec)?.expected_on === null);
    await prever(rec, mais(25));

    const pago = await pagar(50, 5);
    await prisma.financialEntry.update({ where: { id: pago }, data: { status: "paid" } });
    const rPago = await prever(pago, mais(3));
    check("titulo_pago_recusa_NOT_PENDING (campo entry_id)", !rPago.ok && rPago.code === "NOT_PENDING" && rPago.field === "entry_id", j(rPago));
    const canc = await pagar(60, 5);
    await prisma.financialEntry.update({ where: { id: canc }, data: { status: "cancelled" } });
    const rCanc = await prever(canc, mais(3));
    check("título cancelado: NOT_PENDING", !rCanc.ok && rCanc.code === "NOT_PENDING", j(rCanc));
    const direto = dado<Dado>(await Ld.lancarDiretoAction(db, ator, {
      operation_key: `m146-d-${stamp}`, nature: "entrada", establishment_id: loja.id, occurred_on: hoje, amount: 10,
      description: "Direto M146", cost_center_id: receita, place: { bank_account_id: await (async () => {
        const c = await Cx.criarContaAction(db, ator, { name: `M146 Conta ${stamp}`, bank: "Banco M146", company_id: empresa1.id } as Dado);
        if (!c.ok) throw new Error(j(c));
        await prisma.bankAccount.update({ where: { id: c.data.id }, data: { company_id: empresa1.id } });
        return c.data.id as string;
      })() },
    }));
    const rDir = await prever(direto.entry_id, mais(3));
    check("lançamento direto: NOT_PENDING", !rDir.ok && rDir.code === "NOT_PENDING", j(rDir));
    const rNada = await prever("nao-existe", mais(3));
    check("título que não existe: 404 entry_id", !rNada.ok && rNada.status === 404 && rNada.field === "entry_id", j(rNada));
    const rVend = await prever(a1, mais(3), "Quero ver", vendAtor);
    check("vendedor_nao_preve: o vendedor recebe 403 pela action", !rVend.ok && rVend.status === 403, j(rVend));

    const chamarPut = async (token: string, id: string, corpo: unknown) => {
      const m = await rotaPrever();
      const req = new Request(`http://localhost/api/v1/emporio/entries/${id}/expected-on`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo),
      });
      const res = await withBearer(token, (): Promise<Response> => m.PUT(req, { params: Promise.resolve({ id }) }));
      return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
    };
    const rv = await chamarPut(tokVend, a1, { expected_on: iso(mais(3)), reason: "x" });
    check("rota: o vendedor recebe 403", rv.status === 403, j(rv));
    const ro = await chamarPut(tok, a1, { expected_on: iso(mais(4)), reason: "Pela rota" });
    check("rota: o dono grava (200) e devolve o dia", ro.status === 200 && ro.corpo.data?.expected_on === iso(mais(4)), j(ro));
    const rn = await chamarPut(tok, a1, { expected_on: null, reason: "Pela rota" });
    check("rota: null limpa a previsão", rn.status === 200 && rn.corpo.data?.expected_on === null, j(rn));
    const rp = await chamarPut(tok, a1, { expected_on: iso(mais(-2)), reason: "Pela rota" });
    check("rota: previsão no passado, 422 no campo expected_on", rp.status === 422 && rp.corpo.error?.field === "expected_on", j(rp));
    const rm = await chamarPut(tok, a1, { expected_on: "ontem", reason: "Pela rota" });
    check("rota: data inválida, 422 no campo expected_on (Zod)", rm.status === 422 && rm.corpo.error?.field === "expected_on", j(rm));

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: o fluxo projetado");
    // Limpa o que a Seção 1 deixou aberto, para o fluxo ter só os títulos desta seção.
    await prisma.financialEntry.updateMany({ where: { tenant_id: t.id, status: "pending" }, data: { status: "cancelled" } });
    const P1 = await pagar(111, 5);
    const P2 = await pagar(222, -3);
    const P3 = await pagar(333, 50);
    const R1 = await receber(444, -2, true);
    const R2 = await receber(555, -4, false);
    const R3 = await receber(666, 8, true);

    let f = await fluxo();
    check("vencido_sem_previsao_vai_para_a_faixa: a faixa soma o vencido a pagar (222) e a receber (444 + 555)",
      f.overdue.payables === 222 && f.overdue.receivables === 999 && f.overdue.count === 3, j(f.overdue));
    check("e o vencido não está em nenhuma semana (a pagar só 111, o fiado só 666)", soma(f, "payables", "entries") === 111 && soma(f, "receivables", "fiado") === 666,
      `${soma(f, "payables", "entries")} ${soma(f, "receivables", "fiado")}`);
    check("o a receber que vence em 8 dias cai na semana 2", f.weeks[1].receivables.fiado === 666);

    await prever(P2, mais(10));
    f = await fluxo();
    check("previsto_para_daqui_a_10_dias_entra_na_semana_certa: o vencido de 222 vai para a semana 2", f.weeks[1].payables.entries === 222 && f.overdue.payables === 0, j({ s2: f.weeks[1].payables, o: f.overdue }));
    check("e a faixa passa a contar só os 2 a receber", f.overdue.count === 2);

    await prever(P3, mais(3));
    f = await fluxo();
    check("vencimento_fora_previsao_dentro_entra: vence em 50 dias, previsto em 3, cai na semana 1 (111 + 333)", f.weeks[0].payables.entries === 444, String(f.weeks[0].payables.entries));

    await prever(P1, mais(45));
    f = await fluxo();
    check("vencimento_dentro_previsao_fora_sai: vence em 5 dias, previsto para depois da janela, sai da semana 1", f.weeks[0].payables.entries === 333 && soma(f, "payables", "entries") === 555, j({ s1: f.weeks[0].payables.entries, tot: soma(f, "payables", "entries") }));

    await prever(R2, mais(2));
    f = await fluxo();
    check("a receber de nome livre vencido e previsto para daqui a 2 dias entra na semana 1 (555)", f.weeks[0].receivables.fiado === 555 && f.overdue.receivables === 444, j({ s1: f.weeks[0].receivables, o: f.overdue }));

    await prisma.financialEntry.update({ where: { id: R1 }, data: { expected_on: mais(-1) } });
    f = await fluxo();
    check("previsao_vencida_vai_para_a_faixa: a previsão de ontem continua na faixa (444)", f.overdue.receivables === 444 && soma(f, "receivables", "fiado") === 555 + 666, j(f.overdue));
    await prisma.financialEntry.update({ where: { id: P2 }, data: { expected_on: mais(-1) } });
    f = await fluxo();
    check("a pagar com previsão vencida também vai para a faixa (222)", f.overdue.payables === 222 && soma(f, "payables", "entries") === 333 + 0, j({ o: f.overdue, tot: soma(f, "payables", "entries") }));

    const liquido = f.weeks.reduce((s: number, w: Dado) => s + w.net, 0);
    check("faixa_fora_do_saldo_projetado: o saldo final é a abertura mais as semanas, sem a faixa", f.overdue.count === 2 && Math.abs(f.closing_balance - (f.opening_balance + liquido)) < 0.005 && f.closing_balance > f.opening_balance,
      j({ fecha: f.closing_balance, abre: f.opening_balance, liquido }));
    check("a nota da faixa aparece nas notas", f.notes.some((n: string) => n.includes("Atrasados sem previsão")), j(f.notes));
    void R3;
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M146 (Módulo 39, Empório): previsão de liquidação passou." : `\n❌ M146 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
