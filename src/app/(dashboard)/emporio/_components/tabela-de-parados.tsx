import type { SemVendasItem } from "@/lib/actions/emporio-estoque-resultado";
import { reaisBr } from "@/lib/numero-br";
import { diaDoInstante } from "@/lib/emporio/mes";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "./formato";

const dataDoInstante = (iso: string | null): string => (iso ? diaDoInstante(new Date(iso)).split("-").reverse().join("/") : "");

function Ausente({ texto }: { texto: string }) {
  return <span className="font-normal italic text-texto-secundario">{texto}</span>;
}

/**
 * Os produtos com preço e saldo positivo que não venderam no período (C139), com a última venda e o capital parado.
 * Serve ao bloco "Produtos parados" dos relatórios e ao "Sem vendas" da aba Estoque. O que falta fica escrito
 * ("Nunca vendeu", "sem custo"), nunca R$ 0,00.
 */
export function TabelaDeParados({ itens, varias, rotulo }: { itens: SemVendasItem[]; varias: boolean; rotulo: string }) {
  return (
    <Table aria-label={rotulo}>
      <TableHeader>
        <TableRow>
          <TableHead>Produto</TableHead>
          {varias && <TableHead>Loja</TableHead>}
          <TableHead className="text-right">Estoque</TableHead>
          <TableHead className="text-right">Última venda</TableHead>
          <TableHead className="text-right">Dias sem vender</TableHead>
          <TableHead className="text-right">Última compra</TableHead>
          <TableHead className="text-right">Custo unitário</TableHead>
          <TableHead className="text-right">Capital parado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {itens.map((p) => (
          <TableRow key={`${p.emporio_product_id}:${p.establishment_id}`} data-parado={p.name}>
            <TableCell className="font-medium">{p.name}</TableCell>
            {varias && <TableCell>{p.establishment_name}</TableCell>}
            <TableCell className="whitespace-nowrap text-right" data-col="estoque">
              {numeroBr(p.quantity)} {UNIDADE_BASE_SUFIXO[p.base_unit] ?? p.base_unit}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right" data-col="ultima_venda">
              {p.last_sale_at ? dataDoInstante(p.last_sale_at) : <Ausente texto="Nunca vendeu" />}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right" data-col="dias_sem_vender">
              {p.days_without_sale === null ? <Ausente texto="Nunca vendeu" /> : p.days_without_sale}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right" data-col="ultima_compra">
              {p.last_purchase_at ? dataDoInstante(p.last_purchase_at) : <Ausente texto="sem compra" />}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right" data-col="custo_unitario">
              {p.unit_cost === null ? <Ausente texto="sem custo" /> : reaisBr(p.unit_cost)}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right" data-col="capital">
              {p.capital === null ? <Ausente texto="sem custo" /> : reaisBr(p.capital)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
