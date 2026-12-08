"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPatch } from "@/lib/client-api";
import type { FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { EscolherFornecedor } from "./escolher-fornecedor";

// Ordem visual. Os nomes são os da API (`payables/:id/payee`).
const ORDEM = ["supplier_id", "other_name"] as const;
type Campo = (typeof ORDEM)[number];

/**
 * C162: troca para quem é uma conta a pagar, mesmo já paga (é como se conserta a conta antiga "Sem destinatário").
 * Só se oferece para conta avulsa, de despesa fixa ou lançamento direto de saída; o servidor confere de novo.
 */
export function MudarDestinatarioForm({
  entryId,
  nome,
  atual,
}: {
  entryId: string;
  nome: string;
  atual: string | null;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `destinatario-${entryId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tipo, setTipo] = useState<"fornecedor" | "outros">("fornecedor");
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const [outros, setOutros] = useState("");

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (tipo === "fornecedor" && !fornecedor) novos.supplier_id = "Escolha o fornecedor.";
    if (tipo === "outros" && !outros.trim()) novos.other_name = "Informe o nome de quem recebe.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPatch(`/api/v1/emporio/payables/${encodeURIComponent(entryId)}/payee`, {
      supplier_id: tipo === "fornecedor" ? fornecedor?.id : null,
      other_name: tipo === "outros" ? outros.trim() : null,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Destinatário atualizado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Mudar destinatário
        </Button>
      }
      title="Mudar o destinatário"
      description={`${nome}: hoje ${atual ?? "sem destinatário"}. Vale também para a conta já paga.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setTipo("fornecedor");
          setFornecedor(null);
          setOutros("");
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Mudar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Destinatário" id={`destinatario-tipo-${entryId}`}>
        {({ id, ...aria }) => (
          <Select
            value={tipo}
            onValueChange={(v) => {
              if (v !== "fornecedor" && v !== "outros") return;
              setTipo(v);
              err.limparCampo("supplier_id");
              err.limparCampo("other_name");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fornecedor">Fornecedor</SelectItem>
              <SelectItem value="outros">Outros</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      {tipo === "fornecedor" && (
        <Field label="Fornecedor" required id={err.idDe("supplier_id")} error={err.erros.supplier_id}>
          {(campo) => (
            <EscolherFornecedor
              campo={campo}
              valor={fornecedor}
              permitirCadastro={false}
              onEscolher={(f) => {
                setFornecedor(f);
                err.limparCampo("supplier_id");
              }}
            />
          )}
        </Field>
      )}

      {tipo === "outros" && (
        <Field label="Nome de quem recebe" required id={err.idDe("other_name")} error={err.erros.other_name}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={200}
              value={outros}
              onChange={(e) => {
                setOutros(e.target.value);
                err.limparCampo("other_name");
              }}
            />
          )}
        </Field>
      )}
    </FormSheet>
  );
}
