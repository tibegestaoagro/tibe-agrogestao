import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M295: Módulo 39 (Empório), decisões de 31/12, item C3 (Q688): a cópia sem assinatura é trocada pelo XML original.
 * Roda: `npm run test:m295` (precisa do `openssl` no PATH e do Redis local: gera a PKI de teste na hora).
 *
 * Escrita da spec (2026-12-31-emporio-decisoes-31-12-design.md) e do plano C, sem ler a implementação.
 *
 * 1 nota pendente; 2 nota lançada; 3 descartada; 4 original diferente; 5 repetidas; 6 nota digitada;
 * 7 dois envios ao mesmo tempo; 8 mês fechado; 9 Histórico; 10 papel.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeRemontadaXml, montarNfeXml, type ItemDeTeste, type OpcoesNfe } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M295: Módulo 39 (Empório), Q688: a troca da cópia pelo XML original\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const EMIT = cnpjDeTeste("11229500");
const OUTRA = cnpjDeTeste("99889500");
const DEST = cnpjDeTeste("55669500");
const DEST_FECHADO = cnpjDeTeste("55669511");
const FRASE_DIFERENTE = "O XML original não bate com a cópia guardada. A nota não foi trocada.";
/** Os campos que a troca pode mexer (D6); todo o resto da nota fica como estava. */
const DO_XML = ["origin", "xml", "sha256", "file_name", "signature_official", "signature_issuer", "signature_accepted_by_id", "updated_at"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown): string => JSON.stringify(x) ?? "undefined";
const erroDe = (r: Resp, status: number, code: string, field?: string) =>
  r.status === status && r.corpo?.error?.code === code && (field === undefined || r.corpo?.error?.field === field);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function chamar(tok: string, corpo: unknown): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await import("@/app/api/v1/emporio/received-invoices/route");
  const req = new Request("http://localhost/api/v1/emporio/received-invoices", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req));
  return { status: res.status, corpo: await res.json().catch(() => ({})) };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const E = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const notas = await import("@/lib/actions/emporio-notas");
  const digitadas = await import("@/app/api/v1/emporio/received-invoices/manual/route");
  const Fech = (await import("@/lib/actions/emporio-fechamentos")) as Dado;
  const { withBearer } = await import("./_escopo-de-requisicao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const userIds: string[] = [];
  const hoje = dia(hojeEmBrasilia());
  const [anoHoje, mesHoje] = hojeEmBrasilia().split("-").map(Number);
  const mesPassado = mesHoje === 1 ? `${anoHoje - 1}-12` : `${anoHoje}-${String(mesHoje - 1).padStart(2, "0")}`;

  try {
    instalarPkiDeTeste(pki);
    const hash = await bcrypt.hash(SENHA, 4);
    const t = await prisma.tenant.create({
      data: { name: `M295 ${stamp}`, document: `M295${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M295", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M295", company_id: empresa.id } });
    const empresaF = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa Fechada M295", document: DEST_FECHADO } });
    const lojaF = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Fechada M295", company_id: empresaF.id } });

    const mkUser = async (nome: string, emporioRole?: "vendedor") => {
      const u = await prisma.user.create({
        data: {
          tenant_id: t.id, name: `M295 ${nome}`, email: `m295-${nome}-${stamp}@teste.local`, password_hash: hash,
          role: emporioRole ? "OPERADOR" : "OWNER", ...(emporioRole ? { emporio_role: emporioRole } : {}),
        },
      });
      userIds.push(u.id);
      return u;
    };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const dono = await mkUser("dono");
    const vendedor = await mkUser("vend", "vendedor");
    const tk = { dono: await token(dono.email), vend: await token(vendedor.email) };
    const ator = { id: dono.id as string, role: dono.role as Dado };
    const zerarLimites = async () => {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    };

    const ITENS = [
      { codigo: "C-1", cfop: "5102", valor: 10000 },
      { codigo: "C-2", cfop: "5102", valor: 2550, quantidade: "3.0000", valor_unitario: "8.5000" },
      { codigo: "C-3", cfop: "5102", valor: 1000 },
    ];
    const base = (numero: number, over: Partial<OpcoesNfe> = {}): OpcoesNfe => ({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M295 Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens: ITENS,
      duplicatas: [
        { numero: "001", vencimento: "2027-01-10", valor: 6775 },
        { numero: "002", vencimento: "2027-02-10", valor: 6775 },
      ],
      ...over,
    });
    const assinada = (numero: number, over: Partial<OpcoesNfe> = {}) => montarNfeXml({ ...base(numero, over), assinar: assinarCom(pki.emitente) });
    const remontada = (numero: number, over: Partial<OpcoesNfe> = {}) => montarNfeRemontadaXml(base(numero, over));

    const enviar = async (xml: string, file_name: string, extra: Dado = {}, tok = tk.dono) => {
      await zerarLimites();
      return chamar(tok, { file_name, content: xml, ...extra });
    };
    const copia = async (numero: number, over: Partial<OpcoesNfe> = {}) => {
      const r = await enviar(remontada(numero, over).xml, "copia.xml", { aceitar_sem_assinatura: true });
      if (r.status !== 201) throw new Error(`cópia ${numero}: ${j(r)}`);
      return r.corpo.data as Dado;
    };
    const original = (numero: number, over: Partial<OpcoesNfe> = {}, tok = tk.dono) => enviar(assinada(numero, over).xml, "original.xml", {}, tok);

    const linha = (id: string) => P.emporioReceivedInvoice.findFirst({ where: { id } }) as Promise<Dado>;
    const semDoXml = (l: Dado) => j(Object.fromEntries(Object.entries(l).filter(([k]) => !DO_XML.includes(k))));
    const porId = (l: Dado[]) => [...l].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const filhos = async (id: string) => ({
      itens: porId(await P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: id } })),
      parcelas: porId(await P.emporioReceivedInvoiceInstallment.findMany({ where: { invoice_id: id } })),
    });
    /** Tudo o que o Lançar gerou: compra, itens, estoque, ligação e conta a pagar. */
    const efeitos = async (id: string) => {
      const l = await linha(id);
      const ligacoes = porId(await P.emporioReceivedInvoiceEntry.findMany({ where: { invoice_id: id } }));
      return {
        compra: l.purchase_id ? await P.emporioPurchase.findFirst({ where: { id: l.purchase_id } }) : null,
        itensDaCompra: l.purchase_id ? porId(await P.emporioPurchaseItem.findMany({ where: { purchase_id: l.purchase_id } })) : [],
        estoque: l.purchase_id ? porId(await P.stockMovement.findMany({ where: { purchase_id: l.purchase_id } })) : [],
        ligacoes,
        contas: porId(await P.financialEntry.findMany({ where: { id: { in: ligacoes.map((x: Dado) => x.financial_entry_id) } } })),
      };
    };
    const retrato = async (id: string) => ({ nota: await linha(id), filhos: await filhos(id), efeitos: await efeitos(id) });
    const conferirTroca = async (rotulo: string, id: string, antes: Awaited<ReturnType<typeof retrato>>, r: Resp, xml: string, status: string) => {
      const depois = await retrato(id);
      check(`${rotulo}: 200 com replaced_original true e a mesma nota`, r.status === 200 && r.corpo.data?.replaced_original === true && r.corpo.data?.id === id, j([r.status, r.corpo.error ?? r.corpo.data?.replaced_original]));
      const l = depois.nota;
      check(`${rotulo}: no banco, origin xml_assinado e assinatura oficial`, l.origin === "xml_assinado" && l.signature_official === true, j([l.origin, l.signature_official]));
      check(`${rotulo}: xml, sha256 e file_name são os do original`, l.xml === xml && /^[0-9a-f]{64}$/.test(l.sha256 ?? "") && l.sha256 !== antes.nota.sha256 && l.file_name === "original.xml", j([l.sha256, antes.nota.sha256, l.file_name]));
      check(`${rotulo}: sem emissor nem quem aceitou (assinatura oficial)`, l.origin === "xml_assinado" && l.signature_accepted_by_id === null && l.signature_issuer === null, j([l.signature_accepted_by_id, l.signature_issuer]));
      // Os três abaixo valem "depois da troca": sem ela, passariam por não ter acontecido nada.
      const trocou = l.origin === "xml_assinado";
      check(`${rotulo}: trocou, e o status continua ${status}`, trocou && l.status === status, j([l.origin, l.status]));
      check(`${rotulo}: trocou, e o resto da nota é igual (inclusive a anotação)`, trocou && semDoXml(l) === semDoXml(antes.nota), j([antes.nota, l]).slice(0, 600));
      check(`${rotulo}: trocou, e itens e parcelas são os mesmos ids e valores`, trocou && j(depois.filhos) === j(antes.filhos), j(depois.filhos).slice(0, 400));
      check(`${rotulo}: trocou, e compra, estoque e conta a pagar são idênticos`, trocou && j(depois.efeitos) === j(antes.efeitos), j(depois.efeitos).slice(0, 400));
    };

    // ------------------------------------------------------------------ produtos para o Lançar
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M295" } });
    const produtos: string[] = [];
    for (const nome of ["Produto 1 M295", "Produto 2 M295", "Produto 3 M295"]) {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!r.ok) throw new Error(`produto: ${j(r)}`);
      produtos.push(r.data.id);
    }
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const contaF = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresaF.id, name: "Conta M295", bank: "Banco M295" } });
    /** `aVista`: o 3º item vira despesa e a nota é paga no dia, o que a guarda do mês fechado barra. */
    const lancar = async (id: string, lojaId: string, comprado: Date, aVista = false) =>
      (await notas.lancarNotaAction(db, ator, id, {
        establishment_id: lojaId, purchased_at: comprado, received: true, cost_center_id: centro,
        items: produtos.map((p, i) =>
          aVista && i === 2 ? { item_number: 3, destination: "despesa" } : { item_number: i + 1, destination: "mercadoria", emporio_product_id: p },
        ),
        payment: aVista ? { kind: "a_vista", paid_from: { bank_account_id: contaF.id } } : { kind: "parcelas", installments: [{ due_date: dia("2027-03-10"), amount: 135.5 }] },
        confirmar_saldo_negativo: true,
      } as Dado)) as Dado;

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. nota pendente");
    const p = await copia(9501);
    await P.emporioReceivedInvoice.update({ where: { id: p.id }, data: { notes: "Anotação inventada M295" } });
    const antesP = await retrato(p.id);
    check("(fixture) a cópia entrou pendente, sem assinatura, com 3 itens e 2 parcelas", antesP.nota.origin === "xml_sem_assinatura" && antesP.nota.status === "pendente" && antesP.filhos.itens.length === 3 && antesP.filhos.parcelas.length === 2, j(antesP.nota.origin));
    const rP = await original(9501);
    await conferirTroca("pendente", p.id, antesP, rP, assinada(9501).xml, "pendente");
    check("não nasceu segunda nota", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 9501 } })) === 1);

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. nota lançada");
    const l = await copia(9502);
    const lanc = await lancar(l.id, loja.id, hoje);
    check("(fixture) a cópia lança", lanc.ok === true, j(lanc).slice(0, 300));
    const antesL = await retrato(l.id);
    check("(fixture) há compra, 3 movimentos de estoque e 1 conta a pagar", !!antesL.efeitos.compra && antesL.efeitos.estoque.length === 3 && antesL.efeitos.contas.length === 1, j([antesL.efeitos.estoque.length, antesL.efeitos.contas.length]));
    const rL = await original(9502);
    await conferirTroca("lançada", l.id, antesL, rL, assinada(9502).xml, "lancada");

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. nota descartada");
    const d = await copia(9503);
    const desc = (await notas.descartarNotaAction(db, ator, d.id, { reason: "teste" })) as Dado;
    check("(fixture) a cópia descarta", desc.ok === true, j(desc).slice(0, 300));
    const antesD = await retrato(d.id);
    const rD = await original(9503);
    await conferirTroca("descartada", d.id, antesD, rD, assinada(9503).xml, "descartada");

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. original diferente da cópia");
    /** `unico`: a fixture só muda esse campo, então a lista é ele e mais nada (sem ele na comparação, a troca passaria). */
    const diferente = async (rotulo: string, numero: number, xml: string, diferenca: RegExp, unico?: string) => {
      const c = await copia(numero);
      const antes = await retrato(c.id);
      const r = await enviar(xml, "original.xml");
      check(`${rotulo}: 409 NFE_ORIGINAL_DIFERENTE em file`, erroDe(r, 409, "NFE_ORIGINAL_DIFERENTE", "file"), j(r.corpo));
      check(`${rotulo}: a frase`, r.corpo.error?.message === FRASE_DIFERENTE, j(r.corpo.error?.message));
      check(`${rotulo}: details.id é o da nota`, r.corpo.error?.details?.id === c.id, j(r.corpo.error?.details));
      const difs = r.corpo.error?.details?.differences;
      check(`${rotulo}: details.differences cita o que difere`, Array.isArray(difs) && difs.some((x: unknown) => diferenca.test(String(x))), j(difs));
      check(`${rotulo}: nada mudou no banco`, j(await retrato(c.id)) === j(antes));
      if (unico) check(`${rotulo}: e só ${unico} difere`, j(difs) === j([unico]), j(difs));
    };
    const itensCom = (mudanca: Partial<ItemDeTeste>)=> [ITENS[0], ITENS[1], { ...ITENS[2], ...mudanca }];
    // O terceiro item: índice 2 ou número 3, o plano não diz a base.
    await diferente("valor do 3º item", 9504, assinada(9504, { itens: itensCom({ valor: 1100 }), duplicatas: [{ numero: "001", vencimento: "2027-01-10", valor: 13650 }] }).xml, /items\[[23]\]\.amount/);
    await diferente("só o CFOP do 3º item", 9505, assinada(9505, { itens: itensCom({ cfop: "6102" }) }).xml, /items\[[23]\]\.cfop/);
    await diferente("só o protocolo", 9506, assinada(9506).xml.replace("<nProt>135260000000001</nProt>", "<nProt>135260000000999</nProt>"), /^protocol$/, "protocol");
    // Mesmo mês, então a chave é a mesma: muda um minuto da emissão.
    await diferente("só a data de emissão", 9521, assinada(9521, { dhEmi: "2026-11-10T10:31:00-03:00" }).xml, /^issued_at$/, "issued_at");
    await diferente("só a quantidade do 3º item", 9522, assinada(9522, { itens: itensCom({ quantidade: "2.0000" }) }).xml, /^items\[3\]\.quantity$/, "items[3].quantity");
    // Um item a menos muda os totais junto: o que se exige é o nome `items`.
    await diferente("um item a menos", 9523, assinada(9523, { itens: [ITENS[0], ITENS[1]], duplicatas: [{ numero: "001", vencimento: "2027-01-10", valor: 12550 }] }).xml, /^items$/);
    // O juiz desfez estas comparações e a suíte ficou verde: cada caso muda um campo só.
    await diferente("só o destinatário (outra empresa da conta)", 9524, assinada(9524, { destinatario: { cnpj: DEST_FECHADO } }).xml, /^recipient_document$/, "recipient_document");
    // Só o vFrete do total: os itens e o vNF ficam como na cópia.
    const comFrete = montarNfeXml(base(9525)).xml.replace("<vFrete>0.00</vFrete>", "<vFrete>7.00</vFrete>");
    await diferente("só o frete do total, sem mexer em item", 9525, assinarCom(pki.emitente)(comFrete), /^totals\.freight$/, "totals.freight");
    await diferente("só a unidade do 3º item", 9526, assinada(9526, { itens: itensCom({ unidade: "CX" }) }).xml, /^items\[3\]\.unit$/, "items[3].unit");
    await diferente("só o código do fornecedor do 3º item", 9527, assinada(9527, { itens: itensCom({ codigo: "C-9" }) }).xml, /^items\[3\]\.supplier_code$/, "items[3].supplier_code");

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. o que continua NFE_REPETIDA");
    const depoisDaTroca = async (r: Resp) => erroDe(r, 409, "NFE_REPETIDA", "file") && (await linha(p.id)).origin === "xml_assinado";
    const rCopia = await enviar(remontada(9501).xml, "copia.xml", { aceitar_sem_assinatura: true });
    check("a cópia de novo, sobre a original já trocada: 409 NFE_REPETIDA", await depoisDaTroca(rCopia), j([rCopia.corpo, (await linha(p.id)).origin]));
    const rOrig = await original(9501);
    check("a original de novo: 409 NFE_REPETIDA", await depoisDaTroca(rOrig), j([rOrig.corpo, (await linha(p.id)).origin]));
    const normal = await original(9507);
    const normalDeNovo = await original(9507);
    check("(controle) original sobre original importada direto: 409 NFE_REPETIDA", normal.status === 201 && erroDe(normalDeNovo, 409, "NFE_REPETIDA", "file"), j([normal.status, normalDeNovo.corpo]));
    check("(controle) a resposta da importação comum não diz replaced_original true", normal.corpo.data?.replaced_original !== true);

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. XML assinado sobre nota digitada");
    const reqDig = new Request("http://localhost/api/v1/emporio/received-invoices/manual", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: j({
        access_key: assinada(9508).chave, company_id: empresa.id, supplier_name: "Fornecedor Ficticio M295 Ltda", issued_on: "2026-11-10",
        items: [{ description: "Item inventado", cfop: "5102", unit: "UN", quantity: 1, unit_price: 135.5, amount: 135.5 }],
      }),
    });
    await zerarLimites();
    const rDig = await withBearer(tk.dono, (): Promise<Response> => digitadas.POST(reqDig));
    const idDig = ((await rDig.json()) as Dado)?.data?.id as string;
    check("(fixture) a digitada entra", rDig.status === 201, String(rDig.status));
    const sobreDig = await original(9508);
    check("(controle) XML assinado sobre digitada da mesma chave: 409 NFE_REPETIDA", erroDe(sobreDig, 409, "NFE_REPETIDA", "file") && sobreDig.corpo.error.details?.id === idDig, j(sobreDig.corpo));
    check("(controle) e a digitada continua digitada", (await linha(idDig)).origin === "digitada");

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. dois envios da original ao mesmo tempo");
    const c = await copia(9509);
    await zerarLimites();
    const xmlC = assinada(9509).xml;
    const juntos = await Promise.all([chamar(tk.dono, { file_name: "a.xml", content: xmlC }), chamar(tk.dono, { file_name: "b.xml", content: xmlC })]);
    const status = juntos.map((x) => x.status).sort().join();
    const perdedor = juntos.find((x) => x.status !== 200);
    check("um 200 e um 409 NFE_REPETIDA", status === "200,409" && perdedor?.corpo?.error?.code === "NFE_REPETIDA", j(juntos.map((x) => [x.status, x.corpo?.error?.code])));
    const linhasC = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "nota.trocar_xml", target_id: c.id } });
    check("uma linha nota.trocar_xml só", linhasC === 1, String(linhasC));

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. nota lançada em mês que foi fechado depois");
    const doMesPassado = { destinatario: { cnpj: DEST_FECHADO }, dhEmi: `${mesPassado}-10T10:30:00-03:00` };
    const f = await copia(9510, doMesPassado);
    const lancF = await lancar(f.id, lojaF.id, dia(`${mesPassado}-15`), true);
    check("(fixture) a cópia lança no mês passado", lancF.ok === true, j(lancF).slice(0, 300));
    const fe = (await Fech.fecharMesEconomicoAction(db, ator, { company_id: empresaF.id, month: mesPassado })) as Dado;
    const ff = (await Fech.fecharMesFinanceiroAction(db, ator, { company_id: empresaF.id, month: mesPassado })) as Dado;
    check("(fixture) o mês passado fecha (resultado e financeiro)", fe.ok === true && ff.ok === true, j([fe, ff]).slice(0, 400));
    const antesF = await retrato(f.id);
    const rF = await original(9510, doMesPassado);
    await conferirTroca("mês fechado", f.id, antesF, rF, assinada(9510, doMesPassado).xml, "lancada");
    const outraF = await copia(9512, doMesPassado);
    const barrado = await lancar(outraF.id, lojaF.id, dia(`${mesPassado}-15`), true);
    check("(controle) o mês está mesmo fechado: lançar outra nota nele é recusado", barrado.ok === false && barrado.code === "PERIODO_FECHADO", j(barrado).slice(0, 300));

    // 9 -------------------------------------------------------------------------------------------------------
    console.log("\n9. Histórico");
    const hist = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "nota.trocar_xml", target_id: p.id } })) as Dado[];
    check("uma linha nota.trocar_xml na nota pendente trocada", hist.length === 1, String(hist.length));
    const texto = j(hist[0] ?? null);
    const novo = (await linha(p.id)).sha256 as string;
    const velho = antesP.nota.sha256 as string;
    check("a linha leva o sha256 de antes e o de depois, diferentes", velho !== novo && texto.includes(velho) && texto.includes(novo), texto);
    check("quem trocou é quem enviou", hist[0]?.user_id === dono.id, String(hist[0]?.user_id));

    // 10 ------------------------------------------------------------------------------------------------------
    console.log("\n10. papel sem notas");
    const v = await copia(9511);
    const antesV = await retrato(v.id);
    const rV = await original(9511, {}, tk.vend);
    check("(controle) o vendedor enviando a original: 403 FORBIDDEN", erroDe(rV, 403, "FORBIDDEN"), j(rV.corpo));
    check("(controle) e nada mudou", j(await retrato(v.id)) === j(antesV));
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
    try {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    } catch {
      // Redis fora: o limite expira sozinho
    }
    for (const id of tenantIds) {
      try {
        // FKs NoAction: vínculos, ligações e notas antes de compra, conta e produto
        await prisma.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 300));
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M295 verde" : `\n❌ M295: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
