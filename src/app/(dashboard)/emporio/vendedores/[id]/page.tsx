import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerVendedorAction } from "@/lib/actions/emporio-vendedores";
import { lerCaixaAction } from "@/lib/actions/emporio-caixa";
import { formatarTelefone } from "@/lib/emporio/telefone";
import { dataBr, hojeEmBrasilia } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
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
import { paraCaixasDaLoja, rotuloDaGaveta } from "../../_components/caixas-da-loja";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { VendedorForm } from "../_components/vendedor-form";
import { VendedorArquivarBotao } from "../_components/vendedor-arquivar-botao";
import { PagarComissaoForm } from "../_components/pagar-comissao-form";
import { CancelarPagamentoForm } from "../_components/cancelar-pagamento-form";
import { percentualBr } from "../_components/percentual";
import { usuariosParaVendedor } from "../_components/usuarios-para-vendedor";

export default async function VendedorFichaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/vendedores")) redirect("/emporio");
  const res = await lerVendedorAction(db, user, id);
  if (!res.ok) {
    if (res.status === 404) notFound();
    return (
      <div className="space-y-6">
        <Link href="/emporio/vendedores" className="text-sm text-texto-secundario hover:text-texto">
          Vendedores
        </Link>
        <EmptyState titulo="Não foi possível abrir o vendedor">{res.message}</EmptyState>
      </div>
    );
  }
  const v = res.data;
  const podeEditar = pode(papel, "chave:lancar_compra") && !v.archived_at;
  const podeArquivar = pode(papel, "gestor_da_loja");
  // Q672: sem `commission_visible` não há saldo, percentual, extrato nem pagamento.
  const verComissao = v.commission_visible;
  const podePagar = verComissao && pode(papel, "dinheiro");
  const usuarios = podeEditar ? await usuariosParaVendedor(db) : [];

  // Como no franqueado: a gaveta é da loja, e só o gestor dela paga por ali.
  const podeGaveta = pode(papel, "gestor_da_loja");
  let origens: { valor: string; rotulo: string }[] = [];
  let caixas: ReturnType<typeof paraCaixasDaLoja> = [];
  if (podePagar) {
    const caixaRes = await lerCaixaAction(db, user);
    const caixa = caixaRes.ok ? caixaRes.data : { drawers: [], accounts: [] };
    caixas = podeGaveta ? paraCaixasDaLoja(caixa.drawers.flatMap((d) => d.registers)) : [];
    origens = [
      ...(podeGaveta
        ? caixa.drawers.map((d) => ({ valor: `loja:${d.establishment_id}`, rotulo: rotuloDaGaveta(d.name, d.balance) }))
        : []),
      ...caixa.accounts.map((a) => ({ valor: `conta:${a.bank_account_id}`, rotulo: `Conta: ${a.name} (${reaisBr(a.balance)})` })),
    ];
  }

  const origemDoPagamento = (p: (typeof v.statement)[number]) => {
    const de = p.paid_from;
    if (!de) return "-";
    if (de.establishment_name) return `Gaveta: ${de.establishment_name}`;
    if (de.bank_account_name) return `Conta: ${de.bank_account_name}`;
    return "-";
  };
  const cancelados = new Set(v.statement.filter((l) => l.kind === "pagamento_cancelado").map((l) => l.payment_id));

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={v.name}
        caminho={[{ rotulo: "Vendedores", href: "/emporio/vendedores" }]}
        acoes={
          <div className="flex flex-wrap gap-2">
            {podePagar && (
              <PagarComissaoForm
                vendedorId={v.id}
                saldo={v.balance ?? 0}
                origens={origens}
                caixas={caixas}
                usuarioId={user.id}
                hoje={hojeEmBrasilia()}
              />
            )}
            {podeEditar && (
              <VendedorForm
                modo="editar"
                id={v.id}
                usuarios={usuarios}
                podeVerComissao={verComissao}
                inicial={{
                  name: v.name,
                  phone: v.phone,
                  document: v.document,
                  notes: v.notes,
                  commission_pct: v.commission_pct,
                  user_id: v.user_id,
                }}
                trigger={
                  <Button type="button" variant="outline" size="sm">
                    Editar
                  </Button>
                }
              />
            )}
            {podeArquivar && <VendedorArquivarBotao id={v.id} arquivado={!!v.archived_at} />}
          </div>
        }
      >
        {v.archived_at && (
          <div className="flex flex-wrap gap-1">
            <Badge variant="gray">Arquivado</Badge>
          </div>
        )}
      </CabecalhoDaTela>

      {verComissao && (
        <section className="rounded-lg border border-borda p-4" aria-label="Saldo">
          <p className="text-xs text-texto-secundario">Comissão a pagar ao vendedor</p>
          <p className={`text-3xl font-semibold ${v.balance !== null && v.balance < 0 ? "text-perigo-tinta" : "text-texto"}`}>{v.balance === null ? "-" : reaisBr(v.balance)}</p>
          {v.balance !== null && v.balance < 0 && (
            <p className="mt-1 text-sm text-perigo-tinta">
              O vendedor recebeu a mais do que tinha de comissão (por exemplo, uma venda foi cancelada depois de paga).
            </p>
          )}
        </section>
      )}

      <section className="grid gap-3 rounded-lg border border-borda p-4 text-sm sm:grid-cols-2" aria-label="Dados">
        {verComissao && (
          <p>
            <span className="block text-xs text-texto-secundario">Comissão</span>
            {v.commission_pct === null ? "Sem comissão" : percentualBr(v.commission_pct)}
          </p>
        )}
        <p>
          <span className="block text-xs text-texto-secundario">Usuário do sistema</span>
          {v.user_name ?? "-"}
        </p>
        <p>
          <span className="block text-xs text-texto-secundario">Telefone</span>
          {v.phone ? formatarTelefone(v.phone) : "-"}
        </p>
        <p className={verComissao ? undefined : "sm:col-span-2"}>
          <span className="block text-xs text-texto-secundario">CPF/CNPJ</span>
          {v.document ?? "-"}
        </p>
        <p className="sm:col-span-2">
          <span className="block text-xs text-texto-secundario">Observação</span>
          {v.notes ?? "-"}
        </p>
      </section>

      {verComissao && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-texto">Extrato</h2>
          {v.statement.length === 0 ? (
            <EmptyState titulo="Nenhum movimento ainda">A comissão das vendas e os pagamentos aparecem aqui.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Movimento</TableHead>
                  <TableHead>Detalhe</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead>
                    <span className="sr-only">Ações</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {v.statement.map((l, k) => {
                  const soma = l.kind === "comissao" || l.kind === "pagamento_cancelado";
                  const jaCancelado = l.kind === "pagamento" && cancelados.has(l.payment_id);
                  return (
                    <TableRow key={`${l.kind}-${l.payment_id ?? l.sale_id}-${k}`}>
                      <TableCell>{dataBr(l.date)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            l.kind === "comissao" ? "green" : l.kind === "devolucao" ? "amber" : l.kind === "pagamento" ? "blue" : "gray"
                          }
                        >
                          {l.kind === "comissao"
                            ? "Comissão"
                            : l.kind === "devolucao"
                              ? "Devolução"
                              : l.kind === "pagamento"
                                ? "Pagamento"
                                : "Pagamento cancelado"}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-xs text-sm">
                        {l.kind === "comissao" ? (
                          <Link href={`/emporio/vendas/${l.sale_id}`} className="text-texto-marca hover:underline">
                            Venda {l.sale_number}
                          </Link>
                        ) : l.kind === "devolucao" ? (
                          <Link href={`/emporio/vendas/${l.sale_id}`} className="text-texto-marca hover:underline">
                            Devolução da venda nº {l.sale_number}
                          </Link>
                        ) : (
                          <>
                            {origemDoPagamento(l)}
                            {l.notes ? `: ${l.notes}` : ""}
                            {jaCancelado && <span className="ml-2 text-texto-secundario">(cancelado)</span>}
                          </>
                        )}
                      </TableCell>
                      <TableCell className={soma ? undefined : "text-texto-secundario"}>
                        {soma ? reaisBr(l.amount) : `- ${reaisBr(Math.abs(l.amount))}`}
                      </TableCell>
                      <TableCell>
                        {podePagar && l.kind === "pagamento" && !jaCancelado && l.payment_id && (
                          <CancelarPagamentoForm vendedorId={v.id} pagamentoId={l.payment_id} valor={l.amount} />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      )}
    </div>
  );
}
