"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch } from "@/lib/client-api";

const ORDEM = ["main_establishment_id"] as const;

const DICA = "É a loja em que o Caixa abre para quem enxerga mais de uma loja.";
const ARQUIVADA = "A loja principal está arquivada e deixou de valer: escolha outra.";

/**
 * A loja principal (Q697). Formulário próprio, que manda só este campo: reenviar uma principal
 * já arquivada dá 422 e travaria o salvamento das outras Configurações (D15).
 */
export function LojaPrincipalForm({
  lojas,
  principalId,
  principalNome,
  arquivada,
}: {
  /** Só as lojas ativas. */
  lojas: { id: string; name: string }[];
  principalId: string | null;
  principalNome: string | null;
  arquivada: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "loja-principal");
  const inicial = arquivada ? "" : (principalId ?? "");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [escolhida, setEscolhida] = useState(inicial);

  function reiniciar() {
    setEscolhida(inicial);
    err.limparTudo();
  }

  async function submit() {
    err.limparTudo();
    setLoading(true);
    const res = await apiPatch("/api/v1/emporio/settings", { main_establishment_id: escolhida || null });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Loja principal salva.");
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-texto-secundario">Loja principal</p>
          <p className="text-sm text-texto">{(!arquivada && principalNome) || "Nenhuma"}</p>
          <p className="text-xs text-texto-secundario">{DICA}</p>
        </div>
        <FormSheet
          trigger={
            <Button variant="outline" size="sm">
              Mudar loja principal
            </Button>
          }
          title="Loja principal"
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            reiniciar();
          }}
          onSubmit={submit}
          submitLabel="Salvar"
          pending={loading}
          error={err.global}
          focarCampoId={err.focarCampoId}
          tentativa={err.tentativa}
        >
          {arquivada && <p className="rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">{ARQUIVADA}</p>}
          <Field
            label="Loja principal"
            hint={DICA}
            id={err.idDe("main_establishment_id")}
            error={err.erros.main_establishment_id}
          >
            {({ id, ...aria }) => (
              <EscolhaComBusca
                id={id}
                ariaProps={aria}
                opcoes={lojas.map((l) => ({ id: l.id, rotulo: l.name }))}
                value={escolhida}
                onChange={(v) => {
                  setEscolhida(v);
                  err.limparCampo("main_establishment_id");
                }}
                opcaoVazia={{ rotulo: "Nenhuma" }}
                textos={{
                  vazio: "Nenhuma",
                  busca: "Buscar loja",
                  dica: "Digite o nome da loja",
                  lista: "Lojas",
                  semResultado: "Nenhuma loja encontrada.",
                }}
              />
            )}
          </Field>
        </FormSheet>
      </div>
      {arquivada && (
        <p role="alert" className="rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">
          {ARQUIVADA}
        </p>
      )}
    </div>
  );
}
