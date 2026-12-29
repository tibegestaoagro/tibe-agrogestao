import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { listarMaquinasAction, type MaquinaLinhaView } from "@/lib/actions/emporio-maquinas-usadas";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { fatiarPagina } from "@/lib/emporio/dinheiro-telas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { Paginacao } from "../_components/paginacao";
import { PaginacaoDaUrl } from "../_components/paginacao-da-url";
import { lerPaginacaoDaUrl } from "../_components/paginacao-opcoes";
import { MaquinaForm } from "./_components/maquina-form";
import { MaquinasFiltro } from "./_components/maquinas-filtro";
import { ENTRADA_PENDENTE, SITUACAO } from "./_components/rotulos";

/** Gestão de Máquinas: cada uma com o custo somado e o preço da loja dela. */
export default async function MaquinasUsadasPage({
  searchParams,
}: {
  searchParams: Promise<{ loja?: string; situacao?: string; pagina?: string; por_pagina?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const params = await searchParams;
  const { pagina, porPagina } = lerPaginacaoDaUrl(params);
  const situacao = params.situacao && params.situacao in SITUACAO ? params.situacao : "";

  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  // O Caixa não abre esta tela: só vende, recebe fiado e opera o caixa.
  if (papel.papel === "caixa") redirect("/emporio");
  const { lojas, loja } = await lerLojaDoTopo(db, user, params.loja);
  const res = await listarMaquinasAction(db, user, { establishment_id: loja || undefined, stage: situacao || undefined });
  const fatia = fatiarPagina(res.ok ? res.data.machines : [], pagina, porPagina);

  // Cadastrar é de quem lança compra, na loja; o preço, só do gestor dela.
  const lojasDeCadastro = lojas
    .filter((l) => pode(papel, "chave:lancar_compra", l.id))
    .map((l) => ({ ...l, podePreco: pode(papel, "gestor_da_loja", l.id) }));
  const nova = lojasDeCadastro.length > 0 && (
    <MaquinaForm
      key={loja}
      lojas={lojasDeCadastro}
      lojaInicial={loja}
      hoje={hojeEmBrasilia()}
      podePagarNoAto={!pode(papel, "entrada_fiscal")}
    />
  );

  const resumo = res.ok ? res.data.summary : { count: 0, capital: 0 };
  const semNenhuma = res.ok && !situacao && res.data.machines.length === 0;

  function hrefDe(n: number): string {
    const p = new URLSearchParams();
    if (situacao) p.set("situacao", situacao);
    if (porPagina !== 20) p.set("por_pagina", String(porPagina));
    if (n > 1) p.set("pagina", String(n));
    const texto = p.toString();
    return texto ? `/emporio/maquinas-usadas?${texto}` : "/emporio/maquinas-usadas";
  }

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Gestão de Máquinas"
        ajuda="Cada máquina tem uma ficha com o custo somado: a compra, o frete e a reforma. Na venda, é esse o custo que entra no Resultado."
        acoes={!semNenhuma && nova}
      />

      {!res.ok ? (
        <p role="alert" className="rounded-lg bg-perigo-suave px-4 py-3 text-sm text-perigo-tinta">
          {res.message}
        </p>
      ) : semNenhuma ? (
        <EmptyState titulo="Nenhuma máquina cadastrada" acao={nova || undefined}>
          Cadastre a máquina ou o implemento para juntar o custo dela e saber quanto sobrou na venda.
        </EmptyState>
      ) : (
        <>
          <dl className="grid grid-cols-[2fr_3fr] gap-3 sm:max-w-md sm:grid-cols-2">
            <div className="rounded-lg border border-borda bg-superficie p-4">
              <dt className="text-sm text-texto-secundario">Máquinas em estoque</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-texto">{resumo.count}</dd>
            </div>
            <div className="rounded-lg border border-borda bg-superficie p-4">
              <dt className="text-sm text-texto-secundario">Capital a custo</dt>
              <dd className="mt-1 break-words text-xl font-semibold tabular-nums text-texto sm:text-2xl">
                {reaisBr(resumo.capital)}
              </dd>
            </div>
          </dl>

          <MaquinasFiltro situacao={situacao} />

          {fatia.total === 0 ? (
            <EmptyState titulo="Nenhuma máquina nesta situação">Escolha outra situação para ver as demais.</EmptyState>
          ) : (
            <>
              <div className="flex justify-end">
                <PaginacaoDaUrl porPagina={porPagina} chavePorPagina="por_pagina" chavePagina="pagina" />
              </div>

              {/* No celular e no tablet, um cartão por máquina: nada rola para o lado. */}
              <ul className="space-y-3 lg:hidden">
                {fatia.linhas.map((m) => (
                  <li key={m.id}>
                    <Link
                      href={`/emporio/maquinas-usadas/${m.id}`}
                      className="block space-y-3 rounded-lg border border-borda bg-superficie p-4 hover:border-borda-forte"
                    >
                      <div className="space-y-1">
                        <p className="break-words font-semibold text-texto">{m.name}</p>
                        <p className="text-sm text-texto-secundario">
                          {[m.establishment_name, textoDosDias(m)].filter(Boolean).join(", ")}
                        </p>
                        <Selos m={m} />
                      </div>
                      <dl className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <dt className="text-texto-secundario">Custo</dt>
                          <dd className="font-semibold tabular-nums text-texto">{custo(m)}</dd>
                        </div>
                        <div>
                          <dt className="text-texto-secundario">Preço de venda</dt>
                          <dd className="font-semibold tabular-nums text-texto">
                            {m.price === null ? "Sem preço" : reaisBr(m.price)}
                          </dd>
                        </div>
                      </dl>
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="hidden lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Máquina</TableHead>
                      <TableHead>Situação</TableHead>
                      <TableHead>Dias em estoque</TableHead>
                      <TableHead className="text-right">Custo</TableHead>
                      <TableHead className="text-right">Preço de venda</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fatia.linhas.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell>
                          <Link href={`/emporio/maquinas-usadas/${m.id}`} className="font-medium text-texto-marca hover:underline">
                            {m.name}
                          </Link>
                          <span className="block text-xs text-texto-secundario">{m.establishment_name}</span>
                        </TableCell>
                        <TableCell>
                          <Selos m={m} />
                        </TableCell>
                        <TableCell className="tabular-nums">{m.days_in_stock ?? "-"}</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-medium tabular-nums text-texto">
                          {custo(m)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {m.price === null ? <span className="text-texto-secundario">Sem preço</span> : reaisBr(m.price)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <Paginacao page={fatia.pagina} perPage={porPagina} total={fatia.total} hrefDe={hrefDe} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function textoDosDias(m: MaquinaLinhaView): string {
  if (m.days_in_stock === null) return "";
  return `${m.days_in_stock} ${m.days_in_stock === 1 ? "dia" : "dias"} em estoque`;
}

/** Sem a entrada recebida e sem reforma, "R$ 0,00" leria como máquina de graça. */
function custo(m: MaquinaLinhaView): string {
  return m.entry_state !== "recebida" && m.cost_total === 0 ? "Sem entrada" : reaisBr(m.cost_total);
}

function Selos({ m }: { m: MaquinaLinhaView }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant={SITUACAO[m.stage].variante}>{SITUACAO[m.stage].rotulo}</Badge>
      {ENTRADA_PENDENTE[m.entry_state] && <Badge variant="blue">{ENTRADA_PENDENTE[m.entry_state]}</Badge>}
      {m.cost_above_price && m.stage !== "vendida" && <Badge variant="red">Custo acima do preço</Badge>}
    </span>
  );
}
