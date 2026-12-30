"use client";

import type { AriaDoCampo } from "@/components/ui/escolha-com-busca";

/** As caixinhas de segmento de um produto; só os ativos entram em `segmentos` (Q634). */
export function SegmentosDoProdutoCampo({
  id,
  ariaProps,
  segmentos,
  valor,
  onChange,
  disabled,
}: {
  id: string;
  ariaProps?: AriaDoCampo;
  segmentos: { id: string; name: string }[];
  valor: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <div id={id} {...ariaProps} role="group" aria-label="Segmentos" tabIndex={-1} className="flex flex-wrap gap-x-4 gap-y-2">
      {segmentos.map((s) => (
        <label key={s.id} className="flex min-h-11 items-center gap-2 text-sm text-texto-secundario sm:min-h-0">
          <input
            type="checkbox"
            checked={valor.includes(s.id)}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked ? [...valor, s.id] : valor.filter((x) => x !== s.id))}
            className="h-4 w-4 shrink-0 rounded border-borda text-primaria-tinta focus:ring-primaria"
          />
          <span className="break-words">{s.name}</span>
        </label>
      ))}
    </div>
  );
}
