import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { listarNotasAction } from "@/lib/actions/emporio-notas";
import { ehDataCalendario } from "@/lib/dia-calendario";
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
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { Paginacao } from "../../_components/paginacao";
import { lerPaginacaoDaUrl } from "../../_components/paginacao-opcoes";
import { BiparNotaForm } from "./_components/bipar-nota-form";
import { ImportarNotaForm } from "./_components/importar-nota-form";
import { NotasFiltro } from "./_components/notas-filtro";
import { enderecoDasNotas } from "./_components/notas-url";
import { AVISO_DO_CANCELAMENTO, SITUACAO_DA_NOTA, rotuloDaSituacao } from "./_components/notas-textos";

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const SITUACOES = ["pendente", "lancada", "descartada"];

type Params = {
  status?: string;
  empresa?: string;
  fornecedor?: string;
  de?: string;
  ate?: string;
  pagina?: string;
  por_pagina?: string;
  ordem?: string;
};

export default async function NotasRecebidasPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireFeaturePage("emporio");
  const params = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!pode(papel, "notas")) redirect("/emporio");

  const { pagina, porPagina, ordem } = lerPaginacaoDaUrl(params);
  const status = params.status && SITUACOES.includes(params.status) ? params.status : "";
  const empresa = params.empresa ?? "";
  const fornecedor = params.fornecedor ?? "";
  const de = params.de && ehDataCalendario(params.de) ? params.de : "";
  const ate = params.ate && ehDataCalendario(params.ate) ? params.ate : "";
  const atual = { status, empresa, fornecedor, de, ate, porPagina, ordem };

  const [res, empresas, fornecedores] = await Promise.all([
    listarNotasAction(db, user, {
      status: status || undefined,
      company_id: empresa || undefined,
      supplier_id: fornecedor || undefined,
      issued_from: de || undefined,
      issued_to: ate || undefined,
      page: pagina,
      per_page: porPagina,
      order: ordem,
    }),
    db.emporioCompany.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.emporioSupplier.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const linhas = res.ok ? res.data.linhas : [];
  const filtrando = Boolean(status || empresa || fornecedor || de || ate);

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Notas recebidas"
        caminho={[{ rotulo: "Compras", href: "/emporio/compras" }]}
        ajuda="As notas fiscais (NF-e) dos fornecedores, trazidas pelo XML. A nota entra como pendente e não cria nada até ser lançada como compra ou despesa."
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            <BiparNotaForm />
            <ImportarNotaForm />
          </div>
        }
      >
        {AVISO_DO_CANCELAMENTO}
      </CabecalhoDaTela>

      <NotasFiltro atual={atual} empresas={empresas} fornecedores={fornecedores} />

      {!res.ok ? (
        <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">{res.message}</p>
      ) : linhas.length === 0 ? (
        <EmptyState titulo={filtrando ? "Nenhuma nota encontrada" : "Nenhuma nota recebida"}>
          {filtrando ? "Mude o filtro para ver outras." : "Nenhuma nota recebida ainda. Use Importar XML para trazer a primeira."}
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº/série</TableHead>
              <TableHead>Emissão</TableHead>
              <TableHead>Fornecedor</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Situação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((n) => {
              const s = SITUACAO_DA_NOTA[n.status];
              return (
                <TableRow key={n.id}>
                  <TableCell>
                    <Link href={`/emporio/compras/notas/${n.id}`} className="font-medium text-texto-marca hover:underline">
                      {n.number}/{n.series}
                    </Link>
                  </TableCell>
                  <TableCell>{DATA.format(new Date(n.issued_at))}</TableCell>
                  <TableCell>
                    {n.supplier.name}
                    <span className="block text-xs text-texto-secundario">{formatarDocumento(n.emitter_document)}</span>
                  </TableCell>
                  <TableCell>{n.company.name}</TableCell>
                  <TableCell>{reaisBr(n.total_invoice)}</TableCell>
                  <TableCell>
                    <Badge variant={s.variante}>{rotuloDaSituacao(n.status, n.launched_as)}</Badge>
                    {!n.signature_official && (
                      <Badge variant="amber" className="mt-1 block w-fit">
                        Assinatura não oficial
                      </Badge>
                    )}
                    {n.discard_reason && <span className="block text-xs text-texto-secundario">{n.discard_reason}</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {res.ok && linhas.length > 0 && (
        <Paginacao
          page={res.data.page}
          perPage={res.data.per_page}
          total={res.data.total}
          hrefDe={(n) => enderecoDasNotas(atual, n)}
        />
      )}
    </div>
  );
}
