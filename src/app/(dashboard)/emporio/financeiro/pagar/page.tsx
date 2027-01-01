import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { lerCaixaAction } from "@/lib/actions/emporio-caixa";
import { listarArvoreAction } from "@/lib/actions/emporio-centros-de-custo";
import { CentroFiltro } from "../../_components/centro-filtro";
import { EmpresaFiltro } from "../../_components/empresa-filtro";
import { lerEmpresaDaUrl, lojasDaEmpresaDaUrl } from "../../_components/empresa-da-url";
import {
  listarContasAPagarAction,
  listarDespesasFixasAction,
  listarRegrasVariaveisAction,
  resumoDoAPagarAction,
  TETO_DE_CONTAS_A_PAGAR,
} from "@/lib/actions/emporio-despesas";
import { reaisBr } from "@/lib/numero-br";
import { LIMITE_PADRAO_DE_CONTAS_A_PAGAR, doFornecedorOuPessoa, periodoDasContas, vencimentoDoPeriodo } from "@/lib/emporio/contas-por-loja";
import { NA_CARTEIRA } from "@/lib/emporio/cheque";
import { dataBr, hojeEmBrasilia } from "@/lib/emporio/datas";
import { hojeEmBrasilia as hojeDeBrasilia } from "@/lib/emporio/cartao";
import { periodoDaUrl } from "@/lib/emporio/periodo";
import { abaDoPagar, contasDasPrimeirasLinhas } from "@/lib/emporio/dinheiro-telas";
import { mesAtualEmBrasilia, textoDoMes } from "@/lib/emporio/mes";
import { normalizar } from "@/lib/emporio/vendeu-pagou";
import { EmptyState } from "@/components/ui/empty-state";
import { PagosLista } from "../../_components/pagos-lista";
import { PeriodoFiltro, enderecoComPeriodo } from "../../_components/periodo-filtro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { noRecorte, verDoPagar } from "../../_components/recorte";
import { ResumoFaixa } from "../../_components/resumo-faixa";
import { ContasAPagar } from "../../_components/contas-a-pagar";
import { ContasArquivadas } from "../../_components/contas-arquivadas";
import { ContaAvulsaForm } from "../../_components/conta-avulsa-form";
import { paraCaixasDaLoja, rotuloDaGaveta } from "../../_components/caixas-da-loja";
import { BotaoImprimirLista } from "../../_components/botao-imprimir-lista";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { AbasDaTela } from "../../_components/abas-da-tela";
import { DespesasFixasSecao } from "../../_components/despesas-fixas-secao";
import { VendeuPagouSecao } from "../../_components/vendeu-pagou-secao";
import { opcoesDeMes } from "../../_components/meses";

const CAMINHO = "/emporio/financeiro/pagar";

/** Financeiro, "A pagar": as contas, as despesas fixas e as regras do Vendeu, Pagou, em abas. */
export default async function FinanceiroPagarPage({
  searchParams,
}: {
  searchParams: Promise<{ loja?: string; ver?: string; de?: string; ate?: string; aba?: string; centro?: string; empresa?: string; quem?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { loja: lojaDaUrl = "", ver: verDaUrl, de: deDaUrl, ate: ateDaUrl, aba: abaDaUrl, centro: centroDaUrl = "", empresa: empresaDaUrl, quem: quemDaUrl } = await searchParams;
  const quem = (quemDaUrl ?? "").trim();
  const abaDaTela = abaDoPagar(abaDaUrl);
  // Sem `de` e `ate` válidos, o período é Este mês (o Pago abre nele).
  const periodo = periodoDaUrl({ de: deDaUrl, ate: ateDaUrl }, hojeDeBrasilia());
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, CAMINHO)) redirect("/emporio");
  // Q609: quem só lança conta (o Fiscal) não paga, não vê o caixa nem as abas de regra.
  const soLanca = !pode(papel, "dinheiro") && !pode(papel, "gestor_da_loja");
  const abaPermitida = soLanca && (abaDaTela === "fixas" || abaDaTela === "vendeu_pagou") ? "contas" : abaDaTela;
  // `?ver=pago` (links salvos, outras telas) abre a aba Pagas; dentro dela, o recorte é sempre o do Pago.
  const aba = abaPermitida === "contas" && verDaUrl === "pago" ? "pagas" : abaPermitida;
  const ver = aba === "pagas" ? "pago" : verDoPagar(verDaUrl);
  // O Financeiro paga só pela conta bancária: a gaveta é da loja.
  const podeGaveta = pode(papel, "gestor_da_loja");
  // Os critérios automáticos da despesa fixa são de quem vê todas as lojas (o servidor recusa os demais).
  const podeAutomatico = papel.lojas === null;

  const { lojas, loja: lojaDoTopo } = await lerLojaDoTopo(db, user, lojaDaUrl);
  const { empresas, empresa } = await lerEmpresaDaUrl(db, user, empresaDaUrl);
  const lojasDaEmpresa = await lojasDaEmpresaDaUrl(db, empresa);
  // Empresa e loja juntas valem como interseção: a loja do topo que é de outra empresa não vale (o servidor a recusaria).
  // Só a aba Contas recorta por empresa: nas outras a loja do topo vale como está.
  const lojaDeOutraEmpresa = (aba === "contas" || aba === "pagas") && !!(lojasDaEmpresa && lojaDoTopo && !lojasDaEmpresa.has(lojaDoTopo));
  const loja = lojaDeOutraEmpresa ? "" : lojaDoTopo;
  const filtroDeEmpresa = empresas.length > 1 && (
    <div className="space-y-2">
      <EmpresaFiltro empresas={empresas} empresa={empresa} caminho={CAMINHO} preservar={{ aba: abaDaUrl, de: deDaUrl, ate: ateDaUrl, ver: verDaUrl, centro: centroDaUrl || undefined, quem: quem || undefined }} />
      {lojaDeOutraEmpresa && (
        <p className="text-sm text-texto-secundario">
          A loja escolhida no topo é de outra empresa, então esta tela mostra a empresa inteira. Troque a loja no topo para filtrar de novo.
        </p>
      )}
    </div>
  );

  const hrefDaAba = (valor: string) => {
    const q = new URLSearchParams();
    if (valor !== "contas") q.set("aba", valor);
    if (empresa) q.set("empresa", empresa);
    // Como no A receber: trocar de aba mantém o período escolhido.
    if (deDaUrl) q.set("de", deDaUrl);
    if (ateDaUrl) q.set("ate", ateDaUrl);
    if (centroDaUrl) q.set("centro", centroDaUrl);
    // A busca "Fornecedor ou pessoa" vale em Contas e em Pagas.
    if (quem) q.set("quem", quem);
    const qs = q.toString();
    return qs ? `${CAMINHO}?${qs}` : CAMINHO;
  };
  const abas = (
    <AbasDaTela
      rotulo="Abas do A pagar"
      atual={aba}
      abas={[
        { valor: "contas", rotulo: "Contas", href: hrefDaAba("contas") },
        { valor: "pagas", rotulo: "Pagas", href: hrefDaAba("pagas") },
        ...(soLanca
          ? []
          : [
              { valor: "fixas", rotulo: "Despesas fixas", href: hrefDaAba("fixas") },
              { valor: "vendeu_pagou", rotulo: "Vendeu, Pagou", href: hrefDaAba("vendeu_pagou") },
            ]),
      ]}
    />
  );
  const cabecalho = (
    <CabecalhoDaTela
      titulo="A pagar"
      caminho={pode(papel, "dinheiro") ? [{ rotulo: "Financeiro", href: "/emporio/financeiro" }] : undefined}
      ajuda="Contas avulsas, das despesas fixas, do Vendeu, Pagou, dos fretes e das compras."
    >
      {soLanca ? "A conta que você lança nasce pendente: o pagamento é de quem cuida do dinheiro." : "Pagar tira o dinheiro do caixa do Empório."}
    </CabecalhoDaTela>
  );

  if (aba === "fixas") {
    const fixasRes = await listarDespesasFixasAction(db, user, { establishment_id: loja || undefined });
    const atual = mesAtualEmBrasilia();
    return (
      <div className="space-y-6">
        {cabecalho}
        {abas}
        <DespesasFixasSecao
          fixas={fixasRes.ok ? fixasRes.data : []}
          lojas={lojas}
          podeAutomatico={podeAutomatico}
          mesesDeInicio={opcoesDeMes(atual, 3, 11)}
          mesAtual={textoDoMes(atual)}
        />
      </div>
    );
  }

  if (aba === "vendeu_pagou") {
    const [regrasRes, produtosDb] = await Promise.all([
      listarRegrasVariaveisAction(db, user, { establishment_id: loja || undefined }),
      db.emporioProduct.findMany({
        where: NAO_E_MAQUINA,
        select: {
          id: true,
          archived_at: true,
          kind: true,
          product: { select: { name: true } },
          presentations: { where: { archived_at: null }, select: { id: true, name: true }, orderBy: { name: "asc" } },
        },
      }),
    ]);
    const todosProdutos = produtosDb.map((p) => ({
      id: p.id,
      name: p.product.name,
      presentations: p.presentations,
      arquivado: !!p.archived_at,
      deUso: p.kind === "uso_consumo",
    }));
    // Q713: o material sai só da escolha; os nomes são lidos de todos.
    const produtosAtivos = todosProdutos
      .filter((p) => !p.arquivado && !p.deUso)
      .map(({ arquivado: _a, deUso: _u, ...p }) => p);
    // Q292: os nomes de apresentação distintos (sem caixa, acento e espaço), com em quantos produtos aparecem.
    const grupos = new Map<string, { grafias: Map<string, number>; produtos: Set<string> }>();
    for (const p of produtosAtivos) {
      for (const a of p.presentations) {
        const chave = normalizar(a.name);
        if (!chave) continue;
        const g = grupos.get(chave) ?? { grafias: new Map<string, number>(), produtos: new Set<string>() };
        const grafia = a.name.trim();
        g.grafias.set(grafia, (g.grafias.get(grafia) ?? 0) + 1);
        g.produtos.add(p.id);
        grupos.set(chave, g);
      }
    }
    const nomesDeApresentacao = [...grupos.values()]
      .map((g) => ({
        nome: [...g.grafias.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"))[0][0],
        produtos: g.produtos.size,
      }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return (
      <div className="space-y-6">
        {cabecalho}
        {abas}
        <VendeuPagouSecao
          regras={regrasRes.ok ? regrasRes.data : []}
          lojas={lojas}
          produtos={produtosAtivos}
          nomesDeApresentacao={nomesDeApresentacao}
          nomeDoProduto={new Map(todosProdutos.map((p) => [p.id, p.name]))}
          nomeDaApresentacao={new Map(todosProdutos.flatMap((p) => p.presentations.map((a) => [a.id, a.name] as const)))}
        />
      </div>
    );
  }

  // C172: a visão Arquivadas (`?ver=arquivadas`) troca a lista de pendentes pela das contas arquivadas.
  const arquivadas = aba === "contas" && verDaUrl === "arquivadas";
  const hrefDeArquivadas = (valor: boolean) => {
    const q = new URLSearchParams();
    if (valor) q.set("ver", "arquivadas");
    if (lojaDaUrl) q.set("loja", lojaDaUrl);
    if (deDaUrl) q.set("de", deDaUrl);
    if (ateDaUrl) q.set("ate", ateDaUrl);
    if (empresa) q.set("empresa", empresa);
    if (centroDaUrl) q.set("centro", centroDaUrl);
    if (quem) q.set("quem", quem);
    const qs = q.toString();
    return qs ? `${CAMINHO}?${qs}` : CAMINHO;
  };
  // Q593: período de vencimento e recorte (`ver`) se combinam. Na aba Pagas a lista usa `de` e `ate` como data do pagamento, e os cartões, como vencimento.
  const periodoDosCartoes = arquivadas ? null : periodoDasContas({ de: deDaUrl, ate: ateDaUrl });
  const periodoDaLista = aba === "contas" ? periodoDosCartoes : null;
  const filtroDaLista = { establishment_id: loja || undefined, lojas: lojasDaEmpresa, cost_center_id: centroDaUrl || undefined };
  // Q649: sem busca, o corte conta linhas, então as pendentes são lidas até o teto. Arquivadas e outras abas leem 200.
  const buscando = aba === "contas" && !arquivadas && quem !== "";
  const lendoPendentes = aba === "contas" && !arquivadas;
  const limite = lendoPendentes ? TETO_DE_CONTAS_A_PAGAR : LIMITE_PADRAO_DE_CONTAS_A_PAGAR;
  const [contasRes, caixaRes, resumoRes, arvoreRes, semVencimentoRes] = await Promise.all([
    listarContasAPagarAction(db, user, {
      status: arquivadas ? "archived" : "pending",
      ...filtroDaLista,
      ...vencimentoDoPeriodo(periodoDaLista),
      limit: limite,
    }),
    soLanca ? null : lerCaixaAction(db, user),
    // Q592: os cartões passam pelos mesmos filtros da lista, menos o `ver`, que é o clique num deles.
    resumoDoAPagarAction(db, user, {
      ...filtroDaLista,
      de: periodo.de,
      ate: periodo.ate,
      due_from: periodoDosCartoes?.de,
      due_to: periodoDosCartoes?.ate,
      quem: quem || undefined,
    }),
    listarArvoreAction(db, user, { incluir_inativos: true }),
    // C21: em Pagas os cartões também recortam por vencimento, então o aviso vale lá.
    periodoDosCartoes ? listarContasAPagarAction(db, user, { status: "pending", ...filtroDaLista, sem_vencimento: true, limit: TETO_DE_CONTAS_A_PAGAR }) : null,
  ]);
  const semVencimento = semVencimentoRes?.ok ? doFornecedorOuPessoa(semVencimentoRes.data, quem).length : 0;
  // O filtro lista os subcentros de despesa (folhas), com o caminho; um id que não existe mais some do filtro.
  const arvore = arvoreRes.ok ? arvoreRes.data : [];
  const nomeDoCentro = new Map(arvore.map((c) => [c.id, c]));
  // O estoque de máquinas só recebe lançamento pela ficha: só aparece no filtro se já for o filtro da URL.
  const centrosDoFiltro = arvore
    .filter((c) => c.type === "despesa" && c.is_leaf && c.parent_id !== null)
    .filter((c) => c.system_key !== "estoque_maquinas_usadas" || c.id === centroDaUrl)
    .map((c) => {
      const nomes: string[] = [];
      for (let a: typeof c | undefined = c, i = 0; a && i < 20; i += 1) {
        nomes.unshift(a.name);
        a = a.parent_id ? nomeDoCentro.get(a.parent_id) : undefined;
      }
      return { id: c.id, rotulo: `${c.code_label ?? c.code} ${nomes.join(" > ")}${c.active ? "" : " (inativo)"}` };
    });
  const hojeIso = hojeEmBrasilia();
  const todasAsContas = contasRes.ok ? contasRes.data : [];
  const doRecorte = ver && ver !== "pago" ? todasAsContas.filter((c) => noRecorte(ver, hojeIso, c.due_date)) : todasAsContas;
  const corte = buscando ? null : contasDasPrimeirasLinhas(doRecorte, LIMITE_PADRAO_DE_CONTAS_A_PAGAR);
  const contas = corte ? corte.contas : doFornecedorOuPessoa(doRecorte, quem);
  // Q599: o Editar só da avulsa pura, e só para quem muda algum campo. O servidor confere de novo.
  const financeiro = pode(papel, "dinheiro");
  const edicao = Object.fromEntries(
    contas.flatMap((c) => {
      // Q609: o Fiscal edita a avulsa que ele lançou e que ainda não tem pagamento, nos cinco campos.
      const daLoja = soLanca
        ? c.created_by_user_id === user.id && c.status === "pending" && c.paid_amount === 0
        : financeiro || pode(papel, "gestor_da_loja", c.establishment_id ?? undefined);
      if (!c.pure_manual || !daLoja) return [];
      const resto = financeiro || soLanca;
      return [[c.entry_id, { descricao: daLoja, valor: daLoja, vencimento: resto, subcentro: resto, destinatario: resto }]];
    }),
  );
  // O que a busca não pode perder (nem os outros filtros perdê-la).
  const filtrosDaBusca = { loja: lojaDaUrl || undefined, empresa: empresa || undefined, centro: centroDaUrl || undefined, de: deDaUrl, ate: ateDaUrl, ver: ver ?? undefined };
  const caixa = caixaRes?.ok ? caixaRes.data : { drawers: [], accounts: [], checks: [] };
  // Para pagar com cheque: os da carteira (recebido ou reapresentado) já completos. Quem decide "completo" é o servidor (`incomplete`).
  const chequesParaRepasse = caixa.checks
    .filter((c) => NA_CARTEIRA.includes(c.status) && !c.incomplete)
    .map((c) => ({
      id: c.id,
      number: c.number,
      bank: c.bank,
      holder_name: c.holder_name,
      amount: c.amount,
      good_for: c.good_for,
      customer_name: c.customer_name,
    }));
  const caixasDaLoja = podeGaveta ? paraCaixasDaLoja(caixa.drawers.flatMap((d) => d.registers)) : [];
  const origens = [
    ...(podeGaveta
      ? caixa.drawers.map((d) => ({ valor: `loja:${d.establishment_id}`, rotulo: rotuloDaGaveta(d.name, d.balance) }))
      : []),
    ...caixa.accounts.map((a) => ({ valor: `conta:${a.bank_account_id}`, rotulo: `Conta: ${a.name} (${reaisBr(a.balance)})` })),
  ];

  // Q586: o saldo da gerência só vem (não nulo) nas lojas de que a pessoa é gestora, e a loja arquivada nem vem.
  const gerencias = caixa.drawers.flatMap((d) =>
    d.manager_balance === null ? [] : [{ lojaId: d.establishment_id, nome: d.name, saldo: d.manager_balance }],
  );

  // Q526: a folha A4 relê com a mesma loja, empresa, centro, recorte e período da tela.
  const paramsDaFolha = new URLSearchParams({ loja });
  if (empresa) paramsDaFolha.set("empresa", empresa);
  if (centroDaUrl) paramsDaFolha.set("centro", centroDaUrl);
  if (quem) paramsDaFolha.set("quem", quem);
  if (aba === "pagas") {
    paramsDaFolha.set("aba", "pagas");
    paramsDaFolha.set("de", periodo.de);
    paramsDaFolha.set("ate", periodo.ate);
  } else {
    if (ver) paramsDaFolha.set("ver", ver);
    if (periodoDaLista) {
      paramsDaFolha.set("de", periodoDaLista.de);
      paramsDaFolha.set("ate", periodoDaLista.ate);
    }
  }
  const hrefDaFolha = `/emporio/imprimir/relatorio/contas-a-pagar?${paramsDaFolha.toString()}`;
  const botaoImprimir = <BotaoImprimirLista href={hrefDaFolha} />;

  // Os pagamentos que vieram de lançamento direto (a view traz `direct`): selo e Estornar próprios.
  const pagosDiretos =
    ver === "pago" && resumoRes.ok
      ? [...new Set(resumoRes.data.paid_items.filter((i) => i.direct).map((i) => i.entry_id))]
      : [];

  return (
    <div className="space-y-6">
      {cabecalho}
      {abas}
      {filtroDeEmpresa}
      {resumoRes.ok && !arquivadas && (
        <ResumoFaixa
          ativo={ver}
          caminho={CAMINHO}
          // Só o período que está na URL: o padrão (Este mês) gravado no link filtraria a lista no "Ver tudo".
          params={{ ...periodoDasContas({ de: deDaUrl, ate: ateDaUrl }), loja: lojaDaUrl || undefined, centro: centroDaUrl || undefined, empresa: empresa || undefined, quem: quem || undefined }}
          cartoes={[
            { chave: "vencida", rotulo: "Vencida", ...resumoRes.data.summary.overdue, alerta: true },
            { chave: "hoje", rotulo: "Vence hoje", ...resumoRes.data.summary.due_today },
            {
              chave: "a_vencer",
              rotulo: "A vencer",
              total: resumoRes.data.summary.upcoming.total,
              count: resumoRes.data.summary.upcoming.count,
              // Q594: com período, a conta sem vencimento está fora, e a nota some.
              nota:
                !periodoDosCartoes && resumoRes.data.summary.upcoming.undated_count > 0
                  ? `${resumoRes.data.summary.upcoming.undated_count} sem vencimento`
                  : undefined,
            },
            {
              chave: "pago",
              aba: "pagas",
              rotulo: "Pago no período",
              total: resumoRes.data.summary.paid.total,
              count: resumoRes.data.summary.paid.count,
              nota:
                [
                  resumoRes.data.summary.paid.expected_pct === null ? null : `${resumoRes.data.summary.paid.expected_pct}% do previsto`,
                  resumoRes.data.summary.paid.direct.count > 0
                    ? `fora ${reaisBr(resumoRes.data.summary.paid.direct.total)} em lançamento direto`
                    : null,
                ]
                  .filter(Boolean)
                  .join(", ") || undefined,
            },
          ]}
        />
      )}
      {!arquivadas && (
        <PeriodoFiltro
          caminho={CAMINHO}
          de={aba === "pagas" ? periodo.de : (periodoDaLista?.de ?? "")}
          ate={aba === "pagas" ? periodo.ate : (periodoDaLista?.ate ?? "")}
          rotuloVazio={aba === "pagas" ? undefined : "Todas"}
          extras={{ aba: aba === "pagas" ? "pagas" : undefined, ver: aba === "pagas" ? undefined : (ver ?? undefined), loja: lojaDaUrl || undefined, centro: centroDaUrl || undefined, empresa: empresa || undefined, quem: quem || undefined }}
        />
      )}
      {centrosDoFiltro.length > 0 && <CentroFiltro centros={centrosDoFiltro} centro={centroDaUrl} />}
      {!arquivadas && aba === "contas" && (
        <form method="get" action={CAMINHO} className="grid gap-3 sm:max-w-xl sm:grid-cols-[1fr_auto_auto] sm:items-end">
          {Object.entries(filtrosDaBusca).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
          <div className="space-y-1">
            <Label htmlFor="busca-quem-a-pagar">Fornecedor ou pessoa</Label>
            {/* A `key` esvazia o campo no Limpar, que navega sem recarregar. */}
            <Input key={quem} id="busca-quem-a-pagar" type="search" name="quem" defaultValue={quem} placeholder="Nome de quem vai receber" />
          </div>
          <Button type="submit" variant="outline">
            Buscar
          </Button>
          {quem && (
            <Link
              href={enderecoComPeriodo(CAMINHO, filtrosDaBusca, "", "")}
              className="inline-flex min-h-11 items-center text-sm text-texto-marca hover:underline sm:min-h-9"
            >
              Limpar
            </Link>
          )}
        </form>
      )}
      {semVencimento > 0 && (
        <p className="text-sm text-texto-secundario">
          {aba === "pagas"
            ? semVencimento === 1
              ? `1 conta sem vencimento ficou fora do "A vencer" deste período.`
              : `${semVencimento} contas sem vencimento ficaram fora do "A vencer" deste período.`
            : semVencimento === 1
              ? "1 conta sem vencimento ficou fora deste período."
              : `${semVencimento} contas sem vencimento ficaram fora deste período.`}
        </p>
      )}

      {!arquivadas && aba !== "pagas" && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Contas a pagar</h2>
          <div className="flex flex-wrap items-center gap-3">
            {pode(papel, "dinheiro") && (
              <Link href={hrefDeArquivadas(true)} className="text-sm font-medium text-texto-marca hover:underline">
                Arquivadas
              </Link>
            )}
            {botaoImprimir}
            <ContaAvulsaForm key={loja} lojaInicial={loja} lojas={lojas} origens={origens} caixas={caixasDaLoja} usuarioId={user.id} hoje={hojeIso} podeLancarCompra={pode(papel, "chave:lancar_compra") || pode(papel, "entrada_fiscal")} podePagarNoAto={!soLanca} />
          </div>
        </div>
      )}

      {arquivadas ? (
        contasRes.ok ? (
          <ContasArquivadas
            lado="pagar"
            podeVoltar={pode(papel, "dinheiro")}
            hrefDaLista={hrefDeArquivadas(false)}
            linhas={contasRes.data.map((c) => ({
              entry_id: c.entry_id,
              conta: c.name,
              detalhe: c.establishment_name,
              valor: c.amount,
              vencimento: c.due_date,
              arquivada_em: c.archived_at,
              motivo: c.archive_reason,
            }))}
          />
        ) : (
          <EmptyState titulo="Não foi possível ler as contas arquivadas">{contasRes.message}</EmptyState>
        )
      ) : ver === "pago" ? (
        resumoRes.ok ? (
          <div className="space-y-3">
            <div className="flex justify-end">{botaoImprimir}</div>
          <PagosLista
            porLoja={loja === ""}
            itens={resumoRes.data.paid_items}
            periodo={`De ${dataBr(periodo.de)} a ${dataBr(periodo.ate)}.`}
            diretos={pagosDiretos}
            podeEstornarDireto={pode(papel, "dinheiro")}
            caminho={CAMINHO}
            preservar={{ aba: "pagas", de: deDaUrl, ate: ateDaUrl, loja: lojaDaUrl || undefined, centro: centroDaUrl || undefined, empresa: empresa || undefined }}
            quem={quem}
            totalFiltrado={resumoRes.data.paid_filtered_total}
          />
          </div>
        ) : (
          <EmptyState titulo="Não foi possível ler os pagamentos">{resumoRes.message}</EmptyState>
        )
      ) : !contasRes.ok ? (
        <EmptyState titulo="Não foi possível ler as contas">{contasRes.message}</EmptyState>
      ) : contas.length === 0 && buscando ? (
        <EmptyState titulo="Nada em aberto para essa busca">
          Nenhuma conta {periodoDaLista || ver ? "deste filtro " : ""}tem fornecedor ou pessoa com esse nome. Confira a grafia ou use Limpar para voltar.
        </EmptyState>
      ) : contas.length === 0 ? (
        <EmptyState titulo={ver ? "Nenhuma conta neste recorte" : periodoDaLista ? "Nenhuma conta vence neste período" : "Nenhuma conta a pagar"}>
          {periodoDaLista
            ? ver
              ? `Nenhuma conta deste recorte vence de ${dataBr(periodoDaLista.de)} a ${dataBr(periodoDaLista.ate)}. Use Ver tudo ou Todas para voltar.`
              : `Nenhuma conta pendente vence de ${dataBr(periodoDaLista.de)} a ${dataBr(periodoDaLista.ate)}. Use Todas para voltar a ver todas.`
            : ver
              ? "Nenhuma conta pendente tem esse vencimento. Use Ver tudo para voltar."
              : "As contas avulsas, das despesas fixas, do Vendeu, Pagou, dos fretes e das compras aparecem aqui até serem pagas."}
        </EmptyState>
      ) : (
        <>
        {buscando && (
          <p className="text-sm font-medium text-texto">
            Total em aberto no filtro: {reaisBr(contas.reduce((s, c) => s + Math.round(c.open_amount * 100), 0) / 100)}
          </p>
        )}
        <ContasAPagar
          contas={contas}
          edicao={edicao}
          folha={hrefDaFolha}
          porLoja={loja === ""}
          cortada={todasAsContas.length >= limite || !!corte?.cortada}
          limite={corte?.cortada ? LIMITE_PADRAO_DE_CONTAS_A_PAGAR : limite}
          unidadeDoCorte={corte?.cortada ? "linhas" : "contas"}
          origens={origens}
          hoje={hojeIso}
          caixas={caixasDaLoja}
          usuarioId={user.id}
          podeGaveta={podeGaveta}
          podePagar={!soLanca}
          podeCorrigir={!soLanca}
          // Arquivar do Fiscal: as mesmas contas em que ele edita.
          arquivaveis={soLanca ? Object.keys(edicao) : []}
          cheques={chequesParaRepasse}
          gerencias={gerencias}
          podeAdiarECancelar={pode(papel, "dinheiro")}
          podeReclassificar={pode(papel, "dinheiro")}
          podeTransportadora={pode(papel, "conta")}
          podePrever={pode(papel, "gestor_da_loja") || pode(papel, "dinheiro")}
        />
        </>
      )}
    </div>
  );
}
