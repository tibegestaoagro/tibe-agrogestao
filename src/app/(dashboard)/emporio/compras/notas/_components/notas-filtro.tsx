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

/** Filtro da lista de notas: vive na URL. As datas só aplicam quando a data está completa (ou vazia). */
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
            <Input id="notas-de" type="date" defaultValue={atual.de} onChange={(e) => ir({ de: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="notas-ate">até</Label>
            <Input id="notas-ate" type="date" defaultValue={atual.ate} onChange={(e) => ir({ ate: e.target.value })} />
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
