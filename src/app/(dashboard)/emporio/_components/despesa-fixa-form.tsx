"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPatch, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { paraCampo, pctBr } from "./formato";
import { ehCriterioAutomatico, type SplitKind } from "@/lib/emporio/rateio";
import { dataBr } from "@/lib/emporio/datas";
import { lerMes, vencimentosJaPassados } from "@/lib/emporio/mes";
import { RATEIO_ROTULO } from "./venda-rotulos";
import { SeletorDeCentro } from "@/components/emporio/seletor-de-centro";
import type { ClienteEscolhido } from "@/lib/emporio/cliente-escolhido";
import { EscolherCliente } from "./escolher-cliente";
import type { FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { EscolherFornecedor } from "./escolher-fornecedor";

/** O que cada critério automático usa como peso, na frase do formulário. */
const BASE_DO_CRITERIO: Record<string, string> = {
  faturamento: "faturamento do mês anterior",
  area: "área em m²",
  funcionarios: "funcionários",
};

// Ordem visual, de cima para baixo. Os nomes são os da API (`fixed-expenses`). `customer_id` só existe no recorrente a
// receber; `supplier_id` só na despesa a pagar; `other_name` serve aos dois (quem deve, quem recebe), um por vez. E
// `advance_months` só nos critérios automáticos.
const ORDEM = [
  "name",
  "kind",
  "customer_id",
  "supplier_id",
  "other_name",
  "category",
  "cost_center_id",
  "amount",
  "due_day",
  "starts_on",
  "split_kind",
  "advance_months",
  "splits",
] as const;
type Campo = (typeof ORDEM)[number];

type Devedor = "manter" | "cliente" | "outro";
type Destinatario = "manter" | "fornecedor" | "outros";

const cent = (n: number) => Math.round(Number((n * 100).toPrecision(12)));

export type DespesaFixaParaEditar = {
  id: string;
  name: string;
  category: string;
  cost_center_id: string | null;
  amount: number;
  due_day: number;
  /** "AAAA-MM-DD": o modelo que ainda não começou não tem conta neste mês. */
  starts_on: string;
  split_kind: SplitKind;
  /** C42: não muda depois de criada; aqui só se lê. */
  kind: "pagar" | "receber";
  customer_name: string | null;
  other_name: string | null;
  /** Só no a pagar: quem recebe (fornecedor ou `other_name`). Modelo antigo pode não ter nenhum. */
  supplier_id: string | null;
  supplier_name: string | null;
  /** C40: meses à frente gerados ao acessar (0 a 12). */
  advance_months: number;
  /** Nos manuais, a parte de cada loja; nos automáticos, a parte do mês (só leitura aqui). */
  splits: { establishment_id: string; value: number }[];
  /** Só nos automáticos: de onde vem o peso e os avisos de loja sem base. */
  base_label?: string | null;
  avisos?: string[];
};

/**
 * Despesa fixa mensal (OWNER e ADMIN, Q25 e Q100). O mesmo painel cria e
 * altera. Ao alterar, o rateio inteiro vai de novo, porque mudar o valor ou o
 * tipo de divisão sem o rateio novo deixaria o antigo incoerente.
 *
 * O rateio é uma linha por loja: a loja que fica em branco não entra.
 */
export function DespesaFixaForm({
  lojas,
  mesesDeInicio,
  mesAtual,
  despesa,
  podeAutomatico,
  tipoInicial = "pagar",
}: {
  /** Ao criar: o tipo com que o painel abre (o botão "Novo recorrente a receber" abre em `receber`). */
  tipoInicial?: "pagar" | "receber";
  /** Verdadeiro quando o ator vê todas as lojas: só ele pode usar os critérios automáticos (o servidor recusa aos demais). */
  podeAutomatico: boolean;
  lojas: { id: string; name: string }[];
  /** "AAAA-MM" e o nome do mês, vindos do servidor (o início não aceita data solta). */
  mesesDeInicio: { valor: string; rotulo: string }[];
  mesAtual: string;
  despesa?: DespesaFixaParaEditar;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `fixa-${despesa?.id ?? `nova-${tipoInicial}`}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  // O cliente escolhido vive à parte do `f`: carrega o cadastro inteiro e não se zera ao reabrir o painel.
  const [cliente, setCliente] = useState<ClienteEscolhido | null>(null);
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  // Só há "manter" quando o modelo a pagar já tem destinatário: o antigo sem nenhum precisa escolher um.
  const temDestinatario = !!despesa && despesa.kind === "pagar" && !!(despesa.supplier_id || despesa.other_name);

  const inicial = () => ({
    kind: (despesa?.kind ?? tipoInicial) as "pagar" | "receber",
    devedor: (despesa ? "manter" : "cliente") as Devedor,
    destinatario: (temDestinatario ? "manter" : "fornecedor") as Destinatario,
    outro: despesa?.other_name ?? "",
    antecedencia: despesa ? String(despesa.advance_months) : "0",
    nome: despesa?.name ?? "",
    // A categoria que o servidor devolve é o próprio nome quando a pessoa não escreveu uma.
    categoria: despesa && despesa.category !== despesa.name ? despesa.category : "",
    centro: despesa?.cost_center_id ?? "",
    valor: despesa ? paraCampo(despesa.amount) : "",
    dia: despesa ? String(despesa.due_day) : "",
    inicio: mesAtual,
    tipo: (despesa?.split_kind ?? "percentual") as SplitKind,
    partes: Object.fromEntries(
      lojas.map((l) => {
        const s = despesa && !ehCriterioAutomatico(despesa.split_kind) ? despesa.splits.find((x) => x.establishment_id === l.id) : undefined;
        const sozinha = !despesa && lojas.length === 1;
        return [l.id, s ? paraCampo(s.value) : sozinha ? "100" : ""];
      }),
    ) as Record<string, string>,
  });
  const [f, setF] = useState(inicial);
  const set = (parcial: Partial<ReturnType<typeof inicial>>) => setF((a) => ({ ...a, ...parcial }));

  const automatico = ehCriterioAutomatico(f.tipo);
  const receber = f.kind === "receber";
  // Quem não vê todas as lojas mantém o critério automático do modelo como está.
  const somenteLeitura = !podeAutomatico && !!despesa && ehCriterioAutomatico(despesa.split_kind);
  const valor = lerNumeroBr(f.valor);
  const preenchidas = lojas.filter((l) => f.partes[l.id]?.trim());
  const somaCent = preenchidas.reduce((t, l) => t + cent(lerNumeroBr(f.partes[l.id]) ?? 0), 0);
  const alvoCent = f.tipo === "percentual" ? 10000 : valor !== null ? cent(valor) : null;
  const faltaCent = alvoCent === null ? null : alvoCent - somaCent;
  const fmt = (c: number) => (f.tipo === "percentual" ? pctBr(c / 100) : reaisBr(c / 100));

  // O critério automático só cria do mês corrente em diante. Ao editar, só o dia novo move a conta em aberto.
  const dia = lerNumeroBr(f.dia);
  const diaValido = dia !== null && Number.isInteger(dia) && dia >= 1 && dia <= 31 && dia !== despesa?.due_day;
  const inicioDoModelo = despesa ? despesa.starts_on.slice(0, 7) : f.inicio;
  const primeiroMes = lerMes((despesa || automatico) && inicioDoModelo < mesAtual ? mesAtual : inicioDoModelo);
  const vencidas = diaValido && primeiroMes ? vencimentosJaPassados(primeiroMes, dia).map((d) => dataBr(d.toISOString())) : [];
  const mesSeguinte = mesesDeInicio.find((m) => m.valor > mesAtual)?.rotulo;

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!f.nome.trim()) novos.name = "Dê um nome à despesa.";
    if (valor === null || valor <= 0) novos.amount = "O valor da despesa deve ser maior que zero.";
    const dia = lerNumeroBr(f.dia);
    if (dia === null || !Number.isInteger(dia) || dia < 1 || dia > 31) novos.due_day = "O dia do vencimento deve ser de 1 a 31.";
    if (!despesa && !f.inicio) novos.starts_on = "Escolha o mês em que a despesa começa.";
    if (receber) {
      if (f.devedor === "cliente" && !cliente) novos.customer_id = "Escolha o cliente.";
      if (f.devedor === "outro" && !f.outro.trim()) novos.other_name = "Informe o nome de quem deve.";
      if (!f.centro) novos.cost_center_id = "Escolha o subcentro de receita.";
    } else {
      if (f.destinatario === "fornecedor" && !fornecedor) novos.supplier_id = "Escolha o fornecedor.";
      if (f.destinatario === "outros" && !f.outro.trim()) novos.other_name = "Informe o nome de quem recebe.";
    }
    const antecedencia = lerNumeroBr(f.antecedencia);
    if (automatico && (antecedencia === null || !Number.isInteger(antecedencia) || antecedencia < 0 || antecedencia > 12)) {
      novos.advance_months = "A antecedência deve ser de 0 a 12 meses.";
    }

    const splits: { establishment_id: string; value: number }[] = [];
    let partesRuins = false;
    for (const l of preenchidas) {
      const v = lerNumeroBr(f.partes[l.id]);
      if (v === null || v <= 0) partesRuins = true;
      else splits.push({ establishment_id: l.id, value: v });
    }
    if (automatico) {
      // O servidor calcula as partes quando a conta do mês nasce: não há o que conferir aqui.
    } else if (preenchidas.length === 0) novos.splits = "Escolha ao menos uma loja para a despesa.";
    else if (partesRuins) novos.splits = "A parte de cada loja deve ser um número maior que zero.";
    else if (faltaCent !== null && faltaCent !== 0) {
      novos.splits =
        f.tipo === "percentual"
          ? `Os percentuais somam ${pctBr(somaCent / 100)}: precisam fechar 100%.`
          : `As partes somam ${reaisBr(somaCent / 100)}: precisam fechar o valor da despesa (${reaisBr((alvoCent ?? 0) / 100)}).`;
    }
    if (Object.keys(novos).length > 0 || valor === null || dia === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const corpo = {
      name: f.nome.trim(),
      category: f.categoria.trim() || null,
      // Sem escolha, o servidor usa o subcentro A classificar; ao editar, só manda se mudou.
      ...(f.centro && f.centro !== (despesa?.cost_center_id ?? "") ? { cost_center_id: f.centro } : {}),
      amount: valor,
      due_day: dia,
      split_kind: f.tipo,
      splits: automatico ? [] : splits,
      // Só o critério automático usa a antecedência (os manuais geram 12 meses de uma vez).
      ...(automatico && antecedencia !== null ? { advance_months: antecedencia } : {}),
      // O tipo é escolhido na criação e não muda; o devedor só vai quando há troca (ou na criação).
      ...(receber && f.devedor === "cliente" && cliente ? { customer_id: cliente.id } : {}),
      ...(receber && f.devedor === "outro" ? { other_name: f.outro.trim() } : {}),
      // A pagar: "manter" não manda nada (o servidor guarda o destinatário do modelo); escolher manda um só dos dois.
      ...(!receber && f.destinatario === "fornecedor" && fornecedor ? { supplier_id: fornecedor.id } : {}),
      ...(!receber && f.destinatario === "outros" ? { other_name: f.outro.trim() } : {}),
    };
    const res = despesa
      ? await apiPatch(`/api/v1/emporio/fixed-expenses/${despesa.id}`, corpo)
      : await apiPost("/api/v1/emporio/fixed-expenses", { ...corpo, kind: f.kind, starts_on: `${f.inicio}-01` });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(
      despesa
        ? receber
          ? "Recorrente atualizado."
          : "Despesa atualizada."
        : receber
          ? "Recorrente a receber cadastrado."
          : "Despesa cadastrada, com os próximos 12 meses gerados.",
    );
    setOpen(false);
    if (!despesa) {
      setF(inicial());
      setCliente(null);
      setFornecedor(null);
    }
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        despesa ? (
          <Button variant="outline" size="sm">
            Editar
          </Button>
        ) : tipoInicial === "receber" ? (
          <Button variant="outline">Novo recorrente a receber</Button>
        ) : (
          <Button>Nova despesa fixa</Button>
        )
      }
      title={
        despesa
          ? receber
            ? "Editar recorrente a receber"
            : "Editar despesa fixa"
          : receber
            ? "Novo recorrente a receber"
            : "Nova despesa fixa"
      }
      description={
        despesa
          ? receber
            ? "Muda as contas a receber dos meses que faltam e ainda não têm recebimento. O que já foi recebido não muda."
            : "Muda as contas dos meses que faltam e ainda não foram pagas. O que já foi pago não muda."
          : receber
            ? "Gera uma conta a receber por loja e mês (aluguel que você cobra, por exemplo). Não gera venda."
            : "Gera a conta a pagar dos próximos 12 meses, uma por loja."
      }
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setF(inicial());
          setCliente(null);
          setFornecedor(null);
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={despesa ? "Salvar" : receber ? "Cadastrar recorrente" : "Cadastrar despesa"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Nome" required id={err.idDe("name")} error={err.erros.name} hint="Ex: Aluguel, Contador, Internet.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={f.nome}
            maxLength={80}
            onChange={(e) => {
              set({ nome: e.target.value });
              err.limparCampo("name");
            }}
          />
        )}
      </Field>

      <Field
        label="Tipo"
        id={err.idDe("kind")}
        error={err.erros.kind}
        hint={despesa ? "O tipo não muda depois de criado." : "A pagar é uma despesa; a receber é um valor que alguém paga todo mês."}
      >
        {({ id, ...aria }) =>
          despesa ? (
            <p id={id} tabIndex={-1} {...aria} className="text-sm text-texto">
              {receber ? "A receber" : "A pagar"}
            </p>
          ) : (
            <Select
              value={f.kind}
              onValueChange={(v) => {
                if (v !== "pagar" && v !== "receber") return;
                // O subcentro de uma despesa não serve para receita, e vice-versa.
                set({ kind: v, centro: "" });
                err.limparCampo("kind");
                err.limparCampo("cost_center_id");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pagar">A pagar</SelectItem>
                <SelectItem value="receber">A receber</SelectItem>
              </SelectContent>
            </Select>
          )
        }
      </Field>

      {receber && (
        <>
          <Field label="Quem vai pagar" id="fixa-devedor">
            {({ id, ...aria }) => (
              <Select
                value={f.devedor}
                onValueChange={(v) => {
                  if (v !== "manter" && v !== "cliente" && v !== "outro") return;
                  set({ devedor: v });
                  err.limparCampo("customer_id");
                  err.limparCampo("other_name");
                }}
              >
                <SelectTrigger id={id} {...aria}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {despesa && (
                    <SelectItem value="manter">
                      Manter: {despesa.customer_name ?? despesa.other_name ?? "devedor atual"}
                    </SelectItem>
                  )}
                  <SelectItem value="cliente">Cliente do Empório</SelectItem>
                  <SelectItem value="outro">Outro (nome livre)</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>

          {f.devedor === "cliente" && (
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

          {f.devedor === "outro" && (
            <Field
              label="Nome de quem deve"
              required
              id={err.idDe("other_name")}
              error={err.erros.other_name}
              hint="Quem não é cliente cadastrado. As contas aparecem em A receber, sem ficha e sem limite de crédito."
            >
              {({ id, ...aria }) => (
                <Input
                  id={id}
                  {...aria}
                  maxLength={200}
                  value={f.outro}
                  onChange={(e) => {
                    set({ outro: e.target.value });
                    err.limparCampo("other_name");
                  }}
                />
              )}
            </Field>
          )}
        </>
      )}

      {!receber && (
        <>
          <Field label="Destinatário" id="fixa-destinatario" hint="Para quem é a conta, todo mês.">
            {({ id, ...aria }) => (
              <Select
                value={f.destinatario}
                onValueChange={(v) => {
                  if (v !== "manter" && v !== "fornecedor" && v !== "outros") return;
                  set({ destinatario: v });
                  err.limparCampo("supplier_id");
                  err.limparCampo("other_name");
                }}
              >
                <SelectTrigger id={id} {...aria}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {temDestinatario && (
                    <SelectItem value="manter">
                      Manter: {despesa?.supplier_name ?? despesa?.other_name ?? "destinatário atual"}
                    </SelectItem>
                  )}
                  <SelectItem value="fornecedor">Fornecedor</SelectItem>
                  <SelectItem value="outros">Outros</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>

          {f.destinatario === "fornecedor" && (
            <Field label="Fornecedor" required id={err.idDe("supplier_id")} error={err.erros.supplier_id}>
              {(campo) => (
                <EscolherFornecedor
                  campo={campo}
                  valor={fornecedor}
                  permitirCadastro={false}
                  onEscolher={(x) => {
                    setFornecedor(x);
                    err.limparCampo("supplier_id");
                  }}
                />
              )}
            </Field>
          )}

          {f.destinatario === "outros" && (
            <Field label="Nome de quem recebe" required id={err.idDe("other_name")} error={err.erros.other_name}>
              {({ id, ...aria }) => (
                <Input
                  id={id}
                  {...aria}
                  maxLength={200}
                  value={f.outro}
                  onChange={(e) => {
                    set({ outro: e.target.value });
                    err.limparCampo("other_name");
                  }}
                />
              )}
            </Field>
          )}
        </>
      )}

      <Field label="Categoria" id={err.idDe("category")} error={err.erros.category} hint="Se ficar em branco, usa o nome.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={f.categoria}
            onChange={(e) => {
              set({ categoria: e.target.value });
              err.limparCampo("category");
            }}
          />
        )}
      </Field>

      <Field
        label={receber ? "Subcentro de receita" : "Subcentro"}
        required={receber}
        id={err.idDe("cost_center_id")}
        error={err.erros.cost_center_id}
        hint={receber ? "Onde a receita é classificada." : "Onde a despesa é classificada. Sem escolha, vai para A classificar."}
      >
        {({ id, ...aria }) => (
          <SeletorDeCentro
            key={f.kind}
            tipo={receber ? "receita" : "despesa"}
            opcional={!receber}
            value={f.centro || null}
            id={id}
            ariaProps={aria}
            onChange={(v) => {
              set({ centro: v });
              err.limparCampo("cost_center_id");
            }}
          />
        )}
      </Field>

      <Field label="Valor por mês" required id={err.idDe("amount")} error={err.erros.amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={f.valor}
            onValueChange={(v) => {
              set({ valor: v });
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <div>
        <div className="space-y-4">
          <Field
            label="Dia do vencimento"
            required
            id={err.idDe("due_day")}
            error={err.erros.due_day}
            hint="De 1 a 31. Em mês mais curto, vence no último dia."
          >
            {({ id, ...aria }) => (
              <MoneyInput
                id={id}
                {...aria}
                kind="quantidade"
                hideEcho
                value={f.dia}
                onValueChange={(v) => {
                  set({ dia: v });
                  err.limparCampo("due_day");
                }}
              />
            )}
          </Field>

          {!despesa && (
            <Field label="Começa em" required id={err.idDe("starts_on")} error={err.erros.starts_on}>
              {({ id, ...aria }) => (
                <Select
                  value={f.inicio}
                  onValueChange={(v) => {
                    set({ inicio: v });
                    err.limparCampo("starts_on");
                  }}
                >
                  <SelectTrigger id={id} {...aria}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {mesesDeInicio.map((m) => (
                      <SelectItem key={m.valor} value={m.valor}>
                        {m.rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
        </div>
        {/* Sempre no DOM: a região que já nasce com o texto não é anunciada pelo leitor de tela. */}
        <div role="status">
          {vencidas.length > 0 && (
            <p className="mt-4 rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">
              {despesa
                ? `O dia ${dia} já passou neste mês. Se nada deste mês foi pago ainda, a conta passa a constar como vencida em ${vencidas[0]}.`
                : `${
                    vencidas.length === 1
                      ? `O vencimento de ${vencidas[0]} já passou: a despesa já nasce vencida nesse mês.`
                      : `${vencidas.length} vencimentos já passaram, o primeiro em ${vencidas[0]}: a despesa já nasce vencida nesses meses.`
                  }${mesSeguinte ? ` Se não é isso que você quer, mude "Começa em" para ${mesSeguinte}.` : ""}`}
            </p>
          )}
        </div>
      </div>

      <Field
        label="Dividir entre as lojas"
        required
        id={err.idDe("split_kind")}
        error={err.erros.split_kind}
        hint={
          podeAutomatico
            ? undefined
            : "Os critérios automáticos (faturamento, área, funcionários) ficam com quem vê todas as lojas."
        }
      >
        {({ id, ...aria }) =>
          somenteLeitura ? (
            <p id={id} tabIndex={-1} {...aria} className="text-sm text-texto">
              {RATEIO_ROTULO[f.tipo]}
            </p>
          ) : (
          <Select
            value={f.tipo}
            onValueChange={(v) => {
              set({ tipo: v as SplitKind, partes: Object.fromEntries(lojas.map((l) => [l.id, ""])) });
              err.limparCampo("split_kind");
              err.limparCampo("splits");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(RATEIO_ROTULO)
                .filter(([k]) => podeAutomatico || !ehCriterioAutomatico(k))
                .map(([k, nome]) => (
                  <SelectItem key={k} value={k}>
                    {nome}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          )
        }
      </Field>

      {automatico && (
        <div className="space-y-2 text-sm text-texto-secundario">
          <p>
            Dividida entre todas as lojas ativas. Base: {BASE_DO_CRITERIO[f.tipo]} de cada loja, calculada quando a
            conta do mês nasce.
          </p>
          {despesa && despesa.split_kind === f.tipo && despesa.splits.length > 0 && (
            <div className="space-y-1">
              <p className="font-medium text-texto">
                Parte do mês{despesa.base_label ? ` (${despesa.base_label})` : ""}
              </p>
              {despesa.splits.map((s) => (
                <p key={s.establishment_id} className="flex justify-between gap-2">
                  <span className="truncate">{lojas.find((l) => l.id === s.establishment_id)?.name ?? "Loja"}</span>
                  <span className="text-texto">{reaisBr(s.value)}</span>
                </p>
              ))}
            </div>
          )}
          {despesa?.avisos?.map((a) => (
            <p key={a} role="status">
              {a}
            </p>
          ))}
        </div>
      )}

      {automatico && (
        <Field
          label="Gerar com antecedência (meses)"
          required
          id={err.idDe("advance_months")}
          error={err.erros.advance_months}
          hint="De 0 a 12. Com 0, a conta de cada mês nasce no mês. Com 3, as contas dos próximos 3 meses já aparecem e entram no Fluxo de caixa."
        >
          {({ id, ...aria }) => (
            <MoneyInput
              id={id}
              {...aria}
              kind="quantidade"
              hideEcho
              value={f.antecedencia}
              onValueChange={(v) => {
                set({ antecedencia: v });
                err.limparCampo("advance_months");
              }}
            />
          )}
        </Field>
      )}

      {!automatico && (
      <Field
        label={f.tipo === "percentual" ? "Parte de cada loja (%)" : "Parte de cada loja (R$)"}
        required
        id={err.idDe("splits")}
        error={err.erros.splits}
        hint="Deixe em branco a loja que não participa."
      >
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-2 rounded-md focus-visible:outline-none">
            {lojas.map((l) => (
              <div key={l.id} className="grid grid-cols-[1fr_8rem] items-center gap-2">
                <label htmlFor={err.idDe("splits") + "-" + l.id} className="truncate text-sm text-texto">
                  {l.name}
                </label>
                <MoneyInput
                  id={err.idDe("splits") + "-" + l.id}
                  kind="quantidade"
                  hideEcho
                  unit={f.tipo === "percentual" ? "%" : undefined}
                  inputMode="decimal"
                  placeholder={f.tipo === "percentual" ? "0" : "0,00"}
                  value={f.partes[l.id] ?? ""}
                  onValueChange={(v) => {
                    set({ partes: { ...f.partes, [l.id]: v } });
                    err.limparCampo("splits");
                  }}
                />
              </div>
            ))}
            <p
              className={`text-sm ${faltaCent === 0 ? "text-sucesso-tinta" : "text-texto-secundario"}`}
              aria-live="polite"
            >
              {faltaCent === null
                ? `Soma: ${fmt(somaCent)}. Informe o valor da despesa para conferir.`
                : faltaCent === 0
                  ? `Soma: ${fmt(somaCent)}. Fechou.`
                  : faltaCent > 0
                    ? `Soma: ${fmt(somaCent)}. Faltam ${fmt(faltaCent)} para fechar.`
                    : `Soma: ${fmt(somaCent)}. Passou ${fmt(-faltaCent)}.`}
            </p>
          </div>
        )}
      </Field>
      )}
    </FormSheet>
  );
}
