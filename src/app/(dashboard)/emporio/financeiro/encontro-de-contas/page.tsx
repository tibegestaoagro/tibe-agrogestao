import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import {
  listarEncontrosAction,
  listarParesParaEncontroAction,
  lerTitulosParaEncontroAction,
} from "@/lib/actions/emporio-encontro";
import { reaisBr } from "@/lib/numero-br";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { EmpresaFiltro } from "../../_components/empresa-filtro";
import { lerEmpresaDaUrl } from "../../_components/empresa-da-url";
import { EncontroDeContasPainel } from "../../_components/encontro-de-contas-painel";
import { EncontrosLista } from "../../_components/encontros-lista";

const CAMINHO = "/emporio/financeiro/encontro-de-contas";

/** Financeiro, "Encontro de contas": compensa, sem dinheiro, o que o cliente deve com o que a empresa deve ao mesmo CPF ou CNPJ como fornecedor. */
export default async function EncontroDeContasPage({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string; cliente?: string; fornecedor?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const q = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  // Dono e Financeiro, a mesma regra do servidor.
  if (!pode(papel, "encontro_de_contas")) redirect("/emporio");

  const { empresas, empresa: daUrl } = await lerEmpresaDaUrl(db, user, q.empresa);
  // Com uma empresa só, não há o que escolher: o seletor some e a tela já trabalha nela.
  const empresa = daUrl || (empresas.length === 1 ? empresas[0].id : "");
  const caminho = [{ rotulo: "Financeiro", href: "/emporio/financeiro" }];
  const ajuda =
    "Compensa, sem dinheiro, o que o cliente deve com o que a empresa deve ao mesmo CPF ou CNPJ como fornecedor. Os dois lados somam o mesmo valor, o encontro ganha um número e dá para estornar o encontro inteiro.";

  const paresRes = empresa ? await listarParesParaEncontroAction(db, user, { company_id: empresa }) : null;
  const pares = paresRes?.ok ? paresRes.data.pairs : [];
  const escolhido = pares.find((p) => p.customer.id === q.cliente && p.supplier.id === q.fornecedor) ?? null;
  const titulosRes = empresa && escolhido
    ? await lerTitulosParaEncontroAction(db, user, { company_id: empresa, customer_id: escolhido.customer.id, supplier_id: escolhido.supplier.id })
    : null;
  const encontrosRes = await listarEncontrosAction(db, user, { company_id: empresa || undefined, kind: "cliente_fornecedor" });

  const preservar = { cliente: undefined, fornecedor: undefined };

  return (
    <div className="space-y-8">
      <CabecalhoDaTela titulo="Encontro de contas" caminho={caminho} ajuda={ajuda} />

      <EmpresaFiltro empresas={empresas} empresa={daUrl} caminho={CAMINHO} preservar={preservar} />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Quem é cliente e fornecedor ao mesmo tempo</h2>
        {!empresa ? (
          <EmptyState titulo="Escolha a empresa">O encontro vale dentro de uma empresa: escolha qual acima.</EmptyState>
        ) : paresRes && !paresRes.ok ? (
          <EmptyState titulo="Não foi possível ler os pares">{paresRes.message}</EmptyState>
        ) : pares.length === 0 ? (
          <EmptyState titulo="Nenhum par com título em aberto dos dois lados">
            Aparece aqui quem tem o mesmo CPF ou CNPJ no cadastro de cliente e de fornecedor e tem o que receber e o que pagar em aberto.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead>Fornecedor</TableHead>
                <TableHead>A receber</TableHead>
                <TableHead>A pagar</TableHead>
                <TableHead>Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pares.map((p) => {
                const atual = escolhido?.customer.id === p.customer.id && escolhido?.supplier.id === p.supplier.id;
                const href = `${CAMINHO}?${new URLSearchParams({ ...(empresa ? { empresa } : {}), cliente: p.customer.id, fornecedor: p.supplier.id }).toString()}`;
                return (
                  <TableRow key={`${p.customer.id}|${p.supplier.id}`}>
                    <TableCell className="font-medium text-texto">{p.customer.name}</TableCell>
                    <TableCell>{p.supplier.name}</TableCell>
                    <TableCell>{reaisBr(p.receivable_open)}</TableCell>
                    <TableCell>{reaisBr(p.payable_open)}</TableCell>
                    <TableCell>
                      <Button asChild variant={atual ? "default" : "outline"} size="sm">
                        <Link href={href} aria-label={`Fazer o encontro de ${p.customer.name} e ${p.supplier.name}`}>
                          {atual ? "Escolhido" : "Fazer o encontro"}
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      {escolhido && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-texto">
            Encontro de {escolhido.customer.name} com {escolhido.supplier.name}
          </h2>
          {!titulosRes?.ok ? (
            <EmptyState titulo="Não foi possível ler os títulos">{titulosRes?.message ?? ""}</EmptyState>
          ) : (
            <EncontroDeContasPainel
              key={`${escolhido.customer.id}|${escolhido.supplier.id}`}
              idBase="encontro"
              endereco="/api/v1/emporio/finance/offsets"
              corpoBase={{ company_id: empresa, customer_id: escolhido.customer.id, supplier_id: escolhido.supplier.id }}
              contraparte={`${escolhido.customer.name} (cliente) e ${escolhido.supplier.name} (fornecedor), documento ${escolhido.document}`}
              textoDoLadoReceber="A receber de cliente, compensado"
              textoDoLadoPagar="A pagar a fornecedor, compensado"
              receber={titulosRes.data.receivables}
              pagar={titulosRes.data.payables}
              mostrarLoja
            />
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Encontros feitos</h2>
        {!encontrosRes.ok ? (
          <EmptyState titulo="Não foi possível ler os encontros">{encontrosRes.message}</EmptyState>
        ) : (
          <EncontrosLista encontros={encontrosRes.data.offsets} />
        )}
      </section>
    </div>
  );
}
