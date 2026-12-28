import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerOrcamentoAction } from "@/lib/actions/emporio-orcamentos";
import { reaisBr } from "@/lib/numero-br";
import { linhaDoEndereco } from "@/lib/emporio/pedido-para-entrega";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { numeroBr } from "../../_components/formato";
import { NomeDoCliente } from "../../_components/amarras";
import { idDoClientePadrao } from "../../_components/cliente-padrao";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { CancelarOrcamentoForm } from "../../_components/cancelar-orcamento-form";
import { PendenciasParaVenda } from "../../_components/pendencias-para-venda";

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});
// `valid_until` é uma data sem hora: lida em UTC, para não recuar um dia.
const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });

export default async function OrcamentoPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;

  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  const res = await lerOrcamentoAction(db, user, id);
  if (!res.ok && res.status === 403) redirect("/emporio");
  if (!res.ok) notFound();
  const o = res.data;
  const padraoId = await idDoClientePadrao(db);
  const podeVender = pode(papel, "vendedor_da_loja", o.establishment_id);
  const faturado = o.situacao === "faturado";
  const cancelado = o.situacao === "cancelado";
  // Editar e cancelar: só o orçamento vivo (aberto ou vencido), como o servidor.
  const editavel = o.situacao === "aberto" || o.situacao === "vencido";
  const subtotal = Math.round((o.net_amount + o.discount_amount) * 100) / 100;
  // `discount_amount` inclui o desconto no total: aqui ele aparece em linha própria.
  const descontoDasLinhas = Math.round((o.discount_amount - o.order_discount_amount) * 100) / 100;
  const autorizador = o.discount_authorized_by_user_id
    ? await db.user.findFirst({ where: { id: o.discount_authorized_by_user_id }, select: { name: true } })
    : null;

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={`Orçamento nº ${o.numero}, ${DATA_HORA.format(new Date(o.created_at))}`}
        caminho={[{ rotulo: "Orçamentos", href: "/emporio/orcamentos" }]}
        acoes={
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={`/emporio/imprimir/orcamento/${o.id}?formato=a4`} target="_blank" rel="noopener noreferrer">
              Imprimir A4
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`/emporio/imprimir/orcamento/${o.id}?formato=cupom`} target="_blank" rel="noopener noreferrer">
              Imprimir cupom
            </a>
          </Button>
          {!faturado && !cancelado && podeVender && (
            <Button asChild size="sm">
              <Link href={`/emporio/vender?orcamento=${o.id}`}>Faturar</Link>
            </Button>
          )}
          {editavel && podeVender && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/emporio/vender?editar_orcamento=${o.id}`}>Editar</Link>
            </Button>
          )}
          {podeVender && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/emporio/vender?orcamento_base=${o.id}`}>Novo orçamento a partir deste</Link>
            </Button>
          )}
          {editavel && podeVender && <CancelarOrcamentoForm orcamentoId={o.id} numero={o.numero} />}
        </div>
        }
      >
          <p className="mt-1 text-sm text-texto-secundario">
            {o.loja}, cliente{" "}
            <NomeDoCliente id={veAPagina(papel, "/emporio/clientes") ? o.customer.id : null} nome={o.customer.name} padraoId={padraoId} />
            {o.customer.phone ? `, ${o.customer.phone}` : ""}
          </p>
          {o.seller_name && (
            <p className="text-sm text-texto-secundario">
              Vendedor: <span className="font-medium text-texto">{o.seller_name}</span>
              {o.created_by_name && o.created_by_name !== o.seller_name ? `. Feito por ${o.created_by_name}` : ""}
            </p>
          )}
          <p className="break-words text-sm text-texto-secundario">
            {o.for_delivery ? (
              <>
                <span className="font-medium text-texto">Pedido para entrega:</span>{" "}
                {linhaDoEndereco(o.delivery_address) ?? "sem endereço"}
              </>
            ) : (
              "Retirada no balcão"
            )}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {o.situacao === "faturado" ? (
              <Badge variant="green">
                Faturado
                {o.sale && (
                  <>
                    {" ("}
                    <Link href={`/emporio/vendas/${o.sale.id}`} className="underline">
                      venda nº {o.sale.numero}
                    </Link>
                    {")"}
                  </>
                )}
              </Badge>
            ) : o.situacao === "cancelado" ? (
              <Badge variant="red">Cancelado</Badge>
            ) : o.situacao === "vencido" ? (
              <Badge variant="amber">Vencido</Badge>
            ) : (
              <Badge variant="blue">Aberto</Badge>
            )}
            <span className="text-sm text-texto-secundario">Válido até {DATA.format(new Date(o.valid_until))}</span>
          </div>
          {cancelado && (
            <p className="mt-2 rounded-lg bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
              Cancelado
              {o.canceled_at ? ` em ${DATA_HORA.format(new Date(o.canceled_at))}` : ""}
              {o.canceled_by ? ` por ${o.canceled_by.name}` : ""}. Motivo: {o.canceled_reason ?? "não informado"}.
            </p>
          )}
          {o.based_on && (
            <p className="mt-2 text-sm text-texto-secundario">
              Feito a partir do{" "}
              <Link href={`/emporio/orcamentos/${o.based_on.id}`} className="font-medium text-texto-marca hover:underline">
                orçamento nº {o.based_on.number}
              </Link>
              .
            </p>
          )}
          {o.derived.length > 0 && (
            <p className="mt-1 text-sm text-texto-secundario">
              Orçamentos feitos a partir deste:{" "}
              {o.derived.map((d, n) => (
                <span key={d.id}>
                  {n > 0 ? ", " : ""}
                  <Link href={`/emporio/orcamentos/${d.id}`} className="font-medium text-texto-marca hover:underline">
                    nº {d.number}
                  </Link>
                </span>
              ))}
              .
            </p>
          )}
      </CabecalhoDaTela>

      {!faturado && !cancelado && <PendenciasParaVenda pendencias={o.pendencias_para_venda} />}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-texto">Itens</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Produto</TableHead>
              <TableHead>Quantidade</TableHead>
              <TableHead>Preço</TableHead>
              <TableHead>Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {o.items.map((i, n) => (
              <TableRow key={`${i.presentation_id}-${i.preco_orcado}-${n}`}>
                <TableCell className="font-medium text-texto">
                  {i.produto}
                  <span className="block text-xs font-normal text-texto-secundario">{i.apresentacao}</span>
                </TableCell>
                <TableCell>{numeroBr(i.quantity)}</TableCell>
                <TableCell>
                  {i.preco_orcado === 0 && i.total === 0 ? "Brinde" : reaisBr(i.preco_orcado)}
                  {i.preco_sugerido !== null && i.preco_orcado < i.preco_sugerido && (
                    <span className="block text-xs text-atencao-tinta">sugerido {reaisBr(i.preco_sugerido)}</span>
                  )}
                </TableCell>
                <TableCell>{i.preco_orcado === 0 && i.total === 0 ? "Brinde" : reaisBr(i.total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="space-y-0.5 text-sm text-texto">
          <p>
            Subtotal: <strong>{reaisBr(subtotal)}</strong>
          </p>
          {descontoDasLinhas > 0 && <p>Desconto: <strong>{reaisBr(descontoDasLinhas)}</strong></p>}
          {o.order_discount_amount > 0 && (
            <p>
              Desconto no total: <strong>{reaisBr(o.order_discount_amount)}</strong>{" "}
              <span className="text-texto-secundario">(já descontado nos itens)</span>
            </p>
          )}
          {autorizador && (
            <p className="text-texto-secundario">
              Desconto autorizado por <span className="font-medium text-texto">{autorizador.name}</span>
            </p>
          )}
          <p>
            Total: <strong>{reaisBr(o.net_amount)}</strong>
          </p>
          {o.freight_amount > 0 && (
            <p>
              Frete: <strong>{reaisBr(o.freight_amount)}</strong>{" "}
              <span className="text-texto-secundario">(fora do faturamento)</span>
            </p>
          )}
          {o.franchisee_credit > 0 && (
            <>
              <p>
                Franqueado: <strong>{o.franchisee_name ?? "Franqueado"}</strong>
              </p>
              <p>
                Crédito do franqueado: <strong>{reaisBr(o.franchisee_credit)}</strong>{" "}
                <span className="text-texto-secundario">(fora do faturamento)</span>
              </p>
            </>
          )}
          {(o.freight_amount > 0 || o.franchisee_credit > 0) && (
            <p>
              Total a pagar: <strong>{reaisBr(o.total_amount)}</strong>
            </p>
          )}
        </div>
        {o.notes && <p className="text-sm text-texto-secundario">Observação: {o.notes}</p>}
      </section>

      {o.vendas.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-texto">Vendas deste orçamento</h2>
          <ul className="space-y-1 text-sm">
            {o.vendas.map((v) => (
              <li key={v.id} className="flex items-center gap-2">
                <Link href={`/emporio/vendas/${v.id}`} className="font-medium text-texto-marca hover:underline">
                  Venda nº {v.numero}
                </Link>
                <Badge variant={v.status === "concluida" ? "green" : "gray"}>
                  {v.status === "concluida" ? "Concluída" : "Cancelada"}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
