"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROTULO_DA_BANDEIRA } from "@/lib/emporio/cartao";
import { reaisBr } from "@/lib/numero-br";
import type { TaxaView } from "@/lib/actions/emporio-cartoes";
import { pctBr } from "../../_components/formato";
import { CARTAO_ROTULO } from "../../_components/venda-rotulos";

type Opcao = { id: string; name: string };

const TODAS = "todas";

/** "AAAA-MM-DD" como "DD/MM/AAAA", sem passar por fuso. */
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** O dia de hoje em Brasília, "AAAA-MM-DD", para saber o que já encerrou. */
function hojeIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function faixa(t: TaxaView): string {
  return t.installments_from === t.installments_to
    ? `${t.installments_from}x`
    : `${t.installments_from} a ${t.installments_to}x`;
}

function vigencia(t: TaxaView): string {
  return t.valid_to ? `${dataBr(t.valid_from)} até ${dataBr(t.valid_to)}` : `desde ${dataBr(t.valid_from)}`;
}

/**
 * As taxas por loja de antes das formas de pagamento, agrupadas por adquirente
 * e modalidade. Só consulta (C192): sem criar, editar, renovar nem remover. A
 * taxa nova nasce na forma de pagamento, e as vendas antigas guardam a que valia.
 */
export function TaxasCartaoLista({ taxas, lojas }: { taxas: TaxaView[]; lojas: Opcao[] }) {
  const [lojaFiltro, setLojaFiltro] = useState(TODAS);
  const [mostrarEncerradas, setMostrarEncerradas] = useState(false);
  const hoje = hojeIso();
  const nomeDaLoja = (id: string) => lojas.find((l) => l.id === id)?.name ?? "Loja";

  const encerrada = (t: TaxaView) => t.valid_to !== null && t.valid_to < hoje;
  const doFiltro = taxas.filter((t) => lojaFiltro === TODAS || t.establishment_id === lojaFiltro);
  const visiveis = doFiltro.filter((t) => mostrarEncerradas || !encerrada(t));
  const escondidas = doFiltro.length - visiveis.length;

  // adquirente, depois modalidade; dentro, loja, bandeira, faixa e começo da vigência.
  const grupos = new Map<string, { adquirente: string; kind: string; linhas: TaxaView[] }>();
  for (const t of visiveis) {
    const chave = `${t.acquirer_id}|${t.kind}`;
    const g = grupos.get(chave) ?? { adquirente: t.acquirer_name, kind: t.kind, linhas: [] };
    g.linhas.push(t);
    grupos.set(chave, g);
  }
  const ordemKind = Object.keys(CARTAO_ROTULO);
  const listaDeGrupos = [...grupos.values()].sort(
    (a, b) => a.adquirente.localeCompare(b.adquirente, "pt-BR") || ordemKind.indexOf(a.kind) - ordemKind.indexOf(b.kind),
  );
  for (const g of listaDeGrupos) {
    g.linhas.sort(
      (a, b) =>
        nomeDaLoja(a.establishment_id).localeCompare(nomeDaLoja(b.establishment_id), "pt-BR") ||
        a.brand.localeCompare(b.brand) ||
        a.installments_from - b.installments_from ||
        a.valid_from.localeCompare(b.valid_from),
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-56">
          <Select value={lojaFiltro} onValueChange={setLojaFiltro}>
            <SelectTrigger aria-label="Filtrar por loja">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas as lojas</SelectItem>
              {lojas.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="flex items-center gap-2 text-sm text-texto-secundario">
          <input
            type="checkbox"
            checked={mostrarEncerradas}
            onChange={(e) => setMostrarEncerradas(e.target.checked)}
          />
          Mostrar encerradas
        </label>
      </div>

      {listaDeGrupos.length > 0 && escondidas > 0 && (
        <p className="text-sm text-texto-secundario">
          {escondidas === 1 ? "Há 1 taxa encerrada escondida" : `Há ${escondidas} taxas encerradas escondidas`}: marque
          &quot;Mostrar encerradas&quot; para ver{escondidas === 1 ? "" : " todas"}.
        </p>
      )}

      {listaDeGrupos.length === 0 ? (
        <EmptyState titulo="Nenhuma taxa antiga">
          As vendas novas usam as formas de pagamento acima.
          {escondidas > 0 && ` Há ${escondidas} encerrada${escondidas > 1 ? "s" : ""}: marque "Mostrar encerradas".`}
        </EmptyState>
      ) : (
        listaDeGrupos.map((g) => (
          <div key={`${g.adquirente}|${g.kind}`} className="space-y-2">
            <h4 className="text-sm font-medium text-texto">
              {g.adquirente}: {CARTAO_ROTULO[g.kind] ?? g.kind}
            </h4>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Loja</TableHead>
                  <TableHead>Bandeira</TableHead>
                  <TableHead>Parcelas</TableHead>
                  <TableHead>Taxa</TableHead>
                  <TableHead>Prazo</TableHead>
                  <TableHead>Conta</TableHead>
                  <TableHead>Vigência</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {g.linhas.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium text-texto">{nomeDaLoja(t.establishment_id)}</TableCell>
                    <TableCell>{ROTULO_DA_BANDEIRA[t.brand]}</TableCell>
                    <TableCell>{faixa(t)}</TableCell>
                    <TableCell>
                      {pctBr(t.fee_pct)}
                      {t.fee_fixed > 0 && ` + ${reaisBr(t.fee_fixed)}`}
                    </TableCell>
                    <TableCell>{t.days} dias</TableCell>
                    <TableCell>{t.bank_account_name ?? "-"}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{vigencia(t)}</span>
                        {t.in_use && <Badge variant="blue">em uso</Badge>}
                        {encerrada(t) && <Badge variant="gray">encerrada</Badge>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ))
      )}
    </div>
  );
}
