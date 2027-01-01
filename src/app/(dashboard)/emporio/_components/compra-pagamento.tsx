"use client";

import { useEffect, useRef, useState } from "react";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiGet } from "@/lib/client-api";
import type { CaixaView } from "@/lib/actions/emporio-caixa";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, paraCaixasDaLoja, type CaixaDaLoja } from "./caixas-da-loja";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";

/**
 * A parte de pagamento de uma compra: forma, vencimento ou parcelas e de onde
 * saiu o dinheiro. Usada pela "Compra sem nota" e pela compra de uma máquina usada,
 * que mandam o mesmo `payment` para o servidor.
 *
 * O estado mora no hook (o painel precisa dele na hora de enviar) e os campos
 * no componente. Os erros continuam no painel: os nomes são os da API.
 */

type Kind = "a_vista" | "a_prazo" | "parcelada";

type ParcelaLinha = { key: number; valor: string; vencimento: string };

export type CampoDePagamento = "payment" | "due_date" | "down_payment" | "installments" | "paid_from" | "cash_register_id";

/** O recorte de `useErrosDeFormulario` que o pagamento usa; o painel passa o dele inteiro. */
type ErrosDoPagamento = Pick<
  ReturnType<typeof useErrosDeFormulario<CampoDePagamento>>,
  "erros" | "idDe" | "limparCampo" | "reprovar" | "setGlobal"
>;

const KIND_ROTULO: Record<Kind, string> = {
  a_vista: "À vista",
  a_prazo: "A prazo",
  parcelada: "Parcelada",
};

export const centavos = (v: number) => Math.round(v * 100);

export function hoje(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dia}`;
}

export const paraIso = (data: string) => new Date(`${data}T12:00:00`).toISOString();

/** "2026-01-31" + 1 mês = "2026-02-28": o dia encolhe para caber no mês. */
function somarMeses(iso: string, meses: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

const centavosParaCampo = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export function usePagamentoDaCompra({
  aberto,
  loja,
  total,
  semPagamento,
  semPagarNoAto = false,
  err,
}: {
  /** Q611: quem não paga no ato só lança a prazo ou parcelado, sem entrada e sem origem do dinheiro. */
  semPagarNoAto?: boolean;
  /** O painel está aberto: é quando os saldos das contas e gavetas são lidos. */
  aberto: boolean;
  loja: string;
  /** Total da compra em centavos (itens mais frete). */
  total: number;
  /** Compra de propriedade do dono: sem forma de pagamento. */
  semPagamento: boolean;
  err: ErrosDoPagamento;
}) {
  const contador = useRef(0);
  const proximo = () => {
    contador.current += 1;
    return contador.current;
  };

  const formaInicial: Kind = semPagarNoAto ? "a_prazo" : "a_vista";
  const [forma, setForma] = useState<Kind>(formaInicial);
  const [vencimento, setVencimento] = useState("");
  const [entrada, setEntrada] = useState("");
  const [parcelas, setParcelas] = useState<ParcelaLinha[]>([]);
  const [nParcelas, setNParcelas] = useState("2");
  const [primeiroVenc, setPrimeiroVenc] = useState("");
  // De onde saiu o dinheiro da parte paga: "gaveta" ou "conta:<id>". Os saldos vêm do servidor ao abrir o painel;
  // quem não vê as contas (o Vendedor) recebe só a gaveta.
  const [lugar, setLugar] = useState("");
  const [caixa, setCaixa] = useState("");
  const [dinheiroDaCasa, setDinheiroDaCasa] = useState<{
    contas: { id: string; nome: string; saldo: number }[];
    caixas: CaixaDaLoja[];
  } | null>(null);

  useEffect(() => {
    if (!aberto || semPagarNoAto) return;
    let vivo = true;
    apiGet<CaixaView>("/api/v1/emporio/cash").then((res) => {
      if (!vivo || !res.ok) return;
      setDinheiroDaCasa({
        contas: res.data.accounts.map((a) => ({ id: a.bank_account_id, nome: a.name, saldo: a.balance })),
        caixas: paraCaixasDaLoja(res.data.drawers.flatMap((d) => d.registers)),
      });
    });
    return () => {
      vivo = false;
    };
  }, [aberto, semPagarNoAto]);

  function reiniciar() {
    setLugar("");
    setCaixa("");
    setForma(formaInicial);
    setVencimento("");
    setEntrada("");
    setParcelas([]);
    setNParcelas("2");
    setPrimeiroVenc("");
  }

  const valorEntrada = lerNumeroBr(entrada);
  const totalEntrada = valorEntrada === null || valorEntrada < 0 ? 0 : centavos(valorEntrada);
  const somaParcelas = parcelas.reduce((s, p) => {
    const v = lerNumeroBr(p.valor);
    return s + (v === null || v <= 0 ? 0 : centavos(v));
  }, 0);
  const falta = total - totalEntrada - somaParcelas;
  // Há parte paga na hora (à vista com total, ou entrada): o dinheiro não aparece, sai de um lugar.
  const temParteTrazida = !semPagamento && ((forma === "a_vista" && total > 0) || (forma === "parcelada" && totalEntrada > 0));
  const abertos = lugar === "gaveta" ? abertosDaLoja(dinheiroDaCasa?.caixas ?? [], loja) : [];
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, "");
  const mostrarCaixa = lugar === "gaveta" && (abertos.length !== 1 || !!err.erros.cash_register_id);

  function atualizarParcela(key: number, parte: Partial<ParcelaLinha>) {
    setParcelas((lista) => lista.map((p) => (p.key === key ? { ...p, ...parte } : p)));
    err.limparCampo("installments");
  }

  function dividir() {
    const n = Number(nParcelas.trim());
    if (!Number.isInteger(n) || n < 1 || n > 60 || !primeiroVenc) {
      err.setGlobal(null);
      err.reprovar({ installments: "Diga em quantas parcelas e o primeiro vencimento." });
      return;
    }
    const restante = total - totalEntrada;
    if (restante <= 0) {
      err.setGlobal(null);
      err.reprovar({ installments: "Não há valor a dividir: confira os itens, o frete e a entrada." });
      return;
    }
    const base = Math.floor(restante / n);
    setParcelas(
      Array.from({ length: n }, (_, i) => ({
        key: proximo(),
        valor: centavosParaCampo(i === n - 1 ? restante - base * (n - 1) : base),
        vencimento: somarMeses(primeiroVenc, i),
      })),
    );
    err.limparCampo("installments");
  }

  /**
   * Cobra o que a tela mostra. `totalIncerto` é o painel dizendo que o valor ou
   * o frete já estão errados: aí a soma das parcelas não é cobrada.
   */
  function validar(novos: Partial<Record<CampoDePagamento, string>>, totalIncerto: boolean) {
    // Campo que some da tela não é cobrado: o vencimento só existe a prazo.
    if (!semPagamento && forma === "a_prazo" && !vencimento) novos.due_date = "Informe quando a conta vence.";
    if (!semPagamento && forma === "parcelada") {
      if (entrada.trim() !== "" && (valorEntrada === null || valorEntrada < 0)) {
        novos.down_payment = "Não consegui ler esse valor.";
      }
      const incompleta = parcelas.some((p) => {
        const v = lerNumeroBr(p.valor);
        return v === null || v <= 0 || !p.vencimento;
      });
      if (parcelas.length === 0) novos.installments = "Informe as parcelas.";
      else if (incompleta) novos.installments = "Cada parcela precisa de valor maior que zero e vencimento.";
      else if (!totalIncerto && !novos.down_payment && falta !== 0) {
        novos.installments = `As parcelas não fecham o total: ${falta > 0 ? "faltam" : "sobram"} ${reaisBr(Math.abs(falta) / 100)}.`;
      }
    }

    if (temParteTrazida && !lugar) novos.paid_from = "Diga de onde saiu o dinheiro: a gaveta da loja ou uma conta.";
    if (temParteTrazida && lugar === "gaveta" && abertos.length > 1 && !caixaEscolhido) {
      novos.cash_register_id = "Escolha o caixa de onde saiu o dinheiro.";
    }
  }

  /** O `payment` da API. Só chamar depois de `validar` sem recusa e quando há pagamento. */
  function corpo() {
    return {
      kind: forma,
      due_date: forma === "a_prazo" ? paraIso(vencimento) : null,
      down_payment: forma === "parcelada" ? valorEntrada : null,
      installments:
        forma === "parcelada"
          ? parcelas.map((p) => ({ amount: lerNumeroBr(p.valor) as number, due_date: paraIso(p.vencimento) }))
          : null,
      paid_from: temParteTrazida
        ? lugar === "gaveta"
          ? { establishment_id: loja, cash_register_id: caixaEscolhido || null }
          : { bank_account_id: lugar.slice("conta:".length) }
        : null,
    };
  }

  return {
    err,
    semPagamento,
    semPagarNoAto,
    validar,
    corpo,
    reiniciar,
    forma,
    setForma,
    vencimento,
    setVencimento,
    entrada,
    setEntrada,
    parcelas,
    setParcelas,
    nParcelas,
    setNParcelas,
    primeiroVenc,
    setPrimeiroVenc,
    lugar,
    setLugar,
    setCaixa,
    contas: dinheiroDaCasa?.contas ?? [],
    falta,
    temParteTrazida,
    loja,
    abertos,
    caixaEscolhido,
    mostrarCaixa,
    atualizarParcela,
    dividir,
    proximo,
  };
}

export function CamposDePagamento({ pg }: { pg: ReturnType<typeof usePagamentoDaCompra> }) {
  const { err, forma, parcelas, falta, lugar, abertos, caixaEscolhido } = pg;
  return (
    <>
      {pg.semPagamento ? (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-sm text-texto">
          Compra de propriedade do dono: entra só o custo, sem conta a pagar.
        </p>
      ) : (
        <Field label="Forma de pagamento" required id={err.idDe("payment")} error={err.erros.payment}>
          {({ id, ...aria }) => (
            <Select
              value={forma}
              onValueChange={(v) => {
                pg.setForma(v as Kind);
                err.limparCampo("payment");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(KIND_ROTULO) as Kind[]).filter((k) => !pg.semPagarNoAto || k !== "a_vista").map((k) => (
                  <SelectItem key={k} value={k}>
                    {KIND_ROTULO[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      {!pg.semPagamento && forma === "a_prazo" && (
        <Field label="Vencimento" required id={err.idDe("due_date")} error={err.erros.due_date}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              value={pg.vencimento}
              onChange={(e) => {
                pg.setVencimento(e.target.value);
                err.limparCampo("due_date");
              }}
            />
          )}
        </Field>
      )}

      {!pg.semPagamento && forma === "parcelada" && (
        <>
          {!pg.semPagarNoAto && <Field
            label="Entrada (R$)"
            id={err.idDe("down_payment")}
            error={err.erros.down_payment}
            hint="Opcional. A entrada é paga na hora."
          >
            {({ id, ...aria }) => (
              <MoneyInput
                id={id}
                {...aria}
                value={pg.entrada}
                onValueChange={(v) => {
                  pg.setEntrada(v);
                  err.limparCampo("down_payment");
                }}
              />
            )}
          </Field>}

          <Field label="Parcelas" required id={err.idDe("installments")} error={err.erros.installments}>
            {({ id, ...aria }) => (
              <div id={id} tabIndex={-1} {...aria} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    inputMode="numeric"
                    aria-label="Número de parcelas"
                    placeholder="Quantas parcelas"
                    value={pg.nParcelas}
                    onChange={(e) => pg.setNParcelas(e.target.value)}
                  />
                  <Input
                    type="date"
                    aria-label="Primeiro vencimento"
                    value={pg.primeiroVenc}
                    onChange={(e) => pg.setPrimeiroVenc(e.target.value)}
                  />
                </div>
                <Button type="button" variant="outline" size="sm" onClick={pg.dividir}>
                  Dividir o restante em parcelas mensais
                </Button>

                {parcelas.map((p, n) => (
                  <div key={p.key} className="grid grid-cols-[1fr_1fr_auto] items-start gap-2">
                    <MoneyInput
                      aria-label={`Valor da parcela ${n + 1}`}
                      value={p.valor}
                      onValueChange={(v) => pg.atualizarParcela(p.key, { valor: v })}
                      hideEcho
                    />
                    <Input
                      type="date"
                      aria-label={`Vencimento da parcela ${n + 1}`}
                      value={p.vencimento}
                      onChange={(e) => pg.atualizarParcela(p.key, { vencimento: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remover parcela ${n + 1}`}
                      onClick={() => {
                        pg.setParcelas((l) => l.filter((x) => x.key !== p.key));
                        err.limparCampo("installments");
                      }}
                    >
                      Remover
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => pg.setParcelas((l) => [...l, { key: pg.proximo(), valor: "", vencimento: "" }])}
                >
                  Adicionar parcela
                </Button>

                <p className="text-sm text-texto-secundario">
                  {falta === 0
                    ? "As parcelas fecham o total."
                    : falta > 0
                      ? `Falta fechar ${reaisBr(falta / 100)}.`
                      : `As parcelas passam ${reaisBr(-falta / 100)} do total.`}
                </p>
              </div>
            )}
          </Field>
        </>
      )}

      {pg.temParteTrazida && (
        <Field label="De onde saiu o dinheiro" required id={err.idDe("paid_from")} error={err.erros.paid_from}>
          {({ id, ...aria }) => (
            <Select
              value={lugar}
              onValueChange={(v) => {
                pg.setLugar(v);
                err.limparCampo("paid_from");
                err.limparCampo("cash_register_id");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue placeholder="Escolha a gaveta da loja ou uma conta" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gaveta">Gaveta da loja</SelectItem>
                {pg.contas.map((c) => (
                  <SelectItem key={c.id} value={`conta:${c.id}`}>
                    {`Conta: ${c.nome} (${reaisBr(c.saldo)})`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      {pg.temParteTrazida && pg.mostrarCaixa && (
        <Field
          label="Caixa de onde saiu o dinheiro"
          required={abertos.length > 1}
          id={err.idDe("cash_register_id")}
          error={err.erros.cash_register_id}
        >
          {({ id, ...aria }) => (
            <CaixaDaOperacao
              lojaId={pg.loja}
              id={id}
              aria={aria}
              abertos={abertos}
              valor={caixaEscolhido}
              aoMudar={(v) => {
                pg.setCaixa(v);
                err.limparCampo("cash_register_id");
              }}
            />
          )}
        </Field>
      )}
    </>
  );
}
