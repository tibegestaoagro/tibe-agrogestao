import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M301: Módulo 39 (Empório), tipo de produto no cadastro (Q710 a Q712): venda, matéria-prima e uso e consumo.
 * Roda: `npm run test:m301`
 *
 * O cadastro vai pelas rotas (com o token do aplicativo), como a tela chama; os impedimentos da troca são
 * gravados direto no banco, um por produto, para que cada recusa tenha uma causa só.
 *
 * 1 criar com cada tipo; 2 só `is_supply` e os dois juntos; 3 tipo inválido; 4 filtro `?kind=`;
 * 5 venda e matéria-prima trocam livres (e o Histórico); 6 o que impede virar uso e consumo;
 * 7 o que não impede; 8 sair de uso e consumo; 9 embalagem e preço; 10 produto rápido da nota;
 * 11 a linha de UPDATE da migração.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏷️ M301: Módulo 39 (Empório): o tipo do produto no cadastro\n");

const DIA = 86_400_000;
const SENHA = "m301-senha";
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Tipo = "venda" | "materia_prima" | "uso_consumo";
const TIPOS: Tipo[] = ["venda", "materia_prima", "uso_consumo"];
const j = (x: unknown) => JSON.stringify(x);

const FRASE_TIPO = "Escolha o tipo: Venda, Matéria-prima ou Uso e consumo.";
const FRASE_NAO_VIRA =
  "Este produto já teve venda, compra ou nota e não pode virar Uso e consumo. Renomeie este produto, arquive e cadastre o material como produto novo.";
const FRASE_DESFAZER =
  "Este produto tem preço de venda, composição ou regra de venda. Tire isso do produto e mude o tipo de novo.";
const FRASE_NAO_SAI ="Este material já tem estoque ou nota e não muda de tipo.";
const FRASE_EMBALAGEM = "Embalagem de material de uso e consumo é só para compra.";
const FRASE_PRECO = "Material de uso e consumo não tem preço de venda.";

async function secao(nome: string, fn: () => Promise<void>) {
  console.log(nome);
  try {
    await fn();
  } catch (e) {
    check(`${nome}: a seção não quebra`, false, String(e).slice(0, 500));
  }
}

async function limpar(prisma: Dado, tenantId: string) {
  const tabelas = [
    "stockMovement", "emporioSalePayment", "emporioSaleItem", "emporioSale", "emporioQuoteItem", "emporioQuote",
    "emporioPurchaseItem", "emporioSupplierItemLink", "emporioReceivedInvoiceItem", "emporioReceivedInvoice",
    "emporioPurchase", "variableExpenseRule", "compositionItem", "composition", "stockTransferItem", "stockTransfer",
    "financialEntry", "presentationPrice", "stockLimit", "productPresentation", "userEstablishment", "emporioProduct",
    "product", "property", "establishment", "emporioSupplier", "emporioCustomer", "productCategory", "emporioCompany",
  ];
  for (let volta = 0; volta < 2; volta += 1) {
    for (const t of tabelas) await prisma[t]?.deleteMany({ where: { tenant_id: tenantId } }).catch(() => undefined);
  }
  await prisma.tenant.delete({ where: { id: tenantId } }).catch((e: unknown) => console.log(`  (limpeza: ${String(e).slice(-300)})`));
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, scoped, prismaForTenant } = await import("@/lib/prisma");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const bcrypt = (await import("bcryptjs")).default;
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rProdutos = await import("@/app/api/v1/emporio/products/route");
  const rProduto = await import("@/app/api/v1/emporio/products/[id]/route");
  const rApresentacoes = await import("@/app/api/v1/emporio/products/[id]/presentations/route");
  const rApresentacao = await import("@/app/api/v1/emporio/presentations/[id]/route");
  const rRapido = await import("@/app/api/v1/emporio/received-invoices/[id]/products/route");
  const P = prisma as Dado;

  try {
    const t = await prisma.tenant.create({
      data: { name: `M301 ${stamp}`, document: `M301${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const email = `m301-own-${stamp}@teste.local`;
    const u = await prisma.user.create({ data: { tenant_id: t.id, name: "M301 dono", email, password_hash: await bcrypt.hash(SENHA, 4), role: "OWNER" } });
    const ator = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: "M301 categoria" }) });
    const loja = async (n: number) => {
      const r = await C.criarEstabelecimentoAction(db, ator, { name: `M301 L${n}`, kind: "ponto_venda" });
      if (!r.ok) throw new Error(`loja: ${j(r)}`);
      return r.data.id as string;
    };
    const L1 = await loja(1);
    const L2 = await loja(2);
    const empresa = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );

    async function chamar(fn: (req: Request) => Promise<Response>, metodo: string, corpo?: unknown, query = "") {
      const res = await withBearer(tok, () =>
        fn(new Request(`http://localhost/api/v1/x${query}`, {
          method: metodo,
          headers: { "content-type": "application/json" },
          ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        })),
      );
      return { status: res.status, body: (await res.json()) as Dado };
    }
    const comId = (fn: (req: Request, p: { params: Promise<{ id: string }> }) => Promise<Response>, id: string, metodo: string, corpo?: unknown) =>
      chamar((req) => fn(req, { params: Promise.resolve({ id }) }), metodo, corpo);
    const patch = (id: string, corpo: unknown) => comId(rProduto.PATCH, id, "PATCH", corpo);

    let seq = 0;
    const nomeNovo = (rotulo: string) => `M301 ${rotulo} ${stamp} ${(seq += 1)}`;
    const post = (extra: Dado, rotulo = "Produto") =>
      chamar(rProdutos.POST, "POST", { name: nomeNovo(rotulo), category_id: cat.id, base_unit: "unidade", ...extra });

    /** As duas colunas, lidas no banco (Review Focus 1). */
    const colunas = async (id: string | undefined): Promise<[string | null, boolean | null]> => {
      const r = id ? await P.emporioProduct.findFirst({ where: { id }, select: { kind: true, is_supply: true } }) : null;
      return r ? [r.kind, r.is_supply] : [null, null];
    };
    const confere = async (nome: string, id: string | undefined, kind: Tipo) => {
      const [k, s] = await colunas(id);
      check(`${nome}: no banco kind=${kind} e is_supply=${kind !== "venda"}`, k === kind && s === (kind !== "venda"), j({ kind: k, is_supply: s }));
    };

    /** Fixture sem depender do cadastro novo: produto criado pela action e o tipo posto direto no banco. */
    async function produto(rotulo: string, kind: Tipo = "venda", embalagens: { name: string; base_qty: number; is_sealed_package?: boolean }[] = [{ name: "Unidade", base_qty: 1 }]) {
      const r = await C.criarProdutoEmporioAction(db, ator, { name: nomeNovo(rotulo), category_id: cat.id, base_unit: "unidade" });
      if (!r.ok) throw new Error(`produto: ${j(r)}`);
      const id = r.data.id as string;
      const productId = r.data.product_id as string;
      const aps: string[] = [];
      for (const e of embalagens) {
        const ap = await P.productPresentation.create({
          data: { tenant_id: t.id, emporio_product_id: id, name: e.name, base_qty: e.base_qty, is_sealed_package: !!e.is_sealed_package },
        });
        aps.push(ap.id);
      }
      await P.emporioProduct.update({ where: { id }, data: { kind, is_supply: kind !== "venda" } });
      return { id, productId, ap: aps[0], aps };
    }
    type Prod = Awaited<ReturnType<typeof produto>>;
    const movimento = (p: Prod, dados: Dado) =>
      P.stockMovement.create({
        data: { tenant_id: t.id, product_id: p.productId, establishment_id: L1, movement_type: "implantacao", quantity: 5, occurred_at: new Date(), ...dados },
      });

    const fornecedor = await P.emporioSupplier.create({ data: { tenant_id: t.id, name: "Fornecedor Inventado M301", kind: "externo" } });
    const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "Cliente Inventado M301", person_kind: "pf", phone: "11999990000" } });
    let nNota = 0;
    const novaNota = () => {
      nNota += 1;
      return P.emporioReceivedInvoice.create({
        data: {
          tenant_id: t.id, company_id: empresa.id, supplier_id: fornecedor.id, access_key: `M301${stamp}${nNota}`, number: nNota, series: 1,
          issued_at: new Date(), emitter_document: "11222333000181", emitter_name: "Fornecedor Inventado M301", recipient_document: "99888777000161",
          total_products: 10, total_freight: 0, total_insurance: 0, total_discount: 0, total_other: 0, total_ipi: 0, total_icms_st: 0,
          total_invoice: 10, imported_by_id: u.id,
        },
      });
    };
    const itemDeNota = async (p: Prod) => {
      const nota = await novaNota();
      await P.emporioReceivedInvoiceItem.create({
        data: { tenant_id: t.id, invoice_id: nota.id, item_number: 1, supplier_code: "X1", description: "Item inventado", cfop: "5102", unit: "UN", quantity: 1, unit_price: 10, amount: 10, emporio_product_id: p.id },
      });
    };

    // -----------------------------------------------------------------------------------------------------------
    await secao("Seção 1: criar com cada tipo, e a leitura", async () => {
      const ids = new Map<Tipo, string>();
      for (const kind of TIPOS) {
        const r = await post({ kind }, kind);
        check(`POST kind=${kind}: 201, devolve kind e is_supply derivado`, r.status === 201 && r.body.data?.kind === kind && r.body.data?.is_supply === (kind !== "venda"), j(r));
        const id = r.body.data?.id as string;
        ids.set(kind, id);
        await confere(`criado como ${kind}`, id, kind);
        const det = await comId(rProduto.GET, id, "GET");
        check(`detalhe de ${kind}: kind e is_supply`, det.body.data?.kind === kind && det.body.data?.is_supply === (kind !== "venda"), j({ kind: det.body.data?.kind, is_supply: det.body.data?.is_supply }));
      }
      const lista = await chamar(rProdutos.GET, "GET");
      for (const kind of TIPOS) {
        const linha = (lista.body.data as Dado[]).find((x) => x.id === ids.get(kind));
        check(`lista de ${kind}: kind e is_supply`, linha?.kind === kind && linha?.is_supply === (kind !== "venda"), j({ kind: linha?.kind, is_supply: linha?.is_supply }));
      }
      const semNada = await post({}, "sem tipo");
      check("sem kind e sem is_supply: nasce venda", semNada.status === 201 && semNada.body.data?.kind === "venda" && semNada.body.data?.is_supply === false, j(semNada));
      await confere("criado sem tipo", semNada.body.data?.id, "venda");
    });

    await secao("Seção 2: só is_supply, e os dois juntos (kind vence)", async () => {
      const casos: [string, Dado, Tipo][] = [
        ["só is_supply true", { is_supply: true }, "materia_prima"],
        ["só is_supply false", { is_supply: false }, "venda"],
        ["kind venda com is_supply true", { kind: "venda", is_supply: true }, "venda"],
        ["kind materia_prima com is_supply false", { kind: "materia_prima", is_supply: false }, "materia_prima"],
        ["kind uso_consumo com is_supply false", { kind: "uso_consumo", is_supply: false }, "uso_consumo"],
      ];
      for (const [nome, corpo, esperado] of casos) {
        const r = await post(corpo, "criar");
        check(`criar com ${nome}: ${esperado}`, r.status === 201 && r.body.data?.kind === esperado, j({ status: r.status, kind: r.body.data?.kind, error: r.body.error }));
        await confere(`criar com ${nome}`, r.body.data?.id, esperado);
      }
      const p = await produto("editar is_supply");
      const liga = await patch(p.id, { is_supply: true });
      check("PATCH só is_supply true: vira materia_prima", liga.status === 200 && liga.body.data?.kind === "materia_prima", j({ status: liga.status, kind: liga.body.data?.kind }));
      await confere("PATCH is_supply true", p.id, "materia_prima");
      const desliga = await patch(p.id, { is_supply: false });
      check("PATCH só is_supply false: volta a venda", desliga.status === 200 && desliga.body.data?.kind === "venda", j({ status: desliga.status, kind: desliga.body.data?.kind }));
      await confere("PATCH is_supply false", p.id, "venda");
      const ambos = await patch(p.id, { kind: "materia_prima", is_supply: false });
      check("PATCH com os dois: kind vence", ambos.status === 200 && ambos.body.data?.kind === "materia_prima" && ambos.body.data?.is_supply === true, j(ambos.body));
      await confere("PATCH com os dois", p.id, "materia_prima");
      await patch(p.id, { name: nomeNovo("renomeado") });
      await confere("PATCH só do nome não mexe no tipo", p.id, "materia_prima");
    });

    await secao("Seção 3: tipo inválido", async () => {
      const antes = await P.emporioProduct.count({ where: { tenant_id: t.id } });
      const r = await post({ kind: "insumo" }, "inválido");
      check("POST kind inválido: 422 VALIDATION_ERROR no campo kind", r.status === 422 && r.body.error?.code === "VALIDATION_ERROR" && r.body.error?.field === "kind", j(r));
      check("a frase do tipo inválido", r.body.error?.message === FRASE_TIPO, j(r.body.error?.message));
      check("nada foi criado", (await P.emporioProduct.count({ where: { tenant_id: t.id } })) === antes);
      const p = await produto("inválido no PATCH", "materia_prima");
      const e = await patch(p.id, { kind: "insumo" });
      check("PATCH kind inválido: 422 no campo kind com a frase", e.status === 422 && e.body.error?.code === "VALIDATION_ERROR" && e.body.error?.field === "kind" && e.body.error?.message === FRASE_TIPO, j(e));
      await confere("PATCH recusado não mudou", p.id, "materia_prima");
    });

    await secao("Seção 4: o filtro ?kind=", async () => {
      const meus = new Map<Tipo, string>();
      for (const kind of TIPOS) meus.set(kind, (await produto(`filtro ${kind}`, kind)).id);
      for (const kind of TIPOS) {
        const r = await chamar(rProdutos.GET, "GET", undefined, `?kind=${kind}`);
        const linhas = (r.body.data ?? []) as Dado[];
        const idsDaLista = new Set(linhas.map((x) => x.id));
        const outros = TIPOS.filter((k) => k !== kind).map((k) => meus.get(k)!);
        check(
          `?kind=${kind} traz o do tipo e não traz os outros dois`,
          r.status === 200 && idsDaLista.has(meus.get(kind)) && outros.every((id) => !idsDaLista.has(id)) && linhas.every((x) => x.kind === kind),
          j({ status: r.status, total: linhas.length, tipos: [...new Set(linhas.map((x) => x.kind))] }),
        );
      }
      const todos = await chamar(rProdutos.GET, "GET");
      const idsDeTodos = new Set(((todos.body.data ?? []) as Dado[]).map((x) => x.id));
      check("sem ?kind= traz os três", TIPOS.every((k) => idsDeTodos.has(meus.get(k))));
    });

    await secao("Seção 5: venda e matéria-prima trocam livres, mesmo com histórico", async () => {
      const p = await produto("troca livre");
      await P.presentationPrice.create({ data: { tenant_id: t.id, establishment_id: L1, presentation_id: p.ap, price: 10 } });
      await movimento(p, { movement_type: "compra" });
      await itemDeNota(p);
      const ida = await patch(p.id, { kind: "materia_prima" });
      check("venda para matéria-prima: 200", ida.status === 200 && ida.body.data?.kind === "materia_prima", j(ida.body.error ?? ida.body.data?.kind));
      await confere("ida", p.id, "materia_prima");
      const log = await P.emporioAuditLog.findFirst({ where: { tenant_id: t.id, target_id: p.id, action: "produto.editar" }, orderBy: { created_at: "desc" } });
      const mudanca = ((log?.changes ?? []) as Dado[]).find((c) => c.campo === "Tipo");
      check("o Histórico traz Tipo: Venda para Matéria-prima", mudanca?.antes === "Venda" && mudanca?.depois === "Matéria-prima", j(log?.changes));
      const volta = await patch(p.id, { kind: "venda" });
      check("matéria-prima para venda: 200", volta.status === 200 && volta.body.data?.kind === "venda", j(volta.body.error ?? volta.body.data?.kind));
      await confere("volta", p.id, "venda");
    });

    await secao("Seção 6: o que impede virar uso e consumo (um impedimento por produto)", async () => {
      const outro = await produto("o outro lado");
      const venda = async () =>
        P.emporioSale.create({ data: { tenant_id: t.id, establishment_id: L1, operation_key: `m301-v-${stamp}-${(seq += 1)}`, number: seq, sold_at: new Date(), net_amount: 10 } });
      const regra = (dados: Dado) =>
        P.variableExpenseRule.create({ data: { tenant_id: t.id, establishment_id: L1, name: nomeNovo("regra"), value: 1, ...dados } });
      const composicao = (dono: Prod, componente: Prod) =>
        P.composition.create({
          data: { tenant_id: t.id, emporio_product_id: dono.id, reference_qty: 1, items: { create: [{ tenant_id: t.id, component_emporio_product_id: componente.id, quantity: 1 }] } },
        });

      const casos: [string, (p: Prod) => Promise<unknown>, string?][] = [
        ["item de venda", async (p) => {
          const v = await venda();
          await P.emporioSaleItem.create({ data: { tenant_id: t.id, sale_id: v.id, emporio_product_id: p.id, presentation_id: p.ap, quantity: 1, base_qty: 1, unit_price: 10, total: 10 } });
        }],
        ["item de orçamento", async (p) => {
          const q = await P.emporioQuote.create({
            data: { tenant_id: t.id, establishment_id: L1, operation_key: `m301-q-${stamp}-${(seq += 1)}`, number: seq, customer_id: cliente.id, valid_until: new Date(Date.now() + DIA), net_amount: 10 },
          });
          await P.emporioQuoteItem.create({ data: { tenant_id: t.id, quote_id: q.id, emporio_product_id: p.id, presentation_id: p.ap, quantity: 1, unit_price: 10, total: 10 } });
        }],
        ["item de compra", async (p) => {
          const c = await P.emporioPurchase.create({ data: { tenant_id: t.id, establishment_id: L1, operation_key: `m301-c-${stamp}-${(seq += 1)}`, purchased_at: new Date() } });
          await P.emporioPurchaseItem.create({ data: { tenant_id: t.id, purchase_id: c.id, emporio_product_id: p.id, quantity: 1, base_quantity: 1, item_total: 10, unit_cost: 10 } });
        }],
        ["item de nota", async (p) => itemDeNota(p)],
        ["preço numa embalagem", (p) => P.presentationPrice.create({ data: { tenant_id: t.id, establishment_id: L1, presentation_id: p.ap, price: 10 } }), FRASE_DESFAZER],
        ["composição (é o produto)", (p) => composicao(p, outro)],
        ["composição (é o componente)", async (p) => composicao(await produto("dono da receita"), p), FRASE_DESFAZER],
        ["item de transferência", async (p) => {
          const tr = await P.stockTransfer.create({
            data: { tenant_id: t.id, origin_establishment_id: L1, destination_establishment_id: L2, operation_key: `m301-t-${stamp}-${(seq += 1)}`, sent_at: new Date() },
          });
          await P.stockTransferItem.create({ data: { tenant_id: t.id, transfer_id: tr.id, emporio_product_id: p.id, sent_qty: 1 } });
        }],
        ["regra de vendeu, pagou (produto vendido)", (p) => regra({ kind: "percentual", emporio_product_id: p.id }), FRASE_DESFAZER],
        ["regra de vendeu, pagou (embalagem)", (p) => regra({ kind: "embalagem", packaging_emporio_product_id: p.id }), FRASE_DESFAZER],
        ["movimento de compra na loja", (p) => movimento(p, { movement_type: "compra" })],
        ["movimento de perda na loja", (p) => movimento(p, { movement_type: "perda" })],
        ["movimento de utilização na loja", (p) => movimento(p, { movement_type: "utilizacao" })],
        ["estoque inicial lacrado (com package_state)", (p) => movimento(p, { package_state: "lacrado", presentation_id: p.ap })],
        ["movimento de compra cancelado", (p) => movimento(p, { movement_type: "compra", canceled_at: new Date(), canceled_reason: "inventado" })],
      ];
      for (const [nome, impedir, frase = FRASE_NAO_VIRA] of casos) {
        try {
          const p = await produto(`impedimento ${nome}`);
          await impedir(p);
          const r = await patch(p.id, { kind: "uso_consumo" });
          check(
            `${nome}: 409 TIPO_NAO_MUDA no campo kind, com a frase`,
            r.status === 409 && r.body.error?.code === "TIPO_NAO_MUDA" && r.body.error?.field === "kind" && r.body.error?.message === frase,
            j({ status: r.status, error: r.body.error, kind: r.body.data?.kind }),
          );
          const [k, s] = await colunas(p.id);
          const ap = await P.productPresentation.findFirst({ where: { id: p.ap } });
          check(`${nome}: a recusa não mudou tipo nem embalagem`, k === "venda" && s === false && ap?.purchase_only === false, j({ k, s, purchase_only: ap?.purchase_only }));
        } catch (e) {
          check(`${nome}: o caso roda`, false, String(e).slice(-400));
        }
      }

      // Só preço: dá para desfazer, e desfeito a troca passa.
      const comPreco = await produto("só preço");
      const preco = await P.presentationPrice.create({ data: { tenant_id: t.id, establishment_id: L1, presentation_id: comPreco.ap, price: 10 } });
      const barrada = await patch(comPreco.id, { kind: "uso_consumo" });
      check("só com preço: 409 com a frase de desfazer", barrada.status === 409 && barrada.body.error?.message === FRASE_DESFAZER, j(barrada.body.error ?? barrada.body.data?.kind));
      await P.presentationPrice.delete({ where: { id: preco.id } });
      const passa = await patch(comPreco.id, { kind: "uso_consumo" });
      check("apagado o preço, a troca passa", passa.status === 200 && passa.body.data?.kind === "uso_consumo", j(passa.body.error ?? passa.body.data?.kind));
      await confere("troca depois de apagar o preço", comPreco.id, "uso_consumo");

      // Regra arquivada é regra apagada pela tela: não impede.
      for (const campo of ["emporio_product_id", "packaging_emporio_product_id"] as const) {
        const comRegra = await produto(`regra arquivada ${campo}`);
        const ativa = await regra({ kind: campo === "emporio_product_id" ? "percentual" : "embalagem", [campo]: comRegra.id });
        const com = await patch(comRegra.id, { kind: "uso_consumo" });
        check(`regra ativa (${campo}): 409 com a frase de desfazer`, com.status === 409 && com.body.error?.message === FRASE_DESFAZER, j(com.body.error ?? com.body.data?.kind));
        await P.variableExpenseRule.update({ where: { id: ativa.id }, data: { archived_at: new Date() } });
        const sem = await patch(comRegra.id, { kind: "uso_consumo" });
        check(`regra arquivada (${campo}): a troca passa`, sem.status === 200 && sem.body.data?.kind === "uso_consumo", j(sem.body.error ?? sem.body.data?.kind));
        await confere(`troca com regra arquivada (${campo})`, comRegra.id, "uso_consumo");
      }

      // Com histórico vale a frase antiga, mesmo havendo preço junto.
      const comOsDois = await produto("preço e histórico");
      await P.presentationPrice.create({ data: { tenant_id: t.id, establishment_id: L1, presentation_id: comOsDois.ap, price: 10 } });
      await movimento(comOsDois, { movement_type: "compra" });
      const r = await patch(comOsDois.id, { kind: "uso_consumo" });
      check("preço e compra: 409 com a frase do histórico", r.status === 409 && r.body.error?.code === "TIPO_NAO_MUDA" && r.body.error?.message === FRASE_NAO_VIRA, j(r.body.error ?? r.body.data?.kind));
    });

    await secao("Seção 7: o que NÃO impede virar uso e consumo", async () => {
      const p = await produto("aceita", "materia_prima", [{ name: "Unidade", base_qty: 1 }, { name: "Caixa com 12", base_qty: 12, is_sealed_package: true }]);
      await movimento(p, {});
      await movimento(p, { movement_type: "ajuste", quantity: -1 });
      const fazenda = await P.property.create({ data: { tenant_id: t.id, name: `Fazenda inventada ${stamp}` } });
      await movimento(p, { movement_type: "compra", establishment_id: null, property_id: fazenda.id });
      const antes = await P.stockMovement.count({ where: { product_id: p.productId } });
      const r = await patch(p.id, { kind: "uso_consumo" });
      check("estoque inicial, ajuste e compra na fazenda: aceita", r.status === 200 && r.body.data?.kind === "uso_consumo" && r.body.data?.is_supply === true, j(r.body.error ?? r.body.data?.kind));
      await confere("troca aceita", p.id, "uso_consumo");
      const aps = await P.productPresentation.findMany({ where: { emporio_product_id: p.id } });
      check("as duas embalagens viram só para compra", aps.length === 2 && aps.every((a: Dado) => a.purchase_only === true), j(aps.map((a: Dado) => a.purchase_only)));
      check("nenhuma embalagem continua fechada", aps.every((a: Dado) => a.is_sealed_package === false), j(aps.map((a: Dado) => a.is_sealed_package)));
      check("o saldo fica: os movimentos continuam",(await P.stockMovement.count({ where: { product_id: p.productId, canceled_at: null } })) === antes);
    });

    await secao("Seção 8: sair de uso e consumo", async () => {
      for (const destino of ["venda", "materia_prima"] as const) {
        const limpo = await produto(`sair limpo ${destino}`, "uso_consumo");
        const r = await patch(limpo.id, { kind: destino });
        check(`sem movimento nem nota: vira ${destino}`, r.status === 200 && r.body.data?.kind === destino, j(r.body.error ?? r.body.data?.kind));
        await confere(`saiu para ${destino}`, limpo.id, destino);

        const comEstoque = await produto(`sair com estoque ${destino}`, "uso_consumo");
        await movimento(comEstoque, {});
        const s = await patch(comEstoque.id, { kind: destino });
        check(
          `com movimento, para ${destino}: 409 TIPO_NAO_MUDA no campo kind`,
          s.status === 409 && s.body.error?.code === "TIPO_NAO_MUDA" && s.body.error?.field === "kind" && s.body.error?.message === FRASE_NAO_SAI,
          j({ status: s.status, error: s.body.error }),
        );
        await confere(`recusa com movimento (${destino})`, comEstoque.id, "uso_consumo");

        const comNota = await produto(`sair com nota ${destino}`, "uso_consumo");
        await itemDeNota(comNota);
        const n = await patch(comNota.id, { kind: destino });
        check(
          `só com item de nota, para ${destino}: 409 com a mesma frase`,
          n.status === 409 && n.body.error?.code === "TIPO_NAO_MUDA" && n.body.error?.field === "kind" && n.body.error?.message === FRASE_NAO_SAI,
          j({ status: n.status, error: n.body.error }),
        );
        await confere(`recusa com nota (${destino})`, comNota.id, "uso_consumo");
      }
      const mesmo = await produto("mesmo tipo", "uso_consumo");
      await movimento(mesmo, {});
      const r = await patch(mesmo.id, { kind: "uso_consumo", name: nomeNovo("mesmo tipo renomeado") });
      check("mandar o mesmo tipo num material com estoque não é troca: 200", r.status === 200 && r.body.data?.kind === "uso_consumo", j(r.body.error ?? r.body.data?.kind));
      await confere("mesmo tipo", mesmo.id, "uso_consumo");

      // Quem reenvia a marca derivada (cliente antigo) não está trocando o tipo.
      const eco = await patch(mesmo.id, { is_supply: true, name: nomeNovo("eco da marca") });
      check("PATCH só com is_supply true num material: 200 e continua uso_consumo", eco.status === 200 && eco.body.data?.kind === "uso_consumo", j(eco.body.error ?? eco.body.data?.kind));
      await confere("eco da marca", mesmo.id, "uso_consumo");
      const desliga = await patch(mesmo.id, { is_supply: false });
      check(
        "PATCH só com is_supply false num material com movimento: 409 TIPO_NAO_MUDA no campo kind",
        desliga.status === 409 && desliga.body.error?.code === "TIPO_NAO_MUDA" && desliga.body.error?.field === "kind" && desliga.body.error?.message === FRASE_NAO_SAI,
        j({ status: desliga.status, error: desliga.body.error, kind: desliga.body.data?.kind }),
      );
      await confere("recusa do is_supply false", mesmo.id, "uso_consumo");
    });

    await secao("Seção 9: embalagem e preço do uso e consumo (Q712)", async () => {
      const material = await post({ kind: "uso_consumo" }, "material com embalagem");
      const id = material.body.data?.id as string;
      const nova = await comId(rApresentacoes.POST, id, "POST", { name: "Pacote com 100", base_qty: 100 });
      check("embalagem nasce só para compra", nova.status === 201 && nova.body.data?.purchase_only === true, j(nova));
      const apId = nova.body.data?.id as string;
      const recusa = (r: Dado, campo: string) =>
        r.status === 422 && r.body.error?.code === "PRODUTO_DE_USO_E_CONSUMO" && r.body.error?.field === campo && r.body.error?.message === FRASE_EMBALAGEM;
      const semMarca = await comId(rApresentacoes.POST, id, "POST", { name: "Pacote com 50", base_qty: 50, purchase_only: false });
      check("criar com purchase_only false: 422 no campo purchase_only", recusa(semMarca, "purchase_only"), j(semMarca));
      const fechada = await comId(rApresentacoes.POST, id, "POST", { name: "Fardo", base_qty: 500, is_sealed_package: true });
      check("criar como embalagem fechada: 422 no campo is_sealed_package", recusa(fechada, "is_sealed_package"), j(fechada));
      const p1 = await comId(rApresentacao.PATCH, apId, "PATCH", { purchase_only: false });
      check("editar para purchase_only false: 422", recusa(p1, "purchase_only"), j(p1));
      const p2 = await comId(rApresentacao.PATCH, apId, "PATCH", { is_sealed_package: true });
      check("editar para embalagem fechada: 422", recusa(p2, "is_sealed_package"), j(p2));
      const aps = await P.productPresentation.findMany({ where: { emporio_product_id: id } });
      check("no banco fica uma embalagem, só para compra e aberta", aps.length === 1 && aps[0].purchase_only === true && aps[0].is_sealed_package === false, j(aps));

      const preco = await C.definirPrecoAction(db, ator, { establishment_id: L1, presentation_id: apId, price: 10 });
      check(
        "definir preço: 422 PRODUTO_DE_USO_E_CONSUMO com a frase",
        !preco.ok && preco.status === 422 && preco.code === "PRODUTO_DE_USO_E_CONSUMO" && preco.field === "price" && preco.message === FRASE_PRECO,
        j(preco),
      );
      check("nenhum preço gravado", (await P.presentationPrice.count({ where: { presentation_id: apId } })) === 0);

      for (const kind of ["venda", "materia_prima"] as const) {
        const p = await produto(`lado do sim ${kind}`, kind, []);
        const ap = await comId(rApresentacoes.POST, p.id, "POST", { name: "Saco", base_qty: 25, is_sealed_package: true });
        check(`${kind}: embalagem fechada e que se vende continua aceita`, ap.status === 201 && ap.body.data?.is_sealed_package === true && ap.body.data?.purchase_only === false, j(ap));
        const pr = await C.definirPrecoAction(db, ator, { establishment_id: L1, presentation_id: ap.body.data?.id, price: 10 });
        check(`${kind}: preço continua aceito`, pr.ok === true, j(pr));
      }
    });

    await secao("Seção 10: o produto rápido de dentro da nota (Review Focus 1)", async () => {
      const nota = await novaNota();
      const casos: [string, Dado, Tipo][] = [
        ["kind uso_consumo", { kind: "uso_consumo" }, "uso_consumo"],
        ["kind materia_prima", { kind: "materia_prima" }, "materia_prima"],
        ["só is_supply true", { is_supply: true }, "materia_prima"],
        ["sem nada", {}, "venda"],
      ];
      for (const [nome, extra, esperado] of casos) {
        const r = await comId(rRapido.POST, nota.id, "POST", {
          name: nomeNovo("rápido"), category_id: cat.id, base_unit: "unidade", presentation: { name: "Caixa", base_qty: 10 }, ...extra,
        });
        check(`produto rápido com ${nome}: 201`, r.status === 201, j(r.body));
        const id = r.body.data?.product?.id as string | undefined;
        await confere(`produto rápido com ${nome}`, id, esperado);
        const ap = id ? await P.productPresentation.findFirst({ where: { emporio_product_id: id } }) : null;
        const soCompra = esperado === "uso_consumo";
        check(`produto rápido com ${nome}: embalagem purchase_only=${soCompra}`, ap?.purchase_only === soCompra, j(ap?.purchase_only));
      }
    });

    await secao("Seção 11: a migração leva o insumo para matéria-prima", async () => {
      const pasta = join(process.cwd(), "prisma", "migrations");
      const dir = readdirSync(pasta).find((d) => d.endsWith("_emporio_tipo_de_produto"));
      const sql = dir ? readFileSync(join(pasta, dir, "migration.sql"), "utf8") : "";
      const linha = sql.split("\n").map((l) => l.trim()).find((l) => l.startsWith('UPDATE "EmporioProduct"'));
      check("a migração tem a linha de UPDATE do preenchimento", !!linha, j({ dir }));
      if (!linha) return;
      const insumo = await produto("insumo antigo");
      const comum = await produto("comum antigo");
      // Como o banco está antes do preenchimento: a marca antiga ligada e o tipo no padrão.
      await P.emporioProduct.update({ where: { id: insumo.id }, data: { is_supply: true, kind: "venda" } });
      class Desfaz extends Error {}
      let lidos: Dado = null;
      await P.$transaction(async (tx: Dado) => {
        await tx.$executeRawUnsafe(linha);
        lidos = await tx.emporioProduct.findMany({ where: { id: { in: [insumo.id, comum.id] } }, select: { id: true, kind: true } });
        throw new Desfaz();
      }).catch((e: unknown) => {
        if (!(e instanceof Desfaz)) throw e;
      });
      const kindDe = (id: string) => (lidos as Dado[] | null)?.find((x) => x.id === id)?.kind;
      check("o insumo (is_supply true) vira materia_prima", kindDe(insumo.id) === "materia_prima", j(lidos));
      check("quem não é insumo continua venda", kindDe(comum.id) === "venda", j(lidos));
      await confere("a transação foi desfeita (o comum segue como estava)", comum.id, "venda");
      await P.emporioProduct.update({ where: { id: insumo.id }, data: { is_supply: false } });
    });
  } finally {
    for (const id of tenantIds) await limpar(prisma, id);
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M301 verde");
  // A rota do token abre conexões (Redis) que seguram o processo.
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
