"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import {
  linhaBateComABusca,
  ordenarTitulos,
  somaEmReais,
  type ColunaDoTitulo,
  type LinhaDoTitulo,
} from "@/lib/emporio/titulos-a-receber";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { agruparPorLoja } from "@/lib/emporio/contas-por-loja";
import { NomeDoCliente } from "./amarras";
import { BotaoImprimirLista } from "./botao-imprimir-lista";
import { ReceberTitulosForm } from "./receber-titulos-form";
import { TitulosTabela, type ColunaDaTabela, type OrdemDaTabela } from "./titulos-a-receber-tabela";
import type { CaixaDaLoja } from "./caixas-da-loja";

/**
 * O A receber por título (C73, C74), a vista padrão da aba Fiado: uma linha por título, com caixa de marcar, busca,
 * cabeçalho que ordena e o total no rodapé. As linhas já chegam montadas (e dentro do recorte `?ver=`) pela tela
 * servidor, pela mesma função pura que a suíte prova; aqui só se busca, ordena e marca.
 */
export function FiadoPorTitulo({
  linhas,
  ver,
  padraoId,
  lojas,
  caixas,
  usuarioId,
  soPix,
  podeMudarData,
  podeDarDesconto,
  porLoja = false,
  hrefDeImpressao,
}: {
  /** Q525: com "Loja: Todas", as linhas vêm em blocos por loja, com subtotal, e o total geral no fim. */
  porLoja?: boolean;
  /** Q526: o endereço da folha A4 com os mesmos filtros da tela. */
  hrefDeImpressao?: string;
  linhas: LinhaDoTitulo[];
  /** O recorte dos cartões, só para a frase do vazio. */
  ver: "vencido" | "hoje" | "a_vencer" | null;
  padraoId: string | null;
  lojas: { id: string; name: string }[];
  caixas: CaixaDaLoja[];
  usuarioId: string;
  /** Quem não passa em `vendedor_da_loja` (o Financeiro) recebe só por PIX, na conta. */
  soPix: boolean;
  podeMudarData: boolean;
  podeDarDesconto: boolean;
}) {
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<OrdemDaTabela<ColunaDoTitulo>>({ coluna: "vencimento", sentido: "asc" });
  const [marcados, setMarcados] = useState<Set<string>>(new Set());

  const nomeDaLoja = useMemo(() => new Map(lojas.map((l) => [l.id, l.name])), [lojas]);
  const lojaDe = (id: string | null) => (id ? (nomeDaLoja.get(id) ?? "Loja") : "-");

  const visiveis = useMemo(
    () => ordenarTitulos(linhas.filter((l) => linhaBateComABusca(l, busca)), ordem.coluna, ordem.sentido, lojaDe),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linhas, busca, ordem, nomeDaLoja],
  );
  const selecionados = visiveis.filter((l) => marcados.has(l.entry_id));
  const agrupado = agruparPorLoja(
    visiveis,
    (l) => ({ id: l.establishment_id, nome: l.establishment_id ? (nomeDaLoja.get(l.establishment_id) ?? null) : null }),
    (l) => l.aberto,
  );
  const totalAberto = somaEmReais(visiveis.map((l) => l.aberto));
  const totalMarcado = somaEmReais(selecionados.map((l) => l.aberto));

  if (linhas.length === 0) {
    return (
      <EmptyState titulo={ver ? "Nenhum título neste recorte" : "Nada a receber no momento"}>
        {ver
          ? "Nenhum título tem vencimento nessa data. Use Ver tudo para voltar."
          : "As vendas no fiado, as parcelas de acordo e as contas a receber aparecem aqui, uma linha por título, até serem recebidas."}
      </EmptyState>
    );
  }

  const colunas: ColunaDaTabela<LinhaDoTitulo, ColunaDoTitulo>[] = [
    {
      chave: "documento",
      rotulo: "Documento",
      ordenavel: true,
      className: "font-medium text-texto",
      render: (l) =>
        l.sale_id ? (
          <Link href={`/emporio/vendas/${l.sale_id}`} className="font-medium text-texto-marca hover:underline">
            {l.documento}
          </Link>
        ) : (
          l.documento
        ),
    },
    { chave: "emissao", rotulo: "Emissão", ordenavel: true, className: "hidden md:table-cell", render: (l) => (l.emissao ? dataBr(l.emissao) : "-") },
    {
      chave: "vencimento",
      rotulo: "Vencimento",
      ordenavel: true,
      render: (l) => (
        <>
          {l.vencimento ? dataBr(l.vencimento) : "-"}
          {l.previsao && <span className="block text-xs text-texto-secundario">Previsto {dataBr(l.previsao)}</span>}
        </>
      ),
    },
    {
      chave: "cliente",
      rotulo: "Cliente",
      ordenavel: true,
      render: (l) => (
        <>
          <NomeDoCliente id={l.customer_id} nome={l.cliente} padraoId={padraoId} />
          {l.phone && <span className="block text-xs text-texto-secundario">{l.phone}</span>}
        </>
      ),
    },
    { chave: "loja", rotulo: "Loja", ordenavel: true, className: "hidden md:table-cell", render: (l) => lojaDe(l.establishment_id) },
    { chave: "valor", rotulo: "Valor", ordenavel: true, className: "hidden whitespace-nowrap text-right md:table-cell", render: (l) => reaisBr(l.valor) },
    { chave: "recebido", rotulo: "Recebido", ordenavel: true, className: "hidden whitespace-nowrap text-right md:table-cell", render: (l) => reaisBr(l.recebido) },
    { chave: "aberto", rotulo: "Em aberto", ordenavel: true, className: "whitespace-nowrap text-right font-medium text-texto", render: (l) => reaisBr(l.aberto) },
    {
      chave: "situacao",
      rotulo: "Situação",
      ordenavel: true,
      render: (l) =>
        l.situacao === "vencido" ? (
          <Badge variant="red">Vencido</Badge>
        ) : l.situacao === "vence_hoje" ? (
          <Badge variant="amber">Vence hoje</Badge>
        ) : (
          <Badge variant="blue">A vencer</Badge>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      {soPix && (
        <p className="text-sm text-texto-secundario">
          O recebimento aqui é por PIX, na conta da loja. O dinheiro em espécie é recebido no caixa da loja.
        </p>
      )}
      <div className="max-w-sm space-y-1">
        <Label htmlFor="busca-titulos">Buscar título</Label>
        <Input
          id="busca-titulos"
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          aria-describedby="busca-titulos-ajuda"
          autoComplete="off"
        />
        <p id="busca-titulos-ajuda" className="text-xs text-texto-secundario">
          Cliente, CPF ou CNPJ, telefone ou número da venda
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-texto-secundario">
          Marque os títulos e receba de uma vez. Para prever data, cancelar conta ou dividir o mesmo recebimento em mais de um meio, use a vista Por cliente.
        </p>
        <div className="flex flex-wrap items-center gap-2">
        {hrefDeImpressao && <BotaoImprimirLista href={hrefDeImpressao} />}
        <ReceberTitulosForm
          titulos={selecionados.map((l) => ({
            entry_id: l.entry_id,
            customer_id: l.customer_id,
            cliente: l.cliente,
            documento: l.documento,
            vencimento: l.vencimento,
            establishment_id: l.establishment_id,
            abertoCent: Math.round(l.aberto * 100),
          }))}
          lojas={lojas}
          caixas={soPix ? [] : caixas}
          usuarioId={usuarioId}
          soPix={soPix}
          podeMudarData={podeMudarData}
          podeDarDesconto={podeDarDesconto}
          aoReceber={() => setMarcados(new Set())}
        />
        </div>
      </div>

      {visiveis.length === 0 ? (
        <EmptyState compacto titulo="Nenhum título com essa busca." />
      ) : (
        <TitulosTabela
          linhas={visiveis}
          blocos={
            porLoja
              ? agrupado.blocos.map((b) => ({
                  chave: b.chave,
                  titulo: `${b.nome} · ${b.itens.length} ${b.itens.length === 1 ? "título" : "títulos"}`,
                  subtotal: reaisBr(b.subtotal),
                  linhas: b.itens,
                }))
              : undefined
          }
          totalGeral={reaisBr(agrupado.total)}
          colunaDoSubtotal="aberto"
          colunas={colunas}
          ordem={ordem}
          aoOrdenar={(coluna) =>
            setOrdem((o) => (o.coluna === coluna ? { coluna, sentido: o.sentido === "asc" ? "desc" : "asc" } : { coluna, sentido: "asc" }))
          }
          selecionados={marcados}
          aoMarcar={(id, marcado) =>
            setMarcados((a) => {
              const n = new Set(a);
              if (marcado) n.add(id);
              else n.delete(id);
              return n;
            })
          }
          aoMarcarTodos={(marcado) => setMarcados(marcado ? new Set(visiveis.map((l) => l.entry_id)) : new Set())}
          rotuloDaLinha={(l) => `Marcar ${l.documento} de ${l.cliente}`}
          rodape={
            <p className="flex flex-wrap justify-between gap-x-6 gap-y-1 text-sm text-texto">
              <span>
                {porLoja ? "Total geral" : ver ? "Total neste recorte" : "Total em aberto"}: <strong>{reaisBr(totalAberto)}</strong> em {visiveis.length}{" "}
                {visiveis.length === 1 ? "título" : "títulos"}.
              </span>
              <span>
                Marcado: <strong>{reaisBr(totalMarcado)}</strong> em {selecionados.length} {selecionados.length === 1 ? "título" : "títulos"}.
              </span>
            </p>
          }
        />
      )}
    </div>
  );
}
