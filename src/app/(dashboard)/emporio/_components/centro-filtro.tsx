"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";

const TODOS = "__todos__";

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
      <Select value={centro || TODOS} onValueChange={(v) => ir(v === TODOS ? "" : v)}>
        <SelectTrigger aria-label="Filtrar por subcentro">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todos os subcentros</SelectItem>
          {centros.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
