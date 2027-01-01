import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M249: a máquina usada fica fora das listas comuns de produto e dentro do Vender.
 * A parte estática obriga todo leitor novo de EmporioProduct a decidir.
 * Roda: `npm run test:m249` (precisa do Redis local).
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { chaveDeTeste, limparMundo, montarMundo, novaMaquina } from "./_maquina-de-teste";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 300)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 5).join(" | ") : String(e));
  }
}

/**
 * Quem lê EmporioProduct em lista sem `NAO_E_MAQUINA`, e por quê. `chamadas` é o
 * número de leituras sem o filtro naquela função: uma a mais (ou a menos) reprova.
 */
const MOSTRA_MAQUINA: { arquivo: string; funcao: string; chamadas: number; motivo: string }[] = [
  { arquivo: "app/(dashboard)/emporio/_components/catalogo-venda.ts", funcao: "carregarCatalogoDeVenda", chamadas: 1, motivo: "é o Vender e o orçamento: a máquina se vende por ali" },
  { arquivo: "lib/actions/emporio-compras.ts", funcao: "planejarCompra", chamadas: 1, motivo: "lê os ids já escolhidos (a compra da máquina nasce pela ficha)" },
  { arquivo: "lib/actions/emporio-compras.ts", funcao: "receberCompraAction", chamadas: 1, motivo: "lê os ids dos itens da compra gravada" },
  { arquivo: "lib/actions/emporio-estoque.ts", funcao: "recusaSeUnidadeMudou", chamadas: 1, motivo: "relê por id os produtos da operação" },
  { arquivo: "lib/actions/emporio-itens.ts", funcao: "apurarLinhasDoPeriodo", chamadas: 1, motivo: "itens vendidos: ids das vendas, a máquina aparece" },
  { arquivo: "lib/actions/emporio-itens.ts", funcao: "lerResultadoPorItemAction", chamadas: 2, motivo: "itens vendidos: a busca por nome e o nome dos grupos mostram a máquina" },
  { arquivo: "lib/actions/emporio-notas.ts", funcao: "escolhasDosItens", chamadas: 1, motivo: "nome por id do que já foi lançado" },
  { arquivo: "lib/actions/emporio-notas.ts", funcao: "lancarNotaAction", chamadas: 2, motivo: "lê por id os produtos escolhidos e relê o material na transação (Q714)" },
  { arquivo: "app/(dashboard)/emporio/compras/notas/[id]/page.tsx", funcao: "NotaRecebidaPage", chamadas: 1, motivo: "só uso e consumo (Q715): máquina é sempre venda, o tipo dela não se edita" },
  { arquivo: "lib/actions/emporio-notas.ts", funcao: "sugerirItens", chamadas: 1, motivo: "confere por id se o produto já escolhido no item foi arquivado" },
  { arquivo: "lib/actions/emporio-producao.ts", funcao: "definirComposicaoAction", chamadas: 1, motivo: "lê os ids enviados; a máquina já é recusada antes" },
  { arquivo: "lib/actions/emporio-producao.ts", funcao: "criarComposicaoDaReceitaAction", chamadas: 1, motivo: "lê os ids da composição; a máquina não entra em composição" },
  { arquivo: "lib/actions/emporio-produto-lojas.ts", funcao: "definirLojasDosProdutosAction", chamadas: 1, motivo: "lê os ids enviados; a máquina é recusada em seguida" },
  { arquivo: "lib/actions/emporio-segmentos.ts", funcao: "definirSegmentosDosProdutosAction", chamadas: 1, motivo: "lê os ids enviados; a máquina é recusada em seguida" },
  { arquivo: "lib/actions/emporio-relatorios.ts", funcao: "relatorioDeVendasAction",chamadas: 1, motivo: "vendas por produto: a máquina vendida aparece" },
  { arquivo: "lib/actions/emporio-relatorios.ts", funcao: "curvaAbcAction", chamadas: 1, motivo: "curva ABC: a máquina vendida aparece" },
  { arquivo: "lib/actions/emporio-resultado.ts", funcao: "produtosDoMesAction", chamadas: 1, motivo: "Resultado: a máquina vendida aparece" },
  { arquivo: "lib/actions/emporio-transferencias.ts", funcao: "enviarTransferenciaAction", chamadas: 1, motivo: "lê os ids enviados; a máquina é recusada em seguida" },
  { arquivo: "lib/actions/emporio-transferencias.ts", funcao: "produtosDe", chamadas: 1, motivo: "lê os ids da transferência gravada" },
  { arquivo: "lib/emporio/precificar.ts", funcao: "precificarItens", chamadas: 1, motivo: "preço dos ids da venda" },
];

const LEITURAS = new Set(["findMany", "count", "groupBy"]);
const SRC = join(process.cwd(), "src");

function arquivosTs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const caminho = join(dir, e.name);
    if (e.isDirectory()) return e.name === "generated" ? [] : arquivosTs(caminho);
    return /\.tsx?$/.test(e.name) ? [caminho] : [];
  });
}

function nomeDaFuncao(no: ts.Node): string {
  for (let n: ts.Node | undefined = no.parent; n; n = n.parent) {
    if (ts.isFunctionDeclaration(n) && n.name) return n.name.text;
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent)) return n.parent.name.getText();
  }
  return "(fora de função)";
}

/**
 * O identificador tem de estar nos argumentos DA CHAMADA: import e comentário não contam.
 * Limite: basta aparecer, mesmo dentro de um `NOT` ou de um só ramo de `OR`, onde não filtra a máquina.
 */
function usaOFiltro(no: ts.Node): boolean {
  if (ts.isIdentifier(no) && no.text === "NAO_E_MAQUINA") return true;
  return no.forEachChild((f) => (usaOFiltro(f) ? true : undefined)) ?? false;
}

function parteEstatica() {
  const semFiltro = new Map<string, number>();
  let total = 0;
  for (const caminho of arquivosTs(SRC)) {
    const texto = readFileSync(caminho, "utf8");
    if (!texto.includes("emporioProduct")) continue;
    const fonte = ts.createSourceFile(caminho, texto, ts.ScriptTarget.Latest, true);
    const arquivo = relative(SRC, caminho).replaceAll("\\", "/");
    const visitar = (no: ts.Node) => {
      if (
        ts.isCallExpression(no) &&
        ts.isPropertyAccessExpression(no.expression) &&
        LEITURAS.has(no.expression.name.text) &&
        ts.isPropertyAccessExpression(no.expression.expression) &&
        no.expression.expression.name.text === "emporioProduct"
      ) {
        total += 1;
        if (!no.arguments.some(usaOFiltro)) {
          const k = `${arquivo}#${nomeDaFuncao(no)}`;
          semFiltro.set(k, (semFiltro.get(k) ?? 0) + 1);
        }
      }
      no.forEachChild(visitar);
    };
    visitar(fonte);
  }

  check("a varredura achou leituras de EmporioProduct", total > 20, total);
  const listadas = new Map(MOSTRA_MAQUINA.map((m) => [`${m.arquivo}#${m.funcao}`, m.chamadas]));
  const semDecisao = [...semFiltro].filter(([k, n]) => n > (listadas.get(k) ?? 0));
  check("toda leitura sem NAO_E_MAQUINA tem linha em MOSTRA_MAQUINA", semDecisao.length === 0, undefined);
  for (const [k, n] of semDecisao) console.log(`      sem decisão: ${k} (${n} chamada(s), ${listadas.get(k) ?? 0} listada(s))`);
  const velhas = [...listadas].filter(([k, n]) => (semFiltro.get(k) ?? 0) < n);
  check("nenhuma linha da lista sobrou sem chamada", velhas.length === 0, undefined);
  for (const [k, n] of velhas) console.log(`      linha velha: ${k} (listada com ${n}, achada(s) ${semFiltro.get(k) ?? 0})`);
}

async function parteComBanco() {
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const Est = (await import("@/lib/actions/emporio-estoque")) as Dado;
  const Res = (await import("@/lib/actions/emporio-estoque-resultado")) as Dado;
  const Comp = (await import("@/lib/actions/emporio-compras")) as Dado;
  const Passos = (await import("@/lib/actions/emporio-primeiros-passos")) as Dado;
  const Rel = (await import("@/lib/actions/emporio-relatorios")) as Dado;
  const Escopo = (await import("@/lib/actions/emporio-custo-escopo")) as Dado;
  const Desp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Lista = (await import("@/lib/actions/shopping-items")) as Dado;
  const V = (await import("@/lib/actions/emporio-vendas")) as Dado;
  const Etq = (await import("@/app/(dashboard)/emporio/produtos/etiquetas/_dados")) as Dado;
  const Venda = (await import("@/app/(dashboard)/emporio/_components/catalogo-venda")) as Dado;
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");

  const ids: string[] = [];
  try {
    const A = await montarMundo("L");
    ids.push(A.tenantId);
    const owner = A.owner;
    await abrirTurnoDeTeste(A.db, owner, A.L1);

    const dado = (r: Dado) => {
      if (!r.ok) throw new Error(JSON.stringify(r));
      return r.data;
    };
    const parada = dado(await novaMaquina(A, { price: 45000 }));
    const vendida = dado(await novaMaquina(A, { price: 45000, entry_cost: 20000, stage: "disponivel" }));
    const ehMaquina = new Set([parada.emporio_product_id, vendida.emporio_product_id]);
    const produtoDaMaquina = (await P.emporioProduct.findUnique({ where: { id: parada.emporio_product_id } })).product_id as string;
    const apresentacao = await P.productPresentation.findFirst({ where: { emporio_product_id: vendida.emporio_product_id } });
    dado(await Cat.definirPrecoAction(A.db, owner, { establishment_id: A.L1, presentation_id: A.produto.p, price: 40 }));
    dado(
      await V.venderAction(A.db, owner, {
        operation_key: chaveDeTeste("vd"),
        establishment_id: A.L1,
        customer_id: A.clienteId,
        items: [{ emporio_product_id: vendida.emporio_product_id, presentation_id: apresentacao.id, quantity: 1, unit_price: 45000 }],
        payments: [{ kind: "fiado", amount: 45000 }],
      }),
    );
    const hoje = hojeEmBrasilia();
    const periodo = { from: hoje, to: hoje };
    const temMaquina = (linhas: Dado[], campo = "emporio_product_id") => linhas.some((l) => ehMaquina.has(l[campo]));
    const temComum = (linhas: Dado[], campo = "emporio_product_id") => linhas.some((l) => l[campo] === A.produto.e);
    const escondida = (nome: string, linhas: Dado[], campo?: string) =>
      check(`${nome}: sem máquina, com o produto comum`, !temMaquina(linhas, campo) && temComum(linhas, campo), linhas.map((l) => l.name ?? l.product_name));

    await rodar("Listas comuns de produto", async () => {
      escondida("Produtos", dado(await Cat.listarProdutosEmporioAction(A.db, owner)), "id");
      const arquivados = dado(await Cat.listarProdutosEmporioAction(A.db, owner, { incluir_arquivados: true, q: "MAQ-000001" }));
      check("a busca de Produtos não acha a máquina pelo código", arquivados.length === 0, arquivados.length);
      escondida("saldo da loja", dado(await Est.saldoDaLojaAction(A.db, owner, A.L1)));
      escondida("saldos de Compras", dado(await Comp.lerSaldosParaCompraAction(A.db, owner)));
      const escopo = dado(await Escopo.lerEscopoDoCustoAction(A.db, owner));
      escondida("prévia do custo por empresa", escopo.empresas.flatMap((e: Dado) => e.produtos));
      const porId = dado(await Est.saldoDoProdutoAction(A.db, owner, parada.emporio_product_id));
      check("o saldo pedido pelo id da máquina continua vindo", porId.stores.some((s: Dado) => s.total_qty === 1), porId.stores.map((s: Dado) => s.total_qty));
      const etiquetas = await Etq.itensDeEtiqueta(A.db, [A.L1]);
      check("etiquetas: só o produto comum", etiquetas.length === 1 && etiquetas[0].precos[A.L1] === 40, etiquetas.map((i: Dado) => i.produto));
    });

    await rodar("Relatórios de estoque sem a máquina, relatórios de venda com ela", async () => {
      const estoque = dado(await Res.lerEstoqueDoPeriodoAction(A.db, owner, periodo));
      escondida("estoque do período", estoque.linhas);
      // 10 peças a R$ 25 em cada uma das duas lojas: os R$ 30.000 da máquina ficam fora.
      check("o valor do estoque não soma a máquina", estoque.total.value === 500, estoque.total);
      check("parados sem a máquina", !temMaquina(estoque.sem_vendas), estoque.sem_vendas);
      const vendas = dado(await Rel.relatorioDeVendasAction(A.db, owner, periodo));
      check("relatório de vendas mostra a máquina vendida", temMaquina(vendas.por_produto), vendas.por_produto);
      check("parados do relatório de vendas sem a máquina", !temMaquina(vendas.parados), vendas.parados);
    });

    await rodar("O quadro de Estoque avisa a máquina vendida que ficou fora", async () => {
      const Itens = (await import("@/lib/actions/emporio-itens")) as Dado;
      const { reaisBr } = await import("@/lib/numero-br");
      const quadro = async (extra: Dado = {}) => dado(await Res.lerEstoqueDoPeriodoAction(A.db, owner, { ...periodo, ...extra }));
      const aviso = (q: Dado) => q.gaps.find((g: Dado) => g.key === "maquinas_usadas_fora");

      const um = aviso(await quadro());
      check(
        "uma máquina vendida: aviso com a contagem e o CMV",
        um?.count === 1 && um.message === `1 máquina usada vendida no período fica fora deste quadro: CMV de ${reaisBr(20000)}. Ela aparece na aba Itens e na DRE.`,
        um,
      );
      check("sem máquina vendida na loja consultada, o aviso não existe", aviso(await quadro({ establishment_id: A.L2 })) === undefined);

      const outra = dado(await novaMaquina(A, { price: 45000, entry_cost: 32050, stage: "disponivel" }));
      const dela = await P.productPresentation.findFirst({ where: { emporio_product_id: outra.emporio_product_id } });
      dado(
        await V.venderAction(A.db, owner, {
          operation_key: chaveDeTeste("vd"),
          establishment_id: A.L1,
          customer_id: A.clienteId,
          items: [
            { emporio_product_id: outra.emporio_product_id, presentation_id: dela.id, quantity: 1, unit_price: 45000 },
            { emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 2, unit_price: 40 },
          ],
          payments: [{ kind: "fiado", amount: 45080 }],
        }),
      );
      const q = await quadro();
      const dois = aviso(q);
      check(
        "duas máquinas: plural e CMV somado",
        dois?.count === 2 && dois.message === `2 máquinas usadas vendidas no período ficam fora deste quadro: CMV de ${reaisBr(52050)}. Elas aparecem na aba Itens e na DRE.`,
        dois,
      );
      // Sobram 8 peças na loja 1 e 10 na loja 2, a R$ 25.
      check("os totais do quadro só têm o produto comum", q.total.value === 450 && q.total.cmv === 50 && q.total.cmv_fora_do_valor === 0, q.total);
      const itens = dado(await Itens.lerResultadoPorItemAction(A.db, owner, periodo));
      const soma = q.total.cmv + q.total.cmv_fora_do_valor + 52050;
      check("CMV do quadro mais o do aviso é o de Itens vendidos", itens.total.cmv === soma, { itens: itens.total.cmv, soma });
    });

    await rodar("Primeiros passos de uma loja que só tem máquina", async () => {
      const L3 = dado(await Cat.criarEstabelecimentoAction(A.db, owner, { name: "MAQ L Loja 3" })).id;
      dado(await novaMaquina(A, { establishment_id: L3, price: 1000 }));
      const passos = dado(await Passos.primeirosPassosAction(A.db, owner));
      const loja = passos.establishments.find((e: Dado) => e.establishment_id === L3);
      const feito = (k: string) => loja.steps.find((s: Dado) => s.key === k).done;
      check("preço de máquina não conta como passo feito", feito("preco") === false, loja.steps);
      check("máquina que já era nossa não conta como estoque inicial", feito("estoque_inicial") === false, loja.steps);
      const l1 = passos.establishments.find((e: Dado) => e.establishment_id === A.L1);
      check("na loja com produto comum os dois passos seguem feitos", ["preco", "estoque_inicial"].every((k) => l1.steps.find((s: Dado) => s.key === k).done), l1.steps);
    });

    /** Compra de fazenda no Product da máquina. Antiga de propósito: a ficha lê a mais antiga como a entrada. */
    const compraDaFazenda = async (emporioProductId: string) => {
      const terra = await P.property.create({ data: { tenant_id: A.tenantId, name: `MAQ L Terra ${chaveDeTeste("t")}` } });
      const ep = await P.emporioProduct.findUnique({ where: { id: emporioProductId } });
      const antes = new Date("2020-01-01T12:00:00.000Z");
      await P.stockMovement.create({
        data: { tenant_id: A.tenantId, product_id: ep.product_id, property_id: terra.id, movement_type: "compra", quantity: 1, unit_cost: 999, occurred_at: antes, created_at: antes },
      });
    };

    await rodar("Movimentação da fazenda não entra na ficha", async () => {
      const M = (await import("@/lib/actions/emporio-maquinas-usadas")) as Dado;
      const ler = async (id: string) => dado(await M.lerMaquinaAction(A.db, owner, id));
      const propria = dado(await novaMaquina(A, { entry_cost: 30000 }));
      await compraDaFazenda(propria.emporio_product_id);
      const comEntrada = await ler(propria.id);
      check("máquina com entrada: o custo não muda", comEntrada.cost_total === 30000 && comEntrada.entry?.mode === "owned", { total: comEntrada.cost_total, entry: comEntrada.entry });

      const aguardando = dado(await novaMaquina(A, { entry_mode: "awaiting_invoice", entry_cost: null, entry_date: null }));
      await compraDaFazenda(aguardando.emporio_product_id);
      const semEntrada = await ler(aguardando.id);
      check("máquina sem entrada: segue sem entrada e sem custo", semEntrada.entry === null && semEntrada.entry_state === "aguardando_nota" && semEntrada.cost_total === 0, { total: semEntrada.cost_total, entry: semEntrada.entry, estado: semEntrada.entry_state });
    });

    await rodar("A nota recebida não aprende o código do fornecedor para máquina", async () => {
      const Notas = (await import("@/lib/actions/emporio-notas")) as Dado;
      const M = (await import("@/lib/actions/emporio-maquinas-usadas")) as Dado;
      const emitente = cnpjDeTeste("11224477");
      const destinatario = cnpjDeTeste("55668800");
      const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
      await P.emporioCompany.update({ where: { id: loja.company_id }, data: { document: destinatario } });
      const maquina = dado(await novaMaquina(A, { entry_mode: "awaiting_invoice", entry_cost: null, entry_date: null }));
      await compraDaFazenda(maquina.emporio_product_id);
      desinstalarPkiDeTeste();
      const pki = criarPkiDeTeste(emitente, cnpjDeTeste("99887766"));
      try {
        instalarPkiDeTeste(pki);
        const xml = montarNfeXml({
          emitente: { cnpj: emitente, nome: "Fornecedor Ficticio M249 Ltda", ie: "123456789" },
          destinatario: { cnpj: destinatario },
          numero: 8001,
          itens: [{ codigo: "C-MAQ", cfop: "1102", valor: 30000 }, { codigo: "C-COM", cfop: "1102", valor: 250 }],
          assinar: assinarCom(pki.emitente),
        }).xml;
        const nota = dado(await Notas.importarNotaAction(A.db, owner, { file_name: "n8001.xml", content: xml }));
        const lancada = await Notas.lancarNotaAction(A.db, owner, nota.id, {
          establishment_id: A.L1,
          purchased_at: new Date(`${hoje}T00:00:00.000Z`),
          received: true,
          items: [
            { item_number: 1, destination: "mercadoria", emporio_product_id: maquina.emporio_product_id, presentation_id: maquina.presentation_id },
            { item_number: 2, destination: "mercadoria", emporio_product_id: A.produto.e, presentation_id: A.produto.p },
          ],
          payment: { kind: "parcelas", installments: [{ due_date: new Date(Date.now() + 30 * 86_400_000), amount: 302.5 }] },
        });
        check("a nota com a máquina é lançada", lancada.ok, lancada);
        const lida = dado(await M.lerMaquinaAction(A.db, owner, maquina.id));
        check("a máquina recebeu a entrada da nota", lida.entry?.mode === "purchase" && lida.cost_total === 300, { total: lida.cost_total, entry: lida.entry });
        const vinculos = await P.emporioSupplierItemLink.findMany({ where: { tenant_id: A.tenantId } });
        check("o produto comum segue aprendendo o código", vinculos.some((v: Dado) => v.supplier_code === "C-COM" && v.emporio_product_id === A.produto.e), vinculos.map((v: Dado) => v.supplier_code));
        check("o código da máquina não vira vínculo", !vinculos.some((v: Dado) => v.supplier_code === "C-MAQ"), vinculos.map((v: Dado) => v.supplier_code));
      } finally {
        desinstalarPkiDeTeste();
        limparPkiDeTeste(pki);
      }
    });

    await rodar("Vender", async () => {
      const catalogo = await Venda.carregarCatalogoDeVenda(A.db, [A.L1]);
      const achada = catalogo.produtos.find((p: Dado) => p.internal_code === "MAQ-000001");
      check("a busca por MAQ-000001 acha a máquina, com preço", !!achada && catalogo.precos[achada.apresentacoes[0].id]?.[A.L1] === 45000, achada);
    });

    await rodar("Vendeu, Pagou não dá baixa em máquina", async () => {
      const regra = (packaging: string) =>
        Desp.criarRegraVariavelAction(A.db, owner, { establishment_id: A.L1, name: `Embalagem ${chaveDeTeste("r")}`, kind: "embalagem", value: 1, packaging_emporio_product_id: packaging });
      const r = await regra(parada.emporio_product_id);
      check("máquina como embalagem é recusada no campo", !r.ok && r.code === "USE_MACHINE_PAGE" && r.status === 409 && r.field === "packaging_emporio_product_id", r);
      const comum = await regra(A.produto.e);
      check("o produto comum segue valendo como embalagem", comum.ok, comum);
    });

    await rodar("Lista de compra não aceita máquina", async () => {
      const recusada = (r: Dado) => !r.ok && r.code === "USE_MACHINE_PAGE" && r.status === 409 && r.field === "product_id";
      const anotar = (extra: Dado) => Lista.criarItemAction(A.db, { description: `Item ${chaveDeTeste("i")}`, ...extra }, { permitirDuplicata: true, ator: owner });
      const novo = await anotar({ product_id: produtoDaMaquina });
      check("anotar item com a máquina é recusado", recusada(novo), novo);
      const item = dado(await anotar({ product_id: A.produto.productId }));
      check("anotar o produto comum segue valendo", item.product_id === A.produto.productId, item);
      const editado = await Lista.atualizarItemAction(A.db, item.id, { product_id: produtoDaMaquina });
      check("trocar o produto do item pela máquina é recusado", recusada(editado), editado);
      const fazenda = await P.property.create({ data: { tenant_id: A.tenantId, name: "MAQ L Fazenda" } });
      const solto = dado(await anotar({ property_id: fazenda.id }));
      const semLoja = await Lista.registrarCompraDoItemAction(A.db, solto.id, { product_id: produtoDaMaquina, quantity: 1, amount: 100, pago: true, ator: owner });
      check("comprar um item solto como máquina é recusado", recusada(semLoja), semLoja);
      const naLoja = dado(await anotar({ establishment_id: A.L1 }));
      const comprado = await Lista.registrarCompraDoItemAction(A.db, naLoja.id, { product_id: produtoDaMaquina, quantity: 1, amount: 100, ator: owner });
      check("comprar um item da loja como máquina é recusado", recusada(comprado), comprado);
      check("o item recusado segue pendente", (await P.shoppingItem.findUnique({ where: { id: naLoja.id } })).status === "pendente");
    });
  } finally {
    for (const id of ids.reverse()) await limparMundo(id);
    await prisma.$disconnect();
  }
}

async function main() {
  console.log("Parte estática: todo leitor de EmporioProduct decide sobre a máquina");
  parteEstatica();
  await parteComBanco();
  console.log(falhas === 0 ? "\n✅ M249: máquinas fora das listas passou." : `\n❌ M249: ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
