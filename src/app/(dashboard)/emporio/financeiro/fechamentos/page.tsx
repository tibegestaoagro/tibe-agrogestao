import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { listarFechamentosAction, type FechamentoView } from "@/lib/actions/emporio-fechamentos";
import { papelDoEmporio, pode, podeFechamento } from "@/lib/emporio/papel";
import { lerMes, mesAtualEmBrasilia, somarMeses, textoDoMes } from "@/lib/emporio/mes";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { EmpresaFiltro } from "../../_components/empresa-filtro";
import { lerEmpresaDaUrl } from "../../_components/empresa-da-url";
import { rotuloDoMes } from "../../_components/meses";
import { FecharMesForm } from "./_components/fechar-mes-form";
import { ReabrirMesForm } from "./_components/reabrir-mes-form";
import { FecharResultadoForm } from "./_components/fechar-resultado-form";

const CAMINHO = "/emporio/financeiro/fechamentos";
const MESES_A_MOSTRAR = 12;

const diaMes = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const diaMesAno = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

const rotuloDoTipo = (k: FechamentoView["kind"]) => (k === "financeiro" ? "Financeiro" : "Resultado");

function estadoDe(linhas: FechamentoView[], kind: FechamentoView["kind"]) {
  const vigente = linhas.find((l) => l.kind === kind && l.active);
  if (!vigente) return <Badge variant="gray">Aberto</Badge>;
  return (
    <span className="text-sm">
      <Badge variant="green">Fechado</Badge>
      <span className="mt-1 block text-xs text-texto-secundario">
        em {diaMes.format(new Date(vigente.closed_at))}
        {vigente.closed_by ? ` por ${vigente.closed_by}` : ""}
      </span>
    </span>
  );
}

/** Financeiro, "Fechamentos": fecha e reabre o financeiro e o resultado de um mês, por empresa. Só Dono e Financeiro. */
export default async function FechamentosPage({ searchParams }: { searchParams: Promise<{ empresa?: string }> }) {
  const user = await requireFeaturePage("emporio");
  const q = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  // Dono e Financeiro, a mesma regra do servidor.
  if (!pode(papel, "acordo")) redirect("/emporio");

  const eu = await db.user.findFirst({ where: { id: user.id }, select: { emporio_close_denied: true } });
  const negadas = eu?.emporio_close_denied ?? [];
  const podeFechar = !!papel.papel && podeFechamento(papel.papel, negadas, "fechar_financeiro");
  const podeReabrir = !!papel.papel && podeFechamento(papel.papel, negadas, "reabrir_financeiro");
  const podeFecharEco = !!papel.papel && podeFechamento(papel.papel, negadas, "fechar_economico");
  const podeReabrirEco = !!papel.papel && podeFechamento(papel.papel, negadas, "reabrir_economico");

  const { empresas, empresa: daUrl } = await lerEmpresaDaUrl(db, user, q.empresa);
  const empresa = daUrl || (empresas.length === 1 ? empresas[0].id : "");
  const nomeDaEmpresa = empresas.find((e) => e.id === empresa)?.name ?? "";
  const caminho = [{ rotulo: "Dinheiro", href: "/emporio/financeiro" }];
  const ajuda =
    "Fechar o financeiro de um mês trava as baixas, pagamentos e lançamentos de dinheiro com data dentro dele, só naquela empresa. Só se fecha um mês que já terminou, e a prévia mostra o resumo e as pendências antes de confirmar. Fechar o resultado congela o quadro do Resultado do mês com o retrato de agora, e recusa o que o mudaria. Reabrir pede um motivo, que fica no Histórico.";

  const res = empresa ? await listarFechamentosAction(db, user, { company_id: empresa }) : null;
  const linhas = res?.ok ? res.data : [];

  const atual = mesAtualEmBrasilia();
  const meses = new Set<string>();
  for (let n = 1; n <= MESES_A_MOSTRAR; n++) meses.add(textoDoMes(somarMeses(atual, -n)));
  for (const l of linhas) meses.add(l.month);
  const ordenados = [...meses].sort().reverse();

  return (
    <div className="space-y-6">
      <CabecalhoDaTela titulo="Fechamentos" caminho={caminho} ajuda={ajuda} />

      <EmpresaFiltro empresas={empresas} empresa={daUrl} caminho={CAMINHO} />

      {!empresa ? (
        <EmptyState titulo="Escolha a empresa">O fechamento vale dentro de uma empresa: escolha qual acima.</EmptyState>
      ) : res && !res.ok ? (
        <EmptyState titulo="Não foi possível ler os fechamentos">{res.message}</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mês</TableHead>
              <TableHead>Financeiro</TableHead>
              <TableHead className="hidden sm:table-cell">Resultado</TableHead>
              <TableHead>Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ordenados.map((mes) => {
              const doMes = linhas.filter((l) => l.month === mes);
              const vigente = doMes.find((l) => l.kind === "financeiro" && l.active);
              const vigenteEco = doMes.find((l) => l.kind === "economico" && l.active);
              const mesCivil = lerMes(mes);
              const mesTexto = mesCivil ? rotuloDoMes(mesCivil) : mes;
              return (
                <TableRow key={mes} data-mes={mes}>
                  <TableCell className="align-top font-medium text-texto">
                    {mesTexto}
                    {doMes.length > 0 && (
                      <details className="mt-1 text-sm font-normal">
                        <summary className="cursor-pointer text-primaria-tinta">Histórico ({doMes.length})</summary>
                        <ul className="mt-1 space-y-1 text-xs text-texto-secundario">
                          {doMes.map((l) => (
                            <li key={l.id}>
                              {rotuloDoTipo(l.kind)} fechado em {diaMesAno.format(new Date(l.closed_at))}
                              {l.closed_by ? ` por ${l.closed_by}` : ""}.
                              {l.reopened_at && (
                                <>
                                  {" "}
                                  Reaberto em {diaMesAno.format(new Date(l.reopened_at))}
                                  {l.reopened_by ? ` por ${l.reopened_by}` : ""}: {l.reopen_reason}
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </TableCell>
                  <TableCell className="align-top">{estadoDe(doMes, "financeiro")}</TableCell>
                  <TableCell className="hidden align-top sm:table-cell">{estadoDe(doMes, "economico")}</TableCell>
                  <TableCell className="align-top">
                    <div className="flex flex-wrap gap-2">
                      {vigente
                        ? podeReabrir && <ReabrirMesForm closeId={vigente.id} mesTexto={mesTexto} />
                        : podeFechar && <FecharMesForm companyId={empresa} companyName={nomeDaEmpresa} month={mes} mesTexto={mesTexto} />}
                      {vigenteEco
                        ? podeReabrirEco && <ReabrirMesForm closeId={vigenteEco.id} mesTexto={mesTexto} tipo="economico" />
                        : podeFecharEco && (
                            <FecharResultadoForm companyId={empresa} companyName={nomeDaEmpresa} month={mes} mesTexto={mesTexto} />
                          )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
