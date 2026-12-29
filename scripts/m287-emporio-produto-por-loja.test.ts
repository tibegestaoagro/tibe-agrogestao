import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M287: Módulo 39 (Empório), produto por loja (Q638 a Q648), escrita da spec.
 *
 *   npx tsx scripts/m287-emporio-produto-por-loja.test.ts
 *
 * 1: modelo e isolamento. 2: recusas. 3: tirar loja com saldo. 4: produto e lista.
 * 5: estoque. 6: venda e etiquetas. 7: quem altera e o histórico. 8: loja nova e arquivada.
 * 9: o resultado do estoque e os produtos sem vendas não mudam.
 * 10: lotes simultâneos, estoque no meio do lote, lacrado que anula o avulso, escrita fora da lista,
 *     limite que volta e produto criado pela nota.
 */

import { isDeepStrictEqual } from "node:util";
import { chaveDeTeste, limparMundo, montarMundo, novaMaquina, type AtorDeTeste } from "./_maquina-de-teste";

let falhas = 0;
let falhasNaSecao = 0;
let feitasNaSecao = 0;
const placar: string[] = [];
function check(nome: string, cond: boolean, detalhe?: unknown) {
  feitasNaSecao += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    falhasNaSecao += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 600)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resposta = { status: number; data: Dado; error: Dado };

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  falhasNaSecao = 0;
  feitasNaSecao = 0;
  let quebrou = false;
  try {
    await fn();
  } catch (e) {
    quebrou = true;
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 6).join(" | ") : String(e));
  }
  placar.push(`${nome}: ${feitasNaSecao - falhasNaSecao}/${feitasNaSecao}${quebrou ? " (interrompida)" : ""}`);
}

const SO_QUEM_ENXERGA = "Só quem enxerga todas as lojas muda as lojas de um produto.";
const SEM_LOJA_MARCADA = "Marque pelo menos uma loja, ou escolha Todas as lojas.";
const SEM_PRODUTO = "Escolha pelo menos um produto.";
const MUITOS_PRODUTOS = "Escolha até 500 produtos por vez.";

/** Caminhos em variável: o módulo que ainda não existe não pode reprovar o `tsc`. */
const ROTA = "@/app/api/v1/emporio";
const TELA = "@/app/(dashboard)/emporio";

const data = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const conjunto = (ids: string[]) => [...ids].sort();

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const { prisma, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const { emitirCookieTenant } = await import("./_sessao-cookie");
  const { withCookie } = await import("./_escopo-de-requisicao");
  const { vincularTodas } = await import("./_emporio-papel");

  const tenants: string[] = [];
  const stamp = Date.now().toString(36);
  try {
    const A = await montarMundo("M287");
    tenants.push(A.tenantId);
    const B = await montarMundo("M287B");
    tenants.push(B.tenantId);
    const { owner, db, L1, L2 } = A;
    const gestor1 = A.gestor;
    const vendedor = A.vendSemChave;

    const l3 = await Cat.criarEstabelecimentoAction(db, owner, { name: "MAQ M287 Loja 3" });
    if (!l3.ok) throw new Error(`loja 3: ${JSON.stringify(l3)}`);
    const L3 = l3.data.id as string;
    const nomeDaLoja = async (id: string) => (await P.establishment.findUnique({ where: { id } })).name as string;
    const [N1, N2, N3] = [await nomeDaLoja(L1), await nomeDaLoja(L2), await nomeDaLoja(L3)];

    const g3 = await P.user.create({
      data: { tenant_id: A.tenantId, name: "M287 gestor das três", email: `m287-g3-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] },
    });
    await vincularTodas(P, A.tenantId, [g3.id], [L1, L2, L3]);
    const gestor3: AtorDeTeste = { id: g3.id, role: "OPERADOR" };

    // ------------------------------------------------------------ chamadas pelo handler
    const cookies = new Map<string, string>();
    async function cookieDe(ator: AtorDeTeste) {
      const guardado = cookies.get(ator.id);
      if (guardado) return guardado;
      const u = await P.user.findUnique({ where: { id: ator.id } });
      const c = await emitirCookieTenant(u.email);
      const header = `${c.nome}=${c.valor}`;
      cookies.set(ator.id, header);
      return header;
    }

    async function chamar(ator: AtorDeTeste, rota: string, metodo: string, url: string, corpo?: unknown, id?: string): Promise<Resposta> {
      const modulo = (await import(`${ROTA}/${rota}/route`)) as Dado;
      const request = new Request(`http://localhost/api/v1/emporio/${url}`, {
        method: metodo,
        ...(corpo === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }),
      });
      const cookie = await cookieDe(ator);
      const res = (await withCookie(cookie, () => modulo[metodo](request, { params: Promise.resolve({ id: id ?? "" }) }))) as Response;
      const json = await res.json().catch(() => ({}));
      return { status: res.status, data: json.data, error: json.error };
    }

    const definir = (ator: AtorDeTeste, product_ids: string[], store_ids: string[] | null) =>
      chamar(ator, "products/stores", "PUT", "products/stores", { product_ids, store_ids });
    const detalhe = (ator: AtorDeTeste, id: string) => chamar(ator, "products/[id]", "GET", `products/${id}`, undefined, id);
    const lista = (ator: AtorDeTeste, loja?: string) =>
      chamar(ator, "products", "GET", loja ? `products?establishment_id=${loja}` : "products");
    const estoqueDaLoja = (loja: string) => chamar(owner, "stock", "GET", `stock?establishment_id=${loja}`);
    const estoqueDoProduto = (id: string) => chamar(owner, "products/[id]/stock", "GET", `products/${id}/stock`, undefined, id);
    const consolidado = () => chamar(owner, "stock/consolidated", "GET", "stock/consolidated");
    const repor = (loja?: string) =>
      chamar(owner, "stock/restock", "GET", loja ? `stock/restock?establishment_id=${loja}` : "stock/restock");
    const inicial = (loja: string, id: string, loose_qty: number) =>
      chamar(owner, "stock/implantation", "POST", "stock/implantation", { establishment_id: loja, emporio_product_id: id, sealed: [], loose_qty, unit_cost: 10 });
    const contar = (loja: string, id: string, loose_qty: number) =>
      chamar(owner, "stock/count", "POST", "stock/count", { establishment_id: loja, emporio_product_id: id, sealed: [], loose_qty, reason: "M287 contagem" });
    const limite = (loja: string, id: string, min_qty: number | null, max_qty: number | null) =>
      chamar(owner, "stock/limits", "PUT", "stock/limits", { establishment_id: loja, emporio_product_id: id, min_qty, max_qty });

    // ------------------------------------------------------------ o mundo
    const categoria = await (db as Dado).productCategory.create({ data: scoped({ name: `M287 categoria ${stamp}` }) });
    async function novoProduto(nome: string) {
      const r = await Cat.criarProdutoEmporioAction(db, owner, { name: `M287 ${nome}`, category_id: categoria.id, base_unit: "unidade" });
      if (!r.ok) throw new Error(`produto ${nome}: ${JSON.stringify(r)}`);
      const ap = await Cat.criarApresentacaoAction(db, owner, r.data.id, { name: "Unidade", base_qty: 1, is_sealed_package: false });
      if (!ap.ok) throw new Error(`apresentação ${nome}: ${JSON.stringify(ap)}`);
      return { e: r.data.id as string, p: ap.data.id as string, nome: `M287 ${nome}` };
    }
    /** Grava a lista direto na tabela: as leituras são julgadas sem depender da rota de gravar. */
    async function restringir(id: string, lojas: string[], tenantId = A.tenantId) {
      await P.emporioProductStore.deleteMany({ where: { emporio_product_id: id } });
      await P.emporioProductStore.createMany({ data: lojas.map((establishment_id) => ({ tenant_id: tenantId, emporio_product_id: id, establishment_id })) });
    }
    const linhasDe = async (id: string) =>
      conjunto((await P.emporioProductStore.findMany({ where: { emporio_product_id: id } })).map((l: Dado) => l.establishment_id));
    const historicoDe = (id: string) =>
      P.emporioAuditLog.findMany({ where: { tenant_id: A.tenantId, action: "produto.lojas", target_id: id }, orderBy: { created_at: "asc" } }) as Promise<Dado[]>;
    /** Todas as linhas e todo o histórico das duas contas: o que uma recusa não pode mexer. */
    async function retrato() {
      const linhas = await P.emporioProductStore.findMany({ where: { tenant_id: { in: tenants } } });
      const hist = await P.emporioAuditLog.count({ where: { tenant_id: { in: tenants }, action: "produto.lojas" } });
      return JSON.stringify([conjunto(linhas.map((l: Dado) => `${l.emporio_product_id}:${l.establishment_id}`)), hist]);
    }
    async function recusa(nome: string, chamada: () => Promise<Resposta>, status: number, campo: string | null, frase?: string) {
      const antes = await retrato();
      const r = await chamada();
      const campoOk = campo === null ? !r.error?.field : r.error?.field === campo;
      check(
        `${nome}: ${status}${campo ? ` em ${campo}` : " sem campo"}${frase ? `, "${frase}"` : ""}`,
        r.status === status && campoOk && (frase === undefined || r.error?.message === frase),
        r,
      );
      check(`${nome}: nada gravado`, (await retrato()) === antes);
    }
    const lojasDaView = (v: Dado) => (v?.stores ?? []).map((s: Dado) => s.id) as string[];
    const mudou = (r: Resposta, changed: string[], refused = 0) =>
      r.status === 200 && igual(conjunto(r.data?.changed ?? ["?"]), conjunto(changed)) && r.data?.refused?.length === refused;

    // ============================================================ 1
    await rodar("1. modelo e isolamento", async () => {
      const X = await novoProduto("Modelo");
      const d0 = await detalhe(owner, X.e);
      check("produto recém-criado: all_stores true e stores vazio", d0.status === 200 && d0.data.all_stores === true && igual(d0.data.stores, []), d0);
      check("e não tem linha na tabela", (await linhasDe(X.e)).length === 0);

      const r = await definir(owner, [X.e], [L1]);
      check("PUT com a L1: 200, changed [P], refused []", mudou(r, [X.e]), r);
      const d1 = await detalhe(owner, X.e);
      check("detalhe passa a all_stores false", d1.data?.all_stores === false, d1);
      check("stores traz a L1, com id e nome", igual(d1.data?.stores, [{ id: L1, name: N1 }]), d1.data?.stores);
      const naLista = (await lista(owner)).data?.find((p: Dado) => p.id === X.e);
      check("a lista também traz all_stores false e a L1", naLista?.all_stores === false && igual(lojasDaView(naLista), [L1]), naLista);

      const de_novo = await definir(owner, [X.e], [L1]);
      check("a mesma chamada de novo: changed [] e refused []", mudou(de_novo, []), de_novo);

      const volta = await definir(owner, [X.e], null);
      check("store_ids null muda o produto", mudou(volta, [X.e]), volta);
      const d2 = await detalhe(owner, X.e);
      check("e volta a all_stores true, stores vazio", d2.data?.all_stores === true && igual(d2.data?.stores, []), d2);
      check("sem linha na tabela", (await linhasDe(X.e)).length === 0);
      const nulo = await definir(owner, [X.e], null);
      check("nulo em quem já está em todas: changed []", mudou(nulo, []), nulo);

      await definir(owner, [X.e], [L1, L2, L3]);
      check("marcar todas uma a uma continua sendo lista (Q643)", (await detalhe(owner, X.e)).data?.all_stores === false && (await linhasDe(X.e)).length === 3);

      await recusa("Dono do B com produto do A", () => definir(B.owner, [X.e], [B.L1]), 404, "product_ids", "Produto não encontrado.");
      await recusa("Dono do B pondo o produto do A em todas", () => definir(B.owner, [X.e], null), 404, "product_ids");
      await recusa("Dono do A com loja do B", () => definir(owner, [X.e], [B.L1]), 404, "store_ids", "Loja não encontrada.");
      await recusa("Dono do A misturando loja própria e do B", () => definir(owner, [X.e], [L1, B.L1]), 404, "store_ids");
      const dB = await detalhe(B.owner, X.e);
      check("Dono do B não lê o produto do A: 404", dB.status === 404, dB);
      const listaB = await lista(B.owner);
      check("e a lista do B não o traz", listaB.status === 200 && !listaB.data.some((p: Dado) => p.id === X.e), listaB.status);
      const lojaAlheia = await lista(owner, B.L1);
      check("GET products com loja do B: 404 em establishment_id", lojaAlheia.status === 404 && lojaAlheia.error?.field === "establishment_id", lojaAlheia);
    });

    // ============================================================ 2
    await rodar("2. recusas da rota", async () => {
      const X = await novoProduto("Recusas");
      const Y = await novoProduto("Recusas arquivado");
      await recusa("lista de lojas vazia", () => definir(owner, [X.e], []), 422, "store_ids", SEM_LOJA_MARCADA);
      await recusa("loja inexistente", () => definir(owner, [X.e], ["loja-que-nao-existe"]), 404, "store_ids", "Loja não encontrada.");
      await recusa("loja de outro tenant", () => definir(owner, [X.e], [B.L1]), 404, "store_ids", "Loja não encontrada.");
      await recusa("produto inexistente", () => definir(owner, ["produto-que-nao-existe"], [L1]), 404, "product_ids", "Produto não encontrado.");
      await recusa("produto de outro tenant", () => definir(owner, [B.produto.e], [L1]), 404, "product_ids", "Produto não encontrado.");
      await recusa("um produto bom e um inexistente", () => definir(owner, [X.e, "produto-que-nao-existe"], [L1]), 404, "product_ids");
      await recusa("lista de produtos vazia", () => definir(owner, [], [L1]), 422, "product_ids", SEM_PRODUTO);
      const muitos = Array.from({ length: 500 }, (_, i) => `inexistente-${i}`);
      await recusa("exatamente 500 passa do limite e cai no produto não achado", () => definir(owner, muitos, [L1]), 404, "product_ids", "Produto não encontrado.");
      await recusa("501 produtos", () => definir(owner, [X.e, ...muitos], [L1]), 422, "product_ids", MUITOS_PRODUTOS);

      const maq = (await novaMaquina(A)) as Dado;
      if (!maq.ok) throw new Error(`máquina: ${JSON.stringify(maq)}`);
      const maquina = (await P.emporioUsedMachine.findFirst({ where: { tenant_id: A.tenantId } })).emporio_product_id as string;
      await recusa("máquina usada", () => definir(owner, [maquina], [L1]), 422, "product_ids");
      await recusa("máquina misturada com produto comum recusa a chamada inteira", () => definir(owner, [X.e, maquina], [L1]), 422, "product_ids");

      await recusa("Gestor de uma loja", () => definir(gestor1, [X.e], [L1]), 403, null);
      await recusa("Vendedor sem chave", () => definir(vendedor, [X.e], [L1]), 403, null);

      const rep = await definir(owner, Array.from({ length: 501 }, () => X.e), [L1, L1]);
      check("ids repetidos contam uma vez (501 vezes o mesmo não passa do limite)", mudou(rep, [X.e]), rep);
      check("loja repetida grava uma linha só", igual(await linhasDe(X.e), [L1]), await linhasDe(X.e));
      check("e uma entrada só no histórico", (await historicoDe(X.e)).length === 1);

      await P.emporioProduct.update({ where: { id: Y.e }, data: { archived_at: new Date() } });
      const arq = await definir(owner, [Y.e], [L2]);
      check("produto arquivado é aceito", mudou(arq, [Y.e]) && igual(await linhasDe(Y.e), [L2]), arq);
    });

    // ============================================================ 3
    await rodar("3. tirar loja que ainda tem saldo (Q642)", async () => {
      const comSaldo = await novoProduto("Zeta com saldo");
      const livre = await novoProduto("Livre");
      const si = await inicial(L2, comSaldo.e, 12);
      if (si.status !== 201) throw new Error(`estoque inicial: ${JSON.stringify(si)}`);

      const r = await definir(owner, [comSaldo.e], [L1]);
      check("saldo 12 na L2, tirar a L2: 200, changed [], um recusado", mudou(r, [], 1), r);
      const x = r.data?.refused?.[0];
      check(
        "o recusado traz produto, loja, saldo, unidade e os dois nomes",
        x?.emporio_product_id === comSaldo.e && x.product_name === comSaldo.nome && x.establishment_id === L2 &&
          x.establishment_name === N2 && x.balance === 12 && x.base_unit === "unidade",
        x,
      );
      const d = await detalhe(owner, comSaldo.e);
      check("o produto continua em todas", d.data?.all_stores === true && (await linhasDe(comSaldo.e)).length === 0, d.data);
      check("recusado não vai para o histórico", (await historicoDe(comSaldo.e)).length === 0);

      const lote = await definir(owner, [comSaldo.e, livre.e], [L1]);
      check("lote: o livre em changed, o outro em refused", mudou(lote, [livre.e], 1) && lote.data.refused[0].emporio_product_id === comSaldo.e, lote);
      check("o livre ficou na L1 e o outro em todas", igual(await linhasDe(livre.e), [L1]) && (await linhasDe(comSaldo.e)).length === 0);

      const fica = await definir(owner, [comSaldo.e], [L2]);
      check("a loja com saldo ficando na lista não impede", mudou(fica, [comSaldo.e]), fica);
      const troca = await definir(owner, [comSaldo.e], [L1, L3]);
      check("de uma lista para outra que tira a loja com saldo: recusado", mudou(troca, [], 1), troca);
      check("e a lista antiga fica como estava, sem ganhar loja nova", igual(await linhasDe(comSaldo.e), [L2]), await linhasDe(comSaldo.e));

      const negativo = await novoProduto("Negativo");
      const perda = await chamar(owner, "stock/loss", "POST", "stock/loss", {
        establishment_id: L2, emporio_product_id: negativo.e, package_state: "avulso", quantity: 3, reason: "avaria",
      });
      if (perda.status !== 201) throw new Error(`perda: ${JSON.stringify(perda)}`);
      const neg = await definir(owner, [negativo.e], [L1]);
      check("saldo negativo também bloqueia (-3)", mudou(neg, [], 1) && neg.data.refused[0].balance === -3 && (await linhasDe(negativo.e)).length === 0, neg);

      const aCaminho = await novoProduto("A caminho");
      const Compras = (await import("@/lib/actions/emporio-compras")) as Dado;
      const hoje = data(new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()));
      const compra = await Compras.criarCompraAction(db, owner, {
        operation_key: chaveDeTeste("m287"), establishment_id: L2, supplier_id: A.fornecedorId, purchased_at: hoje, received: false,
        items: [{ emporio_product_id: aCaminho.e, presentation_id: aCaminho.p, quantity: 5, item_total: 50 }],
        payment: { kind: "a_prazo", due_date: data("2027-03-10") },
      });
      if (!compra.ok) throw new Error(`compra: ${JSON.stringify(compra)}`);
      const cam = await definir(owner, [aCaminho.e], [L1]);
      check("compra não recebida para a L2 não bloqueia", mudou(cam, [aCaminho.e]), cam);

      const alfa = await novoProduto("Alfa em duas lojas");
      for (const loja of [L3, L2]) {
        const s = await inicial(loja, alfa.e, 4);
        if (s.status !== 201) throw new Error(`estoque inicial alfa: ${JSON.stringify(s)}`);
      }
      const zeta = await novoProduto("Zulu em uma loja");
      await inicial(L2, zeta.e, 2);
      const dois = await definir(owner, [zeta.e, alfa.e], [L1]);
      check(
        "uma entrada por par, em ordem de nome do produto e depois da loja (D2)",
        mudou(dois, [], 3) &&
          igual(dois.data.refused.map((x: Dado) => [x.emporio_product_id, x.establishment_id]), [[alfa.e, L2], [alfa.e, L3], [zeta.e, L2]]),
        dois.data,
      );

      const fora = await novoProduto("Saldo fora da lista");
      await restringir(fora.e, [L1]);
      await inicial(L2, fora.e, 6);
      const amplia = await definir(owner, [fora.e], [L1, L3]);
      check("saldo em loja que já não era do produto não impede mudar a lista", mudou(amplia, [fora.e]), amplia);
    });

    // ============================================================ 4
    await rodar("4. produto e lista", async () => {
      const todos = await novoProduto("Lista todas");
      const soL1 = await novoProduto("Lista só L1");
      const soL2 = await novoProduto("Lista só L2");
      const preco = await Cat.definirPrecoAction(db, owner, { establishment_id: L2, presentation_id: soL1.p, price: 33 });
      if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);
      const r1 = await definir(owner, [soL1.e], [L1]);
      const r2 = await definir(owner, [soL2.e], [L2]);
      check("restringe os dois", mudou(r1, [soL1.e]) && mudou(r2, [soL2.e]), [r1, r2]);

      const naL1 = await lista(owner, L1);
      const ids = (naL1.data ?? []).map((p: Dado) => p.id);
      check("filtro L1 traz o de todas e o restrito à L1", naL1.status === 200 && ids.includes(todos.e) && ids.includes(soL1.e), naL1.status);
      check("e não traz o restrito à L2", !ids.includes(soL2.e));
      const semFiltro = ((await lista(owner)).data ?? []).map((p: Dado) => p.id);
      check("sem filtro vêm os três", [todos.e, soL1.e, soL2.e].every((id) => semFiltro.includes(id)));

      const g1 = await lista(gestor1, L1);
      const idsG1 = (g1.data ?? []).map((p: Dado) => p.id);
      check("Gestor da L1 filtra a própria loja", g1.status === 200, g1);
      check("e vê o da L1 e o de todas, sem o da L2", idsG1.includes(soL1.e) && idsG1.includes(todos.e) && !idsG1.includes(soL2.e), idsG1.length);
      const g2 = await lista(gestor1, L2);
      check("Gestor da L1 pedindo a L2: 404 em establishment_id", g2.status === 404 && g2.error?.field === "establishment_id", g2);
      const inex = await lista(owner, "loja-que-nao-existe");
      check("loja inexistente no filtro: 404", inex.status === 404 && inex.error?.field === "establishment_id", inex);

      const precosDe = async (id: string) => conjunto([...new Set(((await detalhe(owner, id)).data?.prices ?? []).map((x: Dado) => x.establishment_id as string))] as string[]);
      check("prices do restrito à L1 só tem a L1", igual(await precosDe(soL1.e), [L1]), await precosDe(soL1.e));
      check("prices do de todas tem as três", igual(await precosDe(todos.e), conjunto([L1, L2, L3])), await precosDe(todos.e));
      await definir(owner, [soL1.e], null);
      const voltou = ((await detalhe(owner, soL1.e)).data?.prices ?? []).find((x: Dado) => x.establishment_id === L2);
      check("preço da loja desmarcada fica guardado e volta (Q648)", voltou?.price === 33, voltou);

      const corpo = (name: string, extra: Dado = {}) => ({ name: `M287 ${name}`, category_id: categoria.id, base_unit: "unidade", ...extra });
      const criar = (ator: AtorDeTeste, c: Dado) => chamar(ator, "products", "POST", "products", c);
      const restrito = await criar(owner, corpo("Criado na L1", { store_ids: [L1] }));
      check("POST com store_ids cria já restrito", restrito.status === 201 && restrito.data?.all_stores === false && igual(lojasDaView(restrito.data), [L1]), restrito);
      check("e a linha está no banco", restrito.data?.id !== undefined && igual(await linhasDe(restrito.data.id), [L1]));
      const semCampo = await criar(owner, corpo("Criado sem campo"));
      check("POST sem o campo nasce em todas", semCampo.status === 201 && semCampo.data?.all_stores === true && igual(semCampo.data?.stores, []), semCampo);
      const comNulo = await criar(owner, corpo("Criado com nulo", { store_ids: null }));
      check("POST com nulo nasce em todas", comNulo.status === 201 && comNulo.data?.all_stores === true, comNulo);

      const nProdutos = () => P.emporioProduct.count({ where: { tenant_id: A.tenantId } }) as Promise<number>;
      const semProduto = async (nome: string, ator: AtorDeTeste, c: Dado, status: number, frase?: string) => {
        const antes = await nProdutos();
        await recusa(nome, () => criar(ator, c), status, "store_ids", frase);
        check(`${nome}: nenhum produto criado`, (await nProdutos()) === antes);
      };
      await semProduto("POST pelo Gestor da L1 com store_ids", gestor1, corpo("Gestor restrito", { store_ids: [L1] }), 403, SO_QUEM_ENXERGA);
      await semProduto("POST com lista de lojas vazia", owner, corpo("Lista vazia", { store_ids: [] }), 422, SEM_LOJA_MARCADA);
      await semProduto("POST com loja de outro tenant", owner, corpo("Loja alheia", { store_ids: [B.L1] }), 404);
      const gSem = await criar(gestor1, corpo("Gestor sem campo"));
      check("o Gestor da L1 cria sem o campo, em todas", gSem.status === 201 && gSem.data?.all_stores === true, gSem);

      const daFazenda = await (db as Dado).product.create({ data: scoped({ name: `M287 Da fazenda ${stamp}`, category_id: categoria.id, unit: "unidade" }) });
      const trazido = await criar(owner, { product_id: daFazenda.id, base_unit: "unidade", store_ids: [L1] });
      check(
        "produto trazido da fazenda com store_ids nasce restrito",
        trazido.status === 201 && trazido.data?.product_id === daFazenda.id && trazido.data?.all_stores === false && igual(lojasDaView(trazido.data), [L1]),
        trazido,
      );
      check("e a linha dele está no banco", trazido.data?.id !== undefined && igual(await linhasDe(trazido.data.id), [L1]));

      const editado = await chamar(owner, "products/[id]", "PATCH", `products/${soL2.e}`, { manufacturer: "M287 Fabricante" }, soL2.e);
      check(
        "editar um restrito responde all_stores false e a L2",
        editado.status === 200 && editado.data?.manufacturer === "M287 Fabricante" && editado.data?.all_stores === false && igual(lojasDaView(editado.data), [L2]),
        editado,
      );
      check("e a lista de lojas não muda", igual(await linhasDe(soL2.e), [L2]), await linhasDe(soL2.e));
      const arquivado = await chamar(owner, "products/[id]/archive", "POST", `products/${soL2.e}/archive`, { archived: true }, soL2.e);
      check(
        "arquivar um restrito responde all_stores false e a L2",
        arquivado.status === 200 && arquivado.data?.archived_at != null && arquivado.data?.all_stores === false && igual(lojasDaView(arquivado.data), [L2]),
        arquivado,
      );
      check("e a lista de lojas continua", igual(await linhasDe(soL2.e), [L2]), await linhasDe(soL2.e));
    });

    // ============================================================ 5
    await rodar("5. estoque só das lojas do produto", async () => {
      const X = await novoProduto("Estoque restrito");
      const C = await novoProduto("Estoque controle");
      const T = await novoProduto("Estoque total");
      await inicial(L1, T.e, 7);
      const totalDe = async (id: string) => ((await consolidado()).data ?? []).find((l: Dado) => l.emporio_product_id === id)?.total_qty;
      const antes = await totalDe(T.e);
      await restringir(T.e, [L1]);
      check("total do consolidado igual antes e depois de restringir (7)", antes === 7 && (await totalDe(T.e)) === 7, [antes, await totalDe(T.e)]);

      await restringir(X.e, [L1]);
      const linhaDe = async (loja: string, id: string) => {
        const r = await estoqueDaLoja(loja);
        if (r.status !== 200) throw new Error(`stock: ${JSON.stringify(r)}`);
        return r.data.find((l: Dado) => l.emporio_product_id === id) as Dado | undefined;
      };
      check("restrito à L1 sem saldo: a L2 não o traz", (await linhaDe(L2, X.e)) === undefined, await linhaDe(L2, X.e));
      const na1 = await linhaDe(L1, X.e);
      check("e a L1 traz, com outside_product_stores false", na1?.outside_product_stores === false, na1);
      check("o de todas continua na L2, com outside false", (await linhaDe(L2, C.e))?.outside_product_stores === false, await linhaDe(L2, C.e));
      const fichaLojas = async () => (await estoqueDoProduto(X.e)).data?.stores ?? [];
      check("ficha: só a L1", igual((await fichaLojas()).map((l: Dado) => l.establishment_id), [L1]), await fichaLojas());

      const lim = await limite(L2, X.e, 10, 20);
      check("limite numa loja fora da lista é aceito (lista só esconde)", lim.status === 200, lim);
      check("com saldo zero e mínimo 10, o par fora da lista continua escondido", (await linhaDe(L2, X.e)) === undefined);
      const semSaldo = ((await repor(L2)).data ?? []).some((l: Dado) => l.emporio_product_id === X.e);
      check("e não entra em Precisa repor", semSaldo === false);

      const si = await inicial(L2, X.e, 5);
      check("estoque inicial de 5 na L2, fora da lista, é aceito", si.status === 201, si);
      const ct = await contar(L3, X.e, 4);
      check("contagem na L3, com saldo zero, é aceita", ct.status === 201, ct);

      const na2 = await linhaDe(L2, X.e);
      check("a L2 passa a trazer o produto, saldo 5, marcado", na2?.total_qty === 5 && na2?.outside_product_stores === true, na2);
      check("sem pedir reposição, mesmo abaixo do mínimo 10 (D11)", na2?.needs_restock === false && na2?.suggested_qty === null, na2);
      check("a L3 traz o da contagem, marcado", (await linhaDe(L3, X.e))?.outside_product_stores === true, await linhaDe(L3, X.e));
      const ficha = await fichaLojas();
      check(
        "ficha: L1 sem marca, L2 e L3 marcadas",
        igual(conjunto(ficha.map((l: Dado) => `${l.establishment_id}:${l.outside_product_stores}`)), conjunto([`${L1}:false`, `${L2}:true`, `${L3}:true`])),
        ficha,
      );

      await limite(L1, X.e, 10, 20);
      await limite(L2, C.e, 10, 20);
      const rep2 = (await repor(L2)).data ?? [];
      check("GET stock/restock da L2 não lista o par fora da lista", !rep2.some((l: Dado) => l.emporio_product_id === X.e), rep2.length);
      check("controle: o de todas, abaixo do mínimo, pede reposição na L2", rep2.some((l: Dado) => l.emporio_product_id === C.e && l.needs_restock === true));
      const geral = (await repor()).data ?? [];
      const paresDeX = geral.filter((l: Dado) => l.emporio_product_id === X.e).map((l: Dado) => l.establishment_id);
      check("repor geral: o restrito só pede na loja dele (L1)", igual(paresDeX, [L1]), paresDeX);
      check("o consolidado soma também o saldo fora da lista (9)", (await totalDe(X.e)) === 9, await totalDe(X.e));
      const listaL2 = ((await lista(owner, L2)).data ?? []).map((p: Dado) => p.id);
      check("saldo fora da lista não põe o produto no filtro da L2", !listaL2.includes(X.e) && listaL2.includes(C.e));
    });

    // ============================================================ 6
    await rodar("6. venda e etiquetas", async () => {
      const todos = await novoProduto("Venda todas");
      const soL1 = await novoProduto("Venda só L1");
      const soL2 = await novoProduto("Venda só L2");
      const Catalogo = (await import(`${TELA}/_components/catalogo-venda`)) as Dado;
      const catalogo = async (lojas: string[]) => (await Catalogo.carregarCatalogoDeVenda(db, lojas)).produtos as Dado[];
      const antes = conjunto((await catalogo([L1, L2])).map((p) => p.id));
      await restringir(soL1.e, [L1]);
      await restringir(soL2.e, [L2]);
      const cat = await catalogo([L1, L2]);
      const de = (id: string) => cat.find((p) => p.id === id);
      check("o de todas vem com lojas null", de(todos.e)?.lojas === null, de(todos.e));
      check("o restrito vem com lojas [L1]", igual(de(soL1.e)?.lojas, [L1]), de(soL1.e));
      check("nenhum produto some do catálogo", igual(conjunto(cat.map((p) => p.id)), antes), [antes.length, cat.length]);
      const so1 = await catalogo([L1]);
      check("com a pessoa só na L1, o produto da L2 ainda vem, com lojas [L2]", igual(so1.find((p) => p.id === soL2.e)?.lojas, [L2]), so1.find((p) => p.id === soL2.e));

      const Estado = (await import(`${TELA}/_components/venda-estado`)) as Dado;
      const existe = typeof Estado.valeNaLojaDaVenda === "function";
      check("valeNaLojaDaVenda existe", existe);
      // Sem a função, as etiquetas abaixo ainda são julgadas.
      const vale = (p: Dado, loja: string): unknown => (existe ? Estado.valeNaLojaDaVenda(p, loja) : undefined);
      check("restrito à L1 não vale na L2", vale(de(soL1.e), L2) === false);
      check("vale na L1", vale(de(soL1.e), L1) === true);
      check("sem loja escolhida, vale (D7)", vale(de(soL1.e), "") === true);
      check("o de todas vale na L2", vale(de(todos.e), L2) === true);

      const Etiquetas = (await import(`${TELA}/produtos/etiquetas/_dados`)) as Dado;
      const etiquetas = async (lojas: string[]) => (await Etiquetas.itensDeEtiqueta(db, lojas)) as Dado[];
      const e2 = await etiquetas([L2]);
      check("etiquetas da L2 não trazem o restrito à L1", !e2.some((i) => i.id === soL1.p));
      check("e trazem o de todas e o da L2", e2.some((i) => i.id === todos.p) && e2.some((i) => i.id === soL2.p));
      const e12 = await etiquetas([L1, L2]);
      const item = e12.find((i) => i.id === soL1.p);
      check("com L1 e L2, o restrito vem com lojas [L1]", igual(item?.lojas, [L1]), item);
      check("e o de todas com lojas null", e12.find((i) => i.id === todos.p)?.lojas === null, e12.find((i) => i.id === todos.p));
      const porId = (await Etiquetas.itensDeEtiqueta(db, [L2], [soL1.p])) as Dado[];
      check("pedir pelo id na L2 (página de impressão) também não traz", porId.length === 0, porId);

      // Item de produto que deixa de valer na loja: a lista só esconde (Q640).
      const saiu = await novoProduto("Venda que saiu da loja");
      const preco = await Cat.definirPrecoAction(db, owner, { establishment_id: L2, presentation_id: saiu.p, price: 25 });
      if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);
      const item2 = { emporio_product_id: saiu.e, presentation_id: saiu.p, quantity: 2, unit_price: 25 };
      const orc = await chamar(owner, "quotes", "POST", "quotes", { operation_key: chaveDeTeste("m287-orc"), establishment_id: L2, customer_id: A.clienteId, items: [item2] });
      check("orçamento salvo na L2", orc.status === 201, orc);
      await restringir(saiu.e, [L1]);

      const aberto = await chamar(owner, "quotes/[id]", "GET", `quotes/${orc.data.id}`, undefined, orc.data.id);
      const it = aberto.data?.items?.[0];
      check(
        "o orçamento continua abrindo com o item, o nome e o preço",
        aberto.status === 200 && aberto.data.items.length === 1 && it.emporio_product_id === saiu.e && it.produto === saiu.nome && it.preco_orcado === 25 && it.preco_hoje === 25,
        aberto,
      );

      const { abrirTurnoDeTeste } = await import("./_emporio-turno");
      await abrirTurnoDeTeste(db, owner, L2);
      const vender = (extra: Dado = {}) =>
        chamar(owner, "sales", "POST", "sales", {
          operation_key: chaveDeTeste("m287-vd"), establishment_id: L2, customer_id: A.clienteId, items: [item2], payments: [{ kind: "dinheiro", amount: 50 }], ...extra,
        });
      const faturado = await vender({ quote_id: orc.data.id });
      check("o orçamento vira venda na L2", faturado.status === 201, faturado);
      const direta = await vender();
      check("venda direta na L2 de produto restrito à L1 é aceita", direta.status === 201, direta);
      check("e a lista do produto continua só a L1", igual(await linhasDe(saiu.e), [L1]), await linhasDe(saiu.e));
    });

    // ============================================================ 7
    await rodar("7. quem altera e o histórico (Q647)", async () => {
      const X = await novoProduto("Historico");
      await recusa("Gestor só da L1", () => definir(gestor1, [X.e], [L1]), 403, null, SO_QUEM_ENXERGA);
      await recusa("Gestor só da L1 pedindo todas", () => definir(gestor1, [X.e], null), 403, null, SO_QUEM_ENXERGA);
      await recusa("Vendedor sem chave", () => definir(vendedor, [X.e], [L1]), 403, null);

      const r = await definir(gestor3, [X.e], [L1]);
      check("Gestor ligado às três lojas: 200", mudou(r, [X.e]), r);
      const h = await historicoDe(X.e);
      check("uma entrada no histórico, action produto.lojas", h.length === 1 && h[0].action === "produto.lojas", h);
      check("target_type produto e o id do produto", h[0]?.target_type === "produto" && h[0]?.target_id === X.e, h[0]);
      check("quem fez é o Gestor", h[0]?.user_id === gestor3.id, h[0]);
      check("o resumo diz o produto", String(h[0]?.summary).includes(X.nome), h[0]?.summary);
      const m = h[0]?.changes?.[0];
      check('antes: "Todas as lojas"', m?.antes === "Todas as lojas", h[0]?.changes);
      check("depois: o nome da loja", String(m?.depois).includes(N1) && !String(m?.depois).includes(N2), h[0]?.changes);

      await definir(owner, [X.e], [L1]);
      check("salvar sem mudança não grava histórico", (await historicoDe(X.e)).length === 1);
      await definir(owner, [X.e], [L2, L3]);
      const h2 = (await historicoDe(X.e))[1]?.changes?.[0];
      check("de lista para lista: antes e depois com os nomes", String(h2?.antes).includes(N1) && String(h2?.depois).includes(N2) && String(h2?.depois).includes(N3), h2);
      await definir(owner, [X.e], null);
      const h3 = (await historicoDe(X.e))[2]?.changes?.[0];
      check('voltando: depois "Todas as lojas"', h3?.depois === "Todas as lojas" && String(h3?.antes).includes(N3), h3);
    });

    // ============================================================ 8
    await rodar("8. loja nova e loja arquivada", async () => {
      const todos = await novoProduto("Nova todas");
      const restrito = await novoProduto("Nova restrito");
      await restringir(restrito.e, [L1]);
      const nova = await chamar(owner, "establishments", "POST", "establishments", { name: "MAQ M287 Loja nova" });
      check("loja nova criada pela rota", nova.status === 201, nova);
      const L4 = nova.data.id as string;
      const est = await estoqueDaLoja(L4);
      const ids = (est.data ?? []).map((l: Dado) => l.emporio_product_id);
      check("o estoque da loja nova traz o produto em todas", ids.includes(todos.e), est.status);
      check("e não traz o restrito", !ids.includes(restrito.e));
      check("a lista de linhas do restrito não muda com a loja nova", igual(await linhasDe(restrito.e), [L1]));

      await recusa("Gestor das três lojas, depois de nascer a quarta", () => definir(gestor3, [todos.e], [L1]), 403, null, SO_QUEM_ENXERGA);

      const orfao = await novoProduto("Só na loja que arquiva");
      const comSaldo = await novoProduto("Saldo na arquivada");
      const marcar = await definir(owner, [orfao.e], [L4]);
      check("restringe à loja nova", mudou(marcar, [orfao.e]), marcar);
      const si = await inicial(L4, comSaldo.e, 8);
      check("saldo 8 na loja nova", si.status === 201, si);

      const arq = await chamar(owner, "establishments/[id]/archive", "POST", `establishments/${L4}/archive`, { archived: true }, L4);
      check("arquiva a loja", arq.status === 200, arq);

      const d = await detalhe(owner, orfao.e);
      check("todas as lojas marcadas arquivadas: all_stores false e stores vazio", d.data?.all_stores === false && igual(d.data?.stores, []), d.data);
      for (const [n, loja] of [["L1", L1], ["L2", L2], ["L3", L3]] as const) {
        const r = await lista(owner, loja);
        check(`fora da lista filtrada pela ${n}`, r.status === 200 && !r.data.some((p: Dado) => p.id === orfao.e), r.status);
      }
      await recusa("marcar a loja arquivada", () => definir(owner, [todos.e], [L4]), 404, "store_ids", "Loja não encontrada.");

      const semBloqueio = await definir(owner, [comSaldo.e], [L1]);
      check("loja arquivada com saldo não bloqueia", mudou(semBloqueio, [comSaldo.e]), semBloqueio);

      const troca = await definir(owner, [orfao.e], [L1]);
      check("marcar outra loja muda o produto", mudou(troca, [orfao.e]), troca);
      check("no banco fica só a linha nova", igual(await linhasDe(orfao.e), [L1]), await linhasDe(orfao.e));
      const volta = await definir(gestor3, [todos.e], [L1]);
      check("com a quarta arquivada, o Gestor das três volta a poder", mudou(volta, [todos.e]), volta);

      const reativa = await chamar(owner, "establishments/[id]/archive", "POST", `establishments/${L4}/archive`, { archived: false }, L4);
      check("reativa a loja", reativa.status === 200, reativa);
      check("reativar não devolve a loja ao produto", igual(lojasDaView((await detalhe(owner, orfao.e)).data), [L1]));
    });

    // ============================================================ 9
    await rodar("9. o resultado do estoque não muda (spec, seção 9)", async () => {
      const zerado = await novoProduto("Resultado zerado");
      const parado = await novoProduto("Resultado sem vendas");
      for (const [prod, qtd] of [[zerado, 2], [parado, 3]] as const) {
        const preco = await Cat.definirPrecoAction(db, owner, { establishment_id: L3, presentation_id: prod.p, price: 25 });
        if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);
        const si = await inicial(L3, prod.e, qtd);
        if (si.status !== 201) throw new Error(`estoque inicial: ${JSON.stringify(si)}`);
      }
      // Só a empresa com saldo dá custo à linha zerada: a L1, que fica, guarda estoque.
      const naOutra = await inicial(L1, zerado.e, 5);
      if (naOutra.status !== 201) throw new Error(`estoque inicial L1: ${JSON.stringify(naOutra)}`);
      // Contagem sem entrada com custo: o que discrimina no modo por loja, onde o custo zerado é sempre nulo.
      const estimado = await novoProduto("Resultado estimado");
      const precoDoEstimado = await Cat.definirPrecoAction(db, owner, { establishment_id: L3, presentation_id: estimado.p, price: 25 });
      if (!precoDoEstimado.ok) throw new Error(`preço: ${JSON.stringify(precoDoEstimado)}`);
      const contagem = await contar(L3, estimado.e, 2);
      if (contagem.status !== 201) throw new Error(`contagem: ${JSON.stringify(contagem)}`);
      const { abrirTurnoDeTeste } = await import("./_emporio-turno");
      await abrirTurnoDeTeste(db, owner, L3);
      const vendaDoEstimado = await chamar(owner, "sales", "POST", "sales", {
        operation_key: chaveDeTeste("m287-est"), establishment_id: L3, customer_id: A.clienteId,
        items: [{ emporio_product_id: estimado.e, presentation_id: estimado.p, quantity: 2, unit_price: 25 }],
        payments: [{ kind: "dinheiro", amount: 50 }],
      });
      if (vendaDoEstimado.status !== 201) throw new Error(`venda do estimado: ${JSON.stringify(vendaDoEstimado)}`);
      const venda = await chamar(owner, "sales", "POST", "sales", {
        operation_key: chaveDeTeste("m287-res"), establishment_id: L3, customer_id: A.clienteId,
        items: [{ emporio_product_id: zerado.e, presentation_id: zerado.p, quantity: 2, unit_price: 25 }],
        payments: [{ kind: "dinheiro", amount: 50 }],
      });
      if (venda.status !== 201) throw new Error(`venda: ${JSON.stringify(venda)}`);

      const Res = (await import("@/lib/actions/emporio-estoque-resultado")) as Dado;
      const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
      const periodo = { from: hoje, to: hoje };
      const lojas = [{ id: L1, name: N1 }, { id: L2, name: N2 }, { id: L3, name: N3 }];
      const ler = async () => {
        const r = await Res.lerEstoqueDoPeriodoAction(db, owner, periodo);
        if (!r.ok) throw new Error(`resultado do estoque: ${JSON.stringify(r)}`);
        return { resposta: r.data as Dado, semVendas: (await Res.produtosSemVendas(db, lojas, periodo, hoje)) as Dado[] };
      };
      const linhaNaL3 = (v: Dado, id: string) => v.linhas.find((l: Dado) => l.emporio_product_id === id && l.establishment_id === L3);

      const configAntes = await P.emporioSettings.findUnique({ where: { tenant_id: A.tenantId } });
      const escopo = (cost_scope: string) =>
        P.emporioSettings.upsert({ where: { tenant_id: A.tenantId }, create: { tenant_id: A.tenantId, cost_scope }, update: { cost_scope } });
      try {
        for (const [modo, custo] of [["empresa", 10], ["loja", null]] as const) {
          await escopo(modo);
          await P.emporioProductStore.deleteMany({ where: { emporio_product_id: { in: [zerado.e, parado.e, estimado.e] } } });

          const antes = await ler();
          const za = linhaNaL3(antes.resposta, zerado.e);
          check(`custo por ${modo}: antes, a linha zerada vem com saldo 0 e custo ${custo}`, za?.quantity === 0 && za?.sold_qty === 2 && za?.unit_cost === custo, za);
          const ea = linhaNaL3(antes.resposta, estimado.e);
          check(`custo por ${modo}: antes, a linha estimada vem com saldo 0 e custo_estimado`, ea?.quantity === 0 && ea?.custo_estimado === true, ea);
          check(
            `custo por ${modo}: antes, o produto parado está em sem_vendas na L3`,
            antes.semVendas.some((i) => i.emporio_product_id === parado.e && i.establishment_id === L3),
            antes.semVendas.length,
          );

          const r = await definir(owner, [zerado.e], [L1]);
          check(`custo por ${modo}: tirar a L3 do produto zerado é aceito`, mudou(r, [zerado.e]), r);
          await restringir(parado.e, [L1]);
          await restringir(estimado.e, [L1]);

          const depois = await ler();
          const zd = linhaNaL3(depois.resposta, zerado.e);
          check(`custo por ${modo}: o unit_cost da linha zerada continua ${custo}`, zd?.unit_cost === custo, zd);
          const ed = linhaNaL3(depois.resposta, estimado.e);
          check(`custo por ${modo}: a linha zerada continua marcada como custo estimado`, ed?.custo_estimado === true, ed);
          check(`custo por ${modo}: a resposta inteira do resultado é igual antes e depois`, isDeepStrictEqual(depois.resposta, antes.resposta), [za, zd, ea, ed]);
          check(
            `custo por ${modo}: produtosSemVendas é igual antes e depois`,
            isDeepStrictEqual(depois.semVendas, antes.semVendas),
            [antes.semVendas.length, depois.semVendas.length],
          );
        }
      } finally {
        if (configAntes) await escopo(configAntes.cost_scope);
        else await P.emporioSettings.deleteMany({ where: { tenant_id: A.tenantId } });
      }
    });

    // ============================================================ 10
    const hojeSP = () => data(new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()));
    const linhaDoPar = async (loja: string, id: string) => {
      const r = await estoqueDaLoja(loja);
      if (r.status !== 200) throw new Error(`stock: ${JSON.stringify(r)}`);
      return r.data.find((l: Dado) => l.emporio_product_id === id) as Dado | undefined;
    };
    const semLinhaDeLoja = async (id: string) => (await linhasDe(id)).length === 0;

    await rodar("10a. dois lotes ao mesmo tempo sobre os mesmos produtos", async () => {
      const ids: string[] = [];
      for (let i = 1; i <= 30; i += 1) ids.push((await novoProduto(`Simultaneo ${String(i).padStart(2, "0")}`)).e);
      // As duas listas têm a L1 em comum: é o par que as duas tentam gravar.
      const um = conjunto([L1, L2]);
      const outro = conjunto([L1, L3]);
      await cookieDe(owner);
      const RODADAS = 10;
      const recusadas: string[] = [];
      const misturadas: string[] = [];
      for (let rodada = 1; rodada <= RODADAS; rodada += 1) {
        await P.emporioProductStore.deleteMany({ where: { emporio_product_id: { in: ids } } });
        const respostas = await Promise.all([definir(owner, ids, um), definir(owner, ids, outro)]);
        for (const r of respostas) {
          if (r.status !== 200 || r.data?.refused?.length !== 0) recusadas.push(`rodada ${rodada}: ${r.status} ${r.error?.message ?? ""}`);
        }
        const fim = await Promise.all(ids.map(linhasDe));
        const ruins = fim.filter((l) => !igual(l, um) && !igual(l, outro));
        if (ruins.length > 0) misturadas.push(`rodada ${rodada}: ${ruins.length} produtos, ex. ${ruins[0].length} linhas`);
      }
      check(`em ${RODADAS} rodadas, as duas respostas são 200 sem recusado`, recusadas.length === 0, recusadas);
      check("em todas as rodadas cada produto termina com uma das duas listas, inteira", misturadas.length === 0, misturadas);
    });

    await rodar("10b. estoque que entra com o lote em andamento (Q642)", async () => {
      const antes = await novoProduto("Corrida 1");
      const entra = await novoProduto("Corrida 2");
      const depois = await novoProduto("Corrida 3");
      const Lote = (await import("@/lib/actions/emporio-produto-lojas")) as Dado;
      let transacoes = 0;
      let lancamento: Resposta | undefined;
      // O lote grava em ordem de nome: antes da 2ª transação, a mercadoria entra no 2º produto.
      const comEntrada = new Proxy(db as Dado, {
        get(alvo, chave) {
          if (chave !== "$transaction") return alvo[chave];
          return async (...args: unknown[]) => {
            transacoes += 1;
            if (transacoes === 2) lancamento = await inicial(L2, entra.e, 3);
            return alvo.$transaction(...args);
          };
        },
      });
      const r = await Lote.definirLojasDosProdutosAction(comEntrada, owner, { product_ids: [antes.e, entra.e, depois.e], store_ids: [L1] });
      check("o estoque de 3 entrou na L2 no meio do lote", transacoes >= 2 && lancamento?.status === 201, [transacoes, lancamento]);
      const x = r.ok ? r.data.refused[0] : undefined;
      check(
        "o produto que recebeu estoque sai em refused, com a L2 e o saldo 3",
        r.ok && r.data.refused.length === 1 && x.emporio_product_id === entra.e && x.establishment_id === L2 && x.balance === 3,
        r,
      );
      check("e continua com a loja (segue em todas)", await semLinhaDeLoja(entra.e), await linhasDe(entra.e));
      check("os outros dois são gravados", r.ok && igual(conjunto(r.data.changed), conjunto([antes.e, depois.e])), r);
      check("e ficam só na L1", igual(await linhasDe(antes.e), [L1]) && igual(await linhasDe(depois.e), [L1]));
    });

    await rodar("10c. lacrado e avulso que se anulam, fora das lojas (Q641)", async () => {
      const comCaixa = async (nome: string) => {
        const prod = await novoProduto(nome);
        const ap = await Cat.criarApresentacaoAction(db, owner, prod.e, { name: "Caixa 25", base_qty: 25, is_sealed_package: true });
        if (!ap.ok) throw new Error(`caixa de ${nome}: ${JSON.stringify(ap)}`);
        const si = await chamar(owner, "stock/implantation", "POST", "stock/implantation", {
          establishment_id: L2, emporio_product_id: prod.e, sealed: [{ presentation_id: ap.data.id, packages: 1 }], loose_qty: 0, unit_cost: 10,
        });
        if (si.status !== 201) throw new Error(`implantação de ${nome}: ${JSON.stringify(si)}`);
        return { ...prod, caixa: ap.data.id as string };
      };
      const perder = async (corpo: Dado) => {
        const r = await chamar(owner, "stock/loss", "POST", "stock/loss", { establishment_id: L2, reason: "avaria", ...corpo });
        if (r.status !== 201) throw new Error(`perda: ${JSON.stringify(r)}`);
      };
      const X = await comCaixa("Anula");
      await perder({ emporio_product_id: X.e, package_state: "avulso", quantity: 25 });
      const Z = await comCaixa("Zerado de fato");
      await perder({ emporio_product_id: Z.e, package_state: "lacrado", presentation_id: Z.caixa, quantity: 1 });
      await restringir(X.e, [L1]);
      await restringir(Z.e, [L1]);

      const linha = await linhaDoPar(L2, X.e);
      check("total zero com 1 caixa lacrada e avulso -25: a linha continua na L2", linha !== undefined, linha);
      check(
        "com total 0, avulso -25 e 1 caixa",
        linha?.total_qty === 0 && linha.loose_qty === -25 && linha.sealed?.length === 1 && linha.sealed[0].packages === 1,
        linha,
      );
      check("e marcada como fora das lojas do produto", linha?.outside_product_stores === true && linha.needs_restock === false, linha);
      const naFicha = ((await estoqueDoProduto(X.e)).data?.stores ?? []).find((l: Dado) => l.establishment_id === L2);
      check("a ficha do produto também a traz, marcada", naFicha?.outside_product_stores === true, naFicha);
      check("controle: total, avulso e lacrado zerados somem da L2", (await linhaDoPar(L2, Z.e)) === undefined, await linhaDoPar(L2, Z.e));
    });

    await rodar("10d. loja fora da lista aceita compra, transferência e produção (Q640)", async () => {
      const X = await novoProduto("Escrita fora");
      const insumo = await novoProduto("Escrita fora insumo");
      await restringir(X.e, [L1]);
      await restringir(insumo.e, [L1]);
      const marcado = async (nome: string, loja: string, saldo: number) => {
        const l = await linhaDoPar(loja, X.e);
        check(nome, l?.total_qty === saldo && l.outside_product_stores === true, l);
      };

      const compra = await chamar(owner, "purchases", "POST", "purchases", {
        operation_key: chaveDeTeste("m287-cp"), establishment_id: L2, supplier_id: A.fornecedorId, purchased_at: hojeSP().toISOString(), received: true,
        items: [{ emporio_product_id: X.e, presentation_id: X.p, quantity: 5, item_total: 50 }],
        payment: { kind: "a_prazo", due_date: "2027-03-10" },
      });
      check("compra recebida na L2 é aceita", compra.status === 201, compra);
      await marcado("e o saldo 5 aparece na L2, marcado", L2, 5);

      const envio = await chamar(owner, "transfers", "POST", "transfers", {
        operation_key: chaveDeTeste("m287-tr"), origin_establishment_id: L2, destination_establishment_id: L3,
        items: [{ emporio_product_id: X.e, quantity: 2 }],
      });
      check("transferência da L2 para a L3 é enviada", envio.status === 201, envio);
      const receb = await chamar(
        owner, "transfers/[id]/receive", "POST", `transfers/${envio.data?.id}/receive`,
        { items: (envio.data?.items ?? []).map((i: Dado) => ({ item_id: i.id, received_qty: Number(i.sent_qty) })) },
        envio.data?.id,
      );
      check("e recebida na L3", receb.status === 200, receb);
      await marcado("saldo 2 na L3, marcado", L3, 2);
      await marcado("e sobram 3 na L2, marcado", L2, 3);

      const comp = await chamar(
        owner, "products/[id]/composition", "PUT", `products/${X.e}/composition`,
        { reference_qty: 1, items: [{ component_emporio_product_id: insumo.e, quantity: 1 }] },
        X.e,
      );
      check("composição definida", comp.status === 200, comp);
      const si = await inicial(L3, insumo.e, 10);
      check("insumo lançado na L3, fora da lista dele", si.status === 201, si);
      const prod = await chamar(owner, "production", "POST", "production", {
        operation_key: chaveDeTeste("m287-pr"), establishment_id: L3, emporio_product_id: X.e, produced_qty: 4,
      });
      check("produção na L3 é aceita", prod.status === 201, prod);
      await marcado("a L3 passa a 6, marcado", L3, 6);
      check("e a lista do produto continua só a L1", igual(await linhasDe(X.e), [L1]), await linhasDe(X.e));
    });

    await rodar("10e. o limite guardado volta com a loja (Q648)", async () => {
      const X = await novoProduto("Limite volta");
      const lim = await limite(L2, X.e, 10, 20);
      check("mínimo 10 e máximo 20 na L2", lim.status === 200, lim);
      const sai = await definir(owner, [X.e], [L1]);
      check("tirar a L2 (saldo zero) é aceito", mudou(sai, [X.e]), sai);
      check("a linha da L2 some", (await linhaDoPar(L2, X.e)) === undefined);
      const volta = await definir(owner, [X.e], [L1, L2]);
      check("a L2 volta para a lista", mudou(volta, [X.e]), volta);
      const l = await linhaDoPar(L2, X.e);
      check("o mínimo 10 e o máximo 20 voltam a valer", l?.min_qty === 10 && l.max_qty === 20, l);
      check("e o par volta a pedir reposição de 20", l?.needs_restock === true && l.suggested_qty === 20, l);
      const pede = ((await repor(L2)).data ?? []).some((r: Dado) => r.emporio_product_id === X.e);
      check("e entra em Precisa repor da L2", pede === true);
    });

    await rodar("10f. produto criado pelo lançamento de nota nasce em todas", async () => {
      const { cnpjDeTeste, montarNfeXml } = await import("./_nfe-de-teste");
      const destinatario = cnpjDeTeste("55667788");
      const empresa = await P.emporioCompany.create({ data: { tenant_id: A.tenantId, name: "Empresa M287", document: destinatario } });
      const chave = montarNfeXml({
        emitente: { cnpj: cnpjDeTeste("30000001"), nome: "Fornecedor M287" }, destinatario: { cnpj: destinatario }, numero: 287, itens: [{ valor: 10000 }],
      }).chave;
      const Digitada = (await import("@/lib/actions/emporio-notas-digitada")) as Dado;
      const nota = await Digitada.digitarNotaAction(db, owner, {
        access_key: chave, company_id: empresa.id, supplier_name: "Fornecedor M287", issued_on: "2026-11-10",
        items: [{ description: "Item inventado", cfop: "5102", unit: "UN", quantity: 10, unit_price: 10, amount: 100 }],
      });
      if (!nota.ok) throw new Error(`nota: ${JSON.stringify(nota)}`);
      const r = await chamar(
        owner, "received-invoices/[id]/products", "POST", `received-invoices/${nota.data.id}/products`,
        { name: "M287 Pela nota", category_id: categoria.id, base_unit: "unidade" },
        nota.data.id,
      );
      check("o produto é criado pela nota", r.status === 201, r);
      const id = r.data?.product?.id as string;
      check("sem linha de loja na tabela", await semLinhaDeLoja(id), await linhasDe(id));
      const d = await detalhe(owner, id);
      check("detalhe: all_stores true e stores vazio", d.data?.all_stores === true && igual(d.data?.stores, []), d.data);
      for (const [n, loja] of [["L1", L1], ["L2", L2], ["L3", L3]] as const) {
        const l = await linhaDoPar(loja, id);
        check(`aparece no estoque da ${n}, sem marca`, l?.outside_product_stores === false, l);
      }
    });
  } finally {
    for (const id of tenants) await limparMundo(id);
  }
}

main()
  .catch((e) => {
    console.error(e);
    falhas += 1;
  })
  .finally(() => {
    console.log("\nPlacar:");
    for (const linha of placar) console.log(`  ${linha}`);
    console.log(falhas === 0 ? "\nM287 (Módulo 39, produto por loja): tudo passou" : `\nM287 (Módulo 39, produto por loja): ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  });
