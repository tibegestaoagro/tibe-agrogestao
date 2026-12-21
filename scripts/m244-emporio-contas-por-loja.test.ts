/**
 * M244: Módulo 39 (Empório), A pagar e A receber por loja (Q525, Q526): agrupar por loja, subtotal e a folha impressa.
 * Roda: `npm run test:m244` (sem banco).
 *
 * 1 agruparPorLoja: blocos pelo nome, "Sem loja" no fim, subtotal e total em centavos;
 * 2 a ordem de dentro do bloco é a de entrada; 3 montarListaImpressa: com loja escolhida é um bloco só;
 * 4 as linhas da folha (A pagar, Pagas, A receber) trazem o saldo certo e a loja.
 */
import { agruparPorLoja, linhasDasContasAPagar, linhasDasContasPagas, linhasDosTitulosAReceber, montarListaImpressa, SEM_LOJA } from "../src/lib/emporio/contas-por-loja";
import type { ContaAPagarView, PagamentoView } from "../src/lib/actions/emporio-despesas";
import type { LinhaDoTitulo } from "../src/lib/emporio/titulos-a-receber";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M244: Módulo 39 (Empório), contas por loja, lógica pura\n");

type Item = { id: string; loja: string | null; nome: string | null; valor: number };
const itens: Item[] = [
  { id: "1", loja: "b", nome: "Zeta", valor: 0.1 },
  { id: "2", loja: "a", nome: "Alfa", valor: 10 },
  { id: "3", loja: null, nome: null, valor: 5 },
  { id: "4", loja: "b", nome: "Zeta", valor: 0.2 },
  { id: "5", loja: "a", nome: "Alfa", valor: 2.5 },
];
const g = agruparPorLoja(itens, (i) => ({ id: i.loja, nome: i.nome }), (i) => i.valor);

console.log("1. blocos, ordem e soma");
check("três blocos", g.blocos.length === 3, String(g.blocos.length));
check("pelo nome da loja, e Sem loja no fim", g.blocos.map((b) => b.nome).join("|") === `Alfa|Zeta|${SEM_LOJA}`, g.blocos.map((b) => b.nome).join("|"));
check("subtotal da Alfa", g.blocos[0].subtotal === 12.5, String(g.blocos[0].subtotal));
check("0,10 + 0,20 dá 0,30 sem deriva", g.blocos[1].subtotal === 0.3, String(g.blocos[1].subtotal));
check("total geral é a soma dos blocos", g.total === 17.8, String(g.total));
check("dentro do bloco, a ordem de entrada", g.blocos[0].itens.map((i) => i.id).join(",") === "2,5");
check("lista vazia: sem bloco e total zero", agruparPorLoja([], () => ({ id: null, nome: null }), () => 0).blocos.length === 0);

console.log("\n2. a chave é o id, o nome só quando não há id");
const porNome = agruparPorLoja(
  [
    { n: "Loja X", v: 1 },
    { n: "Loja X", v: 2 },
  ],
  (x) => ({ id: null, nome: x.n }),
  (x) => x.v,
);
check("duas baixas da mesma loja (só o nome) caem no mesmo bloco", porNome.blocos.length === 1 && porNome.blocos[0].subtotal === 3);
const semNome = agruparPorLoja([{ v: 1 }], () => ({ id: "x", nome: null }), (x) => x.v);
check("id sem nome vira Loja, não Sem loja", semNome.blocos[0].nome === "Loja");

console.log("\n3. a folha");
const linhasBase = linhasDosTitulosAReceber(
  [
    { entry_id: "e1", documento: "Venda nº 1", cliente: "Ana", vencimento: "2026-12-20", situacao: "vencido", aberto: 100, establishment_id: "a" },
    { entry_id: "e2", documento: "Venda nº 2", cliente: "Bia", vencimento: null, situacao: "a_vencer", aberto: 50.5, establishment_id: "b" },
  ] as unknown as LinhaDoTitulo[],
  (id) => ({ a: "Alfa", b: "Beta" })[id] ?? null,
);
const todas = montarListaImpressa(linhasBase, { agrupar: true, rotuloDaData: "Vencimento", rotuloDoValor: "Saldo" });
check("Todas as lojas: um bloco por loja", todas.agrupada && todas.blocos.length === 2);
check("total geral e quantidade", todas.total === 150.5 && todas.quantidade === 2, `${todas.total}/${todas.quantidade}`);
const uma = montarListaImpressa(linhasBase.slice(0, 1), { agrupar: false, rotuloDaData: "Vencimento", rotuloDoValor: "Saldo" });
check("com a loja escolhida: um bloco só, sem cabeçalho de loja", !uma.agrupada && uma.blocos.length === 1 && uma.total === 100);
check("a situação do título", linhasBase[0].situacao === "Vencido" && linhasBase[1].situacao === "A vencer");
check("sem vencimento, a data é nula", linhasBase[1].data === null);
check("cortada vem de fora e padrão é falso", !todas.cortada && montarListaImpressa([], { agrupar: true, rotuloDaData: "", rotuloDoValor: "", cortada: true }).cortada);

console.log("\n4. contas a pagar e pagas");
const conta = {
  entry_id: "c1",
  origin: "avulsa",
  name: "Luz",
  cost_center: null,
  establishment_id: "a",
  establishment_name: "Alfa",
  open_amount: 40,
  situation: "parcial",
  due_date: "2026-12-01",
  supplier_name: "Cemig",
} as unknown as ContaAPagarView;
const [l] = linhasDasContasAPagar([conta], "2026-12-21");
check("o saldo é o que falta pagar", l.valor === 40);
check("vencida e parcial", l.situacao === "Vencida, Parcial", l.situacao);
check("a origem e o fornecedor na segunda linha", l.detalhe === "Avulsa, Cemig", l.detalhe);
const [p] = linhasDasContasPagas([
  { id: "p1", name: "Luz", origin: "avulsa", payee_name: "Cemig", paid_on: "2026-12-10", amount: -5, is_reversal: true, reversed: false, establishment_name: "Alfa" },
] as unknown as PagamentoView[]);
check("o estorno entra negativo e marcado", p.valor === -5 && p.situacao === "Estorno");
check("a baixa agrupa pelo nome da loja", p.loja_id === null && p.loja_nome === "Alfa");

if (falhas > 0) {
  console.log(`\n❌ ${falhas} falha(s)`);
  process.exit(1);
}
console.log("\n✅ M244 passou");
