"use client";

import { Button } from "@/components/ui/button";
import { vendedorPelaTecla } from "@/lib/emporio/balcao-tela";

/**
 * O vendedor do Caixa em botões (Q168, Q169): quem atende escolhe a cada venda, sem padrão, e o
 * dígito de 1 a 9 escolhe o vendedor daquela posição (o 0 é "Sem vendedor", que desde a Onda C é uma escolha
 * válida). O contêiner leva o `id` e o `aria` do `<Field>` de `seller_id` (`tabIndex={-1}`): é nele que cai o F8
 * e o foco da recusa.
 */
export function VendedorDoBalcao({
  id,
  aria,
  vendedores,
  valor,
  aoEscolher,
}: {
  id: string;
  aria: Record<string, string | boolean | undefined>;
  vendedores: { id: string; name: string }[];
  valor: string;
  aoEscolher: (id: string) => void;
}) {
  // "Sem vendedor" é a primeira opção do grupo (id vazio), para as setas e o Tab passarem por ela também.
  const opcoes = [{ id: "", name: "Sem vendedor" }, ...vendedores];
  return (
    <div
      id={id}
      tabIndex={-1}
      role="radiogroup"
      aria-label="Vendedor"
      {...aria}
      className="flex flex-wrap gap-2"
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        // As setas andam e escolhem, como num grupo de rádios: uma parada de Tab só para o grupo.
        const passo = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (passo) {
          e.preventDefault();
          const atual = opcoes.findIndex((u) => u.id === valor);
          const proximo = (atual + passo + opcoes.length) % opcoes.length;
          aoEscolher(opcoes[proximo].id);
          e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")[proximo]?.focus();
          return;
        }
        const escolhido = e.key === "0" ? "" : vendedorPelaTecla(vendedores, e.key);
        if (escolhido === null) return;
        e.preventDefault();
        aoEscolher(escolhido);
      }}
    >
      {opcoes.map((u, n) => (
        <Button
          key={u.id || "sem-vendedor"}
          type="button"
          role="radio"
          aria-checked={valor === u.id}
          tabIndex={valor === u.id ? 0 : -1}
          size="sm"
          variant={valor === u.id ? "default" : "outline"}
          onClick={() => aoEscolher(u.id)}
        >
          {n === 0 ? u.name : n <= 9 ? `${n} ${u.name}` : u.name}
        </Button>
      ))}
    </div>
  );
}
