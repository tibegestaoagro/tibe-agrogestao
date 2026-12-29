"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import type { FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { EscolherFornecedor } from "../../_components/escolher-fornecedor";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "../../_components/saldo-negativo";
import { CamposDePagamento, centavos, paraIso, usePagamentoDaCompra } from "../../_components/compra-pagamento";
import { paraCampo } from "../../_components/formato";
import { TIPO_ROTULO } from "./rotulos";

/**
 * Cadastrar a máquina (com a entrada dela) e editar a ficha.
 *
 * A `operation_key` nasce ao abrir o painel e só troca depois do sucesso:
 * o segundo toque em Salvar, com sinal ruim, devolve a mesma máquina.
 */

export type LojaDaMaquina = { id: string; name: string; podePreco: boolean };

export type MaquinaParaEditar = {
  id: string;
  machine_type: string;
  brand: string;
  model: string;
  year: number | null;
  serial: string | null;
  hour_meter: number | null;
  notes: string | null;
  price: number | null;
  /** Só a máquina que já era nossa corrige a entrada pela ficha. */
  entrada: { data: string; custo: number | null } | null;
};

type Modo = "purchase" | "awaiting_invoice" | "owned";

const MODOS: { valor: Modo; rotulo: string; explicacao: string }[] = [
  { valor: "purchase", rotulo: "Comprei agora", explicacao: "Lança a compra, o estoque e o pagamento." },
  { valor: "awaiting_invoice", rotulo: "Aguardando a nota", explicacao: "A entrada vem depois, pelas Notas recebidas." },
  { valor: "owned", rotulo: "Já era nossa", explicacao: "Estava no pátio antes: só informa quanto custou." },
];

// Ordem visual, de cima para baixo.
const ORDEM = [
  "establishment_id",
  "machine_type",
  "brand",
  "model",
  "year",
  "serial",
  "hour_meter",
  "stage",
  "price",
  "notes",
  "entry_mode",
  "supplier_id",
  "purchased_at",
  "received",
  "item_total",
  "freight",
  "payment",
  "due_date",
  "down_payment",
  "installments",
  "paid_from",
  "cash_register_id",
  "entry_date",
  "entry_cost",
] as const;
type Campo = (typeof ORDEM)[number];

const ILEGIVEL = "Não consegui ler esse número.";

/** O aviso nasce abaixo da dobra do painel: rola até ele, senão só o botão muda de nome. */
function mostrarAviso(el: HTMLDivElement | null) {
  el?.scrollIntoView({ block: "nearest" });
}

export function MaquinaForm({
  lojas,
  lojaInicial = "",
  hoje,
  maquina,
  lojaDaFicha,
  podePagarNoAto = true,
}: {
  /** Na criação, as lojas em que a pessoa pode lançar compra. */
  lojas: LojaDaMaquina[];
  lojaInicial?: string;
  hoje: string;
  /** Presente: o painel edita esta ficha (a loja não muda). */
  maquina?: MaquinaParaEditar;
  lojaDaFicha?: LojaDaMaquina;
  /** Q611: falso para quem lança e não paga. */
  podePagarNoAto?: boolean;
}) {
  const router = useRouter();
  const editando = !!maquina;
  const err = useErrosDeFormulario(ORDEM, editando ? "edita-maquina" : "nova-maquina");
  const chave = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const lojaDeAbertura = () =>
    lojaInicial && lojas.some((l) => l.id === lojaInicial) ? lojaInicial : lojas.length === 1 ? lojas[0].id : "";
  const vazio = () => ({
    loja: lojaDeAbertura(),
    tipo: maquina?.machine_type ?? "",
    marca: maquina?.brand ?? "",
    modelo: maquina?.model ?? "",
    ano: maquina?.year == null ? "" : String(maquina.year),
    serie: maquina?.serial ?? "",
    horas: paraCampo(maquina?.hour_meter),
    situacao: "em_reforma",
    preco: paraCampo(maquina?.price),
    obs: maquina?.notes ?? "",
    modo: "" as Modo | "",
    recebida: true,
    dataCompra: hoje,
    valor: "",
    frete: "",
    dataEntrada: maquina?.entrada?.data ?? "",
    custoEntrada: paraCampo(maquina?.entrada?.custo),
  });
  const [v, setV] = useState(vazio);
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const [saldoNegativo, setSaldoNegativo] = useState<(SaldoNegativo & { assinatura: string }) | null>(null);

  function mudar<K extends keyof ReturnType<typeof vazio>>(campo: K, valor: ReturnType<typeof vazio>[K], erro?: Campo) {
    setV((atual) => ({ ...atual, [campo]: valor }));
    if (erro) err.limparCampo(erro);
  }

  const lojaEscolhida = editando ? lojaDaFicha : lojas.find((l) => l.id === v.loja);
  // Preço é do gestor da loja: quem não pode não vê o campo.
  const mostrarPreco = lojaEscolhida ? lojaEscolhida.podePreco : lojas.every((l) => l.podePreco);

  const compra = !editando && v.modo === "purchase";
  const valorMaquina = lerNumeroBr(v.valor);
  const valorFrete = lerNumeroBr(v.frete);
  const total =
    (valorMaquina === null || valorMaquina < 0 ? 0 : centavos(valorMaquina)) +
    (valorFrete === null || valorFrete < 0 ? 0 : centavos(valorFrete));
  const deProps = fornecedor?.kind === "propriedade";
  const pg = usePagamentoDaCompra({ aberto: open && compra, loja: v.loja, total, semPagamento: deProps, semPagarNoAto: !podePagarNoAto, err });

  function reiniciar() {
    setV(vazio());
    setFornecedor(null);
    setSaldoNegativo(null);
    pg.reiniciar();
    err.limparTudo();
  }

  /** Os dados da ficha, lidos e cobrados. */
  function lerDados(novos: Partial<Record<Campo, string>>) {
    if (!v.tipo) novos.machine_type = "Escolha o tipo da máquina.";
    if (!v.marca.trim()) novos.brand = "Informe a marca.";
    if (!v.modelo.trim()) novos.model = "Informe o modelo.";
    const ano = v.ano.trim() === "" ? null : Number(v.ano.trim());
    if (ano !== null && !Number.isInteger(ano)) novos.year = "Informe o ano com 4 números.";
    const horas = v.horas.trim() === "" ? null : lerNumeroBr(v.horas);
    if (v.horas.trim() !== "" && horas === null) novos.hour_meter = ILEGIVEL;
    const preco = v.preco.trim() === "" ? null : lerNumeroBr(v.preco);
    if (mostrarPreco && v.preco.trim() !== "" && preco === null) novos.price = ILEGIVEL;
    return {
      machine_type: v.tipo,
      brand: v.marca.trim(),
      model: v.modelo.trim(),
      year: ano,
      serial: v.serie.trim() || null,
      hour_meter: horas,
      notes: v.obs.trim() || null,
      ...(mostrarPreco ? { price: preco } : {}),
    };
  }

  function lerEntradaPropria(novos: Partial<Record<Campo, string>>) {
    const custo = lerNumeroBr(v.custoEntrada);
    if (!v.dataEntrada) novos.entry_date = "Informe a data da compra.";
    if (custo === null || custo <= 0) novos.entry_cost = "Informe quanto a máquina custou.";
    return { entry_date: v.dataEntrada, entry_cost: custo };
  }

  async function salvar(novos: Partial<Record<Campo, string>>, enviar: () => Promise<void>) {
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setLoading(true);
    await enviar();
    setLoading(false);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (maquina) {
      const dados = lerDados(novos);
      const entrada = maquina.entrada ? lerEntradaPropria(novos) : {};
      await salvar(novos, async () => {
        const res = await apiPatch(`/api/v1/emporio/used-machines/${maquina.id}`, { ...dados, ...entrada });
        if (!res.ok) {
          err.doServidor(res);
          return;
        }
        setOpen(false);
        router.refresh();
      });
      return;
    }

    if (!v.loja) novos.establishment_id = "Escolha a loja da máquina.";
    const dados = lerDados(novos);
    if (!v.modo) novos.entry_mode = "Diga como a máquina entrou.";
    const propria = v.modo === "owned" ? lerEntradaPropria(novos) : {};
    if (compra) {
      if (!fornecedor) novos.supplier_id = "Escolha o fornecedor da máquina.";
      if (!v.dataCompra) novos.purchased_at = "Informe a data da compra.";
      if (valorMaquina === null || valorMaquina < 0) novos.item_total = "Informe o valor da máquina.";
      if (v.frete.trim() !== "" && (valorFrete === null || valorFrete < 0)) novos.freight = ILEGIVEL;
      pg.validar(novos, !!novos.item_total || !!novos.freight);
    }

    await salvar(novos, async () => {
      const corpo = {
        operation_key: (chave.current ??= crypto.randomUUID()),
        establishment_id: v.loja,
        stage: v.situacao,
        ...dados,
        entry_mode: v.modo,
        ...propria,
        ...(compra
          ? {
              purchase: {
                supplier_id: fornecedor?.id ?? null,
                purchased_at: paraIso(v.dataCompra),
                received: v.recebida,
                freight: valorFrete,
                item_total: valorMaquina,
                ...(deProps ? {} : { payment: pg.corpo() }),
              },
            }
          : {}),
      };
      // A confirmação vale só para este mesmo corpo: mudou o valor ou a conta, o aviso volta a ser pedido.
      const assinatura = JSON.stringify(corpo);
      const confirmou = saldoNegativo !== null && saldoNegativo.assinatura === assinatura;
      const res = await apiPost<{ id: string }>(
        "/api/v1/emporio/used-machines",
        confirmou && corpo.purchase ? { ...corpo, purchase: { ...corpo.purchase, confirmar_saldo_negativo: true } } : corpo,
      );
      if (!res.ok) {
        const saldoDaConta = lerSaldoNegativo(res);
        if (saldoDaConta) {
          setSaldoNegativo({ ...saldoDaConta, assinatura });
          return;
        }
        setSaldoNegativo(null);
        err.doServidor(res);
        return;
      }
      chave.current = null;
      setOpen(false);
      reiniciar();
      router.push(`/emporio/maquinas-usadas/${res.data.id}`);
      router.refresh();
    });
  }

  return (
    <FormSheet
      trigger={editando ? <Button variant="outline" size="sm">Editar</Button> : <Button>Nova máquina</Button>}
      title={editando ? "Editar máquina" : "Nova máquina"}
      description={editando ? undefined : "Cada máquina tem a ficha dela, com o custo somado um a um."}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          chave.current ??= crypto.randomUUID();
          // Editar abre com o que está gravado; o cadastro novo guarda o rascunho.
          if (editando) reiniciar();
        } else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : editando ? "Salvar" : "Cadastrar máquina"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {/* `relative`: prende aqui os campos escondidos do Select e da caixa de marcar. Soltos, eles
          esticam o painel inteiro, e rolar até o fim levava o título embora. */}
      <div className="relative space-y-4">
        {!editando && (
          <Field
            label="Loja"
            required
            id={err.idDe("establishment_id")}
            error={err.erros.establishment_id}
            hint="A máquina fica nesta loja até ser vendida."
          >
            {({ id, ...aria }) => (
              <Select value={v.loja} onValueChange={(x) => mudar("loja", x, "establishment_id")}>
                <SelectTrigger id={id} {...aria}>
                  <SelectValue placeholder="Escolha" />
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
        )}

        <Field label="Tipo" required id={err.idDe("machine_type")} error={err.erros.machine_type}>
          {({ id, ...aria }) => (
            <Select value={v.tipo} onValueChange={(x) => mudar("tipo", x, "machine_type")}>
              <SelectTrigger id={id} {...aria}>
                <SelectValue placeholder="Escolha" />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TIPO_ROTULO).map(([valor, rotulo]) => (
                  <SelectItem key={valor} value={valor}>
                    {rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>

        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Marca" required id={err.idDe("brand")} error={err.erros.brand}>
            {({ id, ...aria }) => (
              <Input id={id} {...aria} value={v.marca} placeholder="Ex: Massey" onChange={(e) => mudar("marca", e.target.value, "brand")} />
            )}
          </Field>
          <Field label="Modelo" required id={err.idDe("model")} error={err.erros.model}>
            {({ id, ...aria }) => (
              <Input id={id} {...aria} value={v.modelo} placeholder="Ex: 275" onChange={(e) => mudar("modelo", e.target.value, "model")} />
            )}
          </Field>
          <Field label="Ano" id={err.idDe("year")} error={err.erros.year}>
            {({ id, ...aria }) => (
              <Input id={id} {...aria} inputMode="numeric" value={v.ano} onChange={(e) => mudar("ano", e.target.value, "year")} />
            )}
          </Field>
          <Field label="Horímetro" id={err.idDe("hour_meter")} error={err.erros.hour_meter}>
            {({ id, ...aria }) => (
              <MoneyInput
                id={id}
                {...aria}
                kind="quantidade"
                unit="horas"
                value={v.horas}
                onValueChange={(x) => mudar("horas", x, "hour_meter")}
              />
            )}
          </Field>
        </div>

        <Field label="Série ou chassi" id={err.idDe("serial")} error={err.erros.serial}>
          {({ id, ...aria }) => (
            <Input id={id} {...aria} value={v.serie} onChange={(e) => mudar("serie", e.target.value, "serial")} />
          )}
        </Field>

        {!editando && (
          <Field
            label="Situação"
            required
            id={err.idDe("stage")}
            error={err.erros.stage}
            hint="Só a máquina Disponível pode ser vendida."
          >
            {({ id, ...aria }) => (
              <Select value={v.situacao} onValueChange={(x) => mudar("situacao", x, "stage")}>
                <SelectTrigger id={id} {...aria}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="em_reforma">Em reforma</SelectItem>
                  <SelectItem value="disponivel">Disponível</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>
        )}

        {mostrarPreco && (
          <Field
            label="Preço de venda (R$)"
            id={err.idDe("price")}
            error={err.erros.price}
            hint="O mesmo que aparece no Vender. Pode ficar para depois."
          >
            {({ id, ...aria }) => (
              <MoneyInput id={id} {...aria} value={v.preco} onValueChange={(x) => mudar("preco", x, "price")} />
            )}
          </Field>
        )}

        <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes}>
          {({ id, ...aria }) => (
            <Input id={id} {...aria} value={v.obs} onChange={(e) => mudar("obs", e.target.value, "notes")} />
          )}
        </Field>

        {!editando && (
          <Field label="Como a máquina entrou" required id={err.idDe("entry_mode")} error={err.erros.entry_mode}>
            {({ id, ...aria }) => (
              <div id={id} tabIndex={-1} role="radiogroup" aria-label="Como a máquina entrou" {...aria} className="space-y-2">
                {MODOS.map((m) => (
                  <label
                    key={m.valor}
                    className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 ${
                      v.modo === m.valor ? "border-primaria bg-superficie-afundada" : "border-borda bg-superficie"
                    }`}
                  >
                    <input
                      type="radio"
                      name="entry_mode"
                      value={m.valor}
                      checked={v.modo === m.valor}
                      onChange={() => {
                        mudar("modo", m.valor, "entry_mode");
                        setSaldoNegativo(null);
                      }}
                      className="mt-1 size-4 accent-primaria"
                    />
                    <span className="text-sm">
                      <span className="block font-medium text-texto">{m.rotulo}</span>
                      <span className="block text-texto-secundario">{m.explicacao}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Field>
        )}

        {compra && (
          <>
            <Field label="Fornecedor" required id={err.idDe("supplier_id")} error={err.erros.supplier_id}>
              {(campo) => (
                <EscolherFornecedor
                  campo={campo}
                  valor={fornecedor}
                  onEscolher={(f) => {
                    setFornecedor(f);
                    err.limparCampo("supplier_id");
                    if (f?.kind === "propriedade") for (const c of ["payment", "due_date", "down_payment", "installments"] as const) err.limparCampo(c);
                  }}
                />
              )}
            </Field>

            <Field label="Data da compra" required id={err.idDe("purchased_at")} error={err.erros.purchased_at}>
              {({ id, ...aria }) => (
                <Input id={id} {...aria} type="date" value={v.dataCompra} onChange={(e) => mudar("dataCompra", e.target.value, "purchased_at")} />
              )}
            </Field>

            <Field label="Chegada" id={err.idDe("received")} error={err.erros.received}>
              {({ id, ...aria }) => (
                <label className="flex min-h-9 items-center gap-2 text-sm text-texto">
                  <input
                    id={id}
                    {...aria}
                    type="checkbox"
                    checked={v.recebida}
                    onChange={(e) => mudar("recebida", e.target.checked, "received")}
                    className="size-4 rounded border-borda-forte accent-primaria"
                  />
                  A máquina já chegou
                </label>
              )}
            </Field>

            <Field label="Valor da máquina (R$)" required id={err.idDe("item_total")} error={err.erros.item_total}>
              {({ id, ...aria }) => (
                <MoneyInput id={id} {...aria} value={v.valor} onValueChange={(x) => mudar("valor", x, "item_total")} />
              )}
            </Field>

            <Field label="Frete (R$)" id={err.idDe("freight")} error={err.erros.freight} hint="Entra no custo da máquina.">
              {({ id, ...aria }) => (
                <MoneyInput id={id} {...aria} value={v.frete} onValueChange={(x) => mudar("frete", x, "freight")} />
              )}
            </Field>

            <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-sm text-texto">
              Total da compra: <strong>{reaisBr(total / 100)}</strong>
            </p>

            <CamposDePagamento pg={pg} />
          </>
        )}

        {(editando ? !!maquina?.entrada : v.modo === "owned") && (
          <>
            <Field label="Data em que foi comprada" required id={err.idDe("entry_date")} error={err.erros.entry_date}>
              {({ id, ...aria }) => (
                <Input
                  id={id}
                  {...aria}
                  type="date"
                  max={hoje}
                  value={v.dataEntrada}
                  onChange={(e) => mudar("dataEntrada", e.target.value, "entry_date")}
                />
              )}
            </Field>

            <p className="rounded-md border border-atencao-tinta/30 bg-atencao-suave p-3 text-sm text-atencao-tinta">
              Não some reforma que já foi lançada como despesa: ela já pesou no resultado do mês dela.
            </p>

            <Field label="Quanto custou (R$)" required id={err.idDe("entry_cost")} error={err.erros.entry_cost}>
              {({ id, ...aria }) => (
                <MoneyInput id={id} {...aria} value={v.custoEntrada} onValueChange={(x) => mudar("custoEntrada", x, "entry_cost")} />
              )}
            </Field>
          </>
        )}

        {/* No fim, junto do botão: o formulário é longo e quem confirma está olhando para baixo. */}
        {saldoNegativo && (
          <div ref={mostrarAviso}>
            <AvisoDeSaldoNegativo saldo={saldoNegativo} />
          </div>
        )}
      </div>
    </FormSheet>
  );
}
