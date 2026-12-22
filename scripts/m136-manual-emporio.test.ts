/**
 * M136: Módulo 39 (Meu Empório), UX onda 7: a estrutura do manual.
 * Roda: `npm run test:m136` (sem banco: não importa o prisma, por isso não usa exigirBancoLocal).
 *
 * Escrita do plano `2026-11-28-emporio-ux-onda7-manual.md` (no histórico do git)
 * (decisões 1, 2, 6, 7 e 12, e a Task 5), sem ler o texto das partes.
 *
 * Como acha as âncoras: RENDERIZA cada parte (CONTEUDOS[slug] com
 * renderToStaticMarkup, de react-dom/server) e lê os `id="..."` do HTML. Se uma
 * parte não renderiza sob tsx (ex.: figura com id inexistente lança), a suíte
 * registra a falha daquela parte e cai para o `id="..."` literal do código da
 * função, para os outros links não ficarem sem checagem.
 *
 * Seção 1: as 34 partes, o mapa de conteúdo e os slugs que saíram.
 * Seção 2: PARTES_ANTIGAS (os redirecionamentos da decisão 6).
 * Seção 3: as âncoras fixas da decisão 7.
 * Seção 4: todo link /manual/emporio/<slug>(#id) aponta para parte viva e âncora existente.
 * Seção 5: figuras e animações usadas existem nas definições, e as novas estão lá.
 * Seção 6: os arquivos de imagem (PNG de computador e de celular, GIF). Só passa
 *          depois das fotos da Task 6: antes disso reprova de propósito.
 * Seção 7: frases que não existem mais nas telas.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as Indice from "@/app/(dashboard)/manual/_conteudo/indice";
import { CONTEUDOS } from "@/app/(dashboard)/manual/_conteudo/conteudos";
import { FIGURAS } from "@/app/(dashboard)/manual/_conteudo/figuras";
import { ANIMACOES } from "@/app/(dashboard)/manual/_conteudo/animacoes";

let falhas = 0;
let acertos = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) {
    acertos += 1;
    console.log(`  ✅ ${nome}`);
  } else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const RAIZ = process.cwd();
const PASTA_MANUAL = path.join(RAIZ, "src", "app", "(dashboard)", "manual");
const PASTA_EMPORIO = path.join(RAIZ, "src", "app", "(dashboard)", "emporio");
const PASTA_IMAGENS = path.join(RAIZ, "public", "manual", "emporio");

const { PARTES_DO_EMPORIO } = Indice;
const PARTES_ANTIGAS = (Indice as { PARTES_ANTIGAS?: Record<string, string> }).PARTES_ANTIGAS;

const VIVAS = new Set(PARTES_DO_EMPORIO.map((p) => p.slug));
/** Página que vive fora da sequência de partes, mas é alvo válido de link. */
const EXTRAS_VALIDAS = new Set(["vendedor-imprimir"]);

/** Decisão 1: saem estes quatro. */
const SLUGS_QUE_SAIRAM = ["resultado", "relatorios", "despesas", "financeiro-das-lojas"];
/** Decisão 1: entram estes três. */
const SLUGS_NOVOS = ["dinheiro", "a-pagar", "estatisticas", "centros-de-custo", "vendedores"];
/** Decisão 6, literal. */
const ANTIGAS_ESPERADAS: Record<string, string> = {
  "financeiro-das-lojas": "dinheiro",
  despesas: "a-pagar",
  resultado: "estatisticas#resultado",
  relatorios: "estatisticas#vendas",
};
/** Decisão 7: âncoras fixas, contrato entre as tarefas. */
const ANCORAS_FIXAS: Record<string, string[]> = {
  estatisticas: ["visao-geral", "vendas", "dinheiro", "resultado", "imprimir"],
  dinheiro: ["hoje", "a-receber", "aprovacoes", "conferir-com-o-banco", "conta-a-receber", "previsao", "lancamento-direto", "conferir-em-lote", "conciliar-extrato-ofx", "encontro-de-contas", "juros-e-multa", "fechamento-do-mes"],
  // Documento Mestre, Entrega 2a: estornar um pagamento (A pagar) e um recebimento de fiado.
  "a-pagar": ["contas", "estornar", "despesas-fixas", "vendeu-pagou"],
  fiado: ["estornar-recebimento"],
  // Documento Mestre, Entrega 1: a parte dos centros de custo e a seção Empresas.
  "centros-de-custo": ["arvore", "subcentro", "mover", "classificacao", "lancamentos", "reclassificar"],
  configuracoes: ["empresas"],
  // Entrega 4c-1: o dinheiro entre empresas do grupo.
  caixa: ["entre-empresas"],
};
/** Decisão 2: as figuras novas. */
const FIGURAS_NOVAS = [
  "loja-do-topo",
  "inicio",
  "estatisticas-visao-geral",
  "balcao-campos-a-vista",
  // Documento Mestre, Entrega 1.
  "centros-arvore",
  "centros-acoes",
  "centros-novo-subcentro",
  "centros-classificacao",
  "centros-lancamentos",
  "conta-avulsa-nova",
  "empresas-configuracoes",
  // Documento Mestre, Entrega 2a.
  "pagar-parcial",
  "saldo-negativo-aviso",
  "estornar-baixa",
  // Documento Mestre, Entrega 2b.
  "fiado-desconto",
  "pagar-encargos",
  "receber-lote",
  // Documento Mestre, Entrega 2b-2.
  "conta-a-receber-nova",
  "prever-titulo",
  "lancamento-direto",
  // Documento Mestre, Entrega 5.
  "conciliacao-banco",
  // Documento Mestre, Entrega 4c-1.
  "entre-empresas-posicao",
  "entre-empresas-transferir",
  "entre-empresas-devolver",
  // Documento Mestre, Entrega 4c-2.
  "encontro-de-contas-titulos",
  "encontro-de-contas-resumo",
  // Documento Mestre, Entrega 4c-3.
  "juros-e-multa-configuracoes",
  "juros-e-multa-receber",
  // Documento Mestre, Entrega 6a.
  "fechamento-lista",
  "fechamento-previa",
  // Documento Mestre, Entrega 6b.
  "fechamento-resultado",
  // Documento Mestre, Entrega 7a.
  "dre-quadro",
  "dre-origem",
  "configuracoes-resultados",
  // Documento Mestre, Entrega 7b.
  "itens-resultado",
  "curva-abc-contribuicao",
  "dre-comparada",
  // Documento Mestre, Entrega 7c.
  "equilibrio-quadro",
  "estoque-a-custo",
];

/**
 * Frases que a tela não diz mais. Cada uma foi trocada nas ondas 1 a 6; se
 * voltar ao manual, o leitor procura um botão que não existe. Procuradas no
 * texto renderizado das partes, na legenda, alt, marcas e passos de
 * figuras.ts e animacoes.ts, e no código de vendedor-imprimir/page.tsx.
 */
const FRASES_PROIBIDAS: { frase: string; vale: RegExp }[] = [
  { frase: "Abrir o Caixa 1", vale: /Abrir o Caixa 1/ },
  { frase: "aba Cobrança", vale: /aba Cobrança/i },
  { frase: "Ver relatório", vale: /Ver relatório/ },
  { frase: "Mês atual", vale: /Mês atual/ },
  { frase: "Esta semana", vale: /Esta semana/ },
  { frase: "filtro de loja", vale: /filtro de loja/i },
  { frase: "Novo estabelecimento", vale: /Novo estabelecimento/ },
  { frase: "faixa do rodapé", vale: /faixa do rodapé/i },
  { frase: "Cliente novo", vale: /Cliente novo/ },
  // "Posição de caixa" ainda existe em contexto certo (o relatório "Posição de
  // caixa por lugar"): só as formas erradas, de aba, reprovam.
  { frase: "aba Posição de caixa", vale: /aba\s+["“]?Posição de caixa/i },
  { frase: "Em Posição de caixa", vale: /\bem\s+["“]?Posição de caixa/i },
];
/**
 * "Cadastrar novo cliente" ainda existe (o botão da janela de cliente, no caso
 * "sem cliente"). Reprova só a frase que manda clicar nele sem a condição: a
 * mesma frase (até o ponto) precisa dizer "sem cliente".
 */
function cadastrarNovoClienteSemCondicao(texto: string): string[] {
  return texto
    .split(/(?<=[.!?])\s+/)
    .filter((f) => /clique em\s+["“]?Cadastrar novo cliente/i.test(f) && !/sem cliente/i.test(f));
}

function decodificar(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
}

function arquivosDe(pasta: string, ext: RegExp): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(pasta)) {
    const cheio = path.join(pasta, nome);
    if (statSync(cheio).isDirectory()) saida.push(...arquivosDe(cheio, ext));
    else if (ext.test(nome)) saida.push(cheio);
  }
  return saida;
}
const rel = (f: string) => path.relative(RAIZ, f).replace(/\\/g, "/");

console.log("📖 M136: Módulo 39 (Meu Empório), UX onda 7: a estrutura do manual\n");

const slugsVivos = PARTES_DO_EMPORIO.map((p) => p.slug);
const slugsDeConteudo = Object.keys(CONTEUDOS);

// ---------------------------------------------------------------- 1
console.log("1. As partes");
check("são 35 partes em PARTES_DO_EMPORIO", PARTES_DO_EMPORIO.length === 35, `são ${PARTES_DO_EMPORIO.length}`);
check("nenhum slug repetido", new Set(slugsVivos).size === slugsVivos.length);
const semConteudo = slugsVivos.filter((s) => typeof CONTEUDOS[s] !== "function");
check("toda parte de PARTES_DO_EMPORIO tem conteúdo em CONTEUDOS", semConteudo.length === 0, semConteudo.join(", "));
const semParte = slugsDeConteudo.filter((s) => !VIVAS.has(s));
check("todo conteúdo de CONTEUDOS tem parte em PARTES_DO_EMPORIO", semParte.length === 0, semParte.join(", "));
for (const s of SLUGS_QUE_SAIRAM) {
  check(`a parte "${s}" saiu (índice e conteúdo)`, !VIVAS.has(s) && !(s in CONTEUDOS));
}
for (const s of SLUGS_NOVOS) {
  check(`a parte "${s}" entrou (índice e conteúdo)`, VIVAS.has(s) && typeof CONTEUDOS[s] === "function");
}
// A ordem do menu: os centros de custo ficam logo depois de A pagar e antes de Estatísticas.
check(
  'a parte "centros-de-custo" vem depois de "a-pagar" e antes de "estatisticas"',
  slugsVivos.indexOf("centros-de-custo") === slugsVivos.indexOf("a-pagar") + 1 &&
    slugsVivos.indexOf("estatisticas") === slugsVivos.indexOf("centros-de-custo") + 1,
);

// ---------------------------------------------------------------- 2
console.log("\n2. PARTES_ANTIGAS (redirecionamentos)");
check("PARTES_ANTIGAS é exportada de indice.ts", PARTES_ANTIGAS !== undefined);
const antigas = PARTES_ANTIGAS ?? {};
check(
  "PARTES_ANTIGAS tem exatamente as 4 chaves da decisão 6",
  j(Object.keys(antigas).sort()) === j(Object.keys(ANTIGAS_ESPERADAS).sort()),
  Object.keys(antigas).join(", "),
);
for (const [de, para] of Object.entries(ANTIGAS_ESPERADAS)) {
  check(`"${de}" redireciona para "${para}"`, antigas[de] === para, `é ${antigas[de]}`);
}
for (const antigo of Object.keys(antigas)) {
  check(`o endereço antigo "${antigo}" não é parte viva`, !VIVAS.has(antigo));
}
function j(x: unknown): string {
  return JSON.stringify(x);
}

// ---------------------------------------------------------------- ancoras
type Renderizada = { html: string; texto: string; ancoras: Set<string>; erro?: string };
const renderizadas = new Map<string, Renderizada>();
const codigoPorArquivo = new Map<string, string>();
for (const f of arquivosDe(path.join(PASTA_MANUAL, "_conteudo"), /\.tsx?$/)) {
  codigoPorArquivo.set(f, readFileSync(f, "utf-8"));
}

/** Plano B: o `id="x"` literal em todo o código das partes (inclui a função certa e as vizinhas). */
function ancorasDoCodigo(): Set<string> {
  const s = new Set<string>();
  for (const [f, cod] of codigoPorArquivo) {
    if (!f.endsWith(".tsx")) continue;
    for (const m of cod.matchAll(/\bid=["{`']+([a-z0-9-]+)/g)) s.add(m[1]);
  }
  return s;
}

for (const slug of slugsVivos) {
  const fn = CONTEUDOS[slug];
  if (typeof fn !== "function") continue;
  try {
    const html = renderToStaticMarkup(createElement(fn));
    const ancoras = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    renderizadas.set(slug, { html, texto: decodificar(html), ancoras });
  } catch (e) {
    renderizadas.set(slug, { html: "", texto: "", ancoras: ancorasDoCodigo(), erro: (e as Error).message });
  }
}

// ---------------------------------------------------------------- 3
console.log("\n3. As âncoras fixas (decisão 7)");
const naoRenderizam = [...renderizadas].filter(([, r]) => r.erro);
check(
  "toda parte renderiza sob tsx (as âncoras vêm do HTML)",
  naoRenderizam.length === 0,
  naoRenderizam.map(([s, r]) => `${s}: ${r.erro}`).join(" | "),
);
for (const [slug, ids] of Object.entries(ANCORAS_FIXAS)) {
  const r = renderizadas.get(slug);
  for (const id of ids) {
    check(`${slug}#${id} existe`, !!r && r.ancoras.has(id));
  }
}
for (const [de, para] of Object.entries(antigas)) {
  const [slug, ancora] = para.split("#");
  const viva = VIVAS.has(slug);
  check(`o destino de "${de}" ("${slug}") é parte viva`, viva);
  if (ancora) check(`o destino de "${de}" ("${para}") tem a âncora`, !!renderizadas.get(slug)?.ancoras.has(ancora));
}

// ---------------------------------------------------------------- 4
console.log("\n4. Links do manual e das telas para o manual");
type Link = { arquivo: string; slug: string; ancora: string | null };
const links: Link[] = [];
const fontes = [
  ...arquivosDe(PASTA_MANUAL, /\.tsx?$/),
  ...arquivosDe(PASTA_EMPORIO, /\.tsx?$/),
];
for (const f of fontes) {
  const cod = f.startsWith(path.join(PASTA_MANUAL, "_conteudo")) ? (codigoPorArquivo.get(f) ?? "") : readFileSync(f, "utf-8");
  // `${B}/slug#id` e `${BASE_DO_EMPORIO}/slug#id` (nos .tsx do manual) e o literal "/manual/emporio/slug#id".
  const padroes = [
    /\$\{B\}\/([a-z0-9-]+)(?:#([a-z0-9-]+))?/g,
    /\$\{BASE_DO_EMPORIO\}\/([a-z0-9-]+)(?:#([a-z0-9-]+))?/g,
    /\/manual\/emporio\/([a-z0-9-]+)(?:#([a-z0-9-]+))?/g,
  ];
  for (const p of padroes) {
    for (const m of cod.matchAll(p)) links.push({ arquivo: rel(f), slug: m[1], ancora: m[2] ?? null });
  }
}
// Links do HTML renderizado (href="/manual/emporio/x#y"), que pega os montados por helper.
for (const [slug, r] of renderizadas) {
  for (const m of r.html.matchAll(/href="\/manual\/emporio\/([a-z0-9-]+)(?:#([a-z0-9-]+))?"/g)) {
    links.push({ arquivo: `(renderizado) ${slug}`, slug: m[1], ancora: m[2] ?? null });
  }
}
check("achou links para checar", links.length > 0, "0 links: o varredor está quebrado");

const unicos = new Map<string, Link>();
for (const l of links) unicos.set(`${l.arquivo}|${l.slug}|${l.ancora}`, l);
const mortos: string[] = [];
const semAncora: string[] = [];
for (const l of unicos.values()) {
  const alvo = `${l.slug}${l.ancora ? `#${l.ancora}` : ""}`;
  if (!VIVAS.has(l.slug) && !EXTRAS_VALIDAS.has(l.slug)) {
    mortos.push(`${l.arquivo} -> ${alvo}`);
    continue;
  }
  if (l.ancora && !renderizadas.get(l.slug)?.ancoras.has(l.ancora)) semAncora.push(`${l.arquivo} -> ${alvo}`);
}
check(`todo link aponta para parte viva (${unicos.size} links)`, mortos.length === 0, `\n       ${mortos.join("\n       ")}`);
check("todo link com # aponta para âncora que existe", semAncora.length === 0, `\n       ${semAncora.join("\n       ")}`);

// ---------------------------------------------------------------- 5
console.log("\n5. Figuras e animações usadas");
const usadas = (re: RegExp) => {
  const s = new Map<string, string[]>();
  for (const [f, cod] of codigoPorArquivo) {
    if (!f.endsWith(".tsx")) continue;
    for (const m of cod.matchAll(re)) s.set(m[1], [...(s.get(m[1]) ?? []), rel(f)]);
  }
  return s;
};
const figurasUsadas = usadas(/<Figura\s+id="([^"]+)"/g);
const animacoesUsadas = usadas(/<Animacao\s+id="([^"]+)"/g);
const idsFiguras = new Set(FIGURAS.map((f) => f.id));
const idsAnimacoes = new Set(ANIMACOES.map((a) => a.id));
check("achou <Figura id> no manual", figurasUsadas.size > 0);
const figuraFantasma = [...figurasUsadas].filter(([id]) => !idsFiguras.has(id));
check(
  "toda <Figura id> usada existe em FIGURAS",
  figuraFantasma.length === 0,
  figuraFantasma.map(([id, fs]) => `${id} (${fs.join(", ")})`).join("; "),
);
const animacaoFantasma = [...animacoesUsadas].filter(([id]) => !idsAnimacoes.has(id));
check(
  "toda <Animacao id> usada existe em ANIMACOES",
  animacaoFantasma.length === 0,
  animacaoFantasma.map(([id, fs]) => `${id} (${fs.join(", ")})`).join("; "),
);
for (const id of FIGURAS_NOVAS) {
  check(`a figura nova "${id}" existe em FIGURAS`, idsFiguras.has(id));
  check(`a figura nova "${id}" é usada em alguma parte`, figurasUsadas.has(id));
}
check("nenhum id repetido em FIGURAS", idsFiguras.size === FIGURAS.length);
check("nenhum id repetido em ANIMACOES", idsAnimacoes.size === ANIMACOES.length);

// ---------------------------------------------------------------- 6
console.log("\n6. Os arquivos de imagem (só passam depois das fotos da Task 6)");
const faltaPng: string[] = [];
for (const f of FIGURAS) {
  for (const arq of [`${f.id}.png`, `${f.id}-celular.png`]) {
    if (!existsSync(path.join(PASTA_IMAGENS, arq))) faltaPng.push(arq);
  }
}
check(
  `os dois PNG (computador e celular) existem para as ${FIGURAS.length} figuras`,
  faltaPng.length === 0,
  `faltam ${faltaPng.length}: ${faltaPng.slice(0, 8).join(", ")}${faltaPng.length > 8 ? ", ..." : ""} (esperado até a Task 6)`,
);
// Uma folha branca de celular tem uns 5 KB, e a menor foto de verdade passa de
// 30 KB: em 28/11 a financeiro-projecao-celular saiu em branco e só o juiz viu.
const PISO_DO_PNG = 15_000;
const vazios = FIGURAS.flatMap((f) => [`${f.id}.png`, `${f.id}-celular.png`]).filter((arq) => {
  const cheio = path.join(PASTA_IMAGENS, arq);
  return existsSync(cheio) && statSync(cheio).size < PISO_DO_PNG;
});
check(
  `nenhum PNG das figuras é uma folha quase vazia (menos de ${PISO_DO_PNG / 1000} KB)`,
  vazios.length === 0,
  `quase vazios: ${vazios.join(", ")}`,
);
const faltaGif = ANIMACOES.filter((a) => !existsSync(path.join(PASTA_IMAGENS, `${a.id}.gif`))).map((a) => `${a.id}.gif`);
check(
  `o GIF existe para as ${ANIMACOES.length} animações`,
  faltaGif.length === 0,
  `faltam ${faltaGif.length}: ${faltaGif.join(", ")} (esperado até a Task 6)`,
);

// ---------------------------------------------------------------- 6b
console.log("\n6b. O texto diz o que o produto passou a exigir (Documento Mestre, Entrega 1)");
const textoDeAPagar = renderizadas.get("a-pagar")?.texto ?? "";
check(
  "A pagar diz que a conta avulsa exige o Subcentro e usa a figura do painel",
  /Subcentro/.test(textoDeAPagar) && /obrigatório/i.test(textoDeAPagar) && (figurasUsadas.get("conta-avulsa-nova") ?? []).length > 0,
);
const textoDeCentros = renderizadas.get("centros-de-custo")?.texto ?? "";
check(
  "Centros de custo explica que o código não muda e que A classificar existe",
  /nunca muda/.test(textoDeCentros) && /A classificar/.test(textoDeCentros),
);
const textoDeConfig = renderizadas.get("configuracoes")?.texto ?? "";
check("Configurações explica as Empresas e o campo Empresa condicionado a mais de uma", /Empresas/.test(textoDeConfig) && /mais de uma empresa ativa/.test(textoDeConfig));

// ---------------------------------------------------------------- 6c
console.log("\n6c. O texto diz o que o produto passou a exigir (Documento Mestre, Entrega 2a)");
check(
  "A pagar ensina a pagar uma parte: Valor a pagar por conta, Parcial e Aberta, com a figura do painel",
  /Valor a pagar por conta/.test(textoDeAPagar) && /Parcial/.test(textoDeAPagar) && /Aberta/.test(textoDeAPagar) && (figurasUsadas.get("pagar-parcial") ?? []).length > 0,
);
check(
  "A pagar ensina a estornar: botão Estornar, Motivo obrigatório, Estornar liquidação e quem pode, com a figura do painel",
  /Estornar/.test(textoDeAPagar) &&
    /Motivo/.test(textoDeAPagar) &&
    /obrigatório/i.test(textoDeAPagar) &&
    /Estornar liquidação/.test(textoDeAPagar) &&
    /Gestor da loja não estorna/.test(textoDeAPagar) &&
    (figurasUsadas.get("estornar-baixa") ?? []).length > 0,
);
check(
  "A pagar avisa do saldo negativo: o texto do aviso, Confirmar mesmo assim e a gaveta que não aceita, com a figura",
  /Saldo atual R\$ X\. Depois deste pagamento: R\$ Y\./.test(textoDeAPagar) &&
    /Confirmar mesmo assim/.test(textoDeAPagar) &&
    /gaveta[^.]*não aceita/.test(textoDeAPagar) &&
    (figurasUsadas.get("saldo-negativo-aviso") ?? []).length > 0,
);
const textoDeDinheiro = renderizadas.get("dinheiro")?.texto ?? "";
check(
  "A pagar descreve a aba Pagos com Estornada e Estorno, e o extrato com Estorno de baixa",
  /Estornada/.test(textoDeAPagar) && /Estorno de baixa/.test(textoDeDinheiro + textoDeAPagar),
);
const textoDeFiado = renderizadas.get("fiado")?.texto ?? "";
check(
  "Fiado ensina a estornar um recebimento na ficha do cliente, com Motivo obrigatório e quem pode",
  /Estornar um recebimento de fiado/.test(textoDeFiado) &&
    /Recebimentos/.test(textoDeFiado) &&
    /Estorno de recebimento/.test(textoDeFiado) &&
    /obrigatório/i.test(textoDeFiado) &&
    /Gerente geral e o Financeiro/.test(textoDeFiado),
);
check(
  "Dinheiro: o extrato mostra Estorno de baixa e o saldo negativo, e A receber aponta para o estorno do fiado",
  /Estorno de baixa/.test(textoDeDinheiro) && /negativ/.test(textoDeDinheiro) && /estornam na ficha do cliente/.test(textoDeDinheiro),
);

// ---------------------------------------------------------------- 6d
console.log("\n6d. O texto diz o que a Entrega 2b passou a oferecer: desconto, encargos, vários meios e lote");
check(
  "Fiado ensina o desconto e os encargos: os botões, o dinheiro como valor recebido, o motivo obrigatório e o Resultado",
  /Dar desconto ou cobrar juros e multa/.test(textoDeFiado) &&
    /Conta que recebe o desconto ou os encargos/.test(textoDeFiado) &&
    /Dinheiro: R\$ X/.test(textoDeFiado) &&
    /Motivo do desconto/.test(textoDeFiado) &&
    /Descontos dados/.test(textoDeFiado) &&
    (figurasUsadas.get("fiado-desconto") ?? []).length > 0,
);
check(
  "Fiado ensina os vários meios (Acrescentar outro meio) e o lote (Receber dos marcados, uma liquidação só, Estornar liquidação)",
  /Acrescentar outro meio/.test(textoDeFiado) &&
    /Receber dos marcados/.test(textoDeFiado) &&
    /uma liquidação só/.test(textoDeFiado) &&
    /Estornar liquidação/.test(textoDeFiado) &&
    (figurasUsadas.get("receber-lote") ?? []).length > 0,
);
check(
  "A pagar ensina o desconto, os encargos e as várias saídas, e diz que baixa com encargos só se estorna inteira",
  /Dar desconto ou lançar juros e multa/.test(textoDeAPagar) &&
    /Dinheiro: R\$ X/.test(textoDeAPagar) &&
    /Descontos recebidos/.test(textoDeAPagar) &&
    /Juros e multas pagos/.test(textoDeAPagar) &&
    /Acrescentar outra saída/.test(textoDeAPagar) &&
    /só deixa estornar o valor inteiro/.test(textoDeAPagar) &&
    (figurasUsadas.get("pagar-encargos") ?? []).length > 0,
);

// ---------------------------------------------------------------- 6e
console.log("\n6e. O texto diz o que a Entrega 3 passou a oferecer: o cheque completo, a reapresentação e o repasse");
const textoDeCaixa = renderizadas.get("caixa")?.texto ?? "";
const textoDeTodas = [...renderizadas.values()].map((r) => r.texto).join(" ");
check(
  "Caixa ensina os dados obrigatórios do cheque, o A completar, a devolução temporária, o Voltou de vez e o Repassado voltou",
  /CPF ou CNPJ do emitente/.test(textoDeCaixa) &&
    /A completar/.test(textoDeCaixa) &&
    /Devolução temporária/.test(textoDeCaixa) &&
    /Nova previsão de depósito/.test(textoDeCaixa) &&
    /Reapresentado/.test(textoDeCaixa) &&
    /Voltou de vez/.test(textoDeCaixa) &&
    /Repassado voltou/.test(textoDeCaixa),
);
check(
  "Fiado ensina o cheque no receber (forma principal ou outro meio, não entra na gaveta) e o Estornar liquidação com cheque",
  /Acrescentar outro meio/.test(textoDeFiado) &&
    /não entra na gaveta nem na conta/.test(textoDeFiado) &&
    /Estornar liquidação/.test(textoDeFiado) &&
    /volta ao cliente/.test(textoDeFiado),
);
check(
  "A pagar ensina o repasse de cheque (uma conta só, sem troco, cheque mais dinheiro) e o Repassado voltou",
  /Pagar com cheques da carteira/.test(textoDeAPagar) &&
    /uma só conta/.test(textoDeAPagar) &&
    /não há troco/.test(textoDeAPagar) &&
    /Repassado voltou/.test(textoDeAPagar),
);
check(
  "O cancelar venda cita o cheque repassado, e nenhuma parte diz só 'depositado ou compensado'",
  /depositado, compensado ou repassado a um fornecedor/.test(textoDeTodas) && !/depositado ou compensado/.test(textoDeTodas),
);

// ---------------------------------------------------------------- 7
console.log("\n7. Frases que não existem mais nas telas");
type Texto = { onde: string; texto: string };
const textos: Texto[] = [];
for (const [slug, r] of renderizadas) {
  // Sem render (falha): o código de todas as partes, para a frase proibida não passar de graça.
  textos.push({ onde: `parte ${slug}`, texto: r.erro ? [...codigoPorArquivo.values()].join(" ") : r.texto });
}
for (const f of FIGURAS) {
  textos.push({
    onde: `figura ${f.id}`,
    texto: [f.legenda, f.alt, ...f.marcas.flatMap((m) => [m.alvo, m.texto])].join(" | "),
  });
}
for (const a of ANIMACOES) {
  textos.push({ onde: `animação ${a.id}`, texto: [a.legenda, a.alt, ...a.passos.map((p) => p.texto)].join(" | ") });
}
const guia = path.join(PASTA_MANUAL, "emporio", "vendedor-imprimir", "page.tsx");
check("vendedor-imprimir/page.tsx existe", existsSync(guia));
if (existsSync(guia)) textos.push({ onde: "vendedor-imprimir/page.tsx", texto: decodificar(readFileSync(guia, "utf-8")) });

for (const { frase, vale } of FRASES_PROIBIDAS) {
  const achou = textos.filter((t) => vale.test(t.texto)).map((t) => t.onde);
  check(`"${frase}" não aparece`, achou.length === 0, achou.join(", "));
}
const semCondicao = textos.flatMap((t) => cadastrarNovoClienteSemCondicao(t.texto).map(() => t.onde));
check('"clique em Cadastrar novo cliente" só aparece com a condição "sem cliente"', semCondicao.length === 0, semCondicao.join(", "));

console.log(`\n${falhas === 0 ? "🎉" : "💥"} M136: ${acertos} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
