import type { ConsolidatedLine } from "@/lib/actions/emporio-estoque";
import { resumirValorEmEstoque, type ResumoDoValorEmEstoque } from "@/lib/emporio/estoque-a-custo";
import { reaisBr } from "@/lib/numero-br";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "@/app/(dashboard)/emporio/_components/formato";
import { ESTILO } from "./relatorio-financeiro-a4";

/** As frases do que fica fora do total, as mesmas na tela e na folha (D14). */
export function frasesDoQueFicaFora(r: ResumoDoValorEmEstoque): string[] {
  const linhas = (n: number) => `${n} ${n === 1 ? "linha" : "linhas"}`;
  const frases: string[] = [];
  if (r.no_cost > 0) frases.push(`${linhas(r.no_cost)} com saldo e sem custo: o valor fica fora do total.`);
  if (r.negative > 0) frases.push(`${linhas(r.negative)} com saldo negativo: o valor fica fora do total.`);
  return frases;
}

export type LinhaDaFolha = Pick<
  ConsolidatedLine,
  | "emporio_product_id"
  | "product_name"
  | "base_unit"
  | "total_qty"
  | "average_cost"
  | "stock_value"
  | "no_cost_stores"
  | "negative_stores"
>;

/** A folha "Estoque a custo" (D2): todas as linhas do filtro, sem paginação. */
export function EstoqueA4({
  linhas,
  segmento,
  vazio,
  loja,
  emitidoEm,
}: {
  linhas: LinhaDaFolha[];
  /** A linha do filtro já em texto; nulo na conta sem segmento. */
  segmento: string | null;
  vazio: string;
  /** O nome da loja, ou "Todas as minhas lojas". */
  loja: string;
  /** Data de emissão, "AAAA-MM-DD". */
  emitidoEm: string;
}) {
  const resumo = resumirValorEmEstoque(linhas);
  return (
    <article className="a4">
      <style>{ESTILO}</style>
      <header className="topo">
        <div>
          <h1>Estoque a custo</h1>
          {segmento && <div>{segmento}</div>}
          <div>{loja}</div>
        </div>
        <div className="doc">
          <div>Emitido em</div>
          <b>{emitidoEm.split("-").reverse().join("/")}</b>
        </div>
      </header>
      {linhas.length === 0 ? (
        <p className="vazio">{vazio}</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>Produto</th>
                <th className="num">Quantidade</th>
                <th className="num">Custo médio</th>
                <th className="num">Valor</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const sufixo = UNIDADE_BASE_SUFIXO[l.base_unit] ?? l.base_unit;
                return (
                  <tr key={l.emporio_product_id}>
                    <td>{l.product_name}</td>
                    <td className="num">{`${numeroBr(l.total_qty)} ${sufixo}`}</td>
                    <td className="num">{l.average_cost === null ? "-" : `${reaisBr(l.average_cost)} por ${sufixo}`}</td>
                    <td className="num">{l.stock_value === null ? "-" : reaisBr(l.stock_value)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p>
            <strong>Valor total: {resumo.value === null ? "sem valor a somar" : reaisBr(resumo.value)}</strong>
          </p>
          {frasesDoQueFicaFora(resumo).map((f) => (
            <p key={f}>{f}</p>
          ))}
        </>
      )}
    </article>
  );
}
