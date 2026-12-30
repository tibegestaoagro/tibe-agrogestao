import type { ResultadoDaLojaView } from "@/lib/actions/emporio-resultado";
import { lerMes } from "@/lib/emporio/mes";
import { rotuloDoMes } from "./meses";

const diaMes = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

/**
 * C120: o aviso no topo da aba Resultado quando o quadro vem do retrato do fechamento econômico. Com todas as lojas do
 * quadro congeladas (ou uma loja escolhida e congelada), diz de quando é o retrato e quem fechou. Em "Todas as lojas"
 * com só parte congelada, diz quantas. Sem nada congelado, não mostra nada.
 */
export function ResultadoFechadoAviso({ r, mes }: { r: Pick<ResultadoDaLojaView, "frozen" | "stores">; mes: string }) {
  const congeladas = r.frozen ?? [];
  if (congeladas.length === 0) return null;
  const total = r.stores?.length ?? 1;
  const civil = lerMes(mes);
  const mesTexto = civil ? rotuloDoMes(civil) : mes;
  const primeira = congeladas[0];
  const parcial = congeladas.length < total;

  return (
    <div role="status" className="rounded-lg border border-primaria-tinta/30 bg-primaria-suave p-4 text-sm text-primaria-tinta">
      {parcial ? (
        <p className="font-semibold">
          {congeladas.length} de {total} lojas com o resultado fechado.
        </p>
      ) : (
        <p className="font-semibold">
          O resultado de {mesTexto} está fechado (retrato de {diaMes.format(new Date(primeira.closed_at))}
          {primeira.closed_by ? ` por ${primeira.closed_by}` : ""}). Estes números não mudam até alguém reabrir o mês.
        </p>
      )}
    </div>
  );
}

/** Embaixo das listas de produtos e de margem negativa, que seguem calculadas na hora (Q432). */
export function ResultadoListasCalculadasNota() {
  return (
    <p className="text-xs text-texto-secundario">
      Estas listas são calculadas agora; o quadro acima é o retrato do fechamento.
    </p>
  );
}
