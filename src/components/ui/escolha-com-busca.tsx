"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { TETO_DE_OPCOES, filtrarOpcoes, type OpcaoDeEscolha } from "@/components/ui/filtrar-opcoes";
import { cn } from "@/lib/utils";

/** O que o `<Field>` do kit passa ao controle, além do `id`. */
export type AriaDoCampo = {
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
};

export type TextosDaEscolha = { vazio: string; busca: string; dica: string; lista: string; semResultado: string };

const CLASSE_DA_OPCAO =
  "flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-left text-sm text-texto hover:bg-superficie-afundada focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta sm:min-h-0";

/** Escolha de um item em lista que cresce com o cadastro (Q615 a Q619); recebe as opções prontas. */
export function EscolhaComBusca({
  id,
  ariaProps,
  opcoes,
  value,
  onChange,
  textos,
  opcaoVazia,
  rotuloDoBotao,
  disabled,
  botaoProps,
}: {
  id: string;
  ariaProps?: AriaDoCampo;
  opcoes: readonly OpcaoDeEscolha[];
  value: string | null;
  onChange: (id: string) => void;
  textos: TextosDaEscolha;
  opcaoVazia?: { rotulo: string; detalhe?: string };
  rotuloDoBotao?: string;
  disabled?: boolean;
  botaoProps?: Record<string, string | number | undefined>;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState("");
  const [destaque, setDestaque] = useState(-1);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const campoDeBusca = useRef<HTMLInputElement>(null);

  const visivel = aberto && !disabled;
  const escolhida = opcoes.find((o) => o.id === value) ?? null;
  const { visiveis, total } = useMemo(
    () => (visivel ? filtrarOpcoes(opcoes, termo, value ? [value] : []) : { visiveis: [], total: 0 }),
    [visivel, opcoes, termo, value],
  );
  const linhas: OpcaoDeEscolha[] =
    opcaoVazia && !termo.trim() ? [{ id: "", ...opcaoVazia }, ...visiveis] : visiveis;
  const idDaLinha = (i: number) => `${id}-opcao-${i}`;
  const ativa = visivel && destaque >= 0 && destaque < linhas.length ? destaque : -1;

  const fechar = useCallback(() => {
    setAberto(false);
    setTermo("");
    setDestaque(-1);
  }, []);

  const fecharEVoltar = useCallback(() => {
    fechar();
    botao.current?.focus();
  }, [fechar]);

  function escolher(novo: string) {
    // Como o `Select` do Radix: reescolher não chama `onChange`, que em algumas telas limpa outros campos.
    if (novo !== (value ?? "")) onChange(novo);
    fecharEVoltar();
  }

  useEffect(() => {
    if (visivel) campoDeBusca.current?.focus();
  }, [visivel]);

  useEffect(() => {
    if (ativa >= 0) document.getElementById(`${id}-opcao-${ativa}`)?.scrollIntoView({ block: "nearest" });
  }, [ativa, id]);

  useEffect(() => {
    if (!visivel) return;
    // No `click`, não no `pointerdown`: o painel é em linha, e fechar antes sobe o que está embaixo e perde o clique.
    // `composedPath` vale mesmo com o alvo já fora do DOM. O foco fica no que a pessoa clicou.
    function aoClicar(e: MouseEvent) {
      if (!raiz.current || e.composedPath().includes(raiz.current)) return;
      // O rótulo do campo clica no botão logo depois: fechar aqui faria a lista reabrir.
      if ((e.target as Element).closest(`label[for="${id}"]`)) return;
      fechar();
    }
    // O Radix ouve o Escape no `document` em captura: só um passo antes, no `window`, o `Sheet` de trás fica aberto.
    // Vale para o foco em qualquer ponto do mesmo `Sheet`; o que abriu por cima dele está fora e fecha sozinho.
    function aoTeclar(e: KeyboardEvent) {
      if (e.key !== "Escape" || !raiz.current) return;
      if (!(raiz.current.closest("[role=dialog]") ?? raiz.current).contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
      fecharEVoltar();
    }
    document.addEventListener("click", aoClicar, true);
    window.addEventListener("keydown", aoTeclar, true);
    return () => {
      document.removeEventListener("click", aoClicar, true);
      window.removeEventListener("keydown", aoTeclar, true);
    };
  }, [visivel, id, fechar, fecharEVoltar]);

  function aoTeclarNaBusca(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (linhas.length === 0) return;
      const passo = e.key === "ArrowDown" ? 1 : -1;
      const proxima = ativa < 0 && passo < 0 ? linhas.length - 1 : ativa + passo;
      setDestaque(Math.min(Math.max(proxima, 0), linhas.length - 1));
      return;
    }
    if (e.key !== "Enter") return;
    // Enter aqui nunca envia o formulário de trás.
    e.preventDefault();
    if (ativa >= 0) escolher(linhas[ativa].id);
    else if (visiveis.length === 1) escolher(visiveis[0].id);
  }

  // Como o gatilho do `Select` do Radix: a seta abre a lista fechada. Aberta, leva à busca.
  function aoTeclarNoBotao(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (visivel) campoDeBusca.current?.focus();
    else setAberto(true);
  }

  return (
    <div ref={raiz} className="space-y-2">
      <button
        {...botaoProps}
        {...ariaProps}
        ref={botao}
        type="button"
        id={id}
        data-escolha-com-busca=""
        // Como o gatilho do `Select` do Radix: o nome é o rótulo do `Field`, e o texto é o valor lido.
        role="combobox"
        aria-controls={visivel ? `${id}-lista` : undefined}
        aria-haspopup="listbox"
        aria-expanded={visivel}
        disabled={disabled}
        onClick={() => (aberto ? fecharEVoltar() : setAberto(true))}
        onKeyDown={aoTeclarNoBotao}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-borda-campo bg-superficie px-3 py-1 text-left text-base shadow-sm sm:min-h-9 sm:text-sm",
          "focus-visible:outline-none focus-visible:border-primaria-tinta focus-visible:ring-2 focus-visible:ring-primaria-tinta/40",
          "disabled:cursor-not-allowed disabled:opacity-50",
          escolhida || (value && rotuloDoBotao !== undefined) ? "text-texto" : "text-texto-discreto",
        )}
      >
        <span className="min-w-0 break-words">
          {rotuloDoBotao ?? escolhida?.rotulo ?? (!value && opcaoVazia ? opcaoVazia.rotulo : textos.vazio)}
        </span>
        <span aria-hidden="true" className="shrink-0 text-texto-secundario">
          {visivel ? "▴" : "▾"}
        </span>
      </button>

      {visivel && (
        <div className="space-y-2 rounded-lg border border-borda p-2">
          <Input
            ref={campoDeBusca}
            type="search"
            aria-label={textos.busca}
            aria-controls={`${id}-lista`}
            aria-activedescendant={ativa >= 0 ? idDaLinha(ativa) : undefined}
            placeholder={textos.dica}
            autoComplete="off"
            value={termo}
            onChange={(e) => {
              setTermo(e.target.value);
              setDestaque(-1);
            }}
            onKeyDown={aoTeclarNaBusca}
          />
          <ul id={`${id}-lista`} role="listbox" aria-label={textos.lista} className="max-h-60 space-y-1 overflow-y-auto">
            {linhas.map((o, i) => {
              const marcada = o.id === (value ?? "");
              return (
                <li key={o.id} role="presentation">
                  <button
                    type="button"
                    id={idDaLinha(i)}
                    role="option"
                    aria-selected={marcada}
                    data-opcao-id={o.id}
                    onClick={() => escolher(o.id)}
                    className={cn(
                      CLASSE_DA_OPCAO,
                      marcada && o.id !== "" && "bg-primaria-suave",
                      i === ativa && "bg-superficie-afundada ring-2 ring-primaria-tinta",
                    )}
                  >
                    <span data-rotulo="" className="font-medium break-words">
                      {o.rotulo}
                    </span>
                    {o.detalhe && <span className="text-xs text-texto-secundario">{o.detalhe}</span>}
                  </button>
                </li>
              );
            })}
            {visiveis.length === 0 && (
              <li role="presentation" className="px-3 py-2 text-sm text-texto-secundario">
                {textos.semResultado}
              </li>
            )}
            {total > TETO_DE_OPCOES && (
              <li role="presentation" className="px-3 py-2 text-sm text-texto-secundario">
                Mostrando {TETO_DE_OPCOES} de {total}. Digite para achar.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
