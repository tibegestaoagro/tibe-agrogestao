import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import {
  lerClienteAction,
  listarRecebimentosDoClienteAction,
  type ClienteFichaView,
} from "@/lib/actions/emporio-clientes";
import { lerCreditoDoClienteAction } from "@/lib/actions/emporio-credito";
import { listarEstabelecimentosAction } from "@/lib/actions/emporio-catalogo";
import { listarAcordosDoClienteAction } from "@/lib/actions/emporio-acordos";
import { listarFiadoAction } from "@/lib/actions/emporio-caixa";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { listarRegrasDeEncargoAction } from "@/lib/actions/emporio-encargos";
import { ExcecaoDeEncargoForm } from "../../_components/excecao-de-encargo-form";
import { AcordosDoCliente } from "../_components/acordos-do-cliente";
import { RecebimentosDoCliente } from "../_components/recebimentos-do-cliente";
import { CreditoDoCliente } from "../_components/credito-do-cliente";
import { formatarCep, formatarDocumento } from "@/lib/contatos/cadastro";
import { formatarTelefone } from "@/lib/emporio/telefone";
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
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { ClienteForm } from "../../_components/cliente-form";
import { ClienteArquivarBotao } from "../_components/cliente-arquivar-botao";
import { PreverForm, type TituloPrevisivel } from "../../_components/prever-form";
import { numeroBr, numeroDaVenda } from "../../_components/formato";

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

const SITUACAO_VENDA: Record<
  ClienteFichaView["vendas"][number]["situacao"],
  { rotulo: string; variante: "green" | "gray" | "amber" | "blue" }
> = {
  ativa: { rotulo: "Ativa", variante: "green" },
  cancelada: { rotulo: "Cancelada", variante: "gray" },
  trocada: { rotulo: "Trocada", variante: "blue" },
  devolvida: { rotulo: "Devolvida", variante: "amber" },
};

const SITUACAO_ORCAMENTO: Record<
  ClienteFichaView["orcamentos"][number]["situacao"],
  { rotulo: string; variante: "green" | "gray" | "amber" }
> = {
  aberto: { rotulo: "Aberto", variante: "amber" },
  vencido: { rotulo: "Vencido", variante: "gray" },
  faturado: { rotulo: "Faturado", variante: "green" },
};

const FORMA: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  debito: "Débito",
  credito_vista: "Crédito à vista",
  credito_parcelado: "Crédito parcelado",
  cheque: "Cheque",
  fiado: "Fiado",
  troca: "Troca",
};

function linhaEndereco(
  rua: string | null,
  numero: string | null,
  complemento: string | null,
  bairro: string | null,
  cidade: string | null,
  uf: string | null,
  cep: string | null,
): string | null {
  const partes = [
    [rua, numero].filter(Boolean).join(", "),
    complemento,
    bairro,
    [cidade, uf].filter(Boolean).join("/"),
    cep ? formatarCep(cep) : null,
  ].filter((p): p is string => !!p);
  return partes.length ? partes.join(" · ") : null;
}

export default async function ClienteFichaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const db = await getTenantDb();
  if (!veAPagina(await papelDoEmporio(db, user), "/emporio/clientes")) redirect("/emporio");
  const res = await lerClienteAction(db, user, id);
  if (!res.ok) {
    if (res.status === 404) notFound();
    return (
      <div className="space-y-6">
        <Link href="/emporio/clientes" className="text-sm text-texto-secundario hover:text-texto">
          Clientes
        </Link>
        <EmptyState titulo="Não foi possível abrir o cliente">{res.message}</EmptyState>
      </div>
    );
  }
  const c = res.data;
  const papel = await papelDoEmporio(db, user);
  const podeArquivar = pode(papel, "gestor_da_loja") && !c.fixed;
  // Quem a action recusa não vê a lista (a ficha em si segue aberta).
  const recebimentosRes = await listarRecebimentosDoClienteAction(db, user, c.id, { limit: 20 });

  // O Consumidor final não tem crédito, e quem a action recusa (403) não vê a seção.
  const creditoRes = c.fixed ? null : await lerCreditoDoClienteAction(db, user, c.id);
  const credito = creditoRes?.ok ? creditoRes.data : null;
  // Liberar fiado é do Gestor da loja (ou da conta): só as lojas em que o ator passa entram na lista.
  const lojasQueLibera = credito
    ? await listarEstabelecimentosAction(db, user).then((r) =>
        r.ok ? r.data.filter((l) => pode(papel, "gestor_da_loja", l.id)).map((l) => ({ id: l.id, name: l.name })) : [],
      )
    : [];

  // Acordos: a lista vale para quem vê o crédito; o botão, só para quem pode (Dono e Financeiro) e com fiado de venda em aberto.
  const acordosRes = credito ? await listarAcordosDoClienteAction(db, user, c.id) : null;
  const podeFazerAcordo = !!credito && pode(papel, "acordo");
  const entradasDeVenda = podeFazerAcordo
    ? await listarFiadoAction(db, user, { customer_id: c.id }).then((r) =>
        r.ok ? (r.data[0]?.entries ?? []).filter((e) => e.sale_id !== null && e.open > 0) : [],
      )
    : [];
  const vendasDasOrigens = new Map(
    (
      await db.emporioSale.findMany({
        where: { id: { in: entradasDeVenda.map((e) => e.sale_id as string) } },
        select: { id: true, number: true, sold_at: true },
      })
    ).map((v) => [v.id, v]),
  );
  const origensDoAcordo = entradasDeVenda.map((e) => {
    const v = vendasDasOrigens.get(e.sale_id as string);
    return {
      entry_id: e.entry_id,
      rotulo: v ? `Venda ${numeroDaVenda(v.number)}, ${DATA.format(v.sold_at)}` : "Venda",
      open: e.open,
    };
  });

  // Prever a liquidação do que o cliente deve: Gestor da loja, Financeiro, Gerente geral e Dono (o servidor confere de novo).
  const podePrever = !c.fixed && !c.archived && (pode(papel, "gestor_da_loja") || pode(papel, "dinheiro"));
  const abertosParaPrever = podePrever
    ? await listarFiadoAction(db, user, { customer_id: c.id }).then((r) => (r.ok ? (r.data[0]?.entries ?? []).filter((e) => e.open > 0) : []))
    : [];
  const numerosDeVenda = new Map(
    abertosParaPrever.length
      ? (
          await db.emporioSale.findMany({
            where: { id: { in: abertosParaPrever.flatMap((e) => (e.sale_id ? [e.sale_id] : [])) } },
            select: { id: true, number: true },
          })
        ).map((v) => [v.id, v.number] as const)
      : [],
  );
  const titulosParaPrever: TituloPrevisivel[] = abertosParaPrever.map((e) => {
    const numero = e.sale_id ? numerosDeVenda.get(e.sale_id) : undefined;
    const vence = e.due_date ? `, vence ${e.due_date.slice(0, 10).split("-").reverse().join("/")}` : "";
    return {
      entry_id: e.entry_id,
      rotulo: numero !== undefined ? `Venda ${numeroDaVenda(numero)}${vence}` : `${e.category ?? "Conta a receber"}${vence}`,
      open: e.open,
      previsao: e.expected_on,
    };
  });

  // Juros e multa: a exceção deste cliente. Só o dono e o financeiro veem (a leitura das regras também é só deles).
  const regrasRes = !c.fixed && pode(papel, "encargos") ? await listarRegrasDeEncargoAction(db, user) : null;
  const excecaoDeEncargo = regrasRes?.ok ? (regrasRes.data.rules.find((r) => r.customer_id === c.id) ?? null) : null;

  const principal = linhaEndereco(c.address_street, c.address_number, c.address_complement, c.address_district, c.city, c.address_state, c.address_zip);
  const entrega = linhaEndereco(c.delivery_street, c.delivery_number, c.delivery_complement, c.delivery_district, c.delivery_city, c.delivery_state, c.delivery_zip);

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={c.name}
        caminho={[{ rotulo: "Clientes", href: "/emporio/clientes" }]}
        acoes={
          !c.fixed && (
            <div className="flex flex-wrap gap-2">
              {/* A action recusa editar o arquivado: o botão só volta depois de desarquivar. */}
              {!c.archived && pode(papel, "vendedor_da_loja") && (
                <ClienteForm
                  modo="completar"
                  contatoId={c.id}
                  trigger={
                    <Button type="button" variant="outline" size="sm">
                      Editar
                    </Button>
                  }
                />
              )}
              {titulosParaPrever.length > 0 && (
                <PreverForm id={c.id} nome={c.name} hoje={hojeEmBrasilia()} titulos={titulosParaPrever} />
              )}
              {podeArquivar && <ClienteArquivarBotao id={c.id} arquivado={c.archived} />}
            </div>
          )
        }
      >
        <div className="flex flex-wrap gap-1">
          {c.fixed && <Badge variant="blue">Cliente padrão</Badge>}
          {c.incomplete && <Badge variant="amber">Cadastro incompleto</Badge>}
          {c.archived && <Badge variant="gray">Arquivado</Badge>}
        </div>
      </CabecalhoDaTela>

      <section className="grid gap-3 rounded-lg border border-borda p-4 text-sm sm:grid-cols-2" aria-label="Dados">
        <p>
          <span className="block text-xs text-texto-secundario">Tipo</span>
          {c.person_kind === "pj" ? "Pessoa jurídica" : c.person_kind === "pf" ? "Pessoa física" : "Não informado"}
        </p>
        <p>
          <span className="block text-xs text-texto-secundario">{c.person_kind === "pj" ? "CNPJ" : "CPF"}</span>
          {c.document ? formatarDocumento(c.document) : "sem CPF/CNPJ"}
        </p>
        <p>
          <span className="block text-xs text-texto-secundario">Telefone</span>
          {c.phone ? formatarTelefone(c.phone) : "-"}
        </p>
        {c.person_kind === "pj" && c.responsible_name && (
          <p>
            <span className="block text-xs text-texto-secundario">Responsável</span>
            {c.responsible_name}
          </p>
        )}
        {c.state_registration && (
          <p>
            <span className="block text-xs text-texto-secundario">Inscrição estadual</span>
            {c.state_registration}
          </p>
        )}
        {c.birth_date && (
          <p>
            <span className="block text-xs text-texto-secundario">Nascimento</span>
            {c.birth_date.split("-").reverse().join("/")}
          </p>
        )}
        <p className="sm:col-span-2">
          <span className="block text-xs text-texto-secundario">Endereço</span>
          {principal ?? "-"}
        </p>
        <p className="sm:col-span-2">
          <span className="block text-xs text-texto-secundario">Endereço de entrega</span>
          {entrega ?? "-"}
        </p>
      </section>

      {regrasRes?.ok && <ExcecaoDeEncargoForm alvo={{ customer_id: c.id }} regra={excecaoDeEncargo} quem={`o cliente ${c.name}`} />}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Resumo">
        <div className="rounded-lg border border-borda p-4">
          <p className="text-xs text-texto-secundario">Total comprado</p>
          <p className="text-xl font-semibold text-texto">{reaisBr(c.resumo.total_comprado)}</p>
        </div>
        <div className="rounded-lg border border-borda p-4">
          <p className="text-xs text-texto-secundario">Última compra</p>
          <p className="text-xl font-semibold text-texto">
            {c.resumo.ultima_compra_em ? DATA.format(new Date(c.resumo.ultima_compra_em)) : "-"}
          </p>
        </div>
        <div className="rounded-lg border border-borda p-4">
          <p className="text-xs text-texto-secundario">Em aberto</p>
          <p className="text-xl font-semibold text-texto">{reaisBr(c.resumo.em_aberto)}</p>
        </div>
        <div className="rounded-lg border border-borda p-4">
          <p className="text-xs text-texto-secundario">Vencido</p>
          <p className={`text-xl font-semibold ${c.resumo.vencido > 0 ? "text-perigo-tinta" : "text-texto"}`}>
            {reaisBr(c.resumo.vencido)}
          </p>
        </div>
        <div className="col-span-2 rounded-lg border border-borda p-4 lg:col-span-1">
          <p className="text-xs text-texto-secundario">Recebido</p>
          <p className="text-xl font-semibold text-texto">{reaisBr(c.resumo.recebido)}</p>
        </div>
      </section>
      {c.resumo.credito_franqueado > 0 && (
        <p className="-mt-3 text-sm text-texto-secundario">
          O recebido inclui {reaisBr(c.resumo.credito_franqueado)} de crédito do franqueado.
        </p>
      )}

      {credito && (
        <CreditoDoCliente
          credito={credito}
          podeMudar={pode(papel, "dinheiro")}
          lojasQueLibera={lojasQueLibera}
          agora={new Date().toISOString()}
        />
      )}

      {credito && acordosRes?.ok && (
        <AcordosDoCliente
          customerId={c.id}
          acordos={acordosRes.data}
          origens={origensDoAcordo}
          podeFazer={podeFazerAcordo}
          hoje={hojeEmBrasilia()}
        />
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Vendas</h2>
        {c.vendas.length === 0 ? (
          <EmptyState titulo="Nenhuma venda ainda">As compras deste cliente aparecem aqui.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Venda</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Loja</TableHead>
                <TableHead>Itens</TableHead>
                <TableHead>Total</TableHead>
                <TableHead>Pagamento</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {c.vendas.map((v) => {
                const s = SITUACAO_VENDA[v.situacao];
                return (
                  <TableRow key={v.id}>
                    <TableCell>
                      <Link href={`/emporio/vendas/${v.id}`} className="font-medium text-texto-marca hover:underline">
                        {v.numero}
                      </Link>
                    </TableCell>
                    <TableCell>{DATA.format(new Date(v.sold_at))}</TableCell>
                    <TableCell>{v.loja}</TableCell>
                    <TableCell className="text-sm">
                      {v.itens.map((i, n) => (
                        <span key={n} className="block">
                          {numeroBr(i.quantity)} x {i.produto}
                          {i.apresentacao ? ` (${i.apresentacao})` : ""}
                        </span>
                      ))}
                    </TableCell>
                    <TableCell>{reaisBr(v.total)}</TableCell>
                    <TableCell>{v.formas.map((f) => FORMA[f] ?? f).join(", ") || "-"}</TableCell>
                    <TableCell>
                      <Badge variant={s.variante}>{s.rotulo}</Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      {recebimentosRes?.ok && (
        <RecebimentosDoCliente
          customerId={c.id}
          iniciais={recebimentosRes.data.items}
          proximo={recebimentosRes.data.next_before}
          podeEstornar={pode(papel, "dinheiro")}
          hoje={hojeEmBrasilia()}
        />
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Orçamentos</h2>
        {c.orcamentos.length === 0 ? (
          <EmptyState titulo="Nenhum orçamento">Os orçamentos deste cliente aparecem aqui.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Orçamento</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Loja</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {c.orcamentos.map((q) => {
                const s = SITUACAO_ORCAMENTO[q.situacao];
                return (
                  <TableRow key={q.id}>
                    <TableCell>
                      <Link href={`/emporio/orcamentos/${q.id}`} className="font-medium text-texto-marca hover:underline">
                        {q.numero}
                      </Link>
                    </TableCell>
                    <TableCell>{DATA.format(new Date(q.created_at))}</TableCell>
                    <TableCell>{q.loja}</TableCell>
                    <TableCell>{reaisBr(q.valor)}</TableCell>
                    <TableCell>
                      <Badge variant={s.variante}>{s.rotulo}</Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
