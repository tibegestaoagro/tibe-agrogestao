import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M194: Módulo 39 (Empório), ajustes do financeiro, Onda 1, Task 1: receber por transferência (C151) e um cheque para
 * vários títulos (C152).
 * Roda: `npm run test:m194`
 *
 * Tudo pela rota `POST /api/v1/emporio/settlements` (kind "receber"), com Request construído.
 *
 * Seção 1: transferência para conta que não recebe PIX, sem conta, de outra empresa, arquivada e de outro tenant.
 * Seção 2: um cheque para três títulos do mesmo cliente, clientes diferentes na mesma chave, e sem chave.
 * Seção 3: `montarLinhasDeRecebimento` com transferência e com cheque.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏦 M194: Módulo 39 (Empório), Onda 1: receber por transferência e cheque dividido entre títulos\n");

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
const chave = (p: string) => `m194-${p}-${stamp}-${(seq += 1)}`;
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST", url: string, corpo?: unknown): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Rc = await import("@/lib/actions/emporio-receber");
  const T = await import("@/lib/emporio/titulos-a-receber");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = { lote: () => import("@/app/api/v1/emporio/settlements/route") };

  async function mundo(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M194 ${rotulo} ${stamp}`, document: `M194${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa 1 M194 ${rotulo}` } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa 2 M194 ${rotulo}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja M194 ${rotulo}`, company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: `M194 own ${rotulo}`, email: `m194-${rotulo}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const conta = async (nome: string, empresaId: string, extra: Dado = {}) => {
      const r = await Cx.criarContaAction(db, ator, { name: nome, bank: "Banco M194", company_id: empresaId } as Dado);
      if (!r.ok) throw new Error(`conta: ${j(r)}`);
      await prisma.bankAccount.update({ where: { id: r.data.id }, data: { company_id: empresaId, ...extra } });
      return r.data.id as string;
    };
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    return { t, empresa1, empresa2, loja, db, tok, ator, conta, receita };
  }

  try {
    const A = await mundo("A");
    const B = await mundo("B");
    const hoje = diaBr(new Date());
    let cpfSeq = 0;
    const cliente = (nome: string) => {
      cpfSeq += 1;
      return prisma.emporioCustomer.create({
        data: { tenant_id: A.t.id, name: `M194 ${nome}`, phone: "(65) 99999-1234", document: `9100000${String(cpfSeq).padStart(4, "0")}` },
      });
    };
    const titulo = async (cli: Dado, valor: number) => {
      const r = await Rc.criarContaAReceberAction(A.db, A.ator, {
        establishment_id: A.loja.id, cost_center_id: A.receita, description: `Conta ${valor}`, amount: valor, issued_on: new Date(`${hoje}T00:00:00.000Z`),
        customer_id: cli.id, parcelas: [{ amount: valor, due_date: new Date(`${hoje}T00:00:00.000Z`) }],
      });
      if (!r.ok) throw new Error(`conta a receber: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const status = async (id: string) => (await prisma.financialEntry.findUnique({ where: { id } }))?.status;
    const lote = (corpo: Dado) => chamar(A.tok, R.lote, "POST", "emporio/settlements", { kind: "receber", establishment_id: A.loja.id, ...corpo });
    const cheques = () => prisma.emporioCheck.findMany({ where: { tenant_id: A.t.id } });

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: transferência (C151)");
    const contaSemPix = await A.conta(`Conta sem PIX ${stamp}`, A.empresa1.id, { receives_pix: false });
    const contaOutraEmpresa = await A.conta(`Conta da empresa 2 ${stamp}`, A.empresa2.id);
    const contaArquivada = await A.conta(`Conta arquivada ${stamp}`, A.empresa1.id, { archived_at: new Date() });
    const contaDeB = await B.conta(`Conta secreta do B ${stamp}`, B.empresa1.id);
    const ana = await cliente("Ana");
    const e1 = await titulo(ana, 100);
    const chaveTr = chave("tr");
    const ok1 = await lote({ operation_key: chaveTr, linhas: [{ customer_id: ana.id, entry_id: e1, method: "transferencia", amount: 100, bank_account_id: contaSemPix }] });
    check("transferência para conta que não recebe PIX: 201 e o título quitou", ok1.status === 201 && (await status(e1)) === "paid", `${ok1.status} ${j(ok1.corpo)}`);
    const baixa = await prisma.financialPayment.findFirst({ where: { entry_id: e1 } });
    check("a baixa tem method transferencia", baixa?.method === "transferencia", String(baixa?.method));
    const mov = await prisma.cashMovement.findFirst({ where: { financial_payment_id: baixa?.id ?? "sem-baixa" } });
    check("o movimento entra na conta, sem gaveta", mov?.bank_account_id === contaSemPix && mov?.cash_register_id === null && mov?.direction === "entrada" && Number(mov?.amount) === 100, j(mov));
    const hist = await prisma.emporioAuditLog.findFirst({ where: { tenant_id: A.t.id, action: "fiado.receber" }, orderBy: { created_at: "desc" } });
    check("o Histórico registra o recebimento e diz transferência", !!hist && /transferência/.test(hist.summary), String(hist?.summary));

    // Replay: a mesma chave e o mesmo conteúdo devolvem o recebimento gravado, sem gravar de novo.
    const baixasAntes = await prisma.financialPayment.count({ where: { entry_id: e1 } });
    const movsAntes = await prisma.cashMovement.count({ where: { bank_account_id: contaSemPix } });
    const replay = await lote({ operation_key: chaveTr, linhas: [{ customer_id: ana.id, entry_id: e1, method: "transferencia", amount: 100, bank_account_id: contaSemPix }] });
    check("mesma chave e mesma transferência: devolve o recebimento da primeira vez (mesma liquidação)",
      replay.status < 300 && replay.corpo.data?.settlement_id === ok1.corpo.data?.settlement_id, `${replay.status} ${j(replay.corpo)}`);
    check("o replay não grava de novo",
      (await prisma.financialPayment.count({ where: { entry_id: e1 } })) === baixasAntes && (await prisma.cashMovement.count({ where: { bank_account_id: contaSemPix } })) === movsAntes);
    const outraConta = await A.conta(`Outra conta ${stamp}`, A.empresa1.id);
    const conflito = await lote({ operation_key: chaveTr, linhas: [{ customer_id: ana.id, entry_id: e1, method: "transferencia", amount: 100, bank_account_id: outraConta }] });
    check("mesma chave com outra conta: 409 CONFLICT em operation_key", erroDe(conflito, 409, "operation_key", "CONFLICT"), `${conflito.status} ${j(conflito.corpo)}`);

    const e2 = await titulo(ana, 50);
    const semConta = await lote({ operation_key: chave("sc"), linhas: [{ customer_id: ana.id, entry_id: e2, method: "transferencia", amount: 50 }] });
    check("transferência sem conta: 422 em linhas com a frase", erroDe(semConta, 422, "linhas") && semConta.corpo.error.message === "Escolha a conta onde o dinheiro entrou.", j(semConta.corpo));
    const outraEmp = await lote({ operation_key: chave("oe"), linhas: [{ customer_id: ana.id, entry_id: e2, method: "transferencia", amount: 50, bank_account_id: contaOutraEmpresa }] });
    check("transferência para conta de outra empresa: recusa EMPRESAS_DIFERENTES", outraEmp.status >= 400 && outraEmp.corpo?.error?.code === "EMPRESAS_DIFERENTES" && (await status(e2)) === "pending", `${outraEmp.status} ${j(outraEmp.corpo)}`);
    const arq = await lote({ operation_key: chave("ar"), linhas: [{ customer_id: ana.id, entry_id: e2, method: "transferencia", amount: 50, bank_account_id: contaArquivada }] });
    check("transferência para conta arquivada: 422", erroDe(arq, 422, "linhas") && (await status(e2)) === "pending", `${arq.status} ${j(arq.corpo)}`);
    const deB = await lote({ operation_key: chave("b"), linhas: [{ customer_id: ana.id, entry_id: e2, method: "transferencia", amount: 50, bank_account_id: contaDeB }] });
    check("conta de outro tenant: 404 ou 422, sem vazar o nome", (deB.status === 404 || deB.status === 422) && !j(deB.corpo).includes("secreta") && (await status(e2)) === "pending", `${deB.status} ${j(deB.corpo)}`);
    const meioFeio = await lote({ operation_key: chave("mf"), linhas: [{ customer_id: ana.id, entry_id: e2, method: "boleto", amount: 50 }] });
    check("meio desconhecido cita a transferência", erroDe(meioFeio, 422, "linhas") && /transferência/.test(meioFeio.corpo.error.message), j(meioFeio.corpo));

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: um cheque para vários títulos (C152)");
    const bia = await cliente("Bia");
    const t3 = [await titulo(bia, 100), await titulo(bia, 100), await titulo(bia, 100)];
    const dadosDoCheque = { number: "000123", bank: "Banco M194", holder_name: "Bia" };
    const tres = await lote({
      operation_key: chave("ch3"),
      linhas: t3.map((id) => ({ customer_id: bia.id, entry_id: id, method: "cheque", amount: 100, check_key: "k1", check: dadosDoCheque })),
    });
    const novos = (await cheques()).filter((c) => c.number === "000123");
    check("três linhas com a mesma check_key: 201", tres.status === 201, `${tres.status} ${j(tres.corpo)}`);
    check("nasceu UM cheque, de 300", novos.length === 1 && Number(novos[0].amount) === 300, j(novos));
    check("os três títulos ficaram quitados", (await Promise.all(t3.map(status))).every((s) => s === "paid"));
    const baixas = await prisma.financialPayment.findMany({ where: { entry_id: { in: t3 } } });
    check("as três baixas apontam para o mesmo cheque", baixas.length === 3 && baixas.every((b) => b.emporio_check_id === novos[0]?.id));
    check("check_ids da resposta traz um só", Array.isArray(tres.corpo.data?.check_ids) && tres.corpo.data.check_ids.length === 1, j(tres.corpo.data?.check_ids));

    const cadu = await cliente("Cadu");
    const duda = await cliente("Duda");
    const tc = await titulo(cadu, 40);
    const td = await titulo(duda, 40);
    const antes2 = (await cheques()).length;
    const mistos = await lote({
      operation_key: chave("mix"),
      linhas: [
        { customer_id: cadu.id, entry_id: tc, method: "cheque", amount: 40, check_key: "k2", check: dadosDoCheque },
        { customer_id: duda.id, entry_id: td, method: "cheque", amount: 40, check_key: "k2", check: dadosDoCheque },
      ],
    });
    check("mesma check_key com clientes diferentes: 422 com a frase", erroDe(mistos, 422, "linhas") &&
      mistos.corpo.error.message === "Um cheque é de um cliente só: marque títulos do mesmo cliente para receber em cheque.", j(mistos.corpo));
    check("nada gravado na recusa", (await cheques()).length === antes2 && (await status(tc)) === "pending" && (await status(td)) === "pending");

    const antes3 = (await cheques()).length;
    const dadosDiferentes = await lote({
      operation_key: chave("dif"),
      linhas: [
        { customer_id: cadu.id, entry_id: tc, method: "cheque", amount: 20, check_key: "k3", check: { number: "D1" } },
        { customer_id: cadu.id, entry_id: tc, method: "cheque", amount: 20, check_key: "k3", check: { number: "D2" } },
      ],
    });
    check("mesma check_key com dados de cheque diferentes: 422 com a frase",
      erroDe(dadosDiferentes, 422, "linhas") && dadosDiferentes.corpo.error.message === "As linhas do mesmo cheque têm de trazer os mesmos dados do cheque.", j(dadosDiferentes.corpo));
    check("nada gravado na recusa dos dados diferentes", (await cheques()).length === antes3 && (await status(tc)) === "pending");

    const sem = await lote({
      operation_key: chave("sem"),
      linhas: [
        { customer_id: cadu.id, entry_id: tc, method: "cheque", amount: 40, check: { number: "S1" } },
        { customer_id: duda.id, entry_id: td, method: "cheque", amount: 40, check: { number: "S2" } },
      ],
    });
    check("duas linhas cheque sem check_key: dois cheques, como hoje", sem.status === 201 && (await cheques()).length === antes2 + 2, `${sem.status} ${j(sem.corpo)}`);

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: montarLinhasDeRecebimento");
    const marcados = [
      { entry_id: "e1", customer_id: "c1", valor: 60 },
      { entry_id: "e2", customer_id: "c1", valor: 40 },
    ];
    const tr = T.montarLinhasDeRecebimento(marcados, { method: "transferencia", bank_account_id: "b9" });
    check("transferência traz bank_account_id em toda linha", tr.length === 2 && tr.every((l) => l.bank_account_id === "b9" && l.method === "transferencia"), j(tr));
    const ck = T.montarLinhasDeRecebimento(marcados, { method: "cheque", check: { number: "77" } });
    check("cheque traz o mesmo check_key e o mesmo check em toda linha",
      ck.length === 2 && !!ck[0].check_key && ck[0].check_key === ck[1].check_key && ck.every((l) => l.check?.number === "77") && ck.every((l) => l.bank_account_id === undefined), j(ck));
    const pixl = T.montarLinhasDeRecebimento(marcados, { method: "pix", bank_account_id: "b1" });
    check("pix segue sem check_key", pixl.every((l) => l.check_key === undefined && l.bank_account_id === "b1"));

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: lista de contas da loja (seletor Conta onde entrou)");
    const rotaContas = { contas: () => import("@/app/api/v1/emporio/bank-accounts/route") };
    const lista = await chamar(A.tok, rotaContas.contas, "GET", `emporio/bank-accounts?establishment_id=${A.loja.id}`);
    const ids = ((lista.corpo.data ?? []) as { id: string }[]).map((c) => c.id);
    check("lista as contas ativas da empresa da loja", lista.status === 200 && ids.includes(contaSemPix) && ids.includes(outraConta), `${lista.status} ${j(lista.corpo)}`);
    check("não traz conta de outra empresa, arquivada nem de outro tenant", !ids.includes(contaOutraEmpresa) && !ids.includes(contaArquivada) && !ids.includes(contaDeB));
    check("só id, name e bank no seletor", ((lista.corpo.data ?? []) as Record<string, unknown>[]).every((c) => Object.keys(c).sort().join(",") === "bank,id,name"), j(lista.corpo.data?.[0]));

    // O vendedor da loja recebe, então lista as contas; mas não vê o que a gestão guarda da conta.
    const { papelDeFixture, vincularTodas } = await import("./_emporio-papel");
    await prisma.bankAccount.update({ where: { id: contaSemPix }, data: { document: "11222333000181", beneficiary: "Favorecido Sigiloso" } });
    const lojaFora = await prisma.establishment.create({ data: { tenant_id: A.t.id, name: `Loja fora M194 ${stamp}`, company_id: A.empresa1.id } });
    const vend = await prisma.user.create({
      data: {
        tenant_id: A.t.id, name: "M194 vend", email: `m194-vend-${stamp}@teste.local`, password_hash: await (await import("bcryptjs")).default.hash(SENHA, 4),
        role: "OPERADOR", ...papelDeFixture("OPERADOR"), emporio_role: "vendedor", emporio_keys: [],
      },
    });
    await vincularTodas(prisma, A.t.id, [vend.id], [A.loja.id]);
    const tokVend = String(
      ((await (await (await import("@/app/api/v1/auth/token/route")).POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: vend.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const doVend = await chamar(tokVend, rotaContas.contas, "GET", `emporio/bank-accounts?establishment_id=${A.loja.id}`);
    const dadosVend = (doVend.corpo.data ?? []) as Record<string, unknown>[];
    check("vendedor lista as contas da própria loja", doVend.status === 200 && dadosVend.some((c) => c.id === contaSemPix), `${doVend.status} ${j(doVend.corpo)}`);
    check("vendedor não vê document, beneficiary, saldo nem regras do PIX",
      dadosVend.every((c) => Object.keys(c).sort().join(",") === "bank,id,name") && !j(doVend.corpo).includes("Sigiloso") && !j(doVend.corpo).includes("11222333000181"), j(doVend.corpo));
    const foraVend = await chamar(tokVend, rotaContas.contas, "GET", `emporio/bank-accounts?establishment_id=${lojaFora.id}`);
    check("vendedor pedindo loja fora das visíveis dele: 404", foraVend.status === 404, `${foraVend.status} ${j(foraVend.corpo)}`);
    const semFiltroVend = await chamar(tokVend, rotaContas.contas, "GET", "emporio/bank-accounts");
    check("vendedor sem o filtro continua recusado (listagem completa é da gestão)", semFiltroVend.status === 403, `${semFiltroVend.status} ${j(semFiltroVend.corpo)}`);
    const deOutroTenant = await chamar(A.tok, rotaContas.contas, "GET", `emporio/bank-accounts?establishment_id=${B.loja.id}`);
    check("loja de outro tenant: 404, sem vazar conta", deOutroTenant.status === 404 && !j(deOutroTenant.corpo).includes("secreta"), `${deOutroTenant.status} ${j(deOutroTenant.corpo)}`);
    const semFiltro = await chamar(A.tok, rotaContas.contas, "GET", "emporio/bank-accounts");
    check("sem o filtro a lista continua a de sempre (todas as empresas)", semFiltro.status === 200 && ((semFiltro.corpo.data ?? []) as { id: string }[]).some((c) => c.id === contaOutraEmpresa));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M194 (Módulo 39, Empório): receber por transferência e cheque dividido passou." : `\n❌ M194 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
