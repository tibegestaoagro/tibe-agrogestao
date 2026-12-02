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
import { dataBr } from "@/lib/emporio/datas";
import { maximoEmDinheiro, montarLinhasDeRecebimento, principalAbatido } from "@/lib/emporio/titulos-a-receber";
import { JANELA_DA_BAIXA_DIAS } from "@/lib/emporio/data-da-baixa";
import { centavosParaCampo, diaDeHoje, type ContaPixDaLoja } from "./venda-estado";
import { ContaPixSelect } from "./venda-campos";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";

// Ordem visual. `linhas` é a lista de títulos (a recusa de uma linha cai ali); `method` é o meio do recebimento
// (não é campo do servidor: o meio vai dentro de cada linha); `discount_reason` vale para todo título com desconto.
const ORDEM = ["linhas", "discount_reason", "method", "establishment_id", "bank_account_id", "received_on", "cash_register_id"] as const;
type Campo = (typeof ORDEM)[number];

export type TituloDoRecebimento = {
  entry_id: string;
  /** Nulo no título de um devedor "outro" (sem cadastro): o servidor aceita a linha só com o `entry_id`. */
  customer_id: string | null;
  cliente: string;
  documento: string;
  /** AAAA-MM-DD, para distinguir parcelas do mesmo documento no painel. */
  vencimento: string | null;
  establishment_id: string | null;
  abertoCent: number;
};

type Ajuste = { desconto: string; juros: string; multa: string; outros: string };
type Resposta = { cash_amount?: number };

const VAZIO: Ajuste = { desconto: "", juros: "", multa: "", outros: "" };
const cent = (texto: string) => Math.round((lerNumeroBr(texto) ?? 0) * 100);

/** As lojas diferentes entre os títulos marcados (sem loja não conta): o recebimento tem uma loja por pedido. */
export function lojasDosTitulos(titulos: { establishment_id: string | null }[]): string[] {
  return [...new Set(titulos.flatMap((t) => (t.establishment_id ? [t.establishment_id] : [])))];
}

/**
 * Receber os títulos marcados na tabela (C75): UMA liquidação, numa transação só, com uma linha por título (o
 * `entry_id` é o que garante que o dinheiro abate aquele título, e não o mais antigo do cliente). O valor de cada
 * título começa no que falta e se edita para receber parte. Desconto e encargos por título só para a gestão (Q412).
 * Meio, conta e caixa valem para o recebimento inteiro, como no recebimento por cliente.
 */
export function ReceberTitulosForm({
  titulos,
  lojas,
  caixas,
  usuarioId,
  soPix,
  podeMudarData,
  podeDarDesconto,
  aoReceber,
}: {
  titulos: TituloDoRecebimento[];
  lojas: { id: string; name: string }[];
  caixas: CaixaDaLoja[];
  usuarioId: string;
  soPix: boolean;
  podeMudarData: boolean;
  podeDarDesconto: boolean;
  aoReceber: () => void;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "titulos-receber");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  // Uma chave por painel aberto: o clique duplo repete a chave e o servidor devolve a mesma liquidação.
  const [chave, setChave] = useState("");
  const [digitados, setDigitados] = useState<Record<string, string>>({});
  const [ajustes, setAjustes] = useState<Record<string, Ajuste>>({});
  const [motivo, setMotivo] = useState("");
  const [forma, setForma] = useState(soPix ? "pix" : "dinheiro");
  const lojasMarcadas = lojasDosTitulos(titulos);
  const misturaLojas = lojasMarcadas.length > 1;
  const [loja, setLoja] = useState("");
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

  const bruto = (t: TituloDoRecebimento) => digitados[t.entry_id] ?? centavosParaCampo(t.abertoCent);
  const valorDe = (t: TituloDoRecebimento) => lerNumeroBr(bruto(t));
  const ajusteDe = (t: TituloDoRecebimento): Ajuste => ajustes[t.entry_id] ?? VAZIO;
  const comAjuste = (t: TituloDoRecebimento) => {
    const a = ajusteDe(t);
    return cent(a.desconto) + cent(a.juros) + cent(a.multa) + cent(a.outros) > 0;
  };
  const ajustesEmCentavos = (t: TituloDoRecebimento) => {
    const a = ajusteDe(t);
    return { descontoCent: cent(a.desconto), encargosCent: cent(a.juros) + cent(a.multa) + cent(a.outros) };
  };
  const algumDesconto = titulos.some((t) => cent(ajusteDe(t).desconto) > 0);
  const totalCent = titulos.reduce((s, t) => s + Math.round((valorDe(t) ?? 0) * 100), 0);

  function mudarAjuste(t: TituloDoRecebimento, campo: keyof Ajuste, v: string) {
    setAjustes((a) => ({ ...a, [t.entry_id]: { ...(a[t.entry_id] ?? VAZIO), [campo]: v } }));
    err.limparCampo("linhas");
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (titulos.length === 0) novos.linhas = "Marque ao menos um título.";
    else {
      for (const t of titulos) {
        const v = valorDe(t);
        const soDesconto = cent(ajusteDe(t).desconto) > 0 && v === 0;
        if (v === null || (v <= 0 && !soDesconto)) {
          novos.linhas = `Informe quanto receber de ${t.documento} (${t.cliente}).`;
          break;
        }
        const aj = ajustesEmCentavos(t);
        if (!comAjuste(t) && Math.round(v * 100) > t.abertoCent) {
          novos.linhas = `${t.documento} (${t.cliente}): o valor passa do que falta (${reaisBr(t.abertoCent / 100)}).`;
          break;
        }
        if (comAjuste(t) && principalAbatido(Math.round(v * 100), aj) > t.abertoCent) {
          novos.linhas = `${t.documento} (${t.cliente}): com desconto e encargos, o valor a receber é no máximo ${reaisBr(maximoEmDinheiro(t.abertoCent, aj) / 100)}.`;
          break;
        }
      }
    }
    if (algumDesconto && !motivo.trim()) novos.discount_reason = "Diga o motivo do desconto.";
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
      linhas: montarLinhasDeRecebimento(
        titulos.map((t) => {
          const a = ajusteDe(t);
          return {
            entry_id: t.entry_id,
            customer_id: t.customer_id,
            valor: valorDe(t) as number,
            desconto: cent(a.desconto) / 100,
            juros: cent(a.juros) / 100,
            multa: cent(a.multa) / 100,
            outros: cent(a.outros) / 100,
          };
        }),
        { method: forma, bank_account_id: contaDoPix, discount_reason: motivo.trim() },
      ),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Recebido ${reaisBr(res.data?.cash_amount ?? totalCent / 100)} em ${titulos.length} ${titulos.length === 1 ? "título" : "títulos"}.`);
    setOpen(false);
    aoReceber();
    router.refresh();
  }

  function campoDoAjuste(t: TituloDoRecebimento, rotulo: string, campo: keyof Ajuste) {
    return (
      <div className="space-y-1">
        <p className="text-xs text-texto-secundario">{rotulo}</p>
        <MoneyInput
          aria-label={`${rotulo} de ${t.documento} (${t.cliente})`}
          value={ajusteDe(t)[campo]}
          hideEcho
          onValueChange={(v) => mudarAjuste(t, campo, v)}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <FormSheet
        trigger={<Button disabled={titulos.length === 0 || misturaLojas}>Receber os marcados ({titulos.length})</Button>}
        title="Receber os títulos marcados"
        description="Uma liquidação só para todos os títulos marcados, e cada valor abate exatamente o título dele. Para desfazer, estorne a liquidação inteira."
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) {
            setDigitados({});
            setAjustes({});
            setMotivo("");
            setCaiuEm("");
            setLoja(lojasMarcadas[0] ?? (lojas.length === 1 ? lojas[0].id : ""));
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
        <Field label="Valor a receber por título" id={err.idDe("linhas")} error={err.erros.linhas}>
          {({ id, ...aria }) => (
            <div id={id} tabIndex={-1} {...aria} className="space-y-4 text-sm focus-visible:outline-none">
              {titulos.map((t) => (
                <div key={t.entry_id} className="space-y-1">
                  <p className="flex justify-between gap-3 text-texto">
                    <span className="min-w-0">
                      <span className="block truncate">{t.documento}</span>
                      <span className="block truncate text-xs text-texto-secundario">
                        {t.cliente}
                        {t.vencimento ? `, vence em ${dataBr(t.vencimento)}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-texto-secundario">Em aberto {reaisBr(t.abertoCent / 100)}</span>
                  </p>
                  <MoneyInput
                    aria-label={`Valor a receber de ${t.documento} (${t.cliente})`}
                    value={bruto(t)}
                    hideEcho
                    onValueChange={(v) => {
                      setDigitados((d) => ({ ...d, [t.entry_id]: v }));
                      err.limparCampo("linhas");
                    }}
                  />
                  {podeDarDesconto && (
                    <details className="pt-1">
                      <summary className="cursor-pointer text-xs font-medium text-texto-marca">Desconto e encargos deste título</summary>
                      <div className="mt-2 grid grid-cols-2 gap-3">
                        {campoDoAjuste(t, "Desconto (R$)", "desconto")}
                        {campoDoAjuste(t, "Juros (R$)", "juros")}
                        {campoDoAjuste(t, "Multa (R$)", "multa")}
                        {campoDoAjuste(t, "Outros acréscimos (R$)", "outros")}
                      </div>
                    </details>
                  )}
                  {podeDarDesconto && comAjuste(t) && (
                    <p className="text-xs text-texto-secundario">
                      Abate {reaisBr(principalAbatido(Math.round((valorDe(t) ?? 0) * 100), ajustesEmCentavos(t)) / 100)} do título
                    </p>
                  )}
                </div>
              ))}
              <p className="flex justify-between gap-3 border-t border-borda pt-1 font-semibold text-texto">
                <span>Total</span>
                <span className="whitespace-nowrap">{reaisBr(totalCent / 100)}</span>
              </p>
            </div>
          )}
        </Field>

        {podeDarDesconto && algumDesconto && (
          <Field label="Motivo do desconto" required id={err.idDe("discount_reason")} error={err.erros.discount_reason} hint="Vale para todo título com desconto.">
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
        )}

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
      {misturaLojas && <p className="text-xs text-texto-secundario">Marque títulos de uma loja só.</p>}
    </div>
  );
}
