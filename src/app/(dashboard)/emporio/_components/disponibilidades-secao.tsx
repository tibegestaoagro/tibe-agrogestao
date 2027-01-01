import type { TenantPrismaClient } from "@/lib/prisma";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import {
  lerDisponibilidadesAction,
  type DisponibilidadeDoLugarView,
  type DisponibilidadesView,
  type SituacaoDoLugar,
  type TotaisDeDisponibilidade,
} from "@/lib/actions/emporio-relatorios-financeiro";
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
import { RelatorioAcoes, consulta } from "./relatorio-acoes";

const ROTULO_DO_LUGAR = { gaveta: "Gaveta", gerencia: "Com a gerência", conta: "Conta" } as const;

const SITUACAO: Record<SituacaoDoLugar, { rotulo: string; variante: "green" | "amber" | "red" | "gray" }> = {
  ok: { rotulo: "Em dia", variante: "green" },
  usando_limite: { rotulo: "Usando o limite", variante: "amber" },
  excedido: { rotulo: "Excedido", variante: "red" },
  limite_vencido: { rotulo: "Limite vencido", variante: "red" },
};

function Totais({ t, titulo }: { t: TotaisDeDisponibilidade; titulo: string }) {
  return (
    <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
      <div className="sm:col-span-3 font-semibold text-texto">{titulo}</div>
      <div className="flex justify-between gap-3">
        <dt className="text-texto-secundario">Positivos</dt>
        <dd className="text-texto">{reaisBr(t.positive_total)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-texto-secundario">Negativos</dt>
        <dd className={t.negative_total < 0 ? "font-medium text-perigo-tinta" : "text-texto"}>{reaisBr(t.negative_total)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-texto-secundario">Líquido</dt>
        <dd className={t.net_total < 0 ? "font-semibold text-perigo-tinta" : "font-semibold text-texto"}>{reaisBr(t.net_total)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-texto-secundario">Limite</dt>
        <dd className="text-texto">{reaisBr(t.limit_total)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-texto-secundario">Usado</dt>
        <dd className="text-texto">{reaisBr(t.used_total)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-texto-secundario">Disponível</dt>
        <dd className="text-texto">{reaisBr(t.available_total)}</dd>
      </div>
    </dl>
  );
}

/** As tabelas das disponibilidades: uma por empresa (lugar a lugar, com os subtotais) e o consolidado com a frase do servidor. */
export function DisponibilidadesTabelas({ view }: { view: DisponibilidadesView }) {
  if (view.companies.length === 0) {
    return <EmptyState titulo="Nenhum lugar com dinheiro ainda">Gavetas, gerências e contas bancárias aparecem aqui.</EmptyState>;
  }
  return (
    <div className="space-y-5">
      {view.companies.map((c) => (
        <section key={c.company_id} className="space-y-3 rounded-lg border border-borda bg-superficie p-4">
          <h3 className="text-base font-semibold text-texto">{c.company_name}</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Lugar</TableHead>
                <TableHead>Próprio</TableHead>
                <TableHead>Limite</TableHead>
                <TableHead>Usado</TableHead>
                <TableHead>Disponível</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {c.places.map((p) => (
                <TableRow key={`${p.kind}-${p.id}`}>
                  <TableCell className="font-medium text-texto">
                    {p.name}
                    <span className="block text-xs font-normal text-texto-secundario">{ROTULO_DO_LUGAR[p.kind]}</span>
                  </TableCell>
                  <TableCell className={p.own < 0 ? "font-medium text-perigo-tinta" : undefined}>{reaisBr(p.own)}</TableCell>
                  <TableCell>{p.limit === null ? "-" : reaisBr(p.limit)}</TableCell>
                  <TableCell>{reaisBr(p.used)}</TableCell>
                  <TableCell>{reaisBr(p.available)}</TableCell>
                  <TableCell>
                    <Badge variant={SITUACAO[p.situation].variante}>{SITUACAO[p.situation].rotulo}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Totais t={c} titulo={`Subtotal de ${c.company_name}`} />
        </section>
      ))}
      <section className="space-y-2 rounded-lg border border-borda-forte bg-superficie p-4">
        <Totais t={view.consolidated} titulo="Consolidado" />
        {view.consolidated.note && <p className="text-sm text-atencao-tinta">{view.consolidated.note}</p>}
      </section>
    </div>
  );
}

/** A mesma conta de `totaisDe` do servidor, em centavos inteiros. */
function totaisDosLugares(lugares: DisponibilidadeDoLugarView[]): TotaisDeDisponibilidade {
  const cent = (v: number) => Math.round(v * 100);
  let pos = 0;
  let neg = 0;
  let lim = 0;
  let usado = 0;
  let disp = 0;
  for (const l of lugares) {
    const c = cent(l.own);
    if (c >= 0) pos += c;
    else neg += c;
    lim += cent(l.limit ?? 0);
    usado += cent(l.used);
    disp += cent(l.available);
  }
  return {
    positive_total: pos / 100,
    negative_total: neg / 100,
    net_total: (pos + neg) / 100,
    limit_total: lim / 100,
    used_total: usado / 100,
    available_total: disp / 100,
  };
}

/** Q697: só os lugares da loja e as contas que valem para ela, com os totais refeitos sobre o que sobrou. */
function recortarPelaLoja(view: DisponibilidadesView, loja: string, contas: Set<string>): DisponibilidadesView {
  const companies = view.companies.flatMap((c) => {
    const places = c.places.filter((p) => (p.kind === "conta" ? contas.has(p.id) : p.establishment_id === loja));
    return places.length ? [{ company_id: c.company_id, company_name: c.company_name, places, ...totaisDosLugares(places) }] : [];
  });
  return {
    today: view.today,
    companies,
    consolidated: {
      ...totaisDosLugares(companies.flatMap((c) => c.places)),
      note: companies.length > 1 ? view.consolidated.note : null,
    },
  };
}

/**
 * "Disponibilidades": o saldo próprio de cada lugar, o limite bancário vigente (só informa), o que está sendo
 * usado e o que ainda cabe, por empresa. A empresa escolhida vai ao servidor (`company_id`); a loja recorta aqui.
 */
export async function DisponibilidadesSecao({
  db,
  user,
  empresa,
  loja = "",
  contasDaLoja,
}: {
  db: TenantPrismaClient;
  user: Ator;
  empresa: string;
  /** "" = todas as lojas. */
  loja?: string;
  /** As contas que valem para a loja (Q698); nulo = a leitura delas falhou. */
  contasDaLoja?: Set<string> | null;
}) {
  const res = await lerDisponibilidadesAction(db, user, { company_id: empresa || undefined });
  const semContas = !!loja && contasDaLoja === null;
  const view = !res.ok || semContas ? null : loja ? recortarPelaLoja(res.data, loja, contasDaLoja ?? new Set()) : res.data;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">Disponibilidades</h2>
      <p className="text-sm text-texto-secundario">
        O que cada lugar tem hoje e o que ainda pode usar do limite do banco. O limite só informa: não bloqueia
        pagamento nem transferência.
      </p>
      {view ? (
        <>
          <RelatorioAcoes
            csvHref={`/api/v1/emporio/finance/availability${consulta({ company_id: empresa || undefined, format: "csv" })}`}
            imprimirHref={`/emporio/imprimir/relatorio/disponibilidades${consulta({ empresa: empresa || undefined })}`}
          />
          {loja && <p className="text-xs text-texto-secundario">O arquivo e a impressão trazem todas as lojas.</p>}
          <DisponibilidadesTabelas view={view} />
        </>
      ) : res.ok ? (
        <p role="alert" className="text-sm text-perigo-tinta">
          Não foi possível ler as contas: por enquanto elas não aparecem.
        </p>
      ) : (
        <EmptyState titulo="Não foi possível ler as disponibilidades">{res.message}</EmptyState>
      )}
    </section>
  );
}
