"use client";

import { useState, useTransition } from "react";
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
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch } from "@/lib/client-api";
import { lerOpcional, paraCampo, rotuloCustoBase } from "./formato";
import { SeletorEspecies, SeletorTipo, type EspecieParaForm } from "./produto-novo-form";
import type { TipoDoProduto } from "@/lib/emporio/tipo-do-produto";
import { SegmentosDoProdutoCampo } from "./segmentos-do-produto-campo";

export type ProdutoParaForm = {
  id: string;
  base_unit: string;
  brand: string | null;
  manufacturer: string | null;
  internal_code: string | null;
  species: string[];
  reference_cost: number | null;
  track_sealed: boolean | null;
  track_sealed_efetivo: boolean;
  track_lot: boolean;
  track_expiry: boolean;
  kind: TipoDoProduto;
  expense_pct: number | null;
  profit_pct: number | null;
  segments: { id: string; name: string; archived: boolean }[];
};

const ORDEM = [
  "kind",
  "brand",
  "manufacturer",
  "internal_code",
  "species",
  "segment_ids",
  "reference_cost",
  "track_sealed",
  "track_lot",
  "track_expiry",
  "expense_pct",
  "profit_pct",
] as const;
type Campo = (typeof ORDEM)[number];

type Tri = "auto" | "sim" | "nao";
const paraTri = (v: boolean | null): Tri => (v === null ? "auto" : v ? "sim" : "nao");
const deTri = (t: Tri): boolean | null => (t === "auto" ? null : t === "sim");

export function DadosComerciaisForm({
  produto,
  podeExcecao,
  especiesLista,
  segmentos,
  nomesDoTipo,
}: {
  nomesDoTipo: Record<TipoDoProduto, string>;
  produto: ProdutoParaForm;
  especiesLista: EspecieParaForm[];
  /** Só os ativos da conta; vazio = o campo não aparece (D5). */
  segmentos: { id: string; name: string }[];
  /** OWNER e ADMIN: só eles mexem nas exceções de percentual (Q55). */
  podeExcecao: boolean;
}) {
  const router = useRouter();
  const err = useErrosDeFormulario(ORDEM, "dados");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [atualizando, startTransition] = useTransition();

  const [brand, setBrand] = useState(produto.brand ?? "");
  const [fabricante, setFabricante] = useState(produto.manufacturer ?? "");
  const [codigo, setCodigo] = useState(produto.internal_code ?? "");
  const [especies, setEspecies] = useState<string[]>(produto.species);
  // O arquivado que o produto tem vai junto no envio (D10): outra pessoa pode reativá-lo com a ficha aberta.
  const segmentosDoProduto = produto.segments.filter((s) => !s.archived).map((s) => s.id);
  const arquivados = produto.segments.filter((s) => s.archived);
  const [marcados, setMarcados] = useState<string[]>(segmentosDoProduto);
  const [custo, setCusto] = useState(paraCampo(produto.reference_cost));
  const [lacrado, setLacrado] = useState<Tri>(paraTri(produto.track_sealed));
  const [lote, setLote] = useState(produto.track_lot);
  const [validade, setValidade] = useState(produto.track_expiry);
  const [kind, setKind] = useState<TipoDoProduto>(produto.kind);
  // Q712: o que só serve à venda some e não é enviado (o gravado fica como está).
  const deUso = kind === "uso_consumo";
  const [despesa, setDespesa] = useState(paraCampo(produto.expense_pct));
  const [lucro, setLucro] = useState(paraCampo(produto.profit_pct));

  function reiniciar() {
    setBrand(produto.brand ?? "");
    setFabricante(produto.manufacturer ?? "");
    setCodigo(produto.internal_code ?? "");
    setEspecies(produto.species);
    setMarcados(segmentosDoProduto);
    setCusto(paraCampo(produto.reference_cost));
    setLacrado(paraTri(produto.track_sealed));
    setLote(produto.track_lot);
    setValidade(produto.track_expiry);
    setKind(produto.kind);
    setDespesa(paraCampo(produto.expense_pct));
    setLucro(paraCampo(produto.profit_pct));
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const c = deUso ? null : lerOpcional(custo);
    const d = deUso ? null : lerOpcional(despesa);
    const l = deUso ? null : lerOpcional(lucro);
    if (c === "invalido") novos.reference_cost = "Não consegui ler esse número.";
    if (podeExcecao && d === "invalido") novos.expense_pct = "Não consegui ler esse número.";
    if (podeExcecao && l === "invalido") novos.profit_pct = "Não consegui ler esse número.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    // Id que deixou de ser ativo com o painel aberto sai do envio.
    const escolhidos = marcados.filter((id) => segmentos.some((s) => s.id === id));
    const mudouSegmento =
      escolhidos.length !== segmentosDoProduto.length || escolhidos.some((id) => !segmentosDoProduto.includes(id));

    err.limparTudo();
    setLoading(true);
    const res = await apiPatch(`/api/v1/emporio/products/${produto.id}`, {
      brand: brand.trim() || null,
      manufacturer: fabricante.trim() || null,
      internal_code: codigo.trim() || null,
      kind,
      ...(deUso ? {} : { species: especies }),
      ...(mudouSegmento ? { segment_ids: [...escolhidos, ...arquivados.map((s) => s.id)] } : {}),
      ...(deUso ? {} : { reference_cost: c as number | null, track_sealed: deTri(lacrado) }),
      track_lot: lote,
      track_expiry: validade,
      // Operador não pode tocar nas exceções: nem enviar, para o servidor não recusar.
      ...(podeExcecao && !deUso ? { expense_pct: d as number | null, profit_pct: l as number | null } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      // Segmento arquivado por outra pessoa: relê a lista para a caixinha velha sumir.
      if (res.field === "segment_ids") router.refresh();
      return;
    }
    setOpen(false);
    // O painel só reabre com o produto relido, senão mostraria o de antes de salvar.
    startTransition(() => router.refresh());
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm" disabled={atualizando}>
          Editar
        </Button>
      }
      title="Dados comerciais"
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        // Relê ao abrir: salvar não passa por aqui, e os segmentos mudam por fora do painel.
        if (o) reiniciar();
      }}
      onSubmit={submit}
      submitLabel="Salvar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Tipo" id={err.idDe("kind")} error={err.erros.kind}>
        {({ id, ...aria }) => (
          <SeletorTipo
            id={id}
            aria={aria}
            nomes={nomesDoTipo}
            valor={kind}
            onChange={(v) => {
              setKind(v);
              err.limparCampo("kind");
            }}
          />
        )}
      </Field>

      <Field label="Marca" id={err.idDe("brand")} error={err.erros.brand}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={brand}
            onChange={(e) => {
              setBrand(e.target.value);
              err.limparCampo("brand");
            }}
          />
        )}
      </Field>

      <Field label="Fabricante" id={err.idDe("manufacturer")} error={err.erros.manufacturer}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={fabricante}
            onChange={(e) => {
              setFabricante(e.target.value);
              err.limparCampo("manufacturer");
            }}
          />
        )}
      </Field>

      <Field
        label="Código interno"
        hint="O seu código para achar o produto. Não pode repetir."
        id={err.idDe("internal_code")}
        error={err.erros.internal_code}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={codigo}
            onChange={(e) => {
              setCodigo(e.target.value);
              err.limparCampo("internal_code");
            }}
          />
        )}
      </Field>

      {!deUso && (
        <Field label="Espécie" id={err.idDe("species")} error={err.erros.species}>
          {({ id, ...aria }) => (
            <SeletorEspecies
              id={id}
              aria={aria}
              especies={especiesLista}
              valor={especies}
              onChange={(v) => {
                setEspecies(v);
                err.limparCampo("species");
              }}
            />
          )}
        </Field>
      )}

      {(segmentos.length > 0 || arquivados.length > 0 || err.erros.segment_ids) && (
        <div className="space-y-1">
          {/* Com recusa o campo fica, mesmo sem ativo: está em ORDEM e a frase não iria ao rodapé. */}
          {segmentos.length > 0 || err.erros.segment_ids ? (
            <Field
              label="Segmentos"
              hint="Opcional. Serve para filtrar a lista de Produtos e o Estoque."
              id={err.idDe("segment_ids")}
              error={err.erros.segment_ids}
            >
              {({ id, ...aria }) => (
                <SegmentosDoProdutoCampo
                  id={id}
                  ariaProps={aria}
                  segmentos={segmentos}
                  valor={marcados}
                  disabled={loading}
                  onChange={(v) => {
                    setMarcados(v);
                    err.limparCampo("segment_ids");
                  }}
                />
              )}
            </Field>
          ) : (
            <p className="text-sm font-medium text-texto">Segmentos</p>
          )}
          {arquivados.length > 0 && (
            <p className="break-words text-xs text-texto-secundario">
              Também em: {arquivados.map((s) => `${s.name} (arquivado)`).join(", ")}
            </p>
          )}
        </div>
      )}

      {!deUso && (
        <Field
          label={`${rotuloCustoBase(produto.base_unit)} (R$)`}
          id={err.idDe("reference_cost")}
          error={err.erros.reference_cost}
        >
          {({ id, ...aria }) => (
            <MoneyInput
              id={id}
              {...aria}
              value={custo}
              onValueChange={(v) => {
                setCusto(v);
                err.limparCampo("reference_cost");
              }}
            />
          )}
        </Field>
      )}

      {!deUso && (
        <Field
          label="Controlar lacrado e avulso"
          hint={
            lacrado === "auto"
              ? `Automático: hoje está ${produto.track_sealed_efetivo ? "ligado" : "desligado"}.`
              : undefined
          }
          id={err.idDe("track_sealed")}
          error={err.erros.track_sealed}
        >
          {({ id, ...aria }) => (
            <Select
              value={lacrado}
              onValueChange={(v) => {
                setLacrado(v as Tri);
                err.limparCampo("track_sealed");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automático</SelectItem>
                <SelectItem value="sim">Ligado</SelectItem>
                <SelectItem value="nao">Desligado</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      <Field label="Lote" id={err.idDe("track_lot")} error={err.erros.track_lot}>
        {({ id, ...aria }) => (
          <label className="flex items-center gap-2 text-sm text-texto-secundario">
            <input
              id={id}
              {...aria}
              type="checkbox"
              checked={lote}
              onChange={(e) => {
                setLote(e.target.checked);
                err.limparCampo("track_lot");
              }}
              className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
            />
            Controlar por lote
          </label>
        )}
      </Field>

      <Field label="Validade" id={err.idDe("track_expiry")} error={err.erros.track_expiry}>
        {({ id, ...aria }) => (
          <label className="flex items-center gap-2 text-sm text-texto-secundario">
            <input
              id={id}
              {...aria}
              type="checkbox"
              checked={validade}
              onChange={(e) => {
                setValidade(e.target.checked);
                err.limparCampo("track_expiry");
              }}
              className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
            />
            Controlar por validade
          </label>
        )}
      </Field>

      {podeExcecao && !deUso && (
        <>
          <Field
            label="Despesas deste produto (%)"
            hint="Exceção à loja. Em branco, vale o padrão da loja."
            id={err.idDe("expense_pct")}
            error={err.erros.expense_pct}
          >
            {({ id, ...aria }) => (
              <MoneyInput
                id={id}
                {...aria}
                kind="quantidade"
                unit="%"
                value={despesa}
                onValueChange={(v) => {
                  setDespesa(v);
                  err.limparCampo("expense_pct");
                }}
              />
            )}
          </Field>

          <Field
            label="Lucro deste produto (%)"
            hint="Exceção à loja. Em branco, vale o padrão da loja."
            id={err.idDe("profit_pct")}
            error={err.erros.profit_pct}
          >
            {({ id, ...aria }) => (
              <MoneyInput
                id={id}
                {...aria}
                kind="quantidade"
                unit="%"
                value={lucro}
                onValueChange={(v) => {
                  setLucro(v);
                  err.limparCampo("profit_pct");
                }}
              />
            )}
          </Field>
        </>
      )}
    </FormSheet>
  );
}
