import type { LimiteView } from "@/lib/actions/emporio-limites";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { EncerrarLimiteBotao, LimiteForm } from "./limite-form";

const STATUS: Record<LimiteView["status"], { rotulo: string; variante: "green" | "blue" | "gray" }> = {
  vigente: { rotulo: "Vigente", variante: "green" },
  futuro: { rotulo: "Futuro", variante: "blue" },
  encerrado: { rotulo: "Encerrado", variante: "gray" },
};

const taxaBr = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}% ao mês`;

/**
 * Os limites bancários (cheque especial) de cada conta, por vigência: o vigente primeiro, depois os futuros e os
 * encerrados. Novo, editar e encerrar são do Dono e do Gerente geral, como o cadastro da conta. Não existe apagar:
 * o limite que acabou fica na lista, porque a situação "limite vencido" das disponibilidades depende dele.
 */
export function LimitesBancarios({
  contas,
}: {
  contas: { id: string; name: string; limites: LimiteView[] }[];
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">Limites bancários</h2>
      <p className="text-sm text-texto-secundario">
        O cheque especial de cada conta, com a vigência. O limite só informa nas Disponibilidades: não bloqueia
        pagamento nem transferência.
      </p>
      <div className="space-y-4">
        {contas.map((c) => (
          <div key={c.id} className="space-y-2 rounded-lg border border-borda bg-superficie p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-texto">{c.name}</h3>
              <LimiteForm contaId={c.id} contaNome={c.name} />
            </div>
            {c.limites.length === 0 ? (
              <p className="text-sm text-texto-secundario">Nenhum limite cadastrado para esta conta.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vigência</TableHead>
                    <TableHead>Valor</TableHead>
                    <TableHead>Taxa</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead>Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {c.limites.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-sm">
                        De {dataBr(l.starts_on)} {l.ends_on ? `até ${dataBr(l.ends_on)}` : "sem data de fim"}
                        {l.notes && <span className="block text-xs text-texto-secundario">{l.notes}</span>}
                      </TableCell>
                      <TableCell>{reaisBr(l.amount)}</TableCell>
                      <TableCell className="text-sm">{l.monthly_rate === null ? "-" : taxaBr(l.monthly_rate)}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS[l.status].variante}>{STATUS[l.status].rotulo}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">
                          <LimiteForm contaId={c.id} contaNome={c.name} limite={l} />
                          {l.status === "vigente" && <EncerrarLimiteBotao contaId={c.id} limiteId={l.id} />}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
