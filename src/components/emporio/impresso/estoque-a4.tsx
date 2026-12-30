import type { ConsolidatedLine } from "@/lib/actions/emporio-estoque";
import { frasesDoQueFicaFora, notaDoValor, resumirValorEmEstoque } from "@/lib/emporio/estoque-a-custo";
import { reaisBr } from "@/lib/numero-br";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "@/app/(dashboard)/emporio/_components/formato";
import { ESTILO } from "./relatorio-financeiro-a4";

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
  variasLojas,
  emitidoEm,
}: {
  linhas: LinhaDaFolha[];
  /** A linha do filtro já em texto; nulo na conta sem segmento. */
  segmento: string | null;
  vazio: string;
  /** O nome da loja, ou "Todas as minhas lojas". */
  loja: string;
  /** Folha de todas as lojas: a linha diz qual parte ficou fora do valor. */
  variasLojas: boolean;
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
                    <td className="num">
                      {l.stock_value === null ? "-" : reaisBr(l.stock_value)}
                      {variasLojas && notaDoValor(l) && <div style={{ whiteSpace: "normal" }}>{notaDoValor(l)}</div>}
                    </td>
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
