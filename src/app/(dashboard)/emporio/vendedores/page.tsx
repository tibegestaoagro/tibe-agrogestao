import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { listarVendedoresAction } from "@/lib/actions/emporio-vendedores";
import { formatarTelefone } from "@/lib/emporio/telefone";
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
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { VendedorForm } from "./_components/vendedor-form";
import { VendedoresFiltro } from "./_components/vendedores-filtro";
import { usuariosParaVendedor } from "./_components/usuarios-para-vendedor";
import { percentualBr } from "./_components/percentual";

export default async function VendedoresPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; arquivados?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { q = "", arquivados = "" } = await searchParams;
  const db = await getTenantDb();
  const mostrarArquivados = arquivados === "1";
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/vendedores")) redirect("/emporio");
  const podeCadastrar = pode(papel, "chave:lancar_compra");
  const res = await listarVendedoresAction(db, user, { q: q || undefined, arquivados: mostrarArquivados });
  const lista = res.ok ? res.data : [];
  const podeVerComissao = pode(papel, "ve_comissao");
  // Q672: o recorte vale para a lista inteira, decidido por quem olha.
  const verComissao = lista.some((v) => v.commission_visible);
  const usuarios = podeCadastrar ? await usuariosParaVendedor(db) : [];

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Vendedores"
        ajuda={
          podeVerComissao
            ? "Quem vende com a loja e recebe uma comissão sobre o que vendeu. O saldo é o que a loja ainda deve pagar a ele."
            : "Quem vende com a loja."
        }
        acoes={podeCadastrar && <VendedorForm modo="novo" usuarios={usuarios} podeVerComissao={podeVerComissao} />}
      />

      <VendedoresFiltro q={q} arquivados={mostrarArquivados} />

      {!res.ok ? (
        <EmptyState titulo="Não foi possível carregar os vendedores">{res.message}</EmptyState>
      ) : lista.length === 0 ? (
        <EmptyState titulo="Nenhum vendedor encontrado">
          {q || mostrarArquivados ? "Mude o filtro para ver outros." : "Cadastre o primeiro vendedor."}
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>Telefone</TableHead>
              {verComissao && <TableHead>Comissão</TableHead>}
              {verComissao && <TableHead>Comissão a pagar</TableHead>}
              <TableHead>Situação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-medium text-texto">
                  <Link href={`/emporio/vendedores/${v.id}`} className="text-texto-marca hover:underline">
                    {v.name}
                  </Link>
                </TableCell>
                <TableCell>{v.phone ? formatarTelefone(v.phone) : "-"}</TableCell>
                {verComissao && (
                  <TableCell>{v.commission_pct === null ? "Sem comissão" : percentualBr(v.commission_pct)}</TableCell>
                )}
                {verComissao && (
                  <TableCell className={v.balance !== null && v.balance < 0 ? "text-perigo-tinta" : undefined}>
                    {v.balance === null ? "-" : reaisBr(v.balance)}
                  </TableCell>
                )}
                <TableCell>{v.archived_at && <Badge variant="gray">Arquivado</Badge>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
