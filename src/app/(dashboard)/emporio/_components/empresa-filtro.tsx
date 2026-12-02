"use client";

import { useRouter } from "next/navigation";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

const TODAS = "__todas__";

/**
 * O filtro "Empresa" (`?empresa=`, "Todas as empresas" como padrão). Só aparece quando a conta tem mais de uma
 * empresa. Ele não soma nada no navegador: a escolha vai na URL e a página server pede ao servidor
 * (`company_id`) os números já recortados. Trocar a empresa zera o que valia para a anterior (loja, lugar),
 * e `preservar` diz o que fica (o período, por exemplo).
 */
export function EmpresaFiltro({
  empresas,
  empresa,
  caminho,
  preservar = {},
}: {
  empresas: { id: string; name: string }[];
  empresa: string;
  /** A rota da tela, sem query. */
  caminho: string;
  preservar?: Record<string, string | undefined>;
}) {
  const router = useRouter();
  if (empresas.length <= 1) return null;

  function ir(nova: string) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(preservar)) if (v) p.set(k, v);
    if (nova) p.set("empresa", nova);
    const s = p.toString();
    router.push(s ? `${caminho}?${s}` : caminho);
  }

  return (
    <div className="space-y-1 sm:max-w-xs">
      <Label htmlFor="filtro-empresa">Empresa</Label>
      <Select value={empresa || TODAS} onValueChange={(v) => ir(v === TODAS ? "" : v)}>
        <SelectTrigger id="filtro-empresa">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODAS}>Todas as empresas</SelectItem>
          {empresas.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              {e.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
