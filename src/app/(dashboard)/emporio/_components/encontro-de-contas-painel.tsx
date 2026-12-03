"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { conferirLados, distribuirPeloVencimento, type ParteDoTitulo } from "@/lib/emporio/encontro";
import { TitulosTabela, type ColunaDaTabela } from "./titulos-a-receber-tabela";
import { centavosParaCampo, diaDeHoje } from "./venda-estado";

// Ordem visual do painel de confirmação. Os nomes são os da API (`finance/offsets` e `finance/intercompany/offsets`):
// `receivables` e `payables` são os resumos dos dois lados, que mostram a recusa do título embaixo.
const ORDEM = ["receivables", "payables", "occurred_on", "notes"] as const;
type Campo = (typeof ORDEM)[number];

export type TituloParaEncontro = {
  entry_id: string;
  label: string;
  /** Vazio nos títulos entre empresas (não pertencem a uma loja). */
  establishment_name: string;
  /** AAAA-MM-DD, ou vazio quando a leitura não traz a emissão. */
  issued_on: string;
  due_date: string | null;
  amount: number;
  open: number;
};

const cent = (n: number) => Math.round(n * 100);
const centDoCampo = (texto: string) => Math.round((lerNumeroBr(texto) ?? 0) * 100);
const numero6 = (n: number) => String(n).padStart(6, "0");

type Lado = "receber" | "pagar";

/**
 * O encontro de contas (C82, C89): duas tabelas de títulos, uma de cada lado, o valor do encontro que o sistema reparte
 * pelo vencimento mais antigo e deixa ajustar título a título, e o resumo antes de confirmar. Só confirma com os dois
 * lados somando o mesmo valor. A regra mora no servidor (que relê tudo dentro da transação): esta tela só confere o que
 * já dá para conferir sem perguntar.
 */
export function EncontroDeContasPainel({
  idBase,
  endereco,
  corpoBase,
  contraparte,
  textoDoLadoReceber,
  textoDoLadoPagar,
  receber,
  pagar,
  mostrarLoja,
}: {
  /** Distingue os painéis quando há mais de um na página (pares entre empresas). */
  idBase: string;
  endereco: string;
  /** Os campos fixos do POST: a empresa e a contraparte (cliente e fornecedor, ou a outra empresa). */
  corpoBase: Record<string, string>;
  contraparte: string;
  textoDoLadoReceber: string;
  textoDoLadoPagar: string;
  receber: TituloParaEncontro[];
  pagar: TituloParaEncontro[];
  mostrarLoja: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, idBase);
  const [marcadosR, setMarcadosR] = useState<Set<string>>(new Set());
  const [marcadosP, setMarcadosP] = useState<Set<string>>(new Set());
  const [valorDigitado, setValorDigitado] = useState<string | null>(null);
  const [editadas, setEditadas] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [chave, setChave] = useState("");
  const [dia, setDia] = useState("");
  const [notas, setNotas] = useState("");
  const hoje = diaDeHoje();

  const lista = (l: Lado) => (l === "receber" ? receber : pagar);
  const marcados = (l: Lado) => (l === "receber" ? marcadosR : marcadosP);
  const titulosMarcados = (l: Lado) => lista(l).filter((t) => marcados(l).has(t.entry_id));
  const somaAberto = (l: Lado) => titulosMarcados(l).reduce((s, t) => s + cent(t.open), 0);
  const sugeridoCent = marcadosR.size > 0 && marcadosP.size > 0 ? Math.min(somaAberto("receber"), somaAberto("pagar")) : 0;
  const valorCent = valorDigitado === null ? sugeridoCent : centDoCampo(valorDigitado);

  const automatica = (l: Lado) =>
    new Map(
      distribuirPeloVencimento(
        titulosMarcados(l).map((t) => ({ entry_id: t.entry_id, open_cent: cent(t.open), due_date: t.due_date, issued_on: t.issued_on })),
        valorCent,
      ).map((p) => [p.entry_id, p.cent]),
    );
  const auto = { receber: automatica("receber"), pagar: automatica("pagar") };
  const parteCent = (l: Lado, t: TituloParaEncontro) => (editadas[t.entry_id] !== undefined ? centDoCampo(editadas[t.entry_id]) : (auto[l].get(t.entry_id) ?? 0));
  const partes = (l: Lado): ParteDoTitulo[] =>
    titulosMarcados(l).flatMap((t) => (parteCent(l, t) > 0 ? [{ entry_id: t.entry_id, cent: parteCent(l, t) }] : []));
  const somaPartes = (l: Lado) => titulosMarcados(l).reduce((s, t) => s + parteCent(l, t), 0);
  const somaR = somaPartes("receber");
  const somaP = somaPartes("pagar");
  const passaDoAberto = (l: Lado) => titulosMarcados(l).some((t) => parteCent(l, t) > cent(t.open));
  const recusaLocal = conferirLados(partes("receber"), partes("pagar"));
  const pronto = recusaLocal === null && !passaDoAberto("receber") && !passaDoAberto("pagar");

  function marcar(l: Lado, id: string, marcado: boolean) {
    const set = l === "receber" ? setMarcadosR : setMarcadosP;
    set((a) => {
      const n = new Set(a);
      if (marcado) n.add(id);
      else n.delete(id);
      return n;
    });
    setEditadas({});
  }
  function marcarTodos(l: Lado, marcado: boolean) {
    (l === "receber" ? setMarcadosR : setMarcadosP)(marcado ? new Set(lista(l).map((t) => t.entry_id)) : new Set());
    setEditadas({});
  }

  function colunas(l: Lado): ColunaDaTabela<TituloParaEncontro>[] {
    return [
      { chave: "documento", rotulo: "Documento", render: (t) => <span className="font-medium text-texto">{t.label}</span> },
      ...(mostrarLoja ? [{ chave: "loja", rotulo: "Loja", className: "hidden md:table-cell", render: (t: TituloParaEncontro) => t.establishment_name || "-" }] : []),
      { chave: "emissao", rotulo: "Emissão", className: "hidden md:table-cell", render: (t) => (t.issued_on ? dataBr(t.issued_on) : "-") },
      { chave: "vencimento", rotulo: "Vencimento", render: (t) => (t.due_date ? dataBr(t.due_date) : "-") },
      { chave: "valor", rotulo: "Valor", className: "hidden md:table-cell", render: (t) => reaisBr(t.amount) },
      { chave: "aberto", rotulo: "Aberto", render: (t) => reaisBr(t.open) },
      {
        chave: "parte",
        rotulo: "Parte",
        render: (t) =>
          marcados(l).has(t.entry_id) ? (
            <MoneyInput
              aria-label={`Parte de ${t.label} no encontro`}
              className="w-28"
              hideEcho
              value={editadas[t.entry_id] ?? centavosParaCampo(parteCent(l, t))}
              onValueChange={(v) => setEditadas((e) => ({ ...e, [t.entry_id]: v }))}
            />
          ) : (
            "-"
          ),
      },
    ];
  }

  function quadro(l: Lado, titulo: string, vazio: string) {
    return (
      <section className="space-y-2" aria-label={titulo}>
        <h3 className="text-base font-semibold text-texto">{titulo}</h3>
        {lista(l).length === 0 ? (
          <p className="text-sm text-texto-secundario">{vazio}</p>
        ) : (
          <TitulosTabela
            linhas={lista(l)}
            colunas={colunas(l)}
            selecionados={marcados(l)}
            aoMarcar={(id, m) => marcar(l, id, m)}
            aoMarcarTodos={(m) => marcarTodos(l, m)}
            rotuloDaLinha={(t) => `Marcar ${t.label}`}
            rodape={
              <p className="text-sm text-texto-secundario">
                {marcados(l).size} marcado(s). Soma das partes: <strong className="text-texto">{reaisBr((l === "receber" ? somaR : somaP) / 100)}</strong>
              </p>
            }
          />
        )}
      </section>
    );
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (recusaLocal) novos[recusaLocal.field as Campo] = recusaLocal.message;
    else if (passaDoAberto("receber")) novos.receivables = "Uma parte passa do que falta no título.";
    else if (passaDoAberto("pagar")) novos.payables = "Uma parte passa do que falta no título.";
    if (dia && dia > hoje) novos.occurred_on = "A data não pode ser futura.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost<{ number?: number }>(endereco, {
      operation_key: chave,
      ...corpoBase,
      receivables: partes("receber").map((p) => ({ entry_id: p.entry_id, amount: p.cent / 100 })),
      payables: partes("pagar").map((p) => ({ entry_id: p.entry_id, amount: p.cent / 100 })),
      ...(dia ? { occurred_on: dia } : {}),
      ...(notas.trim() ? { notes: notas.trim() } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Encontro de contas nº ${numero6(res.data?.number ?? 0)} feito: ${reaisBr(somaR / 100)} de cada lado.`);
    setOpen(false);
    setMarcadosR(new Set());
    setMarcadosP(new Set());
    setValorDigitado(null);
    setEditadas({});
    router.refresh();
  }

  function resumoDoLado(l: Lado) {
    return (
      <div className="space-y-1 text-sm">
        {titulosMarcados(l)
          .filter((t) => parteCent(l, t) > 0)
          .map((t) => (
            <p key={t.entry_id} className="flex justify-between gap-3 text-texto">
              <span className="min-w-0 truncate">{t.label}</span>
              <span className="shrink-0">{reaisBr(parteCent(l, t) / 100)}</span>
            </p>
          ))}
        <p className="flex justify-between gap-3 border-t border-borda pt-1 font-semibold text-texto">
          <span>Total</span>
          <span>{reaisBr((l === "receber" ? somaR : somaP) / 100)}</span>
        </p>
      </div>
    );
  }

  const diferenca = Math.abs(somaR - somaP);
  return (
    <div className="space-y-5">
      {quadro("receber", "Títulos a receber", "Nenhum título a receber em aberto.")}
      {quadro("pagar", "Títulos a pagar", "Nenhum título a pagar em aberto.")}

      <div className="max-w-xs space-y-1">
        <label htmlFor={`${idBase}-valor`} className="text-sm font-medium text-texto">
          Valor do encontro
        </label>
        <MoneyInput
          id={`${idBase}-valor`}
          value={valorDigitado ?? centavosParaCampo(sugeridoCent)}
          onValueChange={(v) => {
            setValorDigitado(v);
            setEditadas({});
          }}
          hideEcho
        />
        <p className="text-xs text-texto-secundario">
          Sugestão: o menor dos dois totais marcados. O sistema reparte pelo vencimento mais antigo, e você pode ajustar cada parte.
        </p>
      </div>

      <div className="space-y-1 rounded-lg border border-borda bg-superficie p-4 text-sm" aria-live="polite">
        <p className="text-texto">
          A receber: <strong>{reaisBr(somaR / 100)}</strong>. A pagar: <strong>{reaisBr(somaP / 100)}</strong>.
        </p>
        {somaR === somaP ? (
          somaR > 0 ? (
            <p className="text-texto-secundario">Os dois lados somam o mesmo valor.</p>
          ) : (
            <p className="text-texto-secundario">Marque os títulos dos dois lados para começar.</p>
          )
        ) : (
          <p className="text-perigo-tinta">Diferença de {reaisBr(diferenca / 100)}: os dois lados precisam somar o mesmo valor.</p>
        )}
        {recusaLocal && somaR === somaP && somaR > 0 && <p className="text-perigo-tinta">{recusaLocal.message}</p>}
      </div>

      <FormSheet
        trigger={<Button disabled={!pronto}>Conferir e confirmar o encontro</Button>}
        title="Confirmar o encontro de contas"
        description={`${contraparte}. Nenhum dinheiro se move: as baixas abatem os títulos dos dois lados e o caixa fica como está.`}
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) {
            setChave(crypto.randomUUID());
            setDia("");
            setNotas("");
          }
          if (!o) err.limparTudo();
        }}
        onSubmit={submit}
        submitLabel={`Confirmar ${reaisBr(somaR / 100)}`}
        pending={loading}
        error={err.global}
        focarCampoId={err.focarCampoId}
        tentativa={err.tentativa}
      >
        <Field label={textoDoLadoReceber} id={err.idDe("receivables")} error={err.erros.receivables}>
          {({ id, ...aria }) => (
            <div id={id} tabIndex={-1} {...aria} className="focus-visible:outline-none">
              {resumoDoLado("receber")}
            </div>
          )}
        </Field>
        <Field label={textoDoLadoPagar} id={err.idDe("payables")} error={err.erros.payables}>
          {({ id, ...aria }) => (
            <div id={id} tabIndex={-1} {...aria} className="focus-visible:outline-none">
              {resumoDoLado("pagar")}
            </div>
          )}
        </Field>
        <Field label="Data do encontro" id={err.idDe("occurred_on")} error={err.erros.occurred_on} hint="Hoje, se ficar em branco. Outro dia só no passado.">
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              max={hoje}
              value={dia || hoje}
              onChange={(e) => {
                setDia(e.target.value);
                err.limparCampo("occurred_on");
              }}
            />
          )}
        </Field>
        <Field label="Termo ou referência" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional: o número do termo assinado, se houver.">
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              value={notas}
              maxLength={500}
              onChange={(e) => {
                setNotas(e.target.value);
                err.limparCampo("notes");
              }}
            />
          )}
        </Field>
      </FormSheet>
    </div>
  );
}
