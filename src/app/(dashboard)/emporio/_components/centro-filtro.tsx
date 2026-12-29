"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";

const TEXTOS = {
  // Só aparece com um `?centro=` que não está na lista: dizer "Todos" esconderia o filtro aplicado.
  vazio: "Subcentro fora da lista",
  busca: "Pesquisar subcentro",
  dica: "Nome",
  lista: "Subcentros",
  semResultado: "Nada com esse nome.",
};

/**
 * O filtro de subcentro (`?centro=`) da lista A pagar. Vive na URL e a página
 * server relê; o resto da query (loja, período, cartão ativo) fica como está.
 */
export function CentroFiltro({
  centros,
  centro,
}: {
  centros: { id: string; rotulo: string }[];
  centro: string;
}) {
  const router = useRouter();
  const caminho = usePathname();
  const atual = useSearchParams();

  function ir(novo: string) {
    const p = new URLSearchParams(atual.toString());
    if (novo) p.set("centro", novo);
    else p.delete("centro");
    const s = p.toString();
    router.push(s ? `${caminho}?${s}` : caminho);
  }

  return (
    <div className="sm:max-w-sm">
      <EscolhaComBusca
        id="filtro-subcentro"
        botaoProps={{ "aria-label": "Filtrar por subcentro" }}
        opcoes={centros}
        value={centro}
        onChange={ir}
        textos={TEXTOS}
        opcaoVazia={{ rotulo: "Todos os subcentros" }}
      />
    </div>
  );
}
