"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { chaveValida, normalizarChave } from "@/lib/emporio/nfe/chave";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiGet, apiPost } from "@/lib/client-api";
import { diaDoRecebimento } from "@/lib/emporio/datas";
import { BIPAR_CHAVE_VAZIA, BIPAR_DICA_DA_CHAVE } from "../compras/notas/_components/notas-textos";

const ORDEM = ["chave"] as const;

/** Os mesmos rótulos da lista de Compras. */
const SITUACAO: Record<"pendente" | "recebida" | "cancelada", string> = {
  pendente: "Pendente",
  recebida: "Recebida",
  cancelada: "Cancelada",
};

type Achada = {
  nota: { id: string; numero: string | number; serie: string | number; emitida_em: string };
  compra: {
    id: string;
    establishment_name: string;
    supplier_name: string | null;
    status: "pendente" | "recebida" | "cancelada";
    received_at: string | null;
  };
};

/** Bipar a chave do DANFE na loja: achar a compra da nota e, se estiver pendente, receber. */
export function BiparCompraForm({ podeCuidarDasNotas }: { podeCuidarDasNotas: boolean }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "bipar-compra");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recebendo, setRecebendo] = useState(false);
  const [chave, setChave] = useState("");
  const [achada, setAchada] = useState<Achada | null>(null);
  /** A busca terminou sem nota com esta chave: o parágrafo do caminho aparece até digitar, fechar ou buscar de novo. */
  const [semNota, setSemNota] = useState(false);
  /** Só a última busca, com o painel aberto, aplica o resultado: fechar ou digitar invalida a que está no ar. */
  const busca = useRef(0);

  function limpar() {
    busca.current++;
    setLoading(false);
    err.limparTudo();
    setChave("");
    setAchada(null);
    setSemNota(false);
  }

  async function procurar() {
    setAchada(null);
    setSemNota(false);
    if (!chave.trim()) {
      err.setGlobal(null);
      err.reprovar({ chave: BIPAR_CHAVE_VAZIA });
      return;
    }
    err.limparTudo();
    const minha = ++busca.current;
    setLoading(true);
    const res = await apiGet<Achada>(`/api/v1/emporio/purchases/by-invoice-key/${encodeURIComponent(chave.trim())}`);
    if (minha !== busca.current) return;
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      setSemNota(res.code === "NOTA_NAO_ENCONTRADA");
      return;
    }
    setAchada(res.data);
  }

  async function receber() {
    if (!achada) return;
    err.setGlobal(null);
    setRecebendo(true);
    const minha = busca.current;
    const chaveDaBusca = chave.trim();
    const res = await apiPost(`/api/v1/emporio/purchases/${achada.compra.id}/receive`, {});
    setRecebendo(false);
    // Fechar o painel (ou digitar outra chave) durante o receber invalida esta resposta: a recusa dela
    // não pode aparecer num painel já fechado, nem na próxima abertura.
    if (minha !== busca.current) {
      if (res.ok) {
        aviso.sucesso("Compra recebida: o estoque foi atualizado.");
        router.refresh();
      }
      return;
    }
    if (!res.ok) {
      err.setGlobal(res.message);
      // Quem recusou pode ter sido outra pessoa que recebeu antes: refaz a busca para o bloco mostrar a situação de agora.
      const nova = await apiGet<Achada>(`/api/v1/emporio/purchases/by-invoice-key/${encodeURIComponent(chaveDaBusca)}`);
      if (minha !== busca.current) return;
      if (nova.ok) setAchada(nova.data);
      return;
    }
    aviso.sucesso("Compra recebida: o estoque foi atualizado.");
    setOpen(false);
    limpar();
    router.refresh();
  }

  const compra = achada?.compra;

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          Bipar nota
        </Button>
      }
      title="Bipar a nota que chegou"
      description="Bipe o código de barras do DANFE, ou digite a chave de acesso, para achar a compra e receber."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) limpar();
      }}
      onSubmit={procurar}
      submitLabel="Procurar"
      submitPendingLabel="Procurando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Chave de acesso" required id={err.idDe("chave")} error={err.erros.chave} hint={BIPAR_DICA_DA_CHAVE}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={chave}
            autoFocus
            autoComplete="off"
            inputMode="text"
            onChange={(e) => {
              setChave(e.target.value);
              busca.current++;
              setLoading(false);
              setAchada(null);
              setSemNota(false);
              err.limparCampo("chave");
            }}
          />
        )}
      </Field>
      {semNota && (
        <div className="space-y-2">
          <p className="text-sm text-texto-secundario">
            {podeCuidarDasNotas
              ? "Esta nota ainda não chegou ao Tibé. Você pode importar o XML em Notas recebidas ou lançar a nota à mão a partir da nota impressa."
              : "Peça ao escritório (Financeiro, Gerente geral ou Dono) para lançar esta nota à mão ou importar o XML dela."}
          </p>
          {podeCuidarDasNotas && chaveValida(normalizarChave(chave)) && (
            <Button asChild size="sm" variant="outline">
              <Link href={`/emporio/compras/notas?digitar=${normalizarChave(chave)}`}>Lançar esta nota à mão</Link>
            </Button>
          )}
        </div>
      )}
      {achada && compra && (
        <div className="space-y-2 rounded-lg border border-borda bg-superficie-afundada px-4 py-3 text-sm">
          <p className="font-medium text-texto">{compra.supplier_name ?? "Fornecedor não informado"}</p>
          <p className="text-texto-secundario">
            Nota nº {achada.nota.numero} série {achada.nota.serie}
          </p>
          <p className="text-texto-secundario">{compra.establishment_name}</p>
          {compra.status === "pendente" && (
            <>
              <p className="text-texto-secundario">Situação: {SITUACAO[compra.status]}</p>
              <Button type="button" size="sm" onClick={receber} disabled={recebendo}>
                {recebendo ? "Recebendo..." : "Receber agora"}
              </Button>
            </>
          )}
          {compra.status === "recebida" && (
            <p className="text-texto-secundario">
              Recebida em {compra.received_at ? diaDoRecebimento(compra.received_at) : "data não registrada"}.
            </p>
          )}
          {compra.status === "cancelada" && <p className="text-texto-secundario">Esta compra foi cancelada.</p>}
        </div>
      )}
    </FormSheet>
  );
}
