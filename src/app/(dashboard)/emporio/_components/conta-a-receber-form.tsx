"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import type { ClienteEscolhido } from "@/lib/emporio/cliente-escolhido";
import { SeletorDeCentro } from "@/components/emporio/seletor-de-centro";
import { EscolherCliente } from "./escolher-cliente";
import { centavosParaCampo } from "./venda-estado";

// Ordem visual, de cima para baixo. Os nomes são os da API (`POST /api/v1/emporio/receivables`).
const ORDEM = [
  "establishment_id",
  "customer_id",
  "other_name",
  "description",
  "cost_center_id",
  "amount",
  "issued_on",
  "document",
  "notes",
  "parcelas",
] as const;
type Campo = (typeof ORDEM)[number];

type Parcela = { id: string; valor: string; vencimento: string };

const cent = (v: number) => Math.round(v * 100);
const lerCent = (bruto: string) => {
  const x = lerNumeroBr(bruto);
  return x === null ? 0 : cent(x);
};

/** Soma `meses` a um dia AAAA-MM-DD sem estourar o fim do mês (31/01 mais um mês vira 28/02). */
function somarMeses(dia: string, meses: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const ano = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

/** N parcelas iguais (a sobra de centavos vai para a última), a primeira na emissão e as outras de mês em mês. */
function dividir(totalCent: number, n: number, emissao: string): Parcela[] {
  const base = Math.floor(totalCent / n);
  return Array.from({ length: n }, (_, i) => ({
    id: crypto.randomUUID(),
    valor: totalCent > 0 ? centavosParaCampo(i === n - 1 ? totalCent - base * (n - 1) : base) : "",
    vencimento: emissao ? somarMeses(emissao, i) : "",
  }));
}

/**
 * Nova conta a receber manual (RF-FIN-008): cliente do Empório ou um nome livre, subcentro de receita e uma ou
 * mais parcelas. "Dividir em N parcelas" gera as linhas; valor e vencimento de cada uma seguem editáveis, e o
 * total é conferido antes de enviar. Fica fora do Resultado da Loja.
 */
export function ContaAReceberForm({
  lojas,
  hoje,
  lojaInicial = "",
}: {
  lojas: { id: string; name: string }[];
  /** AAAA-MM-DD em Brasília. */
  hoje: string;
  /** A loja do seletor do topo: abre escolhida quando está em `lojas`. */
  lojaInicial?: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "receber-avulsa");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const lojaPadrao = lojas.length === 1 ? lojas[0].id : lojas.some((l) => l.id === lojaInicial) ? lojaInicial : "";
  const [loja, setLoja] = useState(lojaPadrao);
  const [devedor, setDevedor] = useState<"cliente" | "outro">("cliente");
  const [cliente, setCliente] = useState<ClienteEscolhido | null>(null);
  const [outro, setOutro] = useState("");
  const [descricao, setDescricao] = useState("");
  const [centro, setCentro] = useState("");
  const [valor, setValor] = useState("");
  const [emissao, setEmissao] = useState(hoje);
  const [documento, setDocumento] = useState("");
  const [observacao, setObservacao] = useState("");
  const [quantas, setQuantas] = useState("1");
  const [parcelas, setParcelas] = useState<Parcela[]>(() => dividir(0, 1, hoje));
  // Depois de editar uma parcela à mão, mexer no total ou na emissão não refaz as linhas.
  const [editou, setEditou] = useState(false);

  const totalCent = lerCent(valor);
  const somaCent = parcelas.reduce((s, p) => s + lerCent(p.valor), 0);
  const confere = totalCent > 0 && somaCent === totalCent;

  function regerar(total: number, dia: string, n: number) {
    setParcelas(dividir(total, n, dia));
    setEditou(false);
  }
  const nDesejado = () => {
    const n = Number.parseInt(quantas, 10);
    return Number.isFinite(n) && n >= 1 && n <= 60 ? n : parcelas.length;
  };

  function limpar() {
    setDevedor("cliente");
    setCliente(null);
    setOutro("");
    setDescricao("");
    setCentro("");
    setValor("");
    setEmissao(hoje);
    setDocumento("");
    setObservacao("");
    setQuantas("1");
    setParcelas(dividir(0, 1, hoje));
    setEditou(false);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!loja) novos.establishment_id = "Escolha a loja.";
    if (devedor === "cliente" && !cliente) novos.customer_id = "Escolha o cliente.";
    if (devedor === "outro" && !outro.trim()) novos.other_name = "Informe o nome de quem deve.";
    if (!descricao.trim()) novos.description = "Informe a descrição.";
    if (!centro) novos.cost_center_id = "Escolha o subcentro de receita.";
    if (totalCent <= 0) novos.amount = "Informe um valor positivo válido.";
    if (!emissao) novos.issued_on = "Informe a data da emissão.";
    if (parcelas.some((p) => lerCent(p.valor) <= 0)) novos.parcelas = "Informe o valor de cada parcela, maior que zero.";
    else if (parcelas.some((p) => !p.vencimento)) novos.parcelas = "Informe o vencimento de cada parcela.";
    else if (emissao && parcelas.some((p) => p.vencimento < emissao)) novos.parcelas = "O vencimento não pode ser antes da emissão.";
    else if (totalCent > 0 && somaCent !== totalCent) {
      novos.parcelas = `As parcelas somam ${reaisBr(somaCent / 100)} e o valor da conta é ${reaisBr(totalCent / 100)}. Ajuste para fechar.`;
    }
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPost("/api/v1/emporio/receivables", {
      establishment_id: loja,
      ...(devedor === "cliente" ? { customer_id: cliente?.id } : { other_name: outro.trim() }),
      cost_center_id: centro,
      description: descricao.trim(),
      amount: totalCent / 100,
      issued_on: emissao,
      ...(documento.trim() ? { document: documento.trim() } : {}),
      ...(observacao.trim() ? { notes: observacao.trim() } : {}),
      parcelas: parcelas.map((p) => ({ amount: lerCent(p.valor) / 100, due_date: p.vencimento })),
    });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(parcelas.length > 1 ? `Conta criada em ${parcelas.length} parcelas.` : "Conta a receber criada.");
    setOpen(false);
    limpar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button>Nova conta a receber</Button>}
      title="Nova conta a receber"
      description="Cadastre um valor que alguém vai pagar depois, em uma ou mais parcelas. Ela não altera o Resultado da Loja."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setLoja(lojaPadrao);
        else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Criar conta a receber"
      pending={pending}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Loja" required id={err.idDe("establishment_id")} error={err.erros.establishment_id}>
        {({ id, ...aria }) => (
          <Select
            value={loja}
            onValueChange={(v) => {
              setLoja(v);
              err.limparCampo("establishment_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a loja" />
            </SelectTrigger>
            <SelectContent>
              {lojas.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Quem vai pagar" id="receber-avulsa-devedor">
        {({ id, ...aria }) => (
          <Select
            value={devedor}
            onValueChange={(v) => {
              if (v !== "cliente" && v !== "outro") return;
              setDevedor(v);
              err.limparCampo("customer_id");
              err.limparCampo("other_name");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cliente">Cliente do Empório</SelectItem>
              <SelectItem value="outro">Outro (nome livre)</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      {devedor === "cliente" ? (
        <Field label="Cliente" required id={err.idDe("customer_id")} error={err.erros.customer_id}>
          {(campo) => (
            <EscolherCliente
              campo={campo}
              consumidorFinal={null}
              valor={cliente}
              permitirCadastro={false}
              onEscolher={(c) => {
                setCliente(c);
                err.limparCampo("customer_id");
              }}
            />
          )}
        </Field>
      ) : (
        <Field
          label="Nome de quem deve"
          required
          id={err.idDe("other_name")}
          error={err.erros.other_name}
          hint="Quem não é cliente cadastrado. A conta aparece em A receber, sem ficha e sem limite de crédito."
        >
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              maxLength={200}
              value={outro}
              onChange={(e) => {
                setOutro(e.target.value);
                err.limparCampo("other_name");
              }}
            />
          )}
        </Field>
      )}

      <Field label="Descrição" required id={err.idDe("description")} error={err.erros.description}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={200}
            value={descricao}
            onChange={(e) => {
              setDescricao(e.target.value);
              err.limparCampo("description");
            }}
          />
        )}
      </Field>

      <Field label="Subcentro de receita" required hint="Diz em que linha do resultado (DRE) este valor cai. Os subcentros ficam em Centros de custo." id={err.idDe("cost_center_id")} error={err.erros.cost_center_id}>
        {({ id, ...aria }) => (
          <SeletorDeCentro
            tipo="receita"
            value={centro || null}
            id={id}
            ariaProps={aria}
            onChange={(v) => {
              setCentro(v);
              err.limparCampo("cost_center_id");
            }}
          />
        )}
      </Field>

      <Field label="Valor total (R$)" required id={err.idDe("amount")} error={err.erros.amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              err.limparCampo("amount");
              err.limparCampo("parcelas");
              if (!editou) regerar(lerCent(v), emissao, nDesejado());
            }}
          />
        )}
      </Field>

      <Field label="Emissão" required id={err.idDe("issued_on")} error={err.erros.issued_on}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={emissao}
            onChange={(e) => {
              setEmissao(e.target.value);
              err.limparCampo("issued_on");
              err.limparCampo("parcelas");
              if (!editou) regerar(totalCent, e.target.value, nDesejado());
            }}
          />
        )}
      </Field>

      <Field label="Documento" id={err.idDe("document")} error={err.erros.document} hint="Número do contrato, da nota ou do recibo.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={60}
            value={documento}
            onChange={(e) => {
              setDocumento(e.target.value);
              err.limparCampo("document");
            }}
          />
        )}
      </Field>

      <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={500}
            value={observacao}
            onChange={(e) => {
              setObservacao(e.target.value);
              err.limparCampo("notes");
            }}
          />
        )}
      </Field>

      <Field
        label="Parcelas"
        required
        id={err.idDe("parcelas")}
        error={err.erros.parcelas}
        hint="Divida em N parcelas iguais e ajuste o valor e o vencimento de cada uma, se precisar."
      >
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3 focus-visible:outline-none">
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-28">
                <label htmlFor="receber-avulsa-quantas" className="mb-1 block text-sm font-medium text-texto">
                  Dividir em
                </label>
                <Input
                  id="receber-avulsa-quantas"
                  inputMode="numeric"
                  maxLength={2}
                  value={quantas}
                  onChange={(e) => setQuantas(e.target.value.replace(/\D/g, ""))}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const n = Number.parseInt(quantas, 10);
                  if (!Number.isFinite(n) || n < 1 || n > 60) {
                    err.setGlobal(null);
                    err.reprovar({ parcelas: "Escolha de 1 a 60 parcelas." });
                    return;
                  }
                  err.limparCampo("parcelas");
                  regerar(totalCent, emissao, n);
                }}
              >
                Dividir em N parcelas
              </Button>
            </div>
            {parcelas.map((p, i) => (
              <div key={p.id} className="space-y-2 rounded-md border border-borda p-3">
                <span className="text-sm font-medium text-texto">
                  Parcela {i + 1}/{parcelas.length}
                </span>
                <MoneyInput
                  aria-label={`Valor da parcela ${i + 1}`}
                  value={p.valor}
                  onValueChange={(v) => {
                    setEditou(true);
                    setParcelas((l) => l.map((x) => (x.id === p.id ? { ...x, valor: v } : x)));
                    err.limparCampo("parcelas");
                  }}
                />
                <Input
                  aria-label={`Vencimento da parcela ${i + 1}`}
                  type="date"
                  value={p.vencimento}
                  onChange={(e) => {
                    setEditou(true);
                    setParcelas((l) => l.map((x) => (x.id === p.id ? { ...x, vencimento: e.target.value } : x)));
                    err.limparCampo("parcelas");
                  }}
                />
              </div>
            ))}
            <p role="status" className={confere || totalCent === 0 ? "text-sm text-texto-secundario" : "text-sm font-medium text-atencao-tinta"}>
              Soma das parcelas: <span className="whitespace-nowrap">{reaisBr(somaCent / 100)}</span> de{" "}
              <span className="whitespace-nowrap">{reaisBr(totalCent / 100)}</span>
              {confere ? ". Fecha." : totalCent > 0 ? ". Não fecha ainda." : "."}
            </p>
          </div>
        )}
      </Field>
    </FormSheet>
  );
}
