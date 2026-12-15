import type { ReactNode } from "react";
import type { PixPorConta, RelatorioDeVendas, VendasPorOrigem } from "@/lib/actions/emporio-relatorios";
import { reaisBr } from "@/lib/numero-br";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { UNIDADE_BASE_SUFIXO, numeroBr, pctBr } from "./formato";
import { TabelaDeParados } from "./tabela-de-parados";

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-borda bg-superficie p-5 shadow-sm">
      <h2 className="text-base font-semibold text-texto">{titulo}</h2>
      {children}
    </section>
  );
}

const ticket = (v: number | null) => (v === null ? "-" : reaisBr(v));
const classeTotal = (v: number) => `text-right ${v < 0 ? "text-perigo-tinta" : ""}`;

const ROTULO_ORIGEM = { balcao: "Balcão", ecommerce: "E-commerce" } as const;

function TabelaPorOrigem({ origens }: { origens: VendasPorOrigem }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Origem</TableHead>
          <TableHead className="text-right">Vendas</TableHead>
          <TableHead className="text-right">Faturamento</TableHead>
          <TableHead className="text-right">Frete</TableHead>
          <TableHead className="text-right">% do faturamento</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {origens.map((o) => (
          <TableRow key={o.origin}>
            <TableCell className="font-medium">{ROTULO_ORIGEM[o.origin]}</TableCell>
            <TableCell className="text-right">{o.count}</TableCell>
            <TableCell className={classeTotal(o.net)}>{reaisBr(o.net)}</TableCell>
            <TableCell className="text-right">{reaisBr(o.freight)}</TableCell>
            <TableCell className="text-right">{pctBr(o.share_pct)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function TabelaDoPix({ contas }: { contas: PixPorConta }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Conta</TableHead>
          <TableHead className="text-right">Pagamentos</TableHead>
          <TableHead className="text-right">Valor</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {contas.map((c) => (
          <TableRow key={c.bank_account_id}>
            <TableCell className="font-medium">{c.name}</TableCell>
            <TableCell className="text-right">{c.count}</TableCell>
            <TableCell className="text-right">{reaisBr(c.amount)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Os blocos do relatório de vendas, cada um com o vazio próprio. */
export function RelatoriosBlocos({ r }: { r: RelatorioDeVendas }) {
  const varias = r.lojas.length > 1;
  return (
    <div className="space-y-4">
      <Bloco titulo="Por origem">
        <p className="text-sm text-texto-secundario">
          Balcão e e-commerce, já sem o que foi devolvido. O frete fica fora do faturamento.
        </p>
        <TabelaPorOrigem origens={r.by_origin} />
        {varias && r.por_loja.length > 0 && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-texto">Em cada loja</h3>
            {r.por_loja.map((l) => (
              <div key={l.establishment_id} className="space-y-1">
                <p className="text-sm font-medium text-texto">{l.name}</p>
                <TabelaPorOrigem origens={l.by_origin} />
              </div>
            ))}
          </div>
        )}
      </Bloco>

      <Bloco titulo="PIX por conta">
        <p className="text-sm text-texto-secundario">
          O PIX recebido nas vendas do período, por conta. Não desconta o que foi devolvido.
        </p>
        {r.pix_by_account.length === 0 ? (
          <p className="text-sm text-texto-secundario">Nenhum PIX no período.</p>
        ) : (
          <TabelaDoPix contas={r.pix_by_account} />
        )}
        {varias && r.por_loja.length > 0 && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-texto">Em cada loja</h3>
            {r.por_loja.map((l) => (
              <div key={l.establishment_id} className="space-y-1">
                <p className="text-sm font-medium text-texto">{l.name}</p>
                {l.pix_by_account.length === 0 ? (
                  <p className="text-sm text-texto-secundario">Nenhum PIX no período.</p>
                ) : (
                  <TabelaDoPix contas={l.pix_by_account} />
                )}
              </div>
            ))}
          </div>
        )}
      </Bloco>

      <Bloco titulo="Vendas por vendedor">
        {r.por_vendedor.length === 0 ? (
          <EmptyState compacto titulo="Nenhuma venda no período">
            Os vendedores aparecem aqui quando houver venda.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Vendedor</TableHead>
                <TableHead className="text-right">Vendas</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Ticket médio</TableHead>
                <TableHead className="text-right">Comissão</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.por_vendedor.map((v) => (
                <TableRow key={v.seller_id ?? "sem-vendedor"}>
                  <TableCell className="font-medium">{v.name}</TableCell>
                  <TableCell className="text-right">{v.sales_count}</TableCell>
                  <TableCell className={classeTotal(v.total)}>{reaisBr(v.total)}</TableCell>
                  <TableCell className="text-right">{ticket(v.average_ticket)}</TableCell>
                  <TableCell className="text-right">{v.seller_id === null ? "-" : reaisBr(v.commission)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Bloco>

      <Bloco titulo="Vendas de franqueados">
        <p className="text-sm text-texto-secundario">
          Venda de franqueado não leva vendedor. O crédito é cobrado do cliente e repassado ao franqueado: fica fora do faturamento e do Resultado (na venda feita em 15/12/2026, em que a loja o pagava, ele é despesa de comissão).
        </p>
        {r.por_franqueado.length === 0 ? (
          <EmptyState compacto titulo="Nenhuma venda de franqueado no período">
            Os franqueados aparecem aqui quando houver venda com o crédito deles.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Franqueado</TableHead>
                <TableHead className="text-right">Vendas</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Crédito</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.por_franqueado.map((f) => (
                <TableRow key={f.franchisee_id}>
                  <TableCell className="font-medium">{f.name}</TableCell>
                  <TableCell className="text-right">{f.sales_count}</TableCell>
                  <TableCell className={classeTotal(f.total)}>{reaisBr(f.total)}</TableCell>
                  <TableCell className="text-right">{reaisBr(f.credit)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Bloco>

      <Bloco titulo="Vendas por produto">
        {r.por_produto.length === 0 ? (
          <EmptyState compacto titulo="Nenhum produto vendido no período">
            Os produtos aparecem aqui quando houver venda.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Produto</TableHead>
                <TableHead className="text-right">Quantidade</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.por_produto.map((p) => (
                <TableRow key={p.emporio_product_id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell className="text-right">
                    {numeroBr(p.quantity)} {UNIDADE_BASE_SUFIXO[p.base_unit] ?? p.base_unit}
                  </TableCell>
                  <TableCell className={classeTotal(p.total)}>{reaisBr(p.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Bloco>

      <Bloco titulo="Produtos parados">
        <p className="text-sm text-texto-secundario">Têm preço na loja, estoque positivo hoje e não venderam nada no período.</p>
        {r.parados.length === 0 ? (
          <EmptyState compacto titulo="Nenhum produto parado">
            Tudo o que tem preço e estoque vendeu pelo menos uma vez no período.
          </EmptyState>
        ) : (
          <TabelaDeParados itens={r.parados} varias={varias} rotulo="Produtos parados" />
        )}
      </Bloco>

      <Bloco titulo="Vendas por loja">
        {r.por_loja.length === 0 ? (
          <EmptyState compacto titulo="Nenhuma loja no período">As lojas aparecem aqui quando houver venda.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Loja</TableHead>
                <TableHead className="text-right">Vendas</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Ticket médio</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.por_loja.map((l) => (
                <TableRow key={l.establishment_id}>
                  <TableCell className="font-medium">{l.name}</TableCell>
                  <TableCell className="text-right">{l.sales_count}</TableCell>
                  <TableCell className={classeTotal(l.total)}>{reaisBr(l.total)}</TableCell>
                  <TableCell className="text-right">{ticket(l.average_ticket)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Bloco>
    </div>
  );
}
