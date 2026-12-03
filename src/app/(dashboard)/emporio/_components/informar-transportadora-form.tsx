"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import type { FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { EscolherFornecedor } from "./escolher-fornecedor";

// Ordem visual. O nome é o da API (`payables/:id/carrier`).
const ORDEM = ["supplier_id"] as const;

/**
 * A conta de frete nasce sem fornecedor, e sem ele o frete não entra no encontro de contas (C81). Aqui se escolhe a
 * transportadora (ou se troca, ou se tira). Só a conta de frete pendente aceita; o servidor confere de novo.
 */
export function InformarTransportadoraForm({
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
  const err = useErrosDeFormulario(ORDEM, `transportadora-${entryId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const [chave, setChave] = useState("");

  async function submit() {
    if (!fornecedor) {
      err.setGlobal(null);
      err.reprovar({ supplier_id: "Escolha o fornecedor que faz o frete." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/payables/${encodeURIComponent(entryId)}/carrier`, {
      operation_key: chave,
      supplier_id: fornecedor.id,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Transportadora do frete: ${fornecedor.name}.`);
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          {atual ? "Trocar transportadora" : "Informar transportadora"}
        </Button>
      }
      title="Informar a transportadora"
      description={`${nome}: com a transportadora, o frete passa a ser um título dela e pode entrar no encontro de contas.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setFornecedor(null);
          setChave(crypto.randomUUID());
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Informar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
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
    </FormSheet>
  );
}
