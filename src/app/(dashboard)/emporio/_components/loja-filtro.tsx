"use client";

import { useRouter } from "next/navigation";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

const TODAS = "__todas__";

/**
 * O filtro de loja (`?loja=`, "Todas as lojas" como padrão) de uma tela do
 * Empório. Vive na URL e a página server relê. Trocar a loja zera o resto
 * (conta e período do extrato valem para a loja anterior).
 */
export function LojaFiltro({
  lojas,
  loja,
  caminho,
  preservar = {},
  valorDeTodas,
}: {
  lojas: { id: string; name: string }[];
  loja: string;
  /** A rota da tela, sem query: "/emporio/financeiro/pagar". */
  caminho: string;
  /** O que a troca de loja mantém na URL (o período e o cartão ativo do A receber e do A pagar). */
  preservar?: Record<string, string | undefined>;
  /** Q697: o `loja=` de "Todas as lojas" onde a URL sem loja significa a loja padrão. */
  valorDeTodas?: string;
}) {
  const router = useRouter();

  function ir(nova: string) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(preservar)) if (v) p.set(k, v);
    const valor = nova || valorDeTodas;
    if (valor) p.set("loja", valor);
    const s = p.toString();
    router.push(s ? `${caminho}?${s}` : caminho);
  }

  return (
    <div className="sm:max-w-xs">
      <Select value={loja || TODAS} onValueChange={(v) => ir(v === TODAS ? "" : v)}>
        <SelectTrigger aria-label="Filtrar por loja">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODAS}>Todas as lojas</SelectItem>
          {lojas.map((l) => (
            <SelectItem key={l.id} value={l.id}>
              {l.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
