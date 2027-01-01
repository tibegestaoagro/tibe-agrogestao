"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";
import type { TipoDoProduto } from "@/lib/emporio/tipo-do-produto";
import { CONTEUDO_UNIDADES_POR_BASE, UNIDADE_BASE_ROTULO } from "../../../_components/formato";

/**
 * Criar o produto sem sair do lançamento da nota (Q501): a rota da própria nota cria o produto e a embalagem numa
 * transação só. Os campos da embalagem têm o nome que a API devolve na recusa (`presentation.*`).
 */

const ORDEM = [
  "name",
  "category_id",
  "base_unit",
  "content_qty",
  "presentation.name",
  "presentation.base_qty",
  "presentation.barcode",
] as const;
type Campo = (typeof ORDEM)[number];

const AVISO_DO_TIPO = {
  venda: "",
  materia_prima: " Nasce como matéria-prima e não aparece no Vender.",
  uso_consumo: " Nasce como material de uso e consumo e não aparece no Vender.",
};

const UNIDADES = ["quilograma", "litro", "metro", "unidade", "saca", "fardo"];
const COM_CONTEUDO = ["saca", "fardo"];

export function ProdutoRapidoForm({
  notaId,
  itemNumero,
  descricao,
  codigoDeBarras,
  categorias,
  tipo,
  aoCriar,
}: {
  notaId: string;
  itemNumero: number;
  descricao: string;
  /** O `cEAN` da nota: vira o código de barras da embalagem quando tem 8 ou 13 números. */
  codigoDeBarras: string | null;
  categorias: { id: string; name: string }[];
  /** Q716: vem do destino da linha que abriu o painel. */
  tipo: TipoDoProduto;
  aoCriar: (produtoId: string, apresentacaoId: string | null) => void;
}) {
  const router = useRouter();
  const err = useErrosDeFormulario(ORDEM, `produto-rapido-${itemNumero}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [nome, setNome] = useState(descricao);
  const [categoria, setCategoria] = useState("");
  const [base, setBase] = useState("");
  const [conteudo, setConteudo] = useState("");
  const [conteudoUnidade, setConteudoUnidade] = useState("quilograma");
  const [comEmbalagem, setComEmbalagem] = useState(false);
  const [embNome, setEmbNome] = useState("");
  const [embQtd, setEmbQtd] = useState("");
  const codigoInicial = codigoDeBarras && /^(\d{8}|\d{13})$/.test(codigoDeBarras) ? codigoDeBarras : "";
  const [embCodigo, setEmbCodigo] = useState(codigoInicial);

  const doMaterial = tipo === "uso_consumo";
  const titulo = doMaterial ? "Criar material" : "Criar produto";
  const opcoesCategoria = categorias.map((c) => ({ id: c.id, rotulo: c.name }));
  const exigeConteudo = COM_CONTEUDO.includes(base);
  const podeEmbalagem = base !== "" && !exigeConteudo;

  function reiniciar() {
    setNome(descricao);
    setCategoria("");
    setBase("");
    setConteudo("");
    setConteudoUnidade("quilograma");
    setComEmbalagem(false);
    setEmbNome("");
    setEmbQtd("");
    setEmbCodigo(codigoInicial);
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!nome.trim()) novos.name = `Informe o nome do ${doMaterial ? "material" : "produto"}.`;
    if (!categoria) novos.category_id = "Escolha a categoria.";
    if (!base) novos.base_unit = "Escolha a unidade-base: quilo, litro, metro, unidade, saca ou fardo.";
    const q = exigeConteudo ? lerNumeroBr(conteudo) : null;
    if (exigeConteudo && (q === null || q <= 0)) {
      novos.content_qty = `Informe quanto ${base === "saca" ? "pesa ou cabe na saca" : "pesa ou cabe no fardo"}.`;
    }
    const usaEmbalagem = podeEmbalagem && comEmbalagem;
    const qtdEmb = usaEmbalagem ? lerNumeroBr(embQtd) : null;
    if (usaEmbalagem) {
      if (!embNome.trim()) novos["presentation.name"] = "Informe o nome da embalagem.";
      if (qtdEmb === null || qtdEmb <= 0) novos["presentation.base_qty"] = "Informe quantas unidades-base cabem na embalagem.";
    }
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    // Uma chamada só: o servidor cria o produto e a embalagem na mesma transação, ou nada nasce.
    const res = await apiPost<{
      product: { id: string };
      presentation: { id: string } | null;
    }>(`/api/v1/emporio/received-invoices/${notaId}/products`, {
      name: nome.trim(),
      category_id: categoria,
      base_unit: base,
      kind: tipo,
      ...(exigeConteudo ? { content_qty: q as number, content_unit: conteudoUnidade } : {}),
      presentation: usaEmbalagem
        ? { name: embNome.trim(), base_qty: qtdEmb as number, ...(embCodigo.trim() ? { barcode: embCodigo.trim() } : {}) }
        : null,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    reiniciar();
    setOpen(false);
    aoCriar(res.data.product.id, res.data.presentation?.id ?? null);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-0">
          {titulo}
        </Button>
      }
      title={titulo}
      description={`Para o item ${itemNumero} da nota. O ${doMaterial ? "material" : "produto"} fica ligado a ele e vale também para as próximas notas deste fornecedor.${AVISO_DO_TIPO[tipo]}`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Criar e ligar ao item"
      submitPendingLabel="Criando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={nome}
            onChange={(e) => {
              setNome(e.target.value);
              err.limparCampo("name");
            }}
          />
        )}
      </Field>

      <Field label="Categoria" required id={err.idDe("category_id")} error={err.erros.category_id}>
        {({ id, ...aria }) => (
          <EscolhaComBusca
            id={id}
            ariaProps={aria}
            opcoes={opcoesCategoria}
            value={categoria}
            onChange={(v) => {
              setCategoria(v);
              err.limparCampo("category_id");
            }}
            textos={{
              vazio: "Escolha",
              busca: "Pesquisar categoria",
              dica: "Nome",
              lista: "Categorias",
              semResultado: "Nada com esse nome.",
            }}
          />
        )}
      </Field>

      <Field label="Unidade-base" required id={err.idDe("base_unit")} error={err.erros.base_unit}>
        {({ id, ...aria }) => (
          <Select
            value={base}
            onValueChange={(v) => {
              setBase(v);
              setConteudoUnidade((CONTEUDO_UNIDADES_POR_BASE[v] ?? [])[0]?.valor ?? "quilograma");
              err.limparCampo("base_unit");
              err.limparCampo("content_qty");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              {UNIDADES.map((u) => (
                <SelectItem key={u} value={u}>
                  {UNIDADE_BASE_ROTULO[u]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      {exigeConteudo && (
        <Field label="Conteúdo" required id={err.idDe("content_qty")} error={err.erros.content_qty}>
          {({ id, ...aria }) => (
            <div className="grid grid-cols-2 gap-3">
              <MoneyInput
                kind="quantidade"
                id={id}
                {...aria}
                value={conteudo}
                onValueChange={(v) => {
                  setConteudo(v);
                  err.limparCampo("content_qty");
                }}
              />
              <Select value={conteudoUnidade} onValueChange={setConteudoUnidade}>
                <SelectTrigger aria-label="Unidade do conteúdo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(CONTEUDO_UNIDADES_POR_BASE[base] ?? []).map((u) => (
                    <SelectItem key={u.valor} value={u.valor}>
                      {u.rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </Field>
      )}

      {podeEmbalagem && (
        <label className="flex items-center gap-2 text-sm text-texto">
          <input
            type="checkbox"
            checked={comEmbalagem}
            onChange={(e) => setComEmbalagem(e.target.checked)}
            className="size-4 rounded border-borda-forte"
          />
          Criar também a embalagem em que o fornecedor vende
        </label>
      )}

      {podeEmbalagem && comEmbalagem && (
        <>
          <Field label="Nome da embalagem" required id={err.idDe("presentation.name")} error={err.erros["presentation.name"]}>
            {({ id, ...aria }) => (
              <Input
                id={id}
                {...aria}
                value={embNome}
                placeholder="Ex: Caixa com 12"
                onChange={(e) => {
                  setEmbNome(e.target.value);
                  err.limparCampo("presentation.name");
                }}
              />
            )}
          </Field>
          <Field
            label="Quantidade na unidade-base"
            required
            id={err.idDe("presentation.base_qty")}
            error={err.erros["presentation.base_qty"]}
            hint="Quantas unidades-base vêm em uma embalagem."
          >
            {({ id, ...aria }) => (
              <MoneyInput
                kind="quantidade"
                id={id}
                {...aria}
                value={embQtd}
                onValueChange={(v) => {
                  setEmbQtd(v);
                  err.limparCampo("presentation.base_qty");
                }}
              />
            )}
          </Field>
          <Field label="Código de barras" id={err.idDe("presentation.barcode")} error={err.erros["presentation.barcode"]} hint="Opcional. Vem da nota quando ela traz.">
            {({ id, ...aria }) => (
              <Input
                id={id}
                {...aria}
                inputMode="numeric"
                value={embCodigo}
                onChange={(e) => {
                  setEmbCodigo(e.target.value);
                  err.limparCampo("presentation.barcode");
                }}
              />
            )}
          </Field>
        </>
      )}
    </FormSheet>
  );
}
