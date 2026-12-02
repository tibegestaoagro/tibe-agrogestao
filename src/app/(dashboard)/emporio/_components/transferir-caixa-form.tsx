"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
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

// Ordem visual, de cima para baixo. Os nomes são os da API (`POST cash/transfers`).
const ORDEM = ["from", "to", "amount", "fee_amount", "fee_establishment_id", "receipt_ref", "notes"] as const;
type Campo = (typeof ORDEM)[number];

/** Uma ponta do caixa. `valor` é "gerencia:ID" (a gerência de uma loja) ou "conta:ID", para caber num Select. */
export type PontaOpcao = { valor: string; rotulo: string };

/** Uma loja que pode levar a despesa da tarifa. */
export type LojaDaTarifa = { id: string; name: string };

const COMPROVANTE_MAX = 60;

function paraPonta(valor: string): { manager_establishment_id?: string; bank_account_id?: string } {
  const [tipo, id] = [valor.slice(0, valor.indexOf(":")), valor.slice(valor.indexOf(":") + 1)];
  return tipo === "gerencia" ? { manager_establishment_id: id } : { bank_account_id: id };
}

/**
 * Transferir dinheiro (Q92): da gerência de uma loja para outra ou para o
 * banco, entre contas. A gaveta não transfere mais (entrega 2): ela vai ao
 * gerente pela sangria ou pelo malote. Não toca no Financeiro: dinheiro só
 * muda de lugar. As contas só aparecem como origem para dono e administrador
 * (a página decide e passa as `origens`).
 *
 * Saindo de conta bancária, a tarifa do banco pode ser lançada junto (vira uma despesa paga por aquela conta).
 * A despesa precisa de uma loja: quando a empresa da conta tem mais de uma, a pessoa escolhe; com uma só, o
 * servidor usa ela. `lojasDaTarifa` traz, por conta, as lojas da empresa dela (a página resolve, sem somar nada aqui).
 */
export function TransferirCaixaForm({
  origens,
  destinos,
  lojasDaTarifa = {},
}: {
  origens: PontaOpcao[];
  destinos: PontaOpcao[];
  /** Por id da conta, as lojas ativas da empresa dela. */
  lojasDaTarifa?: Record<string, LojaDaTarifa[]>;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "transferir");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [de, setDe] = useState("");
  const [para, setPara] = useState("");
  const [valor, setValor] = useState("");
  const [obs, setObs] = useState("");
  const [tarifa, setTarifa] = useState("");
  const [lojaTarifa, setLojaTarifa] = useState("");
  const [comprovante, setComprovante] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);

  // A tarifa é do banco: só existe com a origem em conta. A loja só se escolhe quando a empresa da conta tem mais de uma.
  const origemEhConta = de.startsWith("conta:");
  const lojasDaConta = origemEhConta ? (lojasDaTarifa[de.slice("conta:".length)] ?? []) : [];
  const escolheLojaDaTarifa = lojasDaConta.length > 1;

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!de) novos.from = "Diga de onde sai o dinheiro.";
    if (!para) novos.to = "Diga para onde vai o dinheiro.";
    else if (para === de) novos.to = "A origem e o destino precisam ser diferentes.";
    const n = lerNumeroBr(valor);
    if (n === null || n <= 0) novos.amount = "O valor da transferência deve ser maior que zero.";
    const tarifaN = origemEhConta && tarifa.trim() ? lerNumeroBr(tarifa) : null;
    if (origemEhConta && tarifa.trim() && (tarifaN === null || tarifaN <= 0)) novos.fee_amount = "A tarifa deve ser maior que zero.";
    if (tarifaN !== null && tarifaN > 0 && escolheLojaDaTarifa && !lojaTarifa) {
      novos.fee_establishment_id = "Escolha a loja que leva a despesa da tarifa.";
    }
    if (Object.keys(novos).length > 0 || n === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    const comTarifa = tarifaN !== null && tarifaN > 0;
    const assinatura = JSON.stringify([de, para, n, obs.trim(), comTarifa ? tarifaN : null, comTarifa ? lojaTarifa : "", comprovante.trim()]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost("/api/v1/emporio/cash/transfers", {
      operation_key: chave.current.key,
      from: paraPonta(de),
      to: paraPonta(para),
      amount: n,
      notes: obs.trim() || null,
      fee_amount: comTarifa ? tarifaN : undefined,
      fee_establishment_id: comTarifa && escolheLojaDaTarifa ? lojaTarifa : undefined,
      receipt_ref: comprovante.trim() || undefined,
      confirmar_saldo_negativo: saldoNegativo !== null,
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        // Nada foi transferido: o aviso pede a confirmação e o reenvio usa a MESMA chave (a assinatura não mudou).
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    chave.current = null;
    setSaldoNegativo(null);
    aviso.sucesso(`Transferido ${reaisBr(n)}.`);
    setOpen(false);
    setDe("");
    setPara("");
    setValor("");
    setObs("");
    setTarifa("");
    setLojaTarifa("");
    setComprovante("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button>Transferir dinheiro</Button>}
      title="Transferir dinheiro"
      description="O dinheiro sai de um lugar e entra no outro, sem virar receita nem despesa."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          err.limparTudo();
          setSaldoNegativo(null);
        }
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Transferir"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} depoisDe="transferência" />}

      <Field label="De" required id={err.idDe("from")} error={err.erros.from}>
        {({ id, ...aria }) => (
          <Select
            value={de}
            onValueChange={(v) => {
              setDe(v);
              setLojaTarifa("");
              setSaldoNegativo(null);
              err.limparCampo("from");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a origem" />
            </SelectTrigger>
            <SelectContent>
              {origens.map((o) => (
                <SelectItem key={o.valor} value={o.valor}>
                  {o.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Para" required id={err.idDe("to")} error={err.erros.to}>
        {({ id, ...aria }) => (
          <Select
            value={para}
            onValueChange={(v) => {
              setPara(v);
              setSaldoNegativo(null);
              err.limparCampo("to");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha o destino" />
            </SelectTrigger>
            <SelectContent>
              {destinos
                .filter((d) => d.valor !== de)
                .map((d) => (
                  <SelectItem key={d.valor} value={d.valor}>
                    {d.rotulo}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Valor (R$)" required id={err.idDe("amount")} error={err.erros.amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              setSaldoNegativo(null);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      {origemEhConta && (
        <Field
          label="Tarifa do banco (R$)"
          id={err.idDe("fee_amount")}
          error={err.erros.fee_amount}
          hint="Opcional. Sai da mesma conta e vira uma despesa em Tarifas bancárias."
        >
          {({ id, ...aria }) => (
            <MoneyInput
              id={id}
              {...aria}
              value={tarifa}
              onValueChange={(v) => {
                setTarifa(v);
                setSaldoNegativo(null);
                err.limparCampo("fee_amount");
              }}
            />
          )}
        </Field>
      )}

      {origemEhConta && escolheLojaDaTarifa && (
        <Field
          label="Loja da tarifa"
          id={err.idDe("fee_establishment_id")}
          error={err.erros.fee_establishment_id}
          hint="Só vale se houver tarifa. A empresa desta conta tem mais de uma loja."
        >
          {({ id, ...aria }) => (
            <Select
              value={lojaTarifa}
              onValueChange={(v) => {
                setLojaTarifa(v);
                err.limparCampo("fee_establishment_id");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue placeholder="Escolha a loja" />
              </SelectTrigger>
              <SelectContent>
                {lojasDaConta.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      <Field label="Comprovante" id={err.idDe("receipt_ref")} error={err.erros.receipt_ref} hint="Opcional. O número do comprovante do banco.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={comprovante}
            maxLength={COMPROVANTE_MAX}
            onChange={(e) => {
              setComprovante(e.target.value);
              err.limparCampo("receipt_ref");
            }}
          />
        )}
      </Field>

      <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional. Ex: depósito do dia.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={obs}
            onChange={(e) => {
              setObs(e.target.value);
              err.limparCampo("notes");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
