"use client";

import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { CUSTO_ROTULO } from "./rotulos";

/** O "O que é" dos custos com conta: a peça do estoque tem painel próprio e fica de fora. */
export function SelectTipoDeCusto({
  valor,
  onEscolher,
  ...gatilho
}: {
  valor: string;
  onEscolher: (tipo: string) => void;
} & React.ComponentProps<typeof SelectTrigger>) {
  return (
    <Select value={valor} onValueChange={onEscolher}>
      <SelectTrigger {...gatilho}>
        <SelectValue placeholder="Escolha" />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(CUSTO_ROTULO)
          .filter(([k]) => k !== "peca_estoque")
          .map(([k, rotulo]) => (
            <SelectItem key={k} value={k}>
              {rotulo}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}
