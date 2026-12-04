"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAviso } from "@/components/ui/toast";
import { apiPut } from "@/lib/client-api";

/**
 * Troca a chave do custo médio (C145). Pergunta antes, diz que o passado não muda, e a recusa do servidor
 * (só o Dono troca) vai para o aviso, nunca some.
 */
export function CustoMedioBotao({ modoAtual }: { modoAtual: "loja" | "empresa" }) {
  const router = useRouter();
  const aviso = useAviso();
  const ligar = modoAtual === "loja";

  async function trocar() {
    const res = await apiPut("/api/v1/emporio/settings/cost-scope", { cost_scope: ligar ? "empresa" : "loja" });
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso(ligar ? "Custo médio por empresa ligado." : "Custo médio por loja de volta.");
    router.refresh();
  }

  return (
    <ConfirmDialog
      gatilho={
        <Button type="button" variant="outline" size="sm">
          {ligar ? "Ligar custo por empresa" : "Voltar para custo por loja"}
        </Button>
      }
      titulo={ligar ? "Ligar o custo médio por empresa?" : "Voltar para o custo médio por loja?"}
      descricao={`${
        ligar
          ? "Cada produto passa a ter um custo só por empresa, somando as lojas dela."
          : "Cada loja volta a ter o próprio custo médio."
      } O custo das vendas passadas não muda; a troca vale para o que acontecer depois.`}
      rotuloConfirmar={ligar ? "Ligar custo por empresa" : "Voltar para custo por loja"}
      destrutivo={false}
      aoConfirmar={trocar}
    />
  );
}
