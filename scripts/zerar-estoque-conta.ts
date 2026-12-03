/**
 * Zera o estoque e a produção do Empório de uma conta, mantendo o cadastro dos
 * produtos (pedido da Agromax em 03/12/2026, para a Da Mata começar a vender
 * com o estoque certo).
 *
 * SAI:
 * - toda movimentação de estoque das lojas da conta (estoque inicial, contagem,
 *   perda, produção e a baixa das vendas);
 * - toda produção;
 * - o Histórico dessas operações (`ACOES_QUE_SAEM`).
 *
 * FICA, intacto, todo o resto da conta: produtos, apresentações, preços,
 * receitas, mínimo e máximo por loja, vendas e o dinheiro delas, orçamentos,
 * financeiro, caixa e o Histórico das outras operações. Decisão do usuário em
 * 03/12: as vendas ficam porque a equipe usa a venda nº 1 para testar o fiado,
 * os cheques e a conciliação; sai só a baixa de estoque delas.
 *
 * Para se houver compra, transferência ou devolução com estoque: apagar a
 * movimentação delas deixaria o documento sem o efeito, e isso pede outra
 * decisão.
 *
 * Como prova que só saiu o que devia: antes de apagar, tira a impressão digital
 * (md5 das linhas) de tudo o que fica, em todas as tabelas da conta; depois, a
 * impressão digital de cada tabela tem de ser IGUAL. Qualquer diferença desfaz
 * tudo (ROLLBACK).
 *
 * Uso:
 *   npx tsx scripts/zerar-estoque-conta.ts --conta <tenant_id>
 *     banco local: apaga, confere e DESFAZ (ensaio).
 *   ... --confirmar                 apaga, confere e grava.
 *   Em produção, a URL vai inline e é preciso `--producao`:
 *   ... --producao                  só conta (sessão somente leitura).
 *   ... --producao --ensaio         apaga, confere e DESFAZ.
 *   ... --producao --confirmar      apaga, confere e grava.
 */
import "./_env-local";
import { Client } from "pg";

type Args = { conta: string; confirmar: boolean; ensaio: boolean; producao: boolean };

function lerArgs(): Args {
  const a = process.argv.slice(2);
  const i = a.indexOf("--conta");
  const conta = i >= 0 ? a[i + 1] : undefined;
  if (!conta) {
    console.error("Uso: --conta <tenant_id> [--producao] [--ensaio | --confirmar]");
    process.exit(2);
  }
  const confirmar = a.includes("--confirmar");
  const ensaio = a.includes("--ensaio");
  if (confirmar && ensaio) {
    console.error("Use --ensaio ou --confirmar, não os dois.");
    process.exit(2);
  }
  return { conta, confirmar, ensaio, producao: a.includes("--producao") };
}

const ACOES_QUE_SAEM = ["estoque.implantar", "estoque.contar", "estoque.perda", "producao.produzir", "producao.cancelar"];

/** O que sai, por tabela (`x` é a linha, $1 a conta, $2 as ações do Histórico). Toda outra tabela fica inteira. */
const SAI: Record<string, string> = {
  StockMovement: `x.establishment_id IS NOT NULL`,
  ProductionEntry: `true`,
  EmporioAuditLog: `x.action = ANY($2::text[])`,
};
/** Ordem de apagar: a movimentação aponta para a produção. */
const ORDEM = ["StockMovement", "ProductionEntry", "EmporioAuditLog"];

/** As tabelas com `tenant_id`. */
async function tabelasDaConta(c: Client): Promise<string[]> {
  const r = await c.query(
    `SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'tenant_id' ORDER BY table_name`,
  );
  return r.rows.map((x) => x.table_name as string);
}

/** md5 e contagem das linhas da tabela, na conta, que satisfazem `onde`. */
async function digital(c: Client, tabela: string, onde: string, p: unknown[]) {
  const sql = `SELECT count(*)::int AS n, md5(coalesce(string_agg(row_to_json(x)::text, '|' ORDER BY row_to_json(x)::text), '')) AS h
     FROM "${tabela}" x WHERE x.tenant_id = $1 AND $2::text[] IS NOT NULL AND (${onde})`;
  const r = await c.query(sql, p);
  return { n: r.rows[0].n as number, h: r.rows[0].h as string };
}

async function main() {
  const args = lerArgs();
  const url = process.env.DATABASE_URL ?? "";
  const local = /@(127\.0\.0\.1|localhost):/.test(url);
  if (!local && !args.producao) {
    console.error("A URL não é a do banco local. Para produção, passe a URL inline e --producao.");
    process.exit(2);
  }
  const p = [args.conta, ACOES_QUE_SAEM];
  const c = new Client({ connectionString: url });
  await c.connect();

  const conta = await c.query(`SELECT name FROM "Tenant" WHERE id = $1`, [args.conta]);
  if (conta.rowCount !== 1) throw new Error("conta não encontrada");
  console.log(`Conta: ${conta.rows[0].name} (${local ? "banco LOCAL" : "PRODUÇÃO"})\n`);

  const soContar = !local && !args.confirmar && !args.ensaio;
  await c.query(soContar ? "BEGIN READ ONLY" : "BEGIN");

  const presos = await c.query(
    `SELECT count(*) FILTER (WHERE purchase_id IS NOT NULL)::int AS compra,
            count(*) FILTER (WHERE transfer_id IS NOT NULL)::int AS transferencia,
            count(*) FILTER (WHERE sale_return_id IS NOT NULL)::int AS devolucao
     FROM "StockMovement" WHERE tenant_id = $1 AND establishment_id IS NOT NULL`,
    [args.conta],
  );
  const pr = presos.rows[0];
  if (pr.compra || pr.transferencia || pr.devolucao) {
    await c.query("ROLLBACK");
    await c.end();
    console.error(
      `PARADO, nada foi apagado: há movimentação de compra (${pr.compra}), transferência (${pr.transferencia}) ou devolução (${pr.devolucao}). Apagar deixaria o documento sem o efeito no estoque.`,
    );
    process.exit(1);
  }

  const tabelas = await tabelasDaConta(c);
  const antes: Record<string, { total: number; fica: { n: number; h: string } }> = {};
  for (const t of tabelas) {
    const total = (await c.query(`SELECT count(*)::int AS n FROM "${t}" WHERE tenant_id = $1`, [args.conta])).rows[0].n as number;
    if (total === 0) continue;
    const onde = SAI[t] ? `NOT (${SAI[t]})` : "true";
    antes[t] = { total, fica: await digital(c, t, onde, p) };
  }
  const linhas = Object.entries(antes)
    .filter(([t, v]) => SAI[t] || v.total !== v.fica.n)
    .map(([t, v]) => ({ tabela: t, total: v.total, sai: v.total - v.fica.n, fica: v.fica.n }));
  console.table(linhas);
  const porTipo = await c.query(
    `SELECT movement_type::text AS tipo, count(*)::int AS n FROM "StockMovement"
     WHERE tenant_id = $1 AND establishment_id IS NOT NULL GROUP BY 1 ORDER BY 1`,
    [args.conta],
  );
  console.log("Movimentações que saem, por tipo:", porTipo.rows.map((r) => `${r.tipo} ${r.n}`).join(", ") || "nenhuma");
  const intactas = Object.keys(antes).filter((t) => !SAI[t]).length;
  console.log(`Outras ${intactas} tabelas com dados ficam inteiras.`);

  if (soContar) {
    await c.query("ROLLBACK");
    await c.end();
    console.log("\nProdução sem --ensaio nem --confirmar: só contei, nada foi apagado.");
    return;
  }

  for (const t of ORDEM) {
    if (!antes[t]) continue;
    await c.query(`DELETE FROM "${t}" x WHERE x.tenant_id = $1 AND $2::text[] IS NOT NULL AND (${SAI[t]})`, p);
  }

  const falhas: string[] = [];
  for (const t of Object.keys(antes)) {
    const depois = await digital(c, t, "true", p);
    const esperado = antes[t].fica;
    if (depois.n !== esperado.n || depois.h !== esperado.h) {
      falhas.push(`${t}: devia ficar ${esperado.n} linha(s) intactas, ficaram ${depois.n}${depois.n === esperado.n ? " (alteradas)" : ""}`);
    }
  }
  for (const t of tabelas) {
    if (antes[t]) continue;
    const n = (await c.query(`SELECT count(*)::int AS n FROM "${t}" WHERE tenant_id = $1`, [args.conta])).rows[0].n as number;
    if (n !== 0) falhas.push(`${t}: estava vazia e ganhou ${n} linha(s)`);
  }

  if (falhas.length) {
    await c.query("ROLLBACK");
    await c.end();
    console.error("\nREPROVADO, nada foi gravado:\n- " + falhas.join("\n- "));
    process.exit(1);
  }
  if (!args.confirmar) {
    await c.query("ROLLBACK");
    await c.end();
    console.log("\nEnsaio aprovado: o que fica ficou intacto e o resto saiu. Desfeito (sem --confirmar).");
    return;
  }
  await c.query("COMMIT");
  await c.end();
  console.log("\nGravado: o que fica ficou intacto e o resto saiu.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
