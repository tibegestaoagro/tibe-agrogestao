"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * INV-CC-05: fechar um painel com edição não salva pede confirmação. O painel
 * (FormSheet) fica aberto por baixo; aqui só se decide entre descartar e
 * continuar editando. Controlado de fora porque quem sabe se há edição é o painel.
 */
export function ConfirmarDescarte({
  aberto,
  aoDescartar,
  aoContinuar,
}: {
  aberto: boolean;
  aoDescartar: () => void;
  aoContinuar: () => void;
}) {
  return (
    <DialogPrimitive.Root open={aberto} onOpenChange={(v) => !v && aoContinuar()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-sobreposicao/40" />
        <DialogPrimitive.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-[70] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2",
            "rounded-lg border border-borda bg-superficie p-5 shadow-lg",
          )}
        >
          <DialogPrimitive.Title className="text-base font-semibold text-texto-marca">
            Descartar o que você mudou?
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-2 text-sm leading-relaxed text-texto-secundario">
            Há alterações que ainda não foram salvas. Se fechar agora, elas se perdem.
          </DialogPrimitive.Description>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="destructive" onClick={aoDescartar} className="min-h-11 sm:min-h-0">
              Descartar alterações
            </Button>
            <Button onClick={aoContinuar} className="min-h-11 sm:min-h-0">
              Continuar editando
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
