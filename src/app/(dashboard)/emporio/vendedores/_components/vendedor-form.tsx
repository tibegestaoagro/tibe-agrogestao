"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch, apiPost } from "@/lib/client-api";
import { mascararTelefone } from "@/components/contatos/campos-do-cadastro";
import { formatarTelefone } from "@/lib/emporio/telefone";
import { lerPercentual, percentualParaCampo } from "./percentual";

// Ordem VISUAL, e os nomes são os da API.
const ORDEM = ["name", "phone", "document", "commission_pct", "user_id", "notes"] as const;
type Campo = (typeof ORDEM)[number];

type Valores = Record<Campo, string>;

const VAZIO: Valores = { name: "", phone: "", document: "", commission_pct: "", user_id: "", notes: "" };
const SEM_USUARIO = "__nenhum";

export type VendedorInicial = {
  name: string;
  phone: string | null;
  document: string | null;
  notes: string | null;
  commission_pct: number | null;
  user_id: string | null;
};

/**
 * Cadastro do vendedor (Q491): só o nome é obrigatório. O percentual de comissão é opcional (vazio é sem comissão) e o
 * usuário do sistema também (o vendedor pode não ser de ninguém). Na edição, os valores vêm da ficha (props).
 */
export function VendedorForm({
  modo,
  id,
  inicial,
  usuarios,
  podeVerComissao,
  trigger,
}: {
  modo: "novo" | "editar";
  id?: string;
  inicial?: VendedorInicial;
  usuarios: { id: string; name: string }[];
  podeVerComissao: boolean;
  trigger?: React.ReactNode;
}) {
  const router = useRouter();
  const editar = modo === "editar";
  const err = useErrosDeFormulario(ORDEM, editar ? `vendedor-${id}` : "vendedor-novo");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [valores, setValores] = useState<Valores>(VAZIO);

  function mudar(campo: Campo, valor: string) {
    setValores((v) => ({ ...v, [campo]: valor }));
    err.limparCampo(campo);
  }

  function mudarAberto(o: boolean) {
    setOpen(o);
    if (!o) return;
    err.limparTudo();
    setValores(
      editar && inicial
        ? {
            name: inicial.name,
            phone: inicial.phone ? formatarTelefone(inicial.phone) : "",
            document: inicial.document ?? "",
            commission_pct: percentualParaCampo(inicial.commission_pct),
            user_id: inicial.user_id ?? "",
            notes: inicial.notes ?? "",
          }
        : VAZIO,
    );
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!valores.name.trim()) novos.name = "Informe o nome do vendedor.";
    const pct = podeVerComissao ? lerPercentual(valores.commission_pct) : null;
    if (pct === undefined) novos.commission_pct = "Digite o percentual com números, por exemplo 2,5.";
    else if (pct !== null && (pct < 0 || pct > 100)) novos.commission_pct = "A comissão deve ficar entre 0 e 100.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const corpo = {
      name: valores.name.trim(),
      phone: valores.phone.trim() || null,
      document: valores.document.trim() || null,
      // Q672: sem ver a comissão, a chave não vai (nem nula): o servidor recusa com 403.
      ...(podeVerComissao ? { commission_pct: pct ?? null } : {}),
      user_id: valores.user_id || null,
      notes: valores.notes.trim() || null,
    };
    const res = editar ? await apiPatch(`/api/v1/emporio/sellers/${id}`, corpo) : await apiPost("/api/v1/emporio/sellers", corpo);
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    mudarAberto(false);
    router.refresh();
  }

  function texto(
    campo: Campo,
    rotulo: string,
    extra: { required?: boolean; hint?: string; placeholder?: string; mascara?: (v: string) => string; inputMode?: "numeric" | "text" | "decimal" } = {},
  ) {
    return (
      <Field label={rotulo} required={extra.required} hint={extra.hint} id={err.idDe(campo)} error={err.erros[campo]}>
        {({ id: fid, ...aria }) => (
          <Input
            id={fid}
            {...aria}
            autoComplete="off"
            inputMode={extra.inputMode}
            placeholder={extra.placeholder}
            value={valores[campo]}
            onChange={(e) => mudar(campo, extra.mascara ? extra.mascara(e.target.value) : e.target.value)}
          />
        )}
      </Field>
    );
  }

  return (
    <FormSheet
      trigger={
        trigger ?? (
          <Button type="button" variant="outline" size="sm">
            Novo vendedor
          </Button>
        )
      }
      title={editar ? "Editar vendedor" : "Novo vendedor"}
      description="Só o nome é obrigatório."
      open={open}
      onOpenChange={mudarAberto}
      onSubmit={submit}
      submitLabel={editar ? "Salvar vendedor" : "Cadastrar vendedor"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {texto("name", "Nome", { required: true })}
      {texto("phone", "Telefone", { hint: "Opcional.", inputMode: "numeric", placeholder: "(38) 99999-0000", mascara: mascararTelefone })}
      {texto("document", "CPF/CNPJ", { hint: "Opcional." })}
      {podeVerComissao &&
        texto("commission_pct", "Comissão (%)", {
          hint: "Opcional. Sobre o valor dos itens, já com o desconto e sem o frete. Vazio é sem comissão.",
          inputMode: "decimal",
          placeholder: "2,5",
        })}
      <Field label="Usuário do sistema" id={err.idDe("user_id")} error={err.erros.user_id} hint="Opcional. Quem entra no sistema e vende já vem marcado como este vendedor.">
        {({ id: fid, ...aria }) => (
          <Select value={valores.user_id || SEM_USUARIO} onValueChange={(v) => mudar("user_id", v === SEM_USUARIO ? "" : v)}>
            <SelectTrigger id={fid} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_USUARIO}>Nenhum</SelectItem>
              {usuarios.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      {texto("notes", "Observação", { hint: "Opcional." })}
    </FormSheet>
  );
}
