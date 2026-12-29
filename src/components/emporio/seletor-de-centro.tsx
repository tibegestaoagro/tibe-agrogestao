"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EscolhaComBusca, type AriaDoCampo } from "@/components/ui/escolha-com-busca";
import { apiGet } from "@/lib/client-api";
import type { CentroView } from "@/lib/actions/emporio-centros-de-custo";

export type { AriaDoCampo };

type Folha = { id: string; code: number; code_label: string | null; name: string; caminho: string; pais: string; soPelaFicha: boolean };

/** As folhas ativas do tipo, cada uma com o caminho "Despesas > Pessoal > Salários". */
function folhasDaArvore(centros: CentroView[], tipo: "despesa" | "receita"): Folha[] {
  const porId = new Map(centros.map((c) => [c.id, c]));
  const caminhoDe = (c: CentroView): string[] => {
    const nomes: string[] = [];
    let atual: CentroView | undefined = c;
    // O teto de 20 níveis só protege de um ciclo que o servidor já recusa.
    for (let i = 0; atual && i < 20; i += 1) {
      nomes.unshift(atual.name);
      atual = atual.parent_id ? porId.get(atual.parent_id) : undefined;
    }
    return nomes;
  };
  return centros
    .filter((c) => c.type === tipo && c.active && c.is_leaf && c.parent_id !== null)
    .map((c) => {
      const nomes = caminhoDe(c);
      return {
        id: c.id,
        code: c.code,
        code_label: c.code_label,
        name: c.name,
        caminho: nomes.join(" > "),
        pais: nomes.slice(0, -1).join(" > "),
        soPelaFicha: c.system_key === "estoque_maquinas_usadas",
      };
    });
}

/**
 * O campo "Subcentro" do Empório: só as folhas ativas do tipo, que são quem recebe lançamento (INV-CC-01).
 * `opcional` oferece "Sem subcentro" (`onChange("")`), para quando o servidor usa o nó "A classificar".
 */
export function SeletorDeCentro({
  tipo,
  value,
  onChange,
  id,
  ariaProps,
  opcional = false,
}: {
  tipo: "despesa" | "receita";
  value: string | null;
  onChange: (id: string) => void;
  id: string;
  ariaProps?: AriaDoCampo;
  opcional?: boolean;
}) {
  const [centros, setCentros] = useState<CentroView[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    apiGet<CentroView[]>("/api/v1/emporio/cost-centers")
      .then((res) => {
        if (!vivo) return;
        if (res.ok) setCentros(res.data);
        else setErro(res.message);
      })
      .catch(() => {
        if (vivo) setErro("Sem conexão com o servidor.");
      });
    return () => {
      vivo = false;
    };
  }, [tentativa]);

  const folhas = useMemo(() => (centros ? folhasDaArvore(centros, tipo) : []), [centros, tipo]);
  // O estoque de máquinas só recebe lançamento pela ficha: não se oferece, mas o que já está nele mostra o nome.
  const opcoes = useMemo(
    () =>
      folhas
        .filter((f) => !f.soPelaFicha)
        .map((f) => ({
          id: f.id,
          rotulo: `${f.code_label ?? f.code} ${f.name}`,
          detalhe: f.pais,
          busca: `${f.code} ${f.code_label ?? ""} ${f.caminho}`,
        })),
    [folhas],
  );
  const escolhida = folhas.find((f) => f.id === value) ?? null;

  const rotuloDoBotao = erro
    ? "Não foi possível ler os subcentros"
    : centros === null
      ? "Carregando os subcentros..."
      : escolhida
        ? `${escolhida.code_label ?? escolhida.code} ${escolhida.caminho}`
        : value
          ? "Subcentro que não aceita mais lançamento: escolha outro"
          : opcional
            ? "Sem subcentro (A classificar)"
            : "Escolha o subcentro";

  return (
    <div className="space-y-2">
      <EscolhaComBusca
        id={id}
        ariaProps={ariaProps}
        opcoes={opcoes}
        value={value}
        onChange={onChange}
        textos={{
          vazio: "Escolha o subcentro",
          busca: "Pesquisar subcentro por código ou nome",
          dica: "Código ou nome",
          lista: "Subcentros",
          semResultado: erro
            ? "Os subcentros não foram lidos. Use Tentar de novo."
            : opcoes.length === 0
              ? "Nenhum subcentro aceita lançamento deste tipo. Crie um em Centros de custo."
              : "Nenhum subcentro com esse código ou nome.",
        }}
        opcaoVazia={opcional ? { rotulo: "Sem subcentro", detalhe: "O servidor usa o subcentro A classificar." } : undefined}
        rotuloDoBotao={rotuloDoBotao}
        // Com erro de leitura ele fica ligado: a recusa do envio põe o foco aqui.
        disabled={centros === null && !erro}
      />

      {erro && (
        <div role="alert" className="space-y-2 rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
          <p>{erro}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => {
              setErro(null);
              setTentativa((n) => n + 1);
            }}>
            Tentar de novo
          </Button>
        </div>
      )}
    </div>
  );
}
