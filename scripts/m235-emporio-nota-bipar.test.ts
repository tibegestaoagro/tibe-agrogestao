import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M235: Módulo 39 (Empório), Onda B3: bipar a chave da nota acha a nota (escritório) e a compra (loja).
 * Roda: `npm run test:m235` (precisa do `openssl` e do Redis local).
 *
 * 1 normalizarChave; 2 chave inválida; 3 Notas recebidas (quem pode e o que acha); 4 Compras (cada situação da nota);
 * 5 papéis em Compras; 6 loja de outra; 7 isolamento entre contas; 8 depois do receber; 9 as duas rotas;
 * 10 a busca só lê (nenhum Histórico novo, nenhuma mudança).
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M235: Módulo 39 (Empório), Onda B3: bipar a chave da nota\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223377");
const OUTRA = cnpjDeTeste("99887733");
const DEST = cnpjDeTeste("55667733");
const FORNECEDOR = "Fornecedor Ficticio M235 Ltda";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const E = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const notas = await import("@/lib/actions/emporio-notas");
  const compras = await import("@/lib/actions/emporio-compras");
  const { normalizarChave } = await import("@/lib/emporio/nfe/chave");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M235 ${rotulo} ${stamp}`, document: `M235${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M235 ${rotulo}`, document: DEST } });
      return { t, db, empresa };
    };
    const mkUser = async (tenantId: string, nome: string, emporioRole?: string, role: "OWNER" | "OPERADOR" = "OPERADOR") => {
      const u = await prisma.user.create({
        data: { tenant_id: tenantId, name: `M235 ${nome}`, email: `m235-${nome}-${stamp}@teste.local`, password_hash: "sem-senha", role, ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}) },
      });
      usuarios.push(u.id);
      await resetLoginRateLimit("emporio-nfe", u.id);
      return { id: u.id as string, role: u.role as Dado };
    };

    // O tenant A: duas lojas (a da compra e outra, da mesma empresa), cinco papéis.
    const A = await mkTenant("a");
    const { t, db, empresa } = A;
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M235", company_id: empresa.id } });
    const lojaOutra = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja outra M235", company_id: empresa.id } });
    const dono = await mkUser(t.id, "dono", undefined, "OWNER");
    const financeiro = await mkUser(t.id, "fin", "financeiro");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    const vendedorOutra = await mkUser(t.id, "vendoutra", "vendedor");
    const caixaU = await mkUser(t.id, "caixa", "caixa");
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedor.id, establishment_id: loja.id } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedorOutra.id, establishment_id: lojaOutra.id } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: caixaU.id, establishment_id: loja.id } });
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M235" } });
    const rp = (await cat.criarProdutoEmporioAction(db, dono, { name: "Produto A M235", category_id: categoria.id, base_unit: "unidade" })) as Dado;
    if (!rp.ok) throw new Error(`produto: ${j(rp)}`);
    const pA = rp.data.id as string;

    // A mesma chave em outra conta (B) e uma conta sem nota nenhuma (C).
    const B = await mkTenant("b");
    const donoB = await mkUser(B.t.id, "donob", undefined, "OWNER");
    const C = await mkTenant("c");
    const donoC = await mkUser(C.t.id, "donoc", undefined, "OWNER");

    let seq = 6000;
    const xmlDe = (numero: number, itens: ItemDeTeste[]) =>
      montarNfeXml({
        emitente: { cnpj: EMIT, nome: FORNECEDOR, ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens,
        assinar: assinarCom(pki.emitente),
      });
    const importarEm = async (dbX: Dado, ator: Dado, numero: number, itens: ItemDeTeste[]) => {
      const r = (await notas.importarNotaAction(dbX, ator, { file_name: `n${numero}.xml`, content: xmlDe(numero, itens).xml })) as Dado;
      if (!r.ok) throw new Error(`importar ${numero}: ${j(r)}`);
      return r.data as Dado;
    };
    const importar = (itens: ItemDeTeste[], numero = ++seq) => importarEm(db, dono, numero, itens);
    const lancar = async (nota: Dado, items: Dado[], over: Dado = {}) =>
      (await notas.lancarNotaAction(db, dono, nota.id, { establishment_id: loja.id, purchased_at: hoje, received: false, items, ...over })) as Dado;

    // Tenant A: pendente (1234,56), mercadoria (77,77, compra pendente), despesa, descartada.
    const nPend = await importar([{ codigo: "P-1", cfop: "1102", valor: 123456 }]);
    const nMerc = await importar([{ codigo: "P-2", cfop: "1102", valor: 7777 }]);
    const lMerc = await lancar(nMerc, [{ item_number: 1, destination: "mercadoria", emporio_product_id: pA }], { payment: { kind: "parcelas", installments: [{ due_date: dia("2027-01-10"), amount: 77.77 }] } });
    if (!lMerc.ok) throw new Error(`lançar mercadoria: ${j(lMerc)}`);
    const compraId = lMerc.data.launch.purchase.id as string;
    const nDesp = await importar([{ codigo: "P-3", cfop: "1653", valor: 3333 }]);
    const lDesp = await lancar(nDesp, [{ item_number: 1, destination: "despesa" }], { cost_center_id: centro, payment: { kind: "parcelas", installments: [{ due_date: dia("2027-01-10"), amount: 33.33 }] } });
    if (!lDesp.ok) throw new Error(`lançar despesa: ${j(lDesp)}`);
    const nDesc = await importar([{ codigo: "P-4", cfop: "1102", valor: 4444 }]);
    const dd = (await notas.descartarNotaAction(db, dono, nDesc.id, { reason: "teste" })) as Dado;
    if (!dd.ok) throw new Error(`descartar: ${j(dd)}`);
    // Tenant B: a MESMA chave da pendente e da de mercadoria, com outro valor.
    const nB = await importarEm(B.db, donoB, Number(nPend.number), [{ codigo: "B-1", cfop: "1102", valor: 999 }]);
    const nBMerc = await importarEm(B.db, donoB, Number(nMerc.number), [{ codigo: "B-2", cfop: "1102", valor: 888 }]);
    check("montagem: a chave do B é a mesma da pendente e da de mercadoria do A", nB.access_key === nPend.access_key && nBMerc.access_key === nMerc.access_key && nB.id !== nPend.id);

    const chavePend = nPend.access_key as string;
    const chaveMerc = nMerc.access_key as string;
    const chaveDesp = nDesp.access_key as string;
    const chaveDesc = nDesc.access_key as string;
    const comEspacos = (c: string) => c.replace(/(.{4})(?=.)/g, "$1 ");
    const trocarDigito = (c: string) => `${c.slice(0, 43)}${(Number(c[43]) + 1) % 10}`;
    const totaisDaPendente = ["1234,56", "1234.56", "123456", FORNECEDOR];
    const achaNota = (quem: Dado, c: string, dbX: Dado = db) => notas.buscarNotaPelaChaveAction(dbX, quem, c) as Promise<Dado>;
    const achaCompra = (quem: Dado, c: string, dbX: Dado = db) => notas.buscarCompraPelaChaveAction(dbX, quem, c) as Promise<Dado>;
    const historico = () => P.emporioAuditLog.count({ where: { tenant_id: t.id } });
    const historicoB = () => P.emporioAuditLog.count({ where: { tenant_id: B.t.id } });
    const estadoDoA = async () =>
      j([
        await P.emporioReceivedInvoice.findMany({ where: { tenant_id: t.id }, select: { id: true, status: true, purchase_id: true }, orderBy: { id: "asc" } }),
        await P.emporioPurchase.findMany({ where: { tenant_id: t.id }, select: { id: true, received_at: true, canceled_at: true }, orderBy: { id: "asc" } }),
        await P.stockMovement.count({ where: { tenant_id: t.id } }),
      ]);
    const histAntes = await historico();
    const histBAntes = await historicoB();
    const estadoAntes = await estadoDoA();

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. normalizarChave");
    check("a chave com espaços de 4 em 4 sai colada", normalizarChave(comEspacos(chavePend)) === chavePend, normalizarChave(comEspacos(chavePend)));
    check("pontos e espaços nas pontas somem", normalizarChave(` ${chavePend.slice(0, 22)}.${chavePend.slice(22)} \n`) === chavePend);
    check("o CNPJ alfanumérico em minúscula sai em maiúscula", normalizarChave("3525 1212 ab12 cd34 5678") === "35251212AB12CD345678");
    check("a chave que o leitor entrega pura não muda", normalizarChave(chavePend) === chavePend);
    const pontuada = (await achaNota(dono, `${chavePend.slice(0, 10)}.${chavePend.slice(10)}`));
    check("as duas actions aceitam espaço e ponto (a busca normaliza)", (await achaNota(dono, comEspacos(chavePend))).data?.id === nPend.id && pontuada.data?.id === nPend.id && (await achaCompra(dono, comEspacos(chaveMerc))).data?.compra?.id === compraId, j(pontuada));

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. chave inválida");
    const ruim = trocarDigito(chavePend);
    for (const [rotulo, r] of [["Notas", await achaNota(dono, ruim)], ["Compras", await achaCompra(dono, ruim)]] as const) {
      check(`${rotulo}: 422 CHAVE_INVALIDA no campo chave, com a frase`, r.ok === false && r.status === 422 && r.code === "CHAVE_INVALIDA" && r.field === "chave" && r.message === "Este código não é uma chave de NF-e.", j(r));
    }
    check("texto qualquer e vazio também são inválidos", (await achaNota(dono, "abc")).code === "CHAVE_INVALIDA" && (await achaCompra(dono, "")).code === "CHAVE_INVALIDA");

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. Notas recebidas");
    const n1 = await achaNota(financeiro, chavePend);
    check("Financeiro: a pendente devolve o id e a situação", n1.ok === true && n1.data.id === nPend.id && n1.data.status === "pendente", j(n1));
    const n2 = await achaNota(financeiro, chaveDesc);
    check("Financeiro: a descartada também acha", n2.ok === true && n2.data.id === nDesc.id && n2.data.status === "descartada", j(n2));
    const n3 = await achaNota(dono, chaveMerc);
    check("Dono: a lançada acha, com status lancada", n3.ok === true && n3.data.id === nMerc.id && n3.data.status === "lancada", j(n3));
    check("as notas importadas por XML assinado carregam origin xml_assinado", nPend.origin === "xml_assinado" && nMerc.origin === "xml_assinado" && nDesc.origin === "xml_assinado", j([nPend.origin, nMerc.origin, nDesc.origin]));
    check("a resposta é só id e status", j(Object.keys(n1.data).sort()) === j(["id", "status"]));
    for (const [rotulo, quem] of [["Vendedor", vendedor], ["Caixa", caixaU]] as const) {
      const r = await achaNota(quem, chavePend);
      check(`${rotulo} recebe 403 nas Notas`, r.ok === false && r.status === 403, j(r));
    }

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. Compras: cada situação da nota");
    const c1 = await achaCompra(vendedor, chaveMerc);
    check("Vendedor da loja: a lançada devolve a compra pendente e a nota", c1.ok === true && c1.data.compra.id === compraId && c1.data.compra.status === "pendente" && c1.data.nota.numero === nMerc.number && c1.data.nota.id === nMerc.id && c1.data.nota.serie === nMerc.series, j(c1).slice(0, 400));
    check("a emissão vem em ISO", typeof c1.data?.nota?.emitida_em === "string" && !Number.isNaN(Date.parse(c1.data.nota.emitida_em)), c1.data?.nota?.emitida_em);
    const c2 = await achaCompra(vendedor, chavePend);
    check("a pendente: 409 NOTA_PENDENTE, campo chave, com a frase", c2.ok === false && c2.status === 409 && c2.code === "NOTA_PENDENTE" && c2.field === "chave" && c2.message === "Esta nota ainda não foi lançada pelo escritório.", j(c2));
    const cru2 = j(c2);
    check("o corpo cru não leva o total (1234,56, 1234.56, 123456) nem o fornecedor", totaisDaPendente.every((s) => !cru2.includes(s)), cru2);
    check("e não leva item nem chave nem id", !cru2.includes("P-1") && !cru2.includes(chavePend) && !cru2.includes(nPend.id), cru2);
    const c3 = await achaCompra(vendedor, chaveDesc);
    check("a descartada: 409 NOTA_DESCARTADA com a frase", c3.ok === false && c3.status === 409 && c3.code === "NOTA_DESCARTADA" && c3.field === "chave" && c3.message === "Esta nota foi descartada pelo escritório: ela não gera compra.", j(c3));
    const c4 = await achaCompra(vendedor, chaveDesp);
    check("a de despesa: 409 NOTA_SEM_COMPRA com a frase", c4.ok === false && c4.status === 409 && c4.code === "NOTA_SEM_COMPRA" && c4.field === "chave" && c4.message === "Esta nota foi lançada sem compra de mercadoria: não há o que receber.", j(c4));
    const chaveDeNinguem = montarNfeXml({ emitente: { cnpj: EMIT, nome: FORNECEDOR }, destinatario: { cnpj: DEST }, numero: 77_000, itens: [{ valor: 100 }] }).chave;
    const c5 = await achaCompra(vendedor, chaveDeNinguem);
    check("chave válida de ninguém: 404 NOTA_NAO_ENCONTRADA com o texto de Compras", c5.ok === false && c5.status === 404 && c5.code === "NOTA_NAO_ENCONTRADA" && c5.field === "chave" && c5.message === "Nenhuma nota com esta chave chegou ao escritório.", j(c5));
    const c6 = await achaNota(dono, chaveDeNinguem);
    check("e nas Notas o texto é o de Importar XML", c6.ok === false && c6.status === 404 && c6.code === "NOTA_NAO_ENCONTRADA" && c6.field === "chave" && c6.message === "Nenhuma nota com esta chave foi importada. Use Importar XML.", j(c6));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. papéis em Compras");
    const k1 = await achaCompra(caixaU, chaveMerc);
    const kHoje = (await compras.receberCompraAction(db, caixaU, compraId)) as Dado;
    check("Caixa: a recusa de hoje do recusarCaixa (a mesma do receber)", k1.ok === false && k1.status === 403 && k1.message === kHoje.message && k1.code === kHoje.code, `${j(k1)} / ${j(kHoje)}`);
    const k2 = await achaCompra(financeiro, chaveMerc);
    check("Financeiro: 403, não é vendedor_da_loja", k2.ok === false && k2.status === 403 && !j(k2).includes("77,77"), j(k2));
    const k3 = await achaCompra(dono, chaveMerc);
    check("Dono: acha a compra", k3.ok === true && k3.data.compra.id === compraId, j(k3).slice(0, 200));

    // 5b: a ordem das checagens: o papel recusa ANTES de procurar, então a existência da nota não vaza
    console.log("\n5b. o papel recusa antes da busca (403 com chave que ninguém importou e com chave inválida)");
    const ordem: Array<[string, Dado, "nota" | "compra"]> = [
      ["Notas: Vendedor", vendedor, "nota"],
      ["Notas: Caixa", caixaU, "nota"],
      ["Compras: Caixa", caixaU, "compra"],
      ["Compras: Financeiro", financeiro, "compra"],
    ];
    for (const [rotulo, quem, qual] of ordem) {
      const busca = qual === "nota" ? achaNota : achaCompra;
      const rInexistente = await busca(quem, chaveDeNinguem);
      check(`${rotulo}: chave válida que ninguém importou dá 403, não 404`, rInexistente.ok === false && rInexistente.status === 403 && rInexistente.code !== "NOTA_NAO_ENCONTRADA", j(rInexistente));
      const rInvalida = await busca(quem, ruim);
      check(`${rotulo}: chave inválida dá 403, não 422`, rInvalida.ok === false && rInvalida.status === 403 && rInvalida.code !== "CHAVE_INVALIDA", j(rInvalida));
    }
    const kPend = await achaCompra(financeiro, chavePend);
    check("Compras: Financeiro sobre a nota pendente dá 403, não NOTA_PENDENTE", kPend.ok === false && kPend.status === 403 && kPend.code !== "NOTA_PENDENTE", j(kPend));

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. compra de uma loja que quem bipou não vê");
    const o1 = await achaCompra(vendedorOutra, chaveMerc);
    const cruO = j(o1);
    check("Vendedor de outra loja: 404 NOTA_DE_OUTRA_LOJA, campo chave, com a frase", o1.ok === false && o1.status === 404 && o1.code === "NOTA_DE_OUTRA_LOJA" && o1.field === "chave" && o1.message === "A compra desta nota é de outra loja.", cruO);
    check("sem valor, itens nem id da compra no corpo", !["77,77", "77.77", "7777", "P-2", compraId, FORNECEDOR].some((s) => cruO.includes(s)), cruO);
    const o2 = await achaCompra(vendedorOutra, chavePend);
    check("a pendente continua NOTA_PENDENTE para ele (a loja só importa depois de lançada)", o2.code === "NOTA_PENDENTE", j(o2));

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. isolamento entre contas");
    const i1 = await achaNota(dono, nB.access_key);
    check("Notas: a chave do B bipada pelo Dono do A acha a do A, nunca a do B", i1.ok === true && i1.data.id === nPend.id && i1.data.id !== nB.id, j(i1));
    const i2 = await achaNota(donoB, nPend.access_key, B.db);
    check("e o Dono do B acha a do B", i2.ok === true && i2.data.id === nB.id && i2.data.id !== nPend.id, j(i2));
    const i3 = await achaCompra(donoB, chaveMerc, B.db);
    check("Compras: a chave da compra do A, no B, dá a nota do B (pendente), nunca a compra do A", i3.ok === false && i3.code === "NOTA_PENDENTE" && !j(i3).includes(compraId), j(i3));
    const i4 = await achaNota(donoC, chavePend, C.db);
    check("Notas: a conta C, sem a chave, recebe 404", i4.ok === false && i4.status === 404 && i4.code === "NOTA_NAO_ENCONTRADA", j(i4));
    const i5 = await achaCompra(donoC, chaveMerc, C.db);
    check("Compras: a conta C, sem a chave, recebe 404 com o texto de Compras", i5.ok === false && i5.status === 404 && i5.code === "NOTA_NAO_ENCONTRADA" && i5.message === "Nenhuma nota com esta chave chegou ao escritório.", j(i5));

    // 10 (a busca só lê, medida antes do receber, que grava de propósito) -----------------------------------------
    console.log("\n10. a busca só lê");
    check("nenhuma entrada nova no Histórico (A e B)", (await historico()) === histAntes && (await historicoB()) === histBAntes, `${histAntes} -> ${await historico()}`);
    check("nenhuma nota, compra nem estoque mudou", (await estadoDoA()) === estadoAntes);

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. depois do receber");
    const rec = (await compras.receberCompraAction(db, vendedor, compraId)) as Dado;
    check("o Vendedor da loja recebe a compra", rec.ok === true, j(rec));
    const d1 = await achaCompra(vendedor, chaveMerc);
    check("a busca devolve a compra recebida, com received_at e status recebida", d1.ok === true && d1.data.compra.status === "recebida" && !!d1.data.compra.received_at, j(d1).slice(0, 300));
    const d2 = (await compras.receberCompraAction(db, vendedor, compraId)) as Dado;
    check("o segundo receber (leitor que bipa duas vezes) cai em ALREADY_RECEIVED", d2.ok === false && d2.code === "ALREADY_RECEIVED", j(d2));
    await compras.cancelarCompraAction(db, dono, compraId, { reason: "teste" });
    const d3 = await achaCompra(vendedor, chaveMerc);
    check("a compra cancelada também é achada", d3.ok === true && d3.data.compra.status === "cancelada", j(d3).slice(0, 200));

    // 9 -------------------------------------------------------------------------------------------------------
    console.log("\n9. as duas rotas");
    const bcrypt = (await import("bcryptjs")).default;
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const { withBearer } = await import("./_escopo-de-requisicao");
    const rotaDono = await prisma.user.create({
      data: { tenant_id: t.id, name: "M235 rota", email: `m235-rota-${stamp}@teste.local`, password_hash: await bcrypt.hash("Senha-m235-teste", 4), role: "OWNER" },
    });
    usuarios.push(rotaDono.id);
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: rotaDono.email, password: "Senha-m235-teste" }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    check("token da rota emitido", tok.length > 20);
    const rotaNota = await import("@/app/api/v1/emporio/received-invoices/by-key/[chave]/route");
    const rotaCompra = await import("@/app/api/v1/emporio/purchases/by-invoice-key/[chave]/route");
    const chamar = async (handler: Dado, caminho: string, param: string) => {
      const req = new Request(`http://localhost/api/v1/emporio/${caminho}/${encodeURIComponent(param)}`, { method: "GET" });
      const res = await withBearer(tok, (): Promise<Response> => handler.GET(req, { params: Promise.resolve({ chave: param }) }));
      return { status: res.status, corpo: (await res.json()) as Dado };
    };
    const comEsp = comEspacos(chavePend);
    check("a URL leva o espaço codificado", encodeURIComponent(comEsp).includes("%20"));
    const r1 = await chamar(rotaNota, "received-invoices/by-key", comEsp);
    const a1 = await achaNota(rotaDono, chavePend);
    check("rota das Notas: a chave com espaço devolve o mesmo que a action", r1.status === 200 && r1.corpo.data.id === a1.data.id && r1.corpo.data.status === "pendente", j(r1));
    const r1b = await chamar(rotaNota, "received-invoices/by-key", encodeURIComponent(comEsp));
    check("e se o parâmetro chegar ainda codificado", r1b.status === 200 && r1b.corpo.data.id === nPend.id, j(r1b));
    const r2 = await chamar(rotaNota, "received-invoices/by-key", ruim);
    check("rota das Notas: chave inválida é 422 com o campo", r2.status === 422 && r2.corpo.error.code === "CHAVE_INVALIDA" && r2.corpo.error.field === "chave", j(r2));
    const r3 = await chamar(rotaNota, "received-invoices/by-key", chaveDeNinguem);
    check("rota das Notas: 404 com o texto", r3.status === 404 && r3.corpo.error.message === "Nenhuma nota com esta chave foi importada. Use Importar XML.", j(r3));
    // a compra do tenant A está cancelada nesta altura: a rota devolve a mesma resposta da action, qualquer situação
    const r4 = await chamar(rotaCompra, "purchases/by-invoice-key", comEspacos(chaveMerc));
    const a4 = await achaCompra(rotaDono, chaveMerc);
    check("rota de Compras: a chave com espaço devolve o mesmo que a action", r4.status === 200 && a4.ok === true && r4.corpo.data.compra.id === a4.data.compra.id && r4.corpo.data.nota.numero === nMerc.number && r4.corpo.data.compra.status === a4.data.compra.status, j(r4).slice(0, 300));
    const r5 = await chamar(rotaCompra, "purchases/by-invoice-key", chavePend);
    check("rota de Compras: a pendente é 409 NOTA_PENDENTE, sem o total", r5.status === 409 && r5.corpo.error.code === "NOTA_PENDENTE" && r5.corpo.error.field === "chave" && totaisDaPendente.every((s) => !j(r5).includes(s)), j(r5));
    const r6 = await chamar(rotaCompra, "purchases/by-invoice-key", chaveDesp);
    check("rota de Compras: a de despesa é 409 NOTA_SEM_COMPRA", r6.status === 409 && r6.corpo.error.code === "NOTA_SEM_COMPRA", j(r6));
    // o papel pela rota: respostaDaAction (403) e guardEmporio("read") com quem não pode
    const tokenDe = async (nome: string, emporioRole: string) => {
      const u = await prisma.user.create({
        data: { tenant_id: t.id, name: `M235 ${nome}`, email: `m235-${nome}-${stamp}@teste.local`, password_hash: await bcrypt.hash("Senha-m235-teste", 4), role: "OPERADOR", emporio_role: emporioRole as Dado },
      });
      usuarios.push(u.id);
      await resetLoginRateLimit("emporio-nfe", u.id);
      const res = await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: "Senha-m235-teste" }),
      }));
      return String(((await res.json()) as Dado)?.data?.access_token ?? "");
    };
    const chamarComo = async (token: string, handler: Dado, caminho: string, param: string) => {
      const req = new Request(`http://localhost/api/v1/emporio/${caminho}/${encodeURIComponent(param)}`, { method: "GET" });
      const res = await withBearer(token, (): Promise<Response> => handler.GET(req, { params: Promise.resolve({ chave: param }) }));
      return { status: res.status, corpo: (await res.json()) as Dado };
    };
    const tokVend = await tokenDe("rotavend", "vendedor");
    const tokFin = await tokenDe("rotafin", "financeiro");
    check("tokens do Vendedor e do Financeiro emitidos", tokVend.length > 20 && tokFin.length > 20);
    const rv = await chamarComo(tokVend, rotaNota, "received-invoices/by-key", chavePend);
    check("rota das Notas: o Vendedor recebe 403 (chave existente)", rv.status === 403, j(rv));
    const rv2 = await chamarComo(tokVend, rotaNota, "received-invoices/by-key", chaveDeNinguem);
    check("rota das Notas: o Vendedor recebe 403 também com chave que ninguém importou", rv2.status === 403, j(rv2));
    const rf = await chamarComo(tokFin, rotaCompra, "purchases/by-invoice-key", chaveMerc);
    check("rota de Compras: o Financeiro recebe 403 (chave existente)", rf.status === 403, j(rf));
    const rf2 = await chamarComo(tokFin, rotaCompra, "purchases/by-invoice-key", chaveDeNinguem);
    check("rota de Compras: o Financeiro recebe 403 também com chave que ninguém importou", rf2.status === 403, j(rf2));
    const r7 = await withBearer("token-que-nao-existe", (): Promise<Response> => rotaNota.GET(new Request("http://localhost/x"), { params: Promise.resolve({ chave: chavePend }) }));
    check("sem sessão válida a rota recusa (401)", r7.status === 401, String(r7.status));
  } finally {
    try {
      const { resetLoginRateLimit } = await import("@/lib/rate-limit");
      for (const u of usuarios) await resetLoginRateLimit("emporio-nfe", u);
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
        check("limpeza: o tenant apaga", (await prisma.emporioReceivedInvoice.count({ where: { tenant_id: id } })) === 0);
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 200));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M235 completo" : `\n❌ M235: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
