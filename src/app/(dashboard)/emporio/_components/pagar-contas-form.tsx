"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { MoneyInput, lerValorDoCampo } from "@/components/ui/money-input";
import { FormSheet } from "@/components/ui/form-sheet";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";

// Ordem visual. `valores` é a lista de contas com o valor de cada uma, no topo (a recusa de conta
// de fora do Empório, `entry_ids`, cai no rodapé: não é campo da tela); `from` e `paid_at` vêm da API.
// O ajuste (`discount` e os outros) é de UMA conta: com ele, o valor dela é o DINHEIRO (o servidor tira o principal).
// `origens` são as outras saídas quando o dinheiro vem de mais de uma gaveta ou conta.
const ORDEM = [
  "valores",
  "entry_id",
  "discount",
  "discount_reason",
  "interest",
  "fine",
  "other_charges",
  "amount",
  "from",
  "origens",
  "cash_register_id",
  "paid_at",
] as const;
type Campo = (typeof ORDEM)[number];
type ExtraOrigem = { id: string; origem: string; valor: string };
const cent = (v: number) => Math.round(v * 100);
const lerCent = (bruto: string) => {
  const x = lerNumeroBr(bruto);
  return x === null ? 0 : cent(x);
};
const Dinheiro = ({ v }: { v: number }) => <span className="whitespace-nowrap">{reaisBr(v)}</span>;

export type OrigemDoDinheiro = { valor: string; rotulo: string };

/**
 * Paga várias contas de uma vez, saindo da gaveta de uma loja ou de uma conta
 * bancária (Q98). Pagar aqui tira do caixa do Empório, inclusive a conta de
 * compra (lacuna 2.26); o Financeiro só enxerga as contas bancárias.
 */
export function PagarContasForm({
  contas,
  origens,
  hoje,
  aoPagar,
  caixas,
  usuarioId,
  podeGaveta = true,
}: {
  /** Falso para o Financeiro: ele paga pela conta bancária, a gaveta é da loja. */
  podeGaveta?: boolean;
  caixas: CaixaDaLoja[];
  usuarioId: string;
  contas: { entry_id: string; name: string; establishment_name: string | null; open_amount: number }[];
  origens: OrigemDoDinheiro[];
  /** "AAAA-MM-DD" de hoje em Brasília, calculado no servidor. */
  hoje: string;
  aoPagar: () => void;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "pagar");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [origem, setOrigem] = useState("");
  const [data, setData] = useState(hoje);
  const [caixa, setCaixa] = useState("");
  // O que se digitou por conta; sem digitar, vale o aberto (o padrão da baixa total).
  const [digitados, setDigitados] = useState<Record<string, string>>({});
  // Uma chave por painel aberto: o clique duplo repete a chave e o servidor devolve a mesma liquidação.
  const [chave, setChave] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);
  const [comAjuste, setComAjuste] = useState(false);
  const [contaDoAjuste, setContaDoAjuste] = useState("");
  const [desconto, setDesconto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [juros, setJuros] = useState("");
  const [multa, setMulta] = useState("");
  const [outros, setOutros] = useState("");
  const [extras, setExtras] = useState<ExtraOrigem[]>([]);
  // Só a saída da gaveta de uma loja mexe em caixa; conta bancária nunca vê o campo.
  const lojaDaGaveta = origem.startsWith("loja:") ? origem.slice(5) : "";
  const abertos = abertosDaLoja(caixas, lojaDaGaveta);
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  const mostrarCaixa = lojaDaGaveta !== "" && (abertos.length !== 1 || !!err.erros.cash_register_id);

  const padrao = (c: { open_amount: number }) => c.open_amount.toFixed(2).replace(".", ",");
  const bruto = (c: { entry_id: string; open_amount: number }) => digitados[c.entry_id] ?? padrao(c);
  const valorDe = (c: { entry_id: string; open_amount: number }) => lerValorDoCampo(bruto(c));
  // Soma do DINHEIRO: com ajuste, o valor da conta já é o dinheiro; sem ajuste, dinheiro e principal são o mesmo número.
  const totalCent = contas.reduce((s, c) => s + Math.round((valorDe(c) ?? 0) * 100), 0);
  const alvo = contas.find((c) => c.entry_id === contaDoAjuste) ?? contas[0] ?? null;
  const descontoCent = comAjuste ? lerCent(desconto) : 0;
  const encargosCent = comAjuste ? lerCent(juros) + lerCent(multa) + lerCent(outros) : 0;
  const dinheiroDoAlvoCent = alvo ? Math.round((valorDe(alvo) ?? 0) * 100) : 0;
  const principalDoAlvoCent = alvo
    ? Math.max(0, Math.min(cent(alvo.open_amount), dinheiroDoAlvoCent + descontoCent - encargosCent))
    : 0;
  const extrasCent = extras.reduce((s, x) => s + lerCent(x.valor), 0);

  /** Mexeu no ajuste: o valor da conta acompanha o dinheiro que a quita (aberto mais encargos menos desconto). */
  function mudouAjuste(p: { desconto?: string; juros?: string; multa?: string; outros?: string; entryId?: string }) {
    const a = contas.find((c) => c.entry_id === (p.entryId ?? contaDoAjuste)) ?? contas[0];
    if (!a) return;
    const d = lerCent(p.desconto ?? desconto);
    const e = lerCent(p.juros ?? juros) + lerCent(p.multa ?? multa) + lerCent(p.outros ?? outros);
    setDigitados((x) => ({ ...x, [a.entry_id]: (Math.max(0, cent(a.open_amount) + e - d) / 100).toFixed(2).replace(".", ",") }));
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (contas.length === 0) novos.valores = "Escolha ao menos uma conta para pagar.";
    else {
      for (const c of contas) {
        const v = valorDe(c);
        if (v === null || v <= 0) {
          novos.valores = `Informe quanto pagar de ${c.name}.`;
          break;
        }
        const ajustada = comAjuste && alvo?.entry_id === c.entry_id;
        if (!ajustada && Math.round(v * 100) > Math.round(c.open_amount * 100)) {
          novos.valores = `${c.name}: o valor passa do que falta (${reaisBr(c.open_amount)}).`;
          break;
        }
      }
    }
    if (comAjuste && descontoCent > 0 && dinheiroDoAlvoCent === 0 && !motivo.trim()) {
      novos.discount_reason = "Diga o motivo: o desconto quita a conta sem sair dinheiro.";
    }
    if (extras.length > 0) {
      if (extras.some((x) => !x.origem || lerCent(x.valor) <= 0)) novos.origens = "Escolha a origem e o valor de cada saída.";
      else if (extrasCent >= totalCent) novos.origens = "As outras saídas somam o total: não sobra nada para a primeira origem.";
    }
    if (!origem) novos.from = podeGaveta ? "Diga de onde sai o dinheiro: uma gaveta ou uma conta." : "Escolha a conta de onde sai o dinheiro.";
    if (origem && lojaDaGaveta && abertos.length > 1 && !caixaEscolhido) novos.cash_register_id = "Escolha o caixa de onde sai o dinheiro.";
    if (!data) novos.paid_at = "Informe a data do pagamento.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const [tipo, id] = origem.split(":");
    const res = await apiPost<{ waiting_approval?: boolean }>("/api/v1/emporio/payables/pay", {
      entry_ids: contas.map((c) => c.entry_id),
      valores: contas.map((c) => ({
        entry_id: c.entry_id,
        amount: valorDe(c),
        ...(comAjuste && alvo?.entry_id === c.entry_id
          ? {
              ...(descontoCent > 0 ? { discount: descontoCent / 100 } : {}),
              ...(descontoCent > 0 && motivo.trim() ? { discount_reason: motivo.trim() } : {}),
              ...(lerCent(juros) > 0 ? { interest: lerCent(juros) / 100 } : {}),
              ...(lerCent(multa) > 0 ? { fine: lerCent(multa) / 100 } : {}),
              ...(lerCent(outros) > 0 ? { other_charges: lerCent(outros) / 100 } : {}),
            }
          : {}),
      })),
      operation_key: chave,
      confirmar_saldo_negativo: saldoNegativo !== null,
      // Hoje vai sem data (o servidor usa o instante); outro dia vai ao meio-dia de Brasília, para não escorregar de dia.
      paid_at: data === hoje ? null : `${data}T12:00:00-03:00`,
      ...(extras.length === 0
        ? { from: tipo === "loja" ? { establishment_id: id } : { bank_account_id: id } }
        : {
            origens: [
              { from: tipo === "loja" ? { establishment_id: id } : { bank_account_id: id }, amount: (totalCent - extrasCent) / 100 },
              ...extras.map((x) => {
                const [t, i] = x.origem.split(":");
                const caixaDela = t === "loja" ? caixaInicial(abertosDaLoja(caixas, i), usuarioId) : "";
                return {
                  from: t === "loja" ? { establishment_id: i } : { bank_account_id: i },
                  amount: lerCent(x.valor) / 100,
                  ...(caixaDela ? { cash_register_id: caixaDela } : {}),
                };
              }),
            ],
          }),
      cash_register_id: tipo === "loja" && caixaEscolhido ? caixaEscolhido : null,
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        // Nada foi pago: o aviso pede a confirmação e o mesmo botão reenvia com ela.
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    if (res.data?.waiting_approval === true) {
      aviso.sucesso("Ficou esperando aprovação do Dono ou do Gerente geral.");
    } else {
      aviso.sucesso(contas.length === 1 ? "Conta paga." : `${contas.length} contas pagas.`);
    }
    setOpen(false);
    aoPagar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button disabled={contas.length === 0}>Pagar selecionadas ({contas.length})</Button>}
      title="Pagar contas"
      description="O dinheiro sai da gaveta ou da conta que você escolher, e o pagamento entra no caixa do Empório."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setData(hoje);
          setDigitados({});
          setChave(crypto.randomUUID());
          setSaldoNegativo(null);
          setComAjuste(false);
          setContaDoAjuste("");
          setDesconto("");
          setMotivo("");
          setJuros("");
          setMulta("");
          setOutros("");
          setExtras([]);
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : `Pagar ${reaisBr(totalCent / 100)}`}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} />}

      <Field label="Valor a pagar por conta" id={err.idDe("valores")} error={err.erros.valores}>
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3 text-sm focus-visible:outline-none">
            {contas.map((c) => (
              <div key={c.entry_id} className="space-y-1">
                <p className="flex justify-between gap-3 text-texto">
                  <span className="truncate">
                    {c.name}
                    {c.establishment_name ? `, ${c.establishment_name}` : ""}
                  </span>
                  <span className="shrink-0 text-texto-secundario">Falta {reaisBr(c.open_amount)}</span>
                </p>
                <MoneyInput
                  aria-label={`Valor a pagar de ${c.name}`}
                  value={bruto(c)}
                  hideEcho
                  onValueChange={(v) => {
                    setDigitados((d) => ({ ...d, [c.entry_id]: v }));
                    setSaldoNegativo(null);
                    err.limparCampo("valores");
                  }}
                />
              </div>
            ))}
            <p className="flex justify-between gap-3 border-t border-borda pt-1 font-semibold text-texto">
              <span>Total</span>
              <span>{reaisBr(totalCent / 100)}</span>
            </p>
          </div>
        )}
      </Field>

      {!comAjuste && contas.length > 0 && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setComAjuste(true);
              mudouAjuste({});
            }}
          >
            Dar desconto ou lançar juros e multa
          </Button>
        </div>
      )}

      {comAjuste && alvo && (
        <>
          <Field
            label="Conta que recebe o desconto ou os encargos"
            id={err.idDe("entry_id")}
            error={err.erros.entry_id}
            hint="Desconto e encargos são de uma conta. Para ajustar outra, pague em duas vezes."
          >
            {({ id, ...aria }) => (
              <Select
                value={alvo.entry_id}
                onValueChange={(v) => {
                  if (v === "") return;
                  setContaDoAjuste(v);
                  mudouAjuste({ entryId: v });
                }}
              >
                <SelectTrigger id={id} {...aria}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {contas.map((c) => (
                    <SelectItem key={c.entry_id} value={c.entry_id}>
                      {c.name}, falta {reaisBr(c.open_amount)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          {(
            [
              ["Desconto (R$)", "discount", desconto, setDesconto, "desconto"],
              ["Juros (R$)", "interest", juros, setJuros, "juros"],
              ["Multa (R$)", "fine", multa, setMulta, "multa"],
              ["Outros acréscimos (R$)", "other_charges", outros, setOutros, "outros"],
            ] as const
          ).map(([rotulo, nome, v, set, chaveDoProximo]) => (
            <Field key={nome} label={rotulo} id={err.idDe(nome)} error={err.erros[nome]}>
              {({ id, ...aria }) => (
                <MoneyInput
                  id={id}
                  {...aria}
                  value={v}
                  onValueChange={(x) => {
                    set(x);
                    setSaldoNegativo(null);
                    err.limparCampo(nome);
                    mudouAjuste({ [chaveDoProximo]: x });
                  }}
                />
              )}
            </Field>
          ))}
          <Field
            label="Motivo do desconto"
            id={err.idDe("discount_reason")}
            error={err.erros.discount_reason}
            hint="Obrigatório quando o desconto quita a conta sem sair dinheiro."
          >
            {({ id, ...aria }) => (
              <Input
                id={id}
                {...aria}
                value={motivo}
                maxLength={300}
                onChange={(e) => {
                  setMotivo(e.target.value);
                  err.limparCampo("discount_reason");
                }}
              />
            )}
          </Field>
          <Field label="Dinheiro desta conta" id={err.idDe("amount")} error={err.erros.amount}>
            {({ id, ...aria }) => (
              <p id={id} tabIndex={-1} {...aria} className="text-sm text-texto focus-visible:outline-none">
                Dinheiro: <strong><Dinheiro v={dinheiroDoAlvoCent / 100} /></strong>. Abate <Dinheiro v={principalDoAlvoCent / 100} /> da conta
                {descontoCent > 0 && (
                  <>
                    , desconto <Dinheiro v={descontoCent / 100} />
                  </>
                )}
                {encargosCent > 0 && (
                  <>
                    , encargos <Dinheiro v={encargosCent / 100} />
                  </>
                )}
                .
              </p>
            )}
          </Field>
        </>
      )}

      <Field label="De onde sai o dinheiro" required id={err.idDe("from")} error={err.erros.from}>
        {({ id, ...aria }) => (
          <Select
            value={origem}
            onValueChange={(v) => {
              setOrigem(v);
              setSaldoNegativo(null);
              err.limparCampo("from");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a gaveta ou a conta" />
            </SelectTrigger>
            <SelectContent>
              {origens.filter((o) => podeGaveta || !o.valor.startsWith("loja:")).map((o) => (
                <SelectItem key={o.valor} value={o.valor}>
                  {o.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label="Outras saídas do dinheiro"
        id={err.idDe("origens")}
        error={err.erros.origens}
        hint={
          extras.length === 0
            ? "Se o dinheiro sai de mais de uma gaveta ou conta, acrescente as outras aqui."
            : `A primeira origem fica com o resto: ${reaisBr(Math.max(0, totalCent - extrasCent) / 100)}.`
        }
      >
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3 focus-visible:outline-none">
            {extras.map((x, i) => (
              <div key={x.id} className="space-y-2 rounded-md border border-borda p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-texto">Saída {i + 2}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setExtras((l) => l.filter((y) => y.id !== x.id));
                      setSaldoNegativo(null);
                      err.limparCampo("origens");
                    }}
                  >
                    Remover
                  </Button>
                </div>
                <Select
                  value={x.origem}
                  onValueChange={(v) => {
                    setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, origem: v } : y)));
                    setSaldoNegativo(null);
                    err.limparCampo("origens");
                  }}
                >
                  <SelectTrigger aria-label={`Origem da saída ${i + 2}`}>
                    <SelectValue placeholder="Escolha a gaveta ou a conta" />
                  </SelectTrigger>
                  <SelectContent>
                    {origens.filter((o) => podeGaveta || !o.valor.startsWith("loja:")).map((o) => (
                      <SelectItem key={o.valor} value={o.valor}>
                        {o.rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <MoneyInput
                  aria-label={`Valor da saída ${i + 2}`}
                  value={x.valor}
                  onValueChange={(v) => {
                    setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, valor: v } : y)));
                    setSaldoNegativo(null);
                    err.limparCampo("origens");
                  }}
                />
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExtras((l) => [...l, { id: crypto.randomUUID(), origem: "", valor: "" }])}
            >
              Acrescentar outra saída
            </Button>
          </div>
        )}
      </Field>

      {mostrarCaixa && (
        <Field
          label="Caixa de onde sai o dinheiro"
          required={abertos.length > 1}
          id={err.idDe("cash_register_id")}
          error={err.erros.cash_register_id}
        >
          {({ id, ...aria }) => (
            <CaixaDaOperacao
              id={id}
              aria={aria}
              abertos={abertos}
              valor={caixaEscolhido}
              aoMudar={(v) => {
                setCaixa(v);
                err.limparCampo("cash_register_id");
              }}
            />
          )}
        </Field>
      )}

      <Field label="Data do pagamento" required id={err.idDe("paid_at")} error={err.erros.paid_at}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={data}
            max={hoje}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("paid_at");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
