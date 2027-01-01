"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput, lerValorDoCampo } from "@/components/ui/money-input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import type { ClienteEscolhido } from "@/lib/emporio/cliente-escolhido";
import type { FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { SeletorDeCentro } from "@/components/emporio/seletor-de-centro";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";
import { EscolherCliente } from "./escolher-cliente";
import { EscolherFornecedor } from "./escolher-fornecedor";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";
import type { OrigemDoDinheiro } from "./pagar-contas-form";

// Ordem visual, de cima para baixo. Os nomes são os da API (`POST /api/v1/emporio/direct-entries`).
const ORDEM = [
  "establishment_id",
  "nature",
  "occurred_on",
  "amount",
  "description",
  "cost_center_id",
  "customer_id",
  "supplier_id",
  "other_name",
  "place",
  "cash_register_id",
] as const;
type Campo = (typeof ORDEM)[number];

type Contraparte = "nenhum" | "cliente" | "fornecedor" | "outro";

/**
 * Lançamento direto (RF-FIN-042): entrada ou saída de dinheiro que já nasce liquidada, sem passar por A pagar
 * nem por A receber. Só o Financeiro, o Gerente geral e o Dono (o servidor confere de novo). A saída de conta
 * bancária sem saldo pede confirmação; a da gaveta sem saldo é recusada.
 */
export function LancamentoDiretoForm({
  lojas,
  origens,
  caixas,
  usuarioId,
  hoje,
  lojaInicial = "",
}: {
  lojas: { id: string; name: string }[];
  /** `loja:<id>` (gaveta) ou `conta:<id>` (conta bancária), com o saldo no rótulo. */
  origens: OrigemDoDinheiro[];
  caixas: CaixaDaLoja[];
  usuarioId: string;
  /** AAAA-MM-DD em Brasília. */
  hoje: string;
  lojaInicial?: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "direto");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const lojaPadrao = lojas.length === 1 ? lojas[0].id : lojas.some((l) => l.id === lojaInicial) ? lojaInicial : "";
  const [loja, setLoja] = useState(lojaPadrao);
  const [natureza, setNatureza] = useState<"entrada" | "saida">("saida");
  const [data, setData] = useState(hoje);
  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("");
  const [centro, setCentro] = useState("");
  // A saída exige destinatário (abre em Fornecedor); a entrada pode seguir "Sem identificação".
  const [contraparte, setContraparte] = useState<Contraparte>("fornecedor");
  const [cliente, setCliente] = useState<ClienteEscolhido | null>(null);
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const [outro, setOutro] = useState("");
  const [lugar, setLugar] = useState("");
  const [caixa, setCaixa] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);

  const entrada = natureza === "entrada";
  const gaveta = lugar.startsWith("loja:");
  const abertos = abertosDaLoja(caixas, loja);
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  // Na gaveta o dia é sempre hoje (o servidor recusa outro).
  const diaDoLancamento = gaveta ? hoje : data;

  function limpar() {
    setNatureza("saida");
    setData(hoje);
    setValor("");
    setDescricao("");
    setCentro("");
    setContraparte("fornecedor");
    setCliente(null);
    setFornecedor(null);
    setOutro("");
    setLugar("");
    setCaixa("");
    setSaldoNegativo(null);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const amount = lerValorDoCampo(valor);
    if (!loja) novos.establishment_id = "Escolha a loja.";
    if (!diaDoLancamento) novos.occurred_on = "Informe a data.";
    else if (diaDoLancamento > hoje) novos.occurred_on = "A data não pode ser no futuro.";
    if (amount === null || amount <= 0) novos.amount = "Informe um valor positivo válido.";
    if (!descricao.trim()) novos.description = "Informe a descrição.";
    if (!centro) novos.cost_center_id = entrada ? "Escolha o subcentro de receita." : "Escolha o subcentro de despesa.";
    if (contraparte === "cliente" && !cliente) novos.customer_id = "Escolha o cliente.";
    if (contraparte === "fornecedor" && !fornecedor) novos.supplier_id = "Escolha o fornecedor.";
    if (contraparte === "outro" && !outro.trim()) novos.other_name = "Informe o nome.";
    if (!lugar) novos.place = entrada ? "Diga onde o dinheiro entra." : "Diga de onde sai o dinheiro.";
    else if (gaveta && !caixaEscolhido) novos.cash_register_id = "Escolha um caixa com turno aberto nesta loja.";
    if (Object.keys(novos).length > 0 || amount === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    const [, idDoLugar] = lugar.split(":");
    const corpo = {
      nature: natureza,
      establishment_id: loja,
      occurred_on: diaDoLancamento,
      amount,
      description: descricao.trim(),
      cost_center_id: centro,
      ...(contraparte === "cliente" && cliente ? { customer_id: cliente.id } : {}),
      ...(contraparte === "fornecedor" && fornecedor ? { supplier_id: fornecedor.id } : {}),
      ...(contraparte === "outro" ? { other_name: outro.trim() } : {}),
      place: gaveta ? { cash_register_id: caixaEscolhido } : { bank_account_id: idDoLugar },
    };
    // A mesma chave vale para o mesmo conteúdo (reenviar após cair a rede não lança duas vezes); o aviso de
    // saldo reenvia o mesmo lançamento com a confirmação, então a confirmação não entra na assinatura.
    const assinatura = JSON.stringify(corpo);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setPending(true);
    const res = await apiPost("/api/v1/emporio/direct-entries", {
      operation_key: chave.current.key,
      ...corpo,
      confirmar_saldo_negativo: saldoNegativo !== null,
    });
    setPending(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        // Nada foi lançado: o aviso pede a confirmação e o mesmo botão reenvia com ela.
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    chave.current = null;
    aviso.sucesso(`${entrada ? "Entrada" : "Saída"} de ${reaisBr(amount)} lançada.`);
    setOpen(false);
    limpar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button>Lançamento direto</Button>}
      title="Lançamento direto"
      description="Registre uma entrada ou uma saída de dinheiro que já aconteceu. Ela entra liquidada: não passa por A pagar nem por A receber."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setLoja(lojaPadrao);
          setData(hoje);
        } else {
          err.limparTudo();
          setSaldoNegativo(null);
        }
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Lançar"}
      pending={pending}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} depoisDe="pagamento" />}

      <Field label="Loja" required id={err.idDe("establishment_id")} error={err.erros.establishment_id}>
        {({ id, ...aria }) => (
          <Select
            value={loja}
            onValueChange={(v) => {
              setLoja(v);
              setLugar("");
              setCaixa("");
              setSaldoNegativo(null);
              err.limparCampo("establishment_id");
              err.limparCampo("place");
              err.limparCampo("cash_register_id");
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

      <Field label="Tipo" required id={err.idDe("nature")} error={err.erros.nature}>
        {({ id, ...aria }) => (
          <Select
            value={natureza}
            onValueChange={(v) => {
              if (v !== "entrada" && v !== "saida") return;
              setNatureza(v);
              setCentro("");
              setContraparte(v === "entrada" ? "nenhum" : "fornecedor");
              setSaldoNegativo(null);
              err.limparCampo("nature");
              err.limparCampo("cost_center_id");
              err.limparCampo("customer_id");
              err.limparCampo("supplier_id");
              err.limparCampo("other_name");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="entrada">Entrada</SelectItem>
              <SelectItem value="saida">Saída</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label="Data"
        required
        id={err.idDe("occurred_on")}
        error={err.erros.occurred_on}
        hint={gaveta ? "Na gaveta o lançamento é sempre de hoje." : undefined}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            max={hoje}
            disabled={gaveta}
            value={diaDoLancamento}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("occurred_on");
            }}
          />
        )}
      </Field>

      <Field label="Valor (R$)" required id={err.idDe("amount")} error={err.erros.amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              setSaldoNegativo(null);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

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

      <Field
        label={entrada ? "Subcentro de receita" : "Subcentro de despesa"}
        required
        hint="Diz em que linha do resultado (DRE) este valor cai. Os subcentros ficam em Centros de custo."
        id={err.idDe("cost_center_id")}
        error={err.erros.cost_center_id}
      >
        {({ id, ...aria }) => (
          <SeletorDeCentro
            key={natureza}
            tipo={entrada ? "receita" : "despesa"}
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

      <Field label={entrada ? "Quem pagou" : "Para quem"} id="direto-contraparte">
        {({ id, ...aria }) => (
          <Select
            value={contraparte}
            onValueChange={(v) => {
              if (v !== "nenhum" && v !== "cliente" && v !== "fornecedor" && v !== "outro") return;
              setContraparte(v);
              err.limparCampo("customer_id");
              err.limparCampo("supplier_id");
              err.limparCampo("other_name");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {entrada && <SelectItem value="nenhum">Sem identificação</SelectItem>}
              {entrada ? <SelectItem value="cliente">Cliente do Empório</SelectItem> : <SelectItem value="fornecedor">Fornecedor</SelectItem>}
              <SelectItem value="outro">Outro (nome livre)</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      {contraparte === "cliente" && (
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
      )}

      {contraparte === "fornecedor" && (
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

      {contraparte === "outro" && (
        <Field label="Nome" required id={err.idDe("other_name")} error={err.erros.other_name}>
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

      <Field
        label={entrada ? "Onde o dinheiro entra" : "De onde sai o dinheiro"}
        required
        id={err.idDe("place")}
        error={err.erros.place}
      >
        {({ id, ...aria }) => (
          <Select
            value={lugar}
            onValueChange={(v) => {
              setLugar(v);
              setSaldoNegativo(null);
              err.limparCampo("place");
              err.limparCampo("cash_register_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a gaveta ou a conta" />
            </SelectTrigger>
            <SelectContent>
              {origens
                .filter((o) => !o.valor.startsWith("loja:") || o.valor === `loja:${loja}`)
                .map((o) => (
                  <SelectItem key={o.valor} value={o.valor}>
                    {o.rotulo}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      {gaveta && (abertos.length !== 1 || !!err.erros.cash_register_id) && (
        <Field label="Caixa" required id={err.idDe("cash_register_id")} error={err.erros.cash_register_id}>
          {({ id, ...aria }) => (
            <CaixaDaOperacao
              lojaId={loja}
              id={id}
              aria={aria}
              abertos={abertos}
              valor={caixaEscolhido}
              aoMudar={(v) => {
                setCaixa(v);
                err.limparCampo("cash_register_id");
              }}
            />
          )}
        </Field>
      )}
    </FormSheet>
  );
}
