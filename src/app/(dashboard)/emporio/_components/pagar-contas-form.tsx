"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { MoneyInput, lerValorDoCampo } from "@/components/ui/money-input";
import { FormSheet } from "@/components/ui/form-sheet";
import { TETO_DE_OPCOES, filtrarOpcoes } from "@/components/ui/filtrar-opcoes";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { ultimoDiaDoPagamentoAgendado } from "@/lib/emporio/data-da-baixa";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";
import { centavosParaCampo } from "./venda-estado";
import {
  LinhaCalculado,
  cobraMenos,
  dinheiroParaQuitar,
  encargoDoTitulo,
  resolverDoTitulo,
  usePreviaDeEncargos,
  type AjusteDoTitulo,
} from "./encargos-da-baixa";

// Ordem visual. `valores` é a lista de contas com o valor de cada uma, no topo (a recusa de conta
// de fora do Empório, `entry_ids`, cai no rodapé: não é campo da tela); `from` e `paid_at` vêm da API.
// O ajuste (`discount` e os outros) é de UMA conta: com ele, o valor dela é o DINHEIRO (o servidor tira o principal).
// `origens` são as outras saídas quando o dinheiro vem de mais de um lugar.
const ORDEM = [
  "valores",
  "entry_id",
  "discount",
  "discount_reason",
  "interest",
  "fine",
  "charges_waiver_reason",
  "other_charges",
  "amount",
  "from",
  "origens",
  "cash_register_id",
  "check_ids",
  "paid_at",
] as const;
type Campo = (typeof ORDEM)[number];
type ExtraOrigem = { id: string; origem: string; valor: string };
/** O que a lista de cheques precisa de cada um: só os completos da carteira chegam aqui (a página filtra). */
export type ChequeParaRepasse = {
  id: string;
  number: string | null;
  bank: string | null;
  holder_name: string;
  amount: number;
  good_for: string | null;
  customer_name: string;
};
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const cent = (v: number) => Math.round(v * 100);
const lerCent = (bruto: string) => {
  const x = lerNumeroBr(bruto);
  return x === null ? 0 : cent(x);
};
const Dinheiro = ({ v }: { v: number }) => <span className="whitespace-nowrap">{reaisBr(v)}</span>;

export type OrigemDoDinheiro = { valor: string; rotulo: string };

/** O valor do Select ("loja:ID", "gerencia:ID" ou "conta:ID") no formato do `from` da API. */
function lugarDaOrigem(valor: string) {
  const [tipo, id] = valor.split(":");
  if (tipo === "loja") return { establishment_id: id };
  if (tipo === "gerencia") return { manager_establishment_id: id };
  return { bank_account_id: id };
}

/**
 * Paga várias contas de uma vez, saindo da gaveta de uma loja, do dinheiro com a
 * gerência dela ou de uma conta bancária (Q98, Q586). Pagar aqui tira do caixa do
 * Empório, inclusive a conta de compra (lacuna 2.26); o Financeiro só enxerga as
 * contas bancárias.
 */
export function PagarContasForm({
  contas,
  origens,
  hoje,
  aoPagar,
  caixas,
  usuarioId,
  podeGaveta = true,
  cheques = [],
  gerencias = [],
}: {
  /** As lojas de que a pessoa é gestora, com o saldo que está com a gerência. Só o pagar usa. */
  gerencias?: { lojaId: string; nome: string; saldo: number }[];
  /** Os cheques completos da carteira, para pagar uma conta com eles (repasse). Vazio: o bloco avisa e nada mais. */
  cheques?: ChequeParaRepasse[];
  /** Falso para o Financeiro: ele paga pela conta bancária, a gaveta é da loja. */
  podeGaveta?: boolean;
  caixas: CaixaDaLoja[];
  usuarioId: string;
  contas: { entry_id: string; name: string; establishment_name: string | null; open_amount: number }[];
  origens: OrigemDoDinheiro[];
  /** "AAAA-MM-DD" de hoje em Brasília, calculado no servidor. */
  hoje: string;
  aoPagar: () => void;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "pagar");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [origem, setOrigem] = useState("");
  const [data, setData] = useState(hoje);
  const [caixa, setCaixa] = useState("");
  // O que se digitou por conta; sem digitar, vale o aberto (o padrão da baixa total).
  const [digitados, setDigitados] = useState<Record<string, string>>({});
  // Uma chave por painel aberto: o clique duplo repete a chave e o servidor devolve a mesma liquidação.
  const [chave, setChave] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);
  const [comAjuste, setComAjuste] = useState(false);
  const [contaDoAjuste, setContaDoAjuste] = useState("");
  const [desconto, setDesconto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [juros, setJuros] = useState("");
  const [multa, setMulta] = useState("");
  const [outros, setOutros] = useState("");
  // Juros e multa que a pessoa mexeu: só esses vão ao servidor, o resto fica por conta do calculado.
  const [jurosTocado, setJurosTocado] = useState(false);
  const [multaTocada, setMultaTocada] = useState(false);
  const [motivoEnc, setMotivoEnc] = useState("");
  const [extras, setExtras] = useState<ExtraOrigem[]>([]);
  // Os cheques escolhidos para pagar a conta. Só valem com UMA conta marcada (o servidor recusa o lote: CHECK_SINGLE_ENTRY).
  const [marcadosDeCheque, setMarcadosDeCheque] = useState<string[]>([]);
  const podeComCheque = contas.length === 1;
  // Q622: nulo segue a recusa (ela abre o bloco, para o erro não ficar escondido); `false` é a pessoa que fechou depois dela.
  const [chequeAberto, setChequeAberto] = useState<boolean | null>(null);
  const [termoDoCheque, setTermoDoCheque] = useState("");
  const campoDeCheque = useRef<HTMLDivElement>(null);
  const blocoDeChequeAberto = podeComCheque && (chequeAberto ?? !!err.erros.check_ids);
  const idDoBotaoDeCheque = err.idDe("check_ids");
  // O Radix ouve o Escape no `document` em captura: só no `window`, um passo antes, o painel continua aberto.
  useEffect(() => {
    if (!blocoDeChequeAberto) return;
    function aoTeclar(e: KeyboardEvent) {
      if (e.key !== "Escape" || !campoDeCheque.current?.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
      setChequeAberto(false);
      document.getElementById(idDoBotaoDeCheque)?.focus();
    }
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, [blocoDeChequeAberto, idDoBotaoDeCheque]);
  // Deixou de ser UMA conta marcada: as marcas somem de verdade (senão voltariam sozinhas ao voltar a uma conta).
  if (!podeComCheque && marcadosDeCheque.length > 0) {
    setMarcadosDeCheque([]);
    setDigitados({});
  }
  const escolhidos = podeComCheque ? cheques.filter((c) => marcadosDeCheque.includes(c.id)) : [];
  const chequeCent = escolhidos.reduce((s, c) => s + cent(c.amount), 0);
  const textoDoBotaoDeCheque =
    escolhidos.length === 0
      ? `Pagar com cheque da carteira (${cheques.length})`
      : `${escolhidos.length === 1 ? "1 cheque marcado" : `${escolhidos.length} cheques marcados`}, ${reaisBr(chequeCent / 100)}`;
  // O valor entra com e sem ponto de milhar: "1.250,00" e "1250,00" acham o mesmo cheque.
  const achados = filtrarOpcoes(
    cheques.map((c) => ({
      id: c.id,
      rotulo: c.holder_name,
      busca: `${c.number ?? ""} ${c.bank ?? ""} ${reaisBr(c.amount)} ${reaisBr(c.amount).replace(/\./g, "")}`,
    })),
    termoDoCheque,
    marcadosDeCheque,
  );
  const totalDeCheques = achados.total;
  const idsVisiveis = new Set(achados.visiveis.map((o) => o.id));
  const chequesVisiveis = cheques.filter((c) => idsVisiveis.has(c.id));
  // Só a saída da gaveta de uma loja mexe em caixa; conta bancária nunca vê o campo.
  const lojaDaGaveta = origem.startsWith("loja:") ? origem.slice(5) : "";
  const abertos = abertosDaLoja(caixas, lojaDaGaveta);
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  const mostrarCaixa = lojaDaGaveta !== "" && (abertos.length !== 1 || !!err.erros.cash_register_id);
  // Gaveta, depois gerência, depois conta. A gerência fica fora de `origens`, que outros formulários também usam.
  const opcoesDeOrigem = [
    ...(podeGaveta ? origens.filter((o) => o.valor.startsWith("loja:")) : []),
    ...gerencias.map((g) => ({ valor: `gerencia:${g.lojaId}`, rotulo: `Com a gerência: ${g.nome} (${reaisBr(g.saldo)})` })),
    ...origens.filter((o) => !o.valor.startsWith("loja:")),
  ];

  // Juros e multa automáticos (C103): a prévia de cada conta na data do pagamento. Sem regra, ou na carência, é tudo nulo.
  const previas = usePreviaDeEncargos(
    contas.map((c) => c.entry_id),
    data,
    open,
  );
  const encDe = (c: { entry_id: string; open_amount: number }) => encargoDoTitulo(previas.get(c.entry_id), cent(c.open_amount));
  const alvo = contas.find((c) => c.entry_id === contaDoAjuste) ?? contas.find((c) => encDe(c) !== null) ?? contas[0] ?? null;
  const encAlvo = alvo ? encDe(alvo) : null;
  // Com uma conta só e atraso, o ajuste já abre sozinho: é onde Juros e Multa vêm preenchidos. Com várias, o servidor
  // calcula conta por conta e o ajuste continua sendo uma escolha.
  const ajusteAtivo = comAjuste || (contas.length === 1 && encAlvo !== null);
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
  const encAutomaticoCent = (c: { entry_id: string; open_amount: number }) => {
    const e = encDe(c);
    return e ? e.maximo.jurosCent + e.maximo.multaCent : 0;
  };
  // Com cheques, o valor da conta é o DINHEIRO: o que os cheques não cobrem (o servidor usa a mesma conta). Com regra
  // e atraso, o dinheiro que quita a conta inteira leva também os juros e a multa.
  const padraoCent = (c: { entry_id: string; open_amount: number }) => {
    const aberto = cent(c.open_amount);
    if (ajusteAtivo && alvo?.entry_id === c.entry_id) {
      const quita = encAlvo ? dinheiroParaQuitar(encAlvo, aberto, ajusteDoTitulo) : aberto + encargosSemRegraCent - descontoCent;
      return Math.max(0, quita - chequeCent);
    }
    return Math.max(0, aberto + encAutomaticoCent(c) - chequeCent);
  };
  const bruto = (c: { entry_id: string; open_amount: number }) => digitados[c.entry_id] ?? centavosParaCampo(padraoCent(c));
  const valorDe = (c: { entry_id: string; open_amount: number }) => lerValorDoCampo(bruto(c));
  // Soma do DINHEIRO: com ajuste, o valor da conta já é o dinheiro; sem ajuste, dinheiro e principal são o mesmo número.
  const totalCent = contas.reduce((s, c) => s + Math.round((valorDe(c) ?? 0) * 100), 0);
  const dinheiroDoAlvoCent = alvo ? Math.round((valorDe(alvo) ?? 0) * 100) : 0;
  const resolucao =
    ajusteAtivo && alvo && encAlvo ? resolverDoTitulo(encAlvo, Math.max(0, cent(alvo.open_amount) - chequeCent), dinheiroDoAlvoCent, ajusteDoTitulo) : null;
  const encargosCent = resolucao?.ajuste ? resolucao.ajuste.jurosCent + resolucao.ajuste.multaCent + resolucao.ajuste.outrosCent : encargosSemRegraCent;
  // O principal que o dinheiro quita (sem teto, para o submit conferir com a régua do servidor) e o que a conta abate
  // no total: esse principal (até o aberto) mais os cheques, que abatem direto o principal.
  const principalDoDinheiroCent = resolucao ? resolucao.principalCent : alvo ? Math.max(0, dinheiroDoAlvoCent + descontoCent - encargosCent) : 0;
  const principalDoAlvoCent = alvo ? Math.min(cent(alvo.open_amount), principalDoDinheiroCent) + chequeCent : 0;
  const extrasCent = extras.reduce((s, x) => s + lerCent(x.valor), 0);
  const cobrarMenos = cobraMenos(resolucao, ajusteDoTitulo);

  /** Mexeu no ajuste: o valor da conta volta ao padrão, que acompanha o dinheiro que a quita (aberto mais encargos menos desconto). */
  function mudouAjuste(entradas: string[] = []) {
    setDigitados((x) => {
      const novo = { ...x };
      for (const id of [alvo?.entry_id, ...entradas]) if (id) delete novo[id];
      return novo;
    });
  }

  /** Marcou ou desmarcou um cheque: o dinheiro da conta acompanha (sem ajuste, volta ao padrão; com ajuste, recalcula). */
  function alternarCheque(id: string, marcar: boolean) {
    const novos = marcar ? [...marcadosDeCheque, id] : marcadosDeCheque.filter((x) => x !== id);
    setMarcadosDeCheque(novos);
    // Marcar limpa a recusa: sem isto, o bloco aberto só por ela fecharia no clique.
    setChequeAberto(true);
    if (ajusteAtivo) mudouAjuste();
    else setDigitados({});
    setSaldoNegativo(null);
    err.limparCampo("check_ids");
    err.limparCampo("valores");
  }

  const contaDoCheque = podeComCheque ? contas[0] : null;
  const chequePassaDaConta = !!contaDoCheque && chequeCent > cent(contaDoCheque.open_amount);
  // O cheque cobre a conta inteira e não sobra dinheiro: nada sai de gaveta nem de conta (o servidor dispensa `from`).
  const soCheque =
    !!contaDoCheque && chequeCent > 0 && !chequePassaDaConta && totalCent === 0 && !ajusteAtivo;

  async function submit() {
    setChequeAberto((a) => (a === false ? null : a));
    const novos: Partial<Record<Campo, string>> = {};
    if (contas.length === 0) novos.valores = "Escolha ao menos uma conta para pagar.";
    // Cheque que passa da conta: a recusa é do `check_ids`, e o valor em dinheiro não é o problema.
    else if (!chequePassaDaConta) {
      for (const c of contas) {
        const v = valorDe(c);
        if (v === null || v < 0 || (v === 0 && !soCheque)) {
          novos.valores = `Informe quanto pagar de ${c.name}.`;
          break;
        }
        const ajustada = ajusteAtivo && alvo?.entry_id === c.entry_id;
        // Com regra e atraso, o dinheiro que quita a conta leva também os juros e a multa.
        if (!ajustada && Math.round(v * 100) + chequeCent > Math.round(c.open_amount * 100) + encAutomaticoCent(c)) {
          novos.valores = `${c.name}: o valor passa do que falta (${reaisBr((Math.round(c.open_amount * 100) + encAutomaticoCent(c)) / 100)}).`;
          break;
        }
        if (ajustada && resolucao) {
          if (resolucao.principalCent <= 0) novos.valores = `${c.name}: o valor não cobre os juros e a multa.`;
          else if (Math.round(v * 100) > resolucao.dinheiroCent) {
            novos.valores = `${c.name}: com juros, multa e desconto, o valor a pagar é no máximo ${reaisBr(resolucao.dinheiroCent / 100)}.`;
          }
          if (novos.valores) break;
        }
        // Com ajuste, o servidor confere o principal da baixa mais os cheques contra o aberto.
        if (ajustada && chequeCent > 0 && principalDoDinheiroCent + chequeCent > Math.round(c.open_amount * 100)) {
          novos.valores = `${c.name}: o dinheiro e os cheques passam do que falta (${reaisBr(c.open_amount)}).`;
          break;
        }
      }
    }
    if (ajusteAtivo && descontoCent > 0 && !motivo.trim()) {
      novos.discount_reason = "Diga o motivo do desconto.";
    }
    if (cobrarMenos && !motivoEnc.trim()) novos.charges_waiver_reason = "Diga o motivo de cobrar menos juros ou multa.";
    if (extras.length > 0 && !soCheque) {
      if (extras.some((x) => !x.origem || lerCent(x.valor) <= 0)) novos.origens = "Escolha a origem e o valor de cada saída.";
      else if (extrasCent >= totalCent) novos.origens = "As outras saídas somam o total: não sobra nada para a primeira origem.";
    }
    if (chequePassaDaConta && contaDoCheque) {
      novos.check_ids = `Os cheques somam ${reaisBr(chequeCent / 100)} e a conta tem ${reaisBr(contaDoCheque.open_amount)} em aberto: o repasse não dá troco.`;
    }
    if (!origem && !soCheque) novos.from = podeGaveta ? "Diga de onde sai o dinheiro." : "Escolha a conta de onde sai o dinheiro.";
    if (origem && !soCheque && lojaDaGaveta && abertos.length > 1 && !caixaEscolhido) novos.cash_register_id = "Escolha o caixa de onde sai o dinheiro.";
    if (!data) novos.paid_at = "Informe a data do pagamento.";
    // Q586: a gerência não fica negativa. A tela recusa antes de enviar, com a frase do servidor.
    if (!soCheque && !novos.valores && !novos.origens) {
      const saidas = [{ origem, cent: totalCent - extrasCent }, ...extras.map((x) => ({ origem: x.origem, cent: lerCent(x.valor) }))];
      for (const s of saidas) {
        const g = gerencias.find((x) => s.origem === `gerencia:${x.lojaId}`);
        if (g && s.cent > cent(g.saldo)) {
          novos[extras.length === 0 ? "from" : "origens"] =
            `Saldo insuficiente com a gerência da ${g.nome}: há ${reaisBr(g.saldo)} e as contas somam ${reaisBr(s.cent / 100)}.`;
          break;
        }
      }
    }
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const [tipo] = origem.split(":");
    const res = await apiPost<{ waiting_approval?: boolean }>("/api/v1/emporio/payables/pay", {
      entry_ids: contas.map((c) => c.entry_id),
      // Só cheque: sem `valores` o servidor paga o que os cheques cobrem, sem dinheiro e sem `from`.
      ...(soCheque
        ? {}
        : {
            valores: contas.map((c) => ({
              entry_id: c.entry_id,
              amount: valorDe(c),
              ...(ajusteAtivo && alvo?.entry_id === c.entry_id
                ? {
                    ...(descontoCent > 0 ? { discount: descontoCent / 100 } : {}),
                    ...(descontoCent > 0 && motivo.trim() ? { discount_reason: motivo.trim() } : {}),
                    // Com regra e atraso, juros e multa vão só se a pessoa os mexeu (zero incluso: é a dispensa). O que
                    // ela não tocou fica de fora e o servidor aplica o calculado: mandar zero ali seria dispensa falsa.
                    ...(encAlvo
                      ? jurosTocado
                        ? { interest: lerCent(juros) / 100 }
                        : {}
                      : lerCent(juros) > 0
                        ? { interest: lerCent(juros) / 100 }
                        : {}),
                    ...(encAlvo
                      ? multaTocada
                        ? { fine: lerCent(multa) / 100 }
                        : {}
                      : lerCent(multa) > 0
                        ? { fine: lerCent(multa) / 100 }
                        : {}),
                    ...(cobrarMenos ? { charges_waiver_reason: motivoEnc.trim() } : {}),
                    ...(lerCent(outros) > 0 ? { other_charges: lerCent(outros) / 100 } : {}),
                  }
                : {}),
            })),
          }),
      ...(escolhidos.length > 0 ? { check_ids: escolhidos.map((c) => c.id) } : {}),
      operation_key: chave,
      confirmar_saldo_negativo: saldoNegativo !== null,
      // Hoje vai sem data (o servidor usa o instante); outro dia vai ao meio-dia de Brasília, para não escorregar de dia.
      paid_at: data === hoje ? null : `${data}T12:00:00-03:00`,
      ...(soCheque
        ? {}
        : extras.length === 0
        ? { from: lugarDaOrigem(origem) }
        : {
            origens: [
              { from: lugarDaOrigem(origem), amount: (totalCent - extrasCent) / 100 },
              ...extras.map((x) => {
                const [t, i] = x.origem.split(":");
                const caixaDela = t === "loja" ? caixaInicial(abertosDaLoja(caixas, i), usuarioId) : "";
                return {
                  from: lugarDaOrigem(x.origem),
                  amount: lerCent(x.valor) / 100,
                  ...(caixaDela ? { cash_register_id: caixaDela } : {}),
                };
              }),
            ],
          }),
      // Com a gerência não há caixa: a chave nem vai.
      ...(tipo === "gerencia" ? {} : { cash_register_id: !soCheque && tipo === "loja" && caixaEscolhido ? caixaEscolhido : null }),
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        // Nada foi pago: o aviso pede a confirmação e o mesmo botão reenvia com ela.
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    if (res.data?.waiting_approval === true) {
      aviso.sucesso("Ficou esperando aprovação do Dono ou do Gerente geral.");
    } else {
      aviso.sucesso(
        escolhidos.length > 0
          ? `Conta paga com ${escolhidos.length === 1 ? "1 cheque" : `${escolhidos.length} cheques`} da carteira.`
          : contas.length === 1
            ? "Conta paga."
            : `${contas.length} contas pagas.`,
      );
    }
    setOpen(false);
    aoPagar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button disabled={contas.length === 0}>Pagar selecionadas ({contas.length})</Button>}
      title="Pagar contas"
      description="O dinheiro sai do lugar que você escolher, e o pagamento entra no caixa do Empório."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setData(hoje);
          setDigitados({});
          setChave(crypto.randomUUID());
          setSaldoNegativo(null);
          setComAjuste(false);
          setContaDoAjuste("");
          setDesconto("");
          setMotivo("");
          setJuros("");
          setMulta("");
          setOutros("");
          setJurosTocado(false);
          setMultaTocada(false);
          setMotivoEnc("");
          setExtras([]);
          setMarcadosDeCheque([]);
          setChequeAberto(null);
          setTermoDoCheque("");
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : `Pagar ${reaisBr((totalCent + chequeCent) / 100)}`}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} />}

      <Field
        label="Valor a pagar por conta"
        id={err.idDe("valores")}
        error={err.erros.valores}
        hint={
          chequeCent > 0
            ? `Os cheques escolhidos somam ${reaisBr(chequeCent / 100)}: este valor é o dinheiro que sai além deles.`
            : undefined
        }
      >
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3 text-sm focus-visible:outline-none">
            {contas.map((c) => (
              <div key={c.entry_id} className="space-y-1">
                <p className="flex justify-between gap-3 text-texto">
                  <span className="truncate">
                    {c.name}
                    {c.establishment_name ? `, ${c.establishment_name}` : ""}
                  </span>
                  <span className="shrink-0 text-texto-secundario">Falta {reaisBr(c.open_amount)}</span>
                </p>
                <MoneyInput
                  aria-label={`Valor a pagar de ${c.name}`}
                  value={bruto(c)}
                  hideEcho
                  onValueChange={(v) => {
                    setDigitados((d) => ({ ...d, [c.entry_id]: v }));
                    setSaldoNegativo(null);
                    err.limparCampo("valores");
                  }}
                />
                {encDe(c) && !(ajusteAtivo && alvo?.entry_id === c.entry_id) && (
                  <LinhaCalculado totalCent={encAutomaticoCent(c)} dias={encDe(c)!.dias} origem={encDe(c)!.origem} />
                )}
              </div>
            ))}
            <p className="flex justify-between gap-3 border-t border-borda pt-1 font-semibold text-texto">
              <span>{chequeCent > 0 ? "Total em dinheiro ou conta" : "Total"}</span>
              <span>{reaisBr(totalCent / 100)}</span>
            </p>
            {chequeCent > 0 && (
              <p className="flex justify-between gap-3 text-texto">
                <span>Total em cheque</span>
                <span>{reaisBr(chequeCent / 100)}</span>
              </p>
            )}
          </div>
        )}
      </Field>

      {!ajusteAtivo && contas.length > 0 && (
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
            Dar desconto ou lançar juros e multa
          </Button>
        </div>
      )}

      {ajusteAtivo && alvo && (
        <>
          <Field
            label="Conta que recebe o desconto ou os encargos"
            id={err.idDe("entry_id")}
            error={err.erros.entry_id}
            hint="Desconto e encargos são de uma conta. Para ajustar outra, pague em duas vezes."
          >
            {({ id, ...aria }) => (
              <Select
                value={alvo.entry_id}
                onValueChange={(v) => {
                  if (v === "") return;
                  setContaDoAjuste(v);
                  // O que se digitou de juros e multa era de outra conta.
                  setJuros("");
                  setMulta("");
                  setJurosTocado(false);
                  setMultaTocada(false);
                  mudouAjuste([v]);
                }}
              >
                <SelectTrigger id={id} {...aria}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {contas.map((c) => (
                    <SelectItem key={c.entry_id} value={c.entry_id}>
                      {c.name}, falta {reaisBr(c.open_amount)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          {(
            [
              ["Desconto (R$)", "discount", desconto, setDesconto],
              ["Juros (R$)", "interest", juros, setJuros],
              ["Multa (R$)", "fine", multa, setMulta],
              ["Outros acréscimos (R$)", "other_charges", outros, setOutros],
            ] as const
          ).map(([rotulo, nome, v, set]) => {
            // Com regra e atraso, Juros e Multa vêm com o calculado sobre o principal até a pessoa mexer.
            const calc = resolucao?.calculado ?? encAlvo?.maximo ?? { jurosCent: 0, multaCent: 0 };
            const automatico = encAlvo !== null && (nome === "interest" || nome === "fine");
            const tocado = nome === "interest" ? jurosTocado : multaTocada;
            const calculadoCent = nome === "interest" ? calc.jurosCent : calc.multaCent;
            return (
              <Field key={nome} label={rotulo} id={err.idDe(nome)} error={err.erros[nome]}>
                {({ id, ...aria }) => (
                  <MoneyInput
                    id={id}
                    {...aria}
                    value={automatico && !tocado ? centavosParaCampo(calculadoCent) : v}
                    onValueChange={(x) => {
                      set(x);
                      if (nome === "interest") setJurosTocado(true);
                      if (nome === "fine") setMultaTocada(true);
                      setSaldoNegativo(null);
                      err.limparCampo(nome);
                      err.limparCampo("charges_waiver_reason");
                      mudouAjuste();
                    }}
                  />
                )}
              </Field>
            );
          })}
          {encAlvo && (
            <LinhaCalculado
              totalCent={(resolucao?.calculado ?? encAlvo.maximo).jurosCent + (resolucao?.calculado ?? encAlvo.maximo).multaCent}
              dias={encAlvo.dias}
              origem={encAlvo.origem}
            />
          )}
          <Field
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
          </Field>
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
          <Field label="Dinheiro desta conta" id={err.idDe("amount")} error={err.erros.amount}>
            {({ id, ...aria }) => (
              <p id={id} tabIndex={-1} {...aria} className="text-sm text-texto focus-visible:outline-none">
                Dinheiro: <strong><Dinheiro v={dinheiroDoAlvoCent / 100} /></strong>. Abate <Dinheiro v={principalDoAlvoCent / 100} /> da conta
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
          </Field>
        </>
      )}

      <Field label="De onde sai o dinheiro" required={!soCheque} id={err.idDe("from")} error={err.erros.from}>
        {({ id, ...aria }) => (
          <Select
            value={origem}
            onValueChange={(v) => {
              setOrigem(v);
              setSaldoNegativo(null);
              err.limparCampo("from");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha de onde sai" />
            </SelectTrigger>
            <SelectContent>
              {opcoesDeOrigem.map((o) => (
                <SelectItem key={o.valor} value={o.valor}>
                  {o.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label="Outras saídas do dinheiro"
        id={err.idDe("origens")}
        error={err.erros.origens}
        hint={
          extras.length === 0
            ? "Se o dinheiro sai de mais de um lugar, acrescente os outros aqui."
            : `A primeira origem fica com o resto: ${reaisBr(Math.max(0, totalCent - extrasCent) / 100)}.`
        }
      >
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3 focus-visible:outline-none">
            {extras.map((x, i) => (
              <div key={x.id} className="space-y-2 rounded-md border border-borda p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-texto">Saída {i + 2}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setExtras((l) => l.filter((y) => y.id !== x.id));
                      setSaldoNegativo(null);
                      err.limparCampo("origens");
                    }}
                  >
                    Remover
                  </Button>
                </div>
                <Select
                  value={x.origem}
                  onValueChange={(v) => {
                    setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, origem: v } : y)));
                    setSaldoNegativo(null);
                    err.limparCampo("origens");
                  }}
                >
                  <SelectTrigger aria-label={`Origem da saída ${i + 2}`}>
                    <SelectValue placeholder="Escolha de onde sai" />
                  </SelectTrigger>
                  <SelectContent>
                    {opcoesDeOrigem.map((o) => (
                      <SelectItem key={o.valor} value={o.valor}>
                        {o.rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <MoneyInput
                  aria-label={`Valor da saída ${i + 2}`}
                  value={x.valor}
                  onValueChange={(v) => {
                    setExtras((l) => l.map((y) => (y.id === x.id ? { ...y, valor: v } : y)));
                    setSaldoNegativo(null);
                    err.limparCampo("origens");
                  }}
                />
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExtras((l) => [...l, { id: crypto.randomUUID(), origem: "", valor: "" }])}
            >
              Acrescentar outra saída
            </Button>
          </div>
        )}
      </Field>

      {mostrarCaixa && !soCheque && (
        <Field
          label="Caixa de onde sai o dinheiro"
          required={abertos.length > 1}
          id={err.idDe("cash_register_id")}
          error={err.erros.cash_register_id}
        >
          {({ id, ...aria }) => (
            <CaixaDaOperacao
              lojaId={lojaDaGaveta}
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

      <Field
        label="Pagar com cheques da carteira"
        id={err.idDe("check_ids")}
        error={err.erros.check_ids}
        hint={
          !podeComCheque
            ? "O repasse de cheque vale para uma conta por vez: marque só uma conta para usar cheques."
            : blocoDeChequeAberto
              ? "Cheque entregue ao fornecedor não passa por caixa nem por conta, e não pode passar do que falta. Pode somar com dinheiro."
              : undefined
        }
      >
        {({ id, ...aria }) => (
          <div ref={campoDeCheque} className="space-y-2 text-sm">
            <Button
              id={id}
              {...aria}
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 sm:min-h-0"
              // O rótulo do campo viraria o nome do botão e esconderia o resumo do leitor de tela.
              aria-label={textoDoBotaoDeCheque}
              aria-expanded={blocoDeChequeAberto}
              disabled={!podeComCheque}
              onClick={() => setChequeAberto(!blocoDeChequeAberto)}
            >
              {textoDoBotaoDeCheque}
            </Button>
            {!blocoDeChequeAberto ? null : cheques.length === 0 ? (
              <p className="text-texto-secundario">
                Nenhum cheque completo na carteira. Complete os dados em A receber, aba Cheques.
              </p>
            ) : (
              <>
                <Input
                  type="search"
                  aria-label="Pesquisar cheque"
                  placeholder="Número, emitente, banco ou valor"
                  autoComplete="off"
                  value={termoDoCheque}
                  onChange={(e) => setTermoDoCheque(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter na busca nunca envia o pagamento.
                    if (e.key === "Enter") e.preventDefault();
                  }}
                />
                {chequesVisiveis.map((c) => (
                  <label key={c.id} className="flex min-h-11 items-start gap-2 text-texto sm:min-h-0">
                    <input
                      type="checkbox"
                      checked={marcadosDeCheque.includes(c.id)}
                      onChange={(e) => alternarCheque(c.id, e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
                    />
                    <span className="flex-1">
                      {reaisBr(c.amount)}, cheque nº {c.number ?? "-"}
                      <span className="block text-xs text-texto-secundario">
                        {c.bank ?? "-"}, emitente {c.holder_name}, bom para {c.good_for ? dataBr(c.good_for) : "-"}
                      </span>
                    </span>
                  </label>
                ))}
                {totalDeCheques === 0 && <p className="text-texto-secundario">Nenhum cheque encontrado.</p>}
                {totalDeCheques > TETO_DE_OPCOES && (
                  <p className="text-xs text-texto-secundario">
                    Mostrando {TETO_DE_OPCOES} de {totalDeCheques}. Digite para achar.
                  </p>
                )}
              </>
            )}
            {/* Fora do bloco recolhível: o aviso não some com ele fechado. */}
            {chequePassaDaConta && contaDoCheque && (
              <p className="text-perigo-tinta">
                Os cheques somam {reaisBr(chequeCent / 100)} e faltam {reaisBr(contaDoCheque.open_amount)} na conta: tire um
                cheque, o repasse não dá troco.
              </p>
            )}
          </div>
        )}
      </Field>

      <Field label="Data do pagamento" required id={err.idDe("paid_at")} error={err.erros.paid_at}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={data}
            max={ultimoDiaDoPagamentoAgendado(hoje)}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("paid_at");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
