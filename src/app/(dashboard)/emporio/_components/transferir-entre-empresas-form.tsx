"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";

// Ordem visual, de cima para baixo. Os nomes são os da API (`POST finance/intercompany/transfers`).
const ORDEM = [
  "from_bank_account_id",
  "to_bank_account_id",
  "amount",
  "obrigacao_de_devolver",
  "parcelas",
  "fee_amount",
  "fee_establishment_id",
  "receipt_ref",
  "notes",
] as const;
type Campo = (typeof ORDEM)[number];

const MAX_PARCELAS = 24;
const COMPROVANTE_MAX = 60;
const NOTA_MAX = 500;

/** Uma conta ativa, com a empresa dela. A página resolve o nome da empresa e o saldo; aqui nada se soma. */
export type ContaEntreEmpresas = { id: string; name: string; company_id: string; company_name: string; balance: number };

/** Uma loja que pode levar a despesa da tarifa (as da empresa da conta de saída). */
export type LojaDaTarifaEntreEmpresas = { id: string; name: string };

type Parcela = { venc: string; valor: string };

const centavos = (n: number) => Math.round(n * 100);

/**
 * Transferir entre empresas: dinheiro de uma conta de uma empresa do grupo para a conta de outra. Com "Tem obrigação
 * de devolver?" nascem as parcelas (título a receber na origem, a pagar no destino); sem ela, é só o dinheiro andando.
 * Só Dono e Financeiro: a página decide e esconde o botão dos demais, e o servidor confere de novo.
 */
export function TransferirEntreEmpresasForm({
  contas,
  lojasDaTarifa,
}: {
  contas: ContaEntreEmpresas[];
  /** Por id da conta de saída, as lojas ativas da empresa dela. */
  lojasDaTarifa: Record<string, LojaDaTarifaEntreEmpresas[]>;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "entre-empresas-transferir");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [de, setDe] = useState("");
  const [para, setPara] = useState("");
  const [valor, setValor] = useState("");
  const [devolver, setDevolver] = useState<"" | "sim" | "nao">("");
  const [parcelas, setParcelas] = useState<Parcela[]>([{ venc: "", valor: "" }]);
  const [tarifa, setTarifa] = useState("");
  const [lojaTarifa, setLojaTarifa] = useState("");
  const [comprovante, setComprovante] = useState("");
  const [obs, setObs] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);

  const contaDe = contas.find((c) => c.id === de);
  const destinos = contas.filter((c) => c.id !== de && (!contaDe || c.company_id !== contaDe.company_id));
  const lojasDaConta = de ? (lojasDaTarifa[de] ?? []) : [];
  const escolheLojaDaTarifa = lojasDaConta.length > 1;

  function limpar() {
    setDe("");
    setPara("");
    setValor("");
    setDevolver("");
    setParcelas([{ venc: "", valor: "" }]);
    setTarifa("");
    setLojaTarifa("");
    setComprovante("");
    setObs("");
  }

  function mudouAlgo() {
    setSaldoNegativo(null);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!de) novos.from_bank_account_id = "Diga de qual conta sai o dinheiro.";
    if (!para) novos.to_bank_account_id = "Diga para qual conta vai o dinheiro.";
    const n = lerNumeroBr(valor);
    if (n === null || n <= 0) novos.amount = "O valor da transferência deve ser maior que zero.";
    if (!devolver) novos.obrigacao_de_devolver = "Diga se a empresa de destino precisa devolver o dinheiro.";

    let parcelasEnvio: { due_date: string; amount: number }[] | undefined;
    if (devolver === "sim") {
      // Uma parcela só e sem valor: ela é o total.
      const lidas = parcelas.map((p, i) => ({
        venc: p.venc,
        n: parcelas.length === 1 && !p.valor.trim() && n !== null && n > 0 ? n : lerNumeroBr(p.valor),
        i,
      }));
      if (lidas.some((p) => !p.venc)) novos.parcelas = "Cada parcela precisa de um vencimento.";
      else if (lidas.some((p) => p.n === null || p.n <= 0)) novos.parcelas = "Cada parcela precisa de um valor maior que zero.";
      else if (n !== null && n > 0) {
        const soma = lidas.reduce((s, p) => s + centavos(p.n as number), 0);
        if (soma !== centavos(n)) novos.parcelas = `As parcelas somam ${reaisBr(soma / 100)}, e a transferência é de ${reaisBr(n)}. Confira os valores.`;
      }
      if (!novos.parcelas) parcelasEnvio = lidas.map((p) => ({ due_date: p.venc, amount: p.n as number }));
    }

    const tarifaN = tarifa.trim() ? lerNumeroBr(tarifa) : null;
    if (tarifa.trim() && (tarifaN === null || tarifaN <= 0)) novos.fee_amount = "A tarifa deve ser maior que zero.";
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
    // A mesma chave vale para o reenvio do MESMO envio (confirmação de saldo negativo); outro conteúdo, outra chave.
    const assinatura = JSON.stringify([de, para, n, devolver, parcelasEnvio ?? null, comTarifa ? tarifaN : null, comTarifa ? lojaTarifa : "", comprovante.trim(), obs.trim()]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost("/api/v1/emporio/finance/intercompany/transfers", {
      operation_key: chave.current.key,
      from_bank_account_id: de,
      to_bank_account_id: para,
      amount: n,
      obrigacao_de_devolver: devolver === "sim",
      parcelas: parcelasEnvio,
      notes: obs.trim() || null,
      receipt_ref: comprovante.trim() || undefined,
      fee_amount: comTarifa ? tarifaN : undefined,
      fee_establishment_id: comTarifa && escolheLojaDaTarifa ? lojaTarifa : undefined,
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
    aviso.sucesso(`Transferido ${reaisBr(n)} entre empresas.`);
    setOpen(false);
    limpar();
    router.refresh();
  }

  function atualizarParcela(i: number, parte: Partial<Parcela>) {
    setParcelas((atual) => atual.map((p, j) => (j === i ? { ...p, ...parte } : p)));
    mudouAlgo();
    err.limparCampo("parcelas");
  }

  return (
    <FormSheet
      trigger={<Button>Transferir entre empresas</Button>}
      title="Transferir entre empresas"
      description="O dinheiro sai da conta de uma empresa e entra na de outra. Com obrigação de devolver, a empresa de origem passa a ter a receber e a de destino a pagar."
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

      <Field label="Conta de saída" required id={err.idDe("from_bank_account_id")} error={err.erros.from_bank_account_id}>
        {({ id, ...aria }) => (
          <Select
            value={de}
            onValueChange={(v) => {
              setDe(v);
              setLojaTarifa("");
              // O destino só vale se for de outra empresa.
              const nova = contas.find((c) => c.id === v);
              const atual = contas.find((c) => c.id === para);
              if (atual && nova && atual.company_id === nova.company_id) setPara("");
              mudouAlgo();
              err.limparCampo("from_bank_account_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a conta de saída" />
            </SelectTrigger>
            <SelectContent>
              {contas.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.company_name}: {c.name} ({reaisBr(c.balance)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Conta de entrada" required id={err.idDe("to_bank_account_id")} error={err.erros.to_bank_account_id} hint="Só aparecem contas de outra empresa.">
        {({ id, ...aria }) => (
          <Select
            value={para}
            onValueChange={(v) => {
              setPara(v);
              mudouAlgo();
              err.limparCampo("to_bank_account_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a conta de entrada" />
            </SelectTrigger>
            <SelectContent>
              {destinos.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.company_name}: {c.name}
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
              mudouAlgo();
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <Field label="Tem obrigação de devolver?" required id={err.idDe("obrigacao_de_devolver")} error={err.erros.obrigacao_de_devolver}>
        {({ id, ...aria }) => (
          <Select
            value={devolver}
            onValueChange={(v) => {
              setDevolver(v as "sim" | "nao");
              mudouAlgo();
              err.limparCampo("obrigacao_de_devolver");
              err.limparCampo("parcelas");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="sim">Sim, é um empréstimo (a empresa de destino devolve)</SelectItem>
              <SelectItem value="nao">Não, o dinheiro não volta</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      {devolver === "sim" && (
        <Field
          label="Parcelas da devolução"
          required
          id={err.idDe("parcelas")}
          error={err.erros.parcelas}
          hint="Vencimento e valor de cada parcela. Elas precisam somar o valor da transferência; com uma parcela só, o valor pode ficar em branco."
        >
          {({ id, ...aria }) => (
            <div className="space-y-2">
              {parcelas.map((p, i) => (
                <div key={i} className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block text-xs text-texto-secundario">Vencimento {i + 1}</span>
                    <Input
                      id={i === 0 ? id : undefined}
                      {...(i === 0 ? aria : {})}
                      aria-label={`Vencimento da parcela ${i + 1}`}
                      type="date"
                      value={p.venc}
                      onChange={(e) => atualizarParcela(i, { venc: e.target.value })}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block text-xs text-texto-secundario">Valor (R$)</span>
                    <MoneyInput
                      aria-label={`Valor da parcela ${i + 1}`}
                      value={p.valor}
                      onValueChange={(v) => atualizarParcela(i, { valor: v })}
                    />
                  </div>
                  {parcelas.length > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setParcelas((atual) => atual.filter((_, j) => j !== i));
                        mudouAlgo();
                        err.limparCampo("parcelas");
                      }}
                    >
                      Remover
                    </Button>
                  )}
                </div>
              ))}
              {parcelas.length < MAX_PARCELAS && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setParcelas((atual) => [...atual, { venc: "", valor: "" }]);
                    mudouAlgo();
                  }}
                >
                  Adicionar parcela
                </Button>
              )}
            </div>
          )}
        </Field>
      )}

      <Field
        label="Tarifa do banco (R$)"
        id={err.idDe("fee_amount")}
        error={err.erros.fee_amount}
        hint="Opcional. Sai da conta de saída e vira uma despesa em Tarifas bancárias."
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={tarifa}
            onValueChange={(v) => {
              setTarifa(v);
              mudouAlgo();
              err.limparCampo("fee_amount");
            }}
          />
        )}
      </Field>

      {escolheLojaDaTarifa && (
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

      <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional. Ex: empréstimo para a safra.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={obs}
            maxLength={NOTA_MAX}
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
