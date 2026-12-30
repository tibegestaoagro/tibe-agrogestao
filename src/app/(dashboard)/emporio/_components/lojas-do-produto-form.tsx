"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import type { LojaRecusada } from "@/lib/actions/emporio-produto-lojas";
import { apiPut } from "@/lib/client-api";
import { numeroBr, UNIDADE_BASE_SUFIXO } from "./formato";
import { DICA_LOJAS, LojasDoProdutoCampo, RECUSA_SEM_LOJA, type LojaDoProduto } from "./lojas-do-produto-campo";

const ORDEM = ["store_ids"] as const;

type Resposta = { changed: string[]; refused: LojaRecusada[] };

const quantidade = (r: LojaRecusada) => `${numeroBr(r.balance)} ${UNIDADE_BASE_SUFIXO[r.base_unit] ?? r.base_unit}`;

const atualizados = (n: number) => (n === 1 ? "1 produto atualizado." : `${n} produtos atualizados.`);

const jaEstavam = (n: number) => (n === 1 ? "1 produto já estava assim." : `${n} produtos já estavam assim.`);

/** C11: a action não devolve quem já estava como pedido; é o que sobra dos mandados. */
const semMudanca = (mandados: number, { changed, refused }: Resposta) =>
  mandados - changed.length - new Set(refused.map((r) => r.emporio_product_id)).size;

/** As lojas de um produto (ficha) ou dos marcados na lista (`lote`). */
export function LojasDoProdutoForm({
  produtoIds,
  nomeDoProduto,
  inicial,
  lojas,
  trigger,
  aoSalvar,
  lote = false,
}: {
  produtoIds: string[];
  nomeDoProduto?: string;
  inicial: string[] | null;
  lojas: LojaDoProduto[];
  trigger: ReactNode;
  /** Só quando nada foi recusado. */
  aoSalvar?: () => void;
  /** A seleção da lista, mesmo de um só: os recusados saem listados no painel. */
  lote?: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "lojas");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  // Os ids ficam os de quando o painel abriu: o refresh de um lote parcial pode encolher a seleção por trás.
  const [ids, setIds] = useState(produtoIds);
  const [valor, setValor] = useState(inicial);
  const [parcial, setParcial] = useState<Resposta | null>(null);

  const iguaisNoParcial = parcial ? semMudanca(ids.length, parcial) : 0;

  async function submit() {
    if (valor !== null && valor.length === 0) {
      err.setGlobal(null);
      err.reprovar({ store_ids: RECUSA_SEM_LOJA });
      return;
    }

    err.limparTudo();
    setParcial(null);
    setLoading(true);
    // A queda de rede rejeita o `fetch`: sem o `catch`, o painel ficaria em "Salvando...".
    const res = await apiPut<Resposta>("/api/v1/emporio/products/stores", { product_ids: ids, store_ids: valor }).catch(
      () => ({ ok: false as const, code: "REDE", message: "", field: undefined }),
    );
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      // A gravação é por produto: uma falha no meio do lote pode ter gravado parte.
      // Sem rede não recarrega: o refresh que falha vira navegação completa e leva o painel junto.
      if (lote && !res.field && res.code !== "REDE") router.refresh();
      return;
    }

    const { changed, refused } = res.data;
    if (refused.length > 0) {
      if (lote) {
        setParcial(res.data);
        if (changed.length > 0) router.refresh();
        return;
      }
      // Uma frase por loja que bloqueia, uma por linha.
      err.reprovar({
        store_ids: refused
          .map(
            (r) =>
              `A loja ${r.establishment_name} ainda tem ${quantidade(r)} de ${r.product_name}. Transfira ou ajuste o estoque antes de tirar a loja.`,
          )
          .join("\n"),
      });
      return;
    }

    setOpen(false);
    aoSalvar?.();
    // D12: nada mudou, fecha calado.
    if (changed.length > 0) {
      const iguais = lote ? semMudanca(ids.length, res.data) : 0;
      aviso.sucesso(iguais > 0 ? `${atualizados(changed.length)} ${jaEstavam(iguais)}` : atualizados(changed.length));
      router.refresh();
    }
  }

  return (
    <FormSheet
      trigger={trigger}
      title={lote ? "Definir lojas" : "Lojas deste produto"}
      description={nomeDoProduto}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setIds(produtoIds);
          setValor(inicial);
          setParcial(null);
          err.limparTudo();
        }
      }}
      onSubmit={submit}
      submitLabel="Salvar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {parcial && (
        <div role="alert" className="space-y-1 rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">
          {parcial.changed.length > 0 && <p>{atualizados(parcial.changed.length)}</p>}
          {iguaisNoParcial > 0 && <p>{jaEstavam(iguaisNoParcial)}</p>}
          <p>Ficaram como estavam, porque ainda têm estoque na loja que saiu:</p>
          <ul className="list-disc pl-5">
            {parcial.refused.map((r) => (
              <li key={`${r.emporio_product_id}|${r.establishment_id}`}>
                {r.product_name}: {quantidade(r)} em {r.establishment_name}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Field
        label="Lojas deste produto"
        hint={DICA_LOJAS}
        id={err.idDe("store_ids")}
        error={err.erros.store_ids}
        className="[&>p]:whitespace-pre-line"
      >
        {({ id, ...aria }) => (
          <LojasDoProdutoCampo
            id={id}
            {...aria}
            lojas={lojas}
            value={valor}
            disabled={loading}
            onChange={(v) => {
              setValor(v);
              setParcial(null);
              err.limparCampo("store_ids");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
