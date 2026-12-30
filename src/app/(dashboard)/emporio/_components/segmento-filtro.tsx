"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import type { SegmentoDoProduto } from "@/lib/emporio/segmentos-do-produto";

const TEXTOS = {
  // Só aparece com um `?segmento=` que não está na lista: dizer "Todos" esconderia o filtro aplicado (D13).
  vazio: "Segmento fora da lista",
  busca: "Pesquisar segmento",
  dica: "Nome",
  lista: "Segmentos",
  semResultado: "Nada com esse nome.",
};

/**
 * O filtro de segmento (`?segmento=`, com "sem" para sem segmento). Vive na URL e a
 * página server relê; trocar volta para a página 1 (D16).
 */
export function SegmentoFiltro({ segmentos, segmento }: { segmentos: SegmentoDoProduto[]; segmento: string }) {
  const router = useRouter();
  const caminho = usePathname();
  const atual = useSearchParams();
  const arquivado = segmentos.find((s) => s.archived && s.id === segmento);
  const opcoes = [
    { id: "sem", rotulo: "Sem segmento" },
    ...segmentos.filter((s) => !s.archived).map((s) => ({ id: s.id, rotulo: s.name })),
  ];

  function ir(novo: string) {
    const p = new URLSearchParams(atual.toString());
    if (novo) p.set("segmento", novo);
    else p.delete("segmento");
    p.delete("pagina");
    const s = p.toString();
    router.push(s ? `${caminho}?${s}` : caminho);
  }

  return (
    <div className="sm:max-w-sm">
      <EscolhaComBusca
        id="filtro-segmento"
        botaoProps={{ "aria-label": "Filtrar por segmento" }}
        opcoes={opcoes}
        value={segmento}
        onChange={ir}
        rotuloDoBotao={arquivado ? `${arquivado.name} (arquivado)` : undefined}
        textos={TEXTOS}
        opcaoVazia={{ rotulo: "Todos os segmentos" }}
      />
    </div>
  );
}
