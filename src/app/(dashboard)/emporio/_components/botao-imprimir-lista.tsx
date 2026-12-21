import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Q526: abre em outra aba a folha A4 da lista que está na tela (a rota de impressão relê com os mesmos filtros). */
export function BotaoImprimirLista({ href }: { href: string }) {
  return (
    <Button asChild variant="outline">
      <a href={href} target="_blank" rel="noopener noreferrer">
        <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
        Imprimir
      </a>
    </Button>
  );
}
