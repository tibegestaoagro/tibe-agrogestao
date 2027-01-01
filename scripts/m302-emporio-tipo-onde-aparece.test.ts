import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M302: Módulo 39 (Empório), onde cada tipo de produto aparece (Q713, Q725, Q727).
 * Roda: `npm run test:m302`
 *
 * Venda, matéria-prima e uso e consumo passam por cada linha da tabela, nos dois lados: a lista não
 * mostra e a action recusa; onde o tipo vale, continua passando.
 *
 * O tipo é gravado direto no banco. A embalagem do material fica sem `purchase_only` de propósito, para
 * que só o tipo o tire das listas; o preço e o custo dele existem pelo mesmo motivo.
 *
 * 1 Vender e orçamento; 2 catálogo, etiquetas e "sem vendas"; 3 `kind` é a única leitura; 4 compra;
 * 5 transferência; 6 produção; 7 peça de máquina; 8 embalagem do "vendeu, pagou"; 9 perda; 10 Lista.
 */

import { chaveDeTeste, limparMundo, montarMundo, novaMaquina } from "./_maquina-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧭 M302: Módulo 39 (Empório): onde cada tipo de produto aparece\n");

const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Tipo = "venda" | "materia_prima" | "uso_consumo";
const NAO_USO: Tipo[] = ["venda", "materia_prima"];
const j = (x: unknown) => JSON.stringify(x);

async function secao(nome: string, fn: () => Promise<void>) {
  console.log(nome);
  try {
    await fn();
  } catch (e) {
    check(`${nome}: a seção não quebra`, false, String(e).slice(0, 500));
  }
}

async function main() {
  const { prisma } = await import("@/lib/prisma");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const O: Dado = await import("@/lib/actions/emporio-orcamentos");
  const R: Dado = await import("@/lib/actions/emporio-estoque-resultado");
  const Cp: Dado = await import("@/lib/actions/emporio-compras");
  const Tr: Dado = await import("@/lib/actions/emporio-transferencias");
  const Pr: Dado = await import("@/lib/actions/emporio-producao");
  const Mq: Dado = await import("@/lib/actions/emporio-maquinas-custos");
  const D: Dado = await import("@/lib/actions/emporio-despesas");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");
  const { carregarCatalogoDeVenda } = await import("@/app/(dashboard)/emporio/_components/catalogo-venda");
  const { itensDeEtiqueta } = await import("@/app/(dashboard)/emporio/produtos/etiquetas/_dados");
  const P = prisma as Dado;

  try {
    const mundo = await montarMundo("m302");
    tenantIds.push(mundo.tenantId);
    const { db, owner, L1, L2, tenantId } = mundo;
    await abrirTurnoDeTeste(db, owner, L1);
    const cf = (await garantirConsumidorFinal(db)).id as string;
    const categoria = await P.productCategory.create({ data: { tenant_id: tenantId, name: "M302 categoria" } });

    let seq = 0;
    async function produto(rotulo: string, kind: Tipo, isSupply = kind !== "venda") {
      seq += 1;
      const nome = `M302 ${rotulo} ${stamp} ${seq}`;
      const r = await C.criarProdutoEmporioAction(db, owner, { name: nome, category_id: categoria.id, base_unit: "quilograma" });
      if (!r.ok) throw new Error(`produto: ${j(r)}`);
      const id = r.data.id as string;
      const ap = await C.criarApresentacaoAction(db, owner, id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
      if (!ap.ok) throw new Error(`embalagem: ${j(ap)}`);
      const preco = await C.definirPrecoAction(db, owner, { establishment_id: L1, presentation_id: ap.data.id, price: 10 });
      if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
      const est = await E.implantarEstoqueAction(db, owner, { establishment_id: L1, emporio_product_id: id, sealed: [], loose_qty: 100, unit_cost: 4 });
      if (!est.ok) throw new Error(`estoque: ${j(est)}`);
      await P.emporioProduct.update({ where: { id }, data: { kind, is_supply: isSupply } });
      return { id, ap: ap.data.id as string, productId: r.data.product_id as string, nome };
    }
    type Prod = Awaited<ReturnType<typeof produto>>;
    const p: Record<Tipo, Prod> = {
      venda: await produto("Venda", "venda"),
      materia_prima: await produto("Materia", "materia_prima"),
      uso_consumo: await produto("Material", "uso_consumo"),
    };

    const movimentos = () => P.stockMovement.count({ where: { tenant_id: tenantId } });
    const recusaDoUso = (r: Dado, frase: string, campo?: string) =>
      !r.ok && r.status === 422 && r.code === "PRODUTO_DE_USO_E_CONSUMO" && r.message === frase && (campo === undefined || r.field === campo);

    const item = (x: Prod) => ({ emporio_product_id: x.id, presentation_id: x.ap, quantity: 1 });
    const vender = (x: Prod) =>
      V.venderAction(db, owner, {
        operation_key: chaveDeTeste("m302v"), establishment_id: L1, customer_id: cf, items: [item(x)], payments: [{ kind: "dinheiro", amount: 10 }],
      });
    const orcar = (x: Prod) =>
      O.salvarOrcamentoAction(db, owner, { operation_key: chaveDeTeste("m302o"), establishment_id: L1, customer_id: cf, items: [item(x)] });
    const FRASE_VENDA: Record<Exclude<Tipo, "venda">, (n: string) => string> = {
      materia_prima: (n) => `${n} é matéria-prima e não se vende.`,
      uso_consumo: (n) => `${n} é material de uso e consumo e não se vende.`,
    };

    await secao("Seção 1: Vender e orçamento", async () => {
      for (const [onde, fazer] of [["venda", vender], ["orçamento", orcar]] as const) {
        const ok = await fazer(p.venda);
        check(`${onde}: o produto de venda passa`, ok.ok === true, j(ok));
        for (const kind of ["materia_prima", "uso_consumo"] as const) {
          const antes = await movimentos();
          const r = await fazer(p[kind]);
          check(
            `${onde}: ${kind} é 422 VALIDATION_ERROR em items, com a frase do tipo`,
            !r.ok && r.status === 422 && r.code === "VALIDATION_ERROR" && r.field === "items" && r.message === FRASE_VENDA[kind](p[kind].nome),
            j(r),
          );
          check(`${onde}: a recusa de ${kind} não mexe no estoque`, (await movimentos()) === antes);
        }
      }
    });

    const nasListas = async (prods: Prod[]) => {
      const catalogo = await carregarCatalogoDeVenda(db, [L1]);
      const etiquetas: Dado[] = await itensDeEtiqueta(db, [L1]);
      const sem: Dado[] = await R.produtosSemVendas(db, [{ id: L1, name: "Loja 1" }], { from: "2020-01-01", to: "2020-01-31" }, new Date().toISOString().slice(0, 10));
      return prods.map((x) => ({
        catalogo: (catalogo.produtos as Dado[]).some((c) => c.id === x.id),
        etiquetas: etiquetas.some((e) => e.id === x.ap),
        semVendas: sem.some((s) => s.emporio_product_id === x.id),
      }));
    };

    await secao("Seção 2: catálogo do Vender, etiquetas e \"sem vendas\"", async () => {
      const [v, m, u] = await nasListas([p.venda, p.materia_prima, p.uso_consumo]);
      for (const lista of ["catalogo", "etiquetas", "semVendas"] as const) {
        check(`${lista}: traz o produto de venda`, v[lista] === true);
        check(`${lista}: não traz a matéria-prima`, m[lista] === false);
        check(`${lista}: não traz o uso e consumo`, u[lista] === false);
      }
    });

    await secao("Seção 3: kind é a única leitura (is_supply só é gravado)", async () => {
      // Colunas em desacordo de propósito: nenhuma escrita deixa assim, e é o que mostra quem é lido.
      const vende = await produto("Marca velha ligada", "venda", true);
      const nao = await produto("Marca velha desligada", "materia_prima", false);
      const [a, b] = await nasListas([vende, nao]);
      check("kind venda com is_supply true aparece no catálogo, nas etiquetas e em sem vendas", a.catalogo && a.etiquetas && a.semVendas, j(a));
      check("kind matéria-prima com is_supply false não aparece em nenhum dos três", !b.catalogo && !b.etiquetas && !b.semVendas, j(b));
      const r1 = await vender(vende);
      check("kind venda com is_supply true vende", r1.ok === true, j(r1));
      const r2 = await vender(nao);
      check("kind matéria-prima com is_supply false não vende", !r2.ok && r2.field === "items" && r2.message === FRASE_VENDA.materia_prima(nao.nome), j(r2));
    });

    await secao("Seção 4: compra (com e sem nota passam pelo mesmo plano)", async () => {
      // Fornecedor que é propriedade do Dono: a compra não pede pagamento.
      const propriedade = await P.emporioSupplier.create({ data: { tenant_id: tenantId, name: "Sítio inventado M302", kind: "propriedade" } });
      const comprar = (itens: Prod[]) =>
        Cp.criarCompraAction(db, owner, {
          operation_key: chaveDeTeste("m302c"), establishment_id: L1, supplier_id: propriedade.id, purchased_at: new Date(), received: true,
          items: itens.map((x) => ({ emporio_product_id: x.id, quantity: 2, item_total: 8 })),
        });
      for (const kind of NAO_USO) {
        const r = await comprar([p[kind]]);
        check(`compra de ${kind} passa`, r.ok === true, j(r));
      }
      const antes = await movimentos();
      const r = await comprar([p.venda, p.uso_consumo]);
      check(
        "compra com um material no meio: 422 PRODUTO_DE_USO_E_CONSUMO em items, com a frase que aponta a nota",
        recusaDoUso(r, `${p.uso_consumo.nome} é material de uso e consumo e não entra por compra. Lance a nota com o destino Uso e consumo, ou acerte o estoque pela contagem.`, "items"),
        j(r),
      );
      check("nada entrou (nem o outro item)", (await movimentos()) === antes);
      const saldos = await Cp.lerSaldosParaCompraAction(db, owner);
      const ids = new Set(((saldos.data ?? []) as Dado[]).map((s) => s.emporio_product_id));
      check("os saldos para a compra trazem venda e matéria-prima", saldos.ok && ids.has(p.venda.id) && ids.has(p.materia_prima.id), j(saldos.ok));
      check("os saldos para a compra não trazem o uso e consumo", saldos.ok && !ids.has(p.uso_consumo.id));
    });

    await secao("Seção 5: transferência entre lojas", async () => {
      const enviar = (x: Prod) =>
        Tr.enviarTransferenciaAction(db, owner, {
          operation_key: chaveDeTeste("m302t"), origin_establishment_id: L1, destination_establishment_id: L2, items: [{ emporio_product_id: x.id, quantity: 1 }],
        });
      for (const kind of NAO_USO) {
        const r = await enviar(p[kind]);
        check(`transferir ${kind} passa`, r.ok === true, j(r));
      }
      const antes = await movimentos();
      const r = await enviar(p.uso_consumo);
      check("transferir material: 422 em items, com a frase", recusaDoUso(r, `${p.uso_consumo.nome} é material de uso e consumo e não é transferido entre lojas.`, "items"), j(r));
      check("nada saiu da loja", (await movimentos()) === antes);
    });

    await secao("Seção 6: produção (produto e componente, nas três actions)", async () => {
      const base = await produto("Base", "venda");
      const receita = (componente: Prod) => ({ reference_qty: 1, items: [{ component_emporio_product_id: componente.id, quantity: 1 }], replace: true });
      const produzir = (x: Prod) =>
        Pr.produzirAction(db, owner, { operation_key: chaveDeTeste("m302p"), establishment_id: L1, emporio_product_id: x.id, produced_qty: 1 });
      const frase = `${p.uso_consumo.nome} é material de uso e consumo e não entra na produção.`;
      // A recusa da máquina usada nessas actions não tem campo, e a do material também não.
      const recusa = (r: Dado) => recusaDoUso(r, frase) && r.field === undefined;
      for (const [nome, acao] of [["definir composição", Pr.definirComposicaoAction], ["composição da receita", Pr.criarComposicaoDaReceitaAction]] as const) {
        for (const kind of NAO_USO) {
          const final = await produto("Final", "venda");
          const comoProduto = await acao(db, owner, p[kind].id, receita(base));
          check(`${nome}: ${kind} como produto passa`, comoProduto.ok === true, j(comoProduto));
          const comoComponente = await acao(db, owner, final.id, receita(p[kind]));
          check(`${nome}: ${kind} como componente passa`, comoComponente.ok === true, j(comoComponente));
        }
        const final = await produto("Final do material", "venda");
        const r1 = await acao(db, owner, p.uso_consumo.id, receita(base));
        check(`${nome}: material como produto é recusado`, recusa(r1), j(r1));
        const r2 = await acao(db, owner, final.id, receita(p.uso_consumo));
        check(`${nome}: material como componente é recusado`, recusa(r2), j(r2));
      }

      for (const kind of NAO_USO) {
        const r = await produzir(p[kind]);
        check(`produzir ${kind} passa`, r.ok === true, j(r));
      }
      // Composição gravada antes de o produto virar material: a produção também recusa.
      const composicaoDireta = async (dono: string, componente: string) => {
        await P.composition.deleteMany({ where: { emporio_product_id: dono } });
        await P.composition.create({
          data: { tenant_id: tenantId, emporio_product_id: dono, reference_qty: 1, items: { create: [{ tenant_id: tenantId, component_emporio_product_id: componente, quantity: 1 }] } },
        });
      };
      const final = await produto("Final antigo", "venda");
      await composicaoDireta(p.uso_consumo.id, base.id);
      await composicaoDireta(final.id, p.uso_consumo.id);
      const antes = await movimentos();
      const r1 = await produzir(p.uso_consumo);
      check("produzir o material é recusado", recusa(r1), j(r1));
      const r2 = await produzir(final);
      check("produzir gastando material é recusado", recusa(r2), j(r2));
      check("as recusas não mexem no estoque", (await movimentos()) === antes);
    });

    await secao("Seção 7: peça no custo de máquina usada", async () => {
      const maquina = await novaMaquina(mundo);
      if (!maquina.ok) throw new Error(`máquina: ${j(maquina)}`);
      const lancar = (x: Prod) =>
        Mq.lancarCustoAction(db, owner, maquina.data.id, { operation_key: chaveDeTeste("m302m"), kind: "peca_estoque", product_id: x.id, quantity: 1 });
      for (const kind of NAO_USO) {
        const r = await lancar(p[kind]);
        check(`peça de ${kind} passa`, r.ok === true, j(r.ok ? true : r));
      }
      const antes = await movimentos();
      const r = await lancar(p.uso_consumo);
      check("material como peça: 422 em product_id, com a frase", recusaDoUso(r, `${p.uso_consumo.nome} é material de uso e consumo e não é peça de máquina.`, "product_id"), j(r.ok ? true : r));
      check("nada saiu do estoque", (await movimentos()) === antes);
    });

    await secao("Seção 8: embalagem da regra \"vendeu, pagou\" (Q725)", async () => {
      const criar = (x: Prod) =>
        D.criarRegraVariavelAction(db, owner, {
          establishment_id: L1, name: `M302 regra ${(seq += 1)}`, kind: "embalagem", value: 1, packaging_emporio_product_id: x.id,
        });
      const frase = `${p.uso_consumo.nome} é material de uso e consumo e não serve de embalagem de venda. Cadastre a embalagem como Matéria-prima.`;
      let regraId = "";
      for (const kind of NAO_USO) {
        const r = await criar(p[kind]);
        check(`${kind} como embalagem passa`, r.ok === true, j(r));
        if (r.ok) regraId = r.data.id;
      }
      const antes = await P.variableExpenseRule.count({ where: { tenant_id: tenantId } });
      const r = await criar(p.uso_consumo);
      check("material como embalagem: 422 em packaging_emporio_product_id, com a frase", recusaDoUso(r, frase, "packaging_emporio_product_id"), j(r));
      check("nenhuma regra gravada", (await P.variableExpenseRule.count({ where: { tenant_id: tenantId } })) === antes);
      const ed = await D.editarRegraVariavelAction(db, owner, regraId, { packaging_emporio_product_id: p.uso_consumo.id });
      check("trocar a embalagem de uma regra por material: mesma recusa", recusaDoUso(ed, frase, "packaging_emporio_product_id"), j(ed));

      // Reativar não passa pela validação da regra: o produto pode ter virado material com ela arquivada.
      // Produto sem preço nem estoque, para que a troca do tipo seja aceita de verdade.
      const limpo = async () => {
        const nome = `M302 Arquivada ${stamp} ${(seq += 1)}`;
        const r = await C.criarProdutoEmporioAction(db, owner, { name: nome, category_id: categoria.id, base_unit: "unidade" });
        if (!r.ok) throw new Error(`produto: ${j(r)}`);
        const ap = await C.criarApresentacaoAction(db, owner, r.data.id, { name: "Unidade", base_qty: 1, is_sealed_package: false });
        if (!ap.ok) throw new Error(`embalagem: ${j(ap)}`);
        return { id: r.data.id as string, ap: ap.data.id as string, nome };
      };
      type Alvo = Awaited<ReturnType<typeof limpo>>;
      const papeis: [string, string, (x: Alvo) => Dado, (n: string) => string][] = [
        ["embalagem", "packaging_emporio_product_id", (x) => ({ kind: "embalagem", packaging_emporio_product_id: x.id }),
          (n) => `${n} é material de uso e consumo e não serve de embalagem de venda. Cadastre a embalagem como Matéria-prima.`],
        ["produto da regra", "emporio_product_id", (x) => ({ kind: "por_unidade", emporio_product_id: x.id }),
          (n) => `${n} é material de uso e consumo e não é vendido.`],
        ["só a apresentação", "presentation_id", (x) => ({ kind: "por_unidade", presentation_id: x.ap }),
          (n) => `${n} é material de uso e consumo e não é vendido.`],
      ];
      for (const [papel, campo, extra, fraseDe] of papeis) {
        const arquivada = async (alvo: Alvo) => {
          const regra = await D.criarRegraVariavelAction(db, owner, { establishment_id: L1, name: `M302 regra ${(seq += 1)}`, value: 1, ...extra(alvo) });
          if (!regra.ok) throw new Error(`regra: ${j(regra)}`);
          const arq = await D.editarRegraVariavelAction(db, owner, regra.data.id, { archived: true });
          check(`${papel}: arquivar passa`, arq.ok === true && arq.data.archived_at !== null, j(arq));
          return regra.data.id as string;
        };
        const gravada = (id: string) => P.variableExpenseRule.findFirst({ where: { id, tenant_id: tenantId } });

        const deVenda = await limpo();
        const regraDeVenda = await arquivada(deVenda);
        const volta = await D.editarRegraVariavelAction(db, owner, regraDeVenda, { archived: false });
        check(`${papel}: reativar regra de produto de venda passa`, volta.ok === true && (await gravada(regraDeVenda))?.archived_at === null, j(volta));

        const material = await limpo();
        const regraDoMaterial = await arquivada(material);
        const troca = await C.editarProdutoEmporioAction(db, owner, material.id, { kind: "uso_consumo" });
        check(`${papel}: com a regra arquivada o produto vira material`, troca.ok === true && troca.data.kind === "uso_consumo", j(troca));
        const r = await D.editarRegraVariavelAction(db, owner, regraDoMaterial, { archived: false });
        check(`${papel}: reativar é 422 em ${campo}, com a frase`, recusaDoUso(r, fraseDe(material.nome), campo), j(r));
        check(`${papel}: a regra segue arquivada`, (await gravada(regraDoMaterial))?.archived_at !== null);
        const deNovo = await D.editarRegraVariavelAction(db, owner, regraDoMaterial, { archived: true });
        check(`${papel}: arquivar a regra do material continua passando`, deNovo.ok === true, j(deNovo));
      }
    });

    await secao("Seção 9: Registrar perda", async () => {
      const perder = (x: Prod) => E.registrarPerdaAction(db, owner, { establishment_id: L1, emporio_product_id: x.id, quantity: 1, reason: "avaria" });
      for (const kind of NAO_USO) {
        const r = await perder(p[kind]);
        check(`perda de ${kind} passa`, r.ok === true, j(r.ok ? true : r));
      }
      const antes = await movimentos();
      const r = await perder(p.uso_consumo);
      check(
        "perda de material: 422 em emporio_product_id, mandando para Registrar uso",
        recusaDoUso(r, `${p.uso_consumo.nome} é material de uso e consumo: use Registrar uso.`, "emporio_product_id"),
        j(r.ok ? true : r),
      );
      check("nenhuma perda gravada", (await movimentos()) === antes);
    });

    await secao("Seção 10: \"Encaminhar à Lista\" (Q727)", async () => {
      const encaminhar = (x: Prod) => E.encaminharParaListaAction(db, owner, { establishment_id: L1, emporio_product_id: x.id, quantity: 2 });
      for (const kind of NAO_USO) {
        const r = await encaminhar(p[kind]);
        check(`encaminhar ${kind} passa`, r.ok === true, j(r));
      }
      const r = await encaminhar(p.uso_consumo);
      // A recusa da máquina usada nessa action não tem campo, e a do material também não.
      check("encaminhar material: 422 sem campo, com a frase", recusaDoUso(r, `${p.uso_consumo.nome} é material de uso e consumo e não vai para a Lista de compra.`) && r.field === undefined, j(r));
      const naLista = await P.shoppingItem.count({ where: { tenant_id: tenantId, product_id: p.uso_consumo.productId } });
      check("o material não entrou na Lista", naLista === 0, j(naLista));
    });

    await secao("Seção 11: Minha Lista de Compra, anotar e editar (Q727)", async () => {
      const L: Dado = await import("@/lib/actions/shopping-items");
      const doEmporio = await produto("Lista emporio", "uso_consumo");
      const daFazenda = await produto("Lista fazenda", "uso_consumo");
      await P.emporioProduct.update({ where: { id: daFazenda.id }, data: { created_in_emporio: false } });
      const comum = await produto("Lista comum", "materia_prima");
      const anotar = (x: Prod | null, loja?: string, texto = x?.nome ?? `M302 avulso ${(seq += 1)}`) =>
        L.criarItemAction(db, { description: texto, product_id: x?.productId, establishment_id: loja }, { permitirDuplicata: true });
      const recusado = (r: Dado, x: Prod) =>
        recusaDoUso(r, `${x.nome} é material de uso e consumo e não vai para a Lista de compra.`, "product_id") && r.field === "product_id";
      const produtoDoItem = async (id: string) => (await P.shoppingItem.findFirst({ where: { id, tenant_id: tenantId } }))?.product_id;

      let r = await anotar(doEmporio, L1);
      check("anotar material do Empório em item de loja: recusado", recusado(r, doEmporio), j(r));
      r = await anotar(doEmporio);
      check("anotar material criado no Empório sem loja: recusado", recusado(r, doEmporio), j(r));
      r = await anotar(daFazenda, L1);
      check("produto da fazenda que também é material, em item de loja: recusado", recusado(r, daFazenda), j(r));
      r = await anotar(daFazenda);
      check("produto da fazenda que também é material, em item da fazenda: passa", r.ok === true, j(r));
      r = await anotar(comum, L1);
      check("matéria-prima em item de loja: passa", r.ok === true, j(r));

      const naLoja = await anotar(null, L1);
      const naFazenda = await anotar(null);
      if (!naLoja.ok || !naFazenda.ok) throw new Error(`itens: ${j([naLoja, naFazenda])}`);
      r = await L.atualizarItemAction(db, naLoja.data.id, { product_id: daFazenda.productId });
      check("editar item de loja para o material: recusado", recusado(r, daFazenda), j(r));
      check("e o item segue sem produto", (await produtoDoItem(naLoja.data.id)) === null);
      r = await L.atualizarItemAction(db, naFazenda.data.id, { product_id: doEmporio.productId });
      check("editar item da fazenda para o material criado no Empório: recusado", recusado(r, doEmporio), j(r));
      r = await L.atualizarItemAction(db, naFazenda.data.id, { product_id: daFazenda.productId });
      check("editar item da fazenda para o material que é da fazenda: passa", r.ok === true, j(r));
      await P.shoppingItem.update({ where: { id: naLoja.data.id }, data: { product_id: doEmporio.productId } });
      r = await L.atualizarItemAction(db, naLoja.data.id, { notes: "item antigo" });
      check("editar outro campo de um item antigo com material: passa", r.ok === true, j(r));

      await P.shoppingItem.update({ where: { id: naLoja.data.id }, data: { status: "comprado" } });
      const antes = await P.shoppingItem.count({ where: { tenant_id: tenantId } });
      r = await L.repetirItemAction(db, naLoja.data.id);
      check("repetir item de loja cujo produto virou material: recusado", recusado(r, doEmporio), j(r));
      check("e nenhum item novo nasce", (await P.shoppingItem.count({ where: { tenant_id: tenantId } })) === antes);
      await P.shoppingItem.update({ where: { id: naFazenda.data.id }, data: { status: "comprado" } });
      r = await L.repetirItemAction(db, naFazenda.data.id);
      check("repetir item da fazenda com material que é da fazenda: passa", r.ok === true && r.data.product_id === daFazenda.productId, j(r));

      const fazenda = await P.property.create({ data: { tenant_id: tenantId, name: "M302 fazenda" } });
      const gravado = async () => [await movimentos(), await P.financialEntry.count({ where: { tenant_id: tenantId } })];
      const comprar = async (x: Prod, peloItem: boolean) => {
        const criado = await anotar(null);
        if (!criado.ok) throw new Error(`item: ${j(criado)}`);
        if (peloItem) await P.shoppingItem.update({ where: { id: criado.data.id }, data: { product_id: x.productId } });
        const antesDaCompra = await gravado();
        const feito = await L.registrarCompraDoItemAction(db, criado.data.id, {
          amount: 50, quantity: 2, property_id: fazenda.id, product_id: peloItem ? undefined : x.productId, pago: true,
        });
        return { feito, mudou: j(await gravado()) !== j(antesDaCompra) };
      };
      for (const [rotulo, peloItem] of [["do pedido", false], ["do item", true]] as const) {
        const c = await comprar(doEmporio, peloItem);
        check(`compra na fazenda com o material ${rotulo}: recusada`, recusado(c.feito, doEmporio), j(c.feito));
        check(`e nem movimento nem dinheiro (${rotulo})`, !c.mudou);
      }
      const daqui = await comprar(daFazenda, false);
      check("material que é da fazenda continua comprando na fazenda", daqui.feito.ok === true && daqui.mudou, j(daqui.feito));
    });
  } finally {
    for (const id of tenantIds) {
      // As referências com Restrict saem antes; o resto vai junto com o tenant.
      for (const tabela of [
        "emporioUsedMachineCost", "cashMovement", "stockMovement", "shoppingItem", "saleVariableExpense", "variableExpenseRule", "emporioSalePayment",
        "emporioSaleItem", "emporioSale", "emporioQuoteItem", "emporioQuote", "emporioPurchaseItem", "emporioPurchase", "stockTransferItem", "stockTransfer",
        "productionEntry", "compositionItem", "composition", "emporioUsedMachine", "financialEntry", "presentationPrice", "productPresentation",
        "emporioProduct", "product", "productCategory",
      ]) {
        await P[tabela]?.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      }
      await limparMundo(id);
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M302 verde");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
