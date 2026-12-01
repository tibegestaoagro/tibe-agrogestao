"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";

const ORDEM = ["reason"] as const;

/**
 * Estorna um lançamento direto inteiro: devolve o movimento exato e deixa o título cancelado, na mesma
 * operação (nada sobra em A pagar nem em A receber). Só o Financeiro, o Gerente geral e o Dono.
 * Um painel por linha: `id` distingue os irmãos na mesma página.
 */
export function EstornarDiretoForm({ id, descricao, valor }: { id: string; descricao: string; valor: number }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `estornar-direto-${id}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);
  const chave = useRef<{ motivo: string; key: string } | null>(null);

  async function submit() {
    if (!motivo.trim()) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga o motivo do estorno." });
      return;
    }
    err.limparTudo();
    // A mesma chave vale enquanto o motivo é o mesmo: reenviar depois de cair a rede não estorna duas vezes.
    if (chave.current?.motivo !== motivo.trim()) chave.current = { motivo: motivo.trim(), key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/direct-entries/${id}/reverse`, {
      operation_key: chave.current.key,
      reason: motivo.trim(),
      confirmar_saldo_negativo: saldoNegativo !== null,
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        // Nada foi estornado: o aviso pede a confirmação e o mesmo botão reenvia com ela.
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    chave.current = null;
    setSaldoNegativo(null);
    aviso.sucesso("Lançamento direto estornado.");
    setOpen(false);
    setMotivo("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Estornar
        </Button>
      }
      title="Estornar o lançamento direto"
      description={`${descricao}, ${reaisBr(valor)}: o dinheiro volta como estava e o lançamento fica cancelado. Nada é apagado.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          err.limparTudo();
          setSaldoNegativo(null);
        }
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Estornar lançamento"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} depoisDe="estorno" />}
      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason}>
        {({ id: campoId, ...aria }) => (
          <Input
            id={campoId}
            {...aria}
            maxLength={300}
            value={motivo}
            placeholder="Ex: lançado errado"
            onChange={(e) => {
              setMotivo(e.target.value);
              setSaldoNegativo(null);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
