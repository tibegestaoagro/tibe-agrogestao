"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { lerNumeroBr } from "@/lib/numero-br";
import type { EscopoDaDre } from "./dre-endereco";
import { enderecoDoEquilibrio, type FiltroDoEquilibrio } from "./equilibrio-endereco";
import { paraCampo } from "./formato";

const ROTULO_DO_ESCOPO: Record<EscopoDaDre, string> = { consolidada: "Consolidada", empresa: "Uma empresa", loja: "Uma loja" };

type Opcao = { id: string; name: string };

/** Texto digitado vira o texto canônico da URL (vírgula, sem milhar); vazio fica vazio; ilegível vira null. */
function canonico(bruto: string): string | null {
  if (bruto.trim() === "") return "";
  const n = lerNumeroBr(bruto);
  return n === null ? null : paraCampo(n);
}

/**
 * O filtro da aba Equilíbrio: escopo e mês (como na DRE, mas um mês só) e os três campos que o servidor não guarda:
 * complemento, objetivo em R$ e objetivo em % da receita líquida. Tudo vive na URL e a página server relê. Mudar o
 * escopo ou o mês leva junto o que já está digitado; "Calcular" aplica os campos.
 */
export function EquilibrioFiltro({
  escopos,
  empresas,
  lojas,
  meses,
  atual,
}: {
  escopos: EscopoDaDre[];
  empresas: Opcao[];
  lojas: Opcao[];
  meses: { valor: string; rotulo: string }[];
  atual: FiltroDoEquilibrio;
}) {
  const router = useRouter();
  const [complemento, setComplemento] = useState(atual.complemento);
  const [objetivo, setObjetivo] = useState(atual.objetivo);
  const [objetivoPct, setObjetivoPct] = useState(atual.objetivoPct);
  const [erro, setErro] = useState<string | null>(null);

  function aplicar(mudanca: Partial<FiltroDoEquilibrio> = {}) {
    const c = canonico(complemento);
    const o = canonico(objetivo);
    const p = canonico(objetivoPct);
    if (c === null || o === null || p === null) {
      setErro("Não consegui ler um dos valores. Escreva só números, por exemplo 1.500,00.");
      return;
    }
    setErro(null);
    router.push(enderecoDoEquilibrio({ ...atual, complemento: c, objetivo: o, objetivoPct: p, ...mudanca }));
  }

  const rotuloDoMes = meses.find((m) => m.valor === atual.mes)?.rotulo ?? atual.mes;

  return (
    <form
      className="space-y-3 print:hidden"
      aria-label="Filtros do equilíbrio"
      onSubmit={(e) => {
        e.preventDefault();
        aplicar();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="eq-escopo">Escopo</Label>
          <Select
            value={atual.escopo}
            onValueChange={(v) => {
              const escopo = v as EscopoDaDre;
              aplicar({ escopo, empresa: atual.empresa || empresas[0]?.id || "", loja: atual.loja || lojas[0]?.id || "" });
            }}
          >
            <SelectTrigger id="eq-escopo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {escopos.map((e) => (
                <SelectItem key={e} value={e}>
                  {ROTULO_DO_ESCOPO[e]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {atual.escopo === "empresa" && (
          <div className="space-y-1">
            <Label htmlFor="eq-empresa">Empresa</Label>
            <Select value={atual.empresa} onValueChange={(v) => aplicar({ empresa: v })}>
              <SelectTrigger id="eq-empresa">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {atual.escopo === "loja" && (
          <div className="space-y-1">
            <Label htmlFor="eq-loja">Loja</Label>
            <Select value={atual.loja} onValueChange={(v) => aplicar({ loja: v })}>
              <SelectTrigger id="eq-loja">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {lojas.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor="eq-mes">Mês</Label>
          <Select value={atual.mes} onValueChange={(v) => aplicar({ mes: v })}>
            <SelectTrigger id="eq-mes">
              <SelectValue>{rotuloDoMes}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {meses.map((m) => (
                <SelectItem key={m.valor} value={m.valor}>
                  {m.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-start">
        <div className="space-y-1">
          <Label htmlFor="eq-complemento">Complemento</Label>
          <MoneyInput id="eq-complemento" value={complemento} onValueChange={setComplemento} placeholder="0,00" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="eq-objetivo">Objetivo em R$</Label>
          <MoneyInput id="eq-objetivo" value={objetivo} onValueChange={setObjetivo} placeholder="0,00" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="eq-objetivo-pct">Objetivo em % da receita líquida</Label>
          <MoneyInput id="eq-objetivo-pct" kind="quantidade" unit="%" value={objetivoPct} onValueChange={setObjetivoPct} placeholder="0" />
        </div>
        <div className="sm:pt-6">
          <Button type="submit">Calcular</Button>
        </div>
      </div>

      {erro && (
        <p role="alert" className="text-sm text-perigo-tinta" data-eq-erro-de-leitura>
          {erro}
        </p>
      )}
    </form>
  );
}
