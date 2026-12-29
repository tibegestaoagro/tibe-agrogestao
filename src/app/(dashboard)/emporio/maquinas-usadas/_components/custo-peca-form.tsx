"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "../../_components/formato";

/** Uma peça do estoque vai para a máquina: sai do estoque da loja e entra no custo. */

export type PecaDoEstoque = {
  id: string;
  name: string;
  base_unit: string;
  /** Apresentações fechadas: só quando o produto separa lacrado de avulso. Saldo nulo: não carregou. */
  fechadas: { id: string; name: string; embalagens: number | null }[];
  /** O saldo avulso (tudo, quando o produto não separa). Nulo: não carregou. */
  saldo: number | null;
  custo: number | null;
};

const ORDEM = ["product_id", "presentation_id", "quantity", "description", "occurred_at"] as const;
type Campo = (typeof ORDEM)[number];

const AVULSA = "__avulsa__";

export function CustoPecaForm({
  maquinaId,
  pecas,
  hoje,
}: {
  maquinaId: string;
  pecas: PecaDoEstoque[];
  hoje: string;
}) {
  const router = useRouter();
  const opcoesDePeca = useMemo(() => pecas.map((p) => ({ id: p.id, rotulo: p.name })), [pecas]);
  const err = useErrosDeFormulario(ORDEM, "peca");
  const chave = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [produto, setProduto] = useState("");
  const [saida, setSaida] = useState(AVULSA);
  const [quantidade, setQuantidade] = useState("");
  const [descricao, setDescricao] = useState("");
  const [data, setData] = useState(hoje);

  const peca = pecas.find((p) => p.id === produto);
  const sufixo = peca ? (UNIDADE_BASE_SUFIXO[peca.base_unit] ?? peca.base_unit) : "";
  const lacrada = saida !== AVULSA;
  // O saldo que o servidor confere: o do estado escolhido, não o total do produto.
  const fechada = peca?.fechadas.find((f) => f.id === saida);
  const disponivel = fechada ? fechada.embalagens : (peca?.saldo ?? null);
  const quanto =
    disponivel === null
      ? null
      : fechada
        ? `${numeroBr(disponivel)} ${disponivel === 1 ? "embalagem fechada" : "embalagens fechadas"}`
        : `${numeroBr(disponivel)} ${sufixo}${peca && peca.fechadas.length > 0 ? " avulso" : ""}`;

  function reiniciar() {
    setProduto("");
    setSaida(AVULSA);
    setQuantidade("");
    setDescricao("");
    setData(hoje);
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!produto) novos.product_id = "Escolha a peça.";
    const q = lerNumeroBr(quantidade);
    if (q === null || q <= 0) novos.quantity = "Informe quanto foi usado.";
    else if (lacrada && !Number.isInteger(q)) novos.quantity = "Embalagem fechada se conta em número inteiro.";
    if (!data) novos.occurred_at = "Informe a data.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/used-machines/${maquinaId}/costs`, {
      operation_key: (chave.current ??= crypto.randomUUID()),
      kind: "peca_estoque",
      product_id: produto,
      presentation_id: lacrada ? saida : null,
      quantity: q,
      // A unidade em que a tela montou a quantidade: se o produto mudou, o servidor pede para recarregar.
      base_unit: peca?.base_unit,
      description: descricao.trim() || null,
      occurred_at: `${data}T12:00:00-03:00`,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    chave.current = null;
    setOpen(false);
    reiniciar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button variant="outline">Peça do estoque</Button>}
      title="Lançar peça do estoque"
      description="A peça sai do estoque desta loja e entra no custo da máquina. Nada vai para o A pagar."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) chave.current ??= crypto.randomUUID();
        else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Lançar peça"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Peça" required id={err.idDe("product_id")} error={err.erros.product_id}>
        {({ id, ...aria }) => (
          <EscolhaComBusca
            id={id}
            ariaProps={aria}
            opcoes={opcoesDePeca}
            value={produto}
            onChange={(v) => {
              setProduto(v);
              setSaida(AVULSA);
              err.limparCampo("product_id");
              err.limparCampo("presentation_id");
              err.limparCampo("quantity");
            }}
            textos={{
              vazio: "Escolha",
              busca: "Pesquisar peça",
              dica: "Nome",
              lista: "Peças",
              semResultado: "Nada com esse nome.",
            }}
          />
        )}
      </Field>

      {peca && (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-sm text-texto-secundario">
          {quanto === null ? "O saldo desta peça não carregou. Recarregue a página." : `Nesta loja há ${quanto}.`}{" "}
          {peca.custo === null ? "Sem custo informado." : `Custo: ${reaisBr(peca.custo)} por ${sufixo}.`}
        </p>
      )}

      {peca && peca.fechadas.length > 0 && (
        <Field label="Como saiu" id={err.idDe("presentation_id")} error={err.erros.presentation_id}>
          {({ id, ...aria }) => (
            <Select
              value={saida}
              onValueChange={(v) => {
                setSaida(v);
                err.limparCampo("presentation_id");
                err.limparCampo("quantity");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AVULSA}>Avulsa (em {sufixo})</SelectItem>
                {peca.fechadas.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    Fechada: {f.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      <Field
        label={lacrada ? "Quantidade (embalagens)" : sufixo ? `Quantidade (${sufixo})` : "Quantidade"}
        required
        id={err.idDe("quantity")}
        error={err.erros.quantity}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit={lacrada ? "emb." : sufixo}
            value={quantidade}
            onValueChange={(v) => {
              setQuantidade(v);
              err.limparCampo("quantity");
            }}
          />
        )}
      </Field>

      <Field label="Descrição" id={err.idDe("description")} error={err.erros.description} hint="Sem descrição, vale o nome da peça.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={descricao}
            onChange={(e) => {
              setDescricao(e.target.value);
              err.limparCampo("description");
            }}
          />
        )}
      </Field>

      <Field label="Data" required id={err.idDe("occurred_at")} error={err.erros.occurred_at}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            max={hoje}
            value={data}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("occurred_at");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
