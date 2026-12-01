import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { lerResumoHojeAction } from "@/lib/actions/emporio-financeiro";
import { lerCaixaAction } from "@/lib/actions/emporio-caixa";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { FinanceiroHoje } from "../_components/financeiro-hoje";
import { LancamentoDiretoForm } from "../_components/lancamento-direto-form";
import { paraCaixasDaLoja } from "../_components/caixas-da-loja";

/** Financeiro do Meu Empório, tela "Hoje": a casa do papel Financeiro. */
export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<{ loja?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { loja: lojaDaUrl = "" } = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/financeiro")) redirect("/emporio");

  const { lojas, loja } = await lerLojaDoTopo(db, user, lojaDaUrl);
  const resumo = await lerResumoHojeAction(db, user, { establishment_id: loja || undefined });
  // Lançamento direto é só de quem tem o papel dinheiro (Financeiro, Gerente geral e Dono): os outros nem veem o botão.
  const podeLancarDireto = pode(papel, "dinheiro");
  const caixaRes = podeLancarDireto ? await lerCaixaAction(db, user) : null;
  const caixa = caixaRes?.ok ? caixaRes.data : { drawers: [], accounts: [] };
  const origens = [
    ...caixa.drawers.map((d) => ({ valor: `loja:${d.establishment_id}`, rotulo: `Gaveta: ${d.name} (${reaisBr(d.balance)})` })),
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

      {resumo.ok ? (
        <FinanceiroHoje resumo={resumo.data} loja={loja} />
      ) : (
        <EmptyState titulo="Não foi possível ler o resumo">{resumo.message}</EmptyState>
      )}
    </div>
  );
}
