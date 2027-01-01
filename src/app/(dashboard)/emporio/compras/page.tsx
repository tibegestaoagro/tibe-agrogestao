import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import { NAO_E_USO_E_CONSUMO } from "@/lib/emporio/tipo-do-produto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { pagoLiquido } from "@/lib/emporio/baixas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { listarComprasAction, lerSaldosParaCompraAction } from "@/lib/actions/emporio-compras";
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
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { BiparCompraForm } from "../_components/bipar-compra-form";
import { CompraForm } from "../_components/compra-form";
import { NotaDigitadaForm } from "./notas/_components/nota-digitada-form";
import { ReceberCompraBotao, CancelarCompraForm } from "../_components/compra-acoes";
import { ComprasFiltro } from "../_components/compras-filtro";
import { Paginacao } from "../_components/paginacao";
import { lerPaginacaoDaUrl } from "../_components/paginacao-opcoes";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "../_components/formato";

const FORMA: Record<string, string> = {
  a_vista: "À vista",
  a_prazo: "A prazo",
  parcelada: "Parcelada",
};

const SITUACAO: Record<string, { rotulo: string; variante: "amber" | "green" | "gray" }> = {
  pendente: { rotulo: "Pendente", variante: "amber" },
  recebida: { rotulo: "Recebida", variante: "green" },
  cancelada: { rotulo: "Cancelada", variante: "gray" },
};

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });

export default async function ComprasPage({
  searchParams,
}: {
  searchParams: Promise<{ loja?: string; situacao?: string; pagina?: string; por_pagina?: string; ordem?: string; nova?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const params = await searchParams;
  const { situacao = "" } = params;
  const { pagina, porPagina, ordem } = lerPaginacaoDaUrl(params);
  const db = await getTenantDb();
  const { lojas, loja } = await lerLojaDoTopo(db, user, params.loja);
  // O Caixa não abre esta tela: só vende, recebe fiado e opera o caixa.
  if ((await papelDoEmporio(db, user)).papel === "caixa") redirect("/emporio");
  // F6b: lançar é por chave, receber é do Vendedor da loja, cancelar é do Gestor da loja.
  const papel = await papelDoEmporio(db, user);
  // Q607: o Fiscal dá entrada (lança e recebe) sem as chaves do Vendedor.
  const daEntrada = pode(papel, "entrada_fiscal");
  const podeEscrever = pode(papel, "vendedor_da_loja") || daEntrada;
  const podeLancar = pode(papel, "chave:lancar_compra") || daEntrada;
  const filtroSituacao =
    situacao === "pendente" || situacao === "recebida" || situacao === "cancelada" ? situacao : undefined;

  const [comprasRes, produtos, empresasComCnpj] = await Promise.all([
    listarComprasAction(db, user, { establishment_id: loja || undefined, status: filtroSituacao, page: pagina, per_page: porPagina, order: ordem }),
    podeLancar
      ? db.emporioProduct.findMany({
          where: { ...NAO_E_MAQUINA, ...NAO_E_USO_E_CONSUMO, archived_at: null },
          select: {
            id: true,
            base_unit: true,
            product: { select: { name: true } },
            presentations: {
              where: { archived_at: null },
              select: { id: true, name: true },
              orderBy: { name: "asc" },
            },
          },
        })
      : Promise.resolve([]),
    // A nota digitada é de uma empresa pelo CNPJ: só as com CNPJ cadastrado servem.
    pode(papel, "notas")
      ? db.emporioCompany.findMany({ where: { archived_at: null, document: { not: null } }, select: { id: true, name: true, document: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);
  const lojasDoLancamento = lojas.filter((l) => daEntrada || pode(papel, "chave:lancar_compra", l.id));
  const compras = comprasRes.ok ? comprasRes.data.linhas : [];
  // Q612: o Fiscal só cancela a compra que ele lançou e que não tem pagamento.
  const minhas = new Set(
    daEntrada && compras.length > 0
      ? (
          await db.emporioPurchase.findMany({
            where: { id: { in: compras.map((c) => c.id) }, created_by_user_id: user.id },
            select: { id: true },
          })
        ).map((c) => c.id)
      : [],
  );
  // Pagamento vivo como no servidor (`temBaixaViva`: soma líquida), numa leitura só para as compras dele.
  const contasDasMinhas = compras.filter((c) => minhas.has(c.id)).flatMap((c) => c.entries.filter((e) => e.status !== "cancelled"));
  const baixas =
    contasDasMinhas.length > 0
      ? await db.financialPayment.findMany({
          where: { entry_id: { in: contasDasMinhas.map((e) => e.id) } },
          select: { entry_id: true, amount: true },
        })
      : [];
  const comPagamento = new Set(
    contasDasMinhas
      .filter((e) => e.status === "paid" || Math.round(pagoLiquido(baixas.filter((b) => b.entry_id === e.id)) * 100) > 0)
      .map((e) => e.id),
  );
  const podeCancelar = (c: (typeof compras)[number]) =>
    pode(papel, "gestor_da_loja", c.establishment_id) || (minhas.has(c.id) && !c.entries.some((e) => comPagamento.has(e.id)));

  function hrefDe(n: number): string {
    const p = new URLSearchParams();
    if (filtroSituacao) p.set("situacao", filtroSituacao);
    if (porPagina !== 20) p.set("por_pagina", String(porPagina));
    if (ordem !== "desc") p.set("ordem", ordem);
    if (n > 1) p.set("pagina", String(n));
    const texto = p.toString();
    return texto ? `/emporio/compras?${texto}` : "/emporio/compras";
  }

  // Q296: o saldo e o custo médio de hoje, por loja, para a tela avisar antes de lançar.
  const saldosRes = podeLancar ? await lerSaldosParaCompraAction(db, user) : null;
  const saldosPorProduto = new Map<string, Record<string, { stock_balance: number; average_cost: number | null }>>();
  for (const s of saldosRes?.ok ? saldosRes.data : []) {
    const porLoja = saldosPorProduto.get(s.emporio_product_id) ?? {};
    porLoja[s.establishment_id] = { stock_balance: s.stock_balance, average_cost: s.average_cost };
    saldosPorProduto.set(s.emporio_product_id, porLoja);
  }

  const produtosForm = produtos
    .map((p) => ({
      id: p.id,
      name: p.product.name,
      base_unit: p.base_unit,
      apresentacoes: p.presentations,
      saldos_por_loja: saldosPorProduto.get(p.id) ?? {},
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Compras"
        ajuda="O que as lojas compraram dos fornecedores. A conta a pagar nasce junto."
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            {pode(papel, "notas") && (
              <Button asChild variant="outline" size="sm">
                <Link href="/emporio/compras/notas">Notas recebidas</Link>
              </Button>
            )}
            {podeEscrever && <BiparCompraForm podeCuidarDasNotas={pode(papel, "notas")} />}
            {pode(papel, "notas") && <NotaDigitadaForm empresas={empresasComCnpj} />}
            {lojasDoLancamento.length > 0 && (
              <CompraForm
                key={loja}
                lojas={lojasDoLancamento}
                produtos={produtosForm}
                lojaInicial={loja}
                abrirAoEntrar={params.nova === "1"}
                podePagarNoAto={!daEntrada}
                podeCuidarDasNotas={pode(papel, "notas")}
              />
            )}
          </div>
        }
      />

      <ComprasFiltro situacao={filtroSituacao ?? ""} porPagina={porPagina} ordem={ordem} />

      {lojas.length === 0 ? (
        <EmptyState
          titulo="Nenhuma loja cadastrada"
          acao={
            <Link href="/emporio/estabelecimentos" className="text-sm font-medium text-texto-marca hover:underline">
              Ir para Lojas
            </Link>
          }
        >
          Cadastre uma loja para registrar compras.
        </EmptyState>
      ) : !comprasRes.ok ? (
        <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">{comprasRes.message}</p>
      ) : compras.length === 0 ? (
        <EmptyState titulo="Nenhuma compra encontrada">
          {filtroSituacao || loja ? "Mude o filtro para ver outras." : "Registre a primeira compra de uma loja."}
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Fornecedor</TableHead>
              <TableHead>Itens</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Pagamento</TableHead>
              <TableHead>Situação</TableHead>
              {podeEscrever && <TableHead>Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {compras.map((c) => {
              const s = SITUACAO[c.status];
              return (
                <TableRow key={c.id}>
                  <TableCell>{DATA.format(new Date(c.purchased_at))}</TableCell>
                  <TableCell className="font-medium text-texto">{c.establishment_name}</TableCell>
                  <TableCell>
                    {c.supplier_id ? (
                      <Link href={`/emporio/fornecedores/${c.supplier_id}`} className="text-texto-marca hover:underline">
                        {c.supplier_name}
                      </Link>
                    ) : (
                      "-"
                    )}
                  </TableCell>
                  <TableCell className="max-w-xs text-sm">
                    {c.items
                      .map((i) => {
                        const sufixo = UNIDADE_BASE_SUFIXO[i.base_unit] ?? i.base_unit;
                        return i.presentation_name
                          ? `${numeroBr(i.quantity)} × ${i.presentation_name} de ${i.product_name}`
                          : `${numeroBr(i.quantity)} ${sufixo} de ${i.product_name}`;
                      })
                      .join("; ")}
                  </TableCell>
                  <TableCell>
                    {reaisBr(c.total)}
                    {c.freight > 0 && (
                      <span className="block text-xs text-texto-secundario">com frete de {reaisBr(c.freight)}</span>
                    )}
                  </TableCell>
                  <TableCell>{c.payment_kind ? (FORMA[c.payment_kind] ?? c.payment_kind) : "Só custo (propriedade)"}</TableCell>
                  <TableCell>
                    <Badge variant={s.variante}>{s.rotulo}</Badge>
                    {c.canceled_reason && (
                      <span className="block text-xs text-texto-secundario">{c.canceled_reason}</span>
                    )}
                  </TableCell>
                  {podeEscrever && (
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        {c.status === "pendente" && <ReceberCompraBotao compraId={c.id} />}
                        {podeCancelar(c) && c.status !== "cancelada" && <CancelarCompraForm compraId={c.id} />}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {comprasRes.ok && compras.length > 0 && (
        <Paginacao page={comprasRes.data.page} perPage={comprasRes.data.per_page} total={comprasRes.data.total} hrefDe={hrefDe} />
      )}
    </div>
  );
}
