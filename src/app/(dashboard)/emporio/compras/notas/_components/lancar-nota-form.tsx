"use client";

import { useEffect, useRef, useState } from "react";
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
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import type { CaixaView } from "@/lib/actions/emporio-caixa";
import type { NotaView } from "@/lib/actions/emporio-notas";
import type { Destino } from "@/lib/emporio/nfe/destino";
import { calcularLancamento } from "@/lib/emporio/nfe/lancamento";
import { CaixaDaOperacao } from "../../../_components/caixa-da-operacao";
import { abertosDaLoja, caixaInicial, paraCaixasDaLoja, type CaixaDaLoja } from "../../../_components/caixas-da-loja";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "../../../_components/saldo-negativo";
import { UNIDADE_BASE_SUFIXO, numeroBr } from "../../../_components/formato";
import { DESTINO_ROTULO } from "./notas-textos";
import { ProdutoRapidoForm } from "./produto-rapido-form";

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
type Campo = (typeof ORDEM)[number];

type Linha = { destino: Destino | ""; produto: string; apresentacao: string };
type ParcelaLinha = { key: number; valor: string; vencimento: string };
type Forma = "a_vista" | "parcelas";

const BASE = "__base__";
const DESTINOS: Destino[] = ["mercadoria", "despesa", "bonificacao"];
const ORIGEM_DA_SUGESTAO: Record<string, string> = {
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

function linhasIniciais(itens: NotaView["items"]): Record<number, Linha> {
  const mapa: Record<number, Linha> = {};
  for (const i of itens) {
    const s = i.suggestion;
    mapa[i.item_number] = {
      destino: s?.destination ?? "",
      produto: s?.emporio_product_id ?? "",
      apresentacao: s?.presentation_id ?? BASE,
    };
  }
  return mapa;
}

export function LancarNotaForm({
  nota,
  lojas,
  produtos,
  categorias,
  podeCriarProduto,
  usuarioId,
}: {
  nota: NotaView;
  lojas: { id: string; name: string }[];
  produtos: ProdutoParaNota[];
  categorias: { id: string; name: string }[];
  /** Quem pode lançar a nota cria o produto pela nota (Q501), Financeiro inclusive. */
  podeCriarProduto: boolean;
  usuarioId: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "lancar-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const contador = useRef(1000);
  const proximo = () => {
    contador.current += 1;
    return contador.current;
  };

  // O dia da emissão em Brasília: uma nota emitida depois das 21h cai no dia seguinte em UTC.
  const dataDaNota = diaIsoEmBrasilia(new Date(nota.issued_at));
  const centroSugerido = nota.items.find((i) => i.suggestion?.cost_center_id)?.suggestion?.cost_center_id ?? "";
  // Q518: a nota reconhecida pelo CNPJ da loja já chega com ela escolhida (se a pessoa ainda a enxerga); dá para trocar.
  const [loja, setLoja] = useState(
    lojas.length === 1 ? lojas[0].id : lojas.find((l) => l.id === nota.suggested_establishment_id)?.id ?? "",
  );
  const [data, setData] = useState(dataDaNota);
  const [recebida, setRecebida] = useState(true);
  const [linhas, setLinhas] = useState<Record<number, Linha>>(() => linhasIniciais(nota.items));
  const [centro, setCentro] = useState(centroSugerido);
  const [forma, setForma] = useState<Forma>(nota.installments.length > 0 ? "parcelas" : "a_vista");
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
    if (!open) return;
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
  }, [open]);

  const todosComDestino = nota.items.every((i) => linhas[i.item_number]?.destino);
  const calc = todosComDestino
    ? calcularLancamento(
        { total_invoice: nota.total_invoice, items: nota.items },
        new Map(nota.items.map((i) => [i.item_number, linhas[i.item_number].destino as Destino])),
      )
    : null;
  const aPagar = calc?.a_pagar_cent ?? 0;
  const temDespesa = nota.items.some((i) => linhas[i.item_number]?.destino === "despesa");
  const temCompra = nota.items.some((i) => ["mercadoria", "bonificacao"].includes(linhas[i.item_number]?.destino));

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

  function mudarLinha(numero: number, parte: Partial<Linha>) {
    setLinhas((l) => ({ ...l, [numero]: { ...l[numero], ...parte } }));
    err.limparCampo("items");
    err.limparCampo("installments");
  }

  function mudarParcela(key: number, parte: Partial<ParcelaLinha>) {
    setParcelasEditadas(parcelas.map((p) => (p.key === key ? { ...p, ...parte } : p)));
    err.limparCampo("installments");
  }

  /** A quantidade na unidade-base do item, ou nulo enquanto não há produto. */
  function quantidadeNaBase(numero: number): { qtd: number; produto: ProdutoParaNota } | null {
    const l = linhas[numero];
    const produto = produtos.find((p) => p.id === l?.produto);
    const item = nota.items.find((i) => i.item_number === numero);
    if (!produto || !item) return null;
    const emb = l.apresentacao === BASE ? undefined : produto.apresentacoes.find((a) => a.id === l.apresentacao);
    return { qtd: Math.round(item.quantity * (emb ? emb.base_qty : 1) * 1000) / 1000, produto };
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!loja) novos.establishment_id = "Escolha a loja que recebeu a nota.";
    if (!data) novos.purchased_at = "Informe a data da compra.";

    for (const i of nota.items) {
      const l = linhas[i.item_number];
      if (!l.destino) {
        novos.items = `Escolha o destino do item ${i.item_number} (${i.description}).`;
        break;
      }
      if (l.destino === "despesa") continue;
      if (!l.produto) {
        novos.items = `Ligue o item ${i.item_number} (${i.description}) a um produto.`;
        break;
      }
      const q = quantidadeNaBase(i.item_number);
      if (q && q.produto.base_unit === "unidade" && !Number.isInteger(q.qtd)) {
        novos.items = `O item ${i.item_number} dá ${numeroBr(q.qtd)} na unidade-base, e o produto só aceita quantidade inteira. Escolha outra embalagem.`;
        break;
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
      else if (!novos.items && falta !== 0) {
        novos.installments = `As parcelas somam ${reaisBr(somaParcelas / 100)} e a nota tem ${reaisBr(aPagar / 100)} a pagar.`;
      }
    }
    if (pagaNaHora && !lugar) novos.paid_from = "Diga de onde saiu o dinheiro: a gaveta da loja ou uma conta.";
    if (pagaNaHora && lugar === "gaveta" && abertos.length > 1 && !caixaEscolhido) {
      novos.cash_register_id = "Escolha o caixa de onde saiu o dinheiro.";
    }

    if (Object.keys(novos).length > 0) {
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
        const semProduto = l.destino === "despesa";
        return {
          item_number: i.item_number,
          destination: l.destino,
          emporio_product_id: semProduto ? null : l.produto,
          presentation_id: semProduto || l.apresentacao === BASE ? null : l.apresentacao,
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
      title={`Lançar a NF ${nota.number}`}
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
        hint="Começa na data de emissão da nota. É a data do pagamento à vista e do estoque."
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
              const produto = produtos.find((p) => p.id === l.produto);
              const sufixo = produto ? (UNIDADE_BASE_SUFIXO[produto.base_unit] ?? produto.base_unit) : "";
              const q = quantidadeNaBase(i.item_number);
              return (
                <div key={i.item_number} className="space-y-2 rounded-lg border border-borda p-3">
                  <div>
                    <p className="text-sm font-medium text-texto">
                      {i.item_number}. {i.description}
                    </p>
                    <p className="text-xs text-texto-secundario">
                      Código {i.supplier_code}
                      {i.ean ? `, barras ${i.ean}` : ""} · {numeroBr(i.quantity)} {i.unit} · {reaisBr(i.amount)}
                    </p>
                  </div>

                  <Select value={l.destino} onValueChange={(v) => mudarLinha(i.item_number, { destino: v as Destino })}>
                    <SelectTrigger aria-label={`Destino do item ${i.item_number}`}>
                      <SelectValue placeholder="Destino" />
                    </SelectTrigger>
                    <SelectContent>
                      {DESTINOS.map((d) => (
                        <SelectItem key={d} value={d}>
                          {DESTINO_ROTULO[d]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {l.destino === "despesa" && <p className="text-xs text-texto-secundario">Entra na conta a pagar, no centro de custo escolhido abaixo.</p>}

                  {(l.destino === "mercadoria" || l.destino === "bonificacao") && (
                    <>
                      <Select
                        value={l.produto}
                        // O produto recém-criado entra no item antes de a lista da página trazê-lo (o `router.refresh()` leva
                        // um instante). Sem a opção, o select nativo escondido do Radix devolve "" e esvaziaria o item.
                        onValueChange={(v) => v &&mudarLinha(i.item_number, { produto: v, apresentacao: BASE })}
                      >
                        <SelectTrigger aria-label={`Produto do item ${i.item_number}`}>
                          <SelectValue placeholder="Produto" />
                        </SelectTrigger>
                        <SelectContent>
                          {produtos.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      {produto && produto.apresentacoes.length > 0 && (
                        <Select value={l.apresentacao} onValueChange={(v) => mudarLinha(i.item_number, { apresentacao: v })}>
                          <SelectTrigger aria-label={`Embalagem do item ${i.item_number}`}>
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
                          {l.destino === "bonificacao" ? ", com custo zero" : ""}.
                        </p>
                      )}

                      {l.produto && !produto && (
                        <p className="text-xs text-atencao-tinta">O produto ligado não está na lista. Escolha de novo.</p>
                      )}

                      {podeCriarProduto && (
                        <ProdutoRapidoForm
                          notaId={nota.id}
                          itemNumero={i.item_number}
                          descricao={i.description}
                          codigoDeBarras={i.ean}
                          categorias={categorias}
                          aoCriar={(produtoId, apresentacaoId) =>
                            mudarLinha(i.item_number, { produto: produtoId, apresentacao: apresentacaoId ?? BASE })
                          }
                        />
                      )}
                    </>
                  )}

                  {s?.warning && <p className="text-xs text-atencao-tinta">{s.warning}</p>}
                  {s?.source && !s.warning && (
                    s.source === "ean"
                      ? (l.destino === "mercadoria" || l.destino === "bonificacao") && l.produto === s.emporio_product_id
                      : l.destino === s.destination
                  ) && (
                    <p className="text-xs text-texto-secundario">{ORIGEM_DA_SUGESTAO[s.source]}</p>
                  )}
                  {!i.in_total && (
                    <p className="text-xs text-texto-secundario">O valor deste item não compõe o total da nota.</p>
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
          hint="Uma folha para todos os itens de despesa da nota."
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
              diferença é dividida entre os itens que não são bonificação.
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
                <SelectItem value="a_vista">À vista</SelectItem>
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
                <div key={p.key} className="grid grid-cols-[1fr_1fr_auto] items-start gap-2">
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
                <Link href="/emporio/caixa?aba=gavetas" className="font-medium text-texto-marca hover:underline">
                  Abrir o caixa
                </Link>
              </span>
            ) : (
            <CaixaDaOperacao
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
    </FormSheet>
  );
}
