import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M169: Módulo 39 (Empório), Documento Mestre, Entrega 4c-2, Task 4: o encontro de contas entre empresas do grupo
 * (RF-FIN-019, C87). Cada baixa num título de uma empresa repete no espelho da outra, com o mesmo valor e a mesma data,
 * sem dinheiro. Estorno reabre os quatro lados.
 * Roda: `npm run test:m169`
 *
 * Compensar e estornar passam pelas ROTAS (Request construído com token); o estado é lido do banco.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔁 M169: Módulo 39 (Empório), Entrega 4c-2: encontro de contas entre empresas\n");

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
const chave = (p: string) => `m169-${p}-${stamp}-${(seq += 1)}`;
const somaDias = (k: number) => new Date(Date.now() + k * DIA).toISOString().slice(0, 10);
const num6 = (n: number) => String(n).padStart(6, "0");

async function postar(tok: string, rota: () => Promise<Dado>, url: string, corpo: unknown, id?: string): Promise<Resp> {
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
  const { papelDeFixture, papelFinanceiro } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Ee = await import("@/lib/actions/emporio-entre-empresas");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    transferir: () => import("@/app/api/v1/emporio/finance/intercompany/transfers/route"),
    estornarTransf: () => import("@/app/api/v1/emporio/finance/intercompany/transfers/[id]/reverse/route"),
    devolver: () => import("@/app/api/v1/emporio/finance/intercompany/repayments/route"),
    compensar: () => import("@/app/api/v1/emporio/finance/intercompany/offsets/route"),
    estornarEncontro: () => import("@/app/api/v1/emporio/finance/offsets/[id]/reverse/route"),
    estornarBaixa: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M169 A ${stamp}`, document: `M169A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M169" } });
    const emp2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M169" } });
    const emp3 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Terceira M169" } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M169", company_id: emp1.id } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M169", company_id: emp2.id } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 3 M169", company_id: emp3.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M169 ${suf}`, email: `m169-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const finRow = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gerRow = await mkUser("ger", "ADMIN");
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokGer = await token(gerRow.email);
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const mkConta = async (n: string, empresaId: string, saldo: number) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M169 ${n} ${stamp}`, company_id: empresaId } });
      if (saldo > 0) await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: new Date() } });
      return c;
    };
    const c1 = await mkConta("c1 matriz", emp1.id, 100000);
    const c2 = await mkConta("c2 filial", emp2.id, 100000);
    const c3 = await mkConta("c3 terceira", emp3.id, 0);
    const saldo = async (id: string) => {
      const ms = (await P.cashMovement.findMany({ where: { bank_account_id: id } })) as Dado[];
      return ms.reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * Math.round(Number(m.amount) * 100), 0) / 100;
    };
    const contarMov = () => P.cashMovement.count({ where: { tenant_id: t.id } });
    const contarBaixas = () => P.financialPayment.count({ where: { tenant_id: t.id } });
    const pagoDe = async (id: string) => {
      const ps = (await P.financialPayment.findMany({ where: { entry_id: id } })) as Dado[];
      return ps.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0) / 100;
    };
    const titulo = (id: string) => P.financialEntry.findFirst({ where: { id } }) as Promise<Dado>;
    const espelho = async (id: string) => String((await titulo(id)).emporio_mirror_entry_id);

    const transferir = (corpo: Dado) => postar(tok, R.transferir, "emporio/finance/intercompany/transfers", corpo);
    const estornarTransf = (id: string, corpo: Dado) => postar(tok, R.estornarTransf, `emporio/finance/intercompany/transfers/${id}/reverse`, corpo, id);
    const devolver = (corpo: Dado) => postar(tok, R.devolver, "emporio/finance/intercompany/repayments", corpo);
    const compensar = (corpo: Dado, tk = tok) => postar(tk, R.compensar, "emporio/finance/intercompany/offsets", corpo);
    const estornarEncontro = (id: string, corpo: Dado, tk = tok) => postar(tk, R.estornarEncontro, `emporio/finance/offsets/${id}/reverse`, corpo, id);

    // Um empréstimo de `de` para `para`: devolve a transferência e os títulos (a pagar de quem recebeu, a receber de quem emprestou).
    const emprestar = async (deConta: Dado, paraConta: Dado, parcelas: number[]) => {
      const r = await transferir({
        operation_key: chave("emp"),
        from_bank_account_id: deConta.id,
        to_bank_account_id: paraConta.id,
        amount: parcelas.reduce((s, a) => s + a, 0),
        obrigacao_de_devolver: true,
        parcelas: parcelas.map((a, i) => ({ due_date: somaDias(10 + i * 30), amount: a })),
      });
      if (r.status !== 201) throw new Error(`empréstimo falhou: ${j(r.corpo)}`);
      return { transferId: r.corpo.data.transfer_id as string, pagar: r.corpo.data.payable_ids as string[], receber: r.corpo.data.receivable_ids as string[] };
    };
    const corpoEnc = (k: string, empresa: string, contra: string, rec: [string, number][], pag: [string, number][], extra: Dado = {}) => ({
      operation_key: k,
      company_id: empresa,
      counterparty_company_id: contra,
      receivables: rec.map(([entry_id, amount]) => ({ entry_id, amount })),
      payables: pag.map(([entry_id, amount]) => ({ entry_id, amount })),
      ...extra,
    });

    // ------------------------------------------------------------------ 1: nos dois sentidos
    console.log("1. compensar empréstimos nos dois sentidos");
    const l1 = await emprestar(c1, c2, [600, 400]); // Matriz empresta: a receber da Matriz, a pagar da Filial
    const l2 = await emprestar(c2, c1, [500, 300]); // Filial empresta: a receber da Filial, a pagar da Matriz
    const m0 = await contarMov();
    const sc1 = await saldo(c1.id);
    const sc2 = await saldo(c2.id);
    const k1 = chave("k1");
    const o1 = await compensar(corpoEnc(k1, emp1.id, emp2.id, [[l1.receber[0], 500]], [[l2.pagar[0], 500]]));
    check("compensar: 201 com offset_id, number e amount 500", o1.status === 201 && !!o1.corpo?.data?.offset_id && Number(o1.corpo?.data?.number) > 0 && o1.corpo?.data?.amount === 500, j(o1.corpo));
    const off1 = (await P.emporioOffset.findFirst({ where: { id: o1.corpo?.data?.offset_id }, include: { settlements: { include: { payments: true } } } })) as Dado;
    check(
      "o encontro gravado é entre_empresas (o CHECK aceita), com a dupla e o valor de cada lado",
      off1?.kind === "entre_empresas" && off1.company_id === emp1.id && off1.counterparty_company_id === emp2.id && off1.customer_id === null && off1.supplier_id === null && Number(off1.amount) === 500 && off1.operation_key === k1,
      j(off1),
    );
    const espR0 = await espelho(l1.receber[0]); // a pagar da Filial
    const espP0 = await espelho(l2.pagar[0]); // a receber da Filial
    const sRec = off1?.settlements?.find((s: Dado) => s.kind === "receber");
    const sPag = off1?.settlements?.find((s: Dado) => s.kind === "pagar");
    const idsRec = (sRec?.payments ?? []).map((p: Dado) => p.entry_id).sort();
    const idsPag = (sPag?.payments ?? []).map((p: Dado) => p.entry_id).sort();
    check(
      "liquidacao_receber_leva_o_a_receber_da_Matriz_e_o_espelho_do_a_pagar_dela",
      !!sRec && sRec.offset_id === off1.id && j(idsRec) === j([l1.receber[0], espP0].sort()),
      j([idsRec, l1.receber[0], espP0]),
    );
    check(
      "liquidacao_pagar_leva_o_a_pagar_da_Matriz_e_o_espelho_do_a_receber_dela",
      !!sPag && sPag.offset_id === off1.id && j(idsPag) === j([l2.pagar[0], espR0].sort()),
      j([idsPag, l2.pagar[0], espR0]),
    );
    const todas = [...(sRec?.payments ?? []), ...(sPag?.payments ?? [])] as Dado[];
    check(
      "quatro baixas de 500, sem método, no mesmo instante (o mesmo valor e a mesma data nos dois lados)",
      todas.length === 4 && todas.every((p) => Number(p.amount) === 500 && p.method === null && p.paid_at.getTime() === todas[0].paid_at.getTime()),
      j(todas),
    );
    check(
      "o título e o espelho têm o mesmo pago: 500 nos quatro, o a pagar da Matriz quitou (paid) e o espelho dele também",
      (await pagoDe(l1.receber[0])) === 500 && (await pagoDe(espR0)) === 500 && (await pagoDe(l2.pagar[0])) === 500 && (await pagoDe(espP0)) === 500 &&
        (await titulo(l2.pagar[0])).status === "paid" && (await titulo(espP0)).status === "paid" && (await titulo(l1.receber[0])).status === "pending" && (await titulo(espR0)).status === "pending",
    );
    const pr = await Ee.lerPosicaoEntreEmpresasAction(db, ator, { company_id: emp1.id });
    check("nenhum_movimento_e_posicao_liquida_cai_dos_dois_lados: nenhum movimento novo e os saldos das contas iguais", (await contarMov()) === m0 && (await saldo(c1.id)) === sc1 && (await saldo(c2.id)) === sc2);
    const par = pr.ok ? pr.data.pairs.find((p: Dado) => p.company.id === emp1.id && p.counterparty.id === emp2.id) : undefined;
    check(
      "a posição da Matriz: direitos 1000 com 500 baixados (aberto 500), obrigações 800 com 500 baixados (aberto 300), líquido 200",
      !!par && par.rights.original === 1000 && par.rights.settled === 500 && par.rights.open === 500 && par.obligations.original === 800 && par.obligations.settled === 500 && par.obligations.open === 300 && par.net === 200,
      j(par),
    );
    const tituloPos = par?.titles.find((x: Dado) => x.entry_id === l1.receber[0]);
    check(
      "posicao_mostra_o_numero_do_encontro: a baixa traz offset_number",
      tituloPos?.payments?.length === 1 && tituloPos.payments[0].offset_number === o1.corpo?.data?.number,
      j(tituloPos),
    );
    const tituloLivre = par?.titles.find((x: Dado) => x.entry_id === l1.receber[1]);
    check("título sem baixa não tem pagamentos", Array.isArray(tituloLivre?.payments) && tituloLivre.payments.length === 0);

    // o outro sentido: a Filial é a empresa do encontro
    const o1b = await compensar(corpoEnc(chave("k1b"), emp2.id, emp1.id, [[l2.receber[1], 300]], [[l1.pagar[1], 300]]));
    check("pelo outro lado (a Filial é a empresa): 201, 300 em cada lado", o1b.status === 201 && o1b.corpo?.data?.amount === 300, j(o1b.corpo));
    check(
      "e os espelhos andam: o a receber da Filial e o a pagar da Matriz, ambos com 300",
      (await pagoDe(l2.receber[1])) === 300 && (await pagoDe(await espelho(l2.receber[1]))) === 300 && (await pagoDe(l1.pagar[1])) === 300 && (await pagoDe(await espelho(l1.pagar[1]))) === 300,
    );
    check("os números são consecutivos", Number(o1b.corpo?.data?.number) === Number(o1.corpo?.data?.number) + 1, j([o1.corpo, o1b.corpo]));

    // ------------------------------------------------------------------ 2: parcial, estornar, compensar de novo
    console.log("\n2. parcial, estorna e compensa de novo: os espelhos nunca descolam");
    const l3 = await emprestar(c1, c2, [1000]);
    const l4 = await emprestar(c2, c1, [600]);
    const quatro = [l3.receber[0], await espelho(l3.receber[0]), l4.pagar[0], await espelho(l4.pagar[0])];
    const iguais = async (rotulo: string, esperado: number) => {
      const ps = await Promise.all(quatro.map((id) => pagoDe(id)));
      const ts = await Promise.all(quatro.map((id) => titulo(id)));
      const st = ts.map((x) => x.status);
      const par1 = ps[0] === ps[1] && ts[0].status === ts[1].status;
      const par2 = ps[2] === ps[3] && ts[2].status === ts[3].status;
      check(`${rotulo}: a receber da Matriz e espelho com ${esperado}; a pagar e espelho com ${esperado}`, par1 && par2 && ps[0] === esperado && ps[2] === esperado, j([ps, st]));
    };
    const a = await compensar(corpoEnc(chave("a"), emp1.id, emp2.id, [[l3.receber[0], 300]], [[l4.pagar[0], 300]]));
    check("compensou 300: 201", a.status === 201, j(a.corpo));
    await iguais("depois de compensar 300", 300);
    const gen = await postar(tok, R.estornarBaixa, "emporio/payments/x/reverse", { operation_key: chave("g1"), reason: "Pelo caminho genérico" }, sRec ? (await P.financialPayment.findFirst({ where: { entry_id: l3.receber[0] } })).id : undefined);
    check("estorno_generico_da_baixa_do_encontro_recusa_OFFSET_PAYMENT: 409", erroDe(gen, 409, undefined, "OFFSET_PAYMENT"), j(gen.corpo));
    const ax = await estornarEncontro(a.corpo?.data?.offset_id, { operation_key: chave("ax"), reason: "Erro 1" });
    check("estornar o encontro: 201", ax.status === 201, j(ax.corpo));
    await iguais("depois de estornar", 0);
    check(
      "estorno: os quatro títulos pendentes e o encontro marcado como estornado",
      (await Promise.all(quatro.map((id) => titulo(id)))).every((x: Dado) => x.status === "pending") && (await P.emporioOffset.findFirst({ where: { id: a.corpo?.data?.offset_id } })).reversed_at !== null,
    );
    const b = await compensar(corpoEnc(chave("b"), emp1.id, emp2.id, [[l3.receber[0], 600]], [[l4.pagar[0], 600]]));
    check("compensou 600 (quita o a pagar): 201", b.status === 201, j(b.corpo));
    await iguais("depois de compensar 600", 600);
    check("os dois a pagar quitaram", (await titulo(l4.pagar[0])).status === "paid" && (await titulo(quatro[3])).status === "paid");
    const bx = await estornarEncontro(b.corpo?.data?.offset_id, { operation_key: chave("bx"), reason: "Erro 2" });
    check("estornar de novo: 201", bx.status === 201, j(bx.corpo));
    await iguais("estornou de novo", 0);
    const c = await compensar(corpoEnc(chave("c"), emp1.id, emp2.id, [[l3.receber[0], 250]], [[l4.pagar[0], 250]]));
    const d = await compensar(corpoEnc(chave("d"), emp1.id, emp2.id, [[l3.receber[0], 150]], [[l4.pagar[0], 150]]));
    await iguais("duas parciais (250 e 150)", 400);
    await estornarEncontro(c.corpo?.data?.offset_id, { operation_key: chave("cx"), reason: "Só o primeiro" });
    await iguais("estornou só o primeiro", 150);
    check("o segundo segue vivo", (await P.emporioOffset.findFirst({ where: { id: d.corpo?.data?.offset_id } })).reversed_at === null);
    const iguaisBaixas = (await P.financialPayment.findMany({ where: { entry_id: { in: quatro }, amount: { gt: 0 }, reversed_at: null } })) as Dado[];
    check(
      "as baixas vivas de cada título e do espelho têm o mesmo valor e a mesma data",
      iguaisBaixas.length === 4 && iguaisBaixas.every((p) => Number(p.amount) === 150 && p.paid_at.getTime() === iguaisBaixas[0].paid_at.getTime()),
      j(iguaisBaixas),
    );
    const fim = await estornarEncontro(d.corpo?.data?.offset_id, { operation_key: chave("dx"), reason: "Limpar" });
    check("estornar o que sobrou: 201", fim.status === 201);

    // ------------------------------------------------------------------ 3: recusas
    console.log("\n3. recusas");
    const l5 = await emprestar(c1, c2, [400]);
    const l6 = await emprestar(c2, c1, [400]);
    const l7 = await emprestar(c1, c3, [300]); // Matriz e Terceira: outra dupla
    const comum = await P.financialEntry.create({
      data: { tenant_id: t.id, entry_type: "expense", amount: 80, category: "Comum", status: "pending", due_date: new Date(), related_module: "emporio" },
    });
    const m3 = await contarMov();
    const b3 = await contarBaixas();
    const rComum = await compensar(corpoEnc(chave("r1"), emp1.id, emp2.id, [[l5.receber[0], 80]], [[comum.id, 80]]));
    check(
      "titulo_comum_recusa_com_o_field_do_titulo: 409 TITULO_INDISPONIVEL em payables, com o entry_id",
      erroDe(rComum, 409, "payables", "TITULO_INDISPONIVEL") && rComum.corpo?.error?.details?.entry_id === comum.id,
      j(rComum.corpo),
    );
    const rOutra = await compensar(corpoEnc(chave("r2"), emp1.id, emp2.id, [[l7.receber[0], 100]], [[l6.pagar[0], 100]]));
    check(
      "titulo_de_outra_dupla_recusa_com_o_field_do_titulo: o a receber da Matriz com a Terceira, em receivables",
      erroDe(rOutra, 409, "receivables", "TITULO_INDISPONIVEL") && rOutra.corpo?.error?.details?.entry_id === l7.receber[0],
      j(rOutra.corpo),
    );
    const rLado = await compensar(corpoEnc(chave("r3"), emp1.id, emp2.id, [[l6.pagar[0], 100]], [[l5.receber[0], 100]]));
    check("o título no lado errado (a pagar entre os a receber): 409 em receivables", erroDe(rLado, 409, "receivables", "TITULO_INDISPONIVEL"), j(rLado.corpo));
    const rAcima = await compensar(corpoEnc(chave("r4"), emp1.id, emp2.id, [[l5.receber[0], 401]], [[l6.pagar[0], 401]]));
    check("parte acima do aberto: 422 AMOUNT_EXCEEDS_OPEN em receivables", erroDe(rAcima, 422, "receivables", "AMOUNT_EXCEEDS_OPEN"), j(rAcima.corpo));
    const rSoma = await compensar(corpoEnc(chave("r5"), emp1.id, emp2.id, [[l5.receber[0], 100]], [[l6.pagar[0], 90]]));
    check("lados que não somam o mesmo: 422 em receivables", erroDe(rSoma, 422, "receivables"), j(rSoma.corpo));
    const rVazio = await compensar(corpoEnc(chave("r6"), emp1.id, emp2.id, [], [[l6.pagar[0], 90]]));
    check("sem títulos a receber: 422 em receivables", erroDe(rVazio, 422, "receivables"), j(rVazio.corpo));
    const rFracao = await compensar(corpoEnc(chave("r5a"), emp1.id, emp2.id, [[l5.receber[0], 10.004]], [[l6.pagar[0], 10]]));
    check("parte_com_fracao_de_centavo_recusa: 10,004 a receber vira 422 em receivables, sem arredondar em silêncio",
      erroDe(rFracao, 422, "receivables", "VALIDATION_ERROR") && rFracao.corpo.error.message === "Informe o valor em reais e centavos.", j(rFracao.corpo));
    const rFracaoP = await compensar(corpoEnc(chave("r5b"), emp1.id, emp2.id, [[l5.receber[0], 10]], [[l6.pagar[0], 10.004]]));
    check("e a fração no lado a pagar recusa em payables", erroDe(rFracaoP, 422, "payables", "VALIDATION_ERROR") && rFracaoP.corpo.error.message === "Informe o valor em reais e centavos.", j(rFracaoP.corpo));
    const rMesma = await compensar(corpoEnc(chave("r7"), emp1.id, emp1.id, [[l5.receber[0], 100]], [[l6.pagar[0], 100]]));
    check("mesma_empresa_recusa_field_counterparty_company_id: 422", erroDe(rMesma, 422, "counterparty_company_id"), j(rMesma.corpo));
    const rNada = await compensar(corpoEnc(chave("r8"), emp1.id, "nao-existe", [[l5.receber[0], 100]], [[l6.pagar[0], 100]]));
    check("empresa da contraparte inexistente: 404 em counterparty_company_id", erroDe(rNada, 404, "counterparty_company_id"), j(rNada.corpo));
    const rNada2 = await compensar(corpoEnc(chave("r9"), "nao-existe", emp2.id, [[l5.receber[0], 100]], [[l6.pagar[0], 100]]));
    check("empresa inexistente: 404 em company_id", erroDe(rNada2, 404, "company_id"), j(rNada2.corpo));
    const rFuturo = await compensar(corpoEnc(chave("r10"), emp1.id, emp2.id, [[l5.receber[0], 100]], [[l6.pagar[0], 100]], { occurred_on: somaDias(3) }));
    check("data futura: 422 em occurred_on", erroDe(rFuturo, 422, "occurred_on"), j(rFuturo.corpo));
    const rAntes = await compensar(corpoEnc(chave("r11"), emp1.id, emp2.id, [[l5.receber[0], 100]], [[l6.pagar[0], 100]], { occurred_on: somaDias(-3) }));
    check("data antes da emissão dos títulos: 422 em occurred_on", erroDe(rAntes, 422, "occurred_on"), j(rAntes.corpo));
    const rDup = await compensar(corpoEnc(chave("r12"), emp1.id, emp2.id, [[l5.receber[0], 50], [l5.receber[0], 50]], [[l6.pagar[0], 100]]));
    check("título repetido: 422 em receivables", erroDe(rDup, 422, "receivables"), j(rDup.corpo));
    check("nenhuma recusa gravou movimento nem baixa", (await contarMov()) === m3 && (await contarBaixas()) === b3, `${await contarMov()} ${await contarBaixas()}`);

    // ------------------------------------------------------------------ 4: estornar a transferência com encontro vivo
    console.log("\n4. a transferência com encontro vivo");
    const o4 = await compensar(corpoEnc(chave("o4"), emp1.id, emp2.id, [[l5.receber[0], 100]], [[l6.pagar[0], 100]]));
    check("compensa 100 sobre o empréstimo l5: 201", o4.status === 201, j(o4.corpo));
    const FRASE = "Estorne as devoluções e os encontros de contas antes.";
    const tv = await estornarTransf(l5.transferId, { operation_key: chave("t1"), reason: "Tentativa", confirmar_saldo_negativo: true });
    check(
      "estornar_transferencia_com_encontro_vivo_recusa_TEM_DEVOLUCAO_com_a_frase_nova: 409",
      erroDe(tv, 409, undefined, "TEM_DEVOLUCAO") && tv.corpo?.error?.message === FRASE,
      j(tv.corpo),
    );
    const ex = await estornarEncontro(o4.corpo?.data?.offset_id, { operation_key: chave("t1x"), reason: "Para estornar a transferência" });
    check("estornado o encontro, a transferência estorna: 201", ex.status === 201 && (await estornarTransf(l5.transferId, { operation_key: chave("t2"), reason: "Agora sem encontro", confirmar_saldo_negativo: true })).status === 201, j(ex.corpo));

    // ------------------------------------------------------------------ 5: devolver o que sobrou
    console.log("\n5. devolver o que sobrou depois do encontro");
    const l8 = await emprestar(c1, c2, [600]);
    const l9 = await emprestar(c2, c1, [500]);
    const o5 = await compensar(corpoEnc(chave("o5"), emp1.id, emp2.id, [[l8.receber[0], 500]], [[l9.pagar[0], 500]]));
    check("compensa 500 do empréstimo de 600: 201", o5.status === 201, j(o5.corpo));
    const corpoDev = (k: string, amount: number) => ({ operation_key: k, payable_entry_id: l8.pagar[0], amount, from_bank_account_id: c2.id, to_bank_account_id: c1.id });
    const dAcima = await devolver(corpoDev(chave("v1"), 101));
    check("devolver acima do que sobrou (100): 422 em amount", erroDe(dAcima, 422, "amount"), j(dAcima.corpo));
    const dOk = await devolver(corpoDev(chave("v2"), 100));
    check("devolver os 100 que sobraram: 201, e o título e o espelho quitam", dOk.status === 201 && (await titulo(l8.pagar[0])).status === "paid" && (await titulo(l8.receber[0])).status === "paid", j(dOk.corpo));
    check("o pago do título: 500 do encontro mais 100 da devolução", (await pagoDe(l8.pagar[0])) === 600 && (await pagoDe(l8.receber[0])) === 600);

    // ------------------------------------------------------------------ 6: chave repetida e corrida
    console.log("\n6. chave repetida e corrida");
    const l10 = await emprestar(c1, c2, [400]);
    const l11 = await emprestar(c2, c1, [400]);
    const kR = chave("rep");
    const corpoR = corpoEnc(kR, emp1.id, emp2.id, [[l10.receber[0], 100]], [[l11.pagar[0], 100]]);
    const r1 = await compensar(corpoR);
    const bR = await contarBaixas();
    const nOff = await P.emporioOffset.count({ where: { tenant_id: t.id } });
    const r2 = await compensar(corpoR);
    check(
      "mesma_chave_grava_uma_vez: a repetição devolve 200 com o mesmo encontro e número",
      r1.status === 201 && r2.status === 200 && r2.corpo?.data?.offset_id === r1.corpo?.data?.offset_id && r2.corpo?.data?.number === r1.corpo?.data?.number,
      j([r1.corpo, r2.corpo]),
    );
    check("nada novo gravado", (await contarBaixas()) === bR && (await P.emporioOffset.count({ where: { tenant_id: t.id } })) === nOff);
    const rOutro = await compensar(corpoEnc(kR, emp1.id, emp2.id, [[l10.receber[0], 90]], [[l11.pagar[0], 90]]));
    check("a chave usada com outras partes: 409 CONFLICT em operation_key", erroDe(rOutro, 409, "operation_key", "CONFLICT"), j(rOutro.corpo));
    const kC = chave("corrida");
    const corpoC = corpoEnc(kC, emp1.id, emp2.id, [[l10.receber[0], 50]], [[l11.pagar[0], 50]]);
    const [p1, p2] = await Promise.all([compensar(corpoC), compensar(corpoC)]);
    check(
      "corrida da mesma chave: uma grava e a outra repete (um encontro, um conjunto de baixas)",
      [p1.status, p2.status].sort().join() === "200,201" && p1.corpo?.data?.number === p2.corpo?.data?.number && (await pagoDe(l10.receber[0])) === 150 && (await pagoDe(await espelho(l10.receber[0]))) === 150,
      `${p1.status} ${p2.status} ${await pagoDe(l10.receber[0])}`,
    );
    const eR = chave("erep");
    const e1 = await estornarEncontro(r1.corpo?.data?.offset_id, { operation_key: eR, reason: "Repetição" });
    const e2 = await estornarEncontro(r1.corpo?.data?.offset_id, { operation_key: eR, reason: "Repetição" });
    check("estornar com a mesma chave duas vezes: 201 e depois 200", e1.status === 201 && e2.status === 200, j([e1.corpo, e2.corpo]));
    const e3 = await estornarEncontro(r1.corpo?.data?.offset_id, { operation_key: chave("e3"), reason: "Outra" });
    check("estornar de novo com outra chave: 409 ALREADY_REVERSED", erroDe(e3, 409, undefined, "ALREADY_REVERSED"), j(e3.corpo));

    // ------------------------------------------------------------------ 7: permissão
    console.log("\n7. permissão");
    const m7 = await contarBaixas();
    const gg = await compensar(corpoEnc(chave("p1"), emp1.id, emp2.id, [[l10.receber[0], 10]], [[l11.pagar[0], 10]]), tokGer);
    check("gerente_geral_recusa_403: compensar", gg.status === 403, j(gg.corpo));
    check("nada gravado", (await contarBaixas()) === m7);
    const fin = await compensar(corpoEnc(chave("p2"), emp1.id, emp2.id, [[l10.receber[0], 10]], [[l11.pagar[0], 10]]), tokFin);
    check("o Financeiro compensa: 201", fin.status === 201, j(fin.corpo));

    // ------------------------------------------------------------------ 8: Histórico
    console.log("\n8. Histórico");
    const hC = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "encontro.compensar_entre_empresas", target_id: o1.corpo?.data?.offset_id } })) as Dado[];
    check(
      "historico: uma linha encontro.compensar_entre_empresas com o número, as duas empresas e o valor",
      hC.length === 1 && hC[0].summary.includes(num6(o1.corpo?.data?.number)) && hC[0].summary.includes("Matriz M169") && hC[0].summary.includes("Filial M169") && hC[0].summary.includes("R$"),
      j(hC),
    );
    const hE = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "encontro.estornar_entre_empresas", target_id: a.corpo?.data?.offset_id } })) as Dado[];
    check("e uma encontro.estornar_entre_empresas com o motivo", hE.length === 1 && hE[0].summary.includes("Erro 1"), j(hE));
    const hRep = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "encontro.compensar_entre_empresas", target_id: r1.corpo?.data?.offset_id } });
    check("a repetição da chave não duplicou o Histórico", hRep === 1);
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

  console.log(falhas === 0 ? "\n✅ M169 completo" : `\n❌ M169: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
