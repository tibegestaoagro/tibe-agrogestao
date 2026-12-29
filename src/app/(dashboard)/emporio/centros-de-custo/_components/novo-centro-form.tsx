"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import type { CentroView } from "@/lib/actions/emporio-centros-de-custo";
import { lugaresParaCentroNovo } from "@/lib/emporio/nos-de-sistema";
import { ConfirmarDescarte } from "./confirmar-descarte";

/** Os nomes dos campos são os da API; a ordem é a visual. O tipo é só de tela e não entra aqui. */
const ORDEM = ["parent_id", "name", "description"] as const;
type Campo = (typeof ORDEM)[number];

type Tipo = "despesa" | "receita";

/** Novo centro em qualquer lugar que aceite filho: a raiz do tipo ou um grupo seu. */
export function NovoCentroForm({ centros }: { centros: CentroView[] }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "novo-centro");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pedindo, setPedindo] = useState(false);
  const [tipo, setTipo] = useState<Tipo>("despesa");
  const [escolhido, setEscolhido] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const sujo = name.trim() !== "" || description.trim() !== "";

  const lugares = lugaresParaCentroNovo(centros, tipo);
  // Vale o escolhido só se ainda existe na lista do tipo; senão, a raiz do tipo (a primeira).
  const parentId = lugares.some((l) => l.id === escolhido) ? escolhido : (lugares[0]?.id ?? "");

  function zerar() {
    setTipo("despesa");
    setEscolhido("");
    setName("");
    setDescription("");
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!parentId) novos.parent_id = "Escolha onde o centro fica.";
    if (!name.trim()) novos.name = "Dê um nome ao centro.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPost("/api/v1/emporio/cost-centers", {
      name: name.trim(),
      description: description.trim() || null,
      parent_id: parentId,
    });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Centro ${name.trim()} criado.`);
    setOpen(false);
    zerar();
    router.refresh();
  }

  return (
    <>
      <FormSheet
        trigger={
          <Button variant="outline" size="sm">
            Novo centro
          </Button>
        }
        title="Novo centro"
        description="Escolha o tipo e onde ele fica. Ele entra no fim da lista. O código é gerado pelo sistema e não muda."
        open={open}
        onOpenChange={(o) => {
          if (!o && sujo) {
            setPedindo(true);
            return;
          }
          setOpen(o);
          if (!o) zerar();
        }}
        onSubmit={submit}
        submitLabel="Criar centro"
        pending={pending}
        error={err.global}
        focarCampoId={err.focarCampoId}
        tentativa={err.tentativa}
      >
        <Field label="Tipo" id="tipo-do-centro">
          {({ id, ...aria }) => (
            <Select
              value={tipo}
              onValueChange={(v) => {
                setTipo(v as Tipo);
                setEscolhido("");
                err.limparCampo("parent_id");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="despesa">Despesa</SelectItem>
                <SelectItem value="receita">Receita</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Onde fica" required id={err.idDe("parent_id")} error={err.erros.parent_id}>
          {({ id, ...aria }) => (
            <EscolhaComBusca
              id={id}
              ariaProps={aria}
              opcoes={lugares.map((l) => ({ id: l.id, rotulo: l.caminho }))}
              value={parentId}
              onChange={(v) => {
                setEscolhido(v);
                err.limparCampo("parent_id");
              }}
              textos={{
                vazio: "Escolha onde o centro fica",
                busca: "Pesquisar onde o centro fica",
                dica: "Código ou nome",
                lista: "Lugares para o centro",
                semResultado: "Nenhum lugar com esse código ou nome.",
              }}
            />
          )}
        </Field>
        <Field label="Nome" required id={err.idDe("name")} error={err.erros.name}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                err.limparCampo("name");
              }}
            />
          )}
        </Field>
        <Field label="Descrição" id={err.idDe("description")} error={err.erros.description}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={500}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                err.limparCampo("description");
              }}
            />
          )}
        </Field>
      </FormSheet>
      <ConfirmarDescarte
        aberto={pedindo}
        aoContinuar={() => setPedindo(false)}
        aoDescartar={() => {
          setPedindo(false);
          setOpen(false);
          zerar();
        }}
      />
    </>
  );
}
