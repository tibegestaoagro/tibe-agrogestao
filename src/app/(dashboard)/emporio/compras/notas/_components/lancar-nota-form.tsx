"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { SeletorDeCentro } from "@/components/emporio/seletor-de-centro";
import { EscolhaComBusca } from "@/components/ui/escolha-com-busca";
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import type { CaixaView } from "@/lib/actions/emporio-caixa";
import type { NotaView } from "@/lib/actions/emporio-notas";
import { CLASSES_DE_USO_E_CONSUMO, NOME_DO_CONSUMO, cabeBonificacao, cfopDeEntradaSugerido, type Destino } from "@/lib/emporio/nfe/destino";
import { calcularLancamento } from "@/lib/emporio/nfe/lancamento";
import { CaixaDaOperacao } from "../../../_components/caixa-da-operacao";
import { abertosDaLoja, caixaInicial, paraCaixasDaLoja, type CaixaDaLoja } from "../../../_components/caixas-da-loja";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "../../../_components/saldo-negativo";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "../../../_components/formato";
import {
  ROTULO_DA_ESCOLHA,
  aplicarATodos,
  destinoDaEscolha,
  destinoFixoDoDocumento,
  escolhaDoDestino,
  escolhasDoItem,
  itemDaRecusa,
  resumoDosItens,
  trocaLadoDoProduto,
  usaProduto,
  type Escolha,
  type LinhaDoItem,
} from "./nota-lancamento";
import { ProdutoRapidoForm } from "./produto-rapido-form";
import { enderecoDoCaixa } from "@/lib/emporio/dinheiro-telas";

/**
 * Lançar a nota pendente (Onda B2, §5.4): a loja, o destino de cada item, a ligação ao produto ou à folha,
 * os totais e o pagamento. Os totais usam o mesmo cálculo do servidor (`calcularLancamento`), que é puro,
 * então a tela mostra o que o servidor vai gravar. Quem manda é o servidor: toda recusa cai no campo.
 */

export type ProdutoParaNota = {
  id: string;
  name: string;
  base_unit: string;
  apresentacoes: { id: string; name: string; base_qty: number }[];
};

// Ordem visual, de cima para baixo.
const ORDEM = [
  "establishment_id",
  "purchased_at",
  "items",
  "cost_center_id",
  "payment",
  "installments",
  "paid_from",
  "cash_register_id",
] as const;
/** Os controles de cada item: a recusa aparece embaixo do controle do item certo. */
type CampoDoItem = `item-${number}-${"destino" | "classe" | "produto"}`;
type Campo = (typeof ORDEM)[number] | CampoDoItem;

type ParcelaLinha = { key: number; valor: string; vencimento: string };
type Forma = "a_vista" | "parcelas";

const BASE = "__base__";
/** Com mais itens que isto, o item já resolvido vem recolhido numa linha. */
const ITENS_SEM_RECOLHER = 4;
const ALVO = "min-h-11 sm:min-h-0";
const ORIGEM_DA_SUGESTAO: Record<string, string> = {
  correcao: "Como estava antes da correção.",
  vinculo: "Ligado como na última nota deste fornecedor.",
  ean: "Achado pelo código de barras.",
  cfop: "Destino sugerido pelo CFOP da nota.",
};

const centavosParaCampo = (c: number) => (c / 100).toFixed(2).replace(".", ",");

/** "2026-01-15" + 30 dias, em calendário (sem fuso). */
function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

function linhasIniciais(itens: NotaView["items"], fixo: boolean): Record<number, LinhaDoItem> {
  const mapa: Record<number, LinhaDoItem> = {};
  for (const i of itens) {
    const s = i.suggestion;
    // Q582: no CT-e e na NFS-e o item é sempre `despesa` sem classe ("outra_despesa"), venha o que vier.
    if (fixo) {
      mapa[i.item_number] = { escolha: "outra_despesa", classe: "", produto: "", apresentacao: BASE };
      continue;
    }
    mapa[i.item_number] = {
      escolha: escolhaDoDestino(s?.destination, s?.consumption_class, s?.asks_consumption_class),
      classe: s?.consumption_class ?? "",
      produto: s?.emporio_product_id ?? "",
      apresentacao: s?.presentation_id ?? BASE,
    };
  }
  return mapa;
}

/** Falta escolher algo neste item: ele vem aberto. */
function incompleto(l: LinhaDoItem, produtos: ProdutoParaNota[]): boolean {
  if (!l.escolha) return true;
  if (l.escolha === "uso_consumo") return !l.classe;
  return usaProduto(l.escolha) && !produtos.some((p) => p.id === l.produto);
}

export function LancarNotaForm({
  nota,
  lojas,
  produtos,
  materiais,
  categorias,
  podeCriarProduto,
  usuarioId,
  podePagarNoAto = true,
}: {
  /** Q611: falso deixa só as parcelas, sem à vista e sem origem do dinheiro. */
  podePagarNoAto?: boolean;
  nota: NotaView;
  lojas: { id: string; name: string }[];
  produtos: ProdutoParaNota[];
  /** Q714: só uso e consumo, o produto opcional da linha de despesa. */
  materiais: ProdutoParaNota[];
  categorias: { id: string; name: string }[];
  /** Quem pode lançar a nota cria o produto pela nota (Q501), Financeiro inclusive. */
  podeCriarProduto: boolean;
  usuarioId: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  // A ordem da tela: os controles dos itens ficam entre a lista e o centro de custo.
  const ordem = useMemo<Campo[]>(
    () => [
      ...ORDEM.slice(0, 3),
      ...nota.items.flatMap((i): CampoDoItem[] => [
        `item-${i.item_number}-destino`,
        `item-${i.item_number}-classe`,
        `item-${i.item_number}-produto`,
      ]),
      ...ORDEM.slice(3),
    ],
    [nota.items],
  );
  const err = useErrosDeFormulario<Campo>(ordem, "lancar-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const contador = useRef(1000);
  const proximo = () => {
    contador.current += 1;
    return contador.current;
  };

  const opcoesDeProduto = useMemo(() => produtos.map((p) => ({ id: p.id, rotulo: p.name })), [produtos]);
  const opcoesDeMaterial = useMemo(() => materiais.map((p) => ({ id: p.id, rotulo: p.name })), [materiais]);
  const listaDaEscolha = (escolha: Escolha | "") => (escolha === "uso_consumo" ? materiais : produtos);
  /** Vai no corpo e entra no estoque: obrigatório na compra, opcional no Uso e consumo (Q714). */
  const levaProduto = (l: LinhaDoItem) => usaProduto(l.escolha) || (l.escolha === "uso_consumo" && !!l.produto);

  // O dia da emissão em Brasília: uma nota emitida depois das 21h cai no dia seguinte em UTC.
  const dataDaNota = diaIsoEmBrasilia(new Date(nota.issued_at));
  const centroSugerido = nota.items.find((i) => i.suggestion?.cost_center_id)?.suggestion?.cost_center_id ?? "";
  // Q518: a nota reconhecida pelo CNPJ da loja já chega com ela escolhida (se a pessoa ainda a enxerga); dá para trocar.
  const [loja, setLoja] = useState(
    lojas.length === 1 ? lojas[0].id : lojas.find((l) => l.id === nota.suggested_establishment_id)?.id ?? "",
  );
  const [data, setData] = useState(dataDaNota);
  const [recebida, setRecebida] = useState(true);
  const destinoFixo = destinoFixoDoDocumento(nota.document_kind);
  const [linhas, setLinhas] = useState<Record<number, LinhaDoItem>>(() => linhasIniciais(nota.items, !!destinoFixo));
  const recolhe = nota.items.length > ITENS_SEM_RECOLHER;
  // Decidido ao montar: o item não se fecha sozinho enquanto a pessoa o preenche.
  const [itensAbertos, setItensAbertos] = useState<Set<number>>(() => {
    const iniciais = linhasIniciais(nota.items, !!destinoFixo);
    return new Set(
      nota.items.filter((i) => i.suggestion?.warning || incompleto(iniciais[i.item_number], produtos)).map((i) => i.item_number),
    );
  });
  const abrirItens = (numeros: number[]) => setItensAbertos((atuais) => new Set([...atuais, ...numeros]));
  const [centro, setCentro] = useState(centroSugerido);
  const [forma, setForma] = useState<Forma>(!podePagarNoAto || nota.installments.length > 0 ? "parcelas" : "a_vista");
  // Nulo: as parcelas ainda são as da nota (ou uma de 30 dias, que acompanha o total a pagar).
  const [parcelasEditadas, setParcelasEditadas] = useState<ParcelaLinha[] | null>(null);
  const [lugar, setLugar] = useState("");
  const [caixa, setCaixa] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<(SaldoNegativo & { assinatura: string }) | null>(null);
  const [dinheiroDaCasa, setDinheiroDaCasa] = useState<{
    contas: { id: string; nome: string; saldo: number }[];
    caixas: CaixaDaLoja[];
  } | null>(null);

  useEffect(() => {
    if (!open || !podePagarNoAto) return;
    let vivo = true;
    apiGet<CaixaView>("/api/v1/emporio/cash").then((res) => {
      if (!vivo || !res.ok) return;
      setDinheiroDaCasa({
        contas: res.data.accounts.map((a) => ({ id: a.bank_account_id, nome: a.name, saldo: a.balance })),
        caixas: paraCaixasDaLoja(res.data.drawers.flatMap((d) => d.registers)),
      });
    });
    return () => {
      vivo = false;
    };
  }, [open, podePagarNoAto]);

  // Q603: os itens em que há motivo para Bonificação.
  const comBonificacao = new Set(
    nota.items
      .filter((i) =>
        cabeBonificacao({
          cfop: i.cfop,
          in_total: i.in_total,
          sugerido: i.suggestion?.destination ?? null,
          gravado: i.chosen?.destination ?? null,
        }),
      )
      .map((i) => i.item_number),
  );

  const todosComDestino = nota.items.every((i) => linhas[i.item_number]?.escolha);
  const calc = todosComDestino
    ? calcularLancamento(
        { total_invoice: nota.total_invoice, items: nota.items },
        new Map<number, Destino>(
          nota.items.map((i) => {
            const l = linhas[i.item_number];
            return [i.item_number, destinoDaEscolha(l.escolha as Escolha, l.classe).destination];
          }),
        ),
      )
    : null;
  const aPagar = calc?.a_pagar_cent ?? 0;
  const temDespesa = nota.items.some((i) => ["uso_consumo", "servico", "outra_despesa"].includes(linhas[i.item_number]?.escolha));
  const temCompra = nota.items.some((i) => usaProduto(linhas[i.item_number]?.escolha ?? ""));
  const resumo = resumoDosItens(
    nota.items.map((i) => ({
      escolha: linhas[i.item_number].escolha,
      valorCent: calc?.itens.find((c) => c.item_number === i.item_number)?.valor_cent,
    })),
    (c) => reaisBr(c / 100),
    nota.document_kind,
  );

  const parcelasPadrao: ParcelaLinha[] =
    nota.installments.length > 0
      ? nota.installments.map((p, idx) => ({ key: idx + 1, valor: centavosParaCampo(Math.round(p.amount * 100)), vencimento: p.due_date.slice(0, 10) }))
      : [{ key: 1, valor: centavosParaCampo(aPagar), vencimento: somarDias(data || dataDaNota, 30) }];
  const parcelas = parcelasEditadas ?? parcelasPadrao;
  const somaParcelas = parcelas.reduce((s, p) => {
    const v = lerNumeroBr(p.valor);
    return s + (v === null || v <= 0 ? 0 : Math.round(v * 100));
  }, 0);
  const falta = aPagar - somaParcelas;

  const pagaNaHora = aPagar > 0 && forma === "a_vista";
  const abertos = lugar === "gaveta" ? abertosDaLoja(dinheiroDaCasa?.caixas ?? [], loja) : [];
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  const mostrarCaixa = lugar === "gaveta" && (abertos.length !== 1 || !!err.erros.cash_register_id);

  function limparItem(numero: number) {
    err.limparCampo(`item-${numero}-destino`);
    err.limparCampo(`item-${numero}-classe`);
    err.limparCampo(`item-${numero}-produto`);
  }

  function mudarLinha(numero: number, parte: Partial<LinhaDoItem>) {
    setLinhas((l) => ({ ...l, [numero]: { ...l[numero], ...parte } }));
    abrirItens([numero]);
    limparItem(numero);
    err.limparCampo("items");
    err.limparCampo("installments");
  }

  function repetirEmTodos(numero: number) {
    const foraDoTotal = new Set(nota.items.filter((i) => !i.in_total).map((i) => i.item_number));
    const novas = aplicarATodos(linhas, numero, foraDoTotal, comBonificacao);
    for (const i of nota.items) {
      const n = i.item_number;
      if (trocaLadoDoProduto(linhas[n].escolha, novas[n].escolha)) novas[n] = { ...novas[n], produto: "", apresentacao: BASE };
    }
    setLinhas(novas);
    setItensAbertos(new Set([numero, ...nota.items.filter((i) => incompleto(novas[i.item_number], produtos)).map((i) => i.item_number)]));
    nota.items.forEach((i) => limparItem(i.item_number));
    err.limparCampo("items");
    err.limparCampo("installments");
    const comEla = nota.items.filter((i) => novas[i.item_number]?.escolha === "bonificacao").length;
    aviso.sucesso(
      linhas[numero].escolha === "bonificacao" && comEla < nota.items.length
        ? `Bonificação só vale nos itens com motivo: ${comEla} de ${nota.items.length} ficaram com ela.`
        : `Destino aplicado aos ${nota.items.length} itens.`,
    );
  }

  function mudarParcela(key: number, parte: Partial<ParcelaLinha>) {
    setParcelasEditadas(parcelas.map((p) => (p.key === key ? { ...p, ...parte } : p)));
    err.limparCampo("installments");
  }

  /** A quantidade na unidade-base do item, ou nulo enquanto não há produto. */
  function quantidadeNaBase(numero: number): { qtd: number; produto: ProdutoParaNota } | null {
    const l = linhas[numero];
    const produto = l && listaDaEscolha(l.escolha).find((p) => p.id === l.produto);
    const item = nota.items.find((i) => i.item_number === numero);
    if (!produto || !item) return null;
    const emb = l.apresentacao === BASE ? undefined : produto.apresentacoes.find((a) => a.id === l.apresentacao);
    return { qtd: Math.round(item.quantity * (emb ? emb.base_qty : 1) * 1000) / 1000, produto };
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!loja) novos.establishment_id = "Escolha a loja que recebeu a nota.";
    if (!data) novos.purchased_at = "Informe a data da compra.";

    const comRecusa: number[] = [];
    for (const i of nota.items) {
      const l = linhas[i.item_number];
      let campo: CampoDoItem | null = null;
      let mensagem = "";
      if (!l.escolha) {
        campo = `item-${i.item_number}-destino`;
        mensagem = `Escolha o destino do item ${i.item_number} (${i.description}).`;
      } else if (l.escolha === "uso_consumo" && !l.classe) {
        campo = `item-${i.item_number}-classe`;
        mensagem = `Diga se o item ${i.item_number} é Tributado ou ST.`;
      } else if (usaProduto(l.escolha) || l.escolha === "uso_consumo") {
        const q = quantidadeNaBase(i.item_number);
        if (!l.produto && usaProduto(l.escolha)) {
          campo = `item-${i.item_number}-produto`;
          mensagem = `Ligue o item ${i.item_number} (${i.description}) a um produto.`;
        } else if (q && q.produto.base_unit === "unidade" && !Number.isInteger(q.qtd)) {
          campo = `item-${i.item_number}-produto`;
          mensagem = `O item ${i.item_number} dá ${numeroBr(q.qtd)} na unidade-base, e o ${l.escolha === "uso_consumo" ? "material" : "produto"} só aceita quantidade inteira. Escolha outra embalagem.`;
        }
      }
      if (campo) {
        novos[campo] = mensagem;
        comRecusa.push(i.item_number);
      }
    }
    // Campo que some da tela não é cobrado: o centro só existe com despesa.
    if (temDespesa && !centro) novos.cost_center_id = "Escolha o centro de custo da despesa.";

    if (aPagar > 0 && forma === "parcelas") {
      const incompleta = parcelas.some((p) => {
        const v = lerNumeroBr(p.valor);
        return v === null || v <= 0 || !p.vencimento;
      });
      if (parcelas.length === 0) novos.installments = "Informe as parcelas.";
      else if (incompleta) novos.installments = "Cada parcela precisa de valor maior que zero e vencimento.";
      else if (comRecusa.length === 0 && falta !== 0) {
        novos.installments = `As parcelas somam ${reaisBr(somaParcelas / 100)} e a nota tem ${reaisBr(aPagar / 100)} a pagar.`;
      }
    }
    if (pagaNaHora && !lugar) novos.paid_from = "Diga de onde saiu o dinheiro: a gaveta da loja ou uma conta.";
    if (pagaNaHora && lugar === "gaveta" && abertos.length > 1 && !caixaEscolhido) {
      novos.cash_register_id = "Escolha o caixa de onde saiu o dinheiro.";
    }

    if (Object.keys(novos).length > 0) {
      abrirItens(comRecusa);
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const corpo = {
      establishment_id: loja,
      purchased_at: data,
      received: recebida,
      items: nota.items.map((i) => {
        const l = linhas[i.item_number];
        const comProduto = levaProduto(l);
        return {
          item_number: i.item_number,
          ...destinoDaEscolha(l.escolha as Escolha, l.classe),
          emporio_product_id: comProduto ? l.produto : null,
          presentation_id: !comProduto || l.apresentacao === BASE ? null : l.apresentacao,
        };
      }),
      cost_center_id: temDespesa ? centro : null,
      ...(aPagar > 0
        ? {
            payment:
              forma === "a_vista"
                ? {
                    kind: "a_vista",
                    paid_from:
                      lugar === "gaveta"
                        ? { establishment_id: loja, cash_register_id: caixaEscolhido || null }
                        : { bank_account_id: lugar.slice("conta:".length) },
                  }
                : {
                    kind: "parcelas",
                    installments: parcelas.map((p) => ({ due_date: p.vencimento, amount: lerNumeroBr(p.valor) as number })),
                  },
          }
        : {}),
    };
    // A confirmação vale só para este mesmo corpo: mudou o valor, a conta ou a loja, o aviso volta a ser pedido.
    const assinatura = JSON.stringify(corpo);
    const confirmou = saldoNegativo !== null && saldoNegativo.assinatura === assinatura;
    const res = await apiPost(`/api/v1/emporio/received-invoices/${nota.id}/launch`, {
      ...corpo,
      ...(confirmou ? { confirmar_saldo_negativo: true } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      const saldoDaConta = lerSaldoNegativo(res);
      if (saldoDaConta) {
        // Nada foi gravado: o aviso pede a confirmação e o mesmo botão reenvia com ela.
        setSaldoNegativo({ ...saldoDaConta, assinatura });
        return;
      }
      setSaldoNegativo(null);
      // A recusa que fala de um item abre o item e cai embaixo do controle dele.
      const numero = itemDaRecusa(res.field, res.message, nota.items.map((i) => i.item_number));
      if (numero !== null) {
        const l = linhas[numero];
        const controle = res.field?.endsWith(".destination")
          ? "destino"
          : res.field?.endsWith(".consumption_class")
            ? "classe"
            : res.field?.endsWith(".emporio_product_id") || levaProduto(l)
              ? "produto"
              : l.escolha === "uso_consumo" ? "classe" : "destino";
        abrirItens([numero]);
        err.setGlobal(null);
        err.reprovar({ [`item-${numero}-${controle}`]: res.message } as Partial<Record<Campo, string>>);
        return;
      }
      // A recusa do Zod chega com o caminho inteiro ("payment.kind"): o campo da tela é o primeiro trecho.
      err.doServidor({ ...res, field: res.field?.split(".")[0] });
      return;
    }
    setSaldoNegativo(null);
    aviso.sucesso("Nota lançada.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button size="sm">Lançar</Button>}
      title={{ nfe: "Lançar a NF", cte: "Lançar o CT-e", nfse: "Lançar a NFS-e" }[nota.document_kind] + ` ${nota.number}`}
      description="Confira o destino de cada item e o pagamento. A compra e as contas nascem juntas, ou nada nasce."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        // Depois de uma falha o rascunho fica, para a pessoa corrigir e reenviar.
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Lançar nota"}
      submitPendingLabel="Lançando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} />}

      {(lojas.length > 1 || err.erros.establishment_id) && (
        <Field label="Loja" required id={err.idDe("establishment_id")} error={err.erros.establishment_id}>
          {({ id, ...aria }) => (
            <Select
              value={loja}
              onValueChange={(v) => {
                setLoja(v);
                setCaixa("");
                err.limparCampo("establishment_id");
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
      )}

      <Field
        label="Data da compra"
        required
        id={err.idDe("purchased_at")}
        error={err.erros.purchased_at}
        hint={podePagarNoAto ? "Começa na data de emissão da nota. É a data do pagamento à vista e do estoque." : "Começa na data de emissão da nota. É a data do estoque."}
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={data}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("purchased_at");
            }}
          />
        )}
      </Field>

      {temCompra && (
        <label className="flex items-center gap-2 text-sm text-texto">
          <input
            type="checkbox"
            checked={recebida}
            onChange={(e) => setRecebida(e.target.checked)}
            className="size-4 rounded border-borda-forte"
          />
          A mercadoria já chegou?
        </label>
      )}

      <Field label="Itens da nota" required id={err.idDe("items")} error={err.erros.items}>
        {({ id, ...aria }) => (
          <div id={id} tabIndex={-1} {...aria} className="space-y-3">
            {nota.items.map((i) => {
              const l = linhas[i.item_number];
              const s = i.suggestion;
              const aberto = !recolhe || itensAbertos.has(i.item_number);
              const produto = listaDaEscolha(l.escolha).find((p) => p.id === l.produto);
              const sufixo = produto ? (UNIDADE_BASE_SUFIXO[produto.base_unit] ?? produto.base_unit) : "";
              const q = quantidadeNaBase(i.item_number);
              const comProduto = usaProduto(l.escolha);
              const doMaterial = l.escolha === "uso_consumo";
              const cfopDeEntrada = l.escolha === "uso_consumo" && l.classe ? cfopDeEntradaSugerido(i.cfop, l.classe) : null;
              const campoDestino = `item-${i.item_number}-destino` as const;
              const campoClasse = `item-${i.item_number}-classe` as const;
              const campoProduto = `item-${i.item_number}-produto` as const;
              const daSugestao =
                s?.source === "ean"
                  ? !!l.produto && l.produto === s.emporio_product_id
                  : !!s?.source &&
                    // Produto sugerido e depois limpo pela troca de destino: a origem não vale mais.
                    !(s.emporio_product_id && !l.produto) &&
                    l.escolha === escolhaDoDestino(s.destination, s.consumption_class, s.asks_consumption_class) &&
                    (!s.consumption_class || l.escolha === "servico" || l.classe === s.consumption_class);
              const titulo = (
                <span className="block min-w-0 break-words text-sm font-medium text-texto">
                  {i.item_number}. {i.description}
                </span>
              );
              const fiscal = `NCM ${i.ncm ?? "-"} · CFOP ${i.cfop}`;
              return (
                <div key={i.item_number} data-item={i.item_number} className="space-y-2 rounded-lg border border-borda p-3">
                  {recolhe ? (
                    <button
                      type="button"
                      aria-expanded={aberto}
                      onClick={() =>
                        setItensAbertos((atuais) => {
                          const novos = new Set(atuais);
                          if (!novos.delete(i.item_number)) novos.add(i.item_number);
                          return novos;
                        })
                      }
                      className="flex min-h-11 w-full items-start justify-between gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta"
                    >
                      <span className="min-w-0">
                        {titulo}
                        {!aberto && (
                          <span className="block text-xs text-texto-secundario">
                            {destinoFixo ?? (l.escolha ? ROTULO_DA_ESCOLHA[l.escolha] : "Sem destino")} · {reaisBr(i.amount)}
                            {!destinoFixo && <span className="block">{fiscal}</span>}
                          </span>
                        )}
                        {!aberto && incompleto(l, produtos) && <span className="block text-xs text-atencao-tinta">Falta escolher.</span>}
                      </span>
                      <span aria-hidden="true" className="shrink-0 text-texto-secundario">
                        {aberto ? "▴" : "▾"}
                      </span>
                    </button>
                  ) : (
                    <p>{titulo}</p>
                  )}

                  {aberto && (
                    <>
                      <p className="text-xs text-texto-secundario">
                        Código {i.supplier_code}
                        {i.ean ? `, barras ${i.ean}` : ""} · {numeroBr(i.quantity)} {i.unit} · {reaisBr(i.amount)}
                        {!destinoFixo && <span className="block">{fiscal}</span>}
                      </p>

                      <Field label="Destino" required={!destinoFixo} id={err.idDe(campoDestino)} error={err.erros[campoDestino]}>
                        {({ id, ...aria }) =>
                          destinoFixo ? (
                            // Focável: a recusa do servidor em `items.<n>.destination` cai aqui.
                            <p id={id} tabIndex={-1} {...aria} className="text-sm text-texto">
                              {destinoFixo}
                            </p>
                          ) : (
                          <Select
                            value={l.escolha}
                            onValueChange={(v) => {
                              if (!v) return;
                              const classe = l.classe || (s?.consumption_class ?? "");
                              // `servico` é do destino Prestação de serviço: fora dele a pessoa escolhe Tributado ou ST.
                              mudarLinha(i.item_number, {
                                escolha: v as Escolha,
                                classe: v !== "servico" && classe === "servico" ? "" : classe,
                                ...(trocaLadoDoProduto(l.escolha, v as Escolha) ? { produto: "", apresentacao: BASE } : {}),
                              });
                            }}
                          >
                            <SelectTrigger id={id} {...aria} aria-label={`Destino do item ${i.item_number}`} className={ALVO}>
                              <SelectValue placeholder="Destino" />
                            </SelectTrigger>
                            <SelectContent>
                              {/* A escolha atual fica sempre na lista, para o seletor nunca aparecer vazio. */}
                              {escolhasDoItem(comBonificacao.has(i.item_number) || l.escolha === "bonificacao").map((d) => (
                                <SelectItem key={d} value={d}>
                                  {ROTULO_DA_ESCOLHA[d]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          )
                        }
                      </Field>

                      {l.escolha === "uso_consumo" && (
                        <Field label="Produto" required id={err.idDe(campoClasse)} error={err.erros[campoClasse]}>
                          {({ id, ...aria }) => (
                            <div id={id} tabIndex={-1} role="radiogroup" aria-label={`Classificação do item ${i.item_number}`} {...aria}>
                              {CLASSES_DE_USO_E_CONSUMO.map((c) => (
                                <label key={c} className="flex min-h-11 items-center gap-2 text-sm text-texto sm:min-h-8">
                                  <input
                                    type="radio"
                                    name={campoClasse}
                                    value={c}
                                    checked={l.classe === c}
                                    onChange={() => mudarLinha(i.item_number, { classe: c })}
                                    className="size-4 shrink-0"
                                  />
                                  {NOME_DO_CONSUMO[c]}
                                </label>
                              ))}
                            </div>
                          )}
                        </Field>
                      )}

                      {l.escolha === "uso_consumo" && (
                        <p className="text-xs text-texto-secundario">
                          {cfopDeEntrada ? `CFOP de entrada sugerido: ${cfopDeEntrada}. ` : ""}
                          Vira conta a pagar no centro de custo escolhido abaixo{l.produto ? "" : ", sem entrar no estoque"}.
                        </p>
                      )}
                      {(l.escolha === "servico" || l.escolha === "outra_despesa") && (
                        <p className="text-xs text-texto-secundario">Entra na conta a pagar, no centro de custo escolhido abaixo.</p>
                      )}

                      {(comProduto || doMaterial) && (
                        <>
                          <Field
                            label={doMaterial ? "Material" : "Produto"}
                            required={comProduto}
                            id={err.idDe(campoProduto)}
                            error={err.erros[campoProduto]}
                            hint={doMaterial ? "Opcional. Com o material, a quantidade entra no estoque ao lançar." : undefined}
                          >
                            {({ id, ...aria }) => (
                              <EscolhaComBusca
                                id={id}
                                ariaProps={aria}
                                opcoes={doMaterial ? opcoesDeMaterial : opcoesDeProduto}
                                opcaoVazia={doMaterial ? { rotulo: "Sem material" } : undefined}
                                value={l.produto}
                                onChange={(v) => mudarLinha(i.item_number, { produto: v, apresentacao: BASE })}
                                textos={
                                  doMaterial
                                    ? {
                                        vazio: "Escolha o material",
                                        busca: "Pesquisar material pelo nome",
                                        dica: "Nome do material",
                                        lista: "Materiais",
                                        semResultado: "Nenhum material encontrado.",
                                      }
                                    : {
                                        vazio: "Escolha o produto",
                                        busca: "Pesquisar produto pelo nome",
                                        dica: "Nome do produto",
                                        lista: "Produtos",
                                        semResultado: "Nenhum produto com esse nome.",
                                      }
                                }
                                botaoProps={{
                                  "data-produto-do-item": i.item_number,
                                  "aria-label": `${doMaterial ? "Material" : "Produto"} do item ${i.item_number}: ${produto?.name ?? "não escolhido"}`,
                                }}
                              />
                            )}
                          </Field>

                          {produto && produto.apresentacoes.length > 0 && (
                            <Select value={l.apresentacao} onValueChange={(v) => mudarLinha(i.item_number, { apresentacao: v })}>
                              <SelectTrigger aria-label={`Embalagem do item ${i.item_number}`} className={ALVO}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={BASE}>Em {sufixo} (unidade-base)</SelectItem>
                                {produto.apresentacoes.map((a) => (
                                  <SelectItem key={a.id} value={a.id}>
                                    {a.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}

                          {q && (
                            <p className="text-xs text-texto-secundario">
                              Entra no estoque: {numeroBr(q.qtd)} {sufixo}
                              {l.escolha === "bonificacao" ? ", com custo zero" : ""}.
                            </p>
                          )}

                          {l.produto && !produto && (
                            <p className="text-xs text-atencao-tinta">O {doMaterial ? "material" : "produto"} ligado não está na lista. Escolha de novo.</p>
                          )}

                          {podeCriarProduto && (
                            <ProdutoRapidoForm
                              notaId={nota.id}
                              itemNumero={i.item_number}
                              descricao={i.description}
                              codigoDeBarras={i.ean}
                              categorias={categorias}
                              tipo={doMaterial ? "uso_consumo" : l.escolha === "materia_prima" ? "materia_prima" : "venda"}
                              aoCriar={(produtoId, apresentacaoId) =>
                                mudarLinha(i.item_number, { produto: produtoId, apresentacao: apresentacaoId ?? BASE })
                              }
                            />
                          )}
                        </>
                      )}

                      {s?.warning && <p className="text-xs text-atencao-tinta">{s.warning}</p>}
                      {!destinoFixo && s?.source && !s.warning && daSugestao && (
                        <p className="text-xs text-texto-secundario">{ORIGEM_DA_SUGESTAO[s.source]}</p>
                      )}
                      {!i.in_total && (
                        <p className="text-xs text-texto-secundario">
                          O valor deste item não compõe o total da nota e não é pago. Para ele entrar no estoque, escolha Bonificação.
                        </p>
                      )}

                      {!destinoFixo && nota.items.length > 1 && l.escolha && (
                        <Button type="button" variant="outline" size="sm" className={ALVO} onClick={() => repetirEmTodos(i.item_number)}>
                          Aplicar a todos os itens
                        </Button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Field>

      {temDespesa && (
        <Field
          label="Centro de custo da despesa"
          required
          id={err.idDe("cost_center_id")}
          error={err.erros.cost_center_id}
          hint={destinoFixo ? "A conta a pagar entra neste centro de custo." : "Uma folha para todos os itens de uso e consumo, de prestação de serviço e de outra despesa."}
        >
          {({ id, ...aria }) => (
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
          )}
        </Field>
      )}

      {calc ? (
        <div className="space-y-1 rounded-lg border border-borda bg-superficie px-3 py-2 text-sm text-texto">
          <p>
            Compra: <strong>{reaisBr(calc.compra_cent / 100)}</strong>
          </p>
          <p>
            Despesa: <strong>{reaisBr(calc.despesa_cent / 100)}</strong>
          </p>
          <p>
            Bonificação: <strong>{reaisBr(calc.bonificacao_cent / 100)}</strong>
          </p>
          <p>
            A pagar: <strong>{reaisBr(calc.a_pagar_cent / 100)}</strong>
          </p>
          {calc.ajuste_cent !== 0 && (
            <p className="text-texto-secundario">
              A nota difere da soma dos itens em {reaisBr(calc.ajuste_cent / 100)} (imposto que o Tibé não lê). A
              diferença é dividida entre os itens do total que não são bonificação.
            </p>
          )}
        </div>
      ) : (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-sm text-texto-secundario">
          Escolha o destino de todos os itens para ver os totais.
        </p>
      )}

      {calc && aPagar === 0 && (
        <p className="text-sm text-texto-secundario">Esta nota não tem nada a pagar: não há pagamento a informar.</p>
      )}

      {aPagar > 0 && (
        <Field label="Pagamento" required id={err.idDe("payment")} error={err.erros.payment}>
          {({ id, ...aria }) => (
            <Select
              value={forma}
              onValueChange={(v) => {
                setForma(v as Forma);
                err.limparCampo("payment");
                err.limparCampo("installments");
                err.limparCampo("paid_from");
                err.limparCampo("cash_register_id");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {podePagarNoAto && <SelectItem value="a_vista">À vista</SelectItem>}
                <SelectItem value="parcelas">Parcelas</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      {aPagar > 0 && forma === "parcelas" && (
        <Field
          label="Parcelas"
          required
          id={err.idDe("installments")}
          error={err.erros.installments}
          hint={nota.installments.length > 0 ? "Vêm das duplicatas da nota." : "A nota não traz duplicatas: uma parcela para 30 dias."}
        >
          {({ id, ...aria }) => (
            <div id={id} tabIndex={-1} {...aria} className="space-y-3">
              {parcelas.map((p, n) => (
                <div key={p.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <MoneyInput
                    aria-label={`Valor da parcela ${n + 1}`}
                    value={p.valor}
                    onValueChange={(v) => mudarParcela(p.key, { valor: v })}
                    hideEcho
                  />
                  <Input
                    type="date"
                    aria-label={`Vencimento da parcela ${n + 1}`}
                    value={p.vencimento}
                    onChange={(e) => mudarParcela(p.key, { vencimento: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remover parcela ${n + 1}`}
                    onClick={() => {
                      setParcelasEditadas(parcelas.filter((x) => x.key !== p.key));
                      err.limparCampo("installments");
                    }}
                  >
                    Remover
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setParcelasEditadas([...parcelas, { key: proximo(), valor: "", vencimento: "" }])}
              >
                Adicionar parcela
              </Button>
              <p className="text-sm text-texto-secundario">
                {falta === 0
                  ? "As parcelas fecham o total a pagar."
                  : falta > 0
                    ? `Falta fechar ${reaisBr(falta / 100)}.`
                    : `As parcelas passam ${reaisBr(-falta / 100)} do total.`}
              </p>
            </div>
          )}
        </Field>
      )}

      {pagaNaHora && (
        <Field label="De onde saiu o dinheiro" required id={err.idDe("paid_from")} error={err.erros.paid_from}>
          {({ id, ...aria }) => (
            <Select
              value={lugar}
              onValueChange={(v) => {
                setLugar(v);
                err.limparCampo("paid_from");
                err.limparCampo("cash_register_id");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue placeholder="Escolha a gaveta da loja ou uma conta" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gaveta">Gaveta da loja</SelectItem>
                {(dinheiroDaCasa?.contas ?? []).map((c) => (
                  <SelectItem key={c.id} value={`conta:${c.id}`}>
                    {`Conta: ${c.nome} (${reaisBr(c.saldo)})`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}

      {pagaNaHora && mostrarCaixa && (
        <Field
          label="Caixa de onde saiu o dinheiro"
          required={abertos.length > 1}
          id={err.idDe("cash_register_id")}
          error={err.erros.cash_register_id}
        >
          {({ id, ...aria }) =>
            // Sem caixa aberto, a dica do componente repetiria a recusa: fica só a recusa (o alvo do foco continua no DOM).
            abertos.length === 0 && err.erros.cash_register_id ? (
              <span id={id} tabIndex={-1} {...aria} className="text-sm">
                <Link href={enderecoDoCaixa("gavetas", {}, loja)} className="font-medium text-texto-marca hover:underline">
                  Abrir o caixa
                </Link>
              </span>
            ) : (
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
            )
          }
        </Field>
      )}

      <p className="rounded-lg border border-borda bg-superficie px-3 py-2 text-sm font-medium text-texto" data-resumo>
        {resumo}
      </p>
    </FormSheet>
  );
}
