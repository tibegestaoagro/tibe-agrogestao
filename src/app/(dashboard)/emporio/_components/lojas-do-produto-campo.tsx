"use client";

import { useId } from "react";

export type LojaDoProduto = { id: string; name: string };

export const DICA_LOJAS = "Em Todas as lojas, uma loja nova entra sozinha.";
export const RECUSA_SEM_LOJA = "Marque pelo menos uma loja, ou escolha Todas as lojas.";

const CONTROLE = "h-4 w-4 border-borda text-primaria-tinta focus:ring-primaria";

/**
 * O controle de "Lojas deste produto" (Q643): `value` nulo é "Todas as lojas". O `Field` é de quem usa;
 * o `id` e os `aria` vão no grupo, que recebe o foco da recusa.
 */
export function LojasDoProdutoCampo({
  id,
  lojas,
  value,
  onChange,
  disabled,
  rotulo = "Lojas deste produto",
  ...aria
}: {
  id: string;
  /** O nome do grupo para o leitor de tela (a conta bancária usa o dela). */
  rotulo?: string;
  lojas: LojaDoProduto[];
  value: string[] | null;
  onChange: (v: string[] | null) => void;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
}) {
  const nome = useId();
  const marcadas = value ?? [];

  return (
    <div id={id} {...aria} role="group" aria-label={rotulo} tabIndex={-1} className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-sm text-texto-secundario">
          <input
            type="radio"
            name={nome}
            checked={value === null}
            disabled={disabled}
            onChange={() => onChange(null)}
            className={CONTROLE}
          />
          Todas as lojas
        </label>
        <label className="flex items-center gap-2 text-sm text-texto-secundario">
          <input
            type="radio"
            name={nome}
            checked={value !== null}
            disabled={disabled}
            onChange={() => onChange(marcadas)}
            className={CONTROLE}
          />
          Só estas
        </label>
      </div>
      {value !== null && (
        <div className="flex flex-col gap-2 border-l border-borda pl-4">
          {lojas.map((l) => (
            <label key={l.id} className="flex items-center gap-2 text-sm text-texto-secundario">
              <input
                type="checkbox"
                checked={value.includes(l.id)}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked ? [...value, l.id] : value.filter((x) => x !== l.id))}
                className={`${CONTROLE} rounded`}
              />
              {l.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
