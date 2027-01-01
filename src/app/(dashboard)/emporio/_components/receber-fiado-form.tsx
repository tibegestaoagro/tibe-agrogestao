"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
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
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { JANELA_DA_BAIXA_DIAS } from "@/lib/emporio/data-da-baixa";
import { centavosParaCampo, diaDeHoje, type ContaPixDaLoja } from "./venda-estado";
import { ContaPixSelect } from "./venda-campos";
import { CamposDoCheque, chequeParaApi, chequeVazio, documentoRecusado, type ChequeDigitado } from "./cheque-campos";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";
import {
  LinhaCalculado,
  cobraMenos,
  dinheiroParaQuitar,
  encargoDoTitulo,
  resolverDoTitulo,
  usePreviaDeEncargos,
  type AjusteDoTitulo,
} from "./encargos-da-baixa";

// Ordem visual, de cima para baixo. Os nomes são os da API: `entry_id` e os seis do ajuste (`discount`,
// `discount_reason`, `interest`, `fine`, `charges_waiver_reason`, `other_charges`) são de UMA conta; `linhas` são os outros meios.
const ORDEM = [
  "customer_id",
  "entry_id",
  "discount",
  "discount_reason",
  "interest",
  "fine",
  "charges_waiver_reason",
  "other_charges",
  "amount",
  "kind",
  "check",
  "establishment_id",
  "bank_account_id",
  "linhas",
  "received_on",
  "cash_register_id",
] as const;
type Campo = (typeof ORDEM)[number];

/** Uma conta a receber do cliente: desconto e encargos são de uma conta, então o painel precisa conhecê-las. */
export type TituloDoFiado = { entry_id: string; open: number; due_date: string | null };
type Extra = { id: string; forma: "dinheiro" | "pix" | "transferencia" | "cheque"; valor: string; conta: string; cheque: ChequeDigitado };
/**
 * ⚠️ `cash_amount` (e `amount`) da resposta incluem o valor dos cheques: não é o que entrou na gaveta. O aviso
 * do recebimento é montado com as linhas daqui, que separam o cheque do dinheiro e do PIX.
 */
type RespostaDoRecebimento = {
  principal_amount?: number;
  charges_amount?: number;
  discount_amount?: number;
  check_ids?: string[];
};

const cent = (v: number) => Math.round(v * 100);
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const lerCent = (bruto: string) => {
  const x = lerNumeroBr(bruto);
  return x === null ? 0 : cent(x);
};
/** Uma conta bancária ativa da empresa da loja (`GET bank-accounts?establishment_id=`). */
type ContaDaEmpresa = { id: string; name: string; bank: string | null };
const nomeDaConta = (c: ContaDaEmpresa) => (c.bank ? `${c.name} (${c.bank})` : c.name);
const SEM_CONTA_ATIVA = "Esta empresa não tem conta bancária ativa.";
const Dinheiro = ({ v }: { v: number }) => <span className="whitespace-nowrap">{reaisBr(v)}</span>;

/**
 * Receber o fiado de um cliente. O valor pode ser parcial: o servidor abate das
 * vendas mais antigas para as mais novas. `customer_id` não é um campo que a
 * pessoa edita (o cliente é o da linha), mas entra na ordem com o nome dele,
 * para uma recusa sobre o cliente aparecer na tela em vez de sumir.
 *
 * Entrega 2b: a pessoa pode dar desconto ou cobrar juros, multa e acréscimos de UMA conta (o "Valor
 * recebido" passa a ser o DINHEIRO, e o painel mostra quanto da conta isso quita), e pode dividir o
 * recebimento em mais de um meio (dinheiro e PIX, cada um com o seu valor).
 */
export function ReceberFiadoForm({
  contatoId,
  contatoNome,
  devidoCent,
  lojas,
  caixas,
  usuarioId,
  soPix = false,
  podeMudarData = false,
  podeDarDesconto = true,
  titulos = [],
}: {
  /** Q412: só a gestão (Gestor da loja, Financeiro, Gerente geral, Dono) dá desconto. O servidor confere de novo. */
  podeDarDesconto?: boolean;
  /** As contas em aberto do cliente: sem elas não há como dar desconto nem cobrar juros. */
  titulos?: TituloDoFiado[];
  /** Q371: só o Financeiro, o Gerente geral e o Dono escolhem a data em que o PIX caiu. O servidor confere de novo. */
  podeMudarData?: boolean;
  /** O Financeiro não está na loja: recebe por PIX na conta, e o dinheiro é do caixa da loja. */
  soPix?: boolean;
  contatoId: string;
  contatoNome: string;
  devidoCent: number;
  lojas: { id: string; name: string }[];
  caixas: CaixaDaLoja[];
  usuarioId: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `fiado-${contatoId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  // Nulo: o valor é o padrão (o que falta, mais os juros e a multa calculados quando há regra). Digitado, vale o digitado.
  const [valorDigitado, setValorDigitado] = useState<string | null>(null);
  // Juros e multa que a pessoa mexeu: só esses vão ao servidor, o resto fica por conta do calculado.
  const [jurosTocado, setJurosTocado] = useState(false);
  const [multaTocada, setMultaTocada] = useState(false);
  const [motivoEnc, setMotivoEnc] = useState("");
  const [forma, setForma] = useState(soPix ? "pix" : "dinheiro");
  const [loja, setLoja] = useState(lojas.length === 1 ? lojas[0].id : "");
  const [caixa, setCaixa] = useState("");
  const [caiuEm, setCaiuEm] = useState("");
  const hoje = diaDeHoje();
  // Desconto e encargos de UMA conta: com eles, o valor recebido é o dinheiro e o servidor tira o principal.
  const [comAjuste, setComAjuste] = useState(false);
  const [tituloId, setTituloId] = useState("");
  const [desconto, setDesconto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [juros, setJuros] = useState("");
  const [multa, setMulta] = useState("");
  const [outros, setOutros] = useState("");
  // Mais de um meio: cada linha extra tem o seu meio, o seu valor e a sua conta PIX.
  const [extras, setExtras] = useState<Extra[]>([]);
  // Q677: o `idBase` do bloco cujo CPF barrou o envio. Digitar no documento desliga.
  const [chequeReprovado, setChequeReprovado] = useState<string | null>(null);
  // Os dados do cheque quando a primeira linha é cheque.
  const [chequePrincipal, setChequePrincipal] = useState<ChequeDigitado>(chequeVazio());
  // A conta do PIX (Q314): lida da loja escolhida quando a forma é PIX; vem marcada só a padrão ou a única.
  const [contaEscolhida, setContaEscolhida] = useState("");
  const [lidas, setLidas] = useState<{ lojaId: string; lista: ContaPixDaLoja[] } | null>(null);
  // C153: a transferência vai para qualquer conta ativa da empresa da loja, e a conta é sempre dita (sem padrão).
  const [contaTransf, setContaTransf] = useState("");
  const [lidasBanco, setLidasBanco] = useState<{ lojaId: string; lista: ContaDaEmpresa[] } | null>(null);
  // C26: por leitura, para o sucesso de uma não apagar a falha da outra.
  const [falhaContas, setFalhaContas] = useState({ pix: false, banco: false });
  const precisaDeContasBanco = forma === "transferencia" || extras.some((x) => x.forma === "transferencia");
  useEffect(() => {
    if (!open || !precisaDeContasBanco || !loja) return;
    let vivo = true;
    void apiGet<ContaDaEmpresa[]>(`/api/v1/emporio/bank-accounts?establishment_id=${encodeURIComponent(loja)}`).then((res) => {
      if (!vivo) return;
      setFalhaContas((f) => ({ ...f, banco: !res.ok }));
      if (res.ok) setLidasBanco({ lojaId: loja, lista: res.data });
    }).catch(() => {
      if (vivo) setFalhaContas((f) => ({ ...f, banco: true }));
    });
    return () => {
      vivo = false;
    };
  }, [open, precisaDeContasBanco, loja]);
  const contasDaEmpresa = lidasBanco && lidasBanco.lojaId === loja ? lidasBanco.lista : null;
  const contaDaTransferencia = contasDaEmpresa
    ? contasDaEmpresa.some((c) => c.id === contaTransf)
      ? contaTransf
      : contasDaEmpresa.length === 1
        ? contasDaEmpresa[0].id
        : ""
    : "";
  const precisaDeContas = forma === "pix" || extras.some((x) => x.forma === "pix");
  useEffect(() => {
    if (!open || !precisaDeContas || !loja) return;
    let vivo = true;
    void apiGet<ContaPixDaLoja[]>(`/api/v1/emporio/establishments/${encodeURIComponent(loja)}/pix-accounts`).then((res) => {
      if (!vivo) return;
      setFalhaContas((f) => ({ ...f, pix: !res.ok }));
      if (res.ok) setLidas({ lojaId: loja, lista: res.data });
    }).catch(() => {
      if (vivo) setFalhaContas((f) => ({ ...f, pix: true }));
    });
    return () => {
      vivo = false;
    };
  }, [open, precisaDeContas, loja]);
  const contas = lidas && lidas.lojaId === loja ? lidas.lista : null;
  const contaPadrao = contas
    ? ((contas.find((c) => c.is_store_default) ?? (contas.length === 1 ? contas[0] : undefined))?.id ?? "")
    : "";
  const contaDoPix = contas ? (contas.some((c) => c.id === contaEscolhida) ? contaEscolhida : contaPadrao) : "";
  // Só o dinheiro entra na gaveta; PIX nunca vê o campo do caixa.
  const abertos = abertosDaLoja(caixas, loja);
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  const temDinheiroNaGaveta = forma === "dinheiro" || extras.some((x) => x.forma === "dinheiro");
  // A data da baixa só existe para o PIX: dinheiro na gaveta é sempre de hoje.
  const mostrarData = podeMudarData && (forma === "pix" || forma === "transferencia") && !extras.some((x) => x.forma === "dinheiro");
  const mostrarCaixa =
    temDinheiroNaGaveta && loja !== "" && (abertos.length !== 1 || !!err.erros.cash_register_id);

  const ordenados = [...titulos].sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  // Juros e multa automáticos (C103): a prévia de cada conta na data da baixa. Sem regra, ou fora do atraso, tudo abaixo vale 0 ou nulo.
  const previas = usePreviaDeEncargos(
    ordenados.map((t) => t.entry_id),
    mostrarData ? caiuEm || hoje : hoje,
    open,
  );
  const encDeTitulo = (t: TituloDoFiado) => encargoDoTitulo(previas.get(t.entry_id), cent(t.open));
  const titulo =
    ordenados.find((t) => t.entry_id === tituloId) ?? ordenados.find((t) => encDeTitulo(t) !== null) ?? ordenados[0] ?? null;
  const encDoAlvo = titulo ? encDeTitulo(titulo) : null;
  // Com uma conta só e atraso, o ajuste já abre sozinho: é onde Juros e Multa vêm preenchidos. Com várias, o servidor
  // calcula conta por conta e o ajuste continua sendo uma escolha.
  const ajusteAtivo = comAjuste || (ordenados.length === 1 && encDoAlvo !== null);
  const abertoCent = titulo ? cent(titulo.open) : 0;
  const descontoCent = ajusteAtivo ? lerCent(desconto) : 0;
  const ajusteDoTitulo: AjusteDoTitulo = {
    descontoCent,
    outrosCent: ajusteAtivo ? lerCent(outros) : 0,
    jurosCent: lerCent(juros),
    multaCent: lerCent(multa),
    jurosTocado,
    multaTocada,
    motivo: motivoEnc.trim(),
  };
  const encargosSemRegraCent = ajusteAtivo ? lerCent(juros) + lerCent(multa) + lerCent(outros) : 0;
  const encargosAutomaticosCent = ordenados.reduce((s, t) => {
    const e = encDeTitulo(t);
    return s + (e ? e.maximo.jurosCent + e.maximo.multaCent : 0);
  }, 0);
  const primeiraComRegra = ordenados.map(encDeTitulo).find((e) => e !== null) ?? null;
  const valorPadraoCent = ajusteAtivo
    ? encDoAlvo
      ? dinheiroParaQuitar(encDoAlvo, abertoCent, ajusteDoTitulo)
      : Math.max(0, abertoCent + encargosSemRegraCent - descontoCent)
    : devidoCent + encargosAutomaticosCent;
  const valor = valorDigitado ?? centavosParaCampo(valorPadraoCent);
  // O cheque quita a conta como o dinheiro, mas não entra na gaveta nem na conta: soma à parte.
  const chequeCent =
    (forma === "cheque" ? lerCent(valor) : 0) + extras.filter((x) => x.forma === "cheque").reduce((s, x) => s + lerCent(x.valor), 0);
  const quitadoCent = lerCent(valor) + extras.reduce((s, x) => s + lerCent(x.valor), 0);
  const dinheiroCent = quitadoCent - chequeCent;
  const resolucao = ajusteAtivo && encDoAlvo ? resolverDoTitulo(encDoAlvo, abertoCent, quitadoCent, ajusteDoTitulo) : null;
  const encargosCent = resolucao?.ajuste
    ? resolucao.ajuste.jurosCent + resolucao.ajuste.multaCent + resolucao.ajuste.outrosCent
    : encargosSemRegraCent;
  const principalCent = resolucao
    ? resolucao.principalCent
    : ajusteAtivo
      ? Math.max(0, Math.min(abertoCent, quitadoCent + descontoCent - encargosCent))
      : quitadoCent;
  const cobrarMenos = podeDarDesconto && cobraMenos(resolucao, ajusteDoTitulo);

  /** Mexeu no ajuste: sem outros meios, o valor recebido volta ao padrão, que acompanha o dinheiro que quita a conta. */
  function mudouAjuste() {
    if (extras.length > 0) return;
    setValorDigitado(null);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const n = lerNumeroBr(valor);
    const soDesconto = ajusteAtivo && descontoCent > 0 && n === 0;
    if (n === null || (n <= 0 && !soDesconto)) novos.amount = "Informe o valor recebido, maior que zero.";
    else if (resolucao && resolucao.principalCent <= 0 && !soDesconto) novos.amount = "O valor não cobre os juros e a multa.";
    if (ajusteAtivo && !titulo) novos.entry_id = "Este cliente não tem conta em aberto para ajustar.";
    if (podeDarDesconto && ajusteAtivo && descontoCent > 0 && !motivo.trim()) novos.discount_reason = "Diga o motivo do desconto.";
    if (cobrarMenos && !motivoEnc.trim()) novos.charges_waiver_reason = "Diga o motivo de cobrar menos juros ou multa.";
    for (const x of extras) {
      const v = lerNumeroBr(x.valor);
      if (v === null || v <= 0) {
        novos.linhas = "Informe o valor de cada meio, maior que zero.";
        break;
      }
      if (x.forma === "pix" && contas && !(x.conta || contaDoPix)) {
        novos.linhas = "Escolha a conta do PIX de cada linha.";
        break;
      }
    }
    for (const x of extras) {
      if (x.forma === "transferencia" && contasDaEmpresa && (contasDaEmpresa.length === 0 || !(x.conta || contaDaTransferencia))) {
        novos.linhas = contasDaEmpresa.length === 0 ? SEM_CONTA_ATIVA : "Escolha a conta onde o dinheiro entrou em cada linha.";
        break;
      }
    }
    if (!loja) novos.establishment_id = "Escolha a loja onde o dinheiro entra.";
    else if (temDinheiroNaGaveta && abertos.length > 1 && !caixaEscolhido) novos.cash_register_id = "Escolha o caixa que recebe.";
    else if (forma === "pix" && contas && !contaDoPix) {
      novos.bank_account_id = contas.length === 0 ? "Nenhuma conta PIX liberada para esta loja." : "Escolha a conta do PIX.";
    } else if (forma === "transferencia" && contasDaEmpresa && !contaDaTransferencia) {
      novos.bank_account_id = contasDaEmpresa.length === 0 ? SEM_CONTA_ATIVA : "Escolha a conta onde o dinheiro entrou.";
    }
    if (Object.keys(novos).length > 0 || n === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    // Q677: o CPF ou CNPJ inválido aparece só embaixo do campo do cheque, nada em `check` nem em `linhas`.
    const reprovado =
      forma === "cheque" && documentoRecusado(chequePrincipal.holder_document)
        ? `fiado-${contatoId}-cheque`
        : extras
            .filter((x) => x.forma === "cheque" && documentoRecusado(x.cheque.holder_document))
            .map((x) => `fiado-${contatoId}-cheque-${x.id}`)[0];
    if (reprovado) {
      setChequeReprovado(reprovado);
      const alvo = document.getElementById(`${reprovado}-holder_document`);
      alvo?.focus({ preventScroll: true });
      alvo?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const contaDaApi = forma === "pix" && contaDoPix ? contaDoPix : null;
    const usaLinhas = extras.length > 0 || ajusteAtivo || forma === "cheque" || forma === "transferencia";
    // Com regra e atraso, juros e multa vão só se a pessoa os mexeu (zero incluso: é a dispensa). Campo que ela não
    // tocou fica de fora e o servidor aplica o calculado: mandar zero ali seria dispensa falsa.
    const jurosDaApi = encDoAlvo ? (jurosTocado ? { interest: lerCent(juros) / 100 } : {}) : lerCent(juros) > 0 ? { interest: lerCent(juros) / 100 } : {};
    const multaDaApi = encDoAlvo ? (multaTocada ? { fine: lerCent(multa) / 100 } : {}) : lerCent(multa) > 0 ? { fine: lerCent(multa) / 100 } : {};
    const ajusteDaApi =
      ajusteAtivo && titulo
        ? {
            entry_id: titulo.entry_id,
            ...(lerCent(desconto) > 0 ? { discount: lerCent(desconto) / 100 } : {}),
            ...(lerCent(desconto) > 0 && motivo.trim() ? { discount_reason: motivo.trim() } : {}),
            ...jurosDaApi,
            ...multaDaApi,
            ...(cobrarMenos ? { charges_waiver_reason: motivoEnc.trim() } : {}),
            ...(lerCent(outros) > 0 ? { other_charges: lerCent(outros) / 100 } : {}),
          }
        : {};
    const linhas = [
      {
        ...ajusteDaApi,
        method: forma,
        amount: n,
        ...(contaDaApi ? { bank_account_id: contaDaApi } : {}),
        ...(forma === "transferencia" && contaDaTransferencia ? { bank_account_id: contaDaTransferencia } : {}),
        ...(forma === "cheque" ? { check: chequeParaApi(chequePrincipal) } : {}),
      },
      ...extras.map((x) => ({
        ...(ajusteAtivo && titulo ? { entry_id: titulo.entry_id } : {}),
        method: x.forma,
        amount: (lerNumeroBr(x.valor) ?? 0),
        ...(x.forma === "pix" && (x.conta || contaDoPix) ? { bank_account_id: x.conta || contaDoPix } : {}),
        ...(x.forma === "transferencia" && (x.conta || contaDaTransferencia) ? { bank_account_id: x.conta || contaDaTransferencia } : {}),
        ...(x.forma === "cheque" ? { check: chequeParaApi(x.cheque) } : {}),
      })),
    ];
    const totalDasLinhas = linhas.reduce((s, l) => s + cent(l.amount), 0) / 100;
    const assinatura = JSON.stringify([contatoId, usaLinhas ? linhas : n, forma, loja, contaDaApi ?? contaDaTransferencia, mostrarData ? caiuEm || hoje : null]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost<RespostaDoRecebimento>("/api/v1/emporio/receivables/receive", {
      operation_key: chave.current.key,
      customer_id: contatoId,
      establishment_id: loja,
      ...(usaLinhas
        ? { linhas, amount: totalDasLinhas }
        : { amount: n, kind: forma, ...(contaDaApi ? { bank_account_id: contaDaApi } : {}) }),
      cash_register_id: temDinheiroNaGaveta && caixaEscolhido ? caixaEscolhido : null,
      ...(mostrarData ? { received_on: caiuEm || hoje } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      // Com o meio principal fora do cheque, o Field "check" não está na tela: a recusa é de uma linha extra
      // e cai em "linhas", onde sempre apareceu.
      err.doServidor(res.field === "check" && forma !== "cheque" ? { ...res, field: "linhas" } : res);
      return;
    }
    chave.current = null;
    // O recibo: o que abateu da conta, os encargos, o desconto e o dinheiro que de fato entrou.
    const r = res.data;
    const detalhe =
      r && ((r.charges_amount ?? 0) > 0 || (r.discount_amount ?? 0) > 0)
        ? ` (conta abatida ${reaisBr(r.principal_amount ?? 0)}, encargos ${reaisBr(r.charges_amount ?? 0)}, desconto ${reaisBr(r.discount_amount ?? 0)})`
        : "";
    const semChequeCent = Math.round(totalDasLinhas * 100) - chequeCent;
    const partes = [
      ...(semChequeCent > 0 || chequeCent === 0 ? [reaisBr(semChequeCent / 100)] : []),
      ...(chequeCent > 0
        ? [`${(r?.check_ids?.length ?? 1) > 1 ? "cheques" : "cheque"} de ${reaisBr(chequeCent / 100)} na carteira (só entra na conta quando compensar)`]
        : []),
    ];
    aviso.sucesso(`Recebido de ${contatoNome}: ${partes.join(" e ")}${detalhe}.`);
    setOpen(false);
    router.refresh();
  }

  const campoDoAjuste = (
    rotulo: string,
    nome: "discount" | "interest" | "fine" | "other_charges",
    v: string,
    set: (x: string) => void,
  ) => (
    <Field label={rotulo} id={err.idDe(nome)} error={err.erros[nome]}>
      {({ id, ...aria }) => (
        <MoneyInput
          id={id}
          {...aria}
          value={v}
          onValueChange={(x) => {
            set(x);
            err.limparCampo(nome);
            mudouAjuste();
          }}
        />
      )}
    </Field>
  );

  /** Juros ou multa da conta com regra: vem o calculado sobre o principal, e só a gestão muda (para os outros, travado). */
  const campoDeEncargo = (rotulo: string, nome: "interest" | "fine") => {
    const calc = resolucao?.calculado ?? encDoAlvo?.maximo ?? { jurosCent: 0, multaCent: 0 };
    const tocado = nome === "interest" ? jurosTocado : multaTocada;
    const digitado = nome === "interest" ? juros : multa;
    const calculadoCent = nome === "interest" ? calc.jurosCent : calc.multaCent;
    return (
      <Field label={rotulo} id={err.idDe(nome)} error={err.erros[nome]}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            disabled={!podeDarDesconto}
            value={tocado ? digitado : centavosParaCampo(calculadoCent)}
            onValueChange={(x) => {
              if (nome === "interest") {
                setJuros(x);
                setJurosTocado(true);
              } else {
                setMulta(x);
                setMultaTocada(true);
              }
              err.limparCampo(nome);
              err.limparCampo("charges_waiver_reason");
              mudouAjuste();
            }}
          />
        )}
      </Field>
    );
  };

  return (
    <FormSheet
      trigger={<Button size="sm">Receber</Button>}
      title="Receber fiado"
      description="O valor abate das vendas mais antigas primeiro. Pode ser parcial."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setValorDigitado(null);
          setJurosTocado(false);
          setMultaTocada(false);
          setMotivoEnc("");
          setCaiuEm("");
          setComAjuste(false);
          setTituloId("");
          setDesconto("");
          setMotivo("");
          setJuros("");
          setMulta("");
          setOutros("");
          setExtras([]);
          setContaTransf("");
          setFalhaContas({ pix: false, banco: false });
          setChequePrincipal(chequeVazio());
          setChequeReprovado(null);
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Registrar recebimento"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Cliente" id={err.idDe("customer_id")} error={err.erros.customer_id}>
        {({ id, ...aria }) => (
          <p id={id} tabIndex={-1} {...aria} className="text-base font-medium text-texto">
            {contatoNome}{" "}
            <span className="text-sm font-normal text-texto-secundario">deve {reaisBr(devidoCent / 100)}</span>
          </p>
        )}
      </Field>

      {titulos.length > 0 && !ajusteAtivo && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setComAjuste(true);
              mudouAjuste();
            }}
          >
            {podeDarDesconto ? "Dar desconto ou cobrar juros e multa" : "Cobrar juros e multa"}
          </Button>
        </div>
      )}

      {ajusteAtivo && (
        <>
          <Field
            label="Conta que recebe o desconto ou os encargos"
            id={err.idDe("entry_id")}
            error={err.erros.entry_id}
            hint="Desconto e encargos são de uma conta. Para ajustar outra, receba em duas vezes."
          >
            {({ id, ...aria }) => (
              <Select
                value={titulo?.entry_id ?? ""}
                onValueChange={(v) => {
                  if (v === "") return;
                  setTituloId(v);
                  err.limparCampo("entry_id");
                  // O que se digitou de juros e multa era de outra conta.
                  setJuros("");
                  setMulta("");
                  setJurosTocado(false);
                  setMultaTocada(false);
                  mudouAjuste();
                }}
              >
                <SelectTrigger id={id} {...aria}>
                  <SelectValue placeholder="Escolha a conta" />
                </SelectTrigger>
                <SelectContent>
                  {ordenados.map((t) => (
                    <SelectItem key={t.entry_id} value={t.entry_id}>
                      {t.due_date ? `Vence ${dataBr(t.due_date)}` : "Sem vencimento"}, falta {reaisBr(t.open)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          {podeDarDesconto && campoDoAjuste("Desconto (R$)", "discount", desconto, setDesconto)}
          {podeDarDesconto && <Field
            label="Motivo do desconto"
            id={err.idDe("discount_reason")}
            error={err.erros.discount_reason}
            hint="Obrigatório sempre que houver desconto."
          >
            {({ id, ...aria }) => (
              <Input
                id={id}
                {...aria}
                value={motivo}
                maxLength={300}
                onChange={(e) => {
                  setMotivo(e.target.value);
                  err.limparCampo("discount_reason");
                }}
              />
            )}
          </Field>}
          {encDoAlvo ? campoDeEncargo("Juros (R$)", "interest") : campoDoAjuste("Juros (R$)", "interest", juros, setJuros)}
          {encDoAlvo ? campoDeEncargo("Multa (R$)", "fine") : campoDoAjuste("Multa (R$)", "fine", multa, setMulta)}
          {encDoAlvo && (
            <LinhaCalculado
              totalCent={(resolucao?.calculado ?? encDoAlvo.maximo).jurosCent + (resolucao?.calculado ?? encDoAlvo.maximo).multaCent}
              dias={encDoAlvo.dias}
              origem={encDoAlvo.origem}
            />
          )}
          {cobrarMenos && (
            <Field
              label="Motivo para cobrar menos"
              required
              id={err.idDe("charges_waiver_reason")}
              error={err.erros.charges_waiver_reason}
              hint="Obrigatório quando os juros ou a multa ficam abaixo do calculado."
            >
              {({ id, ...aria }) => (
                <Input
                  id={id}
                  {...aria}
                  value={motivoEnc}
                  maxLength={300}
                  onChange={(e) => {
                    setMotivoEnc(e.target.value);
                    err.limparCampo("charges_waiver_reason");
                  }}
                />
              )}
            </Field>
          )}
          {campoDoAjuste("Outros acréscimos (R$)", "other_charges", outros, setOutros)}
        </>
      )}

      <Field
        label="Valor recebido (R$)"
        required
        id={err.idDe("amount")}
        error={err.erros.amount}
        hint={ajusteAtivo ? "Com desconto ou encargos, é o dinheiro que entra." : undefined}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(v) => {
              setValorDigitado(v);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <Field label="Como o cliente pagou" required id={err.idDe("kind")} error={err.erros.kind}>
        {({ id, ...aria }) => (
          <Select
            value={forma}
            onValueChange={(v) => {
              setForma(v);
              err.limparCampo("kind");
              err.limparCampo("check");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!soPix && <SelectItem value="dinheiro">Dinheiro (entra na gaveta da loja)</SelectItem>}
              <SelectItem value="pix">PIX (entra na conta PIX da loja)</SelectItem>
              <SelectItem value="transferencia">Transferência ou depósito</SelectItem>
              <SelectItem value="cheque">Cheque (fica na carteira até compensar)</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      {forma === "cheque" && (
        <Field label="Cheque" id={err.idDe("check")} error={err.erros.check}>
          {({ id, ...aria }) => (
            <CamposDoCheque
              idBase={`fiado-${contatoId}-cheque`}
              id={id}
              aria={aria}
              valor={chequePrincipal}
              forcarAvisoDoDocumento={chequeReprovado === `fiado-${contatoId}-cheque`}
              aoMudar={(campo, novo) => {
                if (campo === "holder_document") setChequeReprovado((a) => (a === `fiado-${contatoId}-cheque` ? null : a));
                setChequePrincipal((c) => ({ ...c, [campo]: novo }));
                err.limparCampo("linhas");
                err.limparCampo("check");
              }}
            />
          )}
        </Field>
      )}

      <Field label="Loja que recebe" required id={err.idDe("establishment_id")} error={err.erros.establishment_id}>
        {({ id, ...aria }) => (
          <Select
            value={loja}
            onValueChange={(v) => {
              setLoja(v);
              setContaEscolhida("");
              setContaTransf("");
              err.limparCampo("establishment_id");
              err.limparCampo("bank_account_id");
            }}
          >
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

      {forma === "pix" && loja !== "" && contas !== null && (
        <Field label="Conta do PIX" id={err.idDe("bank_account_id")} error={err.erros.bank_account_id}>
          {({ id, ...aria }) => (
            <ContaPixSelect
              id={id}
              aria={aria}
              contas={contas}
              carregadas
              valor={contaDoPix}
              aoMudar={(c) => {
                setContaEscolhida(c);
                err.limparCampo("bank_account_id");
              }}
            />
          )}
        </Field>
      )}

      {forma === "transferencia" && loja !== "" && contasDaEmpresa !== null && (
        <Field label="Conta onde entrou" required id={err.idDe("bank_account_id")} error={err.erros.bank_account_id}>
          {({ id, ...aria }) => (
            <Select
              value={contaDaTransferencia}
              onValueChange={(v) => {
                setContaTransf(v);
                err.limparCampo("bank_account_id");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue placeholder="Escolha a conta" />
              </SelectTrigger>
              <SelectContent>
                {contasDaEmpresa.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {nomeDaConta(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      {loja !== "" && ((precisaDeContas && falhaContas.pix) || (precisaDeContasBanco && falhaContas.banco)) && (
        <p role="alert" className="text-sm text-perigo-tinta">
          Não foi possível carregar as contas. Feche este painel e abra de novo.
        </p>
      )}

      <Field
        label="Outros meios"
        id={err.idDe("linhas")}
        error={err.erros.linhas}
        hint={extras.length === 0 ? "Se o cliente pagou parte em dinheiro e parte em PIX, acrescente a outra parte aqui." : undefined}
      >
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3 focus-visible:outline-none">
            {extras.map((x, i) => (
              <div key={x.id} className="space-y-2 rounded-md border border-borda p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-texto">Linha {i + 2}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setExtras((l) => l.filter((y) => y.id !== x.id));
                      err.limparCampo("linhas");
                    }}
                  >
                    Remover
                  </Button>
                </div>
                <Select
                  value={x.forma}
                  onValueChange={(v) => {
                    if (v !== "dinheiro" && v !== "pix" && v !== "transferencia" && v !== "cheque") return;
                    setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, forma: v } : y)));
                    err.limparCampo("linhas");
                  }}
                >
                  <SelectTrigger aria-label={`Meio da linha ${i + 2}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {!soPix && <SelectItem value="dinheiro">Dinheiro</SelectItem>}
                    <SelectItem value="pix">PIX</SelectItem>
                    <SelectItem value="transferencia">Transferência ou depósito</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                  </SelectContent>
                </Select>
                <MoneyInput
                  aria-label={`Valor da linha ${i + 2}`}
                  value={x.valor}
                  onValueChange={(v) => {
                    setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, valor: v } : y)));
                    err.limparCampo("linhas");
                  }}
                />
                {x.forma === "pix" && contas !== null && contas.length > 0 && (
                  <ContaPixSelect
                    contas={contas}
                    carregadas
                    valor={contas.some((c) => c.id === x.conta) ? x.conta : contaPadrao}
                    aoMudar={(c) => setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, conta: c } : y)))}
                  />
                )}
                {x.forma === "transferencia" && contasDaEmpresa !== null && contasDaEmpresa.length > 0 && (
                  <Select
                    value={contasDaEmpresa.some((c) => c.id === x.conta) ? x.conta : contaDaTransferencia}
                    onValueChange={(c) => {
                      setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, conta: c } : y)));
                      err.limparCampo("linhas");
                    }}
                  >
                    <SelectTrigger aria-label={`Conta onde entrou da linha ${i + 2}`}>
                      <SelectValue placeholder="Conta onde entrou" />
                    </SelectTrigger>
                    <SelectContent>
                      {contasDaEmpresa.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {nomeDaConta(c)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {x.forma === "transferencia" && contasDaEmpresa?.length === 0 && (
                  <p className="text-sm text-texto-secundario">{SEM_CONTA_ATIVA}</p>
                )}
                {x.forma === "cheque" && (
                  <CamposDoCheque
                    idBase={`fiado-${contatoId}-cheque-${x.id}`}
                    valor={x.cheque}
                    forcarAvisoDoDocumento={chequeReprovado === `fiado-${contatoId}-cheque-${x.id}`}
                    aoMudar={(campo, novo) => {
                      if (campo === "holder_document") setChequeReprovado((a) => (a === `fiado-${contatoId}-cheque-${x.id}` ? null : a));
                      setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, cheque: { ...y.cheque, [campo]: novo } } : y)));
                      err.limparCampo("linhas");
                      err.limparCampo("check");
                    }}
                  />
                )}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                // A primeira linha deixa de acompanhar o padrão: com outro meio, o que ela vale é decisão da pessoa.
                setValorDigitado((d) => d ?? valor);
                setExtras((l) => [...l, { id: crypto.randomUUID(), forma: soPix ? "pix" : forma === "pix" ? "dinheiro" : "pix", valor: "", conta: "", cheque: chequeVazio() }]);
              }}
            >
              Acrescentar outro meio
            </Button>
          </div>
        )}
      </Field>

      <div role="status" className="space-y-1 rounded-md bg-superficie-afundada p-3 text-sm text-texto">
        <p>
          Dinheiro: <strong><Dinheiro v={dinheiroCent / 100} /></strong>
          {extras.length > 0 ? ` (soma de ${extras.length + 1} linhas)` : ""}
        </p>
        {chequeCent > 0 && (
          <p className="text-texto-secundario">
            Cheque: <Dinheiro v={chequeCent / 100} />. Quita a dívida agora, mas só entra na conta quando compensar.
          </p>
        )}
        {!ajusteAtivo && primeiraComRegra && (
          <>
            <LinhaCalculado totalCent={encargosAutomaticosCent} dias={primeiraComRegra.dias} origem={primeiraComRegra.origem} />
            <p className="text-xs text-texto-secundario">
              Juros e multa entram sozinhos, conta por conta, e o dinheiro cobre primeiro os encargos. Para cobrar menos, use o botão de juros e multa.
            </p>
          </>
        )}
        {ajusteAtivo && (
          <p className="text-texto-secundario">
            Abate <Dinheiro v={principalCent / 100} /> da conta
            {descontoCent > 0 && (
              <>
                , desconto <Dinheiro v={descontoCent / 100} />
              </>
            )}
            {encargosCent > 0 && (
              <>
                , encargos <Dinheiro v={encargosCent / 100} />
              </>
            )}
            .
          </p>
        )}
      </div>

      {mostrarData && (
        <Field
          label="Data em que caiu"
          id={err.idDe("received_on")}
          error={err.erros.received_on}
          hint={`Para o extrato bater com o do banco. Até ${JANELA_DA_BAIXA_DIAS} dias para trás ou para frente.`}
        >
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              value={caiuEm || hoje}
              onChange={(e) => {
                setCaiuEm(e.target.value);
                err.limparCampo("received_on");
              }}
            />
          )}
        </Field>
      )}

      {mostrarCaixa && (
        <Field
          label="Caixa que recebe"
          required={abertos.length > 1}
          id={err.idDe("cash_register_id")}
          error={err.erros.cash_register_id}
        >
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
