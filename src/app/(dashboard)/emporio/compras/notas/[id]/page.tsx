import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import { NAO_E_USO_E_CONSUMO, SO_USO_E_CONSUMO } from "@/lib/emporio/tipo-do-produto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { lerNotaAction } from "@/lib/actions/emporio-notas";
import { lerFreteJaLancadoAction } from "@/lib/actions/emporio-notas-cte";
import { algumaContaPaga } from "@/lib/actions/emporio-compras";
import { ensureProductCategories, listProductCategories } from "@/lib/actions/products";
import { getBillingAccess } from "@/lib/billing-access";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { formatarChave } from "@/lib/emporio/nfe/chave";
import { dataBr } from "@/lib/emporio/datas";
import { formatarDocumento } from "@/lib/contatos/cadastro";
import { reaisBr } from "@/lib/numero-br";
import { NOME_DO_CONSUMO } from "@/lib/emporio/nfe/destino";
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
import { LancarNotaForm, type ProdutoParaNota } from "../_components/lancar-nota-form";
import { AnotacaoDaNotaForm } from "../_components/anotacao-da-nota-form";
import { CorrigirLancamentoForm } from "../_components/corrigir-lancamento-form";
import { ROTULO_DA_ESCOLHA, destinoFixoDoDocumento, escolhaDoDestino } from "../_components/nota-lancamento";
import {
  AVISO_DA_NFSE_DIGITADA,
  AVISO_DA_NOTA_DIGITADA,
  AVISO_DA_NOTA_NAO_CONFERIDA,
  avisoDoCancelamentoDa,
  ROTULO_DO_FRETE,
  SELO_ASSINATURA_NAO_OFICIAL,
  SELO_DIGITADA,
  SELO_NAO_CONFERIDA,
  SITUACAO_DA_CONTA,
  SITUACAO_DA_NOTA,
  rotuloDaSituacao,
} from "../_components/notas-textos";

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

  // O que o painel de lançar precisa: as lojas da empresa da nota ao alcance de quem olha, o catálogo e as categorias.
  let painel: {
    lojas: { id: string; name: string }[];
    produtos: ProdutoParaNota[];
    materiais: ProdutoParaNota[];
    categorias: { id: string; name: string }[];
    podeCriarProduto: boolean;
    podePagarNoAto: boolean;
  } | null = null;
  if (n.status === "pendente") {
    // As categorias nascem na primeira visita, como na tela de Produtos: sem elas o "Criar produto" abriria vazio.
    if ((await getBillingAccess(user.tenant_id)) === "full") {
      await ensureProductCategories(db);
    }
    const [{ lojas: visiveis }, daEmpresa, categorias] = await Promise.all([
      lerLojaDoTopo(db, user),
      db.establishment.findMany({ where: { company_id: n.company.id, archived_at: null }, select: { id: true } }),
      listProductCategories(db),
    ]);
    const ids = new Set(daEmpresa.map((l) => l.id));
    const lojas = visiveis.filter((l) => ids.has(l.id));
    // Máquina usada só entra aqui para receber a entrada dela: sem entrada viva e da loja da nota.
    const lojaDaNota = lojas.filter((l) => l.id === n.suggested_establishment_id);
    const lojasDaMaquina = (lojaDaNota.length > 0 ? lojaDaNota : lojas).map((l) => l.id);
    const select = {
      id: true,
      base_unit: true,
      product: { select: { name: true } },
      presentations: { where: { archived_at: null }, select: { id: true, name: true, base_qty: true }, orderBy: { name: "asc" as const } },
    };
    const achados = db.emporioProduct.findMany({
      where: {
        archived_at: null,
        ...NAO_E_USO_E_CONSUMO,
        OR: [
          NAO_E_MAQUINA,
          {
            used_machine: { is: { establishment_id: { in: lojasDaMaquina } } },
            product: { movements: { none: { movement_type: { in: ["compra", "implantacao"] }, canceled_at: null, establishment_id: { not: null } } } },
            purchase_items: { none: { purchase: { canceled_at: null } } },
          },
        ],
      },
      select,
    });
    const [produtos, materiais] = await Promise.all([
      achados,
      db.emporioProduct.findMany({ where: { archived_at: null, ...SO_USO_E_CONSUMO }, select }),
    ]);
    const paraNota = (lista: typeof produtos): ProdutoParaNota[] =>
      lista
        .map((p) => ({
          id: p.id,
          name: p.product.name,
          base_unit: p.base_unit,
          apresentacoes: p.presentations.map((a) => ({ id: a.id, name: a.name, base_qty: Number(a.base_qty) })),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    painel = {
      lojas,
      produtos: paraNota(produtos),
      materiais: paraNota(materiais),
      categorias,
      // Quem pode lançar a nota cria o produto pela nota (Q501): a rota própria confere a permissão de notas.
      podeCriarProduto: pode(papel, "notas"),
      // Q611: quem dá entrada lança só a prazo.
      podePagarNoAto: !pode(papel, "entrada_fiscal"),
    };
  }
  // Q548: corrigir pede as mesmas permissões de fazer cada passo à mão. Sem nada vivo, é o "Voltar para pendente".
  const lancamento = n.status === "lancada" ? n.launch : null;
  const compraViva = lancamento?.purchase && !lancamento.purchase.canceled_at;
  const contaViva = lancamento?.entries.some((e) => e.status !== "cancelled");
  // Q612: o Fiscal só corrige o que ele lançou e que não tem pagamento; os outros, como antes.
  const daEntrada = pode(papel, "entrada_fiscal");
  const lancouOutro = daEntrada && !!lancamento && lancamento.launched_by.id !== user.id;
  // Como no servidor: pagamento vivo (parcial também) nas contas da nota e da compra dela.
  let temPagamento = false;
  if (daEntrada && lancamento && !lancouOutro) {
    const daCompra = lancamento.purchase
      ? await db.financialEntry.findMany({ where: { related_module: "emporio", related_id: lancamento.purchase.id }, select: { id: true } })
      : [];
    const ids = [...lancamento.entries, ...daCompra].map((c) => c.id);
    temPagamento = await algumaContaPaga(db as unknown as Parameters<typeof algumaContaPaga>[0], ids);
  }
  const podeCorrigir =
    !!lancamento &&
    !lancamento.can_reopen &&
    (daEntrada
      ? !lancouOutro && !temPagamento
      : (!compraViva || pode(papel, "gestor_da_loja", lancamento.establishment.id)) &&
        (!contaViva || pode(papel, "dinheiro")));
  const cte = n.document_kind === "cte";
  const nfse = n.document_kind === "nfse";
  const destinoFixo = destinoFixoDoDocumento(n.document_kind);
  const freteLancado = cte && n.status === "pendente" ? await lerFreteJaLancadoAction(db, user, n.id) : null;
  const fretes = freteLancado?.ok ? freteLancado.data : [];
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
        // Q689: a nota de serviço digitada não tem série.
        titulo={`${{ nfe: "NF", cte: "CT-e", nfse: "NFS-e" }[n.document_kind]} ${n.number}${nfse && n.origin === "digitada" ? "" : `, série ${n.series}`}`}
        caminho={[
          { rotulo: "Compras", href: "/emporio/compras" },
          { rotulo: "Notas recebidas", href: "/emporio/compras/notas" },
        ]}
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={s.variante}>{rotuloDaSituacao(n.status, n.launched_as)}</Badge>
            {n.origin === "xml_sem_assinatura" && <Badge variant="amber">{SELO_NAO_CONFERIDA}</Badge>}
            {n.origin === "digitada" && <Badge variant="amber">{SELO_DIGITADA}</Badge>}
            {n.origin === "xml_assinado" && !n.signature_official && <Badge variant="amber" className="ring-1 ring-inset ring-atencao-tinta">{SELO_ASSINATURA_NAO_OFICIAL}</Badge>}
            {n.status === "pendente" && painel && painel.lojas.length > 0 && (
              <LancarNotaForm
                nota={n}
                lojas={painel.lojas}
                produtos={painel.produtos}
                materiais={painel.materiais}
                categorias={painel.categorias}
                podeCriarProduto={painel.podeCriarProduto}
                podePagarNoAto={painel.podePagarNoAto}
                usuarioId={user.id}
              />
            )}
            {n.status === "pendente" && <DescartarNotaForm notaId={n.id} />}
            {n.status === "lancada" && n.launch?.can_reopen && !lancouOutro && <VoltarNotaBotao notaId={n.id} />}
            {n.status === "descartada" && <VoltarNotaBotao notaId={n.id} />}
            {podeCorrigir && <CorrigirLancamentoForm notaId={n.id} />}
          </div>
        }
      >
        {avisoDoCancelamentoDa(n.origin, n.document_kind)}
      </CabecalhoDaTela>

      {n.origin === "xml_assinado" && !n.signature_official && (
        <p className="rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
          Esta nota entrou sem a assinatura original do fornecedor
          {n.signature_issuer ? `: quem assinou o XML foi ${n.signature_issuer}` : ""}.
          {n.signature_accepted_by ? ` Quem aceitou a nota assim foi ${n.signature_accepted_by.name}.` : ""}
        </p>
      )}
      {n.origin === "xml_sem_assinatura" && (
        <p className="rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
          {AVISO_DA_NOTA_NAO_CONFERIDA}
          {n.signature_accepted_by ? ` Quem aceitou a nota assim foi ${n.signature_accepted_by.name}.` : ""}
        </p>
      )}
      {n.origin === "digitada" && (
        <p className="rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">{nfse ? AVISO_DA_NFSE_DIGITADA : AVISO_DA_NOTA_DIGITADA}</p>
      )}
      {fretes.length > 0 && (
        <div className="space-y-2 rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
          <p>
            Uma venda já lançou frete desta transportadora. Se for este mesmo frete, não lance o CT-e: a conta ficaria em
            dobro.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {fretes.map((f) => (
              <li key={f.entry_id}>
                {f.sale_number ? `Venda ${f.sale_number}` : f.description}: {reaisBr(f.amount)}
                {f.due_date ? `, vencimento ${dataBr(f.due_date)}` : ", sem vencimento"}
              </li>
            ))}
          </ul>
        </div>
      )}
      {n.status === "pendente" && n.supplier.archived && (
        <p className="rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
          O fornecedor {n.supplier.name} está arquivado: desarquive em Fornecedores para lançar esta nota.{" "}
          <Link href={`/emporio/fornecedores/${n.supplier.id}`} className="font-medium underline">
            Abrir a ficha do fornecedor
          </Link>
        </p>
      )}
      {n.status === "pendente" && painel && painel.lojas.length === 0 && (
        <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">
          Nenhuma loja da empresa {n.company.name} está ao seu alcance, então não dá para lançar esta nota daqui.
        </p>
      )}
      {n.status === "lancada" && n.launch && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-texto">O que a nota gerou</h2>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-texto-secundario">Loja</dt>
              <dd className="text-texto">{n.launch.establishment.name}</dd>
            </div>
            <div>
              <dt className="text-texto-secundario">Lançada por</dt>
              <dd className="text-texto">
                {n.launch.launched_by.name} em {DATA_E_HORA.format(new Date(n.launch.launched_at))}
              </dd>
            </div>
            {n.launch.purchase && (
              <div>
                <dt className="text-texto-secundario">Compra</dt>
                <dd className="text-texto">
                  <Link href="/emporio/compras" className="text-texto-marca hover:underline">
                    {reaisBr(n.launch.purchase.total)}
                  </Link>
                  {n.launch.purchase.canceled_at
                    ? ", cancelada"
                    : n.launch.purchase.received_at
                      ? ", mercadoria recebida"
                      : ", mercadoria ainda não chegou"}
                </dd>
              </div>
            )}
          </dl>
          {n.launch.entries.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Conta a pagar</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {n.launch.entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>
                      <Link href="/emporio/financeiro/pagar" className="text-texto-marca hover:underline">
                        {e.description}
                      </Link>
                    </TableCell>
                    <TableCell>{e.due_date ? dataBr(e.due_date) : ""}</TableCell>
                    <TableCell>{reaisBr(e.amount)}</TableCell>
                    <TableCell>{SITUACAO_DA_CONTA[e.status] ?? e.status}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {!n.launch.can_reopen && !podeCorrigir && (
            <p className="text-sm text-texto-secundario">
              {daEntrada
                ? "Você só desfaz o lançamento que fez e que ainda não tem pagamento."
                : "Para voltar esta nota, cancele antes a compra e arquive as contas que ela gerou."}
            </p>
          )}
        </section>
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
        {n.operation_nature && (
          <div>
            <dt className="text-texto-secundario">Natureza da operação</dt>
            <dd className="text-texto">{n.operation_nature}</dd>
          </div>
        )}
        {n.protocol && (
          <div>
            <dt className="text-texto-secundario">Autorização</dt>
            <dd className="text-texto">
              {n.authorized_at ? `${DATA_E_HORA.format(new Date(n.authorized_at))}, protocolo ${n.protocol}` : `Protocolo ${n.protocol}`}
            </dd>
          </div>
        )}
        {(n.carrier_name || n.carrier_document) && (
          <div>
            <dt className="text-texto-secundario">Transportadora</dt>
            <dd className="text-texto">
              {[n.carrier_name, n.carrier_document ? formatarDocumento(n.carrier_document) : null].filter(Boolean).join(", ")}
            </dd>
          </div>
        )}
        {n.freight_payer && (
          <div>
            <dt className="text-texto-secundario">Frete</dt>
            <dd className="text-texto">{ROTULO_DO_FRETE[n.freight_payer]}</dd>
          </div>
        )}
        <div className="sm:col-span-2">
          <dt className="text-texto-secundario">Chave de acesso</dt>
          <dd className="break-all font-mono text-texto">{formatarChave(n.access_key)}</dd>
        </div>
        <div>
          <dt className="text-texto-secundario">{n.origin === "digitada" ? "Digitada por" : "Importada por"}</dt>
          <dd className="text-texto">
            {n.imported_by.name} em {DATA_E_HORA.format(new Date(n.created_at))}
          </dd>
        </div>
        {n.file_name && (
          <div>
            <dt className="text-texto-secundario">Arquivo</dt>
            <dd className="break-all text-texto">{n.file_name}</dd>
          </div>
        )}
      </dl>

      {n.additional_info && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-texto">Informações da nota</h2>
          <p className="whitespace-pre-line text-sm text-texto">{n.additional_info}</p>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-texto">Anotação</h2>
          <AnotacaoDaNotaForm notaId={n.id} anotacao={n.notes} />
        </div>
        {n.notes ? (
          <p className="whitespace-pre-line text-sm text-texto">{n.notes}</p>
        ) : (
          <p className="text-sm text-texto-secundario">Sem anotação.</p>
        )}
      </section>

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
              <TableHead>NCM</TableHead>
              {!nfse && <TableHead>CFOP</TableHead>}
              <TableHead>Unidade</TableHead>
              <TableHead>Quantidade</TableHead>
              <TableHead>Valor unitário</TableHead>
              <TableHead>Valor</TableHead>
              {n.status === "lancada" && <TableHead>Destino</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {n.items.map((i) => (
              <TableRow key={i.item_number}>
                <TableCell>{i.supplier_code}</TableCell>
                <TableCell className="max-w-xs">{i.description}</TableCell>
                <TableCell>{i.ncm ?? "-"}</TableCell>
                {!nfse && <TableCell>{i.cfop}</TableCell>}
                <TableCell>{i.unit}</TableCell>
                <TableCell>{numeroBr(i.quantity)}</TableCell>
                <TableCell>{UNITARIO.format(i.unit_price)}</TableCell>
                <TableCell>{reaisBr(i.amount)}</TableCell>
                {n.status === "lancada" && (
                  <TableCell>
                    {i.chosen
                      ? (destinoFixo ??
                        ROTULO_DA_ESCOLHA[escolhaDoDestino(i.chosen.destination, i.chosen.consumption_class) || "outra_despesa"])
                      : ""}
                    {!destinoFixo && i.chosen?.consumption_class && (
                      <span className="block text-xs text-texto-secundario">{NOME_DO_CONSUMO[i.chosen.consumption_class]}</span>
                    )}
                    {i.chosen?.product && (
                      <span className="block text-xs text-texto-secundario">
                        {i.chosen.product.name}
                        {i.chosen.presentation ? `, ${i.chosen.presentation.name}` : ""}
                      </span>
                    )}
                    {i.chosen?.cost_center && <span className="block text-xs text-texto-secundario">{i.chosen.cost_center.name}</span>}
                  </TableCell>
                )}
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
