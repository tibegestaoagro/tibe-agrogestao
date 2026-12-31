"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiGet, apiPost } from "@/lib/client-api";
import { formatarDocumento } from "@/lib/contatos/cadastro";
import { formatarChave, partesDaChaveNfse } from "@/lib/emporio/nfe/chave";
import { ufDaChave } from "@/lib/emporio/nfe/digitada";
import { lerNumeroBr } from "@/lib/numero-br";
import { SEM_EMPRESA_COM_CNPJ } from "./notas-textos";

/** A nota de serviço sem XML (Q689): a chave vem do Bipar, o resto é digitado. Quem confere é o servidor. */

// Ordem visual, de cima para baixo.
const ORDEM = [
  "access_key",
  "company_id",
  "supplier_name",
  "issued_on",
  "description",
  "service_amount",
  "deductions",
  "due_on",
  "notes",
] as const;
type Campo = (typeof ORDEM)[number];

type Empresa = { id: string; name: string; document: string | null };
type Consulta = { documento: string; resultado: { name: string } | null | "erro" };

const CLASSE_TEXTAREA =
  "flex min-h-20 w-full rounded-lg border border-borda-campo bg-superficie px-3 py-2 text-base shadow-sm " +
  "transition-colors placeholder:text-texto-discreto sm:text-sm " +
  "focus-visible:outline-none focus-visible:border-primaria-tinta focus-visible:ring-2 focus-visible:ring-primaria-tinta/40";

export function NfseDigitadaForm({ empresas, chave }: { empresas: Empresa[]; chave: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "nfse-digitada");
  // Abre sozinho: só é montado depois de o Bipar não achar a nota.
  const [open, setOpen] = useState(true);
  const [loading, setLoading] = useState(false);
  const [repetidaId, setRepetidaId] = useState<string | null>(null);
  const [empresa, setEmpresa] = useState(empresas.length === 1 ? empresas[0].id : "");
  const [prestador, setPrestador] = useState("");
  const [emissao, setEmissao] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [descontos, setDescontos] = useState("");
  const [vencimento, setVencimento] = useState("");
  const [anotacao, setAnotacao] = useState("");
  const [consulta, setConsulta] = useState<Consulta | null>(null);

  const partes = partesDaChaveNfse(chave);
  const pessoaFisica = partes.tipoInscricao === "1";
  const documento = pessoaFisica ? partes.inscricao.slice(3) : partes.inscricao;

  useEffect(() => {
    let vivo = true;
    void apiGet<{ id: string; name: string } | null>(
      `/api/v1/emporio/received-invoices/manual/supplier?document=${documento}`,
    ).then(
      (res) => {
        if (vivo) setConsulta({ documento, resultado: res.ok ? res.data : "erro" });
      },
      // Sem rede o fetch rejeita: conta como erro.
      () => {
        if (vivo) setConsulta({ documento, resultado: "erro" });
      },
    );
    return () => {
      vivo = false;
    };
  }, [documento]);

  const resultado = consulta?.documento === documento ? consulta.resultado : undefined;
  const achado = resultado && resultado !== "erro" ? resultado.name : null;
  // Só a resposta "não existe" (null) obriga o nome; em andamento ou com erro, quem decide é o servidor.
  const prestadorNovo = resultado === null;

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!empresa) novos.company_id = empresas.length === 0 ? SEM_EMPRESA_COM_CNPJ : "Escolha a empresa que recebeu a nota.";
    if (prestadorNovo && !prestador.trim()) {
      novos.supplier_name = `Informe o nome do prestador: este ${pessoaFisica ? "CPF" : "CNPJ"} ainda não está em Fornecedores.`;
    }
    if (!emissao) novos.issued_on = "Informe a data de emissão da nota (dia, mês e ano).";
    if (!descricao.trim()) novos.description = "Informe a descrição do serviço.";
    const servico = lerNumeroBr(valor);
    if (servico === null) novos.service_amount = "O valor do serviço precisa ser um valor em reais, com até 2 casas.";
    // Ilegível não pode virar "sem desconto": a nota entraria com o líquido errado.
    const desconto = lerNumeroBr(descontos);
    if (descontos.trim() && desconto === null) {
      novos.deductions = "Descontos e retenções precisa ser um valor em reais, com até 2 casas.";
    }

    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setRepetidaId(null);
    setLoading(true);
    const res = await apiPost<{ id: string }>("/api/v1/emporio/received-invoices/manual-service", {
      access_key: chave,
      company_id: empresa,
      ...(achado ? {} : { supplier_name: prestador.trim() }),
      issued_on: emissao,
      description: descricao.trim(),
      service_amount: servico,
      deductions: desconto,
      due_on: vencimento || null,
      notes: anotacao.trim() || null,
    });
    setLoading(false);
    if (!res.ok) {
      if (res.code === "NFE_REPETIDA" && typeof res.details?.id === "string") setRepetidaId(res.details.id);
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Nota guardada.");
    setOpen(false);
    router.push(`/emporio/compras/notas/${res.data.id}`);
  }

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          Digitar esta nota
        </Button>
      }
      title="Digitar a nota de serviço"
      description="Digite os dados como estão na NFS-e. A nota entra como pendente e não cria nada até ser lançada."
      open={open}
      onOpenChange={setOpen}
      onSubmit={submit}
      submitLabel="Guardar a nota"
      submitPendingLabel="Guardando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <dl className="space-y-1 rounded-lg border border-borda bg-superficie px-3 py-2 text-sm" aria-label="O que a chave diz">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-texto-secundario">Prestador:</dt>
          <dd className="text-texto">{formatarDocumento(documento)}</dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-texto-secundario">Nota:</dt>
          <dd className="text-texto">nº {Number(partes.numero)}</dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-texto-secundario">UF e mês:</dt>
          <dd className="text-texto">
            {ufDaChave(partes.municipio.slice(0, 2)) ?? "UF desconhecida"}, {partes.aamm.slice(2)}/20{partes.aamm.slice(0, 2)}
          </dd>
        </div>
      </dl>

      <Field label="Chave de acesso" id={err.idDe("access_key")} error={err.erros.access_key}>
        {/* Área de texto para os 50 dígitos quebrarem em linhas: num Input a chave sai cortada. */}
        {({ id, ...aria }) => (
          <textarea id={id} {...aria} className={`${CLASSE_TEXTAREA} resize-none`} rows={2} value={formatarChave(chave)} readOnly />
        )}
      </Field>
      {repetidaId && (
        <p className="text-sm">
          <Link href={`/emporio/compras/notas/${repetidaId}`} className="font-medium text-texto-marca hover:underline">
            Abrir a nota
          </Link>
        </p>
      )}

      <Field
        label="Empresa que recebeu"
        required
        id={err.idDe("company_id")}
        error={err.erros.company_id}
        hint={empresas.length === 0 ? SEM_EMPRESA_COM_CNPJ : undefined}
      >
        {({ id, ...aria }) => (
          <Select
            value={empresa}
            onValueChange={(v) => {
              setEmpresa(v);
              err.limparCampo("company_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              {empresas.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}
                  {e.document ? ` (${formatarDocumento(e.document)})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      {achado && !err.erros.supplier_name ? (
        <p className="text-sm text-texto">
          <span className="text-texto-secundario">Prestador já cadastrado:</span> {achado}
        </p>
      ) : (
        <Field label="Nome do prestador" required={prestadorNovo} id={err.idDe("supplier_name")} error={err.erros.supplier_name}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              value={prestador}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => {
                setPrestador(e.target.value);
                err.limparCampo("supplier_name");
              }}
            />
          )}
        </Field>
      )}

      <Field label="Data de emissão" required id={err.idDe("issued_on")} error={err.erros.issued_on}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={emissao}
            onChange={(e) => {
              setEmissao(e.target.value);
              err.limparCampo("issued_on");
            }}
          />
        )}
      </Field>

      <Field label="Descrição do serviço" required id={err.idDe("description")} error={err.erros.description}>
        {({ id, ...aria }) => (
          <textarea
            id={id}
            {...aria}
            className={CLASSE_TEXTAREA}
            value={descricao}
            maxLength={2000}
            onChange={(e) => {
              setDescricao(e.target.value);
              err.limparCampo("description");
            }}
          />
        )}
      </Field>

      <Field label="Valor do serviço (R$)" required id={err.idDe("service_amount")} error={err.erros.service_amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              err.limparCampo("service_amount");
            }}
          />
        )}
      </Field>

      <Field
        label="Descontos e retenções (R$)"
        id={err.idDe("deductions")}
        error={err.erros.deductions}
        hint="Opcional. O valor a pagar é o do serviço menos este."
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={descontos}
            onValueChange={(v) => {
              setDescontos(v);
              err.limparCampo("deductions");
              err.limparCampo("service_amount");
            }}
          />
        )}
      </Field>

      <Field label="Vencimento" id={err.idDe("due_on")} error={err.erros.due_on} hint="Opcional.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={vencimento}
            onChange={(e) => {
              setVencimento(e.target.value);
              err.limparCampo("due_on");
            }}
          />
        )}
      </Field>

      <Field label="Anotação" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional.">
        {({ id, ...aria }) => (
          <textarea
            id={id}
            {...aria}
            className={CLASSE_TEXTAREA}
            value={anotacao}
            maxLength={2000}
            onChange={(e) => {
              setAnotacao(e.target.value);
              err.limparCampo("notes");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
