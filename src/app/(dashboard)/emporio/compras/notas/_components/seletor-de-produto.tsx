"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import type { AriaDoCampo } from "@/components/emporio/seletor-de-centro";
import { cn } from "@/lib/utils";

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * O campo "Produto" do lançamento da nota (Q546): busca por nome sem acento nem maiúscula, no padrão do
 * `SeletorDeCentro`. `id` e `ariaProps` vêm do `<Field>`: é no botão que cai o foco da recusa.
 */
export function SeletorDeProduto({
  item,
  produtos,
  value,
  onChange,
  id,
  ariaProps,
}: {
  /** Número do item da nota, para o nome do controle. */
  item: number;
  produtos: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
  id: string;
  ariaProps?: AriaDoCampo;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState("");
  const campoDeBusca = useRef<HTMLInputElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const escolhido = produtos.find((p) => p.id === value) ?? null;
  const t = semAcento(termo.trim());
  const visiveis = t ? produtos.filter((p) => semAcento(p.name).includes(t)) : produtos;

  useEffect(() => {
    if (aberto) campoDeBusca.current?.focus();
  }, [aberto]);

  function fechar() {
    setAberto(false);
    setTermo("");
    botao.current?.focus();
  }

  function escolher(novo: string) {
    onChange(novo);
    fechar();
  }

  return (
    <div className="space-y-2">
      <button
        ref={botao}
        type="button"
        id={id}
        {...ariaProps}
        data-produto-do-item={item}
        aria-label={`Produto do item ${item}: ${escolhido?.name ?? "não escolhido"}`}
        aria-expanded={aberto}
        aria-haspopup="listbox"
        onClick={() => setAberto((a) => !a)}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-borda-campo bg-superficie px-3 py-1 text-left text-base shadow-sm sm:min-h-9 sm:text-sm",
          "focus-visible:outline-none focus-visible:border-primaria-tinta focus-visible:ring-2 focus-visible:ring-primaria-tinta/40",
          escolhido ? "text-texto" : "text-texto-discreto",
        )}
      >
        <span className="min-w-0 break-words">{escolhido?.name ?? "Escolha o produto"}</span>
        <span aria-hidden="true" className="shrink-0 text-texto-secundario">
          {aberto ? "▴" : "▾"}
        </span>
      </button>

      {aberto && (
        <div className="space-y-2 rounded-lg border border-borda p-2">
          <Input
            ref={campoDeBusca}
            type="search"
            aria-label="Pesquisar produto pelo nome"
            placeholder="Nome do produto"
            autoComplete="off"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // Fecha só a lista: o Escape não pode levar o painel junto.
                e.preventDefault();
                e.stopPropagation();
                fechar();
              }
              if (e.key !== "Enter") return;
              // Enter aqui nunca envia o formulário de trás; com um resultado só, escolhe.
              e.preventDefault();
              if (visiveis.length === 1) escolher(visiveis[0].id);
            }}
          />
          <ul role="listbox" aria-label="Produtos" className="max-h-60 space-y-1 overflow-y-auto">
            {visiveis.map((p) => (
              <li key={p.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={p.id === value}
                  onClick={() => escolher(p.id)}
                  className={cn(
                    "flex min-h-11 w-full items-center rounded-md px-3 py-2 text-left text-sm text-texto hover:bg-superficie-afundada focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta sm:min-h-0",
                    p.id === value && "bg-primaria-suave",
                  )}
                >
                  {p.name}
                </button>
              </li>
            ))}
            {visiveis.length === 0 && (
              <li role="presentation" className="px-3 py-2 text-sm text-texto-secundario">
                Nenhum produto com esse nome.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
