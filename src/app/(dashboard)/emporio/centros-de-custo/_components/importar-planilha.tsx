"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import readXlsxFile from "read-excel-file/browser";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { lerLinhasDasAbas, type LinhaDaPlanilha } from "@/lib/emporio/centros-planilha";
import type { ImportacaoView, LinhaImportadaView, AcaoDaLinha } from "@/lib/actions/emporio-centros-importar";

/** Os nomes dos campos são os da API. A ordem é a visual: o arquivo, depois a data. */
const ORDEM = ["rows", "valid_from"] as const;
type Campo = (typeof ORDEM)[number];

const ROTULO: Record<AcaoDaLinha, { texto: string; cor: "green" | "gray" | "blue" | "red" }> = {
  criar: { texto: "Criar", cor: "green" },
  existe: { texto: "Já existe", cor: "gray" },
  mover_sistema: { texto: "Reposicionar", cor: "blue" },
  recusa: { texto: "Recusada", cor: "red" },
};
const PESO: Record<AcaoDaLinha, number> = { recusa: 0, criar: 1, mover_sistema: 2, existe: 3 };

function Observacoes({ r }: { r: LinhaImportadaView }) {
  return (
    <>
      {r.motivo && <p className="text-perigo-tinta">{r.motivo}</p>}
      {r.avisos.map((a) => (
        <p key={a}>{a}</p>
      ))}
    </>
  );
}

/**
 * Importar a planilha de centros de custo (C65 a C72). O arquivo é lido AQUI, no navegador: o servidor
 * recebe só o texto de cada coluna. Primeiro a prévia (`dry_run`), depois, sem nenhuma recusa, a gravação.
 */
export function ImportarPlanilha({ inicioDoMes }: { inicioDoMes: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [desde, setDesde] = useState(inicioDoMes);
  const [linhas, setLinhas] = useState<LinhaDaPlanilha[] | null>(null);
  const [previa, setPrevia] = useState<ImportacaoView | null>(null);

  const aCriar = previa ? previa.totals.criar + previa.totals.mover_sistema : 0;
  const bloqueado = previa !== null && (previa.totals.recusa > 0 || aCriar === 0);

  function voltar() {
    setPrevia(null);
    setLinhas(null);
    err.limparTudo();
  }

  function reiniciar() {
    setArquivo(null);
    setDesde(inicioDoMes);
    voltar();
  }

  async function submit() {
    if (previa && linhas) {
      err.limparTudo();
      setPending(true);
      const res = await apiPost<ImportacaoView>("/api/v1/emporio/cost-centers/import", { rows: linhas, valid_from: desde, dry_run: false });
      setPending(false);
      if (!res.ok) {
        err.doServidor(res);
        return;
      }
      const t = res.data.totals;
      aviso.sucesso(`${t.criar} centros criados, ${t.mover_sistema} do sistema reposicionados, ${t.existe} já existiam.`);
      setOpen(false);
      reiniciar();
      router.refresh();
      return;
    }

    const novos: Partial<Record<Campo, string>> = {};
    if (!arquivo) novos.rows = "Escolha o arquivo .xlsx da planilha.";
    if (!desde) novos.valid_from = "Informe desde quando a classificação vale.";
    if (Object.keys(novos).length > 0 || !arquivo) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    let abas;
    try {
      abas = await readXlsxFile(arquivo);
    } catch {
      setPending(false);
      err.setGlobal(null);
      err.reprovar({ rows: "Não consegui abrir este arquivo. Use uma planilha .xlsx." });
      return;
    }
    const lidas = lerLinhasDasAbas(abas);
    if (!lidas.ok) {
      setPending(false);
      err.setGlobal(null);
      err.reprovar({ rows: lidas.message });
      return;
    }
    const res = await apiPost<ImportacaoView>("/api/v1/emporio/cost-centers/import", { rows: lidas.linhas, valid_from: desde, dry_run: true });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    setLinhas(lidas.linhas);
    setPrevia(res.data);
  }

  const ordenadas = previa ? [...previa.rows].sort((a, b) => PESO[a.acao] - PESO[b.acao]) : [];

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Importar planilha
        </Button>
      }
      title="Importar planilha de centros"
      description="Cria os centros de despesa da planilha .xlsx. Quem já existe não é duplicado. Nada é gravado antes da sua confirmação."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reiniciar();
      }}
      onSubmit={submit}
      submitLabel={previa ? `Importar ${aCriar} centros` : "Ver prévia"}
      submitPendingLabel={bloqueado && !pending ? `Importar ${aCriar} centros` : previa ? "Importando..." : "Lendo..."}
      pending={pending || bloqueado}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Arquivo da planilha" required id={err.idDe("rows")} error={err.erros.rows}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              voltar();
            }}
          />
        )}
      </Field>
      <Field label="Vale a partir de" required id={err.idDe("valid_from")} error={err.erros.valid_from}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={desde}
            onChange={(e) => {
              setDesde(e.target.value);
              setPrevia(null);
              err.limparCampo("valid_from");
            }}
          />
        )}
      </Field>

      {previa && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Badge variant="green">{previa.totals.criar} a criar</Badge>
            <Badge variant="gray">{previa.totals.existe} já existem</Badge>
            <Badge variant="blue">{previa.totals.mover_sistema} a reposicionar</Badge>
            <Badge variant={previa.totals.recusa > 0 ? "red" : "gray"}>{previa.totals.recusa} recusadas</Badge>
          </div>
          {previa.totals.recusa > 0 && <p className="text-sm text-perigo-tinta">Corrija as linhas recusadas na planilha e escolha o arquivo de novo: nada é gravado enquanto houver recusa.</p>}
          {previa.totals.recusa === 0 && aCriar === 0 && <p className="text-sm text-texto-secundario">Não há nada a criar nem a reposicionar: todos os centros da planilha já existem.</p>}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Linha</TableHead>
                <TableHead>Código</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead>O que acontece</TableHead>
                <TableHead className="hidden sm:table-cell">Motivo e avisos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordenadas.map((r) => (
                <TableRow key={r.linha}>
                  <TableCell>{r.linha}</TableCell>
                  <TableCell>{r.codigo}</TableCell>
                  <TableCell>
                    {r.descricao}
                    {/* No celular a quinta coluna não cabe: o motivo desce para baixo da descrição e quebra linha. */}
                    <div className="mt-1 space-y-1 whitespace-normal break-words text-xs text-texto-secundario sm:hidden">
                      <Observacoes r={r} />
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={ROTULO[r.acao].cor}>{ROTULO[r.acao].texto}</Badge>
                  </TableCell>
                  <TableCell className="hidden space-y-1 whitespace-normal break-words text-xs text-texto-secundario sm:table-cell">
                    <Observacoes r={r} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </FormSheet>
  );
}
