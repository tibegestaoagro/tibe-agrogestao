import Link from "next/link";
import type { TenantPrismaClient } from "@/lib/prisma";
import { pode, type PapelContexto } from "@/lib/emporio/papel";
import { enderecoDoCaixa } from "@/lib/emporio/dinheiro-telas";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { listarEstabelecimentosAction, type Ator } from "@/lib/actions/emporio-catalogo";
import {
  lerExtratoAction,
  lerExtratoConsolidadoAction,
  lerResumoHojeAction,
  MAXIMO_DE_LUGARES_DO_EXTRATO,
} from "@/lib/actions/emporio-financeiro";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "./cabecalho-da-tela";
import { periodoDaUrl, type FiltrosDaPosicao } from "./caixa-posicoes";
import { ExtratoDoLugar, ExtratoPeriodo } from "./financeiro-extrato";
import { ExtratoConsolidado } from "./financeiro-extrato-consolidado";
import { RelatorioAcoes, consulta } from "./relatorio-acoes";
import { idDoClientePadrao } from "./cliente-padrao";

/**
 * O extrato de um lugar (ou de vários juntos) em página própria, focado: o mesmo recorte, as mesmas leituras e
 * os mesmos componentes que ele tinha dentro do Caixa. `?lugar=<tipo>:<id>` abre um lugar, `?lugares=` junta
 * vários, e `?conta=<id>` segue valendo como `conta:<id>` (links antigos).
 */
export async function ExtratoDaUrl({
  db,
  user,
  papel,
  q,
  empresa = "",
}: {
  db: TenantPrismaClient;
  user: Ator;
  papel: PapelContexto;
  q: FiltrosDaPosicao;
  /** A empresa escolhida ("" = todas): vai ao servidor como `company_id`, que recorta os números. */
  empresa?: string;
}) {
  const lojasRes = await listarEstabelecimentosAction(db, user);
  // Com empresa escolhida, só as lojas dela: a de outra empresa o servidor recusaria (404).
  const lojas = lojasRes.ok ? lojasRes.data.filter((l) => !empresa || l.company_id === empresa) : [];
  const loja = lojas.some((l) => l.id === q.loja) ? (q.loja as string) : "";
  const companyId = empresa || undefined;
  const resumo = await lerResumoHojeAction(db, user, { establishment_id: loja || undefined, company_id: companyId });
  const posicoes = resumo.ok ? resumo.data.positions : [];

  // Dois ou mais lugares abrem o extrato junto; um só volta ao extrato simples. Um lugar fora da lista é ignorado.
  const pedidosJuntos = [
    ...new Set(
      (Array.isArray(q.lugares) ? q.lugares : q.lugares ? [q.lugares] : [])
        .flatMap((s) => s.split(","))
        .map((s) => s.trim())
        .filter((k) => posicoes.some((p) => `${p.kind}:${p.id}` === k)),
    ),
  ].slice(0, MAXIMO_DE_LUGARES_DO_EXTRATO);
  const juntos = pedidosJuntos.length >= 2 ? pedidosJuntos : [];
  const pedido = juntos.length > 0 ? "" : pedidosJuntos[0] || q.lugar || (q.conta ? `conta:${q.conta}` : "");
  const lugarEscolhido = posicoes.find((p) => `${p.kind}:${p.id}` === pedido);
  const lugar = lugarEscolhido ? pedido : "";
  const hoje = hojeEmBrasilia();
  const { de, ate } = periodoDaUrl(q, hoje);
  const ehConta = lugarEscolhido?.kind === "conta";
  // O filtro por origem do carimbo (Entrega 5, C49): `sem`, `manual` ou `ofx`; outro valor na URL vale como sem filtro.
  const origemDoCarimbo: "" | "sem" | "manual" | "ofx" =
    ehConta && (q.carimbo === "sem" || q.carimbo === "manual" || q.carimbo === "ofx") ? q.carimbo : "";
  const extrato = lugarEscolhido
    ? await lerExtratoAction(db, user, {
        lugar: { kind: lugarEscolhido.kind, id: lugarEscolhido.id },
        de: new Date(`${de}T00:00:00Z`),
        ate: new Date(`${ate}T00:00:00Z`),
        origem_carimbo: origemDoCarimbo || undefined,
        company_id: companyId,
      })
    : null;
  const consolidado =
    juntos.length > 0
      ? await lerExtratoConsolidadoAction(db, user, {
          lugares: juntos.map((k) => ({ kind: k.slice(0, k.indexOf(":")) as "conta" | "gaveta" | "gerencia", id: k.slice(k.indexOf(":") + 1) })),
          de: new Date(`${de}T00:00:00Z`),
          ate: new Date(`${ate}T00:00:00Z`),
          company_id: companyId,
        })
      : null;
  // As duas saídas do extrato (planilha da rota e folha A4) valem para o mesmo recorte que a tela mostra.
  const lugaresDoExtrato = juntos.length > 0 ? juntos : lugarEscolhido ? [pedido] : [];
  const csvDoExtrato = `/api/v1/emporio/finance/statement${consulta({ places: lugaresDoExtrato.join(","), de, ate, company_id: companyId, format: "csv" })}`;
  const imprimirOExtrato = `/emporio/imprimir/relatorio/extrato${consulta({ lugares: lugaresDoExtrato.join(","), de, ate, empresa: companyId })}`;
  // Q697: volta com a loja como veio na URL ("todas" inclusive), nunca a resolvida.
  const voltar = enderecoDoCaixa("contas", { empresa: companyId, de: q.de, ate: q.ate }, q.loja);

  const titulo = consolidado ? `Extrato de ${juntos.length} lugares` : lugarEscolhido ? `Extrato: ${lugarEscolhido.name}` : "Extrato";
  const cabecalho = (
    <CabecalhoDaTela
      titulo={titulo}
      caminho={[{ rotulo: "Caixa", href: voltar }]}
      ajuda="O extrato de um lugar do dinheiro no período: cada movimento com o saldo de abertura e o de fechamento. O saldo é sempre a soma dos movimentos."
      acoes={
        <Button asChild variant="outline">
          <Link href={voltar}>Voltar ao Caixa</Link>
        </Button>
      }
    />
  );

  if (!lugarEscolhido && !consolidado) {
    return (
      <div className="space-y-6">
        {cabecalho}
        <EmptyState titulo="Escolha um lugar">
          Abra o extrato pelo botão Ver extrato, na lista de saldos do Caixa.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {cabecalho}
      <div className="space-y-3">
        <ExtratoPeriodo
          loja={q.loja === "todas" ? "todas" : loja}
          lugar={lugar}
          lugares={juntos.join(",")}
          de={de}
          ate={ate}
          mostrarFiltroCarimbo={ehConta}
          origemDoCarimbo={origemDoCarimbo}
          preservar={{ empresa: companyId }}
        />
        {(consolidado ? consolidado.ok : extrato?.ok) && <RelatorioAcoes csvHref={csvDoExtrato} imprimirHref={imprimirOExtrato} />}
        {consolidado ? (
          consolidado.ok ? (
            <ExtratoConsolidado extrato={consolidado.data} />
          ) : (
            <p role="alert" className="text-sm text-perigo-tinta">
              {consolidado.message}
            </p>
          )
        ) : extrato && extrato.ok ? (
          <ExtratoDoLugar
            extrato={extrato.data}
            hoje={hoje}
            ate={ate}
            podeCarimbar={pode(papel, "dinheiro")}
            origemFiltrada={origemDoCarimbo}
            padraoId={await idDoClientePadrao(db)}
            loja={q.loja}
          />
        ) : (
          <p role="alert" className="text-sm text-perigo-tinta">
            {extrato ? extrato.message : ""}
          </p>
        )}
      </div>
    </div>
  );
}
