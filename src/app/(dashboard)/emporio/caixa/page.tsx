import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode, soOProprioTurno } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { listarContasAction, lerCaixaAction, listarBoletosAction, transferenciaEhEntreEmpresas } from "@/lib/actions/emporio-caixa";
import { listarEntregasAction, listarTurnosAction, type EntregaView } from "@/lib/actions/emporio-turno";
import { lerConfiguracoesAction } from "@/lib/actions/emporio-configuracoes";
import { LojaFiltro } from "../_components/loja-filtro";
import { DesfazerSangriaBotao } from "../_components/desfazer-sangria-botao";
import { estadoDaParcela } from "@/lib/actions/emporio-conferencia-cartao";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { CaixaPosicoes, periodoDaUrl, type FiltrosDaPosicao } from "../_components/caixa-posicoes";
import { EmpresaFiltro } from "../_components/empresa-filtro";
import { DisponibilidadesSecao } from "../_components/disponibilidades-secao";
import { LimitesBancarios } from "../_components/limites-bancarios";
import { TransferenciasLista } from "../_components/transferencias-lista";
import { PeriodoFiltro } from "../_components/periodo-filtro";
import { hojeEmBrasilia as hojeEmBrasiliaTexto } from "@/lib/emporio/datas";
import { listarLimitesAction } from "@/lib/actions/emporio-limites";
import { listarTransferenciasAction } from "@/lib/actions/emporio-caixa";
import { listarEstabelecimentosAction } from "@/lib/actions/emporio-catalogo";
import { SeloDoEstado } from "../_components/selo-do-estado";
import { reaisBr } from "@/lib/numero-br";
import { formatarDocumento } from "@/lib/contatos/cadastro";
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
import { NomeDoCliente, VendaLink } from "../_components/amarras";
import { idDoClientePadrao } from "../_components/cliente-padrao";
import { ContaForm } from "../_components/conta-form";
import { lerEmpresaDaUrl } from "../_components/empresa-da-url";
import { ContaArquivarBotao } from "../_components/conta-arquivar-botao";
import { PixLojaForm } from "../_components/pix-loja-form";
import { SaldoInicialForm } from "../_components/saldo-inicial-form";
import { ChequeAcoes } from "../_components/cheque-acoes";
import { SituacaoDoCheque } from "../_components/cheque-situacao";
import { BoletosLista } from "../_components/boletos-lista";
import { ConferirGavetaForm } from "../_components/conferir-gaveta-form";
import { AbrirTurnoForm } from "../_components/abrir-turno-form";
import { SangriaForm } from "../_components/sangria-form";
import { EncerrarTurnoForm } from "../_components/encerrar-turno-form";
import { Paginacao, paginaDaUrl } from "../_components/paginacao";
import { PaginacaoDaUrl } from "../_components/paginacao-da-url";
import { lerPaginacaoDaUrl } from "../_components/paginacao-opcoes";
import { ConfirmarEntregaForm } from "../_components/confirmar-entrega-form";
import { TransferirCaixaForm, type LojaDaTarifa, type PontaOpcao } from "../_components/transferir-caixa-form";
import { ORIGEM_CAIXA_ROTULO } from "../_components/venda-rotulos";
import { AbasDaTela } from "../_components/abas-da-tela";
import { abaDoCaixa, abasDoCaixa, enderecoDoCaixa, lojaDoCaixa, ROTULO_DA_ABA_DO_CAIXA } from "@/lib/emporio/dinheiro-telas";

/** Data de calendário "AAAA-MM-DD" como "DD/MM/AAAA", sem passar por fuso. */
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});

const HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", timeStyle: "short" });

const POR_PAGINA_CAIXA = 20;

/** Q695, Q703: a desfeita vence; "Entrou na hora" é a que ninguém precisou conferir. */
function seloDaSangria(e: EntregaView): { rotulo: string; variante: "green" | "amber" | "gray" } {
  if (e.status === "undone") return { rotulo: "Desfeita", variante: "gray" };
  if (e.status === "pending") return { rotulo: "Aguardando", variante: "amber" };
  return { rotulo: e.auto_confirmed ? "Entrou na hora" : "Confirmada", variante: "green" };
}

export default async function CaixaPage({
  searchParams,
}: {
  searchParams: Promise<
    {
      aba?: string;
      pagina_ent?: string;
      pagina_mov?: string;
      ordem_mov?: string;
      por_pagina_mov?: string;
    } & FiltrosDaPosicao
  >;
}) {
  const user = await requireFeaturePage("emporio");
  const q = await searchParams;
  // Links antigos e favoritos: o extrato mora em página própria, com os mesmos parâmetros.
  const lugaresDaUrl = (Array.isArray(q.lugares) ? q.lugares.join(",") : q.lugares) ?? "";
  if (q.lugar || q.conta || lugaresDaUrl) {
    const p = new URLSearchParams();
    for (const k of ["empresa", "loja", "lugar", "conta", "de", "ate", "carimbo"] as const) if (q[k]) p.set(k, q[k] as string);
    if (lugaresDaUrl) p.set("lugares", lugaresDaUrl);
    redirect(`/emporio/caixa/extrato?${p.toString()}`);
  }
  const { pagina_ent: paginaEntDaUrl, pagina_mov: paginaMovDaUrl, ordem_mov: ordemMovDaUrl, por_pagina_mov: porPaginaMovDaUrl } = q;
  const paginaEnt = paginaDaUrl(paginaEntDaUrl);
  const paginaMov = paginaDaUrl(paginaMovDaUrl);
  // Valor inválido na URL cai no padrão (mais recentes primeiro, 20 por página).
  const { ordem: ordemMov, porPagina: porPaginaMov } = lerPaginacaoDaUrl({ ordem: ordemMovDaUrl, por_pagina: porPaginaMovDaUrl });
  const db = await getTenantDb();
  // F6b: cada botão decide pelo papel do Empório, a mesma regra que o servidor aplica.
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/caixa")) redirect("/emporio");
  const ehConta = pode(papel, "conta");
  const ehGestor = pode(papel, "gestor_da_loja");
  const podeEscrever = pode(papel, "vendedor_da_loja");
  // O Financeiro (ação `dinheiro`) cuida da conta Pix e da taxa de cartão de todas as lojas, como as actions já aceitam.
  const ehDinheiro = pode(papel, "dinheiro");
  const veContas = ehGestor || ehDinheiro;
  // Entre empresas: do dono e do financeiro (a mesma regra do servidor); a entrada só aparece com mais de uma empresa.
  const ehEntreEmpresas = pode(papel, "entre_empresas");
  // Cadastrar conta bancária, informar o saldo inicial e arquivar: do dono da conta ou do Financeiro.
  const mexeNaConta = ehConta || ehDinheiro;

  // A empresa da URL só vale se a conta a tem. Ela vai ao servidor (`company_id`) em toda leitura de dinheiro desta tela.
  const { empresas: empresasAtivas, empresa } = mexeNaConta
    ? await lerEmpresaDaUrl(db, user, q.empresa)
    : { empresas: [], empresa: "" };
  const companyId = empresa || undefined;

  // Q697: a página inteira abre numa loja. Arquivadas não vêm, e a empresa da URL corta as outras.
  const [estabelecimentosRes, configuracoesRes] = await Promise.all([
    listarEstabelecimentosAction(db, user),
    lerConfiguracoesAction(db, user),
  ]);
  const estabelecimentos = estabelecimentosRes.ok ? estabelecimentosRes.data : [];
  const lojasDaPagina = estabelecimentos.filter((l) => !empresa || l.company_id === empresa);
  const loja = lojaDoCaixa(q.loja, lojasDaPagina, configuracoesRes.ok ? configuracoesRes.data.main_establishment_id : null);
  const lojaId = loja || undefined;

  const [caixaRes, contasRes, contasDaLojaRes, contasDoBanco, implantados, comTurno, entregasRes, entregasDaRedeRes, turnosRes, padraoId] = await Promise.all([
    lerCaixaAction(db, user, { mov_page: paginaMov, mov_per_page: porPaginaMov, mov_order: ordemMov, company_id: companyId, establishment_id: lojaId }),
    veContas ? listarContasAction(db, user, { incluir_arquivadas: true, company_id: companyId }) : Promise.resolve(null),
    // Q698: as contas que a loja escolhida mostra. A lista inteira segue servindo a transferência e o PIX.
    veContas && lojaId ? listarContasAction(db, user, { incluir_arquivadas: true, company_id: companyId, establishment_id: lojaId }) : Promise.resolve(null),
    // Depositar cheque é do Vendedor com a chave, que não lista contas
    // pela action (é do Gestor para cima): aqui só id e nome, para escolher o destino.
    db.bankAccount.findMany({
      where: { archived_at: null },
      select: { id: true, name: true, company_id: true },
      orderBy: { name: "asc" },
    }),
    db.cashMovement.findMany({
      where: { origin: "implantacao" },
      select: { bank_account_id: true, cash_register_id: true, manager_establishment_id: true },
    }),
    // O saldo inicial de um caixa só vale antes do primeiro turno: quem já teve turno não o recebe.
    ehGestor ? db.cashSession.findMany({ select: { cash_register_id: true }, distinct: ["cash_register_id"] }) : Promise.resolve([]),
    ehGestor || ehDinheiro ? listarEntregasAction(db, user, { status: "pending", page: paginaEnt, per_page: POR_PAGINA_CAIXA, company_id: companyId, establishment_id: lojaId }) : Promise.resolve(null),
    // Só o total: o que espera em outras lojas não pode sumir com a loja escolhida.
    (ehGestor || ehDinheiro) && lojaId ? listarEntregasAction(db, user, { status: "pending", company_id: companyId }) : Promise.resolve(null),
    // As sangrias de cada turno aberto, para a lista com o "Desfazer" (Q703).
    listarTurnosAction(db, user, { status: "open", establishment_id: lojaId }),
    idDoClientePadrao(db),
  ]);
  const caixa = caixaRes.ok
    ? caixaRes.data
    : { drawers: [], accounts: [], card_receivables: [], checks: [], movements: [], movimentos_total: 0, movimentos_page: 1, movimentos_per_page: 100 };
  // O movimento de uma transferência entre empresas não é "entre caixas": uma leitura só das transferências desta página.
  const idsDeTransferencia = [...new Set(caixa.movements.flatMap((m) => (m.origin === "transferencia" && m.cash_transfer_id ? [m.cash_transfer_id] : [])))];
  const transferenciasDaPagina = idsDeTransferencia.length
    ? await db.cashTransfer.findMany({ where: { id: { in: idsDeTransferencia } }, select: { id: true, from_bank_account_id: true, to_bank_account_id: true } })
    : [];
  const entreEmpresasIds = new Set<string>();
  for (const t of transferenciasDaPagina) if (await transferenciaEhEntreEmpresas(db, t)) entreEmpresasIds.add(t.id);
  const hojeDoCartao = hojeEmBrasilia();
  const aReceberDaConta = new Map(caixa.accounts.map((a) => [a.bank_account_id, a.to_receive]));
  const totalAReceber = caixa.card_receivables.reduce((s, p) => s + Math.round(p.effective_net * 100), 0) / 100;
  const nomeDaLojaCheque = (id: string) => caixa.drawers.find((d) => d.establishment_id === id)?.name ?? "Loja";

  const todasAsContas = contasRes && contasRes.ok ? contasRes.data : [];
  const todasAsContasAtivas = todasAsContas.filter((c) => !c.archived_at);
  // O que a tela mostra: com loja, só as contas que valem para ela.
  const contas = lojaId ? (contasDaLojaRes && contasDaLojaRes.ok ? contasDaLojaRes.data : []) : todasAsContas;
  const contasAtivas = contas.filter((c) => !c.archived_at);
  // Leitura que falhou não é lista vazia: sem isto a tela mostraria totais sem conta como certos.
  const falhaNasContas = veContas && !(lojaId ? contasDaLojaRes?.ok : contasRes?.ok);

  // A gaveta não transfere mais: o lugar da loja é a gerência (só o Gestor dela enxerga o saldo).
  const origens: PontaOpcao[] = [
    ...caixa.drawers
      .filter((d) => d.manager_balance !== null && pode(papel, "gestor_da_loja", d.establishment_id))
      .map((d) => ({
        valor: `gerencia:${d.establishment_id}`,
        rotulo: `Com a gerência: ${d.name} (${reaisBr(d.manager_balance ?? 0)})`,
      })),
    // O formulário de transferir não é filtrado pela loja (Q697): dá para levar de uma loja a outra.
    ...(ehConta
      ? todasAsContasAtivas.map((c) => ({ valor: `conta:${c.id}`, rotulo: `Conta: ${c.name} (${reaisBr(c.balance)})` }))
      : []),
  ];
  const destinos: PontaOpcao[] = [
    ...caixa.drawers
      .filter((d) => d.manager_balance !== null)
      .map((d) => ({ valor: `gerencia:${d.establishment_id}`, rotulo: `Com a gerência: ${d.name}` })),
    // C30: o filtro da empresa vale só aqui; o depósito de cheque usa a mesma leitura e vê todas.
    ...contasDoBanco
      .filter((c) => !empresa || c.company_id === null || c.company_id === empresa)
      .map((c) => ({ valor: `conta:${c.id}`, rotulo: `Conta: ${c.name}` })),
  ];

  // Tarifa da transferência: a loja que leva a despesa é uma da empresa da conta de origem (só se escolhe com mais de uma).
  const lojasDaTarifa: Record<string, LojaDaTarifa[]> = {};
  if (ehConta) {
    for (const c of todasAsContasAtivas) {
      lojasDaTarifa[c.id] = estabelecimentos
        .filter((l) => c.company_id && l.company_id === c.company_id)
        .map((l) => ({ id: l.id, name: l.name }));
    }
  }

  // A aba aberta: a da URL se o papel a vê; senão, Contas para quem cuida do dinheiro e Gavetas para os outros.
  const transfere = (podeEscrever && origens.length > 0) || ehGestor || ehDinheiro;
  // Q628: quem só opera o próprio turno fica sem Contas e Transferências.
  const soProprio = soOProprioTurno(papel);
  const visiveis = abasDoCaixa(soProprio ? { veContas: false, transfere: false } : { veContas, transfere });
  const aba = abaDoCaixa(q.aba, visiveis, ehDinheiro);

  // Só a aba que usa a leitura a faz.
  const boletosRes = aba === "receber" ? await listarBoletosAction(db, user, { status: "aberto", company_id: companyId, establishment_id: lojaId }) : null;

  // Limites bancários: do Dono e do Gerente geral, como o cadastro da conta.
  const limitesDasContas = ehConta && aba === "contas"
    ? await Promise.all(
        contasAtivas.map(async (c) => {
          const r = await listarLimitesAction(db, user, c.id);
          return { id: c.id, name: c.name, limites: r.ok ? r.data : [] };
        }),
      )
    : [];

  // As transferências do período (o mesmo `de` e `ate` do extrato), da empresa escolhida.
  const periodo = periodoDaUrl(q, hojeEmBrasiliaTexto());
  const transferenciasRes =
    aba === "transferencias" && (ehGestor || ehDinheiro)
      ? await listarTransferenciasAction(db, user, {
          de: new Date(`${periodo.de}T00:00:00Z`),
          ate: new Date(`${periodo.ate}T00:00:00Z`),
          company_id: empresa || undefined,
          establishment_id: lojaId,
        })
      : null;

  const caixaComSaldoInicial = new Set(implantados.flatMap((m) => (m.cash_register_id ? [m.cash_register_id] : [])));
  const gerenciaComSaldoInicial = new Set(implantados.flatMap((m) => (m.manager_establishment_id ? [m.manager_establishment_id] : [])));
  const caixaComTurno = new Set(comTurno.map((s) => s.cash_register_id));
  // Cada lista tem o próprio parâmetro: mudar a página de uma preserva a da outra.
  const hrefDoCaixa = (ent: number, mov: number) => {
    const p = new URLSearchParams({ aba });
    if (ent > 1) p.set("pagina_ent", String(ent));
    if (mov > 1) p.set("pagina_mov", String(mov));
    if (ordemMov !== "desc") p.set("ordem_mov", ordemMov);
    if (porPaginaMov !== POR_PAGINA_CAIXA) p.set("por_pagina_mov", String(porPaginaMov));
    for (const k of ["empresa", "loja", "de", "ate"] as const) if (q[k]) p.set(k, q[k] as string);
    const texto = p.toString();
    return `/emporio/caixa?${texto}`;
  };
  const aguardando = entregasRes && entregasRes.ok ? entregasRes.data.total : 0;
  const extrasDaAba = {
    empresa: empresa || undefined,
    de: q.de,
    ate: q.ate,
    ordem_mov: ordemMov !== "desc" ? ordemMov : undefined,
    por_pagina_mov: porPaginaMov !== POR_PAGINA_CAIXA ? String(porPaginaMov) : undefined,
  };
  // A loja vai como está na URL ("todas" inclusive), nunca a resolvida.
  const hrefDaAba = (valor: (typeof visiveis)[number]) => enderecoDoCaixa(valor, extrasDaAba, q.loja);
  // D10: com loja, a aba Movimentos deixa de fora as contas que valem para mais de uma.
  const haContaDeVariasLojas =
    Boolean(lojaId) && veContas && !soProprio && contasAtivas.some((c) => c.all_stores || c.stores.length > 1);
  const entregasDaRede = entregasDaRedeRes && entregasDaRedeRes.ok ? entregasDaRedeRes.data.total : 0;
  const emOutrasLojas = lojaId ? Math.max(0, entregasDaRede - aguardando) : 0;
  const sangriasDoTurno = new Map(
    (turnosRes.ok ? turnosRes.data : []).map((t) => [t.id, t.handovers.filter((h) => h.kind === "sangria")] as const),
  );
  const cartoes = loja ? caixa.drawers.filter((d) => d.establishment_id === loja) : caixa.drawers;
  // A action já filtra pelas lojas em que o ator é gestor (no `where`, antes da paginação).
  const entregas = entregasRes && entregasRes.ok ? entregasRes.data.linhas : [];
  const contaComSaldoInicial = new Set(implantados.flatMap((m) => (m.bank_account_id ? [m.bank_account_id] : [])));
  const nomeDaLoja = new Map(caixa.drawers.map((d) => [d.establishment_id, d.name]));
  const nomeDoCaixa = new Map(caixa.drawers.flatMap((d) => d.registers.map((r) => [r.id, `${r.nome}, ${d.name}`] as const)));
  const nomeDaConta = new Map(todasAsContas.map((c) => [c.id, c.name]));
  const lojasDoPixDaConta = caixa.drawers.map((d) => ({ id: d.establishment_id, name: d.name }));
  const lojasDasContas = estabelecimentos.map((l) => ({ id: l.id, name: l.name, company_id: l.company_id }));
  const contaPixDaLoja = (id: string) => todasAsContas.find((c) => c.pix_establishment_ids.includes(id)) ?? null;

  return (
    <div className="space-y-8">
      <CabecalhoDaTela
        titulo="Caixa"
        ajuda="O saldo é sempre a soma dos movimentos: dinheiro em cada caixa, com a gerência de cada loja e PIX nas contas."
        acoes={
          ehEntreEmpresas && empresasAtivas.length > 1 ? (
            <Button asChild variant="outline">
              <Link href={`/emporio/caixa/entre-empresas${q.loja ? `?loja=${encodeURIComponent(q.loja)}` : ""}`}>Entre empresas</Link>
            </Button>
          ) : undefined
        }
      />

      {ehDinheiro && empresasAtivas.length > 1 && (
        <div className="space-y-1">
          {/* Loja é da empresa: trocar de empresa volta à loja padrão, salvo "todas". */}
          <EmpresaFiltro empresas={empresasAtivas} empresa={empresa} caminho="/emporio/caixa" preservar={{ aba, de: q.de, ate: q.ate, loja: q.loja === "todas" ? "todas" : undefined }} />
          <p className="text-xs text-texto-secundario">
            A empresa recorta tudo o que é dinheiro nesta tela: saldos, extrato, disponibilidades, caixas das lojas, contas, cartões, cheques, boletos, entregas, movimentos, transferências e os destinos do formulário de transferir.
          </p>
        </div>
      )}

      {lojasDaPagina.length > 0 && (
        <LojaFiltro
          lojas={lojasDaPagina.map((l) => ({ id: l.id, name: l.name }))}
          loja={loja}
          caminho="/emporio/caixa"
          valorDeTodas="todas"
          preservar={{
            aba,
            empresa: empresa || undefined,
            de: q.de,
            ate: q.ate,
            ordem_mov: ordemMov !== "desc" ? ordemMov : undefined,
            por_pagina_mov: porPaginaMov !== POR_PAGINA_CAIXA ? String(porPaginaMov) : undefined,
          }}
        />
      )}

      {/* Em todas as abas: Dono e Financeiro abrem em Contas e não veriam o que espera em outra loja. */}
      {emOutrasLojas > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-texto">
          <span>Há {emOutrasLojas} entrega(s) aguardando em outras lojas.</span>
          <Link
            href={enderecoDoCaixa("gavetas", { empresa: empresa || undefined, de: q.de, ate: q.ate }, "todas")}
            className="font-medium text-texto-marca hover:underline"
          >
            Ver todas as lojas
          </Link>
        </p>
      )}

      <AbasDaTela
        rotulo="Abas do Caixa"
        atual={aba}
        abas={visiveis.map((v) => ({
          valor: v,
          rotulo: v === "gavetas" && aguardando > 0 ? `${ROTULO_DA_ABA_DO_CAIXA[v]} (${aguardando} aguardando)` : ROTULO_DA_ABA_DO_CAIXA[v],
          href: hrefDaAba(v),
        }))}
      />

      {aba === "contas" && ehDinheiro && <CaixaPosicoes db={db} user={user} q={q} empresa={empresa} loja={loja} />}

      {aba === "contas" && ehDinheiro && (
        <DisponibilidadesSecao
          db={db}
          user={user}
          empresa={empresa}
          loja={loja}
          contasDaLoja={falhaNasContas ? null : new Set(contasAtivas.map((c) => c.id))}
        />
      )}

      {aba === "gavetas" && (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Caixas de cada loja</h2>
        {cartoes.length === 0 ? (
          <EmptyState titulo="Nenhuma loja disponível">
            Cadastre uma loja em Lojas para ter caixas.
          </EmptyState>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {cartoes.map((d) => {
              const pix = contaPixDaLoja(d.establishment_id);
              const gestorDaLoja = pode(papel, "gestor_da_loja", d.establishment_id);
              const trabalhaNaLoja = pode(papel, "vendedor_da_loja", d.establishment_id);
              return (
                <div key={d.establishment_id} className="space-y-3 rounded-lg border border-borda bg-superficie p-5 shadow-sm">
                  <div>
                    <h3 className="text-base font-semibold text-texto">{d.name}</h3>
                    {d.balance !== null && (
                      <>
                        <p className="text-2xl font-semibold text-texto">{reaisBr(d.balance)}</p>
                        <p className="text-xs text-texto-secundario">Dinheiro nas gavetas (só espécie)</p>
                      </>
                    )}
                  </div>

                  <ul className="divide-y divide-borda rounded-md border border-borda">
                    {d.registers.map((r) => {
                      const turno = r.turno_aberto;
                      const sangrias = (turno && sangriasDoTurno.get(turno.id)) || [];
                      return (
                        <li key={r.id} className="space-y-2 p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-medium text-texto">
                                {r.nome}{" "}
                                {r.saldo !== null && (
                                  <span className="font-normal text-texto-secundario">(na gaveta: {reaisBr(r.saldo)})</span>
                                )}
                              </p>
                              <p className="text-sm text-texto-secundario">
                                {turno
                                  ? `Aberto por ${turno.aberto_por.name} desde ${DATA_HORA.format(new Date(turno.aberto_em))}`
                                  : "Fechado"}
                              </p>
                              {soProprio && turno && r.saldo === null && (
                                <p className="text-sm text-texto-secundario">Só quem abriu confere, sangra e encerra este caixa.</p>
                              )}
                              {turno && turno.vendas_total !== null && (
                                <div className="mt-1 text-sm">
                                  <p className="text-texto">
                                    Vendas do turno: <strong>{reaisBr(turno.vendas_total)}</strong>
                                  </p>
                                  {turno.vendas.length > 0 ? (
                                    <p className="text-texto-secundario">
                                      {turno.vendas.map((v) => `${v.forma} ${reaisBr(v.valor)}`).join(", ")}
                                    </p>
                                  ) : (
                                    <p className="text-texto-secundario">Nenhuma venda neste turno ainda.</p>
                                  )}
                                </div>
                              )}
                            </div>
                            <Badge variant={turno ? "green" : "gray"}>{turno ? "Aberto" : "Fechado"}</Badge>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {trabalhaNaLoja && !turno && (
                              <AbrirTurnoForm
                                caixaId={r.id}
                                caixaNome={r.nome}
                                saldoCent={r.saldo === null ? null : Math.round(r.saldo * 100)}
                              />
                            )}
                            {trabalhaNaLoja && turno && r.saldo !== null && (
                              <>
                                <SangriaForm
                                  turnoId={turno.id}
                                  lojaId={d.establishment_id}
                                  caixaId={r.id}
                                  caixaNome={r.nome}
                                  saldoCent={Math.round(r.saldo * 100)}
                                />
                                <ConferirGavetaForm
                                  caixaId={r.id}
                                  caixaNome={r.nome}
                                  esperadoCent={Math.round(r.saldo * 100)}
                                />
                                <EncerrarTurnoForm
                                  turnoId={turno.id}
                                  caixaId={r.id}
                                  caixaNome={r.nome}
                                  esperadoCent={Math.round(r.saldo * 100)}
                                  pedeConfirmacao={d.handover_confirmation_required}
                                />
                              </>
                            )}
                            {gestorDaLoja && !turno && !caixaComTurno.has(r.id) && !caixaComSaldoInicial.has(r.id) && (
                              <SaldoInicialForm tipo="caixa" destinoId={r.id} destinoNome={`${r.nome}, ${d.name}`} />
                            )}
                          </div>
                          {turno && r.saldo !== null && !turnosRes.ok && (
                            <p role="alert" className="text-sm text-perigo-tinta">
                              Não foi possível ler as sangrias deste turno.
                            </p>
                          )}
                          {sangrias.length > 0 && (
                            <div className="border-t border-borda pt-2">
                              <p className="text-sm font-medium text-texto">Sangrias deste turno</p>
                              <ul className="divide-y divide-borda">
                                {sangrias.map((e) => {
                                  const selo = seloDaSangria(e);
                                  const podeDesfazer =
                                    trabalhaNaLoja &&
                                    e.status !== "undone" &&
                                    // A que alguém confirmou não se desfaz (o servidor recusa: SANGRIA_CONFIRMADA).
                                    (e.auto_confirmed || e.status === "pending") &&
                                    e.session_open &&
                                    !e.difference &&
                                    (e.created_by_user_id === user.id || gestorDaLoja);
                                  return (
                                    <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                      <div className="min-w-0 text-sm">
                                        <p className="break-words text-texto">
                                          <strong>{reaisBr(e.amount)}</strong>, {e.bank_account_name ?? "Gerência da loja"}
                                        </p>
                                        <p className="flex flex-wrap items-center gap-2 text-texto-secundario">
                                          {HORA.format(new Date(e.created_at))}
                                          <Badge variant={selo.variante}>{selo.rotulo}</Badge>
                                        </p>
                                      </div>
                                      {podeDesfazer && <DesfazerSangriaBotao entregaId={e.id} valor={e.amount} caixaNome={r.nome} />}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {d.manager_balance !== null && (
                    <p className="text-sm text-texto">
                      Com a gerência: <strong>{reaisBr(d.manager_balance)}</strong>
                    </p>
                  )}
                  {d.last_count && (
                    <p className="text-sm text-texto-secundario">
                      Última conferência: {DATA_HORA.format(new Date(d.last_count.counted_at))}
                      {d.last_count.difference === 0
                        ? ", bateu."
                        : `, ${d.last_count.difference > 0 ? "sobra" : "falta"} de ${reaisBr(Math.abs(d.last_count.difference))}${d.last_count.justification ? ` (${d.last_count.justification})` : ""}.`}
                    </p>
                  )}
                  {veContas && (
                    <p className="text-sm text-texto-secundario">
                      Conta PIX: {pix ? pix.name : "nenhuma definida"}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {gestorDaLoja && d.manager_balance !== null && !gerenciaComSaldoInicial.has(d.establishment_id) && (
                      <SaldoInicialForm tipo="gerencia" destinoId={d.establishment_id} destinoNome={`Com a gerência, ${d.name}`} />
                    )}
                    {/* Q698: "Lojas desta conta" é só visão, não muda o que a loja aceita: a lista vai inteira. */}
                    {(gestorDaLoja || ehDinheiro) && todasAsContasAtivas.length > 0 && (
                      <PixLojaForm
                        lojaId={d.establishment_id}
                        lojaNome={d.name}
                        contas={todasAsContasAtivas
                          .filter(
                            (c) =>
                              c.receives_pix &&
                              (c.pix_all_establishments || c.pix_available_establishment_ids.includes(d.establishment_id)),
                          )
                          .map((c) => ({ id: c.id, name: c.name }))}
                        atual={pix && !pix.archived_at ? pix.id : null}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      {aba === "contas" && veContas && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-texto">Contas bancárias</h2>
            {mexeNaConta && <ContaForm lojas={lojasDoPixDaConta} lojasDaConta={lojasDasContas} empresas={empresasAtivas} />}
          </div>
          {falhaNasContas ? (
            <p role="alert" className="text-sm text-perigo-tinta">
              Não foi possível ler as contas: por enquanto elas não aparecem.
            </p>
          ) : contas.length === 0 ? (
            <EmptyState titulo={lojaId && todasAsContas.length > 0 ? "Nenhuma conta nesta loja" : "Nenhuma conta cadastrada"}>
              {lojaId && todasAsContas.length > 0
                ? "Escolha Todas as lojas para ver as contas, ou marque esta loja em Lojas desta conta."
                : "Cadastre uma conta para receber PIX e defina qual loja usa qual."}
            </EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Conta</TableHead>
                  <TableHead>Saldo</TableHead>
                  <TableHead>A receber do cartão</TableHead>
                  <TableHead>CNPJ</TableHead>
                  <TableHead>Favorecido</TableHead>
                  <TableHead>Vale para PIX em</TableHead>
                  <TableHead>PIX de</TableHead>
                  <TableHead>Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contas.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium text-texto">
                      {c.name}
                      {c.bank && <span className="block text-xs font-normal text-texto-secundario">{c.bank}</span>}
                      {c.archived_at && (
                        <Badge variant="gray" className="mt-1">
                          Arquivada
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{reaisBr(c.balance)}</TableCell>
                    <TableCell>{reaisBr(aReceberDaConta.get(c.id) ?? 0)}</TableCell>
                    <TableCell className="text-sm">{c.document ? formatarDocumento(c.document) : "-"}</TableCell>
                    <TableCell className="text-sm">{c.beneficiary ?? "-"}</TableCell>
                    <TableCell className="text-sm">
                      {!c.receives_pix
                        ? "Não recebe PIX"
                        : c.pix_all_establishments
                          ? "Todas as lojas"
                          : c.pix_available_establishment_ids.map((id) => nomeDaLoja.get(id) ?? "Loja").join(", ") || "-"}
                    </TableCell>
                    <TableCell className="text-sm">
                      {c.pix_establishment_ids.length === 0
                        ? "-"
                        : c.pix_establishment_ids.map((id) => nomeDaLoja.get(id) ?? "Loja").join(", ")}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        {mexeNaConta && !c.archived_at && !contaComSaldoInicial.has(c.id) && (
                          <SaldoInicialForm tipo="conta" destinoId={c.id} destinoNome={c.name} />
                        )}
                        {ehDinheiro && !c.archived_at && (
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/emporio/caixa/conciliacao?conta=${c.id}${q.loja ? `&loja=${encodeURIComponent(q.loja)}` : ""}`}>Conciliar</Link>
                          </Button>
                        )}
                        {mexeNaConta && !c.archived_at && (
                          <ContaForm conta={c} lojas={lojasDoPixDaConta} lojasDaConta={lojasDasContas} empresas={empresasAtivas} />
                        )}
                        {mexeNaConta && <ContaArquivarBotao contaId={c.id} arquivada={!!c.archived_at} />}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      {ehConta && limitesDasContas.length > 0 && <LimitesBancarios contas={limitesDasContas} />}

      {aba === "receber" && veContas && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-texto">A receber do cartão</h2>
          {caixa.card_receivables.length === 0 ? (
            <EmptyState titulo="Nada a receber do cartão">
              As parcelas das vendas no cartão que ainda não caíram aparecem aqui, por data.
            </EmptyState>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cai em</TableHead>
                    <TableHead>Conta</TableHead>
                    <TableHead>Parcela</TableHead>
                    <TableHead>Líquido</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Venda</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {caixa.card_receivables.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        {dataBr(p.effective_on)}
                        {p.expected_on !== p.effective_on && (
                          <span className="block text-xs text-texto-secundario">
                            antecipada, previsto {dataBr(p.expected_on)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{p.bank_account_name}</TableCell>
                      <TableCell>
                        {p.installment}/{p.installments}
                      </TableCell>
                      <TableCell>{reaisBr(p.effective_net)}</TableCell>
                      <TableCell>
                        {/* A view do Caixa só traz parcelas futuras e sem `reconciled_at`: o estado sai da data. */}
                        <SeloDoEstado
                          estado={estadoDaParcela(
                            { effective_on: new Date(`${p.effective_on.slice(0, 10)}T00:00:00Z`), reconciled_at: null },
                            hojeDoCartao,
                          )}
                        />
                      </TableCell>
                      <TableCell>
                        <VendaLink id={p.sale_id} numero={p.sale_number} parcela={`${p.installment}/${p.installments}`} />
                        {p.customer_name && (
                          <span className="block text-xs text-texto-secundario">
                            <NomeDoCliente id={p.customer_id} nome={p.customer_name} padraoId={padraoId} />
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-sm text-texto">
                Total a receber: <strong>{reaisBr(totalAReceber)}</strong>
              </p>
            </>
          )}
        </section>
      )}

      {aba === "receber" && (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Cheques</h2>
        {caixa.checks.length === 0 ? (
          <EmptyState titulo="Nenhum cheque na carteira">
            Os cheques recebidos e ainda não compensados aparecem aqui.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cheque</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Bom para</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {caixa.checks.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium text-texto">
                    nº {c.number ?? "-"}
                    <span className="block text-xs font-normal text-texto-secundario">
                      {c.bank ?? "-"}, {nomeDaLojaCheque(c.establishment_id)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <NomeDoCliente id={c.customer_id} nome={c.customer_name} padraoId={padraoId} />
                    <span className="block text-xs text-texto-secundario">Em nome de {c.holder_name}</span>
                    <VendaLink id={c.sale_id} numero={c.sale_number} className="block text-xs" />
                  </TableCell>
                  <TableCell>{c.good_for ? dataBr(c.good_for) : "-"}</TableCell>
                  <TableCell>{reaisBr(c.amount)}</TableCell>
                  <TableCell className="space-y-1">
                    <SituacaoDoCheque c={c} />
                  </TableCell>
                  <TableCell>
                    <ChequeAcoes
                      chequeId={c.id}
                      cheque={c}
                      situacao={c.status}
                      contas={contasDoBanco}
                      podeCompletar={pode(papel, "dinheiro") || pode(papel, "gestor_da_loja", c.establishment_id)}
                      podeDepositar={pode(papel, "chave:depositar_cheque", c.establishment_id) || pode(papel, "dinheiro")}
                      ehAdmin={pode(papel, "gestor_da_loja", c.establishment_id) || pode(papel, "dinheiro")}
                      podeMudarData={pode(papel, "dinheiro")}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      )}

      {aba === "receber" && (
        <BoletosLista
          key={`${loja}|${empresa}`}
          iniciais={boletosRes && boletosRes.ok ? boletosRes.data : []}
          padraoId={padraoId}
          loja={loja}
          contas={contasDoBanco}
          ehDinheiro={ehDinheiro}
          lojasDoGestor={caixa.drawers.filter((d) => pode(papel, "gestor_da_loja", d.establishment_id)).map((d) => d.establishment_id)}
        />
      )}

      {aba === "transferencias" && podeEscrever && origens.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-texto">Transferir dinheiro</h2>
            <TransferirCaixaForm origens={origens} destinos={destinos} lojasDaTarifa={lojasDaTarifa} />
          </div>
          <p className="text-sm text-texto-secundario">
            Leve o dinheiro da gerência ao banco, ou de uma loja para outra. A gaveta chega à gerência pela sangria ou
            pelo malote. Não vira receita nem despesa.
          </p>
        </section>
      )}

      {transferenciasRes && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-texto">Transferências do período</h2>
          <p className="text-sm text-texto-secundario">
            Estornar devolve o dinheiro ao lugar de onde saiu (e a tarifa, se houve). O período é o mesmo do extrato.
          </p>
          <PeriodoFiltro
            idBase="transferencias"
            caminho="/emporio/caixa"
            de={periodo.de}
            ate={periodo.ate}
            extras={{
              aba,
              empresa: empresa || undefined,
              loja: q.loja,
            }}
          />
          {transferenciasRes.ok ? (
            <TransferenciasLista
              transferencias={transferenciasRes.data}
              podeEstornarDeConta={ehConta}
              podeEstornarDeGerencia={ehGestor || ehDinheiro}
              podeEntreEmpresas={ehEntreEmpresas && empresasAtivas.length > 1}
              loja={q.loja}
            />
          ) : (
            <EmptyState titulo="Não foi possível ler as transferências">{transferenciasRes.message}</EmptyState>
          )}
        </section>
      )}

      {aba === "gavetas" && (ehGestor || ehDinheiro) && entregas.length > 0 && (
        <section className="space-y-3">
          {/* O Financeiro também confirma (a sangria para o banco), então o título não pode dizer só "o gerente". */}
          <h2 className="text-lg font-semibold text-texto">{ehGestor ? "Aguardando o gerente" : "Aguardando confirmação"}</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Entrega</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Destino</TableHead>
                <TableHead>Feita em</TableHead>
                <TableHead>Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entregas.map((e) => {
                const rotulo = `${e.kind === "malote" ? "Malote" : "Sangria"} do Caixa ${e.register_number}, ${e.establishment_name}`;
                return (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium text-texto">
                      {rotulo}
                      {e.notes && <span className="block text-xs font-normal text-texto-secundario">{e.notes}</span>}
                    </TableCell>
                    <TableCell>{reaisBr(e.amount)}</TableCell>
                    <TableCell>{e.bank_account_name ?? "Gerência"}</TableCell>
                    <TableCell>{DATA_HORA.format(new Date(e.created_at))}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        <ConfirmarEntregaForm
                          entregaId={e.id}
                          descricao={rotulo}
                          valorCent={Math.round(e.amount * 100)}
                          contaNome={e.bank_account_name}
                        />
                        <Button asChild variant="outline" size="sm">
                          <a
                            href={`/emporio/imprimir/turno/${e.cash_session_id}?formato=a4`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Relatório do turno
                          </a>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {entregasRes && entregasRes.ok && (
            <Paginacao
              page={entregasRes.data.page}
              perPage={entregasRes.data.per_page}
              total={entregasRes.data.total}
              hrefDe={(n) => hrefDoCaixa(n, paginaMov)}
            />
          )}
        </section>
      )}

      {aba === "movimentos" && (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-texto">Movimentos</h2>
            {soProprio && <p className="text-sm text-texto-secundario">Só os movimentos do seu turno.</p>}
          </div>
          <PaginacaoDaUrl
            ordem={ordemMov}
            porPagina={porPaginaMov}
            chaveOrdem="ordem_mov"
            chavePorPagina="por_pagina_mov"
            chavePagina="pagina_mov"
          />
        </div>
        {haContaDeVariasLojas && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-texto">
            <span>Os movimentos das contas que valem para mais de uma loja aparecem em Todas as lojas.</span>
            <Link
              href={enderecoDoCaixa("movimentos", extrasDaAba, "todas")}
              className="font-medium text-texto-marca hover:underline"
            >
              Ver em Todas as lojas
            </Link>
          </p>
        )}
        {caixa.movements.length === 0 ? (
          <EmptyState titulo="Nenhum movimento ainda">
            Vendas, recebimentos de fiado e devoluções aparecem aqui.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Onde</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Observação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {caixa.movements.map((m) => {
                const onde = m.cash_register_id
                  ? `Caixa: ${nomeDoCaixa.get(m.cash_register_id) ?? "caixa"}`
                  : m.manager_establishment_id
                    ? `Com a gerência: ${nomeDaLoja.get(m.manager_establishment_id) ?? "loja"}`
                    : m.establishment_id
                      ? `Gaveta: ${nomeDaLoja.get(m.establishment_id) ?? "loja"}`
                      : m.bank_account_id
                    ? `Conta: ${nomeDaConta.get(m.bank_account_id) ?? "conta"}`
                    : "-";
                const entrada = m.direction === "entrada";
                return (
                  <TableRow key={m.id}>
                    <TableCell>
                      {DATA_HORA.format(new Date(m.occurred_at))}
                      {m.scheduled && (
                        <Badge variant="amber" className="ml-2">
                          Agendado
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{onde}</TableCell>
                    <TableCell>
                      {/* Bloco porque a célula força inline-flex no link filho direto: sem ele, o link cola no rótulo. */}
                      <span className="block">
                        {m.origin === "transferencia" && m.cash_transfer_id && entreEmpresasIds.has(m.cash_transfer_id)
                          ? "Transferência entre empresas"
                          : (ORIGEM_CAIXA_ROTULO[m.origin] ?? m.origin)}
                      </span>
                      {m.origin === "estorno_baixa" && m.notes && (
                        <span className="block text-xs text-texto-secundario">Motivo: {m.notes}</span>
                      )}
                      {m.sale_id && m.sale_number != null ? (
                        <VendaLink id={m.sale_id} numero={m.sale_number} className="block text-xs" />
                      ) : m.sale_id ? (
                        <Link href={`/emporio/vendas/${m.sale_id}`} className="block text-xs font-medium text-texto-marca hover:underline">
                          Ver a venda
                        </Link>
                      ) : null}
                    </TableCell>
                    <TableCell className={entrada ? "text-sucesso-tinta" : "text-perigo-tinta"}>
                      {entrada ? "+" : "-"} {reaisBr(m.amount)}
                    </TableCell>
                    <TableCell className="max-w-xs text-sm">{m.origin === "estorno_baixa" ? "-" : (m.notes ?? "-")}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Paginacao
          page={caixa.movimentos_page}
          perPage={caixa.movimentos_per_page}
          total={caixa.movimentos_total}
          hrefDe={(n) => hrefDoCaixa(paginaEnt, n)}
        />
      </section>
      )}
    </div>
  );
}
