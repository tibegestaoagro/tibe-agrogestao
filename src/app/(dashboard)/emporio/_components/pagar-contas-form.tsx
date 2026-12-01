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
import { reaisBr } from "@/lib/numero-br";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";

// Ordem visual. `valores` é a lista de contas com o valor de cada uma, no topo (a recusa de conta
// de fora do Empório, `entry_ids`, cai no rodapé: não é campo da tela); `from` e `paid_at` vêm da API.
const ORDEM = ["valores", "from", "cash_register_id", "paid_at"] as const;
type Campo = (typeof ORDEM)[number];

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
  // Só a saída da gaveta de uma loja mexe em caixa; conta bancária nunca vê o campo.
  const lojaDaGaveta = origem.startsWith("loja:") ? origem.slice(5) : "";
  const abertos = abertosDaLoja(caixas, lojaDaGaveta);
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  const mostrarCaixa = lojaDaGaveta !== "" && (abertos.length !== 1 || !!err.erros.cash_register_id);

  const padrao = (c: { open_amount: number }) => c.open_amount.toFixed(2).replace(".", ",");
  const bruto = (c: { entry_id: string; open_amount: number }) => digitados[c.entry_id] ?? padrao(c);
  const valorDe = (c: { entry_id: string; open_amount: number }) => lerValorDoCampo(bruto(c));
  const totalCent = contas.reduce((s, c) => s + Math.round((valorDe(c) ?? 0) * 100), 0);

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
        if (Math.round(v * 100) > Math.round(c.open_amount * 100)) {
          novos.valores = `${c.name}: o valor passa do que falta (${reaisBr(c.open_amount)}).`;
          break;
        }
      }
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
      valores: contas.map((c) => ({ entry_id: c.entry_id, amount: valorDe(c) })),
      operation_key: chave,
      confirmar_saldo_negativo: saldoNegativo !== null,
      // Hoje vai sem data (o servidor usa o instante); outro dia vai ao meio-dia de Brasília, para não escorregar de dia.
      paid_at: data === hoje ? null : `${data}T12:00:00-03:00`,
      from: tipo === "loja" ? { establishment_id: id } : { bank_account_id: id },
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
