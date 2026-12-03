"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPost } from "@/lib/client-api";

/** Ordem VISUAL, com os nomes que a API usa. */
const ORDEM = ["date", "name", "establishment_id"] as const;
type Campo = (typeof ORDEM)[number];

const TODAS = "__todas__";

/** Um feriado do calendário comercial: de todas as lojas ou de uma só. Mesma data e mesma loja duas vezes é recusado. */
export function ResultadosFeriadoForm({ lojas }: { lojas: { id: string; name: string }[] }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "feriado");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inicial = { data: "", nome: "", loja: TODAS };
  const [v, setV] = useState(inicial);

  function mudar(chave: keyof typeof inicial, valor: string, campo: Campo) {
    setV((atual) => ({ ...atual, [chave]: valor }));
    err.limparCampo(campo);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!v.data) novos.date = "Informe a data do feriado.";
    if (!v.nome.trim()) novos.name = "Informe o nome do feriado.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost("/api/v1/emporio/settings/holidays", {
      date: v.data,
      name: v.nome.trim(),
      establishment_id: v.loja === TODAS ? null : v.loja,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Feriado cadastrado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="outline" size="sm">
          Novo feriado
        </Button>
      }
      title="Novo feriado"
      description="O dia deixa de contar como dia comercial. Vale para todas as lojas ou só para uma."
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
      <Field label="Data" required id={err.idDe("date")} error={err.erros.date}>
        {({ id, ...aria }) => <Input id={id} {...aria} type="date" value={v.data} onChange={(e) => mudar("data", e.target.value, "date")} />}
      </Field>

      <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
        {({ id, ...aria }) => (
          <Input id={id} {...aria} value={v.nome} maxLength={80} placeholder="Ex: Aniversário da cidade" onChange={(e) => mudar("nome", e.target.value, "name")} />
        )}
      </Field>

      <Field label="Loja" id={err.idDe("establishment_id")} error={err.erros.establishment_id}>
        {({ id, ...aria }) => (
          <Select value={v.loja} onValueChange={(x) => mudar("loja", x, "establishment_id")}>
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas as lojas</SelectItem>
              {lojas.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
    </FormSheet>
  );
}
