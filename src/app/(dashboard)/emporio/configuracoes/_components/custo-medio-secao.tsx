import type { EscopoDoCustoView } from "@/lib/actions/emporio-custo-escopo";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UNIDADE_BASE_SUFIXO, pctBr } from "../../_components/formato";
import { CustoMedioBotao } from "./custo-medio-botao";

const reais4 = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const SEM_CUSTO = <span className="italic text-texto-secundario">sem custo</span>;

/**
 * Configurações > Resultados > Custo médio (C145, Entrega 7d): o modo da conta, a prévia por empresa e a troca da chave.
 * A prévia compara os dois modos, então vale com a chave em qualquer posição. Só o Dono troca (o servidor confere de novo).
 * Com uma empresa só, a troca não faz diferença e a seção avisa; o aviso não bloqueia.
 */
export function CustoMedioSecao({ custo, totalDeEmpresas, podeTrocar }: { custo: EscopoDoCustoView | null; totalDeEmpresas: number; podeTrocar: boolean }) {
  return (
    <div className="space-y-3" data-custo-medio>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-base font-medium text-texto">Custo médio</h3>
        {custo && podeTrocar && <CustoMedioBotao modoAtual={custo.cost_scope} />}
      </div>
      {!custo ? (
        <EmptyState titulo="Não consegui ler o custo médio">Recarregue a página.</EmptyState>
      ) : (
        <>
          <p className="text-sm text-texto" data-custo-modo={custo.cost_scope}>
            Modo atual: <strong>{custo.cost_scope === "empresa" ? "Por empresa" : "Por loja"}</strong>. O custo das vendas passadas não muda; a troca vale para o que acontecer depois.
          </p>
          {totalDeEmpresas === 1 && (
            <p className="rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-3 text-sm text-texto" role="note" data-custo-uma-empresa>
              Todas as lojas estão na mesma empresa: cadastre as empresas antes de ligar.
            </p>
          )}
          {!podeTrocar && <p className="text-sm text-texto-secundario">Só o dono liga ou desliga o custo por empresa.</p>}
          {custo.empresas.map((e) => (
            <div key={e.company_id} className="space-y-2" data-custo-empresa={e.name}>
              <h4 className="text-sm font-medium text-texto">{e.name}</h4>
              {e.produtos.length === 0 ? (
                <p className="text-sm text-texto-secundario">Nenhum produto com estoque nesta empresa.</p>
              ) : (
                e.produtos.map((p) => {
                  const sufixo = UNIDADE_BASE_SUFIXO[p.base_unit] ?? p.base_unit;
                  return (
                    <Table key={p.emporio_product_id} data-custo-produto={p.name}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{p.name}</TableHead>
                          <TableHead className="text-right">Estoque</TableHead>
                          <TableHead className="text-right">Custo médio (por {sufixo})</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {p.lojas.map((l) => (
                          <TableRow key={l.establishment_id} data-custo-loja={l.name}>
                            <TableCell>{l.name}</TableCell>
                            <TableCell className="text-right">{l.saldo.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}</TableCell>
                            <TableCell className="text-right" data-col="custo-loja">
                              {l.custo_medio === null ? SEM_CUSTO : reais4(l.custo_medio)}
                            </TableCell>
                          </TableRow>
                        ))}
                        <TableRow className="font-medium" data-custo-da-empresa>
                          <TableCell>Custo da empresa</TableCell>
                          <TableCell />
                          <TableCell className="text-right" data-col="custo-empresa">
                            {p.custo_empresa === null ? SEM_CUSTO : reais4(p.custo_empresa)}
                            {p.diferenca_max_pct !== null && p.diferenca_max_pct > 0 && (
                              <span className="block text-xs font-normal text-texto-secundario" data-col="diferenca">
                                diferença de até {pctBr(p.diferenca_max_pct)} para a loja
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  );
                })
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
