import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { lerNotaAction } from "@/lib/actions/emporio-notas";
import { formatarChave } from "@/lib/emporio/nfe/chave";
import { dataBr } from "@/lib/emporio/datas";
import { formatarDocumento } from "@/lib/contatos/cadastro";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { CabecalhoDaTela } from "../../../_components/cabecalho-da-tela";
import { numeroBr } from "../../../_components/formato";
import { DescartarNotaForm, VoltarNotaBotao } from "../_components/nota-acoes";
import { AVISO_DA_PROXIMA_ETAPA, AVISO_DO_CANCELAMENTO, SITUACAO_DA_NOTA } from "../_components/notas-textos";

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const DATA_E_HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
/** O valor unitário da NF-e pode ter até 10 casas: não cabe no `reaisBr`, que arredonda em 2. */
const UNITARIO = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 10 });

export default async function NotaRecebidaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!pode(papel, "notas")) redirect("/emporio");

  const res = await lerNotaAction(db, user, id);
  if (!res.ok) {
    if (res.status === 404) notFound();
    return (
      <div className="space-y-6">
        <Link href="/emporio/compras/notas" className="text-sm text-texto-secundario hover:text-texto">
          Notas recebidas
        </Link>
        <EmptyState titulo="Não foi possível abrir a nota">{res.message}</EmptyState>
      </div>
    );
  }
  const n = res.data;
  const s = SITUACAO_DA_NOTA[n.status];
  const totais: [string, number][] = [
    ["Produtos", n.totals.products],
    ["Frete", n.totals.freight],
    ["Seguro", n.totals.insurance],
    ["Desconto", n.totals.discount],
    ["Outras despesas", n.totals.other],
    ["IPI", n.totals.ipi],
    ["ICMS ST", n.totals.icms_st],
    ["Total da nota", n.totals.invoice],
  ];

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={`NF ${n.number}, série ${n.series}`}
        caminho={[
          { rotulo: "Compras", href: "/emporio/compras" },
          { rotulo: "Notas recebidas", href: "/emporio/compras/notas" },
        ]}
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={s.variante}>{s.rotulo}</Badge>
            {!n.signature_official && <Badge variant="red">Assinatura não oficial</Badge>}
            {n.status === "pendente" && <DescartarNotaForm notaId={n.id} />}
            {n.status === "descartada" && <VoltarNotaBotao notaId={n.id} />}
          </div>
        }
      >
        {AVISO_DO_CANCELAMENTO}
      </CabecalhoDaTela>

      {!n.signature_official && (
        <p className="rounded-lg bg-perigo-suave px-4 py-3 text-sm text-perigo-tinta">
          O XML não trazia a assinatura original do fornecedor
          {n.signature_issuer ? `: quem assinou foi ${n.signature_issuer}` : ""}.
          {n.signature_accepted_by ? ` Quem aceitou a nota assim foi ${n.signature_accepted_by.name}.` : ""} Para ter certeza, peça o
          XML ao fornecedor.
        </p>
      )}
      {n.status === "pendente" && (
        <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">{AVISO_DA_PROXIMA_ETAPA}</p>
      )}
      {n.status === "descartada" && (
        <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">
          Descartada{n.discarded_by ? ` por ${n.discarded_by.name}` : ""}
          {n.discarded_at ? ` em ${DATA_E_HORA.format(new Date(n.discarded_at))}` : ""}. Motivo: {n.discard_reason}
        </p>
      )}

      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-texto-secundario">Fornecedor</dt>
          <dd className="text-texto">
            <Link href={`/emporio/fornecedores/${n.supplier.id}`} className="text-texto-marca hover:underline">
              {n.supplier.name}
            </Link>{" "}
            ({formatarDocumento(n.emitter_document)})
          </dd>
        </div>
        <div>
          <dt className="text-texto-secundario">Empresa</dt>
          <dd className="text-texto">{n.company.name}</dd>
        </div>
        <div>
          <dt className="text-texto-secundario">Emissão</dt>
          <dd className="text-texto">{DATA.format(new Date(n.issued_at))}</dd>
        </div>
        <div>
          <dt className="text-texto-secundario">Autorização</dt>
          <dd className="text-texto">
            {n.authorized_at ? `${DATA_E_HORA.format(new Date(n.authorized_at))}, protocolo ${n.protocol}` : `Protocolo ${n.protocol}`}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-texto-secundario">Chave de acesso</dt>
          <dd className="break-all font-mono text-texto">{formatarChave(n.access_key)}</dd>
        </div>
        <div>
          <dt className="text-texto-secundario">Importada por</dt>
          <dd className="text-texto">
            {n.imported_by.name} em {DATA_E_HORA.format(new Date(n.created_at))}
          </dd>
        </div>
        <div>
          <dt className="text-texto-secundario">Arquivo</dt>
          <dd className="break-all text-texto">{n.file_name}</dd>
        </div>
      </dl>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-texto">Totais</h2>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          {totais.map(([rotulo, valor]) => (
            <div key={rotulo}>
              <dt className="text-texto-secundario">{rotulo}</dt>
              <dd className="text-texto">{reaisBr(valor)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-texto">Itens</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Descrição</TableHead>
              <TableHead>CFOP</TableHead>
              <TableHead>Unidade</TableHead>
              <TableHead>Quantidade</TableHead>
              <TableHead>Valor unitário</TableHead>
              <TableHead>Valor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {n.items.map((i) => (
              <TableRow key={i.item_number}>
                <TableCell>{i.supplier_code}</TableCell>
                <TableCell className="max-w-xs">{i.description}</TableCell>
                <TableCell>{i.cfop}</TableCell>
                <TableCell>{i.unit}</TableCell>
                <TableCell>{numeroBr(i.quantity)}</TableCell>
                <TableCell>{UNITARIO.format(i.unit_price)}</TableCell>
                <TableCell>{reaisBr(i.amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-texto">Duplicatas</h2>
        {n.installments.length === 0 ? (
          <p className="text-sm text-texto-secundario">A nota não traz duplicatas.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Número</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead>Valor</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {n.installments.map((p) => (
                <TableRow key={p.number}>
                  <TableCell>{p.number}</TableCell>
                  <TableCell>{dataBr(p.due_date)}</TableCell>
                  <TableCell>{reaisBr(p.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
