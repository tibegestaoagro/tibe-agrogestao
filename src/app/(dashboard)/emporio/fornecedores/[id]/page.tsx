import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerFornecedorAction } from "@/lib/actions/emporio-fornecedores";
import { listarRegrasDeEncargoAction } from "@/lib/actions/emporio-encargos";
import { ExcecaoDeEncargoForm } from "../../_components/excecao-de-encargo-form";
import { formatarCep, formatarDocumento } from "@/lib/contatos/cadastro";
import { formatarTelefone } from "@/lib/emporio/telefone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { FornecedorForm } from "../../_components/fornecedor-form";
import { FornecedorArquivarBotao } from "../_components/fornecedor-arquivar-botao";
import { ContasPagasDoFornecedor } from "../_components/contas-pagas-do-fornecedor";
import { APagarDoFornecedor } from "../_components/a-pagar-do-fornecedor";
import { ComprasENotasDoFornecedor } from "../_components/compras-e-notas-do-fornecedor";

export default async function FornecedorFichaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ de?: string; ate?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const { de, ate } = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/fornecedores")) redirect("/emporio");
  const res = await lerFornecedorAction(db, user, id);
  if (!res.ok) {
    if (res.status === 404) notFound();
    return (
      <div className="space-y-6">
        <Link href="/emporio/fornecedores" className="text-sm text-texto-secundario hover:text-texto">
          Fornecedores
        </Link>
        <EmptyState titulo="Não foi possível abrir o fornecedor">{res.message}</EmptyState>
      </div>
    );
  }
  const f = res.data;
  const podeEditar = (pode(papel, "chave:lancar_compra") || pode(papel, "entrada_fiscal")) && !f.archived;
  const podeArquivar = pode(papel, "gestor_da_loja");
  // O Caixa não vê compras: a ficha mostra o cadastro e deixa o histórico de fora.
  const veCompras = papel.papel !== "caixa";
  // O que está a pagar e o que foi pago são do A pagar: só aparecem para o papel que vê essa página.
  const veAPagar = veAPagina(papel, "/emporio/financeiro/pagar");

  // Juros e multa: a exceção deste fornecedor. Só o dono e o financeiro veem (a leitura das regras também é só deles).
  const regrasRes = pode(papel, "encargos") ? await listarRegrasDeEncargoAction(db, user) : null;
  const excecaoDeEncargo = regrasRes?.ok ? (regrasRes.data.rules.find((r) => r.supplier_id === f.id) ?? null) : null;

  const endereco = [
    [f.address_street, f.address_number].filter(Boolean).join(", "),
    f.address_complement,
    f.address_district,
    [f.city, f.address_state].filter(Boolean).join("/"),
    f.address_zip ? formatarCep(f.address_zip) : null,
  ]
    .filter((p): p is string => !!p)
    .join(" · ");

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={f.name}
        caminho={[{ rotulo: "Fornecedores", href: "/emporio/fornecedores" }]}
        acoes={
          <div className="flex flex-wrap gap-2">
            {podeEditar && (
              <FornecedorForm
                modo="editar"
                id={f.id}
                trigger={
                  <Button type="button" variant="outline" size="sm">
                    Editar
                  </Button>
                }
              />
            )}
            {podeArquivar && <FornecedorArquivarBotao id={f.id} arquivado={f.archived} />}
          </div>
        }
      >
        <div className="flex flex-wrap gap-1">
          <Badge variant="blue">{f.kind === "propriedade" ? "Propriedade" : "De fora"}</Badge>
          {f.archived && <Badge variant="gray">Arquivado</Badge>}
        </div>
      </CabecalhoDaTela>

      <section className="grid gap-3 rounded-lg border border-borda p-4 text-sm sm:grid-cols-2" aria-label="Dados">
        {f.kind === "propriedade" ? (
          <p className="sm:col-span-2">
            <span className="block text-xs text-texto-secundario">Compra</span>
            Propriedade do dono: a compra entra só com o custo, sem conta a pagar.
          </p>
        ) : (
          <>
            <p>
              <span className="block text-xs text-texto-secundario">Tipo de pessoa</span>
              {f.person_kind === "pj" ? "Pessoa jurídica" : f.person_kind === "pf" ? "Pessoa física" : "Não informado"}
            </p>
            <p>
              <span className="block text-xs text-texto-secundario">{f.person_kind === "pj" ? "CNPJ" : "CPF"}</span>
              {f.document ? formatarDocumento(f.document) : "-"}
            </p>
            <p>
              <span className="block text-xs text-texto-secundario">Telefone</span>
              {f.phone ? formatarTelefone(f.phone) : "-"}
            </p>
            <p>
              <span className="block text-xs text-texto-secundario">Inscrição estadual</span>
              {f.state_registration ?? "-"}
            </p>
            <p className="sm:col-span-2">
              <span className="block text-xs text-texto-secundario">Endereço</span>
              {endereco || "-"}
            </p>
          </>
        )}
        <p className="sm:col-span-2">
          <span className="block text-xs text-texto-secundario">Observação</span>
          {f.notes ?? "-"}
        </p>
      </section>

      {regrasRes?.ok && <ExcecaoDeEncargoForm alvo={{ supplier_id: f.id }} regra={excecaoDeEncargo} quem={`o fornecedor ${f.name}`} />}

      {veAPagar && <APagarDoFornecedor db={db} user={user} fornecedorId={f.id} nome={f.name} />}

      {veAPagar && <ContasPagasDoFornecedor db={db} user={user} fornecedorId={f.id} nome={f.name} de={de} ate={ate} />}

      {veCompras && <ComprasENotasDoFornecedor db={db} user={user} fornecedorId={f.id} />}
    </div>
  );
}
