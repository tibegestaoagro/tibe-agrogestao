import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { listarEstabelecimentosAction } from "@/lib/actions/emporio-catalogo";
import { listarEmpresasAction } from "@/lib/actions/emporio-empresas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { EstabelecimentoForm } from "../_components/estabelecimento-form";
import { VinculosForm } from "../_components/vinculos-form";
import { ArquivarBotao } from "../_components/arquivar-botao";

export default async function EstabelecimentosPage({
  searchParams,
}: {
  searchParams: Promise<{ arquivados?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { arquivados } = await searchParams;
  const mostrarArquivados = arquivados === "1";
  const db = await getTenantDb();
  // O Caixa não abre esta tela: só vende, recebe fiado e opera o caixa.
  if ((await papelDoEmporio(db, user)).papel === "caixa") redirect("/emporio");
  // F6b: criar, arquivar e definir a equipe da loja são da conta; editar os dados é do Gestor da loja.
  const papel = await papelDoEmporio(db, user);
  const podeEscrever = pode(papel, "conta");
  // O Financeiro não passa em `gestor_da_loja`, mas passa em `dinheiro`: edita só a área e os funcionários.
  const podeEditarAlguma = pode(papel, "gestor_da_loja") || pode(papel, "dinheiro");
  const [res, usuarios, empresasRes] = await Promise.all([
    listarEstabelecimentosAction(db, user, { incluir_arquivados: mostrarArquivados }),
    db.user.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    podeEscrever ? listarEmpresasAction(db, user) : Promise.resolve(null),
  ]);
  const lojas = res.ok ? res.data : [];
  const empresas = empresasRes && empresasRes.ok ? empresasRes.data.map((e) => ({ id: e.id, name: e.name })) : [];

  return (
    <div className="space-y-6">
      <CabecalhoDaTela titulo="Lojas" acoes={podeEscrever && <EstabelecimentoForm usuarios={usuarios} empresas={empresas} />} />

      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={mostrarArquivados ? "/emporio/estabelecimentos" : "/emporio/estabelecimentos?arquivados=1"}>
            {mostrarArquivados ? "Ocultar arquivados" : "Mostrar arquivados"}
          </Link>
        </Button>
      </div>

      {lojas.length === 0 ? (
        <EmptyState titulo="Nenhuma loja cadastrada">
          {podeEscrever
            ? "Cadastre a primeira loja para começar a formar preços."
            : "Peça ao dono ou a um administrador para cadastrar as lojas."}
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>Cidade</TableHead>
              <TableHead>Usuários vinculados</TableHead>
              {podeEditarAlguma && <TableHead>Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lojas.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="font-medium text-texto">
                  {l.name}
                  {l.archived_at && (
                    <Badge variant="gray" className="ml-2">
                      Arquivado
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{l.city ?? "-"}</TableCell>
                <TableCell>
                  {l.user_ids.length === 0 ? "Sem vínculo (todos veem)" : l.user_ids.length}
                </TableCell>
                {podeEditarAlguma && (
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      {pode(papel, "gestor_da_loja", l.id) ? (
                        <EstabelecimentoForm
                          loja={l}
                          usuarios={usuarios}
                          podeLiberarNegativo={podeEscrever}
                          empresas={empresas}
                        />
                      ) : (
                        pode(papel, "dinheiro") && (
                          <EstabelecimentoForm loja={l} usuarios={usuarios} podeLiberarNegativo={false} somenteMedidas />
                        )
                      )}
                      {podeEscrever && (
                        <>
                          <VinculosForm
                            lojaId={l.id}
                            lojaNome={l.name}
                            usuarios={usuarios}
                            marcados={l.user_ids}
                          />
                          <ArquivarBotao
                            url={`/api/v1/emporio/establishments/${l.id}/archive`}
                            arquivado={!!l.archived_at}
                          />
                        </>
                      )}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
