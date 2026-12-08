import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import type { FiltrosDaPosicao } from "../../_components/caixa-posicoes";
import { ExtratoDaUrl } from "../../_components/extrato-da-url";
import { lerEmpresaDaUrl } from "../../_components/empresa-da-url";

export default async function ExtratoPage({ searchParams }: { searchParams: Promise<FiltrosDaPosicao> }) {
  const user = await requireFeaturePage("emporio");
  const q = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  // O extrato é do Financeiro (ação `dinheiro`), a mesma regra que ele tinha dentro do Caixa.
  if (!pode(papel, "dinheiro")) redirect("/emporio/caixa");
  const { empresa } = await lerEmpresaDaUrl(db, user, q.empresa);
  return <ExtratoDaUrl db={db} user={user} papel={papel} q={q} empresa={empresa} />;
}
