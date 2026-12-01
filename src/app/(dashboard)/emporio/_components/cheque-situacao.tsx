import { Badge } from "@/components/ui/badge";
import type { ChequeView } from "@/lib/actions/emporio-caixa";
import { CHEQUE_SITUACAO_ROTULO } from "./venda-rotulos";

/**
 * A situação do cheque numa linha da carteira: o rótulo, o "A completar", quantas vezes o cheque voltou do banco
 * e voltou a ser apresentado (reapresentado) e o fornecedor que o recebeu (repassado).
 */
export function SituacaoDoCheque({ c }: { c: ChequeView }) {
  return (
    <>
      <Badge variant={c.status === "depositado" ? "blue" : c.status === "repassado" ? "gray" : "amber"}>
        {CHEQUE_SITUACAO_ROTULO[c.status] ?? c.status}
      </Badge>
      {c.incomplete && (
        <Badge variant="red" className="ml-1">
          A completar
        </Badge>
      )}
      {c.status === "reapresentado" && c.represent_count > 0 && (
        <span className="block text-xs text-texto-secundario">
          Voltou do banco {c.represent_count} {c.represent_count === 1 ? "vez" : "vezes"}
        </span>
      )}
      {c.status === "repassado" && (
        <span className="block text-xs text-texto-secundario">
          {c.supplier_name ? `Repassado a ${c.supplier_name}` : "Repassado a um fornecedor"}
          {c.passed_at ? ` em ${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(c.passed_at))}` : ""}
        </span>
      )}
    </>
  );
}
