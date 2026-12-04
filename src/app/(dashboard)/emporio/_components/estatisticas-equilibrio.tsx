import type { ReactNode } from "react";
import type { TenantPrismaClient } from "@/lib/prisma";
import { reaisBr, lerNumeroBr } from "@/lib/numero-br";
import { lerEquilibrioAction, type EquilibrioView } from "@/lib/actions/emporio-equilibrio";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { FiltroDoEquilibrio } from "./equilibrio-endereco";
import { mesBr } from "./meses";
import { pctBr } from "./formato";

const ESCOPO_POR_EXTENSO = { consolidada: "consolidada", empresa: "da empresa", loja: "da loja" } as const;

/** Texto da URL para o número da action: vazio ou ilegível é "não digitado". */
const lido = (texto: string): number | undefined => {
  const n = lerNumeroBr(texto);
  return n === null ? undefined : n;
};

/**
 * A aba Equilíbrio das Estatísticas (C140): quanto a loja, a empresa ou o conjunto precisa vender no mês para cobrir as
 * despesas fixas (e o complemento) e, se houver, atingir um objetivo de lucro antes dos tributos. Os números são os da
 * DRE do mês. Tudo é leitura: o complemento e o objetivo vêm da URL. Valor que não existe vai escrito, nunca R$ 0,00.
 */
export async function EstatisticasEquilibrio({
  db,
  user,
  filtro,
  nomeDoEscopo,
}: {
  db: TenantPrismaClient;
  user: Parameters<typeof lerEquilibrioAction>[1];
  filtro: FiltroDoEquilibrio;
  /** "Empresa X", "Loja Y" ou vazio na consolidada. */
  nomeDoEscopo: string;
}) {
  const id = filtro.escopo === "empresa" ? filtro.empresa : filtro.escopo === "loja" ? filtro.loja : undefined;
  if (filtro.escopo !== "consolidada" && !id) {
    return <EmptyState titulo="Escolha o que o equilíbrio mostra">Escolha {filtro.escopo === "empresa" ? "uma empresa" : "uma loja"} no filtro acima.</EmptyState>;
  }
  const complemento = lido(filtro.complemento);
  const objetivo = lido(filtro.objetivo);
  const objetivoPct = lido(filtro.objetivoPct);
  // Digitado e ilegível não pode sumir em silêncio: o campo fica fora da conta e a página avisa.
  const ilegiveis = (
    [
      ["o complemento", filtro.complemento, complemento],
      ["o objetivo", filtro.objetivo, objetivo],
      ["o percentual do objetivo", filtro.objetivoPct, objetivoPct],
    ] as const
  ).filter(([, texto, n]) => texto.trim() !== "" && n === undefined);
  const res = await lerEquilibrioAction(db, user, {
    scope: filtro.escopo,
    id,
    month: filtro.mes,
    ...(complemento !== undefined ? { complement: complemento } : {}),
    ...(objetivo !== undefined ? { target_amount: objetivo } : {}),
    ...(objetivoPct !== undefined ? { target_pct: objetivoPct } : {}),
  });
  if (!res.ok) return <EmptyState titulo="Não foi possível calcular o equilíbrio">{res.message}</EmptyState>;
  const v = res.data;
  const titulo = `Equilíbrio ${ESCOPO_POR_EXTENSO[filtro.escopo]}${nomeDoEscopo ? ` ${nomeDoEscopo}` : ""}, ${mesBr(filtro.mes)}`;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-texto" data-eq-titulo>
          {titulo}
        </h2>
        <p className="max-w-3xl text-sm text-texto-secundario">
          Os números são os da DRE do mês. O complemento e o objetivo ficam só neste endereço: nada é gravado. O objetivo é sobre o resultado antes dos tributos.
        </p>
      </div>

      {ilegiveis.length > 0 && (
        <ul className="list-disc space-y-1 rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-4 pl-8 text-sm text-atencao-tinta" data-eq-ilegiveis>
          {ilegiveis.map(([nome]) => (
            <li key={nome}>Não consegui ler {nome} no endereço; ele ficou de fora da conta.</li>
          ))}
        </ul>
      )}

      {v.avisos.length > 0 && (
        <ul className="list-disc space-y-1 rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-4 pl-8 text-sm text-atencao-tinta" data-eq-avisos>
          {v.avisos.map((a) => (
            <li key={a.key} data-aviso={a.key}>
              {a.message}
            </li>
          ))}
        </ul>
      )}

      {v.status === "sem_margem" && (
        <p role="status" className="rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-4 text-sm text-atencao-tinta" data-eq-sem-margem>
          {v.message}
        </p>
      )}

      <section aria-label="Realizado no mês" className="rounded-lg border border-borda bg-superficie p-5 shadow-sm">
        <h3 className="text-base font-semibold text-texto">Realizado no mês</h3>
        <dl className="mt-2">
          <Linha chave="fixas" rotulo="Despesas fixas" valor={v.fixed_expenses === null ? <NaoInformado /> : reaisBr(v.fixed_expenses)} />
          <Linha chave="complemento" rotulo="Complemento" valor={reaisBr(v.complement)} nota="Digitado no filtro: não entra na DRE" />
          <Linha
            chave="receita"
            rotulo="Receita líquida"
            valor={
              v.net_revenue === null ? (
                <NaoInformado />
              ) : (
                <>
                  {reaisBr(v.net_revenue)}
                  {v.sem_deducoes && (
                    <Badge variant="amber" className="ml-2 align-middle" data-sem-deducoes>
                      sem a dedução
                    </Badge>
                  )}
                </>
              )
            }
          />
          <Linha chave="margem" rotulo="Margem de contribuição" valor={margem(v)} />
        </dl>
      </section>

      {v.status === "ok" && v.break_even !== null && v.remaining !== null && (
        <section aria-label="Equilíbrio" className="rounded-lg border border-borda bg-superficie p-5 shadow-sm">
          <h3 className="text-base font-semibold text-texto">Para cobrir as despesas fixas e o complemento</h3>
          <dl className="mt-2">
            <Linha chave="equilibrio" rotulo="Receita líquida de equilíbrio" forte valor={reaisBr(v.break_even)} />
            <Linha
              chave="falta"
              rotulo="Falta vender"
              forte
              valor={v.remaining === 0 ? "Nada: o equilíbrio já foi atingido" : reaisBr(v.remaining)}
              tom={v.remaining === 0 ? "sucesso" : undefined}
            />
          </dl>
        </section>
      )}

      {v.target && <Objetivo v={v} />}

      <section aria-label="Dias comerciais" className="rounded-lg border border-borda bg-superficie p-5 shadow-sm">
        <h3 className="text-base font-semibold text-texto">Por dia</h3>
        <dl className="mt-2">
          <Linha chave="dias" rotulo={`Dias comerciais restantes: ${v.days.remaining} de ${v.days.total}`} valor="" />
          <Linha
            chave="diaria"
            rotulo="Precisa vender por dia"
            forte
            valor={v.daily.need !== null ? reaisBr(v.daily.need) : <span className="font-normal text-texto-secundario">{v.daily.message}</span>}
            nota={v.daily.need !== null ? v.daily.message : undefined}
          />
        </dl>
        <p className="mt-2 text-xs text-texto-secundario">Contam os dias da semana comercial e os feriados cadastrados em Configurações.</p>
      </section>
    </div>
  );
}

function margem(v: EquilibrioView): ReactNode {
  if (v.margin_pct === null || v.contribution === null) return <NaoInformado texto="sem margem no mês" />;
  return `${reaisBr(v.contribution)} (${pctBr(v.margin_pct)})`;
}

function Objetivo({ v }: { v: EquilibrioView }) {
  const alvo = v.target;
  if (!alvo) return null;
  const dois = alvo.amount !== null && alvo.pct !== null;
  return (
    <section aria-label="Objetivo de lucro" className="rounded-lg border border-borda bg-superficie p-5 shadow-sm">
      <h3 className="text-base font-semibold text-texto">Para o objetivo de lucro</h3>
      {alvo.status === "inalcancavel" ? (
        <p role="status" className="mt-2 text-sm font-medium text-perigo-tinta" data-eq-nao-comporta>
          {alvo.message}
        </p>
      ) : (
        <dl className="mt-2">
          <Linha
            chave="objetivo"
            rotulo="Receita líquida para o objetivo (antes dos tributos)"
            forte
            valor={alvo.required === null ? <NaoInformado /> : reaisBr(alvo.required)}
            nota={dois ? `Manda o objetivo em ${alvo.driver === "pct" ? "% da receita líquida" : "R$"}` : undefined}
          />
          {alvo.remaining !== null && (
            <Linha
              chave="falta-objetivo"
              rotulo="Falta vender para o objetivo"
              valor={alvo.remaining === 0 ? "Nada: o objetivo já foi atingido" : reaisBr(alvo.remaining)}
              tom={alvo.remaining === 0 ? "sucesso" : undefined}
            />
          )}
        </dl>
      )}
    </section>
  );
}

function NaoInformado({ texto = "não informado" }: { texto?: string }) {
  return <span className="font-normal italic text-texto-secundario">{texto}</span>;
}

function Linha({ chave, rotulo, valor, nota, forte, tom }: { chave: string; rotulo: string; valor: ReactNode; nota?: string; forte?: boolean; tom?: "sucesso" }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 border-t border-borda py-2.5 first:border-t-0 ${forte ? "text-base font-semibold" : "text-sm"}`} data-eq={chave}>
      <dt className="text-texto">
        {rotulo}
        {nota && <span className="block text-xs font-normal text-texto-secundario">{nota}</span>}
      </dt>
      <dd className={`shrink-0 text-right ${tom === "sucesso" ? "text-sucesso-tinta" : "text-texto"}`} data-eq-valor>
        {valor}
      </dd>
    </div>
  );
}
