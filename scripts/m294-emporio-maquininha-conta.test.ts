import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M294: Módulo 39 (Empório), decisões de 31/12, item C2 (Q687): a maquininha com conta de recebimento.
 * Roda: `npm run test:m294`
 *
 * Escrita da spec (2026-12-31-emporio-decisoes-31-12-design.md) e do plano C, sem ler a implementação.
 *
 * 1 a maquininha grava e devolve a conta; 2 as recusas da conta; 3 a forma e a maquininha na mesma empresa;
 * 4 a troca da conta da maquininha; 5 a adquirente criada pela forma; 6 a venda não muda; 7 papel; 8 Histórico;
 * 9 a saída; 10 reativar forma; 11 mudar a empresa da conta.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💳 M294: Módulo 39 (Empório), Q687: a maquininha com conta de recebimento\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown): string => JSON.stringify(x) ?? "undefined";
const n = (x: unknown) => Number(x);
const erroDe = (r: Resp, status: number, code: string, field: string) =>
  r.status === status && r.corpo?.error?.code === code && r.corpo?.error?.field === field;
const quatroNulos = (v: Dado) =>
  !!v && v.bank_account_id === null && v.bank_account_name === null && v.company_id === null && v.company_name === null;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");
  const { signAccessToken } = await import("@/lib/auth-token");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const rotaMaqs = (await import("@/app/api/v1/emporio/card-acquirers/route")) as Dado;
  const rotaMaq = (await import("@/app/api/v1/emporio/card-acquirers/[id]/route")) as Dado;
  const rotaFormas = (await import("@/app/api/v1/emporio/payment-methods/route")) as Dado;
  const rotaForma = (await import("@/app/api/v1/emporio/payment-methods/[id]/route")) as Dado;

  const chamar = async (tok: string, handler: Dado, metodo: string, id: string | null, corpo?: Dado): Promise<Resp> => {
    const req = new Request(`http://localhost/api/v1/emporio/x${id ? `/${id}` : ""}`, {
      method: metodo,
      headers: { "content-type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    const res = await withBearer(tok, (): Promise<Response> => handler(req, { params: Promise.resolve({ id: id ?? "" }) }));
    return { status: res.status, corpo: await res.json().catch(() => ({})) };
  };

  async function montar(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M294 ${rotulo} ${stamp}`, document: `M294${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const mk = async (suf: string, role: "OWNER" | "OPERADOR", extra: Dado) =>
      prisma.user.create({
        data: { tenant_id: t.id, name: `M294 ${rotulo} ${suf}`, email: `m294-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: "x", role, ...extra },
      });
    const dono = await mk("own", "OWNER", papelDeFixture("OWNER"));
    const vend = await mk("vend", "OPERADOR", papelDeFixture("OPERADOR"));
    const owner = { id: dono.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: "M294 categoria" }) });
    const LA = (await C.criarEstabelecimentoAction(db, owner, { name: `M294 Loja A ${rotulo}`, kind: "ponto_venda" })).data;
    const empA = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa B M294 ${rotulo}` } });
    const LB = (await C.criarEstabelecimentoAction(db, owner, { name: `M294 Loja B ${rotulo}`, kind: "ponto_venda", company_id: empB.id })).data;
    const conta = (nome: string, company_id: string, arquivada = false) =>
      prisma.bankAccount.create({
        data: { tenant_id: t.id, company_id, name: `${nome} M294 ${rotulo}`, bank: "Banco M294", ...(arquivada ? { archived_at: new Date() } : {}) },
      }) as Promise<Dado>;
    const contaA = await conta("Conta A", empA.id);
    const contaA2 = await conta("Conta A2", empA.id);
    const contaB = await conta("Conta B", empB.id);
    const contaArq = await conta("Conta Arquivada", empA.id, true);
    return {
      t, db, owner, empA, empB, LA, LB, cat, contaA, contaA2, contaB, contaArq,
      tok: signAccessToken(dono.id), tokVend: signAccessToken(vend.id),
    };
  }

  try {
    const A = await montar("a");
    const B = await montar("b");

    // venda: estoque, preço e turno na loja A
    await abrirTurnoDeTeste(A.db, A.owner, A.LA.id);
    const prod = (await C.criarProdutoEmporioAction(A.db, A.owner, { name: "M294 Produto", category_id: A.cat.id, base_unit: "quilograma" })).data;
    const pres = (await C.criarApresentacaoAction(A.db, A.owner, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).data;
    await C.definirPrecoAction(A.db, A.owner, { establishment_id: A.LA.id, presentation_id: pres.id, price: 10 });
    await E.implantarEstoqueAction(A.db, A.owner, { establishment_id: A.LA.id, emporio_product_id: prod.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    const cf = (await garantirConsumidorFinal(A.db)).id as string;

    const criarMaq = (nome: string, extra: Dado = {}) => chamar(A.tok, rotaMaqs.POST, "POST", null, { name: `${nome} ${stamp}`, ...extra });
    const patchMaq = (id: string, corpo: Dado) => chamar(A.tok, rotaMaq.PATCH, "PATCH", id, corpo);
    const listaMaqs = async () => ((await chamar(A.tok, rotaMaqs.GET, "GET", null)).corpo?.data ?? []) as Dado[];
    const maqDb = (id: string) => A.db.cardAcquirer.findFirst({ where: { id } }) as Promise<Dado>;
    const comConta = (v: Dado, conta: Dado, empresa: Dado) =>
      !!v && v.bank_account_id === conta.id && v.bank_account_name === conta.name && v.company_id === empresa.id && v.company_name === empresa.name;
    /** A fixture que liga a maquininha à conta direto no banco, para as recusas não dependerem do POST novo. */
    const maquininha = async (nome: string, conta: Dado | null) =>
      (await A.db.cardAcquirer.create({ data: scoped({ name: `${nome} ${stamp}`, bank_account_id: conta?.id ?? null }) })) as Dado;
    const entrada = (nome: string, sobre: Dado = {}) => ({
      name: `${nome} ${stamp}`,
      kind: "credito",
      acquirer_id: null,
      bank_account_id: A.contaA.id,
      days: 30,
      installments_enabled: true,
      all_establishments: true,
      establishment_ids: [] as string[],
      enabled: true,
      fees: [
        { installments: 1, fee_pct: 2.5, fee_fixed: 0 },
        { installments: 2, fee_pct: 3, fee_fixed: 0 },
        { installments: 3, fee_pct: 4, fee_fixed: 0 },
      ],
      ...sobre,
    });
    const criarForma = (nome: string, sobre: Dado = {}) => chamar(A.tok, rotaFormas.POST, "POST", null, entrada(nome, sobre));
    const formasCom = (nome: string) => A.db.emporioPaymentMethod.count({ where: { name: `${nome} ${stamp}` } }) as Promise<number>;

    console.log("1. a maquininha grava e devolve a conta");
    const comA = await criarMaq("Maq com conta A", { bank_account_id: A.contaA.id });
    check("POST com a conta de A: 201", comA.status === 201, j(comA));
    check("a view traz conta e empresa de A", comConta(comA.corpo.data, A.contaA, A.empA), j(comA.corpo.data));
    const idComA = comA.corpo.data?.id as string | undefined;
    check("no banco: bank_account_id de A", !!idComA && (await maqDb(idComA))?.bank_account_id === A.contaA.id, j(idComA && (await maqDb(idComA))));
    const sem = await criarMaq("Maq sem conta");
    check("(controle) POST sem o campo: 201", sem.status === 201, j(sem));
    check("os quatro campos vêm nulos", quatroNulos(sem.corpo.data), j(sem.corpo.data));
    const nulo = await criarMaq("Maq conta nula", { bank_account_id: null });
    check("POST com bank_account_id null: 201 e os quatro nulos", nulo.status === 201 && quatroNulos(nulo.corpo.data), j(nulo));
    const naLista = (await listaMaqs()).find((m) => m.id === idComA);
    check("o GET da lista também traz os quatro", comConta(naLista, A.contaA, A.empA), j(naLista));

    console.log("\n2. as recusas da conta");
    const alvo = await maquininha("Maq das recusas", A.contaA);
    const arq = await patchMaq(alvo.id, { bank_account_id: A.contaArq.id });
    check(
      "PATCH com conta arquivada: 422 em bank_account_id, \"Esta conta está arquivada.\"",
      erroDe(arq, 422, "VALIDATION_ERROR", "bank_account_id") && arq.corpo.error.message === "Esta conta está arquivada.",
      j(arq),
    );
    const outro = await patchMaq(alvo.id, { bank_account_id: B.contaA.id });
    check("PATCH com conta de outro tenant: 404 NOT_FOUND em bank_account_id", erroDe(outro, 404, "NOT_FOUND", "bank_account_id"), j(outro));
    const inexistente = await patchMaq(alvo.id, { bank_account_id: "nao-existe" });
    check("PATCH com conta inexistente: 404 em bank_account_id", erroDe(inexistente, 404, "NOT_FOUND", "bank_account_id"), j(inexistente));
    check("a conta da maquininha não mudou nas recusas", (await maqDb(alvo.id))?.bank_account_id === A.contaA.id, j(await maqDb(alvo.id)));
    const postOutro = await criarMaq("Maq de outro tenant", { bank_account_id: B.contaA.id });
    check("POST com conta de outro tenant: 404 em bank_account_id", erroDe(postOutro, 404, "NOT_FOUND", "bank_account_id"), j(postOutro));
    const postArq = await criarMaq("Maq arquivada", { bank_account_id: A.contaArq.id });
    check("POST com conta arquivada: 422 em bank_account_id", erroDe(postArq, 422, "VALIDATION_ERROR", "bank_account_id"), j(postArq));
    check(
      "as recusas do POST não criaram maquininha",
      (await A.db.cardAcquirer.count({ where: { name: { in: [`Maq de outro tenant ${stamp}`, `Maq arquivada ${stamp}`] } } })) === 0,
    );

    console.log("\n3. a forma e a maquininha na mesma empresa");
    const maqForma = await maquininha("Maq da forma", A.contaA);
    const nomeMaq = maqForma.name as string;
    const fraseForma = `A maquininha ${nomeMaq} recebe em outra empresa. Escolha uma conta da mesma empresa ou outra maquininha. Para mudar a maquininha de empresa, tire antes a conta dela.`;
    const difer = await criarForma("Forma empresa errada", { acquirer_id: maqForma.id, bank_account_id: A.contaB.id });
    check("forma com maquininha de A e conta de B: 409 EMPRESAS_DIFERENTES em acquirer_id", erroDe(difer, 409, "EMPRESAS_DIFERENTES", "acquirer_id"), j(difer));
    check("com a frase da maquininha", difer.corpo?.error?.message === fraseForma, j(difer.corpo?.error?.message));
    check("e nada foi gravado", (await formasCom("Forma empresa errada")) === 0);
    const igual = await criarForma("Forma da mesma empresa", { acquirer_id: maqForma.id });
    check("(controle) forma com maquininha de A e conta de A: 201", igual.status === 201, j(igual));
    const igualA2 = await criarForma("Forma outra conta de A", { acquirer_id: maqForma.id, bank_account_id: A.contaA2.id });
    check("(controle) outra conta da mesma empresa de A: 201", igualA2.status === 201, j(igualA2));
    const editaErrada = await chamar(A.tok, rotaForma.PATCH, "PATCH", igual.corpo.data?.id, entrada("Forma da mesma empresa", { acquirer_id: maqForma.id, bank_account_id: A.contaB.id }));
    check("editar a forma para a conta de B, com a maquininha de A: 409 EMPRESAS_DIFERENTES em acquirer_id", erroDe(editaErrada, 409, "EMPRESAS_DIFERENTES", "acquirer_id"), j(editaErrada));
    const formaDb = await A.db.emporioPaymentMethod.findFirst({ where: { id: igual.corpo.data?.id } });
    check("e a conta da forma não mudou", formaDb?.bank_account_id === A.contaA.id, j(formaDb));
    const maqSem = await maquininha("Maq sem conta na forma", null);
    const livre = await criarForma("Forma em maquininha sem conta", { acquirer_id: maqSem.id, bank_account_id: A.contaB.id });
    check("(controle) maquininha sem conta não recusa nada: forma com conta de B: 201", livre.status === 201, j(livre));

    console.log("\n4. a troca da conta da maquininha");
    const maqTroca = await maquininha("Maq da troca", A.contaA);
    const t1 = await criarForma("Forma da troca um", { acquirer_id: maqTroca.id });
    const t2 = await criarForma("Forma da troca dois", { acquirer_id: maqTroca.id });
    check("(fixture) duas formas ligadas à maquininha de A", t1.status === 201 && t2.status === 201, j([t1.status, t2.status]));
    const paraB = await patchMaq(maqTroca.id, { bank_account_id: A.contaB.id });
    check("PATCH para a conta de B com forma em A: 409 EMPRESAS_DIFERENTES em bank_account_id", erroDe(paraB, 409, "EMPRESAS_DIFERENTES", "bank_account_id"), j(paraB));
    const nomes = [`Forma da troca um ${stamp}`, `Forma da troca dois ${stamp}`];
    const frases = [nomes, [...nomes].reverse()].map(
      (l) => `Estas formas usam conta de outra empresa: ${l.join(", ")}. Para mudar de empresa, deixe esta maquininha sem conta, troque a conta das formas e depois escolha a conta aqui.`,
    );
    check("a mensagem é a da D4, com o nome das formas separados por vírgula", frases.includes(paraB.corpo?.error?.message), j(paraB.corpo?.error?.message));
    check("a conta da maquininha não mudou", (await maqDb(maqTroca.id))?.bank_account_id === A.contaA.id, j(await maqDb(maqTroca.id)));
    const paraA2 = await patchMaq(maqTroca.id, { bank_account_id: A.contaA2.id });
    check("PATCH para outra conta da MESMA empresa passa: 200", paraA2.status === 200 && comConta(paraA2.corpo.data, A.contaA2, A.empA), j(paraA2));
    const semCampo = await patchMaq(maqTroca.id, { name: `Maq da troca renomeada ${stamp}` });
    check("PATCH sem o campo não apaga a conta", semCampo.status === 200 && (await maqDb(maqTroca.id))?.bank_account_id === A.contaA2.id && semCampo.corpo.data?.bank_account_id === A.contaA2.id, j(semCampo));
    const paraNulo = await patchMaq(maqTroca.id, { bank_account_id: null });
    check("PATCH para bank_account_id null: 200 e os quatro nulos", paraNulo.status === 200 && quatroNulos(paraNulo.corpo.data), j(paraNulo));
    check("no banco: sem conta", (await maqDb(maqTroca.id))?.bank_account_id === null, j(await maqDb(maqTroca.id)));

    // As maquininhas que já existiam estão todas sem conta e já têm forma ligada.
    const maqAntiga = await maquininha("Maq antiga sem conta", null);
    const formaAntiga = await criarForma("Forma da maquininha antiga", { acquirer_id: maqAntiga.id, bank_account_id: A.contaA.id });
    check("(fixture) maquininha sem conta com forma de A ligada", formaAntiga.status === 201 && (await maqDb(maqAntiga.id))?.bank_account_id === null, j(formaAntiga));
    const antigaParaB = await patchMaq(maqAntiga.id, { bank_account_id: A.contaB.id });
    check("sem conta, com forma em A: pôr a conta de B é 409 EMPRESAS_DIFERENTES em bank_account_id", erroDe(antigaParaB, 409, "EMPRESAS_DIFERENTES", "bank_account_id"), j(antigaParaB));
    check("e continua sem conta", (await maqDb(maqAntiga.id))?.bank_account_id === null, j(await maqDb(maqAntiga.id)));
    const antigaParaA = await patchMaq(maqAntiga.id, { bank_account_id: A.contaA.id });
    check("(controle) pôr a conta de A: 200", antigaParaA.status === 200 && comConta(antigaParaA.corpo.data, A.contaA, A.empA), j(antigaParaA));

    console.log("\n5. a adquirente criada sozinha ao ligar uma forma");
    const nova = await criarForma("Forma nova sem maquininha", { bank_account_id: A.contaA.id });
    check("(controle) forma nova sem acquirer_id: 201, com maquininha criada", nova.status === 201 && !!nova.corpo.data?.acquirer_id, j(nova));
    const criada = await maqDb(nova.corpo.data?.acquirer_id);
    check("a maquininha criada nasce com a conta da forma (A)", criada?.bank_account_id === A.contaA.id, j(criada));
    const novaB = await criarForma("Forma nova em B", { bank_account_id: A.contaB.id });
    const criadaB = await maqDb(novaB.corpo.data?.acquirer_id);
    check("e a de uma forma com conta de B nasce com a de B", novaB.status === 201 && criadaB?.bank_account_id === A.contaB.id, j([novaB.status, criadaB]));

    console.log("\n6. a venda no cartão não muda (a conta que vale é a da forma)");
    let seq = 0;
    const vender = async (formaId: string) => {
      const r = await V.venderAction(A.db, A.owner, {
        operation_key: `m294-${stamp}-${(seq += 1)}`,
        establishment_id: A.LA.id,
        customer_id: cf,
        items: [{ emporio_product_id: prod.id, presentation_id: pres.id, quantity: 30 }],
        payments: [{ kind: "forma", payment_method_id: formaId, amount: 300, installments: 3 }],
      });
      if (!r.ok) return { ok: false as const, erro: j(r), parcelas: [] as Dado[], pagamento: null as Dado };
      const parcelas = (await A.db.cardReceivable.findMany({ where: { sale_id: r.data.id }, orderBy: { installment: "asc" } })) as Dado[];
      const pagamento = await A.db.emporioSalePayment.findFirst({ where: { sale_id: r.data.id } });
      return { ok: true as const, erro: "", parcelas, pagamento };
    };
    const resumoDaVenda = (v: Awaited<ReturnType<typeof vender>>) => j([v.erro, v.parcelas.map((p) => [p.bank_account_id, n(p.gross_amount), n(p.net_amount)])]);
    const naConta = (v: Awaited<ReturnType<typeof vender>>, contaId: string) =>
      v.ok && v.parcelas.length === 3 && v.parcelas.every((p) => p.bank_account_id === contaId) && v.pagamento?.bank_account_id === contaId;
    // forma própria: a de cima passa pela recusa de edição, e a venda não depende do resultado dela
    const formaVenda = await criarForma("Forma da venda", { acquirer_id: maqForma.id });
    const v1 = await vender(formaVenda.corpo.data?.id);
    check("(controle) venda 3x pela forma de A, maquininha em A: três parcelas na conta de A", naConta(v1, A.contaA.id), resumoDaVenda(v1));
    check(
      "(controle) 300 brutos e 288 líquidos (taxa 4% em 3x)",
      Math.abs(v1.parcelas.reduce((s, p) => s + n(p.gross_amount), 0) - 300) < 0.005 && Math.abs(v1.parcelas.reduce((s, p) => s + n(p.net_amount), 0) - 288) < 0.005,
      resumoDaVenda(v1),
    );
    const v2 = await vender(igualA2.corpo.data?.id);
    check("(controle) maquininha sugere A, a forma é da conta A2: as parcelas vão para A2 (Q687)", naConta(v2, A.contaA2.id), resumoDaVenda(v2));
    const semContaNaMaq = await criarForma("Forma venda sem conta na maq", { acquirer_id: maqSem.id });
    const v3 = await vender(semContaNaMaq.corpo.data?.id);
    check("(controle) maquininha sem conta: a mesma conta da forma de antes (A)", naConta(v3, A.contaA.id), resumoDaVenda(v3));

    console.log("\n7. papel");
    const vend = await chamar(A.tokVend, rotaMaqs.GET, "GET", null);
    check("(controle) o Vendedor no GET card-acquirers: 403 (Q673)", vend.status === 403 && vend.corpo?.error?.code === "FORBIDDEN", j(vend));
    const vendPatch = await chamar(A.tokVend, rotaMaq.PATCH, "PATCH", maqForma.id, { bank_account_id: A.contaA2.id });
    check("o Vendedor não troca a conta: 403, nada muda", vendPatch.status === 403 && (await maqDb(maqForma.id))?.bank_account_id === A.contaA.id, j(vendPatch));

    console.log("\n8. Histórico");
    const maqHist = await maquininha("Maq do historico", A.contaA);
    const editaHist = await patchMaq(maqHist.id, { bank_account_id: A.contaA2.id });
    const linhas = (await A.db.emporioAuditLog.findMany({ where: { action: "cartao.adquirente.editar", target_id: maqHist.id } })) as Dado[];
    check("o PATCH da conta: 200 e uma linha cartao.adquirente.editar", editaHist.status === 200 && linhas.length === 1, j([editaHist.status, linhas.length]));
    const dif = j(linhas[0]?.changes ?? null);
    check("a conta nova aparece nas diferenças (nome ou id)", dif.includes(A.contaA2.name) || dif.includes(A.contaA2.id), dif);

    console.log("\n9. a saída: maquininha e forma mudam de empresa");
    const x = await maquininha("Maq que muda de empresa", A.contaA);
    const criadaF = await criarForma("Forma que muda de empresa", { acquirer_id: x.id });
    const idF = criadaF.corpo.data?.id as string;
    check("(fixture) forma F e maquininha X na empresa A", criadaF.status === 201, j(criadaF));
    const formaF = () => A.db.emporioPaymentMethod.findFirst({ where: { id: idF } }) as Promise<Dado>;
    const editarF = () => chamar(A.tok, rotaForma.PATCH, "PATCH", idF, entrada("Forma que muda de empresa", { acquirer_id: x.id, bank_account_id: A.contaB.id }));
    const veio = (r: Resp) => `${r.status} ${j(r.corpo.error ?? r.corpo.data)}`;
    const a = await editarF();
    check("(a) F para a conta de B, com X em A: 409 em acquirer_id", erroDe(a, 409, "EMPRESAS_DIFERENTES", "acquirer_id"), veio(a));
    const b = await patchMaq(x.id, { bank_account_id: A.contaB.id });
    check("(b) X para a conta de B, com F em A: 409 em bank_account_id", erroDe(b, 409, "EMPRESAS_DIFERENTES", "bank_account_id"), veio(b));
    const c = await patchMaq(x.id, { bank_account_id: null });
    check("(c) tirar a conta de X, mesmo com F ligada: 200, sem conta", c.status === 200 && quatroNulos(c.corpo.data) && (await maqDb(x.id))?.bank_account_id === null, veio(c));
    const d = await editarF();
    check("(d) agora F vai para a conta de B: 200", d.status === 200 && (await formaF())?.bank_account_id === A.contaB.id, veio(d));
    const e = await patchMaq(x.id, { bank_account_id: A.contaB.id });
    check("(e) X recebe a conta de B: 200", e.status === 200 && comConta(e.corpo.data, A.contaB, A.empB), veio(e));
    const fimX = await maqDb(x.id);
    const fimF = await formaF();
    check("(f) no fim, X e F estão na empresa B, e F segue ligada a X", fimX?.bank_account_id === A.contaB.id && fimF?.bank_account_id === A.contaB.id && fimF.acquirer_id === x.id && fimF.enabled === true, j([fimX?.bank_account_id, fimF]));

    console.log("\n10. reativar uma forma não separa a maquininha da empresa dela");
    const rotaArquivar = (await import("@/app/api/v1/emporio/payment-methods/[id]/archive/route")) as Dado;
    const rotaReativar = (await import("@/app/api/v1/emporio/payment-methods/[id]/unarchive/route")) as Dado;
    const resposta = (r: Resp) => `${r.status} ${j(r.corpo.error ?? r.corpo.data)}`;
    const arquivar = (id: string) => chamar(A.tok, rotaArquivar.POST, "POST", id);
    const reativar = (id: string) => chamar(A.tok, rotaReativar.POST, "POST", id);
    const formaPorId = (id: string) => A.db.emporioPaymentMethod.findFirst({ where: { id } }) as Promise<Dado>;
    const reativacoes = (id: string) => A.db.emporioAuditLog.count({ where: { action: "forma.reativar", target_id: id } }) as Promise<number>;
    /** Forma na conta de A, ligada a `maq`, já arquivada. */
    const formaArquivada = async (nome: string, sobre: Dado) => {
      const r = await criarForma(nome, sobre);
      const id = r.corpo.data?.id as string;
      const arq = id ? await arquivar(id) : r;
      check(`(fixture) ${nome}: criada e arquivada`, r.status === 201 && arq.status === 200 && !!(await formaPorId(id))?.archived_at, `${resposta(r)} | ${resposta(arq)}`);
      return id;
    };

    const maqR = await maquininha("Maq do reativar", A.contaA);
    const idR = await formaArquivada("Forma que fica para tras", { acquirer_id: maqR.id });
    const mudou = await patchMaq(maqR.id, { bank_account_id: A.contaB.id });
    check("(fixture) com a forma arquivada, X vai para a conta de B: 200", mudou.status === 200 && (await maqDb(maqR.id))?.bank_account_id === A.contaB.id, resposta(mudou));
    const antesDeReativar = await reativacoes(idR);
    const volta = await reativar(idR);
    check("reativar F: 409 EMPRESAS_DIFERENTES", volta.status === 409 && volta.corpo?.error?.code === "EMPRESAS_DIFERENTES", resposta(volta));
    check("sem field", volta.status === 409 && !volta.corpo?.error?.field, resposta(volta));
    check(
      "com a frase da reativação",
      volta.corpo?.error?.message === `A maquininha ${maqR.name} hoje recebe em outra empresa. Para reativar esta forma, deixe a maquininha sem conta, ou crie uma forma nova com uma conta da mesma empresa.`,
      j(volta.corpo?.error?.message),
    );
    check("F continua arquivada no banco", !!(await formaPorId(idR))?.archived_at, j(await formaPorId(idR)));
    check("e não há registro novo de forma.reativar no Histórico", (await reativacoes(idR)) === antesDeReativar, j([antesDeReativar, await reativacoes(idR)]));
    const solta = await patchMaq(maqR.id, { bank_account_id: null });
    const agora = await reativar(idR);
    check("(a) com a maquininha sem conta, reativar F passa", solta.status === 200 && agora.status === 200 && (await formaPorId(idR))?.archived_at === null, `${resposta(solta)} | ${resposta(agora)}`);

    const idS = await formaArquivada("Forma sem maquininha", { kind: "outro", installments_enabled: false, fees: [{ installments: 1, fee_pct: 0, fee_fixed: 0 }] });
    // Pela tela toda forma nasce com maquininha: a sem maquininha é montada direto no banco.
    await A.db.emporioPaymentMethod.update({ where: { id: idS }, data: { acquirer_id: null } });
    check("(fixture) essa forma não tem maquininha",(await formaPorId(idS))?.acquirer_id === null, j(await formaPorId(idS)));
    const voltaS = await reativar(idS);
    check("(b) forma sem maquininha reativa como antes", voltaS.status === 200 && (await formaPorId(idS))?.archived_at === null, resposta(voltaS));

    const maqIgual = await maquininha("Maq mesma empresa no reativar", A.contaA2);
    const idI = await formaArquivada("Forma da mesma empresa arquivada", { acquirer_id: maqIgual.id });
    const voltaI = await reativar(idI);
    check("(c) forma da mesma empresa da maquininha reativa como antes", voltaI.status === 200 && (await formaPorId(idI))?.archived_at === null, resposta(voltaI));

    console.log("\n11. mudar a empresa de uma conta não separa a maquininha das formas");
    const rotaConta = (await import("@/app/api/v1/emporio/bank-accounts/[id]/route")) as Dado;
    let cenaSeq = 0;
    /** Contas novas por cena: A1 é a da forma, A2 a da maquininha. Sem movimento, a guarda de período não entra. */
    const cena = async (rotulo: string, opcoes: { mesmaConta?: boolean; semContaNaMaq?: boolean; arquivada?: boolean } = {}) => {
      const k = (cenaSeq += 1);
      const nova = (nome: string) =>
        prisma.bankAccount.create({ data: { tenant_id: A.t.id, company_id: A.empA.id, name: `${nome} cena ${k} M294`, bank: "Banco M294" } }) as Promise<Dado>;
      const a1 = await nova("A1");
      const a2 = opcoes.mesmaConta ? a1 : await nova("A2");
      const maq = await maquininha(`Maq cena ${k}`, opcoes.semContaNaMaq ? null : a2);
      const r = await criarForma(`Forma cena ${k}`, { acquirer_id: maq.id, bank_account_id: a1.id });
      const formaId = r.corpo.data?.id as string;
      let montou = r.status === 201 && (await formaPorId(formaId))?.acquirer_id === maq.id;
      if (opcoes.arquivada && montou) montou = (await arquivar(formaId)).status === 200;
      check(`(fixture) ${rotulo}: montada`, montou, resposta(r));
      return { a1, a2, maq };
    };
    const mudarEmpresa = (conta: Dado) => chamar(A.tok, rotaConta.PATCH, "PATCH", conta.id, { company_id: A.empB.id });
    const empresaDaConta = async (conta: Dado) => ((await A.db.bankAccount.findFirst({ where: { id: conta.id } })) as Dado)?.company_id;
    const recusa = async (rotulo: string, maq: Dado, conta: Dado) => {
      const r = await mudarEmpresa(conta);
      check(`${rotulo}: 409 EMPRESAS_DIFERENTES em company_id`, erroDe(r, 409, "EMPRESAS_DIFERENTES", "company_id"), resposta(r));
      check(
        `${rotulo}: a frase`,
        r.corpo?.error?.message === `A mudança deixaria a maquininha ${maq.name} e as formas dela em empresas diferentes. Deixe a maquininha sem conta antes de mudar a empresa desta conta.`,
        j(r.corpo?.error?.message),
      );
      check(`${rotulo}: a conta não mudou no banco`, (await empresaDaConta(conta)) === A.empA.id, j(await empresaDaConta(conta)));
    };
    const passa = async (rotulo: string, conta: Dado) => {
      const r = await mudarEmpresa(conta);
      check(`${rotulo}: 200 e a conta vai para B`, r.status === 200 && (await empresaDaConta(conta)) === A.empB.id, resposta(r));
    };

    const s1 = await cena("conta da maquininha");
    await recusa("mudar a conta da maquininha (A2)", s1.maq, s1.a2);
    const s2 = await cena("conta da forma");
    await recusa("mudar a conta da forma (A1)", s2.maq, s2.a1);
    const s3 = await cena("mesma conta", { mesmaConta: true });
    await passa("(a) maquininha e forma na mesma conta", s3.a1);
    const s4 = await cena("forma arquivada, conta da maquininha", { arquivada: true });
    await passa("(b) forma arquivada, muda a conta da maquininha", s4.a2);
    const s5 = await cena("forma arquivada, conta da forma", { arquivada: true });
    await passa("(b) forma arquivada, muda a conta da forma", s5.a1);
    const s6 = await cena("maquininha sem conta", { semContaNaMaq: true });
    await passa("(c) maquininha sem conta, muda a conta da forma", s6.a1);
    await cena("vizinha com maquininha ligada");
    const livreDeTudo = (await prisma.bankAccount.create({ data: { tenant_id: A.t.id, company_id: A.empA.id, name: "Conta sem uso M294", bank: "Banco M294" } })) as Dado;
    await passa("(d) conta que nenhuma maquininha nem forma usa", livreDeTudo);
  } finally {
    for (const id of tenantIds) {
      try {
        const onde = { where: { tenant_id: id } };
        await prisma.cashMovement.deleteMany(onde);
        await prisma.cashCount.deleteMany(onde);
        await prisma.cardReceivable.deleteMany(onde);
        await prisma.stockMovement.deleteMany(onde);
        await prisma.emporioSalePayment.deleteMany(onde);
        await prisma.emporioSaleItem.deleteMany(onde);
        await prisma.emporioSale.deleteMany(onde);
        await prisma.cardFeeRate.deleteMany(onde);
        await prisma.emporioPaymentMethod.deleteMany(onde);
        await prisma.cardAcquirer.deleteMany(onde);
        await prisma.financialEntry.deleteMany(onde);
        await prisma.presentationPrice.deleteMany(onde);
        await prisma.productPresentation.deleteMany(onde);
        await prisma.userEstablishment.deleteMany(onde);
        await prisma.emporioProduct.deleteMany(onde);
        await prisma.product.deleteMany(onde);
        await prisma.establishment.deleteMany(onde);
        await prisma.bankAccount.deleteMany(onde);
        await prisma.emporioCustomer.deleteMany(onde);
        await prisma.productCategory.deleteMany(onde);
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        check("limpeza: o tenant apaga", false, String(e).slice(-300));
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M294 verde" : `\n❌ M294: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
