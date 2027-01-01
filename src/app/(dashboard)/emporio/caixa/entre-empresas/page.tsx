import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { hojeEmBrasilia, dataBr } from "@/lib/emporio/datas";
import { enderecoDoCaixa } from "@/lib/emporio/dinheiro-telas";
import { listarContasAction, listarTransferenciasAction } from "@/lib/actions/emporio-caixa";
import { lerPosicaoEntreEmpresasAction, type ParDaPosicao, type TotaisDaPosicao } from "@/lib/actions/emporio-entre-empresas";
import { listarEstabelecimentosAction } from "@/lib/actions/emporio-catalogo";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { EmpresaFiltro } from "../../_components/empresa-filtro";
import { PeriodoFiltro } from "../../_components/periodo-filtro";
import { periodoDaUrl } from "../../_components/caixa-posicoes";
import { lerEmpresaDaUrl } from "../../_components/empresa-da-url";
import { TransferirEntreEmpresasForm, type ContaEntreEmpresas, type LojaDaTarifaEntreEmpresas } from "../../_components/transferir-entre-empresas-form";
import { DevolverEntreEmpresasForm } from "../../_components/devolver-entre-empresas-form";
import { EstornarEntreEmpresasForm } from "../../_components/estornar-entre-empresas-form";
import { EncontroDeContasPainel, type TituloParaEncontro } from "../../_components/encontro-de-contas-painel";
import { EncontrosLista } from "../../_components/encontros-lista";
import { listarEncontrosAction } from "@/lib/actions/emporio-encontro";

const CAMINHO = "/emporio/caixa/entre-empresas";
const DATA_HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

function LinhaDeTotais({ rotulo, t }: { rotulo: string; t: TotaisDaPosicao }) {
  return (
    <TableRow>
      <TableCell className="font-medium text-texto">{rotulo}</TableCell>
      <TableCell>{reaisBr(t.original)}</TableCell>
      <TableCell>{reaisBr(t.settled)}</TableCell>
      <TableCell>{reaisBr(t.open)}</TableCell>
      <TableCell className={t.overdue > 0 ? "text-perigo-tinta" : undefined}>{reaisBr(t.overdue)}</TableCell>
    </TableRow>
  );
}

export default async function EntreEmpresasPage({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string; de?: string; ate?: string; loja?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const q = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  // Dono e Financeiro, a mesma regra do servidor.
  if (!pode(papel, "entre_empresas")) redirect("/emporio/caixa");

  const { empresas, empresa } = await lerEmpresaDaUrl(db, user, q.empresa);
  // Q697: a trilha volta na loja em que a pessoa estava.
  const caminhoDaTela = [{ rotulo: "Caixa", href: q.loja ? enderecoDoCaixa("contas", {}, q.loja) : "/emporio/caixa" }];
  const ajuda =
    "Dinheiro que anda entre as empresas do grupo: transferir (com ou sem obrigação de devolver), devolver e estornar. Não vira receita nem despesa de ninguém.";
  if (empresas.length <= 1) {
    return (
      <div className="space-y-8">
        <CabecalhoDaTela titulo="Entre empresas" caminho={caminhoDaTela} ajuda={ajuda} />
        <EmptyState titulo="Só há uma empresa">Esta tela vale quando a conta tem mais de uma empresa.</EmptyState>
      </div>
    );
  }

  const hoje = hojeEmBrasilia();
  const periodo = periodoDaUrl(q, hoje);
  const [contasRes, posicaoRes, transferenciasRes, lojasRes] = await Promise.all([
    listarContasAction(db, user, { incluir_arquivadas: false }),
    lerPosicaoEntreEmpresasAction(db, user, { company_id: empresa || undefined }),
    listarTransferenciasAction(db, user, {
      de: new Date(`${periodo.de}T00:00:00Z`),
      ate: new Date(`${periodo.ate}T00:00:00Z`),
      company_id: empresa || undefined,
    }),
    listarEstabelecimentosAction(db, user),
  ]);

  const nomeDaEmpresa = new Map(empresas.map((e) => [e.id, e.name]));
  const contas: ContaEntreEmpresas[] = (contasRes.ok ? contasRes.data : []).flatMap((c) =>
    !c.archived_at && c.company_id
      ? [{ id: c.id, name: c.name, company_id: c.company_id, company_name: nomeDaEmpresa.get(c.company_id) ?? "Empresa", balance: c.balance }]
      : [],
  );
  const podeTransferir = new Set(contas.map((c) => c.company_id)).size >= 2;
  const contasDaEmpresa =(empresaId: string) => contas.filter((c) => c.company_id === empresaId);
  const lojasDaTarifa: Record<string, LojaDaTarifaEntreEmpresas[]> = {};
  if (lojasRes.ok) {
    for (const c of contas) lojasDaTarifa[c.id] = lojasRes.data.filter((l) => l.company_id === c.company_id).map((l) => ({ id: l.id, name: l.name }));
  }

  const pares: ParDaPosicao[] = posicaoRes.ok ? posicaoRes.data.pairs : [];
  const encontrosRes = await listarEncontrosAction(db, user, { company_id: empresa || undefined, kind: "entre_empresas" });
  // Sem escolher a empresa, cada par aparece dos dois lados: o encontro é o mesmo, então só um deles oferece a compensação.
  const paresDoEncontro = pares.filter((p) => empresa !== "" || p.company.id < p.counterparty.id);
  const titulosDoLado = (p: ParDaPosicao, lado: "receber" | "pagar"): TituloParaEncontro[] =>
    p.titles
      .filter((t) => t.direction === lado && t.open > 0)
      .map((t) => ({
        entry_id: t.entry_id,
        label: `${lado === "receber" ? "A receber" : "A pagar"}${t.installment_no ? `, parcela ${t.installment_no}` : ""}`,
        establishment_name: "",
        issued_on: "",
        due_date: t.due_date,
        amount: t.amount,
        open: t.open,
      }));
  const csv = new URLSearchParams({ format: "csv" });
  if (empresa) csv.set("company_id", empresa);
  const transferencias = transferenciasRes.ok ? transferenciasRes.data.filter((t) => t.reverse_blocked_reason !== null) : [];

  return (
    <div className="space-y-8">
      <CabecalhoDaTela
        titulo="Entre empresas"
        caminho={caminhoDaTela}
        ajuda={ajuda}
        acoes={podeTransferir ? <TransferirEntreEmpresasForm contas={contas} lojasDaTarifa={lojasDaTarifa} /> : undefined}
      />

      {!podeTransferir && (
        <p className="text-sm text-texto-secundario">
          Para transferir entre empresas é preciso ter uma conta bancária ativa em pelo menos duas empresas. Cadastre a conta que falta em Caixa, Contas bancárias.
        </p>
      )}

      <EmpresaFiltro empresas={empresas} empresa={empresa} caminho={CAMINHO} preservar={{ de: q.de, ate: q.ate, loja: q.loja }} />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Posição por par de empresas</h2>
          {pares.length > 0 && (
            <Button asChild variant="outline" size="sm">
              <a href={`/api/v1/emporio/finance/intercompany/position?${csv.toString()}`}>Baixar CSV</a>
            </Button>
          )}
        </div>
        <p className="text-sm text-texto-secundario">
          Cada par é visto do lado de uma empresa: o que ela tem a receber (direitos) e a pagar (obrigações) frente à outra.
          {empresa ? "" : " Sem escolher a empresa, aparecem os dois lados de cada par, e por isso nada é somado entre os pares."}
        </p>
        {!posicaoRes.ok ? (
          <EmptyState titulo="Não foi possível ler a posição">{posicaoRes.message}</EmptyState>
        ) : pares.length === 0 ? (
          <EmptyState titulo="Nenhum título entre empresas">
            Uma transferência com obrigação de devolver cria o título a receber de uma empresa e o a pagar da outra.
          </EmptyState>
        ) : (
          <div className="space-y-6">
            {pares.map((p) => (
              <div key={`${p.company.id}|${p.counterparty.id}`} className="space-y-3 rounded-lg border border-borda bg-superficie p-5 shadow-sm">
                <h3 className="text-base font-semibold text-texto">
                  {p.company.name} frente a {p.counterparty.name}
                </h3>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Lado</TableHead>
                      <TableHead>Original</TableHead>
                      <TableHead>Liquidado</TableHead>
                      <TableHead>Em aberto</TableHead>
                      <TableHead>Vencido</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <LinhaDeTotais rotulo="Direitos (a receber)" t={p.rights} />
                    <LinhaDeTotais rotulo="Obrigações (a pagar)" t={p.obligations} />
                  </TableBody>
                </Table>
                <p className="text-sm text-texto">
                  Posição líquida de {p.company.name}: <strong className={p.net < 0 ? "text-perigo-tinta" : undefined}>{reaisBr(p.net)}</strong>
                  <span className="text-texto-secundario"> (direitos em aberto menos obrigações em aberto)</span>
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Título</TableHead>
                      <TableHead>Vencimento</TableHead>
                      <TableHead>Valor</TableHead>
                      <TableHead>Em aberto</TableHead>
                      <TableHead>Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {p.titles.map((t) => {
                      const parcela = t.installment_no ? `, parcela ${t.installment_no}` : "";
                      return (
                        <TableRow key={t.entry_id}>
                          <TableCell className="text-sm">
                            {t.direction === "receber" ? "A receber" : "A pagar"}
                            {parcela}
                          </TableCell>
                          <TableCell>{t.due_date ? dataBr(t.due_date) : "-"}</TableCell>
                          <TableCell>{reaisBr(t.amount)}</TableCell>
                          <TableCell>
                            {t.open > 0 ? reaisBr(t.open) : <Badge variant="green">Quitado</Badge>}
                            {t.payments
                              .filter((x) => x.offset_number !== null)
                              .map((x) => (
                                <span key={x.id} className="block text-xs text-texto-secundario">
                                  {x.reversed ? "Estornada: " : ""}Encontro de contas nº {String(x.offset_number).padStart(6, "0")}: {reaisBr(x.amount)}
                                </span>
                              ))}
                          </TableCell>
                          <TableCell>
                            {t.direction === "pagar" && t.open > 0 ? (
                              <DevolverEntreEmpresasForm
                                tituloId={t.entry_id}
                                descricao={`${p.company.name} devolve a ${p.counterparty.name}${t.due_date ? `, vencimento ${dataBr(t.due_date)}` : ""}`}
                                aberto={t.open}
                                hoje={hoje}
                                contasDeQuemDeve={contasDaEmpresa(p.company.id).map((c) => ({ id: c.id, name: c.name, balance: c.balance }))}
                                contasDeQuemRecebe={contasDaEmpresa(p.counterparty.id).map((c) => ({ id: c.id, name: c.name, balance: c.balance }))}
                              />
                            ) : (
                              "-"
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-texto">Encontro de contas</h2>
        <p className="text-sm text-texto-secundario">
          Quando uma empresa deve à outra e a outra também lhe deve, compense os títulos sem mover dinheiro: cada baixa repete no título da outra empresa, e o encontro ganha um número.
        </p>
        {paresDoEncontro.map((p) => {
          const receber = titulosDoLado(p, "receber");
          const pagar = titulosDoLado(p, "pagar");
          if (receber.length === 0 || pagar.length === 0) return null;
          return (
            <div key={`enc-${p.company.id}|${p.counterparty.id}`} className="space-y-3 rounded-lg border border-borda bg-superficie p-5 shadow-sm">
              <h3 className="text-base font-semibold text-texto">
                {p.company.name} e {p.counterparty.name}
              </h3>
              <EncontroDeContasPainel
                idBase={`encontro-${p.company.id}-${p.counterparty.id}`}
                endereco="/api/v1/emporio/finance/intercompany/offsets"
                corpoBase={{ company_id: p.company.id, counterparty_company_id: p.counterparty.id }}
                contraparte={`${p.company.name} e ${p.counterparty.name}`}
                textoDoLadoReceber={`A receber de ${p.company.name}, compensado`}
                textoDoLadoPagar={`A pagar de ${p.company.name}, compensado`}
                receber={receber}
                pagar={pagar}
                mostrarLoja={false}
              />
            </div>
          );
        })}
        {encontrosRes.ok ? (
          <EncontrosLista encontros={encontrosRes.data.offsets} />
        ) : (
          <EmptyState titulo="Não foi possível ler os encontros">{encontrosRes.message}</EmptyState>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Transferências e devoluções do período</h2>
        <p className="text-sm text-texto-secundario">
          Estornar devolve o dinheiro à conta de onde saiu. Transferência com devolução registrada só se estorna depois de estornar a devolução.
        </p>
        <PeriodoFiltro idBase="entre-empresas" caminho={CAMINHO} de={periodo.de} ate={periodo.ate} extras={{ empresa: empresa || undefined, loja: q.loja }} />
        {!transferenciasRes.ok ? (
          <EmptyState titulo="Não foi possível ler as transferências">{transferenciasRes.message}</EmptyState>
        ) : transferencias.length === 0 ? (
          <EmptyState titulo="Nenhuma transferência entre empresas neste período">
            As transferências e devoluções entre empresas feitas entre as datas escolhidas aparecem aqui.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>De, para</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transferencias.map((t) => {
                const ehDevolucao = t.entre_empresas === "devolucao";
                return (
                  <TableRow key={t.id}>
                    <TableCell>
                      {dataBr(t.occurred_on)}
                      {t.created_by_name && <span className="block text-xs text-texto-secundario">{t.created_by_name}</span>}
                    </TableCell>
                    <TableCell>{ehDevolucao ? "Devolução" : "Transferência"}</TableCell>
                    <TableCell className="text-sm">
                      {t.from_name}
                      <span className="block text-xs text-texto-secundario">para {t.to_name}</span>
                      {t.notes && <span className="block text-xs text-texto-secundario">{t.notes}</span>}
                    </TableCell>
                    <TableCell>{reaisBr(t.amount)}</TableCell>
                    <TableCell>
                      {t.reversed ? (
                        <div className="space-y-1">
                          <Badge variant="gray">Estornada</Badge>
                          {t.reversed_at && <span className="block text-xs text-texto-secundario">em {DATA_HORA.format(new Date(t.reversed_at))}</span>}
                          {t.reversed_reason && <span className="block text-xs text-texto-secundario">Motivo: {t.reversed_reason}</span>}
                        </div>
                      ) : (
                        <EstornarEntreEmpresasForm
                          tipo={ehDevolucao ? "devolucao" : "transferencia"}
                          transferenciaId={t.id}
                          descricao={`${ehDevolucao ? "Devolução" : "Transferência"} de ${reaisBr(t.amount)}, de ${t.from_name} para ${t.to_name}, em ${dataBr(t.occurred_on)}`}
                        />
                      )}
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
