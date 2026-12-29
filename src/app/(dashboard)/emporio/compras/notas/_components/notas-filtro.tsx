"use client";

import { useRouter } from "next/navigation";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BarraDeFiltros } from "../../../_components/barra-de-filtros";
import { PaginacaoSeletores } from "../../../_components/paginacao-seletores";

import { enderecoDasNotas, type EstadoDasNotas } from "./notas-url";

const TODAS = "__todas__";

const SITUACOES: { valor: string; rotulo: string }[] = [
  { valor: "pendente", rotulo: "Pendente" },
  { valor: "lancada", rotulo: "Lançada" },
  { valor: "descartada", rotulo: "Descartada" },
];

/** Enquanto se digita o ano, o campo já entrega 0002, 0020 e 0202: ano antes de 2000 é data pela metade. */
function dataCompleta(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m || Number(m[1]) < 2000) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Filtro da lista de notas: vive na URL. As datas só aplicam quando a data está completa e válida (ou vazia). */
export function NotasFiltro({
  atual,
  empresas,
  fornecedores,
}: {
  atual: EstadoDasNotas;
  empresas: { id: string; name: string }[];
  fornecedores: { id: string; name: string }[];
}) {
  const router = useRouter();

  function ir(mudanca: Partial<EstadoDasNotas>) {
    router.push(enderecoDasNotas({ ...atual, ...mudanca }));
  }

  /** A data só aplica vazia ou completa e válida (AAAA-MM-DD): digitada pela metade, a lista não muda. */
  function irComData(campo: "de" | "ate", valor: string) {
    if (valor !== "" && !dataCompleta(valor)) return;
    ir({ [campo]: valor });
  }

  return (
    <BarraDeFiltros
      filtros={
        <>
          <div className="space-y-1">
            <Label>Situação</Label>
            <Select value={atual.status || TODAS} onValueChange={(v) => ir({ status: v === TODAS ? "" : v })}>
              <SelectTrigger aria-label="Filtrar por situação">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todas</SelectItem>
                {SITUACOES.map((s) => (
                  <SelectItem key={s.valor} value={s.valor}>
                    {s.rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Empresa</Label>
            <Select value={atual.empresa || TODAS} onValueChange={(v) => ir({ empresa: v === TODAS ? "" : v })}>
              <SelectTrigger aria-label="Filtrar por empresa">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todas</SelectItem>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Fornecedor</Label>
            <Select value={atual.fornecedor || TODAS} onValueChange={(v) => ir({ fornecedor: v === TODAS ? "" : v })}>
              <SelectTrigger aria-label="Filtrar por fornecedor">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todos</SelectItem>
                {fornecedores.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="notas-de">Emissão de</Label>
            <Input id="notas-de" type="date" defaultValue={atual.de} onChange={(e) => irComData("de", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="notas-ate">até</Label>
            <Input id="notas-ate" type="date" defaultValue={atual.ate} onChange={(e) => irComData("ate", e.target.value)} />
          </div>
        </>
      }
      ajustes={
        <PaginacaoSeletores
          ordem={atual.ordem}
          porPagina={atual.porPagina}
          onOrdem={(v) => ir({ ordem: v })}
          onPorPagina={(v) => ir({ porPagina: v })}
        />
      }
    />
  );
}
