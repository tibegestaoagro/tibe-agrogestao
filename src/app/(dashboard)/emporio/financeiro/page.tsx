import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { lerResumoHojeAction } from "@/lib/actions/emporio-financeiro";
import { lerCaixaAction } from "@/lib/actions/emporio-caixa";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { listarEstabelecimentosAction } from "@/lib/actions/emporio-catalogo";
import { reaisBr } from "@/lib/numero-br";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { FinanceiroHoje } from "../_components/financeiro-hoje";
import { LancamentoDiretoForm } from "../_components/lancamento-direto-form";
import { paraCaixasDaLoja, rotuloDaGaveta } from "../_components/caixas-da-loja";
import { EmpresaFiltro } from "../_components/empresa-filtro";
import { lerEmpresaDaUrl } from "../_components/empresa-da-url";

/** Financeiro do Meu Empório, tela "Hoje": a casa do papel Financeiro. */
export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<{ loja?: string; empresa?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { loja: lojaDaUrl = "", empresa: empresaDaUrl } = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/financeiro")) redirect("/emporio");

  const { lojas, loja: lojaDoTopo } = await lerLojaDoTopo(db, user, lojaDaUrl);
  const { empresas, empresa } = await lerEmpresaDaUrl(db, user, empresaDaUrl);
  // Com empresa escolhida, a loja do topo que é de outra empresa não vale: o servidor a recusaria (404).
  let loja = lojaDoTopo;
  let lojaDeOutraEmpresa = false;
  if (empresa && loja) {
    const todas = await listarEstabelecimentosAction(db, user);
    const daLoja = todas.ok ? todas.data.find((l) => l.id === loja) : undefined;
    if (daLoja && daLoja.company_id !== empresa) {
      loja = "";
      lojaDeOutraEmpresa = true;
    }
  }
  const resumo = await lerResumoHojeAction(db, user, { establishment_id: loja || undefined, company_id: empresa || undefined });
  // Lançamento direto é só de quem tem o papel dinheiro (Financeiro, Gerente geral e Dono): os outros nem veem o botão.
  const podeLancarDireto = pode(papel, "dinheiro");
  const caixaRes = podeLancarDireto ? await lerCaixaAction(db, user) : null;
  const caixa = caixaRes?.ok ? caixaRes.data : { drawers: [], accounts: [] };
  const origens = [
    ...caixa.drawers.map((d) => ({ valor: `loja:${d.establishment_id}`, rotulo: rotuloDaGaveta(d.name, d.balance) })),
    ...caixa.accounts.map((a) => ({ valor: `conta:${a.bank_account_id}`, rotulo: `Conta: ${a.name} (${reaisBr(a.balance)})` })),
  ];

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Hoje"
        ajuda="O dinheiro das lojas hoje: onde está, o que pagar e o que receber."
        acoes={
          podeLancarDireto && (
            <LancamentoDiretoForm
              key={loja}
              lojaInicial={loja}
              lojas={lojas}
              origens={origens}
              caixas={paraCaixasDaLoja(caixa.drawers.flatMap((d) => d.registers))}
              usuarioId={user.id}
              hoje={hojeEmBrasilia()}
            />
          )
        }
      />

      <EmpresaFiltro empresas={empresas} empresa={empresa} caminho="/emporio/financeiro" />
      {lojaDeOutraEmpresa && (
        <p className="text-sm text-texto-secundario">
          A loja escolhida no topo é de outra empresa, então esta tela mostra a empresa inteira. Troque a loja no topo para filtrar de novo.
        </p>
      )}

      {resumo.ok ? (
        <FinanceiroHoje resumo={resumo.data} loja={loja} empresa={empresa} />
      ) : (
        <EmptyState titulo="Não foi possível ler o resumo">{resumo.message}</EmptyState>
      )}
    </div>
  );
}
