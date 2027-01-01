import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerConfiguracoesAction } from "@/lib/actions/emporio-configuracoes";
import { listarEstabelecimentosAction, type EstablishmentView } from "@/lib/actions/emporio-catalogo";
import { EmptyState } from "@/components/ui/empty-state";
import { listarCaixasAction } from "@/lib/actions/emporio-turno";
import { listarContasAction } from "@/lib/actions/emporio-caixa";
import { listarAdquirentesAction, listarTaxasAction } from "@/lib/actions/emporio-cartoes";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { EstabelecimentoForm } from "../_components/estabelecimento-form";
import { NovoCaixaBotao } from "../_components/novo-caixa-botao";
import { ConfiguracoesForm } from "./_components/configuracoes-form";
import { LojaPrincipalForm } from "./_components/loja-principal-form";
import { LogoForm } from "./_components/logo-form";
import { FiadoForm } from "./_components/fiado-form";
import { AlcadaForm } from "./_components/alcada-form";
import { BalcaoEtiquetasForm } from "./_components/balcao-etiquetas-form";
import { CartoesSecao } from "./_components/cartoes-secao";
import { FormasPagamentoSecao } from "./_components/formas-pagamento-secao";
import { listarFormasAction } from "@/lib/actions/emporio-formas-pagamento";
import { EmpresasSecao } from "./_components/empresas-secao";
import { lerEscopoDoCustoAction } from "@/lib/actions/emporio-custo-escopo";
import { listarEmpresasAction } from "@/lib/actions/emporio-empresas";
import { listarRegrasDeEncargoAction } from "@/lib/actions/emporio-encargos";
import { JurosEMultaSecao } from "./_components/juros-e-multa-secao";
import { reaisBr } from "@/lib/numero-br";
import {
  listarRegimesAction,
  lerCalendarioAction,
  listarFeriadosAction,
  listarSafrasAction,
} from "@/lib/actions/emporio-configuracoes-resultado";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { lerMes } from "@/lib/emporio/mes";
import { opcoesDeMes } from "../_components/meses";
import { ResultadosSecao } from "./_components/resultados-secao";
import { CustoMedioSecao } from "./_components/custo-medio-secao";

function enderecoDaLoja(l: EstablishmentView): string {
  const cidade = [l.city, l.state].filter(Boolean).join("/");
  const cep = l.zip && l.zip.length === 8 ? `${l.zip.slice(0, 5)}-${l.zip.slice(5)}` : l.zip;
  return [l.address, cidade, cep].filter(Boolean).join(", ");
}

const medidaMm = (n: number) => String(n).replace(".", ",");

function Linha({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  return (
    <div>
      <dt className="text-xs text-texto-secundario">{rotulo}</dt>
      <dd className="text-sm text-texto">{valor || "Não informado"}</dd>
    </div>
  );
}

/**
 * Configurações do Meu Empório (entrega 1): o que sai no papel da venda.
 * Impressão e logo são da conta (Dono e Gerente geral): o Gestor vê e não edita.
 * O cabeçalho de cada loja é do Gestor da loja para cima.
 */
export default async function ConfiguracoesPage() {
  const user = await requireFeaturePage("emporio");
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/configuracoes")) redirect("/emporio");
  const podeEditarConta = pode(papel, "conta");

  // As contas só quem gere loja ou cuida do dinheiro lista: para os outros, a tabela de taxas é só leitura.
  const veContas = pode(papel, "gestor_da_loja") || pode(papel, "dinheiro");
  // Juros e multa: só o dono e o financeiro (a ação `encargos`). O financeiro não edita empresa, mas precisa listá-las aqui.
  const podeMudarEncargos = pode(papel, "encargos");
  // Resultados (regime, dedução, calendário, feriados, safras): também só o dono e o financeiro.
  const veResultados = pode(papel, "acordo");
  // As formas de pagamento: a mesma permissão da action (dinheiro ou conta).
  const veFormas = pode(papel, "dinheiro") || pode(papel, "conta");
  const [cfgRes, lojasRes, usuarios, adquirentesRes, taxasRes, contasRes, empresasRes, empresasDosEncargosRes, regrasRes, regimesRes, calendarioRes, feriadosRes, safrasRes, custoRes, formasRes] = await Promise.all([
    lerConfiguracoesAction(db, user),
    listarEstabelecimentosAction(db, user),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    listarAdquirentesAction(db, user, { incluir_arquivadas: true }),
    listarTaxasAction(db, user, { incluir_encerradas: true }),
    veContas ? listarContasAction(db, user, { incluir_arquivadas: true }) : Promise.resolve(null),
    podeEditarConta ? listarEmpresasAction(db, user, { incluir_arquivadas: true }) : Promise.resolve(null),
    podeMudarEncargos ? listarEmpresasAction(db, user) : Promise.resolve(null),
    podeMudarEncargos ? listarRegrasDeEncargoAction(db, user) : Promise.resolve(null),
    veResultados ? listarRegimesAction(db, user) : Promise.resolve(null),
    veResultados ? lerCalendarioAction(db, user) : Promise.resolve(null),
    veResultados ? listarFeriadosAction(db, user) : Promise.resolve(null),
    veResultados ? listarSafrasAction(db, user) : Promise.resolve(null),
    pode(papel, "dinheiro") ? lerEscopoDoCustoAction(db, user) : Promise.resolve(null),
    veFormas ? listarFormasAction(db, user) : Promise.resolve(null),
  ]);
  const formas = formasRes && formasRes.ok ? formasRes.data : [];
  const mesDeHoje = hojeEmBrasilia().toISOString().slice(0, 7);
  const empresasDosEncargos = empresasDosEncargosRes && empresasDosEncargosRes.ok ? empresasDosEncargosRes.data.map((e) => ({ id: e.id, name: e.name })) : [];
  const regrasDasEmpresas = regrasRes && regrasRes.ok ? regrasRes.data.rules.filter((r) => r.company_id !== null) : [];
  const empresas = empresasRes && empresasRes.ok ? empresasRes.data : [];
  const empresasAtivas = empresas.filter((e) => !e.archived_at).map((e) => ({ id: e.id, name: e.name }));
  const adquirentes = adquirentesRes.ok ? adquirentesRes.data : [];
  const taxas = taxasRes.ok ? taxasRes.data : [];
  const todasAsContas = contasRes && contasRes.ok ? contasRes.data : [];
  const contasAtivas = todasAsContas.filter((c) => !c.archived_at).map((c) => ({ id: c.id, name: c.name }));
  const contasDaMaquininha = todasAsContas.map((c) => ({
    id: c.id,
    name: c.name,
    company_name: empresas.find((e) => e.id === c.company_id)?.name ?? null,
    arquivada: !!c.archived_at,
  }));
  const cfg = cfgRes.ok ? cfgRes.data : null;
  const lojas = lojasRes.ok ? lojasRes.data : [];
  const caixasPorLoja = new Map(
    await Promise.all(
      lojas.map(async (l) => {
        const r = await listarCaixasAction(db, user, l.id);
        return [l.id, r.ok ? r.data : []] as const;
      }),
    ),
  );

  return (
    <div className="space-y-8">
      <CabecalhoDaTela titulo="Configurações" ajuda="O que aparece no papel da venda." />

      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Impressão e orçamento</h2>
          {podeEditarConta && cfg && <ConfiguracoesForm configuracoes={cfg} />}
        </div>
        {cfg ? (
          <>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Linha rotulo="Validade do orçamento" valor={`${cfg.quote_validity_days} dias`} />
              <Linha rotulo="Largura da bobina" valor={`${cfg.receipt_width} mm`} />
              <Linha rotulo="Rodapé do orçamento" valor={cfg.quote_footer} />
              <Linha rotulo="Rodapé da venda" valor={cfg.sale_footer} />
            </dl>
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-texto">Logo</h3>
              {podeEditarConta ? (
                <LogoForm temLogo={cfg.has_logo} versao={cfg.logo_updated_at} />
              ) : cfg.has_logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/v1/emporio/settings/logo?v=${encodeURIComponent(cfg.logo_updated_at ?? "")}`}
                  alt="Logo da loja"
                  className="max-h-24 max-w-48 rounded-lg border border-borda bg-superficie p-2"
                />
              ) : (
                <p className="text-sm text-texto-secundario">Nenhum logo enviado.</p>
              )}
            </div>
            {!podeEditarConta && (
              <p className="text-sm text-texto-secundario">
                Só o dono ou o gerente geral muda a impressão e o logo.
              </p>
            )}
          </>
        ) : (
          <EmptyState titulo="Não consegui ler as configurações">Recarregue a página.</EmptyState>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-texto">Cabeçalho das lojas</h2>
        {podeEditarConta && cfg && (lojas.length > 0 || cfg.main_establishment_id) && (
          <LojaPrincipalForm
            lojas={lojas.map((l) => ({ id: l.id, name: l.name }))}
            principalId={cfg.main_establishment_id}
            principalNome={cfg.main_establishment_name}
            arquivada={cfg.main_establishment_archived}
          />
        )}
        {lojas.length === 0 ? (
          <EmptyState titulo="Nenhuma loja cadastrada">Cadastre a primeira loja em Lojas.</EmptyState>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {lojas.map((l) => (
              <article key={l.id} className="space-y-3 rounded-lg border border-borda bg-superficie p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-medium text-texto">{l.name}</h3>
                  {pode(papel, "gestor_da_loja", l.id) && (
                    <EstabelecimentoForm
                      loja={l}
                      usuarios={usuarios}
                      podeLiberarNegativo={podeEditarConta}
                      empresas={empresasAtivas}
                    />
                  )}
                </div>
                <dl className="space-y-2">
                  <Linha rotulo="CNPJ" valor={l.document} />
                  <Linha rotulo="Endereço" valor={enderecoDaLoja(l)} />
                  <Linha rotulo="Telefone" valor={l.phone} />
                  <Linha rotulo="WhatsApp" valor={l.whatsapp} />
                </dl>
                <div className="space-y-2 border-t border-borda pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-medium text-texto">Caixas</h4>
                    {pode(papel, "gestor_da_loja", l.id) && <NovoCaixaBotao lojaId={l.id} lojaNome={l.name} />}
                  </div>
                  <ul className="space-y-1">
                    {(caixasPorLoja.get(l.id) ?? []).map((c) => (
                      <li key={c.id} className="flex justify-between gap-2 text-sm text-texto">
                        <span>{c.nome}</span>
                        <span className="text-texto-secundario">
                          {c.turno_aberto ? `Aberto por ${c.turno_aberto.aberto_por.name}` : "Fechado"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Fiado</h2>
          {pode(papel, "dinheiro") && cfg && <FiadoForm fiado={cfg} />}
        </div>
        {cfg ? (
          <dl className="grid gap-3 sm:grid-cols-2">
            <Linha rotulo="Prazo padrão" valor={`${cfg.fiado_due_days} dias`} />
            <Linha rotulo="Bloqueia com" valor={`${cfg.fiado_block_after_days} dias de atraso`} />
            <Linha
              rotulo="Limite padrão"
              valor={cfg.fiado_default_limit === null ? "Sem limite de valor" : reaisBr(cfg.fiado_default_limit)}
            />
            <div className="sm:col-span-2">
              <dt className="text-xs text-texto-secundario">Mensagem de cobrança</dt>
              <dd className="whitespace-pre-line break-words text-sm text-texto">
                {cfg.fiado_collection_message_effective}
              </dd>
            </div>
          </dl>
        ) : (
          <EmptyState titulo="Não consegui ler as configurações">Recarregue a página.</EmptyState>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Alçada de pagamento</h2>
          {podeEditarConta && cfg && <AlcadaForm limite={cfg.payment_approval_limit} />}
        </div>
        {cfg ? (
          <>
            <dl>
              <Linha
                rotulo="Teto sem aprovação"
                valor={cfg.payment_approval_limit === null ? "Sem alçada" : reaisBr(cfg.payment_approval_limit)}
              />
            </dl>
            <p className="text-sm text-texto-secundario">
              Acima do teto, quem não é Dono nem Gerente geral pede aprovação em vez de pagar.
              {!podeEditarConta && " Só o dono ou o gerente geral muda o teto."}
            </p>
          </>
        ) : (
          <EmptyState titulo="Não consegui ler as configurações">Recarregue a página.</EmptyState>
        )}
      </section>

      {podeEditarConta && cfg && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="text-lg font-semibold text-texto">Balcão e etiquetas</h2>
            <BalcaoEtiquetasForm balcao={cfg} />
          </div>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Linha
              rotulo="Atalhos"
              valor={`Produto ${cfg.shortcuts.produto}, cliente ${cfg.shortcuts.cliente}, vendedor ${cfg.shortcuts.vendedor}, pagamento ${cfg.shortcuts.pagamento}, fechar ${cfg.shortcuts.fechar}`}
            />
            <Linha rotulo="Legenda dos atalhos" valor={cfg.show_shortcut_legend ? "Ligada" : "Desligada"} />
            <Linha rotulo="Formato padrão da etiqueta" valor={cfg.label_default_format === "rolo" ? "Rolo" : "Folha A4"} />
            <Linha
              rotulo="Folha A4"
              valor={`${cfg.label_a4.columns} x ${cfg.label_a4.rows}, etiqueta de ${medidaMm(cfg.label_a4.width)} x ${medidaMm(cfg.label_a4.height)} mm`}
            />
            <Linha
              rotulo="Rolo"
              valor={`${cfg.label_roll.columns} ${cfg.label_roll.columns === 1 ? "coluna" : "colunas"}, etiqueta de ${medidaMm(cfg.label_roll.width)} x ${medidaMm(cfg.label_roll.height)} mm`}
            />
          </dl>
        </section>
      )}

      {podeEditarConta && <EmpresasSecao empresas={empresas} podeEditarConta={podeEditarConta} />}

      {podeMudarEncargos && <JurosEMultaSecao empresas={empresasDosEncargos} regras={regrasDasEmpresas} />}

      {veResultados && (
        <ResultadosSecao
          empresas={empresasDosEncargos}
          regimes={regimesRes && regimesRes.ok ? regimesRes.data : []}
          calendario={calendarioRes && calendarioRes.ok ? calendarioRes.data : null}
          feriados={feriadosRes && feriadosRes.ok ? feriadosRes.data : []}
          safras={safrasRes && safrasRes.ok ? safrasRes.data : []}
          lojas={lojas.map((l) => ({ id: l.id, name: l.name }))}
          meses={opcoesDeMes(lerMes(mesDeHoje) ?? { ano: 2026, mes: 1 }, 24, 12)}
          mesDeHoje={mesDeHoje}
          custo={custoRes && custoRes.ok ? custoRes.data : null}
          podeTrocarCusto={papel.papel === "dono"}
        />
      )}

      {/* Q675: quem cuida do dinheiro e não passa em `acordo` (Gerente geral) vê só a prévia do custo médio. */}
      {!veResultados && pode(papel, "dinheiro") && (
        <section id="resultados" className="scroll-mt-4 space-y-6">
          <h2 className="text-lg font-semibold text-texto">Resultados</h2>
          <CustoMedioSecao custo={custoRes && custoRes.ok ? custoRes.data : null} podeTrocar={false} />
        </section>
      )}

      {veFormas && (
        <FormasPagamentoSecao
          formas={formas}
          lojas={lojas.map((l) => ({ id: l.id, name: l.name }))}
          contas={contasAtivas}
          adquirentes={adquirentes
            .filter((a) => !a.archived_at)
            .map((a) => ({ id: a.id, name: a.name, bank_account_id: a.bank_account_id }))}
        />
      )}

      <CartoesSecao
        adquirentes={adquirentes}
        taxas={taxas}
        lojas={lojas.map((l) => ({ id: l.id, name: l.name }))}
        contas={contasDaMaquininha}
        podeEditarConta={podeEditarConta}
      />
    </div>
  );
}
