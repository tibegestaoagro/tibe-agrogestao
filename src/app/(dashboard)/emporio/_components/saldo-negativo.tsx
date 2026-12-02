import { reaisBr } from "@/lib/numero-br";

export type SaldoNegativo = { atual: number; resultante: number };

/**
 * Q402: a saída de conta bancária sem saldo volta como 409 `SALDO_NEGATIVO_CONFIRMAR` com os dois saldos
 * em `details`. Devolve os números quando a recusa é essa, e nulo para qualquer outra.
 */
export function lerSaldoNegativo(res: { code: string; details?: Record<string, unknown> }): SaldoNegativo | null {
  if (res.code !== "SALDO_NEGATIVO_CONFIRMAR") return null;
  const atual = res.details?.saldo_atual;
  const resultante = res.details?.saldo_resultante;
  if (typeof atual !== "number" || typeof resultante !== "number") return null;
  return { atual, resultante };
}

/** O aviso dentro do painel: o botão de enviar passa a dizer "Confirmar mesmo assim". */
export function AvisoDeSaldoNegativo({ saldo, depoisDe = "pagamento" }: { saldo: SaldoNegativo; depoisDe?: "pagamento" | "estorno" | "transferência" | "devolução" }) {
  return (
    <p role="alert" className="rounded-md border border-atencao-tinta/30 bg-atencao-suave p-3 text-sm text-atencao-tinta">
      Saldo atual <span className="whitespace-nowrap">{reaisBr(saldo.atual)}</span>. Depois {depoisDe === "transferência" || depoisDe === "devolução" ? "desta" : "deste"} {depoisDe}:{" "}
      <span className="whitespace-nowrap">{reaisBr(saldo.resultante)}</span>. A conta vai ficar negativa.
    </p>
  );
}
