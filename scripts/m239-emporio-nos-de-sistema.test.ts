/**
 * M239: Módulo 39 (Empório), frente F1 de 21/12 (Q511): o mapa dos nós de sistema dos centros de custo
 * (nome original, tipo e finalidade) e os ajudantes puros da tela de centros.
 * Nasceu do contrato do plano e foi apertada depois da revisão: agora fixa o texto exato das 15 finalidades
 * (conferidas contra o ponto de lançamento de cada nó), a ordem que `estrutura.ts` monta a partir do mapa e
 * os casos de ponta dos ajudantes. O texto do motivo do subcentro NÃO é fixado, só o que ele não repete.
 * Roda: `npm run test:m239` (sem banco)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EmporioCostCenterSystemKey } from "../src/generated/prisma/enums";
import {
  NOS_DE_SISTEMA_DO_EMPORIO,
  dadosDoNoDeSistema,
  foiRenomeado,
  lugaresParaCentroNovo,
  motivoSemSubcentroDoSistema,
  nomeTravado,
} from "../src/lib/emporio/nos-de-sistema";
import { CHAVES_FORA_DAS_LINHAS } from "../src/lib/emporio/entra-na-dre";
import { PARTES_DO_EMPORIO, partesQueBatem } from "../src/app/(dashboard)/manual/_conteudo/indice";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏬 M239: Módulo 39 (Empório), F1 de 21/12: o mapa dos nós de sistema dos centros de custo\n");

const ESPERADO: Record<string, { nome: string; tipo: "despesa" | "receita" }> = {
  mercadorias: { nome: "Mercadorias para revenda", tipo: "despesa" },
  frete: { nome: "Frete de entrega", tipo: "despesa" },
  taxas_cartao: { nome: "Taxas de cartão", tipo: "despesa" },
  antecipacao: { nome: "Antecipação de recebíveis", tipo: "despesa" },
  diferenca_caixa_falta: { nome: "Diferença de caixa (falta)", tipo: "despesa" },
  devolucoes: { nome: "Devoluções de vendas", tipo: "despesa" },
  tarifas_bancarias: { nome: "Tarifas bancárias", tipo: "despesa" },
  a_classificar: { nome: "A classificar", tipo: "despesa" },
  vendas: { nome: "Vendas", tipo: "receita" },
  acordo: { nome: "Acordo de fiado", tipo: "receita" },
  diferenca_caixa_sobra: { nome: "Diferença de caixa (sobra)", tipo: "receita" },
  receitas_a_classificar: { nome: "Receitas a classificar", tipo: "receita" },
  entre_empresas_receber: { nome: "Entre empresas (a receber)", tipo: "receita" },
  entre_empresas_pagar: { nome: "Entre empresas (a pagar)", tipo: "despesa" },
  estoque_maquinas_usadas: { nome: "Estoque de máquinas usadas", tipo: "despesa" },
};

console.log("1. O mapa cobre o enum inteiro, com os nomes de fábrica literais");
const valoresDoEnum = Object.values(EmporioCostCenterSystemKey) as string[];
const chavesDoMapa = Object.keys(NOS_DE_SISTEMA_DO_EMPORIO);
check("o enum tem 15 valores", valoresDoEnum.length === 15, String(valoresDoEnum.length));
check("o mapa tem 15 chaves", chavesDoMapa.length === 15, String(chavesDoMapa.length));
check(
  "todo valor do enum tem entrada",
  valoresDoEnum.every((v) => chavesDoMapa.includes(v)),
  valoresDoEnum.filter((v) => !chavesDoMapa.includes(v)).join(","),
);
check(
  "o mapa não tem chave que o enum não tem",
  chavesDoMapa.every((k) => valoresDoEnum.includes(k)),
  chavesDoMapa.filter((k) => !valoresDoEnum.includes(k)).join(","),
);
for (const [chave, { nome, tipo }] of Object.entries(ESPERADO)) {
  const d = (NOS_DE_SISTEMA_DO_EMPORIO as Record<string, { nome_original: string; tipo: string }>)[chave];
  check(`${chave}: nome "${nome}" e tipo ${tipo}`, d?.nome_original === nome && d?.tipo === tipo, JSON.stringify(d));
}
const tipos = Object.values(NOS_DE_SISTEMA_DO_EMPORIO).map((d) => d.tipo);
check("10 de despesa", tipos.filter((t) => t === "despesa").length === 10);
check("5 de receita", tipos.filter((t) => t === "receita").length === 5);

console.log("\n2. As finalidades: o texto exato e a forma");
const FINALIDADES: Record<string, string> = {
  mercadorias: "a compra de mercadorias para revenda",
  frete: "o frete cobrado do cliente, que é repassado à transportadora",
  taxas_cartao: "as taxas que o cartão cobra nas vendas",
  antecipacao: "o custo das antecipações de recebíveis do cartão",
  diferenca_caixa_falta: "a falta de dinheiro achada ao contar o caixa (na abertura, na conferência ou no encerramento do turno) ou ao confirmar uma entrega (à gerência ou ao banco)",
  devolucoes: "as devoluções de vendas",
  tarifas_bancarias: "a tarifa bancária cobrada nas transferências entre contas",
  a_classificar: "a despesa lançada sem centro de custo, até alguém reclassificar",
  vendas: "o valor das vendas",
  acordo: "as parcelas dos acordos de fiado",
  diferenca_caixa_sobra: "a sobra de dinheiro achada ao contar o caixa (na abertura, na conferência ou no encerramento do turno) ou ao confirmar uma entrega (à gerência ou ao banco)",
  receitas_a_classificar: "a receita que chegou sem centro de custo na implantação do sistema, até alguém classificar",
  entre_empresas_receber: "o que uma empresa do grupo tem a receber de outra",
  entre_empresas_pagar: "o que uma empresa do grupo tem a pagar a outra",
  estoque_maquinas_usadas: "o gasto de reforma das máquinas usadas, que só vira custo quando a máquina é vendida",
};
for (const [chave, texto] of Object.entries(FINALIDADES)) {
  const d = (NOS_DE_SISTEMA_DO_EMPORIO as Record<string, { finalidade: string }>)[chave];
  check(`${chave}: finalidade exata`, d?.finalidade === texto, d?.finalidade);
}
for (const [chave, d] of Object.entries(NOS_DE_SISTEMA_DO_EMPORIO)) {
  const f = d.finalidade;
  check(`${chave}: finalidade preenchida`, typeof f === "string" && f.trim().length > 0);
  check(`${chave}: começa em minúscula`, f.length > 0 && f[0] === f[0].toLowerCase() && f[0] !== f[0].toUpperCase());
  check(`${chave}: sem ponto final`, !/[.!?…]\s*$/.test(f), f);
  check(`${chave}: sem espaço sobrando nas pontas`, f === f.trim());
}
check(
  "nenhum texto do mapa tem travessão (U+2014)",
  !JSON.stringify(NOS_DE_SISTEMA_DO_EMPORIO).includes("\u2014"),
);

check("fica fora das linhas da DRE", (CHAVES_FORA_DAS_LINHAS as string[]).includes("estoque_maquinas_usadas"));
check("o nome é travado", nomeTravado({ system_key: "estoque_maquinas_usadas", parent_id: "x", type: "despesa" }) === "Estoque de máquinas usadas");

console.log("\n3. dadosDoNoDeSistema");
check("null dá null", dadosDoNoDeSistema(null) === null);
check("chave desconhecida dá null", dadosDoNoDeSistema("inventado") === null);
check("frete dá o nome de fábrica", dadosDoNoDeSistema("frete")?.nome_original === "Frete de entrega");
check("vendas é receita", dadosDoNoDeSistema("vendas")?.tipo === "receita");
check("string vazia dá null", dadosDoNoDeSistema("") === null);
check("chave herdada do Object (toString, __proto__) dá null, sem exceção", dadosDoNoDeSistema("toString") === null && dadosDoNoDeSistema("__proto__") === null);
check("chave com caixa trocada dá null (a chave é exata)", dadosDoNoDeSistema("Frete") === null);

console.log("\n4. foiRenomeado");
check("nome trocado: sim", foiRenomeado({ system_key: "frete", name: "Custos de produção" }) === true);
check("nome de fábrica: não", foiRenomeado({ system_key: "frete", name: "Frete de entrega" }) === false);
check("nome de fábrica com espaços nas pontas: não", foiRenomeado({ system_key: "frete", name: "  Frete de entrega " }) === false);
check("sem system_key: não", foiRenomeado({ system_key: null, name: "Qualquer" }) === false);
check("system_key desconhecida: não, sem exceção", foiRenomeado({ system_key: "inventado", name: "Qualquer" }) === false);
check("caixa diferente conta como renomeado (comparação exata)", foiRenomeado({ system_key: "frete", name: "frete de entrega" }) === true);

console.log("\n5. lugaresParaCentroNovo");
type C = Parameters<typeof lugaresParaCentroNovo>[0][number];
const base = { code_label: null, system_key: null, active: true, entries_count: 0 };
const centros: C[] = [
  { ...base, id: "rd", name: "Despesas", parent_id: null, type: "despesa" },
  { ...base, id: "rr", name: "Receitas", parent_id: null, type: "receita" },
  { ...base, id: "G", name: "G", parent_id: "rd", type: "despesa" },
  { ...base, id: "F", name: "F", parent_id: "rd", type: "despesa", entries_count: 2 },
  { ...base, id: "S", name: "Frete de entrega", parent_id: "rd", type: "despesa", system_key: "frete" },
  { ...base, id: "I", name: "I", parent_id: "rd", type: "despesa", active: false },
  { ...base, id: "R", name: "R", parent_id: "rr", type: "receita" },
];
const ld = lugaresParaCentroNovo(centros, "despesa");
const idsD = ld.map((l) => l.id);
check("despesa: a raiz Despesas vem primeiro", idsD[0] === "rd", idsD.join(","));
check("despesa: devolve G", idsD.includes("G"));
check("despesa: não devolve F (tem lançamentos)", !idsD.includes("F"));
check("despesa: não devolve S (nó de sistema)", !idsD.includes("S"));
check("despesa: não devolve I (inativo)", !idsD.includes("I"));
check("despesa: não devolve R (outro tipo)", !idsD.includes("R"));
check("despesa: não devolve a raiz Receitas", !idsD.includes("rr"));
check("despesa: caminho de G é Despesas > G", ld.find((l) => l.id === "G")?.caminho === "Despesas > G", ld.find((l) => l.id === "G")?.caminho);
const lr = lugaresParaCentroNovo(centros, "receita");
check("receita: só Receitas e R, nessa ordem", lr.map((l) => l.id).join(",") === "rr,R", lr.map((l) => l.id).join(","));
const comRaizArquivada = centros.map((c) => (c.id === "rd" ? { ...c, active: false } : c));
check(
  "raiz inativa (arquivada) não é oferecida como lugar",
  !lugaresParaCentroNovo(comRaizArquivada, "despesa").some((l) => l.id === "rd"),
  lugaresParaCentroNovo(comRaizArquivada, "despesa").map((l) => l.id).join(","),
);
check("lista vazia dá lista vazia", lugaresParaCentroNovo([], "despesa").length === 0);
const comCodigo = centros.map((c) => (c.id === "G" ? { ...c, code_label: "01.02" } : c));
check(
  "usa o code_label no caminho",
  lugaresParaCentroNovo(comCodigo, "despesa").find((l) => l.id === "G")?.caminho === "Despesas > 01.02 G",
  lugaresParaCentroNovo(comCodigo, "despesa").find((l) => l.id === "G")?.caminho,
);
const aninhado: C[] = [...centros, { ...base, id: "G2", name: "Sub", parent_id: "G", type: "despesa" }];
check(
  "grupo dentro de grupo: caminho completo",
  lugaresParaCentroNovo(aninhado, "despesa").find((l) => l.id === "G2")?.caminho === "Despesas > G > Sub",
  lugaresParaCentroNovo(aninhado, "despesa").find((l) => l.id === "G2")?.caminho,
);

console.log("\n6. motivoSemSubcentroDoSistema");
const motivo = motivoSemSubcentroDoSistema({ system_key: "taxas_cartao", name: "x" });
const fin = NOS_DE_SISTEMA_DO_EMPORIO.taxas_cartao.finalidade;
// O texto não é fixado: só que existe e que não repete a finalidade (a árvore já a mostra na linha do nó).
check("existe para nó de sistema e não é vazio", typeof motivo === "string" && motivo.trim().length > 0, String(motivo));
check("não repete a finalidade do nó", !!motivo && !motivo.includes(fin), String(motivo));
check("sem system_key dá null", motivoSemSubcentroDoSistema({ system_key: null, name: "x" }) === null);
check("system_key desconhecida dá null, sem exceção", motivoSemSubcentroDoSistema({ system_key: "inventado", name: "x" }) === null);

console.log("\n7. A ordem que estrutura.ts monta a partir do mapa");
// `ORDEM_DOS_NOS` não é exportada e importar `estrutura.ts` puxa o Prisma: lê-se o fonte (a suíte é sem banco).
const fonteEstrutura = readFileSync(join(__dirname, "..", "src", "lib", "emporio", "estrutura.ts"), "utf8");
const blocoOrdem = /const ORDEM_DOS_NOS[^=]*=\s*\[([\s\S]*?)\];/.exec(fonteEstrutura);
const ordemMontada = blocoOrdem ? [...blocoOrdem[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]) : [];
const ordemDeAntes = Object.keys(ESPERADO);
check("ORDEM_DOS_NOS achada no fonte", ordemMontada.length > 0);
check("a ordem montada é a de antes da F1, com o nó das máquinas no fim", ordemMontada.join(",") === ordemDeAntes.join(","), ordemMontada.join(","));
check("o mapa tem as chaves na mesma ordem", chavesDoMapa.join(",") === ordemDeAntes.join(","), chavesDoMapa.join(","));
check(
  "nome e tipo de cada nó vêm do mapa, não de literal em estrutura.ts",
  /nome:\s*NOS_DE_SISTEMA_DO_EMPORIO\[chave\]\.nome_original/.test(fonteEstrutura) &&
    /tipo:\s*NOS_DE_SISTEMA_DO_EMPORIO\[chave\]\.tipo/.test(fonteEstrutura),
);

console.log("\n8. A busca do Manual acha o que a tela nova ensina");
const slugs = (termo: string) => partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);
for (const termo of ["novo centro", "voltar ao nome original"]) {
  const s = slugs(termo);
  check(`"${termo}" traz centros-de-custo`, s.includes("centros-de-custo"), s.join(","));
  check(`"${termo}" não traz tudo`, s.length < PARTES_DO_EMPORIO.length, s.join(","));
}

if (falhas > 0) {
  console.log(`\n❌ ${falhas} falha(s)`);
  process.exit(1);
}
console.log("\n✅ M239 verde");
