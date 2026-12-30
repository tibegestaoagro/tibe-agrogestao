import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

import { readFileSync } from "node:fs";

/**
 * M252: Módulo 39 (Empório), A pagar: o período filtra a lista e a folha imprime só as marcadas.
 * Roda: `npm run test:m252`
 *
 * Pelas mesmas funções e pela mesma action que a tela (`/emporio/financeiro/pagar`) e a folha usam.
 *
 * 1 o período da URL: sem `de` e `ate` válidos não há período; 2 o período filtra por vencimento, os dois dias
 * inclusivos (inclusive a conta gravada no fim do último dia); 3 a conta de mês anterior aparece sem período e some
 * com Este mês; 4 a sem vencimento fica fora e é contada; 5 `ids`: só as marcadas, e id de outro tenant ou
 * inexistente não traz nada.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📅 M252: Módulo 39 (Empório), A pagar por período e só as marcadas\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const D = await import("@/lib/actions/emporio-despesas");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Cp = await import("@/lib/actions/emporio-compras");
  const L = await import("@/lib/emporio/contas-por-loja");
  const { contasDasPrimeirasLinhas } = await import("@/lib/emporio/dinheiro-telas");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const { atalhosDePeriodo } = await import("@/lib/emporio/periodo");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");

  const montar = async (rotulo: string) => {
    const t = await prisma.tenant.create({
      data: { name: `M252 ${rotulo} ${stamp}`, document: `M252${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M252 ${rotulo} ${stamp}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja M252 ${rotulo} ${stamp}`, company_id: emp.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: "M252 own", email: `m252-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const despesa = await centroDeDespesaDeTeste(db);
    const conta = async (nome: string, venc: Date, destinatario: { emporio_supplier_id?: string; emporio_other_name?: string } = { emporio_other_name: "Avulso" }) => {
      const r = await D.criarContaAvulsaAction(db, ator, {
        cost_center_id: despesa, establishment_id: loja.id, description: nome, amount: 10, due_date: venc, status: "pending", ...destinatario,
      });
      if (!r.ok) throw new Error(`conta: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    return { tenantId: t.id, db, ator, loja, conta };
  };

  try {
    const A = await montar("a");
    const B = await montar("b");

    const hoje = hojeEmBrasilia();
    const mes = atalhosDePeriodo(hoje).find((a) => a.id === "mes")!;
    const dia = (iso: string, somar = 0) => new Date(Date.parse(`${iso}T00:00:00.000Z`) + somar * DIA);

    const vespera = await A.conta("Vespera", dia(mes.de, -1));
    const primeiro = await A.conta("Primeiro dia", dia(mes.de));
    const ultimo = await A.conta("Ultimo dia", dia(mes.ate));
    // A rota aceita data com hora: a conta do último dia às 15h também é do período.
    const ultimoTarde = await A.conta("Ultimo dia a tarde", new Date(`${mes.ate}T15:00:00.000Z`));
    const seguinte = await A.conta("Dia seguinte", dia(mes.ate, 1));
    const antiga = await A.conta("Mes anterior", dia(mes.de, -40));
    const semData = await A.conta("Sem vencimento", dia(mes.de));
    await prisma.financialEntry.update({ where: { id: semData }, data: { due_date: null } });
    const deB = await B.conta("Do outro tenant", dia(mes.de));

    const lista = async (periodo: { de: string; ate: string } | null) => {
      const r = await D.listarContasAPagarAction(A.db, A.ator, { status: "pending", ...L.vencimentoDoPeriodo(periodo) });
      if (!r.ok) throw new Error(`lista: ${j(r)}`);
      return r.data;
    };
    const ids = (c: Dado[]) => c.map((x) => x.entry_id as string);

    console.log("1. o período da URL");
    check("sem de e ate: sem período (Todas)", L.periodoDasContas({}) === null);
    check("só um dos dois ou inválido: sem período",
      L.periodoDasContas({ de: mes.de }) === null && L.periodoDasContas({ de: "2026-02-30", ate: mes.ate }) === null);
    const invertido = L.periodoDasContas({ de: mes.ate, ate: mes.de });
    check("invertido: as duas em ordem (Q568)", invertido?.de === mes.de && invertido.ate === mes.ate, j(invertido));
    const periodo = L.periodoDasContas({ de: mes.de, ate: mes.ate });
    check("os dois válidos: o período", periodo?.de === mes.de && periodo.ate === mes.ate, j(periodo));

    console.log("\n2. o período filtra por vencimento");
    const noMes = ids(await lista(periodo));
    check("o primeiro dia entra", noMes.includes(primeiro), j(noMes));
    check("o último dia entra, à meia-noite e à tarde", noMes.includes(ultimo) && noMes.includes(ultimoTarde), j(noMes));
    check("a véspera e o dia seguinte ficam fora", !noMes.includes(vespera) && !noMes.includes(seguinte), j(noMes));
    const umDia = ids(await lista({ de: mes.ate, ate: mes.ate }));
    check("de igual a ate (Hoje): só as daquele dia", umDia.length === 2 && umDia.includes(ultimo) && umDia.includes(ultimoTarde), j(umDia));

    console.log("\n3. a conta de mês anterior");
    const todas = await lista(L.periodoDasContas({}));
    check("sem período aparece", ids(todas).includes(antiga), j(ids(todas)));
    check("com Este mês some", !noMes.includes(antiga), j(noMes));

    console.log("\n4. sem vencimento");
    check("aparece sem período", ids(todas).includes(semData));
    check("fica fora do período", !noMes.includes(semData));
    const quantas = await D.lerQuantidadeDeContasAPagar(A.db, A.ator, { status: "pending", establishment_id: A.loja.id, sem_vencimento: true });
    check("é contada: 1", quantas.ok && quantas.data === 1, j(quantas));

    console.log("\n5. só as marcadas");
    const duas = L.soAsMarcadas(todas, `${primeiro},${antiga}`);
    check("traz só as duas pedidas", duas.length === 2 && ids(duas).includes(primeiro) && ids(duas).includes(antiga), j(ids(duas)));
    check("sem o parâmetro, todas", L.soAsMarcadas(todas, undefined).length === todas.length && todas.length === 7, String(todas.length));
    const comPeriodo = L.soAsMarcadas(await lista(periodo), `${primeiro},${antiga}`);
    check("a marcada fora do período da tela não volta", comPeriodo.length === 1 && comPeriodo[0].entry_id === primeiro, j(ids(comPeriodo)));
    check("id de outro tenant não traz nada", L.soAsMarcadas(todas, deB).length === 0);
    check("id inexistente e parâmetro vazio não trazem nada (nunca todas)", L.soAsMarcadas(todas, "nao-existe").length === 0 && L.soAsMarcadas(todas, "").length === 0);
    check("id desconhecido é ignorado no meio dos bons", L.soAsMarcadas(todas, `${deB},${primeiro},x`).length === 1);
    check("o parâmetro repetido na URL vale igual", L.soAsMarcadas(todas, [primeiro, antiga]).length === 2);

    console.log("\n6. a busca Fornecedor ou pessoa");
    const C = await montar("c");
    const forn = await prisma.emporioSupplier.create({ data: { tenant_id: C.tenantId, kind: "externo", name: "Agrícola São João", person_kind: "pj" } });
    const noMesC = await C.conta("Do fornecedor no mes", dia(mes.de), { emporio_supplier_id: forn.id });
    const antigaC = await C.conta("Do fornecedor antiga", dia(mes.de, -40), { emporio_supplier_id: forn.id });
    const outra = await C.conta("De outra pessoa", dia(mes.de), { emporio_other_name: "Zé Carlos" });
    const categoria = await prisma.productCategory.create({ data: { tenant_id: C.tenantId, name: "Categoria M252" } });
    const produto = await Cat.criarProdutoEmporioAction(C.db, C.ator, { name: "Produto M252", category_id: categoria.id, base_unit: "unidade" });
    if (!produto.ok) throw new Error(`produto: ${j(produto)}`);
    const comprada = await Cp.criarCompraAction(C.db, C.ator, {
      operation_key: `m252-${stamp}`, establishment_id: C.loja.id, supplier_id: forn.id, purchased_at: dia(mes.de), received: true,
      items: [{ emporio_product_id: produto.data.id, quantity: 1, item_total: 30 }],
      payment: { kind: "a_prazo", due_date: dia(mes.de) },
    });
    if (!comprada.ok) throw new Error(`compra: ${j(comprada)}`);
    const listaC = async (opcoes: Record<string, unknown>) => {
      const r = await D.listarContasAPagarAction(C.db, C.ator, { status: "pending", ...opcoes });
      if (!r.ok) throw new Error(`lista C: ${j(r)}`);
      return r.data;
    };
    const todasC = await listaC({});
    const compra = todasC.find((c: Dado) => c.origin === "compra")?.entry_id as string;
    check("a conta de compra está na lista", !!compra, j(todasC));
    const porNome = ids(L.doFornecedorOuPessoa(todasC, "  agricola SAO jo "));
    check("sem acento nem caixa, 'contém'", porNome.includes(noMesC) && porNome.includes(antigaC) && !porNome.includes(outra), j(porNome));
    check("a conta de compra casa pelo nome do fornecedor", porNome.includes(compra), j(porNome));
    check("o nome livre de Outros também", ids(L.doFornecedorOuPessoa(todasC, "ze carlos")).join() === outra);
    check("sem termo, todas; sem resultado, nenhuma", L.doFornecedorOuPessoa(todasC, "  ").length === todasC.length && L.doFornecedorOuPessoa(todasC, "ninguem").length === 0);
    const somada = ids(L.doFornecedorOuPessoa(await listaC(L.vencimentoDoPeriodo(periodo)), "são joão"));
    check("soma com o período: a antiga fica fora", somada.includes(noMesC) && somada.includes(compra) && !somada.includes(antigaC) && !somada.includes(outra), j(somada));

    console.log("\n7. sem corte antes da busca");
    const modelo = await prisma.financialEntry.findUniqueOrThrow({ where: { id: outra } });
    const { id: _id, created_at: _c, updated_at: _u, ...copia } = modelo;
    await prisma.financialEntry.createMany({
      data: Array.from({ length: L.LIMITE_PADRAO_DE_CONTAS_A_PAGAR }, () => ({ ...copia, due_date: dia(mes.de, -100) })),
    });
    const depois = await C.conta("A ultima a vencer", dia(mes.ate, 60), { emporio_supplier_id: forn.id });
    check("no limite padrão ela nem é lida", !ids(await listaC({})).includes(depois));
    check("no teto, a busca acha", ids(L.doFornecedorOuPessoa(await listaC({ limit: D.TETO_DE_CONTAS_A_PAGAR }), "sao joao")).includes(depois));
    const corte = contasDasPrimeirasLinhas(await listaC({ limit: D.TETO_DE_CONTAS_A_PAGAR }), L.LIMITE_PADRAO_DE_CONTAS_A_PAGAR);
    check("mais de 200 linhas: o corte fica com 200 contas, avisa, e a última a vencer fica fora", corte.contas.length === 200 && corte.cortada && !ids(corte.contas).includes(depois));

    // As funções acima só valem se a tela e a folha as chamarem (o defeito era a página não passar o período).
    console.log("\n6. a tela e a folha usam as mesmas funções");
    const fonte = (p: string) => readFileSync(new URL(`../src/app/${p}`, import.meta.url), "utf8");
    const tela = fonte("(dashboard)/emporio/financeiro/pagar/page.tsx");
    const folha = fonte("(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx");
    const componente = fonte("(dashboard)/emporio/_components/contas-a-pagar.tsx");
    check("a tela filtra a lista pelo período", tela.includes("...vencimentoDoPeriodo(periodoDaLista)"));
    check("a folha filtra pelo período, pela busca e pelas marcadas", folha.includes("...vencimentoDoPeriodo(periodoDaLista)") && folha.includes("soAsMarcadas(doFornecedorOuPessoa(daTela, quem), q.ids)"));
    check("a lista manda as marcadas para a folha", componente.includes("&ids="));
    // Q652: a Vercel recusa endereço acima de 14 KB. A conta usa a folha com todos os filtros e uma busca comprida.
    const filtros = new URLSearchParams({ loja: "c".repeat(25), empresa: "c".repeat(25), centro: "c".repeat(25), quem: "Ação ".repeat(12), ver: "a_vencer", de: "2026-12-01", ate: "2026-12-31" });
    const endereco = (n: number) => `https://tibe-agrogestao.vercel.app/emporio/imprimir/relatorio/contas-a-pagar?${filtros}&ids=${Array.from({ length: n }, () => "c".repeat(25)).join(",")}`.length;
    check("o endereço com o máximo de marcadas cabe em 14 KB", endereco(L.LIMITE_DE_MARCADAS_NA_FOLHA) < 14_000 && L.LIMITE_DE_MARCADAS_NA_FOLHA >= 500, String(endereco(L.LIMITE_DE_MARCADAS_NA_FOLHA)));
    check(
      "acima do máximo, a lista explica em vez de abrir a folha",
      componente.includes("selecionadas.length > LIMITE_DE_MARCADAS_NA_FOLHA") &&
        componente.includes("Só dá para imprimir até {LIMITE_DE_MARCADAS_NA_FOLHA} marcadas. Para a lista toda, use Imprimir."),
    );
    check("a tela busca na aba Contas", tela.includes("doFornecedorOuPessoa(doRecorte, quem)") && tela.includes('id="busca-quem-a-pagar"'));
    check(
      "pendentes sem busca: tela e folha leem até o teto e cortam por linha (Q649, Q650)",
      tela.includes('const lendoPendentes = aba === "contas" && !arquivadas;') &&
        tela.includes("const limite = lendoPendentes ? TETO_DE_CONTAS_A_PAGAR : LIMITE_PADRAO_DE_CONTAS_A_PAGAR;") &&
        folha.includes("const limite = TETO_DE_CONTAS_A_PAGAR;") &&
        [tela, folha].every((s) => s.includes("limit: limite")),
    );
    check("com busca a tela não corta por linha", tela.includes("buscando ? null : contasDasPrimeirasLinhas(doRecorte, LIMITE_PADRAO_DE_CONTAS_A_PAGAR)"));
    check(
      "a folha só corta por linha sem busca, sem cartão e sem marcadas",
      folha.includes("!quem && !ver && q.ids === undefined ? contasDasPrimeirasLinhas(daTela, LIMITE_PADRAO_DE_CONTAS_A_PAGAR)"),
    );
    check("o aviso de corte diz linhas ou contas (Q651)", tela.includes('unidadeDoCorte={corte?.cortada ? "linhas" : "contas"}') && componente.includes("{limite} {unidadeDoCorte}"));
    check("a folha avisa no teto e no corte por linha", folha.includes("cortada: q.ids === undefined && (res.data.length >= limite || !!corte?.cortada),"));
    check("a folha recebe quem da tela", tela.includes('if (quem) paramsDaFolha.set("quem", quem);'));
    check("a ficha do fornecedor abre o A pagar com a busca", fonte("(dashboard)/emporio/fornecedores/_components/a-pagar-do-fornecedor.tsx").includes("new URLSearchParams({ quem: nome })"));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M252 passou");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
