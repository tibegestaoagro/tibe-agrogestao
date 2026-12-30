import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M288: Módulo 39 (Empório), segmento do produto (Q632 a Q637), escrita da spec.
 *
 *   npx tsx scripts/m288-emporio-segmento-do-produto.test.ts
 *
 * 1: cadastro e isolamento. 2: nome e arquivar. 3: quem mexe no cadastro. 4: produto com segmentos.
 * 5: lote. 6: filtro em Produtos. 7: estoque com filtro e valor. 8: o que não muda.
 */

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

const JA_EXISTE = "Já existe um segmento com esse nome.";
const JA_EXISTE_ARQUIVADO = "Já existe um segmento arquivado com esse nome. Reative em vez de criar outro.";
const SEM_NOME = "Informe o nome do segmento.";
const NOME_LONGO = "O nome do segmento tem até 40 caracteres.";
const NADA_A_MUDAR = "Informe o que mudar.";
const SEM_CHAVE_DE_EDITAR = "Você não tem a chave para editar produto. Peça ao gestor da loja ou ao dono.";
const E_MAQUINA = "Este produto é uma máquina usada: mexa nele pela ficha, em Gestão de Máquinas.";
const SEM_SEGMENTO_ACHADO = "Segmento não encontrado.";
const SEM_PRODUTO = "Escolha pelo menos um produto.";
const MUITOS_PRODUTOS = "Escolha até 500 produtos por vez.";
const LOTE_VAZIO = "Marque o que acrescentar ou o que tirar.";
const LOTE_REPETIDO = "O mesmo segmento não pode ser acrescentado e tirado.";

/** Caminhos em variável: o módulo que ainda não existe não pode reprovar o `tsc`. */
const ROTA = "@/app/api/v1/emporio";
const TELA = "@/app/(dashboard)/emporio";

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const conjunto = (ids: string[]) => [...ids].sort();
const chaveDoNome = (nome: string) => nome.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const { prisma, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const { emitirCookieTenant } = await import("./_sessao-cookie");
  const { withCookie } = await import("./_escopo-de-requisicao");
  const { papelFiscal, vincularTodas } = await import("./_emporio-papel");

  const tenants: string[] = [];
  const stamp = Date.now().toString(36);
  try {
    const A = await montarMundo("M288");
    tenants.push(A.tenantId);
    const B = await montarMundo("M288B");
    tenants.push(B.tenantId);
    const { owner, db, L1, L2 } = A;
    const gestor = A.gestor;
    const semChave = A.vendSemChave;

    async function usuario(sufixo: string, extra: Dado): Promise<AtorDeTeste> {
      const u = await P.user.create({
        data: { tenant_id: A.tenantId, name: `M288 ${sufixo}`, email: `m288-${sufixo}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...extra },
      });
      return { id: u.id, role: "OPERADOR" };
    }
    const comChave = await usuario("com-chave", { emporio_role: "vendedor", emporio_keys: ["cadastrar_produto"] });
    const fiscal = await usuario("fiscal", papelFiscal());
    const caixa = await usuario("caixa", { emporio_role: "caixa", emporio_keys: [] });
    await vincularTodas(P, A.tenantId, [comChave.id, caixa.id], [L1]);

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
      let modulo: Dado;
      try {
        modulo = (await import(`${ROTA}/${rota}/route`)) as Dado;
      } catch (e) {
        throw new Error(`a rota ${rota} não carrega (ainda não existe?): ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
      }
      if (typeof modulo[metodo] !== "function") throw new Error(`a rota ${rota} não tem ${metodo}`);
      const request = new Request(`http://localhost/api/v1/emporio/${url}`, {
        method: metodo,
        ...(corpo === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }),
      });
      const cookie = await cookieDe(ator);
      const res = (await withCookie(cookie, () => modulo[metodo](request, { params: Promise.resolve({ id: id ?? "" }) }))) as Response;
      const json = await res.json().catch(() => ({}));
      return { status: res.status, data: json.data, error: json.error };
    }

    const segmentos = (ator: AtorDeTeste, arquivados = false) =>
      chamar(ator, "segments", "GET", arquivados ? "segments?incluir_arquivados=1" : "segments");
    const criar = (ator: AtorDeTeste, name: unknown) => chamar(ator, "segments", "POST", "segments", { name });
    const editar = (ator: AtorDeTeste, id: string, corpo: Dado) => chamar(ator, "segments/[id]", "PATCH", `segments/${id}`, corpo, id);
    const lote = (ator: AtorDeTeste, product_ids: string[], add_segment_ids: string[], remove_segment_ids: string[] = []) =>
      chamar(ator, "products/segments", "PUT", "products/segments", { product_ids, add_segment_ids, remove_segment_ids });
    const listar = (ator: AtorDeTeste, consulta = "") => chamar(ator, "products", "GET", `products${consulta ? `?${consulta}` : ""}`);
    const detalhe = (ator: AtorDeTeste, id: string) => chamar(ator, "products/[id]", "GET", `products/${id}`, undefined, id);
    const patchProduto = (ator: AtorDeTeste, id: string, corpo: Dado) => chamar(ator, "products/[id]", "PATCH", `products/${id}`, corpo, id);

    // ------------------------------------------------------------ o mundo
    const categoria = await (db as Dado).productCategory.create({ data: scoped({ name: `M288 categoria ${stamp}` }) });
    async function novoProduto(nome: string) {
      const r = await Cat.criarProdutoEmporioAction(db, owner, { name: `M288 ${nome}`, category_id: categoria.id, base_unit: "unidade" });
      if (!r.ok) throw new Error(`produto ${nome}: ${JSON.stringify(r)}`);
      const ap = await Cat.criarApresentacaoAction(db, owner, r.data.id, { name: "Unidade", base_qty: 1, is_sealed_package: false });
      if (!ap.ok) throw new Error(`apresentação ${nome}: ${JSON.stringify(ap)}`);
      return { e: r.data.id as string, p: ap.data.id as string, nome: `M288 ${nome}` };
    }
    /** Grava direto na tabela: produto, lista e estoque são julgados sem depender das rotas do cadastro. */
    async function fixarSegmento(nome: string, arquivado = false, tenantId = A.tenantId) {
      const s = await P.emporioSegment.create({
        data: { tenant_id: tenantId, name: nome, name_key: chaveDoNome(nome), archived_at: arquivado ? new Date() : null },
      });
      return s.id as string;
    }
    const arquivarDireto = (id: string) => P.emporioSegment.update({ where: { id }, data: { archived_at: new Date() } });
    async function ligar(produtoId: string, ...segmentIds: string[]) {
      await P.emporioProductSegment.createMany({
        data: segmentIds.map((segment_id) => ({ tenant_id: A.tenantId, emporio_product_id: produtoId, segment_id })),
      });
    }
    const ligacoes = async (produtoId: string) =>
      conjunto((await P.emporioProductSegment.findMany({ where: { emporio_product_id: produtoId } })).map((l: Dado) => l.segment_id));
    const historico = (action: string, targetId: string) =>
      P.emporioAuditLog.findMany({ where: { tenant_id: A.tenantId, action, target_id: targetId }, orderBy: { created_at: "asc" } }) as Promise<Dado[]>;
    const mudancaDe = (linha: Dado, campo: string) => (linha?.changes ?? []).find((c: Dado) => c.campo === campo);

    /** Segmentos, ligações e histórico das duas contas: o que uma recusa não pode mexer. */
    async function retrato() {
      const onde = { tenant_id: { in: tenants } };
      const segs = await P.emporioSegment.findMany({ where: onde, orderBy: { id: "asc" } });
      const lig = await P.emporioProductSegment.findMany({ where: onde });
      const hist = await P.emporioAuditLog.count({ where: onde });
      const produtos = await P.emporioProduct.count({ where: onde });
      return JSON.stringify([
        segs.map((s: Dado) => [s.id, s.name, s.archived_at]),
        conjunto(lig.map((l: Dado) => `${l.emporio_product_id}:${l.segment_id}`)),
        hist,
        produtos,
      ]);
    }
    async function recusa(nome: string, chamada: () => Promise<Resposta>, status: number, campo: string | null, frase?: string | RegExp) {
      const antes = await retrato();
      const r = await chamada();
      const campoOk = campo === null ? !r.error?.field : r.error?.field === campo;
      const fraseOk = frase === undefined || (typeof frase === "string" ? r.error?.message === frase : frase.test(String(r.error?.message)));
      check(`${nome}: ${status}${campo ? ` em ${campo}` : ""}${frase ? `, ${String(frase)}` : ""}`, r.status === status && campoOk && fraseOk, r);
      check(`${nome}: nada gravado`, (await retrato()) === antes);
    }

    // ============================================================ 1
    await rodar("1. cadastro e isolamento", async () => {
      const vazia = await segmentos(owner);
      check("a lista nasce vazia", vazia.status === 200 && igual(vazia.data, []), vazia);

      const r = await criar(owner, "Peças 1");
      check("POST responde 201", r.status === 201, r);
      check(
        "a view traz id, name, archived false e product_count 0",
        typeof r.data?.id === "string" && r.data.name === "Peças 1" &&r.data.archived === false && r.data.product_count === 0,
        r.data,
      );
      const id = r.data.id as string;
      check("a lista passa a trazê-lo", ((await segmentos(owner)).data ?? []).some((s: Dado) => s.id === id));

      const listaB = await segmentos(B.owner, true);
      check("o tenant B não vê o segmento do A", listaB.status === 200 && igual(listaB.data, []), listaB);
      await recusa("PATCH do B com o id do A (renomear)", () => editar(B.owner, id, { name: "Outro nome" }), 404, null, SEM_SEGMENTO_ACHADO);
      await recusa("PATCH do B com o id do A (arquivar)", () => editar(B.owner, id, { archived: true }), 404, null, SEM_SEGMENTO_ACHADO);
      await recusa("PATCH de id que não existe", () => editar(owner, "segmento-que-nao-existe", { name: "X" }), 404, null, SEM_SEGMENTO_ACHADO);
      const igualNoB = await criar(B.owner, "Peças 1");
      check("o B cria um segmento com o mesmo nome: 201", igualNoB.status === 201, igualNoB);

      // product_count: arquivado e máquina ficam de fora.
      const vivo = await novoProduto("Contagem vivo");
      const arquivado = await novoProduto("Contagem arquivado");
      const maq = (await novaMaquina(A)) as Dado;
      if (!maq.ok) throw new Error(`máquina: ${JSON.stringify(maq)}`);
      const maquina = (await P.emporioUsedMachine.findFirst({ where: { tenant_id: A.tenantId }, orderBy: { created_at: "desc" } })).emporio_product_id as string;
      await P.emporioProduct.update({ where: { id: arquivado.e }, data: { archived_at: new Date() } });
      for (const p of [vivo.e, arquivado.e, maquina]) await ligar(p, id);
      const contado = ((await segmentos(owner)).data ?? []).find((s: Dado) => s.id === id);
      check("product_count conta só o produto não arquivado que não é máquina (1)", contado?.product_count === 1, contado);
    });

    // ============================================================ 2
    await rodar("2. nome, arquivar e reativar", async () => {
      const r = await criar(owner, " Grãos   e  Cereais ");
      check('" Grãos   e  Cereais " é guardado como "Grãos e Cereais"', r.status === 201 && r.data?.name === "Grãos e Cereais", r);
      const id = r.data.id as string;
      await recusa("sem acento e em minúsculas", () => criar(owner, "graos e cereais"), 409, "name", JA_EXISTE);
      await recusa("em maiúsculas", () => criar(owner, "GRÃOS E CEREAIS"), 409, "name", JA_EXISTE);
      await recusa("só o espaçamento diferente", () => criar(owner, "  Grãos    e Cereais"), 409, "name", JA_EXISTE);
      await recusa("nome vazio", () => criar(owner, ""), 422, "name", SEM_NOME);
      await recusa("só espaços", () => criar(owner, "    "), 422, "name", SEM_NOME);
      await recusa("41 caracteres", () => criar(owner, "a".repeat(41)), 422, "name", NOME_LONGO);
      const quarenta = await criar(owner, `  ${"b".repeat(40)}  `);
      check("40 caracteres (com espaço nas pontas): 201", quarenta.status === 201 && quarenta.data?.name === "b".repeat(40), quarenta);

      const caixaAlta = await editar(owner, id, { name: "GRÃOS E CEREAIS" });
      check("renomear para o próprio nome com outra caixa: 200", caixaAlta.status === 200 && caixaAlta.data?.name === "GRÃOS E CEREAIS", caixaAlta);
      const ferramentas = await criar(owner, "Ferramentas");
      check("segundo segmento criado", ferramentas.status === 201, ferramentas);
      const fid = ferramentas.data.id as string;
      await recusa("renomear para o nome de outro", () => editar(owner, fid, { name: "graos e cereais" }), 409, "name", JA_EXISTE);
      await recusa("renomear para vazio", () => editar(owner, fid, { name: "   " }), 422, "name", SEM_NOME);
      await recusa("renomear para 41 caracteres", () => editar(owner, fid, { name: "a".repeat(41) }), 422, "name", NOME_LONGO);
      await recusa("PATCH sem name nem archived", () => editar(owner, fid, {}), 422, "name", NADA_A_MUDAR);

      const porNome = ((await segmentos(owner)).data ?? []).map((s: Dado) => s.name) as string[];
      check(
        "a lista vem por nome",
        porNome.length > 2 && igual(porNome, [...porNome].sort((a, b) => a.localeCompare(b, "pt-BR"))),
        porNome,
      );

      const arq = await editar(owner, id, { archived: true });
      check("arquivar: 200 com archived true", arq.status === 200 && arq.data?.archived === true, arq);
      check("some do GET sem a opção", !((await segmentos(owner)).data ?? []).some((s: Dado) => s.id === id));
      const com = ((await segmentos(owner, true)).data ?? []).find((s: Dado) => s.id === id);
      check("vem com archived true com a opção", com?.archived === true, com);
      await recusa("criar o nome do arquivado", () => criar(owner, "graos e cereais"), 409, "name", JA_EXISTE_ARQUIVADO);
      await recusa("renomear outro para o nome do arquivado", () => editar(owner, fid, { name: "Grãos e Cereais" }), 409, "name", JA_EXISTE_ARQUIVADO);

      const volta = await editar(owner, id, { archived: false });
      check("reativar: 200 com archived false", volta.status === 200 && volta.data?.archived === false, volta);
      check("e volta ao GET", ((await segmentos(owner)).data ?? []).some((s: Dado) => s.id === id));

      const antes = await P.emporioAuditLog.count({ where: { tenant_id: A.tenantId, target_id: fid } });
      const nada = await editar(owner, fid, { name: "Ferramentas", archived: false });
      check("PATCH que não muda nada: 200", nada.status === 200, nada);
      check("e não grava histórico", (await P.emporioAuditLog.count({ where: { tenant_id: A.tenantId, target_id: fid } })) === antes);

      const dois = await editar(owner, fid, { name: "Ferramentas e Peças", archived: true });
      check("PATCH com name e archived juntos: 200 com os dois", dois.status === 200 && dois.data?.name === "Ferramentas e Peças" && dois.data?.archived === true, dois);
      check("uma linha de histórico por mudança: editar", (await historico("segmento.editar", fid)).length === 1);
      check("e arquivar", (await historico("segmento.arquivar", fid)).length === 1);
    });

    // ============================================================ 3
    await rodar("3. quem mexe no cadastro (Q632) e o histórico (D17)", async () => {
      const r = await criar(gestor, "Peças");
      check("o Gestor cria: 201", r.status === 201, r);
      const id = r.data.id as string;
      for (const [n, ator] of [["Vendedor com chave", comChave], ["Vendedor sem chave", semChave], ["Fiscal", fiscal]] as const) {
        await recusa(`${n} no POST`, () => criar(ator, `Peças ${n}`), 403, null, /mexer nos segmentos/);
        await recusa(`${n} renomeando`, () => editar(ator, id, { name: "Outro" }), 403, null, /mexer nos segmentos/);
        await recusa(`${n} arquivando`, () => editar(ator, id, { archived: true }), 403, null, /mexer nos segmentos/);
        const l = await segmentos(ator);
        check(`${n} lê a lista: 200`, l.status === 200 && l.data.some((s: Dado) => s.id === id), l);
      }
      await recusa("Caixa lê a lista", () => segmentos(caixa), 403, null, /ver os segmentos/);
      await recusa("Caixa no POST", () => criar(caixa, "Peças do caixa"), 403, null);

      const n = await editar(gestor, id, { name: "Peças novas" });
      const a = await editar(gestor, id, { archived: true });
      const v = await editar(gestor, id, { archived: false });
      check("o Gestor renomeia, arquiva e reativa", n.status === 200 && a.status === 200 && v.status === 200, [n, a, v]);
      for (const acao of ["segmento.criar", "segmento.editar", "segmento.arquivar", "segmento.reativar"]) {
        const h = await historico(acao, id);
        check(`uma linha ${acao}, target_type segmento, pelo Gestor`, h.length === 1 && h[0].target_type === "segmento" && h[0].user_id === gestor.id, h);
      }
      const renomeou = (await historico("segmento.editar", id))[0];
      const m = (renomeou?.changes ?? [])[0];
      check(
        "o histórico do renomear traz o nome antes e depois",
        String(m?.antes) === "Peças" && String(m?.depois) === "Peças novas",
        renomeou?.changes,
      );
    });

    // ============================================================ 4
    await rodar("4. produto com segmentos (Q633, Q634)", async () => {
      const S1 = await fixarSegmento("Grãos 4");
      const S2 = await fixarSegmento("Ferramentas 4");
      const arqSemProduto = await fixarSegmento("Peças 4 arquivado", true);
      const doB = await fixarSegmento("Grãos 4 do B", false, B.tenantId);
      const corpo = (name: string, extra: Dado = {}) => ({ name: `M288 ${name}`, category_id: categoria.id, base_unit: "unidade", ...extra });
      const post = (ator: AtorDeTeste, c: Dado) => chamar(ator, "products", "POST", "products", c);

      const r = await post(owner, corpo("Com dois segmentos", { segment_ids: [S1, S2] }));
      check("POST com [S1, S2]: 201", r.status === 201, r);
      const id = r.data.id as string;
      check(
        "devolve segments com os dois, por nome (Ferramentas antes de Grãos)",
        igual(r.data.segments, [{ id: S2, name: "Ferramentas 4", archived: false }, { id: S1, name: "Grãos 4", archived: false }]),
        r.data?.segments,
      );
      check("e as ligações estão no banco", igual(await ligacoes(id), conjunto([S1, S2])));
      const sem = await post(owner, corpo("Sem o campo"));
      check("POST sem o campo: segments []", sem.status === 201 && igual(sem.data?.segments, []), sem);

      const so1 = await patchProduto(owner, id, { segment_ids: [S1] });
      check("PATCH com [S1] deixa só o S1", so1.status === 200 && igual(so1.data?.segments?.map((s: Dado) => s.id), [S1]) && igual(await ligacoes(id), [S1]), so1);
      const h = await historico("produto.editar", id);
      const m = mudancaDe(h[h.length - 1], "Segmentos");
      check(
        'produto.editar grava a mudança "Segmentos" com os nomes antes e depois',
        String(m?.antes).includes("Ferramentas 4") && String(m?.antes).includes("Grãos 4") &&
          String(m?.depois).includes("Grãos 4") && !String(m?.depois).includes("Ferramentas 4"),
        h[h.length - 1]?.changes,
      );
      const comSegmentos = async () => (await historico("produto.editar", id)).filter((l) => mudancaDe(l, "Segmentos")).length;
      const nMudancas = await comSegmentos();
      const repete = await patchProduto(owner, id, { segment_ids: [S1] });
      check("PATCH com o mesmo conjunto não conta como mudança", repete.status === 200 && (await comSegmentos()) === nMudancas, repete);

      await arquivarDireto(S1);
      const d = await detalhe(owner, id);
      check("arquivado o S1, o produto continua com ele, archived true", igual(d.data?.segments, [{ id: S1, name: "Grãos 4", archived: true }]), d.data?.segments);
      const outroCampo = await patchProduto(owner, id, { manufacturer: "M288 Fabricante" });
      check("PATCH sem segment_ids não mexe nos segmentos", outroCampo.status === 200 && igual(outroCampo.data?.segments?.map((s: Dado) => s.id), [S1]) && igual(await ligacoes(id), [S1]), outroCampo);
      const com2 = await patchProduto(owner, id, { segment_ids: [S2] });
      check("PATCH com [S2]: o produto tem o S1 arquivado e o S2", com2.status === 200 && igual(await ligacoes(id), conjunto([S1, S2])), com2);
      const comOsDois = await patchProduto(owner, id, { segment_ids: [S1, S2] });
      check("PATCH com [S1, S2], o arquivado que ele já tem: 200, igual", comOsDois.status === 200 && igual(await ligacoes(id), conjunto([S1, S2])), comOsDois);
      const vazio = await patchProduto(owner, id, { segment_ids: [] });
      check("PATCH com [] tira os ativos e o arquivado fica (D10)", vazio.status === 200 && igual(await ligacoes(id), [S1]), vazio);

      await recusa("arquivado que o produto não tem", () => patchProduto(owner, id, { segment_ids: [arqSemProduto] }), 404, "segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("id inventado", () => patchProduto(owner, id, { segment_ids: ["segmento-inventado"] }), 404, "segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("segmento de outra conta", () => patchProduto(owner, id, { segment_ids: [S2, doB] }), 404, "segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("POST com id inventado não cria o produto", () => post(owner, corpo("Não nasce", { segment_ids: ["segmento-inventado"] })), 404, "segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("POST com arquivado", () => post(owner, corpo("Não nasce 2", { segment_ids: [arqSemProduto] })), 404, "segment_ids");
      const nomeAntes = (await detalhe(owner, id)).data?.manufacturer;
      await recusa("PATCH com outro campo e segmento inventado", () => patchProduto(owner, id, { manufacturer: "M288 Outro", segment_ids: ["segmento-inventado"] }), 404, "segment_ids");
      check("e o outro campo também não foi gravado", (await detalhe(owner, id)).data?.manufacturer === nomeAntes);

      await recusa("Vendedor sem chave marcando", () => patchProduto(semChave, id, { segment_ids: [S2] }), 403, null, SEM_CHAVE_DE_EDITAR);
      const v = await patchProduto(comChave, id, { segment_ids: [S2] });
      check("Vendedor com chave: 200", v.status === 200 && igual(await ligacoes(id), conjunto([S1, S2])), v);

      // Formulário aberto com o segmento arquivado, reativado antes de salvar.
      const G = await fixarSegmento("Grãos 4 volta");
      const novo = await fixarSegmento("Peças 4 nova");
      const criado = await post(owner, corpo("Reativado", { segment_ids: [G] }));
      check("produto nasce com o Grãos", criado.status === 201, criado);
      const rid = criado.data.id as string;
      await arquivarDireto(G);
      const mantem = await patchProduto(owner, rid, { segment_ids: [G] });
      check("mandar o arquivado que o produto já tem é aceito e mantém a ligação", mantem.status === 200 && igual(await ligacoes(rid), [G]), mantem);
      const comNovo = await patchProduto(owner, rid, { segment_ids: [novo, G] });
      check("com o Grãos ainda arquivado, o ativo novo e o id dele: os dois ficam", comNovo.status === 200 && igual(await ligacoes(rid), conjunto([G, novo])), comNovo);
      await patchProduto(owner, rid, { segment_ids: [] });
      check("antes de reativar, o produto só tem o Grãos arquivado", igual(await ligacoes(rid), [G]));
      const reativa = await editar(owner, G, { archived: false });
      check("reativa o Grãos", reativa.status === 200, reativa);
      const salva = await patchProduto(owner, rid, { segment_ids: [novo, G] });
      check("reativado, salvar com o ativo novo e o id de Grãos: 200", salva.status === 200, salva);
      check(
        "e os dois ficam, ambos ativos",
        igual(await ligacoes(rid), conjunto([G, novo])) && igual(salva.data?.segments?.map((s: Dado) => [s.id, s.archived]), [[G, false], [novo, false]]),
        salva.data?.segments,
      );
    });

    // ============================================================ 5
    await rodar("5. lote (Q635)", async () => {
      const S1 = await fixarSegmento("Grãos 5");
      const S2 = await fixarSegmento("Ferramentas 5");
      const S3 = await fixarSegmento("Peças 5 arquivado", true);
      const doB = await fixarSegmento("Grãos 5 do B", false, B.tenantId);
      const [p1, p2, p3] = [await novoProduto("Lote 1"), await novoProduto("Lote 2"), await novoProduto("Lote 3")];
      const tres = [p1.e, p2.e, p3.e];
      const mudou = (r: Resposta, ids: string[]) => r.status === 200 && igual(conjunto(r.data?.changed ?? ["?"]), conjunto(ids));

      const um = await lote(owner, tres, [S1]);
      check("acrescentar o S1 aos três: changed com os três", mudou(um, tres), um);
      check("os três ficam com o S1", igual(await Promise.all(tres.map(ligacoes)), [[S1], [S1], [S1]]));
      const dois = await lote(owner, tres, [S1]);
      check("de novo: changed []", mudou(dois, []), dois);

      const troca = await lote(owner, [p1.e, p2.e], [S2], [S1]);
      check("acrescentar o S2 e tirar o S1 em dois: changed com os dois", mudou(troca, [p1.e, p2.e]), troca);
      check("os dois ficam só com o S2 e o terceiro intacto", igual(await Promise.all(tres.map(ligacoes)), [[S2], [S2], [S1]]));

      const h = await historico("produto.segmentos", p1.e);
      check("uma linha produto.segmentos por mudança no produto (2)", h.length === 2 && h.every((l) => l.target_type === "produto" && l.user_id === owner.id), h);
      const m = mudancaDe(h[1], "Segmentos");
      check(
        'com antes e depois em "Segmentos"',
        String(m?.antes).includes("Grãos 5") && !String(m?.antes).includes("Ferramentas 5") &&
          String(m?.depois).includes("Ferramentas 5") && !String(m?.depois).includes("Grãos 5"),
        h[1]?.changes,
      );
      check("o produto que não mudou tem uma linha só", (await historico("produto.segmentos", p3.e)).length === 1);

      const p4 = await novoProduto("Lote 4");
      const repetidos = await lote(owner, Array.from({ length: 501 }, () => p4.e), [S1, S1]);
      check("ids repetidos contam uma vez (501 vezes o mesmo não passa do limite)", mudou(repetidos, [p4.e]) && repetidos.data.changed.length === 1, repetidos);
      check("uma ligação e uma linha de histórico", (await ligacoes(p4.e)).length === 1 && (await historico("produto.segmentos", p4.e)).length === 1);
      const parcial = await lote(owner, [p3.e, p1.e], [S1]);
      check("quem já tem o que se acrescenta não entra em changed", mudou(parcial, [p1.e]), parcial);

      const muitos = Array.from({ length: 500 }, (_, i) => `inexistente-${i}`);
      await recusa("lista de produtos vazia", () => lote(owner, [], [S1]), 422, "product_ids", SEM_PRODUTO);
      await recusa("501 produtos", () => lote(owner, [p1.e, ...muitos], [S1]), 422, "product_ids", MUITOS_PRODUTOS);
      await recusa("exatamente 500 passa do limite e cai no produto não achado", () => lote(owner, muitos, [S1]), 404, "product_ids", "Produto não encontrado.");
      await recusa("as duas listas vazias", () => lote(owner, [p1.e], [], []), 422, "add_segment_ids", LOTE_VAZIO);
      await recusa("o mesmo segmento nas duas", () => lote(owner, [p1.e], [S1], [S1]), 422, "add_segment_ids", LOTE_REPETIDO);
      await recusa("acrescentar segmento inexistente", () => lote(owner, [p1.e], ["segmento-inventado"]), 404, "add_segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("acrescentar segmento arquivado", () => lote(owner, [p1.e], [S3]), 404, "add_segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("acrescentar segmento de outra conta", () => lote(owner, [p1.e], [doB]), 404, "add_segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("tirar segmento inexistente", () => lote(owner, [p1.e], [], ["segmento-inventado"]), 404, "remove_segment_ids", SEM_SEGMENTO_ACHADO);
      await recusa("produto inexistente junto de um bom", () => lote(owner, [p2.e, "produto-inventado"], [S1]), 404, "product_ids", "Produto não encontrado.");
      await recusa("produto de outra conta", () => lote(owner, [B.produto.e], [S1]), 404, "product_ids", "Produto não encontrado.");

      const maq = (await novaMaquina(A)) as Dado;
      if (!maq.ok) throw new Error(`máquina: ${JSON.stringify(maq)}`);
      const maquina = (await P.emporioUsedMachine.findFirst({ where: { tenant_id: A.tenantId }, orderBy: { created_at: "desc" } })).emporio_product_id as string;
      const [n1, n2] = [await novoProduto("Lote antes da máquina"), await novoProduto("Lote depois da máquina")];
      await recusa("máquina no meio recusa o lote inteiro", () => lote(owner, [n1.e, maquina, n2.e], [S1]), 422, "product_ids", E_MAQUINA);

      await P.emporioProduct.update({ where: { id: n1.e }, data: { archived_at: new Date() } });
      const arq = await lote(owner, [n1.e], [S1]);
      check("produto arquivado é aceito", mudou(arq, [n1.e]), arq);

      await ligar(n2.e, S3);
      const tira = await lote(owner, [n2.e], [], [S3]);
      check("tirar um segmento arquivado: 200", mudou(tira, [n2.e]) && (await ligacoes(n2.e)).length === 0, tira);

      await recusa("Vendedor sem chave", () => lote(semChave, [p2.e], [S1]), 403, null, SEM_CHAVE_DE_EDITAR);
      const g = await lote(gestor, [p2.e], [S1]);
      check("Gestor ligado só à L1: 200 (D9)", mudou(g, [p2.e]), g);
      const v = await lote(comChave, [p2.e], [], [S1]);
      check("Vendedor com chave: 200", mudou(v, [p2.e]), v);
      const f = await lote(fiscal, [p2.e], [S1]);
      check("Fiscal, que edita produto pela entrada fiscal: 200 (D9)", mudou(f, [p2.e]), f);
    });

    // ============================================================ 6
    await rodar("6. filtro de segmento em Produtos (Q636)", async () => {
      const S1 = await fixarSegmento("Grãos 6");
      const S2 = await fixarSegmento("Ferramentas 6");
      const alfa = await novoProduto("Seis Alfa");
      const beta = await novoProduto("Seis Beta");
      const gama = await novoProduto("Seis Gama");
      const delta = await novoProduto("Seis Delta");
      await ligar(alfa.e, S1, S2);
      await ligar(beta.e, S1);
      await ligar(delta.e, S1);
      await P.emporioProductStore.create({ data: { tenant_id: A.tenantId, emporio_product_id: beta.e, establishment_id: L2 } });
      const meus = [alfa.e, beta.e, gama.e, delta.e];
      const ids = async (consulta: string) => {
        const r = await listar(owner, consulta);
        if (r.status !== 200) throw new Error(`products?${consulta}: ${JSON.stringify(r)}`);
        return r.data.map((p: Dado) => p.id) as string[];
      };
      const soOs = (lista: string[], esperados: string[]) => igual(conjunto(lista), conjunto(esperados));

      const s1 = await ids(`segment_id=${S1}`);
      check("segment_id=S1 traz só os do S1, cada um uma vez", soOs(s1, [alfa.e, beta.e, delta.e]), s1.length);
      const none = await ids("segment_id=none");
      check("segment_id=none traz o sem ligação", none.includes(gama.e));
      check("e nenhum com segmento", !none.some((id) => [alfa.e, beta.e, delta.e].includes(id)), none.length);
      const porLoja = await ids(`segment_id=${S1}&establishment_id=${L1}`);
      check("com a loja L1 junto, sai o restrito à L2", soOs(porLoja, [alfa.e, delta.e]), porLoja.length);
      const busca = await ids(`segment_id=${S1}&q=Seis%20Gama`);
      check("com q de um produto de fora do segmento, lista vazia", busca.length === 0, busca.length);
      const os3 = await ids(`segment_id=${S1}&establishment_id=${L1}&q=Seis%20Delta`);
      check("segmento, loja e busca ao mesmo tempo", soOs(os3, [delta.e]), os3.length);
      const inventado = await listar(owner, "segment_id=segmento-inventado");
      check("id inventado: 200 e lista vazia (D13)", inventado.status === 200 && igual(inventado.data, []), inventado.status);

      const sem = await ids("");
      check("sem o filtro vêm os quatro", meus.every((id) => sem.includes(id)));
      const view = (await listar(owner)).data.find((p: Dado) => p.id === alfa.e);
      check(
        "a lista traz segments de cada produto, por nome",
        igual(view?.segments, [{ id: S2, name: "Ferramentas 6", archived: false }, { id: S1, name: "Grãos 6", archived: false }]),
        view?.segments,
      );

      await arquivarDireto(S1);
      const arq = await ids(`segment_id=${S1}`);
      check("id de segmento arquivado traz os produtos dele", soOs(arq, [alfa.e, beta.e, delta.e]), arq.length);
      const noneArq = await ids("segment_id=none");
      check('produto só com segmento arquivado não é "Sem segmento" (D12)', !noneArq.includes(beta.e) && noneArq.includes(gama.e));
    });

    // ============================================================ 7
    await rodar("7. estoque com filtro e valor (Q636, Q637)", async () => {
      const S1 = await fixarSegmento("Grãos 7");
      const S2 = await fixarSegmento("Ferramentas 7");
      const p1 = await novoProduto("Sete P1");
      const p2 = await novoProduto("Sete P2 negativo");
      const p3 = await novoProduto("Sete P3 sem custo");
      const p4 = await novoProduto("Sete P4 sem movimento");
      const p5 = await novoProduto("Sete P5 sem segmento");
      const p6 = await novoProduto("Sete P6 duas lojas");
      for (const p of [p1, p2, p3, p4]) await ligar(p.e, S1);
      await ligar(p6.e, S2);
      await P.establishment.update({ where: { id: L1 }, data: { allow_negative_stock: true } });

      const inicial = async (loja: string, id: string, loose_qty: number, unit_cost: number) => {
        const r = await chamar(owner, "stock/implantation", "POST", "stock/implantation", { establishment_id: loja, emporio_product_id: id, sealed: [], loose_qty, unit_cost });
        if (r.status !== 201) throw new Error(`estoque inicial: ${JSON.stringify(r)}`);
      };
      const perda = async (loja: string, id: string, quantity: number) => {
        const r = await chamar(owner, "stock/loss", "POST", "stock/loss", { establishment_id: loja, emporio_product_id: id, package_state: "avulso", quantity, reason: "avaria" });
        if (r.status !== 201) throw new Error(`perda: ${JSON.stringify(r)}`);
      };
      await inicial(L1, p1.e, 10, 2.5);
      await perda(L1, p2.e, 3);
      const cont = await chamar(owner, "stock/count", "POST", "stock/count", { establishment_id: L1, emporio_product_id: p3.e, sealed: [], loose_qty: 4, reason: "M288 contagem" });
      if (cont.status !== 201) throw new Error(`contagem: ${JSON.stringify(cont)}`);
      await inicial(L1, p5.e, 5, 4);
      await perda(L2, p1.e, 4);
      await inicial(L1, p6.e, 4, 2.5);
      await inicial(L2, p6.e, 2, 2.5);

      const ler = async (url: string, rota: "stock" | "stock/consolidated" = "stock") => {
        const r = await chamar(owner, rota, "GET", url);
        if (r.status !== 200) throw new Error(`${url}: ${JSON.stringify(r)}`);
        return r.data as Dado[];
      };
      const linha = (linhas: Dado[], id: string) => linhas.find((l) => l.emporio_product_id === id);
      const idsDe = (linhas: Dado[]) => conjunto(linhas.map((l) => l.emporio_product_id));
      const campos = (l: Dado) => [l?.stock_value, l?.no_cost_stores, l?.negative_stores];

      const noS1 = await ler(`stock?establishment_id=${L1}&segment_id=${S1}`);
      check("L1 com segment_id=S1 traz P1 a P4 e mais nada", igual(idsDe(noS1), conjunto([p1.e, p2.e, p3.e, p4.e])), noS1.map((l) => l.product_name ?? l.emporio_product_id));
      check("P1 (10 a 2,50): valor 25, contadores 0", igual(campos(linha(noS1, p1.e)), [25, 0, 0]), linha(noS1, p1.e));
      check("P2 (saldo negativo): valor nulo, negative_stores 1", igual(campos(linha(noS1, p2.e)), [null, 0, 1]), linha(noS1, p2.e));
      check("P3 (saldo sem custo): valor nulo, no_cost_stores 1", igual(campos(linha(noS1, p3.e)), [null, 1, 0]), linha(noS1, p3.e));
      check("P4 (sem movimento): valor 0, contadores 0", igual(campos(linha(noS1, p4.e)), [0, 0, 0]), linha(noS1, p4.e));

      const none = await ler(`stock?establishment_id=${L1}&segment_id=none`);
      check("segment_id=none traz o P5 (valor 20)", linha(none, p5.e)?.stock_value === 20, linha(none, p5.e));
      check("e nenhum dos com segmento", ![p1, p2, p3, p4, p6].some((p) => linha(none, p.e) !== undefined), none.length);

      const tudo = await ler(`stock?establishment_id=${L1}`);
      check("sem segment_id vêm todos, com os com e os sem segmento", [p1, p2, p3, p4, p5, p6].every((p) => linha(tudo, p.e) !== undefined) && linha(tudo, A.produto.e) !== undefined, tudo.length);
      check(
        "e toda linha traz os três campos novos",
        tudo.length > 0 && tudo.every((l) => "stock_value" in l && typeof l.no_cost_stores === "number" && typeof l.negative_stores === "number"),
        tudo[0],
      );
      check("o produto do mundo (10 a 25) vale 250 sem filtro", linha(tudo, A.produto.e)?.stock_value === 250, linha(tudo, A.produto.e));

      const cons = await ler(`stock/consolidated?segment_id=${S1}`, "stock/consolidated");
      check("consolidado com S1 traz P1 a P4 e mais nada", igual(idsDe(cons), conjunto([p1.e, p2.e, p3.e, p4.e])), cons.length);
      check("P1 negativo na L2: valor continua 25, negative_stores 1", igual(campos(linha(cons, p1.e)), [25, 0, 1]), linha(cons, p1.e));
      check("consolidado do P3: nulo, no_cost_stores 1", igual(campos(linha(cons, p3.e)), [null, 1, 0]), linha(cons, p3.e));
      check("consolidado do P2: nulo, negative_stores 1", igual(campos(linha(cons, p2.e)), [null, 0, 1]), linha(cons, p2.e));
      const cons2 = await ler(`stock/consolidated?segment_id=${S2}`, "stock/consolidated");
      check("com duas lojas com saldo, o valor é a soma delas (15)", igual(idsDe(cons2), [p6.e]) && igual(campos(cons2[0]), [15, 0, 0]), cons2);
      const consNone = await ler("stock/consolidated?segment_id=none", "stock/consolidated");
      check("consolidado com none traz o P5 e nenhum com segmento", linha(consNone, p5.e) !== undefined && linha(consNone, p1.e) === undefined, consNone.length);

      check("id inventado no estoque: lista vazia", igual(await ler(`stock?establishment_id=${L1}&segment_id=segmento-inventado`), []));
      await arquivarDireto(S1);
      const arq = await ler(`stock?establishment_id=${L1}&segment_id=${S1}`);
      check("segmento arquivado continua filtrando o estoque", igual(idsDe(arq), conjunto([p1.e, p2.e, p3.e, p4.e])), arq.length);

      // D14: a mesma conta de Estatísticas. O par zerado só vira linha lá quando vendeu no período.
      const p7 = await novoProduto("Sete P7 zerado");
      await inicial(L1, p7.e, 2, 10);
      const preco = await Cat.definirPrecoAction(db, owner, { establishment_id: L1, presentation_id: p7.p, price: 25 });
      if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);
      const { abrirTurnoDeTeste } = await import("./_emporio-turno");
      await abrirTurnoDeTeste(db, owner, L1);
      const venda = await chamar(owner, "sales", "POST", "sales", {
        operation_key: chaveDeTeste("m288-vd"), establishment_id: L1, customer_id: A.clienteId,
        items: [{ emporio_product_id: p7.e, presentation_id: p7.p, quantity: 2, unit_price: 25 }],
        payments: [{ kind: "dinheiro", amount: 50 }],
      });
      if (venda.status !== 201) throw new Error(`venda: ${JSON.stringify(venda)}`);

      const Res = (await import("@/lib/actions/emporio-estoque-resultado")) as Dado;
      const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
      async function paridade(modo: string, pares: [string, string, string][]) {
        const res = await Res.lerEstoqueDoPeriodoAction(db, owner, { from: hoje, to: hoje });
        if (!res.ok) throw new Error(`resultado do estoque: ${JSON.stringify(res)}`);
        const porLoja = new Map([[L1, await ler(`stock?establishment_id=${L1}`)], [L2, await ler(`stock?establishment_id=${L2}`)]]);
        for (const [rotulo, loja, produto] of pares) {
          const deLa = res.data.linhas.find((l: Dado) => l.establishment_id === loja && l.emporio_product_id === produto);
          const daqui = linha(porLoja.get(loja) as Dado[], produto);
          check(
            `custo por ${modo}, ${rotulo}: stock_value igual ao de Estatísticas`,
            deLa !== undefined && daqui !== undefined && daqui.stock_value === deLa.value,
            { estoque: daqui?.stock_value, estatisticas: deLa?.value, linha: deLa !== undefined },
          );
        }
        return porLoja;
      }
      await paridade("loja", [
        ["positivo", L1, p1.e],
        ["negativo na L2", L2, p1.e],
        ["negativo", L1, p2.e],
        ["sem custo", L1, p3.e],
        ["zerado", L1, p7.e],
      ]);

      // Custo por empresa: as duas lojas são da mesma, com custos 2 e 4, e a média 3 vale nas duas.
      const empresas = await P.establishment.findMany({ where: { id: { in: [L1, L2] } }, select: { company_id: true } });
      check("as duas lojas são da mesma empresa", empresas.length === 2 && empresas[0].company_id === empresas[1].company_id, empresas);
      const p8 = await novoProduto("Sete P8 empresa");
      await inicial(L1, p8.e, 10, 2);
      await inicial(L2, p8.e, 10, 4);
      await P.emporioSettings.upsert({ where: { tenant_id: A.tenantId }, create: { tenant_id: A.tenantId, cost_scope: "empresa" }, update: { cost_scope: "empresa" } });
      try {
        const porLoja = await paridade("empresa", [
          ["L1", L1, p8.e],
          ["L2", L2, p8.e],
          ["zerado", L1, p7.e],
          ["negativo", L1, p2.e],
          ["sem custo", L1, p3.e],
        ]);
        const valores = [L1, L2].map((l) => linha(porLoja.get(l) as Dado[], p8.e)?.stock_value);
        check("no modo empresa, 10 unidades valem 30 nas duas lojas (e não 20 e 40)", igual(valores, [30, 30]), valores);
      } finally {
        await P.emporioSettings.update({ where: { tenant_id: A.tenantId }, data: { cost_scope: "loja" } });
      }

      // Três lojas, o mesmo valor em cada: o Gestor de duas soma só as dele quando pede (`so_lojas_do_ator`).
      const Lojas = (await import("@/lib/actions/emporio-estoque")) as Dado;
      const terceira = await Cat.criarEstabelecimentoAction(db, owner, { name: "MAQ M288 Loja 3" });
      if (!terceira.ok) throw new Error(`loja 3: ${JSON.stringify(terceira)}`);
      const L3 = terceira.data.id as string;
      await P.establishment.update({ where: { id: L3 }, data: { allow_negative_stock: true } });
      const deDuas = await usuario("gestor-duas", { emporio_role: "gestor", emporio_keys: [] });
      await vincularTodas(P, A.tenantId, [deDuas.id], [L1, L2]);
      const deNenhuma = await usuario("gestor-nenhuma", { emporio_role: "gestor", emporio_keys: [] });
      const S3 = await fixarSegmento("Peças 7 três lojas");
      const p9 = await novoProduto("Sete P9 três lojas");
      const p10 = await novoProduto("Sete P10 negativo fora");
      await ligar(p9.e, S3);
      await ligar(p10.e, S3);
      for (const loja of [L1, L2, L3]) await inicial(loja, p9.e, 10, 2.5);
      await perda(L3, p10.e, 2);

      const somar = async (ator: AtorDeTeste, so?: boolean) => {
        const res = await Lojas.estoqueConsolidadoAction(db, ator, { segment_id: S3, ...(so === undefined ? {} : { so_lojas_do_ator: so }) });
        if (!res.ok) throw new Error(`consolidado: ${JSON.stringify(res)}`);
        return res.data as Dado[];
      };
      const nove = (linhas: Dado[]) => linha(linhas, p9.e);
      const semOpcao = await somar(deDuas);
      check("Gestor de duas lojas sem a opção vê a empresa inteira: 75 (Q128)", nove(semOpcao)?.stock_value === 75 && linha(semOpcao, p10.e)?.negative_stores === 1, semOpcao);
      const soDele = await somar(deDuas, true);
      check("com so_lojas_do_ator, o valor é o das duas: 50", nove(soDele)?.stock_value === 50 && nove(soDele)?.total_qty === 20, soDele);
      check("e a loja negativa que não é dele não é contada", (linha(soDele, p10.e)?.negative_stores ?? 0) === 0, linha(soDele, p10.e));
      const doGestor = await Res.lerEstoqueDoPeriodoAction(db, deDuas, { from: hoje, to: hoje });
      if (!doGestor.ok) throw new Error(`resultado do gestor: ${JSON.stringify(doGestor)}`);
      const nasEstatisticas = (doGestor.data.linhas as Dado[]).filter((l) => l.emporio_product_id === p9.e).reduce((s, l) => s + (l.value ?? 0), 0);
      check("e bate com o de Estatísticas para o mesmo Gestor e produto", nasEstatisticas === 50 && nove(soDele)?.stock_value === nasEstatisticas, [nove(soDele)?.stock_value, nasEstatisticas]);
      const donoSem = await somar(owner);
      const donoCom = await somar(owner, true);
      check("para o Dono, com e sem a opção dão o mesmo (75)", nove(donoSem)?.stock_value === 75 && igual(donoSem, donoCom), [nove(donoSem), nove(donoCom)]);
      const semLoja = await somar(deNenhuma, true);
      check("Gestor sem loja nenhuma, com a opção: lista vazia", igual(semLoja, []), semLoja);

      const Custo = (await import("@/lib/emporio/estoque-a-custo")) as Dado;
      const frases = (no_cost: number, negative: number) =>
        [Custo.frasesDoQueFicaFora?.({ value: null, products: 3, no_cost, negative }) ?? "(sem a função)"].flat().join(" | ");
      for (const [n, nome] of [[1, "1 linha"], [2, "2 linhas"]] as const) {
        check(`frase sem custo médio, ${nome}`, frases(n, 0).includes(`${nome} com saldo e sem custo médio: o valor fica fora do total.`), frases(n, 0));
        check(`frase saldo negativo, ${nome}`, frases(0, n).includes(`${nome} com saldo negativo: o valor fica fora do total.`), frases(0, n));
      }
      const nota = (no_cost_stores: number, negative_stores: number) =>
        typeof Custo.notaDoValor === "function" ? Custo.notaDoValor({ no_cost_stores, negative_stores }) : "(sem a função)";
      for (const [semCusto, negativas, esperado] of [
        [0, 1, "Fora do valor: 1 loja com saldo negativo"],
        [0, 2, "Fora do valor: 2 lojas com saldo negativo"],
        [1, 0, "Fora do valor: 1 loja sem custo médio"],
        [2, 0, "Fora do valor: 2 lojas sem custo médio"],
        [2, 1, "Fora do valor: 1 loja com saldo negativo e 2 lojas sem custo médio"],
        [1, 2, "Fora do valor: 2 lojas com saldo negativo e 1 loja sem custo médio"],
        [0, 0, null],
      ] as const) {
        check(`notaDoValor(sem custo ${semCusto}, negativas ${negativas}) = ${esperado}`, nota(semCusto, negativas) === esperado, nota(semCusto, negativas));
      }

      const resumir = Custo.resumirValorEmEstoque;
      check("resumirValorEmEstoque existe", typeof resumir === "function");
      if (typeof resumir !== "function") return;
      const r = resumir(noS1);
      check("resumo da L1 no S1: value 25, products 4, no_cost 1, negative 1", r.value === 25 && r.products === 4 && r.no_cost === 1 && r.negative === 1, r);
      check("lista vazia: value nulo, products 0", resumir([]).value === null && resumir([]).products === 0, resumir([]));
      const semValor = resumir([{ stock_value: null, no_cost_stores: 2, negative_stores: 3 }]);
      check("só linha sem valor: value nulo, contadores somados por loja", semValor.value === null && semValor.no_cost === 2 && semValor.negative === 3, semValor);
      const zero = resumir([{ stock_value: 0, no_cost_stores: 0, negative_stores: 0 }]);
      check("linha com valor zero: value 0, não nulo", zero.value === 0, zero);
      const centavos = resumir([0.1, 0.2].map((v) => ({ stock_value: v, no_cost_stores: 0, negative_stores: 0 })));
      check("soma em centavos: 0,10 + 0,20 = 0,30", centavos.value === 0.3, centavos);
    });

    // ============================================================ 8
    await rodar("8. o que não muda", async () => {
      const x = await novoProduto("Oito venda");
      const y = await novoProduto("Oito venda arquivado");
      const Catalogo = (await import(`${TELA}/_components/catalogo-venda`)) as Dado;
      const Etiquetas = (await import(`${TELA}/produtos/etiquetas/_dados`)) as Dado;
      const catalogo = async () => conjunto((await Catalogo.carregarCatalogoDeVenda(db, [L1, L2])).produtos.map((p: Dado) => p.id));
      const etiquetas = async () => conjunto((await Etiquetas.itensDeEtiqueta(db, [L1, L2])).map((i: Dado) => i.id));
      const antesCat = await catalogo();
      const antesEtq = await etiquetas();
      check("o catálogo e as etiquetas têm os produtos antes", antesCat.includes(x.e) && antesEtq.includes(x.p) && antesCat.includes(y.e) && antesEtq.includes(y.p));

      await ligar(x.e, await fixarSegmento("Grãos 8"));
      await ligar(y.e, await fixarSegmento("Peças 8 arquivado", true));
      check("os segmentos foram marcados", (await ligacoes(x.e)).length === 1 && (await ligacoes(y.e)).length === 1);
      const depoisCat = await catalogo();
      const depoisEtq = await etiquetas();
      check("carregarCatalogoDeVenda devolve os mesmos produtos", igual(depoisCat, antesCat), [antesCat.length, depoisCat.length]);
      check("itensDeEtiqueta devolve os mesmos itens", igual(depoisEtq, antesEtq), [antesEtq.length, depoisEtq.length]);

      const b = await listar(B.owner);
      // Os segmentos que as seções 1 e 4 em diante criaram no B não estão ligados a produto nenhum.
      check(
        "no tenant B, GET products traz segments [] em todos",
        b.status === 200 && b.data.length > 0 && b.data.every((p: Dado) => igual(p.segments, [])),
        b.data?.[0],
      );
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
    console.log(falhas === 0 ? "\nM288 (Módulo 39, segmento do produto): tudo passou" : `\nM288 (Módulo 39, segmento do produto): ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  });
