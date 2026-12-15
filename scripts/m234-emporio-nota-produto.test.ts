import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M234: Módulo 39 (Empório), Onda B2, Q501: criar o produto e a embalagem de dentro da nota recebida.
 * Roda: `npm run test:m234` (precisa do `openssl` e do Redis local).
 *
 * 1 o Financeiro (sem a chave) cria produto e embalagem pela rota; 2 Gestor e Vendedor 403; 3 nota que não está
 * pendente recusa; 4 embalagem recusada não deixa o produto; 5 outro tenant; 6 fora da nota nada mudou (POST /products).
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M234: Módulo 39 (Empório), Onda B2: criar o produto pela nota (Q501)\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223356");
const OUTRA = cnpjDeTeste("99887756");
const DEST = cnpjDeTeste("55667798");
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const E = await import("@/lib/emporio/estrutura");
  const notas = await import("@/lib/actions/emporio-notas");
  const P = prisma as Dado;
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rotaNota = await import("@/app/api/v1/emporio/received-invoices/[id]/products/route");
  const rotaProdutos = await import("@/app/api/v1/emporio/products/route");
  const { withBearer } = await import("./_escopo-de-requisicao");

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const usuarios: string[] = [];

  try {
    instalarPkiDeTeste(pki);
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M234 ${rotulo} ${stamp}`, document: `M234${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      return { t, db };
    };
    const mkUser = async (tenantId: string, nome: string, emporioRole?: string, role: "OWNER" | "OPERADOR" = "OPERADOR") => {
      const u = await prisma.user.create({
        data: {
          tenant_id: tenantId, name: `M234 ${nome}`, email: `m234-${nome}-${stamp}@teste.local`, password_hash: await bcrypt.hash("Senha-m234-teste", 4), role,
          ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}),
        },
      });
      usuarios.push(u.id);
      return { id: u.id as string, role: u.role as Dado, email: u.email as string };
    };

    const { t, db } = await mkTenant("a");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M234", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M234", company_id: empresa.id } });
    const dono = await mkUser(t.id, "dono", undefined, "OWNER");
    const financeiro = await mkUser(t.id, "fin", "financeiro");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedor.id, establishment_id: loja.id } });
    await resetLoginRateLimit("emporio-nfe", dono.id);
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M234" } });

    let seq = 6000;
    const importar = async (db0: Dado, quem: Dado, destino: string) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M234 Ltda", ie: "123456789" },
        destinatario: { cnpj: destino },
        numero,
        itens: [{ codigo: `C-${numero}`, cfop: "1102", valor: 10000 }],
        assinar: assinarCom(pki.emitente),
      }).xml;
      const r = (await notas.importarNotaAction(db0, quem, { file_name: `n${numero}.xml`, content: xml })) as Dado;
      if (!r.ok) throw new Error(`importar ${numero}: ${j(r)}`);
      return r.data as Dado;
    };
    const login = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: "Senha-m234-teste" }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const chamar = async (tok: string, notaId: string, corpo: unknown) => {
      const req = new Request(`http://localhost/api/v1/emporio/received-invoices/${notaId}/products`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo),
      });
      const res = await withBearer(tok, (): Promise<Response> => rotaNota.POST(req, { params: Promise.resolve({ id: notaId }) }));
      return { status: res.status, corpo: (await res.json()) as Dado };
    };
    const nProdutos = (db0: Dado, nome: string) => db0.product.count({ where: { name: nome } }) as Promise<number>;
    const pelaNota = (quem: Dado, notaId: string, corpo: Dado) => notas.criarProdutoPelaNotaAction(db, quem, notaId, corpo) as Promise<Dado>;

    const nota = await importar(db, dono, DEST);
    const tokFin = await login(financeiro);
    const base = { name: "Racao M234", category_id: categoria.id, base_unit: "unidade" };

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. o Financeiro, sem a chave cadastrar_produto, cria produto e embalagem pela nota");
    const r1 = await chamar(tokFin, nota.id, { ...base, presentation: { name: "Caixa com 4", base_qty: 4, barcode: "7891234567895" } });
    check("201 com o produto e a embalagem", r1.status === 201 && r1.corpo.data?.product?.name === "Racao M234" && r1.corpo.data.product.base_unit === "unidade" && r1.corpo.data.presentation?.name === "Caixa com 4" && r1.corpo.data.presentation.base_qty === 4, j(r1));
    const ep = await P.emporioProduct.findFirst({ where: { id: r1.corpo.data?.product?.id }, include: { presentations: true } });
    check("o produto do Empório existe, criado no Empório, com a embalagem e o código", !!ep && ep.created_in_emporio === true && ep.presentations.length === 1 && ep.presentations[0].barcode === "7891234567895" && Number(ep.presentations[0].base_qty) === 4, j(ep));
    check("o histórico guarda produto.criar e apresentacao.criar, e mais nada de novo", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "produto.criar", target_id: ep?.id } })) === 1 && (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "apresentacao.criar", target_id: ep?.id } })) === 1);
    check("a nota segue pendente", (await P.emporioReceivedInvoice.findFirst({ where: { id: nota.id } })).status === "pendente");
    const logNota = await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "nota.criar_produto", target_id: nota.id } });
    check("o histórico guarda nota.criar_produto, ligado à nota, com o produto e a embalagem", logNota.length === 1 && logNota[0].target_type === "nota" && logNota[0].summary.startsWith("Criou o produto Racao M234 (e a embalagem Caixa com 4) pela NF ") && logNota[0].user_id === financeiro.id, j(logNota));
    const r1b = await chamar(tokFin, nota.id, { name: "Sem embalagem M234", category_id: categoria.id, base_unit: "litro" });
    check("sem embalagem: 201 e presentation nula", r1b.status === 201 && r1b.corpo.data?.presentation === null, j(r1b));
    const r1c = await chamar(tokFin, nota.id, base);
    check("nome repetido: 409 DUPLICATE_NAME no campo name", r1c.status === 409 && r1c.corpo.error.code === "DUPLICATE_NAME" && r1c.corpo.error.field === "name", j(r1c));
    const r1d = await chamar(tokFin, nota.id, { ...base, name: "Saca M234", base_unit: "saca", content_qty: 10, content_unit: "quilograma", presentation: { name: "Saca 10 kg", base_qty: 1 } });
    check("embalagem com o nome da fechada automática: 409 no campo presentation.name", r1d.status === 409 && r1d.corpo.error.field === "presentation.name", j(r1d));
    check("e o produto da saca não ficou", (await nProdutos(db, "Saca M234")) === 0);

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. Gestor da loja e Vendedor recebem 403");
    for (const [rotulo, quem] of [["Gestor da loja", gestor], ["Vendedor", vendedor]] as const) {
      const r = await pelaNota(quem, nota.id, { ...base, name: `Negado ${rotulo} M234` });
      check(`${rotulo}: 403`, r.ok === false && r.status === 403, j(r));
      check(`${rotulo}: nada criado`, (await nProdutos(db, `Negado ${rotulo} M234`)) === 0);
    }

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. nota que não está pendente recusa");
    const nLancada = await importar(db, dono, DEST);
    await P.emporioReceivedInvoice.update({ where: { id: nLancada.id }, data: { status: "lancada" } });
    const r3 = await pelaNota(financeiro, nLancada.id, { ...base, name: "Pela lancada M234" });
    check("lançada: 422 NFE_SITUACAO com a frase fixa", r3.ok === false && r3.code === "NFE_SITUACAO" && r3.status === 422 && r3.message === "Só uma nota pendente pode ser lançada.", j(r3));
    await P.emporioReceivedInvoice.update({ where: { id: nLancada.id }, data: { status: "descartada", discard_reason: "teste" } });
    const r3b = await pelaNota(financeiro, nLancada.id, { ...base, name: "Pela descartada M234" });
    check("descartada: 422 NFE_SITUACAO", r3b.ok === false && r3b.code === "NFE_SITUACAO", j(r3b));
    check("nenhuma das duas criou produto", (await nProdutos(db, "Pela lancada M234")) === 0 && (await nProdutos(db, "Pela descartada M234")) === 0);
    const r3c = await pelaNota(financeiro, "nota-que-nao-existe", base);
    check("nota que não existe: 404", r3c.ok === false && r3c.status === 404, j(r3c));

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. embalagem recusada não deixa o produto criado");
    const recusas: [string, Dado, string][] = [
      ["base_qty 0", { name: "Caixa", base_qty: 0 }, "presentation.base_qty"],
      ["base_qty fracionada em produto por unidade", { name: "Caixa", base_qty: 1.5 }, "presentation.base_qty"],
      ["sem nome", { name: "  ", base_qty: 2 }, "presentation.name"],
      ["código de barras inválido", { name: "Caixa", base_qty: 2, barcode: "123" }, "presentation.barcode"],
      ["código de barras já de outro produto", { name: "Caixa", base_qty: 2, barcode: "7891234567895" }, "presentation.barcode"],
    ];
    for (const [rotulo, presentation, campo] of recusas) {
      const nome = `Recusado ${rotulo} M234`;
      const r = await pelaNota(financeiro, nota.id, { ...base, name: nome, presentation });
      check(`${rotulo}: recusa no campo ${campo}`, r.ok === false && r.field === campo, j(r));
      check(`${rotulo}: o produto não ficou`, (await nProdutos(db, nome)) === 0 && (await P.emporioProduct.count({ where: { tenant_id: t.id, product: { name: nome } } })) === 0);
    }
    check("nenhuma recusa deixou nota.criar_produto (só as 2 criações boas, a com e a sem embalagem)", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "nota.criar_produto" } })) === 2);
    const rProd = await pelaNota(financeiro, nota.id, { ...base, name: "Fora do catalogo M234", category_id: "categoria-que-nao-existe" });
    check("produto recusado leva o campo de hoje (category_id)", rProd.ok === false && rProd.field === "category_id", j(rProd));
    const rZod = await chamar(tokFin, nota.id, { ...base, presentation: { name: "Caixa" } });
    check("rota: embalagem sem quantidade, 422 em português com o campo presentation.base_qty", rZod.status === 422 && rZod.corpo.error.field === "presentation.base_qty" && rZod.corpo.error.message === "Informe a quantidade na unidade-base.", j(rZod));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. outro tenant");
    const outro = await mkTenant("b");
    const donoB = await mkUser(outro.t.id, "donob", undefined, "OWNER");
    const catB = await prisma.productCategory.create({ data: { tenant_id: outro.t.id, name: "Categoria B M234" } });
    const rB = (await notas.criarProdutoPelaNotaAction(outro.db, donoB, nota.id, { name: "Do B M234", category_id: catB.id, base_unit: "unidade" })) as Dado;
    check("outro tenant não cria pela nota alheia (404)", rB.ok === false && rB.status === 404, j(rB));
    check("e nada foi criado em nenhum tenant", (await nProdutos(outro.db, "Do B M234")) === 0 && (await nProdutos(db, "Do B M234")) === 0);

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. fora da nota nada mudou");
    const reqProd = new Request("http://localhost/api/v1/emporio/products", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...base, name: "Pela rota de produtos M234" }),
    });
    const resProd = await withBearer(tokFin, (): Promise<Response> => rotaProdutos.POST(reqProd));
    check("o Financeiro continua recebendo 403 em POST /products", resProd.status === 403, String(resProd.status));
    check("e nada foi criado", (await nProdutos(db, "Pela rota de produtos M234")) === 0);
    const dono2 = (await import("@/lib/actions/emporio-catalogo")).criarProdutoEmporioAction;
    const rDono = (await dono2(db, dono, { ...base, name: "Pelo dono M234" })) as Dado;
    check("o Dono cria pelo caminho de sempre", rDono.ok === true, j(rDono));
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

  console.log(falhas === 0 ? "\n✅ M234 completo" : `\n❌ M234: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
