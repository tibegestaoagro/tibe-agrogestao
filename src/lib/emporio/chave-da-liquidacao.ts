/**
 * A chave de operação da liquidação (`EmporioSettlement.operation_key`) leva um prefixo pelo tipo, porque a unique do
 * banco é por `(tenant_id, operation_key)` e a mesma chave do cliente em pagar e em receber colidia e subia 500.
 * O estorno já usava `estorno:` (em `emporio-estornos.ts`). Toda leitura de repetição usa a chave prefixada.
 */

export const chaveDaLiquidacaoDePagar = (chave: string) => `pagar:${chave}`;
export const chaveDaLiquidacaoDeReceber = (chave: string) => `receber:${chave}`;

/**
 * Janela de migração (`20261202140000_emporio_prefixo_das_liquidacoes`): uma baixa gravada pelo código ANTIGO entre migrar
 * e publicar guarda a chave crua. A busca de repetição olha a chave prefixada e também a crua, para a repetição dela não pagar
 * duas vezes. A gravação nova sempre usa o prefixo.
 */
export const chavesDaLiquidacao = (kind: "pagar" | "receber", chave: string): string[] => [
  kind === "pagar" ? chaveDaLiquidacaoDePagar(chave) : chaveDaLiquidacaoDeReceber(chave),
  chave,
];

/** As origens do pagamento gravadas na liquidação (`notes`), para comparar a repetição quando a baixa não moveu caixa. */
export function notaDasOrigens(origens: { lojaId: string | null; contaId: string | null }[]): string {
  return `origens:${origens.map((o) => (o.lojaId ? `l=${o.lojaId}` : `c=${o.contaId}`)).join(",")}`;
}

/** Lê o que `notaDasOrigens` gravou; vazio se a nota não é dessa forma (liquidações de antes). */
export function lerNotaDasOrigens(nota: string | null): { establishment_id: string | null; bank_account_id: string | null }[] {
  if (!nota || !nota.startsWith("origens:")) return [];
  return nota
    .slice("origens:".length)
    .split(",")
    .flatMap((p) => {
      const [tipo, id] = p.split("=");
      if (!id) return [];
      return [{ establishment_id: tipo === "l" ? id : null, bank_account_id: tipo === "c" ? id : null }];
    });
}
