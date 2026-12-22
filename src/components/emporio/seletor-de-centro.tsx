"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGet } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { CentroView } from "@/lib/actions/emporio-centros-de-custo";

/** O que o `<Field>` do kit passa ao controle, além do `id`. */
export type AriaDoCampo = {
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
};

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

type Opcao = { id: string; code: number; code_label: string | null; name: string; caminho: string; pais: string; soPelaFicha: boolean };

/** As folhas ativas do tipo, cada uma com o caminho "Despesas > Pessoal > Salários". */
function opcoesDaArvore(centros: CentroView[], tipo: "despesa" | "receita"): Opcao[] {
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
 * O campo "Subcentro" dos formulários do Empório: só as folhas ativas do tipo,
 * com pesquisa por código e nome, mostrando o caminho inteiro. Quem recebe
 * lançamento é folha (INV-CC-01), então nada que não aceite lançamento aparece.
 *
 * `id` e `ariaProps` vêm do `<Field>`: é no botão que cai o foco quando o
 * servidor recusa o subcentro. A árvore é lida da API ao montar (o painel só
 * monta ao abrir), então uma árvore mexida há pouco já vem atualizada.
 *
 * `opcional`: oferece "Sem subcentro" (`onChange("")`), para os formulários em
 * que o servidor usa o nó "A classificar" quando nada é escolhido.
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
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState("");
  const campoDeBusca = useRef<HTMLInputElement>(null);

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

  const opcoes = useMemo(() => (centros ? opcoesDaArvore(centros, tipo) : []), [centros, tipo]);
  const escolhida = opcoes.find((o) => o.id === value) ?? null;
  const visiveis = useMemo(() => {
    const t = semAcento(termo.trim());
    // O estoque de máquinas só recebe lançamento pela ficha: não se oferece, mas o que já está nele mostra o nome.
    const oferecidas = opcoes.filter((o) => !o.soPelaFicha);
    if (!t) return oferecidas;
    return oferecidas.filter((o) => semAcento(`${o.code} ${o.code_label ?? ""} ${o.name} ${o.caminho}`).includes(t));
  }, [opcoes, termo]);

  function escolher(novo: string) {
    onChange(novo);
    setAberto(false);
    setTermo("");
  }

  useEffect(() => {
    if (aberto) campoDeBusca.current?.focus();
  }, [aberto]);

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
      <button
        type="button"
        id={id}
        {...ariaProps}
        aria-expanded={aberto}
        aria-haspopup="listbox"
        disabled={centros === null && !erro}
        onClick={() => setAberto((a) => !a)}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-borda-campo bg-superficie px-3 py-1 text-left text-base shadow-sm sm:min-h-9 sm:text-sm",
          "focus-visible:outline-none focus-visible:border-primaria-tinta focus-visible:ring-2 focus-visible:ring-primaria-tinta/40",
          "disabled:cursor-not-allowed disabled:opacity-50",
          escolhida ? "text-texto" : "text-texto-discreto",
        )}
      >
        <span className="min-w-0 break-words">{rotuloDoBotao}</span>
        <span aria-hidden="true" className="shrink-0 text-texto-secundario">
          {aberto ? "▴" : "▾"}
        </span>
      </button>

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

      {aberto && centros !== null && (
        <div className="space-y-2 rounded-lg border border-borda p-2">
          <Input
            ref={campoDeBusca}
            type="search"
            aria-label="Pesquisar subcentro por código ou nome"
            placeholder="Código ou nome"
            autoComplete="off"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // Fecha só a lista: o Escape não pode levar o painel junto.
                e.preventDefault();
                e.stopPropagation();
                setAberto(false);
              }
              if (e.key !== "Enter") return;
              // Enter aqui nunca envia o formulário de trás; com um resultado só, escolhe.
              e.preventDefault();
              if (visiveis.length === 1) escolher(visiveis[0].id);
            }}
          />
          <ul role="listbox" aria-label="Subcentros" className="max-h-60 space-y-1 overflow-y-auto">
            {opcional && (
              <li role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={!value}
                  onClick={() => escolher("")}
                  className="flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-left text-sm text-texto hover:bg-superficie-afundada focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta sm:min-h-0"
                >
                  Sem subcentro
                  <span className="text-xs text-texto-secundario">O servidor usa o subcentro A classificar.</span>
                </button>
              </li>
            )}
            {visiveis.map((o) => (
              <li key={o.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={o.id === value}
                  onClick={() => escolher(o.id)}
                  className={cn(
                    "flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-left text-sm text-texto hover:bg-superficie-afundada focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta sm:min-h-0",
                    o.id === value && "bg-primaria-suave",
                  )}
                >
                  <span className="font-medium">
                    {o.code_label ?? o.code} {o.name}
                  </span>
                  <span className="text-xs text-texto-secundario">{o.pais}</span>
                </button>
              </li>
            ))}
            {visiveis.length === 0 && (
              <li role="presentation" className="px-3 py-2 text-sm text-texto-secundario">
                {opcoes.every((o) => o.soPelaFicha)
                  ? "Nenhum subcentro aceita lançamento deste tipo. Crie um em Centros de custo."
                  : "Nenhum subcentro com esse código ou nome."}
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
