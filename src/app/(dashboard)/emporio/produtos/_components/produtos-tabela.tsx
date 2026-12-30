"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { LojasDoProdutoForm } from "../../_components/lojas-do-produto-form";
import type { LojaDoProduto } from "../../_components/lojas-do-produto-campo";
import { SegmentosDoProdutoForm } from "../../_components/segmentos-do-produto-form";

export type LinhaDeProduto = {
  id: string;
  name: string;
  is_supply: boolean;
  arquivado: boolean;
  brand: string | null;
  internal_code: string | null;
  category_name: string;
  unidade: string;
  apresentacoes: number;
  lojas: string;
  /** Nulo = sem segmento. */
  segmentos: string | null;
};

const CAIXINHA = "h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria";
/** O alvo de toque em volta da caixinha. */
const ALVO = "flex min-h-11 min-w-11 items-center justify-center sm:min-h-0 sm:min-w-0";

/** A barra do lote: as ações entram como filhos e ficam montadas, para o painel aberto não sumir com a seleção. */
export function BarraDeSelecao({
  quantos,
  aoDesmarcar,
  children,
}: {
  quantos: number;
  aoDesmarcar: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-lg border border-borda bg-superficie p-3",
        quantos === 0 && "hidden",
      )}
    >
      <p className="text-sm font-medium text-texto" aria-live="polite">
        {quantos === 1 ? "1 marcado" : `${quantos} marcados`}
      </p>
      {children}
      <Button type="button" variant="ghost" size="sm" onClick={aoDesmarcar}>
        Desmarcar todos
      </Button>
    </div>
  );
}

/**
 * A lista de Produtos com a seleção em lote (Q644). Quem usa dá a `key` do filtro: trocar de filtro zera a
 * seleção, trocar de página não.
 */
export function ProdutosTabela({
  linhas,
  idsDoFiltro,
  lojas,
  podeMudarLojas,
  segmentosParaMarcar,
  colunaSegmentos,
  vazio,
}: {
  linhas: LinhaDeProduto[];
  idsDoFiltro: string[];
  lojas: LojaDoProduto[];
  podeMudarLojas: boolean;
  /** Os ativos; vazio = quem vê a tela não marca segmento (D5). */
  segmentosParaMarcar: { id: string; name: string }[];
  colunaSegmentos: boolean;
  vazio: ReactNode;
}) {
  const podeMarcarSegmentos = segmentosParaMarcar.length > 0;
  const podeMarcar = podeMudarLojas || podeMarcarSegmentos;
  const [definindoSegmentos, setDefinindoSegmentos] = useState(false);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  // Só vai o que ainda está no filtro.
  const escolhidos = idsDoFiltro.filter((id) => marcados.has(id));
  const marcadosNaPagina = linhas.filter((l) => marcados.has(l.id)).length;
  const paginaToda = linhas.length > 0 && marcadosNaPagina === linhas.length;

  function alternar(ids: string[], marcar: boolean) {
    setMarcados((atuais) => {
      const novos = new Set(atuais);
      for (const id of ids) {
        if (marcar) novos.add(id);
        else novos.delete(id);
      }
      return novos;
    });
  }

  const limpar = () => setMarcados(new Set());

  return (
    <div className="space-y-3">
      {podeMarcar && (
        <>
          {idsDoFiltro.length > linhas.length && escolhidos.length < idsDoFiltro.length && (
            <Button type="button" variant="outline" size="sm" onClick={() => alternar(idsDoFiltro, true)}>
              Marcar os {idsDoFiltro.length} do filtro
            </Button>
          )}
          <BarraDeSelecao quantos={escolhidos.length} aoDesmarcar={limpar}>
            {podeMudarLojas && (
              <LojasDoProdutoForm
                lote
                produtoIds={escolhidos}
                // Lista vazia: salvar sem escolher não pode tirar a restrição de todos os marcados.
                inicial={[]}
                lojas={lojas}
                aoSalvar={limpar}
                trigger={<Button size="sm">Definir lojas</Button>}
              />
            )}
            {podeMarcarSegmentos && (
              <>
                <Button type="button" size="sm" onClick={() => setDefinindoSegmentos(true)}>
                  Definir segmentos
                </Button>
                <SegmentosDoProdutoForm
                  produtoIds={escolhidos}
                  segmentos={segmentosParaMarcar}
                  aberto={definindoSegmentos}
                  aoFechar={(salvou) => {
                    setDefinindoSegmentos(false);
                    if (salvou) limpar();
                  }}
                />
              </>
            )}
          </BarraDeSelecao>
        </>
      )}

      {linhas.length === 0 ? (
        vazio
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {podeMarcar && (
                <TableHead className="w-10">
                  <label className={ALVO}>
                    <input
                      type="checkbox"
                      aria-label="Marcar os produtos desta página"
                      checked={paginaToda}
                      ref={(el) => {
                        if (el) el.indeterminate = !paginaToda && marcadosNaPagina > 0;
                      }}
                      onChange={(e) =>
                        alternar(
                          linhas.map((l) => l.id),
                          e.target.checked,
                        )
                      }
                      className={CAIXINHA}
                    />
                  </label>
                </TableHead>
              )}
              <TableHead>Produto</TableHead>
              <TableHead>Marca</TableHead>
              <TableHead>Código</TableHead>
              <TableHead>Categoria</TableHead>
              <TableHead>Unidade-base</TableHead>
              <TableHead>Apresentações</TableHead>
              <TableHead>Lojas</TableHead>
              {colunaSegmentos && <TableHead>Segmentos</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((p) => (
              <TableRow key={p.id}>
                {podeMarcar && (
                  <TableCell>
                    <label className={ALVO}>
                      <input
                        type="checkbox"
                        aria-label={`Marcar ${p.name}`}
                        checked={marcados.has(p.id)}
                        onChange={(e) => alternar([p.id], e.target.checked)}
                        className={CAIXINHA}
                      />
                    </label>
                  </TableCell>
                )}
                <TableCell className="font-medium text-texto">
                  <Link href={`/emporio/produtos/${p.id}`} className="hover:underline">
                    {p.name}
                  </Link>
                  {p.is_supply && (
                    <Badge variant="gray" className="ml-2">
                      Insumo
                    </Badge>
                  )}
                  {p.arquivado && (
                    <Badge variant="gray" className="ml-2">
                      Arquivado
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{p.brand ?? "-"}</TableCell>
                <TableCell>{p.internal_code ?? "-"}</TableCell>
                <TableCell>{p.category_name}</TableCell>
                <TableCell>{p.unidade}</TableCell>
                <TableCell>{p.apresentacoes}</TableCell>
                <TableCell>{p.lojas}</TableCell>
                {colunaSegmentos && (
                  <TableCell>{p.segmentos ?? <span className="text-texto-discreto">Sem segmento</span>}</TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
