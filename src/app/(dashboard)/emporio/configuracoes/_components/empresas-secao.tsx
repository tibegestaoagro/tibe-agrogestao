import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { EmpresaView } from "@/lib/actions/emporio-empresas";
import { ArquivarBotao } from "../../_components/arquivar-botao";
import { EmpresaForm } from "./empresa-form";

/** 00.000.000/0000-00. O campo guarda o CNPJ sem máscara; `mascararDocumento` é de client, e esta seção roda no servidor. */
function cnpjFormatado(c: string): string {
  return c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * "Empresas": o CNPJ dono das lojas e das contas bancárias. Dono e Gerente geral
 * criam, editam e arquivam; o Financeiro só lê (a página decide quem vê a seção).
 */
export function EmpresasSecao({ empresas, podeEditarConta }: { empresas: EmpresaView[]; podeEditarConta: boolean }) {
  return (
    <section id="empresas" className="scroll-mt-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-texto">Empresas</h2>
        {podeEditarConta && <EmpresaForm />}
      </div>
      {empresas.length === 0 ? (
        <EmptyState titulo="Nenhuma empresa cadastrada">
          A empresa nasce com a primeira loja.{podeEditarConta && " Você também pode cadastrar uma agora."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-borda rounded-lg border border-borda bg-superficie">
          {empresas.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-texto">{e.name}</span>
                  <Badge variant={e.archived_at ? "gray" : "green"}>{e.archived_at ? "Arquivada" : "Ativa"}</Badge>
                </div>
                <p className="text-sm text-texto-secundario">
                  {e.document ? cnpjFormatado(e.document) : "CNPJ não informado"}
                  {" · "}
                  {plural(e.establishments_count, "loja", "lojas")}
                  {" · "}
                  {plural(e.bank_accounts_count, "conta bancária", "contas bancárias")}
                </p>
              </div>
              {podeEditarConta && !e.archived_at && (
                <div className="flex flex-wrap gap-2">
                  <EmpresaForm empresa={{ id: e.id, name: e.name, document: e.document }} />
                  <ArquivarBotao url={`/api/v1/emporio/companies/${e.id}/archive`} arquivado={false} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
