"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { enderecoDosItens, type FiltroDeItens } from "./itens-endereco";

const TODOS = "__todos__";

type Opcao = { id: string; name: string };

function Seletor({
  id,
  rotulo,
  valor,
  opcoes,
  todos,
  aoMudar,
}: {
  id: string;
  rotulo: string;
  valor: string;
  opcoes: Opcao[];
  todos: string;
  aoMudar: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{rotulo}</Label>
      <Select value={valor || TODOS} onValueChange={(v) => aoMudar(v === TODOS ? "" : v)}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>{todos}</SelectItem>
          {opcoes.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * Os filtros da aba Itens: agrupar por, categoria, marca, fornecedor, vendedor, cliente e a busca por nome de produto.
 * Tudo vive na URL e a página server relê. As opções vêm do servidor (o que existe no escopo e no período).
 */
export function ItensFiltro({
  atual,
  opcoes,
}: {
  atual: FiltroDeItens;
  opcoes: { categorias: Opcao[]; marcas: string[]; fornecedores: Opcao[]; vendedores: Opcao[]; clientes: Opcao[] };
}) {
  const router = useRouter();
  const [busca, setBusca] = useState(atual.busca);
  const ir = (mudanca: Partial<FiltroDeItens>) => router.push(enderecoDosItens({ ...atual, ...mudanca }));

  return (
    <div className="space-y-3 print:hidden" role="group" aria-label="Filtros dos itens">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Seletor
          id="itens-agrupar"
          rotulo="Agrupar por"
          valor={atual.agrupar}
          opcoes={[
            { id: "produto", name: "Produto" },
            { id: "categoria", name: "Categoria" },
          ]}
          todos="Produto"
          aoMudar={(v) => ir({ agrupar: v === "categoria" ? "categoria" : "produto" })}
        />
        <Seletor id="itens-categoria" rotulo="Categoria" valor={atual.categoria} opcoes={opcoes.categorias} todos="Todas as categorias" aoMudar={(v) => ir({ categoria: v })} />
        <Seletor
          id="itens-marca"
          rotulo="Marca"
          valor={atual.marca}
          opcoes={opcoes.marcas.map((m) => ({ id: m, name: m }))}
          todos="Todas as marcas"
          aoMudar={(v) => ir({ marca: v })}
        />
        <Seletor id="itens-fornecedor" rotulo="Fornecedor" valor={atual.fornecedor} opcoes={opcoes.fornecedores} todos="Todos os fornecedores" aoMudar={(v) => ir({ fornecedor: v })} />
        <Seletor id="itens-vendedor" rotulo="Vendedor" valor={atual.vendedor} opcoes={opcoes.vendedores} todos="Todos os vendedores" aoMudar={(v) => ir({ vendedor: v })} />
        <Seletor id="itens-cliente" rotulo="Cliente" valor={atual.cliente} opcoes={opcoes.clientes} todos="Todos os clientes" aoMudar={(v) => ir({ cliente: v })} />
        <form
          className="space-y-1 sm:col-span-2"
          onSubmit={(e) => {
            e.preventDefault();
            ir({ busca: busca.trim() });
          }}
        >
          <Label htmlFor="itens-busca">Buscar produto</Label>
          <div className="flex gap-2">
            <Input id="itens-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome do produto" />
            <Button type="submit" variant="outline">
              Buscar
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
