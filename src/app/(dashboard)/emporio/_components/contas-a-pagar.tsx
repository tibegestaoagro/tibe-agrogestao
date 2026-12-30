"use client";

import Link from "next/link";
import { useState } from "react";
import { Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { reaisBr } from "@/lib/numero-br";
import type { ContaAPagarView } from "@/lib/actions/emporio-despesas";
import { agruparContas } from "@/lib/emporio/dinheiro-telas";
import { agruparPorLoja, LIMITE_DE_MARCADAS_NA_FOLHA, LIMITE_PADRAO_DE_CONTAS_A_PAGAR } from "@/lib/emporio/contas-por-loja";
import { NomeDoFornecedor } from "./amarras";
import { CorrigirContaForm } from "./corrigir-conta-form";
import type { CaixaDaLoja } from "./caixas-da-loja";
import { PagarContasForm, type ChequeParaRepasse, type OrigemDoDinheiro } from "./pagar-contas-form";
import { AdiarVencimentoForm, CancelarContaForm } from "./conta-acoes";
import { InformarTransportadoraForm } from "./informar-transportadora-form";
import { ReclassificarForm } from "./reclassificar-form";
import { PreverForm } from "./prever-form";
import { EditarContaForm, type PodeMudar } from "./editar-conta-form";
import { rotuloComNumero } from "@/lib/emporio/centros";

const ORIGEM_ROTULO: Record<ContaDaLista["origin"], string> = {
  vendeu_pagou: "Vendeu, Pagou",
  despesa_fixa: "Despesa fixa",
  compra: "Compra",
  frete: "Frete de entrega",
  avulsa: "Avulsa",
};

export type ContaDaLista = ContaAPagarView;

const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Contas a pagar do Empório, com seleção para pagar várias de uma vez. */
export function ContasAPagar({
  contas,
  folha,
  origens,
  hoje,
  caixas,
  usuarioId,
  podeGaveta = true,
  podeAdiarECancelar,
  podeReclassificar,
  podePrever = false,
  podeTransportadora = false,
  cheques = [],
  gerencias = [],
  porLoja = false,
  cortada = false,
  limite = LIMITE_PADRAO_DE_CONTAS_A_PAGAR,
  unidadeDoCorte = "contas",
  edicao = {},
  podePagar = true,
  podeCorrigir = true,
  arquivaveis = [],
}: {
  /** Q609: falso para quem só lança conta; marcar continua valendo para imprimir. */
  podePagar?: boolean;
  /** Corrigir valor: `can_correct` diz da conta, isto diz da pessoa. */
  podeCorrigir?: boolean;
  /** Q609: `entry_id` das contas que a pessoa arquiva sem poder adiar e cancelar as outras. */
  arquivaveis?: string[];
  /** Q525: com "Loja: Todas" a lista vem em blocos por loja, cada um com o subtotal, e o total geral no fim. */
  porLoja?: boolean;
  /** Q599: por `entry_id` das avulsas puras, o que a pessoa muda; sem a chave, não há Editar. */
  edicao?: Record<string, PodeMudar>;
  /** Corte por linha (Q649) ou no teto da leitura: pode haver mais, e o total geral não é o devido. */
  cortada?: boolean;
  limite?: number;
  unidadeDoCorte?: "linhas" | "contas";
  /** Informar a transportadora do frete é da ação `conta` (Dono e Gerente geral): o servidor confere de novo. */
  podeTransportadora?: boolean;
  /** Os cheques completos da carteira, para o repasse ao fornecedor. */
  cheques?: ChequeParaRepasse[];
  /** O dinheiro com a gerência das lojas de que a pessoa é gestora, como origem do pagar (Q586). */
  gerencias?: { lojaId: string; nome: string; saldo: number }[];
  /** Prever a liquidação é do Gestor da loja, do Financeiro, do Gerente geral e do Dono: o servidor confere de novo. */
  podePrever?: boolean;
  /** Reclassificar exige `dinheiro` no servidor: a página decide e passa. */
  podeReclassificar: boolean;
  /** Adiar e cancelar conta exigem `dinheiro` no servidor: a página decide e passa. */
  podeAdiarECancelar: boolean;
  /** Falso para quem não passa em `gestor_da_loja` (o Financeiro): o dinheiro da gaveta é da loja. */
  podeGaveta?: boolean;
  contas: ContaDaLista[];
  /** O endereço da folha A4 com os filtros da tela (já tem `?`): as marcadas vão nele como `ids`. */
  folha: string;
  origens: OrigemDoDinheiro[];
  hoje: string;
  caixas: CaixaDaLoja[];
  usuarioId: string;
}) {
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const linhas = agruparContas(contas);
  // O grupo do Vendeu, Pagou se forma dentro de cada loja (a chave dele já inclui a loja).
  const blocos = agruparPorLoja(contas, (c) => ({ id: c.establishment_id, nome: c.establishment_name }), (c) => c.open_amount);

  const secoes: { bloco: (typeof blocos.blocos)[number] | null; linhas: typeof linhas }[] = porLoja
    ? blocos.blocos.map((b) => ({ bloco: b, linhas: agruparContas(b.itens) }))
    : [{ bloco: null, linhas }];

  // Conta que saiu da lista (foi paga, depois do refresh) deixa de contar.
  const selecionadas = contas.filter((c) => marcadas.has(c.entry_id));
  const todasMarcadas = contas.length > 0 && selecionadas.length === contas.length;
  const somaDasMarcadas = selecionadas.reduce((s, c) => s + Math.round(c.open_amount * 100), 0) / 100;

  function alternar(ids: string[], marcar: boolean) {
    setMarcadas((a) => {
      const n = new Set(a);
      for (const id of ids) {
        if (marcar) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  }

  function alternarGrupo(chave: string) {
    setAbertos((a) => {
      const n = new Set(a);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      return n;
    });
  }

  function linhaDaConta(c: ContaDaLista, dentroDeGrupo: boolean) {
    const vencida = c.due_date !== null && c.due_date.slice(0, 10) < hoje;
    return (
      <TableRow key={c.entry_id}>
        <TableCell>
          <input
            type="checkbox"
            aria-label={`Marcar ${c.name}`}
            checked={marcadas.has(c.entry_id)}
            onChange={(e) => alternar([c.entry_id], e.target.checked)}
            className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
          />
        </TableCell>
        <TableCell className={dentroDeGrupo ? "pl-8 font-medium text-texto" : "font-medium text-texto"}>
          {c.origin === "compra" ? <NomeDoFornecedor id={c.supplier_id} nome={c.name} /> : c.name}
          <span className="block text-xs font-normal text-texto-secundario">
            {ORIGEM_ROTULO[c.origin]}
            {c.establishment_name ? `, ${c.establishment_name}` : ""}
            {(c.origin === "avulsa" || c.origin === "frete") && c.supplier_name && (
              <>
                , <NomeDoFornecedor id={c.supplier_id} nome={c.supplier_name} />
              </>
            )}
          </span>
          {c.created_by_name && (
            <span className="block text-xs font-normal text-texto-secundario">Lançada por {c.created_by_name}</span>
          )}
        </TableCell>
        <TableCell>
          {c.due_date ? dataBr(c.due_date) : "-"}
          {vencida && (
            <Badge variant="red" className="ml-2">
              Vencida
            </Badge>
          )}
          {c.expected_on && <span className="block text-xs text-texto-secundario">Previsto {dataBr(c.expected_on)}</span>}
        </TableCell>
        <TableCell>
          {c.cost_center ? (
            <Link
              href={`/emporio/financeiro/lancamentos/${c.entry_id}?voltar=${encodeURIComponent("/emporio/financeiro/pagar")}`}
              className="text-primaria-tinta hover:underline"
            >
              {rotuloComNumero(c.cost_center)}
            </Link>
          ) : (
            "-"
          )}
        </TableCell>
        <TableCell>
          {reaisBr(c.open_amount)}
          <Badge variant={c.situation === "parcial" ? "amber" : "gray"} className="ml-2">
            {c.situation === "parcial" ? "Parcial" : "Aberta"}
          </Badge>
          {c.situation === "parcial" && (
            <span className="block text-xs text-texto-secundario">
              Pago {reaisBr(c.paid_amount)} de {reaisBr(c.amount)}
            </span>
          )}
        </TableCell>
        <TableCell>
          <div className="flex flex-wrap gap-2">
            {c.pure_manual && edicao[c.entry_id] && <EditarContaForm conta={c} podeMudar={edicao[c.entry_id]} />}
            {podeReclassificar && (
              <ReclassificarForm
                entryId={c.entry_id}
                nome={c.name}
                centroAtualId={c.cost_center?.id ?? null}
                tipo="despesa"
              />
            )}
            {podeCorrigir && c.can_correct && <CorrigirContaForm entryId={c.entry_id} nome={c.name} valor={c.open_amount} />}
            {podePrever && (
              <PreverForm
                id={c.entry_id}
                nome={c.name}
                hoje={hoje}
                titulos={[{ entry_id: c.entry_id, rotulo: "Conta a pagar", open: c.open_amount, previsao: c.expected_on }]}
              />
            )}
            {podeTransportadora && c.origin === "frete" && (
              <InformarTransportadoraForm entryId={c.entry_id} nome={c.name} atual={c.supplier_name} />
            )}
            {podeAdiarECancelar && <AdiarVencimentoForm entryId={c.entry_id} nome={c.name} vencimento={c.due_date} />}
            {((podeAdiarECancelar && c.paid_amount === 0) || arquivaveis.includes(c.entry_id)) && <CancelarContaForm entryId={c.entry_id} nome={c.name} />}
          </div>
        </TableCell>
      </TableRow>
    );
  }

  /** O cabeçalho do bloco: o quadradinho marca a loja inteira, inclusive as contas do Vendeu, Pagou recolhido. */
  function linhaDaLoja(bloco: (typeof blocos.blocos)[number]) {
    const ids = bloco.itens.map((c) => c.entry_id);
    const quantas = ids.filter((id) => marcadas.has(id)).length;
    const todas = quantas === ids.length;
    return (
      <TableRow key={`loja-${bloco.chave}`} className="bg-superficie-afundada hover:bg-superficie-afundada">
        <TableCell>
          <input
            type="checkbox"
            aria-label={`Marcar todas as contas de ${bloco.nome}`}
            checked={todas}
            ref={(el) => {
              if (el) el.indeterminate = !todas && quantas > 0;
            }}
            onChange={(e) => alternar(ids, e.target.checked)}
            className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
          />
        </TableCell>
        <TableCell colSpan={3} className="font-semibold text-texto">
          {bloco.nome} · {ids.length} {ids.length === 1 ? "conta" : "contas"}
        </TableCell>
        <TableCell className="font-semibold text-texto">{reaisBr(bloco.subtotal)}</TableCell>
        <TableCell />
      </TableRow>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-texto">
          <input
            type="checkbox"
            checked={todasMarcadas}
            onChange={(e) => setMarcadas(e.target.checked ? new Set(contas.map((c) => c.entry_id)) : new Set())}
            className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
          />
          Marcar todas
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {selecionadas.length > 0 && (
            <span role="status" className="text-sm font-medium text-texto" data-soma-marcadas>
              {selecionadas.length} {selecionadas.length === 1 ? "marcada" : "marcadas"}, {reaisBr(somaDasMarcadas)}
            </span>
          )}
          {selecionadas.length > LIMITE_DE_MARCADAS_NA_FOLHA ? (
            <span className="text-sm text-texto-secundario" data-marcadas-demais>
              Só dá para imprimir até {LIMITE_DE_MARCADAS_NA_FOLHA} marcadas. Para a lista toda, use Imprimir.
            </span>
          ) : selecionadas.length > 0 ? (
            <Button asChild variant="outline">
              <a href={`${folha}&ids=${selecionadas.map((c) => c.entry_id).join(",")}`} target="_blank" rel="noopener noreferrer">
                <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
                Imprimir marcadas ({selecionadas.length})
              </a>
            </Button>
          ) : null}
          {podePagar && (
            <PagarContasForm
              contas={selecionadas}
              origens={origens}
              hoje={hoje}
              caixas={caixas}
              usuarioId={usuarioId}
              podeGaveta={podeGaveta}
              cheques={cheques}
              gerencias={gerencias}
              aoPagar={() => setMarcadas(new Set())}
            />
          )}
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <span className="sr-only">Marcar</span>
            </TableHead>
            <TableHead>Conta</TableHead>
            <TableHead>Vence</TableHead>
            <TableHead>Subcentro</TableHead>
            <TableHead>Saldo</TableHead>
            <TableHead>Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {secoes.flatMap((sec) => [
            ...(sec.bloco ? [linhaDaLoja(sec.bloco)] : []),
            ...sec.linhas.flatMap((l) => {
            if (l.tipo === "conta") return [linhaDaConta(l.conta, false)];
            const aberto = abertos.has(l.chave);
            const vencida = l.due_date !== null && l.due_date.slice(0, 10) < hoje;
            const nomeDaLoja = l.contas[0]?.establishment_name;
            const cabeca = (
              <TableRow key={l.chave}>
                <TableCell />
                <TableCell className="font-medium text-texto">
                  <button
                    type="button"
                    aria-expanded={aberto}
                    onClick={() => alternarGrupo(l.chave)}
                    className="min-h-11 rounded-md text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria sm:min-h-0"
                  >
                    {aberto ? "▾" : "▸"} {l.nome} · {l.contas.length} contas · {reaisBr(l.total)}
                  </button>
                  <span className="block text-xs font-normal text-texto-secundario">
                    {ORIGEM_ROTULO.vendeu_pagou}
                    {nomeDaLoja ? `, ${nomeDaLoja}` : ""}
                  </span>
                </TableCell>
                <TableCell>
                  {l.due_date ? dataBr(l.due_date) : "-"}
                  {vencida && (
                    <Badge variant="red" className="ml-2">
                      Vencida
                    </Badge>
                  )}
                </TableCell>
                <TableCell />
                <TableCell>{reaisBr(l.total)}</TableCell>
                <TableCell />
              </TableRow>
            );
            return aberto ? [cabeca, ...l.contas.map((c) => linhaDaConta(c, true))] : [cabeca];
            }),
          ])}
          {porLoja && (
            <TableRow>
              <TableCell colSpan={4} className="font-semibold text-texto">
                Total geral · {contas.length} {contas.length === 1 ? "conta" : "contas"}
              </TableCell>
              <TableCell className="font-semibold text-texto">{reaisBr(blocos.total)}</TableCell>
              <TableCell />
            </TableRow>
          )}
        </TableBody>
      </Table>
      {cortada && (
        <p role="status" className="mt-3 text-sm text-atencao-tinta" data-lista-cortada>
          Atenção: a lista foi cortada no limite de {limite} {unidadeDoCorte} e pode haver mais, então o total não é o devido. Filtre por loja ou por subcentro para ver o resto.
        </p>
      )}
    </div>
  );
}
