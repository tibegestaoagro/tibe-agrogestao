"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPost } from "@/lib/client-api";

/** Ordem VISUAL, com os nomes que a API usa. */
const ORDEM = ["name", "starts_on", "ends_on"] as const;
type Campo = (typeof ORDEM)[number];

/** Uma safra: o nome e o período em que ela vale. */
export function ResultadosSafraForm() {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "safra");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inicial = { nome: "", inicio: "", fim: "" };
  const [v, setV] = useState(inicial);

  function mudar(chave: keyof typeof inicial, valor: string, campo: Campo) {
    setV((atual) => ({ ...atual, [chave]: valor }));
    err.limparCampo(campo);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!v.nome.trim()) novos.name = "Informe o nome da safra.";
    if (!v.inicio) novos.starts_on = "Informe o dia em que a safra começa.";
    if (!v.fim) novos.ends_on = "Informe o dia em que a safra termina.";
    else if (v.inicio && v.fim < v.inicio) novos.ends_on = "O fim da safra não pode ser antes do início.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost("/api/v1/emporio/settings/harvests", { name: v.nome.trim(), starts_on: v.inicio, ends_on: v.fim });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Safra cadastrada.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="outline" size="sm">
          Nova safra
        </Button>
      }
      title="Nova safra"
      description="O período em que a safra vale, para comparar as vendas por safra."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setV(inicial);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Cadastrar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
        {({ id, ...aria }) => (
          <Input id={id} {...aria} value={v.nome} maxLength={80} placeholder="Ex: Safra 2026/27" onChange={(e) => mudar("nome", e.target.value, "name")} />
        )}
      </Field>

      <Field label="Começa em" required id={err.idDe("starts_on")} error={err.erros.starts_on}>
        {({ id, ...aria }) => <Input id={id} {...aria} type="date" value={v.inicio} onChange={(e) => mudar("inicio", e.target.value, "starts_on")} />}
      </Field>

      <Field label="Termina em" required id={err.idDe("ends_on")} error={err.erros.ends_on}>
        {({ id, ...aria }) => <Input id={id} {...aria} type="date" value={v.fim} onChange={(e) => mudar("fim", e.target.value, "ends_on")} />}
      </Field>
    </FormSheet>
  );
}
