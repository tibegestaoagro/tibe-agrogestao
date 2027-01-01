import Link from "next/link";
import type { HojeView, PosicaoView } from "@/lib/actions/emporio-financeiro";
import { reaisBr } from "@/lib/numero-br";
import { EmptyState } from "@/components/ui/empty-state";
import { dataBr } from "@/lib/emporio/datas";
import { AjudaDaTela } from "./ajuda-da-tela";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const ROTULO_DO_LUGAR: Record<PosicaoView["kind"], string> = {
  gaveta: "Gaveta",
  gerencia: "Com a gerência",
  conta: "Conta",
};

function Cartao({
  titulo,
  href,
  verTudo,
  ajuda,
  children,
}: {
  titulo: string;
  href: string;
  verTudo: string;
  ajuda?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-borda bg-superficie p-5 shadow-sm">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold text-texto">{titulo}</h2>
        {ajuda}
      </div>
      <div className="flex-1 space-y-2">{children}</div>
      <Link
        href={href}
        className="inline-flex min-h-11 items-center text-sm font-medium text-texto-marca hover:underline sm:min-h-0"
      >
        {verTudo}
      </Link>
    </section>
  );
}

function Linha({ rotulo, valor, destaque = false }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="min-w-0 text-texto-secundario">{rotulo}</span>
      <span className={destaque ? "shrink-0 text-base font-semibold text-texto" : "shrink-0 text-texto"}>{valor}</span>
    </div>
  );
}

/** A tela "Hoje" do Financeiro: quatro cartões, cada um levando à aba que resolve. */
export function FinanceiroHoje({ resumo, loja, empresa = "" }: { resumo: HojeView; loja: string; empresa?: string }) {
  const { positions, total_balance, payables_due, receivables_due, overdue_fiado, pending_approvals, unreconciled, cards_to_confirm, cards_overdue, checks_to_complete } = resumo;
  // O A receber filtrado. A loja vem do seletor do topo, então o link não a leva.
  const enderecoDoReceber = (ver: "hoje" | "vencido") => {
    // Os dois cartões que usam isto são de parcelas de cartão: a aba que resolve é a dos Cartões.
    const p = new URLSearchParams({ aba: "cartoes", ver });
    return `/emporio/financeiro/receber?${p.toString()}`;
  };
  const conta = positions.find((p) => p.kind === "conta");
  // O Caixa tem o seletor de empresa: o link leva a empresa que o Hoje está mostrando (e a loja, que só vale dentro dela).
  const enderecoDoCaixa = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams();
    // Sem `lugar`, a página não manda ao extrato e precisa da aba: quem olha a posição quer as Contas.
    if (!extra.lugar) p.set("aba", "contas");
    if (empresa) p.set("empresa", empresa);
    // Q697: sem loja o Caixa abriria na principal, então "todas" vai escrito.
    p.set("loja", loja || "todas");
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `/emporio/caixa?${p.toString()}`;
  };
  const enderecoSemCarimbo = conta ? enderecoDoCaixa({ lugar: `conta:${conta.id}`, carimbo: "sem" }) : enderecoDoCaixa();
  const enderecoDosCheques = "/emporio/financeiro/receber?aba=cheques&cheques=a_completar";
  const aReceberHoje = receivables_due.fiado.total + receivables_due.checks.total + receivables_due.boletos.total + receivables_due.cards.total;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {pending_approvals.count > 0 && (
        <Cartao titulo="Esperando aprovação" href="/emporio/financeiro/aprovacoes" verTudo="Ver os pedidos">
          <p className="text-2xl font-semibold text-atencao-tinta">{reaisBr(pending_approvals.total)}</p>
          <p className="text-sm text-texto-secundario">
            {plural(pending_approvals.count, "pedido de pagamento", "pedidos de pagamento")} acima do teto
          </p>
        </Cartao>
      )}

      {unreconciled.count > 0 && (
        <Cartao
          titulo="A conferir com o banco"
          href={enderecoSemCarimbo}
          verTudo="Ver as linhas a conferir"
          ajuda={
            <AjudaDaTela manual="/manual/emporio/dinheiro#conferir-com-o-banco" rotulo="Sobre a conferência com o banco">
              Compare cada linha com o extrato do banco e clique em Conferir com o banco. O que não bate é PIX que não caiu ou valor lançado com erro.
            </AjudaDaTela>
          }
        >
          <p className="text-2xl font-semibold text-atencao-tinta">{reaisBr(unreconciled.total)}</p>
          <p className="text-sm text-texto-secundario">
            {plural(unreconciled.count, "linha", "linhas")} da conta sem conferir com o banco, nos últimos 30 dias
          </p>
        </Cartao>
      )}

      {checks_to_complete.count > 0 && (
        <Cartao titulo="Cheques a completar" href={enderecoDosCheques} verTudo="Ver os cheques">
          <Linha
            rotulo={`A completar: ${plural(checks_to_complete.count, "cheque", "cheques")}`}
            valor={reaisBr(checks_to_complete.total)}
            destaque
          />
          <p className="text-sm text-texto-secundario">Sem o número, o banco ou a data, o cheque não pode ser depositado.</p>
        </Cartao>
      )}

      {(cards_to_confirm.count > 0 || cards_overdue.count > 0) && (
        <Cartao titulo="Cartão a conferir" href={enderecoDoReceber("hoje")} verTudo="Conferir as parcelas (hoje e anteriores)">
          {cards_to_confirm.count > 0 && (
            <Linha
              rotulo={`A conferir: ${plural(cards_to_confirm.count, "parcela", "parcelas")}`}
              valor={reaisBr(cards_to_confirm.total)}
              destaque
            />
          )}
          {cards_overdue.count > 0 && (
            <>
              <Linha
                rotulo={`Atrasadas: ${plural(cards_overdue.count, "parcela", "parcelas")}`}
                valor={reaisBr(cards_overdue.total)}
                destaque
              />
              <Link
                href={enderecoDoReceber("vencido")}
                className="inline-flex min-h-11 items-center text-sm font-medium text-perigo-tinta hover:underline sm:min-h-0"
              >
                Ver as atrasadas
              </Link>
            </>
          )}
        </Cartao>
      )}

      <Cartao titulo="Posição de caixa" href={enderecoDoCaixa()} verTudo="Ver as posições e o extrato">
        {positions.length === 0 ? (
          <EmptyState compacto titulo="Nenhum lugar com dinheiro ainda." />
        ) : (
          <ul className="divide-y divide-borda">
            {positions.map((p) => (
              <li key={`${p.kind}-${p.id}`} className="py-1.5">
                <Linha rotulo={`${ROTULO_DO_LUGAR[p.kind]}: ${p.name}`} valor={reaisBr(p.balance)} />
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-borda pt-2">
          <Linha rotulo="Total" valor={reaisBr(total_balance)} destaque />
        </div>
      </Cartao>

      <Cartao titulo="Vence hoje a pagar" href="/emporio/financeiro/pagar" verTudo="Pagar contas">
        {payables_due.count === 0 ? (
          <EmptyState compacto titulo="Nada vence hoje, e nada está atrasado." />
        ) : (
          <>
            <Linha
              rotulo={`${plural(payables_due.count, "conta", "contas")} (hoje ou atrasadas)`}
              valor={reaisBr(payables_due.total)}
              destaque
            />
            <ul className="divide-y divide-borda">
              {payables_due.items.slice(0, 5).map((c) => (
                <li key={c.entry_id} className="py-1.5">
                  <Linha
                    rotulo={`${c.name}${c.due_date ? `, ${dataBr(c.due_date)}` : ""}`}
                    valor={reaisBr(c.open_amount)}
                  />
                </li>
              ))}
            </ul>
            {payables_due.count > 5 && (
              <p className="text-xs text-texto-secundario">E mais {payables_due.count - 5} na aba A pagar.</p>
            )}
          </>
        )}
      </Cartao>

      <Cartao titulo="Vence hoje a receber" href="/emporio/financeiro/receber" verTudo="Ver o que receber">
        {aReceberHoje === 0 ? (
          <EmptyState compacto titulo="Nada a receber hoje." />
        ) : (
          <Linha rotulo="Total" valor={reaisBr(aReceberHoje)} destaque />
        )}
        <Linha
          rotulo={`Fiado (${plural(receivables_due.fiado.count, "cliente", "clientes")})`}
          valor={reaisBr(receivables_due.fiado.total)}
        />
        <Linha
          rotulo={`Cheques (${plural(receivables_due.checks.count, "cheque", "cheques")})`}
          valor={reaisBr(receivables_due.checks.total)}
        />
        <Linha
          rotulo={`Boletos (${plural(receivables_due.boletos.count, "boleto", "boletos")})`}
          valor={reaisBr(receivables_due.boletos.total)}
        />
        <Linha
          rotulo={`Cartões (${plural(receivables_due.cards.count, "parcela", "parcelas")})`}
          valor={reaisBr(receivables_due.cards.total)}
        />
      </Cartao>

      <Cartao titulo="Fiado vencido" href="/emporio/financeiro/receber" verTudo="Cobrar e receber">
        {overdue_fiado.customers === 0 ? (
          <EmptyState compacto titulo="Nenhum fiado vencido">Quem comprou fiado está em dia.</EmptyState>
        ) : (
          <>
            <p className="text-2xl font-semibold text-perigo-tinta">{reaisBr(overdue_fiado.total)}</p>
            <p className="text-sm text-texto-secundario">
              {plural(overdue_fiado.customers, "cliente atrasado", "clientes atrasados")}
            </p>
          </>
        )}
      </Cartao>
    </div>
  );
}
