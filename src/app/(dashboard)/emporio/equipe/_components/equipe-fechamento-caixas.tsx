"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAviso } from "@/components/ui/toast";
import { apiPatch } from "@/lib/client-api";

const PERMISSOES = [
  { id: "fechar_financeiro", rotulo: "Fechar o financeiro" },
  { id: "reabrir_financeiro", rotulo: "Reabrir o financeiro" },
  { id: "fechar_economico", rotulo: "Fechar o resultado" },
  { id: "reabrir_economico", rotulo: "Reabrir o resultado" },
] as const;

/**
 * As quatro caixas de fechar e reabrir mês do Financeiro (C105). Marcada é "pode"; o que está desmarcado vai para
 * `denied` no servidor. Só o Dono muda: para os outros as caixas aparecem travadas. Grava a cada toque.
 */
export function EquipeFechamentoCaixas({
  userId,
  nome,
  negadas,
  podeMudar,
}: {
  userId: string;
  nome: string;
  negadas: string[];
  podeMudar: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const [denied, setDenied] = useState<string[]>(negadas);
  const [gravando, setGravando] = useState(false);

  async function mudar(id: string, pode: boolean) {
    const novas = pode ? denied.filter((d) => d !== id) : [...denied, id];
    const antes = denied;
    setDenied(novas);
    setGravando(true);
    const res = await apiPatch(`/api/v1/emporio/team/${encodeURIComponent(userId)}/close-permissions`, { denied: novas });
    setGravando(false);
    if (!res.ok) {
      setDenied(antes);
      aviso.erro(res.message);
      return;
    }
    router.refresh();
  }

  return (
    <fieldset className="space-y-1" disabled={!podeMudar || gravando}>
      <legend className="sr-only">Fechamento do mês de {nome}</legend>
      {PERMISSOES.map((p) => (
        <label key={p.id} className="flex items-center gap-2 text-sm text-texto-secundario">
          <input
            type="checkbox"
            aria-label={`${p.rotulo}: ${nome}`}
            checked={!denied.includes(p.id)}
            onChange={(e) => void mudar(p.id, e.target.checked)}
            className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
          />
          {p.rotulo}
        </label>
      ))}
      {!podeMudar && <p className="text-xs text-texto-discreto">Só o dono muda.</p>}
    </fieldset>
  );
}
