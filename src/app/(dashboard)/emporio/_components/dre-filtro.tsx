"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { enderecoDaDre, type EscopoDaDre, type FiltroDaDre } from "./dre-endereco";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";

const MESES_MAXIMOS = 12;

const CHIP =
  "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors sm:min-h-9 sm:px-3";
const CHIP_ATIVO = "border-primaria-tinta bg-primaria text-sobre-primaria";
const CHIP_INATIVO = "border-borda-forte bg-superficie text-texto hover:bg-superficie-afundada";

const ROTULO_DO_ESCOPO: Record<EscopoDaDre, string> = { consolidada: "Consolidada", empresa: "Uma empresa", loja: "Uma loja" };

type Opcao = { id: string; name: string };

/**
 * O filtro da aba DRE: escopo (consolidada, empresa ou loja), período em meses e regime (competência ou caixa).
 * Tudo vive na URL e a página server relê. `escopos` vem do servidor: quem alcança só algumas lojas só vê a DRE
 * de loja (o servidor recusa a empresa e a consolidada para essa pessoa). `meses` é a lista de meses em ordem
 * cronológica; o período vai de 1 a 12 meses, e escolher uma ponta que estoura o limite puxa a outra.
 */
export function DreFiltro({
  escopos,
  empresas,
  lojas,
  meses,
  atual,
  invalido,
}: {
  escopos: EscopoDaDre[];
  empresas: Opcao[];
  lojas: Opcao[];
  meses: { valor: string; rotulo: string }[];
  atual: FiltroDaDre;
  invalido: boolean;
}) {
  const router = useRouter();
  const ir = (mudanca: Partial<FiltroDaDre>) => router.push(enderecoDaDre({ ...atual, ...mudanca }));

  const posicao = (valor: string) => meses.findIndex((m) => m.valor === valor);
  function mudarMes(ponta: "de" | "ate", valor: string) {
    const i = posicao(valor);
    if (ponta === "de") {
      const fim = posicao(atual.mesAte);
      const novoFim = fim < i ? i : fim - i + 1 > MESES_MAXIMOS ? i + MESES_MAXIMOS - 1 : fim;
      ir({ mesDe: valor, mesAte: meses[Math.min(novoFim, meses.length - 1)].valor });
    } else {
      const inicio = posicao(atual.mesDe);
      const novoInicio = inicio > i ? i : i - inicio + 1 > MESES_MAXIMOS ? i - MESES_MAXIMOS + 1 : inicio;
      ir({ mesAte: valor, mesDe: meses[Math.max(novoInicio, 0)].valor });
    }
  }

  const rotuloDoMes = (valor: string) => meses.find((m) => m.valor === valor)?.rotulo ?? valor;

  return (
    <div className="space-y-3 print:hidden" role="group" aria-label="Filtros da DRE">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="dre-escopo">Escopo</Label>
          <Select
            value={atual.escopo}
            onValueChange={(v) => {
              const escopo = v as EscopoDaDre;
              ir({ escopo, empresa: atual.empresa || empresas[0]?.id || "", loja: atual.loja || lojas[0]?.id || "" });
            }}
          >
            <SelectTrigger id="dre-escopo">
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
            <Label htmlFor="dre-empresa">Empresa</Label>
            <Select value={atual.empresa} onValueChange={(v) => ir({ empresa: v })}>
              <SelectTrigger id="dre-empresa">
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
            <Label htmlFor="dre-loja">Loja</Label>
            <Select value={atual.loja} onValueChange={(v) => ir({ loja: v })}>
              <SelectTrigger id="dre-loja">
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
          <Label htmlFor="dre-mes-de">De</Label>
          <Select value={atual.mesDe} onValueChange={(v) => mudarMes("de", v)}>
            <SelectTrigger id="dre-mes-de">
              <SelectValue>{rotuloDoMes(atual.mesDe)}</SelectValue>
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

        <div className="space-y-1">
          <Label htmlFor="dre-mes-ate">Até</Label>
          <Select value={atual.mesAte} onValueChange={(v) => mudarMes("ate", v)}>
            <SelectTrigger id="dre-mes-ate">
              <SelectValue>{rotuloDoMes(atual.mesAte)}</SelectValue>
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

      <nav aria-label="Regime da DRE" className="flex flex-wrap items-center gap-2">
        {(["competencia", "caixa"] as const).map((r) => (
          <Link
            key={r}
            href={enderecoDaDre({ ...atual, regime: r })}
            aria-current={atual.regime === r ? "true" : undefined}
            className={cn(CHIP, atual.regime === r ? CHIP_ATIVO : CHIP_INATIVO)}
          >
            {r === "competencia" ? "Competência" : "Caixa"}
          </Link>
        ))}
      </nav>

      {invalido && (
        <p role="status" className="text-sm text-texto-secundario">
          Período inválido (de 1 a {MESES_MAXIMOS} meses). Mostrando este mês.
        </p>
      )}
    </div>
  );
}
