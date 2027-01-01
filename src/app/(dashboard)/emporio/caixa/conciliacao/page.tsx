import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { hojeEmBrasilia, dataBr } from "@/lib/emporio/datas";
import { enderecoDoCaixa } from "@/lib/emporio/dinheiro-telas";
import { emOrdem } from "@/lib/emporio/periodo";
import { listarContasAction } from "@/lib/actions/emporio-caixa";
import {
  listarImportacoesAction,
  listarSaldosInformadosAction,
  sugerirParesAction,
} from "@/lib/actions/emporio-conciliacao";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { PeriodoFiltro, enderecoComPeriodo } from "../../_components/periodo-filtro";
import { ConciliacaoFeitas } from "../../_components/conciliacao-feitas";
import { ehData } from "../../_components/caixa-posicoes";
import { ConciliacaoLinhas } from "../../_components/conciliacao-linhas";
import { ImportarOfxForm } from "../../_components/importar-ofx-form";
import { SaldoInformadoForm } from "../../_components/saldo-informado-form";

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const ROTULO_DO_ALVO = { movimento: "Movimento", cartao: "Parcela de cartão" } as const;
const CAMINHO = "/emporio/caixa/conciliacao";
const SITUACOES = [
  { valor: "aberta", rotulo: "Abertas" },
  { valor: "casada", rotulo: "Casadas" },
  { valor: "ignorada", rotulo: "Ignoradas" },
] as const;

export default async function ConciliacaoPage({
  searchParams,
}: {
  searchParams: Promise<{ conta?: string; de?: string; ate?: string; situacao?: string; loja?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const q = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  // Conciliar é do Financeiro, do Gerente geral e do Dono, como as rotas.
  if (!pode(papel, "dinheiro")) redirect("/emporio/caixa");

  const contasRes = await listarContasAction(db, user, { incluir_arquivadas: false });
  const contas = contasRes.ok ? contasRes.data : [];
  const conta = contas.find((c) => c.id === q.conta);
  // Q697: a trilha volta na loja em que a pessoa estava.
  const caminhoDaTela = [{ rotulo: "Caixa", href: q.loja ? enderecoDoCaixa("contas", {}, q.loja) : "/emporio/caixa" }];

  if (!conta) {
    return (
      <div className="space-y-6">
        <CabecalhoDaTela
          titulo="Conciliação bancária"
          caminho={caminhoDaTela}
          ajuda="Compare o extrato OFX do banco com o que o Tibé já lançou. Nada aqui cria lançamento: só liga as duas pontas e marca como conferido."
        />
        {contas.length === 0 ? (
          <EmptyState titulo="Nenhuma conta bancária">Cadastre uma conta no Caixa para conciliar o extrato dela.</EmptyState>
        ) : (
          <ul className="space-y-2">
            {contas.map((c) => (
              <li key={c.id}>
                <Button asChild variant="outline">
                  <Link href={`${CAMINHO}?conta=${c.id}${q.loja ? `&loja=${encodeURIComponent(q.loja)}` : ""}`}>{c.name}</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // Sem período, vale tudo: o servidor aceita `de` e `ate` ausentes.
  const { de, ate } =
    ehData(q.de) && ehData(q.ate) ? emOrdem(q.de, q.ate) : { de: ehData(q.de) ? q.de : "", ate: ehData(q.ate) ? q.ate : "" };
  const hoje = hojeEmBrasilia();
  const situacao: "aberta" | "casada" | "ignorada" = q.situacao === "casada" || q.situacao === "ignorada" ? q.situacao : "aberta";
  const [sugestoes, importacoes, saldos] = await Promise.all([
    sugerirParesAction(db, user, conta.id, { de: de || undefined, ate: ate || undefined, status: situacao }),
    listarImportacoesAction(db, user, conta.id),
    listarSaldosInformadosAction(db, user, conta.id),
  ]);

  return (
    <div className="space-y-8">
      <CabecalhoDaTela
        titulo={`Conciliação: ${conta.name}`}
        caminho={caminhoDaTela}
        ajuda="Importe o extrato OFX do banco, confirme os pares que o Tibé sugere e confira o saldo. Nada aqui cria lançamento: só liga a linha do banco ao que o Tibé já tem e marca como conferido."
        acoes={
          <div className="flex flex-wrap gap-2">
            <ImportarOfxForm contaId={conta.id} contaNome={conta.name} />
            <SaldoInformadoForm contaId={conta.id} contaNome={conta.name} hoje={hoje} />
          </div>
        }
      />

      <PeriodoFiltro
        caminho={CAMINHO}
        de={de}
        ate={ate}
        extras={{ conta: conta.id, situacao: situacao === "aberta" ? undefined : situacao, loja: q.loja }}
        rotuloVazio="Sem período"
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Situação das linhas do banco">
          {SITUACOES.map((s) => (
            <Button key={s.valor} asChild variant={situacao === s.valor ? "default" : "outline"} size="sm">
              <Link
                href={enderecoComPeriodo(CAMINHO, { conta: conta.id, situacao: s.valor === "aberta" ? undefined : s.valor, loja: q.loja }, de, ate)}
                aria-current={situacao === s.valor ? "true" : undefined}
              >
                {s.rotulo}
              </Link>
            </Button>
          ))}
        </div>
        <h2 className="text-lg font-semibold text-texto">Linhas do banco: {SITUACOES.find((s) => s.valor === situacao)?.rotulo.toLowerCase()}</h2>
        {sugestoes.ok ? (
          situacao === "aberta" ? (
            <ConciliacaoLinhas contaId={conta.id} linhas={sugestoes.data.lines} />
          ) : (
            <ConciliacaoFeitas contaId={conta.id} linhas={sugestoes.data.lines} situacao={situacao} />
          )
        ) : (
          <p role="alert" className="text-sm text-perigo-tinta">
            {sugestoes.message}
          </p>
        )}
      </section>

      {situacao === "aberta" && (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">No Tibé sem par no banco</h2>
        <p className="text-sm text-texto-secundario">
          O que o Tibé tem na conta, no período, ainda não conferido e que nenhuma linha aberta do banco sugere. Pode ser lançamento
          errado, PIX que não caiu ou extrato ainda não importado.
        </p>
        {sugestoes.ok ? (
          sugestoes.data.unmatched_movements.length === 0 ? (
            <EmptyState titulo="Nada sobrando no Tibé">Tudo o que o Tibé tem no período tem uma linha do banco por perto.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>O quê</TableHead>
                  <TableHead>Valor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sugestoes.data.unmatched_movements.map((m) => (
                  <TableRow key={`${m.kind}-${m.id}`}>
                    <TableCell>{dataBr(m.date)}</TableCell>
                    <TableCell className="text-sm">
                      {m.description}
                      <span className="block text-xs text-texto-secundario">{ROTULO_DO_ALVO[m.kind]}</span>
                    </TableCell>
                    <TableCell>{reaisBr(m.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )
        ) : null}
      </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Saldo informado do banco</h2>
        <p className="text-sm text-texto-secundario">
          O saldo que o banco mostrou numa data, ao lado do saldo do Tibé no fim do mesmo dia. A diferença só aparece: nada é
          ajustado sozinho.
        </p>
        {!saldos.ok ? (
          <p role="alert" className="text-sm text-perigo-tinta">
            {saldos.message}
          </p>
        ) : saldos.data.checks.length === 0 ? (
          <EmptyState titulo="Nenhum saldo informado">Use Informar saldo do banco, ou importe um OFX que traga o saldo final.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Banco</TableHead>
                <TableHead>Tibé</TableHead>
                <TableHead>Diferença</TableHead>
                <TableHead>Origem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {saldos.data.checks.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{dataBr(s.balance_on)}</TableCell>
                  <TableCell>{reaisBr(s.bank_balance)}</TableCell>
                  <TableCell>{reaisBr(s.system_balance)}</TableCell>
                  <TableCell>
                    {s.has_difference ? (
                      <Badge variant="red">
                        {s.difference > 0 ? "+" : "-"} {reaisBr(Math.abs(s.difference))}
                      </Badge>
                    ) : (
                      <Badge variant="green">Bateu</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {s.source === "ofx" ? "Extrato OFX" : "À mão"}
                    {s.created_by && <span className="block text-xs text-texto-secundario">{s.created_by}</span>}
                    {s.notes && <span className="block text-xs text-texto-secundario">{s.notes}</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Importações</h2>
        {!importacoes.ok ? (
          <p role="alert" className="text-sm text-perigo-tinta">
            {importacoes.message}
          </p>
        ) : importacoes.data.length === 0 ? (
          <EmptyState titulo="Nenhum extrato importado">Use Importar extrato (OFX) com o arquivo baixado no banco.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Arquivo</TableHead>
                <TableHead>Período</TableHead>
                <TableHead>Linhas</TableHead>
                <TableHead>Saldo do banco</TableHead>
                <TableHead>Importado em</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {importacoes.data.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="text-sm font-medium text-texto">{i.file_name}</TableCell>
                  <TableCell className="text-sm">
                    {i.period_start && i.period_end ? `${dataBr(i.period_start)} a ${dataBr(i.period_end)}` : "-"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {i.new_lines} {i.new_lines === 1 ? "nova" : "novas"}, {i.repeated_lines}{" "}
                    {i.repeated_lines === 1 ? "repetida" : "repetidas"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {i.bank_balance !== null && i.bank_balance_on
                      ? `${reaisBr(i.bank_balance)} em ${dataBr(i.bank_balance_on)}`
                      : "-"}
                  </TableCell>
                  <TableCell className="text-sm">{DATA_HORA.format(new Date(i.created_at))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
