"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput, lerValorDoCampo } from "@/components/ui/money-input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { SeletorDeCentro } from "@/components/emporio/seletor-de-centro";
import { apiGet, apiPatch } from "@/lib/client-api";
import { rotuloComNumero } from "@/lib/emporio/centros";
import type { ContaAPagarView } from "@/lib/actions/emporio-despesas";
import type { FornecedorDaBusca, FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { EscolherFornecedor } from "./escolher-fornecedor";
import { paraCampo } from "./formato";

export type PodeMudar = {
  descricao: boolean;
  valor: boolean;
  vencimento: boolean;
  subcentro: boolean;
  destinatario: boolean;
};

const ORDEM = ["description", "supplier_id", "other_name", "cost_center_id", "due_date", "amount"] as const;
type Campo = (typeof ORDEM)[number];

const SO_O_FINANCEIRO = "Só o financeiro muda este campo.";

/** Edita a conta avulsa pura (Q597): só o que mudou vai ao servidor. Um painel por linha. */
export function EditarContaForm({ conta, podeMudar }: { conta: ContaAPagarView; podeMudar: PodeMudar }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `editar-${conta.entry_id}`);
  const tipoInicial = !conta.supplier_id && conta.supplier_name ? "outros" : "fornecedor";
  const outrosInicial = tipoInicial === "outros" ? (conta.supplier_name ?? "") : "";
  const centroInicial = conta.cost_center?.id ?? "";
  const vencimentoInicial = conta.due_date?.slice(0, 10) ?? "";

  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [descricao, setDescricao] = useState(conta.name);
  const [tipo, setTipo] = useState(tipoInicial);
  // `undefined`: ninguém mexeu no fornecedor, vale o gravado.
  const [escolha, setEscolha] = useState<FornecedorEscolhido | null | undefined>(undefined);
  const [gravado, setGravado] = useState<FornecedorEscolhido | null>(null);
  const [outros, setOutros] = useState(outrosInicial);
  const [centro, setCentro] = useState(centroInicial);
  const [vencimento, setVencimento] = useState(vencimentoInicial);
  const [valor, setValor] = useState(paraCampo(conta.amount));

  const fornecedor = escolha === undefined ? gravado : escolha;
  const fornecedorId = escolha === undefined ? conta.supplier_id : (escolha?.id ?? null);

  async function abrir(o: boolean) {
    setOpen(o);
    if (!o) {
      err.limparTudo();
      return;
    }
    setDescricao(conta.name);
    setTipo(tipoInicial);
    setEscolha(undefined);
    setGravado(null);
    setOutros(outrosInicial);
    setCentro(centroInicial);
    setVencimento(vencimentoInicial);
    setValor(paraCampo(conta.amount));
    if (!podeMudar.destinatario || !conta.supplier_id) return;
    // O quadro do fornecedor mostra telefone e documento, que a conta não traz. Arquivado não volta na busca.
    const res = await apiGet<FornecedorDaBusca[]>(`/api/v1/emporio/suppliers/search?id=${conta.supplier_id}`);
    if (res.ok) setGravado(res.data[0] ?? null);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const corpo: Record<string, string | number | null> = {};

    if (podeMudar.descricao && descricao.trim() !== conta.name) {
      if (!descricao.trim()) novos.description = "Informe a descrição.";
      corpo.description = descricao.trim();
    }
    if (podeMudar.destinatario) {
      if (tipo === "fornecedor" && (tipoInicial !== "fornecedor" || fornecedorId !== conta.supplier_id)) {
        if (!fornecedorId) novos.supplier_id = "Escolha o fornecedor.";
        corpo.supplier_id = fornecedorId;
        corpo.other_name = null;
      }
      if (tipo === "outros" && (tipoInicial !== "outros" || outros.trim() !== outrosInicial)) {
        if (!outros.trim()) novos.other_name = "Informe o nome de Outros.";
        corpo.supplier_id = null;
        corpo.other_name = outros.trim();
      }
    }
    if (podeMudar.subcentro && centro !== centroInicial) {
      if (!centro) novos.cost_center_id = "Escolha o subcentro.";
      corpo.cost_center_id = centro;
    }
    if (podeMudar.vencimento && vencimento !== vencimentoInicial) {
      if (!vencimento) novos.due_date = "Informe o vencimento.";
      corpo.due_date = `${vencimento}T12:00:00-03:00`;
    }
    const amount = lerValorDoCampo(valor);
    if (podeMudar.valor && amount !== conta.amount) {
      if (amount === null || amount <= 0) novos.amount = "O valor da conta deve ser maior que zero.";
      else corpo.amount = amount;
    }

    if (Object.keys(novos).length) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    if (Object.keys(corpo).length === 0) {
      setOpen(false);
      return;
    }
    setPending(true);
    const res = await apiPatch(`/api/v1/emporio/payables/${conta.entry_id}`, corpo);
    setPending(false);
    if (!res.ok) {
      // A recusa do destinatário pode vir no lado que não está na tela: vai para o que está.
      const doDestinatario = res.field === "supplier_id" || res.field === "other_name";
      err.doServidor(doDestinatario ? { ...res, field: tipo === "outros" ? "other_name" : "supplier_id" } : res);
      return;
    }
    aviso.sucesso("Conta atualizada.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Editar
        </Button>
      }
      title="Editar a conta"
      description={`${conta.name}: mude o que foi lançado errado. A loja não muda: para isso, arquive e lance outra.`}
      open={open}
      onOpenChange={abrir}
      onSubmit={submit}
      submitLabel="Salvar"
      pending={pending}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field
        label="Descrição"
        required
        hint={podeMudar.descricao ? undefined : SO_O_FINANCEIRO}
        id={err.idDe("description")}
        error={err.erros.description}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={200}
            disabled={!podeMudar.descricao}
            value={descricao}
            onChange={(e) => {
              setDescricao(e.target.value);
              err.limparCampo("description");
            }}
          />
        )}
      </Field>

      {podeMudar.destinatario ? (
        <>
          <Field label="Destinatário" id={`editar-destinatario-${conta.entry_id}`}>
            {({ id, ...aria }) => (
              <Select
                value={tipo}
                onValueChange={(v) => {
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
            <Field
              label="Fornecedor"
              required
              hint={escolha === undefined && !gravado && conta.supplier_id ? `Hoje: ${conta.supplier_name}` : undefined}
              id={err.idDe("supplier_id")}
              error={err.erros.supplier_id}
            >
              {(campo) => (
                <EscolherFornecedor
                  campo={campo}
                  valor={fornecedor}
                  permitirCadastro={false}
                  onEscolher={(f) => {
                    setEscolha(f);
                    err.limparCampo("supplier_id");
                  }}
                />
              )}
            </Field>
          )}
          {tipo === "outros" && (
            <Field label="Nome de Outros" required id={err.idDe("other_name")} error={err.erros.other_name}>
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
        </>
      ) : (
        <Field label="Destinatário" hint={SO_O_FINANCEIRO} id={err.idDe("supplier_id")} error={err.erros.supplier_id}>
          {({ id, ...aria }) => <Input id={id} {...aria} disabled value={conta.supplier_name ?? "Sem destinatário"} />}
        </Field>
      )}

      <Field
        label="Subcentro"
        required
        hint={
          podeMudar.subcentro
            ? "Diz em que linha do resultado (DRE) este valor cai. Os subcentros ficam em Centros de custo."
            : SO_O_FINANCEIRO
        }
        id={err.idDe("cost_center_id")}
        error={err.erros.cost_center_id}
      >
        {({ id, ...aria }) =>
          podeMudar.subcentro ? (
            <SeletorDeCentro
              tipo="despesa"
              value={centro || null}
              id={id}
              ariaProps={aria}
              onChange={(v) => {
                setCentro(v);
                err.limparCampo("cost_center_id");
              }}
            />
          ) : (
            <Input id={id} {...aria} disabled value={conta.cost_center ? rotuloComNumero(conta.cost_center) : "Sem subcentro"} />
          )
        }
      </Field>

      <Field
        label="Vencimento"
        required
        hint={podeMudar.vencimento ? undefined : SO_O_FINANCEIRO}
        id={err.idDe("due_date")}
        error={err.erros.due_date}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            disabled={!podeMudar.vencimento}
            value={vencimento}
            onChange={(e) => {
              setVencimento(e.target.value);
              err.limparCampo("due_date");
            }}
          />
        )}
      </Field>

      <Field
        label="Valor"
        required
        hint={podeMudar.valor ? undefined : SO_O_FINANCEIRO}
        id={err.idDe("amount")}
        error={err.erros.amount}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            disabled={!podeMudar.valor}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
