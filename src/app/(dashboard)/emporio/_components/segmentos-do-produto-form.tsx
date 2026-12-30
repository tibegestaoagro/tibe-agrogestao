"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPut } from "@/lib/client-api";

const ORDEM = ["add_segment_ids"] as const;

const OPCOES = [
  { valor: "", rotulo: "Não mexer" },
  { valor: "add", rotulo: "Acrescentar" },
  { valor: "remove", rotulo: "Tirar" },
] as const;

type Escolha = (typeof OPCOES)[number]["valor"];

const atualizados = (n: number) => (n === 1 ? "1 produto atualizado." : `${n} produtos atualizados.`);

/** O lote de segmentos dos produtos marcados na lista (Q635). */
export function SegmentosDoProdutoForm({
  produtoIds,
  segmentos,
  trigger,
  aoSalvar,
  aoMudarAberto,
}: {
  produtoIds: string[];
  /** Só os ativos. */
  segmentos: { id: string; name: string }[];
  trigger: ReactNode;
  aoSalvar: () => void;
  /** Quem usa não pode desmontar o painel aberto, mesmo sem segmento ativo. */
  aoMudarAberto: (aberto: boolean) => void;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "lote-segmentos");
  const [loading, setLoading] = useState(false);
  const [escolhas, setEscolhas] = useState<Record<string, Escolha>>({});
  // Os ids ficam os de quando o painel abriu: o refresh de um lote pela metade encolhe a seleção por trás.
  const [ids, setIds] = useState(produtoIds);
  const [open, setOpen] = useState(false);

  function mudarAberto(o: boolean) {
    setOpen(o);
    aoMudarAberto(o);
  }

  // Segmento que deixou de ser ativo com o painel aberto sai do envio.
  const marcados = (escolha: Escolha) => segmentos.filter((s) => escolhas[s.id] === escolha).map((s) => s.id);
  const acrescentar = marcados("add");
  const tirar = marcados("remove");
  const nadaMarcado = acrescentar.length === 0 && tirar.length === 0;

  async function submit() {
    err.limparTudo();
    setLoading(true);
    // A queda de rede rejeita o `fetch`: sem o `catch`, o painel ficaria em "Salvando...".
    const res = await apiPut<{ changed: string[] }>("/api/v1/emporio/products/segments", {
      product_ids: ids,
      add_segment_ids: acrescentar,
      remove_segment_ids: tirar,
    }).catch(() => ({ ok: false as const, code: "REDE", message: "", field: undefined }));
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      // A gravação é por produto, então uma falha pode ter gravado parte. Sem rede não recarrega.
      if (res.code !== "REDE") router.refresh();
      return;
    }

    aviso.sucesso(
      res.data.changed.length > 0 ? atualizados(res.data.changed.length) : "Nada mudou: os produtos já estavam assim.",
    );
    mudarAberto(false);
    aoSalvar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={trigger}
      title="Definir segmentos"
      open={open}
      onOpenChange={(o) => {
        mudarAberto(o);
        if (o) {
          setIds(produtoIds);
          setEscolhas({});
          err.limparTudo();
        }
      }}
      onSubmit={submit}
      submitLabel="Salvar"
      // `pending` é o que desliga o botão: sem nada marcado não há o que salvar.
      pending={loading || nadaMarcado}
      submitPendingLabel={loading ? "Salvando..." : "Salvar"}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Segmentos" id={err.idDe("add_segment_ids")} error={err.erros.add_segment_ids}>
        {({ id, ...aria }) => (
          <div id={id} {...aria} role="group" aria-label="Segmentos" tabIndex={-1} className="space-y-3">
            {segmentos.map((s) => (
              <fieldset key={s.id} className="min-w-0 rounded-lg border border-borda px-3 pb-2">
                <legend className="max-w-full break-words px-1 text-sm font-medium text-texto">{s.name}</legend>
                <div className="flex flex-wrap gap-x-4">
                  {OPCOES.map((o) => (
                    <label key={o.valor} className="flex min-h-11 items-center gap-2 text-sm text-texto-secundario">
                      <input
                        type="radio"
                        name={`${id}-${s.id}`}
                        checked={(escolhas[s.id] ?? "") === o.valor}
                        disabled={loading}
                        onChange={() => {
                          setEscolhas((atuais) => ({ ...atuais, [s.id]: o.valor }));
                          err.limparCampo("add_segment_ids");
                        }}
                        className="h-4 w-4 shrink-0 border-borda text-primaria-tinta focus:ring-primaria"
                      />
                      {o.rotulo}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        )}
      </Field>
    </FormSheet>
  );
}
