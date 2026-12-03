"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DreView } from "@/lib/emporio/dre";
import { csvDaDre } from "./dre-csv";

/** "Exportar planilha": monta o CSV da DRE que está na tela e baixa. Sem rota: os números já vieram com a página. */
export function DreExportar({ view, nomeDoArquivo }: { view: DreView; nomeDoArquivo: string }) {
  function baixar() {
    const blob = new Blob([csvDaDre(view)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nomeDoArquivo;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <Button type="button" variant="outline" onClick={baixar} className="print:hidden">
      <Download className="mr-2 h-4 w-4" aria-hidden="true" />
      Exportar planilha
    </Button>
  );
}
