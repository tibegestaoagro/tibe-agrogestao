import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { lancaSemPagar, papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerMaquinaAction, type CustoView, type MaquinaView } from "@/lib/actions/emporio-maquinas-usadas";
import { saldoDaLojaAction } from "@/lib/actions/emporio-estoque";
import { chaveLojaProduto, lerCustosDasLojas } from "@/lib/emporio/custos-da-loja";
import { INCLUDE_PRODUTO, lacradoEfetivo } from "@/lib/actions/emporio-catalogo";
import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import { NAO_E_USO_E_CONSUMO } from "@/lib/emporio/tipo-do-produto";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { formatarNumero } from "@/lib/emporio/numeracao";
import { reaisBr } from "@/lib/numero-br";
import { decToNum } from "@/lib/serialize";
import { anexosLigados } from "@/lib/actions/emporio-maquinas-anexos";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "../../_components/formato";
import { Anexos } from "../_components/anexos";
import { MaquinaForm } from "../_components/maquina-form";
import { CustoPecaForm, type PecaDoEstoque } from "../_components/custo-peca-form";
import { CustoContaForm } from "../_components/custo-conta-form";
import { LigarContaForm } from "../_components/ligar-conta-form";
import { DesfazerCustoBotao } from "../_components/desfazer-custo-botao";
import { ArquivarMaquinaBotao, SituacaoBotao } from "../_components/situacao-botao";
import { CUSTO_ROTULO, ENTRADA_PENDENTE, SITUACAO, TIPO_ROTULO, diaBr } from "../_components/rotulos";

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const LINK = "font-medium text-texto-marca hover:underline";

export default async function MaquinaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (papel.papel === "caixa") redirect("/emporio");
  const res = await lerMaquinaAction(db, user, id);
  if (!res.ok) notFound();
  const m = res.data;

  const vendida = m.sale !== null;
  const arquivada = m.archived_at !== null;
  // Vendida ou arquivada, ou sem a chave Lançar compra na loja da máquina: a ficha é só leitura.
  const podeEscrever = !vendida && !arquivada && pode(papel, "chave:lancar_compra", m.establishment_id);
  const podePreco = pode(papel, "gestor_da_loja", m.establishment_id);
  // Compra trava (cancele em Compras antes); a entrada "já era nossa" é cancelada junto.
  const podeArquivar = podeEscrever && m.entry?.mode !== "purchase" && m.costs.every((c) => c.canceled_at);
  // Arquivada sem entrada: não há nada "aguardando" nem "faltando".
  const semEntradaArquivada = arquivada && m.entry === null;
  const hoje = hojeEmBrasilia();

  const origens = await lerOrigens(db, m);
  const pecas = podeEscrever ? await lerPecas(db, user, m.establishment_id) : [];
  const vePagar = veAPagina(papel, "/emporio/financeiro/pagar");
  const estorna = pode(papel, "dinheiro");
  const soADele = podeEscrever && lancaSemPagar(papel);
  const faltaReceber = m.entry_state === "compra_pendente";
  const COMPRA_A_RECEBER = "Compra lançada, falta receber";

  const ativos = m.costs.filter((c) => !c.canceled_at);
  const desfeitos = m.costs.filter((c) => c.canceled_at);
  // Antes da venda, a conta simples entre o preço de hoje e o custo somado. Sem a entrada, ela enganaria.
  const margemPrevista =
    !vendida && m.price !== null && m.cost_acquisition !== null ? Math.round((m.price - m.cost_total) * 100) / 100 : null;

  return (
    <div className="space-y-8">
      <CabecalhoDaTela
        titulo={m.name}
        caminho={[{ rotulo: "Gestão de Máquinas", href: "/emporio/maquinas-usadas" }]}
        acoes={
          podeEscrever && (
            <div className="flex flex-wrap gap-2">
              <SituacaoBotao maquinaId={m.id} situacao={m.stage as "em_reforma" | "disponivel"} />
              <MaquinaForm
                lojas={[]}
                lojaDaFicha={{ id: m.establishment_id, name: m.establishment_name, podePreco }}
                hoje={hoje}
                maquina={{
                  id: m.id,
                  machine_type: m.machine_type,
                  brand: m.brand,
                  model: m.model,
                  year: m.year,
                  serial: m.serial,
                  hour_meter: m.hour_meter,
                  notes: m.notes,
                  price: m.price,
                  entrada: m.entry?.mode === "owned" ? { data: m.entry_date ?? "", custo: m.entry.cost } : null,
                }}
              />
              {podeArquivar && (
                <ArquivarMaquinaBotao maquinaId={m.id} nome={m.name} entradaInformada={m.entry?.cost ?? null} />
              )}
            </div>
          )
        }
      >
        <p>{m.establishment_name}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          <Badge variant={SITUACAO[m.stage].variante}>{SITUACAO[m.stage].rotulo}</Badge>
          {!semEntradaArquivada && ENTRADA_PENDENTE[m.entry_state] && <Badge variant="blue">{ENTRADA_PENDENTE[m.entry_state]}</Badge>}
          {m.cost_above_price && !vendida && <Badge variant="red">Custo acima do preço</Badge>}
          {arquivada && <Badge variant="gray">Arquivada</Badge>}
        </div>
      </CabecalhoDaTela>

      {m.sale ? (
        <section aria-label="Venda" className="space-y-3">
          <dl className="grid gap-3 sm:grid-cols-3">
            <Numero rotulo="Custo da máquina" valor={reaisBr(m.sale.cost)} />
            <Numero rotulo="Vendida por" valor={reaisBr(m.sale.price)} />
            <Margem rotulo="Margem" valor={m.sale.margin} />
          </dl>
          <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">
            Vendida em {DATA.format(new Date(m.sale.sold_at))} na{" "}
            <Link href={`/emporio/vendas/${m.sale.id}`} className={LINK}>
              venda nº {formatarNumero(m.sale.number)}
            </Link>
            . O custo desta máquina está fechado.
          </p>
        </section>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-3">
          <Numero rotulo="Custo somado" valor={reaisBr(m.cost_total)}>
            {m.cost_acquisition === null && !semEntradaArquivada ? "Ainda sem o custo da entrada." : null}
          </Numero>
          <Numero rotulo="Preço de venda" valor={m.price === null ? "Sem preço" : reaisBr(m.price)}>
            {m.price === null && podeEscrever
              ? podePreco
                ? "Defina em Editar."
                : "O gestor da loja define o preço."
              : null}
          </Numero>
          <Margem
            rotulo="Margem no preço de hoje"
            valor={margemPrevista}
            vazio={semEntradaArquivada ? "-" : m.price === null ? "Falta o preço" : faltaReceber ? COMPRA_A_RECEBER : "Falta a entrada"}
          />
        </dl>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Entrada</h2>
        <div className="rounded-lg border border-borda bg-superficie p-4 text-sm">
          <Entrada m={m} origens={origens} />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Custos da reforma</h2>
        {podeEscrever && (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <CustoPecaForm maquinaId={m.id} pecas={pecas} hoje={hoje} />
            <CustoContaForm maquinaId={m.id} hoje={hoje} />
            <LigarContaForm maquinaId={m.id} hoje={hoje} />
          </div>
        )}
        {ativos.length === 0 ? (
          <EmptyState titulo="Nenhum custo de reforma lançado">
            Peças, serviço de oficina, pneus e pintura lançados aqui entram no custo da máquina.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-borda rounded-lg border border-borda bg-superficie">
            {ativos.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 p-4">
                <div className="min-w-0 flex-1 basis-48 space-y-0.5 text-sm">
                  <p className="break-words font-medium text-texto">{c.description}</p>
                  <p className="text-texto-secundario">
                    {CUSTO_ROTULO[c.kind] ?? c.kind}, {diaBr(c.occurred_at)}
                  </p>
                  <Origem c={c} origens={origens} vePagar={vePagar} estorna={estorna} soADele={soADele} />
                </div>
                <div className="flex flex-col items-end gap-1">
                  <p className="whitespace-nowrap font-semibold tabular-nums text-texto">
                    {c.amount === null ? "Não soma" : reaisBr(c.amount)}
                  </p>
                  {podeEscrever && c.can_undo && (
                    <DesfazerCustoBotao
                      maquinaId={m.id}
                      custoId={c.id}
                      descricao={oQueSai(c)}
                      consequencia={consequenciaDeDesfazer(c, m.establishment_name)}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <dl className="space-y-1 rounded-lg border border-borda bg-superficie p-4 text-sm">
          <Linha
            rotulo="Entrada"
            valor={m.cost_acquisition !== null ? reaisBr(m.cost_acquisition) : semEntradaArquivada ? "-" : faltaReceber ? COMPRA_A_RECEBER : "Falta lançar"}
          />
          <Linha rotulo="Reforma" valor={reaisBr(m.cost_repair)} />
          <div className="flex items-baseline justify-between gap-3 border-t border-borda pt-2 text-base">
            <dt className="font-semibold text-texto">Custo total</dt>
            <dd className="font-semibold tabular-nums text-texto">{reaisBr(m.cost_total)}</dd>
          </div>
        </dl>

        {desfeitos.length > 0 && (
          <details className="text-sm text-texto-secundario">
            <summary className="cursor-pointer font-medium">Lançamentos desfeitos ({desfeitos.length})</summary>
            <ul className="mt-2 space-y-1">
              {desfeitos.map((c) => (
                <li key={c.id} className="break-words">
                  {c.description} ({CUSTO_ROTULO[c.kind] ?? c.kind}), desfeito em {DATA.format(new Date(c.canceled_at as string))}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {/* Anexo não mexe no custo: continua valendo depois da venda. */}
      <Anexos
        maquinaId={m.id}
        anexos={m.attachments}
        ligados={anexosLigados()}
        podeMexer={pode(papel, "chave:lancar_compra", m.establishment_id)}
        arquivada={arquivada}
      />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Dados</h2>
        <dl className="grid gap-3 rounded-lg border border-borda bg-superficie p-4 text-sm sm:grid-cols-2">
          <Item rotulo="Código" valor={m.code} />
          <Item rotulo="Tipo" valor={TIPO_ROTULO[m.machine_type] ?? m.machine_type} />
          <Item rotulo="Marca" valor={m.brand} />
          <Item rotulo="Modelo" valor={m.model} />
          <Item rotulo="Ano" valor={m.year === null ? "-" : String(m.year)} />
          <Item rotulo="Série ou chassi" valor={m.serial ?? "-"} />
          <Item rotulo="Horímetro" valor={m.hour_meter === null ? "-" : `${numeroBr(m.hour_meter)} horas`} />
          <Item rotulo="Dias em estoque" valor={m.days_in_stock === null ? "-" : String(m.days_in_stock)} />
          {m.notes && <Item rotulo="Observação" valor={m.notes} />}
        </dl>
      </section>
    </div>
  );
}

type Db = Awaited<ReturnType<typeof getTenantDb>>;
type Origens = Awaited<ReturnType<typeof lerOrigens>>;

/** O detalhe das origens (a compra, a saída de estoque e as contas), só para mostrar. */
async function lerOrigens(db: Db, m: MaquinaView) {
  const ids = <T,>(lista: (T | null)[]) => lista.filter((x): x is T => x !== null);
  const movimentos = ids(m.costs.map((c) => c.stock_movement_id));
  const contas = ids(m.costs.map((c) => c.financial_entry_id));
  const [compra, saidas, lancamentos] = await Promise.all([
    m.entry?.purchase_id
      ? db.emporioPurchase.findFirst({
          where: { id: m.entry.purchase_id },
          select: { purchased_at: true, received_at: true, supplier: { select: { name: true } } },
        })
      : null,
    movimentos.length
      ? db.stockMovement.findMany({
          where: { id: { in: movimentos } },
          select: { id: true, quantity: true, product: { select: { name: true, emporio: { select: { id: true, base_unit: true } } } } },
        })
      : [],
    contas.length
      ? db.financialEntry.findMany({
          where: { id: { in: contas } },
          select: { id: true, status: true, due_date: true, emporio_other_name: true, emporio_supplier: { select: { name: true } } },
        })
      : [],
  ]);
  return {
    compra,
    saidas: new Map(saidas.map((s) => [s.id, s])),
    lancamentos: new Map(lancamentos.map((l) => [l.id, l])),
  };
}

/** As peças que podem ir para a máquina, com o saldo e o custo que o lançamento confere. */
async function lerPecas(db: Db, user: Parameters<typeof saldoDaLojaAction>[1], lojaId: string): Promise<PecaDoEstoque[]> {
  const [produtos, saldo] = await Promise.all([
    db.emporioProduct.findMany({ where: { ...NAO_E_MAQUINA, ...NAO_E_USO_E_CONSUMO, archived_at: null }, include: INCLUDE_PRODUTO }),
    saldoDaLojaAction(db, user, lojaId),
  ]);
  // O custo médio cru, o mesmo de `lancarPeca`: o da linha de estoque some com saldo zerado.
  const custos = await lerCustosDasLojas(
    db as unknown as Parameters<typeof lerCustosDasLojas>[0],
    [lojaId],
    produtos.map((p) => p.product_id),
  );
  const porProduto = new Map((saldo.ok ? saldo.data : []).map((l) => [l.emporio_product_id, l]));
  return produtos
    .map((p) => {
      const linha = porProduto.get(p.id);
      return {
        id: p.id,
        name: p.product.name,
        base_unit: p.base_unit,
        fechadas: lacradoEfetivo(p)
          ? p.presentations
              .filter((a) => !a.archived_at && a.is_sealed_package)
              .map((a) => {
                // O saldo fechado é por tamanho: apresentações de mesmo tamanho dividem a mesma linha.
                const lacrado = linha?.sealed.find((x) => x.presentation_ids.includes(a.id));
                return { id: a.id, name: a.name, embalagens: saldo.ok ? (lacrado?.packages ?? 0) : null };
              })
          : [],
        // Nulo é "não carregou", que não é a mesma coisa que não ter.
        saldo: saldo.ok ? (linha?.loose_qty ?? 0) : null,
        custo: custos.get(chaveLojaProduto(lojaId, p.product_id))?.custo_medio ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/** Com parcelas juntas, o que sai é o total delas, e não o valor desta linha. */
function oQueSai(c: CustoView): string {
  if (c.undo_group) return `${c.description}: saem ${c.undo_group.count} parcelas, ${reaisBr(c.undo_group.total)}`;
  return c.amount === null ? c.description : `${c.description}, ${reaisBr(c.amount)}`;
}

function consequenciaDeDesfazer(c: CustoView, loja: string): string {
  if (c.origin === "estoque") return `A peça volta para o estoque da ${loja} e sai do custo desta máquina.`;
  if (c.origin === "conta") return "A conta a pagar criada por este lançamento é cancelada junto e sai do custo desta máquina.";
  if (c.undo_group) {
    return `Saem juntas as ${c.undo_group.count} parcelas desta nota, ${reaisBr(c.undo_group.total)}. Nenhuma conta é cancelada: elas só saem da máquina e voltam ao centro de custo de antes.`;
  }
  return "A conta não é cancelada: ela só sai da máquina e volta ao centro de custo de antes.";
}

function Entrada({ m, origens }: { m: MaquinaView; origens: Origens }) {
  if (m.archived_at !== null && m.entry === null) {
    return <p className="text-texto">Cadastro arquivado, sem entrada lançada.</p>;
  }
  if (m.entry?.mode === "owned") {
    return (
      <p className="text-texto">
        Já era nossa: comprada em {m.entry_date ? diaBr(m.entry_date) : "data não informada"}
        {m.entry.cost === null ? "" : `, por ${reaisBr(m.entry.cost)}`}.
      </p>
    );
  }
  if (m.entry) {
    const c = origens.compra;
    return (
      <div className="space-y-1">
        <p className="text-texto">
          Compra{c ? ` de ${DATA.format(c.purchased_at)}` : ""}
          {c?.supplier ? `, fornecedor ${c.supplier.name}` : ""}
          {m.entry.cost === null ? "" : `: ${reaisBr(m.entry.cost)} com o frete`}.
        </p>
        {m.entry_state === "compra_pendente" && (
          <p className="text-atencao-tinta">A máquina ainda não foi recebida. Receba a compra em Compras.</p>
        )}
        <Link href="/emporio/compras" className={LINK}>
          Ver em Compras
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <p className="text-texto">Aguardando a nota. A máquina só pode ser vendida depois da entrada.</p>
      <p className="text-texto-secundario">
        Quando a nota chegar, ligue o item dela ao produto {m.name} nas Notas recebidas.
      </p>
    </div>
  );
}

type OrigemProps = {
  c: CustoView;
  origens: Origens;
  vePagar: boolean;
  estorna: boolean;
  /** Quem lê só desfaz a conta que lançou e que não tem pagamento (Q627). */
  soADele: boolean;
};

function Origem({ c, origens, vePagar, estorna, soADele }: OrigemProps) {
  if (c.origin === "estoque") {
    const s = c.stock_movement_id ? origens.saidas.get(c.stock_movement_id) : undefined;
    const ep = s?.product.emporio;
    if (!s || !ep) return <p className="text-texto-secundario">Saiu do estoque.</p>;
    return (
      <p className="text-texto-secundario">
        Saiu do estoque: {numeroBr(decToNum(s.quantity) ?? 0)} {UNIDADE_BASE_SUFIXO[ep.base_unit] ?? ep.base_unit} de{" "}
        <Link href={`/emporio/produtos/${ep.id}`} className={LINK}>
          {s.product.name}
        </Link>
      </p>
    );
  }
  const l = c.financial_entry_id ? origens.lancamentos.get(c.financial_entry_id) : undefined;
  const quem = l?.emporio_supplier?.name ?? l?.emporio_other_name;
  const paga = c.entry_status === "paid";
  const cancelada = c.entry_status === "cancelled";
  return (
    <>
      <p className="text-texto-secundario">
        {c.origin === "conta" ? "Conta da ficha" : "Conta ligada"}
        {quem ? `, ${quem}` : ""}
        {l?.due_date ? `, vence ${diaBr(l.due_date.toISOString())}` : ""}:{" "}
        {cancelada ? "cancelada" : paga ? "paga" : "em aberto"}
      </p>
      {vePagar && !cancelada && (
        <Link href={paga ? "/emporio/financeiro/pagar?aba=pagas" : "/emporio/financeiro/pagar"} className={LINK}>
          Ver no A pagar
        </Link>
      )}
      {c.origin === "conta" && paga && !c.can_undo && (
        <p className="text-texto-secundario">
          {estorna ? "Para desfazer, estorne o pagamento no A pagar." : "Para desfazer, peça ao Financeiro o estorno do pagamento."}
        </p>
      )}
      {soADele && !cancelada && !c.can_undo && !(c.origin === "conta" && paga) && (
        <p className="text-texto-secundario">Só quem lançou a conta desfaz, e antes de qualquer pagamento.</p>
      )}
    </>
  );
}

function Numero({ rotulo, valor, children }: { rotulo: string; valor: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-borda bg-superficie p-4">
      <dt className="text-sm text-texto-secundario">{rotulo}</dt>
      <dd className="mt-1 break-words text-2xl font-semibold tabular-nums text-texto">{valor}</dd>
      {children && <dd className="mt-1 text-xs text-texto-secundario">{children}</dd>}
    </div>
  );
}

/** A palavra (Sobra ou Prejuízo) diz o sinal: a cor não é o único aviso. */
function Margem({ rotulo, valor, vazio = "-" }: { rotulo: string; valor: number | null; vazio?: string }) {
  const negativa = valor !== null && valor < 0;
  return (
    <div
      className={`rounded-lg border p-4 ${
        negativa ? "border-perigo-tinta/30 bg-perigo-suave" : "border-borda bg-superficie"
      }`}
    >
      <dt className={`text-sm ${negativa ? "text-perigo-tinta" : "text-texto-secundario"}`}>{rotulo}</dt>
      <dd
        className={`mt-1 break-words text-2xl font-semibold tabular-nums ${
          negativa ? "text-perigo-tinta" : valor === null ? "text-texto-secundario" : "text-sucesso-tinta"
        }`}
      >
        {valor === null ? vazio : reaisBr(Math.abs(valor))}
      </dd>
      {valor !== null && (
        <dd className={`mt-1 text-xs ${negativa ? "text-perigo-tinta" : "text-texto-secundario"}`}>
          {negativa ? "Prejuízo" : "Sobra"}
        </dd>
      )}
    </div>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-texto-secundario">{rotulo}</dt>
      <dd className="tabular-nums text-texto">{valor}</dd>
    </div>
  );
}

function Item({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-texto-secundario">{rotulo}</dt>
      <dd className="break-words text-texto">{valor}</dd>
    </div>
  );
}
