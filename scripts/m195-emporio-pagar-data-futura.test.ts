import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M195: Módulo 39 (Empório), ajustes do financeiro, Onda 1, Task 3: pagamento com data futura (C154).
 * Roda: `npm run test:m195`
 *
 * Pela rota `POST /api/v1/emporio/payables/pay` e pela `POST /api/v1/emporio/payables` (conta avulsa já paga), com
 * Request construído.
 *
 * Seção 1: pagar saindo de conta bancária com data de amanhã (a conta sai do A pagar, o saldo de hoje não muda), de hoje
 *          mais 31 (passa) e de hoje mais 32 (422 em paid_at).
 * Seção 2: data futura saindo da gaveta, e com origens mistas: 422 em paid_at.
 * Seção 3: conta avulsa já paga com data futura.
 * Seção 4: o passado segue sem limite novo.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📅 M195: Módulo 39 (Empório), Onda 1: pagar com data futura\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const FRASE_GAVETA = "Pagamento com data futura sai só de conta bancária.";
const emDias = (n: number) => `${diaBr(new Date(Date.now() + n * DIA))}T12:00:00-03:00`;

async function chamar(tok: string, rota: () => Promise<Dado>, url: string, corpo: unknown): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const D = await import("@/lib/actions/emporio-despesas");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    avulsa: () => import("@/app/api/v1/emporio/payables/route"),
  };

  try {
    const t = await prisma.tenant.create({
      data: { name: `M195 ${stamp}`, document: `M195${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M195 ${stamp}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja M195 ${stamp}`, company_id: empresa.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: "M195 own", email: `m195-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const centro = await centroDeDespesaDeTeste(db);
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Conta M195 ${stamp}`, bank: "Banco M195" } });
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: conta.id, direction: "entrada", origin: "implantacao", amount: 1000, occurred_at: new Date() },
    });
    const saldoHoje = async () => ((await Cx.saldosDasContas(db)).get(conta.id) ?? 0) / 100;
    const nova = async (descricao: string, valor = 100) => {
      const r = await D.criarContaAvulsaAction(db, ator, {
        cost_center_id: centro, establishment_id: loja.id, description: descricao, amount: valor, due_date: new Date(),
        status: "pending", emporio_other_name: "Avulso",
      });
      if (!r.ok) throw new Error(`conta: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const abertas = async () => {
      const l = await D.listarContasAPagarAction(db, ator);
      return l.ok ? l.data.map((e: Dado) => e.entry_id as string) : [];
    };

    console.log("Seção 1: pagar da conta bancária com data futura");
    const c1 = await nova("Amanhã");
    const saldoAntes = await saldoHoje();
    const amanha = await chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [c1], from: { bank_account_id: conta.id }, paid_at: emDias(1) });
    check("conta bancária, paid_at de amanhã: 201", amanha.status === 201, `${amanha.status} ${j(amanha.corpo)}`);
    check("a conta saiu do A pagar em aberto", !(await abertas()).includes(c1));
    check("o saldo de hoje da conta não mudou", (await saldoHoje()) === saldoAntes, `${saldoAntes} -> ${await saldoHoje()}`);
    const mov = await prisma.cashMovement.findFirst({ where: { bank_account_id: conta.id, direction: "saida" } });
    check("o movimento entrou com a data de amanhã", !!mov && diaBr(mov.occurred_at) === diaBr(new Date(Date.now() + DIA)), j(mov?.occurred_at));

    const c2 = await nova("Hoje mais 31");
    const dia31 = await chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [c2], from: { bank_account_id: conta.id }, paid_at: emDias(31) });
    check("hoje + 31: 201", dia31.status === 201, `${dia31.status} ${j(dia31.corpo)}`);

    const c3 = await nova("Hoje mais 32");
    const dia32 = await chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [c3], from: { bank_account_id: conta.id }, paid_at: emDias(32) });
    check("hoje + 32: 422 em paid_at", dia32.status === 422 && dia32.corpo?.error?.field === "paid_at", `${dia32.status} ${j(dia32.corpo)}`);
    check("a frase é a da janela da baixa", /^A data precisa estar entre /.test(dia32.corpo?.error?.message ?? ""), j(dia32.corpo));
    check("a conta de hoje + 32 segue em aberto", (await abertas()).includes(c3));

    console.log("Seção 2: data futura que não sai de conta bancária");
    const gaveta = await chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [c3], from: { establishment_id: loja.id }, paid_at: emDias(1) });
    check("gaveta, amanhã: 422 em paid_at com a frase da C154",
      gaveta.status === 422 && gaveta.corpo?.error?.field === "paid_at" && gaveta.corpo?.error?.message === FRASE_GAVETA, `${gaveta.status} ${j(gaveta.corpo)}`);
    const mista = await chamar(tok, R.pagar, "emporio/payables/pay", {
      entry_ids: [c3],
      origens: [{ from: { bank_account_id: conta.id }, amount: 60 }, { from: { establishment_id: loja.id }, amount: 40 }],
      paid_at: emDias(1),
    });
    check("origens mistas (conta e gaveta), amanhã: 422 em paid_at com a frase da C154",
      mista.status === 422 && mista.corpo?.error?.field === "paid_at" && mista.corpo?.error?.message === FRASE_GAVETA, `${mista.status} ${j(mista.corpo)}`);
    const semOrigem = await chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [c3], origens: [], paid_at: emDias(1) });
    check("sem origem com valor, amanhã: recusa em paid_at ou na origem, nunca paga", semOrigem.status === 422 && (await abertas()).includes(c3), `${semOrigem.status} ${j(semOrigem.corpo)}`);
    const duasContas = await chamar(tok, R.pagar, "emporio/payables/pay", {
      entry_ids: [c3],
      origens: [{ from: { bank_account_id: conta.id }, amount: 100 }],
      paid_at: emDias(1),
    });
    check("origens só de conta, amanhã: 201", duasContas.status === 201, `${duasContas.status} ${j(duasContas.corpo)}`);

    console.log("Seção 3: conta avulsa já paga");
    const corpoAvulsa = (extra: Dado) => ({
      establishment_id: loja.id, description: "Avulsa paga", amount: 50, due_date: emDias(0), status: "paid", cost_center_id: centro,
      emporio_other_name: "Avulso", ...extra,
    });
    const avAmanha = await chamar(tok, R.avulsa, "emporio/payables", corpoAvulsa({ paid_at: emDias(1), from: { bank_account_id: conta.id } }));
    check("avulsa paga, amanhã, da conta: 201", avAmanha.status === 201, `${avAmanha.status} ${j(avAmanha.corpo)}`);
    const av32 = await chamar(tok, R.avulsa, "emporio/payables", corpoAvulsa({ paid_at: emDias(32), from: { bank_account_id: conta.id } }));
    check("avulsa paga, hoje + 32: 422 em paid_at", av32.status === 422 && av32.corpo?.error?.field === "paid_at", `${av32.status} ${j(av32.corpo)}`);
    const avGaveta = await chamar(tok, R.avulsa, "emporio/payables", corpoAvulsa({ paid_at: emDias(1), from: { establishment_id: loja.id } }));
    check("avulsa paga, amanhã, da gaveta: 422 em paid_at com a frase da C154",
      avGaveta.status === 422 && avGaveta.corpo?.error?.field === "paid_at" && avGaveta.corpo?.error?.message === FRASE_GAVETA, `${avGaveta.status} ${j(avGaveta.corpo)}`);

    console.log("Seção 3b: só cheque próprio, e alçada, com data futura");
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M195 Cliente", phone: "(65) 99999-1234", document: "91000009501" } });
    const liquidacao = await prisma.emporioSettlement.create({ data: { tenant_id: t.id, kind: "receber", occurred_at: new Date(), created_by_user_id: owner.id } });
    const cheque = await prisma.emporioCheck.create({
      data: {
        tenant_id: t.id, customer_id: cliente.id, establishment_id: loja.id, settlement_id: liquidacao.id, number: "195", bank: "Sicredi",
        holder_name: "Emitente M195", good_for: new Date(Date.now() + 10 * DIA), amount: 100, status: "recebido",
      },
    });
    const c5 = await nova("Só cheque");
    const pagasAntes = await prisma.financialPayment.count();
    const soCheque = await chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [c5], check_ids: [cheque.id], paid_at: emDias(1) });
    check("só cheque próprio, sem origem, amanhã: 422 em paid_at com a frase da C154",
      soCheque.status === 422 && soCheque.corpo?.error?.field === "paid_at" && soCheque.corpo?.error?.message === FRASE_GAVETA, `${soCheque.status} ${j(soCheque.corpo)}`);
    const chequeDepois = await prisma.emporioCheck.findUniqueOrThrow({ where: { id: cheque.id } });
    check("nada gravado: o cheque segue na carteira, a conta em aberto e sem baixa nova",
      chequeDepois.status === "recebido" && (await abertas()).includes(c5) && (await prisma.financialPayment.count()) === pagasAntes, `${chequeDepois.status}`);

    const gestor = await prisma.user.create({
      data: { tenant_id: t.id, name: "M195 gestor", email: `m195-gestor-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", emporio_role: "gestor" },
    });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
    await prisma.emporioSettings.create({ data: { tenant_id: t.id, payment_approval_limit: 50 } });
    const atorGestor = { id: gestor.id as string, role: "OPERADOR" as const };
    const c6 = await nova("Acima do teto");
    const FRASE_ALCADA = "Este pagamento precisa de aprovação e não pode ter data futura. Use a data de hoje.";
    const futuroAlcada = await D.pagarDespesasAction(db, atorGestor, {
      entry_ids: [c6], from: { bank_account_id: conta.id }, paid_at: new Date(Date.parse(emDias(1))),
    });
    check("acima do teto, sem papel de conta, amanhã: 422 em paid_at com a frase da alçada",
      !futuroAlcada.ok && futuroAlcada.status === 422 && futuroAlcada.field === "paid_at" && futuroAlcada.message === FRASE_ALCADA, j(futuroAlcada));
    check("nada gravado: nenhum pedido de aprovação e a conta segue em aberto",
      (await prisma.emporioPaymentRequest.count({ where: { tenant_id: t.id } })) === 0 && (await abertas()).includes(c6));
    const hojeAlcada = await D.pagarDespesasAction(db, atorGestor, { entry_ids: [c6], from: { bank_account_id: conta.id } });
    check("controle: o mesmo pagamento com data de hoje cria o pedido de aprovação", hojeAlcada.ok && hojeAlcada.data.waiting_approval === true, j(hojeAlcada));

    console.log("Seção 4: o passado segue sem limite novo");
    const c4 = await nova("Passado");
    const passado = await chamar(tok, R.pagar, "emporio/payables/pay", { entry_ids: [c4], from: { bank_account_id: conta.id }, paid_at: emDias(-45) });
    check("45 dias atrás: 201", passado.status === 201, `${passado.status} ${j(passado.corpo)}`);
    const avPassado = await chamar(tok, R.avulsa, "emporio/payables", corpoAvulsa({ paid_at: emDias(-45), from: { bank_account_id: conta.id } }));
    check("avulsa paga 45 dias atrás: 201", avPassado.status === 201, `${avPassado.status} ${j(avPassado.corpo)}`);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M195 (Módulo 39, Empório): pagar com data futura passou." : `\n❌ M195 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
