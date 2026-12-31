"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch, apiPost } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";
import type { FormaView } from "@/lib/actions/emporio-formas-pagamento";
import { paraCampo } from "../../_components/formato";
import { TIPO_DA_FORMA_ROTULO } from "./forma-pagamento-rotulos";

/** Ordem VISUAL, com os nomes que a API usa. */
const ORDEM = ["name", "kind", "bank_account_id", "days", "establishment_ids", "acquirer_id", "fees"] as const;
type Campo = (typeof ORDEM)[number];

type Opcao = { id: string; name: string };
/** `bank_account_id` é a conta sugerida da maquininha (Q687). */
export type MaquininhaDaForma = Opcao & { bank_account_id?: string | null };

const MESMA = "__mesma__";
const PARCELAS = Array.from({ length: 12 }, (_, i) => i + 1);

type LinhaDeTaxa = { pct: string; fixa: string };

function estadoInicial(forma?: FormaView) {
  const taxas: Record<number, LinhaDeTaxa> = {};
  for (const f of forma?.fees ?? []) {
    taxas[f.installments] = { pct: paraCampo(f.fee_pct), fixa: f.fee_fixed > 0 ? paraCampo(f.fee_fixed) : "" };
  }
  return {
    nome: forma?.name ?? "",
    tipo: forma?.kind ?? "",
    conta: forma?.bank_account_id ?? "",
    dias: forma ? String(forma.days) : "1",
    todas: forma?.all_establishments ?? true,
    lojas: forma?.establishment_ids ?? ([] as string[]),
    maquininha: forma?.acquirer_id ?? MESMA,
    parcelado: forma?.installments_enabled ?? false,
    ligada: forma?.enabled ?? false,
    taxas,
  };
}

/** Cria a forma, ou edita a que vem em `forma`. Quem cuida do dinheiro e da conta escreve. */
export function FormaPagamentoForm({
  forma,
  lojas,
  contas,
  adquirentes,
}: {
  forma?: FormaView;
  lojas: Opcao[];
  contas: Opcao[];
  /** Só as ativas. */
  adquirentes: MaquininhaDaForma[];
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `forma-${forma?.id ?? "nova"}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [v, setV] = useState(() => estadoInicial(forma));

  const debito = v.tipo === "debito";
  const mostraParcelado = v.tipo === "credito" || v.tipo === "outro";
  const parcelas = debito ? [1] : v.parcelado ? PARCELAS : [1];
  const tipoTravado = !!forma?.in_use;
  // A maquininha que a forma já tem pode estar arquivada: continua na lista para não sumir da escolha.
  const maquininhas: MaquininhaDaForma[] =
    forma?.acquirer_id && !adquirentes.some((a) => a.id === forma.acquirer_id)
      ? [...adquirentes, { id: forma.acquirer_id, name: forma.acquirer_name ?? "Maquininha" }]
      : adquirentes;
  // C23: a conta já ligada à forma pode estar arquivada, e sem a opção o seletor aparecia vazio.
  const contasDaEscolha =
    forma?.bank_account_id && !contas.some((c) => c.id === forma.bank_account_id)
      ? [...contas, { id: forma.bank_account_id, name: `${forma.bank_account_name ?? "Conta"} (arquivada)` }]
      : contas;

  function mudar(parcial: Partial<typeof v>, campo?: Campo) {
    setV((atual) => ({ ...atual, ...parcial }));
    if (campo) err.limparCampo(campo);
  }

  // Q687: a maquininha escolhida só preenche a conta vazia, e só com conta ativa.
  function escolherMaquininha(id: string) {
    const daMaquininha = maquininhas.find((a) => a.id === id)?.bank_account_id;
    const sugerida = !v.conta && contas.some((c) => c.id === daMaquininha) ? daMaquininha : null;
    mudar(sugerida ? { maquininha: id, conta: sugerida } : { maquininha: id }, "acquirer_id");
    if (sugerida) err.limparCampo("bank_account_id");
  }

  function mudarTaxa(n: number, parte: keyof LinhaDeTaxa, valor: string) {
    setV((atual) => ({
      ...atual,
      taxas: { ...atual.taxas, [n]: { ...(atual.taxas[n] ?? { pct: "", fixa: "" }), [parte]: valor } },
    }));
    err.limparCampo("fees");
  }

  function escolherTipo(tipo: string) {
    setV((atual) => ({ ...atual, tipo, parcelado: tipo === "debito" ? false : atual.parcelado }));
    err.limparCampo("kind");
    err.limparCampo("fees");
  }

  function alternarLoja(id: string, marcada: boolean) {
    setV((atual) => ({
      ...atual,
      lojas: marcada ? [...atual.lojas, id] : atual.lojas.filter((x) => x !== id),
    }));
    err.limparCampo("establishment_ids");
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (v.nome.trim() === "") novos.name = "Dê um nome à forma de pagamento.";
    if (!v.tipo) novos.kind = "Escolha o tipo: cartão de débito, cartão de crédito ou outro.";
    const prazo = lerNumeroBr(v.dias);
    if (prazo === null || !Number.isInteger(prazo) || prazo < 0 || prazo > 365) novos.days = "O prazo vai de 0 a 365 dias.";
    if (v.ligada && !v.conta) novos.bank_account_id = "Escolha a conta de destino antes de ligar a forma.";
    if (!v.todas && v.lojas.length === 0) novos.establishment_ids = "Escolha ao menos uma loja.";

    const taxas: { installments: number; fee_pct: number; fee_fixed: number }[] = [];
    for (const n of parcelas) {
      const linha = v.taxas[n] ?? { pct: "", fixa: "" };
      if (linha.pct.trim() === "") {
        if (n === 1) novos.fees = "Preencha a taxa à vista (1x).";
        continue;
      }
      const pct = lerNumeroBr(linha.pct);
      const fixa = linha.fixa.trim() === "" ? 0 : lerNumeroBr(linha.fixa);
      // C24: a recusa diz a parcela, e vale a primeira linha errada, de cima para baixo.
      if (pct === null || pct < 0 || pct > 100) novos.fees ??= `Em ${n}x, a taxa vai de 0% a 100%.`;
      else if (fixa === null || fixa < 0) novos.fees ??= `Em ${n}x, a taxa fixa não pode ser negativa.`;
      else taxas.push({ installments: n, fee_pct: pct, fee_fixed: fixa });
    }
    if (!novos.fees && v.parcelado && !debito && !taxas.some((t) => t.installments > 1)) {
      novos.fees = "Preencha a taxa de ao menos um número de parcelas, ou desligue o parcelado.";
    }
    if (Object.keys(novos).length > 0 || prazo === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    const corpo = {
      name: v.nome.trim(),
      kind: v.tipo,
      acquirer_id: v.maquininha === MESMA ? null : v.maquininha,
      bank_account_id: v.conta || null,
      days: prazo,
      installments_enabled: v.parcelado && !debito,
      all_establishments: v.todas,
      establishment_ids: v.todas ? [] : v.lojas,
      enabled: v.ligada,
      fees: taxas,
    };
    setLoading(true);
    const res = forma
      ? await apiPatch(`/api/v1/emporio/payment-methods/${forma.id}`, corpo)
      : await apiPost("/api/v1/emporio/payment-methods", corpo);
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(forma ? "Forma de pagamento atualizada." : "Forma de pagamento cadastrada.");
    setOpen(false);
    if (!forma) setV(estadoInicial());
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        forma ? (
          <Button variant="outline" size="sm">
            Editar
          </Button>
        ) : (
          <Button>Nova forma de pagamento</Button>
        )
      }
      title={forma ? "Editar forma de pagamento" : "Nova forma de pagamento"}
      description="A taxa nova vale para as vendas novas. As vendas já feitas guardam a taxa que valia na hora."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setV(estadoInicial(forma));
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={forma ? "Salvar forma" : "Cadastrar forma"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
        {({ id, ...aria }) => (
          <Input id={id} {...aria} value={v.nome} onChange={(e) => mudar({ nome: e.target.value }, "name")} />
        )}
      </Field>

      <Field
        label="Tipo"
        required
        id={err.idDe("kind")}
        error={err.erros.kind}
        hint={tipoTravado ? "A forma já tem vendas: o tipo não muda. Crie outra forma." : undefined}
      >
        {({ id, ...aria }) => (
          <Select value={v.tipo} disabled={tipoTravado} onValueChange={escolherTipo}>
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha o tipo" />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(TIPO_DA_FORMA_ROTULO).map(([k, nome]) => (
                <SelectItem key={k} value={k}>
                  {nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label="Conta de destino"
        id={err.idDe("bank_account_id")}
        error={err.erros.bank_account_id}
        hint="Obrigatória para ligar a forma."
      >
        {({ id, ...aria }) => (
          <Select
            value={v.conta}
            onValueChange={(x) => {
              mudar({ conta: x }, "bank_account_id");
              // A recusa de empresa diferente (na maquininha) se resolve trocando a conta.
              err.limparCampo("acquirer_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a conta" />
            </SelectTrigger>
            <SelectContent>
              {contasDaEscolha.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label="Prazo em dias"
        required
        id={err.idDe("days")}
        error={err.erros.days}
        hint="Dias entre a venda e o dinheiro cair. As parcelas seguintes caem de 30 em 30 dias."
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="dias"
            value={v.dias}
            onValueChange={(x) => mudar({ dias: x }, "days")}
          />
        )}
      </Field>

      <Field label="Lojas" required id={err.idDe("establishment_ids")} error={err.erros.establishment_ids}>
        {({ id, ...aria }) => (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-texto">
              <input
                id={id}
                {...aria}
                type="checkbox"
                checked={v.todas}
                onChange={(e) => mudar({ todas: e.target.checked }, "establishment_ids")}
                className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
              />
              Todas as lojas
            </label>
            {!v.todas &&
              lojas.map((l) => (
                <label key={l.id} className="flex items-center gap-2 pl-6 text-sm text-texto">
                  <input
                    type="checkbox"
                    checked={v.lojas.includes(l.id)}
                    onChange={(e) => alternarLoja(l.id, e.target.checked)}
                    className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
                  />
                  {l.name}
                </label>
              ))}
          </div>
        )}
      </Field>

      <Field
        label="Maquininha"
        id={err.idDe("acquirer_id")}
        error={err.erros.acquirer_id}
        hint="Opcional. Por padrão vale a maquininha com o mesmo nome da forma."
      >
        {({ id, ...aria }) => (
          <Select value={v.maquininha} onValueChange={escolherMaquininha}>
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={MESMA}>A mesma do nome</SelectItem>
              {maquininhas.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      {mostraParcelado && (
        <label className="flex items-center gap-2 text-sm text-texto">
          <input
            type="checkbox"
            checked={v.parcelado}
            onChange={(e) => mudar({ parcelado: e.target.checked }, "fees")}
            className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
          />
          Aceita parcelado
        </label>
      )}

      <Field
        label={debito ? "Taxa do débito" : "Taxa por parcelas"}
        required
        id={err.idDe("fees")}
        error={err.erros.fees}
        hint={
          debito
            ? "Uma taxa só, sem parcelas."
            : v.parcelado
              ? "1x é a taxa à vista. Deixe em branco o número de parcelas que a forma não aceita."
              : "Taxa à vista (1x)."
        }
      >
        {({ id, ...aria }) => (
          <div className="space-y-2">
            {parcelas.map((n) => (
              <div key={n} className="grid grid-cols-[3rem_1fr_1fr] items-start gap-2">
                <span className="pt-2 text-sm text-texto-secundario">{n}x</span>
                <MoneyInput
                  {...(n === 1 ? { id, ...aria } : { "aria-label": `Taxa em ${n}x, em %` })}
                  kind="quantidade"
                  unit="%"
                  placeholder="% da taxa"
                  value={v.taxas[n]?.pct ?? ""}
                  onValueChange={(x) => mudarTaxa(n, "pct", x)}
                />
                <MoneyInput
                  aria-label={`Taxa fixa em ${n}x, em reais`}
                  placeholder="Taxa fixa (R$)"
                  value={v.taxas[n]?.fixa ?? ""}
                  onValueChange={(x) => mudarTaxa(n, "fixa", x)}
                />
              </div>
            ))}
          </div>
        )}
      </Field>

      <label className="flex items-center gap-2 text-sm text-texto">
        <input
          type="checkbox"
          checked={v.ligada}
          onChange={(e) => mudar({ ligada: e.target.checked }, "bank_account_id")}
          className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
        />
        Ligada
      </label>
    </FormSheet>
  );
}

/** Arquivar e reativar não têm formulário: a recusa vai para o aviso. */
export function FormaArquivarBotao({ id, arquivada }: { id: string; arquivada: boolean }) {
  const router = useRouter();
  const aviso = useAviso();
  const [loading, setLoading] = useState(false);

  async function alternar() {
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/payment-methods/${id}/${arquivada ? "unarchive" : "archive"}`);
    setLoading(false);
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso(arquivada ? "Forma reativada." : "Forma arquivada.");
    router.refresh();
  }

  return (
    <Button variant="outline" size="sm" disabled={loading} onClick={alternar}>
      {arquivada ? "Reativar" : "Arquivar"}
    </Button>
  );
}
