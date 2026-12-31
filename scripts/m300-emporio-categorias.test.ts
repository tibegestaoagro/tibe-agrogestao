import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M300: Módulo 39 (Meu Empório), reunião de 29/12 (Q700): categorias de produto com cadastro.
 * Escrita da spec e do plano (D16, D17).
 *
 *   npx tsx scripts/m300-emporio-categorias.test.ts
 *
 * a: criar, renomear, arquivar, reativar. b: recusas. c, d: o nome antigo não volta. e, f: a de
 * máquinas. g: produto com categoria arquivada. h: quem pode. i: a lista da fazenda.
 */

import { limparMundo, montarMundo, novaMaquina, type AtorDeTeste } from "./_maquina-de-teste";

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
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 400)}`}`);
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

const INFORME = "Informe o nome da categoria.";
const ATE_60 = "O nome vai até 60 caracteres.";
const JA_EXISTE = "Já existe uma categoria com esse nome.";
const JA_ARQUIVADA = "Já existe uma categoria arquivada com esse nome. Reative a que existe.";
const DE_ORIGEM = (atual: string) => `Esse era o nome de origem da categoria ${atual}. Escolha outro nome.`;
const DE_SISTEMA = "A Gestão de Máquinas grava nesta categoria: ela pode ser renomeada, mas não arquivada.";

async function main() {
  console.log("🏷️  M300: Meu Empório, reunião de 29/12: categorias de produto");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const { prisma, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const { ensureProductCategories } = await import("@/lib/actions/products");
  const { rotuloDaAcao } = await import("@/lib/emporio/historico");
  const { emitirCookieTenant } = await import("./_sessao-cookie");
  const { withCookie } = await import("./_escopo-de-requisicao");
  const { vincularTodas, papelFiscal } = await import("./_emporio-papel");

  const tenants: string[] = [];
  const stamp = Date.now().toString(36);

  try {
    const A = await montarMundo("M300");
    tenants.push(A.tenantId);
    const { owner, L1 } = A;
    const db = A.db as Dado;
    const vendedor = A.vendSemChave;
    await P.tenantProfile.create({ data: { tenant_id: A.tenantId, profile_type: "fazenda", active: true } });
    const mkUser = async (sufixo: string, extra: Dado): Promise<AtorDeTeste> => {
      const u = await P.user.create({
        data: { tenant_id: A.tenantId, name: `M300 ${sufixo}`, email: `m300-${sufixo}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...extra },
      });
      return { id: u.id, role: "OPERADOR" };
    };
    const comChave = await mkUser("chave", { emporio_role: "vendedor", emporio_keys: ["cadastrar_produto"] });
    await vincularTodas(P, A.tenantId, [comChave.id], [L1]);
    const fiscal = await mkUser("fiscal", papelFiscal());
    await ensureProductCategories(db);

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
    /** `rota` a partir de `v1/`. Rota ausente vira uma resposta legível, sem derrubar a seção. */
    async function chamar(ator: AtorDeTeste, rota: string, metodo: string, url: string, corpo?: unknown, id?: string): Promise<Resposta> {
      let modulo: Dado;
      try {
        modulo = await import(`@/app/api/v1/${rota}/route`);
      } catch {
        return { status: 0, data: undefined, error: { code: "ROTA_AUSENTE" } };
      }
      const request = new Request(`http://localhost/api/v1/${url}`, {
        method: metodo,
        ...(corpo === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }),
      });
      const cookie = await cookieDe(ator);
      const res = (await withCookie(cookie, () => modulo[metodo](request, { params: Promise.resolve({ id: id ?? "" }) }))) as Response;
      const json = await res.json().catch(() => ({}));
      return { status: res.status, data: json.data, error: json.error };
    }

    const BASE = "emporio/product-categories";
    const listar = (ator: AtorDeTeste, arquivadas = false) =>
      chamar(ator, BASE, "GET", `${BASE}${arquivadas ? "?incluir_arquivadas=1&incluir_arquivados=1" : ""}`);
    const criar = (ator: AtorDeTeste, name: string) => chamar(ator, BASE, "POST", BASE, { name });
    const editar = (ator: AtorDeTeste, id: string, corpo: Dado) => chamar(ator, `${BASE}/[id]`, "PATCH", `${BASE}/${id}`, corpo, id);
    const linha = (id: string) => db.productCategory.findFirst({ where: { id } }) as Promise<Dado>;
    const porNome = (name: string) => db.productCategory.findMany({ where: { name } }) as Promise<Dado[]>;
    const retrato = async () =>
      JSON.stringify(((await db.productCategory.findMany({ orderBy: { id: "asc" } })) as Dado[]).map((c) => [c.id, c.name, c.origin_name, !!c.archived_at]));
    const historico = (action: string, id: string) => db.emporioAuditLog.findMany({ where: { action, target_id: id } }) as Promise<Dado[]>;
    const naLista = async (id: string, arquivadas = false) => (((await listar(owner, arquivadas)).data ?? []) as Dado[]).find((c) => c.id === id);
    /** Categoria direto no banco: a base das seções que não dependem da rota de criar. */
    const crua = async (name: string, extra: Dado = {}) => (await db.productCategory.create({ data: scoped({ name, ...extra }) })).id as string;

    async function recusa(nome: string, chamada: () => Promise<Resposta>, status: number, code: string, field: string, frase: string) {
      const antes = await retrato();
      const r = await chamada();
      check(
        `${nome}: ${status} ${code} em ${field}, "${frase}", nada gravado`,
        r.status === status && r.error?.code === code && r.error?.field === field && r.error?.message === frase && (await retrato()) === antes,
        r,
      );
    }

    // ============================================================ a
    await rodar("a. criar, renomear, arquivar e reativar", async () => {
      const r = await criar(owner, "  M300 Rações  ");
      check("cria: 201, nome sem as pontas", r.status === 201 && r.data?.name === "M300 Rações", r);
      check("a view: não arquivada, sem produtos, não é de sistema", r.data?.archived === false && r.data?.products_count === 0 && r.data?.system === false, r.data);
      const id = (r.data?.id as string) ?? "nenhuma";
      check("(Histórico) categoria.criar", (await historico("categoria.criar", id)).length === 1, await historico("categoria.criar", id));
      check("aparece na lista", !!(await naLista(id)));

      const ren = await editar(owner, id, { name: "M300 Nutrição" });
      check("renomeia: 200", ren.status === 200 && ren.data?.name === "M300 Nutrição", ren);
      check("(Histórico) categoria.editar", (await historico("categoria.editar", id)).length === 1);
      const arq = await editar(owner, id, { archived: true });
      check("arquiva: 200 com archived true", arq.status === 200 && arq.data?.archived === true && !!(await linha(id))?.archived_at, arq);
      check("(Histórico) categoria.arquivar", (await historico("categoria.arquivar", id)).length === 1);
      check("some da lista padrão", arq.status === 200 && !(await naLista(id)));
      check("e vem com incluir_arquivadas", (await naLista(id, true))?.archived === true, await naLista(id, true));
      const volta = await editar(owner, id, { archived: false });
      check("reativa: 200 com archived false", volta.status === 200 && volta.data?.archived === false && !!(await naLista(id)), volta);
      check("(Histórico) categoria.reativar", (await historico("categoria.reativar", id)).length === 1);
      const rot = rotuloDaAcao as unknown as (a: string) => string;
      const rotulos = ["categoria.criar", "categoria.editar", "categoria.arquivar", "categoria.reativar"].map(rot);
      check(
        "os quatro rótulos do Histórico",
        JSON.stringify(rotulos) === JSON.stringify(["Criou uma categoria", "Renomeou uma categoria", "Arquivou uma categoria", "Reativou uma categoria"]),
        rotulos,
      );
    });

    // ============================================================ b
    await rodar("b. as recusas", async () => {
      const ativa = await crua("M300 Ativa");
      await crua("M300 Guardada", { archived_at: new Date() });
      await crua("M300 Nome Novo", { origin_name: "M300 Nome de Nascença" });
      const outra = await crua("M300 Outra");
      for (const [onde, chamada] of [
        ["criar", (name: string) => criar(owner, name)],
        ["renomear", (name: string) => editar(owner, outra, { name })],
      ] as const) {
        await recusa(`${onde} com nome em branco`, () => chamada("   "), 422, "VALIDATION_ERROR", "name", INFORME);
        await recusa(`${onde} com 61 caracteres`, () => chamada("a".repeat(61)), 422, "VALIDATION_ERROR", "name", ATE_60);
        await recusa(`${onde} repetindo uma ativa, sem olhar maiúscula`, () => chamada("m300 ATIVA"), 409, "CATEGORIA_REPETIDA", "name", JA_EXISTE);
        await recusa(`${onde} repetindo uma arquivada`, () => chamada("M300 guardada"), 409, "CATEGORIA_REPETIDA", "name", JA_ARQUIVADA);
        await recusa(`${onde} com o nome de origem de outra`, () => chamada("m300 nome de nascença"), 409, "CATEGORIA_REPETIDA", "name", DE_ORIGEM("M300 Nome Novo"));
      }
      const sessenta = await criar(owner, "b".repeat(60));
      check("60 caracteres passam", sessenta.status === 201, sessenta);
      const caixa = await editar(owner, ativa, { name: "M300 ATIVA" });
      check("trocar só a maiúscula do próprio nome passa", caixa.status === 200 && caixa.data?.name === "M300 ATIVA", caixa);
      const nascida = (await porNome("M300 Nome Novo"))[0];
      const volta = await editar(owner, nascida.id, { name: "M300 Nome de Nascença" });
      check("voltar ao próprio nome de origem passa", volta.status === 200 && volta.data?.name === "M300 Nome de Nascença", volta);
    });

    // ============================================================ c
    await rodar("c. o nome antigo não volta", async () => {
      const outros = (await porNome("Outros"))[0];
      check('(controle) a categoria inicial "Outros" existe', !!outros, outros);
      const r1 = await editar(owner, outros.id, { name: "M300 Diversos" });
      await ensureProductCategories(db);
      check('renomeada pela rota: nenhuma "Outros" nova depois de ensureProductCategories', r1.status === 200 && (await porNome("Outros")).length === 0, [r1.status, await porNome("Outros")]);
      check('origin_name guarda "Outros"', (await linha(outros.id)).origin_name === "Outros", await linha(outros.id));
      const r2 = await editar(owner, outros.id, { name: "M300 Miudezas" });
      check('numa segunda renomeação, origin_name continua "Outros"', r2.status === 200 && (await linha(outros.id)).origin_name === "Outros", await linha(outros.id));

      // Sem a rota: só a leitura de ensureProductCategories (D17).
      const semente = ((await db.productCategory.findMany({ where: { archived_at: null, origin_name: null }, orderBy: { name: "asc" } })) as Dado[]).find(
        (c) => !c.name.startsWith("M300") && !c.name.startsWith("MAQ") && !/^b+$/.test(c.name) && c.name !== "Máquinas usadas",
      );
      await db.productCategory.update({ where: { id: semente.id }, data: { name: `M300 era ${semente.name}`, origin_name: semente.name } });
      const criadas = await ensureProductCategories(db);
      check(`com origin_name "${semente.name}" gravado, ensure não recria esse nome`, (await porNome(semente.name)).length === 0 && criadas === 0, { criadas, linhas: await porNome(semente.name) });
    });

    // ============================================================ d
    await rodar("d. a categoria inicial arquivada não volta", async () => {
      const inicial = ((await db.productCategory.findMany({ where: { archived_at: null, origin_name: null }, orderBy: { name: "desc" } })) as Dado[]).find(
        (c) => !c.name.startsWith("M300") && !c.name.startsWith("MAQ") && !/^b+$/.test(c.name) && c.name !== "Máquinas usadas",
      );
      const r = await editar(owner, inicial.id, { archived: true });
      const criadas = await ensureProductCategories(db);
      const linhas = await porNome(inicial.name);
      check(`arquivada "${inicial.name}" pela rota, ensure não a recria nem a reativa`, r.status === 200 && criadas === 0 && linhas.length === 1 && !!linhas[0].archived_at, [r.status, criadas, linhas]);
    });

    // ============================================================ e, f
    const categoriaDoProduto = async (emporioProductId: string) =>
      (await P.emporioProduct.findUnique({ where: { id: emporioProductId }, include: { product: true } })).product.category_id as string;
    const maquina = async () => {
      const m = (await novaMaquina(A)) as Dado;
      if (!m.ok) throw new Error(`máquina: ${JSON.stringify(m)}`);
      return categoriaDoProduto(m.data.emporio_product_id);
    };
    let idMaquinas = "";
    await rodar("e. a categoria de máquinas renomeada continua sendo a dela", async () => {
      idMaquinas = await maquina();
      check('(controle) a máquina usada cai em "Máquinas usadas"', (await linha(idMaquinas)).name === "Máquinas usadas", await linha(idMaquinas));
      const view = await naLista(idMaquinas);
      check("a lista a marca system true", view?.system === true, view);
      const ren = await editar(owner, idMaquinas, { name: "M300 Tratores usados" });
      check("pode ser renomeada: 200, ainda system", ren.status === 200 && ren.data?.name === "M300 Tratores usados" && ren.data?.system === true, ren);
      check('origin_name guarda "Máquinas usadas"', (await linha(idMaquinas)).origin_name === "Máquinas usadas", await linha(idMaquinas));
      // Garante o estado renomeado mesmo sem a rota: a leitura de categoriaDeMaquinas é julgada à parte (D17).
      await db.productCategory.update({ where: { id: idMaquinas }, data: { name: "M300 Tratores usados", origin_name: "Máquinas usadas" } });
      const total = await db.productCategory.count();
      const nova = await maquina();
      check("a máquina seguinte cai na categoria renomeada", nova === idMaquinas, [nova, idMaquinas, await linha(nova)]);
      check("sem categoria nova", (await db.productCategory.count()) === total && (await porNome("Máquinas usadas")).length === 0, await porNome("Máquinas usadas"));
    });

    await rodar("f. a categoria de máquinas não é arquivada", async () => {
      await recusa("arquivar a renomeada", () => editar(owner, idMaquinas, { archived: true }), 409, "CATEGORIA_DE_SISTEMA", "archived", DE_SISTEMA);
      check("(controle) ela segue ativa", (await linha(idMaquinas)).archived_at === null);
    });

    // ============================================================ g
    await rodar("g. produto com categoria arquivada", async () => {
      const k = await crua("M300 Vai arquivar");
      const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: "M300 Produto", category_id: k, base_unit: "unidade" });
      if (!prod.ok) throw new Error(`produto: ${JSON.stringify(prod)}`);
      const arq = await editar(owner, k, { archived: true });
      check("arquivada com produto: 200 e products_count 1", arq.status === 200 && arq.data?.archived === true && arq.data?.products_count === 1, arq);
      await db.productCategory.update({ where: { id: k }, data: { archived_at: new Date() } });
      const e = await Cat.editarProdutoEmporioAction(db, owner, prod.data.id, { name: "M300 Produto editado", category_id: k });
      check("(controle) editar e salvar com a mesma categoria passa", e.ok === true, e);
      check("(controle) o produto mantém a categoria", (await categoriaDoProduto(prod.data.id)) === k);
      const e2 = await Cat.editarProdutoEmporioAction(db, owner, prod.data.id, { name: "M300 Produto de novo" });
      check("(controle) editar sem mandar categoria também mantém", e2.ok === true && (await categoriaDoProduto(prod.data.id)) === k, e2);
    });

    // ============================================================ h
    await rodar("h. quem mexe nas categorias", async () => {
      const alvo = await crua("M300 Alvo de permissão");
      const antes = await retrato();
      const g = await listar(vendedor);
      check("Vendedor sem a chave: GET 403", g.status === 403, g);
      const p = await criar(vendedor, "M300 Do vendedor");
      check("Vendedor sem a chave: POST 403", p.status === 403, p);
      const e = await editar(vendedor, alvo, { name: "M300 Mexida" });
      check("Vendedor sem a chave: PATCH 403", e.status === 403, e);
      check("(controle) os 403 não gravaram nada", (await retrato()) === antes);
      check("Vendedor com a chave cadastrar_produto: GET 200", (await listar(comChave)).status === 200);
      const c = await criar(comChave, "M300 Com a chave");
      check("Vendedor com a chave: POST 201", c.status === 201, c);
      const ec = await editar(comChave, alvo, { name: "M300 Pela chave" });
      check("Vendedor com a chave: PATCH 200", ec.status === 200, ec);
      const f = await criar(fiscal, "M300 Do fiscal");
      check("quem tem entrada fiscal (papel Fiscal) também cria", f.status === 201, f);
    });

    // ============================================================ i
    await rodar("i. a lista da fazenda não traz a arquivada", async () => {
      const ativa = await crua("M300 Fazenda ativa");
      const guardada = await crua("M300 Fazenda guardada", { archived_at: new Date() });
      const r = await chamar(owner, "product-categories", "GET", "product-categories");
      const ids = ((r.data ?? []) as Dado[]).map((c) => c.id);
      check("(controle) GET /api/v1/product-categories: 200 com a ativa", r.status === 200 && ids.includes(ativa), r.status === 200 ? ids.length : r);
      check("(controle) e sem a arquivada", r.status === 200 && !ids.includes(guardada));
    });
  } finally {
    for (const id of tenants) {
      await P.emporioAuditLog.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await limparMundo(id);
    }
    await prisma.$disconnect();
  }

  console.log(`\nPlacar:\n  ${placar.join("\n  ")}`);
  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M300 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
