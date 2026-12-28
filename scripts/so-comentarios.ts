import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import ts from "typescript";

/**
 * Prova que uma faxina de comentários só mexeu em comentário: compara os tokens de cada .ts/.tsx com os da base e
 * reprova (saída 1) se algum mudou, ou se uma diretiva (`eslint-disable`, `@ts-`) mudou de texto ou de token vizinho.
 *
 * Roda: `npm run so-comentarios` (todo arquivo alterado contra HEAD) ou
 *       `npm run so-comentarios -- --base=main src/lib/a.ts src/lib/b.ts`
 */

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith("--base="))?.slice("--base=".length) ?? "HEAD";
const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 27 });
const pedidos = args.filter((a) => !a.startsWith("--"));
const arquivos = (pedidos.length ? pedidos : git("diff", "--name-only", base).split("\n")).filter((f) => /\.tsx?$/.test(f));

function ler(nome: string, bruto: string) {
  // No Windows a cópia de trabalho pode ter CRLF, e o git devolve LF.
  const texto = bruto.replaceAll("\r\n", "\n");
  const sf = ts.createSourceFile(nome, texto, ts.ScriptTarget.Latest, true, nome.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const tokens: string[] = [];
  const comentarios = new Map<number, string>();
  const diretivas: string[] = [];
  const guardar = (faixas: ts.CommentRange[] | undefined) => {
    for (const r of faixas ?? []) {
      if (comentarios.has(r.pos)) continue;
      const c = texto.slice(r.pos, r.end);
      comentarios.set(r.pos, c);
      if (/eslint-disable|@ts-/.test(c)) diretivas.push(`${tokens.length}:${c}`);
    }
  };
  const andar = (no: ts.Node) => {
    // JSDoc entra na árvore como nó, mas é comentário.
    if (no.kind >= ts.SyntaxKind.FirstJSDocNode && no.kind <= ts.SyntaxKind.LastJSDocNode) return;
    // Texto de JSX não tem comentário: `//` ali é texto da tela.
    if (no.kind !== ts.SyntaxKind.JsxText) guardar(ts.getLeadingCommentRanges(texto, no.getFullStart()));
    const filhos = no.getChildren(sf);
    if (filhos.length === 0) tokens.push(`${no.kind}:${no.getText(sf)}`);
    else filhos.forEach(andar);
    if (no.kind !== ts.SyntaxKind.JsxText) guardar(ts.getTrailingCommentRanges(texto, no.getEnd()));
  };
  andar(sf);
  return { tokens, diretivas, tamanho: [...comentarios.values()].reduce((s, c) => s + c.length, 0) };
}

let falhas = 0;
let antesTotal = 0;
let depoisTotal = 0;
for (const f of arquivos) {
  if (!existsSync(f)) {
    console.log(`❌ ${f}: apagado`);
    falhas += 1;
    continue;
  }
  let original: string;
  try {
    original = git("show", `${base}:${f}`);
  } catch {
    console.log(`❌ ${f}: não existe em ${base}`);
    falhas += 1;
    continue;
  }
  const a = ler(f, original);
  const d = ler(f, readFileSync(f, "utf8"));
  const i = a.tokens.findIndex((t, n) => t !== d.tokens[n]);
  const codigoMudou = i >= 0 || a.tokens.length !== d.tokens.length;
  const diretivaMudou = a.diretivas.join("\n") !== d.diretivas.join("\n");
  antesTotal += a.tamanho;
  depoisTotal += d.tamanho;
  if (codigoMudou || diretivaMudou) {
    falhas += 1;
    const n = i >= 0 ? i : a.tokens.length;
    console.log(`❌ ${f}: ${codigoMudou ? `código mudou: ${a.tokens[n] ?? "(fim)"} -> ${d.tokens[n] ?? "(fim)"}` : "diretiva mudou"}`);
  } else {
    console.log(`✅ ${f}: comentários de ${a.tamanho} para ${d.tamanho} caracteres (${Math.round((100 * (d.tamanho - a.tamanho)) / (a.tamanho || 1))}%)`);
  }
}
console.log(`\n${falhas ? "❌" : "✅"} ${arquivos.length} arquivo(s), ${falhas} falha(s); comentários de ${antesTotal} para ${depoisTotal} caracteres.`);
process.exit(falhas ? 1 : 0);
