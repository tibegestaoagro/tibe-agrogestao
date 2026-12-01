"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch, apiPost } from "@/lib/client-api";
import { mascararDocumento } from "@/components/contatos/campos-do-cadastro";

/** Ordem VISUAL, com o nome que a API usa. */
const ORDEM = ["name", "document"] as const;
type Campo = (typeof ORDEM)[number];

export type EmpresaEditavel = { id: string; name: string; document: string | null };

/** Cria uma empresa, ou edita a que vem em `empresa` (Dono e Gerente geral). */
export function EmpresaForm({ empresa }: { empresa?: EmpresaEditavel }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `empresa-${empresa?.id ?? "nova"}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [nome, setNome] = useState(empresa?.name ?? "");
  const [cnpj, setCnpj] = useState(mascararDocumento(empresa?.document ?? "", "pj"));

  function reabrir() {
    setNome(empresa?.name ?? "");
    setCnpj(mascararDocumento(empresa?.document ?? "", "pj"));
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (nome.trim() === "") novos.name = "Dê um nome à empresa.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    const corpo = { name: nome.trim(), document: cnpj.trim() || null };
    setLoading(true);
    const res = empresa
      ? await apiPatch(`/api/v1/emporio/companies/${empresa.id}`, corpo)
      : await apiPost("/api/v1/emporio/companies", corpo);
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(empresa ? "Empresa atualizada." : "Empresa cadastrada.");
    setOpen(false);
    if (!empresa) reabrir();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        empresa ? (
          <Button variant="outline" size="sm">
            Editar
          </Button>
        ) : (
          <Button>Nova empresa</Button>
        )
      }
      title={empresa ? "Editar empresa" : "Nova empresa"}
      description="A empresa é o CNPJ dono das lojas e das contas bancárias. O dinheiro só anda entre lojas e contas da mesma empresa."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) reabrir();
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={empresa ? "Salvar" : "Cadastrar empresa"}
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
      <Field label="CNPJ" id={err.idDe("document")} error={err.erros.document} hint="Opcional.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            autoComplete="off"
            value={cnpj}
            onChange={(e) => {
              setCnpj(mascararDocumento(e.target.value, "pj"));
              err.limparCampo("document");
            }}
            placeholder="00.000.000/0000-00"
          />
        )}
      </Field>
    </FormSheet>
  );
}
