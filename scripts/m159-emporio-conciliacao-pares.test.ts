import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M159: Módulo 39 (Empório), Documento Mestre, Entrega 5, Task 3: sugerir, confirmar, desfazer e ignorar
 * pares do extrato (C47, C48). Roda: `npm run test:m159`
 *
 * Tudo passa pela ROTA (Request construído com token). As linhas do extrato e os movimentos são montados
 * por Prisma, com datas relativas a hoje (parcela de cartão só casa depois de cair). A venda no cartão passa
 * pela action de venda, como na m121.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔗 M159: Módulo 39 (Empório), Entrega 5: pares do extrato (sugerir, confirmar, desfazer, ignorar)\n");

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

const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (dia: string, k: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + k * DIA).toISOString().slice(0, 10);
const atras = (k: number) => somaDias(hojeStr, -k);
const meioDia = (dia: string) => new Date(`${dia}T12:00:00Z`);
const dUTC = (dia: string) => new Date(`${dia}T00:00:00Z`);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "DELETE", url: string, corpo?: unknown, params?: Record<string, string>): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, params ? { params: Promise.resolve(params) } : undefined));
  const texto = await res.text();
  let json: Dado = {};
  try {
    json = JSON.parse(texto);
  } catch {
    // sem corpo JSON
  }
  return { status: res.status, corpo: json };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const K = await import("@/lib/actions/emporio-cartoes");
  const V = await import("@/lib/actions/emporio-vendas");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    linhas: () => import("@/app/api/v1/emporio/bank-accounts/[id]/statement-lines/route"),
    confirmar: () => import("@/app/api/v1/emporio/bank-accounts/[id]/statement-lines/confirm/route"),
    desfazer: () => import("@/app/api/v1/emporio/bank-accounts/[id]/statement-lines/[lineId]/undo/route"),
    ignorar: () => import("@/app/api/v1/emporio/bank-accounts/[id]/statement-lines/[lineId]/ignore/route"),
    cancelar: () => import("@/app/api/v1/emporio/sales/[id]/cancel/route"),
    reconciliar: () => import("@/app/api/v1/emporio/finance/statement/reconcile/route"),
    desconfirmar: () => import("@/app/api/v1/emporio/finance/card-receivables/[id]/unconfirm/route"),
  };

  try {
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M159 ${nome} ${stamp}`, document: `M159${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M159" } });
    const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M159" } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M159 ${suf}`, email: `m159-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const caixaRow = await mkUser("cx", "OPERADOR", { emporio_role: "caixa" });
    const owner = { id: ownerRow.id, role: "OWNER" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokCaixa = await token(caixaRow.email);

    // loja, produto e turno para a venda no cartão
    const loja = await Cat.criarEstabelecimentoAction(db, owner, { name: `M159 Loja ${stamp}` });
    if (!loja.ok) throw new Error(`loja: ${j(loja)}`);
    const lojaId = loja.data.id as string;
    const cat = await db.productCategory.create({ data: scoped({ name: `M159 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `M159 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, owner, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, owner, { establishment_id: lojaId, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, owner, { establishment_id: lojaId, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    await abrirTurnoDeTeste(db, owner, lojaId);
    const caixaId = (await db.cashRegister.findFirst({ where: { establishment_id: lojaId, number: 1 } }))?.id as string;
    const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M159 Cliente ${stamp}` } });

    let seq = 0;
    const mkConta = async (n: string, ownerTenant = t.id, company = empresa.id) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: ownerTenant, name: `M159 ${n} ${stamp}`, company_id: company } });
      const importacao = await P.emporioBankStatementImport.create({
        data: { tenant_id: ownerTenant, bank_account_id: c.id, file_name: "teste.ofx", sha256: `m159-${stamp}-${(seq += 1)}`, format: "ofx1", new_lines: 0, repeated_lines: 0 },
      });
      return { id: c.id, importId: importacao.id as string, tenant: ownerTenant };
    };
    type Conta = Awaited<ReturnType<typeof mkConta>>;
    const mkLinha = async (c: Conta, valor: number, dia: string, fitid?: string): Promise<string> =>
      (await P.emporioBankStatementLine.create({
        data: { tenant_id: c.tenant, import_id: c.importId, bank_account_id: c.id, fitid: fitid ?? `m159-${stamp}-${(seq += 1)}`, posted_on: dUTC(dia), amount: valor, description: `Linha ${valor}` },
      })).id as string;
    const mkMov = async (c: Conta, direcao: "entrada" | "saida", valor: number, dia: string, extra: Dado = {}): Promise<string> =>
      (await P.cashMovement.create({
        data: { tenant_id: c.tenant, bank_account_id: c.id, direction: direcao, amount: valor, origin: "lancamento_direto", occurred_at: meioDia(dia), created_by_user_id: owner.id, ...extra },
      })).id as string;

    const sugerir = (tk: string, c: { id: string }, qs = "") => chamar(tk, R.linhas, "GET", `emporio/bank-accounts/${c.id}/statement-lines${qs}`, undefined, { id: c.id });
    const confirmar = (tk: string, c: { id: string }, corpo: unknown) => chamar(tk, R.confirmar, "POST", `emporio/bank-accounts/${c.id}/statement-lines/confirm`, corpo, { id: c.id });
    const desfazer = (tk: string, c: { id: string }, linha: string) => chamar(tk, R.desfazer, "POST", `emporio/bank-accounts/${c.id}/statement-lines/${linha}/undo`, {}, { id: c.id, lineId: linha });
    const ignorar = (tk: string, c: { id: string }, linha: string, corpo: unknown) => chamar(tk, R.ignorar, "POST", `emporio/bank-accounts/${c.id}/statement-lines/${linha}/ignore`, corpo, { id: c.id, lineId: linha });
    const par = (line_id: string, alvo: string, kind: "cash_movement_id" | "card_receivable_id" = "cash_movement_id") => ({ line_id, [kind]: alvo });
    const linhaDe = async (id: string): Promise<Dado> => P.emporioBankStatementLine.findUnique({ where: { id } });
    const movDe = async (id: string): Promise<Dado> => P.cashMovement.findUnique({ where: { id } });
    const contar = async () => ({
      mov: await P.cashMovement.count({ where: { tenant_id: t.id } }),
      lanc: await P.financialEntry.count({ where: { tenant_id: t.id } }),
      pag: await P.financialPayment.count({ where: { tenant_id: t.id } }),
    });
    const acoes = async (prefixo: string): Promise<Dado[]> => P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: { startsWith: prefixo } } });

    // ------------------------------------------------------------------ 1. sugestão
    console.log("1. sugerir");
    const c1 = await mkConta("sugestao");
    const l1 = await mkLinha(c1, 100, atras(10));
    const m1 = await mkMov(c1, "entrada", 100, atras(10));
    const m1e = await mkMov(c1, "entrada", 100, atras(13));
    const m1b = await mkMov(c1, "entrada", 100, atras(14));
    const m1c = await mkMov(c1, "entrada", 100.01, atras(10));
    const m1d = await mkMov(c1, "saida", 100, atras(10));
    const l1b = await mkLinha(c1, 55.55, atras(10));
    await mkMov(c1, "entrada", 55.56, atras(10));
    const s1 = await sugerir(tok, c1);
    const sl1 = s1.corpo.data?.lines?.find((l: Dado) => l.id === l1);
    check(
      "sugere_mesmo_valor_ate_3_dias: 2 candidatos (0 e 3 dias), em ordem de proximidade; 4 dias fica de fora",
      s1.status === 200 && sl1?.candidates?.length === 2 && sl1.candidates[0].id === m1 && sl1.candidates[1].id === m1e && sl1.candidates[0].kind === "movimento",
      j(s1.corpo).slice(0, 400),
    );
    check("o candidato traz data, valor com sinal e distância", sl1?.candidates?.[0]?.amount === 100 && sl1.candidates[0].date === atras(10) && sl1.candidates[1].days_apart === 3, j(sl1?.candidates));
    check("dois candidatos não são fortes", sl1?.strong === false);
    const sl1b = s1.corpo.data?.lines?.find((l: Dado) => l.id === l1b);
    check("valor_diferente_nunca_sugerido: 55,55 não casa com 55,56", sl1b?.candidates?.length === 0 && sl1b.strong === false, j(sl1b));
    const idsCand = (sl1?.candidates ?? []).map((c: Dado) => c.id);
    check("saída de mesmo valor, 100,01 e o de 4 dias nunca entram", !idsCand.includes(m1d) && !idsCand.includes(m1c) && !idsCand.includes(m1b), j(idsCand));
    const naoCasou = (s1.corpo.data?.unmatched_movements ?? []).map((m: Dado) => m.id);
    check("unmatched_movements: o que não é candidato de linha nenhuma (4 dias, 100,01, saída, 55,56)", naoCasou.includes(m1b) && naoCasou.includes(m1c) && naoCasou.includes(m1d) && !naoCasou.includes(m1) && !naoCasou.includes(m1e) && naoCasou.length === 4, j(naoCasou));
    const sPeriodo = await sugerir(tok, c1, `?de=${atras(11)}&ate=${atras(9)}`);
    check("o período filtra as linhas e os movimentos do lado do Tibé", sPeriodo.status === 200 && sPeriodo.corpo.data.lines.length === 2 && !(sPeriodo.corpo.data.unmatched_movements ?? []).some((m: Dado) => m.id === m1b), j(sPeriodo.corpo).slice(0, 300));
    const sFora = await sugerir(tok, c1, `?de=${atras(2)}&ate=${atras(1)}`);
    check("período sem linhas devolve lista vazia", sFora.status === 200 && sFora.corpo.data.lines.length === 0);
    check("data inválida: 422 em de", erroDe(await sugerir(tok, c1, "?de=ontem"), 422, "de"));
    check("de depois de ate: 422 em de", erroDe(await sugerir(tok, c1, `?de=${atras(1)}&ate=${atras(5)}`), 422, "de"));

    // ------------------------------------------------------------------ 2. fortes e lote
    console.log("\n2. fortes, lote e exclusividade");
    const c2 = await mkConta("lote");
    const la = await mkLinha(c2, 10, atras(9));
    const lb = await mkLinha(c2, 20, atras(9));
    const lc = await mkLinha(c2, 30, atras(9));
    const ld = await mkLinha(c2, 40, atras(9));
    const le = await mkLinha(c2, 40, atras(9));
    const ma = await mkMov(c2, "entrada", 10, atras(9));
    const mb = await mkMov(c2, "entrada", 20, atras(8));
    await mkMov(c2, "entrada", 30, atras(9));
    await mkMov(c2, "entrada", 30, atras(9));
    const mx = await mkMov(c2, "entrada", 40, atras(9));
    const s2 = await sugerir(tok, c2);
    const forte = (id: string) => s2.corpo.data.lines.find((l: Dado) => l.id === id)?.strong;
    check("fortes: só a e b; c (2 candidatos) e d, e (compartilham o mesmo movimento) não", forte(la) === true && forte(lb) === true && forte(lc) === false && forte(ld) === false && forte(le) === false, j(s2.corpo.data.lines.map((l: Dado) => [l.id === la ? "a" : l.id === lb ? "b" : l.id === lc ? "c" : l.id === ld ? "d" : "e", l.strong])));
    const antes = await contar();
    const rLote = await confirmar(tok, c2, { fortes: true });
    check("lote_confirma_so_as_fortes: 200 e 2 pares", rLote.status === 200 && rLote.corpo.data?.confirmed === 2, j(rLote.corpo));
    const [ra, rb, rc, rd] = [await linhaDe(la), await linhaDe(lb), await linhaDe(lc), await linhaDe(ld)];
    check("a e b ficam casadas com o movimento certo; c e d continuam abertas", ra.status === "casada" && ra.cash_movement_id === ma && rb.status === "casada" && rb.cash_movement_id === mb && rc.status === "aberta" && rd.status === "aberta", j([ra.status, rb.status, rc.status, rd.status]));
    const mca = await movDe(ma);
    check("confirmar_carimba_com_origem_ofx: movimento com data, quem e origem ofx; linha com quem e quando", !!mca.reconciled_at && mca.reconciled_by_user_id === owner.id && mca.reconciled_source === "ofx" && ra.matched_by_user_id === owner.id && !!ra.matched_at, j(mca));
    const depois = await contar();
    check("conciliar_nunca_cria: CashMovement, FinancialEntry e FinancialPayment intactos", depois.mov === antes.mov && depois.lanc === antes.lanc && depois.pag === antes.pag, `${j(antes)} -> ${j(depois)}`);
    const rVazio = await confirmar(tok, c2, { fortes: true });
    check("fortes sem nenhuma forte: 200 com 0 pares", rVazio.status === 200 && rVazio.corpo.data.confirmed === 0, j(rVazio.corpo));

    const lote2 = await confirmar(tok, c2, { pairs: [par(ld, mx), par(le, mx)] });
    check("movimento_nao_casa_com_duas_linhas: o mesmo movimento em duas linhas do lote recusa 422 em pairs, nada gravado", erroDe(lote2, 422, "pairs") && (await linhaDe(ld)).status === "aberta" && (await linhaDe(le)).status === "aberta", j(lote2.corpo));
    const okD = await confirmar(tok, c2, { pairs: [par(ld, mx)] });
    check("a primeira linha casa com o movimento", okD.status === 200 && (await linhaDe(ld)).cash_movement_id === mx, j(okD.corpo));
    const lateE = await confirmar(tok, c2, { pairs: [par(le, mx)] });
    check("a segunda linha no mesmo movimento: 409 PAIR_CONFLICT em pairs", erroDe(lateE, 409, "pairs", "PAIR_CONFLICT"), j(lateE.corpo));
    const reaproveita = await confirmar(tok, c2, { pairs: [par(ld, mx)] });
    check("linha já casada de novo: 409 e não duplica", erroDe(reaproveita, 409, "pairs"), j(reaproveita.corpo));

    // ------------------------------------------------------------------ 3. validação do par
    console.log("\n3. o par precisa valer na hora");
    const c3 = await mkConta("validacao");
    const lv = await mkLinha(c3, 70, atras(9));
    const lv2 = await mkLinha(c3, 80, atras(9));
    const mvOk = await mkMov(c3, "entrada", 70, atras(9));
    const mvValor = await mkMov(c3, "entrada", 71, atras(9));
    const mvLonge = await mkMov(c3, "entrada", 70, atras(15));
    const mvSaida = await mkMov(c3, "saida", 70, atras(9));
    const mvManual = await mkMov(c3, "entrada", 80, atras(9), { reconciled_at: new Date(), reconciled_source: "manual" });
    const contaOutra = await mkConta("outra conta");
    const mvOutra = await mkMov(contaOutra, "entrada", 70, atras(9));
    for (const [nome, alvo] of [["valor diferente", mvValor], ["mais de 3 dias", mvLonge], ["sinal oposto", mvSaida], ["movimento já carimbado", mvManual], ["movimento de outra conta", mvOutra], ["movimento que não existe", "nao-existe"]] as const) {
      const r = await confirmar(tok, c3, { pairs: [par(nome === "movimento já carimbado" ? lv2 : lv, alvo)] });
      check(`par inválido (${nome}): recusa em pairs`, (r.status === 422 || r.status === 409) && r.corpo?.error?.field === "pairs", j(r.corpo));
    }
    const rInv = await confirmar(tok, c3, { pairs: [par(lv, mvOk), par(lv, mvValor)] });
    check("o par inválido derruba o lote inteiro: 422 com details do par, e o válido não grava", erroDe(rInv, 422, "pairs") && rInv.corpo.error.details?.index === 1 && (await linhaDe(lv)).status === "aberta" && !(await movDe(mvOk)).reconciled_at, j(rInv.corpo));
    const rSem = await confirmar(tok, c3, {});
    check("sem pares e sem fortes: 422 em pairs", erroDe(rSem, 422, "pairs"), j(rSem.corpo));
    const rDois = await confirmar(tok, c3, { pairs: [par(lv, mvOk)], fortes: true });
    check("pares e fortes juntos: 422 em pairs", erroDe(rDois, 422, "pairs"), j(rDois.corpo));
    const rAlvos = await confirmar(tok, c3, { pairs: [{ line_id: lv, cash_movement_id: mvOk, card_receivable_id: "x" }] });
    check("movimento e parcela no mesmo par: 422 em pairs", erroDe(rAlvos, 422, "pairs"), j(rAlvos.corpo));
    const rLinhaAlheia = await confirmar(tok, c3, { pairs: [par(l1, mvOk)] });
    check("linha de outra conta: 422 em pairs", erroDe(rLinhaAlheia, 422, "pairs"), j(rLinhaAlheia.corpo));

    // ------------------------------------------------------------------ 4. cartão
    console.log("\n4. parcela de cartão");
    const c4 = await mkConta("cartao");
    const aq = await K.criarAdquirenteAction(db, owner, { name: `M159 adq ${stamp}` });
    if (!aq.ok) throw new Error(`adquirente: ${j(aq)}`);
    const taxa = await K.criarTaxaAction(db, owner, {
      establishment_id: lojaId, acquirer_id: aq.data.id, brand: "qualquer", kind: "credito_vista", installments_from: 1, installments_to: 1,
      fee_pct: 2, days: 1, bank_account_id: c4.id, valid_from: meioDia("2020-01-01"),
    });
    if (!taxa.ok) throw new Error(`taxa: ${j(taxa)}`);
    const venda = async (net: number, on: string) => {
      const gross = Math.max(10, Math.ceil(net / 10) * 10);
      let r: Dado = null;
      for (let tentativa = 0; tentativa < 5; tentativa += 1) {
        try {
          r = await V.venderAction(db, owner, {
            operation_key: `m159-${stamp}-${(seq += 1)}`, establishment_id: lojaId, cash_register_id: caixaId, customer_id: cliente.id,
            items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: gross / 10 }],
            payments: [{ kind: "credito_vista", amount: gross, acquirer_id: aq.data.id, brand: "visa_master" }],
          } as Dado);
          break;
        } catch (e) {
          if (tentativa === 4 || !/write conflict|deadlock/i.test(String(e))) throw e;
          await new Promise((res) => setTimeout(res, 300 * (tentativa + 1)));
        }
      }
      if (!r.ok) throw new Error(`venda: ${j(r)}`);
      const saleId = r.data.id as string;
      const p = ((await P.cardReceivable.findMany({ where: { sale_id: saleId } })) as Dado[])[0];
      await P.cardReceivable.update({ where: { id: p.id }, data: { expected_on: dUTC(on), effective_on: dUTC(on), net_amount: net, effective_net: net, fee_amount: Math.round((gross - net) * 100) / 100 } });
      return { saleId, parcelaId: p.id as string };
    };
    const v1 = await venda(97.5, atras(6));
    const v2 = await venda(50, somaDias(hojeStr, 2));
    const lcart = await mkLinha(c4, 97.5, atras(5));
    const lfut = await mkLinha(c4, 50, hojeStr);
    const s4 = await sugerir(tok, c4);
    const slc = s4.corpo.data?.lines?.find((l: Dado) => l.id === lcart);
    const slf = s4.corpo.data?.lines?.find((l: Dado) => l.id === lfut);
    check("parcela_de_cartao_casa: a parcela aparece como candidata forte (1 dia de distância)", slc?.candidates?.length === 1 && slc.candidates[0].kind === "cartao" && slc.candidates[0].id === v1.parcelaId && slc.candidates[0].amount === 97.5 && slc.strong === true, j(s4.corpo).slice(0, 400));
    check("a parcela que ainda não caiu (efetiva no futuro) não é candidata", slf?.candidates?.length === 0, j(slf));
    const rCart = await confirmar(tok, c4, { pairs: [par(lcart, v1.parcelaId, "card_receivable_id")] });
    const pc = await P.cardReceivable.findUnique({ where: { id: v1.parcelaId } });
    const lcz = await linhaDe(lcart);
    check("confirmar a parcela: linha casada com card_receivable_id; parcela conferida com origem ofx e o valor que caiu", rCart.status === 200 && lcz.status === "casada" && lcz.card_receivable_id === v1.parcelaId && !!pc.reconciled_at && pc.reconciled_source === "ofx" && Number(pc.confirmed_net) === 97.5, j([rCart.corpo, lcz.status, pc.reconciled_source, pc.confirmed_net]));

    console.log("\n5. parcela_casada_apagada_pela_venda_nao_quebra");
    const mvEstornosAntes = await P.cashMovement.count({ where: { card_receivable_id: v1.parcelaId, origin: "estorno_cartao" } });
    const rCancel = await chamar(tok, R.cancelar, "POST", `emporio/sales/${v1.saleId}/cancel`, { reason: "Erro de digitação", cash_register_id: caixaId }, { id: v1.saleId });
    const pcDepois = await P.cardReceivable.findUnique({ where: { id: v1.parcelaId } });
    const lcz2 = await linhaDe(lcart);
    check("cancelar a venda da parcela casada: 200, a parcela fica (não é apagada) e a linha continua casada com o par", rCancel.status === 200 && !!pcDepois && pcDepois.canceled_at === null && lcz2.status === "casada" && lcz2.card_receivable_id === v1.parcelaId, j([rCancel.status, rCancel.corpo?.error, lcz2.status]));
    check("o estorno entrou como movimento novo (a história fica)", (await P.cashMovement.count({ where: { card_receivable_id: v1.parcelaId, origin: "estorno_cartao" } })) === mvEstornosAntes + 1);
    const rDesc = await chamar(tok, R.desconfirmar, "POST", `emporio/finance/card-receivables/${v1.parcelaId}/unconfirm`, { reason: "Teste do par" }, { id: v1.parcelaId });
    check("desfazer a conferência de parcela casada no extrato: recusa 409, a linha segue com par", rDesc.status === 409 && (await linhaDe(lcart)).card_receivable_id === v1.parcelaId && !!(await P.cardReceivable.findUnique({ where: { id: v1.parcelaId } })).reconciled_at, j(rDesc.corpo));
    const rDescarimbo = await chamar(tok, R.reconciliar, "DELETE", "emporio/finance/statement/reconcile", { kind: "cartao", id: v1.parcelaId });
    check("tirar o carimbo da parcela casada por outra rota: também recusa 409", rDescarimbo.status === 409, j(rDescarimbo.corpo));
    const rCancel2 = await chamar(tok, R.cancelar, "POST", `emporio/sales/${v2.saleId}/cancel`, { reason: "Erro de digitação", cash_register_id: caixaId }, { id: v2.saleId });
    check("a venda com parcela futura (sem par) cancela como sempre", rCancel2.status === 200, j(rCancel2.corpo));

    // ------------------------------------------------------------------ 6. desfazer
    console.log("\n6. desfazer");
    const c6 = await mkConta("desfazer");
    const ldz = await mkLinha(c6, 15, atras(8));
    const mdz = await mkMov(c6, "entrada", 15, atras(8));
    await confirmar(tok, c6, { pairs: [par(ldz, mdz)] });
    const rManual = await chamar(tok, R.reconciliar, "DELETE", "emporio/finance/statement/reconcile", { kind: "movimento", id: mdz });
    check("o carimbo vindo do OFX não se tira pelo carimbo manual: 409 e a linha segue casada", rManual.status === 409 && (await linhaDe(ldz)).status === "casada" && !!(await movDe(mdz)).reconciled_at, j(rManual.corpo));
    const rDz = await desfazer(tok, c6, ldz);
    const lAp = await linhaDe(ldz);
    const mAp = await movDe(mdz);
    check("desfazer_limpa_o_par_e_o_carimbo_do_ofx: linha aberta sem par, movimento sem carimbo nem origem", rDz.status === 200 && lAp.status === "aberta" && lAp.cash_movement_id === null && lAp.matched_by_user_id === null && lAp.matched_at === null && mAp.reconciled_at === null && mAp.reconciled_by_user_id === null && mAp.reconciled_source === null, j([rDz.corpo, lAp, mAp]));
    check("desfazer de novo (linha aberta): 409", erroDe(await desfazer(tok, c6, ldz), 409), "");
    const rDepois = await confirmar(tok, c6, { pairs: [par(ldz, mdz)] });
    check("depois de desfazer, o mesmo par pode ser feito de novo", rDepois.status === 200, j(rDepois.corpo));
    await desfazer(tok, c6, ldz);

    // carimbo manual (e o antigo, sem origem) nunca sai: monta o par por Prisma
    for (const origem of ["manual", null] as const) {
      const lm = await mkLinha(c6, 25, atras(7));
      const mm = await mkMov(c6, "entrada", 25, atras(7), { reconciled_at: new Date(), reconciled_by_user_id: owner.id, reconciled_source: origem });
      await P.emporioBankStatementLine.update({ where: { id: lm }, data: { status: "casada", cash_movement_id: mm, matched_by_user_id: owner.id, matched_at: new Date() } });
      const r = await desfazer(tok, c6, lm);
      const l = await linhaDe(lm);
      const m = await movDe(mm);
      check(`desfazer_nao_tira_carimbo_manual (origem ${origem ?? "antiga, sem origem"}): a linha volta a aberta, o carimbo fica`, r.status === 200 && l.status === "aberta" && l.cash_movement_id === null && !!m.reconciled_at && m.reconciled_source === origem, j([r.corpo, m]));
    }

    // ------------------------------------------------------------------ 7. ignorar
    console.log("\n7. ignorar e voltar");
    const c7 = await mkConta("ignorar");
    const li = await mkLinha(c7, -14.9, atras(8));
    const mi = await mkMov(c7, "saida", 14.9, atras(8));
    check("ignorar sem motivo: 422 em reason", erroDe(await ignorar(tok, c7, li, {}), 422, "reason"));
    check("ignorar com motivo em branco: 422 em reason", erroDe(await ignorar(tok, c7, li, { reason: "   " }), 422, "reason"));
    const rIg = await ignorar(tok, c7, li, { reason: "Tarifa que o Tibé não lança" });
    const lig = await linhaDe(li);
    check("ignorar_e_voltar: a linha fica ignorada, com motivo, quem e quando", rIg.status === 200 && lig.status === "ignorada" && lig.ignored_reason === "Tarifa que o Tibé não lança" && lig.matched_by_user_id === owner.id && !!lig.matched_at, j([rIg.corpo, lig]));
    const sIg = await sugerir(tok, c7);
    check("a linha ignorada sai das sugestões, e o movimento dela volta a ser do lado do Tibé", !sIg.corpo.data.lines.some((l: Dado) => l.id === li) && sIg.corpo.data.unmatched_movements.some((m: Dado) => m.id === mi), j(sIg.corpo).slice(0, 300));
    check("ignorar de novo: 409", erroDe(await ignorar(tok, c7, li, { reason: "outra vez" }), 409));
    check("a linha ignorada não se confirma como par: recusa", [409, 422].includes((await confirmar(tok, c7, { pairs: [par(li, mi)] })).status));
    const rVolta = await desfazer(tok, c7, li);
    const lvolta = await linhaDe(li);
    check("desfazer a linha ignorada: volta a aberta e limpa o motivo", rVolta.status === 200 && lvolta.status === "aberta" && lvolta.ignored_reason === null && lvolta.matched_by_user_id === null, j([rVolta.corpo, lvolta]));
    const lcas = await mkLinha(c7, 33, atras(8));
    const mcas = await mkMov(c7, "entrada", 33, atras(8));
    await confirmar(tok, c7, { pairs: [par(lcas, mcas)] });
    check("ignorar linha casada: 409 e nada muda", erroDe(await ignorar(tok, c7, lcas, { reason: "engano" }), 409) && (await linhaDe(lcas)).status === "casada");

    // ------------------------------------------------------------------ 8. Histórico
    console.log("\n8. Histórico");
    const h = await acoes("conciliacao.");
    const nomes = new Set(h.map((x) => x.action));
    check("historico_de_cada_acao: confirmar, desfazer, ignorar e desfazer a ignorada deixam registro", ["conciliacao.casar", "conciliacao.desfazer_par", "conciliacao.ignorar", "conciliacao.desfazer_ignorada"].every((a) => nomes.has(a)), j([...nomes]));
    const hCasar = h.filter((x) => x.action === "conciliacao.casar");
    check("cada par confirmado tem a sua linha no Histórico, apontando a conta", hCasar.length >= 7 && hCasar.every((x) => !!x.target_id && !!x.summary), String(hCasar.length));

    // ------------------------------------------------------------------ 9. corrida
    console.log("\n9. corrida");
    const c9 = await mkConta("corrida");
    const l9 = await mkLinha(c9, 12, atras(5));
    const l9b = await mkLinha(c9, 12, atras(5));
    const m9 = await mkMov(c9, "entrada", 12, atras(5));
    const [ca, cb] = await Promise.all([confirmar(tok, c9, { pairs: [par(l9, m9)] }), confirmar(tok, c9, { pairs: [par(l9, m9)] })]);
    const st = [ca.status, cb.status].sort();
    check("confirmar_concorrente_casa_uma_vez: o mesmo par duas vezes dá um 200 e um 409, nunca 500", st[0] === 200 && st[1] === 409, j([ca.corpo, cb.corpo]));
    check("e o banco tem um par só", (await P.emporioBankStatementLine.count({ where: { cash_movement_id: m9 } })) === 1);
    await desfazer(tok, c9, l9);
    const [cc, cd] = await Promise.all([confirmar(tok, c9, { pairs: [par(l9, m9)] }), confirmar(tok, c9, { pairs: [par(l9b, m9)] })]);
    const st2 = [cc.status, cd.status].sort();
    check("duas linhas disputando o mesmo movimento: um 200 e um 409, nunca 500", st2[0] === 200 && st2[1] === 409, j([cc.corpo, cd.corpo]));
    check("o movimento tem um par só", (await P.emporioBankStatementLine.count({ where: { cash_movement_id: m9 } })) === 1);

    // ------------------------------------------------------------------ 10. permissão e isolamento
    console.log("\n10. permissão e isolamento");
    const c10 = await mkConta("permissao");
    const l10 = await mkLinha(c10, 9, atras(5));
    const m10 = await mkMov(c10, "entrada", 9, atras(5));
    check("o Caixa não vê as sugestões: 403", (await sugerir(tokCaixa, c10)).status === 403);
    check("o Caixa não confirma: 403", (await confirmar(tokCaixa, c10, { pairs: [par(l10, m10)] })).status === 403);
    check("o Caixa não ignora: 403", (await ignorar(tokCaixa, c10, l10, { reason: "teste" })).status === 403);
    check("o Caixa não desfaz: 403", (await desfazer(tokCaixa, c10, l10)).status === 403);
    check("nada mudou depois das recusas", (await linhaDe(l10)).status === "aberta" && !(await movDe(m10)).reconciled_at);
    const cB = await mkConta("alheia", tB.id, empresaB.id);
    const lB = await mkLinha(cB, 9, atras(5));
    check("conta de outro tenant: 404 em bank_account_id (sugerir)", erroDe(await sugerir(tok, cB), 404, "bank_account_id"));
    check("conta de outro tenant: 404 (confirmar)", erroDe(await confirmar(tok, cB, { fortes: true }), 404, "bank_account_id"));
    check("linha de outro tenant: 404 (ignorar e desfazer)", erroDe(await ignorar(tok, cB, lB, { reason: "teste" }), 404, "bank_account_id") && erroDe(await desfazer(tok, cB, lB), 404, "bank_account_id"));
    check("linha de outra conta na URL desta conta: 404 em line_id", erroDe(await ignorar(tok, c10, lB, { reason: "teste" }), 404, "line_id") && erroDe(await desfazer(tok, c10, l1), 404, "line_id"));
    check("a linha do outro tenant não mudou", (await linhaDe(lB)).status === "aberta");

    // ------------------------------------------------------------------ 11. listar por status
    console.log("\n11. listar_por_status");
    const c11 = await mkConta("status");
    const lCasada = await mkLinha(c11, 77, atras(6));
    const mCasado = await mkMov(c11, "entrada", 77, atras(6), { notes: "Pix do João" });
    const lIgnorada = await mkLinha(c11, -3.5, atras(5));
    const lAberta = await mkLinha(c11, 1234.56, atras(4));
    const lCasadaFora = await mkLinha(c11, 88, atras(20));
    const mCasadoFora = await mkMov(c11, "entrada", 88, atras(20));
    await confirmar(tok, c11, { pairs: [par(lCasada, mCasado), par(lCasadaFora, mCasadoFora)] });
    await ignorar(tok, c11, lIgnorada, { reason: "Tarifa do banco" });
    const ids = (r: Resp) => (r.corpo?.data?.lines ?? []).map((l: Dado) => l.id).sort();
    const sd = await sugerir(tok, c11);
    check("o padrão traz só as abertas, como antes", j(ids(sd)) === j([lAberta].sort()), j(ids(sd)));
    const sa = await sugerir(tok, c11, "?status=aberta");
    check("status=aberta é igual ao padrão", j(ids(sa)) === j(ids(sd)));
    const sc = await sugerir(tok, c11, "?status=casada");
    const lcas11 = (sc.corpo?.data?.lines ?? []).find((l: Dado) => l.id === lCasada);
    check("status=casada traz as casadas", sc.status === 200 && j(ids(sc)) === j([lCasada, lCasadaFora].sort()), j(ids(sc)));
    check(
      "casada traz o par: tipo, id, data, valor, descrição, quem casou e quando",
      !!lcas11 && lcas11.status === "casada" && lcas11.match?.kind === "movimento" && lcas11.match.id === mCasado && lcas11.match.date === atras(6) && lcas11.match.amount === 77 && lcas11.match.description === "Pix do João" && lcas11.match.matched_by === ownerRow.name && typeof lcas11.match.matched_at === "string" && lcas11.ignored === null,
      j(lcas11),
    );
    check("com status casada, sugestões e sem-par vêm vazios", j(sc.corpo?.data?.unmatched_movements) === "[]" && (sc.corpo?.data?.lines ?? []).every((l: Dado) => l.candidates.length === 0 && l.strong === false));
    const si = await sugerir(tok, c11, "?status=ignorada");
    const li11 = (si.corpo?.data?.lines ?? []).find((l: Dado) => l.id === lIgnorada);
    check("status=ignorada traz a ignorada com motivo, quem e quando", si.status === 200 && j(ids(si)) === j([lIgnorada]) && li11?.status === "ignorada" && li11.ignored?.reason === "Tarifa do banco" && li11.ignored.ignored_by === ownerRow.name && typeof li11.ignored.ignored_at === "string" && li11.match === null, j(li11));
    const st11 = await sugerir(tok, c11, "?status=todas");
    check("status=todas traz as quatro, cada uma com o seu status", j(ids(st11)) === j([lCasada, lIgnorada, lAberta, lCasadaFora].sort()) && (st11.corpo?.data?.lines ?? []).map((l: Dado) => `${l.id}:${l.status}`).sort().join() === [`${lCasada}:casada`, `${lIgnorada}:ignorada`, `${lAberta}:aberta`, `${lCasadaFora}:casada`].sort().join(), j(ids(st11)));
    const scPeriodo = await sugerir(tok, c11, `?status=casada&de=${atras(7)}&ate=${atras(5)}`);
    check("o período vale para todos os status: só a casada de dentro", j(ids(scPeriodo)) === j([lCasada]), j(ids(scPeriodo)));
    const stPeriodo = await sugerir(tok, c11, `?status=todas&de=${atras(7)}&ate=${atras(5)}`);
    check("todas com período: a casada e a ignorada de dentro", j(ids(stPeriodo)) === j([lCasada, lIgnorada].sort()), j(ids(stPeriodo)));
    check("status inválido: 422 em status", erroDe(await sugerir(tok, c11, "?status=qualquer"), 422, "status"));
    await desfazer(tok, c11, lCasada);
    await desfazer(tok, c11, lIgnorada);
    const sv = await sugerir(tok, c11);
    check("depois de desfazer, as duas voltam a aparecer em aberta", j(ids(sv)) === j([lCasada, lIgnorada, lAberta].sort()), j(ids(sv)));
    check("e saem de casada e de ignorada", j(ids(await sugerir(tok, c11, "?status=casada"))) === j([lCasadaFora]) && ids(await sugerir(tok, c11, "?status=ignorada")).length === 0);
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

  console.log(falhas === 0 ? "\n✅ M159 completo" : `\n❌ M159: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
