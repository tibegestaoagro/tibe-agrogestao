"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { JANELA_DA_BAIXA_DIAS } from "@/lib/emporio/data-da-baixa";
import { centavosParaCampo, diaDeHoje, type ContaPixDaLoja } from "./venda-estado";
import { ContaPixSelect } from "./venda-campos";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";

// Ordem visual. `linhas` é a lista de clientes com o valor de cada um (a recusa de uma linha cai ali);
// `method` é o meio do lote (não é campo do servidor: o meio vai dentro de cada linha).
const ORDEM = ["linhas", "method", "establishment_id", "bank_account_id", "received_on", "cash_register_id"] as const;
type Campo = (typeof ORDEM)[number];

type ClienteDoLote = { id: string; nome: string; devidoCent: number };
type Resposta = { cash_amount?: number; parts?: unknown[] };

/**
 * Receber de vários clientes de uma vez (C14): UMA liquidação, numa transação só. Cada cliente tem o seu
 * valor (o padrão é tudo o que ele deve), o meio e a loja valem para o lote inteiro. Uma linha que o servidor
 * recusa não grava nenhuma. Estornar a liquidação depois desfaz todas.
 */
export function ReceberEmLoteForm({
  clientes,
  lojas,
  caixas,
  usuarioId,
  soPix,
  podeMudarData,
  aoReceber,
}: {
  clientes: ClienteDoLote[];
  lojas: { id: string; name: string }[];
  caixas: CaixaDaLoja[];
  usuarioId: string;
  soPix: boolean;
  podeMudarData: boolean;
  aoReceber: () => void;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "lote-receber");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  // Uma chave por painel aberto: o clique duplo repete a chave e o servidor devolve a mesma liquidação.
  const [chave, setChave] = useState("");
  const [digitados, setDigitados] = useState<Record<string, string>>({});
  const [forma, setForma] = useState(soPix ? "pix" : "dinheiro");
  const [loja, setLoja] = useState(lojas.length === 1 ? lojas[0].id : "");
  const [caixa, setCaixa] = useState("");
  const [caiuEm, setCaiuEm] = useState("");
  const [contaEscolhida, setContaEscolhida] = useState("");
  const [lidas, setLidas] = useState<{ lojaId: string; lista: ContaPixDaLoja[] } | null>(null);
  const hoje = diaDeHoje();
  useEffect(() => {
    if (!open || forma !== "pix" || !loja) return;
    let vivo = true;
    void apiGet<ContaPixDaLoja[]>(`/api/v1/emporio/establishments/${encodeURIComponent(loja)}/pix-accounts`).then((res) => {
      if (vivo && res.ok) setLidas({ lojaId: loja, lista: res.data });
    });
    return () => {
      vivo = false;
    };
  }, [open, forma, loja]);
  const contas = lidas && lidas.lojaId === loja ? lidas.lista : null;
  const contaDoPix = contas
    ? contas.some((c) => c.id === contaEscolhida)
      ? contaEscolhida
      : ((contas.find((c) => c.is_store_default) ?? (contas.length === 1 ? contas[0] : undefined))?.id ?? "")
    : "";
  const abertos = abertosDaLoja(caixas, loja);
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  const mostrarData = podeMudarData && forma === "pix";
  const mostrarCaixa = forma === "dinheiro" && loja !== "" && (abertos.length !== 1 || !!err.erros.cash_register_id);

  const bruto = (c: ClienteDoLote) => digitados[c.id] ?? centavosParaCampo(c.devidoCent);
  const valorDe = (c: ClienteDoLote) => lerNumeroBr(bruto(c));
  const totalCent = clientes.reduce((s, c) => s + Math.round((valorDe(c) ?? 0) * 100), 0);

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (clientes.length === 0) novos.linhas = "Marque ao menos um cliente.";
    else {
      for (const c of clientes) {
        const v = valorDe(c);
        if (v === null || v <= 0) {
          novos.linhas = `Informe quanto receber de ${c.nome}.`;
          break;
        }
        if (Math.round(v * 100) > c.devidoCent) {
          novos.linhas = `${c.nome}: o valor passa do que ele deve (${reaisBr(c.devidoCent / 100)}).`;
          break;
        }
      }
    }
    if (!loja) novos.establishment_id = "Escolha a loja onde o dinheiro entra.";
    else if (forma === "dinheiro" && abertos.length > 1 && !caixaEscolhido) novos.cash_register_id = "Escolha o caixa que recebe.";
    else if (forma === "pix" && contas && !contaDoPix) {
      novos.bank_account_id = contas.length === 0 ? "Nenhuma conta PIX liberada para esta loja." : "Escolha a conta do PIX.";
    }
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost<Resposta>("/api/v1/emporio/settlements", {
      kind: "receber",
      operation_key: chave,
      establishment_id: loja,
      total: totalCent / 100,
      cash_register_id: forma === "dinheiro" && caixaEscolhido ? caixaEscolhido : null,
      ...(mostrarData ? { received_on: caiuEm || hoje } : {}),
      linhas: clientes.map((c) => ({
        customer_id: c.id,
        method: forma,
        amount: valorDe(c) as number,
        ...(forma === "pix" && contaDoPix ? { bank_account_id: contaDoPix } : {}),
      })),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Recebido ${reaisBr(res.data?.cash_amount ?? totalCent / 100)} de ${clientes.length} ${clientes.length === 1 ? "cliente" : "clientes"}.`);
    setOpen(false);
    aoReceber();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button disabled={clientes.length === 0}>Receber dos marcados ({clientes.length})</Button>}
      title="Receber em lote"
      description="Uma liquidação só para todos os marcados. Para desfazer, estorne a liquidação inteira."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setDigitados({});
          setCaiuEm("");
          setChave(crypto.randomUUID());
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={`Receber ${reaisBr(totalCent / 100)}`}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Valor a receber por cliente" id={err.idDe("linhas")} error={err.erros.linhas}>
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3 text-sm focus-visible:outline-none">
            {clientes.map((c) => (
              <div key={c.id} className="space-y-1">
                <p className="flex justify-between gap-3 text-texto">
                  <span className="truncate">{c.nome}</span>
                  <span className="shrink-0 text-texto-secundario">Deve {reaisBr(c.devidoCent / 100)}</span>
                </p>
                <MoneyInput
                  aria-label={`Valor a receber de ${c.nome}`}
                  value={bruto(c)}
                  hideEcho
                  onValueChange={(v) => {
                    setDigitados((d) => ({ ...d, [c.id]: v }));
                    err.limparCampo("linhas");
                  }}
                />
              </div>
            ))}
            <p className="flex justify-between gap-3 border-t border-borda pt-1 font-semibold text-texto">
              <span>Total</span>
              <span className="whitespace-nowrap">{reaisBr(totalCent / 100)}</span>
            </p>
          </div>
        )}
      </Field>

      <Field label="Como pagaram" required id={err.idDe("method")} error={err.erros.method}>
        {({ id, ...aria }) => (
          <Select
            value={forma}
            onValueChange={(v) => {
              setForma(v);
              err.limparCampo("method");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!soPix && <SelectItem value="dinheiro">Dinheiro (entra na gaveta da loja)</SelectItem>}
              <SelectItem value="pix">PIX (entra na conta PIX da loja)</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Loja que recebe" required id={err.idDe("establishment_id")} error={err.erros.establishment_id}>
        {({ id, ...aria }) => (
          <Select
            value={loja}
            onValueChange={(v) => {
              setLoja(v);
              setContaEscolhida("");
              err.limparCampo("establishment_id");
              err.limparCampo("bank_account_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              {lojas.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      {forma === "pix" && loja !== "" && contas !== null && (
        <Field label="Conta do PIX" id={err.idDe("bank_account_id")} error={err.erros.bank_account_id}>
          {({ id, ...aria }) => (
            <ContaPixSelect
              id={id}
              aria={aria}
              contas={contas}
              carregadas
              valor={contaDoPix}
              aoMudar={(c) => {
                setContaEscolhida(c);
                err.limparCampo("bank_account_id");
              }}
            />
          )}
        </Field>
      )}

      {mostrarData && (
        <Field
          label="Data em que caiu"
          id={err.idDe("received_on")}
          error={err.erros.received_on}
          hint={`Até ${JANELA_DA_BAIXA_DIAS} dias para trás ou para frente.`}
        >
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              value={caiuEm || hoje}
              onChange={(e) => {
                setCaiuEm(e.target.value);
                err.limparCampo("received_on");
              }}
            />
          )}
        </Field>
      )}

      {mostrarCaixa && (
        <Field
          label="Caixa que recebe"
          required={abertos.length > 1}
          id={err.idDe("cash_register_id")}
          error={err.erros.cash_register_id}
        >
          {({ id, ...aria }) => (
            <CaixaDaOperacao
              lojaId={loja}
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
    </FormSheet>
  );
}
